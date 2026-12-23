const STORAGE_KEY = 'mizan_trade_state_v1';

export const DEFAULT_STRATEGIES = [
  {
    id: 'ema_cross_trend',
    name: 'تقاطع المتوسطات الذهبي (EMA 9/21)',
    engine: 'ema_cross',
    tf: '15m',
    slAtr: 1.5,
    rr: 2.2,
    fast: 9,
    slow: 21,
    enabled: true,
    builtin: true,
    notes: 'يدخل شراء عند تقاطع EMA السريع فوق البطيء مع تأكيد الاتجاه، وبيع عند التقاطع المعاكس.'
  },
  {
    id: 'rsi_reversion',
    name: 'ارتداد RSI من التشبع',
    engine: 'rsi_reversion',
    tf: '15m',
    slAtr: 1.4,
    rr: 2.0,
    fast: 14,
    slow: 30,
    enabled: true,
    builtin: true,
    notes: 'يشتري بعد خروج RSI من منطقة التشبع البيعي (30) ويبيع بعد الخروج من التشبع الشرائي (70).'
  },
  {
    id: 'bb_breakout',
    name: 'اختراق بولينجر باند (Volatility)',
    engine: 'bb_breakout',
    tf: '1h',
    slAtr: 1.6,
    rr: 2.5,
    fast: 20,
    slow: 2,
    enabled: true,
    builtin: true,
    notes: 'يتتبع انفجار السعر خارج نطاق بولينجر بعد فترة هدوء وضيق في النطاق.'
  },
  {
    id: 'macd_momentum',
    name: 'زخم MACD + فلتر اتجاه',
    engine: 'macd_trend',
    tf: '1h',
    slAtr: 1.8,
    rr: 2.3,
    fast: 12,
    slow: 26,
    enabled: true,
    builtin: true,
    notes: 'يدخل مع تقاطع خط MACD مع خط الإشارة في اتجاه متوسط 50.'
  },
  {
    id: 'sr_bounce',
    name: 'ارتداد الدعوم والمقاومات (Price Action)',
    engine: 'sr_bounce',
    tf: '15m',
    slAtr: 1.3,
    rr: 2.4,
    fast: 12,
    slow: 20,
    enabled: true,
    builtin: true,
    notes: 'يبحث عن ذيل رفض سعري واضح قرب أقرب دعم أو مقاومة فعّالة.'
  },
  {
    id: 'smc_sweep',
    name: 'سحب السيولة وهيكل السوق (SMC)',
    engine: 'smc_sweep',
    tf: '15m',
    slAtr: 1.2,
    rr: 3.0,
    fast: 15,
    slow: 30,
    enabled: true,
    builtin: true,
    notes: 'يرصد كسر وهمي لقاع/قمة سابقة ثم إغلاق سريع داخل النطاق لتحديد دخول عالي العائد.'
  }
];

export const DEFAULT_SKILLS = [
  {
    id: 'skill_risk_guardian',
    name: 'حارس إدارة المخاطرة',
    source: 'مدمج (ميزان)',
    enabled: true,
    content: 'التزم دائماً بقاعدة عدم المخاطرة بأكثر من 1%-2% من رأس المال في الصفقة الواحدة. ارفض أي صفقة بنسبة عائد إلى مخاطرة أقل من 1:1.5. احسب دائماً أفضل سيناريو وأسوأ سيناريو شاملاً العمولة والانزلاق، ونبّه بوضوح إذا كان سعر التصفية قريباً من وقف الخسارة.'
  }
];

export const PRESET_SKILLS = {
  smc: {
    id: 'preset_smc',
    name: 'مهارة SMC وسحب السيولة',
    source: 'قالب GitHub جاهز',
    enabled: true,
    content: 'حلل السوق بمنطق Smart Money Concepts: حدد اتجاه الهيكل (BOS / CHoCH)، مناطق السيولة المكشوفة (EQH/EQL)، فجوات القيمة العادلة (FVG)، وكتل الأوامر (Order Blocks). لا تقترح دخولاً عشوائياً في منتصف النطاق؛ انتظر سحب السيولة وتأكيد الإغلاق.'
  },
  risk: {
    id: 'preset_risk',
    name: 'مهارة الانضباط وحساب التراجع',
    source: 'قالب GitHub جاهز',
    enabled: true,
    content: 'ركز على حماية رأس المال أولاً: افحص أقصى تراجع متوقع (Max Drawdown)، قسّم الأهداف (TP1 لحجز 50% ونقل الوقف للتعادل، TP2 للباقي)، وتوقف عن التداول بعد خسارتين متتاليتين أو تجاوز حد الخسارة اليومي.'
  },
  news: {
    id: 'preset_news',
    name: 'مهارة فلتر الأخبار والزخم',
    source: 'قالب GitHub جاهز',
    enabled: true,
    content: 'عند تحليل أي صفقة، نبّه المستخدم للتحقق من الأخبار الاقتصادية الكبرى (CPI, NFP, FOMC) قبل الدخول، وقلل حجم العقد للنصف عند ارتفاع التذبذب غير الطبيعي (ATR المرتفع).'
  },
  scalp: {
    id: 'preset_scalp',
    name: 'مهارة السكالبينج السريع',
    source: 'قالب GitHub جاهز',
    enabled: true,
    content: 'للصفقات السريعة (1م - 5م - 15م): اعتمد على التوافق مع فريم الساعة، ادخل بعد إعادة الاختبار فقط، استخدم وقف خسارة ضيق محدد هيكلياً، واحسب تأثير العمولات والسبريد بدقة لأنها تؤثر بشدة على صافي الربح.'
  }
};

