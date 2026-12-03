'use strict';
// The dev page's server side. Every call needs the password set as ADMIN_PASSWORD in Vercel (never
// in a file or the page), sent as "Authorization: Bearer <password>". Eight wrong passwords from
// one address lock it out for 15 minutes.
//   GET  /api/admin                                    -> { settings, stats, board, setup }
//   POST /api/admin { action: 'settings', ...fields }  -> { settings, coin } (coin: what DexScreener knows about the CA)
//   POST /api/admin { action: 'hide', wallet }         -> takes a wallet off the leaderboard for good
//   POST /api/admin { action: 'unhide', wallet }
//   POST /api/admin { action: 'check' }                -> Helius and database checks, like /api/health?check=1

const crypto = require('crypto');
const { send, cors, WALLET_RE } = require('../lib/http');
const store = require('../lib/store');
const settings = require('../lib/settings');
const stats = require('../lib/stats');
const board = require('../lib/board');
const dex = require('../lib/dex');
const { cleanKey, keyShape, heliusKeys, checkKey, checkFast, checkKeys } = require('../lib/helius');

const MAX_TRIES = 8, LOCK_S = 900;
const tries = new Map();                  // without a database: wrong tries per address, in this server copy only
const ipOf = (req) => String((req.headers && (req.headers['x-forwarded-for'] || req.headers['x-real-ip'])) || 'unknown').split(',')[0].trim().slice(0, 60);
const digest = (s) => crypto.createHash('sha256').update(String(s)).digest();

async function wrongSoFar(ip) {
  if (store.ready()) { try { return Number(await store.cmd('GET', 'pw:rl:admin:' + ip)) || 0; } catch (_) { return 0; } }
  const t = tries.get(ip);
  return t && t.until > Date.now() ? t.n : 0;
}
async function addWrong(ip) {
  if (store.ready()) { try { await store.pipe([['INCR', 'pw:rl:admin:' + ip], ['EXPIRE', 'pw:rl:admin:' + ip, LOCK_S]]); } catch (_) {} return; }
  const t = tries.get(ip);
  tries.set(ip, { n: t && t.until > Date.now() ? t.n + 1 : 1, until: Date.now() + LOCK_S * 1000 });
}

// -> null when allowed, or [status, body] to send back.
async function gate(req) {
  const real = String(process.env.ADMIN_PASSWORD || '');
  if (!real) return [503, { error: 'no_password', message: 'Add ADMIN_PASSWORD in Vercel (Settings, Environment Variables), then redeploy.' }];
  if (real.length < 10) return [503, { error: 'weak_password', message: 'ADMIN_PASSWORD needs at least 10 characters.' }];
  const ip = ipOf(req);
  if (await wrongSoFar(ip) >= MAX_TRIES) return [429, { error: 'locked', message: 'Too many wrong passwords. Try again in 15 minutes.' }];
  const auth = String((req.headers && req.headers.authorization) || '');
  const given = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (!given || !crypto.timingSafeEqual(digest(given), digest(real))) { await addWrong(ip); return [401, { error: 'wrong_password' }]; }
  return null;
}

async function overview() {
  const keys = heliusKeys(), key = keys[0] || '';
  const out = {
    settings: await settings.get(true),
    setup: {
      store: store.ready(),
      helius: !!key, heliusKeyLooks: key ? keyShape(key) : 'missing',
      heliusMain: !!cleanKey(process.env.HELIUS_API_KEY), heliusBackups: Math.max(0, keys.length - 1),
      allowedOrigins: String(process.env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean),
      year: Number(process.env.WRAPPED_YEAR) || 2026,
    },
    stats: null, board: null,
  };
  if (store.ready()) {
    try { out.stats = await stats.read(); } catch (_) {}
    try { out.board = await board.overview(); } catch (_) {}
  }
  return out;
}

// What DexScreener says about a coin address: a quick check that the CA is the right coin.
async function coinCheck(ca) {
  if (!ca) return null;
  const t = await dex.tokens([ca]).catch(() => ({}));
  const c = t[ca];
  return c && !c.missing ? { found: true, name: c.name || null, symbol: c.symbol || null, mcap: c.mcap == null ? null : c.mcap } : { found: false };
}

module.exports = async function handler(req, res) {
  if (cors(req, res)) return;
  const stop = await gate(req);
  if (stop) return send(res, stop[0], stop[1]);
  if (req.method === 'GET') return send(res, 200, await overview());
  if (req.method !== 'POST') return send(res, 405, { error: 'get_or_post' });

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (_) { body = null; } }
  body = body && typeof body === 'object' ? body : {};
  try {
    if (body.action === 'settings') {
      if (!store.ready()) return send(res, 503, { error: 'no_store', message: 'Connect a database first: in Vercel, Integrations, Browse Marketplace, Upstash, Install, then Connect Project and redeploy.' });
      const current = await settings.get(true);
      const c = settings.clean(body, current);
      if (!c.ok) return send(res, 400, { error: 'invalid', field: c.field, message: c.error });
      const coin = c.value.ca && (c.value.ca !== current.ca || !c.value.symbol) ? await coinCheck(c.value.ca) : null;
      if (coin && coin.found && !c.value.symbol && coin.symbol && /^[A-Za-z0-9]{1,16}$/.test(coin.symbol)) c.value.symbol = coin.symbol;
      return send(res, 200, { settings: await settings.save(c.value), coin });
    }
    if (body.action === 'hide' || body.action === 'unhide') {
      if (!store.ready()) return send(res, 503, { error: 'no_store' });
      const w = String(body.wallet || '').trim();
      if (!WALLET_RE.test(w)) return send(res, 400, { error: 'invalid', field: 'wallet', message: 'Paste the wallet address (not the username).' });
      if (body.action === 'hide') await board.hide(w); else await board.unhide(w);
      return send(res, 200, { board: await board.overview() });
    }
    if (body.action === 'check') {
      const keys = heliusKeys(), key = keys[0];
      const out = { store: store.ready() ? 'not checked' : 'not connected' };
      if (store.ready()) { try { out.store = (await store.cmd('PING')) === 'PONG' ? 'works' : 'odd answer'; } catch (e) { out.store = String(e.message || e); } }
      if (key) {
        out.heliusSays = await checkKey(key).catch(() => null);
        out.fastReading = await checkFast(key).catch(() => 'no answer');
        out.fastReadingOut = await checkFast(key, 'out').catch(() => 'no answer');
        if (keys.length > 1) out.backups = (await checkKeys(keys.slice(1)).catch(() => [])).map((b, i) => ({ key: 'backup ' + (i + 1), looks: b.looks, works: b.works, fastReading: b.fastReading }));
      } else out.heliusSays = 'no HELIUS_API_KEY';
      return send(res, 200, out);
    }
    send(res, 400, { error: 'unknown_action' });
  } catch (err) {
    send(res, 503, { error: (err && err.code) || 'server', message: String((err && err.message) || err).slice(0, 160) });
  }
};
