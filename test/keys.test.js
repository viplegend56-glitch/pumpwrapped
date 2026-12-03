'use strict';
// Backup Helius keys: HELIUS_API_KEY first, then HELIUS_API_KEY_1 to _9. A key that is out of
// credits, refused or rate limited rests and the next one reads the page instead. No network.
const test = require('node:test');
const assert = require('node:assert/strict');

const A = 'aaaaaaaa-1111-2222-3333-444444444444', B = 'bbbbbbbb-1111-2222-3333-444444444444', C = 'cccccccc-1111-2222-3333-444444444444';
const WALLET = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU';
const MINT = 'CzLSujWBLFsSjncfkh59rUFqvafWcY5tzedWJSuypump';
const T = Date.UTC(2026, 5, 1) / 1000;
const SIG = (i) => String(i).padStart(4, '1') + 'x'.repeat(84);
process.env.HELIUS_API_KEY = A;
process.env.HELIUS_API_KEY_1 = ' "' + B + '" ';                      // pasted with quotes and spaces
process.env.HELIUS_API_KEY_2 = 'https://mainnet.helius-rpc.com/?api-key=' + A;   // the main key again: dropped
process.env.HELIUS_API_KEY_3 = '';

// What each key does: ok, out (no credits left), busy (rate limited), refused, noplan (no fast method)
const mode = {};
const used = [];
const rawBuy = (i) => ({ slot: 1000 + i, blockTime: T - i, transaction: { signatures: [SIG(i)], message: { accountKeys: [WALLET, 'ata'] } },
  meta: { err: null, fee: 5000, preBalances: [3000000000, 0], postBalances: [1999995000, 0], loadedAddresses: { writable: [], readonly: [] },
    preTokenBalances: [], postTokenBalances: [{ accountIndex: 1, mint: MINT, owner: WALLET, uiTokenAmount: { amount: '25000000000', decimals: 6, uiAmountString: '25000' } }] } });
const buy = (i) => ({ signature: SIG(i), timestamp: T - i, fee: 5000, feePayer: WALLET, transactionError: null,
  accountData: [{ account: WALLET, nativeBalanceChange: -1000005000, tokenBalanceChanges: [{ userAccount: WALLET, tokenAccount: 'ata', mint: MINT, rawTokenAmount: { tokenAmount: '25000000000', decimals: 6 } }] }] });
global.fetch = async (url, opts) => {
  url = String(url);
  const key = new URL(url).searchParams.get('api-key');
  const rpc = !!(opts && opts.method === 'POST');
  used.push((rpc ? 'rpc ' : 'api ') + key.slice(0, 1));
  const json = (data, status = 200) => ({ ok: status < 400, status, text: async () => JSON.stringify(data) });
  const err = (code, message, status) => json(rpc ? { jsonrpc: '2.0', id: 'pw', error: { code, message } } : { error: message }, status);
  switch (mode[key] || 'ok') {
    case 'out': return err(-32429, 'max usage reached', 429);
    case 'busy': return err(-32429, 'Too many requests', 429);
    case 'refused': return err(-32401, 'invalid api key provided', 401);
    case 'noplan': if (rpc) return err(-32601, 'Method not found', 200); break;
  }
  if (rpc) return json({ jsonrpc: '2.0', id: 'pw', result: { data: [rawBuy(1), rawBuy(2)], paginationToken: null } });
  return json(new URL(url).searchParams.get('before-signature') ? [] : [buy(1), buy(2)]);
};
const helius = require('../lib/helius');
const reset = (m) => { helius._resting.clear(); used.length = 0; for (const k of [A, B, C]) delete mode[k]; Object.assign(mode, m || {}); };
const window = { from: T - 86400, to: T + 86400 };

test('the keys: HELIUS_API_KEY, then the backups in order, cleaned, without blanks or repeats', () => {
  assert.deepEqual(helius.heliusKeys(), [A, B]);
  assert.deepEqual(helius.heliusKeys({ HELIUS_API_KEY_2: C, HELIUS_API_KEY_1: B }), [B, C]);   // only backups: still keys
  assert.deepEqual(helius.heliusKeys({}), []);
});

test('fast reading: a key out of credits rests and the backup reads the page, straight away', async () => {
  reset({ [A]: 'out' });
  const t0 = Date.now();
  const r = await helius.fetchTrades(WALLET, Object.assign({ key: [A, B] }, window));
  assert.equal(r.items.length, 2);
  assert.deepEqual(used, ['rpc a', 'rpc b']);                       // no second try on the key that's out
  assert.ok(Date.now() - t0 < 500);
  assert.ok(helius._resting.get(A) > Date.now() + 25 * 60e3);        // half an hour off
  used.length = 0;
  await helius.fetchTrades(WALLET, Object.assign({ key: [A, B] }, window));
  assert.deepEqual(used, ['rpc b']);                                 // while it rests, the backup goes first
});

