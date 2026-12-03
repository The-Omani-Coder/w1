import React from 'react';
import {
  Award,
  Cpu,
  Eye,
  HeartPulse,
  Lock,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { useWateen } from '../context/WateenContext';

export default function AboutWateenView() {
  const { t, navigateTo, setOnboardingOpen } = useWateen();

  const pillars = [
    {
      icon: Cpu,
      titleAr: '1. النموذج اللغوي المصغّر (Micro LLM)',
      titleEn: '1. Micro LLM (Qwen2.5-0.5B-Instruct + LoRA)',
      bodyAr: 'مجموعة بيانات منظمة من 3,637 سطر JSONL مقسمة دون تداخل لدعم تصنيف النوايا باللهجة العمانية والإنجليزية، مع دفتر تدريب جاهز على Colab.',
      bodyEn: '3,637 zero-overlap JSONL dataset with Qwen2.5 LoRA training pipeline and Colab notebook.',
    },
    {
      icon: Eye,
      titleAr: '2. كشف الأدوات الصحية (YOLO11n)',
      titleEn: '2. Medical Tool Object Detection (YOLO11n)',
      bodyAr: 'كشف 5 أدوات صحية منزلية عبر الكاميرا أو الصور وربطها بإرشادات موثقة من وزارة الصحة ومنظمة الصحة العالمية دون أي صناديق كشف وهمية.',
      bodyEn: '5 home medical device classes linked to verified guidance — zero fabricated bounding boxes.',
    },
    {
      icon: HeartPulse,
      titleAr: '3. الرعاية الذكية وتقليل الانتظار',
      titleEn: '3. Smart Healthcare & Slot Rescue',
      bodyAr: 'توقع ضغط العيادات، موازنة السعة بين مستشفيات شمال الباطنة بقيود صارمة، إنقاذ المواعيد الملغاة، ومتابعة حالة المريض مع طبيبه.',
      bodyEn: 'Demand forecasting, zero-violation capacity balancing, atomic slot rescue, and physician-linked care.',
    },
    {
      icon: Award,
      titleAr: '4. واجهة ميسّرة متوافقة مع WCAG 2.2 AA',
      titleEn: '4. Accessible Bilingual Interface',
      bodyAr: 'واجهة عربية وإنجليزية سريعة بنقرة واحدة، دعم صوتي وقارئ شاشة، وتجربة محاكاة شاملة للمحكمين.',
      bodyEn: 'Fast RTL/LTR UI with one-tap intake, voice support, and full judge experience flow.',
    },
  ];

  return (
    <main className="max-w-5xl mx-auto px-4 sm:px-6 py-10 space-y-8 pb-20">
      <section className="bg-white border border-[#E2E6E0] rounded-2xl p-6 sm:p-8 space-y-4">
        <div className="text-xs font-mono-tech text-[#0F6B5E] font-semibold">ABOUT WATEEN AI · عن وتين</div>
        <h1 className="text-2xl sm:text-3xl font-bold text-[#111816]">
          {t('الحياة تستحق ألّا تنتظر — منظومة صحية استباقية لسلطنة عُمان', 'Life deserves not to wait — Proactive care for Oman')}
        </h1>
        <p className="text-sm sm:text-base text-[#4F5E59] leading-relaxed">
          {t(
            'وَتِين مشروع مشارك في مسابقة الذكاء الاصطناعي الوطنية في سلطنة عُمان، ينطلق من محافظة شمال الباطنة ليحول قوائم الانتظار الصامتة إلى تنسيق ذكي يربط المريض والأسرة والطبيب والمؤسسة الصحية بسهولة وشفافية.',
            'WATEEN AI is a national AI competition platform starting in North Al Batinah, Sultanate of Oman, transforming silent waitlists into proactive, transparent care coordination.'
          )}
        </p>

        <div className="flex flex-wrap gap-3 pt-2">
          <button
            type="button"
            onClick={() => navigateTo({ view: 'experience' })}
            className="px-5 py-2.5 rounded-xl bg-[#0F6B5E] text-white text-sm font-semibold hover:bg-[#0B5349] cursor-pointer"
          >
            {t('ابدأ تجربة وتين', 'Start Experience')}
          </button>
          <button
            type="button"
            onClick={() => setOnboardingOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-[#E2E6E0] text-sm font-medium hover:border-[#0F6B5E] cursor-pointer"
          >
            <Sparkles className="w-4 h-4 text-[#B5812A]" />
            {t('إعادة عرض جولة الترحيب', 'Replay Intro Tour')}
          </button>
          <button
            type="button"
            onClick={() => navigateTo({ view: 'lab' })}
            className="px-4 py-2.5 rounded-xl border border-[#E2E6E0] text-sm font-medium hover:border-[#0F6B5E] cursor-pointer"
          >
            {t('الانتقال إلى AI LAB', 'Open AI LAB')}
          </button>
        </div>
      </section>

      {/* Accordion Pillars */}
      <section className="space-y-3">
        <h2 className="text-lg font-bold text-[#111816]">
          {t('ركائز المنظومة (اضغط لعرض التفاصيل)', 'Platform Pillars (Expand for Details)')}
        </h2>
        {pillars.map((p, i) => {
          const Icon = p.icon;
          return (
            <details key={i} className="bg-white border border-[#E2E6E0] rounded-2xl p-4 sm:p-5">
              <summary className="cursor-pointer font-bold text-sm sm:text-base text-[#111816] flex items-center gap-3 list-none">
                <div className="w-9 h-9 rounded-xl bg-[#0F6B5E]/10 text-[#0F6B5E] flex items-center justify-center shrink-0">
                  <Icon className="w-4 h-4" />
                </div>
                <span className="flex-1">{t(p.titleAr, p.titleEn)}</span>
              </summary>
              <p className="mt-3 pt-3 border-t border-[#E2E6E0] text-sm text-[#4F5E59] leading-relaxed">
                {t(p.bodyAr, p.bodyEn)}
              </p>
            </details>
          );
        })}
      </section>

      {/* Privacy & Clinical Safety Boundaries */}
      <section className="grid sm:grid-cols-2 gap-4">
        <div className="bg-white border border-[#E2E6E0] rounded-2xl p-5 space-y-2">
          <div className="flex items-center gap-2 font-bold text-sm text-[#111816]">
            <Lock className="w-4 h-4 text-[#0F6B5E]" />
            <span>{t('الخصوصية والأمن', 'Privacy & Security')}</span>
          </div>
          <p className="text-xs sm:text-sm text-[#4F5E59] leading-relaxed">
            {t(
              'لا تُخزَّن رموز الجلسة أو البيانات الصحية في متصفحك، ولا تُنشر آراء المستخدمين دون موافقتهم ومراجعتها.',
              'Session tokens and health records stay server-authorized; user feedback is never published without consent.'
            )}
          </p>
        </div>

        <div className="bg-rose-50 border border-rose-200 rounded-2xl p-5 space-y-2">
          <div className="flex items-center gap-2 font-bold text-sm text-rose-900">
            <ShieldAlert className="w-4 h-4 text-rose-700" />
            <span>{t('حدود السلامة الطبية', 'Clinical Safety Boundary')}</span>
          </div>
          <p className="text-xs sm:text-sm text-rose-900 leading-relaxed">
            {t(
              'وتين لا يقدم تشخيصًا ولا وصفات دوائية ولا يستبدل نظام شفاء. في الحالات الطارئة اتصل فورًا بالرقم 9999.',
              'WATEEN does not diagnose or prescribe and does not replace Shifa. For emergencies call 9999 immediately.'
            )}
          </p>
        </div>
      </section>
    </main>
  );
}
