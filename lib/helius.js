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
const WSOL = 'So11111111111111111111111111111111111111112';
const STABLES = new Set([
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', // USDC
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', // USDT
  'USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB',  // USD1
]);

const r9 = (n) => Math.round(n * 1e9) / 1e9;

// One Helius enhanced transaction -> compact record, or null when the wallet's
// balances did not move.
//   s signature · t unix seconds · l net SOL change (fee included, wSOL counted)
//   f fee paid by this wallet in SOL · k [[mint, change], ...] · x stablecoin moved
//   e failed transaction
function reduceTx(tx, wallet) {
  if (!tx || typeof tx !== 'object' || !tx.signature) return null;
  const fee = tx.feePayer === wallet ? (Number(tx.fee) || 0) / 1e9 : 0;
  if (tx.transactionError) return fee ? { s: tx.signature, t: tx.timestamp, l: r9(-fee), f: r9(fee), k: [], e: 1 } : null;

  let sol = 0;
  let sawNative = false;
  const coins = new Map();
  let stable = false;
  const addCoin = (mint, amt) => {
    if (!mint || !amt) return;
    if (mint === WSOL) { sol += amt; return; }
    if (STABLES.has(mint)) { stable = true; return; }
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
  if (stable) rec.x = 1;
  return rec;
}

// One page of history (newest first), limited to [start, end) in unix seconds.
async function fetchPage(wallet, { before, start, end, key }) {
  const q = new URLSearchParams({ 'api-key': cleanKey(key), limit: '100' });
  if (start) q.set('gte-time', String(start));
  if (end) q.set('lt-time', String(end));
  if (before) q.set('before-signature', before);
  let r = null;
  for (let i = 0; i < BASES.length; i++) {
    const at = (good + i) % BASES.length;
    const url = `${BASES[at]}/v0/addresses/${wallet}/transactions?${q}`;
    let got = await getJson(url, { timeout: 9000 });
    if (got.status === 429 || got.status >= 500 || got.status === 0) {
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
  const msg = r.data && typeof r.data === 'object' ? String(r.data.error || r.data.message || '') : '';
  const m = msg.match(/before-signature[^1-9A-HJ-NP-Za-km-z]{0,40}([1-9A-HJ-NP-Za-km-z]{80,90})/) || msg.match(/([1-9A-HJ-NP-Za-km-z]{86,88})/);
  if (m && /search|query|continue|set/i.test(msg)) return { txs: [], skipTo: m[1] };
  return { error: r.status === 401 || r.status === 403 ? 'helius_key' : r.status === 429 ? 'helius_busy' : 'helius_error', status: r.status, detail: msg || r.error || r.text };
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

module.exports = { reduceTx, fetchPage, cleanKey, keyShape, checkKey, WSOL, STABLES };
