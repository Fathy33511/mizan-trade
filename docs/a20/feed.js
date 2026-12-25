/* AEGIS — multi-source market data.
   One exchange is not enough: Binance is blocked on several networks (Egyptian
   ISPs among them), so a single hard-coded host leaves the whole app frozen with
   no error. This module tries an ordered chain of public APIs and uses the first
   that answers. Every request has a hard timeout, so a blocked host fails in a
   few seconds instead of hanging the page. If the working source dies later, the
   next call walks further down the chain and the header tag changes with it.

   Chain: Binance -> Gate -> Bitget -> Bybit -> OKX -> CoinGecko.
   The last one returns prices but no candles, so it keeps the equity and the
   position marks moving while the scan reports that it has no bars. */
(function () {
  "use strict";

  var TIMEOUT = 8000;      // per request, ms. Big ticker lists on a slow link need room.
  var MEMO_MS = 45000;     // reuse a ticker list this long; the scan runs every 60s

  /* Bars are normalised to {t,o,h,l,c,v,tb}. tb is the taker-buy volume the
     scanner's flow vote uses. Binance reports it; elsewhere it is approximated
     from where the close sits inside the bar's range. */
  function bar(t, o, h, l, c, v, tb) {
    var H = +h, L = +l, C = +c, V = +v;
    var proxy = V * (H > L ? (C - L) / (H - L) : 0.5);
    var tbv = (tb !== undefined && tb !== null && isFinite(+tb)) ? +tb : proxy;
    return { t: t, o: +o, h: H, l: L, c: C, v: V, tb: tbv };
  }

  function req(url) {
    return new Promise(function (resolve, reject) {
      var done = false, ctl = null;
      try { if (typeof AbortController !== "undefined") ctl = new AbortController(); } catch (e) {}
      var to = setTimeout(function () {
        if (done) return;
        done = true;
        try { if (ctl) ctl.abort(); } catch (e) {}
        reject(new Error("timeout"));
      }, TIMEOUT);
      var opt = { cache: "no-store", mode: "cors" };
      if (ctl) opt.signal = ctl.signal;
      fetch(url, opt).then(function (r) {
        if (!r.ok) throw new Error("http " + r.status);
        return r.json();
      }).then(function (j) {
        if (done) return;
        done = true; clearTimeout(to); resolve(j);
      }).catch(function (e) {
        if (done) return;
        done = true; clearTimeout(to);
        reject(new Error((e && e.message) || "network"));
      });
    });
  }

  function base(sym) { return String(sym || "").replace(/USDT$/, ""); }
  function pick(o, keys) { return o && o[keys[0]] != null ? o[keys[0]] : null; }

  /* ---------- adapters ---------- */

  function binance() {
    var B = "https://data-api.binance.vision/api/v3";
    return {
      candles: true,
      tickers: function () {
        return req(B + "/ticker/24hr").then(function (a) {
          if (!a || !a.length) throw new Error("empty list");
          return a.map(function (t) {
            return { symbol: t.symbol, last: +t.lastPrice, chg24: +t.priceChangePercent, qv: +t.quoteVolume };
          });
        });
      },
      klines: function (sym, tf, limit) {
        return req(B + "/klines?symbol=" + sym + "&interval=" + tf + "&limit=" + limit).then(function (raw) {
          if (!raw || !raw.length) throw new Error("no bars");
          return raw.map(function (k) {
            return bar((+k[0] / 1000) | 0, k[1], k[2], k[3], k[4], k[5], k[9]);
          });
        });
      },
      prices: function (syms) {
        return req(B + "/ticker/price?symbols=" + encodeURIComponent(JSON.stringify(syms))).then(function (a) {
          var o = {};
          if (!a || !a.length) throw new Error("no prices");
          a.forEach(function (x) { o[x.symbol] = +x.price; });
          return o;
        });
      }
    };
  }

  function gate() {
    var B = "https://api.gateio.ws/api/v4/spot";
    var iv = { "15m": "15m", "1h": "1h", "4h": "4h" };
    var api = {
      candles: true,
      tickers: function () {
        return req(B + "/tickers").then(function (a) {
          if (!a || !a.length) throw new Error("empty list");
          return a.map(function (t) {
            return {
              symbol: String(t.currency_pair || "").replace("_USDT", "USDT"),
              last: +t.last,
              chg24: +t.change_percentage,
              qv: +t.quote_volume
            };
          }).filter(function (t) { return /USDT$/.test(t.symbol); });
        });
      },
      /* gate row: [unix_s, quote_vol, close, high, low, open, base_vol, closed] */
      klines: function (sym, tf, limit) {
        var pair = base(sym) + "_USDT";
        return req(B + "/candlesticks?currency_pair=" + pair + "&interval=" + (iv[tf] || "15m") + "&limit=" + Math.min(limit, 1000))
          .then(function (raw) {
            if (!raw || !raw.length) throw new Error("no bars");
            return raw.map(function (k) {
              return bar(+k[0], k[5], k[3], k[4], k[2], k[6]);
            });
          });
      }
    };
    return api;
  }

  function bitget() {
    var B = "https://api.bitget.com/api/v2/spot/market";
    var gr = { "15m": "15min", "1h": "1h", "4h": "4h" };
    var api = {
      candles: true,
      tickers: function () {
        return req(B + "/tickers").then(function (j) {
          var a = j && j.data;
          if (!a || !a.length) throw new Error("empty list");
          return a.map(function (t) {
            return {
              symbol: t.symbol,
              last: +t.lastPr,
              chg24: (+t.change24h || 0) * 100,
              qv: +(t.quoteVolume || t.usdtVolume || 0)
            };
          });
        });
      },
      /* bitget row: [ms, open, high, low, close, baseVol, quoteVol, usdtVol] */
      klines: function (sym, tf, limit) {
        return req(B + "/candles?symbol=" + sym + "&granularity=" + (gr[tf] || "15min") + "&limit=" + Math.min(limit, 200))
          .then(function (j) {
            var a = j && j.data;
            if (!a || !a.length) throw new Error("no bars");
            return a.map(function (k) {
              return bar((+k[0] / 1000) | 0, k[1], k[2], k[3], k[4], k[5]);
            });
          });
      }
    };
    return api;
  }

  function bybit() {
    var B = "https://api.bybit.com/v5/market";
    var iv = { "15m": "15", "1h": "60", "4h": "240" };
    var api = {
      candles: true,
      tickers: function () {
        return req(B + "/tickers?category=spot").then(function (j) {
          var a = j && j.result && j.result.list;
          if (!a || !a.length) throw new Error("empty list");
          return a.map(function (t) {
            return { symbol: t.symbol, last: +t.lastPrice, chg24: (+t.price24hPcnt || 0) * 100, qv: +t.turnover24h };
          });
        });
      },
      klines: function (sym, tf, limit) {
        return req(B + "/kline?category=spot&symbol=" + sym + "&interval=" + (iv[tf] || "15") + "&limit=" + Math.min(limit, 1000))
          .then(function (j) {
            var a = j && j.result && j.result.list;
            if (!a || !a.length) throw new Error("no bars");
            /* bybit returns newest first */
            return a.slice().reverse().map(function (k) {
              return bar((+k[0] / 1000) | 0, k[1], k[2], k[3], k[4], k[5]);
            });
          });
      }
    };
    return api;
  }

  function okx() {
    var B = "https://api.okx.com/api/v5/market";
    var bm = { "15m": "15m", "1h": "1H", "4h": "4H" };
    var api = {
      candles: true,
      tickers: function () {
        return req(B + "/tickers?instType=SPOT").then(function (j) {
          var a = j && j.data;
          if (!a || !a.length) throw new Error("empty list");
          return a.map(function (t) {
            var last = +t.last, open = +t.open24h;
            return {
              symbol: String(t.instId || "").replace("-USDT", "USDT"),
              last: last,
              chg24: open > 0 ? ((last - open) / open) * 100 : 0,
              qv: +t.volCcy24h
            };
          });
        });
      },
      klines: function (sym, tf, limit) {
        return req(B + "/candles?instId=" + base(sym) + "-USDT&bar=" + (bm[tf] || "15m") + "&limit=" + Math.min(limit, 300))
          .then(function (j) {
            var a = j && j.data;
            if (!a || !a.length) throw new Error("no bars");
            /* okx returns newest first */
            return a.slice().reverse().map(function (k) {
              return bar((+k[0] / 1000) | 0, k[1], k[2], k[3], k[4], k[5]);
            });
          });
      }
    };
    return api;
  }

  function coingecko() {
    var B = "https://api.coingecko.com/api/v3";
    var api = {
      candles: false,
      tickers: function () {
        return req(B + "/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=250&page=1").then(function (a) {
          if (!a || !a.length) throw new Error("empty list");
          return a.map(function (c) {
            return {
              symbol: String(c.symbol || "").toUpperCase() + "USDT",
              last: +c.current_price,
              chg24: +c.price_change_percentage_24h || 0,
              qv: +c.total_volume
            };
          });
        });
      },
      klines: function () { return Promise.reject(new Error("no candles")); }
    };
    return api;
  }

  var SOURCES = [
    { id: "binance", label: "BINANCE", make: binance },
    { id: "gate", label: "GATE", make: gate },
    { id: "bitget", label: "BITGET", make: bitget },
    { id: "bybit", label: "BYBIT", make: bybit },
    { id: "okx", label: "OKX", make: okx },
    { id: "coingecko", label: "COINGECKO", make: coingecko }
  ];
  SOURCES.forEach(function (s) { s.api = s.make(); });

  var active = null, errors = {}, listeners = [], memo = {};

  /* tickers are the expensive call; reuse one for MEMO_MS per source */
  function tickers(s) {
    var m = memo[s.id];
    if (m && Date.now() - m.at < MEMO_MS) return Promise.resolve(m.data);
    return s.api.tickers().then(function (data) {
      memo[s.id] = { at: Date.now(), data: data };
      return data;
    });
  }

  function prices(s, syms) {
    /* only binance has a true batch endpoint; the rest filter the memo list */
    if (s.api.prices) return s.api.prices(syms);
    return tickers(s).then(function (all) {
      var want = {}, out = {};
      syms.forEach(function (x) { want[x] = 1; });
      all.forEach(function (t) { if (want[t.symbol]) out[t.symbol] = t.last; });
      if (!Object.keys(out).length) throw new Error("no prices");
      return out;
    });
  }

  function notify(down) {
    listeners.forEach(function (cb) {
      try { cb(active ? active.label : "", down || null); } catch (e) {}
    });
  }

  function setActive(s) {
    if (active === s) return;
    active = s;
    notify(null);
  }

  function describeErrors() {
    return SOURCES.map(function (s) {
      return s.label + (errors[s.id] ? " \u2715 " + errors[s.id] : " \u2715");
    }).join(" \u00b7 ");
  }

  /* Walk the chain from the active source down, and use the first that answers.
     A failure on the active source moves us to the next, so a feed that dies
     mid-session switches over instead of freezing the page. */
  function withFeed(fn) {
    var start = 0;
    if (active) {
      var i0 = SOURCES.indexOf(active);
      if (i0 >= 0) start = i0;
    }
    var i = start, lastErr = null;
    function step() {
      if (i >= SOURCES.length) {
        setActive(null);
        notify(describeErrors());
        return Promise.reject(lastErr || new Error("no feed"));
      }
      var s = SOURCES[i++];
      return Promise.resolve().then(function () { return fn(s); }).then(function (v) {
        delete errors[s.id];
        setActive(s);
        return v;
      }, function (e) {
        errors[s.id] = (e && e.message) || "failed";
        memo[s.id] = null;
        lastErr = e || new Error("failed");
        return step();
      });
    }
    return step();
  }

  window.AEGIS_FEED = {
    klines: function (sym, tf, limit) {
      return withFeed(function (s) {
        if (!s.api.candles) throw new Error("no candles");
        return s.api.klines(sym, tf, limit || 200);
      });
    },
    tickers: function () {
      return withFeed(function (s) { return tickers(s); });
    },
    prices: function (syms) {
      if (!syms || !syms.length) return Promise.resolve({});
      return withFeed(function (s) { return prices(s, syms); });
    },
    name: function () { return active ? active.label : ""; },
    hasCandles: function () { return !!(active && active.api && active.api.candles); },
    onChange: function (cb) { listeners.push(cb); try { cb(active ? active.label : "", null); } catch (e) {} },
    reset: function () { active = null; errors = {}; memo = {}; },
    errors: function () { return errors; }
  };
})();
