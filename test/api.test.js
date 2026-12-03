'use strict';
// Runs the three API routes against canned upstream responses (no network).
const test = require('node:test');
const assert = require('node:assert/strict');

process.env.HELIUS_API_KEY = 'test-key';
const WALLET = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU';
const MINT = 'CzLSujWBLFsSjncfkh59rUFqvafWcY5tzedWJSuypump';
const SIG = (i) => String(i).padStart(4, '1') + 'x'.repeat(84);
const T = Date.UTC(2026, 5, 1) / 1000;
const SERIES = 'Ser1esMintForTests' + 'X'.repeat(22) + 'pump';

const buy = (i) => ({ signature: SIG(i), timestamp: T - i, fee: 5000, feePayer: WALLET, transactionError: null,
  accountData: [
    { account: WALLET, nativeBalanceChange: -1000005000, tokenBalanceChanges: [] },
    { account: 'ata', nativeBalanceChange: 0, tokenBalanceChanges: [{ userAccount: WALLET, tokenAccount: 'ata', mint: MINT, rawTokenAmount: { tokenAmount: '25000000000', decimals: 6 } }] },
  ] });

// pump.fun's profile page carries the user record as JSON with escaped quotes.
const PAGE = '<html>' + 'x'.repeat(30000) + '<script>self.__next_f.push([1,"{\\"serverUser\\":{\\"address\\":\\"' + WALLET +
  '\\",\\"userId\\":\\"abc\\",\\"username\\":\\"pageonly\\",\\"profile_image\\":\\"https://img.example/p.webp\\",\\"following\\":0,\\"followers\\":33,\\"bio\\":null,\\"x_username\\":null,\\"canonical_svm_wallet\\":\\"' + WALLET + '\\"}}"])</script></html>';
const calls = [];
// The same buy as getTransactionsForAddress returns it: raw balances before and after.
const rawBuy = (i, t) => ({ slot: 1000 + i, blockTime: t, transaction: { signatures: [SIG(i)], message: { accountKeys: [WALLET, 'ata', 'pool'] } },
  meta: { err: null, fee: 5000, preBalances: [3000000000, 0, 9], postBalances: [1999995000, 0, 9], loadedAddresses: { writable: [], readonly: [] },
    preTokenBalances: [], postTokenBalances: [{ accountIndex: 1, mint: MINT, owner: WALLET, uiTokenAmount: { amount: '25000000000', decimals: 6, uiAmountString: '25000' } }] } });
