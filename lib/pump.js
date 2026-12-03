'use strict';
// pump.fun lookups: username -> wallet, profile, coins launched, portfolio, price candles.
//
// These are endpoints the pump.fun web app itself calls. All four were checked against
// the live site on 2 Dec 2026 and answer a browser without a login. From Vercel's servers the
// same day, launches, portfolio and candles answered but /users (username -> wallet, name,
// picture, followers) was refused with 403. The public profile page carries the same record, so
// that is the second way in (see WAYS below). A wrap can also run with neither: from a wallet. They are undocumented, so every
// field is read defensively and every call can fail without breaking the wrap. If a shape
// changes, add ?raw=1 to /api/profile to see what comes back and adjust the pickers below.
//
// Not available without a login (403): callouts, follower lists, pump.fun's own per-coin
// positions. The old creator-fee total routes answer 404.

const { getJson, getText, num, WALLET_RE } = require('./http');

const FRONTEND = process.env.PUMP_FRONTEND_API || 'https://frontend-api-v3.pump.fun';
const PROFILE = process.env.PUMP_PROFILE_API || 'https://profile-api.pump.fun';
const SITE = process.env.PUMP_SITE || 'https://pump.fun';
const CHAIN = 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp';   // pump.fun's id for Solana mainnet

const HEADERS = {
  origin: 'https://pump.fun',
  referer: 'https://pump.fun/',
  'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
};

const pumpGet = (url) => getJson(url, { headers: HEADERS, timeout: 7000 });

