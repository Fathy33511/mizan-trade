import { loadState, saveState, formatPrice, formatUSD, uid, AI_PROVIDER_DEFAULTS, PRESET_SKILLS } from './state.js';
import { MarketFeed, fetchKlines } from './market.js';
import { summarizeSignal } from './indicators.js';
import { TradingChart, drawEquityCurve } from './chart.js';
import { evaluateTradeRisk } from './risk.js';
import { runBacktest } from './backtest.js';
import { SAMPLE_CSV, parseTradeFileText, fileToDataURL, analyzeImagePixels, extractVideoFrames } from './analysis.js';
import { askAI, installSkillFromGitHub } from './ai.js';
import { ACADEMY_LESSONS, speakArabic, stopSpeaking } from './academy.js';
import { addBotLog, openPaperPosition, closePaperPosition, checkPaperPositionsOnTick, calcUnrealizedPnl, evaluateAutoBotOnCandle } from './trading.js';

const state = loadState();
let candles = [];
let lastBacktest = null;
let riskDir = 'long';
let lastRiskResult = null;
let currentMedia = null; // { kind: 'image'|'video'|'file', name, dataUrl?, frames?, text? }
let activeLesson = null;
let lessonStepIdx = 0;
let coachAutoPlaying = false;
let deferredInstallPrompt = null;

const $ = (id) => document.getElementById(id);

function toast(msg) {
  const el = $('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.add('hidden'), 2800);
}

// Initialize Chart & Market Feed
const chart = new TradingChart($('trading-chart'), $('ohlc-readout'));
chart.setIndicators(state.indicators);
if (state.riskOverlay) chart.setRiskOverlay(state.riskOverlay);

const feed = new MarketFeed({
  onStatus(type, label) {
    const dot = $('feed-dot');
    const lbl = $('feed-label');
    if (dot) dot.className = `status-dot ${type === 'live' ? 'live' : 'sim'}`;
    if (lbl) lbl.textContent = label;
  },
  onCandle(nextCandles, isReset, closedBar) {
    candles = nextCandles;
    chart.setData(candles, state.symbol);
    updateTickerAndSignal();
    const lastPrice = candles[candles.length - 1]?.c || 0;
    const tpSlChanged = checkPaperPositionsOnTick(state, state.symbol, lastPrice);
    const botChanged = evaluateAutoBotOnCandle(state, candles, state.symbol, closedBar);
    if (tpSlChanged || botChanged) {
      saveState(state);
      renderTradingPanel();
    } else if (state.paper.positions.length) {
      renderPaperSummaryOnly();
    }
    if (isReset && !$('risk-entry').value) {
      autoFillRiskFromSignal();
    }
  }
});

// PWA Install Prompt
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  $('install-btn')?.classList.remove('hidden');
});

$('install-btn')?.addEventListener('click', async () => {
  if (!deferredInstallPrompt) return;
  deferredInstallPrompt.prompt();
  await deferredInstallPrompt.userChoice;
  deferredInstallPrompt = null;
  $('install-btn')?.classList.add('hidden');
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

// Navigation Tabs
function switchTab(tabId) {
  document.querySelectorAll('.tab-view').forEach((v) => v.classList.remove('active'));
  document.querySelectorAll('.nav-item').forEach((b) => b.classList.remove('active'));
  $(`view-${tabId}`)?.classList.add('active');
  document.querySelector(`.nav-item[data-tab="${tabId}"]`)?.classList.add('active');
  window.scrollTo({ top: 0, behavior: 'instant' });
  if (tabId === 'chart') setTimeout(() => chart.resize(), 40);
  if (tabId === 'risk' && !$('risk-entry').value) autoFillRiskFromSignal();
  if (tabId === 'strategies' && lastBacktest) setTimeout(() => drawEquityCurve($('equity-chart'), lastBacktest.equityCurve), 60);
  if (tabId === 'settings') renderTradingPanel();
}

document.querySelectorAll('.nav-item').forEach((btn) => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

// Sub-Tabs
document.querySelectorAll('.sub-tabs').forEach((bar) => {
  bar.querySelectorAll('.sub-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      const parent = bar.parentElement;
      bar.querySelectorAll('.sub-tab').forEach((t) => t.classList.remove('active'));
      parent.querySelectorAll('.sub-panel').forEach((p) => p.classList.remove('active'));
      tab.classList.add('active');
      $(tab.dataset.sub)?.classList.add('active');
      if (tab.dataset.sub === 'strat-backtest' && lastBacktest) {
        setTimeout(() => drawEquityCurve($('equity-chart'), lastBacktest.equityCurve), 40);
      }
    });
  });
});

// Symbol & Timeframe Controls
$('symbol-select').value = state.symbol;
$('symbol-select').addEventListener('change', (e) => {
  state.symbol = e.target.value;
  $('bt-symbol').value = state.symbol;
  $('bot-symbol').value = state.symbol;
  saveState(state);
  feed.connect(state.symbol, state.timeframe);
});

document.querySelectorAll('.tf-btn').forEach((btn) => {
  btn.classList.toggle('active', btn.dataset.tf === state.timeframe);
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tf-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    state.timeframe = btn.dataset.tf;
    saveState(state);
    feed.connect(state.symbol, state.timeframe);
  });
});

$('btn-chart-zoom-in').addEventListener('click', () => chart.zoom(0.8));
$('btn-chart-zoom-out').addEventListener('click', () => chart.zoom(1.25));
$('btn-chart-reset').addEventListener('click', () => chart.resetView());

// Indicator Chips
document.querySelectorAll('#indicator-chips .chip').forEach((chip) => {
  const key = chip.dataset.ind;
  chip.classList.toggle('active', Boolean(state.indicators[key]));
  chip.addEventListener('click', () => {
    state.indicators[key] = !state.indicators[key];
    chip.classList.toggle('active', state.indicators[key]);
    chart.setIndicators(state.indicators);
    saveState(state);
  });
});

