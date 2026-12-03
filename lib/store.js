'use strict';
// The site's small database: Redis from Upstash, through Vercel's Marketplace, spoken to through
// its REST API, so there is nothing to install. In Vercel: Integrations, Browse Marketplace,
// Upstash, Install (Redis, free plan), then Connect Project; Vercel adds KV_REST_API_URL and
// KV_REST_API_TOKEN by itself. Without one, the site works as before; only the leaderboard, the
// dev page's settings and the counters need it.

const { getJson } = require('./http');

function creds() {
  const url = String(process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '').trim().replace(/\/+$/, '');
  const token = String(process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '').trim();
  return /^https?:\/\//.test(url) && token ? { url, token } : null;
}
const ready = () => !!creds();

// Several commands in one request: pipe([['GET', 'a'], ['INCR', 'b']]) -> [result, result].
// Throws when the database can't be reached or refuses a command.
async function pipe(cmds, timeout) {
  const c = creds();
  if (!c) throw Object.assign(new Error('no_store'), { code: 'no_store' });
  const r = await getJson(c.url + '/pipeline', {
    method: 'POST', timeout: timeout || 6000,
    headers: { authorization: 'Bearer ' + c.token, 'content-type': 'application/json' },
    body: JSON.stringify(cmds.map((a) => a.map((x) => (typeof x === 'number' ? String(x) : x)))),
  });
  if (!r.ok || !Array.isArray(r.data)) throw Object.assign(new Error('store_' + (r.status || r.error || 'error')), { code: 'store_error' });
  return r.data.map((x) => {
    if (x && x.error) throw Object.assign(new Error('store: ' + x.error), { code: 'store_error' });
    return x ? x.result : null;
  });
}
const cmd = async (...args) => (await pipe([args]))[0];

// ['a', '1', 'b', '2'] (what WITHSCORES and HGETALL return) -> [['a', 1], ['b', 2]]
function pairs(list) {
  const out = [];
  for (let i = 0; Array.isArray(list) && i + 1 < list.length; i += 2) out.push([list[i], Number(list[i + 1])]);
  return out;
}

module.exports = { ready, pipe, cmd, pairs };
