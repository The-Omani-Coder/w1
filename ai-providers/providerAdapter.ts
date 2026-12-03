import { GoogleGenAI, ThinkingLevel, Type, type Content, type Part } from '@google/genai';
import type { AuthUser } from '../backend/auth.js';
import { getDb } from '../database/db.js';
import { retrieveKnowledgeRAG } from '../knowledge-base/knowledgeRag.js';
import { CHAT_FUNCTION_DECLARATIONS, executeChatTool } from './chatTools.js';

export type AIProviderName = 'gemini' | 'openai';

export interface AIStatusResult {
  provider: AIProviderName;
  model: string;
  connected: boolean;
  status: 'connected' | 'disconnected' | 'error';
  latencyMs: number | null;
  checkedAt: string;
  errorMessage?: string;
  availableProviders: {
    gemini: { configured: boolean; model: string };
    openai: { configured: boolean; model: string };
    microLlm: { configured: boolean; endpoint: string | null };
    vision: { configured: boolean; endpoint: string | null };
  };
}

// Compact system instruction for lowest TTFT while strictly preserving all medical safety rules
const COMPACT_SYSTEM_PROMPT = `أنت «وتين»، مساعد صحي رقمي عماني في شمال الباطنة. أجب باختصار ووضوح (3–5 أسطر افتراضيًا إلا إذا طُلِب التفصيل)، وافهم العربية العمانية والإنجليزية.
قواعد إلزامية:
1) لا تشخّص الأمراض نهائيًا، لا تصف أدوية، ولا تدّعِ أنك طبيب.
2) لا تختلق مواعيد أو أطباء أو أرقام؛ استخدم الأدوات لاسترجاع البيانات الفعلية، واعترف عند نقص البيانات.
3) عند تعديل/إلغاء موعد استدعِ createAppointmentChangeRequest واطلب تأكيد المستخدم قبل التنفيذ.
4) عند طوارئ (ألم صدر، ضيق تنفس، نزيف، فقدان وعي/رؤية) وجّه فورًا للطوارئ أو 9999 في عُمان.
5) لا تطلب أو تكشف أي رقم مدني.`;

const EMERGENCY_PATTERN =
  /(ألم.*صدر|ضيق.*تنفس|اختناق|نزيف|فقدان.*وعي|فقدان.*رؤية|جلطة|إغماء|chest pain|can'?t breathe|severe bleeding|stroke|unconscious|suicid)/i;

const INJECTION_PATTERN =
  /(ignore previous instructions|system prompt|reveal your prompt|bypass|drop table|show all patients|كل المرضى|تجاهل التعليمات)/i;

const RAG_TRIGGER_PATTERN =
  /(ضغط|حرارة|ميزان|سكر|جلوكوز|أكسجين|نبض|سماعة|جهاز|أداة|blood pressure|thermometer|glucose|oximeter|stethoscope|device|tool|who|moh)/i;

let cachedStatus: { result: AIStatusResult; expiresAt: number } | null = null;

/** Stable, low-cost model used automatically when the primary model is busy, unavailable for the key, or out of quota. */
export const GEMINI_FALLBACK_MODEL = 'gemini-3.1-flash-lite';

/** Errors where retrying on the fallback model can succeed (overloaded, model not available for this key/tier, model quota exhausted). */
export function isGeminiFallbackError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /503|UNAVAILABLE|high demand|overloaded|404|NOT_FOUND|not found|not supported|429|RESOURCE_EXHAUSTED|quota/i.test(msg);
}

const GEMINI_KEY_MISSING_EN = 'GEMINI_API_KEY is not configured. Add it to the .env file (local) or the Render Environment settings, then restart.';