function updateTickerAndSignal() {
  if (!candles.length) return;
  const last = candles[candles.length - 1];
  const ref = candles[Math.max(0, candles.length - 96)] || candles[0];
  const pct = ((last.c - ref.c) / ref.c) * 100;
  let hi = -Infinity;
  let lo = Infinity;
  for (const c of candles.slice(-96)) {
    if (c.h > hi) hi = c.h;
    if (c.l < lo) lo = c.l;
  }

  $('live-price').textContent = formatPrice(last.c, state.symbol);
  const chEl = $('live-change');
  chEl.textContent = `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%`;
  chEl.className = `price-change num ${pct >= 0 ? 'pos' : 'neg'}`;
  $('stat-high').textContent = formatPrice(hi, state.symbol);
  $('stat-low').textContent = formatPrice(lo, state.symbol);

  const sig = summarizeSignal(candles);
  $('stat-rsi').textContent = sig.rsi.toFixed(1);
  const biasEl = $('signal-bias');
  biasEl.textContent = sig.biasLabel;
  biasEl.className = `verdict-pill ${sig.bias === 'long' ? 'good' : (sig.bias === 'short' ? 'bad' : 'neutral')}`;
  $('sig-entry').textContent = formatPrice(sig.entry, state.symbol);
  $('sig-sl').textContent = formatPrice(sig.sl, state.symbol);
  $('sig-tp').textContent = formatPrice(sig.tp1, state.symbol);
  $('sig-rr').textContent = `1 : ${sig.rr.toFixed(1)}`;
  $('sig-note').textContent = sig.note;

  $('home-paper-balance').textContent = formatUSD(state.paper.balance);
  $('home-open-count').textContent = String(state.paper.positions.length);
  const botHome = $('home-bot-state');
  botHome.textContent = state.bot.running ? 'يعمل الآن' : 'متوقف';
  botHome.className = state.bot.running ? 'pos' : 'muted';
}

$('btn-send-to-risk').addEventListener('click', () => {
  autoFillRiskFromSignal();
  switchTab('risk');
});

$('btn-quick-coach').addEventListener('click', () => {
  startLesson(ACADEMY_LESSONS[0]);
});

// ================= RISK CALCULATOR =================
document.querySelectorAll('#risk-dir-toggle .dir-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#risk-dir-toggle .dir-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    riskDir = btn.dataset.dir;
    autoFillRiskFromSignal(riskDir);
  });
});

function autoFillRiskFromSignal(forcedDir = null) {
  if (!candles.length) return;
  const sig = summarizeSignal(candles);
  const dir = forcedDir || sig.dir || 'long';
  riskDir = dir;
  document.querySelectorAll('#risk-dir-toggle .dir-btn').forEach((b) => b.classList.toggle('active', b.dataset.dir === dir));
  const slDist = Math.max(sig.atr * 1.5, sig.entry * 0.005);
  $('risk-balance').value = Math.round(state.paper.balance);
  $('risk-entry').value = Number(sig.entry.toFixed(sig.entry < 10 ? 4 : 2));
  $('risk-sl').value = Number((dir === 'long' ? sig.entry - slDist : sig.entry + slDist).toFixed(sig.entry < 10 ? 4 : 2));
  $('risk-tp1').value = Number((dir === 'long' ? sig.entry + slDist * 2.0 : sig.entry - slDist * 2.0).toFixed(sig.entry < 10 ? 4 : 2));
  $('risk-tp2').value = Number((dir === 'long' ? sig.entry + slDist * 3.2 : sig.entry - slDist * 3.2).toFixed(sig.entry < 10 ? 4 : 2));
  computeAndRenderRisk();
}

function computeAndRenderRisk() {
  const res = evaluateTradeRisk({
    balance: $('risk-balance').value,
    riskPct: $('risk-percent').value,
    leverage: $('risk-leverage').value,
    feePct: $('risk-fee').value,
    dir: riskDir,
    entry: $('risk-entry').value,
    sl: $('risk-sl').value,
    tp1: $('risk-tp1').value,
    tp2: $('risk-tp2').value
  });
  const warnBox = $('risk-warnings');
  if (!res.valid) {
    lastRiskResult = null;
    $('risk-verdict-badge').textContent = 'بيانات غير مكتملة';
    $('risk-verdict-badge').className = 'verdict-pill bad';
    warnBox.innerHTML = `<div class="warn-item">${res.error}</div>`;
    return;
  }
  lastRiskResult = res;
  $('risk-verdict-badge').textContent = res.verdictLabel;
  $('risk-verdict-badge').className = `verdict-pill ${res.verdict}`;
  $('res-pos-size').textContent = formatUSD(res.posSize);
  $('res-qty').textContent = res.qty.toFixed(res.entry < 10 ? 2 : 4);
  $('res-margin').textContent = formatUSD(res.margin);
  $('res-rr').textContent = `1 : ${res.rr1.toFixed(2)}`;
  $('res-liq').textContent = formatPrice(res.liqPrice, state.symbol);
  $('res-breakeven').textContent = `${res.breakevenWinRate.toFixed(1)}%`;

  $('sc-best-val').textContent = `${formatUSD(res.bestPnl, true)} (${res.bestPct >= 0 ? '+' : ''}${res.bestPct.toFixed(2)}%)`;
  $('sc-base-val').textContent = `${formatUSD(res.basePnl, true)} (${res.basePct >= 0 ? '+' : ''}${res.basePct.toFixed(2)}%)`;
  $('sc-worst-val').textContent = `${formatUSD(res.worstPnl, true)} (${res.worstPct.toFixed(2)}%)`;

  warnBox.innerHTML = res.warnings.length
    ? res.warnings.map((w) => `<div class="warn-item">⚠ ${w}</div>`).join('')
    : '<div class="warn-item ok">✓ الصفقة مطابقة لمعايير إدارة المخاطرة الأساسية.</div>';
}

