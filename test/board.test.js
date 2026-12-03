'use strict';
// The leaderboard, the dev page and the settings they share, against a fake database that answers
// like Upstash's REST API, and canned Helius, pump.fun, DexScreener and Kraken answers (no network).
const test = require('node:test');
const assert = require('node:assert/strict');

process.env.HELIUS_API_KEY = 'test-key';
process.env.KV_REST_API_URL = 'https://fake-redis.test';
process.env.KV_REST_API_TOKEN = 'redis-token';
process.env.SELF_URL = 'https://self.test';
process.env.RANK_PER_HOUR = '4';
const WALLET = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU';
const OTHER = 'Be24Gbf5KisDk1LcWWZsBn8dvB816By7YzYF5zWZnRR6';
const BIG = 'HN7cABqLq46Es1jh92dQQisAq662SmxELLLsHHe4YWrH';
const MINT = 'CzLSujWBLFsSjncfkh59rUFqvafWcY5tzedWJSuypump';
const CA = 'So1aNaCoinAddressForTestsXXXXXXXXXXXXXXpump'.slice(0, 44);
const T = Date.UTC(2026, 2, 10) / 1000;

const { answer: redisAnswer } = require('./fake-redis');

// --- canned answers ------------------------------------------------------------------------------
const bal = (owner, mint, n) => ({ mint, owner, uiTokenAmount: { uiAmountString: String(n) } });
const raw = (sig, t, sol, tok) => ({ slot: 1, blockTime: t, transaction: { signatures: [sig], message: { accountKeys: [WALLET] } },
  meta: { err: null, fee: 5000, preBalances: [10e9], postBalances: [10e9 + sol * 1e9 - 5000], loadedAddresses: { writable: [], readonly: [] },
    preTokenBalances: tok < 0 ? [bal(WALLET, MINT, -tok)] : [], postTokenBalances: tok > 0 ? [bal(WALLET, MINT, tok)] : [] } });
const YEAR_TXS = [raw('sigBuy', T, -1, 1000), raw('sigSell', T + 3600, 3, -1000)];
const json = (data, status = 200) => ({ ok: status < 400, status, text: async () => JSON.stringify(data) });
const trades = require('../api/trades');
const fetchLog = [];

global.fetch = async (url, opts = {}) => {
  url = String(url); fetchLog.push(url);
  if (url.startsWith('https://fake-redis.test/pipeline')) {
    assert.equal(opts.headers.authorization, 'Bearer redis-token');
    return redisAnswer(url, opts);
  }
  if (url.startsWith('https://self.test/api/trades')) {          // the server reading through its own API
    const u = new URL(url), req = { query: Object.fromEntries(u.searchParams), headers: opts.headers || {}, method: 'GET' };
    return new Promise((resolve) => {
      const res = { statusCode: 200, headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(text) { resolve({ ok: this.statusCode < 400, status: this.statusCode, text: async () => text }); } };
      trades(req, res);
    });
  }
  if (opts.method === 'POST' && /helius-rpc\.com/.test(url)) {
    const body = JSON.parse(opts.body), o = body.params[1], w = body.params[0];
    if (w === BIG) return json({ jsonrpc: '2.0', id: 'pw', result: { data: Array.from({ length: 1000 }, (_, i) => raw('big' + o.filters.blockTime.lt + '-' + (o.paginationToken || '') + i, o.filters.blockTime.lt - 1 - i, -0.01, 5)), paginationToken: '9:' + (Number((o.paginationToken || '0:0').split(':')[1]) + 1) } });
    const data = w === WALLET ? YEAR_TXS.filter((x) => x.blockTime >= o.filters.blockTime.gte && x.blockTime < o.filters.blockTime.lt) : [];
    return json({ jsonrpc: '2.0', id: 'pw', result: { data, paginationToken: null } });
  }
  if (url.includes('/users/')) return json({ message: 'not found' }, 404);
  if (url.includes('/profile/')) return { ok: true, status: 200, text: async () => '<html>' + 'x'.repeat(30000) + '</html>' };
  if (url.includes('user-created-coins')) return json({ coins: [], count: 0 });
  if (url.includes('/candles/')) return json({ candles: [], hasOlder: false });
  if (url.includes('api.kraken.com')) return json({ error: [], result: { SOLUSD: [[Date.UTC(2026, 0, 1) / 1000, '150', '150', '150', '150', '150', '1', 1]] } });
  if (url.includes('So11111111111111111111111111111111111111112')) return json([{ baseToken: { address: 'So11111111111111111111111111111111111111112' }, priceUsd: '150', liquidity: { usd: 1e7 } }]);
  if (url.includes('dexscreener')) return json([
    { baseToken: { address: MINT, name: 'Mine', symbol: 'MINE' }, marketCap: 90000, priceUsd: '0.00009', liquidity: { usd: 20000 } },
    { baseToken: { address: CA, name: 'Pump Wrapped', symbol: 'PWRAP' }, marketCap: 250000, priceUsd: '0.00025', liquidity: { usd: 30000 } }]);
  return json({}, 404);
};

