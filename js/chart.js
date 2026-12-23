import { ema, bollinger, rsi, detectSupportResistance } from './indicators.js';
import { formatPrice } from './state.js';

export class TradingChart {
  constructor(canvas, readoutEl) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.readoutEl = readoutEl;
    this.candles = [];
    this.symbol = 'BTCUSDT';
    this.indicators = { ema: true, bb: false, sr: true, rsi: true, markers: false, riskOverlay: false };
    this.tradeMarkers = [];
    this.riskOverlay = null;
    this.coachAnnotation = null;
    this.viewCount = 72;
    this.offsetRight = 0;
    this.crosshair = null;
    this.animPhase = 0;
    this.animFrame = null;

    this._drag = null;
    this._pinchDist = null;
    this._bindEvents();
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = parent.clientWidth || 360;
    this.height = parent.clientHeight || 360;
    this.canvas.width = Math.floor(this.width * dpr);
    this.canvas.height = Math.floor(this.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.draw();
  }

  setData(candles, symbol) {
    this.candles = candles || [];
    if (symbol) this.symbol = symbol;
    this.draw();
  }

  setIndicators(ind) {
    this.indicators = { ...this.indicators, ...ind };
    this.draw();
  }

  setMarkers(markers) {
    this.tradeMarkers = markers || [];
    this.draw();
  }

  setRiskOverlay(overlay) {
    this.riskOverlay = overlay;
    this.draw();
  }

  setCoachAnnotation(ann) {
    this.coachAnnotation = ann;
    if (ann && !this.animFrame) {
      const tick = () => {
        if (!this.coachAnnotation) {
          this.animFrame = null;
          this.draw();
          return;
        }
        this.animPhase += 0.08;
        this.draw();
        this.animFrame = requestAnimationFrame(tick);
      };
      this.animFrame = requestAnimationFrame(tick);
    } else if (!ann && this.animFrame) {
      cancelAnimationFrame(this.animFrame);
      this.animFrame = null;
      this.draw();
    } else {
      this.draw();
    }
  }

  zoom(factor) {
    this.viewCount = Math.max(24, Math.min(200, Math.round(this.viewCount * factor)));
    this.draw();
  }

  resetView() {
    this.viewCount = 72;
    this.offsetRight = 0;
    this.draw();
  }