$('risk-fill-live').addEventListener('click', () => {
  if (!candles.length) return;
  const p = candles[candles.length - 1].c;
  $('risk-entry').value = Number(p.toFixed(p < 10 ? 4 : 2));
  computeAndRenderRisk();
});
$('btn-risk-auto-fill').addEventListener('click', () => { autoFillRiskFromSignal(riskDir); toast('تم اقتراح نقاط دخول آمنة وفق ATR.'); });
$('btn-risk-calc').addEventListener('click', computeAndRenderRisk);
['risk-balance', 'risk-percent', 'risk-leverage', 'risk-fee', 'risk-entry', 'risk-sl', 'risk-tp1', 'risk-tp2'].forEach((id) => {
  $(id)?.addEventListener('input', computeAndRenderRisk);
});

$('btn-show-on-chart').addEventListener('click', () => {
  if (!lastRiskResult) computeAndRenderRisk();
  if (!lastRiskResult) return toast('أدخل أرقام الصفقة أولاً.');
  state.riskOverlay = { entry: lastRiskResult.entry, sl: lastRiskResult.sl, tp1: lastRiskResult.tp1 };
  state.indicators.riskOverlay = true;
  chart.setRiskOverlay(state.riskOverlay);
  chart.setIndicators(state.indicators);
  document.querySelector('#indicator-chips .chip[data-ind="riskOverlay"]')?.classList.add('active');
  saveState(state);
  switchTab('chart');
  toast('تم رسم خط الدخول والوقف والهدف على الشارت.');
});

$('btn-exec-paper').addEventListener('click', () => {
  if (!lastRiskResult) computeAndRenderRisk();
  if (!lastRiskResult) return toast('راجع أرقام الصفقة أولاً.');
  openPaperPosition(state, {
    symbol: state.symbol,
    dir: lastRiskResult.dir,
    entry: lastRiskResult.entry,
    sl: lastRiskResult.sl,
    tp: lastRiskResult.tp1,
    qty: lastRiskResult.qty,
    source: 'حاسبة المخاطرة'
  });
  saveState(state);
  renderTradingPanel();
  updateTickerAndSignal();
  toast('تم تنفيذ الصفقة التجريبية بنجاح!');
});

// ================= STRATEGIES & BACKTEST =================
const ENGINE_NAMES = {
  ema_cross: 'تقاطع EMA',
  rsi_reversion: 'ارتداد RSI',
  bb_breakout: 'اختراق بولينجر',
  macd_trend: 'زخم MACD',
  sr_bounce: 'دعوم ومقاومات',
  smc_sweep: 'سحب سيولة SMC'
};

function renderStrategies() {
  const list = $('strategies-list');
  const btSel = $('bt-strategy');
  const botSel = $('bot-strategy');

  list.innerHTML = state.strategies.map((s) => `
    <div class="list-card">
      <div class="list-card-head">
        <div>
          <h4>${s.name}</h4>
          <p>${s.notes || ''}</p>
        </div>
        <label class="switch" title="تفعيل/تعطيل">
          <input type="checkbox" data-toggle-strat="${s.id}" ${s.enabled ? 'checked' : ''} />
          <span class="slider"></span>
        </label>
      </div>
      <div class="tag-row">
        <span class="tag gold">${ENGINE_NAMES[s.engine] || s.engine}</span>
        <span class="tag">فريم ${s.tf}</span>
        <span class="tag">SL: ${s.slAtr}x ATR</span>
        <span class="tag bull">R:R 1:${s.rr}</span>
      </div>
      <div class="btn-row">
        <button class="btn secondary sm" data-bt-strat="${s.id}">تشغيل باك تيست</button>
        ${!s.builtin ? `<button class="btn danger sm" data-del-strat="${s.id}">حذف</button>` : ''}
      </div>
    </div>
  `).join('');

  const opts = state.strategies.map((s) => `<option value="${s.id}">${s.name}</option>`).join('');
  btSel.innerHTML = opts;
  botSel.innerHTML = opts;
  if (state.bot.strategyId) botSel.value = state.bot.strategyId;

  list.querySelectorAll('[data-toggle-strat]').forEach((chk) => {
    chk.addEventListener('change', () => {
      const st = state.strategies.find((x) => x.id === chk.dataset.toggleStrat);
      if (st) { st.enabled = chk.checked; saveState(state); }
    });
  });

  list.querySelectorAll('[data-bt-strat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      $('bt-strategy').value = btn.dataset.btStrat;
      document.querySelector('[data-sub="strat-backtest"]')?.click();
      executeBacktest();
    });
  });

  list.querySelectorAll('[data-del-strat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.strategies = state.strategies.filter((x) => x.id !== btn.dataset.delStrat);
      saveState(state);
      renderStrategies();
      toast('تم حذف الاستراتيجية.');
    });
  });
}

$('btn-save-strategy').addEventListener('click', () => {
  const name = $('sb-name').value.trim();
  if (!name) return toast('اكتب اسم الاستراتيجية أولاً.');
  const strat = {
    id: uid('strat'),
    name,
    engine: $('sb-engine').value,
    tf: $('sb-tf').value,
    slAtr: Number($('sb-sl-atr').value) || 1.5,
    rr: Number($('sb-rr').value) || 2.0,
    fast: Number($('sb-fast').value) || 14,
    slow: Number($('sb-slow').value) || 30,
    notes: $('sb-notes').value.trim(),
    enabled: true,
    builtin: false
  };
  state.strategies.unshift(strat);
  saveState(state);
  renderStrategies();
  $('sb-name').value = '';
  $('sb-notes').value = '';
  toast('تم حفظ وتفعيل الاستراتيجية!');
  document.querySelector('[data-sub="strat-lib"]')?.click();
});

