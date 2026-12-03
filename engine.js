/* Pump Wrapped engine: turns compact transaction records into a year of stats.
   Runs in the browser and in Node (tests). No dependencies.

   Record shape (from /api/txs):
     { s: signature, t: unix seconds, l: net SOL change incl. fee, f: fee in SOL,
       k: [[mint, change], ...], x: 1 if a stablecoin moved, u: dollars moved (with x),
       e: 1 if it failed }      */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PWEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var DEAD_MCAP = 15000;   // USD. Below this a coin counts as dead.
  var RUG_LOSS = 0.8;      // lost at least 80% of what went in
  var BUY_MIN = 0.003;     // SOL. Smaller "buys" are airdrop claims and rent, not trades.
  var STALE_DAYS = 30;     // no market data + untouched this long = dead
  var SWAP_SOL = 0.01;     // SOL. Less than this moving alongside a coin-for-coin swap is fees and rent.

  var PERSONAS = {
    sniper:    { name: 'The Sniper',     line: 'In early, out fast, and right more often than not.' },
    paper:     { name: 'Paper Hands',    line: 'Sold the bottom, watched the top. Repeatedly.' },
    bagholder: { name: 'The Bagholder',  line: 'Never sells. Not even when it is very clearly over.' },
    dev:       { name: 'Serial Dev',     line: 'Why buy a coin when you can launch six before lunch.' },
    grinder:   { name: 'The Grinder',    line: 'Clocked more hours in the trenches than at any job.' },
    tourist:   { name: 'The Tourist',    line: 'Popped in, bought a few, went back outside.' }
  };

  function newPos(mint) {
    return { mint: mint, buys: 0, sells: 0, spent: 0, got: 0, qty: 0, basis: 0, free: 0, bought: 0, sold: 0,
      realized: 0, matchedCost: 0, unmatched: 0, first: 0, lastSell: 0, last: 0, log: [] };
  }

  function daysIn(year) { return (Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / 86400000; }

  // Local calendar position of a timestamp within `year`.
  function when(t, year, nDays) {
    var d = new Date(t * 1000);
    var idx = Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(year, 0, 1)) / 86400000);
    var month = d.getMonth();
    if (idx < 0) { idx = 0; month = 0; }
    if (idx > nDays - 1) { idx = nDays - 1; month = 11; }
    return { day: idx, month: month, hour: d.getHours() };
  }

  // Pass 1: walk every transaction in order and build a position per coin.
  function aggregate(items, opts) {
    opts = opts || {};
    var year = opts.year || new Date().getFullYear();
    var start = Date.UTC(year, 0, 1) / 1000, end = Date.UTC(year + 1, 0, 1) / 1000;
    var nDays = daysIn(year);
    var seen = Object.create(null), list = [];
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (!it || !it.s || seen[it.s] || !(it.t >= start && it.t < end)) continue;
      seen[it.s] = 1; list.push(it);
    }
    list.sort(function (a, b) { return a.t - b.t; });

    var pos = new Map();
    var calendar = new Array(nDays).fill(0), dayPnl = new Array(nDays).fill(0);
    var months = [], hours = new Array(24).fill(0);
    for (var m = 0; m < 12; m++) months.push({ trades: 0, realized: 0, spent: 0 });
    var T = { tx: list.length, fees: 0, failed: 0, buys: 0, sells: 0, spent: 0, got: 0, skipped: 0, stable: 0, swaps: 0 };
    var getPos = function (mint) { var q = pos.get(mint); if (!q) { q = newPos(mint); pos.set(mint, q); } return q; };
    // Take `n` tokens out of a position. Tokens are all alike, so they leave the bag in proportion:
    // part paid for (with its share of the cost), part free (airdropped, or from before the year).
    // Anything beyond what we saw in the wallet came from somewhere we couldn't see: unpaid.
    // -> { paid: tokens that were paid for, cost: their cost in SOL }
    var takeOut = function (p, n) {
      var held = p.qty + p.free, inBag = Math.min(n, held);
      var paid = held > 0 ? Math.min(p.qty, inBag * (p.qty / held)) : 0, cost = 0;
      if (paid > 0) { cost = p.basis * (paid / p.qty); p.basis -= cost; p.qty -= paid; }
      p.free = Math.max(0, p.free - (inBag - paid));
      if (p.qty < p.bought * 1e-6) { p.qty = 0; p.basis = 0; }
      return { paid: paid, cost: cost };
    };
    // opts.solDay: dollars per SOL for each day of the year (UTC). With it, a coin bought or sold
    // for a dollar stablecoin counts as a trade, the dollars turned into SOL at that day's price
    // (or the nearest earlier day that has one).
    var solDay = Array.isArray(opts.solDay) ? opts.solDay : null;
    var priceOn = function (t) {
      if (!solDay) return null;
      for (var i = Math.floor((t - start) / 86400), n = 0; i >= 0 && n < 7; i--, n++) if (solDay[i] > 0) return solDay[i];
      return null;
    };

    for (var j = 0; j < list.length; j++) {
      var r = list[j], fee = r.f || 0, sol = r.l || 0;
      T.fees += fee;
      if (r.e) { T.failed++; continue; }
      var coins = (r.k || []).filter(function (c) { return Math.abs(c[1]) > 1e-9; });
      if (coins.length > 1) {
        // A speck of a second coin (some launchpads and routers leave one behind) isn't part of the trade.
        var big = 0;
        coins.forEach(function (c) { big = Math.max(big, Math.abs(c[1])); });
        coins = coins.filter(function (c) { return !(Math.abs(c[1]) < 0.001 && Math.abs(c[1]) < big * 1e-6); });
      }
      if (!coins.length) continue;
      if (coins.length === 2 && !r.x && Math.abs(sol + fee) < SWAP_SOL && coins[0][1] * coins[1][1] < 0) {
        // One coin out, another in, no SOL to speak of: the coin moved to a new address (a 1:1
        // migration) or was swapped for the other. Its cost goes with it, so the old coin doesn't
        // look held (and get written off when it dies) and the new one isn't counted as free.
        var a = coins[0][1] < 0 ? coins[0] : coins[1], b = a === coins[0] ? coins[1] : coins[0];
        var pa = getPos(a[0]), pb = getPos(b[0]), moved = takeOut(pa, -a[1]);
        var paidIn = b[1] * (moved.paid / -a[1]);
        pb.qty += paidIn; pb.basis += moved.cost; pb.bought += paidIn; pb.free += b[1] - paidIn;
        if (paidIn > 0 && !pb.first) pb.first = pa.first || r.t;
        pa.last = r.t; pb.last = r.t; T.swaps++;
        continue;
      }
      if (coins.length !== 1) { T.skipped++; continue; }          // only money <-> one coin counts as a trade
      if (r.x) {                                                  // dollars moved: worth this much SOL that day
        var px = typeof r.u === 'number' ? priceOn(r.t) : null;
        if (!px) { T.skipped++; continue; }
        sol += r.u / px; T.stable++;
      }
      var mint = coins[0][0], d = coins[0][1];
      var p = getPos(mint);
      var w = when(r.t, year, nDays);

      if (d > 0 && -sol - fee > BUY_MIN) {                         // buy
        var cost = -sol;
        p.buys++; p.spent += cost; p.qty += d; p.basis += cost; p.bought += d;
        if (!p.first) p.first = r.t;
        p.last = r.t;
        T.buys++; T.spent += cost;
        calendar[w.day]++; hours[w.hour]++; months[w.month].trades++; months[w.month].spent += cost;
      } else if (d < 0 && sol + fee > 0) {                         // sell
        var q = -d, took = takeOut(p, q), share = q > 0 ? took.paid / q : 0, delta = 0;
        if (took.paid > 0) {
          delta = sol * share - took.cost;
          p.matchedCost += took.cost; p.realized += delta;
        }
        p.unmatched += sol * (1 - share);                          // the part of the sale that wasn't paid for here
        p.sells++; p.got += sol; p.sold += q; p.lastSell = r.t; p.last = r.t;
        p.log.push([r.t, q, sol]);
        T.sells++; T.got += sol;
        calendar[w.day]++; hours[w.hour]++; months[w.month].trades++;
        months[w.month].realized += delta; dayPnl[w.day] += delta;
      } else if (d < 0) {                                          // moved out: neither win nor loss
        takeOut(p, -d);
      } else {                                                     // received for free
        p.free += d;
      }
    }
    return { year: year, nDays: nDays, positions: Array.from(pos.values()), totals: T,
      calendar: calendar, dayPnl: dayPnl, months: months, hours: hours };
  }

  // Which coins to price: biggest positions first.
  function metaWanted(agg, limit) {
    var byCost = agg.positions.slice().sort(function (a, b) { return b.spent - a.spent; });
    return { mints: byCost.slice(0, limit || 600).map(function (p) { return p.mint; }) };
  }

  // Which sold pump.fun coins are worth a price-history lookup, with their sell times.
  // The later top is at least today's price, so rank by what the sold share is worth
  // now, then by size.
  function fumbleWanted(agg, tokens, limit) {
    tokens = tokens || {}; limit = limit || 24;
    var sold = agg.positions.filter(function (p) { return p.sells && /pump$/.test(p.mint); });
    var worthNow = function (p) { var m = tokens[p.mint]; return m && m.mcap ? m.mcap * Math.min(1, p.sold / 1e9) : 0; };
    var out = [], seen = {}, add = function (p) {
      if (seen[p.mint] || out.length >= limit) return;
      seen[p.mint] = 1; out.push({ m: p.mint, s: p.log.slice(0, 40).map(function (x) { return x[0]; }) });
    };
    sold.slice().sort(function (a, b) { return worthNow(b) - worthNow(a); }).slice(0, Math.ceil(limit * 0.6)).forEach(add);
    sold.slice().sort(function (a, b) { return b.sold - a.sold; }).forEach(add);
    return out;
  }

  function median(a) {
    if (!a.length) return null;
    var s = a.slice().sort(function (x, y) { return x - y; }), h = s.length >> 1;
    return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2;
  }

  function ref(p) {
    if (!p) return null;
    var m = p.meta || {};
    return { mint: p.mint, name: m.name || null, symbol: m.symbol || null, image: m.image || null,
      pnl: p.pnl, cost: p.cost, got: p.got, trades: p.buys + p.sells, buys: p.buys, sells: p.sells,
      mult: p.cost > 0 ? (p.cost + p.pnl) / p.cost : null, hold: p.hold || null, dead: !!p.dead, vol: p.spent + p.got,
      mcap: m.mcap == null ? null : m.mcap, first: p.first, last: p.last };
  }

  function dateOf(year, dayIdx) { return new Date(Date.UTC(year, 0, 1) + dayIdx * 86400000).toISOString().slice(0, 10); }

  function pickPersona(s) {
    var speed = s.medianHold == null ? 0.4 : s.medianHold < 600 ? 1 : s.medianHold < 3600 ? 0.7 : 0.4;
    var score = {
      tourist: s.trades < 30 ? 100 : 0,
      dev: s.launched >= 5 ? Math.min(95, 45 + s.launched * 5) : 0,
      grinder: Math.min(90, s.trades / 50),
      bagholder: s.closed >= 5 ? 100 * s.heldToZero / s.closed : 0,
      sniper: s.closed >= 3 ? 100 * s.winRate * speed : 0,
      paper: s.closed >= 3 ? 100 * (1 - s.winRate) * speed : 0
    };
    var best = 'tourist', top = -1;
    Object.keys(score).forEach(function (k) { if (score[k] > top) { top = score[k]; best = k; } });
    return { id: best, name: PERSONAS[best].name, line: PERSONAS[best].line };
  }

  // Pass 2: add market data, decide what is dead, and produce the wrap.
  //   tokens: { [mint]: { name, symbol, image, mcap, peaks } | { missing: true } }
  //   extra:  { profile, solUsd, now, capped }
  function finalize(agg, tokens, extra) {
    tokens = tokens || {}; extra = extra || {};
    var now = extra.now || Date.now() / 1000, solUsd = extra.solUsd || null, year = agg.year;
    var months = agg.months.map(function (m) { return { trades: m.trades, realized: m.realized, spent: m.spent }; });
    var dayPnl = agg.dayPnl.slice();
    var closed = [], all = [], holds = [], total = 0, openLive = 0, heldToZero = 0, known = 0;

    agg.positions.forEach(function (p) {
      var m = tokens[p.mint];
      p.meta = m && !m.missing ? m : null;
      if (m) known++;
      var open = p.basis > 0 && p.qty > p.bought * 0.01;
      p.dead = m ? (m.missing ? true : (m.mcap != null && m.mcap < DEAD_MCAP)) : (now - p.last) > STALE_DAYS * 86400;
      p.pnl = p.realized; p.cost = p.matchedCost; p.wroteOff = 0;
      if (open && p.dead) {                       // still holding a dead coin: the rest is a loss
        p.wroteOff = p.basis; p.pnl -= p.basis; p.cost += p.basis;
        var w = when(p.last, year, agg.nDays);
        months[w.month].realized -= p.basis; dayPnl[w.day] -= p.basis;
        heldToZero++;
      }
      p.isClosed = p.cost > 0 && (!open || p.dead);
      if (open && !p.dead) openLive++;
      if (!open && p.first && p.lastSell > p.first) { p.hold = p.lastSell - p.first; holds.push(p.hold); }
      total += p.pnl;
      if (p.cost > 0) all.push(p);
      if (p.isClosed) closed.push(p);
    });

    var wins = closed.filter(function (p) { return p.pnl > 0; }).length;
    var sorted = all.slice().sort(function (a, b) { return b.pnl - a.pnl; });
    var best = sorted.length && sorted[0].pnl > 0 ? sorted[0] : null;
    var worst = sorted.length && sorted[sorted.length - 1].pnl < 0 ? sorted[sorted.length - 1] : null;
    var aped = agg.positions.slice().sort(function (a, b) { return (b.buys + b.sells) - (a.buys + a.sells) || b.spent - a.spent; })[0] || null;
    if (aped && aped.buys + aped.sells < 2) aped = null;

    var rugs = closed.filter(function (p) { return p.dead && p.cost >= 0.01 && p.pnl <= -RUG_LOSS * p.cost; });
    var rugSol = rugs.reduce(function (s, p) { return s - p.pnl; }, 0);

    // Left on the table: for each sell, coins sold x (highest later price - price at the sale).
    // meta.peaks is [[sellSec, priceAtSale, peakAfter], ...] in USD per coin.
    var fumble = null, fumbleTotal = 0, fumbleCoins = 0;
    agg.positions.forEach(function (p) {
      var m = p.meta; if (!m || !Array.isArray(m.peaks) || !p.log.length) return;
      var byTime = {}; m.peaks.forEach(function (r) { byTime[r[0]] = r; });
      var usd = 0, soldUsd = 0, pumpCoin = /pump$/.test(p.mint), big = null;
      p.log.forEach(function (s) {
        var r = byTime[s[0]]; if (!r || !(r[1] > 0) || !(r[2] > r[1])) return;
        if (pumpCoin && s[1] > 1e8) return;       // a tenth of the supply in one sale: a pool move or a bad amount, not a trade
        var left = s[1] * (r[2] - r[1]);
        usd += left; soldUsd += s[1] * r[1];
        if (!big || left > big.left) big = { t: s[0], at: r[1], top: r[2], left: left };
      });
      if (!(usd > 0)) return;
      fumbleTotal += usd; fumbleCoins++;
      if (!fumble || usd > fumble.usd) {
        // Market cap = price x supply: a pump.fun coin has a billion; otherwise today's cap over today's price.
        var supply = pumpCoin ? 1e9 : (m.mcap > 0 && m.price > 0 ? m.mcap / m.price : null);
        fumble = { coin: ref(p), usd: usd, soldUsd: soldUsd,
          sale: { t: big.t, at: big.at, top: big.top, atMcap: supply ? big.at * supply : null, topMcap: supply ? big.top * supply : null } };
      }
    });
    if (fumble) { fumble.total = fumbleTotal; fumble.coins = fumbleCoins; }

    // Profit as it built up over the year, week by week, up to now.
    var daysSoFar = Math.max(1, Math.min(agg.nDays, when(now, year, agg.nDays).day + 1));      // today, in the same local days as the trades
    var weeks = [], cum = 0;
    for (var d = 0; d < daysSoFar; d++) {
      cum += dayPnl[d] || 0;
      if (d % 7 === 6 || d === daysSoFar - 1) weeks.push(Math.round(cum * 1000) / 1000);
    }
    var peakW = 0, lowW = 0;
    weeks.forEach(function (v, i) { if (v > weeks[peakW]) peakW = i; if (v < weeks[lowW]) lowW = i; });
    var monthVals = months.map(function (m) { return m.realized; }), bm = -1, wm = -1;
    monthVals.forEach(function (v, i) { if (v > 0 && (bm < 0 || v > monthVals[bm])) bm = i; if (v < 0 && (wm < 0 || v < monthVals[wm])) wm = i; });

    // Calendar facts.
    var active = 0, streak = 0, run = 0, busiest = -1, bestDay = -1, worstDay = -1;
    agg.calendar.forEach(function (n, i) {
      if (n > 0) { active++; run++; if (run > streak) streak = run; } else run = 0;
      if (n > 0 && (busiest < 0 || n > agg.calendar[busiest])) busiest = i;
      if (dayPnl[i] > 0 && (bestDay < 0 || dayPnl[i] > dayPnl[bestDay])) bestDay = i;
      if (dayPnl[i] < 0 && (worstDay < 0 || dayPnl[i] < dayPnl[worstDay])) worstDay = i;
    });
    var peakHour = -1; agg.hours.forEach(function (n, h) { if (n > 0 && (peakHour < 0 || n > agg.hours[peakHour])) peakHour = h; });

    // Coins this wallet launched during the year.
    var profile = extra.profile || {}, dev = null;
    if (Array.isArray(profile.created)) {
      var s0 = Date.UTC(year, 0, 1), s1 = Date.UTC(year + 1, 0, 1);
      var mine = profile.created.filter(function (c) {
        var ts = c.created > 1e12 ? c.created : c.created * 1000;
        return ts >= s0 && ts < s1;
      });
      var top = mine.slice().sort(function (a, b) { return (b.ath || b.mcap || 0) - (a.ath || a.mcap || 0); })[0] || null;
      dev = { count: mine.length, lifetime: profile.created.length,
        graduated: mine.filter(function (c) { return c.complete; }).length,
        best: top ? { mint: top.mint, name: top.name, symbol: top.symbol, image: top.image, peak: top.ath || top.mcap || null } : null,
        feesSol: null };
    }

    var T = agg.totals, trades = T.buys + T.sells, medianHold = median(holds);
    var winRate = closed.length ? wins / closed.length : 0;
    var holdSorted = all.filter(function (p) { return p.hold && p.cost >= 0.01; }).sort(function (a, b) { return a.hold - b.hold; });

    return {
      v: 1, year: year, wallet: profile.wallet || extra.wallet || null,
      profile: { username: profile.username || null, avatar: profile.avatar || null, followers: profile.followers == null ? null : profile.followers,
        portfolioUsd: profile.portfolio && profile.portfolio.usd != null ? profile.portfolio.usd : null,
        found: !!profile.found, links: profile.links || null },
      solUsd: solUsd,
      totals: { tx: T.tx, trades: trades, buys: T.buys, sells: T.sells, coins: all.length, activeDays: active,
        volume: T.spent + T.got, spent: T.spent, got: T.got, fees: T.fees, failed: T.failed, skipped: T.skipped, stable: T.stable || 0, swaps: T.swaps || 0 },
      pnl: { sol: total, usd: solUsd ? total * solUsd : null,
        months: monthVals, monthTrades: months.map(function (m) { return m.trades; }),
        weeks: weeks, peak: weeks.length ? { week: peakW, sol: weeks[peakW] } : null, low: weeks.length ? { week: lowW, sol: weeks[lowW] } : null,
        bestMonth: bm < 0 ? null : { month: bm, sol: monthVals[bm] }, worstMonth: wm < 0 ? null : { month: wm, sol: monthVals[wm] },
        bestDay: bestDay < 0 ? null : { date: dateOf(year, bestDay), sol: dayPnl[bestDay] },
        worstDay: worstDay < 0 ? null : { date: dateOf(year, worstDay), sol: dayPnl[worstDay] },
        open: openLive },
      win: { rate: winRate, wins: wins, losses: closed.length - wins, closed: closed.length },
      best: ref(best), worst: ref(worst), aped: ref(aped),
      rugs: { count: rugs.length, sol: rugSol, worst: rugs.sort(function (a, b) { return a.pnl - b.pnl; }).slice(0, 3).map(ref) },
      fumble: fumble,
      hold: { median: medianHold, fastest: ref(holdSorted[0]), longest: ref(holdSorted[holdSorted.length - 1]),
        quick: holds.length ? holds.filter(function (h) { return h < 600; }).length / holds.length : null },
      time: { calendar: agg.calendar, busiest: busiest < 0 ? null : { date: dateOf(year, busiest), n: agg.calendar[busiest] },
        streak: streak, peakHour: peakHour < 0 ? null : peakHour, hours: agg.hours },
      dev: dev,
      top: { winners: sorted.filter(function (p) { return p.pnl > 0; }).slice(0, 5).map(ref),
        losers: sorted.filter(function (p) { return p.pnl < 0; }).slice(-5).reverse().map(ref),
        // the coins you lived in: most SOL through them
        volume: agg.positions.filter(function (p) { return p.buys + p.sells > 0; }).sort(function (a, b) { return (b.spent + b.got) - (a.spent + a.got); }).slice(0, 5).map(ref) },
      persona: pickPersona({ trades: trades, launched: dev ? dev.count : 0, closed: closed.length, heldToZero: heldToZero, winRate: winRate, medianHold: medianHold }),
      notes: { capped: !!extra.capped, coinsPriced: known, coinsTotal: agg.positions.length }
    };
  }

  return { aggregate: aggregate, metaWanted: metaWanted, fumbleWanted: fumbleWanted, finalize: finalize, PERSONAS: PERSONAS,
    DEAD_MCAP: DEAD_MCAP, RUG_LOSS: RUG_LOSS, BUY_MIN: BUY_MIN };
});
