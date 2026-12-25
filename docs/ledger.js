/* AEGIS — client-side paper ledger.
   The same desk the Python engine runs, executed in the browser against the bars
   already fetched by scan.js. It catches up on every bar since its last write, so
   opening the app after a gap replays exactly what the desk would have done.
   State lives in localStorage; the first run seeds from the engine's state.json. */
(function () {
  var KEY = "aegis_ledger_v2";
  var CFG = {
    risk_pct: 0.01, max_open: 3, max_daily_loss_pct: 0.03, quorum: 5,
    sl_vol_mult: 2.0, tp_rr_mult: 2.4, be_trigger_r: 1.0,
    trail_start_r: 1.5, trail_dist_r: 0.8, max_corr: 0.78,
    start_equity: 1000, min_atr_pct: 0.15, max_replay: 96
  };
  var L = null;

  function read() { try { return JSON.parse(localStorage.getItem(KEY)); } catch (e) { return null; } }
  function write() { try { localStorage.setItem(KEY, JSON.stringify(L)); } catch (e) {} }

  function seedFrom(st) {
    return {
      equity: st.equity != null ? st.equity : CFG.start_equity,
      start_equity: st.start_equity || CFG.start_equity,
      positions: (st.positions || []).map(function (p) { return JSON.parse(JSON.stringify(p)); }),
      closed: (st.closed || []).slice(-400),
      last_bar: st.last_bar || 0,
      day: st.day || "", day_start_equity: st.day_start_equity || CFG.start_equity,
      halted: !!st.halted,
      curve: (st.equity_curve || []).slice(-2000),
      seeded: true
    };
  }

  function pearson(a, b, n) {
    n = Math.min(n || 28, a.length - 1, b.length - 1);
    if (n < 10) return 0;
    var ra = [], rb = [], i;
    for (i = 0; i < n; i++) {
      ra.push((a[a.length - n + i] - a[a.length - n + i - 1]) / Math.max(a[a.length - n + i - 1], 1e-9));
      rb.push((b[b.length - n + i] - b[b.length - n + i - 1]) / Math.max(b[b.length - n + i - 1], 1e-9));
    }
    var ma = 0, mb = 0;
    for (i = 0; i < n; i++) { ma += ra[i]; mb += rb[i]; }
    ma /= n; mb /= n;
    var num = 0, da = 0, db = 0;
    for (i = 0; i < n; i++) {
      num += (ra[i] - ma) * (rb[i] - mb);
      da += (ra[i] - ma) * (ra[i] - ma);
      db += (rb[i] - mb) * (rb[i] - mb);
    }
    return (da > 0 && db > 0) ? num / Math.sqrt(da * db) : 0;
  }

  function manage(metrics, stamp) {
    for (var i = L.positions.length - 1; i >= 0; i--) {
      var p = L.positions[i], m = metrics[p.sym];
      if (!m) continue;
      var px = m.price;
      var move = p.dir === "long" ? (px - p.entry) : (p.entry - px);
      var r = p.risk > 0 ? move / p.risk : 0;
      p.mark = px; p.r = +r.toFixed(3); p.upnl = +(move * p.qty).toFixed(2);
      if (r >= CFG.be_trigger_r && !p.be) {
        p.be = true;
        p.sl = p.dir === "long" ? p.entry + p.risk * 0.08 : p.entry - p.risk * 0.08;
      }
      if (r >= CFG.trail_start_r) {
        var tr = p.dir === "long" ? px - p.risk * CFG.trail_dist_r : px + p.risk * CFG.trail_dist_r;
        if ((p.dir === "long" && tr > p.sl) || (p.dir === "short" && tr < p.sl)) p.sl = tr;
      }
      var hitSL = p.dir === "long" ? px <= p.sl : px >= p.sl;
      var hitTP = p.dir === "long" ? px >= p.tp : px <= p.tp;
      if (hitSL || hitTP) {
        var exit = hitSL ? p.sl : p.tp;
        var pnl = (p.dir === "long" ? (exit - p.entry) : (p.entry - exit)) * p.qty;
        L.equity = +(L.equity + pnl).toFixed(2);
        p.exit = exit; p.pnl = +pnl.toFixed(2); p.reason = hitSL ? "SL" : "TP"; p.closed_at = stamp;
        L.positions.splice(i, 1);
        L.closed.push(p);
        L.closed = L.closed.slice(-400);
      }
    }
  }

  function enter(metrics, stamp) {
    var dd = (L.day_start_equity - L.equity) / Math.max(L.day_start_equity, 1);
    if (dd >= CFG.max_daily_loss_pct) L.halted = true;
    if (L.halted || L.positions.length >= CFG.max_open) return;
    var open = {};
    L.positions.forEach(function (p) { open[p.sym] = 1; });
    var cands = Object.keys(metrics).filter(function (s) {
      return !open[s] && metrics[s].dir && metrics[s].agree >= CFG.quorum;
    }).sort(function (a, b) { return metrics[b].agree - metrics[a].agree; });

    for (var i = 0; i < cands.length && L.positions.length < CFG.max_open; i++) {
      var sym = cands[i], m = metrics[sym], d = m.dir;
      var corr = L.positions.some(function (q) {
        return q.dir === d && metrics[q.sym] && pearson(m.closes, metrics[q.sym].closes) > CFG.max_corr;
      });
      if (corr) continue;
      var risk = Math.max(m.price * m.vol * CFG.sl_vol_mult, m.atr * 1.35);
      if (!(risk > 0)) continue;
      var qty = (L.equity * CFG.risk_pct) / risk;
      var tp = d === "long" ? m.price + risk * CFG.tp_rr_mult : m.price - risk * CFG.tp_rr_mult;
      L.positions.push({
        sym: sym, dir: d, entry: m.price, qty: qty, risk: risk,
        sl: d === "long" ? m.price - risk : m.price + risk, tp: tp,
        alpha: 0, regime: m.regime, agree: m.agree, quorum: CFG.quorum,
        opened_at: stamp, be: false, mark: m.price, r: 0, upnl: 0
      });
    }
  }

  function step(rows) {
    var st = window.__aegisState && window.__aegisState();
    if (!st) return;
    if (!L) {
      L = read();
      if (!L || !L.seeded) L = seedFrom(st);
    }
    var cache = window.AEGIS_SCAN && window.AEGIS_SCAN.bars ? window.AEGIS_SCAN.bars() : {};
    var syms = Object.keys(cache);
    if (!syms.length) { publish(st); return; }

    var idx = {};
    syms.forEach(function (s) {
      var m = {};
      cache[s].forEach(function (b, i) { m[b.t] = i; });
      idx[s] = m;
    });
    var stampSet = {};
    syms.forEach(function (s) { cache[s].forEach(function (b) { stampSet[b.t] = 1; }); });
    var stamps = Object.keys(stampSet).map(Number).sort(function (a, b) { return a - b; });
    var todo = stamps.filter(function (t) { return t > L.last_bar; });
    if (todo.length > CFG.max_replay) todo = todo.slice(-CFG.max_replay);

    for (var k = 0; k < todo.length; k++) {
      var t = todo[k], metrics = {};
      for (var j = 0; j < syms.length; j++) {
        var s = syms[j], i = idx[s][t];
        if (i === undefined || i < 59) continue;
        var e = window.AEGIS_SCAN.evaluate(cache[s].slice(Math.max(0, i - 149), i + 1));
        if (e.atr_pct < CFG.min_atr_pct) continue;
        metrics[s] = e;
      }
      if (!Object.keys(metrics).length) continue;
      var stamp = new Date(t * 1000).toISOString();
      var day = stamp.slice(0, 10);
      if (L.day !== day) { L.day = day; L.day_start_equity = L.equity; L.halted = false; }
      manage(metrics, stamp);
      enter(metrics, stamp);
      L.last_bar = t;
      L.curve.push({ t: t, e: L.equity });
    }
    L.curve = L.curve.slice(-2000);
    write();
    publish(st);
  }

  function publish(st) {
    st.equity = L.equity;
    st.positions = L.positions;
    st.closed = L.closed;
    st.equity_curve = L.curve;
    st.last_bar = L.last_bar;
    st.ledger_local = true;
    if (window.AEGIS && window.AEGIS.refreshView) window.AEGIS.refreshView();
  }

  window.AEGIS_LEDGER = {
    step: step,
    state: function () { return L; },
    reset: function () { try { localStorage.removeItem(KEY); } catch (e) {} L = null; }
  };
})();
