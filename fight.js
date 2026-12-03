/* Pump Wrapped fights: the scoring, shared by the page and the server, so the fight leaderboard
   counts exactly what the page shows.
   Two sides (1v1, 2v2): a side is one player or a team of two; a team's numbers are its players'
   added up (profit, rugs, fumbles, trades), its win rate is all its finished coins together,
   and its best and worst trades are the best and worst of anyone on it. Every stat is a round; a
   side that wins by five rounds or more (of six) wins by K.O.
   Three or four players, each on their own (1v1v1, 1v1v1v1): every stat is a round too. The best
   on it scores a point (all of them, when they're level) and the worst takes a hit. Most points
   wins, then the fewest hits taken, then the most profit; a lead of five points or more is a K.O.
   Fees aren't a round in either: paying less only means trading less. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PWFight = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // [key, what the round is, 1 = higher wins, -1 = lower wins, 0 = shown but not scored]
  var ROUNDS = [
    ['money', 'Made more money', 1],
    ['win', 'Better win rate', 1],
    ['best', 'Bigger best trade', 1],
    ['worst', 'Smaller worst trade', 1],
    ['rugs', 'Ate fewer rugs', -1],
    ['fumble', 'Left less on the table', -1],
    ['trades', 'Trades', 0]                    // no fees round: paying less only means trading less
  ];
  var MAX_TEAM = 2, MAX_SIDES = 4, KO_BY = 5;
  var r3 = function (n) { return Math.round((Number(n) || 0) * 1000) / 1000; };

  // One player's numbers, rounded the way the leaderboard keeps them, from a finished wrap...
  function fromWrap(W) {
    return {
      pnl: r3(W.pnl.sol), wins: W.win.wins || 0, closed: W.win.closed || 0,
      best: W.best ? r3(W.best.pnl) : null, worst: W.worst ? r3(W.worst.pnl) : null,
      rugs: W.rugs.count || 0, fumble: W.fumble ? Math.round(W.fumble.total) : 0,
      trades: W.totals.trades || 0
    };
  }
  // ...or from the leaderboard's record of it (lib/board.js summary).
  function fromEntry(e) {
    return {
      pnl: r3(e.pnl), wins: e.wins != null ? e.wins : Math.round((e.win || 0) * (e.closed || 0)), closed: e.closed || 0,
      best: e.best ? r3(e.best.v) : null, worst: e.worst ? r3(e.worst.v) : null,
      rugs: e.rugs || 0, fumble: Math.round(e.fumble || 0), trades: e.trades || 0
    };
  }
  // A side's numbers from its players'.
  function side(list) {
    var s = { players: list.length, pnl: 0, wins: 0, closed: 0, best: null, worst: null, rugs: 0, fumble: 0, trades: 0 };
    list.forEach(function (p) {
      s.pnl += p.pnl; s.wins += p.wins; s.closed += p.closed; s.rugs += p.rugs; s.fumble += p.fumble; s.trades += p.trades;
      if (p.best != null && (s.best == null || p.best > s.best)) s.best = p.best;
      if (p.worst != null && (s.worst == null || p.worst < s.worst)) s.worst = p.worst;
    });
    s.pnl = r3(s.pnl);
    s.win = s.closed ? Math.round(s.wins / s.closed * 1e6) / 1e6 : 0;
    return s;
  }
  function value(s, key) {
    switch (key) {
      case 'money': return s.pnl;
      case 'win': return s.win;
      case 'best': return s.best == null ? 0 : s.best;
      case 'worst': return s.worst == null ? 0 : s.worst;
      case 'rugs': return s.rugs;
      case 'fumble': return s.fumble;
      case 'trades': return s.trades;
    }
    return 0;
  }
  // Two sides -> every round, the score, the winner (0, 1, or -1 for a draw) and whether it's a K.O.
  function score(A, B) {
    var sc = [0, 0];
    var rows = ROUNDS.map(function (r) {
      var va = value(A, r[0]), vb = value(B, r[0]);
      var win = r[2] === 0 || va === vb ? -1 : ((va > vb) === (r[2] > 0) ? 0 : 1);
      if (win >= 0) sc[win]++;
      return { key: r[0], label: r[1], va: va, vb: vb, scored: r[2] !== 0, win: win };
    });
    var winner = sc[0] === sc[1] ? -1 : sc[0] > sc[1] ? 0 : 1;
    return { rows: rows, score: sc, winner: winner, ko: winner >= 0 && sc[winner] - sc[1 - winner] >= KO_BY };
  }

  // Three or four sides -> every round (each one's number, who was best and who was worst), the
  // points, the hits, the standings (best first), the winner (-1 when the top is level, with the
  // level ones in firsts) and whether it's a K.O.
  function ffa(list) {
    var pts = list.map(function () { return 0; }), hits = list.map(function () { return 0; });
    var rows = ROUNDS.map(function (r) {
      var vals = list.map(function (s) { return value(s, r[0]); }), row = { key: r[0], label: r[1], vals: vals, best: [], worst: [], scored: r[2] !== 0 };
      if (!r[2]) return row;
      var good = function (x, y) { return r[2] > 0 ? x > y : x < y; };
      var top = vals.reduce(function (b, v) { return good(v, b) ? v : b; }), low = vals.reduce(function (b, v) { return good(b, v) ? v : b; });
      if (top === low) return row;                                       // everyone level: nobody's round
      vals.forEach(function (v, i) { if (v === top) row.best.push(i); if (v === low) row.worst.push(i); });
      row.best.forEach(function (i) { pts[i]++; });                      // level at the top: a point each
      row.worst.forEach(function (i) { hits[i]++; });
      return row;
    });
    var key = function (i) { return [pts[i], -hits[i], list[i].pnl]; };
    var order = list.map(function (s, i) { return i; }).sort(function (a, b) { return pts[b] - pts[a] || hits[a] - hits[b] || list[b].pnl - list[a].pnl || a - b; });
    var same = function (a, b) { var x = key(a), y = key(b); return x[0] === y[0] && x[1] === y[1] && x[2] === y[2]; };
    var firsts = order.filter(function (i) { return same(i, order[0]); });
    var winner = firsts.length > 1 ? -1 : order[0];
    return { rows: rows, points: pts, hits: hits, order: order, firsts: firsts, winner: winner, ko: winner >= 0 && pts[order[0]] - pts[order[1]] >= KO_BY };
  }

  return { ROUNDS: ROUNDS, MAX_TEAM: MAX_TEAM, MAX_SIDES: MAX_SIDES, KO_BY: KO_BY, fromWrap: fromWrap, fromEntry: fromEntry, side: side, score: score, ffa: ffa };
});