const rpcCalls = [];
global.__fastOff = false;
global.fetch = async (url, opts) => {
  url = String(url); calls.push(url);
  const json = (data, status = 200) => ({ ok: status < 400, status, text: async () => JSON.stringify(data) });
  if (opts && opts.method === 'POST' && /helius-rpc\.com\/\?api-key=/.test(url)) {
    const body = JSON.parse(opts.body); rpcCalls.push(body);
    if (global.__fastOff) return json({ jsonrpc: '2.0', id: 'pw', error: { code: -32601, message: 'Method not found' } });
    // what the real Helius does: the token-move filter is refused unless the blocks are finalized
    if (body.params[1].filters.tokenTransfer && (body.params[1].commitment !== 'finalized' || global.__noFilter))
      return json({ jsonrpc: '2.0', id: 'pw', error: { code: -32602, message: 'Invalid params: tokenTransfer filter requires finalized commitment' } });
    const o = body.params[1];
    if (!o.paginationToken) return json({ jsonrpc: '2.0', id: 'pw', result: { data: [rawBuy(1, T - 10), rawBuy(2, T - 20), Object.assign(rawBuy(3, T - 30), { meta: Object.assign({}, rawBuy(3, 0).meta, { err: { InstructionError: [0, 'Custom'] } }) })], paginationToken: '1000:7' } });
    return json({ jsonrpc: '2.0', id: 'pw', result: { data: [rawBuy(4, T - 40)], paginationToken: null } });
  }
  // SOL price history: Kraken answers with one row per day, Coinbase with [time, low, high, open, close, volume]
  if (url.includes('api.kraken.com')) {
    if (global.__noKraken) return json({ error: ['EService:Unavailable'] }, 503);
    const d0 = Date.UTC(2026, 0, 1) / 1000;
    return json({ error: [], result: { SOLUSD: [[d0 - 86400, '99', '99', '99', '99', '99', '1', 1], [d0, '120', '130', '110', '125', '124.5', '1', 1], [d0 + 86400, '125', '130', '120', '128', '0.0', '0', 0], [d0 + 5 * 86400, '70', '71', '69', '70.5', '70.25', '1', 1]], last: d0 } });
  }
  if (url.includes('api.exchange.coinbase.com')) { const d0 = Date.UTC(2026, 0, 1) / 1000; return json(url.includes('start=2026-01-01') ? [[d0 + 86400, 100, 140, 110, 130, 5], [d0, 100, 140, 120, 124, 5]] : []); }
  if (url.includes('/users/ghost')) return json({ message: 'not found' }, 404);
  if (url.includes('/users/blocked') || url.includes('/profile/blocked')) return json({ message: 'forbidden' }, 403);
  if (url.includes('/users/pageonly')) return json({ message: 'forbidden' }, 403);      // the API refuses, the page answers
  // typed in the wrong capitals: the API refuses, and the page has no user in it but names them properly in its title
  if (url.includes('/users/PAGEonly')) return json({ message: 'forbidden' }, 403);
  if (url.includes('/profile/PAGEonly')) return { ok: true, status: 200, text: async () => '<html><head><title>pageonly | Pump</title></head>' + 'x'.repeat(30000) + '</html>' };
  if (url.includes('/profile/pageonly')) return { ok: true, status: 200, text: async () => PAGE };
  if (url.includes('/profile/')) return { ok: true, status: 200, text: async () => '<html>' + 'x'.repeat(30000) + '</html>' };   // a profile page with no user in it
  if (url.includes('/users/')) return json({ address: WALLET, username: 'tester', profile_image: 'https://img.example/a.png', followers: 12, following: 3 });
  if (url.includes('user-created-coins') && global.__reject100 && url.includes('limit=100')) return json({ message: ['limit must not be greater than 50'] }, 400);
  if (url.includes('user-created-coins')) return json({ coins: [{ mint: MINT, name: 'Mine', symbol: 'MINE', created_timestamp: T * 1000, complete: true, usd_market_cap: 90000, ath_market_cap: 400000 }], count: 1 });
  if (url.includes('/balance/summary/')) return json({ success: true, data: { total_value: 7899.76, native_balance: 102.9, sol_price: 71.67, token_count: 36 } });
  if (url.includes('/candles/')) {
    const q = new URL(url).searchParams; const c = (t, high, close) => ({ openTimeMs: t * 1000, open: String(close), high: String(high), low: String(close), close: String(close) });
    // a coin sold on T that ran 50x a hundred days later; its newest daily page starts after the sale
    if (url.includes(SERIES)) {
      const day = (d) => c(T + d * 86400, d === 100 ? 0.06 : d === 120 ? 5 : 0.0012, d === 100 ? 0.05 : 0.001);
      const days = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => day(a + i));
      return json(q.get('to') ? { candles: days(-5, 9), hasOlder: false } : { candles: days(10, 159), hasOlder: true });
    }
    if (url.includes('WICKpump')) return json({ candles: q.get('res') === '1h' ? [c(T - 1800, 0.0011, 0.001), c(T + 1800, 0.5, 0.0012), c(T + 5400, 0.002, 0.0015)] : [], hasOlder: false });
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
  assert.equal(calls.slice(before).filter((u) => u.includes('/users/blocked')).length, 2);   // the API: site-style, then a plain request
  assert.equal(calls.slice(before).filter((u) => u.includes('/profile/blocked')).length, 2);  // then the profile page, both ways
});

test('profile: when the API refuses, the wallet comes from the public profile page instead', async () => {
  const profile = require('../api/profile');
  const r = await call(profile, { query: { user: 'pageonly' } });
  assert.equal(r.status, 200);
  assert.equal(r.body.wallet, WALLET);
  assert.equal(r.body.username, 'pageonly');
  assert.equal(r.body.followers, 33);
  assert.equal(r.body.avatar, 'https://img.example/p.webp');
  // the way that worked goes first next time: one request, straight to the page
  const before = calls.length;
  await call(profile, { query: { user: 'pageonly', raw: '1' } });
  assert.equal(calls.slice(before).filter((u) => u.includes('pageonly')).length, 1);
  // and a name the page doesn't know is "not found", not "blocked"
  assert.equal((await call(profile, { query: { user: 'nobodyhere' } })).status, 404);
});

