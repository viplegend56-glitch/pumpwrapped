'use strict';
// POST /api/tokens  { mints: [...up to 90], ath: [...up to 20 pump.fun mints] }
// -> current name / ticker / image / market cap for each mint, the SOL price, and
//    for the `ath` list the all-time-high market cap pump.fun reports.

const { send, memo, pool, WALLET_RE } = require('../lib/http');
const dex = require('../lib/dex');
const pump = require('../lib/pump');

const tokenCache = memo(15 * 60 * 1000, 5000);
const priceCache = memo(60 * 1000, 2);
const athCache = memo(30 * 60 * 1000, 2000);

const clean = (list, max) => Array.from(new Set((Array.isArray(list) ? list : []).filter((m) => typeof m === 'string' && WALLET_RE.test(m)))).slice(0, max);

module.exports = async function handler(req, res) {
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (_) { body = null; } }
  if (!body || typeof body !== 'object') return send(res, 400, { error: 'bad_input' });

  const mints = clean(body.mints, 90);
  const athMints = clean(body.ath, 20);
  const out = {};

  const need = [];
  for (const m of mints) { const hit = tokenCache.get(m); if (hit) out[m] = hit; else need.push(m); }

  const [fresh, sol, athRows] = await Promise.all([
    need.length ? dex.tokens(need) : {},
    priceCache.get('sol') ? priceCache.get('sol') : dex.solPrice(),
    pool(athMints, 5, async (m) => athCache.get(m) || pump.coin(m)),
  ]);

  for (const m of Object.keys(fresh)) { tokenCache.set(m, fresh[m]); out[m] = fresh[m]; }
  if (sol) priceCache.set('sol', sol);

  athMints.forEach((m, i) => {
    const c = athRows[i];
    if (!c) return;
    athCache.set(m, c);
    const cur = out[m] && !out[m].missing ? out[m] : {};
    out[m] = Object.assign({}, cur, {
      name: cur.name || c.name, symbol: cur.symbol || c.symbol, image: cur.image || c.image,
      mcap: cur.mcap ?? c.mcap, ath: c.ath, athTs: c.athTs, supply: c.supply, complete: c.complete, pump: true,
    });
  });

  send(res, 200, { tokens: out, solUsd: sol || null });
};
