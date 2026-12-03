/* Pump Wrapped reader: reads one wallet's year from /api/trades.
   The page uses it to make a wrap, and the server uses it to check a leaderboard entry. Both ask
   for exactly the same addresses, so the server finds the page's answers already in Vercel's
   cache and the check costs no Helius credits. No dependencies; runs in the browser and in Node.

   1,000 transactions per call. Three calls go out together: today, this month up to last midnight,
   and the rest of the year. Most wallets fit in those three and are done. A wallet with more than
   1,000 transactions before this month gets the older months read side by side, six calls at a
   time, and a busy month is cut into four stretches so it doesn't wait on one long queue.
   Every stretch starts and ends on a fixed boundary (the year, a month, midnight UTC), so the same
   wallet asked for twice makes the same requests: a finished stretch is cached for 30 days. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PWReader = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // The address of one call: a stretch of time, and where in it to carry on from.
  function path(wallet, w, mode, next) {
    return '/api/trades?v=4&wallet=' + wallet + '&from=' + w.from + '&to=' + w.to +
      (mode && mode !== 'moves' ? '&mode=' + mode : '') + (next ? '&token=' + encodeURIComponent(next) : '');
  }

  // o: { year, wallet, get: path -> Promise<page>, mode, maxTx, now (unix seconds), onPage(scanned) }
  // -> { items, scanned, capped }   (capped: stopped at maxTx, so the oldest months are missing)
  async function readYear(o) {
    var wallet = o.wallet, mode = o.mode, maxTx = o.maxTx || 150000, year = o.year;
    var now = o.now || Math.floor(Date.now() / 1000), today = Math.floor(now / 86400) * 86400;
    var yStart = Date.UTC(year, 0, 1) / 1000, yEnd = Date.UTC(year + 1, 0, 1) / 1000;
    var lead = [], head = null;                                    // newest stretches, and everything before them
    if (now >= yEnd) head = { from: yStart, to: yEnd };
    else if (now >= yStart) {
      var mStart = Date.UTC(year, new Date(now * 1000).getUTCMonth(), 1) / 1000;
      lead.push({ from: today, to: Math.min(yEnd, today + 86400) });           // today
      if (today > mStart) lead.push({ from: mStart, to: today });              // this month up to last midnight
      if (mStart > yStart) head = { from: yStart, to: mStart };                // the year before this month
    }
    // The months that end at or before `tail` (a time inside the year), newest first.
    var monthsUpTo = function (tail) {
      var out = [], end = tail + 1;
      for (var m = 11; m >= 0; m--) {
        var from = Date.UTC(year, m, 1) / 1000, to = Date.UTC(year, m + 1, 1) / 1000;
        if (from < end) out.push({ from: from, to: Math.min(to, end) });
      }
      return out;
    };
    var items = [], scanned = 0, capped = false;
    var running = 0, waiting = [];
    var gate = function (job) {                                    // at most six calls in flight
      return new Promise(function (ok, no) {
        var run = function () { running++; job().then(ok, no).then(function () { running--; if (waiting.length) waiting.shift()(); }); };
        if (running < 6) run(); else waiting.push(run);
      });
    };
    var full = function () { return scanned >= maxTx; };
    var page = async function (w, next) {                          // one call: up to 1,000 transactions of a stretch
      var r = await gate(function () { return o.get(path(wallet, w, mode, next)); });
      scanned += r.scanned;
      if (o.onPage) o.onPage(scanned);
      return r;
    };
    // One stretch of time, newest first. -> { items, partial } (partial = stopped at the read limit)
    var readSpan = async function (w, depth) {
      var out = { items: [], partial: false }, next = '';
      for (;;) {
        var r = await page(w, next);
        out.items = out.items.concat(r.items);
        if (r.done || !r.next) return out;
        if (full()) { out.partial = true; return out; }
        // More to come. Split what's left of the stretch in four and read the parts together.
        if (!next && depth < 2 && r.tail && r.tail - w.from > 4 * 3600) {
          var step = Math.ceil((r.tail + 1 - w.from) / 4), parts = [];
          for (var k = 0; k < 4; k++) parts.push({ from: w.from + k * step, to: Math.min(w.from + (k + 1) * step, r.tail + 1) });
          var got = await Promise.all(parts.filter(function (x) { return x.to > x.from; }).map(function (x) { return readSpan(x, depth + 1); }));
          got.forEach(function (g) { out.items = out.items.concat(g.items); if (g.partial) out.partial = true; });
          return out;
        }
        next = r.next;
      }
    };
    // Read a list of stretches (newest first) six at a time; nothing older than a cut-off one is kept.
    var readAll = async function (list) {
      for (var i = 0; i < list.length && !capped; i += 6) {
        var batch = await Promise.all(list.slice(i, i + 6).map(function (w) { return readSpan(w, 0); }));
        for (var j = 0; j < batch.length; j++) {
          items = items.concat(batch[j].items);
          if (batch[j].partial) { capped = true; break; }
        }
        if (full() && i + 6 < list.length) capped = true;
      }
    };
    var first = (await Promise.all([head ? page(head, '') : null, readAll(lead)]))[0];
    if (!first || capped) return { items: items, scanned: scanned, capped: capped };
    items = items.concat(first.items);
    if (first.done || !first.next) return { items: items, scanned: scanned, capped: false };
    if (full()) return { items: items, scanned: scanned, capped: true };
    // More than one page before this month: the first page covered everything down to its oldest
    // transaction, so read from there back to January, month by month.
    await readAll(monthsUpTo(first.tail || head.to - 1));
    return { items: items, scanned: scanned, capped: capped };
  }

  return { readYear: readYear, path: path };
});