async function executeBacktest() {
  const btn = $('btn-run-backtest');
  btn.disabled = true;
  btn.textContent = 'جاري الاختبار...';
  try {
    const strat = state.strategies.find((s) => s.id === $('bt-strategy').value) || state.strategies[0];
    const sym = $('bt-symbol').value;
    const tf = $('bt-tf').value;
    const limit = Number($('bt-limit').value) || 400;
    const { candles: hist } = await fetchKlines(sym, tf, limit);
    const res = runBacktest(hist, strat, {
      capital: $('bt-capital').value,
      riskPct: $('bt-risk').value
    });
    lastBacktest = { ...res, candles: hist, symbol: sym, tf };

    $('bt-results-card').classList.remove('hidden');
    const verdict = $('bt-verdict');
    verdict.textContent = res.netPnl >= 0 ? 'مربحة تاريخياً' : 'تحتاج تحسين';
    verdict.className = `verdict-pill ${res.netPnl >= 0 ? 'good' : 'bad'}`;

    const pnlEl = $('bt-pnl');
    pnlEl.textContent = `${formatUSD(res.netPnl, true)} (${res.netPct >= 0 ? '+' : ''}${res.netPct.toFixed(1)}%)`;
    pnlEl.className = `num ${res.netPnl >= 0 ? 'pos' : 'neg'}`;
    $('bt-winrate').textContent = `${res.winRate.toFixed(1)}% (${res.wins}/${res.totalTrades})`;
    $('bt-pf').textContent = res.profitFactor.toFixed(2);
    $('bt-dd').textContent = `-${res.maxDD.toFixed(2)}%`;
    $('bt-trades-count').textContent = String(res.totalTrades);
    $('bt-best-worst').textContent = `${formatUSD(res.bestTrade, true)} / ${formatUSD(res.worstTrade, true)}`;

    drawEquityCurve($('equity-chart'), res.equityCurve);

    $('bt-trades-body').innerHTML = res.trades.slice(-20).reverse().map((t, idx) => `
      <tr>
        <td class="num">${res.trades.length - idx}</td>
        <td class="${t.dir === 'long' ? 'pos' : 'neg'}">${t.dir === 'long' ? 'شراء' : 'بيع'}</td>
        <td class="num">${formatPrice(t.entry, sym)}</td>
        <td class="num">${formatPrice(t.exit, sym)}</td>
        <td>${t.reason}</td>
        <td class="num ${t.pnl >= 0 ? 'pos' : 'neg'}">${formatUSD(t.pnl, true)}</td>
      </tr>
    `).join('');
  } finally {
    btn.disabled = false;
    btn.textContent = 'تشغيل الباك تيست';
  }
}

$('btn-run-backtest').addEventListener('click', executeBacktest);
$('btn-bt-to-chart').addEventListener('click', () => {
  if (!lastBacktest) return toast('شغّل الباك تيست أولاً.');
  candles = lastBacktest.candles;
  state.symbol = lastBacktest.symbol;
  state.timeframe = lastBacktest.tf;
  state.indicators.markers = true;
  $('symbol-select').value = state.symbol;
  chart.setData(candles, state.symbol);
  chart.setMarkers(lastBacktest.markers);
  chart.setIndicators(state.indicators);
  document.querySelector('#indicator-chips .chip[data-ind="markers"]')?.classList.add('active');
  switchTab('chart');
  toast('تم عرض إشارات الصفقات على الشارت.');
});

// ================= MULTIMODAL FILE / IMAGE / VIDEO ANALYZER =================
$('media-input').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const preview = $('media-preview');
  preview.classList.remove('hidden');

  if (file.type.startsWith('image/')) {
    const dataUrl = await fileToDataURL(file);
    currentMedia = { kind: 'image', name: file.name, dataUrl };
    preview.innerHTML = `<img src="${dataUrl}" alt="${file.name}" /><span class="sub">صورة جاهزة للتحليل: ${file.name}</span>`;
  } else if (file.type.startsWith('video/')) {
    preview.innerHTML = `<span class="sub">جاري استخراج لقطات مفتاحية من الفيديو (${file.name})...</span>`;
    try {
      const { duration, frames } = await extractVideoFrames(file, 4);
      currentMedia = { kind: 'video', name: file.name, duration, frames };
      preview.innerHTML = `
        <div class="frames-grid">${frames.map((f) => `<img src="${f.dataUrl}" title="${f.time.toFixed(1)}s" />`).join('')}</div>
        <span class="sub">تم استخراج 4 لقطات من فيديو مدته ${duration.toFixed(1)} ثانية.</span>
      `;
    } catch (err) {
      preview.innerHTML = `<span class="neg">${err.message}</span>`;
    }
  } else {
    const text = await file.text();
    currentMedia = { kind: 'file', name: file.name, text };
    preview.innerHTML = `<span class="sub">ملف جاهز للتحليل الفوري: <b>${file.name}</b> (${text.length.toLocaleString()} حرف)</span>`;
  }
});

$('btn-load-sample-csv').addEventListener('click', () => {
  currentMedia = { kind: 'file', name: 'sample_trades.csv', text: SAMPLE_CSV };
  const preview = $('media-preview');
  preview.classList.remove('hidden');
  preview.innerHTML = `<span class="sub">تم تحميل ملف صفقات تجريبي: <b>sample_trades.csv</b> (8 صفقات).</span>`;
  runMediaAnalysis();
});

$('btn-clear-analysis').addEventListener('click', () => {
  currentMedia = null;
  $('media-input').value = '';
  $('media-preview').classList.add('hidden');
  $('analysis-output-card').classList.add('hidden');
});

