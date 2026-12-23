export function sma(values, period) {
  const out = new Array(values.length).fill(null);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

export function ema(values, period) {
  const out = new Array(values.length).fill(null);
  if (values.length < period) return out;
  const k = 2 / (period + 1);
  let sum = 0;
  for (let i = 0; i < period; i++) sum += values[i];
  out[period - 1] = sum / period;
  for (let i = period; i < values.length; i++) {
    out[i] = values[i] * k + out[i - 1] * (1 - k);
  }
  return out;
}

export function rsi(values, period = 14) {
  const out = new Array(values.length).fill(null);
  if (values.length <= period) return out;
  let gains = 0;
  let losses = 0;
  for (let i = 1; i <= period; i++) {
    const diff = values[i] - values[i - 1];
    if (diff >= 0) gains += diff;
    else losses -= diff;
  }
  let avgGain = gains / period;
  let avgLoss = losses / period;
  out[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  for (let i = period + 1; i < values.length; i++) {
    const diff = values[i] - values[i - 1];
    const g = diff > 0 ? diff : 0;
    const l = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (period - 1) + g) / period;
    avgLoss = (avgLoss * (period - 1) + l) / period;
    out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return out;
}

export function bollinger(values, period = 20, mult = 2) {
  const mid = sma(values, period);
  const upper = new Array(values.length).fill(null);
  const lower = new Array(values.length).fill(null);
  for (let i = period - 1; i < values.length; i++) {
    let sq = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const d = values[j] - mid[i];
      sq += d * d;
    }
    const sd = Math.sqrt(sq / period);
    upper[i] = mid[i] + sd * mult;
    lower[i] = mid[i] - sd * mult;
  }
  return { upper, mid, lower };
}

export function atr(candles, period = 14) {
  const out = new Array(candles.length).fill(null);
  if (candles.length <= period) return out;
  const tr = [candles[0].h - candles[0].l];
  for (let i = 1; i < candles.length; i++) {
    const c = candles[i];
    const pc = candles[i - 1].c;
    tr.push(Math.max(c.h - c.l, Math.abs(c.h - pc), Math.abs(c.l - pc)));
  }
  let sum = 0;
  for (let i = 0; i < period; i++) sum += tr[i];
  out[period - 1] = sum / period;
  for (let i = period; i < candles.length; i++) {
    out[i] = (out[i - 1] * (period - 1) + tr[i]) / period;
  }
  return out;
}

export function macd(values, fast = 12, slow = 26, signalPeriod = 9) {
  const ef = ema(values, fast);
  const es = ema(values, slow);
  const line = values.map((_, i) => (ef[i] != null && es[i] != null ? ef[i] - es[i] : null));
  const validStart = line.findIndex((v) => v != null);
  const signal = new Array(values.length).fill(null);
  if (validStart !== -1) {
    const sub = line.slice(validStart);
    const subSig = ema(sub, signalPeriod);
    for (let i = 0; i < subSig.length; i++) signal[validStart + i] = subSig[i];
  }
  const hist = values.map((_, i) => (line[i] != null && signal[i] != null ? line[i] - signal[i] : null));
  return { line, signal, hist };
}

export function detectSupportResistance(candles, lookback = 80) {
  const slice = candles.slice(-Math.min(lookback, candles.length));
  const levels = [];
  for (let i = 2; i < slice.length - 2; i++) {
    const h = slice[i].h;
    const l = slice[i].l;
    if (h > slice[i - 1].h && h > slice[i - 2].h && h > slice[i + 1].h && h > slice[i + 2].h) {
      levels.push({ price: h, type: 'res' });
    }
    if (l < slice[i - 1].l && l < slice[i - 2].l && l < slice[i + 1].l && l < slice[i + 2].l) {
      levels.push({ price: l, type: 'sup' });
    }
  }
  const price = candles[candles.length - 1]?.c || 1;
  const tol = price * 0.0045;
  const clustered = [];
  for (const lv of levels) {
    const existing = clustered.find((c) => Math.abs(c.price - lv.price) <= tol);
    if (existing) {
      existing.price = (existing.price * existing.touches + lv.price) / (existing.touches + 1);
      existing.touches += 1;
    } else {
      clustered.push({ ...lv, touches: 1 });
    }
  }
  const supports = clustered.filter((l) => l.price <= price).sort((a, b) => b.price - a.price).slice(0, 2);
  const resistances = clustered.filter((l) => l.price > price).sort((a, b) => a.price - b.price).slice(0, 2);
  return { supports, resistances };
}

export function summarizeSignal(candles) {
  if (!candles || candles.length < 55) {
    return { bias: 'neutral', biasLabel: 'محايد', rsi: 50, atr: 0, entry: 0, sl: 0, tp1: 0, tp2: 0, rr: 0, note: 'بيانات الشموع غير كافية بعد.' };
  }
  const closes = candles.map((c) => c.c);
  const e20 = ema(closes, 20);
  const e50 = ema(closes, 50);
  const r14 = rsi(closes, 14);
  const a14 = atr(candles, 14);
  const i = candles.length - 1;
  const price = closes[i];
  const curE20 = e20[i];
  const curE50 = e50[i];
  const curRsi = r14[i] ?? 50;
  const curAtr = a14[i] ?? price * 0.01;
  const { supports, resistances } = detectSupportResistance(candles);

  let score = 0;
  const reasons = [];
  if (curE20 > curE50) { score += 1; reasons.push('تقاطع صاعد EMA 20 > EMA 50'); }
  else { score -= 1; reasons.push('اتجاه هابط EMA 20 < EMA 50'); }

  if (price > curE20) score += 0.5;
  else score -= 0.5;

  if (curRsi < 35) { score += 0.8; reasons.push(`تشبع بيعي RSI=${curRsi.toFixed(1)}`); }
  else if (curRsi > 68) { score -= 0.8; reasons.push(`تشبع شرائي RSI=${curRsi.toFixed(1)}`); }
  else reasons.push(`زخم RSI متوازن (${curRsi.toFixed(1)})`);

  let bias = 'neutral';
  let biasLabel = 'محايد / انتظار';
  let dir = 'long';
  if (score >= 1.1) { bias = 'long'; biasLabel = 'إيجابي (شراء)'; dir = 'long'; }
  else if (score <= -1.1) { bias = 'short'; biasLabel = 'سلبي (بيع)'; dir = 'short'; }
  else { dir = curE20 >= curE50 ? 'long' : 'short'; }

  const entry = price;
  const slDist = Math.max(curAtr * 1.5, price * 0.004);
  const sl = dir === 'long' ? entry - slDist : entry + slDist;
  const tp1 = dir === 'long' ? entry + slDist * 2.0 : entry - slDist * 2.0;
  const tp2 = dir === 'long' ? entry + slDist * 3.2 : entry - slDist * 3.2;

  const supTxt = supports[0] ? ` | أقرب دعم: ${supports[0].price.toFixed(2)}` : '';
  const resTxt = resistances[0] ? ` | أقرب مقاومة: ${resistances[0].price.toFixed(2)}` : '';

  return {
    bias,
    dir,
    biasLabel,
    rsi: curRsi,
    atr: curAtr,
    ema20: curE20,
    ema50: curE50,
    entry,
    sl,
    tp1,
    tp2,
    rr: 2.0,
    supports,
    resistances,
    note: `${reasons.join(' • ')}${supTxt}${resTxt}. يُفضّل انتظار تأكيد إغلاق الشمعة قبل الدخول.`
  };
}
