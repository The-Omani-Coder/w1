import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRightLeft,
  BarChart3,
  CheckCircle2,
  Compass,
  Leaf,
  Lock,
  ShieldCheck,
  Sliders,
  Sparkles,
  Sun,
  TrendingDown,
} from 'lucide-react';
import { useWateen } from '../context/WateenContext';
import type { ForecastOutput } from '../../backend/ml/forecastingEngine';
import type { NoShowPredictionResult } from '../../backend/ml/noshowEngine';
import type { BalanceRunResult } from '../../optimization/balanceEngine';
import solarClinicImg from '../assets/images/solar_clinic_future_1796196154328.jpg';

type CommandTab = 'flow' | 'balance' | 'predict' | 'green' | 'vision2040';

interface CommandOverview {
  hospitalLoads: Array<{
    code: string;
    name_ar: string;
    name_en: string;
    wilayat_ar: string;
    occupancy_pct: number;
    avg_wait_days: number;
    total_cancellations: number;
    total_no_shows: number;
    doctors_count: number;
    waitlist_count: number;
  }>;
  impact: {
    rescuedSlotsAccepted: number;
    totalDaysSaved: number;
    activeWaitlistCount: number;
    careCheckinsLogged: number;
    latestOptimization: {
      avgWaitBeforeDays: number;
      avgWaitAfterDays: number;
      utilizationBeforePct: number;
      utilizationAfterPct: number;
      constraintViolations: number;
    } | null;
    dataProvenance: Record<string, string>;
  };
}

interface GreenResult {
  distanceBeforeKm: number;
  distanceAfterKm: number;
  trips: number;
  roundTripDeltaKm: number;
  totalDistanceSavedKm: number;
  fuelSavedLiters: number;
  co2SavedKg: number;
  shorterDistanceAchieved: boolean;
  methodology: string;
}

const VISION_2040_PRIORITIES = [
  { num: 1, ar: 'التعليم والتعلم والبحث العلمي والقدرات الوطنية', en: 'Education, Learning, Scientific Research & National Capabilities', linkAr: 'نموذج لغوي محلي مفتوح الأوزان + مختبر ذكاء اصطناعي تعليمي', linkEn: 'Open-weights Micro LLM + Educational AI Lab' },
  { num: 2, ar: 'الصحة', en: 'Health', linkAr: 'تقليل الانتظار + إنقاذ المواعيد الملغاة + متابعة ما قبل وبعد الزيارة', linkEn: 'Wait reduction + Slot Rescue + Pre/Post-Visit Care' },
  { num: 3, ar: 'المواطنة والهوية والتراث والثقافة الوطنية', en: 'Citizenship, Identity, Heritage & National Culture', linkAr: 'فهم اللهجة العُمانية والعربية الفصحى وتصميم يحترم الخصوصية العائلية', linkEn: 'Omani Arabic & MSA comprehension + family consent privacy' },
  { num: 4, ar: 'الرفاه والحماية الاجتماعية', en: 'Well-being & Social Protection', linkAr: 'وَتِين أسرتي لكبار السن وذوي الإعاقة مع وصول صوتي دون لوحة مفاتيح', linkEn: 'WATEEN Family Care + WCAG AA keyboard-free voice access' },
  { num: 5, ar: 'القيادة والإدارة الاقتصادية', en: 'Economic Leadership & Management', linkAr: 'رفع كفاءة تشغيل العيادات التخصصية وتقليل الهدر التشغيلي', linkEn: 'Specialty clinic utilization & operational waste reduction' },
  { num: 6, ar: 'التنويع الاقتصادي والاستدامة المالية', en: 'Economic Diversification & Fiscal Sustainability', linkAr: 'استثمار السعة الحالية دون تكاليف إنشائية إضافية', linkEn: 'Maximizing existing capacity without extra capex' },
  { num: 7, ar: 'سوق العمل والتشغيل', en: 'Labour Market & Employment', linkAr: 'تمكين الكوادر الطبية والتقنية العُمانية بأدوات ML/OR-Tools', linkEn: 'Empowering Omani clinical & tech teams with ML/OR-Tools' },
  { num: 8, ar: 'القطاع الخاص والاستثمار والتعاون الدولي', en: 'Private Sector, Investment & International Cooperation', linkAr: 'بنية API قابلة للتكامل ومعايير WHO/MOH المفتوحة', linkEn: 'Interoperable APIs & MOH/WHO standards' },
  { num: 9, ar: 'تنمية المحافظات والمدن المستدامة', en: 'Governorates Development & Sustainable Cities', linkAr: 'انطلاق من شمال الباطنة (6 ولايات) مع خريطة توسع لـ 11 محافظة', linkEn: 'North Al Batinah launch (6 wilayats) scaling to 11 governorates' },
  { num: 10, ar: 'البيئة والموارد الطبيعية', en: 'Environment & Natural Resources', linkAr: 'WATEEN Green لحساب تقليل الانبعاثات + مفهوم العيادة الشمسية المستقبلية', linkEn: 'WATEEN Green CO₂ tracking + future solar clinic concept' },
];