async function runMediaAnalysis() {
  if (!currentMedia) return toast('اختر صورة أو فيديو أو ملف صفقات أولاً.');
  const outCard = $('analysis-output-card');
  const statsEl = $('analysis-stats');
  const eqWrap = $('analysis-equity-wrap');
  const scEl = $('analysis-scenarios');
  const txtEl = $('analysis-text');
  const badge = $('analysis-badge');
  const q = $('analysis-question').value.trim() || 'حلل المحتوى وحدد المكسب والخسارة وأفضل وأسوأ سيناريو قبل الدخول.';

  outCard.classList.remove('hidden');
  statsEl.classList.add('hidden');
  eqWrap.classList.add('hidden');
  scEl.classList.add('hidden');
  badge.textContent = 'جاري التحليل...';
  badge.className = 'verdict-pill warn';
  txtEl.textContent = 'جاري فحص البيانات...';

  if (currentMedia.kind === 'file') {
    const parsed = parseTradeFileText(currentMedia.text, currentMedia.name);
    if (parsed && parsed.kind === 'trades') {
      badge.textContent = parsed.net >= 0 ? 'ملف رابح' : 'ملف خاسر';
      badge.className = `verdict-pill ${parsed.net >= 0 ? 'good' : 'bad'}`;
      statsEl.classList.remove('hidden');
      statsEl.innerHTML = `
        <div class="metric-box"><span class="label">صافي الربح/الخسارة</span><strong class="num ${parsed.net >= 0 ? 'pos' : 'neg'}">${formatUSD(parsed.net, true)}</strong></div>
        <div class="metric-box"><span class="label">نسبة النجاح</span><strong class="num">${parsed.winRate.toFixed(1)}% (${parsed.wins}/${parsed.count})</strong></div>
        <div class="metric-box"><span class="label">معامل الربحية (PF)</span><strong class="num gold">${parsed.pf.toFixed(2)}</strong></div>
        <div class="metric-box"><span class="label">أقصى تراجع (DD)</span><strong class="num neg">-${parsed.maxDD.toFixed(2)}%</strong></div>
        <div class="metric-box"><span class="label">متوسط الربح / الخسارة</span><strong class="num">${formatUSD(parsed.avgWin, true)} / ${formatUSD(parsed.avgLoss, true)}</strong></div>
        <div class="metric-box"><span class="label">التوقع الرياضي للصفقة</span><strong class="num ${parsed.expectancy >= 0 ? 'pos' : 'neg'}">${formatUSD(parsed.expectancy, true)}</strong></div>
      `;
      eqWrap.classList.remove('hidden');
      drawEquityCurve($('analysis-equity-chart'), parsed.equityCurve);

      scEl.classList.remove('hidden');
      scEl.innerHTML = `
        <div class="scenario best"><div class="sc-head"><strong>أفضل سيناريو للصفقة القادمة</strong><span class="num pos">${formatUSD(parsed.best, true)}</span></div><p>وفق أفضل أداء مسجل داخل الملف.</p></div>
        <div class="scenario base"><div class="sc-head"><strong>السيناريو المرجّح (Expectancy)</strong><span class="num gold">${formatUSD(parsed.expectancy, true)}</span></div><p>متوسط العائد المتوقع لكل صفقة بنفس الانضباط.</p></div>
        <div class="scenario worst"><div class="sc-head"><strong>أسوأ سيناريو محتمل</strong><span class="num neg">${formatUSD(parsed.worst, true)}</span></div><p>التزم بوقف الخسارة لمنع تجاوز هذه القيمة.</p></div>
      `;

      const aiSummary = state.aiConfig.provider !== 'local'
        ? await askAI({ prompt: `حلل نتائج ملف الصفقات التالي وأعطني توصيات عملية:\nNet=${parsed.net.toFixed(2)}, WinRate=${parsed.winRate.toFixed(1)}%, PF=${parsed.pf.toFixed(2)}, MaxDD=${parsed.maxDD.toFixed(2)}%, Best=${parsed.best}, Worst=${parsed.worst}\n${q}`, state, candles })
        : `تحليل فوري للملف (${currentMedia.name}):\n• تم قراءة ${parsed.count} صفقة (${parsed.wins} رابحة / ${parsed.losses} خاسرة).\n• التقييم: ${parsed.pf >= 1.5 ? 'أداء ممتاز ومتوازن — حافظ على إدارة المخاطرة.' : (parsed.pf >= 1 ? 'أداء مقبول لكن يمكن تحسين نقطة الخروج وزيادة نسبة العائد.' : 'نسبة الخسارة مرتفعة — راجع الصفقات الخاسرة وتجنب الدخول ضد الاتجاه.')}`;
      txtEl.textContent = aiSummary;
      return;
    }

    if (parsed && parsed.kind === 'ohlc') {
      badge.textContent = 'بيانات OHLC';
      badge.className = 'verdict-pill good';
      scEl.classList.remove('hidden');
      scEl.innerHTML = `
        <div class="scenario best"><div class="sc-head"><strong>أفضل سيناريو سعري</strong><span class="num pos">${parsed.bestScenario.toFixed(2)}</span></div><p>هدف صعودي وفق تقلبات البيانات التاريخية بالملف.</p></div>
        <div class="scenario worst"><div class="sc-head"><strong>أسوأ سيناريو سعري</strong><span class="num neg">${parsed.worstScenario.toFixed(2)}</span></div><p>منطقة خطر محتملة عند ارتداد التقلب للأسفل.</p></div>
      `;
      txtEl.textContent = parsed.summary;
      return;
    }

    // Generic text file
    const reply = await askAI({ prompt: `${q}\n\nمحتوى الملف (${currentMedia.name}):\n${currentMedia.text.slice(0, 4500)}`, state, candles });
    badge.textContent = 'تم التحليل';
    badge.className = 'verdict-pill good';
    txtEl.textContent = reply;
    return;
  }

  if (currentMedia.kind === 'image') {
    const px = await analyzeImagePixels(currentMedia.dataUrl);
    const localNote = px
      ? `فحص لوني سريع للصورة (${px.width}×${px.height}): شموع صاعدة ≈ ${px.bullPct.toFixed(0)}% | هابطة ≈ ${px.bearPct.toFixed(0)}% (${px.bias}).\n\n`
      : '';
    const reply = await askAI({ prompt: `${q}\n(صورة شارت مرفوعة باسم ${currentMedia.name})`, state, candles, images: [currentMedia.dataUrl] });
    badge.textContent = px?.bias || 'تم التحليل';
    badge.className = `verdict-pill ${px && px.bullPct > 55 ? 'good' : (px && px.bullPct < 45 ? 'bad' : 'warn')}`;
    txtEl.textContent = localNote + reply;
    return;
  }

  if (currentMedia.kind === 'video') {
    const imgs = (currentMedia.frames || []).map((f) => f.dataUrl);
    const reply = await askAI({ prompt: `${q}\n(هذه 4 لقطات متتابعة من فيديو تداول مدته ${currentMedia.duration?.toFixed(1)} ثانية). اشرح التغير السعري والاتجاه وأفضل وأسوأ سيناريو.`, state, candles, images: imgs });
    badge.textContent = 'تم تحليل الفيديو';
    badge.className = 'verdict-pill good';
    txtEl.textContent = `تم فحص 4 لقطات من الفيديو (${currentMedia.name}).\n\n${reply}`;
  }
}

