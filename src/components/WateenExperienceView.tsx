import React, { useState } from 'react';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  Award,
  CalendarClock,
  CheckCircle2,
  Cpu,
  Eye,
  HeartPulse,
  Leaf,
  MessageSquare,
  Play,
  RotateCcw,
  Sparkles,
  Zap,
} from 'lucide-react';
import { useWateen } from '../context/WateenContext';

interface SceneInfo {
  num: number;
  titleAr: string;
  titleEn: string;
  summaryAr: string;
  summaryEn: string;
}

const SCENES: SceneInfo[] = [
  { num: 1, titleAr: 'مشكلة الانتظار الطويل (45 يومًا)', titleEn: 'The 45-Day Wait Problem', summaryAr: 'استعراض موعد المريض التجريبي سالم المقبالي في طب العيون بعد 45 يومًا.', summaryEn: 'Inspect Salem’s 45-day Ophthalmology appointment.' },
  { num: 2, titleAr: 'التنبؤ بضغط العيادات (WATEEN Flow)', titleEn: 'Clinic Congestion Forecasting', summaryAr: 'تشغيل نموذج التنبؤ الفعلي لقياس ذروة الطلب في مستشفى صحار مقابل صحم.', summaryEn: 'Run live ML demand forecasting for Sohar vs Saham.' },
  { num: 3, titleAr: 'موازنة الأحمال بالقيود (WATEEN Balance)', titleEn: 'Zero-Violation Balance Optimizer', summaryAr: 'إعادة توزيع ذكية مع التحقق من جميع القيود دون نقل تلقائي.', summaryEn: 'Run constraint solver checking 0 violations.' },
  { num: 4, titleAr: 'المساعد الذكي بأدوات حية (WATEEN Chat)', titleEn: 'Live Gemini Chatbot + DB Tools', summaryAr: 'سؤال حقيقي للمساعد: «هل يوجد موعد أقرب؟» واستدعاء دوال قاعدة البيانات.', summaryEn: 'Query live assistant with real database tool calls.' },
  { num: 5, titleAr: 'النموذج اللغوي المصغّر (Micro LLM)', titleEn: 'Omani Micro LLM Endpoint', summaryAr: 'اختبار فهم اللهجة العُمانية عبر /api/micro-llm/predict بكل شفافية.', summaryEn: 'Probe /api/micro-llm/predict with Omani Arabic input.' },
  { num: 6, titleAr: 'إنقاذ المواعيد الذري (Slot Rescue)', titleEn: 'Atomic Slot Rescue (-42 Days)', summaryAr: 'قبول موعد مُلغى بعد 3 أيام بدل 45 يومًا ومنع الحجز المزدوج.', summaryEn: 'Accept rescued 3-day offer with SQLite atomic locking.' },
  { num: 7, titleAr: 'كشف الأدوات الطبية (Object Detection)', titleEn: 'YOLO11n Vision Inspection', summaryAr: 'فحص /api/vision/detect وعرض الحالة الحقيقية للنموذج والتوعية.', summaryEn: 'Test /api/vision/detect with honest runtime reporting.' },
  { num: 8, titleAr: 'متابعة ما قبل الزيارة وربط الطبيب', titleEn: 'Pre-Visit Care to Doctor Loop', summaryAr: 'إرسال استبانة مريض وظهورها الفوري لدى طبيب العيادة للمراجعة.', summaryEn: 'Submit patient check-in and trigger clinician review alert.' },
  { num: 9, titleAr: 'الأثر البيئي (WATEEN Green)', titleEn: 'Travel & CO₂ Verification', summaryAr: 'حساب خفض المسافة والانبعاثات عند اختيار مرفق أقرب.', summaryEn: 'Compute verified distance & CO₂ emission delta.' },
  { num: 10, titleAr: 'ملخص الجاهزية والأمان والتوسع', titleEn: 'Readiness & Oman Vision 2040', summaryAr: 'الانتقال المباشر لمختبر النماذج والجاهزية التنافسية.', summaryEn: 'Inspect readiness scorecard & national scaling plan.' },
];

