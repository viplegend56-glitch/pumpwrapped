'use strict';
// What the dev page can change without uploading files: the coin, links, a banner, and a pause
// switch for new wraps. Kept in the database as one JSON value; each server copy remembers it for
// 30 seconds so most requests don't ask the database at all.

const store = require('./store');
const { WALLET_RE } = require('./http');

const KEY = 'pw:settings';
const DEFAULTS = { ca: '', symbol: '', x: '', telegram: '', banner: '', bannerLink: '', paused: false };
let mem = null, memAt = 0;

async function get(fresh) {
  if (!store.ready()) return Object.assign({}, DEFAULTS);
  if (!fresh && mem && Date.now() - memAt < 30000) return mem;
  try {
    const raw = await store.cmd('GET', KEY);
    mem = Object.assign({}, DEFAULTS, raw ? JSON.parse(raw) : {});
    memAt = Date.now();
  } catch (_) {
    if (!mem) return Object.assign({}, DEFAULTS);
  }
  return mem;
}

const httpsUrl = (v, hosts) => {
  if (!v) return '';
  let u;
  try { u = new URL(String(v).trim()); } catch (_) { return null; }
  if (u.protocol !== 'https:') return null;
  if (hosts && !hosts.some((h) => u.hostname === h || u.hostname.endsWith('.' + h))) return null;
  return u.toString();
};

// Checks every field. -> { ok: true, value } or { ok: false, field, error }
function clean(input, base) {
  const v = Object.assign({}, DEFAULTS, base || {});
  const has = (k) => input && Object.prototype.hasOwnProperty.call(input, k);
  if (has('ca')) {
    const ca = String(input.ca || '').trim();
    if (ca && !WALLET_RE.test(ca)) return { ok: false, field: 'ca', error: 'That doesn’t look like a Solana address (32 to 44 letters and numbers).' };
    v.ca = ca;
  }
  if (has('symbol')) {
    const sym = String(input.symbol || '').trim().replace(/^\$+/, '');
    if (sym && !/^[A-Za-z0-9]{1,16}$/.test(sym)) return { ok: false, field: 'symbol', error: 'The ticker can only have letters and numbers, up to 16.' };
    v.symbol = sym;
  }
  if (has('x')) {
    const x = httpsUrl(input.x, ['x.com', 'twitter.com']);
    if (x === null) return { ok: false, field: 'x', error: 'Paste a full link that starts with https://x.com/' };
    v.x = x;
  }
  if (has('telegram')) {
    const t = httpsUrl(input.telegram, ['t.me', 'telegram.me']);
    if (t === null) return { ok: false, field: 'telegram', error: 'Paste a full link that starts with https://t.me/' };
    v.telegram = t;
  }
  if (has('banner')) {
    const b = String(input.banner || '').replace(/\s+/g, ' ').trim();
    if (b.length > 140) return { ok: false, field: 'banner', error: 'Keep the banner under 140 characters.' };
    v.banner = b;
  }
  if (has('bannerLink')) {
    const l = httpsUrl(input.bannerLink);
    if (l === null) return { ok: false, field: 'bannerLink', error: 'The banner link has to start with https://' };
    v.bannerLink = l;
  }
  if (has('paused')) v.paused = input.paused === true;
  return { ok: true, value: v };
}

async function save(value) {
  await store.cmd('SET', KEY, JSON.stringify(value));
  mem = value; memAt = Date.now();
  return value;
}

module.exports = { get, clean, save, DEFAULTS, _reset: () => { mem = null; memAt = 0; } };
