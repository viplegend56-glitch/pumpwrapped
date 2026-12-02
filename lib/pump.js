'use strict';
// pump.fun lookups: username -> wallet, profile, created coins, creator fees, coin details.
//
// These are the endpoints the pump.fun web app itself calls. They are public but
// undocumented, so every field is read defensively and every call can fail without
// breaking the wrap. If pump.fun changes a shape, add ?raw=1 to /api/profile to see
// what comes back and adjust the pickers below.

const { getJson, num, WALLET_RE } = require('./http');

const FRONTEND = process.env.PUMP_FRONTEND_API || 'https://frontend-api-v3.pump.fun';
const SWAP = process.env.PUMP_SWAP_API || 'https://swap-api.pump.fun';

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

async function resolveUser(raw) {
  const input = cleanInput(raw);
  if (input.kind === 'invalid') return { error: 'bad_input' };

  const r = await pumpGet(`${FRONTEND}/users/${encodeURIComponent(input.value)}`);
  const u = r.ok && r.data && typeof r.data === 'object' ? r.data : null;
  const wallet = u && [u.canonical_svm_wallet, u.address, u.wallet].find((w) => typeof w === 'string' && WALLET_RE.test(w));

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
  if (input.kind === 'wallet') return { wallet: input.value, found: false, upstream: r.status };
  if (r.status === 404 || (r.ok && !wallet)) return { error: 'not_found' };
  return { error: 'pump_unreachable', upstream: r.status || r.error };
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

// Coins this wallet launched. Paged; stops at `max`.
async function createdCoins(wallet, max = 300) {
  const out = [];
  let raw = null;
  for (let offset = 0; offset < max; offset += 100) {
    const r = await pumpGet(`${FRONTEND}/coins-v2/user-created-coins/${wallet}?limit=100&offset=${offset}&includeNsfw=true`);
    if (!r.ok || !r.data) return out.length ? { coins: out, raw } : { coins: null, raw: r.data, upstream: r.status || r.error };
    if (!raw) raw = r.data;
    const list = Array.isArray(r.data) ? r.data : Array.isArray(r.data.coins) ? r.data.coins : [];
    for (const c of list) { const s = shapeCoin(c); if (s) out.push(s); }
    if (list.length < 100) break;
  }
  return { coins: out, raw };
}

// Lifetime creator earnings. Two endpoints exist (classic creator fees and fee sharing);
// only fields we recognise are surfaced, anything else stays out of the UI.
async function creatorFees(wallet) {
  const [a, b] = await Promise.all([
    pumpGet(`${SWAP}/v1/creators/${wallet}/fees/total`),
    pumpGet(`${SWAP}/v1/fee-sharing/account/${wallet}/totals`),
  ]);
  const out = { sol: null, usd: null, raw: { creator: a.data, sharing: b.data } };
  const amount = (v) => {
    // Accepts 12.3, "12.3", or { sol, usd, lamports }.
    if (v && typeof v === 'object') {
      if (num(v.sol) !== null) return { sol: num(v.sol), usd: num(v.usd) };
      if (num(v.lamports) !== null) return { sol: num(v.lamports) / 1e9, usd: num(v.usd) };
      return null;
    }
    return num(v) !== null ? { sol: num(v), usd: null } : null;
  };
  let total = 0, any = false, usd = 0, anyUsd = false;
  if (a.ok && a.data) {
    const d = a.data;
    const sol = num(d.totalFeesSOL) ?? num(d.totalFeesSol) ?? num(d.total_fees_sol);
    const u = num(d.totalFeesUSD) ?? num(d.totalFeesUsd) ?? num(d.total_fees_usd);
    if (sol !== null) { total += sol; any = true; }
    if (u !== null) { usd += u; anyUsd = true; }
  }
  if (b.ok && b.data) {
    const e = amount(b.data.shareholderTotalEarned);
    if (e && e.sol !== null) { total += e.sol; any = true; if (e.usd !== null) { usd += e.usd; anyUsd = true; } }
  }
  if (any) out.sol = total;
  if (anyUsd) out.usd = usd;
  return out;
}

async function coin(mint) {
  const r = await pumpGet(`${FRONTEND}/coins-v2/${mint}`);
  return r.ok ? shapeCoin(r.data) : null;
}

module.exports = { cleanInput, resolveUser, createdCoins, creatorFees, coin, shapeCoin };