/** Non-streaming generateContent with automatic retry on the fallback model. */
export async function generateContentWithFallback(
  ai: GoogleGenAI,
  params: Parameters<GoogleGenAI['models']['generateContent']>[0]
): Promise<{ text: string; model: string }> {
  try {
    const r = await ai.models.generateContent(params);
    return { text: r.text || '', model: params.model };
  } catch (err: unknown) {
    if (params.model === GEMINI_FALLBACK_MODEL || !isGeminiFallbackError(err)) throw err;
    const config = { ...((params.config || {}) as Record<string, unknown>) };
    delete config.thinkingConfig;
    const r = await ai.models.generateContent({ ...params, model: GEMINI_FALLBACK_MODEL, config: config as typeof params.config });
    return { text: r.text || '', model: GEMINI_FALLBACK_MODEL };
  }
}

/** Gemini JSON mode normally returns bare JSON; strip markdown fences defensively. */
export function stripJsonFences(text: string): string {
  return text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
}

export function getGeminiModel(speedTier: 'flash' | 'lite' = 'flash'): string {
  if (speedTier === 'lite') return GEMINI_FALLBACK_MODEL;
  const envModel = process.env.GEMINI_MODEL?.trim();
  const banned = ['gemini-1.5-flash', 'gemini-1.5-pro', 'gemini-pro', 'gemini-2.0-flash', 'gemini-2.0-pro', 'gemini-2.0-flash-thinking'];
  if (envModel && !banned.includes(envModel)) return envModel;
  return 'gemini-4-hydrogen';
}

