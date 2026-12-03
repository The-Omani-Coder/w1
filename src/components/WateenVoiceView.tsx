import React, { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  CheckCircle2,
  Lock,
  MessageSquareHeart,
  Mic,
  Send,
  Sparkles,
  Star,
} from 'lucide-react';
import { useWateen } from '../context/WateenContext';

const VOICE_CATEGORIES = [
  { ar: 'اقتراح تطوير', en: 'Feature Suggestion' },
  { ar: 'مشكلة تقنية', en: 'Technical Issue' },
  { ar: 'بطء الاستجابة', en: 'Slow Response' },
  { ar: 'صعوبة الاستخدام', en: 'Usability Difficulty' },
  { ar: 'ملاحظة على المواعيد', en: 'Appointments Note' },
  { ar: 'ملاحظة على المساعد الذكي', en: 'Assistant Note' },
  { ar: 'اقتراح خدمة جديدة', en: 'New Service Idea' },
  { ar: 'تجربة إيجابية', en: 'Positive Experience' },
  { ar: 'أخرى', en: 'Other' },
];

const STATUS_WORKFLOW = ['جديدة', 'قيد المراجعة', 'تمت المعالجة', 'أضيفت إلى خطة التطوير'] as const;

const EMOJI_MOODS = [
  { id: 'sad', symbol: '😟', ar: 'غير راضٍ', en: 'Unhappy' },
  { id: 'confused', symbol: '😕', ar: 'أواجه صعوبة', en: 'Confused' },
  { id: 'neutral', symbol: '😐', ar: 'محايد', en: 'Neutral' },
  { id: 'happy', symbol: '🙂', ar: 'جيد', en: 'Happy' },
  { id: 'love', symbol: '😍', ar: 'ممتاز', en: 'Great' },
];

