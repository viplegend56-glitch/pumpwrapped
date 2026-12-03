'use strict';
// The fight rules in fight.js: shared by the page and the server, so these pin them down.
const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('../fight.js');

const P = (o) => Object.assign({ pnl: 0, wins: 0, closed: 0, best: null, worst: null, rugs: 0, fumble: 0, trades: 0 }, o);

test('a fight: every stat is a round, the right direction wins it, trades are shown but not scored', () => {
  const A = F.side([P({ pnl: 10, wins: 6, closed: 10, best: 5, worst: -1, rugs: 1, fumble: 100, trades: 900 })]);
  const B = F.side([P({ pnl: 2, wins: 3, closed: 10, best: 9, worst: -4, rugs: 4, fumble: 50, trades: 100 })]);
  const r = F.score(A, B);
  assert.deepEqual(r.rows.map((x) => [x.key, x.win]), [['money', 0], ['win', 0], ['best', 1], ['worst', 0], ['rugs', 0], ['fumble', 1], ['trades', -1]]);
  assert.deepEqual(r.score, [4, 2]);
  assert.equal(r.winner, 0);
  assert.equal(r.ko, false);                                   // won by two: on the scorecard
});

test('five rounds clear is a K.O.; level is a draw; equal numbers are nobody’s round', () => {
  const strong = F.side([P({ pnl: 50, wins: 9, closed: 10, best: 20, worst: -0.1, rugs: 0, fumble: 0 })]);
  const weak = F.side([P({ pnl: -5, wins: 1, closed: 10, best: 1, worst: -9, rugs: 7, fumble: 9000 })]);
  const ko = F.score(strong, weak);
  assert.deepEqual(ko.score, [6, 0]); assert.equal(ko.ko, true);
  // fees aren't a round: no row for them at all
  assert.equal(ko.rows.some((x) => x.key === 'fees'), false);
  const same = F.score(strong, strong);
  assert.equal(same.winner, -1); assert.deepEqual(same.score, [0, 0]); assert.equal(same.ko, false);
});

test('a team adds up its players: profit, rugs, fumbles and trades summed, win rate over all its coins, best and worst of anyone', () => {
  const s = F.side([P({ pnl: 1.0004, wins: 1, closed: 4, best: 2, worst: -3, rugs: 1, fumble: 10, trades: 5 }),
    P({ pnl: -0.5, wins: 3, closed: 4, best: 7, worst: -1, rugs: 2, fumble: 5, trades: 7 }), P({ best: null, worst: null })]);
  assert.equal(s.players, 3);
  assert.equal(s.pnl, 0.5);                                    // rounded to the thousandth, as the board keeps it
  assert.equal(s.win, 0.5);                                    // 4 of 8 finished coins
  assert.deepEqual([s.best, s.worst, s.rugs, s.fumble, s.trades], [7, -3, 3, 15, 12]);
});

test('the page’s numbers and the leaderboard’s record of the same wallet score the same', () => {
  const W = { pnl: { sol: 12.34567 }, win: { rate: 0.3, wins: 3, closed: 10 }, best: { pnl: 4.56789 }, worst: { pnl: -2.0001 },
    rugs: { count: 2 }, fumble: { total: 1234.56 }, totals: { fees: 0.12345, trades: 77 } };   // fees are on the wrap but not in a fight
  const entry = { pnl: 12.346, win: 0.3, closed: 10, wins: 3, best: { s: 'X', v: 4.568 }, worst: { s: 'Y', v: -2 }, rugs: 2, fumble: 1235, trades: 77 };
  assert.deepEqual(F.fromWrap(W), F.fromEntry(entry));
  // an older record without wins works them out from the rate
  assert.equal(F.fromEntry(Object.assign({}, entry, { wins: undefined })).wins, 3);
});

test('three or four on their own: a point for the best on each stat, a hit for the worst, standings by points then hits then profit', () => {
  const a = F.side([P({ pnl: 10, wins: 5, closed: 10, best: 5, worst: -1, rugs: 1, fumble: 10 })]);
  const b = F.side([P({ pnl: 3, wins: 2, closed: 10, best: 9, worst: -4, rugs: 5, fumble: 50 })]);
  const c = F.side([P({ pnl: -2, wins: 6, closed: 10, best: 1, worst: -9, rugs: 2, fumble: 5 })]);
  const r = F.ffa([a, b, c]);
  assert.deepEqual(r.rows.slice(0, 6).map((x) => [x.key, x.best, x.worst]),
    [['money', [0], [2]], ['win', [2], [1]], ['best', [1], [2]], ['worst', [0], [2]], ['rugs', [0], [1]], ['fumble', [2], [1]]]);
  assert.deepEqual(r.points, [3, 1, 2]); assert.deepEqual(r.hits, [0, 3, 3]);
  assert.deepEqual(r.order, [0, 2, 1]); assert.equal(r.winner, 0); assert.equal(r.ko, false);
  // level at the top: a point each; everyone level is nobody's round
  const same = F.ffa([a, a, b, c]);
  assert.equal(same.points[0], same.points[1]); assert.ok(same.points[0] > 0);
  assert.equal(same.winner, -1); assert.deepEqual(same.firsts, [0, 1]);
  const flat = F.ffa([a, a, a]);
  assert.deepEqual([flat.points, flat.hits, flat.winner, flat.firsts], [[0, 0, 0], [0, 0, 0], -1, [0, 1, 2]]);
  // five points clear is a K.O.
  const big = F.side([P({ pnl: 99, wins: 9, closed: 10, best: 50, worst: -0.1, fumble: 0 })]);
  const k = F.ffa([big, b, c]);
  assert.equal(k.winner, 0); assert.ok(k.points[0] - k.points[k.order[1]] >= 5); assert.equal(k.ko, true);
});
