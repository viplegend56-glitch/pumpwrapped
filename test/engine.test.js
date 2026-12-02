'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../public/engine.js');
const sample = require('../public/sample.js');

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

test('transactions outside the year and duplicates are ignored', () => {
  const a = tx(0, -1, [['A', 1000]], 0);
  const old = { s: 'old', t: Date.UTC(2025, 11, 31) / 1000, l: -5, f: 0, k: [['A', 1]] };
  const W = run([a, a, old], { A: live });
  assert.equal(W.totals.buys, 1);
  near(W.totals.spent, 1);
});

test('fumble: value at the later top of what was sold, minus what was received', () => {
  const sellT = T0 + 100;
  const meta = { name: 'Top', symbol: 'TOP', mcap: 1e6, ath: 5e6, athTs: (sellT + 3600) * 1000, supply: 1e15 };
  const W = run([tx(0, -1, [['Xpump', 1e7]], 0), tx(100, 2, [['Xpump', -1e7]], 0)], { Xpump: meta });
  near(W.fumble.usd, 5e6 * 0.01 - 2 * 100);     // 1% of supply at a $5M top, sold for 2 SOL at $100
  const before = run([tx(0, -1, [['Xpump', 1e7]], 0), tx(100, 2, [['Xpump', -1e7]], 0)], { Xpump: Object.assign({}, meta, { athTs: (sellT - 50) * 1000 }) });
  assert.equal(before.fumble, null);            // the top came before the sell: not a fumble
});

test('fumble candidates: sold pump.fun coins, biggest current value first', () => {
  const agg = E.aggregate([tx(0, -1, [['Apump', 1e6]], 0), tx(9, 1, [['Apump', -1e6]], 0), tx(10, -1, [['Bpump', 5e6]], 0), tx(19, 1, [['Bpump', -5e6]], 0),
    tx(20, -1, [['Cpump', 9e6]], 0), tx(30, -1, [['NotPumpCoin', 9e6]], 0), tx(31, 1, [['NotPumpCoin', -9e6]], 0)], { year: 2026 });
  assert.deepEqual(E.fumbleWanted(agg, { Apump: { mcap: 9e7 }, Bpump: { mcap: 1e4 } }), ['Apump', 'Bpump']);   // C never sold, the last is not a pump.fun mint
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
