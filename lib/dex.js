'use strict';
// Current market data from DexScreener: name, ticker, image and market cap for up
// to 30 coins per request, plus the SOL price.

const { getJson, num } = require('./http');

const BASE = process.env.DEXSCREENER_BASE || 'https://api.dexscreener.com';
const WSOL = 'So11111111111111111111111111111111111111112';
const httpsUrl = (u) => (typeof u === 'string' && /^https:\/\//i.test(u) ? u : null);

async function batch(mints) {
  const r = await getJson(`${BASE}/tokens/v1/solana/${mints.join(',')}`, { timeout: 7000 });
  if (!r.ok || !Array.isArray(r.data)) return null;
  const best = new Map();
  for (const p of r.data) {
    const mint = p && p.baseToken && p.baseToken.address;
    if (!mint) continue;
    const liq = (p.liquidity && num(p.liquidity.usd)) || 0;
    const cur = best.get(mint);
    if (!cur || liq > cur.liq) best.set(mint, { liq, p });
  }
  const out = {};
  for (const [mint, { p }] of best) {
    out[mint] = {
      name: typeof p.baseToken.name === 'string' ? p.baseToken.name.slice(0, 60) : null,
      symbol: typeof p.baseToken.symbol === 'string' ? p.baseToken.symbol.slice(0, 20) : null,
      image: httpsUrl(p.info && p.info.imageUrl),
      mcap: num(p.marketCap) ?? num(p.fdv),
      price: num(p.priceUsd),
    };
  }
  return out;
}

// -> { [mint]: meta | { missing: true } }. A mint DexScreener has no pair for is
// "missing"; a failed request leaves the mint out so the caller can tell the two apart.
async function tokens(mints) {
  const out = {};
  const chunks = [];
  for (let i = 0; i < mints.length; i += 30) chunks.push(mints.slice(i, i + 30));
  const results = await Promise.all(chunks.map(batch));
  results.forEach((res, i) => {
    if (!res) return;
    for (const mint of chunks[i]) out[mint] = res[mint] || { missing: true };
  });
  return out;
}

async function solPrice() {
  const r = await getJson(`${BASE}/tokens/v1/solana/${WSOL}`, { timeout: 6000 });
  if (!r.ok || !Array.isArray(r.data)) return null;
  let best = null;
  for (const p of r.data) {
    if (!p || !p.baseToken || p.baseToken.address !== WSOL) continue;
    const liq = (p.liquidity && num(p.liquidity.usd)) || 0;
    const price = num(p.priceUsd);
    if (price && (!best || liq > best.liq)) best = { liq, price };
  }
  return best ? best.price : null;
}

module.exports = { tokens, solPrice };
