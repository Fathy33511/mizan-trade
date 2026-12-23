import { ema, rsi, bollinger, macd, atr } from './indicators.js';

export function computeSignalSeries(candles, strategy) {
  const n = candles.length;
  const closes = candles.map((c) => c.c);
  const sig = new Array(n).fill(null); // 'buy' | 'sell' | null
  if (n < 55) return sig;

  const fast = Math.max(2, Number(strategy.fast) || 9);
  const slow = Math.max(5, Number(strategy.slow) || 21);
  const engine = strategy.engine || 'ema_cross';

  if (engine === 'ema_cross') {
    const ef = ema(closes, fast);
    const es = ema(closes, Math.max(fast + 2, slow));
    for (let i = 1; i < n; i++) {
      if (ef[i - 1] == null || es[i - 1] == null || ef[i] == null || es[i] == null) continue;
      if (ef[i - 1] <= es[i - 1] && ef[i] > es[i]) sig[i] = 'buy';
      else if (ef[i - 1] >= es[i - 1] && ef[i] < es[i]) sig[i] = 'sell';
    }
  } else if (engine === 'rsi_reversion') {
    const r = rsi(closes, Math.min(30, fast));
    const lowTh = Math.min(45, Math.max(15, slow));
    const highTh = 100 - lowTh;
    for (let i = 1; i < n; i++) {
      if (r[i - 1] == null || r[i] == null) continue;
      if (r[i - 1] < lowTh && r[i] >= lowTh) sig[i] = 'buy';
      else if (r[i - 1] > highTh && r[i] <= highTh) sig[i] = 'sell';
    }
  } else if (engine === 'bb_breakout') {
    const mult = slow >= 1 && slow <= 5 ? slow : 2;
    const bb = bollinger(closes, fast, mult);
    for (let i = 1; i < n; i++) {
      if (bb.upper[i] == null || bb.lower[i] == null) continue;
      if (closes[i - 1] <= bb.upper[i - 1] && closes[i] > bb.upper[i]) sig[i] = 'buy';
      else if (closes[i - 1] >= bb.lower[i - 1] && closes[i] < bb.lower[i]) sig[i] = 'sell';
    }
  } else if (engine === 'macd_trend') {
    const m = macd(closes, fast, Math.max(fast + 6, slow), 9);
    const e50 = ema(closes, 50);
    for (let i = 1; i < n; i++) {
      if (m.line[i - 1] == null || m.signal[i - 1] == null || e50[i] == null) continue;
      if (m.line[i - 1] <= m.signal[i - 1] && m.line[i] > m.signal[i] && closes[i] > e50[i]) sig[i] = 'buy';
      else if (m.line[i - 1] >= m.signal[i - 1] && m.line[i] < m.signal[i] && closes[i] < e50[i]) sig[i] = 'sell';
    }
  } else if (engine === 'sr_bounce') {
    const look = Math.max(8, Math.min(35, slow));
    for (let i = look; i < n; i++) {
      let minL = Infinity;
      let maxH = -Infinity;
      for (let j = i - look; j < i; j++) {
        if (candles[j].l < minL) minL = candles[j].l;
        if (candles[j].h > maxH) maxH = candles[j].h;
      }
      const c = candles[i];
      const range = Math.max(c.h - c.l, 0.00001);
      const lowerWick = Math.min(c.o, c.c) - c.l;
      const upperWick = c.h - Math.max(c.o, c.c);
      if (c.l <= minL * 1.003 && lowerWick / range > 0.45 && c.c > c.o) sig[i] = 'buy';
      else if (c.h >= maxH * 0.997 && upperWick / range > 0.45 && c.c < c.o) sig[i] = 'sell';
    }
  } else if (engine === 'smc_sweep') {
    const look = Math.max(10, Math.min(40, fast));
    for (let i = look; i < n; i++) {
      let swingL = Infinity;
      let swingH = -Infinity;
      for (let j = i - look; j < i; j++) {
        if (candles[j].l < swingL) swingL = candles[j].l;
        if (candles[j].h > swingH) swingH = candles[j].h;
      }
      const c = candles[i];
      // Liquidity sweep below swing low followed by bullish reclaim
      if (c.l < swingL && c.c > swingL && c.c > c.o) sig[i] = 'buy';
      // Liquidity sweep above swing high followed by bearish close back inside
      else if (c.h > swingH && c.c < swingH && c.c < c.o) sig[i] = 'sell';
    }
  }
  return sig;
}

