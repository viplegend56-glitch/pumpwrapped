'use strict';
// GET /api/trades?wallet=<address>&from=<unix>&to=<unix>&token=<page token>&mode=<moves|out|all>
// The fast, cheap way to read a wallet: one page (up to 1,000 transactions) of a time window,
// boiled down to the same compact records /api/txs returns. The browser asks for the year as
// twelve months, a few at a time, and follows `next` inside each month.
// Answers 501 { error: 'trades_unavailable' } when the Helius key can't use the method; the
// browser then reads the wallet through /api/txs instead.

const { send, cors, WALLET_RE } = require('../lib/http');
const { fetchTrades, heliusKeys } = require('../lib/helius');
const settings = require('../lib/settings');
const stats = require('../lib/stats');

const YEAR = Number(process.env.WRAPPED_YEAR) || 2026;
const PER_CALL = Math.max(100, Math.min(1000, Number(process.env.TRADES_PER_CALL) || 1000));
const TOKEN_RE = /^[0-9]{1,15}:[0-9]{1,9}$/;

module.exports = async function handler(req, res) {
  if (cors(req, res)) return;
  const q = req.query || {};
  const wallet = String(q.wallet || '');
  const token = q.token ? String(q.token) : '';
  const start = Math.floor(Date.UTC(YEAR, 0, 1) / 1000), end = Math.floor(Date.UTC(YEAR + 1, 0, 1) / 1000);
  const from = Math.max(start, Math.floor(Number(q.from)) || start);
  const to = Math.min(end, Math.floor(Number(q.to)) || end);
  // moves = only transactions that move the wallet's tokens; out = only those where it sent something
  const mode = q.mode === 'all' || q.mode === 'out' ? q.mode : 'moves';
  if (!WALLET_RE.test(wallet) || (token && !TOKEN_RE.test(token)) || !(to > from)) return send(res, 400, { error: 'bad_input' });

  const keys = heliusKeys();                                                    // the main key, then any backups
  if (!keys.length) return send(res, 500, { error: 'no_helius_key' });
  if ((await settings.get()).paused) return send(res, 503, { error: 'paused' });   // switched off from the dev page

  const page = await fetchTrades(wallet, { from, to, token, key: keys, limit: PER_CALL, mode });
  if (page.unavailable) return send(res, 501, { error: 'trades_unavailable', detail: page.detail });
  if (page.error) return send(res, page.error === 'helius_busy' ? 429 : 502, { error: page.error, detail: page.detail });
  await stats.bump('credits', stats.tradeCredits(page.scanned));

  // A window that has already ended never changes, so its pages sit in the CDN for 30 days and
  // the next person to wrap the same wallet spends no Helius credits on them. (The page sends a
  // ?v= number; raising it there makes every address new, if how transactions are read changes.)
  const closed = to <= Math.floor(Date.now() / 1000) - 600;
  send(res, 200, { year: YEAR, items: page.items, scanned: page.scanned, next: page.next, tail: page.tail, done: !page.next },
    closed ? 'public, max-age=300, s-maxage=2592000' : 'public, max-age=60, s-maxage=120');
};
