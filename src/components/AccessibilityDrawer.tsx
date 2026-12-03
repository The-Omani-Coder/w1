import React, { useState } from 'react';
import { Accessibility, Globe, MessageSquare, Mic, Volume2, VolumeX, X } from 'lucide-react';
import { useWateen } from '../context/WateenContext';

export function AccessibilityDrawer() {
  const {
    lang,
    setLang,
    t,
    fontScale,
    setFontScale,
    highContrast,
    setHighContrast,
    reducedMotion,
    setReducedMotion,
    colorblindSafe,
    setColorblindSafe,
    largeButtons,
    setLargeButtons,
    speakText,
    stopSpeaking,
    setFloatingChatOpen,
    openChatWithPrompt,
    setActiveView,
    setCareSubTab,
  } = useWateen();

  const [open, setOpen] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceFeedback, setVoiceFeedback] = useState('');

  function handleVoiceCommand() {
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => any; webkitSpeechRecognition?: new () => any }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => any }).webkitSpeechRecognition;

    if (!SpeechRec) {
      setVoiceFeedback(t('المتصفح الحالي لا يدعم الأوامر الصوتية المباشرة.', 'Voice recognition is not supported in this browser.'));
      return;
    }
    const rec = new SpeechRec();
    rec.lang = lang === 'ar' ? 'ar-OM' : 'en-US';
    rec.interimResults = false;
    setListening(true);
    setVoiceFeedback(t('استمع الآن... قل مثلاً: أريد موعد أقرب أو افتح الرؤية', 'Listening... say e.g. earlier appointment or open vision'));

    rec.onresult = (event: any) => {
      const transcript = String(event.results?.[0]?.[0]?.transcript || '');
      setListening(false);
      setVoiceFeedback(transcript);
      if (/موعد|أقرب|appointment|slot/i.test(transcript)) {
        setCareSubTab('appointments');
        setActiveView('care');
      } else if (/أداة|جهاز|صورة|كاميرا|vision|device/i.test(transcript)) {
        setActiveView('ai');
      } else {
        openChatWithPrompt(transcript, true);
      }
    };
    rec.onerror = () => {
      setListening(false);
      setVoiceFeedback(t('تعذر التقاط الصوت، تأكد من إذن الميكروفون.', 'Could not capture audio; verify microphone permission.'));
    };
    rec.onend = () => setListening(false);
    rec.start();
  }

  return (
    <>
      {/* Compact bottom-corner utility dock */}
      <div className="fixed bottom-4 inset-x-4 sm:inset-x-auto sm:end-5 z-40 flex items-center justify-end gap-2 pointer-events-none">
        <div className="pointer-events-auto flex items-center gap-2 bg-white/95 border border-[#E2E6E0] rounded-xl p-1.5 shadow-lg backdrop-blur-xs">
          <button
            type="button"
            onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}
            aria-label={t('تبديل اللغة إلى الإنجليزية', 'Switch language to Arabic')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold text-[#111816] hover:bg-[#F1F3EF] transition-colors whitespace-nowrap"
          >
            <Globe className="w-4 h-4 text-[#0F6B5E]" />
            <span>{lang === 'ar' ? 'EN' : 'عربي'}</span>
          </button>

          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-label={t('خيارات إمكانية الوصول', 'Accessibility Options')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold text-[#111816] hover:bg-[#F1F3EF] transition-colors whitespace-nowrap"
          >
            <Accessibility className="w-4 h-4 text-[#0F6B5E]" />
            <span className="hidden sm:inline">{t('الوصول الميسر', 'Accessibility')}</span>
          </button>

          <button
            type="button"
            onClick={() => setFloatingChatOpen(true)}
            aria-label={t('تحدث مع وتين', 'Chat with Wateen')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0F6B5E] text-white text-xs font-semibold hover:bg-[#0B5349] transition-colors whitespace-nowrap"
          >
            <MessageSquare className="w-4 h-4" />
            <span>{t('وتين الذكي', 'WATEEN AI')}</span>
          </button>
        </div>
      </div>

      {/* Accessibility Drawer */}
      {open && (
        <div
          className="fixed bottom-20 end-5 z-50 w-[calc(100vw-2.5rem)] max-w-sm bg-white border border-[#E2E6E0] rounded-2xl p-5 shadow-2xl text-[#111816]"
          role="dialog"
          aria-label={t('إعدادات إمكانية الوصول WCAG 2.2', 'WCAG 2.2 Accessibility Controls')}
        >
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-bold">{t('إمكانية الوصول الشاملة (WCAG 2.2 AA)', 'Universal Accessibility (WCAG 2.2 AA)')}</h3>
            <button type="button" onClick={() => setOpen(false)} className="p-1 rounded-md hover:bg-[#F1F3EF]">
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="space-y-3 text-xs">
            <div>
              <div className="font-medium text-[#4F5E59] mb-1.5">{t('حجم الخط', 'Text Size')}</div>
              <div className="grid grid-cols-3 gap-1.5">
                {(['normal', 'lg', 'xl'] as const).map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => setFontScale(sz)}
                    className={`py-2 rounded-lg border font-semibold ${
                      fontScale === sz ? 'bg-[#0F6B5E] text-white border-[#0F6B5E]' : 'bg-[#F7F8F6] border-[#E2E6E0]'
                    }`}
                  >
                    {sz === 'normal' ? t('قياسي', 'Normal') : sz === 'lg' ? t('كبير', 'Large') : t('أكبر', 'XL')}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setHighContrast(!highContrast)}
                className={`p-2.5 rounded-lg border text-start font-medium ${
                  highContrast ? 'bg-[#111816] text-white border-[#111816]' : 'bg-[#F7F8F6] border-[#E2E6E0]'
                }`}
              >
                {t('تباين عالٍ', 'High Contrast')}
              </button>
              <button
                type="button"
                onClick={() => setReducedMotion(!reducedMotion)}
                className={`p-2.5 rounded-lg border text-start font-medium ${
                  reducedMotion ? 'bg-[#0F6B5E] text-white border-[#0F6B5E]' : 'bg-[#F7F8F6] border-[#E2E6E0]'
                }`}
              >
                {t('تقليل الحركة', 'Reduce Motion')}
              </button>
              <button
                type="button"
                onClick={() => setColorblindSafe(!colorblindSafe)}
                className={`p-2.5 rounded-lg border text-start font-medium ${
                  colorblindSafe ? 'bg-[#0F6B5E] text-white border-[#0F6B5E]' : 'bg-[#F7F8F6] border-[#E2E6E0]'
                }`}
              >
                {t('دعم عمى الألوان', 'Colorblind Patterns')}
              </button>
              <button
                type="button"
                onClick={() => setLargeButtons(!largeButtons)}
                className={`p-2.5 rounded-lg border text-start font-medium ${
                  largeButtons ? 'bg-[#0F6B5E] text-white border-[#0F6B5E]' : 'bg-[#F7F8F6] border-[#E2E6E0]'
                }`}
              >
                {t('أزرار كبيرة', 'Large Buttons')}
              </button>
            </div>

            <div className="pt-2 border-t border-[#E2E6E0] flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  speakText(
                    t(
                      'مرحبًا بكم في منصة وتين للذكاء الاصطناعي الصحي. الحياة تستحق ألا تنتظر. يمكنكم الضغط على أي بطاقة مصورة أو التحدث مباشرة مع المساعد.',
                      'Welcome to WATEEN AI. Life deserves not to wait. Select any visual service card or speak directly with Wateen.'
                    )
                  )
                }
                className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-lg bg-[#F7F8F6] border border-[#E2E6E0] font-semibold hover:border-[#0F6B5E]"
              >
                <Volume2 className="w-4 h-4 text-[#0F6B5E]" />
                {t('قراءة صوتية', 'Read Aloud')}
              </button>
              <button
                type="button"
                onClick={stopSpeaking}
                aria-label={t('إيقاف القراءة', 'Stop audio')}
                className="p-2.5 rounded-lg bg-[#F7F8F6] border border-[#E2E6E0] hover:bg-rose-50"
              >
                <VolumeX className="w-4 h-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={handleVoiceCommand}
              className={`w-full inline-flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg font-semibold border transition-colors ${
                listening ? 'bg-amber-50 border-amber-400 text-amber-900' : 'bg-[#0F6B5E]/10 border-[#0F6B5E]/30 text-[#0F6B5E]'
              }`}
            >
              <Mic className="w-4 h-4" />
              {listening ? t('جاري الاستماع...', 'Listening...') : t('أمر صوتي بدون كتابة', 'Voice Command (Hands-Free)')}
            </button>
            {voiceFeedback && <p className="text-[11px] text-[#4F5E59] bg-[#F7F8F6] p-2 rounded-md">{voiceFeedback}</p>}
          </div>
        </div>
      )}
    </>
  );
}
