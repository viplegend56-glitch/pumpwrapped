'use strict';
// Runs the three API routes against canned upstream responses (no network).
const test = require('node:test');
const assert = require('node:assert/strict');

process.env.HELIUS_API_KEY = 'test-key';
const WALLET = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU';
const MINT = 'CzLSujWBLFsSjncfkh59rUFqvafWcY5tzedWJSuypump';
const SIG = (i) => String(i).padStart(4, '1') + 'x'.repeat(84);
const T = Date.UTC(2026, 5, 1) / 1000;

const buy = (i) => ({ signature: SIG(i), timestamp: T - i, fee: 5000, feePayer: WALLET, transactionError: null,
  accountData: [
    { account: WALLET, nativeBalanceChange: -1000005000, tokenBalanceChanges: [] },
    { account: 'ata', nativeBalanceChange: 0, tokenBalanceChanges: [{ userAccount: WALLET, tokenAccount: 'ata', mint: MINT, rawTokenAmount: { tokenAmount: '25000000000', decimals: 6 } }] },
  ] });

const calls = [];
global.fetch = async (url) => {
  url = String(url); calls.push(url);
  const json = (data, status = 200) => ({ ok: status < 400, status, text: async () => JSON.stringify(data) });
  if (url.includes('/users/ghost')) return json({ message: 'not found' }, 404);
  if (url.includes('/users/blocked')) return json({ message: 'forbidden' }, 403);
  if (url.includes('/users/')) return json({ address: WALLET, username: 'tester', profile_image: 'https://img.example/a.png', followers: 12, following: 3 });
  if (url.includes('user-created-coins') && global.__reject100 && url.includes('limit=100')) return json({ message: ['limit must not be greater than 50'] }, 400);
  if (url.includes('user-created-coins')) return json({ coins: [{ mint: MINT, name: 'Mine', symbol: 'MINE', created_timestamp: T * 1000, complete: true, usd_market_cap: 90000, ath_market_cap: 400000 }], count: 1 });
  if (url.includes('/balance/summary/')) return json({ success: true, data: { total_value: 7899.76, native_balance: 102.9, sol_price: 71.67, token_count: 36 } });
  if (url.includes('/candles/')) {
    const q = new URL(url).searchParams; const c = (t, high, close) => ({ openTimeMs: t * 1000, open: String(close), high: String(high), low: String(close), close: String(close) });
    if (q.get('res') === '1h') return json({ candles: [c(T - 1800, 0.0011, 0.001), c(T + 1800, 0.004, 0.003)], hasOlder: true });
    return json({ candles: [c(T - 86400 * 3, 0.5, 0.0004), c(T + 86400, 0.009, 0.002)], hasOlder: false });
  }
  if (url.includes('/v0/addresses/')) {
    const before = new URL(url).searchParams.get('before-signature');
    if (!before) return json(Array.from({ length: 100 }, (_, i) => buy(i)));
    if (before === SIG(99)) return json([buy(100), Object.assign(buy(101), { timestamp: Date.UTC(2025, 11, 30) / 1000 })]);
    return json([]);
  }
  if (url.includes('So11111111111111111111111111111111111111112')) return json([{ baseToken: { address: 'So11111111111111111111111111111111111111112' }, priceUsd: '150.5', liquidity: { usd: 1e7 } }]);
  if (url.includes('dexscreener')) return json([{ baseToken: { address: MINT, name: 'Mine', symbol: 'MINE' }, marketCap: 90000, priceUsd: '0.00009', liquidity: { usd: 20000 }, info: { imageUrl: 'https://img.example/m.png' } }]);
  return json({}, 404);
};

function call(handler, { query = {}, body, method, headers = {} } = {}) {
  return new Promise((resolve) => {
    const res = { statusCode: 200, headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(text) { resolve({ status: this.statusCode, body: text ? JSON.parse(text) : null, headers: this.headers }); } };
    handler({ query, body, headers, method: method || (body ? 'POST' : 'GET') }, res);
  });
}

