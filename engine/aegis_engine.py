#!/usr/bin/env python3
"""AEGIS engine - server-side market scanner and paper trader (stdlib only)."""
from __future__ import annotations
import json, math, os, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

BASE = Path(__file__).resolve().parent
STATE = BASE.parent / "docs" / "state.json"
API = os.environ.get("AEGIS_API", "https://data-api.binance.vision/api/v3")

CFG = {
    "timeframe": "15m", "history_bars": 240, "universe_size": 45,
    "min_quote_volume": 5_000_000.0, "min_atr_pct": 0.15,
    "start_equity": 1000.0, "risk_pct": 0.01, "max_open_positions": 3,
    "max_daily_loss_pct": 0.03, "alpha_threshold": 35.0, "exit_flip_threshold": 30.0,
    "sl_vol_mult": 2.0, "tp_rr_mult": 2.4, "be_trigger_r": 1.0,
    "trail_start_r": 1.5, "trail_dist_r": 0.8, "max_corr_threshold": 0.78,
    "weights": {"kalman": 0.28, "zscore": 0.22, "flow": 0.30, "efficiency": 0.20},
    # --- consensus engine -------------------------------------------------
    "signal_mode": "consensus",   # "consensus" or "alpha"
    "quorum": 5,                  # how many strategies must agree to fire
    "strategies": ["kalman", "zrev", "flow", "eff", "ema", "rsi", "macd", "boll", "donch", "vwap"],
}

CONFIG_FILE = BASE.parent / "docs" / "config.json"
try:
    _c = json.loads(CONFIG_FILE.read_text(encoding="utf-8"))
    for _k, _v in _c.items():
        if _k in CFG and isinstance(CFG[_k], dict) and isinstance(_v, dict):
            CFG[_k].update(_v)
        else:
            CFG[_k] = _v
except Exception:
    pass

STABLE_BASES = {
    "USDC","FDUSD","TUSD","BUSD","DAI","USDP","XUSD","RLUSD","RWUSD","USD1","USDE",
    "USDS","PYUSD","EUR","EURI","AEUR","GBP","TRY","BRL","ARS","BIDR","IDRT","UAH",
    "NGN","RUB","ZAR","PLN","RON","JPY","AUD","USDQ","USDF","SUSD","GUSD","LUSD",
    "FRAX","MIM","USDD","USTC","USDJ","CUSD","USDT",
}


def get(url, tries=4):
    last = None
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "aegis-engine/1"})
            with urllib.request.urlopen(req, timeout=25) as r:
                return json.loads(r.read().decode())
        except Exception as exc:
            last = exc
            if i < tries - 1:
                time.sleep(1.5 * (i + 1))
    raise last


def klines(sym, interval, limit):
    raw = get(API + "/klines?symbol=" + sym + "&interval=" + interval + "&limit=" + str(limit))
    return [{"t": int(k[0]) // 1000, "o": float(k[1]), "h": float(k[2]), "l": float(k[3]),
             "c": float(k[4]), "v": float(k[5]), "tb": float(k[9])} for k in raw]


def kalman_velocity(p):
    est, err, vel = p[0], 1.0, 0.0
    bv = max(est * 0.002, 1e-8)
    q, r = bv * 0.08, bv * 0.40
    for i in range(1, len(p)):
        pe = err + q; k = pe / (pe + r); prev = est
        est = prev + k * (p[i] - prev); vel = (est - prev) / max(p[i], 1e-8); err = (1 - k) * pe
    return est, vel


def zscore(p, w=30):
    s = p[-w:]; m = sum(s) / len(s)
    var = sum((x - m) ** 2 for x in s) / len(s)
    sd = math.sqrt(var) if var > 0 else m * 0.001
    return (p[-1] - m) / max(sd, 1e-9)


def hurst(p, w=50):
    s = p[-w:]
    if len(s) < 20: return 0.50
    r = [math.log(s[i] / max(s[i-1], 1e-9)) for i in range(1, len(s))]
    m = sum(r) / len(r); cum = 0.0; mx = -1e9; mn = 1e9; sq = 0.0
    for x in r:
        d = x - m; cum += d; sq += d*d; mx = max(mx, cum); mn = min(mn, cum)
    sd = math.sqrt(sq / len(r)) or 1e-9
    return max(0.22, min(0.85, math.log(max((mx-mn)/sd, 1.05)) / math.log(len(r))))


def ker(p, w=16):
    s = p[-(w+1):]
    if len(s) < 2: return 0.0
    net = abs(s[-1]-s[0]); path = sum(abs(s[i]-s[i-1]) for i in range(1, len(s)))
    return (net/path if path > 0 else 0.0) * (1.0 if s[-1] >= s[0] else -1.0)


