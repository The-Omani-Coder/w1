import React, { useState } from 'react';
import { ArrowLeft, ArrowRight, Home, Menu, X } from 'lucide-react';
import { useWateen } from '../context/WateenContext';
import type { ActiveView } from '../types/wateen';

export function WateenLogoMark({ className = 'w-7 h-7' }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
      <path
        d="M3 21H10.5L14 11L19.5 30L24.5 14.5L28 21H37"
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="28" cy="21" r="2.2" fill="#B5812A" />
    </svg>
  );
}

export function TopBar() {
  const { activeView, navigateTo, goBack, goHome, authUser, setAuthModalOpen, lang, t } = useWateen();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const isDarkSurface = activeView === 'command' || activeView === 'lab';
  const BackArrow = lang === 'ar' ? ArrowRight : ArrowLeft;

  const navItems: Array<{ id: ActiveView; ar: string; en: string }> = [
    { id: 'home', ar: 'الرئيسية', en: 'Home' },
    { id: 'care', ar: 'المواعيد والرعاية', en: 'Care & Slots' },
    { id: 'ai', ar: 'المساعد والرؤية', en: 'Chat & Vision' },
    { id: 'command', ar: 'مركز التحكم', en: 'Command' },
    { id: 'lab', ar: 'AI LAB', en: 'AI Lab' },
    { id: 'voice', ar: 'صوتك يهمنا', en: 'Voice' },
    { id: 'about', ar: 'عن وتين', en: 'About' },
  ];

  const activeItem = navItems.find((n) => n.id === activeView) || {
    id: activeView,
    ar: 'تجربة وتين التفاعلية',
    en: 'WATEEN Experience',
  };

  function handleSelect(id: ActiveView) {
    setMobileMenuOpen(false);
    navigateTo({ view: id });
  }

  return (
    <header
      className={`sticky top-0 z-40 border-b transition-colors ${
        isDarkSurface
          ? 'bg-[#0B1012]/95 border-[#1F2B2F] text-[#F1F5F3]'
          : 'bg-[#F7F8F6]/95 border-[#E2E6E0] text-[#111816]'
      } backdrop-blur-sm`}
    >
      <div className="max-w-[1440px] mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-4">
        {/* Zone 1: Brand Wordmark */}
        <button
          type="button"
          onClick={goHome}
          className="flex items-center gap-2.5 text-lg font-bold tracking-tight whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#0F6B5E] cursor-pointer"
        >
          <WateenLogoMark className="w-6 h-6 text-[#0F6B5E]" />
          <span>{t('وَتِين · WATEEN', 'WATEEN · وَتِين')}</span>
        </button>

        {/* Zone 2: Clean Desktop Navigation */}
        <nav aria-label={t('التنقل الرئيسي', 'Main Navigation')} className="hidden lg:flex items-center gap-5">
          {navItems.map((item) => {
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelect(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`text-sm font-medium py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#0F6B5E] ${
                  active
                    ? isDarkSurface
                      ? 'border-[#14B8A6] text-white font-semibold'
                      : 'border-[#0F6B5E] text-[#0F6B5E] font-semibold'
                    : isDarkSurface
                    ? 'border-transparent text-slate-300 hover:text-white'
                    : 'border-transparent text-[#4F5E59] hover:text-[#111816]'
                }`}
              >
                {t(item.ar, item.en)}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Sign In + Mobile Menu Toggle */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setAuthModalOpen(true)}
            className={`px-3.5 py-2 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              isDarkSurface
                ? 'bg-[#14B8A6] text-[#071012] hover:bg-[#0D9488]'
                : 'bg-[#0F6B5E] text-white hover:bg-[#0B5349]'
            }`}
          >
            {authUser
              ? t(authUser.fullNameAr.split(' ').slice(0, 2).join(' '), authUser.fullNameEn.split(' ').slice(0, 2).join(' '))
              : t('تسجيل الدخول', 'Sign In')}
          </button>

          <button
            type="button"
            onClick={() => setMobileMenuOpen((o) => !o)}
            aria-label={t('قائمة التنقل', 'Navigation Menu')}
            aria-expanded={mobileMenuOpen}
            className={`lg:hidden p-2 rounded-lg border cursor-pointer ${
              isDarkSurface ? 'border-[#243235] text-white' : 'border-[#E2E6E0] text-[#111816] bg-white'
            }`}
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Sub-navigation breadcrumb / Back & Home bar when inside sub-pages */}
      {activeView !== 'home' && (
        <div
          className={`border-t text-xs px-4 sm:px-8 py-1.5 ${
            isDarkSurface ? 'border-[#1F2B2F] bg-[#0E1518] text-slate-300' : 'border-[#E2E6E0] bg-white/90 text-[#4F5E59]'
          }`}
        >
          <div className="max-w-[1440px] mx-auto flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={goBack}
                className="inline-flex items-center gap-1 font-semibold hover:text-[#0F6B5E] cursor-pointer"
              >
                <BackArrow className="w-3.5 h-3.5" />
                <span>{t('رجوع', 'Back')}</span>
              </button>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={goHome}
                className="inline-flex items-center gap-1 font-medium hover:text-[#0F6B5E] cursor-pointer"
              >
                <Home className="w-3.5 h-3.5" />
                <span>{t('الرئيسية', 'Home')}</span>
              </button>
              <span aria-hidden="true">/</span>
              <span className={`font-semibold ${isDarkSurface ? 'text-[#5EEAD4]' : 'text-[#0F6B5E]'}`}>
                {t(activeItem.ar, activeItem.en)}
              </span>
            </div>

            <button
              type="button"
              onClick={() => handleSelect('voice')}
              className="hidden sm:inline-flex items-center gap-1 text-[11px] font-semibold hover:underline cursor-pointer"
            >
              {t('صوتك يصنع الفرق', 'Share Feedback')}
            </button>
          </div>
        </div>
      )}

      {/* Mobile Collapsible Drawer */}
      {mobileMenuOpen && (
        <nav
          aria-label={t('تنقل الهاتف', 'Mobile Navigation')}
          className={`lg:hidden border-t px-4 py-3 grid grid-cols-2 gap-2 text-xs font-semibold ${
            isDarkSurface ? 'bg-[#0B1012] border-[#1F2B2F] text-white' : 'bg-white border-[#E2E6E0] text-[#111816]'
          }`}
        >
          {navItems.map((item) => {
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelect(item.id)}
                className={`p-2.5 rounded-xl border text-start cursor-pointer ${
                  active
                    ? 'bg-[#0F6B5E] text-white border-[#0F6B5E]'
                    : isDarkSurface
                    ? 'bg-[#131C1F] border-[#243235] text-slate-200'
                    : 'bg-[#F7F8F6] border-[#E2E6E0] text-[#111816]'
                }`}
              >
                {t(item.ar, item.en)}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => handleSelect('experience')}
            className="p-2.5 rounded-xl border border-[#B5812A] text-[#B5812A] text-start cursor-pointer"
          >
            {t('تجربة وتين التفاعلية', 'WATEEN Experience')}
          </button>
        </nav>
      )}
    </header>
  );
}
