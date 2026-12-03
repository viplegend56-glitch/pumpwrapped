'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../engine.js');
const sample = require('./sample.js');

const T0 = Date.UTC(2026, 2, 1) / 1000;
let n = 0;
const tx = (dt, sol, coins, fee = 0.001) => ({ s: 'sig' + (n++), t: T0 + dt, l: sol - fee, f: fee, k: coins });
const run = (items, tokens = {}, extra = {}) => E.finalize(E.aggregate(items, { year: 2026 }), tokens, Object.assign({ now: T0 + 86400, solUsd: 100 }, extra));
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);
const live = { name: 'Live', symbol: 'LIVE', mcap: 500000 };
const dead = { name: 'Dead', symbol: 'DEAD', mcap: 4000 };

test('a simple round trip: profit is proceeds minus cost, fees included', () => {
  const W = run([tx(0, -1, [['A', 1000]]), tx(60, 2, [['A', -1000]])], { A: live });
  near(W.pnl.sol, 2 - 0.001 - (1 + 0.001));
  assert.equal(W.totals.trades, 2);
  assert.deepEqual([W.win.wins, W.win.losses], [1, 0]);
  assert.equal(W.best.mint, 'A');
  assert.equal(W.hold.median, 60);
});

test('partial sells use average cost and leave the rest unrealized while the coin is live', () => {
  const W = run([tx(0, -1, [['A', 1000]], 0), tx(10, -3, [['A', 1000]], 0), tx(20, 3, [['A', -1000]], 0)], { A: live });
  near(W.pnl.sol, 3 - 2);            // half the bag cost 2 SOL
  assert.equal(W.win.closed, 0);     // still holding, so not a finished coin
  assert.equal(W.pnl.open, 1);
});

test('holding a dead coin writes the rest off and counts as a rug', () => {
  const W = run([tx(0, -2, [['D', 5000]], 0)], { D: dead });
  near(W.pnl.sol, -2);
  assert.equal(W.rugs.count, 1);
  near(W.rugs.sol, 2);
  assert.deepEqual([W.win.wins, W.win.losses], [0, 1]);
});

test('a coin DexScreener has never heard of is dead; a live one is not a rug', () => {
  const W = run([tx(0, -1, [['M', 10]], 0), tx(5, -1, [['L', 10]], 0), tx(9, 0.1, [['L', -10]], 0)], { M: { missing: true }, L: live });
  assert.equal(W.rugs.count, 1);     // M only: L lost 90% but the coin is alive
  near(W.pnl.sol, -1 - 0.9);
});

test('airdropped coins are not profit when sold', () => {
  const W = run([tx(0, 0, [['F', 1000]], 0.000005), tx(30, 5, [['F', -1000]], 0)], { F: live });
  near(W.pnl.sol, 0);
  assert.equal(W.totals.sells, 1);
  assert.equal(W.win.closed, 0);
});

test('coins moved out of the wallet leave without a win or a loss', () => {
  const W = run([tx(0, -1, [['A', 1000]], 0), tx(10, 0, [['A', -1000]], 0.000005)], { A: dead });
  near(W.pnl.sol, 0);
  assert.equal(W.rugs.count, 0);
});

test('stablecoin swaps, multi-coin swaps and failed transactions are not trades', () => {
  const W = run([
    tx(0, -1, [['A', 1000]], 0),
    Object.assign(tx(5, -1, [['B', 10]], 0), { x: 1 }),
    tx(6, -1, [['B', 10], ['C', 10]], 0),
    { s: 'failed', t: T0 + 7, l: -0.002, f: 0.002, k: [], e: 1 },
  ], { A: live });
  assert.equal(W.totals.trades, 1);
  assert.equal(W.totals.failed, 1);
  assert.equal(W.totals.skipped, 2);
  near(W.totals.fees, 0.002);
});

test('a coin bought and sold for dollars is a trade, counted in SOL at each day\u2019s SOL price', () => {
  // 1 March 2026 is day 59 of the year. SOL costs $200 that day and $100 two days later.
  const solDay = new Array(365).fill(null); solDay[59] = 200; solDay[61] = 100;
  const usd = (dt, dollars, coins, sol = 0) => Object.assign(tx(dt, sol, coins, 0), { x: 1, u: dollars });
  const items = [
    usd(0, -1000, [['A', 500]]),                    // bought for $1,000 = 5 SOL
    usd(86400 + 10, 600, [['A', -250]]),            // next day has no price: the day before is used, $600 = 3 SOL
    usd(2 * 86400 + 10, 400, [['A', -250]], 0.5),   // $400 = 4 SOL at $100, plus 0.5 SOL that came with it
    Object.assign(tx(20, 0, [['B', 10]], 0), { x: 1 }),          // an older record with no dollar amount: left out
  ];
  const W = E.finalize(E.aggregate(items, { year: 2026, solDay }), { A: live }, { now: T0 + 3 * 86400, solUsd: 100 });
  assert.deepEqual([W.totals.buys, W.totals.sells, W.totals.stable, W.totals.skipped], [1, 2, 3, 1]);
  near(W.totals.spent, 5);
  near(W.totals.got, 3 + 4.5);
  near(W.pnl.sol, 7.5 - 5);
  // without the price list nothing changes from before: dollar trades are left out
  const old = run(items, { A: live });
  assert.deepEqual([old.totals.trades, old.totals.skipped, old.totals.stable], [0, 4, 0]);
});