def vol(p, w=24):
    s = p[-w:]
    if len(s) < 3: return 0.0015
    r = [(s[i]-s[i-1])/max(s[i-1],1e-9) for i in range(1, len(s))]
    m = sum(r)/len(r)
    return math.sqrt(sum((x-m)**2 for x in r)/len(r)) or 0.0015


def atr(bars, per=14):
    if len(bars) < per+2: return 0.0
    out = []
    for i in range(len(bars)-per, len(bars)):
        h, l, pc = bars[i]["h"], bars[i]["l"], bars[i-1]["c"]
        out.append(max(h-l, abs(h-pc), abs(l-pc)))
    return sum(out)/len(out)


def pearson(a, b, n=28):
    n = min(n, len(a)-1, len(b)-1)
    if n < 10: return 0.0
    ra = [(a[-n+i]-a[-n+i-1])/max(a[-n+i-1],1e-9) for i in range(n)]
    rb = [(b[-n+i]-b[-n+i-1])/max(b[-n+i-1],1e-9) for i in range(n)]
    ma, mb = sum(ra)/n, sum(rb)/n
    num = sum((ra[i]-ma)*(rb[i]-mb) for i in range(n))
    da = sum((ra[i]-ma)**2 for i in range(n))
    db = sum((rb[i]-mb)**2 for i in range(n))
    return num/math.sqrt(da*db) if da > 0 and db > 0 else 0.0


# ===================== strategy layer =====================
def _ema(p, n):
    k = 2.0 / (n + 1.0); e = p[0]
    for x in p[1:]:
        e = x * k + e * (1 - k)
    return e


def _rsi(p, n=14):
    if len(p) < n + 1: return 50.0
    g = l = 0.0
    for i in range(len(p) - n, len(p)):
        d = p[i] - p[i - 1]
        if d > 0: g += d
        else: l -= d
    if l == 0: return 100.0
    rs = (g / n) / (l / n)
    return 100.0 - 100.0 / (1.0 + rs)


def _macd(p):
    f = _ema(p, 12); sl = _ema(p, 26)
    line = f - sl
    prev = _ema(p[:-3], 12) - _ema(p[:-3], 26) if len(p) > 40 else line
    return line, line - prev


def _boll(p, n=20):
    s = p[-n:]; m = sum(s) / len(s)
    var = sum((x - m) ** 2 for x in s) / len(s)
    sd = math.sqrt(var) if var > 0 else 0.0
    return m, sd


def _donch(bars, n=20):
    if len(bars) < n + 1: return None, None
    w = bars[-n-1:-1]
    return max(b["h"] for b in w), min(b["l"] for b in w)


def _vwap(bars, n=96):
    w = bars[-n:]
    tv = sum(b["v"] for b in w)
    if tv <= 0: return w[-1]["c"]
    return sum(((b["h"] + b["l"] + b["c"]) / 3.0) * b["v"] for b in w) / tv


def vote(name, bars, closes, ctx):
    """Return +1 long, -1 short, 0 = abstain. Strategies abstain instead of
    voting against a regime they cannot read, so consensus stays reachable."""
    px = closes[-1]
    if name == "kalman":
        v = ctx["vel"] / max(ctx["vol"], 1e-6)
        return 1 if v > 0.35 else (-1 if v < -0.35 else 0)

    if name == "zrev":
        z = ctx["z"]
        return 1 if z <= -2.0 else (-1 if z >= 2.0 else 0)

    if name == "flow":
        f = ctx["flow"]
        return 1 if f > 22 else (-1 if f < -22 else 0)

    if name == "eff":
        k = ctx["ker"]
        return 1 if k > 0.34 else (-1 if k < -0.34 else 0)

    if name == "ema":
        e9, e21 = _ema(closes[-60:], 9), _ema(closes[-90:], 21)
        if ctx["hurst"] < 0.48: return 0
        if e9 > e21 and px > e9: return 1
        if e9 < e21 and px < e9: return -1
        return 0

    if name == "rsi":
        r = _rsi(closes)
        if r <= 28: return 1
        if r >= 72: return -1
        return 0

    if name == "macd":
        line, slope = _macd(closes)
        if line > 0 and slope > 0: return 1
        if line < 0 and slope < 0: return -1
        return 0

    if name == "boll":
        m, sd = _boll(closes)
        if sd <= 0: return 0
        if px > m + 2.0 * sd: return 1
        if px < m - 2.0 * sd: return -1
        return 0

    if name == "donch":
        hi, lo = _donch(bars)
        if hi is None: return 0
        if px >= hi: return 1
        if px <= lo: return -1
        return 0

    if name == "vwap":
        vw = _vwap(bars)
        if vw <= 0: return 0
        d = (px - vw) / vw
        if d > 0.004: return 1
        if d < -0.004: return -1
        return 0

    return 0


