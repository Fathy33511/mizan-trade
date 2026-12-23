const BASE_PRICES = {
  BTCUSDT: 94250,
  ETHUSDT: 3320,
  SOLUSDT: 214.5,
  BNBUSDT: 685.2,
  XRPUSDT: 2.38,
  PAXGUSDT: 2715.4,
  EURUSDT: 1.0542
};

const TF_MS = {
  '1m': 60_000,
  '5m': 300_000,
  '15m': 900_000,
  '1h': 3_600_000,
  '4h': 14_400_000,
  '1d': 86_400_000
};

const TF_VOL = {
  '1m': 0.0018,
  '5m': 0.0035,
  '15m': 0.0055,
  '1h': 0.0095,
  '4h': 0.017,
  '1d': 0.03
};

export function generateSimulatedCandles(symbol, tf, count = 240) {
  const step = TF_MS[tf] || 900_000;
  const vol = TF_VOL[tf] || 0.0055;
  let price = BASE_PRICES[symbol] || 1000;
  const now = Math.floor(Date.now() / step) * step;
  const candles = [];
  let trend = (Math.random() - 0.48) * vol * 0.3;

  for (let i = count - 1; i >= 0; i--) {
    if (i % 28 === 0) trend = (Math.random() - 0.48) * vol * 0.45;
    const t = now - i * step;
    const o = price;
    const drift = (Math.random() - 0.495) * vol + trend;
    const c = Math.max(o * 0.85, o * (1 + drift));
    const wickUp = Math.random() * vol * 0.65 * Math.max(o, c);
    const wickDn = Math.random() * vol * 0.65 * Math.min(o, c);
    const h = Math.max(o, c) + wickUp;
    const l = Math.max(0.0001, Math.min(o, c) - wickDn);
    const v = Math.abs(c - o) / o * 180000 + Math.random() * 1400 + 200;
    candles.push({ t, o, h, l, c, v });
    price = c;
  }
  return candles;
}

export async function fetchKlines(symbol, tf = '15m', limit = 240) {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const url = `https://api.binance.com/api/v3/klines?symbol=${symbol}&interval=${tf}&limit=${limit}`;
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const candles = data.map((k) => ({
      t: Number(k[0]),
      o: Number(k[1]),
      h: Number(k[2]),
      l: Number(k[3]),
      c: Number(k[4]),
      v: Number(k[5])
    }));
    if (candles.length < 30) throw new Error('Insufficient candles');
    return { candles, live: true };
  } catch {
    return { candles: generateSimulatedCandles(symbol, tf, limit), live: false };
  }
}

export class MarketFeed {
  constructor({ onCandle, onStatus }) {
    this.onCandle = onCandle;
    this.onStatus = onStatus;
    this.ws = null;
    this.simTimer = null;
    this.candles = [];
    this.symbol = 'BTCUSDT';
    this.tf = '15m';
    this.live = false;
  }

  stop() {
    if (this.ws) {
      try { this.ws.close(); } catch {}
      this.ws = null;
    }
    if (this.simTimer) {
      clearInterval(this.simTimer);
      this.simTimer = null;
    }
  }

  async connect(symbol, tf) {
    this.stop();
    this.symbol = symbol;
    this.tf = tf;
    this.onStatus?.('loading', 'جاري الاتصال...');

    const { candles, live } = await fetchKlines(symbol, tf, 240);
    this.candles = candles;
    this.live = live;

    if (live) {
      this.onStatus?.('live', 'مباشر • Binance');
      this.onCandle?.(this.candles, true);
      this._openWS(symbol, tf);
    } else {
      this.onStatus?.('sim', 'محاكاة حية (بدون اتصال)');
      this.onCandle?.(this.candles, true);
      this._startSim(symbol, tf);
    }
    return { candles: this.candles, live };
  }

  _openWS(symbol, tf) {
    try {
      const stream = `${symbol.toLowerCase()}@kline_${tf}`;
      this.ws = new WebSocket(`wss://stream.binance.com:9443/ws/${stream}`);
      this.ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          const k = msg.k;
          if (!k) return;
          const bar = {
            t: Number(k.t),
            o: Number(k.o),
            h: Number(k.h),
            l: Number(k.l),
            c: Number(k.c),
            v: Number(k.v)
          };
          const last = this.candles[this.candles.length - 1];
          if (last && last.t === bar.t) {
            this.candles[this.candles.length - 1] = bar;
          } else {
            this.candles.push(bar);
            if (this.candles.length > 350) this.candles.shift();
          }
          this.onCandle?.(this.candles, false, Boolean(k.x));
        } catch {}
      };
      this.ws.onerror = () => {
        this.ws?.close();
      };
      this.ws.onclose = () => {
        if (!this.simTimer && this.live) {
          this.live = false;
          this.onStatus?.('sim', 'محاكاة حية (احتياطي)');
          this._startSim(this.symbol, this.tf);
        }
      };
    } catch {
      this._startSim(symbol, tf);
    }
  }

  _startSim(symbol, tf) {
    const vol = (TF_VOL[tf] || 0.005) * 0.25;
    const step = TF_MS[tf] || 900_000;
    let tickCount = 0;
    this.simTimer = setInterval(() => {
      if (!this.candles.length) return;
      tickCount++;
      const last = this.candles[this.candles.length - 1];
      const delta = (Math.random() - 0.495) * vol;
      const newC = Math.max(0.0001, last.c * (1 + delta));
      let closedBar = false;
      if (tickCount % 16 === 0) {
        const bar = {
          t: last.t + step,
          o: last.c,
          h: Math.max(last.c, newC),
          l: Math.min(last.c, newC),
          c: newC,
          v: Math.random() * 600 + 80
        };
        this.candles.push(bar);
        if (this.candles.length > 350) this.candles.shift();
        closedBar = true;
      } else {
        last.c = newC;
        last.h = Math.max(last.h, newC);
        last.l = Math.min(last.l, newC);
        last.v += Math.random() * 45;
      }
      this.onCandle?.(this.candles, false, closedBar);
    }, 1100);
  }
}
