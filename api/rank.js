'use strict';
// POST /api/rank { user: pump.fun username or wallet }
//   -> { entry, ranks: { pnl: 3, best: 12, ... }, counts: { pnl: 1204, ... }, fresh }
// The page calls this by itself after every wrap, so every wallet wrapped here is on the board.
// Puts a wallet on the leaderboard, or refreshes it. The numbers are worked out here, from the
// chain, never taken from the browser, so nobody can post a made-up year. The server reads the
// wallet the same way the page does (reader.js, through this site's own /api/trades), so right
// after someone wraps a wallet every page comes out of Vercel's cache: no Helius credits.
// A wallet is worked out again at most every six hours; one address can ask 20 times an hour.

const { send, cors, getJson, pool } = require('../lib/http');
const store = require('../lib/store');
const board = require('../lib/board');
const settings = require('../lib/settings');
const stats = require('../lib/stats');
const pump = require('../lib/pump');
const dex = require('../lib/dex');
const { solDays } = require('../lib/sol');
const R = require('../reader.js');
const E = require('../engine.js');

const YEAR = Number(process.env.WRAPPED_YEAR) || 2026;
const MAX_TX = 150000, FRESH_MS = 6 * 3600e3;
const PER_HOUR = Number(process.env.RANK_PER_HOUR) || 20, PER_DAY = Number(process.env.RANK_PER_DAY) || 1500;
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));

const ipOf = (req) => String((req.headers && (req.headers['x-forwarded-for'] || req.headers['x-real-ip'])) || 'unknown').split(',')[0].trim().slice(0, 60);

// Where this site's own API answers: the address this request came in on. Vercel only hands a
// request to this function when it arrived at one of this project's own addresses, so that Host
// is ours (a forwarded-host header could be anything, so it isn't used).
function selfBase(req) {
  if (process.env.SELF_URL) return process.env.SELF_URL.replace(/\/+$/, '');
  const known = [process.env.VERCEL_PROJECT_PRODUCTION_URL, process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL].filter(Boolean).map((h) => h.replace(/^https?:\/\//, '').replace(/\/+$/, ''));
  const host = String((req.headers && req.headers.host) || '').trim().toLowerCase();
  if (/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)) return 'http://' + host;
  if (host && (known.includes(host) || /^[a-z0-9-]+\.vercel\.app$/.test(host))) return 'https://' + host;
  return known[0] ? 'https://' + known[0] : null;
}

// Every page of the year, through our own /api/trades, the way the page asks for it.
async function readYear(base, origin, wallet) {
  const headers = origin ? { origin } : {};
  const get = async (path) => {
    for (let i = 0; ; i++) {
      const r = await getJson(base + path, { headers, timeout: 28000 });
      if (r.ok && r.data && Array.isArray(r.data.items)) return r.data;
      const code = (r.data && r.data.error) || (r.status ? 'http_' + r.status : 'read_failed');
      if (i < 2 && (r.status === 429 || r.status >= 500 || r.status === 0)) { await wait(1200 * (i + 1)); continue; }
      throw Object.assign(new Error(code), { code });
    }
  };
  return R.readYear({ year: YEAR, wallet, mode: 'out', maxTx: MAX_TX, get });
}

// Market data the same way /api/tokens gives it to the page: every coin's market cap, and the
// price history of the 24 sold coins most likely to have run afterwards.
async function marketData(agg) {
  const want = E.metaWanted(agg, 2000).mints, tokens = {};
  for (let i = 0; i < want.length; i += 180) Object.assign(tokens, await dex.tokens(want.slice(i, i + 180)).catch(() => ({})));
  const peaks = E.fumbleWanted(agg, tokens, 24);
  const rows = await pool(peaks, 4, (p) => pump.peaksFor(p.m, p.s));
  peaks.forEach((p, i) => { if (rows[i]) tokens[p.m] = Object.assign({}, tokens[p.m] && !tokens[p.m].missing ? tokens[p.m] : {}, { peaks: rows[i] }); });
  return { tokens, solUsd: await dex.solPrice().catch(() => null) };
}

module.exports = async function handler(req, res) {
  if (cors(req, res)) return;
  if (req.method !== 'POST') return send(res, 405, { error: 'post_only' });
  if (!store.ready()) return send(res, 503, { error: 'no_store' });
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (_) { body = null; } }
  const user = String((body && body.user) || '').trim().slice(0, 120);
  if (!user) return send(res, 400, { error: 'bad_input' });

  try {
    if ((await settings.get()).paused) return send(res, 503, { error: 'paused' });
    const who = await pump.resolveUser(user);
    if (who.error) return send(res, who.error === 'bad_input' ? 400 : who.error === 'not_found' ? 404 : 502, { error: who.error });
    const wallet = who.wallet;
    if (await board.isHidden(wallet)) return send(res, 403, { error: 'hidden' });

    // Worked out in the last six hours: the same numbers, no new reading.
    const known = await board.getEntry(wallet);
    if (known && Date.now() - known.at < FRESH_MS) { const rk = await board.ranks(wallet); return send(res, 200, { entry: known, ranks: rk, counts: rk.counts, fresh: false }); }

    const hour = Math.floor(Date.now() / 3600e3), day = new Date().toISOString().slice(0, 10), ip = ipOf(req);
    const lim = await store.pipe([['INCR', 'pw:rl:rank:' + ip + ':' + hour], ['EXPIRE', 'pw:rl:rank:' + ip + ':' + hour, 3700], ['INCR', 'pw:rl:rank:' + day], ['EXPIRE', 'pw:rl:rank:' + day, 90000]]);
    if (Number(lim[0]) > PER_HOUR || Number(lim[2]) > PER_DAY) return send(res, 429, { error: 'slow_down' });

    const base = selfBase(req);
    if (!base) return send(res, 500, { error: 'no_self_url' });
    const read = await readYear(base, req.headers && req.headers.origin, wallet);
    if (read.capped) return send(res, 422, { error: 'too_big' });
    const sd = await solDays(YEAR).catch(() => null);
    const agg = E.aggregate(read.items, { year: YEAR, solDay: sd ? sd.days : null });
    if (!(agg.totals.buys + agg.totals.sells)) return send(res, 422, { error: 'empty' });

    const created = await pump.createdCoins(wallet).catch(() => ({ coins: null }));
    const m = await marketData(agg);
    const W = E.finalize(agg, m.tokens, { solUsd: m.solUsd, capped: false,
      profile: { wallet, found: who.found, username: who.username || null, avatar: who.avatar || null, followers: who.followers, created: created.coins } });
    const entry = board.summary(W);
    const ranks = await board.save(entry);
    await stats.bump('ranked', 1);
    send(res, 200, { entry, ranks, counts: ranks.counts, fresh: true });
  } catch (err) {
    const code = err && err.code ? err.code : 'server';
    send(res, code === 'store_error' || code === 'no_store' ? 503 : 502, { error: code });
  }
};