def consensus(bars, closes, ctx, names):
    votes = {}
    for n in names:
        try: votes[n] = vote(n, bars, closes, ctx)
        except Exception: votes[n] = 0
    longs = sum(1 for v in votes.values() if v > 0)
    shorts = sum(1 for v in votes.values() if v < 0)
    if longs > shorts: d, agree = "long", longs
    elif shorts > longs: d, agree = "short", shorts
    else: d, agree = None, 0
    return votes, agree, d


def evaluate(bars, w):
    closes = [b["c"] for b in bars]
    _, vel = kalman_velocity(closes)
    z = zscore(closes); h = hurst(closes); ke = ker(closes); v = vol(closes); a = atr(bars)
    rec = bars[-8:]
    tv = sum(b["v"] for b in rec) or 1.0
    buyr = sum(b["tb"] for b in rec) / tv
    flow = max(-100.0, min(100.0, (buyr - 0.5) * 420.0))
    sk = max(-100.0, min(100.0, (vel / max(v, 0.001)) * 160.0))
    sz = max(-100.0, min(100.0, -z * 40.0))
    se = max(-100.0, min(100.0, ke * 120.0))
    if h >= 0.54: regime, tb_, rb_ = "TREND", 1.25, 0.45
    elif h <= 0.46: regime, tb_, rb_ = "MEANREV", 0.55, 1.35
    else: regime, tb_, rb_ = "NOISE", 0.70, 0.65
    alpha = sk*w["kalman"]*tb_ + sz*w["zscore"]*rb_ + flow*w["flow"] + se*w["efficiency"]*tb_
    ctx = {"vel": vel, "vol": v, "z": z, "flow": flow, "ker": ke, "hurst": h}
    votes, agree, cdir = consensus(bars, closes, ctx, CFG["strategies"])
    return {"price": closes[-1], "closes": closes, "alpha": max(-99.0, min(99.0, alpha)),
            "regime": regime, "hurst": h, "z": z, "ker": ke, "buyr": buyr,
            "atr": a, "atr_pct": (a/closes[-1]*100.0) if closes[-1] else 0.0,
            "vol": v, "votes": votes, "agree": agree, "dir": cdir,
            "parts": {"kalman": sk, "zscore": sz, "flow": flow, "efficiency": se}}


def universe():
    info = get(API + "/exchangeInfo")
    syms = [s["symbol"] for s in info["symbols"]
            if s["status"] == "TRADING" and s["quoteAsset"] == "USDT"
            and s.get("isSpotTradingAllowed") and s["symbol"][:-4] not in STABLE_BASES]
    tick = {t["symbol"]: t for t in get(API + "/ticker/24hr")}
    ranked = []
    for s in syms:
        t = tick.get(s)
        if not t: continue
        try: qv = float(t["quoteVolume"])
        except Exception: continue
        if qv >= CFG["min_quote_volume"]:
            ranked.append((s, qv, float(t.get("priceChangePercent") or 0)))
    ranked.sort(key=lambda x: -x[1])
    keep = ranked[:CFG["universe_size"]]
    return [x[0] for x in keep], {x[0]: {"qv": x[1], "chg": x[2]} for x in keep}, len(ranked)


def blank_state():
    return {"version": 1, "created": datetime.now(timezone.utc).isoformat(),
            "equity": CFG["start_equity"], "start_equity": CFG["start_equity"],
            "positions": [], "closed": [],
            "equity_curve": [{"t": int(time.time()), "e": CFG["start_equity"]}],
            "last_bar": 0, "day": "", "day_start_equity": CFG["start_equity"],
            "halted": False, "runs": 0, "scan": []}


def load_state():
    if STATE.exists():
        try:
            st = json.loads(STATE.read_text(encoding="utf-8"))
            for k, v in blank_state().items(): st.setdefault(k, v)
            return st
        except Exception: pass
    return blank_state()


def save_state(st):
    STATE.parent.mkdir(parents=True, exist_ok=True)
    st["updated"] = datetime.now(timezone.utc).isoformat()
    st["closed"] = st["closed"][-400:]
    st["equity_curve"] = st["equity_curve"][-2000:]
    STATE.write_text(json.dumps(st, indent=1, ensure_ascii=False), encoding="utf-8")


