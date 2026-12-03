'use strict';
// GET /api/txs?wallet=<address>&before=<signature>
// Reads the next few pages of this wallet's year from Helius and returns compact
// records. The browser keeps calling with `next` until `done`, so no single
// request runs long enough to hit a serverless time limit.

const { send, cors, WALLET_RE } = require('../lib/http');
const { fetchPage, reduceTx, heliusKeys } = require('../lib/helius');
const settings = require('../lib/settings');
const stats = require('../lib/stats');

const YEAR = Number(process.env.WRAPPED_YEAR) || 2026;
const PAGES = Math.max(1, Math.min(10, Number(process.env.PAGES_PER_CALL) || 5)); // 100 transactions each
const BUDGET_MS = Number(process.env.CALL_BUDGET_MS) || 7000;
const SIG_RE = /^[1-9A-HJ-NP-Za-km-z]{80,90}$/;

module.exports = async function handler(req, res) {
  if (cors(req, res)) return;
  const q = req.query || {};
  const wallet = String(q.wallet || '');
  const before = q.before ? String(q.before) : '';
  if (!WALLET_RE.test(wallet) || (before && !SIG_RE.test(before))) return send(res, 400, { error: 'bad_input' });

  const keys = heliusKeys();                                                    // the main key, then any backups
  if (!keys.length) return send(res, 500, { error: 'no_helius_key' });
  if ((await settings.get()).paused) return send(res, 503, { error: 'paused' });   // switched off from the dev page

  const start = Math.floor(Date.UTC(YEAR, 0, 1) / 1000);
  const end = Math.floor(Date.UTC(YEAR + 1, 0, 1) / 1000);
  const t0 = Date.now();
  const items = [];
  let cursor = before;
  let scanned = 0;
  let done = false, calls = 0;

  for (let i = 0; i < PAGES && Date.now() - t0 < BUDGET_MS; i++) {
    const page = await fetchPage(wallet, { before: cursor, start, end, key: keys });
    calls++;
    if (page.error) {
      if (!items.length && !scanned) return send(res, page.error === 'helius_busy' ? 429 : 502, { error: page.error, detail: page.detail });
      break; // hand back what we have; the browser retries from `next`
    }
    if (page.skipTo) { cursor = page.skipTo; continue; }
    if (!page.txs.length) { done = true; break; }
    scanned += page.txs.length;
    for (const tx of page.txs) {
      if (typeof tx.timestamp === 'number' && tx.timestamp < start) { done = true; continue; }
      if (typeof tx.timestamp === 'number' && tx.timestamp >= end) continue;
      const rec = reduceTx(tx, wallet);
      if (rec) items.push(rec);
    }
    cursor = page.txs[page.txs.length - 1].signature;
    if (done) break;
  }

  await stats.bump('credits', calls * 100);                         // 100 credits per enhanced-transactions call
  // History behind a cursor never changes, so those pages can sit in the CDN.
  const cache = before ? 's-maxage=86400, stale-while-revalidate=604800' : 's-maxage=120';
  send(res, 200, { year: YEAR, items, scanned, next: done ? null : cursor, done }, cache);
};
