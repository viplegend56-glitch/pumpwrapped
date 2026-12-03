'use strict';
// GET /api/health          -> { ok, helius, keyLooks, backupKeys, year }. Calls nothing upstream.
// GET /api/health?check=1  -> also asks Helius for one transaction with each key and says what
//                             came back, so a rejected key shows up here. No key is ever shown.
// GET /api/health?lookup=NAME -> tries every way of finding that pump.fun username's wallet and
//                             says what each one answered (403 = pump.fun refused this server).

const { send, cors } = require('../lib/http');
const { keyShape, heliusKeys, checkKey, checkFast, checkKeys } = require('../lib/helius');
const pump = require('../lib/pump');

module.exports = async function handler(req, res) {
  if (cors(req, res)) return;
  const keys = heliusKeys(), key = keys[0] || '';
  const body = {
    ok: true,
    helius: !!key,                                   // true = a key is set
    keyLooks: key ? keyShape(key) : 'missing',       // "ok" = shaped like a Helius key (36 characters, four dashes)
    keyLength: key.length,
    backupKeys: Math.max(0, keys.length - 1),        // HELIUS_API_KEY_1 to _9, used when the main one is turned away
    year: Number(process.env.WRAPPED_YEAR) || 2026,
  };
  if (key && req.query && req.query.check === '1') {
    body.heliusSays = await checkKey(key).catch(() => null);   // "works", or the status Helius answered with (401 = key rejected)
    body.heliusWorks = !!body.heliusSays && Object.values(body.heliusSays).includes('works');
    body.fastReading = await checkFast(key).catch(() => 'no answer');    // "works" = wallets are read the fast, cheap way
    body.fastReadingOut = await checkFast(key, 'out').catch(() => 'no answer');   // the stricter spam filter (reader: 'out')
    if (keys.length > 1) body.backups = (await checkKeys(keys.slice(1)).catch(() => [])).map((b, i) => Object.assign({ key: 'backup ' + (i + 1) }, b));
  }
  if (req.query && req.query.lookup) body.lookup = await pump.lookupReport(String(req.query.lookup).slice(0, 120)).catch(() => null);
  send(res, 200, body);
};
