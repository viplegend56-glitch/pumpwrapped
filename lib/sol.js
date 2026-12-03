'use strict';
// What one SOL cost in dollars on each day of a year. A coin bought or sold for a dollar
// stablecoin is counted in SOL at that day's price, so it sits in the same sums as SOL trades.
// Public price history, no key: Kraken first, Coinbase if Kraken doesn't answer.

const { getJson, memo } = require('./http');

const cache = memo(30 * 60 * 1000, 4);
const DAY = 86400;
const good = (n) => (isFinite(n) && n > 0 ? n : null);

// -> [[unix start of day, price], ...] or null
async function kraken(start) {
  const r = await getJson(`https://api.kraken.com/0/public/OHLC?pair=SOLUSD&interval=1440&since=${start - DAY}`, { timeout: 7000 });
  const res = r.data && r.data.result;
  const key = res && Object.keys(res).find((k) => Array.isArray(res[k]));
  if (!key) return null;
  // [time, open, high, low, close, vwap, volume, count]: the day's average price, else its close
  return res[key].map((c) => [Number(c[0]), good(Number(c[5])) || good(Number(c[4]))]);
}

async function coinbase(start, end) {
  const rows = [];
  for (let from = start; from < end; from += 300 * DAY) {          // 300 days per request
    const to = Math.min(end, from + 300 * DAY);
    const q = `granularity=${DAY}&start=${new Date(from * 1000).toISOString()}&end=${new Date(to * 1000).toISOString()}`;
    const r = await getJson(`https://api.exchange.coinbase.com/products/SOL-USD/candles?${q}`, { timeout: 7000, headers: { 'user-agent': 'pump-wrapped' } });
    if (!Array.isArray(r.data)) return rows.length ? rows : null;
    // [time, low, high, open, close, volume]: halfway between the open and the close
    for (const c of r.data) rows.push([Number(c[0]), good((Number(c[3]) + Number(c[4])) / 2)]);
  }
  return rows;
}

// -> { year, days: [price or null for each day of the year, UTC], source } or null
async function solDays(year) {
  const hit = cache.get(year);
  if (hit) return hit;
  const start = Date.UTC(year, 0, 1) / 1000, end = Date.UTC(year + 1, 0, 1) / 1000, n = Math.round((end - start) / DAY);
  const until = Math.min(end, Math.floor(Date.now() / 1000) + DAY);
  for (const [source, get] of [['kraken', () => kraken(start)], ['coinbase', () => coinbase(start, until)]]) {
    const rows = await get().catch(() => null);
    if (!rows) continue;
    const days = new Array(n).fill(null);
    let filled = 0;
    for (const [t, price] of rows) {
      const i = Math.round((t - start) / DAY);
      if (i >= 0 && i < n && price) { if (days[i] === null) filled++; days[i] = Math.round(price * 1e4) / 1e4; }
    }
    if (!filled) continue;
    const out = { year, days, source };
    cache.set(year, out);
    return out;
  }
  return null;
}

module.exports = { solDays };
