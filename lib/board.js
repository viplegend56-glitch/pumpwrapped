'use strict';
// The leaderboard in the database. One record per wallet (what the board shows) and one sorted
// list per category. Wallets removed from the dev page go on a hidden list and stay off.

const store = require('./store');

const INFO = 'pw:lb:info', HIDDEN = 'pw:lb:hidden';
// order: which end of the list is first. rekt reads the profit list from the bottom.
const CATS = {
  pnl: { label: 'Best year', key: 'pw:lb:pnl', asc: false },
  rekt: { label: 'Worst year', key: 'pw:lb:pnl', asc: true },
  fumble: { label: 'Biggest fumble', key: 'pw:lb:fumble', asc: false },
  best: { label: 'Biggest win', key: 'pw:lb:best', asc: false },
  coins: { label: 'Most aped', key: 'pw:lb:coins', asc: false },
  win: { label: 'Win rate', key: 'pw:lb:win', asc: false },
  trades: { label: 'Most trades', key: 'pw:lb:trades', asc: false },
  rugs: { label: 'Most rugs eaten', key: 'pw:lb:rugs', asc: false },
};
const KEYS = Array.from(new Set(Object.values(CATS).map((c) => c.key)));
const WIN_MIN = 20;                      // a win rate counts from 20 finished coins up

const r3 = (n) => Math.round(n * 1000) / 1000;

// A finished wrap -> the record the board keeps.
function summary(W) {
  return {
    w: W.wallet, u: W.profile.username || null, a: W.profile.avatar || null, p: W.persona ? W.persona.name : null,
    pnl: r3(W.pnl.sol), win: Math.round(W.win.rate * 1e4) / 1e4, closed: W.win.closed, wins: W.win.wins,
    best: W.best ? { s: W.best.symbol || null, v: r3(W.best.pnl) } : null,
    worst: W.worst ? { s: W.worst.symbol || null, v: r3(W.worst.pnl) } : null,
    trades: W.totals.trades, coins: W.totals.coins, rugs: W.rugs.count, volume: r3(W.totals.volume), fees: r3(W.totals.fees),
    fumble: W.fumble ? Math.round(W.fumble.total) : 0, at: Date.now(),
    // the biggest fumble: which coin, its market cap when sold, and at the top afterwards
    fum: W.fumble && W.fumble.coin ? { s: W.fumble.coin.symbol || null, at: W.fumble.sale && W.fumble.sale.atMcap ? Math.round(W.fumble.sale.atMcap) : null,
      top: W.fumble.sale && W.fumble.sale.topMcap ? Math.round(W.fumble.sale.topMcap) : null } : null,
  };
}

// The score in each list, or null to leave the wallet out of that one.
function scores(s) {
  return {
    'pw:lb:pnl': s.pnl,
    'pw:lb:best': s.best && s.best.v > 0 ? s.best.v : null,
    'pw:lb:win': s.closed >= WIN_MIN ? Math.round(s.win * 1000) / 10 : null,
    'pw:lb:trades': s.trades > 0 ? s.trades : null,
    'pw:lb:coins': s.coins > 0 ? s.coins : null,
    'pw:lb:rugs': s.rugs > 0 ? s.rugs : null,
    'pw:lb:fumble': s.fumble > 0 ? s.fumble : null,
  };
}

async function isHidden(wallet) { return Number(await store.cmd('SISMEMBER', HIDDEN, wallet)) === 1; }

async function getEntry(wallet) {
  const raw = await store.cmd('HGET', INFO, wallet);
  try { return raw ? JSON.parse(raw) : null; } catch (_) { return null; }
}

// Saves a record and returns where it stands: { pnl: 3, best: null, ... } (1 = first).
async function save(s) {
  const sc = scores(s), cmds = [['HSET', INFO, s.w, JSON.stringify(s)]];
  KEYS.forEach((k) => { cmds.push(sc[k] === null || sc[k] === undefined ? ['ZREM', k, s.w] : ['ZADD', k, sc[k], s.w]); });
  await store.pipe(cmds);
  return ranks(s.w);
}

// Where a wallet stands in every list, and how many wallets each list has.
async function ranks(wallet) {
  const names = Object.keys(CATS);
  const r = await store.pipe(names.map((n) => [CATS[n].asc ? 'ZRANK' : 'ZREVRANK', CATS[n].key, wallet]).concat(names.map((n) => ['ZCARD', CATS[n].key])));
  const out = {}, counts = {};
  names.forEach((n, i) => { out[n] = r[i] === null || r[i] === undefined ? null : Number(r[i]) + 1; counts[n] = Number(r[names.length + i]) || 0; });
  Object.defineProperty(out, 'counts', { value: counts, enumerable: false });
  return out;
}

// The top `n` of a category, hidden wallets left out.
async function top(cat, n) {
  const c = CATS[cat] || CATS.pnl;
  n = Math.max(1, Math.min(100, n || 50));
  const [list, hidden, count] = await store.pipe([
    [c.asc ? 'ZRANGE' : 'ZREVRANGE', c.key, 0, n + 24, 'WITHSCORES'], ['SMEMBERS', HIDDEN], ['ZCARD', c.key]]);
  const skip = new Set(hidden || []);
  const rows = store.pairs(list).filter((p) => !skip.has(p[0])).slice(0, n);
  if (!rows.length) return { rows: [], count: Number(count) || 0 };
  const info = await store.cmd('HMGET', INFO, ...rows.map((p) => p[0]));
  return {
    count: Number(count) || 0,
    rows: rows.map((p, i) => {
      let e = null;
      try { e = info[i] ? JSON.parse(info[i]) : null; } catch (_) {}
      return Object.assign({ w: p[0] }, e || {}, { rank: i + 1, value: p[1] });
    }),
  };
}