$('btn-run-analysis').addEventListener('click', runMediaAnalysis);

// ================= AI CHAT =================
function renderChat() {
  const log = $('chat-log');
  log.innerHTML = (state.chat || []).map((m) => `<div class="msg ${m.role}">${m.text.replace(/</g, '&lt;')}</div>`).join('');
  log.scrollTop = log.scrollHeight;
  const def = AI_PROVIDER_DEFAULTS[state.aiConfig.provider] || {};
  $('active-model-label').textContent = state.aiConfig.provider === 'local'
    ? 'المحرك المحلي (مجاني وبلا حدود)'
    : `${def.label || state.aiConfig.provider} • ${state.aiConfig.model || def.model}`;
  $('active-skills-count').textContent = `${state.skills.filter((s) => s.enabled).length} مهارة مفعلة`;
}

async function sendChatMessage(text) {
  const msg = text.trim();
  if (!msg) return;
  state.chat.push({ role: 'user', text: msg });
  renderChat();
  $('chat-input').value = '';
  const pendingIdx = state.chat.push({ role: 'assistant', text: 'جاري التحليل...' }) - 1;
  renderChat();
  const reply = await askAI({ prompt: msg, state, candles });
  state.chat[pendingIdx] = { role: 'assistant', text: reply };
  saveState(state);
  renderChat();
}

$('chat-form').addEventListener('submit', (e) => {
  e.preventDefault();
  sendChatMessage($('chat-input').value);
});
document.querySelectorAll('.quick-prompts .chip').forEach((c) => {
  c.addEventListener('click', () => sendChatMessage(c.dataset.prompt));
});

// ================= INTERACTIVE VOICE ACADEMY =================
function renderAcademy() {
  const list = $('academy-list');
  list.innerHTML = ACADEMY_LESSONS.map((l) => `
    <div class="list-card">
      <div class="list-card-head">
        <div>
          <h4>${l.title}</h4>
          <p>${l.summary}</p>
        </div>
        <span class="tag gold">${l.duration}</span>
      </div>
      <div class="tag-row">
        <span class="tag">${l.level}</span>
        <span class="tag bull">شرح بالصوت + حركة على الشارت</span>
      </div>
      <div class="btn-row">
        <button class="btn primary sm" data-start-lesson="${l.id}">ابدأ الدرس على الشارت</button>
        <button class="btn secondary sm" data-quiz-lesson="${l.id}">اختبار عملي</button>
      </div>
    </div>
  `).join('');

  list.querySelectorAll('[data-start-lesson]').forEach((b) => {
    b.addEventListener('click', () => {
      const lesson = ACADEMY_LESSONS.find((x) => x.id === b.dataset.startLesson);
      if (lesson) startLesson(lesson);
    });
  });
  list.querySelectorAll('[data-quiz-lesson]').forEach((b) => {
    b.addEventListener('click', () => {
      const lesson = ACADEMY_LESSONS.find((x) => x.id === b.dataset.quizLesson);
      if (lesson) openQuiz(lesson);
    });
  });
}

function startLesson(lesson) {
  activeLesson = lesson;
  lessonStepIdx = 0;
  coachAutoPlaying = false;
  switchTab('chart');
  $('coach-overlay').classList.remove('hidden');
  $('coach-lesson-title').textContent = lesson.title;
  renderLessonStep(false);
}

function renderLessonStep(autoSpeak = false) {
  if (!activeLesson) return;
  const step = activeLesson.steps[lessonStepIdx];
  const total = activeLesson.steps.length;
  $('coach-subtitle').textContent = step.text;
  $('coach-step-counter').textContent = `${lessonStepIdx + 1}/${total}`;
  $('coach-progress-fill').style.width = `${((lessonStepIdx + 1) / total) * 100}%`;
  chart.setCoachAnnotation(step.annotation);
  if (autoSpeak) {
    const rate = Number($('coach-speed').value) || 1;
    speakArabic(step.text, rate, () => {
      if (coachAutoPlaying && activeLesson && lessonStepIdx < total - 1) {
        lessonStepIdx++;
        renderLessonStep(true);
      } else if (coachAutoPlaying) {
        coachAutoPlaying = false;
        $('coach-play').textContent = '▶ إعادة بالصوت';
      }
    });
  }
}

$('coach-play').addEventListener('click', () => {
  if (!activeLesson) return;
  if (coachAutoPlaying) {
    coachAutoPlaying = false;
    stopSpeaking();
    $('coach-play').textContent = '▶ تشغيل بالصوت';
  } else {
    coachAutoPlaying = true;
    $('coach-play').textContent = '⏸ إيقاف الصوت';
    renderLessonStep(true);
  }
});
$('coach-next').addEventListener('click', () => {
  if (!activeLesson) return;
  stopSpeaking();
  if (lessonStepIdx < activeLesson.steps.length - 1) {
    lessonStepIdx++;
    renderLessonStep(coachAutoPlaying);
  }
});
$('coach-prev').addEventListener('click', () => {
  if (!activeLesson) return;
  stopSpeaking();
  if (lessonStepIdx > 0) {
    lessonStepIdx--;
    renderLessonStep(coachAutoPlaying);
  }
});
$('coach-close').addEventListener('click', () => {
  coachAutoPlaying = false;
  stopSpeaking();
  activeLesson = null;
  chart.setCoachAnnotation(null);
  $('coach-overlay').classList.add('hidden');
});

function openQuiz(lesson) {
  const card = $('quiz-card');
  card.classList.remove('hidden');
  $('quiz-question').textContent = lesson.quiz.q;
  $('quiz-feedback').textContent = '';
  $('quiz-badge').textContent = lesson.title.split('.')[0];
  $('quiz-badge').className = 'verdict-pill neutral';
  const box = $('quiz-options');
  box.innerHTML = lesson.quiz.options.map((o, i) => `<button class="quiz-opt" data-idx="${i}">${o}</button>`).join('');
  box.querySelectorAll('.quiz-opt').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.idx);
      const ok = idx === lesson.quiz.correct;
      btn.classList.add(ok ? 'correct' : 'wrong');
      if (!ok) box.querySelector(`[data-idx="${lesson.quiz.correct}"]`)?.classList.add('correct');
      $('quiz-feedback').textContent = `${ok ? '✅ إجابة صحيحة! ' : '❌ غير دقيقة. '}${lesson.quiz.explain}`;
      $('quiz-badge').textContent = ok ? 'ممتاز' : 'راجع الشرح';
      $('quiz-badge').className = `verdict-pill ${ok ? 'good' : 'bad'}`;
    });
  });
  card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