test('health?lookup=name: shows what every way of finding the wallet answered', async () => {
  const r = await call(require('../api/health'), { query: { lookup: 'pageonly' } });
  assert.deepEqual(Object.keys(r.body.lookup), ['api', 'api-plain', 'page', 'page-plain']);
  assert.equal(r.body.lookup.api.answered, 403);
  assert.equal(r.body.lookup.page.foundWallet, true);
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

test('trades (the fast way): one page of a time window, reduced to the same records as txs', async () => {
  const trades = require('../api/trades');
  const from = Math.floor(Date.UTC(2026, 4, 1) / 1000), to = Math.floor(Date.UTC(2026, 6, 1) / 1000);
  const r = await call(trades, { query: { wallet: WALLET, from: String(from), to: String(to) } });
  assert.equal(r.status, 200);
  assert.equal(r.body.scanned, 3);
  assert.equal(r.body.next, '1000:7');
  assert.equal(r.body.done, false);
  // identical to what the slow way makes of the same buy
  assert.deepEqual(r.body.items[0], { s: SIG(1), t: T - 10, l: -1.000005, f: 0.000005, k: [[MINT, 25000]] });
  assert.deepEqual(r.body.items[2], { s: SIG(3), t: T - 30, l: -0.000005, f: 0.000005, k: [], e: 1 });   // a failed one: just the fee
  const sent = rpcCalls[rpcCalls.length - 1];
  assert.equal(sent.method, 'getTransactionsForAddress');
  assert.deepEqual(sent.params[1].filters.blockTime, { gte: from, lt: to });
  assert.equal(sent.params[1].limit, 1000);
  assert.equal(sent.params[1].transactionDetails, 'full');
  assert.deepEqual(sent.params[1].filters.tokenTransfer, {});           // only transactions that move the wallet's tokens
  await call(trades, { query: { wallet: WALLET, from: String(from), to: String(to), mode: 'all' } });
  assert.equal('tokenTransfer' in rpcCalls[rpcCalls.length - 1].params[1].filters, false);
  assert.match(r.headers['cache-control'], /s-maxage=2592000/);         // a finished window is kept for 30 days
  const two = await call(trades, { query: { wallet: WALLET, from: String(from), to: String(to), token: '1000:7' } });
  assert.equal(two.body.done, true);
  assert.equal(two.body.items.length, 1);
  assert.equal((await call(trades, { query: { wallet: WALLET, token: 'nope' } })).status, 400);
  assert.equal((await call(trades, { query: { wallet: 'x' } })).status, 400);
});

test('trades: the token-move filter is asked for on finalized blocks, and a refusal of it falls back to reading everything', async () => {
  const trades = require('../api/trades');
  const from = Math.floor(Date.UTC(2026, 4, 1) / 1000), to = Math.floor(Date.UTC(2026, 5, 1) / 1000);
  let n = rpcCalls.length;
  assert.equal((await call(trades, { query: { wallet: WALLET, from: String(from), to: String(to) } })).status, 200);
  assert.equal(rpcCalls.length, n + 1);
  assert.equal(rpcCalls[n].params[1].commitment, 'finalized');
  global.__noFilter = true; n = rpcCalls.length;
  const r = await call(trades, { query: { wallet: WALLET, from: String(from), to: String(to) } });
  global.__noFilter = false;
  assert.equal(r.status, 200);
  assert.ok(r.body.items.length > 0);
  assert.equal(rpcCalls.length, n + 2);                                  // asked with the filter, then without
  assert.equal('tokenTransfer' in rpcCalls[n + 1].params[1].filters, false);
});

test('trades: a key that can\u2019t use the fast way gets a clear "use the other way" answer', async () => {
  global.__fastOff = true;
  const r = await call(require('../api/trades'), { query: { wallet: WALLET } });
  global.__fastOff = false;
  assert.equal(r.status, 501);
  assert.equal(r.body.error, 'trades_unavailable');
});

test('reduceRaw: looked-up addresses, wrapped SOL and other people\u2019s balances', () => {
  const { reduceRaw } = require('../lib/helius');
  const WSOL = 'So11111111111111111111111111111111111111112';
  // a sell where the wallet is not the fee payer and sits among the looked-up addresses
  const e = { blockTime: T, transaction: { signatures: ['sigX'], message: { accountKeys: ['payer', 'prog'] } },
    meta: { err: null, fee: 5000, preBalances: [1e9, 1, 2e9], postBalances: [1e9 - 5000, 1, 2.5e9], loadedAddresses: { writable: [WALLET], readonly: [] },
      preTokenBalances: [{ mint: MINT, owner: WALLET, uiTokenAmount: { uiAmountString: '1000' } }, { mint: MINT, owner: 'someone', uiTokenAmount: { uiAmountString: '5' } }, { mint: WSOL, owner: WALLET, uiTokenAmount: { uiAmountString: '0.25' } }],
      postTokenBalances: [{ mint: MINT, owner: 'someone', uiTokenAmount: { uiAmountString: '1005' } }, { mint: WSOL, owner: WALLET, uiTokenAmount: { uiAmountString: '0' } }] } };
  assert.deepEqual(reduceRaw(e, WALLET), { s: 'sigX', t: T, l: 0.25, f: 0, k: [[MINT, -1000]] });   // +0.5 SOL, wrapped SOL down 0.25
  assert.equal(reduceRaw({ transaction: { signatures: ['s'], message: { accountKeys: ['other'] } }, meta: { err: null, fee: 5000, preBalances: [1], postBalances: [1] } }, WALLET), null);
});

test('sol: what SOL cost on each day of the year, from Kraken, or Coinbase when Kraken is down', async () => {
  const sol = require('../api/sol');
  const r = await call(sol);
  assert.equal(r.status, 200);
  assert.equal(r.body.source, 'kraken');
  assert.equal(r.body.days.length, 365);
  assert.deepEqual(r.body.days.slice(0, 7), [124.5, 128, null, null, null, 70.25, null]);   // the day's average; its close when there is none; nothing for a day with no row
  assert.match(r.headers['cache-control'], /s-maxage=1800/);
  // a second server instance with Kraken down
  delete require.cache[require.resolve('../lib/sol')]; delete require.cache[require.resolve('../api/sol')];
  global.__noKraken = true;
  const two = await call(require('../api/sol'));
  global.__noKraken = false;
  assert.equal(two.body.source, 'coinbase');
  assert.deepEqual(two.body.days.slice(0, 3), [122, 120, null]);         // halfway between open and close
});

test('trades: a coin bought with dollars carries the dollar amount, and mode=out asks only for what the wallet sent', async () => {
  const { reduceRaw } = require('../lib/helius');
  const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', USD1 = 'USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB';
  const bal = (mint, n) => ({ mint, owner: WALLET, uiTokenAmount: { uiAmountString: String(n) } });
  const e = { blockTime: T, transaction: { signatures: ['sigU'], message: { accountKeys: [WALLET] } },
    meta: { err: null, fee: 5000, preBalances: [1e9], postBalances: [1e9 - 5000 - 2039280], preTokenBalances: [bal(USDC, 500), bal(USD1, 20)], postTokenBalances: [bal(USDC, 250.5), bal(USD1, 20), bal(MINT, 1000)] } };
  assert.deepEqual(reduceRaw(e, WALLET), { s: 'sigU', t: T, l: -0.00204428, f: 0.000005, k: [[MINT, 1000]], x: 1, u: -249.5 });
  const trades = require('../api/trades');
  const n = rpcCalls.length;
  const r = await call(trades, { query: { wallet: WALLET, mode: 'out' } });
  assert.equal(r.status, 200);
  assert.deepEqual(rpcCalls[n].params[1].filters.tokenTransfer, { direction: 'out' });
  assert.equal(rpcCalls[n].params[1].commitment, 'finalized');
  assert.equal(rpcCalls[n].params[1].filters.tokenAccounts, 'balanceChanged');
});

test('profile: a username typed in the wrong capitals is still found', async () => {
  const before = calls.length;
  const who = await require('../lib/pump').resolveUser('PAGEonly');
  assert.equal(who.wallet, WALLET);
  assert.equal(who.username, 'pageonly');                                 // shown the way pump.fun spells it
  assert.ok(calls.slice(before).some((u) => u.endsWith('/profile/PAGEonly')));
  assert.ok(calls.slice(before).some((u) => u.endsWith('/profile/pageonly')));
  // a name nobody has is still "not found": its page just repeats what was typed
  assert.equal((await call(require('../api/profile'), { query: { user: 'NobodyHere' } })).status, 404);
});

test('tokens: one absurd candle high counts as at most three times where the candle opened or closed', async () => {
  const pump = require('../lib/pump');
  const rows = await pump.peaksFor('WICKpump', [T]);
  assert.deepEqual(rows, [[T, 0.001, 0.0036]]);                           // 3 x 0.0012, not the 0.5 wick
});

test('tokens: the fumble chart is the price from the day of the sale on, the run-up kept, the top capped like the peaks', async () => {
  const before = calls.length;
  const r = await call(require('../api/tokens'), { body: { mints: [], series: { m: SERIES, t: T } } });
  assert.equal(r.status, 200);
  const s = r.body.tokens[SERIES].series;
  assert.equal(s.res, '1d');
  assert.equal(s.pts[0][0], T - 86400);                                  // starts the day before the sale: an older page was read
  assert.ok(calls.slice(before).some((u) => u.includes(SERIES) && u.includes('to=')));
  assert.ok(s.pts.length <= 91 && s.pts.every((p, i) => i === 0 || p[0] > s.pts[i - 1][0]));
  assert.ok(s.pts.some((p) => p[0] === T + 100 * 86400 && p[1] === 0.05), 'the run-up is not skipped');
  assert.deepEqual(s.top, [T + 100 * 86400, 0.06]);                      // the 5.0 print is capped to 3x its close
  const none = await call(require('../api/tokens'), { body: { mints: [], series: { m: 'not a mint', t: T } } });
  assert.deepEqual(none.body.tokens, {});
});