function call(handler, { query = {}, body, method, headers = {} } = {}) {
  return new Promise((resolve) => {
    const res = { statusCode: 200, headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(text) { resolve({ status: this.statusCode, body: text ? JSON.parse(text) : null, headers: this.headers }); } };
    handler({ query, body, headers, method: method || (body ? 'POST' : 'GET') }, res);
  });
}
const admin = require('../api/admin');
const auth = (p) => ({ authorization: 'Bearer ' + p, 'x-forwarded-for': '9.9.9.9' });

test('config: everything off until the dev page sets it; the leaderboard is on once a database is connected', async () => {
  const r = await call(require('../api/config'));
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.coin, { ca: '', symbol: '' });
  assert.equal(r.body.banner, null);
  assert.equal(r.body.paused, false);
  assert.equal(r.body.leaderboard, true);
  assert.match(r.headers['cache-control'], /s-maxage=60/);
});

test('dev page: no password set, a wrong one, then locked after eight tries', async () => {
  delete process.env.ADMIN_PASSWORD;
  assert.equal((await call(admin, { headers: auth('x') })).body.error, 'no_password');
  process.env.ADMIN_PASSWORD = 'short';
  assert.equal((await call(admin, { headers: auth('short') })).body.error, 'weak_password');
  process.env.ADMIN_PASSWORD = 'correct horse battery';
  const lock = { authorization: 'Bearer nope', 'x-forwarded-for': '6.6.6.6' };
  for (let i = 0; i < 8; i++) assert.equal((await call(admin, { headers: lock })).status, 401);
  const locked = await call(admin, { headers: { authorization: 'Bearer correct horse battery', 'x-forwarded-for': '6.6.6.6' } });
  assert.equal(locked.status, 429);                                         // even with the right password, for 15 minutes
  const ok = await call(admin, { headers: auth('correct horse battery') }); // another address is fine
  assert.equal(ok.status, 200);
  assert.equal(ok.body.setup.store, true);
  assert.equal(JSON.stringify(ok.body).includes('correct horse'), false);  // the password never comes back
});

test('dev page: the CA is checked, the ticker filled in from DexScreener, and the site picks it up', async () => {
  const H = auth('correct horse battery');
  const bad = await call(admin, { headers: H, body: { action: 'settings', ca: 'not-an-address' } });
  assert.equal(bad.status, 400); assert.equal(bad.body.field, 'ca');
  assert.equal((await call(admin, { headers: H, body: { action: 'settings', x: 'https://evil.example/x' } })).body.field, 'x');
  const r = await call(admin, { headers: H, body: { action: 'settings', ca: CA, symbol: '', x: 'https://x.com/pumpwrapped', banner: 'Coin is live', bannerLink: 'https://pump.fun' } });
  assert.equal(r.status, 200);
  assert.equal(r.body.settings.symbol, 'PWRAP');
  assert.deepEqual(r.body.coin, { found: true, name: 'Pump Wrapped', symbol: 'PWRAP', mcap: 250000 });
  require('../lib/settings')._reset();
  const cfg = await call(require('../api/config'));
  assert.deepEqual(cfg.body.coin, { ca: CA, symbol: 'PWRAP' });
  assert.deepEqual(cfg.body.banner, { text: 'Coin is live', link: 'https://pump.fun/' });
  assert.equal(cfg.body.links.x, 'https://x.com/pumpwrapped');
});

