import React, { useState } from 'react';
import { ShieldCheck, UserCheck, Stethoscope, Building2, Cpu, LogOut, X } from 'lucide-react';
import { useWateen } from '../context/WateenContext';

export function AuthModal() {
  const { authModalOpen, setAuthModalOpen, authUser, login, registerDemo, logout, t, setActiveView } = useWateen();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [civilId, setCivilId] = useState('00000001');
  const [pin, setPin] = useState('1234');
  const [fullNameAr, setFullNameAr] = useState('');
  const [wilayat, setWilayat] = useState('Sohar');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (!authModalOpen) return null;

  const quickAccounts = [
    { id: '00000001', ar: 'المريض', en: 'Patient', sub: 'سالم المعمري', icon: UserCheck, target: 'care' as const },
    { id: '00000002', ar: 'الطبيب', en: 'Doctor', sub: 'د. عائشة البلوشي', icon: Stethoscope, target: 'care' as const },
    { id: '00000003', ar: 'الإدارة الصحية', en: 'Admin', sub: 'أ. خالد الشبلي', icon: Building2, target: 'command' as const },
    { id: '00000004', ar: 'المشرف التقني', en: 'Tech Lead', sub: 'م. ريم الحوسني', icon: Cpu, target: 'lab' as const },
  ];

  async function handleQuickLogin(id: string, targetView: 'care' | 'command' | 'lab') {
    setBusy(true);
    setError('');
    const res = await login(id, '1234');
    setBusy(false);
    if (!res.ok) {
      setError(res.error || 'Login failed');
    } else {
      setActiveView(targetView);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    if (mode === 'login') {
      const res = await login(civilId, pin);
      if (!res.ok) setError(res.error || 'Login failed');
    } else {
      const res = await registerDemo({ civilId, pin, fullNameAr, wilayat });
      if (!res.ok) setError(res.error || 'Registration failed');
    }
    setBusy(false);
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="w-full max-w-xl bg-white border border-[#E2E6E0] rounded-2xl p-6 sm:p-8 text-[#111816] shadow-xl max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-4 mb-6">
          <div>
            <h2 id="auth-modal-title" className="text-xl font-bold">
              {authUser
                ? t('إدارة الحساب والصلاحيات', 'Account & Role Session')
                : t('بوابة الدخول التجريبي الآمن', 'Secure Demo Access Portal')}
            </h2>
            <p className="text-sm text-[#4F5E59] mt-1">
              {t(
                'حسابات اصطناعية مخصصة للعرض التحكيمي. يُمنع إدخال أرقام مدنية حقيقية، ويتم التحقق من الصلاحيات عبر الخادم.',
                'Synthetic demo accounts for evaluation only. Real Civil IDs are blocked and RBAC is enforced server-side.'
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setAuthModalOpen(false)}
            aria-label={t('إغلاق', 'Close')}
            className="p-2 rounded-lg text-[#4F5E59] hover:bg-[#F1F3EF] transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {authUser && (
          <div className="mb-6 p-4 rounded-xl bg-[#F7F8F6] border border-[#E2E6E0] flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-xs text-[#4F5E59]">
                {t('الحساب النشط', 'Signed In As')} · {authUser.civilId}
              </p>
              <p className="font-semibold text-base mt-0.5">{t(authUser.fullNameAr, authUser.fullNameEn)}</p>
              <p className="text-xs text-[#0F6B5E] mt-0.5">
                {t(authUser.roleNameAr || authUser.roleCode, authUser.roleNameEn || authUser.roleCode)} · {authUser.wilayat}
              </p>
            </div>
            <button
              type="button"
              onClick={logout}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#E2E6E0] bg-white text-sm font-medium hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 transition-colors"
            >
              <LogOut className="w-4 h-4" />
              {t('تسجيل الخروج', 'Sign Out')}
            </button>
          </div>
        )}

        {/* 1-Click Quick Demo Role Buttons */}
        <div className="mb-6">
          <p className="text-xs font-medium text-[#4F5E59] mb-3">
            {t('دخول تجريبي سريع للجنة التحكيم (الرمز التجريبي: 1234)', 'One-Click Judge Demo Access (PIN: 1234)')}
          </p>
          <div className="grid grid-cols-2 gap-3">
            {quickAccounts.map((acc) => {
              const Icon = acc.icon;
              return (
                <button
                  key={acc.id}
                  type="button"
                  disabled={busy}
                  onClick={() => handleQuickLogin(acc.id, acc.target)}
                  className="flex items-center gap-3 p-3 rounded-xl border border-[#E2E6E0] bg-[#F7F8F6] hover:border-[#0F6B5E] hover:bg-white text-start transition-colors"
                >
                  <div className="w-9 h-9 rounded-lg bg-[#0F6B5E]/10 text-[#0F6B5E] flex items-center justify-center shrink-0">
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold truncate">{t(acc.ar, acc.en)}</div>
                    <div className="text-xs text-[#4F5E59] font-mono-tech truncate">
                      {acc.id} · {acc.sub}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Mode Tabs */}
        <div className="flex items-center gap-1 p-1 bg-[#F1F3EF] rounded-lg mb-5">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError('');
            }}
            className={`flex-1 py-2 text-xs font-semibold rounded-md transition-colors ${
              mode === 'login' ? 'bg-white text-[#111816] shadow-xs' : 'text-[#4F5E59]'
            }`}
          >
            {t('تسجيل الدخول', 'Sign In')}
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setCivilId('SIM-2040');
              setPin('1234');
              setError('');
            }}
            className={`flex-1 py-2 text-xs font-semibold rounded-md transition-colors ${
              mode === 'register' ? 'bg-white text-[#111816] shadow-xs' : 'text-[#4F5E59]'
            }`}
          >
            {t('حساب محاكاة جديد (مريض فقط)', 'New Demo Patient (SIM-*)')}
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-[#4F5E59] mb-1">
              {mode === 'login' ? t('المعرف التجريبي (00000001..00000004)', 'Demo ID (00000001..00000004)') : t('معرف المحاكاة (بصيغة SIM-XXXX)', 'Synthetic ID (SIM-XXXX)')}
            </label>
            <input
              type="text"
              value={civilId}
              onChange={(e) => setCivilId(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg border border-[#E2E6E0] bg-white text-sm font-mono-tech focus:outline-none focus:border-[#0F6B5E]"
              required
            />
          </div>

          {mode === 'register' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#4F5E59] mb-1">
                  {t('الاسم التجريبي', 'Synthetic Name')}
                </label>
                <input
                  type="text"
                  value={fullNameAr}
                  onChange={(e) => setFullNameAr(e.target.value)}
                  placeholder={t('مثال: ناصر الحوسني', 'e.g. Nasser Al-Hosani')}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-[#E2E6E0] bg-white text-sm focus:outline-none focus:border-[#0F6B5E]"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#4F5E59] mb-1">
                  {t('الولاية', 'Wilayat')}
                </label>
                <select
                  value={wilayat}
                  onChange={(e) => setWilayat(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-[#E2E6E0] bg-white text-sm focus:outline-none focus:border-[#0F6B5E]"
                >
                  <option value="Sohar">{t('صحار', 'Sohar')}</option>
                  <option value="Saham">{t('صحم', 'Saham')}</option>
                  <option value="Al Khabourah">{t('الخابورة', 'Al Khabourah')}</option>
                  <option value="Al Suwaiq">{t('السويق', 'Al Suwaiq')}</option>
                  <option value="Liwa">{t('لوى', 'Liwa')}</option>
                  <option value="Shinas">{t('شناص', 'Shinas')}</option>
                </select>
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-[#4F5E59] mb-1">
              {t('رمز التحقق', 'Verification PIN')}
            </label>
            <input
              type="password"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg border border-[#E2E6E0] bg-white text-sm font-mono-tech focus:outline-none focus:border-[#0F6B5E]"
              required
            />
          </div>

          {error && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">{error}</div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full py-2.5 px-4 rounded-lg bg-[#0F6B5E] text-white text-sm font-semibold hover:bg-[#0B5349] transition-colors disabled:opacity-50"
          >
            {busy ? t('جاري التحقق...', 'Verifying...') : mode === 'login' ? t('دخول آمن', 'Sign In') : t('إنشاء حساب محاكاة', 'Create Demo Patient')}
          </button>
        </form>

        <div className="mt-5 pt-4 border-t border-[#E2E6E0] flex items-start gap-2.5 text-xs text-[#4F5E59]">
          <ShieldCheck className="w-4 h-4 text-[#0F6B5E] shrink-0 mt-0.5" />
          <p>
            {t(
              'لا يدّعي النظام استرجاع بيانات وزارة الصحة من الرقم المدني؛ عند التشغيل الرسمي المستقبلي يتطلب النظام ربطًا وتصريحًا وطنيًا معتمدًا للهوية الرقمية.',
              'This demo never fetches Ministry of Health records from Civil IDs. Production deployment requires official national digital identity integration.'
            )}
          </p>
        </div>
      </div>
    </div>
  );
}
