/* Pump Wrapped front end: form -> read the wallet -> story cards -> share card. */
(function () {
  'use strict';

  var C = Object.assign({ year: 2026, brand: 'Pump Wrapped', site: '', xUrl: '', coin: { ca: '', symbol: '' }, maxTx: 60000, maxCoins: 600, api: '', reader: 'moves' }, window.PW_CONFIG || {});
  var E = window.PWEngine;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var SITE = (C.site || (location.origin + location.pathname)).replace(/\/$/, '');
  // Where the API runs. Empty = this same address. On your own computer (node test/local.js)
  // and on the Vercel link itself, the API is always at the same address as the page.
  var API = String(C.api || '').trim().replace(/\/+$/, '');
  if (API && !/^https?:\/\//i.test(API)) API = 'https://' + API;
  if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) || /\.vercel\.app$/.test(location.hostname)) API = '';
  // Which transactions to ask Helius for: 'moves' (the wallet sent or received a token) or 'out'
  // (the wallet sent something: fewer transactions, no airdrop spam). ?reader=out on the address
  // tries one without changing the setting; a wrap read that way is not kept in the browser.
  var readerTry = (/[?&]reader=(moves|out|all)\b/.exec(location.search) || [])[1] || '';
  var READER = readerTry || (/^(moves|out|all)$/.test(C.reader) ? C.reader : 'moves');

  /* ---------- formatting ---------- */
  var nf = new Intl.NumberFormat('en-US');
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var int = function (n) { return nf.format(Math.round(n)); };
  var plural = function (n, one, many) { return int(n) + ' ' + (Math.round(n) === 1 ? one : (many || one + 's')); };
  function num(n) { var a = Math.abs(n), d = a >= 100 ? 0 : a >= 10 ? 1 : a >= 1 ? 2 : 3; return a.toLocaleString('en-US', { maximumFractionDigits: d }); }
  function sol(n, sign) { return (n < 0 ? '−' : sign && n > 0 ? '+' : '') + num(n) + ' SOL'; }
  function usd(n, sign) {
    var a = Math.abs(n), s = a >= 1e6 ? (a / 1e6).toFixed(a >= 1e7 ? 1 : 2) + 'M' : a >= 1e4 ? (a / 1e3).toFixed(1) + 'K' : int(a);
    return (n < 0 ? '−' : sign && n > 0 ? '+' : '') + '$' + s;
  }
  function dur(s) {
    if (s < 90) return Math.round(s) + 's';
    if (s < 5400) return Math.round(s / 60) + 'm';
    if (s < 172800) { var h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60); return h + 'h' + (m ? ' ' + m + 'm' : ''); }
    return Math.round(s / 86400) + ' days';
  }
  var hourLabel = function (h) { return (h % 12 || 12) + (h < 12 ? 'am' : 'pm'); };
  var dateLabel = function (iso) { return new Date(iso + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }); };
  var short = function (w) { return w ? w.slice(0, 4) + '…' + w.slice(-4) : ''; };
  var coinName = function (c) { return c.name || (c.symbol ? '$' + c.symbol : short(c.mint)); };
  var handle = function (W) { return W.profile.username ? '@' + W.profile.username : short(W.wallet); };

  /* ---------- API ---------- */
  var MESSAGES = {
    bad_input: 'That doesn’t look like a pump.fun username or a Solana wallet address.',
    not_found: 'No pump.fun profile with that name. Check the spelling, or paste the wallet address instead.',
    pump_unreachable: 'pump.fun didn’t answer the username lookup. Paste the wallet address instead and it will still work.',
    pump_blocked: 'pump.fun isn\u2019t letting this site look up usernames right now. Paste the wallet address instead: it\u2019s on the pump.fun profile, right under the name.',
    no_helius_key: 'This site is missing its Helius key. Set HELIUS_API_KEY on the server.',
    helius_key: 'Helius rejected this site\u2019s API key, so wallets can\u2019t be read yet. The key on the server needs replacing.',
    helius_busy: 'Too many wraps at once. Give it a minute and try again.',
    helius_error: 'Couldn’t read the chain just now. Try again in a minute.',
    offline: 'Couldn\u2019t reach the wallet reader. Try again in a minute.',
    server_down: 'The wallet reader is down right now. Try again in a few minutes.',
    no_api: 'Lookups aren\u2019t switched on yet. Check back soon.',
    empty: 'No trades found for this wallet in ' + C.year + '. Check the username, or paste the wallet you actually trade from.',
    need_two: 'Enter two players: a pump.fun username or a wallet address for each.',
    same: 'That\u2019s the same wallet twice. Pick two different players.',
    cancelled: ''
  };
  function fail(code) { var e = new Error(code); e.code = code; return e; }

  async function api(path, opts) {
    var res;
    try { res = await fetch(API + path, opts); } catch (_) { throw fail('offline'); }
    var body = null;
    try { body = await res.json(); } catch (_) {
      if (res.status === 404 || res.status === 405 || res.ok) {
        console.warn('Pump Wrapped: no wallet reader at ' + (API || location.origin) + '/api. Put your Vercel link in the api setting at the top of index.html.');
        throw fail('no_api');
      }
      if (res.status >= 500) console.warn('Pump Wrapped: the server at ' + (API || location.origin) + ' answered ' + res.status + ' without data. Open /api/health on it to check it is running.');
      throw fail(res.status >= 500 ? 'server_down' : 'helius_error');
    }
    if (!res.ok) throw fail(body && body.error ? body.error : 'helius_error');
    return body;
  }
  var wait = function (ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); };

  var cacheKey = function (wallet) { return 'pw:' + C.year + ':' + wallet; };
  function cacheGet(wallet) {
    if (readerTry) return null;
    try { var v = JSON.parse(localStorage.getItem(cacheKey(wallet))); return v && v.v === 2 && Date.now() - v.at < 6 * 3600e3 ? v.W : null; } catch (_) { return null; }
  }
  function cacheSet(W) { if (readerTry) return; try { localStorage.setItem(cacheKey(W.wallet), JSON.stringify({ v: 2, at: Date.now(), W: W })); } catch (_) {} }

  // One API call, retried a few times when Helius is busy.
  async function patient(path, token) {
    for (var misses = 0; ; ) {
      if (token.cancelled) throw fail('cancelled');
      try { return await api(path); }
      catch (err) {
        if ((err.code === 'helius_busy' || err.code === 'helius_error' || err.code === 'server_down') && ++misses <= 3) { await wait(1200 * misses); continue; }
        throw err;
      }
    }
  }

  // The fast way: 1,000 transactions per call, a tenth of the Helius credits of the slow way.
  // Three calls go out together: today, this month up to last midnight, and the rest of the year.
  // Most wallets fit in those three and are done. A wallet with more than 1,000 transactions
  // before this month gets the older months read side by side, six calls at a time, and a busy
  // month is cut into four stretches so it doesn't wait on one long queue.
  // Every stretch starts and ends on a fixed boundary (the year, a month, midnight UTC), so the
  // same wallet asked for twice makes the same requests, and the server's answers to them are
  // kept by the CDN: a finished stretch for 30 days, today's for two minutes. A repeat wrap of
  // the same wallet, by anyone, then costs no Helius credits except for today.
  var fastOff = false;
  async function readFast(wallet, progress, token, mode) {
    var now = Math.floor(Date.now() / 1000), today = Math.floor(now / 86400) * 86400;
    var yStart = Date.UTC(C.year, 0, 1) / 1000, yEnd = Date.UTC(C.year + 1, 0, 1) / 1000;
    var lead = [], head = null;                                    // newest stretches, and everything before them
    if (now >= yEnd) head = { from: yStart, to: yEnd };
    else if (now >= yStart) {
      var mStart = Date.UTC(C.year, new Date(now * 1000).getUTCMonth(), 1) / 1000;
      lead.push({ from: today, to: Math.min(yEnd, today + 86400) });           // today
      if (today > mStart) lead.push({ from: mStart, to: today });              // this month up to last midnight
      if (mStart > yStart) head = { from: yStart, to: mStart };                // the year before this month
    }
    // The months that end at or before `tail` (a time inside the year), newest first.
    var monthsUpTo = function (tail) {
      var out = [], end = tail + 1;
      for (var m = 11; m >= 0; m--) {
        var from = Date.UTC(C.year, m, 1) / 1000, to = Date.UTC(C.year, m + 1, 1) / 1000;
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
    var full = function () { return scanned >= C.maxTx; };
    var page = async function (w, next) {                          // one call: up to 1,000 transactions of a stretch
      var r = await gate(function () {
        return patient('/api/trades?v=4&wallet=' + wallet + '&from=' + w.from + '&to=' + w.to + (mode && mode !== 'moves' ? '&mode=' + mode : '') + (next ? '&token=' + encodeURIComponent(next) : ''), token);
      });
      scanned += r.scanned;
      progress({ count: scanned, stage: 'Reading the chain' });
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
    progress({ stage: 'Reading the chain' });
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

  // The slow way: the enhanced-transactions API, 100 per page, one page after another.
  async function readSlow(wallet, progress, token) {
    var items = [], scanned = 0, before = '', capped = false;
    for (;;) {
      var page = await patient('/api/txs?wallet=' + wallet + (before ? '&before=' + before : ''), token);
      items = items.concat(page.items);
      scanned += page.scanned;
      progress({ count: scanned, stage: 'Reading the chain' });
      if (page.done || !page.next) break;
      if (page.next === before && !page.items.length) break;
      before = page.next;
      if (scanned >= C.maxTx) { capped = true; break; }
    }
    return { items: items, scanned: scanned, capped: capped, slow: true };
  }

  // Username -> wallet -> transactions -> prices -> finished wrap.
  async function getWrap(input, progress, token) {
    progress({ stage: 'Finding your wallet' });
    var profile = await api('/api/profile?user=' + encodeURIComponent(input.trim()));
    var cached = cacheGet(profile.wallet);
    if (cached) return cached;

    // What SOL cost on each day of the year, for coins traded against dollars. Fetched while the
    // wallet is being read; without it those trades are left out, as they used to be.
    var solP = api('/api/sol').then(function (r) { return r && Array.isArray(r.days) ? r.days : null; }).catch(function () { return null; });
    var read;
    try { read = fastOff ? null : await readFast(profile.wallet, progress, token, READER); }
    catch (err) {
      // The server can't read the fast way (older server, or the Helius plan doesn't have it): read the slow way.
      if (err.code !== 'trades_unavailable' && err.code !== 'no_api') throw err;
      fastOff = true;
    }
    if (!read) read = await readSlow(profile.wallet, progress, token);
    var items = read.items, scanned = read.scanned, capped = read.capped;

    var solDay = await solP;
    var agg = E.aggregate(items, { year: C.year, solDay: solDay });
    // The fast way asks only for transactions that move the wallet's tokens. If that finds no
    // trades at all, look once more at everything before saying the wallet is empty.
    if (!(agg.totals.buys + agg.totals.sells) && !fastOff && !read.slow && READER !== 'all') {
      read = await readFast(profile.wallet, progress, token, 'all');
      items = read.items; scanned = read.scanned; capped = read.capped;
      agg = E.aggregate(items, { year: C.year, solDay: solDay });
    }
    if (!(agg.totals.buys + agg.totals.sells)) throw fail('empty');

    progress({ count: scanned, stage: 'Pricing ' + plural(agg.positions.length, 'coin') });
    var want = E.metaWanted(agg, C.maxCoins), tokens = {}, solUsd = null, jobs = [];
    var post = function (body) {
      return api('/api/tokens', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(function () { return null; });
    };
    var merge = function (r) {
      if (!r) return;
      if (r.solUsd) solUsd = r.solUsd;
      Object.keys(r.tokens || {}).forEach(function (m) {
        var next = r.tokens[m], old = tokens[m];
        tokens[m] = next.missing ? (old || next) : Object.assign({}, old && !old.missing ? old : {}, next);
      });
    };
    for (var i = 0; i < want.mints.length || i === 0; i += 90) jobs.push({ mints: want.mints.slice(i, i + 90) });
    // Price history for the sold coins most likely to have run after you left. With fewer sold
    // coins than the limit, every one of them is looked up whatever today's prices are, so that
    // goes out together with the prices; otherwise the prices decide which coins, in a second pass.
    var peaks = E.fumbleWanted(agg, {}, 24), together = peaks.length < 24;
    if (together) for (var q = 0; q < peaks.length; q += 12) jobs.push({ mints: [], peaks: peaks.slice(q, q + 12) });
    if (token.cancelled) throw fail('cancelled');
    (await Promise.all(jobs.map(post))).forEach(merge);
    if (token.cancelled) throw fail('cancelled');
    peaks = together ? [] : E.fumbleWanted(agg, tokens, 24);
    if (peaks.length) {
      progress({ count: scanned, stage: 'Checking what you sold too early' });
      (await Promise.all([post({ mints: [], peaks: peaks.slice(0, 12) }), peaks.length > 12 ? post({ mints: [], peaks: peaks.slice(12) }) : null])).forEach(merge);
    }

    progress({ count: scanned, stage: 'Wrapping it up' });
    var W = E.finalize(agg, tokens, { profile: profile, solUsd: solUsd, capped: capped });
    cacheSet(W);
    return W;
  }

  /* ---------- loader ---------- */
  var loader = $('#loader'), bubble = $('#bubble'), token = { cancelled: false };
  function showLoader(title) {
    token = { cancelled: false };
    $('#load-title').textContent = title || 'Blowing up your year';
    $('#load-count').textContent = ''; $('#load-stage').textContent = '';
    bubble.classList.remove('pop'); bubble.style.setProperty('--p', 0);
    loader.hidden = false; document.body.style.overflow = 'hidden';
    return token;
  }
  function onProgress(p) {
    if (p.count != null) {
      $('#load-count').textContent = plural(p.count, 'transaction') + ' read';
      bubble.style.setProperty('--p', (1 - Math.exp(-p.count / 4000)).toFixed(3));
    }
    if (p.stage) $('#load-stage').textContent = p.stage;
  }
  async function hideLoader(pop) {
    if (pop && !reduceMotion) { bubble.style.setProperty('--p', 1); bubble.classList.add('pop'); await wait(300); }
    loader.hidden = true; document.body.style.overflow = '';
  }
  $('#load-cancel').addEventListener('click', function () { token.cancelled = true; hideLoader(false); });

  /* ---------- slides ---------- */
  function coinChip(c) {
    var letter = esc((c.symbol || c.name || '?').slice(0, 1).toUpperCase());
    var img = c.image ? '<img src="' + esc(c.image) + '" alt="" loading="lazy" referrerpolicy="no-referrer">' : '';
    var inner = '<span class="coin-pic" data-l="' + letter + '">' + img + '</span><span class="coin-name">' + esc(coinName(c)) + '</span>' +
      (c.symbol && c.name ? '<small>$' + esc(c.symbol) + '</small>' : '');
    var href = /pump$/.test(c.mint) ? 'https://pump.fun/coin/' + c.mint : 'https://solscan.io/token/' + c.mint;
    return '<a class="coin" href="' + esc(href) + '" target="_blank" rel="noopener">' + inner + '</a>';
  }
  function icon(id, cls) { return '<svg viewBox="0 0 48 48" class="' + (cls || '') + '" aria-hidden="true"><use href="#i-' + id + '"/></svg>'; }

  var BUB = '<div class="s-deco bub" aria-hidden="true"></div>';
  var BURST = '<div class="s-deco bub popme" aria-hidden="true"></div><svg class="s-deco burst" viewBox="0 0 30 30" aria-hidden="true"><use href="#i-pop"/></svg>';
  function hoursHtml(W) {
    var h = W.time.hours, max = Math.max.apply(null, h) || 1;
    return '<div class="hours" role="img" aria-label="Trades by hour of day">' + h.map(function (n, i) {
      return '<i class="' + (i === W.time.peakHour ? 'top' : '') + '" style="height:' + Math.round(n / max * 100) + '%;animation-delay:' + (1.3 + i * 0.03).toFixed(2) + 's"></i>'; }).join('') +
      '</div><div class="hour-labels" aria-hidden="true"><span>12am</span><span>6am</span><span>noon</span><span>6pm</span><span>11pm</span></div>';
  }
  function calendarHtml(W) {
    var offset = new Date(Date.UTC(W.year, 0, 1)).getUTCDay(), cal = W.time.calendar, max = Math.max.apply(null, cal) || 1, out = '';
    for (var i = 0; i < offset; i++) out += '<i class="off"></i>';
    for (var d = 0; d < cal.length; d++) {
      var n = cal[d], l = !n ? '' : n / max > 0.6 ? 'l3' : n / max > 0.25 ? 'l2' : 'l1';
      out += '<i class="' + l + '" style="animation-delay:' + (0.45 + Math.floor((d + offset) / 7) * 0.022).toFixed(3) + 's"></i>';
    }
    return '<div class="cal" role="img" aria-label="Trades per day across the year">' + out + '</div>';
  }
  function monthsHtml(W) {
    var m = W.pnl.months, max = Math.max.apply(null, m.map(Math.abs)) || 1, out = '';
    m.forEach(function (v, i) {
      var h = Math.max(2, Math.round(Math.abs(v) / max * 100)), delay = ';animation-delay:' + (1.0 + i * 0.07).toFixed(2) + 's';
      out += '<div class="m">' + (v >= 0 ? '<i style="height:' + (v ? h : 0) + '%' + delay + '"></i>' : '<i class="neg" style="height:' + h + '%' + delay + '"></i>') + '</div>';
    });
    return '<div class="months ' + (W.pnl.sol >= 0 ? 'pos' : '') + '" role="img" aria-label="Profit and loss by month">' + out + '</div>' +
      '<div class="month-labels" aria-hidden="true">' + 'JFMAMJJASOND'.split('').map(function (c) { return '<span>' + c + '</span>'; }).join('') + '</div>';
  }
  function pipsHtml(rate) {
    var w = Math.round(rate * 100), out = '';
    for (var i = 0; i < 100; i++) out += '<i class="' + (i < w ? 'w' : '') + '" style="animation-delay:' + (0.8 + i * 0.014).toFixed(3) + 's"></i>';
    return '<div class="pips" aria-hidden="true">' + out + '</div>';
  }

  function buildSlides(W) {
    var S = [], T = W.totals, name = handle(W);
    var add = function (bg, html, dark) { S.push({ bg: bg, html: html, dark: !!dark }); };
    var foot = '<div class="s-foot"><span>' + esc(C.brand) + ' ' + W.year + '</span><span>' + esc(name) + '</span></div>';

    // 1. cover
    var av = W.profile.avatar ? '<img src="' + esc(W.profile.avatar) + '" alt="" referrerpolicy="no-referrer">' : '';
    var links = '<div class="s-links"><a class="btn" href="https://solscan.io/account/' + esc(W.wallet) + '" target="_blank" rel="noopener">View wallet on Solscan</a>' +
      (W.profile.found ? '<a class="btn ghost" href="' + esc(W.profile.links && W.profile.links.pump || 'https://pump.fun/profile/' + W.wallet) + '" target="_blank" rel="noopener">pump.fun profile</a>' : '') + '</div>';
    add('yellow', '<div class="avatar"><span style="grid-area:1/1">' + esc((W.profile.username || 'P').slice(0, 1).toUpperCase()) + '</span>' + av + '</div>' +
      '<p class="s-kicker">' + esc(name) + '</p><h2 class="s-big" data-fit style="white-space:normal;font-size:4.2rem">Your ' + W.year + ' on pump.fun</h2>' +
      '<p class="s-sub">Wallet <b>' + esc(short(W.wallet)) + '</b>' + (W.profile.followers != null ? ' with <b>' + plural(W.profile.followers, 'follower') + '</b>' : '') + '.' +
      (W.profile.portfolioUsd != null ? ' Holding <b>' + usd(W.profile.portfolioUsd) + '</b> today.' : '') + ' Tap to open the pack.</p>' + links + BUB + foot);

    // 2. volume
    add('pink', '<p class="s-kicker">You showed up.</p><h2 class="s-big" data-fit data-count>' + plural(T.trades, 'trade') + '</h2>' +
      '<p class="s-sub">Across <b>' + plural(T.coins, 'coin') + '</b> on <b>' + plural(T.activeDays, 'different day') + '</b>. ' +
      '<b>' + sol(T.volume) + '</b> went through your wallet, ' + int(T.buys) + ' buys and ' + int(T.sells) + ' sells.' +
      (W.notes.capped ? ' You hit the read limit, so this is your most recent ' + int(C.maxTx) + ' transactions.' : '') + '</p>' + BUB + foot);

    // 3. calendar
    var facts = '';
    if (W.time.busiest) facts += '<li>Busiest day <b>' + dateLabel(W.time.busiest.date) + ', ' + plural(W.time.busiest.n, 'trade') + '</b></li>';
    facts += '<li>Longest streak <b>' + plural(W.time.streak, 'day') + ' in a row</b></li>';
    if (W.time.peakHour != null) facts += '<li>Favourite hour <b>' + hourLabel(W.time.peakHour) + '</b></li>';
    add('paper', '<p class="s-kicker">Your year, one square per day.</p><div style="margin-top:1.4rem">' + calendarHtml(W) + '</div><ul class="facts">' + facts + '</ul>' +
      '<div class="s-art">' + hoursHtml(W) + '</div><p class="s-sub" style="margin-top:1.1rem">' + (W.time.peakHour != null && (W.time.peakHour >= 22 || W.time.peakHour <= 4) ? 'Peak hours in the dead of night. Sleep is for people without bags.' : 'Darker squares mean more trades. The bars show when in the day you made them.') + '</p>' + foot);

    // 4. profit and loss
    var up = W.pnl.sol >= 0;
    add(up ? 'mint' : 'red', '<p class="s-kicker">' + (up ? 'After all of it, you finished the year up.' : 'After all of it, you finished the year down.') + '</p>' +
      '<h2 class="s-big" data-fit data-count>' + sol(W.pnl.sol, true) + '</h2>' +
      '<p class="s-sub">' + (W.pnl.usd != null ? 'About <b>' + usd(W.pnl.usd, true) + '</b> at today’s SOL price. ' : '') + 'Realized only' +
      (W.pnl.open ? '; the ' + plural(W.pnl.open, 'bag') + ' you still hold ' + (W.pnl.open === 1 ? 'doesn’t' : 'don’t') + ' count.' : '.') + '</p>' +
      '<ul class="facts">' + (W.pnl.bestDay ? '<li>Best day <b>' + dateLabel(W.pnl.bestDay.date) + ', ' + sol(W.pnl.bestDay.sol, true) + '</b></li>' : '') +
      (W.pnl.worstDay ? '<li>Worst day <b>' + dateLabel(W.pnl.worstDay.date) + ', ' + sol(W.pnl.worstDay.sol) + '</b></li>' : '') + '</ul>' +
      '<div class="s-art s-push">' + monthsHtml(W) + '</div>' + foot, !up);

    // 5. win rate
    add('ink', '<p class="s-kicker">Your win rate</p><h2 class="s-big" data-fit data-count>' + Math.round(W.win.rate * 100) + '%</h2>' +
      '<p class="s-sub"><b>' + plural(W.win.wins, 'winner') + '</b> and <b>' + plural(W.win.losses, 'loser') + '</b> out of ' + plural(W.win.closed, 'finished coin') + '.</p>' +
      '<div class="s-art">' + pipsHtml(W.win.rate) + '</div>' + foot, true);

    // 6. best trade
    if (W.best) add('yellow', '<p class="s-kicker">Your best trade</p>' + coinChip(W.best) + '<h2 class="s-big" data-fit data-count>' + sol(W.best.pnl, true) + '</h2>' +
      '<p class="s-sub"><b>' + sol(W.best.cost) + '</b> in' + (W.best.mult ? ', <b>' + (W.best.mult >= 10 ? Math.round(W.best.mult) : W.best.mult.toFixed(1)) + 'x</b> back' : '') +
      (W.best.hold ? ', held for ' + dur(W.best.hold) : '') + '. Frame this one.</p>' + BUB + foot);

    // 7. worst trade
    if (W.worst) add('red', '<p class="s-kicker">And your worst</p>' + coinChip(W.worst) + '<h2 class="s-big" data-fit data-count>' + sol(W.worst.pnl) + '</h2>' +
      '<p class="s-sub"><b>' + sol(W.worst.cost) + '</b> in, <b>' + sol(Math.max(0, W.worst.cost + W.worst.pnl)) + '</b> back.' +
      (W.worst.dead ? ' The coin is dead now.' : '') + ' We don’t have to talk about it.</p>' + BURST + foot, true);

    // 8. rugs
    var pops = ''; for (var r = 0; r < Math.min(W.rugs.count, 48); r++) pops += '<svg viewBox="0 0 30 30" aria-hidden="true" style="animation-delay:' + (1.2 + r * 0.04).toFixed(2) + 's"><use href="#i-pop"/></svg>';
    add('ink', '<p class="s-kicker">Bubbles that popped on you</p><h2 class="s-big" data-fit data-count>' + plural(W.rugs.count, 'rug') + '</h2>' +
      '<p class="s-sub">' + (W.rugs.count ? '<b>' + sol(W.rugs.sol) + '</b> gone. Each one took 80% or more off you and the coin is now worth under $15K.' : 'Not one. Either you’re careful or you’re the one doing the rugging.') + '</p>' +
      '<ul class="facts">' + W.rugs.worst.map(function (c) { return '<li>' + esc(coinName(c)) + ' <b>' + sol(c.pnl) + '</b></li>'; }).join('') + '</ul>' +
      '<div class="s-art s-push"><div class="pops" style="color:var(--pink)">' + pops + '</div></div>' + foot, true);

    // 9. left on the table
    if (W.fumble) add('pink', '<p class="s-kicker">You left this much on the table</p><h2 class="s-big" data-fit data-count>' + usd(W.fumble.total) + '</h2>' +
      '<p class="s-sub">That is what ' + (W.fumble.coins === 1 ? 'one coin' : int(W.fumble.coins) + ' coins') + ' you sold went on to be worth at the top, on top of what you got.</p>' +
      '<ul class="facts"><li>Biggest fumble <b>' + esc(coinName(W.fumble.coin)) + '</b></li><li>You sold for <b>' + usd(W.fumble.soldUsd) + '</b></li><li>Worth at the top <b>' + usd(W.fumble.usd + W.fumble.soldUsd) + '</b></li></ul>' + BURST + foot);

    // 10. most aped
    if (W.aped) add('yellow', '<p class="s-kicker">The one you couldn’t leave alone</p>' + coinChip(W.aped) + '<h2 class="s-big" data-fit data-count>' + plural(W.aped.trades, 'trade') + '</h2>' +
      '<p class="s-sub">' + int(W.aped.buys) + ' buys and ' + int(W.aped.sells) + ' sells on one coin, for a net <b>' + sol(W.aped.pnl || 0, true) + '</b>.</p>' + BUB + foot);

    // 11. hold time
    if (W.hold.median != null) {
      var hf = '';
      if (W.hold.fastest) hf += '<li>Fastest flip <b>' + dur(W.hold.fastest.hold) + ' on ' + esc(coinName(W.hold.fastest)) + '</b></li>';
      if (W.hold.longest) hf += '<li>Longest hold <b>' + dur(W.hold.longest.hold) + ' on ' + esc(coinName(W.hold.longest)) + '</b></li>';
      add('paper', '<p class="s-kicker">You usually held a coin for</p><h2 class="s-big" data-fit data-count>' + dur(W.hold.median) + '</h2>' +
        '<p class="s-sub">' + (W.hold.median < 600 ? 'Blink and you were out.' : W.hold.median < 86400 ? 'Long enough to hope. Not long enough to learn.' : 'Conviction, or just forgot the tab was open.') + '</p><ul class="facts">' + hf + '</ul>' + BUB + foot);
    }

    // 12. dev record
    if (W.dev && W.dev.count) add('mint', '<p class="s-kicker">You also launched</p><h2 class="s-big" data-fit data-count>' + plural(W.dev.count, 'coin') + '</h2>' +
      '<ul class="facts"><li>Graduated <b>' + int(W.dev.graduated) + ' of ' + int(W.dev.count) + '</b></li>' +
      (W.dev.best && W.dev.best.peak ? '<li>Best peak <b>' + esc(W.dev.best.name || W.dev.best.symbol || 'your coin') + ' at ' + usd(W.dev.best.peak) + '</b></li>' : '') +
      '<li>Launched all-time <b>' + plural(W.dev.lifetime, 'coin') + '</b></li></ul>' + BUB + foot);

    // 13. fees
    add('ink', '<p class="s-kicker">You tipped the network</p><h2 class="s-big" data-fit data-count>' + sol(T.fees) + '</h2>' +
      '<p class="s-sub">In fees across <b>' + plural(T.tx, 'transaction') + '</b>' + (T.failed ? ', <b>' + int(T.failed) + '</b> of which failed and charged you anyway' : '') + '. Validators say thanks.</p>' + BUB + foot, true);

    // 14. trader type
    add('pink', '<p class="s-kicker">Which makes you</p><div class="pcard">' + icon(W.persona.id) + '<h3 data-fit>' + esc(W.persona.name) + '</h3><p>' + esc(W.persona.line) + '</p></div>' + foot);

    // 15. share
    add('yellow', '<p class="s-kicker">That was your ' + W.year + '.</p><canvas class="share-thumb" data-thumb width="1200" height="675" aria-label="Your share card"></canvas>' +
      '<div class="s-links"><button class="btn" type="button" data-share>Share this card</button>' +
      '<button class="btn ghost" type="button" data-battle>Battle a friend</button>' +
      '<a class="btn ghost" href="https://solscan.io/account/' + esc(W.wallet) + '" target="_blank" rel="noopener">Solscan</a></div>' +
      '<ul class="facts" style="margin-top:1.6rem">' + W.top.winners.slice(0, 3).map(function (c) { return '<li>' + esc(coinName(c)) + ' <b>' + sol(c.pnl, true) + '</b></li>'; }).join('') +
      W.top.losers.slice(0, 3).map(function (c) { return '<li>' + esc(coinName(c)) + ' <b>' + sol(c.pnl) + '</b></li>'; }).join('') + '</ul>' + foot);
    return S;
  }

  /* ---------- story player ---------- */
  var story = $('#story'), frame = $('#frame'), host = $('#slide-host'), bars = $('#bars');
  var st = { slides: [], i: 0, W: null, raf: 0, start: 0, elapsed: 0, paused: false, userPaused: false, lastFocus: null };
  var SLIDE_MS = 6500;

  function fitText(root) {
    $$('[data-fit]', root).forEach(function (el) {
      var size = parseFloat(getComputedStyle(el).fontSize), guard = 0;
      var tooBig = function () { return el.scrollWidth > el.clientWidth + 1 || (el.tagName === 'H3' && el.scrollWidth > el.parentNode.clientWidth); };
      while (tooBig() && size > 22 && guard++ < 40) { size *= 0.94; el.style.fontSize = size + 'px'; }
    });
  }
  // Roll a number up to its final value. Prefix, unit and decimals come from the final text,
  // so the text never gets wider than the size it was fitted at.
  function countUp(root) {
    $$('[data-count]', root).forEach(function (el) {
      var final = el.textContent, m = final.match(/^([^\d]*)([\d,]*\.?\d+)(.*)$/);
      if (!m) return;
      var target = parseFloat(m[2].replace(/,/g, '')), dec = (m[2].split('.')[1] || '').length;
      var show = function (v) { return m[1] + v.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec }) + m[3]; };
      var t0 = performance.now() + 450, D = 1150;
      el.textContent = show(0);
      (function step(now) {
        if (!el.isConnected) return;
        if (st.paused || st.userPaused) { t0 += 16; requestAnimationFrame(step); return; }
        var p = Math.min(1, Math.max(0, (now - t0) / D));
        if (p >= 1) { el.textContent = final; return; }
        el.textContent = show(target * (1 - Math.pow(1 - p, 4)));
        requestAnimationFrame(step);
      })(performance.now());
    });
  }
  function renderSlide(dir) {
    var s = st.slides[st.i], old = host.lastElementChild, calm = reduceMotion;
    while (host.children.length > 1) host.firstElementChild.remove();
    var el = document.createElement('div');
    el.className = 'slide bg-' + s.bg + (s.bg === 'pink' || s.bg === 'yellow' ? ' dots' : '') + (s.dark ? ' dark on-dark' : '') +
      (calm ? '' : ' play ' + (!old ? 'first' : dir < 0 ? 'in-back' : 'in'));
    el.innerHTML = s.html;
    host.appendChild(el);
    if (old) {
      if (calm) old.remove();
      else { old.classList.remove('play', 'in', 'in-back', 'first'); old.classList.add(dir < 0 ? 'out-back' : 'out'); setTimeout(function () { old.remove(); }, 520); }
    }
    frame.style.color = s.dark ? 'var(--paper)' : 'var(--ink)';
    $$('i', bars).forEach(function (b, n) { b.firstChild.style.width = n < st.i ? '100%' : '0'; });
    fitText(el);
    if (!calm) countUp(el);
    var thumb = $('[data-thumb]', el);
    if (thumb) drawCard(thumb, st.W, 'x', true);
    st.elapsed = 0; st.start = performance.now();
    $('#story-close').setAttribute('aria-label', 'Close, card ' + (st.i + 1) + ' of ' + st.slides.length);
  }
  function setPaused(on) {
    st.userPaused = on;
    var btn = $('#story-pause'); btn.setAttribute('aria-pressed', String(on)); btn.setAttribute('aria-label', on ? 'Play' : 'Pause');
    frame.classList.toggle('paused', on || st.paused);
    st.start = performance.now();
  }
  function tick(now) {
    if (!st.paused && !st.userPaused && st.i < st.slides.length - 1) {
      st.elapsed += now - st.start;
      var p = Math.min(1, st.elapsed / SLIDE_MS), bar = bars.children[st.i];
      if (bar) bar.firstChild.style.width = (p * 100) + '%';
      if (p >= 1) { go(1); st.raf = requestAnimationFrame(tick); return; }
    }
    st.start = now;
    st.raf = requestAnimationFrame(tick);
  }
  function go(d) {
    var n = st.i + d;
    if (n < 0 || n >= st.slides.length) return;
    st.i = n; renderSlide(d);
  }
  function openStory(W) {
    st.W = W; st.slides = buildSlides(W); st.i = 0; st.paused = false; st.lastFocus = document.activeElement;
    bars.innerHTML = st.slides.map(function () { return '<i><b></b></i>'; }).join('');
    story.hidden = false; document.body.style.overflow = 'hidden';
    host.innerHTML = ''; setPaused(false);
    renderSlide(1);
    cancelAnimationFrame(st.raf); st.raf = requestAnimationFrame(tick);
    $('#story-close').focus();
  }
  function closeStory() {
    cancelAnimationFrame(st.raf); story.hidden = true; document.body.style.overflow = '';
    if (st.lastFocus && st.lastFocus.focus) st.lastFocus.focus();
  }
  var downAt = 0;
  frame.addEventListener('pointerdown', function (e) {
    downAt = performance.now();
    if (e.target.closest('a,button')) return;
    st.paused = true; frame.classList.add('paused');
  });
  var release = function () { st.paused = false; st.start = performance.now(); frame.classList.toggle('paused', st.userPaused); };
  frame.addEventListener('pointerup', release); frame.addEventListener('pointercancel', release); frame.addEventListener('pointerleave', release);
  frame.addEventListener('click', function (e) {
    var t = e.target;
    if (t.closest('#story-pause')) { setPaused(!st.userPaused); return; }
    if (t.closest('[data-share]')) { openShare(st.W); return; }
    if (t.closest('[data-battle]')) { challenge(st.W); return; }
    if (t.closest('a,button')) return;
    if (performance.now() - downAt > 350) return;                 // that was a hold, not a tap
    var box = frame.getBoundingClientRect();
    go(e.clientX - box.left < box.width * 0.3 ? -1 : 1);
  });
  $('#story-close').addEventListener('click', closeStory);
  $$('[data-nav]').forEach(function (b) { b.addEventListener('click', function () { go(Number(b.dataset.nav)); }); });
  document.addEventListener('keydown', function (e) {
    if (!$('#share').hidden) { if (e.key === 'Escape') closePanels(); return; }
    if (story.hidden) return;
    if (e.key === 'ArrowRight') go(1);
    else if (e.key === ' ' && !(e.target.closest && e.target.closest('a,button'))) { e.preventDefault(); setPaused(!st.userPaused); }
    else if (e.key === 'ArrowLeft') go(-1);
    else if (e.key === 'Escape') closeStory();
  });
  document.addEventListener('error', function (e) {                // broken coin or avatar image: fall back to the letter
    var t = e.target; if (t && t.tagName === 'IMG' && t.closest('.coin-pic,.avatar,.ava')) t.remove();
  }, true);

  /* ---------- share card ---------- */
  var INK = '#1B1464', YELLOW = '#FFE14A', PINK = '#FF6FB1', PAPER = '#FFF8FB', RED = '#DE2530', MINT = '#0E9C7B';
  var DISP = '"Bagel Fat One","Archivo Black","Arial Black",sans-serif', BODY = '"Gabarito","DM Sans",system-ui,sans-serif';

  function fitFont(g, text, maxW, size, family, weight) {
    do { g.font = (weight || '') + ' ' + size + 'px ' + family; size -= 2; } while (g.measureText(text).width > maxW && size > 14);
    return size + 2;
  }
  function wrapText(g, text, x, y, maxW, lh) {
    var words = String(text).split(' '), line = '';
    words.forEach(function (w) {
      if (g.measureText(line + w).width > maxW && line) { g.fillText(line.trim(), x, y); y += lh; line = ''; }
      line += w + ' ';
    });
    g.fillText(line.trim(), x, y);
    return y;
  }
  function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
  function zigzag(g, w, y, depth, down) {
    var n = Math.round(w / 34), step = w / n;
    g.beginPath(); g.moveTo(0, down ? 0 : y + depth); g.lineTo(0, y);
    for (var i = 0; i < n; i++) { g.lineTo(i * step + step / 2, down ? y + depth : y - depth); g.lineTo((i + 1) * step, y); }
    g.lineTo(w, down ? 0 : y + depth); g.closePath(); g.fill();
  }

  async function drawCard(cv, W, fmt, hide) {
    var X = fmt !== 'story', w = X ? 1200 : 1080, h = X ? 675 : 1920, k = X ? 1 : 1.55;
    cv.width = w; cv.height = h;
    var g = cv.getContext('2d');
    try { await Promise.all([document.fonts.load('80px "Bagel Fat One"'), document.fonts.load('600 30px "Gabarito"'), document.fonts.load('800 30px "Gabarito"')]); } catch (_) {}
    g.fillStyle = YELLOW; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(255,255,255,.4)';
    for (var yy = 12; yy < h; yy += 26) for (var xx = 12; xx < w; xx += 26) { g.beginPath(); g.arc(xx, yy, 3, 0, 6.3); g.fill(); }
    g.fillStyle = PINK; zigzag(g, w, 22 * k, 16 * k, true); g.save(); g.translate(0, h); g.scale(1, -1); zigzag(g, w, 22 * k, 16 * k, true); g.restore();

    var pad = X ? 70 : 84, y = X ? 112 : 250;
    g.textBaseline = 'alphabetic'; g.fillStyle = INK;
    g.font = (X ? 38 : 60) + 'px ' + DISP;
    var brand = C.brand + ' ' + W.year; g.fillText(brand, pad, y);

    var colW = X ? 520 : w - pad * 2;
    g.fillStyle = INK;
    y += X ? 108 : 150;
    g.font = '700 ' + (X ? 30 : 48) + 'px ' + BODY;
    g.fillText(handle(W) + ' is', pad, y);
    var size = fitFont(g, W.persona.name, colW, X ? 104 : 176, DISP, '');
    y += size * 0.98; g.fillText(W.persona.name, pad, y);
    g.font = '500 ' + (X ? 26 : 42) + 'px ' + BODY;
    y = wrapText(g, W.persona.line, pad, y + (X ? 50 : 84), colW, X ? 34 : 56);

    var tiles = [
      ['Realized', sol(W.pnl.sol, true), W.pnl.sol >= 0 ? MINT : RED],
      ['Win rate', Math.round(W.win.rate * 100) + '%', INK],
      ['Trades', int(W.totals.trades), INK],
      ['Rugs eaten', int(W.rugs.count), INK]
    ];
    if (W.best) { g.font = '700 ' + (X ? 24 : 38) + 'px ' + BODY; y += X ? 62 : 100; g.fillText('Best trade ' + sol(W.best.pnl, true) + (W.best.symbol ? ' on $' + W.best.symbol : ''), pad, y); }
    var gx = X ? 640 : pad, gy = X ? 158 : y + 110, gap = X ? 20 : 30, tw = X ? 235 : (w - pad * 2 - gap) / 2, th = X ? 196 : 300;
    tiles.forEach(function (t, i) {
      var tx = gx + (i % 2) * (tw + gap), ty = gy + Math.floor(i / 2) * (th + gap);
      g.fillStyle = PAPER; rr(g, tx, ty, tw, th, X ? 22 : 34); g.fill();
      g.lineWidth = X ? 4 : 6; g.strokeStyle = INK; g.stroke();
      g.fillStyle = INK; g.font = '700 ' + (X ? 22 : 36) + 'px ' + BODY; g.fillText(t[0], tx + (X ? 22 : 34), ty + (X ? 46 : 74));
      g.fillStyle = t[2]; var fs = fitFont(g, t[1], tw - (X ? 44 : 68), X ? 60 : 104, DISP, '');
      g.fillText(t[1], tx + (X ? 22 : 34), ty + th - (X ? 34 : 60) - (X ? 60 - fs : 104 - fs) * 0.2);
    });

    g.fillStyle = INK; g.font = '700 ' + (X ? 22 : 34) + 'px ' + BODY;
    var by = h - (X ? 62 : 150);
    if (!hide && W.wallet) g.fillText(short(W.wallet), pad, by);
    var site = SITE.replace(/^https?:\/\//, ''); g.textAlign = 'right';
    if (/\./.test(site) && site.length < 40) g.fillText(site, w - pad, by);
    g.textAlign = 'left';
  }

  var share = $('#share'), shareCv = $('#share-canvas'), shareState = { W: null, fmt: 'x', fight: null };
  var xIntent = function (text) { return 'https://x.com/intent/post?text=' + encodeURIComponent(text); };
  function shareText(W) {
    return 'My ' + W.year + ' on pump.fun: ' + W.persona.name + '.\n' + sol(W.pnl.sol, true) + ' realized, ' + Math.round(W.win.rate * 100) + '% win rate, ' +
      plural(W.rugs.count, 'rug') + ' eaten.\n\nUnwrap yours: ' + SITE;
  }
  function redrawShare() {
    return shareState.fight ? drawFight(shareCv, shareState.fight, shareState.fmt) : drawCard(shareCv, shareState.W, shareState.fmt, $('#hide-wallet').checked);
  }
  function showShare(title, text) {
    $('#share-h').textContent = title;
    $('#hide-row').hidden = !!shareState.fight;                    // a fight card needs both names
    $('#post-x').href = xIntent(text);
    $('#share-note').textContent = 'Copy the image, open the post, then paste it in with Ctrl+V.';
    share.hidden = false; document.body.style.overflow = 'hidden'; redrawShare(); $('[data-close]', share).focus();
  }
  function openShare(W) { shareState.fight = null; shareState.W = W; st.paused = true; showShare('Share this card', shareText(W)); }
  function openFightShare(F) { shareState.fight = F; showShare('Share this fight', fightText(F)); }
  function closePanels() { share.hidden = true; st.paused = false; st.start = performance.now(); if (story.hidden) document.body.style.overflow = ''; }
  $$('[data-close]').forEach(function (b) { b.addEventListener('click', closePanels); });
  $$('.scrim').forEach(function (s) { s.addEventListener('click', function (e) { if (e.target === s) closePanels(); }); });
  $$('[data-fmt]').forEach(function (b) {
    b.addEventListener('click', function () {
      shareState.fmt = b.dataset.fmt;
      $$('[data-fmt]').forEach(function (o) { o.setAttribute('aria-selected', String(o === b)); });
      redrawShare();
    });
  });
  $('#hide-wallet').addEventListener('change', redrawShare);
  var toBlob = function () { return new Promise(function (ok, no) { shareCv.toBlob(function (b) { b ? ok(b) : no(new Error('blob')); }, 'image/png'); }); };
  $('#save-img').addEventListener('click', async function () {
    try {
      var url = URL.createObjectURL(await toBlob()), a = document.createElement('a');
      a.href = url; a.download = 'pump-wrapped-' + C.year + (shareState.fight ? '-battle' : '') + (shareState.fmt === 'story' ? '-story' : '') + '.png';
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
      $('#share-note').textContent = 'Saved. Attach it to your post.';
    } catch (_) { $('#share-note').textContent = 'Couldn’t save here. Press and hold the card to save it, or use Copy image.'; }
  });
  $('#copy-img').addEventListener('click', async function () {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': toBlob() })]);
      $('#share-note').textContent = 'Copied. Open the post and paste it in.';
    } catch (_) { $('#share-note').textContent = 'This browser won’t copy images. Use Save image instead.'; }
  });

  /* ---------- battle ---------- */
  var playerId = function (W) { return W.profile.username || W.wallet; };   // what to type to get this player again
  function avatarHtml(W, cls) {
    var letter = esc((W.profile.username || W.wallet || '?').slice(0, 1).toUpperCase());
    var img = W.profile.avatar ? '<img src="' + esc(W.profile.avatar) + '" alt="" referrerpolicy="no-referrer">' : '';
    return '<span class="ava ' + cls + '"><span>' + letter + '</span>' + img + '</span>';
  }
  // Score two years stat by stat. dir: 1 = higher wins, -1 = lower wins, 0 = shown but not scored.
  function scoreFight(A, B) {
    var rows = [
      ['Made more money', A.pnl.sol, B.pnl.sol, 1, function (v) { return sol(v, true); }],
      ['Better win rate', A.win.rate, B.win.rate, 1, function (v) { return Math.round(v * 100) + '%'; }],
      ['Bigger best trade', A.best ? A.best.pnl : 0, B.best ? B.best.pnl : 0, 1, function (v) { return sol(v, true); }],
      ['Smaller worst trade', A.worst ? A.worst.pnl : 0, B.worst ? B.worst.pnl : 0, 1, function (v) { return sol(v); }],
      ['Ate fewer rugs', A.rugs.count, B.rugs.count, -1, int],
      ['Left less on the table', A.fumble ? A.fumble.total : 0, B.fumble ? B.fumble.total : 0, -1, function (v) { return v ? usd(v) : 'none'; }],
      ['Paid less in fees', A.totals.fees, B.totals.fees, -1, function (v) { return sol(v); }],
      ['Trades', A.totals.trades, B.totals.trades, 0, int]
    ];
    var score = [0, 0];
    var out = rows.map(function (r) {
      var win = r[3] === 0 || r[1] === r[2] ? -1 : ((r[1] > r[2]) === (r[3] > 0) ? 0 : 1);
      if (win >= 0) score[win]++;
      return { label: r[0], a: r[4](r[1]), b: r[4](r[2]), win: win };
    });
    var winner = score[0] === score[1] ? -1 : score[0] > score[1] ? 0 : 1, names = [handle(A), handle(B)];
    return { A: A, B: B, names: names, rows: out, score: score, winner: winner,
      verdict: winner < 0 ? 'A draw. Nobody is proud.' : names[winner] + ' wins ' + Math.max(score[0], score[1]) + '–' + Math.min(score[0], score[1]) + '.',
      query: '?a=' + encodeURIComponent(playerId(A)) + '&b=' + encodeURIComponent(playerId(B)) };
  }
  function fightText(F) {
    return F.names[0] + ' vs ' + F.names[1] + ', ' + F.A.year + ' on pump.fun.\n' + F.verdict + '\n\nFight a friend: ' + SITE + '/' + F.query + '#battle';
  }
  function setUrl(query) { try { history.replaceState(null, '', location.pathname + (query || '') + '#battle'); } catch (_) {} }
  function resetArena() {
    stopFx();
    $('#battle-result').hidden = true; $('#battle-form').hidden = false; $('.arena-head').hidden = false; $('#battle-err').hidden = true;
  }
  // The reveal: both players slam in, then the board scores itself one stat at a time, the
  // numbers at the top counting up as each stat lands. A click skips to the end.
  var fx = { timers: [], finish: null };
  function stopFx() { fx.timers.forEach(clearTimeout); fx.timers = []; fx.finish = null; var c = $('#battle-clash'); if (c) c.hidden = true; }
  function confetti(board, side) {
    var box = document.createElement('div'); box.className = 'confetti'; box.setAttribute('aria-hidden', 'true');
    var colors = ['var(--pink)', 'var(--yellow)', 'var(--mint)', 'var(--ink)', 'var(--pink-deep)'], html = '';
    for (var i = 0; i < 46; i++) {
      var x = side === 0 ? 4 + Math.random() * 46 : side === 1 ? 50 + Math.random() * 46 : 8 + Math.random() * 84;
      html += '<i style="left:' + x.toFixed(1) + '%;background:' + colors[i % colors.length] + ';--dx:' + (Math.random() * 160 - 80).toFixed(0) + 'px;--r:' + (Math.random() * 900 - 450).toFixed(0) +
        'deg;animation-delay:' + (Math.random() * 0.35).toFixed(2) + 's;animation-duration:' + (1.5 + Math.random() * 1.1).toFixed(2) + 's' + (i % 3 ? '' : ';border-radius:50%') + '"></i>';
    }
    box.innerHTML = html; board.appendChild(box);
    setTimeout(function () { box.remove(); }, 3200);
  }
  function showVersus(A, B) {
    var F = scoreFight(A, B), a = F.names[0], b = F.names[1];
    stopFx();
    var list = F.rows.map(function (r, i) {
      return '<li style="--i:' + i + '"><span class="v l' + (r.win === 0 ? ' win' : '') + '">' + r.a + '</span>' +
        '<span class="k">' + r.label + '</span><span class="v r' + (r.win === 1 ? ' win' : '') + '">' + r.b + '</span></li>';
    }).join('');
    var board = $('#battle-result');
    board.innerHTML =
      '<div class="board-top">' +
        '<div class="side" data-side="0">' + avatarHtml(A, 'a') + '<b>' + esc(a) + '</b></div>' +
        '<div class="score" aria-label="Score ' + F.score[0] + ' to ' + F.score[1] + '"><b data-score="0">' + F.score[0] + '</b><i aria-hidden="true"></i><b data-score="1">' + F.score[1] + '</b></div>' +
        '<div class="side r" data-side="1"><b>' + esc(b) + '</b>' + avatarHtml(B, 'b') + '</div>' +
      '</div>' +
      '<ul class="rows">' + list + '</ul>' +
      '<p class="verdict">' + esc(F.verdict) + '</p>' +
      '<div class="row"><button class="btn" type="button" data-fight-share>Share this fight</button>' +
      '<button class="btn ghost" type="button" data-open="0">Open ' + esc(a) + '’s year</button>' +
      '<button class="btn ghost" type="button" data-open="1">Open ' + esc(b) + '’s year</button>' +
      '<button class="btn ghost" type="button" data-again>New fight</button></div>';
    $$('[data-open]', board).forEach(function (btn) { btn.addEventListener('click', function () { openStory(btn.dataset.open === '0' ? A : B); }); });
    $('[data-fight-share]', board).addEventListener('click', function () { openFightShare(F); });
    $('[data-again]', board).addEventListener('click', function () { resetArena(); setUrl(''); $('#b1').focus(); });
    setUrl(F.query);                                               // the address now reopens this exact fight
    if (document.body.dataset.view !== 'battle') route();
    $('#battle-form').hidden = true; $('.arena-head').hidden = true; $('#battle-err').hidden = true;
    window.scrollTo(0, 0);

    var scoreEls = $$('[data-score]', board), rows = $$('.rows li', board), sides = $$('[data-side]', board);
    var settle = function (party) {                                // the finished board
      stopFx();
      board.hidden = false; board.classList.remove('live'); board.classList.add('done');
      rows.forEach(function (li) { li.classList.add('show'); });
      scoreEls[0].textContent = F.score[0]; scoreEls[1].textContent = F.score[1];
      if (F.winner >= 0) { sides[F.winner].classList.add('won'); sides[1 - F.winner].classList.add('lost'); }
      if (party && F.winner >= 0) confetti(board, F.winner);
      board.setAttribute('tabindex', '-1'); board.focus({ preventScroll: true });
    };
    board.classList.remove('live', 'done', 'enter');
    if (reduceMotion) { settle(false); return F; }

    // 1. the clash
    var clash = $('#battle-clash');
    clash.innerHTML = '<div class="cl a">' + avatarHtml(A, 'a') + '<b>' + esc(a) + '</b></div><div class="vs-burst" aria-hidden="true"><span>VS</span></div>' +
      '<div class="cl b">' + avatarHtml(B, 'b') + '<b>' + esc(b) + '</b></div>';
    board.hidden = true; clash.hidden = false;
    clash.classList.remove('go', 'out'); void clash.offsetWidth; clash.classList.add('go');
    var later = function (ms, fn) { fx.timers.push(setTimeout(fn, ms)); };
    fx.finish = function () { settle(true); };
    later(1250, function () { clash.classList.add('out'); });
    // 2. the board, one stat at a time
    later(1550, function () {
      clash.hidden = true;
      scoreEls[0].textContent = '0'; scoreEls[1].textContent = '0';
      board.classList.add('live'); board.hidden = false;
      var live = [0, 0], STEP = 430;
      F.rows.forEach(function (r, i) {
        later(350 + i * STEP, function () {
          rows[i].classList.add('show');
          if (r.win >= 0) {
            later(170, function () {
              live[r.win]++; var el = scoreEls[r.win];
              el.textContent = live[r.win]; el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump');
            });
          }
        });
      });
      // 3. the verdict
      later(350 + F.rows.length * STEP + 350, function () { settle(true); });
    });
    return F;
  }
  // A click or a key during the reveal jumps to the result.
  document.addEventListener('click', function (e) { if (fx.finish && e.target.closest('#battle-clash,#battle-result')) fx.finish(); });
  document.addEventListener('keydown', function (e) { if (fx.finish && (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape')) { e.preventDefault(); fx.finish(); } });

  // Both years, one after the other. Errors say which player they are about.
  async function fight(one, two) {
    var err = $('#battle-err'); err.hidden = true;
    var norm = function (v) { return v.trim().replace(/^@+/, '').toLowerCase(); };
    if (!one.trim() || !two.trim()) { showErr(err, 'need_two'); (one.trim() ? $('#b2') : $('#b1')).focus(); return; }
    if (norm(one) === norm(two)) { showErr(err, 'same'); $('#b2').focus(); return; }
    var tk = showLoader('Wrapping both years'), who = 'Player one';
    var prog = function (p) { onProgress({ count: p.count, stage: who + ': ' + (p.stage || '') }); };
    try {
      var A = await getWrap(one, prog, tk);
      who = 'Player two';
      var B = await getWrap(two, prog, tk);
      if (tk.cancelled) return;
      if (A.wallet === B.wallet) { await hideLoader(false); showErr(err, 'same'); return; }
      await hideLoader(true);
      showVersus(A, B);
    } catch (ex) { await hideLoader(false); if (ex.code !== 'cancelled') showErr(err, ex.code, who, who === 'Player one' ? one : two); }
  }
  // From the last card of a year: go to the battle page with that wallet as player one.
  function challenge(W) {
    closeStory();
    $('#b1').value = playerId(W); $('#b2').value = '';
    resetArena(); setUrl(''); route();
    $('#b2').focus();
  }

  // The fight card: both names, the score, every row, the verdict.
  async function drawFight(cv, F, fmt) {
    var X = fmt !== 'story', w = X ? 1200 : 1080, h = X ? 675 : 1920;
    cv.width = w; cv.height = h;
    var g = cv.getContext('2d');
    try { await Promise.all([document.fonts.load('80px "Bagel Fat One"'), document.fonts.load('600 30px "Gabarito"'), document.fonts.load('800 30px "Gabarito"')]); } catch (_) {}
    g.fillStyle = INK; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(255,255,255,.07)';
    for (var yy = 12; yy < h; yy += 26) for (var xx = 12; xx < w; xx += 26) { g.beginPath(); g.arc(xx, yy, 3, 0, 6.3); g.fill(); }
    var k = X ? 1 : 1.55;
    g.fillStyle = YELLOW; zigzag(g, w, 22 * k, 16 * k, true); g.save(); g.translate(0, h); g.scale(1, -1); zigzag(g, w, 22 * k, 16 * k, true); g.restore();

    var pad = X ? 70 : 84, mid = w / 2;
    g.textBaseline = 'alphabetic';
    // brand line
    g.fillStyle = YELLOW; g.font = (X ? 30 : 52) + 'px ' + DISP; g.textAlign = 'left';
    g.fillText(C.brand + ' ' + F.A.year, pad, X ? 84 : 240);
    g.fillStyle = PAPER; g.font = '700 ' + (X ? 24 : 40) + 'px ' + BODY; g.textAlign = 'right';
    g.fillText('Battle', w - pad, X ? 84 : 240);

    // names and score
    var MINT_C = '#19C29B', nameY = X ? 164 : 420, nameW = X ? 370 : w - pad * 2, chipH = X ? 62 : 104, scoreY = X ? 182 : 790;
    var chip = function (text, x, y, align, color) {
      var size = fitFont(g, text, nameW - (X ? 44 : 72), X ? 38 : 64, DISP, ''), tw = g.measureText(text).width + (X ? 44 : 72);
      var left = align === 'left' ? x : align === 'right' ? x - tw : x - tw / 2;
      g.fillStyle = color; rr(g, left, y - chipH * 0.7, tw, chipH, chipH / 2); g.fill();
      g.fillStyle = INK; g.textAlign = 'left'; g.font = size + 'px ' + DISP; g.fillText(text, left + (X ? 22 : 36), y + (X ? 0 : 2));
    };
    if (X) { chip(F.names[0], pad, nameY, 'left', PINK); chip(F.names[1], w - pad, nameY, 'right', MINT_C); }
    else { chip(F.names[0], mid, nameY, 'center', PINK); chip(F.names[1], mid, nameY + 150, 'center', MINT_C); }
    // the score, each number in its player's colour
    g.font = (X ? 88 : 200) + 'px ' + DISP;
    var dash = ' – ', dw = g.measureText(dash).width;
    g.textAlign = 'center'; g.fillStyle = PAPER; g.fillText(dash, mid, scoreY);
    g.textAlign = 'right'; g.fillStyle = PINK; g.fillText(String(F.score[0]), mid - dw / 2, scoreY);
    g.textAlign = 'left'; g.fillStyle = MINT_C; g.fillText(String(F.score[1]), mid + dw / 2, scoreY);

    // rows
    var px = pad, py = X ? 208 : 860, pw = w - pad * 2, rh = X ? 44 : 88, ph = rh * F.rows.length + (X ? 20 : 36);
    g.fillStyle = PAPER; rr(g, px, py, pw, ph, X ? 24 : 36); g.fill();
    F.rows.forEach(function (r, i) {
      var cy = py + (X ? 10 : 18) + rh * i + rh / 2, base = cy + (X ? 8 : 13), inset = X ? 40 : 50, pillH = X ? 34 : 60;
      if (i) { g.fillStyle = 'rgba(27,20,100,.1)'; g.fillRect(px + inset, cy - rh / 2, pw - inset * 2, 2); }
      g.font = '800 ' + (X ? 22 : 36) + 'px ' + BODY;
      [[r.a, 0], [r.b, 1]].forEach(function (v) {
        var tw = g.measureText(v[0]).width, bx = v[1] ? px + pw - inset - tw : px + inset, padX = X ? 14 : 22;
        if (r.win === v[1]) { g.fillStyle = YELLOW; rr(g, bx - padX, cy - pillH / 2, tw + padX * 2, pillH, pillH / 2); g.fill(); }
        g.fillStyle = INK; g.textAlign = 'left'; g.fillText(v[0], bx, base);
      });
      g.fillStyle = 'rgba(27,20,100,.72)'; g.textAlign = 'center'; g.font = '600 ' + (X ? 20 : 32) + 'px ' + BODY; g.fillText(r.label, mid, base);
    });

    // verdict and site
    var site = SITE.replace(/^https?:\/\//, ''), showSite = /\./.test(site) && site.length < 40;
    if (X) {
      g.fillStyle = PAPER; g.textAlign = 'left'; g.font = '800 26px ' + BODY; g.fillText(F.verdict, pad, 622);
      if (showSite) { g.textAlign = 'right'; g.font = '700 22px ' + BODY; g.fillText(site, w - pad, 622); }
    } else {
      g.fillStyle = PAPER; g.textAlign = 'center';
      fitFont(g, F.verdict, w - pad * 2, 64, DISP, ''); g.fillText(F.verdict, mid, py + ph + 120);
      if (showSite) { g.font = '700 34px ' + BODY; g.fillText(site, mid, h - 104); }
    }
    g.textAlign = 'left';
  }

  /* ---------- pages: your year and battle, switched from the top bar ---------- */
  function route() {
    var view = location.hash === '#battle' ? 'battle' : 'year';
    $('#view-year').hidden = view !== 'year';
    $('#view-battle').hidden = view !== 'battle';
    document.body.dataset.view = view;
    $$('.tabs-top [data-view]').forEach(function (a) {
      if (a.dataset.view === view) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    document.title = view === 'battle' ? 'Battle a friend | ' + C.brand : C.brand + ' ' + C.year;
    if (view === 'year' && /[?&]a=/.test(location.search)) { try { history.replaceState(null, '', location.pathname + location.hash); } catch (_) {} }
    if (view === 'battle') { var ar = $('#view-battle'); ar.classList.remove('enter'); void ar.offsetWidth; ar.classList.add('enter'); }
    window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', route);

  /* ---------- wiring ---------- */
  var PER_PLAYER = { bad_input: 1, not_found: 1, pump_unreachable: 1, pump_blocked: 1, empty: 1 };
  function showErr(el, code, who, input) {
    var msg = MESSAGES[code] != null ? MESSAGES[code] : MESSAGES.helius_error;
    if (msg && who && PER_PLAYER[code]) msg = who + ': ' + msg;
    el.textContent = msg; el.hidden = !msg;
    // When the username lookup fails, link straight to the profile, where the wallet address is.
    var name = String(input || '').trim().replace(/^@+/, '');
    if (msg && (code === 'pump_blocked' || code === 'pump_unreachable') && /^[A-Za-z0-9_.-]{1,40}$/.test(name)) {
      var a = document.createElement('a');
      a.href = 'https://pump.fun/profile/' + encodeURIComponent(name); a.target = '_blank'; a.rel = 'noopener';
      a.textContent = 'Open @' + name + ' on pump.fun';
      el.appendChild(document.createTextNode(' ')); el.appendChild(a);
    }
  }

  async function run(input) {
    var err = $('#form-err'); err.hidden = true;
    if (!input.trim()) { showErr(err, 'bad_input'); $('#user').focus(); return; }
    var tk = showLoader();
    try {
      var W = await getWrap(input, onProgress, tk);
      if (tk.cancelled) return;
      await hideLoader(true);
      openStory(W);
    } catch (e) {
      await hideLoader(false);
      if (e.code !== 'cancelled') { showErr(err, e.code, null, input); err.scrollIntoView({ block: 'center', behavior: reduceMotion ? 'auto' : 'smooth' }); }
    }
  }
  $('#wrap-form').addEventListener('submit', function (e) { e.preventDefault(); run($('#user').value); });

  $('#battle-form').addEventListener('submit', function (e) { e.preventDefault(); fight($('#b1').value, $('#b2').value); });

  // The pack opens the year for whatever is typed in; with nothing typed it points at the box.
  $('#pack-btn').addEventListener('click', function () {
    var input = $('#user'), v = input.value.trim();
    if (v) { run(v); return; }
    var field = input.closest('.field');
    field.classList.remove('nudge'); void field.offsetWidth; field.classList.add('nudge');
    input.focus();
  });

  // Brand, year and optional blocks from the config.
  $$('[data-brand]').forEach(function (el) { el.textContent = C.brand; });
  $$('[data-year]').forEach(function (el) { el.textContent = C.year; });
  if (C.xUrl && /^https:\/\//.test(C.xUrl)) { $('#x-link').href = C.xUrl; $('#x-link').hidden = false; }
  if (C.coin && C.coin.ca) {
    $('#coin').hidden = false; $('#ca').textContent = C.coin.ca;
    if (C.coin.symbol) $('#coin-title').textContent = '$' + C.coin.symbol;
    $('#buy-link').href = 'https://pump.fun/coin/' + encodeURIComponent(C.coin.ca);
    $('#copy-ca').addEventListener('click', async function () {
      try { await navigator.clipboard.writeText(C.coin.ca); this.textContent = 'Copied'; } catch (_) { this.textContent = 'Select and copy'; }
      var btn = this; setTimeout(function () { btn.textContent = 'Copy CA'; }, 1800);
    });
  }
  // Crimped top and bottom edge on the pack, like a foil wrapper.
  (function () {
    var n = 15, pts = [];
    for (var i = 0; i <= n; i++) pts.push((i / n * 100).toFixed(2) + '% ' + (i % 2 ? '0%' : '2.6%'));
    for (var j = n; j >= 0; j--) pts.push((j / n * 100).toFixed(2) + '% ' + (j % 2 ? '100%' : '97.4%'));
    $('#pack').style.clipPath = 'polygon(' + pts.join(',') + ')';
  })();

  // Shared links: ?u=username starts a wrap straight away, ?a=one&b=two starts that fight.
  var params = new URLSearchParams(location.search), u = params.get('u'), pa = params.get('a'), pb = params.get('b');
  if (pa && pb && location.hash !== '#battle') setUrl(location.search);
  route();
  if (pa && pb) {
    $('#b1').value = pa.slice(0, 120); $('#b2').value = pb.slice(0, 120);
    fight(pa, pb);
  } else if (u) { $('#user').value = u.slice(0, 120); run(u); }

  window.PW = { openStory: openStory, openShare: openShare, showVersus: showVersus, drawCard: drawCard, drawFight: drawFight, scoreFight: scoreFight, fight: fight, go: go };
})();
