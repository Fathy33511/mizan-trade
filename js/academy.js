export const ACADEMY_LESSONS = [
  {
    id: 'lesson_sr',
    title: '1. الدعوم والمقاومات والسيولة عملياً',
    level: 'مبتدئ',
    duration: '3 دقائق',
    summary: 'اتعلم إزاي تقرأ القيعان والقمم الحقيقية على الشارت اللايف ومتى تدخل بأمان.',
    steps: [
      {
        text: 'أهلاً بك في أول درس عملي على الشارت اللايف. المنطقة الخضراء دي هي منطقة الدعم، يعني السعر لما بينزل عندها بيلاقي مشترين أقوياء يدفعوه لفوق.',
        annotation: { type: 'zone_low', label: 'منطقة الدعم والطلب' }
      },
      {
        text: 'أما المنطقة الحمراء في الأعلى فهي المقاومة، وهنا غالباً بيظهر ضغط بيعي أو جني أرباح. مش بنشتري عشوائي تحت المقاومة أبداً.',
        annotation: { type: 'zone_high', label: 'منطقة المقاومة والعرض' }
      },
      {
        text: 'الشمعة اللي عليها الدايرة الصفراء هي السعر الحالي. القاعدة الذهبية: استنى السعر يقرب من الدعم مع علامة رفض، أو يكسر المقاومة ويعيد اختبارها.',
        annotation: { type: 'focus_last', label: 'راقب إغلاق الشمعة الحالية' }
      },
      {
        text: 'قبل ما تضغط شراء، ارسم صندوق العائد للمخاطرة زي كده: وقف خسارة واضح تحت الدعم، وهدف ربح على الأقل ضعف المسافة.',
        annotation: { type: 'rr_box', label: 'مخاطرة 1 مقابل ربح 2' }
      }
    ],
    quiz: {
      q: 'متى يُفضّل الدخول في صفقة شراء آمنة حسب الدعوم والمقاومات؟',
      options: [
        'مباشرة عند ملامسة مقاومة قوية بعد صعود حاد',
        'قرب دعم قوي بعد تأكيد رفض سعري وبوقف خسارة واضح',
        'في منتصف النطاق بدون وقف خسارة'
      ],
      correct: 1,
      explain: 'الشراء قرب الدعم مع وقف خسارة محدد يعطيك أقل مخاطرة وأفضل نسبة عائد إلى مخاطرة.'
    }
  },
  {
    id: 'lesson_risk',
    title: '2. إدارة المخاطرة وحساب أسوأ سيناريو',
    level: 'أساسي جداً',
    duration: '3 دقائق',
    summary: 'السر اللي بيفرّق بين المتداول المحترف والهاوي هو حماية رأس المال قبل المكسب.',
    steps: [
      {
        text: 'بص على المربع الأحمر تحت خط الدخول: ده أسوأ سيناريو ممكن يحصل لو الصفقة ضربت وقف الخسارة. لازم عمره ما يزيد عن 1% إلى 2% من حسابك.',
        annotation: { type: 'rr_box', label: 'احمِ حسابك أولاً' }
      },
      {
        text: 'تجنب الدخول بكل رأس المال أو برافعة مالية عالية بدون حساب سعر التصفية. راقب الشمعة النشطة واتأكد إنك محدد وقف الخسارة قبل التنفيذ.',
        annotation: { type: 'focus_last', label: 'حدد الوقف قبل الدخول' }
      },
      {
        text: 'لما الصفقة تمشي في صالحك للهدف الأول، احجز نصف الربح وانقل الوقف لنقطة الدخول. وقتها الصفقة بتبقى خالية من المخاطرة تماماً.',
        annotation: { type: 'arrow_up', label: 'حجز أرباح ونقل الوقف' }
      }
    ],
    quiz: {
      q: 'لو رأس مالك 1000 دولار والمخاطرة الآمنة 1.5%، ما أقصى خسارة مسموحة للصفقة؟',
      options: ['15 دولار فقط', '150 دولار', '500 دولار'],
      correct: 0,
      explain: '1.5% من 1000 دولار تساوي 15 دولار فقط — كده تقدر تتحمل سلسلة خسائر وتستمر في السوق.'
    }
  },
  {
    id: 'lesson_smc',
    title: '3. سحب السيولة والكسر الوهمي (SMC)',
    level: 'متوسط',
    duration: '4 دقائق',
    summary: 'افهم إزاي صناع السوق بيسحبوا ستوبات الصغار قبل بداية الحركة الحقيقية.',
    steps: [
      {
        text: 'تحت القاع الواضح ده دايماً في أوامر وقف خسارة كتير. ساعات السعر ينزل فجأة بذيل طويل يسحب السيولة دي وبعدين يرتد بسرعة.',
        annotation: { type: 'zone_low', label: 'منطقة تجمع السيولة (EQL)' }
      },
      {
        text: 'علامة الدخول الذكي مش مجرد الهبوط، بل إغلاق الشمعة مرة تانية فوق القاع المكسور بزخم واضح.',
        annotation: { type: 'arrow_up', label: 'إغلاق وتأكيد الارتداد' }
      },
      {
        text: 'وقتها هدفنا الطبيعي يكون أعلى قمة ومقاومة سابقة، وبكده نحقق صفقة بنسبة ربح عالية جداً مقارنة بوقف صغير تحت الذيل.',
        annotation: { type: 'zone_high', label: 'الهدف: السيولة العلوية' }
      }
    ],
    quiz: {
      q: 'ما هو الشرط الأهم لتأكيد صفقة شراء بعد سحب سيولة أسفل دعم؟',
      options: [
        'الشراء فور كسر القاع حتى لو الشمعة حمراء قوية',
        'ارتداد السعر وإغلاقه مجدداً داخل النطاق فوق القاع المكسور',
        'إلغاء وقف الخسارة تماماً'
      ],
      correct: 1,
      explain: 'إغلاق السعر مرة أخرى فوق القاع يؤكد أن الكسر كان وهمياً لجمع السيولة وليس هبوطاً حقيقياً.'
    }
  }
];