def manage(st, metrics, stamp):
    for p in list(st["positions"]):
        m = metrics.get(p["sym"])
        if not m: continue
        px = m["price"]
        move = (px - p["entry"]) if p["dir"] == "long" else (p["entry"] - px)
        r_mult = move / p["risk"] if p["risk"] > 0 else 0.0
        p["mark"] = px; p["r"] = round(r_mult, 3)
        p["upnl"] = round(move * p["qty"], 2); p["alpha"] = round(m["alpha"], 1)
        if r_mult >= CFG["be_trigger_r"] and not p.get("be"):
            p["be"] = True
            p["sl"] = p["entry"] + p["risk"]*0.08 if p["dir"] == "long" else p["entry"] - p["risk"]*0.08
        if r_mult >= CFG["trail_start_r"]:
            tr = px - p["risk"]*CFG["trail_dist_r"] if p["dir"] == "long" else px + p["risk"]*CFG["trail_dist_r"]
            if (p["dir"] == "long" and tr > p["sl"]) or (p["dir"] == "short" and tr < p["sl"]):
                p["sl"] = tr
        hit_sl = (p["dir"] == "long" and px <= p["sl"]) or (p["dir"] == "short" and px >= p["sl"])
        hit_tp = (p["dir"] == "long" and px >= p["tp"]) or (p["dir"] == "short" and px <= p["tp"])
        flip = ((p["dir"] == "long" and m["alpha"] <= -CFG["exit_flip_threshold"])
                or (p["dir"] == "short" and m["alpha"] >= CFG["exit_flip_threshold"]))
        reason = "SL" if hit_sl else ("TP" if hit_tp else ("ALPHA_FLIP" if flip else None))
        if reason:
            exit_px = p["sl"] if hit_sl else (p["tp"] if hit_tp else px)
            pnl = (exit_px - p["entry"]) * p["qty"] * (1 if p["dir"] == "long" else -1)
            st["equity"] = round(st["equity"] + pnl, 2)
            st["positions"].remove(p)
            p.update({"exit": exit_px, "pnl": round(pnl, 2), "reason": reason, "closed_at": stamp})
            st["closed"].append(p)


def enter(st, metrics, stamp):
    dd = (st["day_start_equity"] - st["equity"]) / max(st["day_start_equity"], 1.0)
    if dd >= CFG["max_daily_loss_pct"]: st["halted"] = True
    if st["halted"] or len(st["positions"]) >= CFG["max_open_positions"]: return
    open_syms = {p["sym"] for p in st["positions"]}
    q = int(CFG.get("quorum", 5))
    if CFG.get("signal_mode") == "consensus":
        cands = [(s, m) for s, m in metrics.items()
                 if s not in open_syms and m.get("dir") and m.get("agree", 0) >= q]
        cands.sort(key=lambda x: (-x[1]["agree"], -abs(x[1]["alpha"])))
    else:
        cands = [(s, m) for s, m in metrics.items()
                 if s not in open_syms and abs(m["alpha"]) >= CFG["alpha_threshold"]]
        cands.sort(key=lambda x: -abs(x[1]["alpha"]))
    for sym, m in cands:
        if len(st["positions"]) >= CFG["max_open_positions"]: break
        if CFG.get("signal_mode") == "consensus":
            d = m["dir"]
        else:
            d = "long" if m["alpha"] > 0 else "short"
        corr = any(pearson(m["closes"], metrics[q["sym"]]["closes"]) > CFG["max_corr_threshold"]
                   for q in st["positions"] if q["dir"] == d and q["sym"] in metrics)
        if corr: continue
        risk = max(m["price"] * m["vol"] * CFG["sl_vol_mult"], m["atr"] * 1.35)
        if risk <= 0: continue
        qty = (st["equity"] * CFG["risk_pct"]) / risk
        tp = m["price"] + risk*CFG["tp_rr_mult"] if d == "long" else m["price"] - risk*CFG["tp_rr_mult"]
        st["positions"].append({"sym": sym, "dir": d, "entry": m["price"], "qty": qty,
            "risk": risk, "sl": (m["price"]-risk if d == "long" else m["price"]+risk),
            "tp": tp, "alpha": round(m["alpha"], 1), "regime": m["regime"],
            "agree": m.get("agree", 0), "quorum": q,
            "votes": {k: v for k, v in (m.get("votes") or {}).items() if v},
            "opened_at": stamp, "be": False, "mark": m["price"], "r": 0.0, "upnl": 0.0})