export function runBacktest(candles, strategy, options = {}) {
  const initialCapital = Number(options.capital) || 10000;
  const riskPct = Number(options.riskPct) || 1.5;
  const feeRate = (Number(options.feePct) || 0.06) / 100;
  const slAtrMult = Number(strategy.slAtr) || 1.5;
  const rr = Number(strategy.rr) || 2.0;

  const sigs = computeSignalSeries(candles, strategy);
  const atrs = atr(candles, 14);
  let equity = initialCapital;
  let peak = initialCapital;
  let maxDD = 0;
  const equityCurve = [equity];
  const trades = [];
  const markers = [];
  let active = null;

  for (let i = 20; i < candles.length; i++) {
    const c = candles[i];

    if (active) {
      let exitPrice = null;
      let reason = '';
      if (active.dir === 'long') {
        if (c.l <= active.sl) { exitPrice = active.sl; reason = 'وقف SL'; }
        else if (c.h >= active.tp) { exitPrice = active.tp; reason = 'هدف TP'; }
      } else {
        if (c.h >= active.sl) { exitPrice = active.sl; reason = 'وقف SL'; }
        else if (c.l <= active.tp) { exitPrice = active.tp; reason = 'هدف TP'; }
      }
      if (exitPrice != null) {
        const rawPnl = active.dir === 'long'
          ? (exitPrice - active.entry) * active.qty
          : (active.entry - exitPrice) * active.qty;
        const fees = (active.entry + exitPrice) * active.qty * feeRate;
        const pnl = rawPnl - fees;
        equity += pnl;
        peak = Math.max(peak, equity);
        const dd = ((peak - equity) / peak) * 100;
        maxDD = Math.max(maxDD, dd);
        trades.push({ ...active, exit: exitPrice, exitIdx: i, reason, pnl });
        equityCurve.push(equity);
        active = null;
      }
    }

    if (!active && sigs[i]) {
      const dir = sigs[i] === 'buy' ? 'long' : 'short';
      const curAtr = atrs[i] || c.c * 0.01;
      const slDist = Math.max(curAtr * slAtrMult, c.c * 0.003);
      const entry = c.c;
      const sl = dir === 'long' ? entry - slDist : entry + slDist;
      const tp = dir === 'long' ? entry + slDist * rr : entry - slDist * rr;
      const riskAmount = equity * (riskPct / 100);
      const qty = riskAmount / slDist;
      active = { dir, entry, sl, tp, qty, entryIdx: i, time: c.t };
      markers.push({ index: i, price: dir === 'long' ? c.l : c.h, type: sigs[i] });
    }
  }

  // Close open trade at last candle for summary completeness
  if (active && candles.length) {
    const last = candles[candles.length - 1];
    const rawPnl = active.dir === 'long'
      ? (last.c - active.entry) * active.qty
      : (active.entry - last.c) * active.qty;
    const fees = (active.entry + last.c) * active.qty * feeRate;
    const pnl = rawPnl - fees;
    equity += pnl;
    trades.push({ ...active, exit: last.c, exitIdx: candles.length - 1, reason: 'إغلاق نهاية', pnl });
    equityCurve.push(equity);
  }

  const wins = trades.filter((t) => t.pnl > 0);
  const losses = trades.filter((t) => t.pnl <= 0);
  const grossProfit = wins.reduce((s, t) => s + t.pnl, 0);
  const grossLoss = Math.abs(losses.reduce((s, t) => s + t.pnl, 0));
  const netPnl = equity - initialCapital;
  const winRate = trades.length ? (wins.length / trades.length) * 100 : 0;
  const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : (grossProfit > 0 ? 9.99 : 0);
  const bestTrade = trades.length ? Math.max(...trades.map((t) => t.pnl)) : 0;
  const worstTrade = trades.length ? Math.min(...trades.map((t) => t.pnl)) : 0;

  return {
    initialCapital,
    finalEquity: equity,
    netPnl,
    netPct: (netPnl / initialCapital) * 100,
    winRate,
    profitFactor,
    maxDD,
    totalTrades: trades.length,
    wins: wins.length,
    losses: losses.length,
    bestTrade,
    worstTrade,
    equityCurve,
    trades,
    markers
  };
}
