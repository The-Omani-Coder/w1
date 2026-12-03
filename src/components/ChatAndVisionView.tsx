import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Camera,
  CheckCircle2,
  ExternalLink,
  Maximize2,
  MessageSquare,
  Mic,
  Minimize2,
  Plus,
  RefreshCw,
  Send,
  Square,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import { useWateen } from '../context/WateenContext';

interface ChatMsg {
  role: 'user' | 'assistant';
  text: string;
  tools?: Array<{ name: string; args?: Record<string, unknown>; result?: Record<string, unknown> }>;
  confirmation?: {
    changeRequestId: number;
    appointmentId: number;
    requestType: string;
    summary_ar: string;
    summary_en: string;
    confirmed?: boolean;
  };
  emergency?: { ar: string; en: string };
  feedbackSent?: 'helpful' | 'not_helpful' | 'incorrect_report' | 'simpler_requested';
}

interface ChatSessionSummary {
  id: string;
  title: string;
  provider: string;
  messages_json: string;
  updated_at: string;
}

export function WateenChatPanel({ compact = false }: { compact?: boolean }) {
  const {
    lang,
    t,
    authUser,
    authFetch,
    aiStatus,
    refreshAiStatus,
    chatSeedPrompt,
    speakText,
    setAuthModalOpen,
  } = useWateen();

  const [provider, setProvider] = useState<'gemini' | 'openai'>('gemini');
  const [speedTier, setSpeedTier] = useState<'flash' | 'lite'>('flash');
  const [sessionId, setSessionId] = useState<string>(() => `chat-${Date.now()}`);
  const [sessions, setSessions] = useState<ChatSessionSummary[]>([]);
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [expandedMsgs, setExpandedMsgs] = useState<Record<number, boolean>>({});
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);
  const [lastUserPrompt, setLastUserPrompt] = useState('');
  const [errorBanner, setErrorBanner] = useState('');
  const [listening, setListening] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const inFlightRef = useRef(false);
  const lastSendRef = useRef<{ prompt: string; at: number }>({ prompt: '', at: 0 });
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (chatSeedPrompt && !streaming) {
      setInput(chatSeedPrompt);
    }
  }, [chatSeedPrompt, streaming]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  useEffect(() => {
    if (!streaming) return;
    const started = Date.now();
    setElapsedMs(0);
    const id = window.setInterval(() => setElapsedMs(Date.now() - started), 100);
    return () => window.clearInterval(id);
  }, [streaming]);

  async function loadSessions() {
    if (!authUser) return;
    const resp = await authFetch('/api/chat/sessions');
    if (resp.ok) {
      const data = await resp.json();
      setSessions(data.sessions || []);
    }
  }

  useEffect(() => {
    loadSessions();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authUser]);

  async function sendMessage(overrideText?: string) {
    const prompt = (overrideText ?? input).trim();
    if (!prompt || streaming || inFlightRef.current) return;

    // Prevent rapid accidental duplicate submission of identical message
    const now = Date.now();
    if (lastSendRef.current.prompt === prompt && now - lastSendRef.current.at < 1500) {
      return;
    }
    lastSendRef.current = { prompt, at: now };
    inFlightRef.current = true;

    setErrorBanner('');
    setLastUserPrompt(prompt);
    if (!overrideText) setInput('');

    const historyPayload = messages.slice(-6).map((m) => ({ role: m.role, text: m.text }));
    setMessages((prev) => [...prev, { role: 'user', text: prompt }, { role: 'assistant', text: '', tools: [] }]);
    setStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const resp = await authFetch('/api/chat', {
        method: 'POST',
        body: JSON.stringify({
          message: prompt,
          history: historyPayload,
          sessionId,
          provider,
          speedTier,
          language: lang,
        }),
        signal: controller.signal,
      });

      if (!resp.ok || !resp.body) {
        throw new Error(`HTTP ${resp.status}`);
      }
      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let currentEvent = 'chunk';
      let receivedText = false;
      let streamErrorMsg = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const blocks = buffer.split('\n\n');
        buffer = blocks.pop() || '';

        for (const block of blocks) {
          const lines = block.split('\n');
          for (const line of lines) {
            if (line.startsWith('event: ')) {
              currentEvent = line.slice(7).trim();
            } else if (line.startsWith('data: ')) {
              const payload = JSON.parse(line.slice(6));
              if (currentEvent === 'chunk') {
                const txt = String(payload.text || '');
                if (txt) receivedText = true;
                setMessages((prev) => {
                  const copy = [...prev];
                  const last = copy[copy.length - 1];
                  if (last && last.role === 'assistant') {
                    copy[copy.length - 1] = { ...last, text: last.text + txt };
                  }
                  return copy;
                });
              } else if (currentEvent === 'tool_call') {
                setMessages((prev) => {
                  const copy = [...prev];
                  const last = copy[copy.length - 1];
                  if (last && last.role === 'assistant') {
                    copy[copy.length - 1] = {
                      ...last,
                      tools: [...(last.tools || []), { name: payload.name, args: payload.args }],
                    };
                  }
                  return copy;
                });
              } else if (currentEvent === 'confirmation_required') {
                setMessages((prev) => {
                  const copy = [...prev];
                  const last = copy[copy.length - 1];
                  if (last && last.role === 'assistant') {
                    copy[copy.length - 1] = { ...last, confirmation: payload };
                  }
                  return copy;
                });
              } else if (currentEvent === 'emergency') {
                setMessages((prev) => {
                  const copy = [...prev];
                  const last = copy[copy.length - 1];
                  if (last && last.role === 'assistant') {
                    copy[copy.length - 1] = { ...last, emergency: payload };
                  }
                  return copy;
                });
              } else if (currentEvent === 'error') {
                streamErrorMsg = lang === 'ar' ? payload.message_ar : payload.message_en;
                setErrorBanner(streamErrorMsg);
              }
            }
          }
        }
      }

      if (!receivedText) {
        const fallbackMsg =
          streamErrorMsg ||
          t(
            'لم يصل رد من الخادم. تأكد من الاتصال واضغط «إعادة المحاولة».',
            'No response received from server. Please check connection and click Retry.'
          );
        setErrorBanner(fallbackMsg);
        setMessages((prev) => {
          const copy = [...prev];
          const last = copy[copy.length - 1];
          if (last && last.role === 'assistant' && !last.text) {
            copy[copy.length - 1] = { ...last, text: fallbackMsg };
          }
          return copy;
        });
      }
      loadSessions();
    } catch (err: unknown) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        const msg = t('تعذر إتمام الاتصال بالخادم. يرجى إعادة المحاولة.', 'Failed to complete stream request. Please retry.');
        setErrorBanner(msg);
        setMessages((prev) => {
          const copy = [...prev];
          const last = copy[copy.length - 1];
          if (last && last.role === 'assistant' && !last.text) {
            copy[copy.length - 1] = { ...last, text: msg };
          }
          return copy;
        });
      }
    } finally {
      setStreaming(false);
      inFlightRef.current = false;
      abortRef.current = null;
    }
  }

  async function submitChatFeedback(
    msgIndex: number,
    rating: 'helpful' | 'not_helpful' | 'incorrect_report' | 'simpler_requested'
  ) {
    const targetMsg = messages[msgIndex];
    const prevUserMsg = msgIndex > 0 ? messages[msgIndex - 1]?.text || '' : '';
    setMessages((prev) => prev.map((m, i) => (i === msgIndex ? { ...m, feedbackSent: rating } : m)));
    try {
      await authFetch('/api/chat/feedback', {
        method: 'POST',
        body: JSON.stringify({
          sessionId,
          messageIndex: msgIndex,
          rating,
          promptSnippet: prevUserMsg.slice(0, 180),
          responseSnippet: (targetMsg?.text || '').slice(0, 220),
        }),
      });
    } catch {
      // ignore transient network error for feedback ping
    }

    if (rating === 'simpler_requested' && !streaming) {
      const simplifyPrompt =
        lang === 'ar'
          ? 'اشرح لي نفس الإجابة السابقة بأسلوب أبسط وأقصر بنقاط واضحة.'
          : 'Please explain your previous answer in simpler, shorter bullet points.';
      sendMessage(simplifyPrompt);
    }
  }

  function handleStop() {
    abortRef.current?.abort();
    setStreaming(false);
    inFlightRef.current = false;
  }

  async function confirmChangeRequest(msgIndex: number, reqId: number) {
    const resp = await authFetch(`/api/change-requests/${reqId}/confirm`, { method: 'POST' });
    const data = await resp.json();
    if (resp.ok) {
      setMessages((prev) =>
        prev.map((m, i) =>
          i === msgIndex && m.confirmation ? { ...m, confirmation: { ...m.confirmation, confirmed: true } } : m
        )
      );
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', text: data.messageAr || data.messageEn || t('تم تأكيد الطلب بنجاح.', 'Request confirmed.') },
      ]);
    } else {
      setErrorBanner(data.messageAr || data.error || 'Confirmation failed');
    }
  }

  function startVoiceInput() {
    const SR =
      (window as unknown as { SpeechRecognition?: new () => any; webkitSpeechRecognition?: new () => any }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => any }).webkitSpeechRecognition;
    if (!SR) {
      setErrorBanner(t('المتصفح لا يدعم الإدخال الصوتي.', 'Speech recognition unsupported in this browser.'));
      return;
    }
    const rec = new SR();
    rec.lang = lang === 'ar' ? 'ar-OM' : 'en-US';
    setListening(true);
    rec.onresult = (e: any) => {
      setListening(false);
      const txt = String(e.results?.[0]?.[0]?.transcript || '');
      if (txt) sendMessage(txt);
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    rec.start();
  }

  async function deleteSession(id: string) {
    await authFetch(`/api/chat/sessions/${id}`, { method: 'DELETE' });
    if (id === sessionId) {
      setMessages([]);
      setSessionId(`chat-${Date.now()}`);
    }
    loadSessions();
  }

  const quickPrompts = [
    { ar: 'أريد موعدًا أقرب', en: 'I want an earlier appointment' },
    { ar: 'أريد طبيب عيون', en: 'Find an ophthalmology doctor' },
    { ar: 'أريد متابعة موعد الوالدة', en: "Check my mother's authorized appointment" },
    { ar: 'أريد معرفة طريقة استخدام جهاز قياس الضغط', en: 'How to use a blood pressure monitor' },
    { ar: 'أشعر بتعب وأحتاج مساعدة', en: 'I feel unwell and need guidance' },
  ];

  const isConnected = aiStatus?.connected ?? false;

  return (
    <div
      className={`${
        fullscreen ? 'fixed inset-0 z-50 bg-[#F7F8F6] p-4 sm:p-6' : ''
      } grid grid-cols-1 ${compact || fullscreen ? 'lg:grid-cols-12' : 'lg:grid-cols-12'} gap-5`}
    >
      {/* Sidebar: Persona, Connection Health & History */}
      {!compact && (
        <aside className="lg:col-span-4 space-y-4">
          <div className="p-5 rounded-2xl bg-white border border-[#E2E6E0]">
            <div className="flex items-center gap-3.5">
              <img
                src="/src/assets/images/wateen_avatar_1796196153105.jpg"
                alt={t('شعار وهوية وتين الذكي', 'WATEEN AI Digital Emblem')}
                loading="lazy"
                decoding="async"
                className="w-14 h-14 rounded-xl object-cover border border-[#E2E6E0]"
                referrerPolicy="no-referrer"
              />
              <div>
                <h2 className="text-base font-bold text-[#111816]">{t('وتين الذكي | WATEEN AI', 'WATEEN AI Assistant')}</h2>
                <div className="text-xs text-[#4F5E59] mt-0.5 flex items-center gap-2">
                  <span>{isConnected ? t('متصل فعليًا', 'Live Connected') : t('غير متصل', 'Offline')}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tech">{speedTier === 'lite' ? 'gemini-3.1-flash-lite' : aiStatus?.model || 'gemini-4-hydrogen'}</span>
                </div>
              </div>
            </div>

            {/* Provider & Speed Tier Selector + Live Probe */}
            <div className="mt-4 pt-4 border-t border-[#E2E6E0] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1 p-1 bg-[#F1F3EF] rounded-lg">
                  <button
                    type="button"
                    onClick={() => setProvider('gemini')}
                    className={`px-2.5 py-1 text-xs font-semibold rounded-md cursor-pointer ${
                      provider === 'gemini' ? 'bg-white text-[#111816] shadow-xs' : 'text-[#4F5E59]'
                    }`}
                  >
                    Gemini
                  </button>
                  <button
                    type="button"
                    onClick={() => setProvider('openai')}
                    className={`px-2.5 py-1 text-xs font-semibold rounded-md cursor-pointer ${
                      provider === 'openai' ? 'bg-white text-[#111816] shadow-xs' : 'text-[#4F5E59]'
                    }`}
                  >
                    OpenAI
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => refreshAiStatus(true)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0F6B5E] hover:underline cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  {t('فحص الاتصال', 'Test Link')}
                </button>
              </div>

              {provider === 'gemini' && (
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-[#4F5E59]">{t('وضع السرعة:', 'Speed Mode:')}</span>
                  <div className="flex items-center gap-1 p-0.5 bg-[#F1F3EF] rounded-lg">
                    <button
                      type="button"
                      onClick={() => setSpeedTier('flash')}
                      className={`px-2 py-1 rounded-md font-semibold cursor-pointer ${
                        speedTier === 'flash' ? 'bg-white text-[#0F6B5E] shadow-xs' : 'text-[#4F5E59]'
                      }`}
                    >
                      Flash
                    </button>
                    <button
                      type="button"
                      onClick={() => setSpeedTier('lite')}
                      className={`px-2 py-1 rounded-md font-semibold cursor-pointer ${
                        speedTier === 'lite' ? 'bg-white text-[#0F6B5E] shadow-xs' : 'text-[#4F5E59]'
                      }`}
                    >
                      Flash-Lite
                    </button>
                  </div>
                </div>
              )}
            </div>

            {!isConnected && aiStatus?.errorMessage && (
              <p className="mt-3 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2.5">
                {aiStatus.errorMessage}
              </p>
            )}

            {!authUser && (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="mt-3 w-full py-2 px-3 rounded-lg bg-[#0F6B5E]/10 text-[#0F6B5E] text-xs font-semibold hover:bg-[#0F6B5E]/15"
              >
                {t('سجّل الدخول بحساب مريض لاسترجاع مواعيدك', 'Sign in as patient to query your real bookings')}
              </button>
            )}
          </div>

          {/* Chat History */}
          <div className="p-5 rounded-2xl bg-white border border-[#E2E6E0]">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-bold text-[#111816]">{t('سجل المحادثات', 'Chat History')}</h3>
              <button
                type="button"
                onClick={() => {
                  setMessages([]);
                  setSessionId(`chat-${Date.now()}`);
                }}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F6B5E]"
              >
                <Plus className="w-3.5 h-3.5" />
                {t('جديدة', 'New')}
              </button>
            </div>
            {sessions.length === 0 ? (
              <p className="text-xs text-[#4F5E59]">
                {authUser
                  ? t('لا توجد محادثات محفوظة بعد.', 'No saved conversations yet.')
                  : t('سجل الدخول لحفظ سجل المحادثات.', 'Sign in to store chat sessions.')}
              </p>
            ) : (
              <div className="space-y-2 max-h-56 overflow-y-auto">
                {sessions.map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-[#F7F8F6] border border-[#E2E6E0] text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSessionId(s.id);
                        setMessages(JSON.parse(s.messages_json || '[]'));
                      }}
                      className="text-start truncate font-medium flex-1 hover:text-[#0F6B5E]"
                    >
                      {s.title}
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteSession(s.id)}
                      aria-label={t('حذف المحادثة', 'Delete chat')}
                      className="text-[#4F5E59] hover:text-rose-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>
      )}

      {/* Main Conversation Stream */}
      <div className={`${compact ? 'lg:col-span-12' : 'lg:col-span-8'} min-w-0 flex flex-col bg-white border border-[#E2E6E0] rounded-2xl overflow-hidden ${fullscreen ? 'h-full' : compact ? 'h-[480px]' : 'min-h-[580px]'}`}>
        <div className="px-5 py-3.5 border-b border-[#E2E6E0] flex items-center justify-between gap-4 bg-[#F7F8F6]">
          <div className="text-xs font-medium text-[#4F5E59] flex items-center gap-2">
            <span className="font-semibold text-[#111816]">{t('مساعد وتين الذكي', 'WATEEN Assistant')}</span>
            <span aria-hidden="true">·</span>
            <span>
              {streaming
                ? t(`جاري المعالجة والبث... ${(elapsedMs / 1000).toFixed(1)} ث`, `Streaming... ${(elapsedMs / 1000).toFixed(1)}s`)
                : isConnected
                ? t('بث فوري متصل بقاعدة البيانات', 'Real-time Streaming · DB Tools')
                : t('غير متصل بالشبكة', 'Disconnected')}
            </span>
          </div>
          {!compact && (
            <button
              type="button"
              onClick={() => setFullscreen((f) => !f)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#4F5E59] hover:text-[#111816] cursor-pointer"
            >
              {fullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              <span>{fullscreen ? t('تصغير', 'Exit') : t('ملء الشاشة', 'Fullscreen')}</span>
            </button>
          )}
        </div>

        {/* Clickable Pictorial Quick Prompts */}
        <div className="px-4 py-2.5 border-b border-[#E2E6E0] flex items-center gap-2 overflow-x-auto bg-white">
          {quickPrompts.map((qp, i) => (
            <button
              key={i}
              type="button"
              disabled={streaming}
              onClick={() => sendMessage(t(qp.ar, qp.en))}
              className="px-3 py-1.5 rounded-lg bg-[#F7F8F6] border border-[#E2E6E0] hover:border-[#0F6B5E] text-xs font-medium text-[#111816] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              {t(qp.ar, qp.en)}
            </button>
          ))}
        </div>

        {/* Messages */}
        <div className="flex-1 p-5 space-y-4 overflow-y-auto">
          {messages.length === 0 && (
            <div className="py-10 text-center max-w-md mx-auto">
              <p className="text-sm font-semibold text-[#111816]">
                {t('مرحبًا بك! اسأل وتين بالعمانية أو الفصحى أو الإنجليزية.', 'Welcome! Ask WATEEN in Omani Arabic, MSA, or English.')}
              </p>
              <p className="text-xs text-[#4F5E59] mt-2 leading-relaxed">
                {t(
                  'يرد وتين باختصار وببث مباشر فورًا من قاعدة البيانات. في الطوارئ اتصل فورًا بـ 9999.',
                  'Concise real-time streaming connected to the database. Call 9999 for emergencies.'
                )}
              </p>
            </div>
          )}

          {messages.map((m, idx) => {
            const isLong = m.role === 'assistant' && m.text.length > 280;
            const isExpanded = Boolean(expandedMsgs[idx]);
            const visibleText = isLong && !isExpanded ? `${m.text.slice(0, 280).trimEnd()}...` : m.text;
            const isCurrentStream = streaming && idx === messages.length - 1;

            return (
              <div key={idx} className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}>
                {m.emergency && (
                  <div className="mb-2 w-full p-3.5 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 text-xs flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <p className="font-semibold">{t(m.emergency.ar, m.emergency.en)}</p>
                  </div>
                )}

                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                    m.role === 'user'
                      ? 'bg-[#0F6B5E] text-white'
                      : 'bg-[#F7F8F6] text-[#111816] border border-[#E2E6E0]'
                  }`}
                >
                  {visibleText ||
                    (isCurrentStream
                      ? t(`جاري تجهيز الرد (${(elapsedMs / 1000).toFixed(1)} ث)...`, `Generating response (${(elapsedMs / 1000).toFixed(1)}s)...`)
                      : '')}

                  {isLong && (
                    <button
                      type="button"
                      onClick={() => setExpandedMsgs((prev) => ({ ...prev, [idx]: !isExpanded }))}
                      className="block mt-2 text-xs font-bold text-[#0F6B5E] hover:underline cursor-pointer"
                    >
                      {isExpanded ? t('عرض أقل', 'Show Less') : t('عرض المزيد', 'Show More')}
                    </button>
                  )}
                </div>

                {m.tools && m.tools.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-2 text-[11px] font-mono-tech text-[#4F5E59]">
                    {m.tools.map((tl, ti) => (
                      <span key={ti}>fn:{tl.name}()</span>
                    ))}
                  </div>
                )}

                {m.confirmation && (
                  <div className="mt-2 p-3.5 rounded-xl bg-amber-50 border border-amber-200 max-w-md text-xs text-amber-950">
                    <p className="font-semibold mb-2">{t(m.confirmation.summary_ar, m.confirmation.summary_en)}</p>
                    {m.confirmation.confirmed ? (
                      <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                        <CheckCircle2 className="w-4 h-4" />
                        {t('تم تنفيذ التأكيد', 'Confirmed')}
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => confirmChangeRequest(idx, m.confirmation!.changeRequestId)}
                        className="px-3.5 py-1.5 rounded-lg bg-[#0F6B5E] text-white font-semibold hover:bg-[#0B5349] cursor-pointer"
                      >
                        {t('تأكيد الطلب الآن', 'Confirm Request')}
                      </button>
                    )}
                  </div>
                )}

                {/* Answer Controls: Read aloud + 4 Feedback Options */}
                {m.role === 'assistant' && m.text && !isCurrentStream && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() => speakText(m.text)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[#E2E6E0] bg-white text-[#4F5E59] hover:text-[#0F6B5E] cursor-pointer"
                    >
                      <Volume2 className="w-3 h-3" />
                      <span>{t('استماع', 'Listen')}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => submitChatFeedback(idx, 'helpful')}
                      className={`px-2 py-1 rounded-md border cursor-pointer ${
                        m.feedbackSent === 'helpful'
                          ? 'bg-emerald-50 border-emerald-400 text-emerald-800 font-semibold'
                          : 'border-[#E2E6E0] bg-white text-[#4F5E59] hover:border-[#0F6B5E]'
                      }`}
                    >
                      {t('إجابة مفيدة', 'Helpful')}
                    </button>

                    <button
                      type="button"
                      onClick={() => submitChatFeedback(idx, 'not_helpful')}
                      className={`px-2 py-1 rounded-md border cursor-pointer ${
                        m.feedbackSent === 'not_helpful'
                          ? 'bg-amber-50 border-amber-400 text-amber-900 font-semibold'
                          : 'border-[#E2E6E0] bg-white text-[#4F5E59] hover:border-amber-400'
                      }`}
                    >
                      {t('غير مفيدة', 'Not Helpful')}
                    </button>

                    <button
                      type="button"
                      onClick={() => submitChatFeedback(idx, 'incorrect_report')}
                      className={`px-2 py-1 rounded-md border cursor-pointer ${
                        m.feedbackSent === 'incorrect_report'
                          ? 'bg-rose-50 border-rose-400 text-rose-800 font-semibold'
                          : 'border-[#E2E6E0] bg-white text-[#4F5E59] hover:border-rose-400'
                      }`}
                    >
                      {t('إبلاغ عن معلومة غير صحيحة', 'Report Inaccurate')}
                    </button>

                    <button
                      type="button"
                      disabled={streaming}
                      onClick={() => submitChatFeedback(idx, 'simpler_requested')}
                      className={`px-2 py-1 rounded-md border cursor-pointer disabled:opacity-50 ${
                        m.feedbackSent === 'simpler_requested'
                          ? 'bg-[#0F6B5E]/10 border-[#0F6B5E] text-[#0F6B5E] font-semibold'
                          : 'border-[#E2E6E0] bg-white text-[#0F6B5E] hover:border-[#0F6B5E]'
                      }`}
                    >
                      {t('اشرح لي بأسلوب أبسط', 'Explain Simpler')}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
          <div ref={endRef} />
        </div>

        {errorBanner && (
          <div className="mx-4 mb-2 p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center justify-between gap-3">
            <span>{errorBanner}</span>
            {lastUserPrompt && (
              <button type="button" onClick={() => sendMessage(lastUserPrompt)} className="font-semibold underline shrink-0">
                {t('إعادة المحاولة', 'Retry')}
              </button>
            )}
          </div>
        )}

        {/* Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage();
          }}
          className="p-3.5 border-t border-[#E2E6E0] bg-white flex items-center gap-2"
        >
          <button
            type="button"
            onClick={startVoiceInput}
            aria-label={t('إدخال صوتي', 'Voice input')}
            className={`p-2.5 rounded-xl border transition-colors ${
              listening ? 'bg-amber-50 border-amber-400 text-amber-800' : 'border-[#E2E6E0] text-[#4F5E59] hover:text-[#0F6B5E]'
            }`}
          >
            <Mic className="w-4 h-4" />
          </button>

          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={t('اكتب سؤالك هنا... (مثال: أريد أقدم موعدي)', 'Ask WATEEN... (e.g. Find an earlier eye slot)')}
            className="flex-1 px-3.5 py-2.5 rounded-xl border border-[#E2E6E0] bg-[#F7F8F6] text-sm focus:outline-none focus:border-[#0F6B5E]"
          />

          {streaming ? (
            <button
              type="button"
              onClick={handleStop}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-rose-600 text-white text-xs font-semibold"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              {t('إيقاف', 'Stop')}
            </button>
          ) : (
            <button
              type="submit"
              disabled={!input.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#0F6B5E] text-white text-xs font-semibold hover:bg-[#0B5349] disabled:opacity-40"
            >
              <Send className="w-3.5 h-3.5" />
              {t('إرسال', 'Send')}
            </button>
          )}
        </form>
      </div>
    </div>
  );
}

export function FloatingChatDrawer() {
  const { floatingChatOpen, setFloatingChatOpen, activeView, aiSubTab, t } = useWateen();

  if (!floatingChatOpen) {
    if (activeView === 'ai' && aiSubTab === 'chat') return null;
    return (
      <button
        type="button"
        onClick={() => setFloatingChatOpen(true)}
        aria-label={t('فتح مساعد وتين الذكي', 'Open WATEEN AI Chat')}
        className="fixed bottom-20 end-5 z-40 inline-flex items-center gap-2 px-4 py-3 rounded-2xl bg-[#0F6B5E] text-white text-xs sm:text-sm font-semibold shadow-lg hover:bg-[#0B5349] transition-colors cursor-pointer"
      >
        <MessageSquare className="w-4 h-4" />
        <span>{t('اسأل وتين', 'Ask WATEEN')}</span>
      </button>
    );
  }

  return (
    <div className="fixed bottom-20 end-5 z-50 w-[calc(100vw-2.5rem)] max-w-lg shadow-2xl rounded-2xl overflow-hidden border border-[#E2E6E0] bg-white">
      <div className="px-4 py-2.5 bg-[#0F6B5E] text-white flex items-center justify-between">
        <div className="flex items-center gap-2 text-xs font-semibold">
          <MessageSquare className="w-4 h-4" />
          <span>{t('نافذة المساعدة العائمة — وتين الذكي', 'WATEEN Floating Assistant')}</span>
        </div>
        <button type="button" onClick={() => setFloatingChatOpen(false)} aria-label={t('إغلاق', 'Close')} className="cursor-pointer">
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="p-2 bg-[#F7F8F6]">
        <WateenChatPanel compact />
      </div>
    </div>
  );
}

export function ChatAndVisionView() {
  const { aiSubTab, setAiSubTab, t, authFetch, speakText, openChatWithPrompt } = useWateen();

  // Vision Lab State
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [cameraError, setCameraError] = useState('');
  const [selectedImage, setSelectedImage] = useState<string>('/src/assets/images/device_bp_monitor_1796196153808.jpg');
  const [visionLoading, setVisionLoading] = useState(false);
  const [visionResult, setVisionResult] = useState<any>(null);
  const [imgRatio, setImgRatio] = useState<number>(4 / 3);

  // Knowledge Base State
  const [kbArticles, setKbArticles] = useState<any[]>([]);
  const [kbQuery, setKbQuery] = useState('');

  useEffect(() => {
    fetch(`/api/knowledge?q=${encodeURIComponent(kbQuery)}`)
      .then((r) => r.json())
      .then((d) => setKbArticles(d.articles || []))
      .catch(() => {});
  }, [kbQuery]);

  useEffect(() => {
    return () => {
      cameraStream?.getTracks().forEach((tr) => tr.stop());
    };
  }, [cameraStream]);

  // FIX: the <video> element only mounts after cameraStream is set, so the stream must be
  // attached once it exists (previously srcObject was never set → black preview, blank capture).
  useEffect(() => {
    const v = videoRef.current;
    if (cameraStream && v && v.srcObject !== cameraStream) {
      v.srcObject = cameraStream;
      v.play?.().catch(() => {});
    }
  }, [cameraStream]);

  // Shrinks large photos (phones produce 5–15 MB) to ≤1280px JPEG so uploads stay well under the server limit.
  function downscaleImage(src: string, maxSide = 1280, quality = 0.85): Promise<string> {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const w = img.naturalWidth;
        const h = img.naturalHeight;
        const scale = Math.min(1, maxSide / Math.max(w, h || 1));
        if (scale === 1 && src.length < 1_500_000) {
          resolve(src);
          return;
        }
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(w * scale));
        c.height = Math.max(1, Math.round(h * scale));
        const ctx = c.getContext('2d');
        if (!ctx) {
          resolve(src);
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/jpeg', quality));
      };
      img.onerror = () => resolve(src);
      img.src = src;
    });
  }

  async function startCamera() {
    setCameraError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        t(
          'الكاميرا تحتاج اتصالاً آمنًا (https أو localhost). افتح الموقع عبر http://localhost أو ارفع صورة من جهازك.',
          'Camera needs a secure connection (https or localhost). Open the site via http://localhost or upload a photo instead.'
        )
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      setCameraStream(stream);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
    } catch (err: unknown) {
      setCameraError(
        t(
          'تم رفض إذن الكاميرا أو الكاميرا غير متاحة. يمكنك رفع صورة أداة صحية من جهازك بدلاً من ذلك.',
          'Camera permission denied or unavailable. You can upload a medical tool photo instead.'
        ) + (err instanceof Error ? ` (${err.message})` : '')
      );
    }
  }

  function stopCamera() {
    cameraStream?.getTracks().forEach((tr) => tr.stop());
    setCameraStream(null);
  }

  function capturePhoto() {
    if (!videoRef.current || !canvasRef.current) return;
    const v = videoRef.current;
    const c = canvasRef.current;
    if (!v.videoWidth || !v.videoHeight) {
      setCameraError(t('الكاميرا لم تجهز بعد، انتظر ثانية ثم أعد المحاولة.', 'Camera is not ready yet — wait a second and try again.'));
      return;
    }
    const scale = Math.min(1, 1280 / Math.max(v.videoWidth, v.videoHeight));
    c.width = Math.round(v.videoWidth * scale);
    c.height = Math.round(v.videoHeight * scale);
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(v, 0, 0, c.width, c.height);
    setVisionResult(null);
    setSelectedImage(c.toDataURL('image/jpeg', 0.88));
    stopCamera();
  }

  function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!/^image\/(png|jpe?g|webp)$/i.test(file.type)) {
      setVisionResult({
        error_ar: 'صيغة الصورة غير مدعومة. المسموح فقط PNG / JPEG / WEBP.',
        error: 'Unsupported image format. Only PNG, JPEG, and WEBP are allowed.',
      });
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      if (typeof reader.result === 'string') {
        setVisionResult(null);
        setSelectedImage(await downscaleImage(reader.result));
      }
    };
    reader.onerror = () =>
      setVisionResult({ error_ar: 'تعذر قراءة ملف الصورة من جهازك.', error: 'Could not read the image file.' });
    reader.readAsDataURL(file);
  }

  async function toBase64IfStaticPath(src: string): Promise<string> {
    if (src.startsWith('data:image/')) return src;
    const resp = await fetch(src);
    const blob = await resp.blob();
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(String(reader.result));
      reader.readAsDataURL(blob);
    });
  }

  async function runVisionDetection(mode: 'yolo' | 'gemini_reference') {
    setVisionLoading(true);
    setVisionResult(null);
    try {
      const b64 = await downscaleImage(await toBase64IfStaticPath(selectedImage));
      const resp = await authFetch('/api/vision/detect', {
        method: 'POST',
        body: JSON.stringify({ imageBase64: b64, mode }),
      });
      let data: any = null;
      try {
        data = await resp.json();
      } catch {
        data = null;
      }
      if (!resp.ok && !(data && (data.error || data.error_ar || data.message_ar))) {
        data =
          resp.status === 413
            ? { error_ar: 'حجم الصورة كبير جدًا. جرّب صورة أصغر.', error: 'Image is too large (HTTP 413).' }
            : { error_ar: `تعذر إتمام التحليل البصري (HTTP ${resp.status}).`, error: `Vision request failed (HTTP ${resp.status}).` };
      }
      setVisionResult(data || { error_ar: 'استجابة غير صالحة من الخادم.', error: 'Invalid server response.' });
    } catch {
      setVisionResult({ error_ar: 'تعذر الاتصال بخدمة التحليل البصري.', error: 'Could not reach the vision service.' });
    } finally {
      setVisionLoading(false);
    }
  }

  return (
    <main className="max-w-[1440px] mx-auto px-4 sm:px-8 py-8 pb-24">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#111816]">
            {t('وتين الذكي والرؤية الحاسوبية والتوعية', 'WATEEN Chat, Vision Lab & Health Knowledge')}
          </h1>
          <p className="text-sm text-[#4F5E59] mt-1">
            {t('مساعد حواري مرتبط بقاعدة البيانات · مختبر كشف الأدوات الصحية · قاعدة معرفة وزارة الصحة ومنظمة الصحة العالمية', 'Tool-calling assistant · Medical Tool Vision Lab · Verified MOH & WHO Knowledge Base')}
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#EAECE8] rounded-xl">
          {[
            { id: 'chat', ar: 'وتين الذكي', en: 'WATEEN Chat' },
            { id: 'vision', ar: 'WATEEN Vision Lab', en: 'Vision Lab' },
            { id: 'knowledge', ar: 'قاعدة التوعية RAG', en: 'Health Knowledge' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setAiSubTab(tab.id)}
              className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                aiSubTab === tab.id ? 'bg-white text-[#111816] shadow-xs' : 'text-[#4F5E59] hover:text-[#111816]'
              }`}
            >
              {t(tab.ar, tab.en)}
            </button>
          ))}
        </div>
      </div>

      {aiSubTab === 'chat' && <WateenChatPanel />}

      {aiSubTab === 'vision' && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 bg-white border border-[#E2E6E0] rounded-2xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <h2 className="text-lg font-bold">{t('WATEEN Vision Lab — التعرف على الأدوات الصحية المنزلية', 'WATEEN Vision Lab — Home Medical Tool Detection')}</h2>
              <div className="flex flex-wrap items-center gap-2">
                {!cameraStream ? (
                  <button
                    type="button"
                    onClick={startCamera}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0F6B5E] text-white text-xs font-semibold"
                  >
                    <Camera className="w-4 h-4" />
                    {t('فتح الكاميرا', 'Open Camera')}
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={capturePhoto}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#B5812A] text-white text-xs font-semibold"
                    >
                      {t('التقاط صورة', 'Capture')}
                    </button>
                    <button
                      type="button"
                      onClick={stopCamera}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E2E6E0] text-xs font-semibold"
                    >
                      {t('إيقاف الكاميرا', 'Stop')}
                    </button>
                  </>
                )}

                <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E2E6E0] bg-[#F7F8F6] text-xs font-semibold cursor-pointer hover:border-[#0F6B5E]">
                  <Upload className="w-4 h-4 text-[#0F6B5E]" />
                  <span>{t('رفع صورة', 'Upload Image')}</span>
                  <input type="file" accept="image/png,image/jpeg,image/webp" onChange={handleFileUpload} className="hidden" />
                </label>
              </div>
            </div>

            {cameraError && (
              <div className="mb-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">{cameraError}</div>
            )}

            {/* Preview Stage with Real Bounding Box Overlay */}
            <div className="relative rounded-xl overflow-hidden border border-[#E2E6E0] bg-[#111816] aspect-[4/3] flex items-center justify-center">
              {cameraStream ? (
                <video ref={videoRef} autoPlay playsInline className="w-full h-full object-cover" />
              ) : (
                // Box sized to the picture's own aspect ratio, so detection boxes line up with the image (not the 4:3 frame)
                <div
                  className="relative"
                  style={
                    imgRatio >= 4 / 3
                      ? { width: '100%', aspectRatio: String(imgRatio) }
                      : { height: '100%', aspectRatio: String(imgRatio) }
                  }
                >
                  <img
                    src={selectedImage}
                    alt={t('صورة الأداة الصحية قيد الفحص', 'Medical tool preview')}
                    loading="lazy"
                    decoding="async"
                    onLoad={(e) => {
                      const el = e.currentTarget;
                      if (el.naturalWidth && el.naturalHeight) setImgRatio(el.naturalWidth / el.naturalHeight);
                    }}
                    className="absolute inset-0 w-full h-full object-contain"
                    referrerPolicy="no-referrer"
                  />

                  {visionResult?.detections?.map((det: any, i: number) => (
                    <div
                      key={i}
                      style={{
                        left: `${det.bbox.x * 100}%`,
                        top: `${det.bbox.y * 100}%`,
                        width: `${det.bbox.width * 100}%`,
                        height: `${det.bbox.height * 100}%`,
                      }}
                      className="absolute border-2 border-[#14B8A6] bg-[#14B8A6]/10 pointer-events-none"
                    >
                      <span className="inline-block bg-[#14B8A6] text-[#0B1012] text-[11px] font-mono-tech font-bold px-1.5 py-0.5">
                        {det.class_name}
                        {typeof det.confidence === 'number' ? ` (${(det.confidence * 100).toFixed(1)}%)` : ''}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              <canvas ref={canvasRef} className="hidden" />
            </div>

            {/* Educational Sample Selector */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs">
                <span className="text-[#4F5E59]">{t('صور اختبار تعليمية:', 'Test Samples:')}</span>
                <button
                  type="button"
                  onClick={() => {
                    setVisionResult(null);
                    setSelectedImage('/src/assets/images/device_bp_monitor_1796196153808.jpg');
                  }}
                  className="px-2.5 py-1 rounded-md border border-[#E2E6E0] hover:border-[#0F6B5E]"
                >
                  {t('جهاز الضغط', 'BP Monitor')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setVisionResult(null);
                    setSelectedImage('/src/assets/images/device_pulse_oximeter_1796196153062.jpg');
                  }}
                  className="px-2.5 py-1 rounded-md border border-[#E2E6E0] hover:border-[#0F6B5E]"
                >
                  {t('أكسجين + حرارة', 'Oximeter & Thermometer')}
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={visionLoading}
                  onClick={() => runVisionDetection('yolo')}
                  className="px-4 py-2 rounded-lg bg-[#0F6B5E] text-white text-xs font-semibold hover:bg-[#0B5349] disabled:opacity-50"
                >
                  {visionLoading ? t('جاري الكشف...', 'Detecting...') : t('بدء كشف YOLO', 'Run YOLO Detection')}
                </button>
                <button
                  type="button"
                  disabled={visionLoading}
                  onClick={() => runVisionDetection('gemini_reference')}
                  className="px-4 py-2 rounded-lg border border-[#E2E6E0] bg-[#F7F8F6] text-xs font-semibold hover:border-[#0F6B5E] disabled:opacity-50"
                >
                  {t('فحص تعليمي عبر Gemini (منفصل)', 'Gemini Multimodal Reference')}
                </button>
              </div>
            </div>
          </div>

          {/* Detection Results & Educational Guidance */}
          <div className="lg:col-span-5 space-y-4">
            <div className="bg-white border border-[#E2E6E0] rounded-2xl p-5">
              <h3 className="text-base font-bold mb-2">{t('نتيجة الكشف والتوعية', 'Detection & Guidance Output')}</h3>
              <p className="text-xs text-[#4F5E59] mb-4">
                {t(
                  'ملاحظة سلامة: لا يستنتج وتين تشخيصًا طبيًا من صورة الأداة ولا يفسر القراءات كبديل عن الطبيب.',
                  'Safety note: Tool detection provides educational guidance only and never diagnoses medical conditions.'
                )}
              </p>

              {!visionResult ? (
                <div className="p-4 rounded-xl bg-[#F7F8F6] border border-[#E2E6E0] text-xs text-[#4F5E59]">
                  {t(
                    'اضغط «بدء كشف YOLO» لرسم مربعات حول الأدوات الصحية في الصورة (عبر خادم YOLO إن كان متصلاً، وإلا عبر Gemini Vision مع توضيح ذلك)، أو «فحص تعليمي عبر Gemini» لشرح تعليمي للأداة.',
                    'Click Run YOLO Detection to draw boxes around medical devices (YOLO server if connected, otherwise Gemini Vision — clearly labelled), or use the Gemini reference for an educational explanation.'
                  )}
                </div>
              ) : (
                <div className="space-y-3 text-xs">
                  {(visionResult.error_ar || visionResult.error) && (
                    <div role="alert" className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 leading-relaxed space-y-2">
                      <div className="flex items-start gap-2">
                        <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                        <p className="font-semibold">
                          {t(visionResult.error_ar || visionResult.error, visionResult.error || visionResult.error_ar)}
                        </p>
                      </div>
                      {visionResult.error && visionResult.error_ar && (
                        <p className="font-mono-tech text-[11px] text-rose-700/80 break-all" dir="ltr">
                          {visionResult.error}
                        </p>
                      )}
                      <button
                        type="button"
                        onClick={() => setAiSubTab('knowledge')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-rose-200 font-semibold text-[#0F6B5E] hover:border-[#0F6B5E]"
                      >
                        <BookOpen className="w-3.5 h-3.5" />
                        {t('تصفح دليل الأدوات الصحية التعليمي (محتوى ثابت بدون ذكاء اصطناعي)', 'Browse the educational device guide (static content, no AI)')}
                      </button>
                    </div>
                  )}

                  {visionResult.message_ar && (
                    <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 leading-relaxed">
                      {t(visionResult.message_ar, visionResult.message_en)}
                    </div>
                  )}

                  {visionResult.note_ar && (
                    <div className="p-3 rounded-xl bg-slate-100 border border-slate-200 text-slate-800">
                      {t(visionResult.note_ar, visionResult.note_en)}
                    </div>
                  )}

                  {visionResult.detections?.length > 0 && (
                    <div className="space-y-2">
                      <div className="font-semibold">
                        {t('الكائنات المكتشفة:', 'Detected Objects:')} {visionResult.detections.length}
                      </div>
                      {visionResult.detections.map((d: any, i: number) => (
                        <div key={i} className="p-3 rounded-xl bg-[#F7F8F6] border border-[#E2E6E0]">
                          <div className="flex justify-between font-mono-tech font-bold">
                            <span>{d.class_name}</span>
                            <span>
                              {typeof d.confidence === 'number'
                                ? `${(d.confidence * 100).toFixed(1)}%`
                                : visionResult.isTrainedYoloModel
                                ? ''
                                : 'Gemini'}
                            </span>
                          </div>
                          {d.knowledge && (
                            <p className="mt-2 text-[#4F5E59] leading-relaxed">
                              {t(d.knowledge.guidance_ar, d.knowledge.guidance_en)}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {visionResult.parsed && (
                    <div className="p-4 rounded-xl bg-[#F7F8F6] border border-[#E2E6E0] space-y-2">
                      <div className="font-mono-tech font-bold text-[#0F6B5E]">{visionResult.parsed.class_name}</div>
                      <p className="leading-relaxed">
                        {t(visionResult.parsed.educational_summary_ar, visionResult.parsed.educational_summary_en)}
                      </p>
                      {visionResult.knowledge && (
                        <div className="pt-2 border-t border-[#E2E6E0]">
                          <div className="font-semibold">{t(visionResult.knowledge.title_ar, visionResult.knowledge.title_en)}</div>
                          <p className="text-[#4F5E59] mt-1">{t(visionResult.knowledge.guidance_ar, visionResult.knowledge.guidance_en)}</p>
                        </div>
                      )}
                      <div className="pt-2 flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            speakText(
                              t(
                                visionResult.knowledge?.guidance_ar || visionResult.parsed.educational_summary_ar || '',
                                visionResult.knowledge?.guidance_en || visionResult.parsed.educational_summary_en || ''
                              )
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#E2E6E0] font-semibold"
                        >
                          <Volume2 className="w-3.5 h-3.5 text-[#0F6B5E]" />
                          {t('قراءة صوتية', 'Read Aloud')}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            openChatWithPrompt(
                              t(
                                `أريد معرفة طريقة الاستخدام الصحيحة لجهاز ${visionResult.knowledge?.title_ar || visionResult.parsed.class_name}`,
                                `How do I properly use ${visionResult.parsed.class_name}?`
                              ),
                              true
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F6B5E] text-white font-semibold"
                        >
                          {t('اسأل وتين عن الأداة', 'Ask WATEEN')}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {aiSubTab === 'knowledge' && (
        <section className="space-y-5">
          <div className="bg-white border border-[#E2E6E0] rounded-2xl p-4 flex flex-wrap items-center gap-3">
            <BookOpen className="w-5 h-5 text-[#0F6B5E]" />
            <input
              type="text"
              value={kbQuery}
              onChange={(e) => setKbQuery(e.target.value)}
              placeholder={t('ابحث في قاعدة المعرفة الموثقة (جهاز الضغط، السكري، الأكسجين، المواعيد...)', 'Search verified MOH / WHO knowledge base...')}
              className="flex-1 text-sm bg-transparent focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {kbArticles.map((art) => (
              <article key={art.id} className="p-5 rounded-2xl bg-white border border-[#E2E6E0] flex flex-col justify-between">
                <div>
                  <div className="text-xs text-[#4F5E59] mb-2">
                    {art.source_org} · {art.category}
                  </div>
                  <h3 className="text-base font-bold text-[#111816]">{t(art.title_ar, art.title_en)}</h3>
                  <p className="text-xs text-[#4F5E59] mt-2 leading-relaxed">{t(art.guidance_ar, art.guidance_en)}</p>
                  <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2.5 mt-3">
                    {t(art.safety_note_ar, art.safety_note_en)}
                  </p>
                </div>

                <div className="mt-4 pt-3 border-t border-[#E2E6E0] flex items-center justify-between gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => speakText(t(`${art.title_ar}. ${art.guidance_ar}`, `${art.title_en}. ${art.guidance_en}`))}
                    className="inline-flex items-center gap-1 text-[#0F6B5E] font-semibold"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    {t('استماع', 'Listen')}
                  </button>
                  <a
                    href={art.source_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[#4F5E59] hover:text-[#111816]"
                  >
                    <span>{t('المصدر الرسمي', 'Source')}</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