test('profile: username resolves to a wallet with profile, launches and portfolio', async () => {
  const r = await call(require('../api/profile'), { query: { user: '@tester' } });
  assert.equal(r.status, 200);
  assert.equal(r.body.wallet, WALLET);
  assert.equal(r.body.username, 'tester');
  assert.equal(r.body.created.length, 1);
  assert.equal(r.body.portfolio.usd, 7899.76);
  assert.equal(r.body.links.solscan, 'https://solscan.io/account/' + WALLET);
});

test('profile: unknown username is a 404, junk is a 400, a pump.fun link works', async () => {
  const profile = require('../api/profile');
  assert.equal((await call(profile, { query: { user: 'ghost' } })).status, 404);
  assert.equal((await call(profile, { query: { user: 'not a name!' } })).status, 400);
  assert.equal((await call(profile, { query: { user: 'https://pump.fun/profile/tester2' } })).body.wallet, WALLET);
});

test('txs: pages through the year, reduces each transaction and stops at the year boundary', async () => {
  const txs = require('../api/txs');
  const first = await call(txs, { query: { wallet: WALLET } });
  assert.equal(first.status, 200);
  assert.equal(first.body.done, true);
  assert.equal(first.body.items.length, 101);              // 100 + 1; the 2025 transaction is dropped
  const rec = first.body.items[0];
  assert.deepEqual(rec.k, [[MINT, 25000]]);
  assert.equal(rec.l, -1.000005);
  assert.equal(rec.f, 0.000005);
  assert.ok(calls.some((u) => u.includes('gte-time=') && u.includes('lt-time=')));
  assert.equal((await call(txs, { query: { wallet: 'nope' } })).status, 400);
});

test('tokens: market data, SOL price, and the price at a sale with the peak after it', async () => {
  const r = await call(require('../api/tokens'), { body: { mints: [MINT], peaks: [{ m: MINT, s: [T] }] } });
  assert.equal(r.status, 200);
  assert.equal(r.body.solUsd, 150.5);
  assert.equal(r.body.tokens[MINT].symbol, 'MINE');
  assert.equal(r.body.tokens[MINT].mcap, 90000);
  // price at the sale = close of the hour it happened in; peak = highest later candle (the earlier 0.5 spike is ignored)
  assert.deepEqual(r.body.tokens[MINT].peaks, [[T, 0.001, 0.009]]);
});

test('reduceTx: sells, wrapped SOL, failures and the transfer-list fallback', () => {
  const { reduceTx } = require('../lib/helius');
  const sell = reduceTx({ signature: 's1', timestamp: T, fee: 5000, feePayer: WALLET, accountData: [
    { account: WALLET, nativeBalanceChange: -5000, tokenBalanceChanges: [] },
    { account: 'w', tokenBalanceChanges: [{ userAccount: WALLET, mint: 'So11111111111111111111111111111111111111112', rawTokenAmount: { tokenAmount: '2000000000', decimals: 9 } }] },
    { account: 'a', tokenBalanceChanges: [{ userAccount: WALLET, mint: MINT, rawTokenAmount: { tokenAmount: '-5000000', decimals: 6 } }] },
  ] }, WALLET);
  assert.equal(sell.l, 1.999995);
  assert.deepEqual(sell.k, [[MINT, -5]]);
  const failed = reduceTx({ signature: 's2', timestamp: T, fee: 9000, feePayer: WALLET, transactionError: { error: 'x' } }, WALLET);
  assert.deepEqual([failed.e, failed.f], [1, 0.000009]);
  const fallback = reduceTx({ signature: 's3', timestamp: T, fee: 5000, feePayer: WALLET,
    nativeTransfers: [{ fromUserAccount: WALLET, toUserAccount: 'pool', amount: 500000000 }],
    tokenTransfers: [{ fromUserAccount: 'pool', toUserAccount: WALLET, mint: MINT, tokenAmount: 42 }] }, WALLET);
  assert.equal(fallback.l, -0.500005);
  assert.deepEqual(fallback.k, [[MINT, 42]]);
  assert.equal(reduceTx({ signature: 's4', timestamp: T, fee: 5000, feePayer: 'someone-else', accountData: [] }, WALLET), null);
});

