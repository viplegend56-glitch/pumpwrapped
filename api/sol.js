'use strict';
// GET /api/sol -> { year, days: [dollars per SOL for each day of the year (UTC), null where unknown], source }
// Used to count coins bought or sold for a dollar stablecoin in SOL at that day's price.

const { send, cors } = require('../lib/http');
const { solDays } = require('../lib/sol');

const YEAR = Number(process.env.WRAPPED_YEAR) || 2026;

module.exports = async function handler(req, res) {
  if (cors(req, res)) return;
  const out = await solDays(YEAR);
  if (!out) return send(res, 502, { error: 'sol_unavailable' });
  send(res, 200, out, 'public, max-age=600, s-maxage=1800, stale-while-revalidate=86400');
};
