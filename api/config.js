'use strict';
// GET /api/config -> what the dev page controls on the site: the coin, the links, a banner, whether
// new wraps are paused, and whether the leaderboard is switched on. Cached for a minute.

const { send, cors } = require('../lib/http');
const store = require('../lib/store');
const settings = require('../lib/settings');

module.exports = async function handler(req, res) {
  if (cors(req, res)) return;
  const s = await settings.get();
  send(res, 200, {
    coin: { ca: s.ca, symbol: s.symbol },
    links: { x: s.x, telegram: s.telegram },
    banner: s.banner ? { text: s.banner, link: s.bannerLink || '' } : null,
    paused: !!s.paused,
    leaderboard: store.ready(),
  }, 'public, max-age=30, s-maxage=60, stale-while-revalidate=300');
};
