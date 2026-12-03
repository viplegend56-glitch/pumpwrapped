'use strict';
// A small stand-in for Vercel's Redis (Upstash): an in-memory store that answers the REST
// /pipeline requests the site makes, with just the commands it uses. Used by the tests.
const db = new Map();
const zget = (k) => { if (!db.has(k)) db.set(k, new Map()); return db.get(k); };
const hget = (k) => { if (!db.has(k)) db.set(k, new Map()); return db.get(k); };
const sget = (k) => { if (!db.has(k)) db.set(k, new Set()); return db.get(k); };
const sorted = (k, asc) => Array.from(zget(k).entries()).sort((a, b) => (asc ? a[1] - b[1] : b[1] - a[1]) || (a[0] < b[0] ? -1 : 1));
const range = (list, a, b) => { const n = list.length, s = a < 0 ? n + a : a, e = b < 0 ? n + b : b; return list.slice(s, e + 1); };
function redis(c) {
  const [op, ...a] = c; const k = a[0];
  switch (op.toUpperCase()) {
    case 'PING': return 'PONG';
    case 'GET': return db.has(k) ? db.get(k) : null;
    case 'SET': if (a.slice(2).map(String).map((x) => x.toUpperCase()).includes('NX') && db.has(k)) return null; db.set(k, a[1]); return 'OK';
    case 'MGET': return a.map((x) => (db.has(x) ? db.get(x) : null));
    case 'INCR': case 'INCRBY': { const v = (Number(db.get(k)) || 0) + (op.toUpperCase() === 'INCR' ? 1 : Number(a[1])); db.set(k, String(v)); return v; }
    case 'EXPIRE': return 1;
    case 'HSET': hget(k).set(a[1], a[2]); return 1;
    case 'HGET': return hget(k).get(a[1]) ?? null;
    case 'HMGET': return a.slice(1).map((f) => hget(k).get(f) ?? null);
    case 'HINCRBY': { const v = (Number(hget(k).get(a[1])) || 0) + Number(a[2]); hget(k).set(a[1], String(v)); return v; }
    case 'HDEL': return hget(k).delete(a[1]) ? 1 : 0;
    case 'ZADD': zget(k).set(a[2], Number(a[1])); return 1;
    case 'ZREM': return zget(k).delete(a[1]) ? 1 : 0;
    case 'ZCARD': return zget(k).size;
    case 'ZRANGE': case 'ZREVRANGE': {
      const list = range(sorted(k, op.toUpperCase() === 'ZRANGE'), Number(a[1]), Number(a[2]));
      return a[3] === 'WITHSCORES' ? list.flatMap((p) => [p[0], String(p[1])]) : list.map((p) => p[0]);
    }
    case 'ZRANK': case 'ZREVRANK': { const i = sorted(k, op.toUpperCase() === 'ZRANK').findIndex((p) => p[0] === a[1]); return i < 0 ? null : i; }
    case 'SADD': sget(k).add(a[1]); return 1;
    case 'SREM': return sget(k).delete(a[1]) ? 1 : 0;
    case 'SMEMBERS': return Array.from(sget(k));
    case 'SISMEMBER': return sget(k).has(a[1]) ? 1 : 0;
  }
  throw new Error('ERR unknown command ' + op);
}


// fetch-shaped: answers POST <url>/pipeline like Upstash does.
async function answer(url, opts) {
  const results = JSON.parse(opts.body).map((c) => { try { return { result: redis(c) }; } catch (e) { return { error: e.message }; } });
  return { ok: true, status: 200, text: async () => JSON.stringify(results) };
}

module.exports = { db, redis, answer };