def main():
    st = load_state()
    syms, meta, liquid_count = universe()
    data = {}
    def fetch(sym):
        try: return sym, klines(sym, CFG["timeframe"], CFG["history_bars"])
        except Exception: return sym, None
    with ThreadPoolExecutor(max_workers=10) as ex:
        for sym, bars in ex.map(fetch, syms):
            if bars and len(bars) >= 60: data[sym] = bars

    stamps = sorted({b["t"] for bars in data.values() for b in bars})
    idx = {s: {b["t"]: i for i, b in enumerate(bars)} for s, bars in data.items()}
    todo = [t for t in stamps if t > st["last_bar"]]

    metrics = {}
    for t in todo:
        metrics = {}
        for sym, bars in data.items():
            i = idx[sym].get(t)
            if i is None or i < 59: continue
            ev = evaluate(bars[max(0, i-149):i+1], CFG["weights"])
            if ev["atr_pct"] < CFG["min_atr_pct"]: continue
            metrics[sym] = ev
        if not metrics: continue
        stamp = datetime.fromtimestamp(t, tz=timezone.utc).isoformat()
        day = datetime.fromtimestamp(t, tz=timezone.utc).strftime("%Y-%m-%d")
        if st["day"] != day:
            st["day"] = day; st["day_start_equity"] = st["equity"]; st["halted"] = False
        manage(st, metrics, stamp); enter(st, metrics, stamp)
        st["last_bar"] = t
        st["equity_curve"].append({"t": t, "e": st["equity"]})

    live = {}
    for sym, bars in data.items():
        ev = evaluate(bars[-150:], CFG["weights"])
        if ev["atr_pct"] >= CFG["min_atr_pct"]: live[sym] = ev
    live_metrics = live or metrics

    scan = []
    for sym, m in sorted(live_metrics.items(), key=lambda kv: -abs(kv[1]["alpha"])):
        mm = meta.get(sym, {})
        scan.append({"sym": sym, "price": m["price"], "alpha": round(m["alpha"], 1),
            "regime": m["regime"], "hurst": round(m["hurst"], 3), "z": round(m["z"], 2),
            "buyr": round(m["buyr"], 4), "atr_pct": round(m["atr_pct"], 3),
            "chg24": round(mm.get("chg", 0.0), 2), "qv": mm.get("qv", 0),
            "agree": m.get("agree", 0), "dir": m.get("dir"),
            "votes": {k: v for k, v in (m.get("votes") or {}).items() if v},
            "parts": {k: round(v, 1) for k, v in m["parts"].items()}})
    st["scan"] = scan[:60]
    st["config"] = {"signal_mode": CFG.get("signal_mode"), "quorum": CFG.get("quorum"),
        "strategies": CFG.get("strategies"), "timeframe": CFG.get("timeframe"),
        "risk_pct": CFG.get("risk_pct"), "max_open_positions": CFG.get("max_open_positions"),
        "alpha_threshold": CFG.get("alpha_threshold")}

    for p in st["positions"]:
        m = live_metrics.get(p["sym"])
        if m:
            px = m["price"]
            move = (px - p["entry"]) if p["dir"] == "long" else (p["entry"] - px)
            p["mark"] = px
            p["r"] = round(move / p["risk"], 3) if p["risk"] else 0.0
            p["upnl"] = round(move * p["qty"], 2)

    unreal = sum(p.get("upnl", 0) for p in st["positions"])
    st["equity_now"] = round(st["equity"] + unreal, 2)
    st["runs"] = st.get("runs", 0) + 1
    st["stats"] = {"trades": len(st["closed"]),
        "wins": sum(1 for c in st["closed"] if c.get("pnl", 0) > 0),
        "pnl": round(sum(c.get("pnl", 0) for c in st["closed"]), 2),
        "open": len(st["positions"]), "unrealised": round(unreal, 2)}
    st["universe"] = {"listed": liquid_count, "scanned": len(live_metrics)}
    save_state(st)

    print("bars replayed: %d  universe: %d  equity: %.2f  open: %d  closed: %d" % (
        len(todo), len(live_metrics), st["equity_now"], len(st["positions"]), len(st["closed"])))
    for p in st["positions"]:
        print("  %-5s %-12s @%.6g  r=%+.2f  upnl=%+.2f" % (
            p["dir"], p["sym"], p["entry"], p.get("r", 0), p.get("upnl", 0)))
    for s in scan[:5]:
        print("  scan %-12s agree %d/%d %s alpha %+.1f %s" % (
            s["sym"], s["agree"], len(CFG["strategies"]),
            (s["dir"] or "-"), s["alpha"], s["regime"]))


if __name__ == "__main__":
    main()
