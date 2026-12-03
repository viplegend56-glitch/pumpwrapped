'use strict';
// GET  /api/leaderboard?by=pnl|rekt|fumble|best|coins|win|trades|rugs     (years)
//      /api/leaderboard?by=fwins|frate|fko|fstreak                        (fights)
//   -> { by, label, count, rows: [{ rank, w, u, a, p, value, ... }] }       the top 50, cached two minutes
// POST /api/leaderboard  { sides: [[wallet], [wallet], ...] }              a fight: 1v1, 2v2, 1v1v1 or 1v1v1v1
//   (or { a: [...], b: [...] } for two sides)
//   -> { counted, result: { winner, firsts, score | points, ko }, records: { wallet: { w, l, d, ko, cur, best } } }
// A fight is scored here from the leaderboard's own records of every player (which the server
// worked out from the chain), with the same rules as the page (fight.js), so nobody can post a
// made-up result. The page ranks every player first, so they all have a record. The same line-up
// counts once a day, and one address can count 40 fights an hour.

const crypto = require('crypto');
const { send, cors, WALLET_RE } = require('../lib/http');
const store = require('../lib/store');
const board = require('../lib/board');
const settings = require('../lib/settings');
const stats = require('../lib/stats');
const FIGHT = require('../fight.js');

const PER_HOUR = Number(process.env.FIGHT_PER_HOUR) || 40;
const ipOf = (req) => String((req.headers && (req.headers['x-forwarded-for'] || req.headers['x-real-ip'])) || 'unknown').split(',')[0].trim().slice(0, 60);

async function recordFight(req, res) {
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (_) { body = null; } }
  const list = (x) => (Array.isArray(x) ? x.map((w) => String(w || '').trim()) : []);
  const sides = body && Array.isArray(body.sides) ? body.sides.map(list) : [list(body && body.a), list(body && body.b)];
  const all = [].concat(...sides), n = sides[0] ? sides[0].length : 0;
  // two sides of one or two each, or three or four players on their own
  const shape = sides.length === 2 ? n >= 1 && n <= FIGHT.MAX_TEAM && sides[1].length === n : sides.length <= FIGHT.MAX_SIDES && sides.length >= 3 && sides.every((x) => x.length === 1);
  if (!shape || !all.every((w) => WALLET_RE.test(w)) || new Set(all).size !== all.length) return send(res, 400, { error: 'bad_input' });
  if ((await settings.get()).paused) return send(res, 503, { error: 'paused' });
  const hour = Math.floor(Date.now() / 3600e3), ip = ipOf(req);
  const [used] = await store.pipe([['INCR', 'pw:rl:fight:' + ip + ':' + hour], ['EXPIRE', 'pw:rl:fight:' + ip + ':' + hour, 3700]]);
  if (Number(used) > PER_HOUR) return send(res, 429, { error: 'slow_down' });

  const hidden = await store.pipe(all.map((w) => ['SISMEMBER', 'pw:lb:hidden', w]));
  if (hidden.some((x) => Number(x) === 1)) return send(res, 403, { error: 'hidden' });
  const recs = await board.entries(all);
  const missing = all.filter((w, i) => !recs[i]);
  if (missing.length) return send(res, 409, { error: 'not_ranked', missing });

  const side = (ws) => FIGHT.side(ws.map((w) => FIGHT.fromEntry(recs[all.indexOf(w)])));
  let result;
  if (sides.length === 2) { const r = FIGHT.score(side(sides[0]), side(sides[1])); result = { winner: r.winner, firsts: r.winner < 0 ? [0, 1] : [r.winner], score: r.score, ko: r.ko }; }
  else { const r = FIGHT.ffa(sides.map(side)); result = { winner: r.winner, firsts: r.firsts, points: r.points, order: r.order, ko: r.ko }; }
  // The same line-up (in any order) counts once a day.
  const key = sides.map((x) => x.slice().sort().join(',')).sort().join('|');
  const fresh = await store.cmd('SET', 'pw:fb:pair:' + crypto.createHash('sha1').update(key).digest('hex').slice(0, 24), '1', 'NX', 'EX', 86400);
  if (fresh !== 'OK') return send(res, 200, { counted: false, reason: 'today', result });
  const records = await board.recordFight(sides, result);
  await stats.bump('counted', 1);
  send(res, 200, { counted: true, result, records });
}

module.exports = async function handler(req, res) {
  if (cors(req, res)) return;
  if (!store.ready()) return send(res, 503, { error: 'no_store' });
  try {
    if (req.method === 'POST') return await recordFight(req, res);
    const q = req.query || {};
    if (board.FCATS[q.by]) {
      const t = await board.ftop(q.by, 50);
      return send(res, 200, { by: q.by, label: board.FCATS[q.by].label, count: t.count, fightMin: board.FIGHT_MIN, rows: t.rows },
        'public, max-age=30, s-maxage=60, stale-while-revalidate=600');
    }
    const by = board.CATS[q.by] ? q.by : 'pnl';
    const t = await board.top(by, 50);
    send(res, 200, { by, label: board.CATS[by].label, count: t.count, winMin: board.WIN_MIN, rows: t.rows },
      'public, max-age=30, s-maxage=120, stale-while-revalidate=600');
  } catch (_) {
    send(res, 503, { error: 'store_error' });
  }
};