// ================= AUTO-TRADING BOT & PAPER ACCOUNT =================
function renderPaperSummaryOnly() {
  const livePrice = candles[candles.length - 1]?.c || 0;
  const upnl = calcUnrealizedPnl(state, state.symbol, livePrice);
  $('paper-balance').textContent = formatUSD(state.paper.balance);
  const upEl = $('paper-upnl');
  upEl.textContent = formatUSD(upnl, true);
  upEl.className = `num ${upnl >= 0 ? 'pos' : 'neg'}`;
  const rpEl = $('paper-rpnl');
  rpEl.textContent = formatUSD(state.paper.realizedPnl, true);
  rpEl.className = `num ${state.paper.realizedPnl >= 0 ? 'pos' : 'neg'}`;
  $('home-paper-balance').textContent = formatUSD(state.paper.balance);
  $('home-open-count').textContent = String(state.paper.positions.length);
}

function renderTradingPanel() {
  renderPaperSummaryOnly();
  const pill = $('bot-status-pill');
  pill.textContent = state.bot.running ? 'يعمل الآن ●' : 'متوقف';
  pill.className = `verdict-pill ${state.bot.running ? 'good' : 'neutral'}`;
  $('btn-bot-toggle').textContent = state.bot.running ? '⏸ إيقاف التداول الآلي' : '▶ تشغيل التداول الآلي';
  $('bot-mode').value = state.bot.mode;
  $('bot-symbol').value = state.bot.symbol;
  $('bot-risk').value = state.bot.riskPct;
  $('bot-max-dd').value = state.bot.maxDailyLossPct;
  $('bot-max-open').value = state.bot.maxOpen;

  const posBox = $('open-positions-list');
  const livePrice = candles[candles.length - 1]?.c || 0;
  if (!state.paper.positions.length) {
    posBox.innerHTML = '<p class="sub">لا توجد صفقات مفتوحة حالياً. نفّذ صفقة من تبويب "المخاطرة" أو شغّل البوت الآلي.</p>';
  } else {
    posBox.innerHTML = state.paper.positions.map((p) => {
      const px = p.symbol === state.symbol ? livePrice : p.entry;
      const pnl = p.dir === 'long' ? (px - p.entry) * p.qty : (p.entry - px) * p.qty;
      return `
        <div class="list-card">
          <div class="list-card-head">
            <div>
              <h4>${p.symbol} • <span class="${p.dir === 'long' ? 'pos' : 'neg'}">${p.dir === 'long' ? 'شراء Long' : 'بيع Short'}</span></h4>
              <p class="num">دخول: ${formatPrice(p.entry, p.symbol)} | SL: ${formatPrice(p.sl, p.symbol)} | TP: ${formatPrice(p.tp, p.symbol)}</p>
            </div>
            <strong class="num ${pnl >= 0 ? 'pos' : 'neg'}">${formatUSD(pnl, true)}</strong>
          </div>
          <div class="btn-row">
            <button class="btn secondary sm" data-close-pos="${p.id}">إغلاق الصفقة الآن</button>
          </div>
        </div>
      `;
    }).join('');
    posBox.querySelectorAll('[data-close-pos]').forEach((b) => {
      b.addEventListener('click', () => {
        const px = candles[candles.length - 1]?.c || 0;
        closePaperPosition(state, b.dataset.closePos, px, 'إغلاق يدوي');
        saveState(state);
        renderTradingPanel();
      });
    });
  }

  $('bot-log').innerHTML = (state.bot.logs?.length
    ? state.bot.logs.map((l) => `<div>${l}</div>`).join('')
    : '<div>[جاهز] لم يتم تسجيل عمليات بعد.</div>');
}

$('btn-bot-toggle').addEventListener('click', () => {
  state.bot.mode = $('bot-mode').value;
  state.bot.strategyId = $('bot-strategy').value;
  state.bot.symbol = $('bot-symbol').value;
  state.bot.riskPct = Number($('bot-risk').value) || 1;
  state.bot.maxDailyLossPct = Number($('bot-max-dd').value) || 4;
  state.bot.maxOpen = Number($('bot-max-open').value) || 3;
  state.bot.running = !state.bot.running;
  addBotLog(state, state.bot.running ? `تم تشغيل البوت (${state.bot.mode}) على ${state.bot.symbol}` : 'تم إيقاف البوت يدوياً.');
  saveState(state);
  renderTradingPanel();
  updateTickerAndSignal();
  toast(state.bot.running ? 'البوت الآلي يعمل الآن ويراقب الشموع الحية.' : 'تم إيقاف البوت الآلي.');
});

$('btn-kill-switch').addEventListener('click', () => {
  state.bot.running = false;
  const px = candles[candles.length - 1]?.c || 0;
  for (const p of [...state.paper.positions]) closePaperPosition(state, p.id, px, 'إيقاف طوارئ');
  addBotLog(state, '🚨 تم تفعيل إيقاف الطوارئ وإغلاق جميع الصفقات المفتوحة.');
  saveState(state);
  renderTradingPanel();
  updateTickerAndSignal();
  toast('تم إيقاف البوت وإغلاق جميع الصفقات.');
});

$('btn-reset-paper').addEventListener('click', () => {
  state.paper = { balance: 10000, realizedPnl: 0, positions: [], history: [] };
  addBotLog(state, 'إعادة تعيين الحساب التجريبي إلى $10,000.');
  saveState(state);
  renderTradingPanel();
  toast('تمت إعادة تعيين الحساب التجريبي.');
});

