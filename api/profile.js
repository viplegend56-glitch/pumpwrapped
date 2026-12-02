'use strict';
// GET /api/profile?user=<pump.fun username | wallet address>
// -> wallet, pump.fun profile, coins launched, current portfolio value.

const { send, memo, cors } = require('../lib/http');
const pump = require('../lib/pump');

const cache = memo(10 * 60 * 1000);

module.exports = async function handler(req, res) {
  if (cors(req, res)) return;
  const user = String((req.query && req.query.user) || '').slice(0, 120);
  const raw = req.query && req.query.raw === '1';
  if (!user) return send(res, 400, { error: 'bad_input' });

  const key = user.toLowerCase();
  if (!raw && cache.get(key)) return send(res, 200, cache.get(key), 's-maxage=600, stale-while-revalidate=3600');

  const who = await pump.resolveUser(user);
  if (who.error) {
    const status = who.error === 'bad_input' ? 400 : who.error === 'not_found' ? 404 : 502;
    return send(res, status, { error: who.error, upstream: who.upstream });
  }

  const [created, portfolio] = await Promise.all([
    pump.createdCoins(who.wallet).catch(() => ({ coins: null })),
    pump.portfolio(who.wallet).catch(() => null),
  ]);

  const body = {
    wallet: who.wallet,
    found: who.found,
    username: who.username || null,
    avatar: who.avatar || null,
    bio: who.bio || null,
    followers: who.followers ?? null,
    following: who.following ?? null,
    x: who.x || null,
    created: created.coins,            // null = lookup failed, [] = launched nothing
    portfolio,                         // { usd, sol, solUsd, tokens } or null
    links: {
      solscan: `https://solscan.io/account/${who.wallet}`,
      pump: `https://pump.fun/profile/${encodeURIComponent(who.username || who.wallet)}`,
    },
  };
  // ?raw=1 shows exactly what pump.fun returned, for checking field names.
  if (raw) return send(res, 200, Object.assign({}, body, { raw: { user: who._raw || null, created: created.raw || null } }));

  cache.set(key, body);
  send(res, 200, body, 's-maxage=600, stale-while-revalidate=3600');
};