export default function WateenExperienceView() {
  const { lang, t, authUser, login, authFetch, setActiveView, openChatWithPrompt } = useWateen();
  const [scene, setScene] = useState(1);
  const [busy, setBusy] = useState(false);
  const [outputs, setOutputs] = useState<Record<number, unknown>>({});
  const [resetMsg, setResetMsg] = useState<string | null>(null);

  const ensurePatientLogin = async () => {
    if (authUser?.patientId) return true;
    const res = await login('00000001', '1234');
    return res.ok;
  };

  const runCurrentScene = async () => {
    setBusy(true);
    try {
      if (scene === 1) {
        await ensurePatientLogin();
        const r = await authFetch('/api/patient/dashboard');
        const d = await r.json();
        setOutputs((prev) => ({ ...prev, 1: d.appointments?.[0] || d }));
      } else if (scene === 2) {
        const r = await fetch('/api/ml/forecast', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ hospitalCode: 'SOHAR_HOSP', specialtyCode: 'ophthalmology' }),
        });
        const d = await r.json();
        setOutputs((prev) => ({
          ...prev,
          2: { bestModel: d.bestModel, metrics: d.modelComparison[0], nextDay: d.upcomingForecast[0], alternatives: d.availableAlternatives },
        }));
      } else if (scene === 3) {
        const r = await authFetch('/api/optimization/balance', {
          method: 'POST',
          body: JSON.stringify({ specialtyCode: 'ophthalmology' }),
        });
        const d = await r.json();
        setOutputs((prev) => ({
          ...prev,
          3: {
            avgWaitBeforeDays: d.avgWaitBeforeDays,
            avgWaitAfterDays: d.avgWaitAfterDays,
            constraintViolations: d.constraintViolations,
            sampleProposal: d.proposals?.[0] || null,
          },
        }));
      } else if (scene === 4) {
        await ensurePatientLogin();
        openChatWithPrompt(t('هل يوجد موعد أقرب لطب العيون في شمال الباطنة؟', 'Is there an earlier Ophthalmology appointment in North Al Batinah?'), true);
      } else if (scene === 5) {
        const r = await fetch('/api/micro-llm/predict', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: 'ياخوي أبغى موعد عيون أقرب في صحم لأن صحار زحمة' }),
        });
        const data = await r.json();
        setOutputs((prev) => ({ ...prev, 5: data }));
      } else if (scene === 6) {
        await ensurePatientLogin();
        const dash = await (await authFetch('/api/patient/dashboard')).json();
        const offer = dash.offers?.[0];
        if (!offer) {
          setOutputs((prev) => ({ ...prev, 6: { note: t('تم قبول العرض مسبقًا — استخدم زر إعادة الضبط أدناه لتجربة العرض مجددًا.', 'Offer already accepted — use Reset Session below to replay.') } }));
        } else {
          const acc = await authFetch(`/api/offers/${offer.id}/accept`, { method: 'POST' });
          const accData = await acc.json();
          setOutputs((prev) => ({ ...prev, 6: accData }));
        }
      } else if (scene === 7) {
        // Minimal 1x1 valid PNG data URI to demonstrate live endpoint verification honestly
        const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
        const r = await fetch('/api/vision/detect', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ imageBase64: tinyPng, mode: 'yolo' }),
        });
        const vData = await r.json();
        setOutputs((prev) => ({ ...prev, 7: vData }));
      } else if (scene === 8) {
        await ensurePatientLogin();
        const dash = await (await authFetch('/api/patient/dashboard')).json();
        const plan = dash.recoveryPlans?.[0];
        if (plan) {
          const r = await authFetch('/api/care/responses', {
            method: 'POST',
            body: JSON.stringify({
              planId: plan.id,
              feelingScore: 2,
              painLevel: 7,
              symptomChanged: true,
              followingInstructions: true,
              needsContact: true,
              notes: 'تجربة المحكم: ألم متوسط بعد القطرة وتغير طفيف في الأعراض.',
            }),
          });
          const careData = await r.json();
          setOutputs((prev) => ({ ...prev, 8: careData }));
        }
      } else if (scene === 9) {
        const r = await fetch('/api/green/calculate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ distanceBeforeKm: 29, distanceAfterKm: 12.4, trips: 150, fuelLitersPer100Km: 8.5 }),
        });
        const gData = await r.json();
        setOutputs((prev) => ({ ...prev, 9: gData }));
      } else if (scene === 10) {
        const r = await fetch('/api/ai-lab/models');
        const d = await r.json();
        setOutputs((prev) => ({ ...prev, 10: d.readiness }));
      }
    } finally {
      setBusy(false);
    }
  };

  const handleResetDemo = async () => {
    setResetMsg(null);
    await ensurePatientLogin();
    const resp = await authFetch('/api/experience/reset', { method: 'POST' });
    const data = await resp.json();
    if (resp.ok) {
      setOutputs({});
      setScene(1);
      setResetMsg(t(data.messageAr || 'تمت إعادة ضبط تجربة المحكم بنجاح.', 'Demo scenario safely reset.'));
    } else {
      setResetMsg(data.error || 'Reset failed');
    }
  };

  const current = SCENES[scene - 1];

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      {/* Header */}
      <div className="bg-[#0B1012] text-[#F1F5F3] rounded-2xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4 border border-[#243235]">
        <div>
          <div className="text-xs font-mono-tech text-[#E0A94F] flex items-center gap-1.5">
            <Sparkles className="w-4 h-4" />
            <span>THE WATEEN EXPERIENCE · 10-SCENE INTERACTIVE JUDGE MODE</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold mt-1">
            {t('جولة المحكم التفاعلية المتكاملة (10 مشاهد حية)', '10-Scene Live Judge Walkthrough')}
          </h1>
          <p className="text-sm text-[#9FB2AC] mt-1">
            {t('كل مشهد ينفذ نداءً حقيقيًا على قاعدة البيانات والنماذج والخدمات الحية أمام لجنة التحكيم.', 'Every scene executes live backend endpoints against SQLite, ML engines, and AI providers.')}
          </p>
        </div>

        <button
          type="button"
          onClick={handleResetDemo}
          className="px-4 py-2.5 bg-[#1B2629] hover:bg-[#243235] border border-[#34484D] rounded-xl text-xs font-semibold flex items-center gap-2 cursor-pointer shrink-0"
        >
          <RotateCcw className="w-4 h-4 text-[#5EEAD4]" />
          <span>{t('إعادة ضبط سيناريو المحكم', 'Reset Demo Scenario')}</span>
        </button>
      </div>

      {resetMsg && (
        <div className="bg-[#E6F4F1] border border-[#B6DFD7] text-[#0F6B5E] rounded-xl px-4 py-3 text-sm font-medium">
          {resetMsg}
        </div>
      )}

      {/* Scene Timeline Selector */}
      <div className="grid grid-cols-2 sm:grid-cols-5 lg:grid-cols-10 gap-2">
        {SCENES.map((s) => {
          const active = s.num === scene;
          const done = Boolean(outputs[s.num]);
          return (
            <button
              key={s.num}
              type="button"
              onClick={() => setScene(s.num)}
              className={`p-2.5 rounded-xl border text-center transition cursor-pointer ${
                active
                  ? 'bg-[#0F6B5E] border-[#0F6B5E] text-white'
                  : done
                  ? 'bg-[#E6F4F1] border-[#B6DFD7] text-[#0F6B5E]'
                  : 'bg-white border-[#E2E6E0] text-[#35443F] hover:border-[#0F6B5E]'
              }`}
            >
              <div className="font-mono-tech text-xs font-bold">#{s.num}</div>
              <div className="text-[11px] truncate mt-0.5">{t(s.titleAr.split('(')[0], s.titleEn.split(' ')[0])}</div>
            </button>
          );
        })}
      </div>

      {/* Active Scene Card */}
      <div className="bg-white border border-[#E2E6E0] rounded-2xl p-6 space-y-5 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#ECEFED] pb-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#E6F4F1] text-[#0F6B5E] flex items-center justify-center font-mono-tech font-bold shrink-0">
              {current.num}
            </div>
            <div>
              <h2 className="text-xl font-bold text-[#111816]">{t(current.titleAr, current.titleEn)}</h2>
              <p className="text-sm text-[#4F5E59] mt-0.5">{t(current.summaryAr, current.summaryEn)}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={busy}
              onClick={runCurrentScene}
              className="px-5 py-2.5 bg-[#0F6B5E] hover:bg-[#0B5349] text-white rounded-xl font-semibold text-sm flex items-center gap-2 cursor-pointer disabled:opacity-60"
            >
              <Play className="w-4 h-4" />
              <span>
                {busy
                  ? t('جاري التنفيذ...', 'Executing...')
                  : scene === 4
                  ? t('افتح المحادثة واسأل المساعد الحي', 'Open Live Chat Query')
                  : t('تنفيذ المشهد على الخادم الحي', 'Execute Live Scene')}
              </span>
            </button>
          </div>
        </div>

        {/* Result Output */}
        {outputs[scene] ? (
          <div className="space-y-2">
            <div className="text-xs font-semibold text-[#0F6B5E] flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4" />
              <span>{t('النتيجة الحية من الخادم:', 'Live Server Output:')}</span>
            </div>
            <pre className="bg-[#0B1012] text-[#D5E1DD] rounded-xl p-4 text-xs font-mono-tech overflow-x-auto max-h-80" dir="ltr">
              {JSON.stringify(outputs[scene], null, 2)}
            </pre>
          </div>
        ) : (
          <div className="bg-[#F7F8F6] border border-[#E2E6E0] rounded-xl p-6 text-center text-sm text-[#4F5E59]">
            {t('اضغط «تنفيذ المشهد على الخادم الحي» لعرض المخرجات الفعلية لهذا المشهد.', 'Click "Execute Live Scene" to run the real backend action for this scene.')}
          </div>
        )}

        {/* Quick jump links & Prev/Next */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#ECEFED]">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={scene <= 1}
              onClick={() => setScene((s) => Math.max(1, s - 1))}
              className="px-3.5 py-2 border border-[#D4DBD7] rounded-xl text-xs font-semibold flex items-center gap-1 disabled:opacity-40 cursor-pointer"
            >
              {lang === 'ar' ? <ArrowRight className="w-4 h-4" /> : <ArrowLeft className="w-4 h-4" />}
              <span>{t('السابق', 'Previous')}</span>
            </button>
            <button
              type="button"
              disabled={scene >= 10}
              onClick={() => setScene((s) => Math.min(10, s + 1))}
              className="px-3.5 py-2 border border-[#D4DBD7] rounded-xl text-xs font-semibold flex items-center gap-1 disabled:opacity-40 cursor-pointer"
            >
              <span>{t('التالي', 'Next')}</span>
              {lang === 'ar' ? <ArrowLeft className="w-4 h-4" /> : <ArrowRight className="w-4 h-4" />}
            </button>
          </div>

          <div className="flex flex-wrap gap-2 text-xs">
            <button type="button" onClick={() => setActiveView('care')} className="px-3 py-1.5 rounded-lg bg-[#F0F4F2] text-[#0F6B5E] font-medium cursor-pointer flex items-center gap-1">
              <CalendarClock className="w-3.5 h-3.5" /> {t('بوابة الرعاية والطبيب', 'Care & Doctor')}
            </button>
            <button type="button" onClick={() => setActiveView('ai')} className="px-3 py-1.5 rounded-lg bg-[#F0F4F2] text-[#0F6B5E] font-medium cursor-pointer flex items-center gap-1">
              <Eye className="w-3.5 h-3.5" /> {t('المساعد والرؤية', 'Chat & Vision')}
            </button>
            <button type="button" onClick={() => setActiveView('command')} className="px-3 py-1.5 rounded-lg bg-[#F0F4F2] text-[#0F6B5E] font-medium cursor-pointer flex items-center gap-1">
              <Activity className="w-3.5 h-3.5" /> {t('مركز القيادة', 'Command Center')}
            </button>
            <button type="button" onClick={() => setActiveView('lab')} className="px-3 py-1.5 rounded-lg bg-[#F0F4F2] text-[#0F6B5E] font-medium cursor-pointer flex items-center gap-1">
              <Award className="w-3.5 h-3.5" /> {t('مختبر النماذج والجاهزية', 'AI Lab & Readiness')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