// Accepts "name", "@name", a pump.fun/profile/ link, or a wallet address.
function cleanInput(raw) {
  let s = String(raw || '').trim();
  const m = s.match(/pump\.fun\/profile\/([^/?#\s]+)/i);
  if (m) s = decodeURIComponent(m[1]);
  s = s.replace(/^@+/, '').trim();
  if (WALLET_RE.test(s)) return { kind: 'wallet', value: s };
  if (/^[A-Za-z0-9_.-]{1,40}$/.test(s)) return { kind: 'username', value: s };
  return { kind: 'invalid', value: s };
}

const httpsUrl = (u) => (typeof u === 'string' && /^https:\/\//i.test(u) ? u : null);

// The user record inside pump.fun's public profile page (pump.fun/profile/<name>). The page
// carries the same record the API returns, as JSON with its quotes escaped.
function userFromPage(html) {
  const i = typeof html === 'string' ? html.indexOf('serverUser') : -1;
  if (i < 0) return null;
  const chunk = html.slice(i, i + 6000).replace(/\\+"/g, '"');
  const pick = (k) => {
    const m = chunk.match(new RegExp('"' + k + '":(?:"((?:[^"\\\\]|\\\\.)*)"|(-?\\d+(?:\\.\\d+)?)|null)'));
    return !m ? undefined : m[1] !== undefined ? m[1] : m[2] !== undefined ? Number(m[2]) : null;
  };
  const u = {};
  for (const k of ['address', 'canonical_svm_wallet', 'username', 'profile_image', 'followers', 'following', 'bio', 'x_username']) u[k] = pick(k);
  return [u.canonical_svm_wallet, u.address].some((w) => typeof w === 'string' && WALLET_RE.test(w)) ? u : null;
}

// pump.fun's profile page only carries the user record when the name is spelled with its exact
// capitals. Spelled any other way, the page still shows the name properly in its title
// ("RealName | Pump"), so the right spelling is read from there. A name nobody has just comes
// back as it was typed. (Checked 2 Dec 2026.)
function properName(html, id) {
  if (typeof html !== 'string') return null;
  const m = html.match(/<title>\s*([A-Za-z0-9_.-]{1,40})\s*\|\s*Pump\s*<\/title>/i) || html.match(/og:title"?\s+content="([A-Za-z0-9_.-]{1,40}) on Pump"/i);
  return m && m[1] !== id && m[1].toLowerCase() === String(id).toLowerCase() ? m[1] : null;
}

async function fromPage(id, headers) {
  const get = (name) => getText(`${SITE}/profile/${encodeURIComponent(name)}`, { headers, timeout: 8000 });
  let r = await get(id);
  let user = r.ok ? userFromPage(r.text) : null;
  const proper = r.ok && !user ? properName(r.text, id) : null;       // typed without the right capitals
  if (proper) { r = await get(proper); user = r.ok ? userFromPage(r.text) : null; }
  return { status: r.status || r.error, user, missing: r.status === 404 || (r.ok && !user && r.text.length > 20000) };
}

// Ways to turn a username (or wallet) into a pump.fun user record, tried in order. The API is
// the direct way; pump.fun refused it from Vercel's servers on 2 Dec 2026, so the public profile
// page is the second way. Each returns { status, user } (user = null when it has none).
const PLAIN = { 'user-agent': 'pump-wrapped/1.2 (+https://pumpwrapped.site)' };
const WAYS = [
  ['api', async (id) => { const r = await pumpGet(`${FRONTEND}/users/${encodeURIComponent(id)}`); return { status: r.status || r.error, user: r.ok && r.data && typeof r.data === 'object' ? r.data : null, missing: r.status === 404 }; }],
  ['api-plain', async (id) => { const r = await getJson(`${FRONTEND}/users/${encodeURIComponent(id)}`, { headers: PLAIN, timeout: 5000 }); return { status: r.status || r.error, user: r.ok && r.data && typeof r.data === 'object' ? r.data : null, missing: r.status === 404 }; }],
  ['page', (id) => fromPage(id, { 'user-agent': HEADERS['user-agent'] })],
  ['page-plain', (id) => fromPage(id, PLAIN)],
];
let lastGood = 0;                         // the way that worked last time goes first
const walletOf = (u) => u && [u.canonical_svm_wallet, u.address, u.wallet].find((w) => typeof w === 'string' && WALLET_RE.test(w));

// For /api/health?lookup=<name>: every way, what it answered, and whether it found a wallet.
async function lookupReport(raw) {
  const input = cleanInput(raw), out = {};
  if (input.kind === 'invalid') return { error: 'bad_input' };
  for (const [name, way] of WAYS) { const r = await way(input.value).catch((e) => ({ status: String(e && e.message || e) })); out[name] = { answered: r.status, foundWallet: !!walletOf(r.user) }; }
  return out;
}

async function resolveUser(raw) {
  const input = cleanInput(raw);
  if (input.kind === 'invalid') return { error: 'bad_input' };

  let u = null, missing = false;
  const statuses = [];
  for (let i = 0; i < WAYS.length && !u; i++) {
    const at = (lastGood + i) % WAYS.length;
    const r = await WAYS[at][1](input.value).catch(() => ({ status: 0 }));
    statuses.push(r.status);
    if (walletOf(r.user)) { u = r.user; lastGood = at; }
    else if (r.missing) { missing = true; break; }      // pump.fun answered: there is no such user
  }
  const wallet = walletOf(u);

  if (wallet) {
    return {
      wallet,
      found: true,
      username: typeof u.username === 'string' && u.username ? u.username : null,
      avatar: httpsUrl(u.profile_image),
      bio: typeof u.bio === 'string' ? u.bio.slice(0, 200) : null,
      followers: num(u.followers),
      following: num(u.following),
      x: typeof u.x_username === 'string' ? u.x_username : null,
      _raw: u,
    };
  }
  // A wallet works without a pump.fun profile. A username does not.
  if (input.kind === 'wallet') return { wallet: input.value, found: false, upstream: statuses.join(',') };
  if (missing) return { error: 'not_found' };
  // Every way refused (403): pump.fun is blocking lookups from this server.
  return { error: statuses.every((x) => x === 403) ? 'pump_blocked' : 'pump_unreachable', upstream: statuses.join(',') };
}

function shapeCoin(c) {
  if (!c || typeof c !== 'object' || typeof c.mint !== 'string') return null;
  return {
    mint: c.mint,
    name: typeof c.name === 'string' ? c.name.slice(0, 60) : null,
    symbol: typeof c.symbol === 'string' ? c.symbol.slice(0, 20) : null,
    image: httpsUrl(c.image_uri),
    created: num(c.created_timestamp),
    complete: c.complete === true,
    mcap: num(c.usd_market_cap),
    ath: num(c.ath_market_cap),
    athTs: num(c.ath_market_cap_timestamp),
    supply: num(c.total_supply),
  };
}

// Coins this wallet launched. Paged; stops at `max`. pump.fun caps the page size, so a
// rejected size is retried smaller.
async function createdCoins(wallet, max = 300) {
  const out = [];
  let raw = null;
  let size = 100;
  for (let offset = 0; offset < max;) {
    const r = await pumpGet(`${FRONTEND}/coins-v2/user-created-coins/${wallet}?limit=${size}&offset=${offset}&includeNsfw=true`);
    if (r.status === 400 && size > 20) { size = size === 100 ? 50 : 20; continue; }
    if (!r.ok || !r.data) return out.length ? { coins: out, raw } : { coins: null, raw: r.data, upstream: r.status || r.error };
    if (!raw) raw = r.data;
    const list = Array.isArray(r.data) ? r.data : Array.isArray(r.data.coins) ? r.data.coins : [];
    for (const c of list) { const s = shapeCoin(c); if (s) out.push(s); }
    const total = num(r.data.count);
    offset += list.length;
    if (list.length < size || !list.length || (total !== null && offset >= total)) break;
  }
  return { coins: out, raw };
}

// Portfolio as pump.fun shows it on the profile page (public).
async function portfolio(wallet) {
  const r = await pumpGet(`${PROFILE}/balance/summary/${wallet}?multi_chain=true`);
  const d = r.ok && r.data && r.data.data;
  if (!d) return null;
  return { usd: num(d.total_value), sol: num(d.native_balance), solUsd: num(d.sol_price), tokens: num(d.token_count) };
}

// Price history for one coin, as [openSec, highUsd, closeUsd]. `to` (ms) pages backwards.
async function candlePage(mint, res, to) {
  const q = `res=${res}&count=300&measure=price_usd` + (to ? `&to=${to}` : '');
  const r = await pumpGet(`${FRONTEND}/candles/${CHAIN}/${mint}?${q}`);
  if (!r.ok || !r.data || !Array.isArray(r.data.candles)) return null;
  const rows = [];
  for (const c of r.data.candles) {
    const t = num(c.openTimeMs), hi = num(c.high), close = num(c.close);
    if (t !== null && hi !== null && close !== null) rows.push([Math.floor(t / 1000), hi, close]);
  }
  return { rows, hasOlder: r.data.hasOlder === true };
}

// For each sell time (unix seconds): the coin's USD price at the sale and the highest
// price that came after it. Hourly candles cover the first 12 days after the first
// sell, daily candles the rest. Returns [[sellSec, priceAtSale, peakAfter], ...].
async function peaksFor(mint, sells) {
  sells = sells.filter((t) => typeof t === 'number' && t > 0).sort((a, b) => a - b).slice(0, 40);
  if (!sells.length) return null;
  const first = sells[0];
  const [hourly, daily] = await Promise.all([
    candlePage(mint, '1h', (first + 299 * 3600) * 1000),
    candlePage(mint, '1d'),
  ]);
  let rows = (hourly ? hourly.rows : []).concat(daily ? daily.rows : []);
  if (daily && daily.rows.length && daily.hasOlder && daily.rows[0][0] > first) {
    const older = await candlePage(mint, '1d', daily.rows[0][0] * 1000);
    if (older) rows = rows.concat(older.rows);
  }
  if (!rows.length) return null;
  rows.sort((a, b) => a[0] - b[0]);
  // A candle whose high is far above where it opened and closed is usually one bad print, not a
  // price anyone could have sold at, and it would invent a huge "left on the table". Count at most
  // three times the higher of its open (the candle before it) and its close.
  for (let k = 0; k < rows.length; k++) {
    const cap = 3 * Math.max(rows[k][2], k ? rows[k - 1][2] : rows[k][2]);
    if (cap > 0 && rows[k][1] > cap) rows[k] = [rows[k][0], cap, rows[k][2]];
  }
  const out = [];
  for (const t of sells) {
    let at = null, peak = null;
    for (const [open, hi, close] of rows) {
      if (open <= t) at = close;                       // last candle that opened before the sale
      else if (peak === null || hi > peak) peak = hi;  // every candle that opened after it
    }
    if (at !== null && peak !== null) out.push([t, at, peak]);
  }
  return out.length ? out : null;
}

// The price of a coin from just before one sale until now, for the chart on the "left on the
// table" card: up to 90 points [unixSec, closeUsd], hourly when the sale was in the last 12 days,
// daily before that. When there are more candles than points, each point keeps the highest close
// of its stretch, so the run-up is never skipped. `top` is the highest price after the sale, with
// highs capped the way peaksFor caps them, so one bad print can't make the peak.
async function seriesFor(mint, sellSec) {
  const now = Math.floor(Date.now() / 1000);
  if (!(sellSec > 0) || sellSec > now) return null;
  const hourly = now - sellSec < 12 * 86400;
  const page = await candlePage(mint, hourly ? '1h' : '1d');
  if (!page || !page.rows.length) return null;
  let rows = page.rows;
  const first = Math.min(...rows.map((r) => r[0]));
  if (!hourly && page.hasOlder && first > sellSec - 86400) {          // a sale more than 300 days back: one page further
    const older = await candlePage(mint, '1d', first * 1000);
    if (older) rows = older.rows.concat(rows);
  }
  const seen = new Set();
  rows = rows.filter((r) => !seen.has(r[0]) && seen.add(r[0])).sort((a, b) => a[0] - b[0])
    .filter((r) => r[0] >= sellSec - (hourly ? 6 * 3600 : 86400));
  if (rows.length < 2) return null;
  const pts = [[rows[0][0], rows[0][2]]], rest = rows.slice(1), per = Math.max(1, Math.ceil(rest.length / 89));
  for (let i = 0; i < rest.length; i += per) {
    let pick = rest[i];
    for (let j = i + 1; j < Math.min(rest.length, i + per); j++) if (rest[j][2] > pick[2]) pick = rest[j];
    pts.push([pick[0], pick[2]]);
  }
  const last = rows[rows.length - 1];
  if (pts[pts.length - 1][0] !== last[0]) pts.push([last[0], last[2]]);
  let top = null;
  rows.forEach((r, k) => {
    if (r[0] <= sellSec) return;
    const high = Math.min(r[1], 3 * Math.max(r[2], k ? rows[k - 1][2] : r[2]));
    if (!top || high > top[1]) top = [r[0], high];
  });
  return { pts, top, res: hourly ? '1h' : '1d' };
}

module.exports = { cleanInput, resolveUser, userFromPage, lookupReport, createdCoins, portfolio, peaksFor, seriesFor, shapeCoin };