export function speakArabic(text, rate = 1.0, onEnd = null) {
  stopSpeaking();
  // Prefer native Android TTS bridge inside compiled APK if available
  if (window.AndroidTTS && typeof window.AndroidTTS.speak === 'function') {
    try {
      window.AndroidTTS.speak(text, rate);
      if (onEnd) setTimeout(onEnd, Math.max(2500, text.length * 75 / rate));
      return true;
    } catch {}
  }

  if (!('speechSynthesis' in window)) {
    if (onEnd) setTimeout(onEnd, Math.max(2500, text.length * 65 / rate));
    return false;
  }

  try {
    const utter = new SpeechSynthesisUtterance(text);
    const voices = window.speechSynthesis.getVoices() || [];
    const arVoice = voices.find((v) => v.lang && v.lang.toLowerCase().startsWith('ar-eg'))
      || voices.find((v) => v.lang && v.lang.toLowerCase().startsWith('ar'));
    if (arVoice) utter.voice = arVoice;
    utter.lang = arVoice?.lang || 'ar-EG';
    utter.rate = rate;
    utter.pitch = 1.0;
    utter.onend = () => { if (onEnd) onEnd(); };
    utter.onerror = () => { if (onEnd) onEnd(); };
    window.speechSynthesis.speak(utter);
    return true;
  } catch {
    if (onEnd) setTimeout(onEnd, 3000);
    return false;
  }
}

export function stopSpeaking() {
  if (window.AndroidTTS && typeof window.AndroidTTS.stop === 'function') {
    try { window.AndroidTTS.stop(); } catch {}
  }
  if ('speechSynthesis' in window) {
    try { window.speechSynthesis.cancel(); } catch {}
  }
}
