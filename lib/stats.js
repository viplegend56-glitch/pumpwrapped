'use strict';
// Counters for the dev page: wraps, fights, leaderboard entries, and an estimate of the Helius
// credits the server spent (Helius's own dashboard has the real figure). Each counter keeps a
// total and one per day, and the daily ones expire after 40 days. Without a database, nothing.

const store = require('./store');

const NAMES = ['wraps', 'fights', 'ranked', 'credits', 'counted'];       // counted: fights on the fight leaderboard
const day = (t) => new Date(t || Date.now()).toISOString().slice(0, 10);

async function bump(name, by) {
  if (!store.ready() || !NAMES.includes(name) || !(by > 0)) return;
  const k = 'pw:n:' + name, d = k + ':' + day();
  try { await store.pipe([['INCRBY', k, Math.round(by)], ['INCRBY', d, Math.round(by)], ['EXPIRE', d, 40 * 86400]], 2500); } catch (_) {}
}

// -> { wraps: { today, week, month, total }, ... }
async function read() {
  const days = [];
  for (let i = 0; i < 30; i++) days.push(day(Date.now() - i * 86400000));
  const cmds = [];
  NAMES.forEach((n) => { cmds.push(['GET', 'pw:n:' + n]); cmds.push(['MGET'].concat(days.map((d) => 'pw:n:' + n + ':' + d))); });
  const r = await store.pipe(cmds);
  const out = {};
  NAMES.forEach((n, i) => {
    const per = (r[i * 2 + 1] || []).map((v) => Number(v) || 0);
    const sum = (k) => per.slice(0, k).reduce((s, v) => s + v, 0);
    out[n] = { today: per[0] || 0, week: sum(7), month: sum(30), total: Number(r[i * 2]) || 0 };
  });
  return out;
}

// Helius bills getTransactionsForAddress at 10 credits per 100 transactions returned (10 at
// least) and the enhanced-transactions API at 100 credits per call.
const tradeCredits = (scanned) => Math.max(10, Math.ceil((scanned || 0) / 100) * 10);

module.exports = { bump, read, tradeCredits, NAMES };