test('a key that was only too fast rests 15 seconds; then the main key is tried first again', async () => {
  reset({ [A]: 'busy' });
  const r = await helius.fetchTrades(WALLET, Object.assign({ key: [A, B] }, window));
  assert.equal(r.items.length, 2);
  const until = helius._resting.get(A) - Date.now();
  assert.ok(until > 10e3 && until <= 15e3);
  helius._resting.set(A, Date.now() - 1);                             // the rest is over
  delete mode[A]; used.length = 0;
  await helius.fetchTrades(WALLET, Object.assign({ key: [A, B] }, window));
  assert.deepEqual(used, ['rpc a']);
});

test('a key whose plan has no fast method passes the page on, but isn\'t rested (it still reads the slow way)', async () => {
  reset({ [A]: 'noplan' });
  const r = await helius.fetchTrades(WALLET, Object.assign({ key: [A, B] }, window));
  assert.equal(r.items.length, 2);
  assert.equal(helius._resting.has(A), false);
  // with no backup that can, the page says so and the browser reads the slow way
  reset({ [A]: 'noplan', [B]: 'noplan' });
  assert.equal((await helius.fetchTrades(WALLET, Object.assign({ key: [A, B] }, window))).unavailable, true);
});

test('slow reading: a refused key (every address says 401) rests and the backup reads the page', async () => {
  reset({ [A]: 'refused' });
  const r = await helius.fetchPage(WALLET, { key: [A, B], start: T - 86400, end: T + 86400 });
  assert.equal(r.txs.length, 2);
  assert.ok(helius._resting.get(A) > Date.now() + 25 * 60e3);
  assert.equal(used.filter((u) => u === 'api b').length, 1);
});

test('slow reading: out of credits is told apart from too fast', async () => {
  reset({ [A]: 'out' });
  await helius.fetchPage(WALLET, { key: [A, B], start: T - 86400, end: T + 86400 });
  assert.ok(helius._resting.get(A) > Date.now() + 25 * 60e3);
  reset({ [A]: 'busy' });
  await helius.fetchPage(WALLET, { key: [A, B], start: T - 86400, end: T + 86400 });
  assert.ok(helius._resting.get(A) < Date.now() + 16e3);
});

test('every key out: the error comes back, and next time only the key that is back soonest is tried', async () => {
  reset({ [A]: 'out', [B]: 'out' });
  const r = await helius.fetchTrades(WALLET, Object.assign({ key: [A, B] }, window));
  assert.equal(r.error, 'helius_busy');
  used.length = 0;
  await helius.fetchTrades(WALLET, Object.assign({ key: [A, B] }, window));
  assert.equal(new Set(used).size, 1);
});

const call = (handler, query) => new Promise((done) => {
  const res = { headers: {}, statusCode: 200, setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, status(c) { this.statusCode = c; return this; },
    end(body) { done({ status: this.statusCode, body: JSON.parse(body || 'null'), headers: this.headers }); } };
  handler({ method: 'GET', headers: {}, query: query || {} }, res);
});

test('the routes use the backups: /api/trades answers from the backup when the main key is out', async () => {
  reset({ [A]: 'out' });
  const r = await call(require('../api/trades'), { wallet: WALLET, from: String(window.from), to: String(window.to) });
  assert.equal(r.status, 200);
  assert.equal(r.body.items.length, 2);
  assert.equal(JSON.stringify(r.body).includes(B.slice(0, 8)), false);
  reset({ [A]: 'refused' });
  const s = await call(require('../api/txs'), { wallet: WALLET });
  assert.equal(s.status, 200);
  assert.equal(s.body.items.length, 2);
});

test('health counts the backups and checks each one, without showing a key', async () => {
  reset({ [B]: 'refused' });
  const r = await call(require('../api/health'), { check: '1' });
  assert.equal(r.body.backupKeys, 1);
  assert.equal(r.body.heliusWorks, true);
  assert.equal(r.body.backups.length, 1);
  assert.equal(r.body.backups[0].key, 'backup 1');
  assert.equal(r.body.backups[0].works, false);
  const text = JSON.stringify(r.body);
  assert.equal(text.includes(A.slice(0, 8)) || text.includes(B.slice(0, 8)), false);
});
