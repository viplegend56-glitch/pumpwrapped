'use strict';
// GET /api/health          -> { ok, helius, keyLooks, year }. Calls nothing upstream.
// GET /api/health?check=1  -> also asks Helius for one transaction with the key and says what
//                             came back, so a rejected key shows up here. The key is never shown.

const { send, cors } = require('../lib/http');
const { cleanKey, keyShape, checkKey } = require('../lib/helius');

module.exports = async function handler(req, res) {
  if (cors(req, res)) return;
  const key = cleanKey(process.env.HELIUS_API_KEY);
  const body = {
    ok: true,
    helius: !!key,                                   // true = a key is set
    keyLooks: key ? keyShape(key) : 'missing',       // "ok" = shaped like a Helius key (36 characters, four dashes)
    keyLength: key.length,
    year: Number(process.env.WRAPPED_YEAR) || 2026,
  };
  if (key && req.query && req.query.check === '1') {
    body.heliusSays = await checkKey(key).catch(() => null);   // "works", or the status Helius answered with (401 = key rejected)
    body.heliusWorks = !!body.heliusSays && Object.values(body.heliusSays).includes('works');
  }
  send(res, 200, body);
};
