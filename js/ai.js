import { AI_PROVIDER_DEFAULTS, formatPrice, uid } from './state.js';
import { summarizeSignal } from './indicators.js';

export function buildSystemPrompt(state, candles) {
  const activeSkills = (state.skills || []).filter((s) => s.enabled);
  const skillsText = activeSkills.length
    ? activeSkills.map((s, i) => `${i + 1}. [${s.name}]: ${s.content}`).join('\n')
    : 'لا توجد مهارات إضافية مفعلة.';
  const sig = summarizeSignal(candles);
  const lastPrice = candles?.length ? candles[candles.length - 1].c : 0;

  return `أنت "ميزان تداول"، مساعد تداول محترف باللغة العربية (بأسلوب مصري/عربي واضح ومبسط).
دورك: تقديم تحليل فني منضبط، حساب المخاطرة قبل الدخول، توضيح أفضل سيناريو وأسوأ سيناريو بالأرقام، مع التحذير أن التداول ينطوي على مخاطر ولا يوجد ربح مضمون.

السياق الحي الحالي:
- الزوج: ${state.symbol} | الفريم: ${state.timeframe}
- السعر الحالي: ${formatPrice(lastPrice, state.symbol)}
- الاتجاه المختصر: ${sig.biasLabel} | RSI(14): ${sig.rsi.toFixed(1)}
- دخول آمن مقترح: ${formatPrice(sig.entry, state.symbol)} | SL: ${formatPrice(sig.sl, state.symbol)} | TP1: ${formatPrice(sig.tp1, state.symbol)}
- الرصيد التجريبي: $${state.paper.balance.toFixed(2)} | الصفقات المفتوحة: ${state.paper.positions.length}
- الاستراتيجيات المفعلة: ${state.strategies.filter((s) => s.enabled).map((s) => s.name).join('، ')}

المهارات المثبتة من GitHub/المحلية (التزم بها في إجاباتك):
${skillsText}`;
}

function localQuantReply(prompt, state, candles) {
  const sig = summarizeSignal(candles);
  const p = (prompt || '').toLowerCase();
  const activeSkills = (state.skills || []).filter((s) => s.enabled).map((s) => s.name);

  const skillsNote = activeSkills.length ? `\nالمهارات المطبقة: ${activeSkills.join(' • ')}` : '';
  const riskAmt = state.paper.balance * 0.015;
  const slDist = Math.max(Math.abs(sig.entry - sig.sl), 0.0001);
  const qty = riskAmt / slDist;
  const best = Math.abs(sig.tp2 - sig.entry) * qty;
  const base = Math.abs(sig.tp1 - sig.entry) * qty;

  if (p.includes('مخاطر') || p.includes('رأس مال') || p.includes('1000')) {
    return `خطة إدارة مخاطرة منضبطة (المحرك المحلي):
• القاعدة الذهبية: خاطر بـ 1% إلى 1.5% كحد أقصى في الصفقة الواحدة.
• على رصيدك التجريبي ($${state.paper.balance.toFixed(2)}): أقصى خسارة مسموحة للصفقة = $${riskAmt.toFixed(2)}.
• قسّم الهدف: احجز 50% عند TP1 وانقل وقف الخسارة لنقطة الدخول.
• أوقف التداول اليوم إذا خسرت 4% (حد الحماية اليومي).${skillsNote}`;
  }

  if (p.includes('استراتيج')) {
    const list = state.strategies.filter((s) => s.enabled).map((s) => `- ${s.name} (R:R ${s.rr}:1)`).join('\n');
    return `الاستراتيجيات المفعلة حالياً (${state.strategies.filter((s) => s.enabled).length}):
${list}

ترشيح للوضع الحالي (${sig.biasLabel}):
${sig.rsi < 38 || sig.rsi > 62 ? '• الأفضل الآن: ارتداد RSI أو سحب السيولة (SMC).' : '• الأفضل الآن: تقاطع EMA أو زخم MACD مع اتجاه السعر.'}
تقدر تشغّل باك تيست فوري لكل واحدة من تبويب "الاستراتيجيات".${skillsNote}`;
  }

  return `تحليل فوري للشارت الحي (${state.symbol} • ${state.timeframe}) — المحرك المحلي:
• الاتجاه: ${sig.biasLabel}
• المؤشرات: RSI(14) = ${sig.rsi.toFixed(1)} | ATR = ${formatPrice(sig.atr, state.symbol)}
• نقطة دخول مقترحة: ${formatPrice(sig.entry, state.symbol)}
• وقف الخسارة الآمن (SL): ${formatPrice(sig.sl, state.symbol)}
• هدف أول (TP1): ${formatPrice(sig.tp1, state.symbol)} | هدف ثاني (TP2): ${formatPrice(sig.tp2, state.symbol)}

السيناريوهات (بمخاطرة 1.5% = $${riskAmt.toFixed(2)}):
✅ أفضل سيناريو (TP2): +$${best.toFixed(2)}
🟡 السيناريو المرجّح (TP1): +$${base.toFixed(2)}
❌ أسوأ سيناريو (SL): -$${riskAmt.toFixed(2)}

ملاحظة: ${sig.note}${skillsNote}
(تذكير: هذا تحليل فني وتثقيفي وليس نصيحة مالية مضمونة.)`;
}