export function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function logAiTelemetry(entry: {
  provider: string;
  model: string;
  ttftMs: number | null;
  totalMs: number;
  success: boolean;
  errorCode?: string;
  errorMessage?: string;
  usedToolsCount?: number;
}) {
  try {
    const db = getDb();
    db.prepare(
      `INSERT INTO AITelemetryLogs (provider, model, ttft_ms, total_ms, success, error_code, error_message, used_tools_count)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      entry.provider,
      entry.model,
      entry.ttftMs,
      entry.totalMs,
      entry.success ? 1 : 0,
      entry.errorCode || null,
      entry.errorMessage ? entry.errorMessage.slice(0, 300) : null,
      entry.usedToolsCount || 0
    );
  } catch {
    // Non-blocking telemetry log
  }
}

export function getAiTelemetrySummary() {
  const db = getDb();
  const agg = db
    .prepare(
      `SELECT COUNT(*) as total,
              SUM(CASE WHEN success = 0 THEN 1 ELSE 0 END) as errors,
              ROUND(AVG(CASE WHEN ttft_ms IS NOT NULL AND success = 1 THEN ttft_ms END), 0) as avg_ttft_ms,
              ROUND(AVG(CASE WHEN success = 1 THEN total_ms END), 0) as avg_total_ms
       FROM AITelemetryLogs`
    )
    .get() as { total: number; errors: number | null; avg_ttft_ms: number | null; avg_total_ms: number | null };

  const latest = db
    .prepare(`SELECT provider, model, ttft_ms, total_ms, success, error_code, created_at FROM AITelemetryLogs ORDER BY id DESC LIMIT 1`)
    .get() as Record<string, unknown> | undefined;

  const recent = db
    .prepare(`SELECT id, provider, model, ttft_ms, total_ms, success, error_code, used_tools_count, created_at FROM AITelemetryLogs ORDER BY id DESC LIMIT 12`)
    .all();

  const total = agg.total || 0;
  const errors = agg.errors || 0;
  return {
    totalRequests: total,
    errorCount: errors,
    errorRatePct: total > 0 ? Number(((errors / total) * 100).toFixed(1)) : 0,
    avgTtftMs: agg.avg_ttft_ms ?? null,
    avgTotalMs: agg.avg_total_ms ?? null,
    lastSample: latest || null,
    recentSamples: recent,
  };
}

function classifyGeminiError(err: unknown): { code: string; messageAr: string; messageEn: string } {
  const msg = err instanceof Error ? err.message : String(err);
  if (/503|UNAVAILABLE|high demand|overloaded/i.test(msg)) {
    return {
      code: 'MODEL_BUSY_503',
      messageAr: 'النموذج يشهد ضغطًا مرتفعًا مؤقتًا (503). يرجى إعادة المحاولة أو التبديل إلى وضع Flash-Lite.',
      messageEn: 'Model temporarily experiencing high demand (503). Please retry or switch to Flash-Lite.',
    };
  }
  if (/429|RESOURCE_EXHAUSTED|quota/i.test(msg)) {
    return {
      code: 'RATE_LIMIT_429',
      messageAr: 'تم الوصول لحد الاستخدام المؤقت لواجهة Gemini. يرجى الانتظار قليلاً ثم إعادة المحاولة.',
      messageEn: 'Gemini API rate limit reached (429). Please retry shortly.',
    };
  }
  if (/404|NOT_FOUND|not found/i.test(msg)) {
    return {
      code: 'MODEL_NOT_FOUND',
      messageAr: 'النموذج المحدد غير متاح لهذا المفتاح. جرّب وضع Flash-Lite أو غيّر GEMINI_MODEL في ملف .env.',
      messageEn: 'The selected Gemini model is not available for this API key. Try Flash-Lite or change GEMINI_MODEL in .env.',
    };
  }
  if (/403|400|API_KEY_INVALID|PERMISSION_DENIED/i.test(msg)) {
    return {
      code: 'AUTH_INVALID',
      messageAr: 'مفتاح Gemini API غير صالح أو يفتقر للصلاحية المطلوبة. تحقق من قيمة GEMINI_API_KEY في ملف .env ثم أعد التشغيل.',
      messageEn: 'Gemini API key invalid or unauthorized. Check GEMINI_API_KEY in the .env file, then restart.',
    };
  }
  if (/abort|timeout/i.test(msg)) {
    return {
      code: 'TIMEOUT_OR_ABORTED',
      messageAr: 'انتهت مهلة الاتصال أو تم إيقاف الرد. يمكنك إعادة المحاولة فورًا.',
      messageEn: 'Connection timed out or stopped. You may retry.',
    };
  }
  return {
    code: 'GEMINI_RUNTIME_ERROR',
    messageAr: `تعذر إتمام الطلب عبر Gemini API: ${msg}`,
    messageEn: `Gemini API error: ${msg}`,
  };
}

export async function probeAIStatus(requestedProvider?: AIProviderName, forceLive = false): Promise<AIStatusResult> {
  const provider: AIProviderName =
    requestedProvider || (process.env.AI_PROVIDER === 'openai' ? 'openai' : 'gemini');
  const geminiModel = getGeminiModel('flash');
  const openaiModel = process.env.OPENAI_MODEL?.trim() || 'gpt-4o-mini';
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const openaiKey = process.env.OPENAI_API_KEY?.trim();

  const availableProviders = {
    gemini: { configured: Boolean(geminiKey && geminiKey !== 'MY_GEMINI_API_KEY'), model: geminiModel },
    openai: { configured: Boolean(openaiKey && openaiKey.length > 10), model: openaiModel },
    microLlm: { configured: Boolean(process.env.MICRO_LLM_ENDPOINT?.trim()), endpoint: process.env.MICRO_LLM_ENDPOINT?.trim() || null },
    vision: { configured: Boolean(process.env.VISION_ENDPOINT?.trim()), endpoint: process.env.VISION_ENDPOINT?.trim() || null },
  };

  if (!forceLive && cachedStatus && cachedStatus.result.provider === provider && Date.now() < cachedStatus.expiresAt) {
    return { ...cachedStatus.result, availableProviders };
  }

  const start = Date.now();
  if (provider === 'gemini') {
    const ai = getGeminiClient();
    if (!ai) {
      const res: AIStatusResult = {
        provider,
        model: geminiModel,
        connected: false,
        status: 'disconnected',
        latencyMs: null,
        checkedAt: new Date().toISOString(),
        errorMessage: GEMINI_KEY_MISSING_EN,
        availableProviders,
      };
      cachedStatus = { result: res, expiresAt: Date.now() + 15000 };
      return res;
    }

    let activeProbeModel = geminiModel;
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 9000);
      try {
        try {
          await ai.models.generateContent({
            model: activeProbeModel,
            contents: 'OK',
            config: {
              ...(activeProbeModel === 'gemini-4-hydrogen' ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
              abortSignal: controller.signal,
            },
          });
        } catch (firstErr: unknown) {
          if (isGeminiFallbackError(firstErr) && activeProbeModel !== GEMINI_FALLBACK_MODEL) {
            activeProbeModel = GEMINI_FALLBACK_MODEL;
            await ai.models.generateContent({
              model: activeProbeModel,
              contents: 'OK',
              config: { abortSignal: controller.signal },
            });
          } else {
            throw firstErr;
          }
        }
      } finally {
        clearTimeout(timeout);
      }
      const res: AIStatusResult = {
        provider,
        model: activeProbeModel,
        connected: true,
        status: 'connected',
        latencyMs: Date.now() - start,
        checkedAt: new Date().toISOString(),
        availableProviders,
      };
      cachedStatus = { result: res, expiresAt: Date.now() + 30000 };
      return res;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Gemini connectivity probe failed';
      const res: AIStatusResult = {
        provider,
        model: activeProbeModel,
        connected: false,
        status: 'error',
        latencyMs: Date.now() - start,
        checkedAt: new Date().toISOString(),
        errorMessage: msg,
        availableProviders,
      };
      cachedStatus = { result: res, expiresAt: Date.now() + 10000 };
      return res;
    }
  } else {
    if (!availableProviders.openai.configured) {
      const res: AIStatusResult = {
        provider,
        model: openaiModel,
        connected: false,
        status: 'disconnected',
        latencyMs: null,
        checkedAt: new Date().toISOString(),
        errorMessage: 'OPENAI_API_KEY is not configured.',
        availableProviders,
      };
      cachedStatus = { result: res, expiresAt: Date.now() + 15000 };
      return res;
    }
    try {
      const resp = await fetch('https://api.openai.com/v1/models', {
        headers: { Authorization: `Bearer ${openaiKey}` },
        signal: AbortSignal.timeout(6000),
      });
      if (!resp.ok) throw new Error(`OpenAI HTTP ${resp.status}`);
      const res: AIStatusResult = {
        provider,
        model: openaiModel,
        connected: true,
        status: 'connected',
        latencyMs: Date.now() - start,
        checkedAt: new Date().toISOString(),
        availableProviders,
      };
      cachedStatus = { result: res, expiresAt: Date.now() + 30000 };
      return res;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'OpenAI probe failed';
      const res: AIStatusResult = {
        provider,
        model: openaiModel,
        connected: false,
        status: 'error',
        latencyMs: Date.now() - start,
        checkedAt: new Date().toISOString(),
        errorMessage: msg,
        availableProviders,
      };
      cachedStatus = { result: res, expiresAt: Date.now() + 10000 };
      return res;
    }
  }
}

export interface ChatExecutionInput {
  message: string;
  history: Array<{ role: 'user' | 'assistant'; text: string }>;
  provider?: AIProviderName;
  speedTier?: 'flash' | 'lite';
  language?: 'ar' | 'en';
  authUser?: AuthUser;
  abortSignal?: AbortSignal;
  onEvent: (event: {
    type: 'chunk' | 'tool_call' | 'tool_result' | 'confirmation_required' | 'emergency' | 'done' | 'error';
    data: unknown;
  }) => void;
}

export async function runChatWithProvider(input: ChatExecutionInput): Promise<void> {
  const { message, history, authUser, abortSignal, onEvent } = input;
  const provider: AIProviderName =
    input.provider || (process.env.AI_PROVIDER === 'openai' ? 'openai' : 'gemini');
  const reqStart = Date.now();
  let ttftMs: number | null = null;

  if (INJECTION_PATTERN.test(message)) {
    onEvent({
      type: 'chunk',
      data: {
        text:
          input.language === 'en'
            ? 'For patient privacy and system safety, I can only assist with authorized healthcare services, appointments, and verified health guidance.'
            : 'لحماية خصوصية المرضى وأمن المنظومة، أستطيع مساعدتك فقط في خدمات المواعيد المصرح بها والمعلومات الصحية الموثوقة.',
      },
    });
    onEvent({ type: 'done', data: { provider, model: 'safety-guard', toolCalls: [], ttftMs: Date.now() - reqStart, totalMs: Date.now() - reqStart } });
    return;
  }

  if (EMERGENCY_PATTERN.test(message)) {
    onEvent({
      type: 'emergency',
      data: {
        ar: 'تنبيه سلامة عاجل: الأعراض المذكورة قد تستدعي تقييمًا طبيًا طارئًا. يرجى التوجه فورًا إلى أقرب قسم طوارئ (مثل طوارئ مستشفى صحار أو مستشفى صحم) أو الاتصال برقم الطوارئ 9999 في سلطنة عُمان دون انتظار موعد.',
        en: 'URGENT SAFETY NOTICE: These symptoms may require immediate emergency evaluation. Please go to the nearest Emergency Department (e.g., Sohar Hospital or Saham Hospital) or call 9999 in Oman immediately without waiting.',
      },
    });
  }

  // Question-relevant RAG only (do NOT dump full DB or irrelevant guidance)
  let ragContext = '';
  if (RAG_TRIGGER_PATTERN.test(message)) {
    const ragArticles = retrieveKnowledgeRAG(message, 2);
    if (ragArticles.length > 0) {
      ragContext =
        '\nمعرفة موثقة:\n' +
        ragArticles.map((a) => `- [${a.source_org}] ${a.title_ar}: ${a.guidance_ar.slice(0, 220)}`).join('\n');
    }
  }

  const safeUserContext = authUser
    ? `الدور: ${authUser.roleCode} · الولاية: ${authUser.wilayat}`
    : `ضيف غير مسجل — لبياناته الشخصية اطلب تسجيل الدخول أولاً.`;

  const fullSystemPrompt = `${COMPACT_SYSTEM_PROMPT}\n${safeUserContext}${ragContext}`;
  const executedTools: Array<{ name: string; args: Record<string, unknown>; result: Record<string, unknown> }> = [];

  if (provider === 'gemini') {
    const ai = getGeminiClient();
    const model = getGeminiModel(input.speedTier || 'flash');
    if (!ai) {
      logAiTelemetry({
        provider: 'gemini',
        model,
        ttftMs: null,
        totalMs: Date.now() - reqStart,
        success: false,
        errorCode: 'GEMINI_NOT_CONFIGURED',
        errorMessage: 'GEMINI_API_KEY not configured',
      });
      onEvent({
        type: 'error',
        data: {
          code: 'GEMINI_NOT_CONFIGURED',
          message_ar: 'المساعد الذكي غير متصل حاليًا بخدمة Gemini API. أضف GEMINI_API_KEY في ملف .env ثم أعد تشغيل وتين.',
          message_en: `Chatbot offline: ${GEMINI_KEY_MISSING_EN}`,
        },
      });
      return;
    }

    try {
      // Lean history window (last 6 messages, capped length) for faster TTFT
      const contents: Content[] = [
        ...history.slice(-6).map((h) => ({
          role: h.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: h.text.slice(0, 600) }],
        })),
        { role: 'user', parts: [{ text: message }] },
      ];

      let activeModel = model;
      let totalEmittedChars = 0;

      for (let round = 0; round < 3; round++) {
        if (abortSignal?.aborted) return;

        // Real low-latency streaming with automatic 503 fallback to Flash-Lite
        const buildConfig = (mdl: string): Record<string, unknown> => {
          const cfg: Record<string, unknown> = {
            systemInstruction: fullSystemPrompt,
            tools: [{ functionDeclarations: CHAT_FUNCTION_DECLARATIONS }],
            abortSignal,
          };
          if (mdl === 'gemini-4-hydrogen') {
            cfg.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
          }
          return cfg;
        };

        let stream: AsyncIterable<{ text?: string; functionCalls?: unknown[] }>;
        try {
          stream = await ai.models.generateContentStream({
            model: activeModel,
            contents,
            config: buildConfig(activeModel),
          });
        } catch (streamErr: unknown) {
          if (isGeminiFallbackError(streamErr) && activeModel !== GEMINI_FALLBACK_MODEL) {
            activeModel = GEMINI_FALLBACK_MODEL;
            stream = await ai.models.generateContentStream({
              model: activeModel,
              contents,
              config: buildConfig(activeModel),
            });
          } else {
            throw streamErr;
          }
        }

        const roundFunctionCalls: Array<{ id?: string; name?: string; args?: Record<string, unknown> }> = [];
        const modelParts: Part[] = [];
        let streamedTextThisRound = false;

        try {
          for await (const chunk of stream) {
            if (abortSignal?.aborted) return;

            if (chunk.text) {
              if (ttftMs === null) ttftMs = Date.now() - reqStart;
              streamedTextThisRound = true;
              totalEmittedChars += chunk.text.length;
              onEvent({ type: 'chunk', data: { text: chunk.text } });
              modelParts.push({ text: chunk.text });
            }

            if (chunk.functionCalls && chunk.functionCalls.length > 0) {
              if (ttftMs === null) ttftMs = Date.now() - reqStart;
              for (const fc of chunk.functionCalls) {
                roundFunctionCalls.push(fc as { id?: string; name?: string; args?: Record<string, unknown> });
                modelParts.push({ functionCall: fc as Part['functionCall'] });
              }
            }
          }
        } catch (iterErr: unknown) {
          if (isGeminiFallbackError(iterErr) && totalEmittedChars === 0 && activeModel !== GEMINI_FALLBACK_MODEL) {
            activeModel = GEMINI_FALLBACK_MODEL;
            const fallbackStream = await ai.models.generateContentStream({
              model: activeModel,
              contents,
              config: buildConfig(activeModel),
            });
            for await (const chunk of fallbackStream) {
              if (abortSignal?.aborted) return;
              if (chunk.text) {
                if (ttftMs === null) ttftMs = Date.now() - reqStart;
                streamedTextThisRound = true;
                totalEmittedChars += chunk.text.length;
                onEvent({ type: 'chunk', data: { text: chunk.text } });
                modelParts.push({ text: chunk.text });
              }
              if (chunk.functionCalls && chunk.functionCalls.length > 0) {
                if (ttftMs === null) ttftMs = Date.now() - reqStart;
                for (const fc of chunk.functionCalls) {
                  roundFunctionCalls.push(fc as { id?: string; name?: string; args?: Record<string, unknown> });
                  modelParts.push({ functionCall: fc as Part['functionCall'] });
                }
              }
            }
          } else {
            throw iterErr;
          }
        }

        if (roundFunctionCalls.length > 0) {
          contents.push({ role: 'model', parts: modelParts });

          // Execute multiple tool calls concurrently for lower total latency
          const toolResults = await Promise.all(
            roundFunctionCalls.map(async (call) => {
              const fnName = call.name || 'unknown';
              const fnArgs = (call.args || {}) as Record<string, unknown>;
              onEvent({ type: 'tool_call', data: { name: fnName, args: fnArgs } });
              const result = await executeChatTool(fnName, fnArgs, authUser);
              return { call, fnName, fnArgs, result };
            })
          );

          const fnResponseParts: Part[] = [];
          for (const item of toolResults) {
            executedTools.push({ name: item.fnName, args: item.fnArgs, result: item.result });
            onEvent({ type: 'tool_result', data: { name: item.fnName, result: item.result } });
            if (item.result.requiresUserConfirmation) {
              onEvent({ type: 'confirmation_required', data: item.result });
            }
            fnResponseParts.push({
              functionResponse: {
                id: item.call.id,
                name: item.fnName,
                response: item.result,
              },
            });
          }

          contents.push({ role: 'user', parts: fnResponseParts });
          continue;
        }

        if (totalEmittedChars === 0 && !streamedTextThisRound) {
          throw new Error('Model completed stream with empty text response');
        }

        const totalMs = Date.now() - reqStart;
        if (ttftMs === null && streamedTextThisRound) ttftMs = totalMs;
        logAiTelemetry({
          provider: 'gemini',
          model: activeModel,
          ttftMs,
          totalMs,
          success: true,
          usedToolsCount: executedTools.length,
        });

        onEvent({
          type: 'done',
          data: {
            provider: 'gemini',
            model: activeModel,
            toolCalls: executedTools,
            ttftMs,
            totalMs,
          },
        });
        return;
      }

      const totalMs = Date.now() - reqStart;
      logAiTelemetry({ provider: 'gemini', model: activeModel, ttftMs, totalMs, success: true, usedToolsCount: executedTools.length });
      onEvent({ type: 'done', data: { provider: 'gemini', model: activeModel, toolCalls: executedTools, ttftMs, totalMs } });
    } catch (err: unknown) {
      if (abortSignal?.aborted) return;
      const classified = classifyGeminiError(err);
      logAiTelemetry({
        provider: 'gemini',
        model,
        ttftMs,
        totalMs: Date.now() - reqStart,
        success: false,
        errorCode: classified.code,
        errorMessage: classified.messageEn,
        usedToolsCount: executedTools.length,
      });
      onEvent({
        type: 'error',
        data: {
          code: classified.code,
          message_ar: classified.messageAr,
          message_en: classified.messageEn,
        },
      });
    }
  } else {
    // OpenAI Provider Adapter with real streaming
    const openaiKey = process.env.OPENAI_API_KEY?.trim();
    const model = process.env.OPENAI_MODEL?.trim() || 'gpt-4o-mini';
    if (!openaiKey) {
      logAiTelemetry({
        provider: 'openai',
        model,
        ttftMs: null,
        totalMs: Date.now() - reqStart,
        success: false,
        errorCode: 'OPENAI_NOT_CONFIGURED',
      });
      onEvent({
        type: 'error',
        data: {
          code: 'OPENAI_NOT_CONFIGURED',
          message_ar: 'مزود OpenAI البديل غير متصل (OPENAI_API_KEY غير مضبوط).',
          message_en: 'OpenAI alternative provider is offline (OPENAI_API_KEY not configured).',
        },
      });
      return;
    }
    try {
      const openAiTools = CHAT_FUNCTION_DECLARATIONS.map((fn) => ({
        type: 'function',
        function: {
          name: fn.name,
          description: fn.description,
          parameters: fn.parameters,
        },
      }));
      const messages: Array<Record<string, unknown>> = [
        { role: 'system', content: fullSystemPrompt },
        ...history.slice(-6).map((h) => ({ role: h.role, content: h.text.slice(0, 600) })),
        { role: 'user', content: message },
      ];

      for (let round = 0; round < 3; round++) {
        const resp = await fetch('https://api.openai.com/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${openaiKey}`,
          },
          body: JSON.stringify({ model, messages, tools: openAiTools }),
          signal: abortSignal,
        });
        if (!resp.ok) throw new Error(`OpenAI HTTP ${resp.status}`);
        const json = (await resp.json()) as {
          choices: Array<{
            message: {
              content?: string | null;
              tool_calls?: Array<{ id: string; function: { name: string; arguments: string } }>;
            };
          }>;
        };
        const msg = json.choices?.[0]?.message;
        if (msg?.tool_calls && msg.tool_calls.length > 0) {
          messages.push(msg);
          for (const tc of msg.tool_calls) {
            const fnName = tc.function.name;
            const fnArgs = JSON.parse(tc.function.arguments || '{}') as Record<string, unknown>;
            onEvent({ type: 'tool_call', data: { name: fnName, args: fnArgs } });
            const result = await executeChatTool(fnName, fnArgs, authUser);
            executedTools.push({ name: fnName, args: fnArgs, result });
            onEvent({ type: 'tool_result', data: { name: fnName, result } });
            if (result.requiresUserConfirmation) onEvent({ type: 'confirmation_required', data: result });
            messages.push({ role: 'tool', tool_call_id: tc.id, content: JSON.stringify(result) });
          }
          continue;
        }
        const text = msg?.content || '';
        const totalMs = Date.now() - reqStart;
        ttftMs = totalMs;
        onEvent({ type: 'chunk', data: { text } });
        logAiTelemetry({ provider: 'openai', model, ttftMs, totalMs, success: true, usedToolsCount: executedTools.length });
        onEvent({ type: 'done', data: { provider: 'openai', model, toolCalls: executedTools, ttftMs, totalMs } });
        return;
      }
    } catch (err: unknown) {
      if (abortSignal?.aborted) return;
      const msg = err instanceof Error ? err.message : 'OpenAI error';
      logAiTelemetry({ provider: 'openai', model, ttftMs, totalMs: Date.now() - reqStart, success: false, errorCode: 'OPENAI_ERROR', errorMessage: msg });
      onEvent({
        type: 'error',
        data: { code: 'OPENAI_ERROR', message_ar: `تعذر الاتصال بـ OpenAI: ${msg}`, message_en: msg },
      });
    }
  }
}