test('a coin that moves to a new address 1:1 takes its cost with it', () => {
  // Bought OLD for 1 SOL, OLD was converted into NEW (same amount, only rent and fee), NEW sold for 3 SOL.
  const W = run([tx(0, -1, [['OLD', 1000]], 0), tx(60, -0.002, [['OLD', -1000], ['NEW', 1000]], 0), tx(120, 3, [['NEW', -1000]], 0)],
    { OLD: { missing: true }, NEW: live });
  near(W.pnl.sol, 2);                // not -1 (OLD written off) + 0 (NEW sold "for free")
  assert.equal(W.rugs.count, 0);
  assert.equal(W.best.mint, 'NEW');
  assert.equal(W.totals.swaps, 1);
  assert.equal(W.totals.skipped, 0);
});

test('a speck of a second coin in a trade is ignored, the trade still counts', () => {
  const W = run([tx(0, -1, [['A', 1000], ['DUST', 0.00000002]], 0), tx(60, 2, [['A', -1000], ['DUST', -0.00000001]], 0)], { A: live });
  assert.deepEqual([W.totals.buys, W.totals.sells, W.totals.skipped], [1, 1, 0]);
  near(W.pnl.sol, 1);
});

test('a sale comes out of the whole bag: the free part of it is not profit, the paid part is', () => {
  // 1,000 came in for free (from before the year), 1,000 bought for 1 SOL, half the bag sold for 4 SOL:
  // 500 paid-for coins (cost 0.5) sold for 2 SOL = +1.5, the other 2 SOL came from the free coins.
  const items = [tx(0, -0.000005, [['A', 1000]], 0.000005), tx(10, -1, [['A', 1000]], 0), tx(20, 4, [['A', -1000]], 0)];
  near(run(items, { A: live }).pnl.sol, 1.5);
  // and when the coin then dies, the 500 paid-for coins still held are a loss
  near(run(items, { A: dead }).pnl.sol, 1.5 - 0.5);
  // selling the rest later: every paid-for coin is accounted for exactly once
  near(run(items.concat([tx(30, 4, [['A', -1000]], 0)]), { A: dead }).pnl.sol, 1.5 + 1.5);
});

test('transactions outside the year and duplicates are ignored', () => {
  const a = tx(0, -1, [['A', 1000]], 0);
  const old = { s: 'old', t: Date.UTC(2025, 11, 31) / 1000, l: -5, f: 0, k: [['A', 1]] };
  const W = run([a, a, old], { A: live });
  assert.equal(W.totals.buys, 1);
  near(W.totals.spent, 1);
});

test('left on the table: coins sold x (later peak price - price at the sale)', () => {
  const sellT = T0 + 100;
  const meta = { name: 'Top', symbol: 'TOP', mcap: 1e6, peaks: [[sellT, 0.00002, 0.0005]] };
  const items = () => [tx(0, -1, [['Xpump', 1e7]], 0), Object.assign(tx(100, 2, [['Xpump', -1e7]], 0), { t: sellT })];
  const W = run(items(), { Xpump: meta });
  near(W.fumble.usd, 1e7 * (0.0005 - 0.00002));
  near(W.fumble.soldUsd, 200);
  near(W.fumble.total, W.fumble.usd);
  assert.equal(W.fumble.coins, 1);
  const flat = run(items(), { Xpump: Object.assign({}, meta, { peaks: [[sellT, 0.00002, 0.00002]] }) });
  assert.equal(flat.fumble, null);            // never traded higher after the sale: nothing left behind
});

test('left on the table skips a single sale of more than a tenth of a pump.fun coin\u2019s supply', () => {
  const t = T0 + 100;
  const W = run([tx(0, -1, [['Zpump', 4e8]], 0), tx(100, 2, [['Zpump', -4e8]], 0)],
    { Zpump: { name: 'Z', symbol: 'Z', mcap: 5e6, peaks: [[t, 0.00001, 0.01]] } });
  assert.equal(W.fumble, null);
});

