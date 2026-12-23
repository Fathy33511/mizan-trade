export function evaluateTradeRisk(params) {
  const balance = Math.max(1, Number(params.balance) || 10000);
  const riskPct = Math.max(0.05, Number(params.riskPct) || 1.5);
  const leverage = Math.max(1, Number(params.leverage) || 1);
  const feePct = Math.max(0, Number(params.feePct) || 0.08);
  const dir = params.dir === 'short' ? 'short' : 'long';
  const entry = Number(params.entry);
  const sl = Number(params.sl);
  const tp1 = Number(params.tp1);
  const tp2 = Number(params.tp2) || tp1;

  if (!Number.isFinite(entry) || !Number.isFinite(sl) || !Number.isFinite(tp1) || entry <= 0 || sl <= 0 || tp1 <= 0) {
    return { valid: false, error: 'أدخل قيماً صحيحة لسعر الدخول ووقف الخسارة والأهداف.' };
  }

  const slDist = dir === 'long' ? entry - sl : sl - entry;
  const tp1Dist = dir === 'long' ? tp1 - entry : entry - tp1;
  const tp2Dist = dir === 'long' ? tp2 - entry : entry - tp2;

  const warnings = [];
  if (slDist <= 0) {
    return {
      valid: false,
      error: dir === 'long'
        ? 'في صفقة الشراء يجب أن يكون وقف الخسارة أقل من سعر الدخول.'
        : 'في صفقة البيع يجب أن يكون وقف الخسارة أعلى من سعر الدخول.'
    };
  }
  if (tp1Dist <= 0) {
    return {
      valid: false,
      error: dir === 'long'
        ? 'في صفقة الشراء يجب أن يكون الهدف أعلى من سعر الدخول.'
        : 'في صفقة البيع يجب أن يكون الهدف أقل من سعر الدخول.'
    };
  }

  const riskBudget = balance * (riskPct / 100);
  const slPctMove = slDist / entry;
  const feeRateRoundTrip = (feePct / 100) * 2;
  const qty = riskBudget / (slDist + entry * feeRateRoundTrip);
  const posSize = qty * entry;
  const margin = posSize / leverage;
  const liqPrice = dir === 'long'
    ? entry * (1 - 0.9 / leverage)
    : entry * (1 + 0.9 / leverage);

  const feeCost = posSize * feeRateRoundTrip;
  const slippageExtra = posSize * 0.0005;

  const worstPnl = -(qty * slDist + feeCost + slippageExtra);
  const basePnl = qty * tp1Dist - feeCost;
  const bestPnl = qty * Math.max(tp1Dist, tp2Dist) - feeCost;
  const rr1 = tp1Dist / slDist;
  const rr2 = Math.max(tp1Dist, tp2Dist) / slDist;
  const breakevenWinRate = (1 / (1 + rr1)) * 100;

  if (riskPct > 3) warnings.push(`نسبة المخاطرة (${riskPct}%) مرتفعة — القاعدة الآمنة 1% إلى 2%.`);
  if (rr1 < 1.5) warnings.push(`نسبة العائد للمخاطرة (${rr1.toFixed(2)}:1) ضعيفة — يُفضّل 1.8 أو أعلى.`);
  if (margin > balance) warnings.push('الهامش المطلوب أكبر من رأس المال — ارفع المسافة عن الوقف أو قلل المخاطرة.');
  if (leverage >= 20) warnings.push(`الرافعة المالية (${leverage}x) عالية جداً وتزيد خطر التصفية المفاجئة.`);
  const liqBeforeSl = dir === 'long' ? liqPrice >= sl : liqPrice <= sl;
  if (liqBeforeSl) warnings.push('خطر حرج: سعر التصفية أقرب من وقف الخسارة! خفّض الرافعة فوراً.');
  if (slPctMove < 0.002) warnings.push('وقف الخسارة ضيق جداً (< 0.2%) وقد يُضرب بسبب تذبذب طبيعي أو سبريد.');

  let verdict = 'good';
  let verdictLabel = 'صفقة آمنة نسبياً';
  if (liqBeforeSl || margin > balance || riskPct > 5 || rr1 < 1.1) {
    verdict = 'bad';
    verdictLabel = 'خطر مرتفع — يُنصح بالتعديل';
  } else if (warnings.length > 0) {
    verdict = 'warn';
    verdictLabel = 'حذر — راجع التحذيرات';
  }

  return {
    valid: true,
    dir,
    entry,
    sl,
    tp1,
    tp2,
    qty,
    posSize,
    margin,
    leverage,
    liqPrice,
    rr1,
    rr2,
    breakevenWinRate,
    worstPnl,
    basePnl,
    bestPnl,
    worstPct: (worstPnl / balance) * 100,
    basePct: (basePnl / balance) * 100,
    bestPct: (bestPnl / balance) * 100,
    warnings,
    verdict,
    verdictLabel
  };
}