test('pause: new reads stop with a clear answer, and start again', async () => {
  const H = auth('correct horse battery'), settings = require('../lib/settings');
  await call(admin, { headers: H, body: { action: 'settings', paused: true } }); settings._reset();
  const r = await call(trades, { query: { wallet: WALLET } });
  assert.equal(r.status, 503); assert.equal(r.body.error, 'paused');
  await call(admin, { headers: H, body: { action: 'settings', paused: false } }); settings._reset();
  assert.equal((await call(trades, { query: { wallet: WALLET } })).status, 200);
});

test('rank: the server works the year out itself, through its own API, and files it in every list', async () => {
  const before = fetchLog.length;
  const r = await call(require('../api/rank'), { body: { user: WALLET }, headers: { 'x-forwarded-for': '1.1.1.1' } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.fresh, true);
  assert.ok(Math.abs(r.body.entry.pnl - 2) < 0.01, 'profit ' + r.body.entry.pnl);   // bought for 1, sold for 3
  assert.equal(r.body.entry.trades, 2);
  assert.equal(r.body.ranks.pnl, 1);
  assert.equal(r.body.ranks.win, null);                                           // fewer than 20 finished coins
  assert.equal(r.body.ranks.coins, 1);                                            // most aped: on the list from one coin
  assert.equal(r.body.entry.coins, 1);
  assert.deepEqual([r.body.counts.pnl, r.body.counts.coins, r.body.counts.win], [1, 1, 0]);
  const reads = fetchLog.slice(before).filter((u) => u.startsWith('https://self.test/api/trades'));
  assert.ok(reads.length >= 2 && reads.every((u) => u.includes('mode=out') && u.includes('v=4')), 'reads ' + reads.length);
  // again within six hours: the same entry, nothing read
  const n = fetchLog.length;
  const again = await call(require('../api/rank'), { body: { user: WALLET }, headers: { 'x-forwarded-for': '1.1.1.1' } });
  assert.equal(again.body.fresh, false);
  assert.equal(fetchLog.slice(n).filter((u) => u.includes('/api/trades')).length, 0);
});

test('rank: no trades, too many transactions, and too many requests from one address', async () => {
  const rank = require('../api/rank');
  const empty = await call(rank, { body: { user: OTHER }, headers: { 'x-forwarded-for': '2.2.2.2' } });
  assert.equal(empty.status, 422); assert.equal(empty.body.error, 'empty');
  const big = await call(rank, { body: { user: BIG }, headers: { 'x-forwarded-for': '2.2.2.2' } });
  assert.equal(big.status, 422); assert.equal(big.body.error, 'too_big');
  for (let i = 0; i < 2; i++) await call(rank, { body: { user: OTHER }, headers: { 'x-forwarded-for': '2.2.2.2' } });
  const slow = await call(rank, { body: { user: OTHER }, headers: { 'x-forwarded-for': '2.2.2.2' } });
  assert.equal(slow.status, 429); assert.equal(slow.body.error, 'slow_down');
  assert.equal((await call(rank, { method: 'GET' })).status, 405);
});

test('leaderboard: the top of a list, with the record; a wallet taken off stays off', async () => {
  const lb = require('../api/leaderboard');
  const r = await call(lb, { query: { by: 'pnl' } });
  assert.equal(r.status, 200);
  assert.equal(r.body.rows[0].w, WALLET); assert.equal(r.body.rows[0].rank, 1);
  assert.ok(Math.abs(r.body.rows[0].value - 2) < 0.01);
  assert.match(r.headers['cache-control'], /s-maxage=120/);
  assert.equal((await call(lb, { query: { by: 'rekt' } })).body.rows[0].w, WALLET);    // the same list, from the bottom
  assert.equal((await call(lb, { query: { by: 'nonsense' } })).body.by, 'pnl');
  assert.equal((await call(lb, { query: { by: 'coins' } })).body.rows[0].value, 1);
  const H = auth('correct horse battery');
  const hid = await call(admin, { headers: H, body: { action: 'hide', wallet: WALLET } });
  assert.deepEqual(hid.body.board.hidden, [WALLET]);
  assert.equal((await call(lb, { query: { by: 'pnl' } })).body.rows.length, 0);
  const back = await call(require('../api/rank'), { body: { user: WALLET }, headers: { 'x-forwarded-for': '3.3.3.3' } });
  assert.equal(back.status, 403); assert.equal(back.body.error, 'hidden');
  await call(admin, { headers: H, body: { action: 'unhide', wallet: WALLET } });
});

test('counters: wraps and fights from the page, Helius credits from the server', async () => {
  const ev = require('../api/event');
  assert.equal((await call(ev, { query: { t: 'wrap' }, method: 'POST' })).status, 204);
  await call(ev, { query: { t: 'fight' }, method: 'POST' });
  await call(ev, { query: { t: 'anything' }, method: 'POST' });
  const o = await call(admin, { headers: auth('correct horse battery') });
  assert.equal(o.body.stats.wraps.today, 1);
  assert.equal(o.body.stats.fights.total, 1);
  assert.ok(o.body.stats.credits.today >= 10);                  // every Helius call above was counted
  assert.equal(o.body.stats.ranked.total, 1);
  const { tradeCredits } = require('../lib/stats');
  assert.deepEqual([tradeCredits(0), tradeCredits(100), tradeCredits(101), tradeCredits(1000)], [10, 10, 20, 100]);
});

test('dev page check: database and Helius, without showing the key', async () => {
  const r = await call(admin, { headers: auth('correct horse battery'), body: { action: 'check' } });
  assert.equal(r.body.store, 'works');
  assert.equal(JSON.stringify(r.body).includes('test-key'), false);
});

test('board record: the biggest fumble keeps its coin and the market caps at the sale and the top', () => {
  const board = require('../lib/board');
  const W = { wallet: WALLET, profile: { username: 'x', avatar: null }, persona: { name: 'Paper Hands' }, pnl: { sol: 1 }, win: { rate: 0.5, closed: 4 },
    best: null, worst: null, totals: { trades: 9, coins: 3, volume: 4 }, rugs: { count: 0 },
    fumble: { total: 5123.4, coin: { symbol: 'ANSEM' }, sale: { atMcap: 262000.4, topMcap: 4.5e8 } } };
  const s = board.summary(W);
  assert.deepEqual(s.fum, { s: 'ANSEM', at: 262000, top: 450000000 });
  assert.equal(s.fumble, 5123);
  assert.equal(board.summary(Object.assign({}, W, { fumble: null })).fum, null);
});

test('fights: scored on the server from the board’s own records, each line-up counted once a day, with records and four lists', async () => {
  const board = require('../lib/board'), lb = require('../api/leaderboard');
  const id = (c) => ('FightWa11et' + c).padEnd(44, 'x');
  const [W1, W2, W3, W4, NEW] = ['A', 'B', 'C', 'D', 'E'].map(id);
  const rec = (w, o) => Object.assign({ w, u: null, a: null, p: 'The Grinder', pnl: 0, win: 0, closed: 0, wins: 0, best: null, worst: null,
    trades: 10, coins: 3, rugs: 0, volume: 1, fees: 0.1, fumble: 0, at: Date.now() }, o);
  await board.save(rec(W1, { pnl: 50, win: 0.9, wins: 9, closed: 10, best: { s: 'A', v: 20 }, worst: { s: 'B', v: -0.1 }, fees: 0.1 }));
  await board.save(rec(W2, { pnl: -5, win: 0.1, wins: 1, closed: 10, best: { s: 'C', v: 1 }, worst: { s: 'D', v: -9 }, rugs: 7, fumble: 9000, fees: 3 }));
  const H = { 'x-forwarded-for': '7.7.7.7' };
  const r = await call(lb, { body: { a: [W1], b: [W2] }, headers: H });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.counted, true);
  assert.deepEqual(r.body.result, { winner: 0, firsts: [0], score: [6, 0], ko: true });
  assert.deepEqual(r.body.records[W1], { w: 1, l: 0, d: 0, ko: 1, cur: 1, best: 1 });
  assert.deepEqual(r.body.records[W2], { w: 0, l: 1, d: 0, ko: 0, cur: 0, best: 0 });
  // the same two again today, either way round: scored, not counted
  const again = await call(lb, { body: { a: [W2], b: [W1] }, headers: H });
  assert.equal(again.body.counted, false); assert.equal(again.body.result.winner, 1);
  // a team fight counts for every player on it
  await board.save(rec(W3, { pnl: 1, win: 0.5, wins: 5, closed: 10, fees: 0.5 }));
  await board.save(rec(W4, { pnl: 2, win: 0.5, wins: 5, closed: 10, fees: 0.4 }));
  const team = await call(lb, { body: { a: [W1, W3], b: [W2, W4] }, headers: H });
  assert.equal(team.body.counted, true); assert.equal(team.body.result.winner, 0);
  assert.equal(team.body.records[W1].w, 2); assert.equal(team.body.records[W1].best, 2); assert.equal(team.body.records[W3].w, 1);
  // the lists
  const wins = await call(lb, { query: { by: 'fwins' } });
  assert.equal(wins.status, 200); assert.equal(wins.body.rows[0].w, W1); assert.equal(wins.body.rows[0].value, 2);
  assert.deepEqual(wins.body.rows[0].rec, { w: 2, l: 0, d: 0, ko: 2, cur: 2, best: 2 });          // the team fight was a K.O. too
  assert.equal((await call(lb, { query: { by: 'fstreak' } })).body.rows[0].w, W1);
  assert.equal((await call(lb, { query: { by: 'fko' } })).body.rows.length, 2);                // both winners of the team K.O.
  assert.equal((await call(lb, { query: { by: 'frate' } })).body.rows.length, 0);          // nobody has five fights yet
  // what isn't a fight
  assert.equal((await call(lb, { body: { a: [W1], b: [W1] }, headers: H })).status, 400);  // one wallet on both sides
  assert.equal((await call(lb, { body: { a: [W1, W3], b: [W2] }, headers: H })).status, 400);
  assert.equal((await call(lb, { body: { a: [W1, W2, W3], b: [id('F'), id('G'), id('H')] }, headers: H })).status, 400);   // teams are two at most
  assert.equal((await call(lb, { body: { sides: [[W1], [W2], [W3, W4]] }, headers: H })).status, 400);                    // a free-for-all is one each
  assert.equal((await call(lb, { body: { sides: [[W1], [W2], [W3], [W4], [NEW]] }, headers: H })).status, 400);           // four at most
  const nr = await call(lb, { body: { a: [W1], b: [NEW] }, headers: H });
  assert.equal(nr.status, 409); assert.deepEqual(nr.body.missing, [NEW]);
  // a free-for-all: the winner wins, everyone else loses
  const ffa = await call(lb, { body: { sides: [[W2], [W3], [W1]] }, headers: H });
  assert.equal(ffa.status, 200, JSON.stringify(ffa.body)); assert.equal(ffa.body.counted, true);
  assert.equal(ffa.body.result.winner, 2); assert.deepEqual(ffa.body.result.order.slice(0, 1), [2]);
  assert.equal(ffa.body.records[W1].w, 3); assert.equal(ffa.body.records[W2].l, 3); assert.equal(ffa.body.records[W3].l, 1);
  assert.equal((await call(lb, { body: { sides: [[W1], [W3], [W2]] }, headers: H })).body.counted, false);              // the same three, another order
  // level at the top: a draw for the level ones, a loss for the rest
  await board.save(rec(id('L'), { pnl: 5, win: 0.5, wins: 5, closed: 10, fees: 0.5 }));
  await board.save(rec(id('M'), { pnl: 5, win: 0.5, wins: 5, closed: 10, fees: 0.5 }));
  const level = await call(lb, { body: { sides: [[id('L')], [id('M')], [W2]] }, headers: H });
  assert.equal(level.body.result.winner, -1); assert.deepEqual(level.body.result.firsts.slice().sort(), [0, 1]);
  assert.equal(level.body.records[id('L')].d, 1); assert.equal(level.body.records[id('M')].d, 1); assert.equal(level.body.records[W2].l, 4);
  // a wallet taken off the board can't fight on it, and leaves the fight lists
  await call(admin, { headers: auth('correct horse battery'), body: { action: 'hide', wallet: W4 } });
  assert.equal((await call(lb, { body: { a: [W1], b: [W4] }, headers: H })).status, 403);
  assert.equal((await call(lb, { query: { by: 'fwins' } })).body.rows.some((x) => x.w === W4), false);
  await call(admin, { headers: auth('correct horse battery'), body: { action: 'unhide', wallet: W4 } });
});
