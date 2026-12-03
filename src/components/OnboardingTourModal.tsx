import React, { useState } from 'react';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  CalendarClock,
  Camera,
  CheckCircle2,
  MessageCircle,
  MessageSquareHeart,
  X,
} from 'lucide-react';
import { useWateen } from '../context/WateenContext';
import type { ActiveView } from '../types/wateen';

export function OnboardingTourModal() {
  const { onboardingOpen, dismissOnboarding, navigateTo, lang, t } = useWateen();
  const [step, setStep] = useState(0);

  if (!onboardingOpen) return null;

  const NextArrow = lang === 'ar' ? ArrowLeft : ArrowRight;

  const steps: Array<{
    titleAr: string;
    titleEn: string;
    descAr: string;
    descEn: string;
    icon: React.ComponentType<{ className?: string }>;
    target?: { view: ActiveView; careSubTab?: string; aiSubTab?: string };
  }> = [
    {
      titleAr: '1. البحث عن موعد أقرب وإنقاذ المواعيد',
      titleEn: '1. Find Earlier Slots & Slot Rescue',
      descAr: 'اكتشف المواعيد المتاحة في شمال الباطنة أو اقبل المواعيد الملغاة فور توفرها.',
      descEn: 'Discover open clinic slots in North Al Batinah or accept rescued cancellations.',
      icon: CalendarClock,
      target: { view: 'care', careSubTab: 'appointments' },
    },
    {
      titleAr: '2. التحدث مع المساعد الذكي وتين',
      titleEn: '2. Chat with WATEEN AI',
      descAr: 'اسأل باللهجة العمانية أو الفصحى أو الإنجليزية مع بث فوري ومؤشرات مرتبطة بقاعدة البيانات.',
      descEn: 'Ask in Omani Arabic or English with real-time streaming and live database tools.',
      icon: MessageCircle,
      target: { view: 'ai', aiSubTab: 'chat' },
    },
    {
      titleAr: '3. استخدام الكاميرا للأدوات الطبية',
      titleEn: '3. Identify Home Medical Tools',
      descAr: 'صوّر جهاز الضغط أو الأكسجين للتعرف عليه وسماع طريقة استخدامه التعليمية.',
      descEn: 'Scan or upload a photo of your home medical device for safe educational guidance.',
      icon: Camera,
      target: { view: 'ai', aiSubTab: 'vision' },
    },
    {
      titleAr: '4. متابعة الحالة وصحة الأسرة',
      titleEn: '4. Recovery Follow-Up & Family Care',
      descAr: 'سجل مؤشراتك أثناء الانتظار وبعد العلاج لطبيبك، وتابع أسرتك بتفويض آمن.',
      descEn: 'Log recovery check-ins for your doctor and manage authorized family profiles.',
      icon: Activity,
      target: { view: 'care', careSubTab: 'recovery' },
    },
    {
      titleAr: '5. صوتك يصنع الفرق',
      titleEn: '5. Share Your Voice & Feedback',
      descAr: 'قيّم تجربتك أو أرسل اقتراحًا بسهولة دون الحاجة للرقم المدني لتطوير وتين.',
      descEn: 'Rate your experience or submit suggestions anonymously without a Civil ID.',
      icon: MessageSquareHeart,
      target: { view: 'voice' },
    },
  ];

  const current = steps[step];
  const Icon = current.icon;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0B1012]/70 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={t('جولة تعريفية سريعة في وتين', 'WATEEN Quick Welcome Tour')}
    >
      <div className="w-full max-w-lg rounded-2xl bg-white border border-[#E2E6E0] shadow-xl overflow-hidden">
        <div className="px-5 py-4 bg-[#0F6B5E] text-white flex items-center justify-between">
          <div>
            <div className="text-[11px] font-mono-tech text-white/80">WATEEN AI · {t('جولة البداية السريعة', 'Quick Intro Tour')}</div>
            <h2 className="text-base font-bold mt-0.5">{t('مرحبًا بك في وتين', 'Welcome to WATEEN')}</h2>
          </div>
          <button
            type="button"
            onClick={dismissOnboarding}
            aria-label={t('تخطي الجولة', 'Skip Tour')}
            className="text-xs px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 cursor-pointer flex items-center gap-1"
          >
            <span>{t('تخطي', 'Skip')}</span>
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {/* Progress dots */}
          <div className="flex items-center gap-2">
            {steps.map((_, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => setStep(idx)}
                aria-label={`${t('الخطوة', 'Step')} ${idx + 1}`}
                className={`h-2 rounded-full transition-all cursor-pointer ${
                  idx === step ? 'w-8 bg-[#0F6B5E]' : idx < step ? 'w-4 bg-[#0F6B5E]/40' : 'w-4 bg-[#E2E6E0]'
                }`}
              />
            ))}
          </div>

          <div className="flex items-start gap-4">
            <div className="w-12 h-12 rounded-2xl bg-[#0F6B5E]/10 text-[#0F6B5E] flex items-center justify-center shrink-0">
              <Icon className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-[#111816]">{t(current.titleAr, current.titleEn)}</h3>
              <p className="text-sm text-[#4F5E59] mt-1.5 leading-relaxed">{t(current.descAr, current.descEn)}</p>
            </div>
          </div>

          <div className="flex items-center justify-between pt-3 border-t border-[#E2E6E0] gap-2">
            <button
              type="button"
              disabled={step === 0}
              onClick={() => setStep((s) => Math.max(0, s - 1))}
              className="px-3.5 py-2 rounded-xl border border-[#E2E6E0] text-xs font-semibold text-[#4F5E59] disabled:opacity-40 cursor-pointer"
            >
              {t('السابق', 'Previous')}
            </button>

            <div className="flex items-center gap-2">
              {current.target && (
                <button
                  type="button"
                  onClick={() => {
                    dismissOnboarding();
                    navigateTo(current.target!);
                  }}
                  className="px-3.5 py-2 rounded-xl border border-[#0F6B5E] text-[#0F6B5E] text-xs font-semibold hover:bg-[#0F6B5E]/5 cursor-pointer"
                >
                  {t('جرّبها الآن', 'Try Now')}
                </button>
              )}

              {step < steps.length - 1 ? (
                <button
                  type="button"
                  onClick={() => setStep((s) => s + 1)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F6B5E] text-white text-xs font-semibold hover:bg-[#0B5349] cursor-pointer"
                >
                  <span>{t('التالي', 'Next')}</span>
                  <NextArrow className="w-3.5 h-3.5" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={dismissOnboarding}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F6B5E] text-white text-xs font-semibold hover:bg-[#0B5349] cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{t('ابدأ استخدام وتين', 'Start Using WATEEN')}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
