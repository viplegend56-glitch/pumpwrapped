/* A made-up year for the "See a sample year" button. Every wallet, coin and number in
   here is invented; it runs through the same engine as a real wallet. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PWSample = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function rng(seed) {
    return function () {
      seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
      var t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  var A = ['Gumbo', 'Snorp', 'Blorb', 'Fizz', 'Noodl', 'Wobble', 'Crumb', 'Zonk', 'Plop', 'Yeet', 'Munch', 'Squish', 'Drip', 'Honk', 'Flump', 'Glimmer', 'Tater', 'Pickle', 'Waffle', 'Sprout'];
  var B = ['Cat', 'Frog', 'Dog', 'Goose', 'Wizard', 'Intern', 'Coin', 'Hat', 'Lord', 'Baby', 'Chef', 'Ghost', 'Moth', 'Uncle', 'Rock'];
  var B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

  return function build(year) {
    var rnd = rng(20261202);
    var start = Date.UTC(year, 0, 1) / 1000;
    var lastDay = 334;                                   // the sample year stops on 1 December
    var between = function (a, b) { return a + (b - a) * rnd(); };
    var n = 0;
    var sig = function () { return 'sample' + ('00000000' + (n++).toString(36)).slice(-8); };
    var mintOf = function () { var s = ''; for (var i = 0; i < 40; i++) s += B58[Math.floor(rnd() * 58)]; return s + 'pump'; };

    // Trading comes in bursts: pick the days this wallet was active.
    var weight = [0.25, 0.4, 0.6, 0.3, 0.15, 0.3, 0.5, 0.65, 0.35, 0.45, 0.6, 0.3];
    var activeDays = [], on = false;
    for (var d = 0; d <= lastDay; d++) {
      var m = new Date(Date.UTC(year, 0, 1 + d)).getUTCMonth();
      on = rnd() < (on ? Math.min(0.85, weight[m] + 0.35) : weight[m] * 0.5);
      if (on) activeDays.push(d);
    }
    var nightHour = function () { var h = [22, 23, 0, 1, 2, 3, 3, 4, 14, 15, 20, 21]; return h[Math.floor(rnd() * h.length)]; };

    var items = [], tokens = {};
    var push = function (t, sol, fee, k) { items.push({ s: sig(), t: Math.floor(t), l: sol - fee, f: fee, k: k }); };

    function coin(i, opt) {
      opt = opt || {};
      var mint = mintOf();
      var name = A[i % A.length] + ' ' + B[Math.floor(rnd() * B.length)];
      var symbol = (A[i % A.length] + (i >= A.length ? String(i % 9) : '')).toUpperCase().slice(0, 7);
      var day = opt.day != null ? opt.day : activeDays[Math.floor(rnd() * activeDays.length)];
      var t = start + day * 86400 + nightHour() * 3600 + rnd() * 3500;
      var size = opt.size || Math.max(0.05, Math.exp(between(-2.2, 1.1)));
      var roll = rnd();
      var kind = opt.kind || (roll < 0.24 ? 'rug' : roll < 0.7 ? 'loss' : roll < 0.935 ? 'win' : roll < 0.97 ? 'bigwin' : 'held');
      var mult = opt.mult || (kind === 'rug' ? between(0, 0.15) : kind === 'loss' ? between(0.3, 0.95) : kind === 'win' ? between(1.1, 2.3) : kind === 'bigwin' ? between(3, 7) : 0);
      var perSol = between(2e6, 2.5e7), qty = 0, cost = 0;
      var buys = opt.buys || (1 + (rnd() < 0.3 ? 1 : 0) + (rnd() < 0.08 ? 2 : 0));
      for (var b = 0; b < buys; b++) {
        var s = size / buys * between(0.7, 1.3), q = s * perSol * between(0.8, 1.2);
        push(t, -s, between(0.0005, 0.004), [[mint, q]]);
        qty += q; cost += s; t += between(4, 90);
      }
      var hold = opt.hold || (rnd() < 0.7 ? between(15, 1500) : rnd() < 0.8 ? between(3600, 86400) : between(86400, 86400 * 9));
      var sells = kind === 'held' || (kind === 'rug' && rnd() < 0.55) ? 0 : (opt.sells || (1 + (rnd() < 0.35 ? 1 : 0) + (rnd() < 0.1 ? 1 : 0)));
      var out = cost * mult, tSell = t + hold;
      for (var x = 0; x < sells; x++) {
        if (tSell > start + (lastDay + 1) * 86400) tSell = start + (lastDay + 1) * 86400 - 60 * (sells - x);
        push(tSell, out / sells, between(0.0005, 0.003), [[mint, -qty / sells]]);
        tSell += between(20, 900);
      }
      var meta = { name: name, symbol: symbol, image: null };
      meta.mcap = kind === 'rug' ? between(2800, 9000) : kind === 'held' ? between(4000, 60000) : rnd() < 0.72 ? between(3500, 14000) : Math.exp(between(Math.log(15000), Math.log(600000)));
      if (kind === 'rug' && rnd() < 0.25) meta = { missing: true };
      if (opt.meta) for (var key in opt.meta) meta[key] = opt.meta[key];
      tokens[mint] = meta;
      return mint;
    }

    for (var i = 0; i < 236; i++) coin(i);
    // A few set pieces so every slide has something to show.
    coin(301, { kind: 'bigwin', size: 2.1, mult: 9.4, buys: 2, sells: 3, hold: 5400, day: 212, meta: { name: 'Glimmer Goose', symbol: 'GOOSE', mcap: 2.4e6 } });
    coin(302, { kind: 'loss', size: 6.5, mult: 0.12, buys: 3, sells: 1, hold: 86400 * 2.2, day: 78, meta: { name: 'Uncle Tater', symbol: 'TATER', mcap: 4100 } });
    // Coins that kept running after the sample wallet sold: price at each sale and the later top.
    var ran = function (mint, times) {
      tokens[mint].peaks = items.filter(function (it) { return it.k[0] && it.k[0][0] === mint && it.k[0][1] < 0; })
        .map(function (it) { var price = (it.l + it.f) * 160 / -it.k[0][1]; return [it.t, price, price * times]; });
    };
    ran(coin(303, { kind: 'win', size: 1.4, mult: 1.9, buys: 1, sells: 1, hold: 190, day: 301, meta: { name: 'Pickle Wizard', symbol: 'PICKLE', mcap: 1.1e6 } }), 118);
    ran(coin(305, { kind: 'win', size: 0.9, mult: 1.4, buys: 1, sells: 2, hold: 420, day: 150, meta: { name: 'Fizz Ghost', symbol: 'FIZZ', mcap: 2.2e6 } }), 31);
    ran(coin(306, { kind: 'loss', size: 0.6, mult: 0.7, buys: 1, sells: 1, hold: 95, day: 96, meta: { name: 'Crumb Lord', symbol: 'CRUMB', mcap: 1.3e6 } }), 44);
    var apedMint = null;
    for (var a = 0; a < 9; a++) {                         // one coin traded over and over
      var before = items.length;
      var mintA = coin(304, { kind: a % 3 ? 'loss' : 'win', size: between(0.3, 0.9), buys: 1, sells: 1, hold: between(40, 400), day: 240 + a });
      if (!apedMint) { apedMint = mintA; tokens[mintA] = { name: 'Honk Intern', symbol: 'HONK', image: null, mcap: 61000 }; }
      else { for (var z = before; z < items.length; z++) items[z].k[0][0] = apedMint; delete tokens[mintA]; }
    }
    // Plain transfers and a handful of failed transactions.
    for (var f = 0; f < 70; f++) {
      var day = activeDays[Math.floor(rnd() * activeDays.length)];
      var rec = { s: sig(), t: Math.floor(start + day * 86400 + rnd() * 86400), l: -0.000005, f: 0.000005, k: [] };
      if (f % 9 === 0) { rec.e = 1; rec.l = -0.0021; rec.f = 0.0021; } else if (f % 4 === 0) rec.l = between(-3, 3);
      items.push(rec);
    }

    var wallet = 'Samp1eWa11etPumpWrappedDemoXXXXXXXXXXXXXXXXX';
    var ts = function (day) { return (start + day * 86400) * 1000; };
    var profile = {
      wallet: wallet, found: true, username: 'sample_degen', avatar: null, followers: 412, following: 96, sample: true,
      created: [
        { mint: mintOf(), name: 'Waffle Lord', symbol: 'WAFFLE', image: null, created: ts(41), complete: false, mcap: 3900, ath: 21000 },
        { mint: mintOf(), name: 'Sprout Baby', symbol: 'SPROUT', image: null, created: ts(133), complete: true, mcap: 88000, ath: 412000 },
        { mint: mintOf(), name: 'Moth Chef', symbol: 'MOTH', image: null, created: ts(207), complete: false, mcap: 4400, ath: 9800 },
        { mint: mintOf(), name: 'Zonk Hat', symbol: 'ZONK', image: null, created: ts(290), complete: false, mcap: 5200, ath: 31000 }
      ],
      portfolio: { usd: 1840, sol: 6.2 },
      links: null
    };
    return { items: items, tokens: tokens, profile: profile, solUsd: 160, now: start + (lastDay + 1) * 86400 };
  };
});
