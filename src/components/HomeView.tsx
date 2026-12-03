import React, { useState } from 'react';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  CalendarClock,
  Camera,
  Compass,
  FlaskConical,
  HeartHandshake,
  Info,
  Leaf,
  Lock,
  MapPin,
  MessageCircle,
  MessageSquareHeart,
  Play,
  Sparkles,
  Stethoscope,
  Users,
  Volume2,
} from 'lucide-react';
import { useWateen } from '../context/WateenContext';

type IntakeId = 'earlier' | 'doctor' | 'hospital' | 'followup' | 'family' | 'device' | 'chat';

export function HomeView() {
  const {
    lang,
    t,
    navigateTo,
    navigateProtected,
    openChatWithPrompt,
    largeButtons,
    speakText,
    authUser,
    setOnboardingOpen,
  } = useWateen();

  const [selectedIntake, setSelectedIntake] = useState<IntakeId | null>(null);
  const ArrowIcon = lang === 'ar' ? ArrowLeft : ArrowRight;

  const serviceCards: Array<{
    id: string;
    ar: string;
    en: string;
    descAr: string;
    descEn: string;
    icon: React.ComponentType<{ className?: string }>;
    badgeAr?: string;
    badgeEn?: string;
    requiresAuth?: boolean;
    onClick: () => void;
  }> = [
    {
      id: 'appointments',
      ar: 'المواعيد',
      en: 'Appointments',
      descAr: 'حجز وإنقاذ المواعيد الملغاة في شمال الباطنة.',
      descEn: 'Book open slots & rescue earlier cancellations.',
      icon: CalendarClock,
      onClick: () => navigateTo({ view: 'care', careSubTab: 'appointments' }),
    },
    {
      id: 'assistant',
      ar: 'المساعد الذكي',
      en: 'Smart Assistant',
      descAr: 'محادثة سريعة بالعمانية أو الإنجليزية مرتبطة بقاعدة البيانات.',
      descEn: 'Streaming Arabic & English DB-connected assistant.',
      icon: MessageCircle,
      onClick: () => navigateTo({ view: 'ai', aiSubTab: 'chat' }),
    },
    {
      id: 'hospitals',
      ar: 'المستشفيات',
      en: 'Hospitals Map',
      descAr: 'خريطة تفاعلية لمستشفيات ومجمعات شمال الباطنة.',
      descEn: 'Interactive map across 6 North Al Batinah wilayats.',
      icon: MapPin,
      onClick: () => navigateTo({ view: 'care', careSubTab: 'map' }),
    },
    {
      id: 'doctors',
      ar: 'الأطباء والمناوبات',
      en: 'Doctors & Shifts',
      descAr: 'استعراض التخصصات والأطباء وساعات العيادات.',
      descEn: 'Browse specialists, clinic shifts & direct booking.',
      icon: Stethoscope,
      onClick: () => navigateTo({ view: 'care', careSubTab: 'doctors' }),
    },
    {
      id: 'vision',
      ar: 'الرؤية الحاسوبية',
      en: 'Computer Vision',
      descAr: 'تعرّف على الأدوات الطبية المنزلية عبر الكاميرا.',
      descEn: 'Identify home medical tools via camera or upload.',
      icon: Camera,
      onClick: () => navigateTo({ view: 'ai', aiSubTab: 'vision' }),
    },
    {
      id: 'recovery',
      ar: 'متابعة التعافي',
      en: 'Recovery Follow-Up',
      descAr: 'أرسل حالتك أثناء الانتظار أو بعد العلاج لطبيبك.',
      descEn: 'Send pre-visit & recovery check-ins to your doctor.',
      icon: Activity,
      requiresAuth: !authUser,
      onClick: () => navigateProtected({ view: 'care', careSubTab: 'recovery' }),
    },
    {
      id: 'family',
      ar: 'صحة الأسرة',
      en: 'Family Health',
      descAr: 'رعاية مفوضة وآمنة للأطفال وكبار السن وذوي الهمم.',
      descEn: 'Consent-gated care for children & elderly.',
      icon: Users,
      requiresAuth: !authUser,
      onClick: () => navigateProtected({ view: 'care', careSubTab: 'family' }),
    },
    {
      id: 'ailab',
      ar: 'مختبر الذكاء الاصطناعي',
      en: 'AI LAB',
      descAr: '7 نماذج، استوديو Colab، ومؤشرات الأداء الحقيقية.',
      descEn: '7 models, Colab studio & live latency telemetry.',
      icon: FlaskConical,
      onClick: () => navigateTo({ view: 'lab' }),
    },
    {
      id: 'vision2040',
      ar: 'رؤية عمان 2040',
      en: 'Oman Vision 2040',
      descAr: 'مواءمة أولويات الرؤية الوطنية وخطة التوسع لـ 11 محافظة.',
      descEn: 'National priorities alignment & 11-governorate scale.',
      icon: Compass,
      onClick: () => navigateTo({ view: 'command', commandSubTab: 'vision2040' }),
    },
    {
      id: 'sustainability',
      ar: 'الاستدامة البيئية',
      en: 'Sustainability',
      descAr: 'حاسبة المسافة والوقود وخفض CO₂ وتقليل التنقل.',
      descEn: 'Verified travel CO₂ reduction & WATEEN Green.',
      icon: Leaf,
      onClick: () => navigateTo({ view: 'command', commandSubTab: 'green' }),
    },
    {
      id: 'voice',
      ar: 'الآراء — صوتك يهمنا',
      en: 'WATEEN Voice',
      descAr: 'شارك تقييمك أو اقتراحك بسهولة ودون رقم مدني.',
      descEn: 'Share ratings or suggestions — no Civil ID needed.',
      icon: MessageSquareHeart,
      badgeAr: 'جديد',
      badgeEn: 'New',
      onClick: () => navigateTo({ view: 'voice' }),
    },
    {
      id: 'about',
      ar: 'عن وتين',
      en: 'About WATEEN',
      descAr: 'فلسفة المشروع، الركائز العلمية، وضوابط الخصوصية.',
      descEn: 'Mission, competition pillars & safety guardrails.',
      icon: Info,
      onClick: () => navigateTo({ view: 'about' }),
    },
  ];

  const intakeOptions: Array<{
    id: IntakeId;
    ar: string;
    en: string;
    hintAr: string;
    hintEn: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    {
      id: 'earlier',
      ar: 'أحتاج موعدًا أقرب',
      en: 'Earlier appointment',
      hintAr: 'فحص الفترات الشاغرة والمواعيد المنقذة فورًا.',
      hintEn: 'Search open & rescued cancellation slots.',
      icon: CalendarClock,
    },
    {
      id: 'doctor',
      ar: 'أبحث عن طبيب',
      en: 'Find a doctor',
      hintAr: 'عرض الأطباء والتخصصات وساعات العمل.',
      hintEn: 'Browse specialists and clinic shifts.',
      icon: Stethoscope,
    },
    {
      id: 'hospital',
      ar: 'أبحث عن مؤسسة صحية',
      en: 'Health facility map',
      hintAr: 'مستشفيات ومجمعات شمال الباطنة.',
      hintEn: 'North Al Batinah facilities & distances.',
      icon: MapPin,
    },
    {
      id: 'followup',
      ar: 'أريد متابعة حالتي',
      en: 'Recovery follow-up',
      hintAr: 'إرسال تطورات الحالة للطبيب المسؤول.',
      hintEn: 'Share recovery updates with your physician.',
      icon: Activity,
    },
    {
      id: 'family',
      ar: 'مساعدة أحد أفراد أسرتي',
      en: 'Family member care',
      hintAr: 'متابعة مفوضة للأطفال وكبار السن.',
      hintEn: 'Authorized family care dashboard.',
      icon: Users,
    },
    {
      id: 'device',
      ar: 'التعرف على أداة صحية',
      en: 'Identify medical tool',
      hintAr: 'تصوير أو رفع صورة الأداة للشرح الفوري.',
      hintEn: 'Scan or upload a home medical device.',
      icon: Camera,
    },
    {
      id: 'chat',
      ar: 'التحدث مع وتين',
      en: 'Speak with WATEEN',
      hintAr: 'مساعدة فورية بالصوت أو النص.',
      hintEn: 'Instant voice or text assistance.',
      icon: MessageCircle,
    },
  ];

  const activeIntakeObj = intakeOptions.find((o) => o.id === selectedIntake);

  function executeIntakeAction(id: IntakeId) {
    if (id === 'earlier') navigateTo({ view: 'care', careSubTab: 'appointments' });
    else if (id === 'doctor') navigateTo({ view: 'care', careSubTab: 'doctors' });
    else if (id === 'hospital') navigateTo({ view: 'care', careSubTab: 'map' });
    else if (id === 'followup') navigateProtected({ view: 'care', careSubTab: 'recovery' });
    else if (id === 'family') navigateProtected({ view: 'care', careSubTab: 'family' });
    else if (id === 'device') navigateTo({ view: 'ai', aiSubTab: 'vision' });
    else if (id === 'chat') navigateTo({ view: 'ai', aiSubTab: 'chat' });
  }

  return (
    <main className="max-w-[1440px] mx-auto px-4 sm:px-8 pb-20">
      {/* 1. Concise Hero Section */}
      <section className="pt-8 sm:pt-10 pb-10 border-b border-[#E2E6E0]">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-7 flex flex-col justify-center">
            <div className="text-xs font-medium text-[#4F5E59] flex items-center gap-2 mb-3">
              <span>{t('محافظة شمال الباطنة · سلطنة عُمان', 'North Al Batinah · Sultanate of Oman')}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-tech text-[#0F6B5E] font-semibold">Predict. Connect. Care.</span>
            </div>

            <h1
              className="font-bold tracking-tight text-[#111816] leading-[1.15] max-w-2xl"
              style={{ fontSize: 'clamp(2.25rem, 4.2vw, 3.75rem)', textWrap: 'balance' }}
            >
              {t('الحياة تستحق ألّا تنتظر.', 'Life deserves not to wait.')}
            </h1>

            <p className="mt-4 text-lg sm:text-xl font-medium text-[#35443F] max-w-xl">
              {t('رعاية أذكى. وصول أسهل. مجتمع أكثر صحة.', 'Smarter care. Easier access. Healthier community.')}
            </p>

            {/* Primary CTA + Tour & Listen */}
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => navigateTo({ view: 'experience' })}
                className="inline-flex items-center gap-2.5 px-7 py-3.5 rounded-xl bg-[#0F6B5E] text-white text-sm sm:text-base font-semibold hover:bg-[#0B5349] transition-colors shadow-xs cursor-pointer whitespace-nowrap"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>{t('ابدأ تجربتك', 'Start Your Experience')}</span>
              </button>

              <button
                type="button"
                onClick={() => navigateTo({ view: 'ai', aiSubTab: 'chat' })}
                className="inline-flex items-center gap-2 px-5 py-3.5 rounded-xl border border-[#0F6B5E]/30 bg-white text-sm font-semibold text-[#0F6B5E] hover:border-[#0F6B5E] transition-colors cursor-pointer whitespace-nowrap"
              >
                <MessageCircle className="w-4 h-4" />
                <span>{t('اسأل وتين الآن', 'Ask WATEEN')}</span>
              </button>

              <button
                type="button"
                onClick={() => setOnboardingOpen(true)}
                className="inline-flex items-center gap-1.5 px-4 py-3.5 rounded-xl border border-[#E2E6E0] bg-white text-xs sm:text-sm font-medium text-[#111816] hover:border-[#0F6B5E] transition-colors cursor-pointer whitespace-nowrap"
              >
                <Sparkles className="w-4 h-4 text-[#B5812A]" />
                <span>{t('جولة سريعة', 'Quick Tour')}</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  speakText(
                    t(
                      'الحياة تستحق ألّا تنتظر. رعاية أذكى. وصول أسهل. مجتمع أكثر صحة.',
                      'Life deserves not to wait. Smarter care. Easier access. Healthier community.'
                    )
                  )
                }
                aria-label={t('استمع للتعريف', 'Listen to intro')}
                className="p-3.5 rounded-xl border border-[#E2E6E0] bg-white text-[#0F6B5E] hover:border-[#0F6B5E] transition-colors cursor-pointer"
              >
                <Volume2 className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Visual Focal Card */}
          <div className="lg:col-span-5 relative rounded-2xl overflow-hidden border border-[#E2E6E0] min-h-[260px] lg:min-h-[340px] bg-[#111816]">
            <img
              src="/src/assets/images/hero_oman_care_1796196153147.jpg"
              alt={t('مبنى رعاية صحية عماني هادئ بإضاءة طبيعية', 'Contemporary sunlit Omani healthcare pavilion')}
              loading="lazy"
              decoding="async"
              className="w-full h-full object-cover opacity-90"
              referrerPolicy="no-referrer"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#0B1012]/90 via-[#0B1012]/25 to-transparent" />
            <div className="absolute inset-x-5 bottom-4 text-white">
              <svg
                viewBox="0 0 360 64"
                className="w-full h-14 mb-1"
                aria-label={t('نبض الحياة المتصل بين الفرد والأسرة والمجتمع والمؤسسات', 'Connected pulse from individual to clinics')}
              >
                <path
                  d="M12 36 H70 L84 14 L98 54 L114 22 L128 36 H195 L208 18 L220 48 L232 28 L244 36 H348"
                  fill="none"
                  stroke="#14B8A6"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {[
                  { x: 20, label: t('الفرد', 'Individual') },
                  { x: 128, label: t('الأسرة', 'Family') },
                  { x: 244, label: t('المجتمع', 'Community') },
                  { x: 340, label: t('المؤسسات', 'Clinics') },
                ].map((node, idx) => (
                  <g key={idx}>
                    <circle cx={node.x} cy="36" r="4.5" fill="#F7F8F6" stroke="#B5812A" strokeWidth="2.4" />
                    <text x={node.x} y="59" textAnchor="middle" fill="#E2E8F0" fontSize="10" fontWeight="600">
                      {node.label}
                    </text>
                  </g>
                ))}
              </svg>
            </div>
          </div>
        </div>
      </section>

      {/* 2. All Services — 100% Full-Card Interactive Grid */}
      <section className="py-10 border-b border-[#E2E6E0]">
        <div className="flex flex-wrap items-end justify-between gap-3 mb-5">
          <div>
            <h2 className="text-xl sm:text-2xl font-bold text-[#111816]">
              {t('خدمات وتين — اضغط على أي خدمة للبدء مباشرة', 'WATEEN Services — Click Any Card to Open')}
            </h2>
            <p className="text-xs sm:text-sm text-[#4F5E59] mt-1">
              {t('كل بطاقة تنقلك مباشرة إلى الخدمة المطلوبة دون تعقيد.', 'Every card routes directly to its live workspace.')}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
          {serviceCards.map((card) => {
            const Icon = card.icon;
            return (
              <button
                key={card.id}
                type="button"
                onClick={card.onClick}
                className="group relative flex flex-col justify-between text-start p-5 rounded-2xl bg-white border border-[#E2E6E0] hover:border-[#0F6B5E] hover:shadow-sm transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-[#0F6B5E]"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <div className="w-10 h-10 rounded-xl bg-[#0F6B5E]/10 text-[#0F6B5E] group-hover:bg-[#0F6B5E] group-hover:text-white flex items-center justify-center transition-colors shrink-0">
                      <Icon className="w-5 h-5" />
                    </div>
                    <div className="flex items-center gap-1.5">
                      {card.requiresAuth && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-medium text-[#4F5E59] bg-[#F7F8F6] border border-[#E2E6E0] px-2 py-0.5 rounded-md">
                          <Lock className="w-3 h-3" />
                          {t('يتطلب دخولًا', 'Sign In')}
                        </span>
                      )}
                      {card.badgeAr && (
                        <span className="text-[10px] font-semibold bg-[#B5812A]/15 text-[#9A6818] px-2 py-0.5 rounded-md">
                          {t(card.badgeAr, card.badgeEn || '')}
                        </span>
                      )}
                      <ArrowIcon className="w-4 h-4 text-[#8B9894] group-hover:text-[#0F6B5E] transition-colors" />
                    </div>
                  </div>
                  <h3 className="text-base font-bold text-[#111816] group-hover:text-[#0F6B5E] transition-colors">
                    {t(card.ar, card.en)}
                  </h3>
                  <p className="text-xs sm:text-sm text-[#4F5E59] mt-1 leading-relaxed">
                    {t(card.descAr, card.descEn)}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* 3. One-Tap Guided Intake ("كيف يمكننا مساعدتك اليوم؟") */}
      <section className="py-10 border-b border-[#E2E6E0]">
        <div className="flex flex-wrap items-end justify-between gap-3 mb-5">
          <div>
            <h2 className="text-xl sm:text-2xl font-bold text-[#111816]">
              {t('كيف يمكننا مساعدتك اليوم؟', 'How can we help you today?')}
            </h2>
            <p className="text-xs sm:text-sm text-[#4F5E59] mt-1">
              {t('اختيار بنقرة واحدة دون الحاجة للكتابة.', 'One-tap pictorial start — no typing needed.')}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {intakeOptions.map((opt) => {
            const Icon = opt.icon;
            const isSelected = selectedIntake === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSelectedIntake(opt.id)}
                className={`flex items-start gap-3 text-start rounded-2xl border transition-colors cursor-pointer ${
                  largeButtons ? 'p-5' : 'p-4'
                } ${
                  isSelected
                    ? 'bg-[#0F6B5E] text-white border-[#0F6B5E]'
                    : 'bg-white text-[#111816] border-[#E2E6E0] hover:border-[#0F6B5E]'
                }`}
              >
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                    isSelected ? 'bg-white/15 text-white' : 'bg-[#0F6B5E]/10 text-[#0F6B5E]'
                  }`}
                >
                  <Icon className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="font-semibold text-sm">{t(opt.ar, opt.en)}</div>
                  <div className={`text-xs mt-0.5 ${isSelected ? 'text-white/85' : 'text-[#4F5E59]'}`}>
                    {t(opt.hintAr, opt.hintEn)}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {activeIntakeObj && (
          <div className="mt-4 p-5 rounded-2xl bg-white border border-[#0F6B5E]/40 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="w-11 h-11 rounded-xl bg-[#0F6B5E]/10 text-[#0F6B5E] flex items-center justify-center shrink-0">
                <HeartHandshake className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-[#111816]">{t(activeIntakeObj.ar, activeIntakeObj.en)}</h3>
                <p className="text-xs text-[#4F5E59]">{t(activeIntakeObj.hintAr, activeIntakeObj.hintEn)}</p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => executeIntakeAction(activeIntakeObj.id)}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0F6B5E] text-white text-xs sm:text-sm font-semibold hover:bg-[#0B5349] transition-colors cursor-pointer"
              >
                <span>{t('الانتقال للخدمة الآن', 'Open Service Now')}</span>
                <ArrowIcon className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => openChatWithPrompt(t(activeIntakeObj.ar, activeIntakeObj.en), true)}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[#E2E6E0] bg-[#F7F8F6] text-xs font-medium hover:border-[#0F6B5E] cursor-pointer"
              >
                <MessageCircle className="w-4 h-4 text-[#0F6B5E]" />
                <span>{t('اسأل وتين', 'Ask WATEEN')}</span>
              </button>
            </div>
          </div>
        )}
      </section>

      {/* 4. Compact Learn-More Accordion & Clear Health Safety Note */}
      <section className="pt-8 space-y-4">
        <details className="rounded-2xl bg-white border border-[#E2E6E0] p-5 group">
          <summary className="cursor-pointer font-bold text-sm sm:text-base text-[#111816] flex items-center justify-between list-none">
            <span>{t('اعرف المزيد: كيف يحقق وتين رعاية أسرع دون إلغاء آلي أو تشخيص؟', 'Learn More: How WATEEN orchestrates care safely')}</span>
            <span className="text-xs font-semibold text-[#0F6B5E]">{t('عرض التفاصيل', 'Expand')}</span>
          </summary>
          <div className="mt-4 pt-4 border-t border-[#E2E6E0] grid grid-cols-1 md:grid-cols-3 gap-4 text-xs sm:text-sm text-[#4F5E59] leading-relaxed">
            <div>
              <strong className="text-[#111816] block mb-1">{t('1. إنقاذ المواعيد الملغاة', '1. Atomic Slot Rescue')}</strong>
              {t('تحويل أي موعد ملغى فورًا لمريض منتظر بأولوية عادلة ومنع الحجز المزدوج.', 'Instant slot rescue with atomic booking lock.')}
            </div>
            <div>
              <strong className="text-[#111816] block mb-1">{t('2. خصوصية وطنية وأسرية', '2. Family & Role Privacy')}</strong>
              {t('لا تعرض بيانات الأسرة أو المريض إلا بتفويض صريح وصلاحية من الخادم.', 'Server-enforced consent & RBAC.')}
            </div>
            <div>
              <strong className="text-[#111816] block mb-1">{t('3. تنبيه سلامة أساسي', '3. Safety Boundary')}</strong>
              {t('وتين أداة مساندة ولا يقدم تشخيصًا طبيًا. في الطوارئ اتصل فورًا بـ 9999.', 'Decision support only — dial 9999 in emergencies.')}
            </div>
          </div>
        </details>

        <div className="pt-4 flex flex-wrap items-center justify-between gap-3 text-xs text-[#4F5E59]">
          <div>
            <strong className="text-[#111816]">{t('WATEEN AI | وَتِين', 'WATEEN AI')}</strong> —{' '}
            {t(
              'نموذج مساندة ذكي لمحافظة شمال الباطنة · لا يستبدل تطبيق شفاء أو التقييم الطبي (طوارئ عُمان: 9999).',
              'Smart support prototype for North Al Batinah · Does not replace MOH Shifa or emergency care (9999).'
            )}
          </div>
          <div className="flex items-center gap-4 shrink-0">
            <button type="button" onClick={() => navigateTo({ view: 'voice' })} className="hover:text-[#0F6B5E] underline underline-offset-4 cursor-pointer">
              {t('صوتك يهمنا', 'WATEEN Voice')}
            </button>
            <button type="button" onClick={() => navigateTo({ view: 'about' })} className="hover:text-[#0F6B5E] underline underline-offset-4 cursor-pointer">
              {t('عن وتين', 'About WATEEN')}
            </button>
          </div>
        </div>
      </section>
    </main>
  );
}