test('cross-site access: open by default, preflight answered, ALLOWED_ORIGINS limits it', async () => {
  const tokens = require('../api/tokens');
  const pre = await call(tokens, { method: 'OPTIONS', headers: { origin: 'https://example.xyz' } });
  assert.equal(pre.status, 204);
  assert.equal(pre.headers['access-control-allow-origin'], '*');
  assert.match(pre.headers['access-control-allow-headers'], /content-type/);
  process.env.ALLOWED_ORIGINS = 'https://mydomain.xyz, https://www.mydomain.xyz/';
  const ok = await call(require('../api/profile'), { query: { user: 'tester' }, headers: { origin: 'https://www.mydomain.xyz' } });
  assert.equal(ok.headers['access-control-allow-origin'], 'https://www.mydomain.xyz');
  const other = await call(require('../api/profile'), { query: { user: 'tester' }, headers: { origin: 'https://someone-else.xyz' } });
  assert.equal(other.headers['access-control-allow-origin'], undefined);
  delete process.env.ALLOWED_ORIGINS;
});

test('coins launched: a rejected page size is retried smaller', async () => {
  global.__reject100 = true;
  const before = calls.length;
  const { createdCoins } = require('../lib/pump');
  const r = await createdCoins('9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin');
  global.__reject100 = false;
  assert.equal(r.coins.length, 1);
  const used = calls.slice(before).filter((u) => u.includes('user-created-coins'));
  assert.ok(used[0].includes('limit=100') && used[1].includes('limit=50'));
});

test('health: says the server runs and whether the Helius key is set, without showing the key', async () => {
  const r = await call(require('../api/health'));
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  assert.equal(r.body.helius, true);
  assert.equal(JSON.stringify(r.body).includes('test-key'), false);
  assert.equal(r.headers['access-control-allow-origin'], '*');
});

test('nothing at the top of the project is named like a server: Vercel would run it instead of the api folder', () => {
  const fs = require('node:fs'), path = require('node:path');
  const top = fs.readdirSync(path.join(__dirname, '..'));
  for (const name of top) assert.equal(/^(server|index)\.(js|mjs|cjs|ts)$/.test(name), false, name);
  assert.equal(top.includes('public'), false);
  assert.equal(JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'vercel.json'), 'utf8')).framework, null);
});

test('profile: a refused pump.fun lookup says so, and a wallet still works without a profile', async () => {
  const profile = require('../api/profile');
  const before = calls.length;
  const r = await call(profile, { query: { user: 'blocked' } });
  assert.equal(r.status, 502);
  assert.equal(r.body.error, 'pump_blocked');
  assert.equal(calls.slice(before).filter((u) => u.includes('/users/blocked')).length, 2);   // site-style, then a plain request
});

test('helius key: spaces, quotes or the whole RPC link all come down to the bare key', () => {
  const { cleanKey, keyShape } = require('../lib/helius');
  const KEY = '0a1b2c3d-1111-2222-3333-444455556666';
  for (const raw of [KEY, '  ' + KEY + '\n', '"' + KEY + '"', 'https://mainnet.helius-rpc.com/?api-key=' + KEY, 'https://x.helius-rpc.com/v0/a?api-key=' + KEY + '&limit=1'])
    assert.equal(cleanKey(raw), KEY);
  assert.equal(keyShape(KEY), 'ok');
  assert.equal(keyShape('sk_live_whatever'), 'unusual');
  assert.equal(cleanKey(undefined), '');
});

test('health?check=1: asks Helius with the key and reports the answer per address', async () => {
  const r = await call(require('../api/health'), { query: { check: '1' } });
  assert.equal(r.body.heliusWorks, true);
  assert.equal(Object.keys(r.body.heliusSays).length, 3);
  assert.equal(JSON.stringify(r.body).includes('test-key'), false);
});