// Several wallets' records at once (null where there is none).
async function entries(wallets) {
  if (!wallets.length) return [];
  const raw = await store.cmd('HMGET', INFO, ...wallets);
  return wallets.map((w, i) => { try { return raw && raw[i] ? JSON.parse(raw[i]) : null; } catch (_) { return null; } });
}

/* ---- fights ---- */
// Every wallet's fights: wins, losses, draws, K.O.s, the streak it's on and its best streak, one
// hash each, and four lists. A fight is counted on the server from the leaderboard's own records
// of both sides (fight.js), never from a result sent by the page.
const F = { w: 'pw:fb:w', l: 'pw:fb:l', d: 'pw:fb:d', ko: 'pw:fb:k', cur: 'pw:fb:cur', best: 'pw:fb:best' };
const FCATS = {
  fwins: { label: 'Most wins', key: 'pw:fb:wins' },
  frate: { label: 'Best record', key: 'pw:fb:rate' },
  fko: { label: 'Most K.O.s', key: 'pw:fb:ko' },
  fstreak: { label: 'Longest win streak', key: 'pw:fb:streak' },
};
const FKEYS = Object.values(FCATS).map((c) => c.key);
const FIGHT_MIN = 5;                     // the record list counts from five fights up

async function fightRecords(wallets) {
  if (!wallets.length) return {};
  const names = Object.keys(F);
  const got = await store.pipe(names.map((n) => ['HMGET', F[n], ...wallets]));
  const out = {};
  wallets.forEach((w, i) => { const r = {}; names.forEach((n, j) => { r[n] = Number(got[j] && got[j][i]) || 0; }); out[w] = r; });
  return out;
}
// sides: lists of wallets, two (1v1, 2v2) or three or four of one each. res: { winner: the side
// that won, or -1; firsts: the sides level at the top when nobody won (two sides: both); ko }.
// The winner's players win; level at the top is a draw; everyone else loses.
async function recordFight(sides, res) {
  const cmds = [], all = [].concat(...sides);
  const firsts = res.winner >= 0 ? [res.winner] : (res.firsts && res.firsts.length ? res.firsts : sides.map((_, i) => i));
  sides.forEach((ws, i) => ws.forEach((w) => {
    if (res.winner >= 0 && i === res.winner) { cmds.push(['HINCRBY', F.w, w, 1], ['HINCRBY', F.cur, w, 1]); if (res.ko) cmds.push(['HINCRBY', F.ko, w, 1]); }
    else if (res.winner < 0 && firsts.includes(i)) cmds.push(['HINCRBY', F.d, w, 1], ['HSET', F.cur, w, 0]);
    else cmds.push(['HINCRBY', F.l, w, 1], ['HSET', F.cur, w, 0]);
  }));
  await store.pipe(cmds);
  const recs = await fightRecords(all), lists = [];
  all.forEach((w) => {
    const r = recs[w], n = r.w + r.l + r.d;
    if (r.cur > r.best) { r.best = r.cur; lists.push(['HSET', F.best, w, r.best]); }
    lists.push(r.w > 0 ? ['ZADD', FCATS.fwins.key, r.w, w] : ['ZREM', FCATS.fwins.key, w]);
    lists.push(n >= FIGHT_MIN ? ['ZADD', FCATS.frate.key, Math.round(r.w / n * 1000) / 10, w] : ['ZREM', FCATS.frate.key, w]);
    lists.push(r.ko > 0 ? ['ZADD', FCATS.fko.key, r.ko, w] : ['ZREM', FCATS.fko.key, w]);
    lists.push(r.best > 0 ? ['ZADD', FCATS.fstreak.key, r.best, w] : ['ZREM', FCATS.fstreak.key, w]);
  });
  await store.pipe(lists);
  return recs;
}
// The top `n` of a fight list, with each wallet's record and name.
async function ftop(cat, n) {
  const c = FCATS[cat] || FCATS.fwins;
  n = Math.max(1, Math.min(100, n || 50));
  const [list, hidden, count] = await store.pipe([['ZREVRANGE', c.key, 0, n + 24, 'WITHSCORES'], ['SMEMBERS', HIDDEN], ['ZCARD', c.key]]);
  const skip = new Set(hidden || []);
  const rows = store.pairs(list).filter((p) => !skip.has(p[0])).slice(0, n);
  if (!rows.length) return { rows: [], count: Number(count) || 0 };
  const ws = rows.map((p) => p[0]);
  const [info, recs] = await Promise.all([entries(ws), fightRecords(ws)]);
  return {
    count: Number(count) || 0,
    rows: rows.map((p, i) => {
      const e = info[i] || {};
      return { w: p[0], u: e.u || null, a: e.a || null, p: e.p || null, rank: i + 1, value: p[1], rec: recs[p[0]] };
    }),
  };
}

async function hide(wallet) {
  await store.pipe([['SADD', HIDDEN, wallet], ['HDEL', INFO, wallet]].concat(KEYS.concat(FKEYS).map((k) => ['ZREM', k, wallet])));
}
async function unhide(wallet) { await store.cmd('SREM', HIDDEN, wallet); }
async function overview() {
  const [count, hidden] = await store.pipe([['ZCARD', 'pw:lb:pnl'], ['SMEMBERS', HIDDEN]]);
  return { count: Number(count) || 0, hidden: (hidden || []).slice(0, 200) };
}

module.exports = { CATS, KEYS, WIN_MIN, summary, scores, save, ranks, top, getEntry, entries, isHidden, hide, unhide, overview,
  FCATS, FIGHT_MIN, fightRecords, recordFight, ftop };