  _bindEvents() {
    const getPos = (clientX, clientY) => {
      const rect = this.canvas.getBoundingClientRect();
      return { x: clientX - rect.left, y: clientY - rect.top };
    };

    this.canvas.addEventListener('pointerdown', (e) => {
      this.canvas.setPointerCapture(e.pointerId);
      const pos = getPos(e.clientX, e.clientY);
      this._drag = { startX: pos.x, startOffset: this.offsetRight };
      this.crosshair = pos;
      this.draw();
    });

    this.canvas.addEventListener('pointermove', (e) => {
      const pos = getPos(e.clientX, e.clientY);
      this.crosshair = pos;
      if (this._drag) {
        const dx = pos.x - this._drag.startX;
        const chartW = Math.max(100, this.width - 66);
        const candlesMoved = Math.round((dx / chartW) * this.viewCount);
        const maxOffset = Math.max(0, this.candles.length - 15);
        this.offsetRight = Math.max(0, Math.min(maxOffset, this._drag.startOffset + candlesMoved));
      }
      this.draw();
    });

    this.canvas.addEventListener('pointerup', () => {
      this._drag = null;
    });

    this.canvas.addEventListener('pointerleave', () => {
      this._drag = null;
      this.crosshair = null;
      this.draw();
    });

    this.canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.zoom(e.deltaY > 0 ? 1.12 : 0.88);
    }, { passive: false });

    this.canvas.addEventListener('touchmove', (e) => {
      if (e.touches.length === 2) {
        e.preventDefault();
        const d = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY
        );
        if (this._pinchDist) {
          this.zoom(this._pinchDist / d);
        }
        this._pinchDist = d;
      }
    }, { passive: false });

    this.canvas.addEventListener('touchend', () => {
      this._pinchDist = null;
    });
  }

  draw() {
    const ctx = this.ctx;
    const W = this.width;
    const H = this.height;
    if (!W || !H) return;

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#0C1015';
    ctx.fillRect(0, 0, W, H);

    if (!this.candles.length) {
      ctx.fillStyle = '#6C7684';
      ctx.font = '600 13px Cairo, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('جاري تحميل بيانات الشارت...', W / 2, H / 2);
      return;
    }

    const padRight = 66;
    const padLeft = 8;
    const padTop = 14;
    const padBottom = 22;
    const showRsi = Boolean(this.indicators.rsi);
    const rsiH = showRsi ? Math.min(72, Math.floor(H * 0.2)) : 0;
    const volH = Math.floor((H - padTop - padBottom - rsiH) * 0.16);
    const priceBottom = H - padBottom - rsiH - (showRsi ? 12 : 0);
    const priceH = priceBottom - padTop - volH;
    const plotW = W - padLeft - padRight;

    const total = this.candles.length;
    const endIdx = Math.max(10, total - this.offsetRight);
    const startIdx = Math.max(0, endIdx - this.viewCount);
    const visible = this.candles.slice(startIdx, endIdx);
    const count = visible.length;
    if (!count) return;

    let minP = Infinity;
    let maxP = -Infinity;
    let maxV = 0;
    for (const c of visible) {
      if (c.l < minP) minP = c.l;
      if (c.h > maxP) maxP = c.h;
      if (c.v > maxV) maxV = c.v;
    }

    // Expand bounds if risk overlay lines exist & are close
    if (this.indicators.riskOverlay && this.riskOverlay) {
      const { entry, sl, tp1 } = this.riskOverlay;
      for (const v of [entry, sl, tp1]) {
        if (Number.isFinite(v) && v > 0 && Math.abs(v - visible[count - 1].c) / visible[count - 1].c < 0.2) {
          minP = Math.min(minP, v);
          maxP = Math.max(maxP, v);
        }
      }
    }

    const span = Math.max(maxP - minP, visible[count - 1].c * 0.002);
    minP -= span * 0.08;
    maxP += span * 0.08;

    const yOf = (p) => padTop + ((maxP - p) / (maxP - minP)) * priceH;
    const stepX = plotW / count;
    const xOf = (idx) => padLeft + idx * stepX + stepX / 2;
    const bodyW = Math.max(2, Math.min(12, stepX * 0.66));

    // Grid lines
    ctx.strokeStyle = 'rgba(255,255,255,0.05)';
    ctx.lineWidth = 1;
    ctx.font = '10px "IBM Plex Mono", monospace';
    ctx.fillStyle = '#6C7684';
    ctx.textAlign = 'left';

    const gridRows = 5;
    for (let g = 0; g <= gridRows; g++) {
      const gy = padTop + (g / gridRows) * priceH;
      const gp = maxP - (g / gridRows) * (maxP - minP);
      ctx.beginPath();
      ctx.moveTo(padLeft, gy);
      ctx.lineTo(padLeft + plotW, gy);
      ctx.stroke();
      ctx.fillText(formatPrice(gp, this.symbol), padLeft + plotW + 6, gy + 3);
    }

    // Support & Resistance levels
    if (this.indicators.sr) {
      const { supports, resistances } = detectSupportResistance(this.candles);
      const drawLv = (lv, color, label) => {
        if (lv.price < minP || lv.price > maxP) return;
        const y = yOf(lv.price);
        ctx.save();
        ctx.strokeStyle = color;
        ctx.setLineDash([4, 4]);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(padLeft, y);
        ctx.lineTo(padLeft + plotW, y);
        ctx.stroke();
        ctx.fillStyle = color;
        ctx.font = '600 9.5px Cairo, sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(label, padLeft + 4, y - 3);
        ctx.restore();
      };
      supports.forEach((s) => drawLv(s, 'rgba(14,203,129,0.55)', 'دعم'));
      resistances.forEach((r) => drawLv(r, 'rgba(246,70,93,0.55)', 'مقاومة'));
    }

    // Precompute indicators on full series
    const closes = this.candles.map((c) => c.c);
    const e20 = this.indicators.ema ? ema(closes, 20) : null;
    const e50 = this.indicators.ema ? ema(closes, 50) : null;
    const bb = this.indicators.bb ? bollinger(closes, 20, 2) : null;

    // Bollinger Bands
    if (bb) {
      ctx.save();
      ctx.fillStyle = 'rgba(240, 185, 11, 0.05)';
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < count; i++) {
        const val = bb.upper[startIdx + i];
        if (val == null) continue;
        if (!started) { ctx.moveTo(xOf(i), yOf(val)); started = true; }
        else ctx.lineTo(xOf(i), yOf(val));
      }
      for (let i = count - 1; i >= 0; i--) {
        const val = bb.lower[startIdx + i];
        if (val == null) continue;
        ctx.lineTo(xOf(i), yOf(val));
      }
      ctx.closePath();
      ctx.fill();
      this._drawLine(bb.upper, startIdx, count, xOf, yOf, 'rgba(240,185,11,0.5)', 1);
      this._drawLine(bb.lower, startIdx, count, xOf, yOf, 'rgba(240,185,11,0.5)', 1);
      ctx.restore();
    }

    // Candles + Volume
    for (let i = 0; i < count; i++) {
      const c = visible[i];
      const x = xOf(i);
      const isBull = c.c >= c.o;
      const color = isBull ? '#0ECB81' : '#F6465D';

      // Volume bar
      if (maxV > 0) {
        const vh = (c.v / maxV) * (volH - 4);
        ctx.fillStyle = isBull ? 'rgba(14,203,129,0.22)' : 'rgba(246,70,93,0.22)';
        ctx.fillRect(x - bodyW / 2, priceBottom - vh, bodyW, vh);
      }

      // Wick
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(x, yOf(c.h));
      ctx.lineTo(x, yOf(c.l));
      ctx.stroke();

      // Body
      const yo = yOf(c.o);
      const yc = yOf(c.c);
      const topY = Math.min(yo, yc);
      const bh = Math.max(1.5, Math.abs(yc - yo));
      ctx.fillStyle = color;
      ctx.fillRect(x - bodyW / 2, topY, bodyW, bh);
    }

    // EMA lines
    if (e20 && e50) {
      this._drawLine(e20, startIdx, count, xOf, yOf, '#F0B90B', 1.5);
      this._drawLine(e50, startIdx, count, xOf, yOf, '#5EA8FF', 1.4);
    }

    // Risk Overlay (Entry / SL / TP)
    if (this.indicators.riskOverlay && this.riskOverlay) {
      const drawPriceLine = (p, color, lbl) => {
        if (!Number.isFinite(p) || p < minP || p > maxP) return;
        const y = yOf(p);
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.4;
        ctx.setLineDash([5, 3]);
        ctx.beginPath();
        ctx.moveTo(padLeft, y);
        ctx.lineTo(padLeft + plotW, y);
        ctx.stroke();
        ctx.fillStyle = color;
        ctx.fillRect(padLeft + plotW + 1, y - 8, padRight - 3, 16);
        ctx.fillStyle = '#0B0E11';
        ctx.font = '700 9.5px "IBM Plex Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText(formatPrice(p, this.symbol), padLeft + plotW + padRight / 2, y + 3);
        ctx.fillStyle = color;
        ctx.font = '700 10px Cairo, sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText(lbl, padLeft + plotW - 6, y - 4);
        ctx.restore();
      };
      drawPriceLine(this.riskOverlay.tp1, '#0ECB81', 'هدف TP1');
      drawPriceLine(this.riskOverlay.entry, '#F0B90B', 'دخول');
      drawPriceLine(this.riskOverlay.sl, '#F6465D', 'وقف SL');
    }

    // Backtest / Strategy Trade Markers
    if (this.indicators.markers && this.tradeMarkers.length) {
      for (const m of this.tradeMarkers) {
        if (m.index < startIdx || m.index >= endIdx) continue;
        const localIdx = m.index - startIdx;
        const x = xOf(localIdx);
        const y = yOf(m.price);
        ctx.save();
        ctx.fillStyle = m.type === 'buy' ? '#0ECB81' : '#F6465D';
        ctx.beginPath();
        if (m.type === 'buy') {
          ctx.moveTo(x, y + 6);
          ctx.lineTo(x - 5, y + 14);
          ctx.lineTo(x + 5, y + 14);
        } else {
          ctx.moveTo(x, y - 6);
          ctx.lineTo(x - 5, y - 14);
          ctx.lineTo(x + 5, y - 14);
        }
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }

    // Live current price tag
    const last = visible[count - 1];
    const lastY = yOf(last.c);
    const liveColor = last.c >= last.o ? '#0ECB81' : '#F6465D';
    ctx.save();
    ctx.strokeStyle = liveColor;
    ctx.setLineDash([2, 3]);
    ctx.beginPath();
    ctx.moveTo(padLeft, lastY);
    ctx.lineTo(padLeft + plotW, lastY);
    ctx.stroke();
    ctx.fillStyle = liveColor;
    ctx.fillRect(padLeft + plotW + 1, lastY - 8, padRight - 3, 16);
    ctx.fillStyle = '#0B0E11';
    ctx.font = '700 9.5px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(formatPrice(last.c, this.symbol), padLeft + plotW + padRight / 2, lastY + 3);
    ctx.restore();

    // RSI sub-pane
    if (showRsi) {
      const rTop = priceBottom + 10;
      const rBottom = rTop + rsiH - 6;
      const rVals = rsi(closes, 14);
      const yR = (v) => rTop + ((100 - v) / 100) * (rBottom - rTop);

      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      ctx.beginPath();
      ctx.moveTo(padLeft, rTop);
      ctx.lineTo(padLeft + plotW, rTop);
      ctx.stroke();

      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = 'rgba(246,70,93,0.35)';
      ctx.beginPath(); ctx.moveTo(padLeft, yR(70)); ctx.lineTo(padLeft + plotW, yR(70)); ctx.stroke();
      ctx.strokeStyle = 'rgba(14,203,129,0.35)';
      ctx.beginPath(); ctx.moveTo(padLeft, yR(30)); ctx.lineTo(padLeft + plotW, yR(30)); ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = '#6C7684';
      ctx.font = '9.5px "IBM Plex Mono", monospace';
      ctx.textAlign = 'left';
      ctx.fillText('70', padLeft + plotW + 6, yR(70) + 3);
      ctx.fillText('30', padLeft + plotW + 6, yR(30) + 3);

      this._drawLine(rVals, startIdx, count, xOf, yR, '#F0B90B', 1.35);

      const curR = rVals[endIdx - 1];
      ctx.fillStyle = '#9AA4B2';
      ctx.font = '600 9.5px "IBM Plex Mono", monospace';
      ctx.fillText(`RSI(14): ${curR != null ? curR.toFixed(1) : '--'}`, padLeft + 4, rTop + 11);
    }

    // Coach Live Animated Annotation Overlay
    if (this.coachAnnotation) {
      this._drawCoachAnnotation(ctx, visible, xOf, yOf, padLeft, plotW, priceH, padTop);
    }

    // Time Axis
    ctx.fillStyle = '#6C7684';
    ctx.font = '9.5px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    const labelEvery = Math.max(1, Math.floor(count / 5));
    for (let i = 0; i < count; i += labelEvery) {
      const lx = xOf(i);
      if (lx < 22 || lx > padLeft + plotW - 18) continue;
      const d = new Date(visible[i].t);
      const hh = String(d.getHours()).padStart(2, '0');
      const mm = String(d.getMinutes()).padStart(2, '0');
      ctx.fillText(`${hh}:${mm}`, lx, H - 6);
    }

    // Crosshair + OHLC readout
    let activeCandle = last;
    if (this.crosshair && this.crosshair.x >= padLeft && this.crosshair.x <= padLeft + plotW) {
      const idx = Math.max(0, Math.min(count - 1, Math.floor((this.crosshair.x - padLeft) / stepX)));
      activeCandle = visible[idx];
      const cx = xOf(idx);
      const cy = Math.max(padTop, Math.min(priceBottom, this.crosshair.y));
      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,0.28)';
      ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(cx, padTop); ctx.lineTo(cx, priceBottom); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(padLeft, cy); ctx.lineTo(padLeft + plotW, cy); ctx.stroke();
      ctx.restore();
    }

    if (this.readoutEl && activeCandle) {
      const cls = activeCandle.c >= activeCandle.o ? 'pos' : 'neg';
      this.readoutEl.innerHTML =
        `<span>O: <b class="${cls}">${formatPrice(activeCandle.o, this.symbol)}</b></span>` +
        `<span>H: <b class="pos">${formatPrice(activeCandle.h, this.symbol)}</b></span>` +
        `<span>L: <b class="neg">${formatPrice(activeCandle.l, this.symbol)}</b></span>` +
        `<span>C: <b class="${cls}">${formatPrice(activeCandle.c, this.symbol)}</b></span>` +
        `<span>V: <b>${activeCandle.v.toFixed(1)}</b></span>`;
    }
  }

  _drawLine(series, startIdx, count, xOf, yOf, color, lw) {
    const ctx = this.ctx;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = lw;
    ctx.beginPath();
    let started = false;
    for (let i = 0; i < count; i++) {
      const v = series[startIdx + i];
      if (v == null) continue;
      const x = xOf(i);
      const y = yOf(v);
      if (!started) { ctx.moveTo(x, y); started = true; }
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
  }

  _drawCoachAnnotation(ctx, visible, xOf, yOf, padLeft, plotW, priceH, padTop) {
    const ann = this.coachAnnotation;
    const pulse = 0.55 + 0.45 * Math.sin(this.animPhase * 2.2);
    const count = visible.length;
    if (!count) return;
    ctx.save();

    if (ann.type === 'zone_low') {
      const minC = visible.reduce((a, b) => (b.l < a.l ? b : a), visible[0]);
      const y = yOf(minC.l);
      ctx.fillStyle = `rgba(14, 203, 129, ${0.12 + pulse * 0.14})`;
      ctx.fillRect(padLeft, y - 16, plotW, 24);
      ctx.strokeStyle = '#0ECB81';
      ctx.lineWidth = 2;
      ctx.strokeRect(padLeft, y - 16, plotW, 24);
      this._drawCallout(ctx, padLeft + 10, y - 24, ann.label || 'منطقة دعم / سيولة شرائية', '#0ECB81');
    } else if (ann.type === 'zone_high') {
      const maxC = visible.reduce((a, b) => (b.h > a.h ? b : a), visible[0]);
      const y = yOf(maxC.h);
      ctx.fillStyle = `rgba(246, 70, 93, ${0.12 + pulse * 0.14})`;
      ctx.fillRect(padLeft, y - 6, plotW, 24);
      ctx.strokeStyle = '#F6465D';
      ctx.lineWidth = 2;
      ctx.strokeRect(padLeft, y - 6, plotW, 24);
      this._drawCallout(ctx, padLeft + 10, y + 32, ann.label || 'منطقة مقاومة / عرض', '#F6465D');
    } else if (ann.type === 'focus_last') {
      const i = count - 1;
      const x = xOf(i);
      const y = yOf(visible[i].c);
      ctx.strokeStyle = `rgba(240, 185, 11, ${0.4 + pulse * 0.6})`;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(x, y, 18 + pulse * 10, 0, Math.PI * 2);
      ctx.stroke();
      this._drawCallout(ctx, Math.max(padLeft + 12, x - 140), Math.max(padTop + 26, y - 28), ann.label || 'السعر الحالي والشمعة النشطة', '#F0B90B');
    } else if (ann.type === 'rr_box') {
      const last = visible[count - 1];
      const yEntry = yOf(last.c);
      const tpY = Math.max(padTop + 8, yEntry - priceH * 0.28);
      const slY = Math.min(padTop + priceH - 8, yEntry + priceH * 0.14);
      const startX = Math.max(padLeft + plotW * 0.52, xOf(Math.max(0, count - 18)));
      const boxW = padLeft + plotW - startX;
      ctx.fillStyle = `rgba(14, 203, 129, ${0.14 + pulse * 0.08})`;
      ctx.fillRect(startX, tpY, boxW, yEntry - tpY);
      ctx.fillStyle = `rgba(246, 70, 93, ${0.14 + pulse * 0.08})`;
      ctx.fillRect(startX, yEntry, boxW, slY - yEntry);
      ctx.strokeStyle = '#F0B90B';
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(startX, yEntry); ctx.lineTo(startX + boxW, yEntry); ctx.stroke();
      this._drawCallout(ctx, startX + 8, tpY + 18, 'هدف الربح (2x)', '#0ECB81');
      this._drawCallout(ctx, startX + 8, slY - 8, 'وقف الخسارة (1x)', '#F6465D');
    } else if (ann.type === 'arrow_up') {
      const idx = Math.max(2, count - 8);
      const x1 = xOf(idx);
      const y1 = yOf(visible[idx].l) + 12;
      const x2 = xOf(count - 1);
      const y2 = yOf(visible[count - 1].h) - 10;
      ctx.strokeStyle = '#0ECB81';
      ctx.lineWidth = 2.8;
      ctx.setLineDash([6, 4]);
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      ctx.setLineDash([]);
      this._drawCallout(ctx, x1, Math.max(padTop + 26, y2 - 12), ann.label || 'اتجاه صاعد محتمل', '#0ECB81');
    }

    ctx.restore();
  }

  _drawCallout(ctx, x, y, text, color) {
    ctx.font = '700 11.5px Cairo, sans-serif';
    const w = ctx.measureText(text).width + 16;
    const rx = Math.max(8, Math.min(this.width - 74 - w, x));
    ctx.fillStyle = 'rgba(11, 14, 17, 0.92)';
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(rx, y - 16, w, 22, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.textAlign = 'right';
    ctx.fillText(text, rx + w - 8, y - 1);
  }
}

export function drawEquityCurve(canvas, points) {
  if (!canvas || !points || !points.length) return;
  const parent = canvas.parentElement;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const W = parent?.clientWidth || 320;
  const H = parent?.clientHeight || 170;
  canvas.width = Math.floor(W * dpr);
  canvas.height = Math.floor(H * dpr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);

  const minV = Math.min(...points);
  const maxV = Math.max(...points);
  const span = Math.max(maxV - minV, 1);
  const pad = 16;
  const xOf = (i) => pad + (i / Math.max(1, points.length - 1)) * (W - pad * 2);
  const yOf = (v) => pad + ((maxV - v) / span) * (H - pad * 2);

  const isProfit = points[points.length - 1] >= points[0];
  const color = isProfit ? '#0ECB81' : '#F6465D';

  const grad = ctx.createLinearGradient(0, pad, 0, H - pad);
  grad.addColorStop(0, isProfit ? 'rgba(14,203,129,0.28)' : 'rgba(246,70,93,0.28)');
  grad.addColorStop(1, 'rgba(14,203,129,0)');

  ctx.beginPath();
  ctx.moveTo(xOf(0), H - pad);
  points.forEach((p, i) => ctx.lineTo(xOf(i), yOf(p)));
  ctx.lineTo(xOf(points.length - 1), H - pad);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.beginPath();
  points.forEach((p, i) => {
    if (i === 0) ctx.moveTo(xOf(i), yOf(p));
    else ctx.lineTo(xOf(i), yOf(p));
  });
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#9AA4B2';
  ctx.font = '600 10px "IBM Plex Mono", monospace';
  ctx.textAlign = 'left';
  ctx.fillText(`$${maxV.toFixed(0)}`, 8, 13);
  ctx.fillText(`$${minV.toFixed(0)}`, 8, H - 5);
}
