'use strict';
// GET /api/leaderboard?by=pnl|rekt|fumble|best|coins|win|trades|rugs
//   -> { by, label, count, rows: [{ rank, w, u, a, p, value, ... }] }
// The top 50 of a category. Cached for two minutes.

const { send, cors } = require('../lib/http');
const store = require('../lib/store');
const board = require('../lib/board');

module.exports = async function handler(req, res) {
  if (cors(req, res)) return;
  if (!store.ready()) return send(res, 503, { error: 'no_store' });
  const by = board.CATS[(req.query || {}).by] ? req.query.by : 'pnl';
  try {
    const t = await board.top(by, 50);
    send(res, 200, { by, label: board.CATS[by].label, count: t.count, winMin: board.WIN_MIN, rows: t.rows },
      'public, max-age=30, s-maxage=120, stale-while-revalidate=600');
  } catch (_) {
    send(res, 503, { error: 'store_error' });
  }
};
