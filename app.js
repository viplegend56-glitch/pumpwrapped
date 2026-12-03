/* Pump Wrapped front end: form -> read the wallet -> story cards -> share card. */
(function () {
  'use strict';

  var C = Object.assign({ year: 2026, brand: 'Pump Wrapped', site: '', xUrl: '', coin: { ca: '', symbol: '' }, maxTx: 150000, maxCoins: 2000, api: '', reader: 'out' }, window.PW_CONFIG || {});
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
  var READER = readerTry || (/^(moves|out|all)$/.test(C.reader) ? C.reader : 'out');

  /* ---------- formatting ---------- */
  var nf = new Intl.NumberFormat('en-US');
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var int = function (n) { return nf.format(Math.round(n)); };
  var plural = function (n, one, many) { return int(n) + ' ' + (Math.round(n) === 1 ? one : (many || one + 's')); };
  function num(n) { var a = Math.abs(n), d = a >= 100 ? 0 : a >= 10 ? 1 : a >= 1 ? 2 : 3; return a.toLocaleString('en-US', { maximumFractionDigits: d }); }
  function sol(n, sign) { return (n < 0 ? '−' : sign && n > 0 ? '+' : '') + num(n) + ' SOL'; }
  function usd(n, sign) {
    var a = Math.abs(n), s = a >= 1e6 ? (a / 1e6).toFixed(a >= 1e7 ? 1 : 2) + 'M' : a >= 1e4 ? (a / 1e3).toFixed(a >= 1e5 ? 0 : 1) + 'K' : int(a);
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
    paused: 'Wrapping is paused for a little while. Try again later.',
    slow_down: 'That\u2019s a lot of ranking from one place. Try again in an hour.',
    too_big: 'This wallet has more than 150,000 transactions this year, so its year can\u2019t be checked in full for the leaderboard.',
    hidden: 'This wallet was taken off the leaderboard by the site owner.',
    no_store: 'The leaderboard isn\u2019t switched on yet.',
    store_error: 'The leaderboard didn\u2019t answer. Try again in a minute.',
    read_failed: 'Couldn\u2019t read that wallet just now. Try again in a minute.',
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
    try { var v = JSON.parse(localStorage.getItem(cacheKey(wallet))); return v && v.v === 4 && Date.now() - v.at < 6 * 3600e3 ? v.W : null; } catch (_) { return null; }
  }
  function cacheSet(W) { if (readerTry) return; try { localStorage.setItem(cacheKey(W.wallet), JSON.stringify({ v: 4, at: Date.now(), W: W })); } catch (_) {} }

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

  // The fast way (reader.js): 1,000 transactions per call, a tenth of the Helius credits of the
  // slow way, in fixed stretches of time that Vercel's cache keeps, so a repeat costs nothing.
  var fastOff = false;
  async function readFast(wallet, progress, token, mode) {
    progress({ stage: 'Reading the chain' });
    return window.PWReader.readYear({ year: C.year, wallet: wallet, mode: mode, maxTx: C.maxTx,
      get: function (path) { return patient(path, token); },
      onPage: function (scanned) { progress({ count: scanned, stage: 'Reading the chain' }); } });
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
    // Six requests at a time (each one is three DexScreener calls on the server).
    for (var j = 0; j < jobs.length; j += 6) {
      if (token.cancelled) throw fail('cancelled');
      (await Promise.all(jobs.slice(j, j + 6).map(post))).forEach(merge);
    }
    if (token.cancelled) throw fail('cancelled');
    peaks = together ? [] : E.fumbleWanted(agg, tokens, 24);
    if (peaks.length) {
      progress({ count: scanned, stage: 'Checking what you sold too early' });
      (await Promise.all([post({ mints: [], peaks: peaks.slice(0, 12) }), peaks.length > 12 ? post({ mints: [], peaks: peaks.slice(12) }) : null])).forEach(merge);
    }

    var W = E.finalize(agg, tokens, { profile: profile, solUsd: solUsd, capped: capped });
    // The biggest fumble, drawn: that coin's price from the day it was sold. Nice to have, so it
    // gets four seconds at most; without it the card shows the numbers alone.
    if (W.fumble && W.fumble.sale && W.fumble.sale.t && W.fumble.coin && !token.cancelled) {
      progress({ count: scanned, stage: 'Finding the one that got away' });
      var fm = W.fumble.coin.mint;
      var fr = await Promise.race([post({ mints: [], series: { m: fm, t: W.fumble.sale.t } }), wait(4000)]);
      var line = fr && fr.tokens && fr.tokens[fm] && fr.tokens[fm].series;
      if (line && Array.isArray(line.pts) && line.pts.length > 2) W.fumble.series = line;
    }
    progress({ count: scanned, stage: 'Wrapping it up' });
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
  // Profit and loss by month: bars up for green months, down (red) for red ones.
  function monthsHtml(W) {
    var m = W.pnl.months, max = Math.max.apply(null, m.map(Math.abs)) || 1, out = '';
    m.forEach(function (v, i) {
      var h = Math.max(2, Math.round(Math.abs(v) / max * 100)), delay = ';animation-delay:' + (1.0 + i * 0.07).toFixed(2) + 's';
      out += '<div class="m">' + (v >= 0 ? '<i style="height:' + (v ? h : 0) + '%' + delay + '"></i>' : '<i class="neg" style="height:' + h + '%' + delay + '"></i>') + '</div>';
    });
    return '<div class="months pos" role="img" aria-label="Profit and loss by month">' + out + '</div>' +
      '<div class="month-labels" aria-hidden="true">' + 'JFMAMJJASOND'.split('').map(function (c) { return '<span>' + c + '</span>'; }).join('') + '</div>';
  }
  function pipsHtml(rate) {
    var w = Math.round(rate * 100), out = '';
    for (var i = 0; i < 100; i++) out += '<i class="' + (i < w ? 'w' : '') + '" style="animation-delay:' + (0.8 + i * 0.014).toFixed(3) + 's"></i>';
    return '<div class="pips" aria-hidden="true">' + out + '</div>';
  }
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  // A price in dollars, readable at any size: $1.24, $0.0123, $0.00000451.
  function price(n) {
    if (!(n > 0)) return '$0';
    if (n >= 1) return '$' + n.toLocaleString('en-US', { maximumFractionDigits: 2 });
    return '$' + n.toPrecision(3).replace(/0+$/, '').replace(/\.$/, '');
  }
  var clamp = function (v, a, b) { return Math.max(a, Math.min(b, v)); };
  var f1 = function (n) { return n.toFixed(1); };

  // Profit as it built up over the year, one point a week: the line ends where the year ended.
  function cumHtml(W) {
    var v = W.pnl.weeks;
    if (!Array.isArray(v) || v.length < 2) return monthsHtml(W);           // a wrap saved before this chart existed
    var w = 400, h = 176, top = 26, bot = 24, n = v.length;
    var hi = Math.max(0, Math.max.apply(null, v)), lo = Math.min(0, Math.min.apply(null, v));
    if (hi === lo) hi = lo + 1;
    var X = function (i) { return 6 + i / (n - 1) * (w - 12); };
    var Y = function (x) { return top + (hi - x) / (hi - lo) * (h - top - bot); };
    var line = 'M' + v.map(function (x, i) { return f1(X(i)) + ',' + f1(Y(x)); }).join('L'), zero = f1(Y(0));
    var area = line + 'L' + f1(X(n - 1)) + ',' + zero + 'L' + f1(X(0)) + ',' + zero + 'Z';
    // One marked point: the high of an up year, the low of a down year (not when it's the end).
    var up = W.pnl.sol >= 0, mark = up ? W.pnl.peak : W.pnl.low, dots = '';
    if (mark && mark.week < n - 1 && (up ? mark.sol > 0 : mark.sol < 0)) {
      // The label sits beside the point: around a high (or a low) the line is below it (above it) on both sides.
      var mx = X(mark.week), my = Y(mark.sol), right = mx < w * 0.55;
      var day = new Date(Date.UTC(W.year, 0, 1 + mark.week * 7));
      dots += '<circle class="pt hi" cx="' + f1(mx) + '" cy="' + f1(my) + '" r="6.5"/>' +
        '<text class="pt-l" x="' + f1(mx + (right ? 13 : -13)) + '" y="' + f1(clamp(my + 5, 14, h - bot - 2)) + '" text-anchor="' + (right ? 'start' : 'end') + '">' +
        (up ? 'Peak ' : 'Low ') + esc(sol(mark.sol, true)) + ', ' + MON[day.getUTCMonth()] + '</text>';
    }
    dots += '<circle class="pt end" cx="' + f1(X(n - 1)) + '" cy="' + f1(Y(v[n - 1])) + '" r="5"/>';
    // Month names under the line, where each month starts.
    var labels = '';
    [0, 3, 6, 9].forEach(function (mo) {
      var wk = (Date.UTC(W.year, mo, 1) - Date.UTC(W.year, 0, 1)) / 864e5 / 7;
      if (wk <= n - 1.5) labels += '<text x="' + f1(clamp(X(wk), 14, w - 14)) + '" y="' + (h - 5) + '" text-anchor="' + (mo ? 'middle' : 'start') + '">' + MON[mo] + '</text>';
    });
    return '<svg class="cum ' + (up ? 'up' : 'down') + '" viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="Profit through the year, week by week">' +
      '<path class="ar" d="' + area + '"/><line class="zero" x1="0" x2="' + w + '" y1="' + zero + '" y2="' + zero + '"/>' +
      '<path class="ln" pathLength="1" d="' + line + '"/>' + dots + '<g class="ax">' + labels + '</g></svg>';
  }

  // The biggest fumble: the coin's price from the day you sold to now, your sale and the top marked.
  function fumbleChart(F) {
    var s = F.series, pts = s && Array.isArray(s.pts) ? s.pts.filter(function (p) { return p[1] > 0; }) : [];
    if (pts.length < 3) return '';
    var w = 400, h = 160, top = 28, bot = 22, n = pts.length, t0 = pts[0][0], t1 = pts[n - 1][0];
    var hi = Math.max.apply(null, pts.map(function (p) { return p[1]; }));
    if (!(t1 > t0) || !(hi > 0)) return '';
    var X = function (t) { return 8 + (t - t0) / (t1 - t0) * (w - 16); };
    var Y = function (p) { return top + (1 - p / hi) * (h - top - bot); };
    var line = 'M' + pts.map(function (p) { return f1(X(p[0])) + ',' + f1(Y(p[1])); }).join('L'), base = f1(h - bot);
    var area = line + 'L' + f1(X(t1)) + ',' + base + 'L' + f1(X(t0)) + ',' + base + 'Z';
    var ti = 0; pts.forEach(function (p, i) { if (p[1] > pts[ti][1]) ti = i; });
    var sx = X(t0), sy = Y(pts[0][1]), tx = X(pts[ti][0]), ty = Y(pts[ti][1]);
    var sold = new Date(t0 * 1000);
    return '<svg class="fum" viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="The coin’s price after you sold, up to its top">' +
      '<path class="ar" d="' + area + '"/><line class="zero" x1="0" x2="' + w + '" y1="' + base + '" y2="' + base + '"/>' +
      '<path class="ln" pathLength="1" d="' + line + '"/>' +
      (ti > 0 ? '<circle class="pt hi" cx="' + f1(tx) + '" cy="' + f1(ty) + '" r="7"/><text class="pt-l" x="' + f1(clamp(tx, 30, w - 30)) + '" y="' + f1(Math.max(14, ty - 13)) + '" text-anchor="middle">Top</text>' : '') +
      '<circle class="pt sold" cx="' + f1(sx) + '" cy="' + f1(sy) + '" r="7"/><text class="pt-l" x="' + f1(sx + 14) + '" y="' + f1(clamp(sy - 12, 14, h - bot - 6)) + '">You sold</text>' +
      '<g class="ax"><text x="4" y="' + (h - 5) + '">' + esc(MON[sold.getUTCMonth()] + ' ' + sold.getUTCDate()) + '</text><text x="' + (w - 4) + '" y="' + (h - 5) + '" text-anchor="end">Now</text></g></svg>';
  }

  function buildSlides(W) {
    var S = [], T = W.totals, name = handle(W);
    var add = function (bg, html, dark, extra) { S.push(Object.assign({ bg: bg, html: html, dark: !!dark }, extra || {})); };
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

    // 4. profit and loss, with the year's line
    var up = W.pnl.sol >= 0;
    add(up ? 'mint' : 'red', '<p class="s-kicker">' + (up ? 'After all of it, you finished the year up.' : 'After all of it, you finished the year down.') + '</p>' +
      '<h2 class="s-big" data-fit data-count>' + sol(W.pnl.sol, true) + '</h2>' +
      '<p class="s-sub">' + (W.pnl.usd != null ? 'About <b>' + usd(W.pnl.usd, true) + '</b> at today’s SOL price. ' : '') + 'Realized only' +
      (W.pnl.open ? '; the ' + plural(W.pnl.open, 'bag') + ' you still hold ' + (W.pnl.open === 1 ? 'doesn’t' : 'don’t') + ' count.' : '.') + '</p>' +
      '<ul class="facts">' + (W.pnl.bestDay ? '<li>Best day <b>' + dateLabel(W.pnl.bestDay.date) + ', ' + sol(W.pnl.bestDay.sol, true) + '</b></li>' : '') +
      (W.pnl.worstDay ? '<li>Worst day <b>' + dateLabel(W.pnl.worstDay.date) + ', ' + sol(W.pnl.worstDay.sol) + '</b></li>' : '') + '</ul>' +
      '<div class="s-art s-push">' + cumHtml(W) + '</div>' + foot, !up);

    // 5. month by month
    var traded = (W.pnl.monthTrades || []).filter(function (n) { return n > 0; }).length;
    var green = W.pnl.months.filter(function (v, i) { return v > 0 && (!W.pnl.monthTrades || W.pnl.monthTrades[i] > 0); }).length;
    if (traded >= 2 && Array.isArray(W.pnl.weeks)) {
      var bm = W.pnl.bestMonth, wm = W.pnl.worstMonth, mf = '<li>Green months <b>' + int(green) + ' of ' + int(traded) + '</b></li>';
      if (bm) mf += '<li>Best month <b>' + MON[bm.month] + ', ' + sol(bm.sol, true) + '</b></li>';
      if (wm) mf += '<li>Worst month <b>' + MON[wm.month] + ', ' + sol(wm.sol) + '</b></li>';
      add('paper', '<p class="s-kicker">' + (bm ? 'Your best month was' : 'Month by month, it was') + '</p>' +
        '<h2 class="s-big" data-fit>' + (bm ? MONTHS[bm.month] : 'all red') + '</h2>' +
        '<p class="s-sub">' + (bm ? '<b>' + sol(bm.sol, true) + '</b> in one month.' + (wm ? ' ' + MONTHS[wm.month] + ' took <b>' + sol(-wm.sol) + '</b> back.' : ' Not one month in the red.') :
          'Not a single green month. Next year has to be better.') + '</p>' +
        '<ul class="facts">' + mf + '</ul><div class="s-art s-push">' + monthsHtml(W) + '</div>' + foot);
    }

    // 6. win rate
    add('ink', '<p class="s-kicker">Your win rate</p><h2 class="s-big" data-fit data-count>' + Math.round(W.win.rate * 100) + '%</h2>' +
      '<p class="s-sub"><b>' + plural(W.win.wins, 'winner') + '</b> and <b>' + plural(W.win.losses, 'loser') + '</b> out of ' + plural(W.win.closed, 'finished coin') + '.</p>' +
      '<div class="s-art">' + pipsHtml(W.win.rate) + '</div>' + foot, true);

    // 7. best trade
    if (W.best) add('yellow', '<p class="s-kicker">Your best trade</p>' + coinChip(W.best) + '<h2 class="s-big" data-fit data-count>' + sol(W.best.pnl, true) + '</h2>' +
      '<p class="s-sub"><b>' + sol(W.best.cost) + '</b> in' + (W.best.mult ? ', <b>' + (W.best.mult >= 10 ? Math.round(W.best.mult) : W.best.mult.toFixed(1)) + 'x</b> back' : '') +
      (W.best.hold ? ', held for ' + dur(W.best.hold) : '') + '. Frame this one.</p>' + BUB + foot);

    // 8. worst trade
    if (W.worst) add('red', '<p class="s-kicker">And your worst</p>' + coinChip(W.worst) + '<h2 class="s-big" data-fit data-count>' + sol(W.worst.pnl) + '</h2>' +
      '<p class="s-sub"><b>' + sol(W.worst.cost) + '</b> in, <b>' + sol(Math.max(0, W.worst.cost + W.worst.pnl)) + '</b> back.' +
      (W.worst.dead ? ' The coin is dead now.' : '') + ' We don’t have to talk about it.</p>' + BURST + foot, true);

    // 9. the coins you lived in: where most of the SOL went
    var vol = (W.top.volume || []).filter(function (c) { return c.vol > 0; });
    if (vol.length >= 3 && T.volume > 0) {
      var vmax = vol[0].vol, share = Math.min(100, Math.round(vol.reduce(function (a, c) { return a + c.vol; }, 0) / T.volume * 100));
      add('mint', '<p class="s-kicker">The coins you lived in</p><h2 class="s-big" data-fit data-count>' + share + '%</h2>' +
        '<p class="s-sub">of everything you traded went through just ' + (vol.length === 5 ? 'five' : vol.length === 4 ? 'four' : 'three') + ' coins.</p>' +
        '<ol class="vols">' + vol.map(function (c, i) {
          return '<li style="--w:' + Math.max(3, Math.round(c.vol / vmax * 100)) + '%;--i:' + i + '"><span class="vn">' + esc(coinName(c)) + '</span>' +
            '<span class="vv">' + sol(c.vol) + '</span><i aria-hidden="true"></i><small class="' + (c.pnl < 0 ? 'neg' : '') + '">' + sol(c.pnl || 0, true) + ' net</small></li>';
        }).join('') + '</ol>' + foot);
    }

    // 10. rugs
    var pops = ''; for (var r = 0; r < Math.min(W.rugs.count, 48); r++) pops += '<svg viewBox="0 0 30 30" aria-hidden="true" style="animation-delay:' + (1.2 + r * 0.04).toFixed(2) + 's"><use href="#i-pop"/></svg>';
    add('ink', '<p class="s-kicker">Bubbles that popped on you</p><h2 class="s-big" data-fit data-count>' + plural(W.rugs.count, 'rug') + '</h2>' +
      '<p class="s-sub">' + (W.rugs.count ? '<b>' + sol(W.rugs.sol) + '</b> gone. Each one took 80% or more off you and the coin is now worth under $15K.' : 'Not one. Either you’re careful or you’re the one doing the rugging.') + '</p>' +
      '<ul class="facts">' + W.rugs.worst.map(function (c) { return '<li>' + esc(coinName(c)) + ' <b>' + sol(c.pnl) + '</b></li>'; }).join('') + '</ul>' +
      '<div class="s-art s-push"><div class="pops" style="color:var(--pink)">' + pops + '</div></div>' + foot, true);

    // 11. left on the table, and the one that got away
    if (W.fumble) {
      var Fm = W.fumble, sale = Fm.sale || null, sym = Fm.coin.symbol ? '$' + Fm.coin.symbol : coinName(Fm.coin);
      var atV = sale ? (sale.atMcap ? usd(sale.atMcap) : price(sale.at)) : null, topV = sale ? (sale.topMcap ? usd(sale.topMcap) : price(sale.top)) : null;
      var chart = fumbleChart(Fm);
      add('pink', '<p class="s-kicker">You left this much on the table</p><h2 class="s-big" data-fit data-count>' + usd(Fm.total) + '</h2>' +
        '<p class="s-sub">' + (atV && topV ? 'The worst one: you sold <b>' + esc(sym) + '</b> at <b>' + atV + '</b>. It went to <b>' + topV + '</b>.' :
          'Mostly on <b>' + esc(coinName(Fm.coin)) + '</b>.') + '</p>' +
        (chart ? '<ul class="facts"><li>Coins you sold before the top <b>' + int(Fm.coins) + '</b></li></ul><div class="s-art s-push">' + chart + '</div>' :
          '<ul class="facts"><li>Coins you sold before the top <b>' + int(Fm.coins) + '</b></li><li>You sold ' + esc(sym) + ' for <b>' + usd(Fm.soldUsd) + '</b></li><li>Worth at the top <b>' + usd(Fm.usd + Fm.soldUsd) + '</b></li></ul>' + BURST) + foot);
    }

    // 12. most aped
    if (W.aped) add('yellow', '<p class="s-kicker">The one you couldn’t leave alone</p>' + coinChip(W.aped) + '<h2 class="s-big" data-fit data-count>' + plural(W.aped.trades, 'trade') + '</h2>' +
      '<p class="s-sub">' + int(W.aped.buys) + ' buys and ' + int(W.aped.sells) + ' sells on one coin, for a net <b>' + sol(W.aped.pnl || 0, true) + '</b>.</p>' + BUB + foot);

    // 13. hold time
    if (W.hold.median != null) {
      var hf = '';
      if (W.hold.quick != null) hf += '<li>Gone in under 10 minutes <b>' + Math.round(W.hold.quick * 100) + '% of coins</b></li>';
      if (W.hold.fastest) hf += '<li>Fastest flip <b>' + dur(W.hold.fastest.hold) + ' on ' + esc(coinName(W.hold.fastest)) + '</b></li>';
      if (W.hold.longest) hf += '<li>Longest hold <b>' + dur(W.hold.longest.hold) + ' on ' + esc(coinName(W.hold.longest)) + '</b></li>';
      add('paper', '<p class="s-kicker">You usually held a coin for</p><h2 class="s-big" data-fit data-count>' + dur(W.hold.median) + '</h2>' +
        '<p class="s-sub">' + (W.hold.median < 600 ? 'Blink and you were out.' : W.hold.median < 86400 ? 'Long enough to hope. Not long enough to learn.' : 'Conviction, or just forgot the tab was open.') + '</p><ul class="facts">' + hf + '</ul>' + BUB + foot);
    }

    // 14. dev record
    if (W.dev && W.dev.count) add('mint', '<p class="s-kicker">You also launched</p><h2 class="s-big" data-fit data-count>' + plural(W.dev.count, 'coin') + '</h2>' +
      '<ul class="facts"><li>Graduated <b>' + int(W.dev.graduated) + ' of ' + int(W.dev.count) + '</b></li>' +
      (W.dev.best && W.dev.best.peak ? '<li>Best peak <b>' + esc(W.dev.best.name || W.dev.best.symbol || 'your coin') + ' at ' + usd(W.dev.best.peak) + '</b></li>' : '') +
      '<li>Launched all-time <b>' + plural(W.dev.lifetime, 'coin') + '</b></li></ul>' + BUB + foot);

    // 15. fees
    add('ink', '<p class="s-kicker">You tipped the network</p><h2 class="s-big" data-fit data-count>' + sol(T.fees) + '</h2>' +
      '<p class="s-sub">In fees across <b>' + plural(T.tx, 'transaction') + '</b>' + (T.failed ? ', <b>' + int(T.failed) + '</b> of which failed and charged you anyway' : '') + '. Validators say thanks.</p>' + BUB + foot, true);

    // 16. the end: who you are, the year in six numbers, and what to do next
    var tile = function (k, v, cls, sub) {
      return '<div class="st' + (cls ? ' ' + cls : '') + '"><span>' + k + '</span><b data-fit>' + v + '</b>' + (sub ? '<small>' + sub + '</small>' : '') + '</div>';
    };
    add('pink', '<p class="s-kicker">Your ' + W.year + ' makes you</p>' +
      '<div class="who">' + icon(W.persona.id) + '<h2 class="s-big" data-fit>' + esc(W.persona.name) + '</h2></div>' +
      '<p class="s-sub who-line">' + esc(W.persona.line) + '</p>' +
      '<div class="stats">' + tile('Coins aped', int(T.coins)) + tile('Net', sol(W.pnl.sol, true), up ? 'up' : 'down') +
        tile('Best trade', W.best ? sol(W.best.pnl, true) : 'none', '', W.best && W.best.symbol ? 'on $' + esc(W.best.symbol) : '') + tile('Rugs eaten', int(W.rugs.count)) +
        tile('Win rate', Math.round(W.win.rate * 100) + '%') + tile('Fumbled', W.fumble ? usd(W.fumble.total) : '$0') + '</div>' +
      '<p class="rank-line" data-rankline hidden></p>' +
      '<div class="end-btns"><button class="btn post" type="button" data-post>Post on X</button>' +
        '<button class="btn ghost" type="button" data-share>Share image</button><button class="btn ghost" type="button" data-battle>Battle a friend</button>' +
        '<button class="btn ghost" type="button" data-again>Watch again</button><button class="btn ghost" type="button" data-another>Wrap another</button></div>' +
      '<p class="end-note" data-endnote role="status"></p>' + foot, false, { end: true });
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
    if (st.userPaused) setPaused(false);                               // moving to a card means watching it: paused, it would freeze half-dealt
    var s = st.slides[st.i], old = host.lastElementChild, calm = reduceMotion;
    while (host.children.length > 1) host.firstElementChild.remove();
    var el = document.createElement('div');
    el.className = 'slide bg-' + s.bg + (s.bg === 'pink' || s.bg === 'yellow' ? ' dots' : '') + (s.dark ? ' dark on-dark' : '') + (s.end ? ' end' : '') +
      (calm ? '' : ' play ' + (!old ? 'first' : dir < 0 ? 'in-back' : 'in'));
    el.innerHTML = s.html;
    host.appendChild(el);
    if (old) {
      if (calm) old.remove();
      else { old.classList.remove('play', 'in', 'in-back', 'first'); old.classList.add(dir < 0 ? 'out-back' : 'out'); setTimeout(function () { old.remove(); }, 520); }
    }
    frame.style.color = s.dark ? 'var(--paper)' : 'var(--ink)';
    story.style.setProperty('--glow', GLOW[s.bg] || GLOW.pink);          // the backdrop takes the card's colour
    $$('i', bars).forEach(function (b, n) { b.firstChild.style.width = n < st.i ? '100%' : '0'; });
    fitText(el);
    if (!calm) countUp(el);
    if (s.end) { prepShot(st.W); paintRank(st.W); }
    st.elapsed = 0; st.start = performance.now();
    var last = st.i === st.slides.length - 1;
    $('#story-close').setAttribute('aria-label', 'Close, card ' + (st.i + 1) + ' of ' + st.slides.length);
    $('#story .nav-btn.next').setAttribute('aria-label', last ? 'Finish' : 'Next card');
    $('#story .nav-btn.next').classList.toggle('fin', last);
  }
  var GLOW = { yellow: '#FFE14A', pink: '#FF6FB1', paper: '#FFD3E6', mint: '#19C29B', red: '#DE2530', ink: '#E9408C' };
  function setPaused(on) {
    st.userPaused = on;
    var btn = $('#story-pause'); btn.setAttribute('aria-pressed', String(on)); btn.setAttribute('aria-label', on ? 'Play' : 'Pause');
    frame.classList.toggle('paused', on || st.paused);
    st.start = performance.now();
    if (!story.hidden) Sound.mode(on ? 'soft' : 'full');                 // paused: the music steps back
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
  // Next on the last card closes the story: that's the end of the year.
  function go(d) {
    var n = st.i + d;
    if (n >= st.slides.length) { closeStory(); return; }
    if (n < 0) return;
    st.i = n; renderSlide(d);
  }
  function openStory(W) {
    st.W = W; st.slides = buildSlides(W); st.i = 0; st.paused = false; st.lastFocus = document.activeElement;
    bars.innerHTML = st.slides.map(function () { return '<i><b></b></i>'; }).join('');
    story.hidden = false; document.body.style.overflow = 'hidden';
    host.innerHTML = ''; setPaused(false);
    renderSlide(1);
    cancelAnimationFrame(st.raf); st.raf = requestAnimationFrame(tick);
    Sound.mode('full'); Sound.music('wrap'); paintSound();
    $('#story-close').focus();
  }
  function closeStory() {
    if (story.hidden) return;
    cancelAnimationFrame(st.raf); story.hidden = true; document.body.style.overflow = '';
    Sound.music(false);
    if (st.lastFocus && st.lastFocus.focus && st.lastFocus.isConnected) st.lastFocus.focus();
  }
  var downAt = 0;
  frame.addEventListener('pointerdown', function (e) {
    downAt = performance.now();
    if (!e.target.closest('[data-snd]')) Sound.unlock();               // the first tap lets the music start, if it was waiting for one
    if (e.target.closest('a,button')) return;
    st.paused = true; frame.classList.add('paused');
  });
  var release = function () { st.paused = false; st.start = performance.now(); frame.classList.toggle('paused', st.userPaused); };
  frame.addEventListener('pointerup', release); frame.addEventListener('pointercancel', release); frame.addEventListener('pointerleave', release);
  frame.addEventListener('click', function (e) {
    var t = e.target;
    if (t.closest('#story-pause')) { setPaused(!st.userPaused); return; }
    if (t.closest('[data-post]')) { postOnX(st.W); return; }
    if (t.closest('[data-share]')) { openShare(st.W); return; }
    if (t.closest('[data-battle]')) { challenge(st.W); return; }
    if (t.closest('[data-again]')) { st.i = 0; renderSlide(-1); return; }
    if (t.closest('[data-another]')) { wrapAnother(); return; }
    if (t.closest('[data-board]')) { closeStory(); location.hash = '#top'; return; }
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

  // Post on X from the last card. The picture is made as soon as that card shows, so it is ready
  // the moment the button is pressed. Phones: the share sheet sends the picture and the words
  // together (pick X there). Computers: the picture is copied, then the post opens with the words
  // in it, ready to paste the picture into.
  var endShot = { W: null, blob: null };
  var coarse = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  function prepShot(W) {
    if (endShot.W === W && endShot.blob) return;
    endShot = { W: W, blob: null };
    var cv = document.createElement('canvas');
    drawCard(cv, W, 'x', true).then(function () {
      cv.toBlob(function (b) { if (endShot.W === W) endShot.blob = b; }, 'image/png');
    }).catch(function () {});
  }
  async function postOnX(W) {
    var slide = host.lastElementChild, note = slide && $('[data-endnote]', slide);
    var say = function (html) { if (note) note.innerHTML = html; };
    var text = shareText(W), url = xIntent(text), blob = endShot.W === W ? endShot.blob : null;
    if (blob && coarse && navigator.canShare && window.File) {
      var file = new File([blob], 'pump-wrapped-' + W.year + '.png', { type: 'image/png' });
      if (navigator.canShare({ files: [file], text: text })) {
        try { await navigator.share({ files: [file], text: text }); say('Sent. Thanks for sharing.'); return; }
        catch (e) { if (e && e.name === 'AbortError') return; }      // closed the share sheet: nothing to do
      }
    }
    var copied = false;
    if (blob && window.ClipboardItem && navigator.clipboard && navigator.clipboard.write) {
      try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]); copied = true; } catch (_) {}
    }
    var win = window.open(url, '_blank');
    if (win) { try { win.opener = null; } catch (_) {} }
    if (!win) say('Your browser blocked the new tab. <a href="' + esc(url) + '" target="_blank" rel="noopener">Open the post</a>' + (copied ? ' and paste your card in.' : '.'));
    else say(copied ? 'Your card is copied. Paste it into the post with Ctrl+V (⌘V on a Mac).' : 'Use Share image to save your card, then add it to the post.');
  }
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

  /* ---------- sound: made in the browser, no audio files ---------- */
  // Two original loops built from oscillators and noise with Web Audio, no audio files:
  //   fight: A minor, 150 BPM. Four-on-the-floor kick, backbeat snare, hats, a plucked bass, and a
  //          square-wave arpeggio that joins the second time round.
  //   wrap:  C major, 112 BPM, under the year's cards. A soft kick, claps, a bouncy bass and warm
  //          chords; a shaker and a plucked arpeggio join the second time round, a bell tune the third.
  // Plus the fight's whooshes, hits, bells and stingers. Browsers only allow sound after a click,
  // so nothing plays until one; on or off is remembered.
  var Sound = (function () {
    var KEY = 'pw:sound', on = true;
    try { on = localStorage.getItem(KEY) !== 'off'; } catch (_) {}
    var ctx = null, master, musicBus, musicTone, sfxBus, echo, noiseBuf, seq = null, stopping = null, want = null, soft = false;
    var listeners = [];
    var changed = function () { listeners.forEach(function (fn) { try { fn(); } catch (_) {} }); };

    function init() {
      if (ctx) return ctx;
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try { ctx = new AC(); } catch (_) { ctx = null; return null; }
      var comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -16; comp.knee.value = 12; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.25;
      master = ctx.createGain(); master.gain.value = on ? 0.85 : 0;
      master.connect(comp); comp.connect(ctx.destination);
      musicTone = ctx.createBiquadFilter(); musicTone.type = 'lowpass'; musicTone.frequency.value = 16000;
      musicBus = ctx.createGain(); musicBus.gain.value = 0.0001;
      musicBus.connect(musicTone); musicTone.connect(master);
      sfxBus = ctx.createGain(); sfxBus.gain.value = 0.8; sfxBus.connect(master);
      echo = ctx.createDelay(1); echo.delayTime.value = 0.3;              // a dotted-eighth echo on the leads, set per song
      var fb = ctx.createGain(), wet = ctx.createGain(); fb.gain.value = 0.28; wet.gain.value = 0.35;
      echo.connect(fb); fb.connect(echo); echo.connect(wet); wet.connect(musicBus);
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      var d = noiseBuf.getChannelData(0);
      for (var i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      ctx.onstatechange = function () { changed(); if (running() && on && want) startLoop(); };
      return ctx;
    }
    function running() { return !!ctx && ctx.state === 'running'; }
    function live() { return on && running(); }
    // Call from a click: makes (or wakes) the audio. Does nothing harmful without one.
    function unlock() {
      var c = init();
      if (c && c.state === 'suspended' && !document.hidden && on) c.resume().then(changed, function () {});
      return c;
    }

    // building blocks
    function env(g, t, peak, attack, decay) {
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(peak, t + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    }
    function tone(type, f0, f1, t, dur, vol, dest, filt) {
      var o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type; o.frequency.setValueAtTime(f0, t);
      if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
      env(g, t, vol, 0.005, dur);
      if (filt) {
        var bq = ctx.createBiquadFilter(); bq.type = filt[0]; bq.frequency.setValueAtTime(filt[1], t);
        if (filt[2]) bq.frequency.exponentialRampToValueAtTime(filt[2], t + dur);
        o.connect(bq); bq.connect(g);
      } else o.connect(g);
      g.connect(dest); o.start(t); o.stop(t + dur + 0.05);
      return g;
    }
    function hiss(t, dur, vol, dest, type, f0, f1, q) {
      var s = ctx.createBufferSource(), bq = ctx.createBiquadFilter(), g = ctx.createGain();
      s.buffer = noiseBuf; s.loop = true;
      bq.type = type; bq.frequency.setValueAtTime(f0, t);
      if (f1) bq.frequency.exponentialRampToValueAtTime(f1, t + dur);
      if (q) bq.Q.value = q;
      env(g, t, vol, 0.004, dur);
      s.connect(bq); bq.connect(g); g.connect(dest);
      s.start(t, Math.random() * 0.8); s.stop(t + dur + 0.05);
    }
    // a held chord note: two voices a few cents apart, slow in and out
    function pad(f, t, dur, vol) {
      var g = ctx.createGain(), bq = ctx.createBiquadFilter();
      bq.type = 'lowpass'; bq.frequency.value = 1700;
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.35);
      g.gain.setValueAtTime(vol, t + dur - 0.3); g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.25);
      [-6, 6].forEach(function (c) {
        var o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = f; o.detune.value = c;
        o.connect(bq); o.start(t); o.stop(t + dur + 0.3);
      });
      bq.connect(g); g.connect(musicBus);
    }
    function bell(f, t) {
      tone('sine', f, 0, t, 0.9, 0.085, musicBus).connect(echo);
      tone('sine', f * 2.76, 0, t, 0.16, 0.016, musicBus);
      tone('triangle', f * 2, 0, t, 0.28, 0.012, musicBus);
    }
    function clap(t) {
      hiss(t, 0.018, 0.3, musicBus, 'bandpass', 1150, 0, 0.9);
      hiss(t + 0.011, 0.018, 0.26, musicBus, 'bandpass', 1150, 0, 0.9);
      hiss(t + 0.022, 0.13, 0.28, musicBus, 'bandpass', 1250, 900, 0.8);
    }

    // fight: Am - F - C - G, four bars of sixteen steps
    var F_ROOT = [110, 87.31, 130.81, 98];
    var F_ARP = [[440, 523.25, 659.25, 880], [349.23, 440, 523.25, 698.46], [523.25, 659.25, 783.99, 1046.5], [392, 493.88, 587.33, 783.99]];
    var F_BASS = { 0: 1, 3: 1, 6: 2, 8: 1, 10: 1, 11: 2, 14: 1 };       // 1 = the root, 2 = an octave up
    var F_ORDER = [0, 1, 2, 3, 2, 1, 2, 3, 0, 1, 2, 3, 2, 3, 1, 2];
    function fightStep(step, t, loops, len) {
      var bar = step >> 4, s = step & 15;
      if (s % 4 === 0) tone('sine', 150, 45, t, 0.28, 0.9, musicBus);                                   // kick
      if (s === 4 || s === 12 || (bar === 3 && loops % 2 === 1 && s >= 13)) {                              // snare, and a fill every other time round
        hiss(t, 0.14, 0.42, musicBus, 'highpass', 1500); tone('triangle', 210, 160, t, 0.08, 0.22, musicBus);
      }
      if (s % 2 === 0) hiss(t, 0.03, 0.08, musicBus, 'highpass', 7500);                                    // closed hat
      else if (s === 7 || s === 15) hiss(t, 0.11, 0.1, musicBus, 'highpass', 7000);                         // open hat
      if (F_BASS[s]) tone('sawtooth', F_ROOT[bar] * F_BASS[s], 0, t, len * 1.6, 0.3, musicBus, ['lowpass', 900, 260]);
      if (loops > 0 && (loops % 2 === 0 || s % 2 === 0)) tone('square', F_ARP[bar][F_ORDER[s]], 0, t, len * 0.9, 0.05, musicBus, ['lowpass', 3200]).connect(echo);
    }

    // wrap: C - G - Am - F
    var W_ROOT = [130.81, 98, 110, 87.31];
    var W_PAD = [[261.63, 329.63, 392], [246.94, 293.66, 392], [261.63, 329.63, 440], [261.63, 349.23, 440]];
    var W_ARP = [[523.25, 659.25, 783.99, 1046.5], [493.88, 587.33, 783.99, 987.77], [523.25, 659.25, 880, 1046.5], [523.25, 698.46, 880, 1046.5]];
    var W_BASS = { 0: 1, 3: 1, 6: 2, 8: 1, 10: 1.5, 12: 2, 14: 1.5 };   // 1.5 = the fifth
    var W_TUNE = [                                                      // [step, note] for each bar
      [[0, 783.99], [3, 659.25], [4, 783.99], [6, 1046.5], [10, 987.77], [12, 880], [14, 783.99]],
      [[0, 783.99], [6, 587.33], [8, 783.99], [10, 987.77], [12, 1174.66]],
      [[0, 1046.5], [4, 987.77], [6, 880], [8, 659.25], [12, 880], [14, 1046.5]],
      [[0, 880], [4, 783.99], [6, 698.46], [8, 659.25], [10, 587.33], [12, 523.25]]
    ];
    var W_ANSWER = [
      [[0, 1318.51], [4, 1174.66], [6, 1046.5], [8, 783.99]],
      [[0, 987.77], [4, 1174.66], [8, 987.77], [12, 783.99]],
      [[0, 1046.5], [2, 1318.51], [6, 1046.5], [8, 880], [12, 659.25]],
      [[0, 698.46], [2, 880], [4, 1046.5], [8, 880], [12, 783.99]]
    ];
    function wrapStep(step, t, loops, len) {
      var bar = step >> 4, s = step & 15;
      if (s === 0 || s === 8 || (s === 11 && bar % 2 === 1)) tone('sine', 125, 42, t, 0.24, 0.6, musicBus);        // soft kick
      if (s === 4 || s === 12) clap(t);
      if (loops > 0) hiss(t, 0.035, s % 2 ? 0.05 : 0.022, musicBus, 'highpass', 6500);                              // shaker
      if (W_BASS[s]) {
        tone('triangle', W_ROOT[bar] * W_BASS[s], 0, t, len * 1.7, 0.36, musicBus);
        tone('square', W_ROOT[bar] * W_BASS[s], 0, t, len * 1.2, 0.025, musicBus, ['lowpass', 700]);
      }
      if (s === 0) W_PAD[bar].forEach(function (f) { pad(f, t, len * 16, 0.028); });
      if (loops > 0 && s % 2 === 0) tone('triangle', W_ARP[bar][(s >> 1) % 4], 0, t, len * 1.4, 0.065, musicBus, ['lowpass', 3000]).connect(echo);
      if (loops > 1) (loops % 2 ? W_ANSWER : W_TUNE)[bar].forEach(function (n) { if (n[0] === s) bell(n[1], t); });
    }

    // level: how loud; soft: how loud behind something else (the result of a fight, a paused card)
    var SONGS = {
      fight: { bpm: 150, steps: 64, play: fightStep, level: 0.34, soft: 0.2, tone: 16000, softTone: 1200 },
      wrap: { bpm: 112, steps: 64, play: wrapStep, level: 0.24, soft: 0.12, tone: 9000, softTone: 1000 }
    };
    function pump() {
      if (!seq || !running()) return;
      var len = 60 / seq.song.bpm / 4;
      while (seq.next < ctx.currentTime + 0.12) {
        seq.song.play(seq.step, seq.next, seq.loops, len);
        seq.next += len; seq.step = (seq.step + 1) % seq.song.steps; if (!seq.step) seq.loops++;
      }
    }
    function ramp(param, to, secs) {
      var now = ctx.currentTime;
      param.cancelScheduledValues(now); param.setValueAtTime(Math.max(0.0001, param.value), now);
      param.linearRampToValueAtTime(to, now + secs);
    }
    // The music's loudness and brightness for the song and the mode.
    function level(secs) {
      var song = SONGS[want] || SONGS.fight, now = ctx.currentTime, f = soft ? song.softTone : song.tone;
      ramp(musicBus.gain, soft ? song.soft : song.level, secs);
      musicTone.frequency.cancelScheduledValues(now); musicTone.frequency.setValueAtTime(musicTone.frequency.value, now);
      musicTone.frequency.exponentialRampToValueAtTime(f, now + (soft ? 1.2 : Math.max(0.05, Math.min(secs, 0.3))));
    }
    function startLoop() {
      if (!live() || !want) return;
      var song = SONGS[want];
      if (stopping) { clearTimeout(stopping); stopping = null; }
      if (seq && seq.song !== song) { clearInterval(seq.timer); seq = null; }    // a different song: switch straight over
      level(0.05);
      if (seq) return;
      echo.delayTime.setValueAtTime(60 / song.bpm * 0.75, ctx.currentTime);
      seq = { song: song, step: 0, loops: 0, next: ctx.currentTime + 0.06, timer: setInterval(pump, 25) };
      pump();
    }
    function stopLoop(fade) {
      if (!seq) return;
      if (stopping) clearTimeout(stopping);
      var mine = seq;
      var done = function () { stopping = null; if (seq === mine) { clearInterval(mine.timer); seq = null; } };
      if (fade && running()) { ramp(musicBus.gain, 0.0001, fade); stopping = setTimeout(done, fade * 1000 + 60); }
      else done();
    }

    // one-off sounds for the fight
    var sfx = {
      whoosh: function () { if (live()) hiss(ctx.currentTime, 0.22, 0.32, sfxBus, 'bandpass', 500, 3500, 1.2); },
      tick: function () { if (live()) tone('square', 1320, 1320, ctx.currentTime, 0.05, 0.05, sfxBus, ['lowpass', 4000]); },
      hit: function (big) {
        if (!live()) return;
        var t = ctx.currentTime;
        tone('sine', big ? 190 : 160, 38, t, big ? 0.32 : 0.22, 1, sfxBus);
        hiss(t, big ? 0.16 : 0.09, big ? 0.65 : 0.45, sfxBus, 'highpass', 900);
        if (big) tone('square', 120, 60, t, 0.18, 0.22, sfxBus, ['lowpass', 1800]);
      },
      clash: function () {
        if (!live()) return;
        var t = ctx.currentTime;
        tone('square', 1760, 1700, t, 0.3, 0.07, sfxBus, ['bandpass', 2600]);
        tone('square', 2349, 2300, t, 0.36, 0.05, sfxBus, ['bandpass', 3200]);
        hiss(t, 0.12, 0.28, sfxBus, 'highpass', 3000);
      },
      bell: function () {
        if (!live()) return;
        var t = ctx.currentTime;
        tone('triangle', 988, 0, t, 0.8, 0.22, sfxBus); tone('sine', 1976, 0, t, 0.5, 0.07, sfxBus);
      },
      stab: function () {
        if (!live()) return;
        var t = ctx.currentTime;
        [220, 261.63, 329.63, 440].forEach(function (f) { tone('sawtooth', f, 0, t, 0.5, 0.1, sfxBus, ['lowpass', 4200, 500]); });
        tone('sine', 160, 40, t, 0.3, 0.8, sfxBus); hiss(t, 0.2, 0.35, sfxBus, 'highpass', 1200);
      },
      combo: function (n) {
        if (!live()) return;
        var t = ctx.currentTime, f = 660 * Math.pow(1.122, Math.min(n, 6));
        tone('square', f, 0, t, 0.06, 0.06, sfxBus, ['lowpass', 5000]); tone('square', f * 1.5, 0, t + 0.07, 0.09, 0.06, sfxBus, ['lowpass', 5000]);
      },
      ko: function () {
        if (!live()) return;
        var t = ctx.currentTime;
        tone('sine', 95, 26, t, 1.4, 1, sfxBus);
        hiss(t, 1.1, 0.4, sfxBus, 'lowpass', 900, 120);
        tone('sawtooth', 620, 70, t + 0.05, 0.9, 0.12, sfxBus, ['lowpass', 2400, 300]);
      },
      fanfare: function () {
        if (!live()) return;
        var t = ctx.currentTime + 0.02, n = [523.25, 659.25, 783.99, 1046.5];
        n.forEach(function (f, i) { tone('square', f, 0, t + i * 0.13, 0.12, 0.08, sfxBus, ['lowpass', 5000]); tone('triangle', f / 2, 0, t + i * 0.13, 0.12, 0.12, sfxBus); });
        [523.25, 659.25, 783.99].forEach(function (f) { tone('square', f, 0, t + 0.55, 0.9, 0.06, sfxBus, ['lowpass', 3000, 1200]); });
        tone('triangle', 130.81, 0, t + 0.55, 0.9, 0.25, sfxBus);
      },
      draw: function () {
        if (!live()) return;
        var t = ctx.currentTime;
        tone('square', 392, 370, t, 0.32, 0.07, sfxBus, ['lowpass', 1800]);
        tone('square', 349.23, 311.13, t + 0.36, 0.7, 0.07, sfxBus, ['lowpass', 1600, 500]);
      }
    };

    document.addEventListener('visibilitychange', function () {
      if (!ctx) return;
      if (document.hidden) ctx.suspend().catch(function () {});
      else if (on) ctx.resume().catch(function () {});
    });

    return {
      unlock: unlock,
      isOn: function () { return on; },
      running: running,
      onChange: function (fn) { listeners.push(fn); },
      setOn: function (v) {
        on = !!v;
        try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch (_) {}
        if (on) unlock();
        if (ctx) ramp(master.gain, on ? 0.85 : 0, 0.08);
        if (on && want) startLoop();
        if (!on) stopLoop(0);
        changed();
      },
      // Which loop plays: 'fight' on the battle page, 'wrap' under the cards, false for none.
      music: function (name) {
        want = name === true ? 'fight' : SONGS[name] ? name : null;
        if (want) { unlock(); startLoop(); } else stopLoop(0.6);
      },
      // 'full', or 'soft' (quieter and muffled, behind something else). 'fight' and 'after' still work.
      mode: function (m) {
        soft = m === 'soft' || m === 'after';
        if (ctx && seq && !stopping) level(0.8);
      },
      sfx: sfx,
      state: function () { return { on: on, want: want, song: seq ? (seq.song === SONGS.wrap ? 'wrap' : 'fight') : null, soft: soft, playing: !!seq, stopping: !!stopping, ctx: ctx ? ctx.state : null, music: musicBus ? +musicBus.gain.value.toFixed(3) : null }; }
    };
  })();

  /* ---------- battle ---------- */
  var playerId = function (W) { return W.profile.username || W.wallet; };   // what to type to get this player again
  function avatarHtml(W, cls) {
    var letter = esc((W.profile.username || W.wallet || '?').slice(0, 1).toUpperCase());
    var img = W.profile.avatar ? '<img src="' + esc(W.profile.avatar) + '" alt="" referrerpolicy="no-referrer">' : '';
    return '<span class="ava ' + cls + '"><span>' + letter + '</span>' + img + '</span>';
  }
  var pct = function (v) { return Math.round(v * 100) + '%'; };
  // Score two years stat by stat. dir: 1 = higher wins, -1 = lower wins, 0 = shown but not scored.
  function scoreFight(A, B) {
    var rows = [
      ['money', 'Made more money', A.pnl.sol, B.pnl.sol, 1, function (v) { return sol(v, true); }],
      ['win', 'Better win rate', A.win.rate, B.win.rate, 1, pct],
      ['best', 'Bigger best trade', A.best ? A.best.pnl : 0, B.best ? B.best.pnl : 0, 1, function (v) { return sol(v, true); }],
      ['worst', 'Smaller worst trade', A.worst ? A.worst.pnl : 0, B.worst ? B.worst.pnl : 0, 1, function (v) { return sol(v); }],
      ['rugs', 'Ate fewer rugs', A.rugs.count, B.rugs.count, -1, int],
      ['fumble', 'Left less on the table', A.fumble ? A.fumble.total : 0, B.fumble ? B.fumble.total : 0, -1, function (v) { return v ? usd(v) : 'none'; }],
      ['fees', 'Paid less in fees', A.totals.fees, B.totals.fees, -1, function (v) { return sol(v); }],
      ['trades', 'Trades', A.totals.trades, B.totals.trades, 0, int]
    ];
    var score = [0, 0];
    var out = rows.map(function (r) {
      var win = r[4] === 0 || r[2] === r[3] ? -1 : ((r[2] > r[3]) === (r[4] > 0) ? 0 : 1);
      if (win >= 0) score[win]++;
      return { key: r[0], label: r[1], a: r[5](r[2]), b: r[5](r[3]), va: r[2], vb: r[3], scored: r[4] !== 0, win: win };
    });
    var winner = score[0] === score[1] ? -1 : score[0] > score[1] ? 0 : 1, names = [handle(A), handle(B)];
    return { A: A, B: B, names: names, rows: out, score: score, winner: winner,
      verdict: winner < 0 ? 'A draw. Nobody is proud.' : names[winner] + ' wins ' + Math.max(score[0], score[1]) + '–' + Math.min(score[0], score[1]) + (plan({ rows: out, score: score, winner: winner }).ko ? ' by K.O.' : '.'),
      query: '?a=' + encodeURIComponent(playerId(A)) + '&b=' + encodeURIComponent(playerId(B)) };
  }
  function fightText(F) {
    return F.names[0] + ' vs ' + F.names[1] + ', ' + F.A.year + ' on pump.fun.\n' + F.verdict + '\n\nFight a friend: ' + SITE + '/' + F.query + '#battle';
  }
  function setUrl(query) { try { history.replaceState(null, '', location.pathname + (query || '') + '#battle'); } catch (_) {} }
  function resetArena() {
    stopFx(); Sound.music(false);
    $('#battle-clash').hidden = true;
    $('#battle-result').hidden = true; $('#battle-form').hidden = false; $('.arena-head').hidden = false; $('#battle-err').hidden = true;
  }

  // The fight. Both fighters face off under health bars; then every stat is a round. Whoever wins
  // a round lunges and lands a hit (a crit when it wasn't close), the other one's bar drops, and a
  // line of commentary says what happened. Ties clash. Win by five rounds or more and it ends in
  // a K.O.; otherwise it goes to the scorecard. Health is only for show: every round is 14 damage,
  // a crit 17, which always leaves the round winner with more health than the round loser.
  // A click or a key skips to the end; with reduced motion the end is shown straight away.
  var fx = { timers: [], finish: null };
  function stopFx() { fx.timers.forEach(clearTimeout); fx.timers = []; fx.finish = null; }
  function confetti(box0, side) {
    var box = document.createElement('div'); box.className = 'confetti'; box.setAttribute('aria-hidden', 'true');
    var colors = ['var(--pink)', 'var(--yellow)', 'var(--mint)', 'var(--paper)', 'var(--pink-deep)'], html = '';
    for (var i = 0; i < 46; i++) {
      var x = side === 0 ? 4 + Math.random() * 46 : side === 1 ? 50 + Math.random() * 46 : 8 + Math.random() * 84;
      html += '<i style="left:' + x.toFixed(1) + '%;background:' + colors[i % colors.length] + ';--dx:' + (Math.random() * 160 - 80).toFixed(0) + 'px;--r:' + (Math.random() * 900 - 450).toFixed(0) +
        'deg;animation-delay:' + (Math.random() * 0.35).toFixed(2) + 's;animation-duration:' + (1.5 + Math.random() * 1.1).toFixed(2) + 's' + (i % 3 ? '' : ';border-radius:50%') + '"></i>';
    }
    box.innerHTML = html; box0.appendChild(box);
    setTimeout(function () { box.remove(); }, 3200);
  }
  var MOVES = { money: 'Bag Secured', win: 'Sniper Shot', best: 'Moonshot', worst: 'Damage Control', rugs: 'Rug Dodge', fumble: 'Diamond Hands', fees: 'Gas Saver' };
  var POW = ['POW!', 'BAM!', 'WHAM!', 'BONK!', 'ZAP!', 'SMACK!', 'THWACK!'];
  // How one-sided a round was, 0 to 1.
  function margin(r) {
    var a = r.va || 0, b = r.vb || 0;
    if (r.key === 'win') return Math.min(1, Math.abs(a - b) * 2.5);
    var top = Math.max(Math.abs(a), Math.abs(b));
    return top > 0 ? Math.min(1, Math.abs(a - b) / top) : 0;
  }
  function plan(F) {
    var w = F.winner, ko = w >= 0 && F.score[w] - F.score[1 - w] >= 5;
    var list = F.rows.filter(function (r) { return r.scored; }).map(function (r) { return { row: r, m: margin(r), crit: false, dmg: 0, combo: 0 }; });
    if (ko) {                                         // the winner's most one-sided round lands last, as the finisher
      var fin = list.filter(function (x) { return x.row.win === w; }).sort(function (p, q) { return q.m - p.m; })[0];
      list = list.filter(function (x) { return x !== fin; }).concat([fin]);
    }
    var hp = [100, 100], last = -1, run = 0;
    list.forEach(function (x, i) {
      var r = x.row;
      if (r.win < 0) { x.hp = hp.slice(); last = -1; run = 0; return; }
      var l = 1 - r.win;
      x.crit = w >= 0 && x.m >= 0.6;                  // no crits in a draw, so both end level
      x.dmg = x.crit ? 17 : 14;
      if (ko && l !== w) {
        if (i === list.length - 1) { x.dmg = hp[l]; x.finisher = true; }
        else x.dmg = Math.max(4, Math.min(x.dmg, hp[l] - 12));   // the finisher is the one that ends it
      }
      hp[l] = Math.max(0, hp[l] - x.dmg);
      run = last === r.win ? run + 1 : 1; last = r.win; x.combo = run;
      x.hp = hp.slice();
    });
    return { rounds: list, ko: ko, hp: hp };
  }
  // A line about the round, from the two years.
  function said(r, F) {
    if (r.win < 0) return 'Dead even. Nobody blinks.';
    var W = r.win ? F.B : F.A, L = r.win ? F.A : F.B, wn = F.names[r.win], ln = F.names[1 - r.win];
    var coin = function (c) { return c && c.symbol ? '$' + c.symbol : 'one coin'; };
    switch (r.key) {
      case 'money':
        if (W.pnl.sol >= 0 && L.pnl.sol < 0) return wn + ' is up ' + sol(W.pnl.sol) + '. ' + ln + ' is down ' + sol(-L.pnl.sol) + '.';
        if (L.pnl.sol >= 0) return wn + ' banked ' + sol(W.pnl.sol) + '. ' + ln + ' only ' + sol(L.pnl.sol) + '.';
        return 'Both in the red. ' + ln + ' more so, at ' + sol(L.pnl.sol) + '.';
      case 'win': return wn + ' won ' + pct(W.win.rate) + ' of their coins. ' + ln + ' won ' + pct(L.win.rate) + '.';
      case 'best': return W.best ? wn + '’s best: ' + coin(W.best) + ' for ' + sol(W.best.pnl, true) + '.' : wn + ' had the bigger best trade.';
      case 'worst': return L.worst ? ln + '’s worst: ' + coin(L.worst) + ' at ' + sol(L.worst.pnl) + '. Brutal.' : ln + ' took the bigger hit.';
      case 'rugs': return W.rugs.count ? ln + ' ate ' + plural(L.rugs.count, 'rug') + '. ' + wn + ', ' + int(W.rugs.count) + '.' : wn + ' didn’t eat a single rug. ' + ln + ' ate ' + plural(L.rugs.count, 'rug') + '.';
      case 'fumble': return L.fumble && L.fumble.coin && L.fumble.coin.symbol ? ln + ' sold ' + coin(L.fumble.coin) + ' early and left ' + usd(L.fumble.total) + ' on the table.' : ln + ' left ' + usd(L.fumble ? L.fumble.total : 0) + ' on the table.';
      case 'fees': return ln + ' tipped the validators ' + sol(L.totals.fees) + '.';
    }
    return '';
  }
  var CROWN = '<svg viewBox="0 0 64 44" aria-hidden="true"><path d="M5 40 9 11l13.5 14L32 4l9.5 21L55 11l4 29z" fill="#FFE14A" stroke="#1B1464" stroke-width="4" stroke-linejoin="round"/><circle cx="32" cy="30" r="4.5" fill="#FF6FB1" stroke="#1B1464" stroke-width="3"/></svg>';
  var SPK_ON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  var SPK_OFF = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="m16.5 9.5 5 5m0-5-5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  // The sound buttons: with words on the battle page, an icon on the cards (data-snd="icon").
  function paintSound() {
    $$('[data-snd]').forEach(function (btn) {
      var on = Sound.isOn(), ok = on && Sound.running(), words = !on ? 'Sound off' : ok ? 'Sound on' : 'Tap for sound';
      btn.innerHTML = (on ? SPK_ON : SPK_OFF) + (btn.dataset.snd === 'icon' ? '' : '<span>' + words + '</span>');
      if (btn.dataset.snd === 'icon') { btn.setAttribute('aria-label', words); btn.title = words; }
      btn.setAttribute('aria-pressed', ok ? 'true' : 'false');
      btn.classList.toggle('ask', on && !ok);
    });
  }
  Sound.onChange(paintSound);
  document.addEventListener('click', function (e) {
    if (!e.target.closest('[data-snd]')) return;
    if (Sound.isOn() && !Sound.running()) Sound.unlock(); else Sound.setOn(!Sound.isOn());
    paintSound();
  });
  function fighterHtml(W, side) {
    return '<div class="ftr ' + side + '">' +
      '<span class="crown">' + CROWN + '</span><span class="combo" aria-hidden="true"></span>' +
      avatarHtml(W, side) +
      '<b class="nm">' + esc(handle(W)) + '</b>' +
      '<span class="cls">' + esc(W.persona ? W.persona.name : '') + '</span>' +
      '<span class="val" data-val></span>' +
      '<span class="stamp" aria-hidden="true">REKT</span>' +
    '</div>';
  }
  function stageHtml(F) {
    var bar = function (side) {
      return '<div class="hp ' + side + '"><span class="hp-name">' + esc(F.names[side === 'a' ? 0 : 1]) + '</span>' +
        '<span class="bar" role="presentation"><i class="trail"></i><i class="fill"></i></span></div>';
    };
    return '<div class="hud" aria-hidden="true">' + bar('a') +
        '<div class="hud-mid"><b class="rnd" data-rnd>Get ready</b><span class="hud-score"><b data-s="0">0</b><i></i><b data-s="1">0</b></span></div>' +
        bar('b') + '</div>' +
      '<div class="ring">' + fighterHtml(F.A, 'a') +
        '<div class="call"><div class="vs-burst" aria-hidden="true"><span>VS</span></div><span class="lbl" data-lbl></span><b class="move" data-move></b></div>' +
        fighterHtml(F.B, 'b') + '<div class="fxl" aria-hidden="true"></div>' +
        '<div class="ann" aria-hidden="true"><b data-ann></b></div></div>' +
      '<p class="ticker" data-ticker></p>' +
      '<div class="stage-foot"><button class="snd" type="button" data-snd></button><span class="skip-hint">Click to skip</span></div>';
  }

  function showVersus(A, B) {
    var F = scoreFight(A, B), a = F.names[0], b = F.names[1], P = plan(F);
    stopFx();
    // the scorecard, under the stage once the fight is over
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
      '<button class="btn ghost" type="button" data-rematch>Watch again</button>' +
      '<button class="btn ghost" type="button" data-open="0">Open ' + esc(a) + '’s year</button>' +
      '<button class="btn ghost" type="button" data-open="1">Open ' + esc(b) + '’s year</button>' +
      '<button class="btn ghost" type="button" data-again>New fight</button></div>';
    $$('[data-open]', board).forEach(function (btn) { btn.addEventListener('click', function () { openStory(btn.dataset.open === '0' ? A : B); }); });
    $('[data-fight-share]', board).addEventListener('click', function () { openFightShare(F); });
    $('[data-rematch]', board).addEventListener('click', function () { showVersus(A, B); });
    $('[data-again]', board).addEventListener('click', function () { resetArena(); setUrl(''); $('#b1').focus(); });
    setUrl(F.query);                                               // the address now reopens this exact fight
    if (document.body.dataset.view !== 'battle') route();
    $('#battle-form').hidden = true; $('.arena-head').hidden = true; $('#battle-err').hidden = true;
    board.hidden = true; board.classList.remove('live', 'done', 'enter');
    window.scrollTo(0, 0);

    var stage = $('#battle-clash');
    stage.innerHTML = stageHtml(F); stage.className = 'fstage'; stage.hidden = false;
    paintSound();
    var q = function (s) { return $(s, stage); };
    var cards = $$('.ftr', stage), vals = $$('[data-val]', stage), fills = $$('.bar .fill', stage), trails = $$('.bar .trail', stage), bars = $$('.hp', stage);
    var call = q('.call'), sEls = $$('[data-s]', stage), rnd = q('[data-rnd]'), lbl = q('[data-lbl]'), move = q('[data-move]'), ticker = q('[data-ticker]'), fxl = q('.fxl'), ann = q('[data-ann]'), vs = q('.vs-burst');
    var scoreEls = $$('[data-score]', board), rows = $$('.rows li', board), sides = $$('[data-side]', board);
    var at = function (ms, fn) { fx.timers.push(setTimeout(fn, ms)); };
    var restart = function (el, cls) { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); };
    var setHp = function (hp) {
      [0, 1].forEach(function (i) { fills[i].style.width = hp[i] + '%'; trails[i].style.width = hp[i] + '%'; bars[i].classList.toggle('low', hp[i] > 0 && hp[i] <= 30); });
    };
    var say = function (html, cls) { ann.className = ''; ann.innerHTML = html; void ann.offsetWidth; ann.className = cls || 'on'; };
    var quake = function () { restart(stage, 'quake'); at(450, function () { stage.classList.remove('quake'); }); };
    var spot = function (side, up) {                                   // where to put an effect: on a card, or between them
      var box = fxl.getBoundingClientRect();
      if (side < 0) return { x: box.width / 2, y: box.height * 0.8 };      // under the round's title
      var c = cards[side].getBoundingClientRect();
      return { x: (side === 0 ? c.left + c.width * (up ? 0.5 : 0.78) : c.left + c.width * (up ? 0.5 : 0.22)) - box.left, y: c.top + c.height * (up ? 0.18 : 0.4) - box.top };
    };
    var drop = function (cls, html, p, life) {
      var el = document.createElement('span'); el.className = cls; el.innerHTML = html;
      el.style.left = p.x.toFixed(0) + 'px'; el.style.top = p.y.toFixed(0) + 'px';
      fxl.appendChild(el); setTimeout(function () { el.remove(); }, life);
    };
    var live = [0, 0], ended = false;
    var round = function (x, i, t0) {
      var r = x.row, w = r.win, l = 1 - w;
      at(t0, function () {
        vs.classList.add('gone');
        rnd.textContent = 'Round ' + (i + 1) + ' of ' + P.rounds.length;
        lbl.textContent = r.label;
        move.textContent = w < 0 ? 'Clash!' : MOVES[r.key] + '!'; move.className = 'move' + (w < 0 ? ' tie' : ''); restart(move, 'go');
        vals[0].textContent = r.a; vals[1].textContent = r.b; vals[0].className = vals[1].className = 'val';
        cards.forEach(function (c) { c.classList.remove('hurt'); });
        Sound.sfx.tick();
      });
      if (w < 0) {
        at(t0 + 360, function () { cards.forEach(function (c) { c.classList.add('push'); }); Sound.sfx.whoosh(); });
        at(t0 + 500, function () { drop('pow tie', '<span>CLASH!</span>', spot(-1), 700); Sound.sfx.clash(); });
        at(t0 + 760, function () { cards.forEach(function (c) { c.classList.remove('push'); }); });
      } else {
        at(t0 + 340, function () { cards[w].classList.add('atk'); Sound.sfx.whoosh(); });
        at(t0 + 500, function () {
          cards[w].classList.remove('atk'); restart(cards[l], 'hurt');
          vals[w].className = 'val up';
          drop('pow' + (x.crit || x.finisher ? ' crit' : ''), '<span>' + (x.finisher ? 'K.O.!' : x.crit ? 'CRIT!' : POW[i % POW.length]) + '</span>', spot(l), 700);
          drop('dmg', '−' + x.dmg, spot(l, true), 950);
          setHp(x.hp);
          live[w]++; sEls[w].textContent = live[w]; restart(sEls[w], 'bump');
          if (x.crit || x.finisher) quake();
          Sound.sfx.hit(x.crit || x.finisher);
          if (x.combo >= 2) {
            var c = $('.combo', cards[w]); c.textContent = x.combo + ' hit combo!'; restart(c, 'on');
            at(120, function () { Sound.sfx.combo(x.combo); });
          }
        });
      }
      at(t0 + 560, function () { ticker.textContent = said(r, F); restart(ticker, 'new'); });
    };
    var cheer = function () {
      if (ended) return; ended = true;
      if (F.winner < 0) Sound.sfx.draw(); else Sound.sfx.fanfare();
    };
    var settle = function (party, quiet) {                             // the finished fight
      stopFx();
      if (quiet) ended = true; else cheer();
      stage.classList.remove('go', 'quake', 'flash'); stage.classList.add('done', 'instant');
      vs.classList.add('gone');
      cards.forEach(function (c) { c.classList.remove('atk', 'hurt', 'push'); });
      setHp(P.hp);
      sEls[0].textContent = F.score[0]; sEls[1].textContent = F.score[1];
      rnd.textContent = P.ko ? 'K.O.' : F.winner < 0 ? 'Draw' : 'Final';
      lbl.textContent = F.winner < 0 ? 'Nobody is proud.' : P.ko ? 'Knockout' : 'On rounds, ' + Math.max(F.score[0], F.score[1]) + '–' + Math.min(F.score[0], F.score[1]);
      move.className = 'move' + (F.winner < 0 ? ' tie' : '');
      move.innerHTML = F.winner < 0 ? 'Draw!' : '<span class="who">' + esc(F.names[F.winner]) + '</span>wins!';
      call.classList.remove('hush');
      vals[0].textContent = F.rows[0].a; vals[1].textContent = F.rows[0].b;
      vals[0].className = 'val' + (F.rows[0].win === 0 ? ' up' : ''); vals[1].className = 'val' + (F.rows[0].win === 1 ? ' up' : '');
      ticker.textContent = F.verdict;
      ann.className = ''; ann.innerHTML = '';
      if (F.winner >= 0) { cards[F.winner].classList.add('champ'); cards[1 - F.winner].classList.add('down'); }
      board.hidden = false; board.classList.add('done');
      rows.forEach(function (li) { li.classList.add('show'); });
      scoreEls[0].textContent = F.score[0]; scoreEls[1].textContent = F.score[1];
      if (F.winner >= 0) { sides[F.winner].classList.add('won'); sides[1 - F.winner].classList.add('lost'); }
      if (party && F.winner >= 0) confetti(stage, F.winner);
      Sound.mode('after');
      requestAnimationFrame(function () { requestAnimationFrame(function () { stage.classList.remove('instant'); }); });
      board.setAttribute('tabindex', '-1');
      if (!stage.contains(document.activeElement)) board.focus({ preventScroll: true });
    };

    Sound.mode('fight'); Sound.music('fight');
    setHp([100, 100]);
    if (reduceMotion) { settle(false); return F; }
    fx.finish = function (quiet) { settle(!quiet, quiet); };
    // 1. the face-off
    restart(stage, 'go'); Sound.sfx.whoosh();
    at(470, function () { quake(); Sound.sfx.hit(true); });
    at(760, function () { stage.classList.remove('go'); say('Ready?'); Sound.sfx.bell(); });
    at(1500, function () { say('Fight!'); Sound.sfx.stab(); });
    // 2. the rounds
    var START = 2150, ROUND = 1000;
    P.rounds.forEach(function (x, i) { round(x, i, START + i * ROUND); });
    var end = START + P.rounds.length * ROUND;
    // 3. the end: a K.O., or the decision
    if (P.ko) {
      var loser = 1 - F.winner;
      at(end - 380, function () { restart(stage, 'flash'); call.classList.add('hush'); cards[loser].classList.add('down'); say('K.O.!', 'on ko hold'); Sound.sfx.ko(); });
      at(end + 900, function () { settle(true); });
    } else {
      at(end, function () {
        call.classList.add('hush');
        say(F.winner < 0 ? 'Draw!' : '<small>' + esc(F.names[F.winner]) + '</small>Wins!', 'on hold');
        cheer();
      });
      at(end + 1300, function () { settle(true); });
    }
    return F;
  }
  // A click or a key during the fight jumps to the result (and lets the sound start, if it was waiting for one).
  document.addEventListener('click', function (e) {
    if (fx.finish && !e.target.closest('[data-snd]') && e.target.closest('#battle-clash,#battle-result')) { Sound.unlock(); fx.finish(); }
  });
  document.addEventListener('keydown', function (e) {
    if (fx.finish && !(e.target.closest && e.target.closest('[data-snd]')) && (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape')) { e.preventDefault(); Sound.unlock(); fx.finish(); }
  });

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
      showVersus(A, B); ping('fight'); autoRank(A); autoRank(B);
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

  /* ---------- leaderboard ---------- */
  // The board is read from /api/leaderboard. Every wallet wrapped here goes on it by itself
  // (/api/rank, called after the cards open), and the server works its year out from the chain,
  // never from numbers sent by the page.
  var LB = { cat: 'pnl', seq: 0 };
  var LB_NAMES = { pnl: 'best year', rekt: 'worst year', fumble: 'biggest fumble', best: 'biggest win', coins: 'most aped', win: 'win rate', trades: 'most trades', rugs: 'most rugs' };
  function lbValue(cat, v) {
    if (cat === 'win') return Math.round(v) + '%';
    if (cat === 'trades' || cat === 'rugs' || cat === 'coins') return int(v);
    if (cat === 'fumble') return usd(v);
    return sol(v, true);
  }
  function lbDetail(cat, e) {
    var coin = function (c) { return c && c.s ? '$' + c.s : ''; };
    if (cat === 'fumble' && e.fum && e.fum.s && e.fum.at && e.fum.top) return 'sold $' + e.fum.s + ' at ' + usd(e.fum.at) + ', it went to ' + usd(e.fum.top);
    if (cat === 'fumble' && e.fum && e.fum.s) return 'mostly on $' + e.fum.s;
    if (cat === 'best' && coin(e.best)) return 'on ' + coin(e.best);
    if (cat === 'rekt' && coin(e.worst)) return 'worst: ' + coin(e.worst) + ', ' + sol(e.worst.v);
    if (cat === 'win') return 'over ' + plural(e.closed || 0, 'coin');
    if (cat === 'trades') return 'across ' + plural(e.coins || 0, 'coin');
    if (cat === 'coins') return plural(e.trades || 0, 'trade');
    return e.p || '';
  }
  async function loadBoard(cat, fresh) {
    LB.cat = cat;
    var my = ++LB.seq, list = $('#lb-list'), note = $('#lb-note');
    $$('.lb-cats [data-cat]').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.cat === cat ? 'true' : 'false'); });
    list.innerHTML = '<li class="lb-empty">Loading the board…</li>'; note.textContent = '';
    var r;
    try { r = await api('/api/leaderboard?by=' + cat + (fresh ? '&t=' + Date.now() : '')); }
    catch (e) { if (my === LB.seq) list.innerHTML = '<li class="lb-empty">' + esc(MESSAGES[e.code] || MESSAGES.store_error) + '</li>'; return; }
    if (my !== LB.seq) return;
    if (!r.rows.length) { list.innerHTML = '<li class="lb-empty">Nobody on this one yet. Wrap a year and it lands here.</li>'; return; }
    list.innerHTML = r.rows.map(function (e) {
      var name = e.u ? '@' + e.u : short(e.w), letter = (e.u || e.w || '?').slice(0, 1).toUpperCase();
      var ava = '<span class="ava"><span>' + esc(letter) + '</span>' + (e.a && /^https:\/\//.test(e.a) ? '<img src="' + esc(e.a) + '" alt="" referrerpolicy="no-referrer" loading="lazy">' : '') + '</span>';
      var neg = (cat === 'pnl' || cat === 'rekt') && e.value < 0;
      return '<li class="lb-row' + (e.rank <= 3 ? ' r' + e.rank : '') + '"><span class="lb-rank">' + e.rank + '</span>' + ava +
        '<span class="lb-who"><button type="button" data-wrap="' + esc(e.u || e.w) + '" aria-label="Open ' + esc(name) + '’s year">' + esc(name) + '</button><small>' + esc(lbDetail(cat, e)) + '</small></span>' +
        '<span class="lb-val' + (neg ? ' neg' : '') + '">' + esc(lbValue(cat, e.value)) + '</span></li>';
    }).join('');
    note.textContent = (cat === 'win' ? 'Wallets with ' + r.winMin + ' or more finished coins. ' : '') + plural(r.count, 'wallet') + ' on this list.';
  }
  // "In at #3 of 1,204 for best year, and #12 for biggest win."
  function rankLine(ranks, counts) {
    var best = Object.keys(ranks || {}).filter(function (k) { return ranks[k] && LB_NAMES[k]; }).sort(function (a, b) { return ranks[a] - ranks[b]; }).slice(0, 2);
    if (!best.length) return 'On the leaderboard.';
    var of = counts && counts[best[0]] > 1 ? ' of ' + int(counts[best[0]]) : '';
    return 'In at #' + ranks[best[0]] + of + ' for ' + LB_NAMES[best[0]] + (best[1] ? ', and #' + ranks[best[1]] + ' for ' + LB_NAMES[best[1]] : '') + '.';
  }
  function rankWallet(user) {
    return api('/api/rank', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ user: user }) });
  }
  // Every wrapped wallet goes on the board by itself, once the site says the board is on.
  function autoRank(W) {
    if (!W || !W.wallet || W.rank) return;
    siteConfig.then(function (c) {
      if (!c || !c.leaderboard || c.paused || W.rank) return;
      W.rank = { state: 'busy' }; paintRank(W);
      rankWallet(W.wallet).then(function (j) { W.rank = { state: 'done', ranks: j.ranks || {}, counts: j.counts || {} }; },
        function (e) { W.rank = { state: 'error', code: e.code }; }).then(function () { paintRank(W); });
    });
  }
  // The line on the last card that says where the wallet landed.
  function paintRank(W) {
    var slide = host.lastElementChild, el = !story.hidden && st.W === W && slide ? $('[data-rankline]', slide) : null;
    if (!el) return;
    var r = W.rank;
    if (!r || r.state === 'error') { el.hidden = true; return; }
    el.hidden = false;
    if (r.state === 'busy') { el.textContent = 'Putting you on the leaderboard…'; return; }
    el.innerHTML = esc(rankLine(r.ranks, r.counts)) + ' <button type="button" class="lnk" data-board>See the board</button>';
  }
  $$('.lb-cats [data-cat]').forEach(function (b) { b.addEventListener('click', function () { loadBoard(b.dataset.cat); }); });
  $('#lb-list').addEventListener('click', function (e) {
    var b = e.target.closest('[data-wrap]');
    if (!b) return;
    Sound.unlock();
    $('#user').value = b.dataset.wrap; location.hash = '#year'; run(b.dataset.wrap);
  });
  $('#lb-form').addEventListener('submit', async function (e) {
    e.preventDefault();
    var input = $('#lb-user'), v = input.value.trim(), err = $('#lb-err'), ok = $('#lb-ok'), btn = $('#lb-form button[type=submit]');
    err.hidden = true; ok.hidden = true;
    if (!v) { showErr(err, 'bad_input'); input.focus(); return; }
    btn.disabled = true; btn.textContent = 'Reading the chain…';
    try {
      var j = await rankWallet(v);
      ok.textContent = (j.entry.u ? '@' + j.entry.u : short(j.entry.w)) + ': ' + rankLine(j.ranks, j.counts) + (j.fresh ? '' : ' (checked in the last six hours)');
      ok.hidden = false;
      loadBoard(LB.cat, true);
    } catch (ex) { showErr(err, ex.code, null, v); }
    finally { btn.disabled = false; btn.textContent = 'Rank it'; }
  });
  // Counts finished wraps and fights for the dev page. Nothing about the wallet is sent.
  function ping(t) {
    try { var u = API + '/api/event?t=' + t; if (navigator.sendBeacon) navigator.sendBeacon(u, ''); else fetch(u, { method: 'POST', keepalive: true }).catch(function () {}); } catch (_) {}
  }

  /* ---------- pages: your year, battle and leaderboard, switched from the top bar ---------- */
  function route() {
    var view = location.hash === '#battle' ? 'battle' : location.hash === '#top' ? 'top' : 'year';
    $('#view-year').hidden = view !== 'year';
    $('#view-battle').hidden = view !== 'battle';
    $('#view-top').hidden = view !== 'top';
    document.body.dataset.view = view;
    $$('.tabs-top [data-view]').forEach(function (a) {
      if (a.dataset.view === view) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    document.title = view === 'battle' ? 'Battle a friend | ' + C.brand : view === 'top' ? 'Leaderboard | ' + C.brand : C.brand + ' ' + C.year;
    if (view === 'top') loadBoard(LB.cat);
    if (view !== 'battle' && /[?&]a=/.test(location.search)) { try { history.replaceState(null, '', location.pathname + location.hash); } catch (_) {} }
    if (view === 'battle') { var ar = $('#view-battle'); ar.classList.remove('enter'); void ar.offsetWidth; ar.classList.add('enter'); }
    else { if (fx.finish) fx.finish(true); if (story.hidden) Sound.music(false); }   // leaving mid-fight ends it, quietly: the fight music stays on the battle page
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
      openStory(W); ping('wrap'); autoRank(W);
    } catch (e) {
      await hideLoader(false);
      if (e.code !== 'cancelled') { showErr(err, e.code, null, input); err.scrollIntoView({ block: 'center', behavior: reduceMotion ? 'auto' : 'smooth' }); }
    }
  }
  $('#wrap-form').addEventListener('submit', function (e) { e.preventDefault(); Sound.unlock(); run($('#user').value); });
  // From the last card: back to the box, empty, ready for the next wallet.
  function wrapAnother() {
    closeStory();
    var input = $('#user'); input.value = ''; $('#form-err').hidden = true;
    if (location.hash && location.hash !== '#year') location.hash = '#year';
    input.focus(); input.scrollIntoView({ block: 'center', behavior: reduceMotion ? 'auto' : 'smooth' });
  }

  $('#battle-form').addEventListener('submit', function (e) { e.preventDefault(); Sound.unlock(); fight($('#b1').value, $('#b2').value); });

  // The pack opens the year for whatever is typed in; with nothing typed it points at the box.
  $('#pack-btn').addEventListener('click', function () {
    var input = $('#user'), v = input.value.trim();
    if (v) { Sound.unlock(); run(v); return; }
    var field = input.closest('.field');
    field.classList.remove('nudge'); void field.offsetWidth; field.classList.add('nudge');
    input.focus();
  });

  // Brand, year and optional blocks from the config.
  $$('[data-brand]').forEach(function (el) { el.textContent = C.brand; });
  $$('[data-year]').forEach(function (el) { el.textContent = C.year; });
  // The coin, links and banner: from the settings at the top of index.html, then from the dev page
  // (/api/config), which wins when it has a value. Nothing shows until there is a real address.
  var coinCa = '';
  function applyCoin(ca, symbol) {
    if (!ca) return;
    coinCa = ca; $('#coin').hidden = false; $('#ca').textContent = ca;
    $('#coin-title').textContent = symbol ? '$' + symbol : 'The coin';
    $('#buy-link').href = 'https://pump.fun/coin/' + encodeURIComponent(ca);
  }
  $('#copy-ca').addEventListener('click', async function () {
    try { await navigator.clipboard.writeText(coinCa); this.textContent = 'Copied'; } catch (_) { this.textContent = 'Select and copy'; }
    var btn = this; setTimeout(function () { btn.textContent = 'Copy CA'; }, 1800);
  });
  function setLink(sel, url) { var a = $(sel); if (a && /^https:\/\//.test(url || '')) { a.href = url; a.hidden = false; } }
  function showBanner(text, link) {
    var b = $('#banner');
    b.innerHTML = link && /^https:\/\//.test(link) ? '<a href="' + esc(link) + '" target="_blank" rel="noopener">' + esc(text) + '</a>' : esc(text);
    b.hidden = false;
  }
  applyCoin(C.coin && C.coin.ca, C.coin && C.coin.symbol);
  setLink('#x-link', C.xUrl);
  var siteConfig = (async function () {
    var c;
    try { c = await api('/api/config'); } catch (_) { return null; }
    if (c.coin && c.coin.ca) applyCoin(c.coin.ca, c.coin.symbol);
    if (c.links) { setLink('#x-link', c.links.x); setLink('#tg-link', c.links.telegram); }
    if (c.paused) showBanner('Wrapping is paused for a little while. Saved wraps and shared fights still open.');
    else if (c.banner && c.banner.text) showBanner(c.banner.text, c.banner.link);
    document.body.classList.toggle('lb-on', !!c.leaderboard);
    $('#top-link').hidden = !c.leaderboard;
    if (!c.leaderboard && location.hash === '#top') location.hash = '#year';
    return c;
  })();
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

  window.PW = { openStory: openStory, openShare: openShare, showVersus: showVersus, drawCard: drawCard, drawFight: drawFight, scoreFight: scoreFight, fight: fight, go: go, plan: plan, said: said, Sound: Sound };
})();
