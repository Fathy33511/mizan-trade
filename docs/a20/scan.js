/* AEGIS — client-side consensus scanner.
   Runs the same ten strategies as engine/aegis_engine.py, in the browser, so the
   scan is live even when the scheduled engine run is late. The engine stays the
   owner of positions and equity; this only refreshes the scan table. */
(function () {
  /* market data comes from feed.js, which tries several exchanges in order */
  var STABLE = ("USDC FDUSD TUSD BUSD DAI USDP XUSD RLUSD RWUSD USD1 USDE USDS PYUSD EUR EURI " +
    "AEUR GBP TRY BRL ARS BIDR IDRT UAH NGN RUB ZAR PLN RON JPY AUD USDQ USDF SUSD GUSD LUSD " +
    "FRAX MIM USDD USTC USDJ CUSD USDT").split(" ");
  var NARROW = window.innerWidth < 700;
  var MAXPAIRS = NARROW ? 24 : 40;
  var MINQV = 5e6, MINATR = 0.15, QUORUM = 5;

  function ema(p, n) { var k = 2 / (n + 1), e = p[0]; for (var i = 1; i < p.length; i++) e = p[i] * k + e * (1 - k); return e; }
  function sd(a) { var m = a.reduce(function (x, y) { return x + y; }, 0) / a.length;
    return Math.sqrt(a.reduce(function (s, x) { return s + (x - m) * (x - m); }, 0) / a.length); }
  function zscore(p, w) { var s = p.slice(-(w || 30)); var m = s.reduce(function (a, b) { return a + b; }, 0) / s.length;
    var d = sd(s) || m * 0.001; return (p[p.length - 1] - m) / Math.max(d, 1e-9); }
  function vol(p, w) { var s = p.slice(-(w || 24)); if (s.length < 3) return 0.0015;
    var r = []; for (var i = 1; i < s.length; i++) r.push((s[i] - s[i - 1]) / Math.max(s[i - 1], 1e-9));
    return sd(r) || 0.0015; }
  function kalman(p) { var est = p[0], err = 1, vel = 0, bv = Math.max(est * 0.002, 1e-8), q = bv * 0.08, r = bv * 0.4;
    for (var i = 1; i < p.length; i++) { var pe = err + q, k = pe / (pe + r), prev = est;
      est = prev + k * (p[i] - prev); vel = (est - prev) / Math.max(p[i], 1e-8); err = (1 - k) * pe; }
    return vel; }
  function hurst(p, w) { var s = p.slice(-(w || 50)); if (s.length < 20) return 0.5;
    var r = [], i; for (i = 1; i < s.length; i++) r.push(Math.log(s[i] / Math.max(s[i - 1], 1e-9)));
    var m = r.reduce(function (a, b) { return a + b; }, 0) / r.length, cum = 0, mx = -1e9, mn = 1e9, sq = 0;
    for (i = 0; i < r.length; i++) { var d = r[i] - m; cum += d; sq += d * d; mx = Math.max(mx, cum); mn = Math.min(mn, cum); }
    var sdd = Math.sqrt(sq / r.length) || 1e-9;
    return Math.max(0.22, Math.min(0.85, Math.log(Math.max((mx - mn) / sdd, 1.05)) / Math.log(r.length))); }
  function ker(p, w) { var s = p.slice(-((w || 16) + 1)); if (s.length < 2) return 0;
    var net = Math.abs(s[s.length - 1] - s[0]), path = 0;
    for (var i = 1; i < s.length; i++) path += Math.abs(s[i] - s[i - 1]);
    return (path > 0 ? net / path : 0) * (s[s.length - 1] >= s[0] ? 1 : -1); }
  function rsi(p, n) { n = n || 14; if (p.length < n + 1) return 50; var g = 0, l = 0;
    for (var i = p.length - n; i < p.length; i++) { var d = p[i] - p[i - 1]; if (d > 0) g += d; else l -= d; }
    if (l === 0) return 100; return 100 - 100 / (1 + (g / n) / (l / n)); }
  function boll(p, n) { var s = p.slice(-(n || 20)); var m = s.reduce(function (a, b) { return a + b; }, 0) / s.length;
    return { m: m, sd: sd(s) }; }
  function atr(bars, per) { per = per || 14; if (bars.length < per + 2) return 0;
    var out = []; for (var i = bars.length - per; i < bars.length; i++) {
      var h = bars[i].h, l = bars[i].l, pc = bars[i - 1].c;
      out.push(Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc))); }
    return out.reduce(function (a, b) { return a + b; }, 0) / out.length; }

  function votes(bars, closes, ctx) {
    var px = closes[closes.length - 1], v = {}, last = closes.slice(-60), long21 = closes.slice(-90);
    var e9 = ema(last, 9), e21 = ema(long21, 21);

    v.kalman = ctx.vel / Math.max(ctx.vol, 1e-6) > 0.35 ? 1 : (ctx.vel / Math.max(ctx.vol, 1e-6) < -0.35 ? -1 : 0);
    v.zrev = ctx.z <= -2 ? 1 : (ctx.z >= 2 ? -1 : 0);
    v.flow = ctx.flow > 22 ? 1 : (ctx.flow < -22 ? -1 : 0);
    v.eff = ctx.ker > 0.34 ? 1 : (ctx.ker < -0.34 ? -1 : 0);
    v.ema = ctx.hurst < 0.48 ? 0 : (e9 > e21 && px > e9 ? 1 : (e9 < e21 && px < e9 ? -1 : 0));
    var r = rsi(closes);
    v.rsi = r <= 28 ? 1 : (r >= 72 ? -1 : 0);
    var line = ema(closes, 12) - ema(closes, 26);
    var prev = ema(closes.slice(0, -3), 12) - ema(closes.slice(0, -3), 26);
    var slope = line - prev;
    v.macd = line > 0 && slope > 0 ? 1 : (line < 0 && slope < 0 ? -1 : 0);
    var b = boll(closes);
    v.boll = b.sd <= 0 ? 0 : (px > b.m + 2 * b.sd ? 1 : (px < b.m - 2 * b.sd ? -1 : 0));
    var w20 = bars.slice(-21, -1);
    if (w20.length >= 20) {
      var hi = Math.max.apply(null, w20.map(function (x) { return x.h; }));
      var lo = Math.min.apply(null, w20.map(function (x) { return x.l; }));
      v.donch = px >= hi ? 1 : (px <= lo ? -1 : 0);
    } else v.donch = 0;
    var wv = bars.slice(-96), tv = 0, pv = 0;
    for (var i = 0; i < wv.length; i++) { var tp = (wv[i].h + wv[i].l + wv[i].c) / 3; tv += wv[i].v; pv += tp * wv[i].v; }
    var vw = tv > 0 ? pv / tv : px, dd = vw > 0 ? (px - vw) / vw : 0;
    v.vwap = dd > 0.004 ? 1 : (dd < -0.004 ? -1 : 0);

    var L = 0, S = 0, k;
    for (k in v) { if (v[k] > 0) L++; else if (v[k] < 0) S++; }
    return { votes: v, agree: Math.max(L, S), dir: L > S ? "long" : (S > L ? "short" : null) };
  }

  function evaluate(bars) {
    var closes = bars.map(function (b) { return b.c; });
    var a = atr(bars);
    var rec = bars.slice(-8);
    var tv = rec.reduce(function (s, b) { return s + b.v; }, 0) || 1;
    var buyr = rec.reduce(function (s, b) { return s + b.tb; }, 0) / tv;
    var ctx = { vel: kalman(closes), vol: vol(closes), z: zscore(closes), ker: ker(closes),
      hurst: hurst(closes), flow: Math.max(-100, Math.min(100, (buyr - 0.5) * 420)) };
    var res = votes(bars, closes, ctx);
    var px = closes[closes.length - 1];
    return { price: px, alpha: 0, regime: ctx.hurst >= 0.54 ? "TREND" : (ctx.hurst <= 0.46 ? "MEANREV" : "NOISE"),
      atr_pct: px ? a / px * 100 : 0, agree: res.agree, dir: res.dir, votes: res.votes,
      hurst: ctx.hurst, z: ctx.z, buyr: buyr, atr: a, vol: ctx.vol,
      closes: closes };
  }

  var BAR_CACHE = {};
  window.AEGIS_SCAN = {
    bars: function () { return BAR_CACHE; },
    evaluate: evaluate,
    api: function () { return window.AEGIS_FEED ? window.AEGIS_FEED.name() : ""; },
    atr: atr
  };

  var LAST = {pairs: 0, bars: 0, fail: 0};

  function note(msg) {
    if (window.AEGIS && window.AEGIS.scanNote) window.AEGIS.scanNote(msg);
  }

  /* The pair list comes from the state the app already holds: the engine's own
     scan ranking. That keeps the minute loop to a couple of dozen candle calls
     instead of a multi-megabyte ticker download, and it works on any feed that
     can serve candles. Only a cold start with no state falls back to ranking
     the whole market by 24h volume. */
  function universe() {
    var st = window.__aegisState ? window.__aegisState() : null;
    var seed = (st && st.scan) ? st.scan.map(function (r) { return r.sym; }).filter(Boolean) : [];
    if (seed.length >= 6) return Promise.resolve(seed.slice(0, MAXPAIRS));
    return AEGIS_FEED.tickers().then(function (t) {
      return t.filter(function (x) {
        return /USDT$/.test(x.symbol) && STABLE.indexOf(x.symbol.slice(0, -4)) < 0 && x.qv >= MINQV;
      }).sort(function (a, b) { return b.qv - a.qv; }).slice(0, MAXPAIRS).map(function (x) { return x.symbol; });
    });
  }

  /* 24h change straight from the bars, so the row does not need a ticker call */
  function chg24(bars) {
    var last = bars[bars.length - 1], want = last.t - 86400, best = bars[0];
    for (var i = 0; i < bars.length; i++) {
      if (bars[i].t <= want) best = bars[i]; else break;
    }
    return best && best.c > 0 ? ((last.c - best.c) / best.c) * 100 : 0;
  }

  function run() {
    if (window.__scanBusy) return;
    if (!window.AEGIS_FEED) return;
    window.__scanBusy = true;
    universe().then(function (syms) {
      var list = syms || [];
      LAST.pairs = list.length; LAST.bars = 0; LAST.fail = 0;
      var out = [], i = 0;
      function next() {
        if (i >= list.length) return done();
        var sym = list[i++];
        AEGIS_FEED.klines(sym, "15m", 150).then(function (bars) {
          LAST.bars++;
          if (bars && bars.length > 60) {
            BAR_CACHE[sym] = bars;
            var e = evaluate(bars);
            if (e.atr_pct >= MINATR) {
              out.push({ sym: sym, price: e.price, alpha: Math.round(e.agree * 10 * (e.dir === "long" ? 1 : -1)),
                regime: e.regime, atr_pct: +e.atr_pct.toFixed(3), chg24: +chg24(bars).toFixed(2),
                qv: 0, agree: e.agree, dir: e.dir, votes: e.votes });
            }
          }
          setTimeout(next, 30);
        }).catch(function () { LAST.fail++; setTimeout(next, 30); });
      }
      function done() {
        window.__scanBusy = false;
        if (!out.length) {
          note("scan idle \u00b7 " + LAST.pairs + " pairs \u00b7 " + LAST.bars + " ok \u00b7 " + LAST.fail + " failed \u00b7 " + (AEGIS_FEED.name() || "no feed"));
          return;
        }
        note(null);
        if (!window.AEGIS || !window.AEGIS.applyScan) return;
        out.sort(function (a, b) { return (b.agree - a.agree) || (Math.abs(b.chg24) - Math.abs(a.chg24)); });
        window.AEGIS.applyScan(out);
        if (window.AEGIS_LEDGER) { try { window.AEGIS_LEDGER.step(out); } catch (e) {} }
      }
      next();
    }).catch(function (e) {
      window.__scanBusy = false;
      note("no feed" + (e && e.message ? " \u00b7 " + e.message : ""));
    });
  }

  window.AEGIS_SCAN_RUN = run;

  window.addEventListener("load", function () {
    setTimeout(run, 1200);
    setInterval(run, 60000);
  });
})();
