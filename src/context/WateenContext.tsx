import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { ActiveView, AIStatus, AuthUser, Lang } from '../types/wateen';

interface RouteTarget {
  view: ActiveView;
  careSubTab?: string;
  aiSubTab?: string;
  commandSubTab?: 'flow' | 'balance' | 'predict' | 'green' | 'vision2040';
}

interface WateenContextValue {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (ar: string, en: string) => string;
  activeView: ActiveView;
  setActiveView: (v: ActiveView) => void;
  careSubTab: string;
  setCareSubTab: (tab: string) => void;
  aiSubTab: string;
  setAiSubTab: (tab: string) => void;
  commandSubTab: 'flow' | 'balance' | 'predict' | 'green' | 'vision2040';
  setCommandSubTab: (tab: 'flow' | 'balance' | 'predict' | 'green' | 'vision2040') => void;
  navigateTo: (target: RouteTarget) => void;
  navigateProtected: (target: RouteTarget) => void;
  goBack: () => void;
  goHome: () => void;
  canGoBack: boolean;
  authUser: AuthUser | null;
  token: string | null;
  authModalOpen: boolean;
  setAuthModalOpen: (open: boolean) => void;
  login: (civilId: string, pin: string) => Promise<{ ok: boolean; error?: string }>;
  registerDemo: (payload: { civilId: string; pin: string; fullNameAr: string; wilayat: string }) => Promise<{ ok: boolean; error?: string }>;
  logout: () => Promise<void>;
  authFetch: (url: string, init?: RequestInit) => Promise<Response>;
  aiStatus: AIStatus | null;
  refreshAiStatus: (live?: boolean) => Promise<void>;
  floatingChatOpen: boolean;
  setFloatingChatOpen: (open: boolean) => void;
  chatSeedPrompt: string;
  openChatWithPrompt: (prompt: string, fullscreen?: boolean) => void;
  // Onboarding Tour
  onboardingOpen: boolean;
  setOnboardingOpen: (open: boolean) => void;
  dismissOnboarding: () => void;
  // Accessibility
  fontScale: 'normal' | 'lg' | 'xl';
  setFontScale: (s: 'normal' | 'lg' | 'xl') => void;
  highContrast: boolean;
  setHighContrast: (v: boolean) => void;
  reducedMotion: boolean;
  setReducedMotion: (v: boolean) => void;
  colorblindSafe: boolean;
  setColorblindSafe: (v: boolean) => void;
  largeButtons: boolean;
  setLargeButtons: (v: boolean) => void;
  speakText: (text: string) => void;
  stopSpeaking: () => void;
}

const WateenContext = createContext<WateenContextValue | null>(null);

const TOUR_STORAGE_KEY = 'wateen_onboarding_seen_v1';

