import { uid, formatPrice, formatUSD } from './state.js';
import { computeSignalSeries } from './backtest.js';
import { atr } from './indicators.js';

export function addBotLog(state, message) {
  const time = new Date().toLocaleTimeString('en-GB', { hour12: false });
  state.bot.logs = [`[${time}] ${message}`, ...(state.bot.logs || [])].slice(0, 60);
}

export function openPaperPosition(state, { symbol, dir, entry, sl, tp, qty, source = 'يدوي' }) {
  const pos = {
    id: uid('pos'),
    symbol,
    dir,
    entry,
    sl,
    tp,
    qty,
    source,
    openedAt: Date.now()
  };
  state.paper.positions.unshift(pos);
  addBotLog(state, `فتح صفقة ${dir === 'long' ? 'شراء' : 'بيع'} ${symbol} @ ${formatPrice(entry, symbol)} (${source})`);
  return pos;
}

export function closePaperPosition(state, posId, exitPrice, reason = 'إغلاق يدوي') {
  const idx = state.paper.positions.findIndex((p) => p.id === posId);
  if (idx === -1) return null;
  const p = state.paper.positions[idx];
  const pnl = p.dir === 'long' ? (exitPrice - p.entry) * p.qty : (p.entry - exitPrice) * p.qty;
  const fee = (p.entry + exitPrice) * p.qty * 0.0005;
  const net = pnl - fee;
  state.paper.positions.splice(idx, 1);
  state.paper.balance += net;
  state.paper.realizedPnl += net;
  state.paper.history.unshift({ ...p, exit: exitPrice, pnl: net, reason, closedAt: Date.now() });
  state.paper.history = state.paper.history.slice(0, 100);
  addBotLog(state, `إغلاق ${p.symbol} (${reason}) النتيجة: ${formatUSD(net, true)}`);
  return net;
}

export function checkPaperPositionsOnTick(state, symbol, currentPrice) {
  let changed = false;
  for (const pos of [...state.paper.positions]) {
    if (pos.symbol !== symbol) continue;
    if (pos.dir === 'long') {
      if (pos.sl && currentPrice <= pos.sl) { closePaperPosition(state, pos.id, pos.sl, 'ضرب وقف SL'); changed = true; }
      else if (pos.tp && currentPrice >= pos.tp) { closePaperPosition(state, pos.id, pos.tp, 'تحقيق هدف TP'); changed = true; }
    } else {
      if (pos.sl && currentPrice >= pos.sl) { closePaperPosition(state, pos.id, pos.sl, 'ضرب وقف SL'); changed = true; }
      else if (pos.tp && currentPrice <= pos.tp) { closePaperPosition(state, pos.id, pos.tp, 'تحقيق هدف TP'); changed = true; }
    }
  }
  return changed;
}

export function calcUnrealizedPnl(state, liveSymbol, livePrice) {
  let total = 0;
  for (const p of state.paper.positions) {
    const px = p.symbol === liveSymbol ? livePrice : p.entry;
    total += p.dir === 'long' ? (px - p.entry) * p.qty : (p.entry - px) * p.qty;
  }
  return total;
}

export async function maybeSendBridgeOrder(state, order) {
  const url = (state.brokerConfig?.bridgeUrl || '').replace(/\/$/, '');
  if (!url) return false;
  try {
    const res = await fetch(`${url}/order`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Bridge-Token': state.brokerConfig.apiSecret || ''
      },
      body: JSON.stringify({
        platform: state.brokerConfig.platform,
        env: state.brokerConfig.env,
        ...order
      })
    });
    return res.ok;
  } catch {
    return false;
  }
}

export function evaluateAutoBotOnCandle(state, candles, symbol, closedBar) {
  if (!state.bot.running) return false;
  if (!closedBar) return false;
  if (state.bot.symbol !== symbol) return false;

  const dailyLossLimit = -(state.paper.balance * (Number(state.bot.maxDailyLossPct || 4) / 100));
  if (state.paper.realizedPnl <= dailyLossLimit) {
    state.bot.running = false;
    addBotLog(state, '⛔ تم إيقاف البوت تلقائياً: تم بلوغ حد الخسارة اليومي.');
    return true;
  }

  if (state.paper.positions.length >= Number(state.bot.maxOpen || 3)) {
    return false;
  }

  const strat = state.strategies.find((s) => s.id === state.bot.strategyId) || state.strategies[0];
  if (!strat || candles.length < 55) return false;

  const sigs = computeSignalSeries(candles, strat);
  const lastSig = sigs[sigs.length - 2] || sigs[sigs.length - 1];
  if (!lastSig) return false;

  const entry = candles[candles.length - 1].c;
  const curAtr = atr(candles, 14).pop() || entry * 0.01;
  const slDist = Math.max(curAtr * Number(strat.slAtr || 1.5), entry * 0.003);
  const dir = lastSig === 'buy' ? 'long' : 'short';
  const sl = dir === 'long' ? entry - slDist : entry + slDist;
  const tp = dir === 'long' ? entry + slDist * Number(strat.rr || 2) : entry - slDist * Number(strat.rr || 2);
  const riskAmt = state.paper.balance * (Number(state.bot.riskPct || 1) / 100);
  const qty = riskAmt / slDist;

  if (state.bot.mode === 'bridge') {
    maybeSendBridgeOrder(state, { symbol, dir, entry, sl, tp, qty, strategy: strat.name }).then((ok) => {
      addBotLog(state, ok ? `✅ تم إرسال أمر ${dir} للجسر الحي` : `⚠ تعذر إرسال الأمر للجسر الحي (تأكد من تشغيل bridge/server.js)`);
    });
  } else {
    openPaperPosition(state, { symbol, dir, entry, sl, tp, qty, source: `بوت: ${strat.name}` });
  }
  return true;
}