export async function askAI({ prompt, state, candles, images = [] }) {
  const cfg = state.aiConfig || { provider: 'local' };
  const provider = cfg.provider || 'local';

  if (provider === 'local') {
    return localQuantReply(prompt, state, candles);
  }

  const system = buildSystemPrompt(state, candles);
  const def = AI_PROVIDER_DEFAULTS[provider] || {};
  const model = cfg.model || def.model || 'gpt-4o-mini';
  const endpoint = (cfg.endpoint || def.endpoint || '').replace(/\/$/, '');
  const apiKey = (cfg.apiKey || '').trim();
  const temp = Number(cfg.temperature ?? 0.25);
  const maxTokens = Number(cfg.maxTokens ?? 1500);

  if (provider !== 'ollama' && !apiKey) {
    return `⚠ لم يتم إدخال API Key لمزود ${provider}. تم التحويل تلقائياً للمحرك المحلي:\n\n` + localQuantReply(prompt, state, candles);
  }

  try {
    if (provider === 'gemini') {
      const url = `${endpoint || 'https://generativelanguage.googleapis.com/v1beta'}/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const parts = [{ text: prompt }];
      for (const img of images) {
        const match = /^data:(.*?);base64,(.*)$/.exec(img);
        if (match) parts.push({ inline_data: { mime_type: match[1], data: match[2] } });
      }
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: system }] },
          contents: [{ role: 'user', parts }],
          generationConfig: { temperature: temp, maxOutputTokens: maxTokens }
        })
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      return data.candidates?.[0]?.content?.parts?.map((p) => p.text).join('') || 'لم يصل رد نصي.';
    }

    if (provider === 'anthropic') {
      const content = [{ type: 'text', text: prompt }];
      for (const img of images) {
        const match = /^data:(.*?);base64,(.*)$/.exec(img);
        if (match) content.push({ type: 'image', source: { type: 'base64', media_type: match[1], data: match[2] } });
      }
      const res = await fetch(endpoint || 'https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true'
        },
        body: JSON.stringify({ model, system, max_tokens: maxTokens, temperature: temp, messages: [{ role: 'user', content }] })
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      return data.content?.map((c) => c.text).join('') || 'لم يصل رد نصي.';
    }

    // OpenAI / OpenRouter / Groq / DeepSeek / Ollama / Custom
    const userContent = images.length
      ? [{ type: 'text', text: prompt }, ...images.map((url) => ({ type: 'image_url', image_url: { url } }))]
      : prompt;
    const headers = { 'Content-Type': 'application/json' };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model,
        temperature: temp,
        max_tokens: maxTokens,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: userContent }
        ]
      })
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return data.choices?.[0]?.message?.content || 'لم يصل رد نصي.';
  } catch (err) {
    return `⚠ تعذر الاتصال بنموذج ${provider} (${err.message}).\nتم التحليل عبر المحرك المحلي بدلاً من ذلك:\n\n` + localQuantReply(prompt, state, candles);
  }
}

export async function installSkillFromGitHub(input) {
  const cleaned = input.trim().replace(/\.git$/, '');
  const match = cleaned.match(/(?:github\.com\/)?([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)/);
  if (!match) {
    throw new Error('صيغة الرابط غير صحيحة. استخدم: owner/repo أو رابط GitHub كامل.');
  }
  const owner = match[1];
  const repo = match[2];

  const metaRes = await fetch(`https://api.github.com/repos/${owner}/${repo}`);
  if (!metaRes.ok) throw new Error(`المستودع غير موجود أو خاص (HTTP ${metaRes.status}).`);
  const meta = await metaRes.json();
  const branch = meta.default_branch || 'main';

  const candidates = ['SKILL.md', 'skills/SKILL.md', 'README.md', 'readme.md'];
  let content = '';
  let foundFile = 'README.md';
  for (const file of candidates) {
    try {
      const r = await fetch(`https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${file}`);
      if (r.ok) {
        content = await r.text();
        foundFile = file;
        break;
      }
    } catch {}
  }

  if (!content) {
    content = meta.description || `مهارة مستوردة من ${owner}/${repo}`;
  }

  return {
    id: uid('gh_skill'),
    name: `${meta.name} (${foundFile})`,
    source: `GitHub: ${owner}/${repo}`,
    enabled: true,
    content: content.slice(0, 3200)
  };
}