export function WateenProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>('ar');
  const [activeView, setActiveViewState] = useState<ActiveView>('home');
  const [careSubTab, setCareSubTab] = useState<string>('appointments');
  const [aiSubTab, setAiSubTab] = useState<string>('chat');
  const [commandSubTab, setCommandSubTab] = useState<'flow' | 'balance' | 'predict' | 'green' | 'vision2040'>('flow');
  const [historyStack, setHistoryStack] = useState<RouteTarget[]>([]);
  const [pendingRoute, setPendingRoute] = useState<RouteTarget | null>(null);

  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [aiStatus, setAiStatus] = useState<AIStatus | null>(null);
  const [floatingChatOpen, setFloatingChatOpen] = useState(false);
  const [chatSeedPrompt, setChatSeedPrompt] = useState('');

  // Show interactive intro tour automatically only on first visit
  const [onboardingOpen, setOnboardingOpen] = useState<boolean>(() => {
    try {
      return typeof window !== 'undefined' && !window.localStorage.getItem(TOUR_STORAGE_KEY);
    } catch {
      return false;
    }
  });

  // Accessibility states
  const [fontScale, setFontScale] = useState<'normal' | 'lg' | 'xl'>('normal');
  const [highContrast, setHighContrast] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [colorblindSafe, setColorblindSafe] = useState(false);
  const [largeButtons, setLargeButtons] = useState(false);

  const dismissOnboarding = useCallback(() => {
    setOnboardingOpen(false);
    try {
      window.localStorage.setItem(TOUR_STORAGE_KEY, '1');
    } catch {
      // Ignore storage errors
    }
  }, []);

  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    document.documentElement.lang = l;
    document.documentElement.dir = l === 'ar' ? 'rtl' : 'ltr';
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);

  useEffect(() => {
    const html = document.documentElement;
    html.classList.toggle('a11y-font-lg', fontScale === 'lg');
    html.classList.toggle('a11y-font-xl', fontScale === 'xl');
    html.classList.toggle('a11y-high-contrast', highContrast);
    html.classList.toggle('a11y-reduced-motion', reducedMotion);
    html.classList.toggle('a11y-colorblind', colorblindSafe);
  }, [fontScale, highContrast, reducedMotion, colorblindSafe]);

  const t = useCallback((ar: string, en: string) => (lang === 'ar' ? ar : en), [lang]);

  const applyRoute = useCallback((target: RouteTarget) => {
    if (target.careSubTab) setCareSubTab(target.careSubTab);
    if (target.aiSubTab) setAiSubTab(target.aiSubTab);
    if (target.commandSubTab) setCommandSubTab(target.commandSubTab);
    setActiveViewState(target.view);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  const navigateTo = useCallback(
    (target: RouteTarget) => {
      setHistoryStack((prev) => [
        ...prev.slice(-15),
        { view: activeView, careSubTab, aiSubTab, commandSubTab },
      ]);
      applyRoute(target);
    },
    [activeView, careSubTab, aiSubTab, commandSubTab, applyRoute]
  );

  const setActiveView = useCallback(
    (v: ActiveView) => {
      if (v === activeView) return;
      navigateTo({ view: v });
    },
    [activeView, navigateTo]
  );

  const navigateProtected = useCallback(
    (target: RouteTarget) => {
      if (!authUser) {
        setPendingRoute(target);
        setAuthModalOpen(true);
        return;
      }
      navigateTo(target);
    },
    [authUser, navigateTo]
  );

  const goBack = useCallback(() => {
    setHistoryStack((prev) => {
      if (prev.length === 0) {
        applyRoute({ view: 'home' });
        return prev;
      }
      const next = [...prev];
      const last = next.pop()!;
      applyRoute(last);
      return next;
    });
  }, [applyRoute]);

  const goHome = useCallback(() => {
    navigateTo({ view: 'home' });
  }, [navigateTo]);

  const authFetch = useCallback(
    async (url: string, init: RequestInit = {}) => {
      const headers = new Headers(init.headers || {});
      if (token) headers.set('Authorization', `Bearer ${token}`);
      if (init.body && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }
      return fetch(url, { ...init, headers });
    },
    [token]
  );

  const refreshAiStatus = useCallback(async (live = false) => {
    try {
      const resp = await fetch(`/api/ai/status${live ? '?live=true' : ''}`);
      if (resp.ok) {
        setAiStatus(await resp.json());
      }
    } catch {
      // Ignore transient probe network error
    }
  }, []);

  useEffect(() => {
    refreshAiStatus(false);
  }, [refreshAiStatus]);

  const login = useCallback(
    async (civilId: string, pin: string) => {
      try {
        const resp = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ civilId, pin }),
        });
        const data = await resp.json();
        if (!resp.ok) {
          return { ok: false, error: lang === 'ar' ? data.error_ar || data.error : data.error };
        }
        setToken(data.token);
        setAuthUser(data.user);
        setAuthModalOpen(false);
        if (pendingRoute) {
          const target = pendingRoute;
          setPendingRoute(null);
          navigateTo(target);
        }
        return { ok: true };
      } catch {
        return { ok: false, error: lang === 'ar' ? 'تعذر الاتصال بالخادم، تحقق من الإنترنت.' : 'Server unreachable' };
      }
    },
    [lang, pendingRoute, navigateTo]
  );

  const registerDemo = useCallback(
    async (payload: { civilId: string; pin: string; fullNameAr: string; wilayat: string }) => {
      try {
        const resp = await fetch('/api/auth/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = await resp.json();
        if (!resp.ok) {
          return { ok: false, error: lang === 'ar' ? data.error_ar || data.error : data.error };
        }
        setToken(data.token);
        setAuthUser(data.user);
        setAuthModalOpen(false);
        if (pendingRoute) {
          const target = pendingRoute;
          setPendingRoute(null);
          navigateTo(target);
        }
        return { ok: true };
      } catch {
        return { ok: false, error: lang === 'ar' ? 'تعذر التسجيل، يرجى المحاولة مجددًا.' : 'Registration failed' };
      }
    },
    [lang, pendingRoute, navigateTo]
  );

  const logout = useCallback(async () => {
    if (token) {
      await authFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    }
    setToken(null);
    setAuthUser(null);
  }, [token, authFetch]);

  const openChatWithPrompt = useCallback(
    (prompt: string, fullscreen = true) => {
      setChatSeedPrompt(prompt);
      if (fullscreen) {
        navigateTo({ view: 'ai', aiSubTab: 'chat' });
      } else {
        setFloatingChatOpen(true);
      }
    },
    [navigateTo]
  );

  const speakText = useCallback((text: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = /[\u0600-\u06FF]/.test(text) ? 'ar-SA' : 'en-US';
    utter.rate = 0.95;
    window.speechSynthesis.speak(utter);
  }, []);

  const stopSpeaking = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }, []);

  return (
    <WateenContext.Provider
      value={{
        lang,
        setLang,
        t,
        activeView,
        setActiveView,
        careSubTab,
        setCareSubTab,
        aiSubTab,
        setAiSubTab,
        commandSubTab,
        setCommandSubTab,
        navigateTo,
        navigateProtected,
        goBack,
        goHome,
        canGoBack: historyStack.length > 0 || activeView !== 'home',
        authUser,
        token,
        authModalOpen,
        setAuthModalOpen,
        login,
        registerDemo,
        logout,
        authFetch,
        aiStatus,
        refreshAiStatus,
        floatingChatOpen,
        setFloatingChatOpen,
        chatSeedPrompt,
        openChatWithPrompt,
        onboardingOpen,
        setOnboardingOpen,
        dismissOnboarding,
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
      }}
    >
      {children}
    </WateenContext.Provider>
  );
}

export function useWateen() {
  const ctx = useContext(WateenContext);
  if (!ctx) throw new Error('useWateen must be used inside WateenProvider');
  return ctx;
}
