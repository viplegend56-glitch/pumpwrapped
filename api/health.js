'use strict';
// GET /api/health -> { ok, helius, year, node }. Calls nothing upstream. Open it in a browser
// to check two things at once: the server is running, and the Helius key is set.

const { send, cors } = require('../lib/http');

module.exports = function handler(req, res) {
  if (cors(req, res)) return;
  send(res, 200, {
    ok: true,
    helius: !!process.env.HELIUS_API_KEY,          // true = the key is set (the key itself is never shown)
    year: Number(process.env.WRAPPED_YEAR) || 2026,
    node: process.version,
  });
};