export default function CommandCenterView() {
  const { t, authUser, authFetch, login, commandSubTab, setCommandSubTab } = useWateen();
  const [tab, setTab] = useState<CommandTab>(commandSubTab || 'flow');

  useEffect(() => {
    if (commandSubTab) setTab(commandSubTab);
  }, [commandSubTab]);

  // Overview (RBAC protected for admin / tech_supervisor / doctor)
  const [overview, setOverview] = useState<CommandOverview | null>(null);

  // Flow Forecast state
  const [hospitalCode, setHospitalCode] = useState('SOHAR_HOSP');
  const [specialtyCode, setSpecialtyCode] = useState('ophthalmology');
  const [doctorsOverride, setDoctorsOverride] = useState(4);
  const [capacityOverride, setCapacityOverride] = useState(28);
  const [forecast, setForecast] = useState<ForecastOutput | null>(null);
  const [loadingForecast, setLoadingForecast] = useState(false);

  // Balance Optimizer state
  const [balanceFilter, setBalanceFilter] = useState('');
  const [balanceRes, setBalanceRes] = useState<BalanceRunResult | null>(null);
  const [runningBalance, setRunningBalance] = useState(false);

  // No-show state
  const [noshow, setNoshow] = useState<NoShowPredictionResult | null>(null);

  // Green calculator state
  const [distBefore, setDistBefore] = useState(29);
  const [distAfter, setDistAfter] = useState(12.4);
  const [trips, setTrips] = useState(120);
  const [fuelL100, setFuelL100] = useState(8.5);
  const [greenRes, setGreenRes] = useState<GreenResult | null>(null);

  const canAccessInstitutionOverview =
    authUser && ['admin', 'tech_supervisor', 'doctor'].includes(authUser.roleCode);

  const loadOverview = useCallback(async () => {
    if (!canAccessInstitutionOverview) {
      setOverview(null);
      return;
    }
    const resp = await authFetch('/api/command/overview');
    if (resp.ok) {
      setOverview(await resp.json());
    }
  }, [authFetch, canAccessInstitutionOverview]);

  const runForecast = useCallback(async (overrideDoctors?: number, overrideCap?: number) => {
    setLoadingForecast(true);
    try {
      const resp = await fetch('/api/ml/forecast', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          hospitalCode,
          specialtyCode,
          doctorsOverride: overrideDoctors,
          capacityOverride: overrideCap,
        }),
      });
      if (resp.ok) {
        setForecast(await resp.json());
      }
    } finally {
      setLoadingForecast(false);
    }
  }, [hospitalCode, specialtyCode]);

  const runBalance = useCallback(async () => {
    setRunningBalance(true);
    try {
      const resp = await authFetch('/api/optimization/balance', {
        method: 'POST',
        body: JSON.stringify({ specialtyCode: balanceFilter || undefined }),
      });
      if (resp.ok) {
        setBalanceRes(await resp.json());
        loadOverview();
      }
    } finally {
      setRunningBalance(false);
    }
  }, [authFetch, balanceFilter, loadOverview]);

  const loadNoShow = useCallback(async () => {
    const resp = await fetch('/api/ml/noshow');
    if (resp.ok) setNoshow(await resp.json());
  }, []);

  const calcGreen = useCallback(async () => {
    const resp = await fetch('/api/green/calculate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        distanceBeforeKm: distBefore,
        distanceAfterKm: distAfter,
        trips,
        fuelLitersPer100Km: fuelL100,
      }),
    });
    if (resp.ok) setGreenRes(await resp.json());
  }, [distBefore, distAfter, trips, fuelL100]);

  useEffect(() => {
    loadOverview();
    runForecast();
    loadNoShow();
    calcGreen();
  }, [loadOverview, runForecast, loadNoShow, calcGreen]);

  // SVG chart helper for Forecast Actual vs Predicted
  const renderForecastChart = () => {
    if (!forecast || forecast.evaluationSeries.length === 0) return null;
    const pts = forecast.evaluationSeries;
    const maxVal = Math.max(...pts.map((p) => Math.max(p.actual, p.predicted, p.capacity)), 35);
    const w = 620;
    const h = 190;
    const pad = 28;
    const xStep = (w - pad * 2) / Math.max(1, pts.length - 1);
    const toY = (v: number) => h - pad - ((v / maxVal) * (h - pad * 2));
    const actualPath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${pad + i * xStep} ${toY(p.actual)}`).join(' ');
    const predPath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${pad + i * xStep} ${toY(p.predicted)}`).join(' ');
    const capY = toY(pts[0].capacity);

    return (
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-48 bg-[#0E1618] rounded-xl border border-[#243235]">
        <line x1={pad} y1={capY} x2={w - pad} y2={capY} stroke="#B5812A" strokeDasharray="5 5" strokeWidth="1.5" />
        <text x={w - pad - 4} y={capY - 6} fill="#E0A94F" fontSize="10" textAnchor="end">
          {t('السعة اليومية', 'Daily Capacity')} ({pts[0].capacity})
        </text>
        <path d={actualPath} fill="none" stroke="#34D399" strokeWidth="2.5" />
        <path d={predPath} fill="none" stroke="#38BDF8" strokeWidth="2.2" strokeDasharray="4 2" />
        {pts.map((p, i) => (
          <g key={p.date}>
            <circle cx={pad + i * xStep} cy={toY(p.actual)} r="3.5" fill="#34D399" />
            <circle cx={pad + i * xStep} cy={toY(p.predicted)} r="3" fill="#38BDF8" />
          </g>
        ))}
      </svg>
    );
  };

  return (
    <div className="bg-[#0B1012] text-[#F1F5F3] min-h-[calc(100vh-4rem)] py-8">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-6">
        {/* Header Band */}
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b border-[#243235] pb-5">
          <div>
            <div className="text-xs font-mono-tech text-[#5EEAD4] uppercase tracking-wider">
              WATEEN COMMAND CENTER · NORTH AL BATINAH TELEMETRY
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold mt-1">
              {t('مركز قيادة السعة والتنبؤ الصحي الذكي', 'Smart Capacity & Predictive Healthcare Command Center')}
            </h1>
            <p className="text-sm text-[#9FB2AC] mt-1">
              {t(
                'مقارنة نماذج تعلم الآلة، موازنة الأحمال بقيود صارمة، التنبؤ بعدم الحضور، الأثر البيئي ورؤية عُمان 2040.',
                'Live ML model benchmarks, zero-violation capacity balancing, no-show prevention, carbon delta & Oman Vision 2040.'
              )}
            </p>
          </div>

          {!canAccessInstitutionOverview ? (
            <div className="bg-[#131C1F] border border-[#2B3B3F] rounded-xl p-3 flex items-center gap-3">
              <Lock className="w-5 h-5 text-[#E0A94F] shrink-0" />
              <div className="text-xs">
                <div className="font-semibold text-[#F1F5F3]">
                  {t('مؤشرات الإدارة العليا محمية بصلاحية الإدارة/الطبيب', 'Institution overview protected by Admin/Doctor RBAC')}
                </div>
                <button
                  type="button"
                  onClick={() => login('00000003', '1234')}
                  className="mt-1 text-[#5EEAD4] underline font-medium cursor-pointer"
                >
                  {t('دخول سريع كمدير صحة تجريبي (00000003)', 'Quick Demo Admin Sign-In (00000003)')}
                </button>
              </div>
            </div>
          ) : (
            overview && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
                <div className="bg-[#131C1F] border border-[#243235] rounded-xl px-4 py-2.5">
                  <div className="text-xs text-[#9FB2AC]">{t('مواعيد مُنقَذة', 'Rescued Slots')}</div>
                  <div className="text-xl font-bold font-mono-tech text-[#5EEAD4]">
                    {overview.impact.rescuedSlotsAccepted}
                  </div>
                </div>
                <div className="bg-[#131C1F] border border-[#243235] rounded-xl px-4 py-2.5">
                  <div className="text-xs text-[#9FB2AC]">{t('أيام انتظار موفَّرة', 'Days Saved')}</div>
                  <div className="text-xl font-bold font-mono-tech text-[#E0A94F]">
                    {overview.impact.totalDaysSaved}
                  </div>
                </div>
                <div className="bg-[#131C1F] border border-[#243235] rounded-xl px-4 py-2.5">
                  <div className="text-xs text-[#9FB2AC]">{t('قوائم الانتظار', 'Active Waitlist')}</div>
                  <div className="text-xl font-bold font-mono-tech text-[#F1F5F3]">
                    {overview.impact.activeWaitlistCount}
                  </div>
                </div>
                <div className="bg-[#131C1F] border border-[#243235] rounded-xl px-4 py-2.5">
                  <div className="text-xs text-[#9FB2AC]">{t('استجابات الرعاية', 'Care Check-ins')}</div>
                  <div className="text-xl font-bold font-mono-tech text-[#38BDF8]">
                    {overview.impact.careCheckinsLogged}
                  </div>
                </div>
              </div>
            )
          )}
        </div>

        {/* Sub-navigation */}
        <div className="flex flex-wrap gap-2">
          {(
            [
              { id: 'flow', icon: Activity, ar: 'WATEEN Flow · التنبؤ بالضغط', en: 'WATEEN Flow · Forecasting' },
              { id: 'balance', icon: ArrowRightLeft, ar: 'WATEEN Balance · موازنة السعة', en: 'WATEEN Balance · Optimizer' },
              { id: 'predict', icon: TrendingDown, ar: 'WATEEN Predict · عدم الحضور', en: 'WATEEN Predict · No-Show ML' },
              { id: 'green', icon: Leaf, ar: 'WATEEN Green · الأثر البيئي', en: 'WATEEN Green · Sustainability' },
              { id: 'vision2040', icon: Compass, ar: 'رؤية عُمان 2040 والأثر', en: 'Oman Vision 2040 & Impact' },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTab(item.id);
                  setCommandSubTab(item.id);
                }}
                className={`px-4 py-2.5 rounded-xl text-sm font-semibold flex items-center gap-2 border transition cursor-pointer ${
                  active
                    ? 'bg-[#0F6B5E] border-[#149380] text-white'
                    : 'bg-[#131C1F] border-[#243235] text-[#B7C7C2] hover:border-[#3A5256]'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{t(item.ar, item.en)}</span>
              </button>
            );
          })}
        </div>

        {/* TAB 1: WATEEN FLOW */}
        {tab === 'flow' && (
          <div className="space-y-6">
            <div className="grid lg:grid-cols-3 gap-6">
              {/* What-If Simulator Controls */}
              <div className="bg-[#131C1F] border border-[#243235] rounded-2xl p-5 space-y-4">
                <div className="flex items-center gap-2 text-[#5EEAD4] font-bold">
                  <Sliders className="w-5 h-5" />
                  <span>{t('محاكي ماذا لو (What-If Simulator)', 'What-If Capacity Simulator')}</span>
                </div>

                <div>
                  <label className="block text-xs text-[#9FB2AC] mb-1">{t('المؤسسة الصحية', 'Healthcare Facility')}</label>
                  <select
                    value={hospitalCode}
                    onChange={(e) => setHospitalCode(e.target.value)}
                    className="w-full bg-[#0B1012] border border-[#2C3D40] rounded-xl px-3 py-2 text-sm text-[#F1F5F3]"
                  >
                    <option value="SOHAR_HOSP">{t('مستشفى صحار', 'Sohar Hospital')}</option>
                    <option value="SOHAR_POLY">{t('مجمع صحار الصحي', 'Sohar Polyclinic')}</option>
                    <option value="SAHAM_HOSP">{t('مستشفى صحم', 'Saham Hospital')}</option>
                    <option value="KHABOURAH_POLY">{t('مجمع الخابورة الصحي', 'Al Khabourah Polyclinic')}</option>
                    <option value="SUWAIQ_POLY">{t('مجمع السويق الصحي', 'Al Suwaiq Polyclinic')}</option>
                    <option value="LIWA_HC">{t('مركز لوى الصحي', 'Liwa Health Center')}</option>
                    <option value="SHINAS_POLY">{t('مجمع شناص الصحي', 'Shinas Polyclinic')}</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-[#9FB2AC] mb-1">{t('التخصص', 'Specialty')}</label>
                  <select
                    value={specialtyCode}
                    onChange={(e) => setSpecialtyCode(e.target.value)}
                    className="w-full bg-[#0B1012] border border-[#2C3D40] rounded-xl px-3 py-2 text-sm text-[#F1F5F3]"
                  >
                    <option value="ophthalmology">{t('طب العيون', 'Ophthalmology')}</option>
                    <option value="pediatrics">{t('طب الأطفال', 'Pediatrics')}</option>
                    <option value="internal_medicine">{t('الطب الباطني', 'Internal Medicine')}</option>
                    <option value="cardiology">{t('أمراض القلب', 'Cardiology')}</option>
                    <option value="family_medicine">{t('طب الأسرة', 'Family Medicine')}</option>
                    <option value="orthopedics">{t('جراحة العظام', 'Orthopedics')}</option>
                  </select>
                </div>

                <div>
                  <div className="flex justify-between text-xs text-[#9FB2AC] mb-1">
                    <span>{t('عدد الأطباء المتاحين', 'Available Doctors')}</span>
                    <span className="font-mono-tech text-[#5EEAD4]">{doctorsOverride}</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={8}
                    value={doctorsOverride}
                    onChange={(e) => setDoctorsOverride(Number(e.target.value))}
                    className="w-full accent-[#0F6B5E]"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs text-[#9FB2AC] mb-1">
                    <span>{t('السعة اليومية المستهدفة (موعد/يوم)', 'Daily Slot Capacity')}</span>
                    <span className="font-mono-tech text-[#5EEAD4]">{capacityOverride}</span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={60}
                    step={2}
                    value={capacityOverride}
                    onChange={(e) => setCapacityOverride(Number(e.target.value))}
                    className="w-full accent-[#0F6B5E]"
                  />
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={loadingForecast}
                    onClick={() => runForecast(doctorsOverride, capacityOverride)}
                    className="flex-1 bg-[#0F6B5E] hover:bg-[#138574] text-white font-semibold text-sm py-2.5 rounded-xl cursor-pointer disabled:opacity-60"
                  >
                    {loadingForecast ? t('جاري التدريب...', 'Training...') : t('تشغيل التنبؤ وتطبيق المحاكاة', 'Run Forecast & What-If')}
                  </button>
                  <button
                    type="button"
                    onClick={() => runForecast()}
                    className="px-3 py-2.5 bg-[#1B2629] border border-[#2E4044] rounded-xl text-xs text-[#C8D6D1] cursor-pointer"
                  >
                    {t('الافتراضي', 'Baseline')}
                  </button>
                </div>

                {forecast && (
                  <p className="text-xs text-[#9FB2AC] bg-[#0B1012] border border-[#243235] rounded-xl p-3">
                    {t(forecast.disclaimer_ar, forecast.disclaimer_en)}
                  </p>
                )}
              </div>

              {/* Charts & Model Comparison */}
              <div className="lg:col-span-2 bg-[#131C1F] border border-[#243235] rounded-2xl p-5 space-y-5">
                {forecast && (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 className="text-lg font-bold">
                          {t(forecast.hospitalNameAr, forecast.hospitalNameEn)} — {t(forecast.specialtyNameAr, forecast.specialtyNameEn)}
                        </h2>
                        <div className="text-xs text-[#9FB2AC] font-mono-tech">
                          Train: {forecast.trainCount} · Test: {forecast.testCount} · Best: {forecast.bestModel}
                        </div>
                      </div>
                      <div className="flex items-center gap-4 text-xs">
                        <span className="flex items-center gap-1.5 text-[#34D399]">
                          <span className="w-3 h-0.5 bg-[#34D399] inline-block" /> {t('الفعلي (Test)', 'Actual')}
                        </span>
                        <span className="flex items-center gap-1.5 text-[#38BDF8]">
                          <span className="w-3 h-0.5 bg-[#38BDF8] inline-block" /> {t('المتوقع', 'Predicted')}
                        </span>
                      </div>
                    </div>

                    {renderForecastChart()}

                    {/* Model comparison table */}
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm border-collapse">
                        <thead>
                          <tr className="border-b border-[#243235] text-[#9FB2AC] text-xs">
                            <th className="text-start py-2 px-3">{t('النموذج', 'Model')}</th>
                            <th className="text-start py-2 px-3">MAE</th>
                            <th className="text-start py-2 px-3">RMSE</th>
                            <th className="text-start py-2 px-3">R²</th>
                          </tr>
                        </thead>
                        <tbody>
                          {forecast.modelComparison.map((m, idx) => (
                            <tr key={m.model} className="border-b border-[#1E2A2D]">
                              <td className="py-2 px-3 font-medium">
                                {m.model} {idx === 0 && <span className="text-xs text-[#5EEAD4]">· {t('الأفضل', 'Winner')}</span>}
                              </td>
                              <td className="py-2 px-3 font-mono-tech">{m.mae}</td>
                              <td className="py-2 px-3 font-mono-tech">{m.rmse}</td>
                              <td className="py-2 px-3 font-mono-tech">{m.r2}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {/* 7-day forecast grid */}
                    <div>
                      <h3 className="text-sm font-bold mb-2 text-[#D5E1DD]">{t('توقعات الضغط للـ 7 أيام عمل القادمة', '7 Working-Day Demand Forecast')}</h3>
                      <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2">
                        {forecast.upcomingForecast.map((d) => {
                          const barColor =
                            d.pressureLevel === 'high' ? 'border-[#EF4444]/60 bg-[#3B181A]' : d.pressureLevel === 'moderate' ? 'border-[#E0A94F]/60 bg-[#332714]' : 'border-[#10B981]/50 bg-[#102A24]';
                          return (
                            <div key={d.date} className={`rounded-xl border p-2.5 text-center ${barColor}`}>
                              <div className="text-[11px] font-mono-tech text-[#C8D6D1]">{d.date.slice(5)}</div>
                              <div className="text-base font-bold font-mono-tech mt-1">{d.occupancyPct}%</div>
                              <div className="text-[11px] text-[#9FB2AC]">
                                {d.predictedDemand}/{d.capacity} · {d.estimatedWaitDays}d
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: WATEEN BALANCE */}
        {tab === 'balance' && (
          <div className="space-y-6">
            <div className="bg-[#131C1F] border border-[#243235] rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-bold">{t('محرك موازنة المواعيد بالقيود الصارمة (WATEEN Balance)', 'Constraint-Based Appointment Balancer')}</h2>
                <p className="text-xs text-[#9FB2AC] mt-1">
                  {t(
                    'يتحقق من: تطابق التخصص، توفر الخدمة، أهلية التحويل، توفر الطبيب، السعة القصوى، والأولوية السريرية — صفر انتهاكات.',
                    'Checks specialty match, service availability, referral eligibility, physician availability, capacity ceiling, and clinical priority — 0 violations.'
                  )}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={balanceFilter}
                  onChange={(e) => setBalanceFilter(e.target.value)}
                  className="bg-[#0B1012] border border-[#2C3D40] rounded-xl px-3 py-2 text-sm text-[#F1F5F3]"
                >
                  <option value="">{t('جميع التخصصات', 'All Specialties')}</option>
                  <option value="ophthalmology">{t('طب العيون', 'Ophthalmology')}</option>
                  <option value="pediatrics">{t('طب الأطفال', 'Pediatrics')}</option>
                  <option value="internal_medicine">{t('الطب الباطني', 'Internal Medicine')}</option>
                  <option value="cardiology">{t('أمراض القلب', 'Cardiology')}</option>
                  <option value="orthopedics">{t('جراحة العظام', 'Orthopedics')}</option>
                </select>
                <button
                  type="button"
                  disabled={runningBalance}
                  onClick={runBalance}
                  className="bg-[#0F6B5E] hover:bg-[#138574] text-white text-sm font-semibold px-4 py-2.5 rounded-xl cursor-pointer disabled:opacity-60"
                >
                  {runningBalance ? t('جاري التحسين...', 'Optimizing...') : t('تشغيل خوارزمية الموازنة', 'Run Balance Optimizer')}
                </button>
              </div>
            </div>

            {balanceRes ? (
              <div className="space-y-6">
                <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
                  <div className="bg-[#131C1F] border border-[#243235] rounded-xl p-4">
                    <div className="text-xs text-[#9FB2AC]">{t('الانتظار قبل', 'Wait Before')}</div>
                    <div className="text-2xl font-bold font-mono-tech mt-1">{balanceRes.avgWaitBeforeDays}d</div>
                  </div>
                  <div className="bg-[#131C1F] border border-[#243235] rounded-xl p-4">
                    <div className="text-xs text-[#9FB2AC]">{t('الانتظار بعد', 'Wait After')}</div>
                    <div className="text-2xl font-bold font-mono-tech text-[#5EEAD4] mt-1">{balanceRes.avgWaitAfterDays}d</div>
                  </div>
                  <div className="bg-[#131C1F] border border-[#243235] rounded-xl p-4">
                    <div className="text-xs text-[#9FB2AC]">{t('مقترحات التحويل', 'Transfer Proposals')}</div>
                    <div className="text-2xl font-bold font-mono-tech mt-1">{balanceRes.eligibleTransfersCount}</div>
                  </div>
                  <div className="bg-[#131C1F] border border-[#243235] rounded-xl p-4">
                    <div className="text-xs text-[#9FB2AC]">{t('إجمالي الأيام الموفرة', 'Total Days Saved')}</div>
                    <div className="text-2xl font-bold font-mono-tech text-[#E0A94F] mt-1">{balanceRes.totalDaysSaved}d</div>
                  </div>
                  <div className="bg-[#131C1F] border border-[#10B981]/50 rounded-xl p-4">
                    <div className="text-xs text-[#9FB2AC]">{t('انتهاكات القيود', 'Constraint Violations')}</div>
                    <div className="text-2xl font-bold font-mono-tech text-[#34D399] mt-1">{balanceRes.constraintViolations}</div>
                  </div>
                </div>

                {/* Before/After hospital load bars */}
                <div className="bg-[#131C1F] border border-[#243235] rounded-2xl p-5 space-y-3">
                  <h3 className="font-bold text-sm">{t('مقارنة الإشغال بين مؤسسات شمال الباطنة (قبل مقابل بعد)', 'North Al Batinah Facility Load (Before vs After)')}</h3>
                  <div className="space-y-3">
                    {balanceRes.hospitalComparison.map((h) => (
                      <div key={h.hospitalCode} className="space-y-1">
                        <div className="flex justify-between text-xs">
                          <span>{t(h.nameAr, h.nameEn)}</span>
                          <span className="font-mono-tech text-[#9FB2AC]">
                            {h.loadBeforePct}% → <strong className="text-[#5EEAD4]">{h.loadAfterPct}%</strong>
                          </span>
                        </div>
                        <div className="h-2.5 bg-[#0B1012] rounded-full overflow-hidden flex">
                          <div className="bg-[#E0A94F]/70 h-full" style={{ width: `${Math.min(100, h.loadAfterPct)}%` }} />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Proposals list */}
                <div className="space-y-3">
                  <div className="text-xs text-[#E0A94F] flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4" />
                    <span>{t(balanceRes.requiresApprovalNoteAr, balanceRes.requiresApprovalNoteEn)}</span>
                  </div>
                  {balanceRes.proposals.map((p) => (
                    <div key={p.appointmentId} className="bg-[#131C1F] border border-[#243235] rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
                      <div className="space-y-1">
                        <div className="font-bold text-sm">
                          {t(p.patientLabelAr, p.patientLabelEn)} · {p.specialtyNameAr}
                        </div>
                        <div className="text-xs text-[#9FB2AC]">
                          {p.fromHospitalAr} → <strong className="text-[#5EEAD4]">{p.toHospitalAr}</strong> ·{' '}
                          <span className="font-mono-tech">{p.currentWaitDays}d → {p.newWaitDays}d (-{p.daysSaved}d)</span> ·{' '}
                          <span className="font-mono-tech">ΔDist: {p.distanceDeltaKm > 0 ? `+${p.distanceDeltaKm}` : p.distanceDeltaKm} km</span>
                        </div>
                        <p className="text-xs text-[#C8D6D1]">{t(p.reasonAr, p.reasonEn)}</p>
                      </div>
                      <div className="text-xs text-[#34D399] font-mono-tech shrink-0">
                        <CheckCircle2 className="w-4 h-4 inline me-1" />
                        {t('كل القيود مستوفاة · بانتظار الموافقة', 'All constraints OK · Needs consent')}
                      </div>
                    </div>
                  ))}
                  {balanceRes.proposals.length === 0 && (
                    <div className="bg-[#131C1F] border border-[#243235] rounded-xl p-4 text-sm text-[#9FB2AC]">
                      {t('لا توجد تحويلات إضافية مطلوبة لهذا التخصص حاليًا.', 'No additional transfers needed for this filter right now.')}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="bg-[#131C1F] border border-[#243235] rounded-2xl p-8 text-center text-sm text-[#9FB2AC]">
                {t('اضغط «تشغيل خوارزمية الموازنة» لحساب خطة إعادة التوزيع وتقليل الانتظار.', 'Click "Run Balance Optimizer" to compute the constraint-verified redistribution plan.')}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: WATEEN PREDICT */}
        {tab === 'predict' && noshow && (
          <div className="space-y-6">
            <div className="bg-[#1B1914] border border-[#B5812A]/60 rounded-xl p-4 flex items-center gap-3 text-sm text-[#F6D58E]">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <span>{t(noshow.policyNoticeAr, noshow.policyNoticeEn)}</span>
            </div>

            <div className="grid lg:grid-cols-3 gap-6">
              <div className="lg:col-span-2 bg-[#131C1F] border border-[#243235] rounded-2xl p-5 space-y-4">
                <div className="flex justify-between items-center">
                  <h2 className="font-bold text-base">{t('مقارنة نماذج التنبؤ بعدم الحضور', 'No-Show Classifier Comparison')}</h2>
                  <span className="text-xs font-mono-tech text-[#5EEAD4]">
                    Train: {noshow.trainCount} · Test: {noshow.testCount}
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-[#243235] text-[#9FB2AC] text-xs">
                        <th className="text-start py-2">{t('النموذج', 'Model')}</th>
                        <th className="text-start py-2">Accuracy</th>
                        <th className="text-start py-2">Precision</th>
                        <th className="text-start py-2">Recall</th>
                        <th className="text-start py-2">F1</th>
                        <th className="text-start py-2">ROC-AUC</th>
                      </tr>
                    </thead>
                    <tbody>
                      {noshow.models.map((m, idx) => (
                        <tr key={m.model} className="border-b border-[#1E2A2D]">
                          <td className="py-2 font-medium">
                            {m.model} {idx === 0 && <span className="text-xs text-[#5EEAD4]">· {t('المختار', 'Best')}</span>}
                          </td>
                          <td className="py-2 font-mono-tech">{m.accuracy}</td>
                          <td className="py-2 font-mono-tech">{m.precision}</td>
                          <td className="py-2 font-mono-tech">{m.recall}</td>
                          <td className="py-2 font-mono-tech">{m.f1Score}</td>
                          <td className="py-2 font-mono-tech">{m.rocAuc}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Confusion Matrix of Winner */}
                <div className="grid sm:grid-cols-2 gap-4 pt-2">
                  <div className="bg-[#0B1012] border border-[#243235] rounded-xl p-4">
                    <div className="text-xs text-[#9FB2AC] mb-2">{t('مصفوفة الالتباس لأفضل نموذج', 'Winner Confusion Matrix')}</div>
                    <div className="grid grid-cols-2 gap-2 text-center font-mono-tech text-sm">
                      <div className="bg-[#102A24] rounded-lg p-2">TP: {noshow.models[0].confusionMatrix.tp}</div>
                      <div className="bg-[#2B2016] rounded-lg p-2">FP: {noshow.models[0].confusionMatrix.fp}</div>
                      <div className="bg-[#2B2016] rounded-lg p-2">FN: {noshow.models[0].confusionMatrix.fn}</div>
                      <div className="bg-[#102A24] rounded-lg p-2">TN: {noshow.models[0].confusionMatrix.tn}</div>
                    </div>
                  </div>
                  <div className="bg-[#0B1012] border border-[#243235] rounded-xl p-4">
                    <div className="text-xs text-[#9FB2AC] mb-2">{t('معايرة الاحتمالات (Calibration)', 'Probability Calibration')}</div>
                    <div className="space-y-1.5 text-xs font-mono-tech">
                      {noshow.calibrationBuckets.map((b) => (
                        <div key={b.bucket} className="flex justify-between">
                          <span>{b.bucket} (n={b.count})</span>
                          <span>Pred {b.predictedAvg} / Obs {b.observedRate}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              <div className="bg-[#131C1F] border border-[#243235] rounded-2xl p-5 space-y-3">
                <h3 className="font-bold text-base">{t('قائمة التذكير الاستباقي للمواعيد القادمة', 'Supportive Reminder Queue')}</h3>
                <div className="space-y-2.5 max-h-[380px] overflow-y-auto pe-1">
                  {noshow.upcomingRiskList.map((u) => (
                    <div key={u.appointmentId} className="bg-[#0B1012] border border-[#243235] rounded-xl p-3 space-y-1">
                      <div className="flex justify-between text-xs font-semibold">
                        <span>{u.patientLabel}</span>
                        <span className={`font-mono-tech ${u.riskTier === 'high' ? 'text-[#F87171]' : u.riskTier === 'moderate' ? 'text-[#E0A94F]' : 'text-[#34D399]'}`}>
                          {Math.round(u.noShowProbability * 100)}%
                        </span>
                      </div>
                      <div className="text-[11px] text-[#9FB2AC]">{u.hospitalAr} · {u.specialtyAr} · {u.appointmentDate}</div>
                      <p className="text-xs text-[#D5E1DD]">{t(u.recommendedSupportActionAr, u.recommendedSupportActionEn)}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: WATEEN GREEN & SOLAR FUTURE */}
        {tab === 'green' && (
          <div className="grid lg:grid-cols-2 gap-6">
            <div className="bg-[#131C1F] border border-[#243235] rounded-2xl p-5 space-y-4">
              <div className="flex items-center gap-2 text-[#34D399] font-bold">
                <Leaf className="w-5 h-5" />
                <span>{t('حاسبة المسافة والوقود والانبعاثات (WATEEN Green)', 'Travel Distance, Fuel & CO₂ Calculator')}</span>
              </div>
              <p className="text-xs text-[#9FB2AC]">
                {t(
                  'يتحقق النموذج بشفافية مما إذا كان النقل الجغرافي قد قلّص المسافة فعلًا قبل احتساب أي وفر كربوني.',
                  'Explicitly verifies whether a transfer actually shortened travel distance before claiming any carbon savings.'
                )}
              </p>

              <div className="grid sm:grid-cols-2 gap-3 text-sm">
                <label className="block">
                  <span className="text-xs text-[#9FB2AC]">{t('المسافة قبل التحسين (كم اتجاه واحد)', 'Distance Before (km one-way)')}</span>
                  <input
                    type="number"
                    value={distBefore}
                    onChange={(e) => setDistBefore(Number(e.target.value))}
                    className="w-full mt-1 bg-[#0B1012] border border-[#2C3D40] rounded-xl px-3 py-2 font-mono-tech"
                  />
                </label>
                <label className="block">
                  <span className="text-xs text-[#9FB2AC]">{t('المسافة بعد التحسين (كم اتجاه واحد)', 'Distance After (km one-way)')}</span>
                  <input
                    type="number"
                    value={distAfter}
                    onChange={(e) => setDistAfter(Number(e.target.value))}
                    className="w-full mt-1 bg-[#0B1012] border border-[#2C3D40] rounded-xl px-3 py-2 font-mono-tech"
                  />
                </label>
                <label className="block">
                  <span className="text-xs text-[#9FB2AC]">{t('عدد الرحلات', 'Number of Visits')}</span>
                  <input
                    type="number"
                    value={trips}
                    onChange={(e) => setTrips(Number(e.target.value))}
                    className="w-full mt-1 bg-[#0B1012] border border-[#2C3D40] rounded-xl px-3 py-2 font-mono-tech"
                  />
                </label>
                <label className="block">
                  <span className="text-xs text-[#9FB2AC]">{t('استهلاك الوقود (لتر/100كم)', 'Fuel Rate (L/100km)')}</span>
                  <input
                    type="number"
                    step="0.5"
                    value={fuelL100}
                    onChange={(e) => setFuelL100(Number(e.target.value))}
                    className="w-full mt-1 bg-[#0B1012] border border-[#2C3D40] rounded-xl px-3 py-2 font-mono-tech"
                  />
                </label>
              </div>

              <button
                type="button"
                onClick={calcGreen}
                className="bg-[#0F6B5E] hover:bg-[#138574] text-white text-sm font-semibold px-4 py-2.5 rounded-xl cursor-pointer"
              >
                {t('احسب الأثر البيئي الفعلي', 'Compute Verified Carbon Delta')}
              </button>

              {greenRes && (
                <div className="bg-[#0B1012] border border-[#243235] rounded-xl p-4 space-y-2">
                  <div className="grid grid-cols-3 gap-3 text-center">
                    <div>
                      <div className="text-xs text-[#9FB2AC]">{t('المسافة الموفرة', 'Distance Saved')}</div>
                      <div className="text-lg font-bold font-mono-tech text-[#5EEAD4]">{greenRes.totalDistanceSavedKm} km</div>
                    </div>
                    <div>
                      <div className="text-xs text-[#9FB2AC]">{t('الوقود الموفر', 'Fuel Saved')}</div>
                      <div className="text-lg font-bold font-mono-tech text-[#E0A94F]">{greenRes.fuelSavedLiters} L</div>
                    </div>
                    <div>
                      <div className="text-xs text-[#9FB2AC]">{t('خفض CO₂', 'CO₂ Reduced')}</div>
                      <div className="text-lg font-bold font-mono-tech text-[#34D399]">{greenRes.co2SavedKg} kg</div>
                    </div>
                  </div>
                  <div className="text-xs text-[#C8D6D1]">
                    {greenRes.shorterDistanceAchieved
                      ? t('✓ تحقق تقليص فعلي لمسافة التنقل ذهابًا وإيابًا.', '✓ Verified shorter round-trip travel distance.')
                      : t('! تنبيه شفافية: هذه الوجهة لا تقلص المسافة مقارنة بالوجهة السابقة.', '! Transparency notice: Destination is not geographically shorter.')}
                  </div>
                  <div className="text-[11px] font-mono-tech text-[#899C96]">{greenRes.methodology}</div>
                </div>
              )}
            </div>

            {/* Future Solar Remote Clinic Concept */}
            <div className="bg-[#131C1F] border border-[#243235] rounded-2xl overflow-hidden flex flex-col">
              <img
                src={solarClinicImg}
                alt={t('مفهوم كشك وتين الطبي الشمسي للولايات البعيدة', 'WATEEN Future Solar Remote Health Pavilion Concept')}
                loading="lazy"
                decoding="async"
                className="w-full h-56 object-cover"
              />
              <div className="p-5 space-y-2 flex-1">
                <div className="flex items-center gap-2 text-[#E0A94F] text-xs font-mono-tech">
                  <Sun className="w-4 h-4" />
                  <span>{t('مفهوم توسع مستقبلي · FUTURE CONCEPT (غير مبني حاليًا)', 'FUTURE EXPANSION CONCEPT · NOT CURRENTLY DEPLOYED')}</span>
                </div>
                <h3 className="text-lg font-bold">{t('كشك وتين الصحي العامل بالطاقة الشمسية للمناطق البعيدة', 'Solar-Powered Remote Tele-Clinic Pavilion')}</h3>
                <p className="text-sm text-[#B7C7C2] leading-relaxed">
                  {t(
                    'تصور مستقبلي للقرى الجبلية والولايات البعيدة في شمال الباطنة ومسندم والداخلية، يتيح قياس المؤشرات الحيوية الأساسية والتواصل المرئي مع الطبيب عبر منصة وتين مع تقليل السفر الطويل.',
                    'Future concept for remote mountain & coastal communities enabling basic vital checks and tele-consultation via WATEEN to reduce long inter-wilayat travel.'
                  )}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* TAB 5: OMAN VISION 2040 & IMPACT */}
        {tab === 'vision2040' && (
          <div className="space-y-6">
            <div className="grid lg:grid-cols-3 gap-6">
              {/* Sultanate Map Highlighting North Al Batinah */}
              <div className="bg-[#131C1F] border border-[#243235] rounded-2xl p-5 space-y-4">
                <h2 className="font-bold text-base">{t('خريطة التوسع في سلطنة عُمان (11 محافظة)', 'Sultanate of Oman 11-Governorate Rollout')}</h2>
                <svg viewBox="0 0 320 260" className="w-full h-60 bg-[#0B1012] rounded-xl border border-[#243235]">
                  {/* Simplified artistic governorate schematic */}
                  <polygon points="150,20 175,35 162,55 138,45" fill="#1F2E32" stroke="#3B5459" />
                  <text x="155" y="16" fill="#9FB2AC" fontSize="9" textAnchor="middle">Musandam</text>
                  {/* North Al Batinah Highlight */}
                  <polygon points="145,58 190,74 176,105 132,88" fill="#0F6B5E" stroke="#5EEAD4" strokeWidth="2" />
                  <text x="163" y="83" fill="#FFFFFF" fontSize="9.5" fontWeight="bold" textAnchor="middle">North Al Batinah</text>
                  <polygon points="190,74 235,92 218,118 176,105" fill="#1B2A2E" stroke="#3B5459" />
                  <text x="208" y="99" fill="#9FB2AC" fontSize="8.5" textAnchor="middle">S. Al Batinah & Muscat</text>
                  <polygon points="132,88 176,105 190,145 140,145" fill="#1B2A2E" stroke="#3B5459" />
                  <text x="162" y="128" fill="#9FB2AC" fontSize="8.5" textAnchor="middle">Ad Dakhiliyah & Ad Dhahirah</text>
                  <polygon points="190,145 250,122 256,162 200,175" fill="#1B2A2E" stroke="#3B5459" />
                  <text x="225" y="152" fill="#9FB2AC" fontSize="8.5" textAnchor="middle">Ash Sharqiyah</text>
                  <polygon points="118,145 200,175 182,212 96,195" fill="#1B2A2E" stroke="#3B5459" />
                  <text x="150" y="186" fill="#9FB2AC" fontSize="8.5" textAnchor="middle">Al Wusta</text>
                  <polygon points="62,195 140,212 120,244 45,235" fill="#1B2A2E" stroke="#3B5459" />
                  <text x="92" y="226" fill="#9FB2AC" fontSize="8.5" textAnchor="middle">Dhofar</text>
                </svg>
                <div className="text-xs text-[#B7C7C2] space-y-1">
                  <div><strong className="text-[#5EEAD4]">{t('المرحلة 1 (حالية):', 'Phase 1 (Active Pilot):')}</strong> {t('شمال الباطنة — صحار، صحم، الخابورة، السويق، لوى، شناص', 'North Al Batinah — 6 Wilayats')}</div>
                  <div><strong>{t('المرحلة 2:', 'Phase 2:')}</strong> {t('مسقط، جنوب الباطنة، الداخلية، البريمي', 'Muscat, S. Al Batinah, Ad Dakhiliyah, Al Buraimi')}</div>
                  <div><strong>{t('المرحلة 3:', 'Phase 3:')}</strong> {t('ظفار، مسندم، الظاهرة، الشرقية، الوسطى', 'Dhofar, Musandam, Ad Dhahirah, Ash Sharqiyah, Al Wusta')}</div>
                </div>
              </div>

              {/* 10 Oman Vision 2040 Priorities */}
              <div className="lg:col-span-2 bg-[#131C1F] border border-[#243235] rounded-2xl p-5 space-y-3">
                <div className="flex items-center gap-2 text-[#E0A94F] font-bold">
                  <Sparkles className="w-5 h-5" />
                  <span>{t('الأولويات العشر لرؤية عُمان 2040 في منصة وتين', 'Oman Vision 2040 — All 10 Priorities Mapped')}</span>
                </div>
                <div className="grid sm:grid-cols-2 gap-2.5">
                  {VISION_2040_PRIORITIES.map((p) => (
                    <div key={p.num} className="bg-[#0B1012] border border-[#243235] rounded-xl p-3">
                      <div className="text-xs font-bold text-[#5EEAD4]">
                        {p.num}. {t(p.ar, p.en)}
                      </div>
                      <div className="text-xs text-[#C8D6D1] mt-1">{t(p.linkAr, p.linkEn)}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Before & After Impact Matrix with Honest Source Tags */}
            <div className="bg-[#131C1F] border border-[#243235] rounded-2xl p-5 space-y-3">
              <div className="flex items-center gap-2 font-bold">
                <BarChart3 className="w-5 h-5 text-[#5EEAD4]" />
                <span>{t('لوحة الأثر قبل وبعد — مع تمييز صريح لمصدر كل رقم', 'Before & After Impact Matrix — Explicit Provenance')}</span>
              </div>
              <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-sm">
                <div className="bg-[#0B1012] border border-[#243235] rounded-xl p-4">
                  <div className="text-[11px] font-mono-tech text-[#5EEAD4]">{t('دليل رسمي · MOH Directory', 'Official · MOH Directory')}</div>
                  <div className="text-xl font-bold font-mono-tech mt-1">7 {t('مرافق', 'Facilities')}</div>
                  <div className="text-xs text-[#9FB2AC]">{t('مغطاة في 6 ولايات بشمال الباطنة', 'Across 6 North Al Batinah wilayats')}</div>
                </div>
                <div className="bg-[#0B1012] border border-[#243235] rounded-xl p-4">
                  <div className="text-[11px] font-mono-tech text-[#E0A94F]">{t('محاكاة ديناميكية · Slot Rescue', 'Simulation · Slot Rescue')}</div>
                  <div className="text-xl font-bold font-mono-tech mt-1">45d → 3d (-42d)</div>
                  <div className="text-xs text-[#9FB2AC]">{t('حجز فوري بالمعاملات الذرية عند الإلغاء', 'Atomic transaction upon slot cancellation')}</div>
                </div>
                <div className="bg-[#0B1012] border border-[#243235] rounded-xl p-4">
                  <div className="text-[11px] font-mono-tech text-[#38BDF8]">{t('تنبؤ تعلم آلة · Live ML', 'Model Forecast · Live ML')}</div>
                  <div className="text-xl font-bold font-mono-tech mt-1">
                    {forecast ? `${forecast.bestModel.split(' ')[0]} RMSE ${forecast.modelComparison[0]?.rmse}` : 'Live ML'}
                  </div>
                  <div className="text-xs text-[#9FB2AC]">{t('تقسيم زمني صارم Train/Test', 'Strict chronological Train/Test split')}</div>
                </div>
                <div className="bg-[#0B1012] border border-[#243235] rounded-xl p-4">
                  <div className="text-[11px] font-mono-tech text-[#34D399]">{t('هدف مستقبلي · Vision 2040', 'Future Goal · Vision 2040')}</div>
                  <div className="text-xl font-bold font-mono-tech mt-1">11 {t('محافظة', 'Governorates')}</div>
                  <div className="text-xs text-[#9FB2AC]">{t('توسع وطني وتكامل مع نظام الشفاء', 'National scale & Al-Shifa integration')}</div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