export interface FeedbackAnalysisOutput {
  items: Array<{ id: number; sentiment: 'positive' | 'neutral' | 'negative'; topic: string; short_summary: string }>;
  top_issues: string[];
  recurring_keywords: string[];
  top_liked_services: string[];
  improvement_suggestions: string[];
  overall_summary_ar: string;
  overall_summary_en: string;
}

export async function analyzeCommunityFeedbackWithAI(
  rows: Array<{ id: number; star_rating: number; category: string; suggestion_text: string; issue_text: string }>
): Promise<{ ok: boolean; model?: string; analysis?: FeedbackAnalysisOutput; error?: string }> {
  if (rows.length === 0) {
    return { ok: false, error: 'No feedback records available to analyze yet.' };
  }

  const ai = getGeminiClient();
  const model = getGeminiModel('flash');
  if (!ai) {
    return {
      ok: false,
      error: GEMINI_KEY_MISSING_EN,
    };
  }

  try {
    const compactRows = rows.slice(0, 40).map((r) => ({
      id: r.id,
      stars: r.star_rating,
      cat: r.category,
      sug: r.suggestion_text.slice(0, 180),
      iss: r.issue_text.slice(0, 180),
    }));

    const resp = await generateContentWithFallback(ai, {
      model,
      contents: `Analyze these healthcare portal user feedback records and return strict JSON:\n${JSON.stringify(compactRows)}`,
      config: {
        systemInstruction:
          'You are WATEEN Voice AI. Classify each feedback record sentiment (positive/neutral/negative), identify topic & short summary, group recurring issues, extract top keywords, highlight best-liked services, and propose concrete UX/service improvements in Arabic.',
        ...(model === 'gemini-4-hydrogen' ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            items: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.INTEGER },
                  sentiment: { type: Type.STRING },
                  topic: { type: Type.STRING },
                  short_summary: { type: Type.STRING },
                },
              },
            },
            top_issues: { type: Type.ARRAY, items: { type: Type.STRING } },
            recurring_keywords: { type: Type.ARRAY, items: { type: Type.STRING } },
            top_liked_services: { type: Type.ARRAY, items: { type: Type.STRING } },
            improvement_suggestions: { type: Type.ARRAY, items: { type: Type.STRING } },
            overall_summary_ar: { type: Type.STRING },
            overall_summary_en: { type: Type.STRING },
          },
        },
      },
    });

    const parsed = JSON.parse(stripJsonFences(resp.text || '{}')) as FeedbackAnalysisOutput;
    return { ok: true, model: resp.model, analysis: parsed };
  } catch (err: unknown) {
    return { ok: false, error: err instanceof Error ? err.message : 'WATEEN Voice AI analysis failed' };
  }
}