export default function WateenVoiceView() {
  const { lang, t, authUser, authFetch, login } = useWateen();
  const isAdmin = Boolean(authUser && ['admin', 'tech_supervisor'].includes(authUser.roleCode));

  const [tab, setTab] = useState<'submit' | 'admin'>('submit');

  // Public feedback form state (no Civil ID or medical PII requested!)
  const [starRating, setStarRating] = useState(5);
  const [emojiMood, setEmojiMood] = useState('happy');
  const [category, setCategory] = useState('اقتراح تطوير');
  const [easeScore, setEaseScore] = useState(5);
  const [speedScore, setSpeedScore] = useState(5);
  const [designScore, setDesignScore] = useState(5);
  const [clarityScore, setClarityScore] = useState(5);
  const [suggestionText, setSuggestionText] = useState('');
  const [issueText, setIssueText] = useState('');
  const [isAnonymous, setIsAnonymous] = useState(true);
  const [displayName, setDisplayName] = useState('');
  const [userConsentPublish, setUserConsentPublish] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [submitSuccess, setSubmitSuccess] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [listeningField, setListeningField] = useState<'suggestion' | 'issue' | null>(null);

  const [publicReviews, setPublicReviews] = useState<Array<Record<string, unknown>>>([]);
  const [adminData, setAdminData] = useState<any>(null);
  const [aiRunning, setAiRunning] = useState(false);
  const [aiError, setAiError] = useState('');

  const loadPublic = useCallback(async () => {
    try {
      const r = await fetch('/api/voice/public');
      if (r.ok) {
        const d = await r.json();
        setPublicReviews(d.reviews || []);
      }
    } catch {
      // ignore transient
    }
  }, []);

  const loadAdmin = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const r = await authFetch('/api/admin/voice');
      if (r.ok) {
        setAdminData(await r.json());
      }
    } catch {
      // ignore
    }
  }, [isAdmin, authFetch]);

  useEffect(() => {
    loadPublic();
    loadAdmin();
  }, [loadPublic, loadAdmin]);

  function dictateInto(field: 'suggestion' | 'issue') {
    const SR =
      (window as unknown as { SpeechRecognition?: new () => any; webkitSpeechRecognition?: new () => any }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => any }).webkitSpeechRecognition;
    if (!SR) {
      setSubmitError(t('المتصفح الحالي لا يدعم الإدخال الصوتي.', 'Voice input is not supported in this browser.'));
      return;
    }
    const rec = new SR();
    rec.lang = lang === 'ar' ? 'ar-OM' : 'en-US';
    setListeningField(field);
    rec.onresult = (e: any) => {
      setListeningField(null);
      const txt = String(e.results?.[0]?.[0]?.transcript || '').trim();
      if (!txt) return;
      if (field === 'suggestion') setSuggestionText((p) => (p ? `${p} ${txt}` : txt));
      else setIssueText((p) => (p ? `${p} ${txt}` : txt));
    };
    rec.onerror = () => setListeningField(null);
    rec.onend = () => setListeningField(null);
    rec.start();
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setSubmitError('');
    setSubmitSuccess('');
    setSubmitting(true);
    try {
      const resp = await authFetch('/api/voice', {
        method: 'POST',
        body: JSON.stringify({
          starRating,
          emojiMood,
          category,
          easeScore,
          speedScore,
          designScore,
          clarityScore,
          suggestionText,
          issueText,
          isAnonymous,
          displayName: isAnonymous ? '' : displayName,
          userConsentPublish,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        setSubmitError(lang === 'ar' ? data.error_ar || 'تعذر حفظ الملاحظة.' : data.error || 'Failed to save feedback.');
        return;
      }
      setSubmitSuccess(lang === 'ar' ? data.messageAr : data.messageEn);
      setSuggestionText('');
      setIssueText('');
      loadAdmin();
      loadPublic();
    } catch {
      setSubmitError(t('تعذر الاتصال بالخادم لحفظ رأيك. تحقق من الشبكة وحاول مجددًا.', 'Network error while saving feedback.'));
    } finally {
      setSubmitting(false);
    }
  }

  async function updateFeedbackStatus(id: number, status?: string, isApprovedPublic?: boolean) {
    const resp = await authFetch(`/api/admin/voice/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status, isApprovedPublic }),
    });
    if (resp.ok) {
      loadAdmin();
      loadPublic();
    }
  }

  async function runVoiceAiAnalysis() {
    setAiError('');
    setAiRunning(true);
    try {
      const resp = await authFetch('/api/admin/voice/analyze', { method: 'POST' });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        setAiError(lang === 'ar' ? data.error_ar || data.error : data.error || 'AI analysis unavailable');
        return;
      }
      loadAdmin();
    } catch {
      setAiError(t('تعذر تشغيل تحليل WATEEN Voice AI.', 'Failed to run WATEEN Voice AI.'));
    } finally {
      setAiRunning(false);
    }
  }

  return (
    <main className="max-w-6xl mx-auto px-4 sm:px-6 py-8 pb-20 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E2E6E0] pb-4">
        <div>
          <div className="text-xs font-mono-tech text-[#0F6B5E] font-semibold">WATEEN VOICE · COMMUNITY INSIGHTS</div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#111816] mt-1">
            {t('صوتك يصنع الفرق | WATEEN Voice', 'Your Voice Makes a Difference | WATEEN Voice')}
          </h1>
          <p className="text-xs sm:text-sm text-[#4F5E59] mt-1">
            {t(
              'شاركنا تقييمك واقتراحاتك لتطوير المنصة — بدون رقم مدني أو بيانات طبية.',
              'Share your rating and ideas to improve WATEEN — no Civil ID or medical data required.'
            )}
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#EAECE8] rounded-xl">
          <button
            type="button"
            onClick={() => setTab('submit')}
            className={`px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
              tab === 'submit' ? 'bg-white text-[#111816] shadow-xs' : 'text-[#4F5E59]'
            }`}
          >
            {t('أرسل رأيك', 'Share Feedback')}
          </button>
          <button
            type="button"
            onClick={() => setTab('admin')}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
              tab === 'admin' ? 'bg-white text-[#111816] shadow-xs' : 'text-[#4F5E59]'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-[#0F6B5E]" />
            <span>{t('لوحة الإدارة و WATEEN Voice AI', 'Admin & Voice AI')}</span>
          </button>
        </div>
      </div>

      {/* TAB 1: PUBLIC FEEDBACK FORM */}
      {tab === 'submit' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form onSubmit={handleSubmit} className="lg:col-span-8 bg-white border border-[#E2E6E0] rounded-2xl p-6 space-y-6">
            {/* Stars + Emoji Mood */}
            <div className="grid sm:grid-cols-2 gap-5">
              <div>
                <label className="block text-sm font-bold text-[#111816] mb-2">
                  {t('1. التقييم العام (من 1 إلى 5 نجوم)', '1. Overall Rating (1 to 5 Stars)')}
                </label>
                <div className="flex items-center gap-2">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setStarRating(n)}
                      aria-label={`${n} ${t('نجوم', 'stars')}`}
                      className="p-2 rounded-xl border border-[#E2E6E0] hover:border-[#B5812A] cursor-pointer"
                    >
                      <Star className={`w-6 h-6 ${n <= starRating ? 'fill-[#B5812A] text-[#B5812A]' : 'text-[#CBD4D0]'}`} />
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-sm font-bold text-[#111816] mb-2">
                  {t('2. شعورك نحو التجربة', '2. How Was Your Experience?')}
                </label>
                <div className="flex flex-wrap gap-2">
                  {EMOJI_MOODS.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setEmojiMood(m.id)}
                      className={`px-3 py-2 rounded-xl border text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                        emojiMood === m.id ? 'bg-[#0F6B5E] text-white border-[#0F6B5E]' : 'bg-[#F7F8F6] border-[#E2E6E0]'
                      }`}
                    >
                      <span className="text-base">{m.symbol}</span>
                      <span>{t(m.ar, m.en)}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Category */}
            <div>
              <label className="block text-sm font-bold text-[#111816] mb-2">
                {t('3. نوع الملاحظة', '3. Feedback Category')}
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {VOICE_CATEGORIES.map((c) => (
                  <button
                    key={c.ar}
                    type="button"
                    onClick={() => setCategory(c.ar)}
                    className={`p-2.5 rounded-xl border text-xs font-semibold text-start cursor-pointer ${
                      category === c.ar ? 'bg-[#0F6B5E] text-white border-[#0F6B5E]' : 'bg-[#F7F8F6] text-[#111816] border-[#E2E6E0]'
                    }`}
                  >
                    {t(c.ar, c.en)}
                  </button>
                ))}
              </div>
            </div>

            {/* 4 Aspect Sub-Ratings */}
            <div>
              <label className="block text-sm font-bold text-[#111816] mb-2">
                {t('4. تقييم الجوانب التفصيلية (1 – 5)', '4. Experience Sub-Ratings (1 – 5)')}
              </label>
              <div className="grid sm:grid-cols-2 gap-3 text-xs">
                {[
                  { labelAr: 'سهولة الاستخدام', labelEn: 'Ease of Use', val: easeScore, set: setEaseScore },
                  { labelAr: 'سرعة المساعد الذكي', labelEn: 'Assistant Speed', val: speedScore, set: setSpeedScore },
                  { labelAr: 'التصميم والمظهر', labelEn: 'Design', val: designScore, set: setDesignScore },
                  { labelAr: 'وضوح الخدمات', labelEn: 'Service Clarity', val: clarityScore, set: setClarityScore },
                ].map((asp, i) => (
                  <div key={i} className="p-3 rounded-xl bg-[#F7F8F6] border border-[#E2E6E0] flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#111816]">{t(asp.labelAr, asp.labelEn)}</span>
                    <div className="flex items-center gap-1">
                      {[1, 2, 3, 4, 5].map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => asp.set(n)}
                          className={`w-7 h-7 rounded-lg font-mono-tech font-bold cursor-pointer ${
                            asp.val === n ? 'bg-[#0F6B5E] text-white' : 'bg-white border border-[#E2E6E0] text-[#4F5E59]'
                          }`}
                        >
                          {n}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Suggestion + Issue + Browser Voice Dictation */}
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-bold text-[#111816]">{t('اقتراح للتطوير (اختياري)', 'Suggestion (Optional)')}</label>
                  <button
                    type="button"
                    onClick={() => dictateInto('suggestion')}
                    className={`inline-flex items-center gap-1 text-[11px] font-semibold cursor-pointer ${
                      listeningField === 'suggestion' ? 'text-[#B5812A]' : 'text-[#0F6B5E]'
                    }`}
                  >
                    <Mic className="w-3.5 h-3.5" />
                    <span>{listeningField === 'suggestion' ? t('جاري الاستماع...', 'Listening...') : t('إدخال صوتي', 'Voice')}</span>
                  </button>
                </div>
                <textarea
                  rows={3}
                  value={suggestionText}
                  onChange={(e) => setSuggestionText(e.target.value)}
                  placeholder={t('اكتب اقتراحك أو الفكرة التي تتمنى إضافتها...', 'Share your idea to improve WATEEN...')}
                  className="w-full p-3 rounded-xl border border-[#E2E6E0] bg-[#F7F8F6] text-sm focus:outline-none focus:border-[#0F6B5E]"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-bold text-[#111816]">{t('الإبلاغ عن مشكلة (اختياري)', 'Report an Issue (Optional)')}</label>
                  <button
                    type="button"
                    onClick={() => dictateInto('issue')}
                    className={`inline-flex items-center gap-1 text-[11px] font-semibold cursor-pointer ${
                      listeningField === 'issue' ? 'text-[#B5812A]' : 'text-[#0F6B5E]'
                    }`}
                  >
                    <Mic className="w-3.5 h-3.5" />
                    <span>{listeningField === 'issue' ? t('جاري الاستماع...', 'Listening...') : t('إدخال صوتي', 'Voice')}</span>
                  </button>
                </div>
                <textarea
                  rows={3}
                  value={issueText}
                  onChange={(e) => setIssueText(e.target.value)}
                  placeholder={t('صف المشكلة أو البطء الذي لاحظته...', 'Describe any bug or slowdown...')}
                  className="w-full p-3 rounded-xl border border-[#E2E6E0] bg-[#F7F8F6] text-sm focus:outline-none focus:border-[#0F6B5E]"
                />
              </div>
            </div>

            {/* Anonymous & Publish Consent */}
            <div className="p-4 rounded-xl bg-[#F7F8F6] border border-[#E2E6E0] space-y-3 text-xs">
              <div className="flex flex-wrap items-center gap-4">
                <label className="inline-flex items-center gap-2 cursor-pointer font-semibold">
                  <input
                    type="checkbox"
                    checked={isAnonymous}
                    onChange={(e) => setIsAnonymous(e.target.checked)}
                    className="accent-[#0F6B5E]"
                  />
                  <span>{t('إرسال الرأي دون إظهار الاسم (مجهول)', 'Submit anonymously (hide name)')}</span>
                </label>

                {!isAnonymous && (
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder={t('الاسم المختصر (بدون الرقم المدني)', 'Display name (no Civil ID)')}
                    className="px-3 py-1.5 rounded-lg border border-[#E2E6E0] bg-white text-xs"
                  />
                )}
              </div>

              <label className="flex items-center gap-2 cursor-pointer text-[#4F5E59]">
                <input
                  type="checkbox"
                  checked={userConsentPublish}
                  onChange={(e) => setUserConsentPublish(e.target.checked)}
                  className="accent-[#0F6B5E]"
                />
                <span>
                  {t(
                    'أوافق على إمكانية عرض هذا الرأي في قسم آراء المجتمع بعد مراجعة الإدارة.',
                    'I consent to showing this review publicly after admin moderation.'
                  )}
                </span>
              </label>
            </div>

            {submitError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">{submitError}</div>
            )}

            {submitSuccess && (
              <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-900 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{submitSuccess}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[#0F6B5E] text-white text-sm font-semibold hover:bg-[#0B5349] disabled:opacity-50 cursor-pointer"
            >
              <Send className="w-4 h-4" />
              <span>{submitting ? t('جاري الحفظ...', 'Saving...') : t('إرسال الرأي الآن', 'Submit Feedback')}</span>
            </button>
          </form>

          {/* Right: Privacy Notice & Approved Public Reviews */}
          <aside className="lg:col-span-4 space-y-4">
            <div className="bg-white border border-[#E2E6E0] rounded-2xl p-5 space-y-2.5 text-xs">
              <div className="flex items-center gap-2 font-bold text-sm text-[#111816]">
                <MessageSquareHeart className="w-4 h-4 text-[#0F6B5E]" />
                <span>{t('خصوصيتك محفوظة', 'Your Privacy First')}</span>
              </div>
              <p className="text-[#4F5E59] leading-relaxed">
                {t(
                  'لا يُطلب أي رقم مدني أو معلومات صحية لإرسال رأيك العام. لا تُنشر أي ملاحظة للعامة إلا بموافقتك الصريحة ومراجعة الإدارة.',
                  'No Civil ID or personal medical details are requested. Feedback is never published publicly without your consent and admin review.'
                )}
              </p>
            </div>

            <div className="bg-white border border-[#E2E6E0] rounded-2xl p-5 space-y-3">
              <h2 className="text-sm font-bold text-[#111816]">{t('آراء معتمدة من المجتمع', 'Approved Community Feedback')}</h2>
              {publicReviews.length === 0 ? (
                <p className="text-xs text-[#4F5E59]">
                  {t('لا توجد آراء منشورة للعامة بعد — تظهر هنا فقط الآراء المصرح بنشرها بعد المراجعة.', 'No approved public reviews yet.')}
                </p>
              ) : (
                <div className="space-y-2.5">
                  {publicReviews.map((rv) => (
                    <div key={String(rv.id)} className="p-3 rounded-xl bg-[#F7F8F6] border border-[#E2E6E0] text-xs space-y-1">
                      <div className="flex items-center justify-between font-semibold">
                        <span>{String(rv.display_name)}</span>
                        <span className="font-mono-tech text-[#B5812A]">{'★'.repeat(Number(rv.star_rating))}</span>
                      </div>
                      <div className="text-[11px] text-[#0F6B5E]">{String(rv.category)} · {String(rv.status)}</div>
                      {rv.suggestion_text ? <p className="text-[#4F5E59]">{String(rv.suggestion_text)}</p> : null}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* TAB 2: ADMIN + WATEEN VOICE AI */}
      {tab === 'admin' && (
        <div className="space-y-6">
          {!isAdmin ? (
            <div className="bg-white border border-[#E2E6E0] rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <Lock className="w-5 h-5 text-[#B5812A]" />
                <div>
                  <div className="text-sm font-bold">{t('لوحة تحليل الآراء محمية بصلاحية الإدارة والمشرف التقني', 'Admin / Tech Supervisor Role Required')}</div>
                  <div className="text-xs text-[#4F5E59] mt-0.5">
                    {t('سجّل الدخول للإطلاع على الإحصائيات الفعلية وتشغيل WATEEN Voice AI وإدارة الحالات.', 'Sign in to inspect real database metrics and run WATEEN Voice AI.')}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => login('00000003', '1234')}
                className="px-4 py-2.5 rounded-xl bg-[#0F6B5E] text-white text-xs font-semibold cursor-pointer"
              >
                {t('دخول سريع كمدير (00000003)', 'Quick Demo Admin Sign-In')}
              </button>
            </div>
          ) : adminData ? (
            <>
              {/* Real Metrics KPI Row */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white border border-[#E2E6E0] rounded-2xl p-4">
                  <div className="text-xs text-[#4F5E59]">{t('إجمالي الآراء الفعلية', 'Total Stored Reviews')}</div>
                  <div className="text-2xl font-bold font-mono-tech text-[#111816] mt-1">{adminData.total}</div>
                </div>
                <div className="bg-white border border-[#E2E6E0] rounded-2xl p-4">
                  <div className="text-xs text-[#4F5E59]">{t('متوسط التقييم', 'Average Rating')}</div>
                  <div className="text-2xl font-bold font-mono-tech text-[#B5812A] mt-1">{adminData.avgRating} / 5</div>
                </div>
                <div className="bg-white border border-[#E2E6E0] rounded-2xl p-4">
                  <div className="text-xs text-[#4F5E59]">{t('سرعة المساعد · سهولة الاستخدام', 'Speed · Ease')}</div>
                  <div className="text-lg font-bold font-mono-tech text-[#0F6B5E] mt-1">
                    {adminData.aspectAverages.speed} · {adminData.aspectAverages.ease}
                  </div>
                </div>
                <div className="bg-white border border-[#E2E6E0] rounded-2xl p-4">
                  <div className="text-xs text-[#4F5E59]">{t('التصميم · وضوح الخدمات', 'Design · Clarity')}</div>
                  <div className="text-lg font-bold font-mono-tech text-[#0F6B5E] mt-1">
                    {adminData.aspectAverages.design} · {adminData.aspectAverages.clarity}
                  </div>
                </div>
              </div>

              {/* Distribution + Categories */}
              <div className="grid lg:grid-cols-2 gap-5">
                <div className="bg-white border border-[#E2E6E0] rounded-2xl p-5 space-y-3">
                  <div className="flex items-center gap-2 font-bold text-sm">
                    <BarChart3 className="w-4 h-4 text-[#0F6B5E]" />
                    <span>{t('توزيع التقييمات (1–5 نجوم)', 'Rating Distribution')}</span>
                  </div>
                  <div className="space-y-2 text-xs">
                    {[5, 4, 3, 2, 1].map((s) => {
                      const cnt = adminData.distribution?.[s] || 0;
                      const pct = adminData.total > 0 ? Math.round((cnt / adminData.total) * 100) : 0;
                      return (
                        <div key={s} className="flex items-center gap-3">
                          <span className="w-12 font-mono-tech font-bold">{s} ★</span>
                          <div className="flex-1 h-2.5 bg-[#F1F3EF] rounded-full overflow-hidden">
                            <div className="h-full bg-[#0F6B5E]" style={{ width: `${pct}%` }} />
                          </div>
                          <span className="w-16 text-end font-mono-tech text-[#4F5E59]">{cnt} ({pct}%)</span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="bg-white border border-[#E2E6E0] rounded-2xl p-5 space-y-3">
                  <div className="font-bold text-sm">{t('أكثر الملاحظات والخدمات تكرارًا', 'Top Categories')}</div>
                  {adminData.topCategories?.length === 0 ? (
                    <p className="text-xs text-[#4F5E59]">{t('لا توجد بيانات مجمعة بعد.', 'No submissions yet.')}</p>
                  ) : (
                    <div className="space-y-2 text-xs">
                      {adminData.topCategories.map((c: any) => (
                        <div key={c.category} className="flex items-center justify-between p-2.5 rounded-xl bg-[#F7F8F6] border border-[#E2E6E0]">
                          <span className="font-semibold">{c.category}</span>
                          <span className="font-mono-tech text-[#0F6B5E] font-bold">{c.count}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* WATEEN Voice AI Batch Analyzer */}
              <div className="bg-white border border-[#E2E6E0] rounded-2xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 font-bold text-base text-[#111816]">
                      <Sparkles className="w-5 h-5 text-[#0F6B5E]" />
                      <span>WATEEN Voice AI — {t('تحليل آراء المجتمع بالذكاء الاصطناعي', 'AI Community Insights')}</span>
                    </div>
                    <p className="text-xs text-[#4F5E59] mt-0.5">
                      {t('يصنّف المشاعر، يجمع المشكلات المتشابهة، ويستخرج مقترحات التحسين من قاعدة البيانات الفعلية.', 'Classifies sentiment, clusters issues, and summarizes suggestions directly from real DB rows.')}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={aiRunning || adminData.total === 0}
                    onClick={runVoiceAiAnalysis}
                    className="px-4 py-2.5 rounded-xl bg-[#0F6B5E] text-white text-xs font-semibold hover:bg-[#0B5349] disabled:opacity-50 cursor-pointer"
                  >
                    {aiRunning ? t('جاري التحليل...', 'Analyzing...') : t('تشغيل WATEEN Voice AI الآن', 'Run WATEEN Voice AI')}
                  </button>
                </div>

                {aiError && <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">{aiError}</div>}

                {adminData.latestAiSummary && (
                  <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs pt-2 border-t border-[#E2E6E0]">
                    <div className="p-3 rounded-xl bg-[#F7F8F6] border border-[#E2E6E0]">
                      <div className="font-bold text-[#111816] mb-1">{t('ملخص عام', 'Summary')}</div>
                      <p className="text-[#4F5E59] leading-relaxed">
                        {t(adminData.latestAiSummary.summary_ar, adminData.latestAiSummary.summary_en)}
                      </p>
                    </div>
                    <div className="p-3 rounded-xl bg-[#F7F8F6] border border-[#E2E6E0]">
                      <div className="font-bold text-[#111816] mb-1">{t('أبرز المشكلات', 'Top Issues')}</div>
                      <ul className="list-disc list-inside text-[#4F5E59] space-y-1">
                        {adminData.latestAiSummary.top_issues?.map((x: string, i: number) => <li key={i}>{x}</li>)}
                      </ul>
                    </div>
                    <div className="p-3 rounded-xl bg-[#F7F8F6] border border-[#E2E6E0]">
                      <div className="font-bold text-[#111816] mb-1">{t('الكلمات والخدمات البارزة', 'Keywords & Liked')}</div>
                      <div className="text-[#4F5E59]">{adminData.latestAiSummary.recurring_keywords?.join(' · ')}</div>
                      <div className="text-[#0F6B5E] font-semibold mt-1">{adminData.latestAiSummary.top_liked_services?.join(' · ')}</div>
                    </div>
                    <div className="p-3 rounded-xl bg-[#F7F8F6] border border-[#E2E6E0]">
                      <div className="font-bold text-[#111816] mb-1">{t('تحسينات مقترحة', 'Improvements')}</div>
                      <ul className="list-disc list-inside text-[#4F5E59] space-y-1">
                        {adminData.latestAiSummary.improvement_suggestions?.map((x: string, i: number) => <li key={i}>{x}</li>)}
                      </ul>
                    </div>
                  </div>
                )}
              </div>

              {/* Feedback Moderation & Status Workflow Table */}
              <div className="bg-white border border-[#E2E6E0] rounded-2xl p-5 space-y-3">
                <h3 className="font-bold text-sm">{t('إدارة الآراء وحالات التنفيذ', 'Feedback Queue & Status Workflow')}</h3>
                <div className="space-y-3 text-xs">
                  {adminData.feedbackList?.map((fb: any) => (
                    <div key={fb.id} className="p-4 rounded-xl bg-[#F7F8F6] border border-[#E2E6E0] space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="font-bold text-[#111816]">
                          #{fb.id} · {fb.display_name} · <span className="text-[#B5812A]">{'★'.repeat(fb.star_rating)}</span> · {fb.category}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            value={fb.status}
                            onChange={(e) => updateFeedbackStatus(fb.id, e.target.value)}
                            className="px-2.5 py-1 rounded-lg border border-[#E2E6E0] bg-white font-semibold"
                          >
                            {STATUS_WORKFLOW.map((st) => (
                              <option key={st} value={st}>
                                {st}
                              </option>
                            ))}
                          </select>

                          {fb.user_consent_publish === 1 && (
                            <button
                              type="button"
                              onClick={() => updateFeedbackStatus(fb.id, undefined, !fb.is_approved_public)}
                              className={`px-2.5 py-1 rounded-lg font-semibold cursor-pointer ${
                                fb.is_approved_public ? 'bg-[#0F6B5E] text-white' : 'bg-white border border-[#E2E6E0]'
                              }`}
                            >
                              {fb.is_approved_public ? t('منشور للعامة ✓', 'Published ✓') : t('موافقة على النشر', 'Approve Public')}
                            </button>
                          )}
                        </div>
                      </div>
                      {fb.suggestion_text && <p className="text-[#111816]">{t('الاقتراح:', 'Suggestion:')} {fb.suggestion_text}</p>}
                      {fb.issue_text && <p className="text-rose-800">{t('المشكلة:', 'Issue:')} {fb.issue_text}</p>}
                      {fb.ai_sentiment && (
                        <div className="text-[11px] font-mono-tech text-[#0F6B5E]">
                          Voice AI: {fb.ai_sentiment} · {fb.ai_topic} {fb.ai_summary ? `— ${fb.ai_summary}` : ''}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </>
          ) : null}
        </div>
      )}
    </main>
  );
}