test('fumble candidates: sold pump.fun coins with their sell times, biggest current value first', () => {
  const agg = E.aggregate([tx(0, -1, [['Apump', 1e6]], 0), tx(9, 1, [['Apump', -1e6]], 0), tx(10, -1, [['Bpump', 5e6]], 0), tx(19, 1, [['Bpump', -5e6]], 0),
    tx(20, -1, [['Cpump', 9e6]], 0), tx(30, -1, [['NotPumpCoin', 9e6]], 0), tx(31, 1, [['NotPumpCoin', -9e6]], 0)], { year: 2026 });
  const want = E.fumbleWanted(agg, { Apump: { mcap: 9e7 }, Bpump: { mcap: 1e4 } });
  assert.deepEqual(want.map((w) => w.m), ['Apump', 'Bpump']);   // C never sold, the last is not a pump.fun mint
  assert.deepEqual(want[0].s, [T0 + 9]);
});

test('the sample year produces a complete wrap', () => {
  const s = sample(2026);
  const W = run(s.items, s.tokens, { profile: s.profile, solUsd: s.solUsd, now: s.now });
  assert.ok(W.totals.trades > 300);
  assert.ok(W.best && W.worst && W.aped && W.fumble && W.dev);
  assert.equal(W.time.calendar.length, 365);
  assert.equal(W.time.calendar.reduce((a, b) => a + b, 0), W.totals.trades);
  near(W.pnl.months.reduce((a, b) => a + b, 0), W.pnl.sol, 1e-6);
  assert.ok(E.PERSONAS[W.persona.id]);
  assert.equal(W.win.wins + W.win.losses, W.win.closed);
});

test('the year as a line: one point a week up to now, adding up to the year’s profit; best and worst month', () => {
  const s = sample(2026);
  const W = run(s.items, s.tokens, { profile: s.profile, solUsd: s.solUsd, now: s.now });
  const today = new Date(s.now * 1000), days = Math.round((Date.UTC(2026, today.getMonth(), today.getDate()) - Date.UTC(2026, 0, 1)) / 864e5) + 1;
  assert.equal(W.pnl.weeks.length, Math.ceil(days / 7));
  near(W.pnl.weeks[W.pnl.weeks.length - 1], W.pnl.sol, 0.002);
  assert.equal(W.pnl.peak.sol, Math.max(...W.pnl.weeks));
  assert.equal(W.pnl.low.sol, Math.min(...W.pnl.weeks));
  assert.equal(W.pnl.bestMonth.sol, Math.max(...W.pnl.months));
  assert.equal(W.pnl.worstMonth.sol, Math.min(...W.pnl.months));
  // coins lived in: biggest SOL through them first, each with its volume
  const v = W.top.volume.map((c) => c.vol);
  assert.ok(v.length === 5 && v.every((x, i) => i === 0 || x <= v[i - 1]));
  assert.ok(W.hold.quick >= 0 && W.hold.quick <= 1);
});

test('a year with no green month has no best month, and a past year’s line runs to December', () => {
  const W = run([tx(43200, -1, [['A', 1000]], 0), tx(43260, 0.5, [['A', -1000]], 0)], { A: live }, { now: Date.UTC(2027, 5, 1) / 1000 });   // midday on 1 March, in any time zone
  assert.equal(W.pnl.bestMonth, null);
  assert.equal(W.pnl.worstMonth.month, 2);
  assert.equal(W.pnl.weeks.length, 53);
  near(W.pnl.weeks[52], W.pnl.sol, 0.002);
});

test('the biggest fumble keeps its biggest sale: when, the price then and at the top, and the market caps', () => {
  const t1 = T0 + 100, t2 = T0 + 200;
  const meta = { name: 'Top', symbol: 'TOP', mcap: 1e6, price: 0.001, peaks: [[t1, 0.00002, 0.0005], [t2, 0.0001, 0.0002]] };
  const W = run([tx(0, -1, [['Xpump', 2e7]], 0), Object.assign(tx(100, 2, [['Xpump', -1e7]], 0), { t: t1 }), Object.assign(tx(200, 2, [['Xpump', -1e7]], 0), { t: t2 })], { Xpump: meta });
  assert.equal(W.fumble.sale.t, t1);
  near(W.fumble.sale.at, 0.00002); near(W.fumble.sale.top, 0.0005);
  near(W.fumble.sale.atMcap, 0.00002 * 1e9); near(W.fumble.sale.topMcap, 0.0005 * 1e9);
  // not a pump.fun coin: supply comes from today's market cap over today's price
  const other = run([tx(0, -1, [['Other', 1e3]], 0), Object.assign(tx(100, 2, [['Other', -1e3]], 0), { t: t1 })],
    { Other: { name: 'O', symbol: 'O', mcap: 5e6, price: 0.5, peaks: [[t1, 0.1, 0.4]] } });
  near(other.fumble.sale.topMcap, 0.4 * 1e7);
});
