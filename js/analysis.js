export const SAMPLE_CSV = `symbol,side,entry,exit,qty,pnl,notes
BTCUSDT,long,91200,93400,0.08,176,ارتداد من دعم قوي مع EMA
ETHUSDT,short,3410,3315,0.6,57,تشبع شرائي RSI
SOLUSDT,long,219,212,4,-28,وقف خسارة قبل خبر الفائدة
BTCUSDT,long,92800,94950,0.07,150.5,سحب سيولة SMC
BNBUSDT,long,672,698,1.5,39,اختراق بولينجر
XRPUSDT,short,2.44,2.52,500,-40,دخول ضد الاتجاه العام
PAXGUSDT,long,2685,2722,1.2,44.4,إعادة اختبار دعم الذهب
ETHUSDT,long,3290,3380,0.8,72,زخم MACD صاعد`;

export function parseTradeFileText(text, fileName = '') {
  const trimmed = text.trim();
  if (!trimmed) return null;

  // JSON support
  if (fileName.endsWith('.json') || trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      const arr = Array.isArray(parsed) ? parsed : (parsed.trades || parsed.data || [parsed]);
      return normalizeTradeRows(arr);
    } catch {}
  }

  // CSV / TSV support
  const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return null;
  const delim = lines[0].includes('\t') ? '\t' : (lines[0].includes(';') ? ';' : ',');
  const headers = lines[0].split(delim).map((h) => h.trim().toLowerCase().replace(/^"|"$/g, ''));
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const vals = lines[i].split(delim).map((v) => v.trim().replace(/^"|"$/g, ''));
    const obj = {};
    headers.forEach((h, idx) => { obj[h] = vals[idx]; });
    rows.push(obj);
  }
  return normalizeTradeRows(rows);
}

function normalizeTradeRows(rows) {
  const pnls = [];
  const details = [];
  let isOhlc = false;

  if (rows.length && ('close' in rows[0] || 'c' in rows[0]) && ('open' in rows[0] || 'o' in rows[0])) {
    isOhlc = true;
    const closes = rows.map((r) => Number(r.close ?? r.c)).filter(Number.isFinite);
    if (closes.length >= 2) {
      const first = closes[0];
      const last = closes[closes.length - 1];
      const minP = Math.min(...closes);
      const maxP = Math.max(...closes);
      const pct = ((last - first) / first) * 100;
      const vol = ((maxP - minP) / first) * 100;
      return {
        kind: 'ohlc',
        count: closes.length,
        first,
        last,
        minP,
        maxP,
        pct,
        vol,
        bestScenario: last * (1 + vol * 0.0045),
        worstScenario: last * (1 - vol * 0.0038),
        summary: `تم تحليل ملف بيانات سعرية (OHLC) يحتوي على ${closes.length} شمعة. التغير الكلي: ${pct.toFixed(2)}% | النطاق: ${minP.toFixed(2)} إلى ${maxP.toFixed(2)}.`
      };
    }
  }

  for (const r of rows) {
    const rawPnl = r.pnl ?? r.profit ?? r.result ?? r.net ?? r['الربح'] ?? r['النتيجة'];
    let pnl = rawPnl !== undefined ? Number(String(rawPnl).replace(/[$,]/g, '')) : NaN;
    if (!Number.isFinite(pnl)) {
      const entry = Number(r.entry ?? r.open ?? r.price);
      const exit = Number(r.exit ?? r.close);
      const qty = Number(r.qty ?? r.size ?? r.volume ?? 1);
      const side = String(r.side ?? r.type ?? r.dir ?? 'long').toLowerCase();
      if (Number.isFinite(entry) && Number.isFinite(exit)) {
        pnl = (side.includes('short') || side.includes('sell') || side.includes('بيع'))
          ? (entry - exit) * qty
          : (exit - entry) * qty;
      }
    }
    if (Number.isFinite(pnl)) {
      pnls.push(pnl);
      details.push({
        symbol: r.symbol ?? r.pair ?? '-',
        side: r.side ?? r.type ?? '-',
        pnl,
        notes: r.notes ?? ''
      });
    }
  }

  if (!pnls.length) return { kind: 'text', count: rows.length };

  const wins = pnls.filter((x) => x > 0);
  const losses = pnls.filter((x) => x <= 0);
  const net = pnls.reduce((a, b) => a + b, 0);
  const grossWin = wins.reduce((a, b) => a + b, 0);
  const grossLoss = Math.abs(losses.reduce((a, b) => a + b, 0));
  const avgWin = wins.length ? grossWin / wins.length : 0;
  const avgLoss = losses.length ? -(grossLoss / losses.length) : 0;
  const winRate = (wins.length / pnls.length) * 100;
  const pf = grossLoss > 0 ? grossWin / grossLoss : (grossWin > 0 ? 9.99 : 0);
  const best = Math.max(...pnls);
  const worst = Math.min(...pnls);

  let eq = 10000;
  let peak = eq;
  let maxDD = 0;
  const equityCurve = [eq];
  for (const p of pnls) {
    eq += p;
    peak = Math.max(peak, eq);
    maxDD = Math.max(maxDD, ((peak - eq) / peak) * 100);
    equityCurve.push(eq);
  }

  const expectancy = (winRate / 100) * avgWin + (1 - winRate / 100) * avgLoss;

  return {
    kind: 'trades',
    count: pnls.length,
    wins: wins.length,
    losses: losses.length,
    net,
    winRate,
    pf,
    avgWin,
    avgLoss,
    best,
    worst,
    maxDD,
    expectancy,
    equityCurve,
    details,
    isOhlc
  };
}

export function fileToDataURL(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('تعذر قراءة الملف'));
    reader.readAsDataURL(file);
  });
}

export function analyzeImagePixels(dataUrl) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      const w = 160;
      const h = Math.max(90, Math.round((img.height / img.width) * w));
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0, w, h);
      const data = ctx.getImageData(0, 0, w, h).data;
      let greenPx = 0;
      let redPx = 0;
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        if (g > r * 1.22 && g > b * 1.15 && g > 75) greenPx++;
        if (r > g * 1.28 && r > b * 1.22 && r > 85) redPx++;
      }
      const total = Math.max(1, greenPx + redPx);
      const bullPct = (greenPx / total) * 100;
      resolve({
        width: img.naturalWidth,
        height: img.naturalHeight,
        bullPct,
        bearPct: 100 - bullPct,
        bias: bullPct > 56 ? 'ميل شرائي واضح' : (bullPct < 44 ? 'ميل بيعي واضح' : 'حالة تذبذب / حياد')
      });
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

export function extractVideoFrames(file, frameCount = 4) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.src = url;

    video.onloadedmetadata = async () => {
      const duration = Math.max(0.5, video.duration || 1);
      const frames = [];
      const canvas = document.createElement('canvas');
      const w = 320;
      const h = Math.max(180, Math.round(((video.videoHeight || 180) / (video.videoWidth || 320)) * w));
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');

      for (let i = 0; i < frameCount; i++) {
        const t = Math.min(duration - 0.1, ((i + 0.5) / frameCount) * duration);
        await new Promise((res) => {
          video.currentTime = t;
          video.onseeked = () => {
            ctx.drawImage(video, 0, 0, w, h);
            frames.push({ time: t, dataUrl: canvas.toDataURL('image/jpeg', 0.72) });
            res();
          };
        });
      }
      URL.revokeObjectURL(url);
      resolve({ duration, frames });
    };
    video.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('تعذر قراءة الفيديو على هذا المتصفح.'));
    };
  });
}
