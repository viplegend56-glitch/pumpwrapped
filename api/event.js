'use strict';
// POST /api/event?t=wrap|fight -> counts a finished wrap or fight for the dev page. Nothing else
// is sent or kept: no wallet, no address.

const { cors } = require('../lib/http');
const stats = require('../lib/stats');

const TYPES = { wrap: 'wraps', fight: 'fights' };

module.exports = async function handler(req, res) {
  if (cors(req, res)) return;
  const name = TYPES[String((req.query || {}).t || '')];
  if (name) await stats.bump(name, 1);
  res.statusCode = 204;
  res.setHeader('cache-control', 'no-store');
  res.end();
};
