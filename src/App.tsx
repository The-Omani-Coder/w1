import React, { Suspense, lazy } from 'react';
import { WateenProvider, useWateen } from './context/WateenContext';
import { TopBar } from './components/TopBar';
import { HomeView } from './components/HomeView';
import { ChatAndVisionView, FloatingChatDrawer } from './components/ChatAndVisionView';
import { AuthModal } from './components/AuthModal';
import { AccessibilityDrawer } from './components/AccessibilityDrawer';
import { OnboardingTourModal } from './components/OnboardingTourModal';

const CareAndAppointmentsView = lazy(() =>
  import('./components/CareAndAppointmentsView').then((m) => ({ default: m.CareAndAppointmentsView }))
);
const CommandCenterView = lazy(() => import('./components/CommandCenterView'));
const AiLabAndReadinessView = lazy(() => import('./components/AiLabAndReadinessView'));
const WateenExperienceView = lazy(() => import('./components/WateenExperienceView'));
const WateenVoiceView = lazy(() => import('./components/WateenVoiceView'));
const AboutWateenView = lazy(() => import('./components/AboutWateenView'));

function ViewLoadingFallback() {
  const { t } = useWateen();
  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-8 py-12 space-y-4 animate-pulse" aria-busy="true">
      <div className="h-7 w-56 rounded-lg bg-[#E2E6E0]" />
      <div className="h-4 w-80 rounded-lg bg-[#E2E6E0]/70" />
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-4">
        <div className="h-36 rounded-2xl bg-white border border-[#E2E6E0]" />
        <div className="h-36 rounded-2xl bg-white border border-[#E2E6E0]" />
        <div className="h-36 rounded-2xl bg-white border border-[#E2E6E0]" />
      </div>
      <div className="text-xs text-[#4F5E59]">{t('جاري تحميل القسم...', 'Loading view...')}</div>
    </div>
  );
}

function WateenShell() {
  const { activeView, t, navigateTo } = useWateen();

  return (
    <div className="min-h-screen flex flex-col bg-[#F7F8F6] text-[#111816]">
      <TopBar />

      <main className="flex-1">
        <Suspense fallback={<ViewLoadingFallback />}>
          {activeView === 'home' && <HomeView />}
          {activeView === 'care' && <CareAndAppointmentsView />}
          {activeView === 'ai' && <ChatAndVisionView />}
          {activeView === 'command' && <CommandCenterView />}
          {activeView === 'lab' && <AiLabAndReadinessView />}
          {activeView === 'experience' && <WateenExperienceView />}
          {activeView === 'voice' && <WateenVoiceView />}
          {activeView === 'about' && <AboutWateenView />}
        </Suspense>
      </main>

      <footer className="border-t border-[#E2E6E0] bg-white py-6 px-4 sm:px-6 text-xs text-[#4F5E59]">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <strong className="text-[#111816]">WATEEN AI | وَتِين</strong> ·{' '}
            {t(
              'الحياة تستحق ألّا تنتظر. — رعاية أذكى في شمال الباطنة، سلطنة عُمان.',
              'Life Deserves Not to Wait. — Smarter healthcare in North Al Batinah, Sultanate of Oman.'
            )}
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <button type="button" onClick={() => navigateTo({ view: 'voice' })} className="font-semibold text-[#0F6B5E] hover:underline cursor-pointer">
              {t('صوتك يهمنا', 'WATEEN Voice')}
            </button>
            <button type="button" onClick={() => navigateTo({ view: 'about' })} className="hover:underline cursor-pointer">
              {t('عن وتين', 'About')}
            </button>
            <span className="font-mono-tech text-[11px] text-[#5E6D68]">
              {t('بيانات محاكاة تعليمية · طوارئ عُمان: 9999', 'SYNTHETIC DEMO · Emergency: 9999')}
            </span>
          </div>
        </div>
      </footer>

      <AuthModal />
      <FloatingChatDrawer />
      <AccessibilityDrawer />
      <OnboardingTourModal />
    </div>
  );
}

export default function App() {
  return (
    <WateenProvider>
      <WateenShell />
    </WateenProvider>
  );
}
