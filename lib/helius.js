'use strict';
// Reads a wallet's transactions from Helius and boils each one down to what the
// wrap needs: how much SOL moved, which coins moved, and the fee.

const { getJson } = require('./http');

// Helius serves this API at more than one address. They are tried in order, and the one that
// answers is remembered. HELIUS_BASE pins a single address.
const BASES = process.env.HELIUS_BASE ? [process.env.HELIUS_BASE.replace(/\/+$/, '')]
  : ['https://api-mainnet.helius-rpc.com', 'https://mainnet.helius-rpc.com', 'https://api.helius.xyz'];
let good = 0;

// The key as people paste it: with spaces or quotes round it, or as the whole RPC link
// (https://mainnet.helius-rpc.com/?api-key=...). Returns the bare key.
function cleanKey(raw) {
  let k = String(raw || '').trim().replace(/^['"`]+|['"`]+$/g, '').trim();
  const m = k.match(/api-key=([^&#\s'"]+)/i);
  if (m) k = m[1];
  return k;
}
const keyShape = (k) => (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(k) ? 'ok' : 'unusual');

// Every key the server has: HELIUS_API_KEY first, then backups in HELIUS_API_KEY_1 to
// HELIUS_API_KEY_9 in that order. Each is cleaned like the main one; blanks and repeats are dropped.
const KEY_NAMES = ['HELIUS_API_KEY'].concat(Array.from({ length: 9 }, (_, i) => 'HELIUS_API_KEY_' + (i + 1)));
function heliusKeys(env = process.env) {
  const out = [];
  for (const name of KEY_NAMES) { const k = cleanKey(env[name]); if (k && !out.includes(k)) out.push(k); }
  return out;
}

// Backups take over when Helius turns a key away. That key then rests and the next one is used:
// half an hour when it's out of credits ("max usage reached") or refused, 15 seconds when it was
// only too fast (rate limit). The main key is always tried first once its rest is over. Rests are
// remembered per server instance, so a fresh one starts with the main key again.
const REST = { out: 30 * 60e3, refused: 30 * 60e3, busy: 15e3 };
const resting = new Map();
const outOfCredits = (detail) => /max.?usage|credit/i.test(String(detail || ''));
function lineUp(keys) {
  const now = Date.now(), ready = keys.filter((k) => !(resting.get(k) > now));
  if (ready.length) return ready;
  return [keys.slice().sort((a, b) => resting.get(a) - resting.get(b))[0]];   // all resting: the one that's back soonest
}
// run(key, more) does one request with one key (more = another key is waiting, so a busy key isn't
// worth waiting on); why(result) says whether that key was the problem: 'out', 'refused', 'busy',
// or 'plan' (this key can't do it, try the next without resting it). key may be one key or a list.
async function withKeys(key, run, why) {
  const list = lineUp((Array.isArray(key) ? key : [key]).map(cleanKey).filter(Boolean));
  let r;
  for (let i = 0; i < list.length; i++) {
    r = await run(list[i], i < list.length - 1);
    const w = why(r);
    if (!w) return r;
    if (REST[w]) resting.set(list[i], Date.now() + REST[w]);
  }
  return r;
}
const busyOrOut = (r) => (r.error === 'helius_busy' ? (outOfCredits(r.detail) ? 'out' : 'busy') : null);
const WSOL = 'So11111111111111111111111111111111111111112';
const STABLES = new Set([
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', // USDC
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', // USDT
  'USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB',  // USD1
]);

const r9 = (n) => Math.round(n * 1e9) / 1e9;
const r6 = (n) => Math.round(n * 1e6) / 1e6;

// One Helius enhanced transaction -> compact record, or null when the wallet's
// balances did not move.
//   s signature · t unix seconds · l net SOL change (fee included, wSOL counted)
//   f fee paid by this wallet in SOL · k [[mint, change], ...] · x stablecoin moved
//   u net change in dollar stablecoins (USDC, USDT, USD1), only when x is set
//   e failed transaction
function reduceTx(tx, wallet) {
  if (!tx || typeof tx !== 'object' || !tx.signature) return null;
  const fee = tx.feePayer === wallet ? (Number(tx.fee) || 0) / 1e9 : 0;
  if (tx.transactionError) return fee ? { s: tx.signature, t: tx.timestamp, l: r9(-fee), f: r9(fee), k: [], e: 1 } : null;

  let sol = 0;
  let sawNative = false;
  const coins = new Map();
  let stable = false, usd = 0;
  const addCoin = (mint, amt) => {
    if (!mint || !amt) return;
    if (mint === WSOL) { sol += amt; return; }
    if (STABLES.has(mint)) { stable = true; usd += amt; return; }
    coins.set(mint, (coins.get(mint) || 0) + amt);
  };

  let sawTokenBalances = false;
  for (const a of Array.isArray(tx.accountData) ? tx.accountData : []) {
    if (a.account === wallet && typeof a.nativeBalanceChange === 'number') {
      sol += a.nativeBalanceChange / 1e9;
      sawNative = true;
    }
    for (const c of Array.isArray(a.tokenBalanceChanges) ? a.tokenBalanceChanges : []) {
      if (c.userAccount !== wallet || !c.rawTokenAmount) continue;
      sawTokenBalances = true;
      const dec = Number(c.rawTokenAmount.decimals) || 0;
      addCoin(c.mint, Number(c.rawTokenAmount.tokenAmount) / Math.pow(10, dec));
    }
  }

  // Older or oddly parsed transactions: fall back to the transfer lists.
  if (!sawNative) {
    for (const n of Array.isArray(tx.nativeTransfers) ? tx.nativeTransfers : []) {
      const amt = (Number(n.amount) || 0) / 1e9;
      if (n.toUserAccount === wallet) sol += amt;
      if (n.fromUserAccount === wallet) sol -= amt;
    }
    sol -= fee;
  }
  if (!sawTokenBalances) {
    for (const t of Array.isArray(tx.tokenTransfers) ? tx.tokenTransfers : []) {
      const amt = Number(t.tokenAmount) || 0;
      if (t.toUserAccount === wallet) addCoin(t.mint, amt);
      if (t.fromUserAccount === wallet) addCoin(t.mint, -amt);
    }
  }

  const k = [];
  for (const [mint, amt] of coins) if (Math.abs(amt) > 1e-9) k.push([mint, amt]);
  if (!k.length && Math.abs(sol) < 1e-9 && !fee) return null;
  const rec = { s: tx.signature, t: tx.timestamp, l: r9(sol), f: r9(fee), k };
  if (stable) { rec.x = 1; rec.u = r6(usd); }
  return rec;
}

// One page of history (newest first), limited to [start, end) in unix seconds. key: one key or a list.
async function fetchPage(wallet, o) {
  return withKeys(o.key, (key, more) => pageWith(wallet, o, key, more), (r) => busyOrOut(r) || (r.error === 'helius_key' ? 'refused' : null));
}
async function pageWith(wallet, { before, start, end }, key, more) {
  const q = new URLSearchParams({ 'api-key': key, limit: '100' });
  if (start) q.set('gte-time', String(start));
  if (end) q.set('lt-time', String(end));
  if (before) q.set('before-signature', before);
  let r = null;
  for (let i = 0; i < BASES.length; i++) {
    const at = (good + i) % BASES.length;
    const url = `${BASES[at]}/v0/addresses/${wallet}/transactions?${q}`;
    let got = await getJson(url, { timeout: 9000 });
    if ((got.status === 429 && !more) || got.status >= 500 || got.status === 0) {
      await new Promise((ok) => setTimeout(ok, 600));
      got = await getJson(url, { timeout: 9000 });
    }
    if (!r || Array.isArray(got.data)) r = got;
    if (Array.isArray(got.data)) { good = at; break; }
    // "not allowed" or "no such page" can mean this address doesn't serve the API: try the next one
    if (![401, 403, 404].includes(got.status)) { r = got; break; }
  }
  if (Array.isArray(r.data)) return { txs: r.data };
  // Helius sometimes answers "keep searching before <signature>" instead of a page.
  const e = r.data && typeof r.data === 'object' ? r.data.error || r.data.message : '';
  const msg = e && typeof e === 'object' ? String(e.message || JSON.stringify(e)) : String(e || '');
  const m = msg.match(/before-signature[^1-9A-HJ-NP-Za-km-z]{0,40}([1-9A-HJ-NP-Za-km-z]{80,90})/) || msg.match(/([1-9A-HJ-NP-Za-km-z]{86,88})/);
  if (m && /search|query|continue|set/i.test(msg)) return { txs: [], skipTo: m[1] };
  return { error: r.status === 401 || r.status === 403 ? 'helius_key' : r.status === 429 ? 'helius_busy' : 'helius_error', status: r.status, detail: msg || r.error || r.text };
}

// ---------- the fast way: getTransactionsForAddress ----------
// One call returns up to 1,000 whole transactions for 10 credits per 100, a tenth of what the
// enhanced API above costs per transaction, and a time window can be asked for directly, so a
// year can be read as twelve months side by side. It is a Helius-only RPC method; if the key's
// plan can't use it, fetchTrades says `unavailable` and the caller falls back to fetchPage.
const RPC = process.env.HELIUS_RPC || 'https://mainnet.helius-rpc.com';

// One raw transaction (as getTransaction returns it) -> the same compact record as reduceTx.
function reduceRaw(e, wallet) {
  const tx = e && e.transaction, meta = e && e.meta;
  if (!tx || !meta || typeof tx !== 'object') return null;
  const sig = Array.isArray(tx.signatures) ? tx.signatures[0] : null;
  if (!sig) return null;
  const listed = (tx.message && tx.message.accountKeys) || [];
  let keys = listed.map((k) => (typeof k === 'string' ? k : k && k.pubkey));
  // "json" encoding lists looked-up addresses separately; balances are indexed over all of them.
  const la = meta.loadedAddresses;
  if (la && typeof listed[0] === 'string') keys = keys.concat(la.writable || [], la.readonly || []);
  const fee = keys[0] === wallet ? (Number(meta.fee) || 0) / 1e9 : 0;
  const t = e.blockTime;
  if (meta.err) return fee ? { s: sig, t, l: r9(-fee), f: r9(fee), k: [], e: 1 } : null;

  let sol = 0;
  const at = keys.indexOf(wallet);
  if (at >= 0 && Array.isArray(meta.preBalances) && Array.isArray(meta.postBalances)) {
    sol = ((Number(meta.postBalances[at]) || 0) - (Number(meta.preBalances[at]) || 0)) / 1e9;
  }
  const held = (list) => {
    const m = new Map();
    for (const b of Array.isArray(list) ? list : []) {
      if (!b || b.owner !== wallet || !b.mint) continue;
      const ui = b.uiTokenAmount || {};
      const amt = ui.uiAmountString != null ? Number(ui.uiAmountString) : (Number(ui.amount) || 0) / Math.pow(10, Number(ui.decimals) || 0);
      m.set(b.mint, (m.get(b.mint) || 0) + (isFinite(amt) ? amt : 0));
    }
    return m;
  };
  const pre = held(meta.preTokenBalances), post = held(meta.postTokenBalances);
  const k = [];
  let stable = false, usd = 0;
  for (const mint of new Set([...pre.keys(), ...post.keys()])) {
    const d = (post.get(mint) || 0) - (pre.get(mint) || 0);
    if (Math.abs(d) <= 1e-9) continue;
    if (mint === WSOL) sol += d;
    else if (STABLES.has(mint)) { stable = true; usd += d; }
    else k.push([mint, d]);
  }
  if (!k.length && Math.abs(sol) < 1e-9 && !fee) return null;
  const rec = { s: sig, t, l: r9(sol), f: r9(fee), k };
  if (stable) { rec.x = 1; rec.u = r6(usd); }
  return rec;
}

// One page of a time window [from, to) in unix seconds, newest first.
// -> { items, scanned, next } | { unavailable: true, detail } | { error, detail }
// mode 'moves' (the default) asks only for transactions in which the wallet sent or received a
// token. A well-known wallet is named in tens of thousands of other people's transactions and
// gets dusted with spam; without this, those bury the trades (seen on a real wallet: 61,000
// transactions read to find 183 trades). mode 'all' asks for everything that touches the wallet.
// mode 'out' asks only for transactions in which the wallet SENT something. Every buy sends SOL
// or dollars and every sell sends the coin, while spam only ever arrives, so this should drop
// the airdrops (two thirds of what that same wallet's read still was). It stays off until it
// has been checked against a real wallet that no buy goes missing: see `reader` in index.html.
// key: one key or a list. A key whose plan can't use the method passes the page to the next one.
async function fetchTrades(wallet, o) {
  return withKeys(o.key, (key, more) => tradesWith(wallet, o, key, more), (r) => busyOrOut(r) || (r.unavailable ? 'plan' : null));
}
async function tradesWith(wallet, o, key, more) {
  const mode = o.mode === 'all' || o.mode === 'out' ? o.mode : 'moves';
  const first = await tradesPage(wallet, o, mode, key, more);
  // If Helius turns the token-move filter down (it has rules of its own, e.g. it only works on
  // finalized blocks), read the same page without it: slower and noisier, but never a dead site.
  if (mode !== 'all' && first.error === 'helius_error' && first.params) {
    const plain = await tradesPage(wallet, o, 'all', key, more);
    if (plain.items) plain.unfiltered = first.detail;
    return plain;
  }
  return first;
}

async function tradesPage(wallet, { from, to, token, limit = 1000 }, mode, key, more) {
  const filters = { blockTime: { gte: from, lt: to }, tokenAccounts: 'balanceChanged' };
  if (mode === 'moves') filters.tokenTransfer = {};
  if (mode === 'out') filters.tokenTransfer = { direction: 'out' };
  const opts = {
    transactionDetails: 'full', encoding: 'json', maxSupportedTransactionVersion: 1,
    // Helius only answers the token-move filter for finalized blocks (about 15 seconds behind).
    sortOrder: 'desc', commitment: mode === 'all' ? 'confirmed' : 'finalized', limit, filters,
  };
  if (token) opts.paginationToken = token;
  const body = JSON.stringify({ jsonrpc: '2.0', id: 'pw', method: 'getTransactionsForAddress', params: [wallet, opts] });
  const url = `${RPC}/?api-key=${encodeURIComponent(key)}`;
  let r = await getJson(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body, timeout: 24000 });
  if ((r.status === 429 && !more) || r.status >= 500 || r.status === 0) {
    await new Promise((ok) => setTimeout(ok, 700));
    r = await getJson(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body, timeout: 20000 });
  }
  const res = r.data && r.data.result;
  if (res && Array.isArray(res.data)) {
    const items = [];
    for (const e of res.data) { const rec = reduceRaw(e, wallet); if (rec) items.push(rec); }
    const last = res.data[res.data.length - 1];
    // tail = the time of the oldest transaction on this page, so the rest of the window can be split up
    return { items, scanned: res.data.length, next: res.paginationToken || null, tail: last && typeof last.blockTime === 'number' ? last.blockTime : null };
  }
  const err = r.data && r.data.error;
  const msg = err ? String(err.message || err) : String(r.text || r.error || '');
  const code = err && typeof err === 'object' ? err.code : null;
  if (r.status === 429 || code === -32429 || /rate.?limit|too many|max.?usage/i.test(msg)) return { error: 'helius_busy', detail: msg || String(r.status) };
  // Helius didn't like what was asked (not the key, not the plan).
  if (code === -32602 || /invalid param/i.test(msg)) return { error: 'helius_error', params: true, detail: msg };
  // The method isn't there for this key (plan), or isn't known at all: use the other way instead.
  if ([401, 403, 404, 405].includes(r.status) || code === -32601 || /plan|upgrade|paid|not (available|supported|allowed|found|enabled)|unauthori|forbidden/i.test(msg)) return { unavailable: true, detail: msg || String(r.status) };
  return { error: 'helius_error', detail: msg || String(r.status) };
}

// For /api/health?check=1: ask each address for one transaction and report what it said.
async function checkKey(key) {
  const k = cleanKey(key), out = {};
  for (const base of BASES) {
    const r = await getJson(`${base}/v0/addresses/${WSOL}/transactions?${new URLSearchParams({ 'api-key': k, limit: '1' })}`, { timeout: 8000 });
    out[base.replace(/^https?:\/\//, '')] = Array.isArray(r.data) ? 'works' : (r.status || r.error || 'no answer');
  }
  return out;
}
// And whether the fast way is open to this key: one tiny call (10 credits).
async function checkFast(key, mode) {
  const now = Math.floor(Date.now() / 1000);
  const r = await fetchTrades(WSOL, { from: now - 600, to: now, key, limit: 1, mode });
  if (r.items) return r.unfiltered ? 'works, but without the spam filter (' + String(r.unfiltered).slice(0, 80) + ')' : 'works';
  return r.unavailable ? 'not on this plan (' + String(r.detail).slice(0, 80) + ')' : String(r.error) + ' (' + String(r.detail).slice(0, 80) + ')';
}

// For /api/health and the dev page: what each key says, without ever showing a key.
async function checkKeys(keys) {
  return Promise.all(keys.map(async (k) => {
    const says = await checkKey(k).catch(() => null);
    return { looks: keyShape(k), works: !!says && Object.values(says).includes('works'), says, fastReading: await checkFast(k).catch(() => 'no answer') };
  }));
}

module.exports = { reduceTx, reduceRaw, fetchPage, fetchTrades, cleanKey, keyShape, heliusKeys, checkKey, checkFast, checkKeys, WSOL, STABLES, _resting: resting };