export const AI_PROVIDER_DEFAULTS = {
  local: { label: 'المحرك المحلي (مجاني وغير محدود)', endpoint: '', model: 'mizan-quant-local' },
  gemini: { label: 'Google Gemini', endpoint: 'https://generativelanguage.googleapis.com/v1beta', model: 'gemini-2.5-flash' },
  openai: { label: 'OpenAI', endpoint: 'https://api.openai.com/v1/chat/completions', model: 'gpt-4o-mini' },
  anthropic: { label: 'Anthropic Claude', endpoint: 'https://api.anthropic.com/v1/messages', model: 'claude-3-5-sonnet-latest' },
  openrouter: { label: 'OpenRouter', endpoint: 'https://openrouter.ai/api/v1/chat/completions', model: 'google/gemini-2.5-flash' },
  groq: { label: 'Groq', endpoint: 'https://api.groq.com/openai/v1/chat/completions', model: 'llama-3.3-70b-versatile' },
  deepseek: { label: 'DeepSeek', endpoint: 'https://api.deepseek.com/chat/completions', model: 'deepseek-chat' },
  ollama: { label: 'Ollama محلي', endpoint: 'http://localhost:11434/v1/chat/completions', model: 'llama3.1' },
  custom: { label: 'Custom Endpoint', endpoint: '', model: '' }
};

function makeDefaultState() {
  return {
    symbol: 'BTCUSDT',
    timeframe: '15m',
    indicators: {
      ema: true,
      bb: false,
      sr: true,
      rsi: true,
      markers: false,
      riskOverlay: false
    },
    strategies: JSON.parse(JSON.stringify(DEFAULT_STRATEGIES)),
    skills: JSON.parse(JSON.stringify(DEFAULT_SKILLS)),
    aiConfig: {
      provider: 'local',
      model: 'mizan-quant-local',
      endpoint: '',
      apiKey: '',
      temperature: 0.25,
      maxTokens: 1500
    },
    brokerConfig: {
      platform: 'binance',
      env: 'testnet',
      apiKey: '',
      apiSecret: '',
      bridgeUrl: 'http://localhost:3001'
    },
    paper: {
      balance: 10000,
      realizedPnl: 0,
      positions: [],
      history: []
    },
    bot: {
      running: false,
      mode: 'paper',
      strategyId: 'ema_cross_trend',
      symbol: 'BTCUSDT',
      riskPct: 1,
      maxDailyLossPct: 4,
      maxOpen: 3,
      logs: []
    },
    chat: [
      {
        role: 'assistant',
        text: 'أهلاً بك في ميزان تداول! أنا متصل الآن بالمحرك المحلي المجاني وغير المحدود (وتقدر تربطني بأي نموذج Gemini / OpenAI / Claude / Ollama أو تثبّت مهارات من GitHub من تبويب الإعدادات).\n\nاسألني عن الشارت الحالي، نقاط الدخول الآمنة، إدارة المخاطرة، أو ارفع صورة/فيديو/ملف صفقات للتحليل الفوري.'
      }
    ],
    riskOverlay: null
  };
}

export function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return makeDefaultState();
    const parsed = JSON.parse(raw);
    const def = makeDefaultState();
    return {
      ...def,
      ...parsed,
      indicators: { ...def.indicators, ...(parsed.indicators || {}) },
      aiConfig: { ...def.aiConfig, ...(parsed.aiConfig || {}) },
      brokerConfig: { ...def.brokerConfig, ...(parsed.brokerConfig || {}) },
      paper: { ...def.paper, ...(parsed.paper || {}) },
      bot: { ...def.bot, ...(parsed.bot || {}), running: false }
    };
  } catch {
    return makeDefaultState();
  }
}

export function saveState(state) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      symbol: state.symbol,
      timeframe: state.timeframe,
      indicators: state.indicators,
      strategies: state.strategies,
      skills: state.skills,
      aiConfig: state.aiConfig,
      brokerConfig: state.brokerConfig,
      paper: state.paper,
      bot: { ...state.bot, logs: (state.bot.logs || []).slice(0, 60) },
      chat: (state.chat || []).slice(-40),
      riskOverlay: state.riskOverlay
    }));
  } catch (e) {
    console.warn('Could not save state:', e);
  }
}

export function formatPrice(price, symbol = '') {
  if (!Number.isFinite(price)) return '--';
  if (symbol.includes('EUR') || symbol.includes('XRP') || price < 2) return price.toFixed(4);
  if (price < 50) return price.toFixed(3);
  return price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function formatUSD(val, signed = false) {
  if (!Number.isFinite(val)) return '$0.00';
  const sign = signed ? (val > 0 ? '+' : val < 0 ? '-' : '') : (val < 0 ? '-' : '');
  return `${sign}$${Math.abs(val).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function uid(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}