// ================= BROKERS =================
$('broker-platform').value = state.brokerConfig.platform;
$('broker-env').value = state.brokerConfig.env;
$('broker-key').value = state.brokerConfig.apiKey;
$('broker-secret').value = state.brokerConfig.apiSecret;
$('broker-bridge-url').value = state.brokerConfig.bridgeUrl;

$('btn-save-broker').addEventListener('click', () => {
  state.brokerConfig = {
    platform: $('broker-platform').value,
    env: $('broker-env').value,
    apiKey: $('broker-key').value.trim(),
    apiSecret: $('broker-secret').value.trim(),
    bridgeUrl: $('broker-bridge-url').value.trim()
  };
  saveState(state);
  $('broker-status-msg').textContent = `✓ تم حفظ إعدادات ${state.brokerConfig.platform} محلياً على جهازك (${state.brokerConfig.env}).`;
  toast('تم حفظ إعدادات المنصة.');
});

$('btn-test-broker').addEventListener('click', async () => {
  const url = $('broker-bridge-url').value.trim().replace(/\/$/, '');
  const msg = $('broker-status-msg');
  msg.textContent = 'جاري فحص الجسر...';
  try {
    const r = await fetch(`${url}/health`);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    msg.textContent = '✅ الاتصال بجسر التنفيذ المحلي ناجح وجاهز للأوامر.';
  } catch {
    msg.textContent = '⚠ الجسر المحلي غير متصل الآن. يمكنك المتابعة بوضع Paper Trading أو تشغيل `node bridge/server.js` على جهازك.';
  }
});

// ================= AI MODELS =================
function loadAiForm() {
  $('ai-provider').value = state.aiConfig.provider;
  $('ai-model').value = state.aiConfig.model || '';
  $('ai-endpoint').value = state.aiConfig.endpoint || '';
  $('ai-apikey').value = state.aiConfig.apiKey || '';
  $('ai-temp').value = state.aiConfig.temperature ?? 0.25;
  $('ai-max-tokens').value = state.aiConfig.maxTokens ?? 1500;
}

$('ai-provider').addEventListener('change', () => {
  const p = $('ai-provider').value;
  const def = AI_PROVIDER_DEFAULTS[p] || {};
  $('ai-model').value = def.model || '';
  $('ai-endpoint').value = def.endpoint || '';
});

$('btn-save-ai').addEventListener('click', () => {
  state.aiConfig = {
    provider: $('ai-provider').value,
    model: $('ai-model').value.trim(),
    endpoint: $('ai-endpoint').value.trim(),
    apiKey: $('ai-apikey').value.trim(),
    temperature: Number($('ai-temp').value) || 0.25,
    maxTokens: Number($('ai-max-tokens').value) || 1500
  };
  saveState(state);
  renderChat();
  $('ai-status-msg').textContent = `✓ تم تفعيل النموذج: ${state.aiConfig.provider} (${state.aiConfig.model || 'افتراضي'}).`;
  toast('تم حفظ إعدادات نموذج AI.');
});

$('btn-test-ai').addEventListener('click', async () => {
  $('btn-save-ai').click();
  $('ai-status-msg').textContent = 'جاري اختبار الرد...';
  const reply = await askAI({ prompt: 'اكتب جملة واحدة قصيرة تؤكد نجاح الاتصال.', state, candles });
  $('ai-status-msg').textContent = `رد النموذج: ${reply.slice(0, 160)}`;
});

// ================= GITHUB SKILLS =================
function renderSkills() {
  const box = $('installed-skills-list');
  box.innerHTML = state.skills.map((s) => `
    <div class="list-card">
      <div class="list-card-head">
        <div>
          <h4>${s.name}</h4>
          <span class="tag gold">${s.source}</span>
        </div>
        <label class="switch">
          <input type="checkbox" data-toggle-skill="${s.id}" ${s.enabled ? 'checked' : ''} />
          <span class="slider"></span>
        </label>
      </div>
      <p>${s.content.slice(0, 220)}${s.content.length > 220 ? '...' : ''}</p>
      <div class="btn-row">
        <button class="btn danger sm" data-del-skill="${s.id}">إزالة المهارة</button>
      </div>
    </div>
  `).join('');

  box.querySelectorAll('[data-toggle-skill]').forEach((chk) => {
    chk.addEventListener('change', () => {
      const sk = state.skills.find((x) => x.id === chk.dataset.toggleSkill);
      if (sk) { sk.enabled = chk.checked; saveState(state); renderChat(); }
    });
  });

  box.querySelectorAll('[data-del-skill]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.skills = state.skills.filter((x) => x.id !== btn.dataset.delSkill);
      saveState(state);
      renderSkills();
      renderChat();
      toast('تمت إزالة المهارة.');
    });
  });
}

$('btn-gh-fetch').addEventListener('click', async () => {
  const val = $('gh-repo-input').value.trim();
  const msg = $('gh-status-msg');
  if (!val) return toast('أدخل رابط مستودع GitHub أولاً.');
  msg.textContent = 'جاري جلب المهارة من GitHub...';
  try {
    const skill = await installSkillFromGitHub(val);
    state.skills.unshift(skill);
    saveState(state);
    renderSkills();
    renderChat();
    $('gh-repo-input').value = '';
    msg.textContent = `✅ تم تثبيت "${skill.name}" بنجاح وأصبحت مفعّلة في المساعد!`;
    toast('تم تثبيت مهارة GitHub!');
  } catch (err) {
    msg.textContent = `⚠ ${err.message}`;
  }
});

document.querySelectorAll('[data-preset]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const preset = PRESET_SKILLS[btn.dataset.preset];
    if (!preset) return;
    if (state.skills.some((s) => s.id === preset.id)) return toast('هذه المهارة مثبتة بالفعل.');
    state.skills.unshift({ ...preset });
    saveState(state);
    renderSkills();
    renderChat();
    toast(`تم تثبيت ${preset.name}!`);
  });
});

// Boot Sequence
renderStrategies();
renderAcademy();
renderChat();
renderSkills();
loadAiForm();
renderTradingPanel();
feed.connect(state.symbol, state.timeframe);
