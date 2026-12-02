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
  if (url.includes('/users/')) return json({ address: WALLET, username: 'tester', profile_image: 'https://img.example/a.png', followers: 12, following: 3 });
  if (url.includes('user-created-coins')) return json({ coins: [{ mint: MINT, name: 'Mine', symbol: 'MINE', created_timestamp: T * 1000, complete: true, usd_market_cap: 90000, ath_market_cap: 400000 }], count: 1 });
  if (url.includes('/fees/total')) return json({ totalFeesSOL: 1.5 });
  if (url.includes('/fee-sharing/')) return json({ shareholderTotalEarned: { sol: 0.5 } });
  if (url.includes('/coins-v2/')) return json({ mint: MINT, name: 'Mine', symbol: 'MINE', usd_market_cap: 90000, ath_market_cap: 400000, ath_market_cap_timestamp: T * 1000, total_supply: 1e15, complete: true });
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

function call(handler, { query = {}, body } = {}) {
  return new Promise((resolve) => {
    const res = { statusCode: 200, headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(text) { resolve({ status: this.statusCode, body: JSON.parse(text), headers: this.headers }); } };
    handler({ query, body, method: body ? 'POST' : 'GET' }, res);
  });
}

test('profile: username resolves to a wallet with profile, launches and fees', async () => {
  const r = await call(require('../api/profile'), { query: { user: '@tester' } });
  assert.equal(r.status, 200);
  assert.equal(r.body.wallet, WALLET);
  assert.equal(r.body.username, 'tester');
  assert.equal(r.body.created.length, 1);
  assert.equal(r.body.fees.sol, 2);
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

test('tokens: market data, SOL price and pump.fun all-time high', async () => {
  const r = await call(require('../api/tokens'), { body: { mints: [MINT], ath: [MINT] } });
  assert.equal(r.status, 200);
  assert.equal(r.body.solUsd, 150.5);
  assert.equal(r.body.tokens[MINT].symbol, 'MINE');
  assert.equal(r.body.tokens[MINT].mcap, 90000);
  assert.equal(r.body.tokens[MINT].ath, 400000);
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
