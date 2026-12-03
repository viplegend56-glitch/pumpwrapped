'use strict';
// POST /api/tokens  { mints: [...up to 90], peaks: [{ m: mint, s: [sellSec, ...] }, ...up to 12], series: { m: mint, t: sellSec } }
// -> current name / ticker / image / market cap for each mint, the SOL price, and for
//    the `peaks` list the price at each sale and the highest price that came after it.

const { send, memo, pool, cors, WALLET_RE } = require('../lib/http');
const dex = require('../lib/dex');
const pump = require('../lib/pump');

const tokenCache = memo(15 * 60 * 1000, 5000);
const priceCache = memo(60 * 1000, 2);

const clean = (list, max) => Array.from(new Set((Array.isArray(list) ? list : []).filter((m) => typeof m === 'string' && WALLET_RE.test(m)))).slice(0, max);

module.exports = async function handler(req, res) {
  if (cors(req, res)) return;
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (_) { body = null; } }
  if (!body || typeof body !== 'object') return send(res, 400, { error: 'bad_input' });

  const mints = clean(body.mints, 90);
  const peaks = (Array.isArray(body.peaks) ? body.peaks : [])
    .filter((p) => p && typeof p.m === 'string' && WALLET_RE.test(p.m) && Array.isArray(p.s))
    .slice(0, 12);
  const out = {};

  const need = [];
  for (const m of mints) { const hit = tokenCache.get(m); if (hit) out[m] = hit; else need.push(m); }

  const series = body.series && typeof body.series.m === 'string' && WALLET_RE.test(body.series.m) && Number(body.series.t) > 0 ? body.series : null;
  const [fresh, sol, peakRows, line] = await Promise.all([
    need.length ? dex.tokens(need) : {},
    priceCache.get('sol') ? priceCache.get('sol') : dex.solPrice(),
    pool(peaks, 4, (p) => pump.peaksFor(p.m, p.s)),
    series ? pump.seriesFor(series.m, Number(series.t)).catch(() => null) : null,
  ]);

  for (const m of Object.keys(fresh)) { tokenCache.set(m, fresh[m]); out[m] = fresh[m]; }
  if (sol) priceCache.set('sol', sol);
  peaks.forEach((p, i) => { if (peakRows[i]) out[p.m] = Object.assign({}, out[p.m] && !out[p.m].missing ? out[p.m] : {}, { peaks: peakRows[i] }); });
  if (series && line) out[series.m] = Object.assign({}, out[series.m] && !out[series.m].missing ? out[series.m] : {}, { series: line });

  send(res, 200, { tokens: out, solUsd: sol || null });
};
