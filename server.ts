import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { getDb, resetDemoDatabase } from './database/db.js';
import {
  attachOptionalAuth,
  createUserSession,
  hashNewPassword,
  isAllowedDemoRegistrationId,
  logAudit,
  rateLimit,
  requireAuth,
  requireRole,
  revokeSession,
  verifyPassword,
} from './backend/auth.js';
import {
  analyzeCommunityFeedbackWithAI,
  generateContentWithFallback,
  getAiTelemetrySummary,
  getGeminiClient,
  getGeminiModel,
  stripJsonFences,
  probeAIStatus,
  runChatWithProvider,
  type AIProviderName,
} from './ai-providers/providerAdapter.js';
import { predictWithMicroLLM } from './ai-providers/aiRouter.js';
import { runDemandForecast } from './backend/ml/forecastingEngine.js';
import { runNoShowPrediction } from './backend/ml/noshowEngine.js';
import { runWateenBalance } from './optimization/balanceEngine.js';
import {
  acceptRescueOfferAtomic,
  bookOpenSlotAtomic,
  cancelAndTriggerSlotRescue,
} from './backend/slotRescueEngine.js';
import { retrieveKnowledgeRAG } from './knowledge-base/knowledgeRag.js';
import { validateImportedTrainingJson } from './evaluation/validate_results.js';

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

async function startServer() {
  getDb(); // Initialize & seed SQLite on startup
  const db = {
    prepare: (sql: string) => getDb().prepare(sql),
    exec: (sql: string) => getDb().exec(sql),
  };
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '8mb' }));
  app.use(attachOptionalAuth);

  // ── 1. Health & AI Status ───────────────────────────────────────────────
  app.get('/api/health', (_req, res) => {
    try {
      const row = db.prepare('SELECT COUNT(*) as c FROM Hospitals').get() as { c: number };
      res.json({
        status: 'healthy',
        service: 'WATEEN AI',
        database: 'sqlite_connected',
        hospitalsSeeded: row.c,
        timestamp: new Date().toISOString(),
      });
    } catch (err: unknown) {
      res.status(500).json({ status: 'error', error: err instanceof Error ? err.message : 'DB failure' });
    }
  });

  app.get('/api/ai/status', async (req, res) => {
    const provider = req.query.provider === 'openai' ? 'openai' : req.query.provider === 'gemini' ? 'gemini' : undefined;
    const force = req.query.live === 'true';
    const status = await probeAIStatus(provider, force);
    res.json(status);
  });

  app.get('/api/ai/telemetry', async (_req, res) => {
    const status = await probeAIStatus(undefined, false);
    const telemetry = getAiTelemetrySummary();
    res.json({
      model: status.model,
      provider: status.provider,
      connectionStatus: status.status,
      connected: status.connected,
      ...telemetry,
    });
  });

  // ── 2. Authentication & RBAC ────────────────────────────────────────────
  app.post('/api/auth/login', rateLimit(20, 60_000), (req, res) => {
    const civilId = String(req.body?.civilId || '').trim();
    const pin = String(req.body?.pin || '').trim();

    if (!civilId || !pin) {
      res.status(400).json({ error: 'Civil ID and PIN are required', error_ar: 'يرجى إدخال الرقم المدني ورمز الدخول' });
      return;
    }

    const userRow = db
      .prepare(
        `SELECT u.*, r.code as role_code, r.name_ar as role_name_ar, r.name_en as role_name_en,
                p.id as patient_id, d.id as doctor_id
         FROM Users u
         JOIN Roles r ON u.role_id = r.id
         LEFT JOIN Patients p ON p.user_id = u.id
         LEFT JOIN Doctors d ON d.user_id = u.id
         WHERE u.civil_id = ?`
      )
      .get(civilId) as
      | {
          id: number;
          civil_id: string;
          full_name_ar: string;
          full_name_en: string;
          password_hash: string;
          password_salt: string;
          wilayat: string;
          is_demo: number;
          is_active: number;
          role_code: 'patient' | 'doctor' | 'admin' | 'tech_supervisor';
          role_name_ar: string;
          role_name_en: string;
          patient_id: number | null;
          doctor_id: number | null;
        }
      | undefined;

    if (!userRow || !userRow.is_active || !verifyPassword(pin, userRow.password_hash, userRow.password_salt)) {
      logAudit(null, null, 'LOGIN_FAILED', `civil:${civilId.slice(-4)}`, 'denied');
      res.status(401).json({
        error: 'Invalid credentials',
        error_ar: 'بيانات الدخول غير صحيحة',
      });
      return;
    }

    const session = createUserSession(userRow.id, userRow.role_code);
    logAudit(userRow.id, userRow.role_code, 'LOGIN_SUCCESS', 'auth', 'success', { isDemo: userRow.is_demo === 1 });

    res.json({
      token: session.token,
      expiresAt: session.expiresAt,
      user: {
        id: userRow.id,
        civilId: userRow.civil_id,
        fullNameAr: userRow.full_name_ar,
        fullNameEn: userRow.full_name_en,
        roleCode: userRow.role_code,
        roleNameAr: userRow.role_name_ar,
        roleNameEn: userRow.role_name_en,
        wilayat: userRow.wilayat,
        isDemo: userRow.is_demo === 1,
        patientId: userRow.patient_id,
        doctorId: userRow.doctor_id,
      },
    });
  });

  app.post('/api/auth/register', rateLimit(10, 60_000), (req, res) => {
    const civilId = String(req.body?.civilId || '').trim();
    const pin = String(req.body?.pin || '').trim();
    const fullNameAr = String(req.body?.fullNameAr || '').trim();
    const fullNameEn = String(req.body?.fullNameEn || fullNameAr).trim();
    const wilayat = String(req.body?.wilayat || 'Sohar').trim();

    // Reject real Omani Civil IDs in Demo Mode
    if (!isAllowedDemoRegistrationId(civilId)) {
      logAudit(null, null, 'BLOCKED_REAL_CIVIL_ID_REGISTRATION', 'auth', 'denied');
      res.status(400).json({
        error: 'Real Civil IDs are blocked in Demo Mode. Use synthetic format SIM-XXXX.',
        error_ar: 'يُمنع استخدام الأرقام المدنية الحقيقية في وضع المحاكاة. استخدم معرفًا تجريبيًا بصيغة SIM-1234 أو استعمل أزرار الدخول السريع.',
      });
      return;
    }
    if (pin.length < 4 || pin === civilId) {
      res.status(400).json({
        error: 'PIN must be at least 4 characters and cannot equal the ID',
        error_ar: 'يجب أن يكون رمز الدخول 4 خانات على الأقل وألا يطابق معرف الحساب',
      });
      return;
    }
    if (fullNameAr.length < 2) {
      res.status(400).json({ error: 'Name is required', error_ar: 'يرجى إدخال الاسم' });
      return;
    }

    const exists = db.prepare('SELECT id FROM Users WHERE civil_id = ?').get(civilId);
    if (exists) {
      res.status(409).json({ error: 'Account ID already exists', error_ar: 'معرف الحساب مسجل مسبقًا' });
      return;
    }

    // ALWAYS force 'patient' role server-side — never trust client role input!
    const patientRole = db.prepare(`SELECT id FROM Roles WHERE code = 'patient'`).get() as { id: number };
    const { hash, salt } = hashNewPassword(pin);

    db.exec('BEGIN IMMEDIATE');
    try {
      const uRes = db
        .prepare(
          `INSERT INTO Users (civil_id, full_name_ar, full_name_en, role_id, password_hash, password_salt, wilayat, is_demo)
           VALUES (?, ?, ?, ?, ?, ?, ?, 1)`
        )
        .run(civilId.toUpperCase(), fullNameAr, fullNameEn, patientRole.id, hash, salt, wilayat);
      const userId = Number(uRes.lastInsertRowid);
      const pRes = db
        .prepare(
          `INSERT INTO Patients (user_id, mrn_synthetic, age, gender, preferred_wilayat, chronic_summary_synthetic)
           VALUES (?, ?, 32, 'M', ?, 'حساب محاكاة جديد')`
        )
        .run(userId, `SIM-REG-${userId}`, wilayat);
      db.exec('COMMIT');

      const session = createUserSession(userId, 'patient');
      logAudit(userId, 'patient', 'REGISTER_SYNTHETIC_PATIENT', 'auth', 'success');
      res.status(201).json({
        token: session.token,
        user: {
          id: userId,
          civilId: civilId.toUpperCase(),
          fullNameAr,
          fullNameEn,
          roleCode: 'patient',
          wilayat,
          isDemo: true,
          patientId: Number(pRes.lastInsertRowid),
        },
      });
    } catch (err: unknown) {
      db.exec('ROLLBACK');
      res.status(500).json({ error: err instanceof Error ? err.message : 'Registration error' });
    }
  });

  app.post('/api/auth/logout', (req, res) => {
    if (req.sessionId) revokeSession(req.sessionId);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, (req, res) => {
    res.json({ user: req.authUser });
  });

  // ── 3. WATEEN Chat (Gemini + OpenAI Adapter + Tool Calling + SSE) ───────
  app.post('/api/chat', rateLimit(30, 60_000), async (req, res) => {
    const message = String(req.body?.message || '').trim();
    const history = Array.isArray(req.body?.history) ? req.body.history : [];
    const sessionId = String(req.body?.sessionId || `chat-${Date.now()}`);
    const provider: AIProviderName = req.body?.provider === 'openai' ? 'openai' : 'gemini';
    const speedTier: 'flash' | 'lite' = req.body?.speedTier === 'lite' ? 'lite' : 'flash';
    const language = req.body?.language === 'en' ? 'en' : 'ar';

    if (!message) {
      res.status(400).json({ error: 'Message is required' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const abortController = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    });

    let collectedAssistantText = '';
    const collectedTools: unknown[] = [];

    await runChatWithProvider({
      message,
      history,
      provider,
      speedTier,
      language,
      authUser: req.authUser,
      abortSignal: abortController.signal,
      onEvent: (ev) => {
        if (ev.type === 'chunk') {
          const chunkObj = ev.data as { text?: string };
          collectedAssistantText += chunkObj.text || '';
        }
        if (ev.type === 'tool_result') {
          collectedTools.push(ev.data);
        }
        res.write(`event: ${ev.type}\ndata: ${JSON.stringify(ev.data)}\n\n`);
      },
    });

    if (collectedAssistantText && req.authUser) {
      const existing = db.prepare('SELECT messages_json FROM ChatSessions WHERE id = ?').get(sessionId) as
        | { messages_json: string }
        | undefined;
      const msgs = existing ? JSON.parse(existing.messages_json) : [];
      msgs.push({ role: 'user', text: message, at: new Date().toISOString() });
      msgs.push({ role: 'assistant', text: collectedAssistantText, tools: collectedTools, at: new Date().toISOString() });
      if (existing) {
        db.prepare(`UPDATE ChatSessions SET messages_json = ?, provider = ?, updated_at = datetime('now') WHERE id = ?`).run(
          JSON.stringify(msgs),
          provider,
          sessionId
        );
      } else {
        db.prepare(`INSERT INTO ChatSessions (id, user_id, title, provider, messages_json) VALUES (?, ?, ?, ?, ?)`).run(
          sessionId,
          req.authUser.id,
          message.slice(0, 60),
          provider,
          JSON.stringify(msgs)
        );
      }
    }
    res.end();
  });

  app.get('/api/chat/sessions', requireAuth, (req, res) => {
    const rows = db
      .prepare('SELECT id, title, provider, messages_json, updated_at FROM ChatSessions WHERE user_id = ? ORDER BY updated_at DESC LIMIT 20')
      .all(req.authUser!.id);
    res.json({ sessions: rows });
  });

  app.delete('/api/chat/sessions/:id', requireAuth, (req, res) => {
    db.prepare('DELETE FROM ChatSessions WHERE id = ? AND user_id = ?').run(req.params.id, req.authUser!.id);
    res.json({ ok: true });
  });

  app.post('/api/chat/feedback', rateLimit(40, 60_000), (req, res) => {
    const sessionId = String(req.body?.sessionId || 'anon').slice(0, 100);
    const messageIndex = Math.max(0, Number(req.body?.messageIndex ?? 0));
    const rating = String(req.body?.rating || '');
    if (!['helpful', 'not_helpful', 'incorrect_report', 'simpler_requested'].includes(rating)) {
      res.status(400).json({ error: 'Invalid chat feedback rating' });
      return;
    }
    const promptSnippet = String(req.body?.promptSnippet || '').slice(0, 200);
    const responseSnippet = String(req.body?.responseSnippet || '').slice(0, 250);
    const details = String(req.body?.details || '').slice(0, 400);

    const ins = db
      .prepare(
        `INSERT INTO ChatFeedback (session_id, user_id, message_index, prompt_snippet, response_snippet, rating, details)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(sessionId, req.authUser?.id ?? null, messageIndex, promptSnippet, responseSnippet, rating, details);

    res.status(201).json({
      ok: true,
      id: Number(ins.lastInsertRowid),
      messageAr: 'شكرًا لتقييمك. يتم حفظ ملاحظات المحادثة لتحسين وضوح الشرح.',
      messageEn: 'Thank you for rating this response.',
    });
  });

  app.get('/api/admin/chat-feedback', requireAuth, requireRole(['admin', 'tech_supervisor']), (_req, res) => {
    const counts = db
      .prepare(
        `SELECT rating, COUNT(*) as c FROM ChatFeedback GROUP BY rating`
      )
      .all() as Array<{ rating: string; c: number }>;
    const recent = db
      .prepare(`SELECT id, rating, prompt_snippet, response_snippet, details, created_at FROM ChatFeedback ORDER BY id DESC LIMIT 20`)
      .all();

    const map: Record<string, number> = { helpful: 0, not_helpful: 0, incorrect_report: 0, simpler_requested: 0 };
    for (const row of counts) map[row.rating] = row.c;
    const total = Object.values(map).reduce((a, b) => a + b, 0);
    const helpfulOrNegative = map.helpful + map.not_helpful + map.incorrect_report;
    const satisfactionPct = helpfulOrNegative > 0 ? Number(((map.helpful / helpfulOrNegative) * 100).toFixed(1)) : null;

    res.json({
      total,
      counts: map,
      satisfactionPct,
      recent,
      scientificDisclaimerAr: 'تنبيه علمي: نسبة رضا المستخدمين تعبر عن جودة التجربة الحوارية وليست مقياس دقة علميًا (Accuracy) للنموذج.',
      scientificDisclaimerEn: 'Scientific note: User chat satisfaction reflects UX helpfulness, NOT a formal scientific model accuracy metric.',
    });
  });

  // ── 4. WATEEN Micro LLM Inference Endpoint ──────────────────────────────
  app.post('/api/micro-llm/predict', rateLimit(30, 60_000), async (req, res) => {
    const text = String(req.body?.text || '').trim();
    if (!text) {
      res.status(400).json({ error: 'Input text is required' });
      return;
    }
    const result = await predictWithMicroLLM(text);
    res.json(result);
  });

  // ── 5. WATEEN Vision Object Detection & Knowledge Base ──────────────────
  app.post('/api/vision/detect', rateLimit(20, 60_000), async (req, res) => {
    const imageBase64 = String(req.body?.imageBase64 || '');
    const mode = req.body?.mode === 'gemini_reference' ? 'gemini_reference' : 'yolo';

    if (!imageBase64 || imageBase64.length < 100) {
      res.status(400).json({ error: 'Valid image data is required', error_ar: 'يرجى التقاط صورة أو رفع ملف صورة صالح' });
      return;
    }
    const mimeMatch = imageBase64.match(/^data:(image\/(png|jpeg|jpg|webp));base64,/i);
    if (!mimeMatch) {
      res.status(400).json({
        error: 'Unsupported image format. Only PNG, JPEG, and WEBP are allowed.',
        error_ar: 'صيغة الصورة غير مدعومة. المسموح فقط PNG / JPEG / WEBP.',
      });
      return;
    }

    const visionEndpoint = process.env.VISION_ENDPOINT?.trim();

    if (mode === 'yolo') {
      if (!visionEndpoint) {
        // No trained YOLO server connected → run real object detection through Gemini Vision instead
        // (clearly labelled as Gemini, never presented as the team's YOLO model).
        const aiDet = getGeminiClient();
        if (!aiDet) {
          db.prepare(
            `INSERT INTO VisionDetections (user_id, detected_class, confidence, backend_used, bbox_json, status)
             VALUES (?, 'none_awaiting_weights', NULL, 'yolo_endpoint_unconfigured', '[]', 'awaiting_yolo_weights')`
          ).run(req.authUser?.id ?? null);
          res.json({
            connected: false,
            backend: 'wateen_yolo_object_detection',
            isTrainedYoloModel: false,
            status: 'awaiting_yolo_weights',
            detections: [],
            error_ar:
              'كشف الأدوات يحتاج مفتاح Gemini: خادم YOLO غير متصل، ولم يُضبط GEMINI_API_KEY في ملف .env. أضف المفتاح ثم أعد تشغيل وتين. لا يتم توليد نتائج وهمية.',
            error: 'Detection needs GEMINI_API_KEY in .env (no YOLO server connected). No fake results are generated.',
          });
          return;
        }
        try {
          const b64Det = imageBase64.split(',')[1];
          const detRes = await generateContentWithFallback(aiDet, {
            model: getGeminiModel('flash'),
            contents: {
              parts: [
                { inlineData: { mimeType: mimeMatch[1], data: b64Det } },
                {
                  text:
                    'Detect every home medical device visible in this image. Allowed class_name values: blood_pressure_monitor, digital_thermometer, glucose_meter, pulse_oximeter, stethoscope. Ignore all other objects. ' +
                    'Return ONLY JSON: {"detections":[{"class_name": string, "box_2d": [ymin, xmin, ymax, xmax]}]} where box_2d values are integers normalized to 0-1000. Return {"detections":[]} if none. Do NOT read, interpret or diagnose any medical values.',
                },
              ],
            },
            config: { responseMimeType: 'application/json' },
          });
          const raw = JSON.parse(stripJsonFences(detRes.text || '{}')) as {
            detections?: Array<{ class_name?: string; box_2d?: number[] }>;
          };
          const allowed = ['blood_pressure_monitor', 'digital_thermometer', 'glucose_meter', 'pulse_oximeter', 'stethoscope'];
          const clamp = (v: number) => Math.min(1, Math.max(0, v / 1000));
          const detections = (Array.isArray(raw.detections) ? raw.detections : [])
            .filter((d) => d && allowed.includes(String(d.class_name)) && Array.isArray(d.box_2d) && d.box_2d.length === 4)
            .slice(0, 10)
            .map((d) => {
              const [y1, x1, y2, x2] = d.box_2d!.map(Number);
              const x = clamp(Math.min(x1, x2));
              const y = clamp(Math.min(y1, y2));
              return {
                class_name: String(d.class_name),
                confidence: null,
                bbox: {
                  x: Number(x.toFixed(4)),
                  y: Number(y.toFixed(4)),
                  width: Number((clamp(Math.max(x1, x2)) - x).toFixed(4)),
                  height: Number((clamp(Math.max(y1, y2)) - y).toFixed(4)),
                },
                knowledge: retrieveKnowledgeRAG(String(d.class_name).replace(/_/g, ' '), 1)[0] || null,
              };
            });

          db.prepare(
            `INSERT INTO VisionDetections (user_id, detected_class, confidence, backend_used, bbox_json, status)
             VALUES (?, ?, NULL, 'gemini_detection_fallback', ?, ?)`
          ).run(
            req.authUser?.id ?? null,
            detections[0]?.class_name || 'none',
            JSON.stringify(detections),
            detections.length > 0 ? 'detected' : 'low_confidence'
          );

          res.json({
            connected: true,
            backend: 'gemini_object_detection_fallback',
            model: detRes.model,
            isTrainedYoloModel: false,
            status: detections.length > 0 ? 'detected' : 'no_confident_detection',
            detections,
            note_ar: `تنبيه شفافية: خادم YOLO المدرب غير متصل، لذلك تم كشف الأدوات تلقائيًا عبر Gemini Vision (${detRes.model}). النتيجة تعليمية وليست من نموذج YOLO الخاص بالفريق.`,
            note_en: `Transparency notice: the trained YOLO server is not connected, so detection ran automatically via Gemini Vision (${detRes.model}). Educational output, NOT the team's YOLO model.`,
            ...(detections.length === 0
              ? {
                  message_ar: 'لم يتم التعرف على أداة صحية منزلية من الأدوات الخمس في هذه الصورة. جرّب صورة أوضح للأداة.',
                  message_en: 'No supported home medical device was found in this image. Try a clearer photo of the device.',
                }
              : {}),
          });
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : 'Gemini detection failed';
          const isKey = /API_KEY_INVALID|PERMISSION_DENIED|API key not valid/i.test(msg);
          const isBusy = /429|RESOURCE_EXHAUSTED|quota|503|UNAVAILABLE|overloaded/i.test(msg);
          res.status(isBusy ? 503 : 500).json({
            connected: false,
            backend: 'gemini_object_detection_fallback',
            error: msg.slice(0, 400),
            error_ar: isKey
              ? 'مفتاح GEMINI_API_KEY غير صالح. تحقق منه في ملف .env ثم أعد التشغيل.'
              : isBusy
              ? 'خدمة Gemini مشغولة أو تجاوزت حد الاستخدام مؤقتًا. أعد المحاولة بعد قليل.'
              : 'تعذر كشف الأدوات في الصورة. أعد المحاولة أو جرّب صورة أخرى.',
          });
        }
        return;
      }

      try {
        const resp = await fetch(`${visionEndpoint.replace(/\/$/, '')}/detect`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ image_base64: imageBase64, conf: 0.35 }),
          signal: AbortSignal.timeout(15000),
        });
        if (!resp.ok) throw new Error(`Vision server HTTP ${resp.status}`);
        const data = (await resp.json()) as {
          detections: Array<{ class_name: string; confidence: number; bbox: { x: number; y: number; width: number; height: number } }>;
          model?: string;
        };

        const enriched = data.detections.map((d) => ({
          ...d,
          knowledge: retrieveKnowledgeRAG(d.class_name.replace(/_/g, ' '), 1)[0] || null,
        }));

        db.prepare(
          `INSERT INTO VisionDetections (user_id, detected_class, confidence, backend_used, bbox_json, status)
           VALUES (?, ?, ?, 'yolo_live', ?, ?)`
        ).run(
          req.authUser?.id ?? null,
          enriched[0]?.class_name || 'none',
          enriched[0]?.confidence ?? null,
          JSON.stringify(enriched),
          enriched.length > 0 ? 'detected' : 'low_confidence'
        );

        res.json({
          connected: true,
          backend: data.model || 'WATEEN-YOLO11n',
          isTrainedYoloModel: true,
          status: enriched.length > 0 ? 'detected' : 'no_confident_detection',
          detections: enriched,
        });
        return;
      } catch (err: unknown) {
        res.status(502).json({
          connected: false,
          error: err instanceof Error ? err.message : 'Vision server unreachable',
          error_ar: 'تعذر الاتصال بخادم استدلال YOLO.',
        });
        return;
      }
    }

    // Explicit separate Gemini Multimodal Educational Reference mode (never labeled as trained YOLO!)
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        connected: false,
        backend: 'gemini_multimodal_reference',
        error_ar: 'خدمة Gemini غير مفعّلة لفحص الصور: أضف GEMINI_API_KEY في ملف .env ثم أعد تشغيل وتين. يمكنك الآن تصفح دليل الأدوات التعليمي.',
        error: 'GEMINI_API_KEY not configured (add it to .env, then restart).',
      });
      return;
    }
    try {
      const b64Payload = imageBase64.split(',')[1];
      const geminiRes = await generateContentWithFallback(ai, {
        model: getGeminiModel('flash'),
        contents: {
          parts: [
            { inlineData: { mimeType: mimeMatch[1], data: b64Payload } },
            {
              text: 'Identify if this image shows a home medical tool among: blood_pressure_monitor, digital_thermometer, glucose_meter, pulse_oximeter, stethoscope, or other. Respond ONLY in JSON: {"detected": boolean, "class_name": string, "confidence_note": string, "educational_summary_ar": string, "educational_summary_en": string}. Do NOT diagnose or interpret medical readings.',
            },
          ],
        },
        config: { responseMimeType: 'application/json' },
      });
      const parsed = JSON.parse(stripJsonFences(geminiRes.text || '{}')) as {
        detected?: boolean;
        class_name?: string;
        confidence_note?: string;
        educational_summary_ar?: string;
        educational_summary_en?: string;
      };
      const kb = parsed.class_name ? retrieveKnowledgeRAG(parsed.class_name.replace(/_/g, ' '), 1)[0] || null : null;
      res.json({
        connected: true,
        backend: 'gemini_multimodal_educational_reference',
        model: geminiRes.model,
        isTrainedYoloModel: false,
        note_ar: 'تنبيه شفافية: هذه النتيجة عبر Gemini Multimodal للتوعية التعليمية وليست نتيجة نموذج YOLO المدرب من الفريق.',
        note_en: 'Transparency notice: Output from Gemini Multimodal Educational Inspection, NOT WATEEN’s trained YOLO weights.',
        parsed,
        knowledge: kb,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Gemini vision failed';
      const isKey = /API_KEY_INVALID|PERMISSION_DENIED|API key not valid/i.test(msg);
      const isBusy = /429|RESOURCE_EXHAUSTED|quota|503|UNAVAILABLE|overloaded/i.test(msg);
      res.status(isBusy ? 503 : 500).json({
        connected: false,
        backend: 'gemini_multimodal_reference',
        error: msg.slice(0, 400),
        error_ar: isKey
          ? 'مفتاح GEMINI_API_KEY غير صالح. تحقق منه في ملف .env ثم أعد التشغيل.'
          : isBusy
          ? 'خدمة Gemini مشغولة أو تجاوزت حد الاستخدام مؤقتًا. أعد المحاولة بعد قليل.'
          : 'تعذر تحليل الصورة عبر Gemini. أعد المحاولة أو جرّب صورة أخرى.',
      });
    }
  });

  // Public non-PII short TTL cache (never caches any personal or patient health data)
  const publicCache = new Map<string, { data: unknown; expiresAt: number }>();

  app.get('/api/knowledge', (req, res) => {
    const q = String(req.query.q || '');
    const cacheKey = `kb:${q}`;
    const hit = publicCache.get(cacheKey);
    if (hit && Date.now() < hit.expiresAt) {
      res.json(hit.data);
      return;
    }
    const articles = q ? retrieveKnowledgeRAG(q, 10) : (db.prepare('SELECT * FROM KnowledgeSources').all() as unknown[]);
    const payload = { articles };
    publicCache.set(cacheKey, { data: payload, expiresAt: Date.now() + 60_000 });
    res.json(payload);
  });

  // ── 6. Hospitals, Doctors, Slots & Patient/Family Workflows ─────────────
  app.get('/api/hospitals', (_req, res) => {
    const hit = publicCache.get('hospitals');
    if (hit && Date.now() < hit.expiresAt) {
      res.json(hit.data);
      return;
    }
    const rows = db.prepare('SELECT * FROM Hospitals ORDER BY id ASC').all() as Array<Record<string, unknown>>;
    const payload = {
      hospitals: rows.map((h) => ({ ...h, specialties: JSON.parse(String(h.specialties_json)) })),
    };
    publicCache.set('hospitals', { data: payload, expiresAt: Date.now() + 60_000 });
    res.json(payload);
  });

  app.get('/api/doctors', (req, res) => {
    const spec = req.query.specialty ? String(req.query.specialty) : null;
    const hosp = req.query.hospital ? String(req.query.hospital) : null;
    const cacheKey = `docs:${spec || ''}:${hosp || ''}`;
    const hit = publicCache.get(cacheKey);
    if (hit && Date.now() < hit.expiresAt) {
      res.json(hit.data);
      return;
    }
    const rows = db
      .prepare(
        `SELECT d.*, h.code as hospital_code, h.name_ar as hospital_ar, h.name_en as hospital_en, h.wilayat_ar,
                s.code as specialty_code, s.name_ar as specialty_ar, s.name_en as specialty_en
         FROM Doctors d
         JOIN Hospitals h ON d.hospital_id = h.id
         JOIN Specialties s ON d.specialty_id = s.id
         WHERE (? IS NULL OR s.code = ?) AND (? IS NULL OR h.code = ?)`
      )
      .all(spec, spec, hosp, hosp);
    const payload = { doctors: rows };
    publicCache.set(cacheKey, { data: payload, expiresAt: Date.now() + 60_000 });
    res.json(payload);
  });

  app.get('/api/slots', (req, res) => {
    const spec = req.query.specialty ? String(req.query.specialty) : null;
    const hosp = req.query.hospital ? String(req.query.hospital) : null;
    const dateMode = String(req.query.dateMode || 'all');
    const exactDate = req.query.date ? String(req.query.date) : null;

    const now = new Date();
    const fmt = (offset: number) => {
      const d = new Date(now);
      d.setUTCDate(d.getUTCDate() + offset);
      return d.toISOString().slice(0, 10);
    };

    let minDate: string | null = null;
    let maxDate: string | null = null;
    if (dateMode === 'today') {
      minDate = fmt(0);
      maxDate = fmt(0);
    } else if (dateMode === 'tomorrow') {
      minDate = fmt(1);
      maxDate = fmt(1);
    } else if (dateMode === 'day_after') {
      minDate = fmt(2);
      maxDate = fmt(2);
    } else if (dateMode === 'week') {
      minDate = fmt(0);
      maxDate = fmt(7);
    } else if (exactDate) {
      minDate = exactDate;
      maxDate = exactDate;
    }

    const rows = db
      .prepare(
        `SELECT sl.*, h.code as hospital_code, h.name_ar as hospital_ar, h.name_en as hospital_en, h.wilayat_ar,
                s.code as specialty_code, s.name_ar as specialty_ar, s.name_en as specialty_en,
                d.name_ar as doctor_ar, d.name_en as doctor_en
         FROM AvailableSlots sl
         JOIN Hospitals h ON sl.hospital_id = h.id
         JOIN Specialties s ON sl.specialty_id = s.id
         JOIN Doctors d ON sl.doctor_id = d.id
         WHERE sl.status = 'open'
           AND (? IS NULL OR s.code = ?)
           AND (? IS NULL OR h.code = ?)
           AND (? IS NULL OR sl.slot_date >= ?)
           AND (? IS NULL OR sl.slot_date <= ?)
         ORDER BY sl.slot_date ASC, sl.slot_time ASC`
      )
      .all(spec, spec, hosp, hosp, minDate, minDate, maxDate, maxDate);

    res.json({ slots: rows });
  });

  app.get('/api/patient/dashboard', requireAuth, (req, res) => {
    const user = req.authUser!;
    if (!user.patientId) {
      // Allow admin/doctor/supervisor to preview sample or return role info cleanly
      res.json({ hasPatientProfile: false, roleCode: user.roleCode });
      return;
    }
    const pid = user.patientId;
    const appointments = db
      .prepare(
        `SELECT a.*, h.code as hospital_code, h.name_ar as hospital_ar, h.name_en as hospital_en,
                s.code as specialty_code, s.name_ar as specialty_ar, s.name_en as specialty_en,
                d.name_ar as doctor_ar, d.name_en as doctor_en
         FROM Appointments a
         JOIN Hospitals h ON a.hospital_id = h.id
         JOIN Specialties s ON a.specialty_id = s.id
         JOIN Doctors d ON a.doctor_id = d.id
         WHERE a.patient_id = ? AND a.status IN ('scheduled', 'confirmed')
         ORDER BY a.appointment_date ASC`
      )
      .all(pid);

    const offers = db
      .prepare(
        `SELECT ao.*, sl.slot_date, sl.slot_time, h.name_ar as hospital_ar, h.name_en as hospital_en,
                s.name_ar as specialty_ar, s.name_en as specialty_en, d.name_ar as doctor_ar
         FROM AppointmentOffers ao
         JOIN AvailableSlots sl ON ao.slot_id = sl.id
         JOIN Hospitals h ON sl.hospital_id = h.id
         JOIN Specialties s ON sl.specialty_id = s.id
         JOIN Doctors d ON sl.doctor_id = d.id
         WHERE ao.patient_id = ? AND ao.status = 'pending'
         ORDER BY ao.created_at DESC`
      )
      .all(pid);

    const changeRequests = db
      .prepare(`SELECT * FROM AppointmentChangeRequests WHERE patient_id = ? ORDER BY created_at DESC LIMIT 10`)
      .all(pid);
    const recoveryPlans = db
      .prepare(
        `SELECT rp.*, d.name_ar as doctor_ar, d.name_en as doctor_en
         FROM RecoveryPlans rp JOIN Doctors d ON rp.doctor_id = d.id
         WHERE rp.patient_id = ?`
      )
      .all(pid);
    const recoveryResponses = db
      .prepare(`SELECT * FROM RecoveryResponses WHERE patient_id = ? ORDER BY created_at DESC LIMIT 10`)
      .all(pid);
    const medications = db.prepare(`SELECT * FROM Medications WHERE patient_id = ?`).all(pid);
    const reports = db.prepare(`SELECT * FROM MedicalReports WHERE patient_id = ? ORDER BY report_date DESC`).all(pid);
    const notifications = db.prepare(`SELECT * FROM Notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 10`).all(user.id);
    const family = db
      .prepare(
        `SELECT fp.*, u.full_name_ar, u.full_name_en, p.age, p.mobility_need
         FROM FamilyPermissions fp
         JOIN Patients p ON fp.member_patient_id = p.id
         JOIN Users u ON p.user_id = u.id
         WHERE fp.guardian_user_id = ? AND fp.consent_status = 'approved'`
      )
      .all(user.id);

    res.json({
      hasPatientProfile: true,
      appointments,
      offers,
      changeRequests,
      recoveryPlans,
      recoveryResponses,
      medications,
      reports,
      notifications,
      family,
    });
  });

  // Strict authorization check for WATEEN أسرتي — never expose family member data without approved FamilyPermissions!
  app.get('/api/family/member/:memberPatientId', requireAuth, (req, res) => {
    const memberPid = Number(req.params.memberPatientId);
    const perm = db
      .prepare(
        `SELECT * FROM FamilyPermissions WHERE guardian_user_id = ? AND member_patient_id = ? AND consent_status = 'approved'`
      )
      .get(req.authUser!.id, memberPid) as Record<string, unknown> | undefined;

    if (!perm) {
      logAudit(req.authUser!.id, req.authUser!.roleCode, 'UNAUTHORIZED_FAMILY_ACCESS', `patient:${memberPid}`, 'denied');
      res.status(403).json({
        error: 'Family authorization consent required. Knowing a Civil ID does not grant access.',
        error_ar: 'غير مصرح لك بالوصول لبيانات هذا الشخص لعدم وجود تفويض عائلي معتمد (معرفة الرقم المدني لا تكفي للوصول).',
      });
      return;
    }

    const appointments = db
      .prepare(
        `SELECT a.*, h.name_ar as hospital_ar, s.name_ar as specialty_ar, d.name_ar as doctor_ar
         FROM Appointments a
         JOIN Hospitals h ON a.hospital_id = h.id
         JOIN Specialties s ON a.specialty_id = s.id
         JOIN Doctors d ON a.doctor_id = d.id
         WHERE a.patient_id = ? AND a.status IN ('scheduled', 'confirmed')`
      )
      .all(memberPid);
    const medications = db.prepare(`SELECT * FROM Medications WHERE patient_id = ?`).all(memberPid);
    const recoveryPlans = db.prepare(`SELECT * FROM RecoveryPlans WHERE patient_id = ?`).all(memberPid);

    res.json({ permission: perm, appointments, medications, recoveryPlans });
  });

  app.post('/api/appointments/:id/confirm', requireAuth, (req, res) => {
    if (!req.authUser?.patientId) {
      res.status(403).json({ error: 'Patient profile required' });
      return;
    }
    const apptId = Number(req.params.id);
    const upd = db
      .prepare(`UPDATE Appointments SET attendance_confirmed = 1, status = 'confirmed', reminder_confirmed = 1 WHERE id = ? AND patient_id = ?`)
      .run(apptId, req.authUser.patientId);
    if (upd.changes === 0) {
      res.status(404).json({ error: 'Appointment not found for this patient' });
      return;
    }
    logAudit(req.authUser.id, 'patient', 'APPOINTMENT_CONFIRMED', `appt:${apptId}`, 'success');
    res.json({ ok: true, messageAr: 'تم تأكيد حضورك للموعد بنجاح.' });
  });

  app.post('/api/appointments/:id/cancel', requireAuth, (req, res) => {
    if (!req.authUser?.patientId) {
      res.status(403).json({ error: 'Patient profile required' });
      return;
    }
    const result = cancelAndTriggerSlotRescue(Number(req.params.id), req.authUser.patientId, req.authUser.id);
    if (!result.success) {
      res.status(400).json(result);
      return;
    }
    res.json(result);
  });

  app.post('/api/appointments/:id/request-change', requireAuth, (req, res) => {
    if (!req.authUser?.patientId) {
      res.status(403).json({ error: 'Patient profile required' });
      return;
    }
    const apptId = Number(req.params.id);
    const requestType = String(req.body?.requestType || 'advance');
    const reason = String(req.body?.reason || 'طلب تقديم الموعد');
    const appt = db.prepare('SELECT id FROM Appointments WHERE id = ? AND patient_id = ?').get(apptId, req.authUser.patientId);
    if (!appt) {
      res.status(404).json({ error: 'Appointment not found' });
      return;
    }
    const ins = db
      .prepare(
        `INSERT INTO AppointmentChangeRequests (appointment_id, patient_id, request_type, reason, status, created_via)
         VALUES (?, ?, ?, ?, 'confirmed', 'ui')`
      )
      .run(apptId, req.authUser.patientId, requestType, reason);
    res.status(201).json({ ok: true, id: Number(ins.lastInsertRowid), messageAr: 'تم تسجيل طلب تعديل الموعد وإرساله لقائمة المراجعة.' });
  });

  app.post('/api/change-requests/:id/confirm', requireAuth, (req, res) => {
    if (!req.authUser?.patientId) {
      res.status(403).json({ error: 'Patient profile required' });
      return;
    }
    const reqId = Number(req.params.id);
    const cr = db
      .prepare('SELECT * FROM AppointmentChangeRequests WHERE id = ? AND patient_id = ?')
      .get(reqId, req.authUser.patientId) as
      | { id: number; appointment_id: number; request_type: string; target_slot_id: number | null; status: string }
      | undefined;
    if (!cr) {
      res.status(404).json({ error: 'Change request not found' });
      return;
    }
    if (cr.request_type === 'cancel') {
      const cancelRes = cancelAndTriggerSlotRescue(cr.appointment_id, req.authUser.patientId, req.authUser.id);
      db.prepare(`UPDATE AppointmentChangeRequests SET status = 'executed' WHERE id = ?`).run(reqId);
      res.json(cancelRes);
      return;
    }
    if (cr.target_slot_id) {
      const bookRes = bookOpenSlotAtomic(cr.target_slot_id, req.authUser.patientId, req.authUser.id);
      if (bookRes.success) {
        db.prepare(`UPDATE Appointments SET status = 'rescheduled' WHERE id = ?`).run(cr.appointment_id);
        db.prepare(`UPDATE AppointmentChangeRequests SET status = 'executed' WHERE id = ?`).run(reqId);
      }
      res.status(bookRes.conflict ? 409 : 200).json(bookRes);
      return;
    }
    db.prepare(`UPDATE AppointmentChangeRequests SET status = 'confirmed' WHERE id = ?`).run(reqId);
    res.json({ ok: true, messageAr: 'تم تأكيد طلب تعديل الموعد وإدراجه للمتابعة.' });
  });

  app.post('/api/offers/:id/accept', requireAuth, (req, res) => {
    if (!req.authUser?.patientId) {
      res.status(403).json({ error: 'Patient profile required' });
      return;
    }
    const result = acceptRescueOfferAtomic(Number(req.params.id), req.authUser.patientId, req.authUser.id);
    res.status(result.conflict ? 409 : result.success ? 200 : 400).json(result);
  });

  app.post('/api/slots/:id/book', requireAuth, (req, res) => {
    if (!req.authUser?.patientId) {
      res.status(403).json({ error: 'Patient profile required' });
      return;
    }
    const result = bookOpenSlotAtomic(Number(req.params.id), req.authUser.patientId, req.authUser.id);
    res.status(result.conflict ? 409 : result.success ? 200 : 400).json(result);
  });

  app.post('/api/waitlist/join', requireAuth, (req, res) => {
    if (!req.authUser?.patientId) {
      res.status(403).json({ error: 'Patient profile required' });
      return;
    }
    const specCode = String(req.body?.specialtyCode || 'ophthalmology');
    const spec = db.prepare('SELECT id FROM Specialties WHERE code = ?').get(specCode) as { id: number } | undefined;
    if (!spec) {
      res.status(400).json({ error: 'Invalid specialty' });
      return;
    }
    db.prepare(
      `INSERT INTO WaitingLists (patient_id, specialty_id, referral_eligible, priority_score, status)
       VALUES (?, ?, 1, 75, 'waiting')`
    ).run(req.authUser.patientId, spec.id);
    res.status(201).json({ ok: true, messageAr: 'تم تسجيلك في قائمة الانتظار الذكية لإنقاذ المواعيد الملغاة.' });
  });

  app.post('/api/medications/:id/adherence', requireAuth, (req, res) => {
    if (!req.authUser?.patientId) {
      res.status(403).json({ error: 'Patient profile required' });
      return;
    }
    const status = req.body?.status === 'taken' ? 'taken' : 'pending';
    db.prepare(`UPDATE Medications SET adherence_status = ? WHERE id = ? AND patient_id = ?`).run(
      status,
      Number(req.params.id),
      req.authUser.patientId
    );
    res.json({ ok: true });
  });

  app.post('/api/patient/reports', requireAuth, (req, res) => {
    if (!req.authUser?.patientId) {
      res.status(403).json({ error: 'Patient profile required' });
      return;
    }
    const fileName = path.basename(String(req.body?.fileName || 'demo_upload.pdf')).replace(/[^a-zA-Z0-9._-]/g, '_');
    const ext = path.extname(fileName).toLowerCase();
    if (!['.pdf', '.png', '.jpg', '.jpeg', '.txt'].includes(ext)) {
      res.status(400).json({ error_ar: 'نوع الملف غير مسموح. المسموح: PDF, PNG, JPG, TXT' });
      return;
    }
    const titleAr = String(req.body?.titleAr || 'ملف فحص تجريبي مرفوع').slice(0, 120);
    db.prepare(
      `INSERT INTO MedicalReports (patient_id, report_type, title_ar, title_en, summary_ar, summary_en, file_name, report_date, is_synthetic)
       VALUES (?, 'uploaded_demo', ?, ?, 'ملف عرض اصطناعي محفوظ بأمان للجلسة التجريبية.', 'Synthetic demo document safely attached.', ?, ?, 1)`
    ).run(req.authUser.patientId, titleAr, titleAr, fileName, new Date().toISOString().slice(0, 10));
    res.status(201).json({ ok: true });
  });

  // ── 7. WATEEN Care & Recovery + Doctor Dashboard ────────────────────────
  app.post('/api/care/responses', requireAuth, (req, res) => {
    if (!req.authUser?.patientId) {
      res.status(403).json({ error: 'Patient profile required' });
      return;
    }
    const planId = Number(req.body?.planId);
    const feelingScore = Math.min(5, Math.max(1, Number(req.body?.feelingScore || 3)));
    const painLevel = Math.min(10, Math.max(0, Number(req.body?.painLevel || 0)));
    const symptomChanged = req.body?.symptomChanged ? 1 : 0;
    const followingInstructions = req.body?.followingInstructions === false ? 0 : 1;
    const needsContact = req.body?.needsContact ? 1 : 0;
    const notes = String(req.body?.notes || '').slice(0, 500);

    const plan = db
      .prepare('SELECT id, doctor_id FROM RecoveryPlans WHERE id = ? AND patient_id = ?')
      .get(planId, req.authUser.patientId) as { id: number; doctor_id: number } | undefined;
    if (!plan) {
      res.status(404).json({ error: 'Recovery plan not found' });
      return;
    }

    // Rule-guided assistive triage flag — NEVER alters clinical priority autonomously!
    const triageFlag = symptomChanged === 1 || painLevel >= 7 || needsContact === 1 ? 'review_suggested' : 'routine';
    const ins = db
      .prepare(
        `INSERT INTO RecoveryResponses (plan_id, patient_id, feeling_score, pain_level, symptom_changed, following_instructions, needs_contact, notes, triage_flag)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(plan.id, req.authUser.patientId, feelingScore, painLevel, symptomChanged, followingInstructions, needsContact, notes, triageFlag);

    if (triageFlag === 'review_suggested') {
      const docUser = db.prepare('SELECT user_id FROM Doctors WHERE id = ?').get(plan.doctor_id) as { user_id: number | null } | undefined;
      if (docUser?.user_id) {
        db.prepare(
          `INSERT INTO Notifications (user_id, category, title_ar, title_en, body_ar, body_en)
           VALUES (?, 'care_alert', 'مراجعة متابعة مريض مطلوبة', 'Patient Follow-Up Review Suggested', ?, ?)`
        ).run(
          docUser.user_id,
          `أبلغ ${req.authUser.fullNameAr} عن تغير في الأعراض أو طلب تواصل (مقياس الألم: ${painLevel}/10).`,
          `${req.authUser.fullNameEn} reported a symptom change or requested contact (Pain: ${painLevel}/10).`
        );
      }
    }

    res.status(201).json({
      ok: true,
      responseId: Number(ins.lastInsertRowid),
      triageFlag,
      disclaimerAr: 'تم إرسال إجابتك للطبيب المسؤول للمراجعة. هذه الخدمة للمتابعة وليست خدمة طوارئ.',
    });
  });

  app.get('/api/doctor/dashboard', requireAuth, requireRole(['doctor', 'tech_supervisor']), (req, res) => {
    const todayStr = new Date().toISOString().slice(0, 10);
    const tomorrow = new Date();
    tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
    const tomorrowStr = tomorrow.toISOString().slice(0, 10);

    const doctorFilter = req.authUser!.doctorId || null;

    const schedule = db
      .prepare(
        `SELECT a.*, u.full_name_ar as patient_name_ar, u.full_name_en as patient_name_en,
                h.name_ar as hospital_ar, s.name_ar as specialty_ar
         FROM Appointments a
         JOIN Patients p ON a.patient_id = p.id
         JOIN Users u ON p.user_id = u.id
         JOIN Hospitals h ON a.hospital_id = h.id
         JOIN Specialties s ON a.specialty_id = s.id
         WHERE (? IS NULL OR a.doctor_id = ?) AND a.status IN ('scheduled', 'confirmed')
         ORDER BY a.appointment_date ASC, a.appointment_time ASC`
      )
      .all(doctorFilter, doctorFilter);

    const waitlist = db
      .prepare(
        `SELECT wl.*, u.full_name_ar as patient_name_ar, s.name_ar as specialty_ar
         FROM WaitingLists wl
         JOIN Patients p ON wl.patient_id = p.id
         JOIN Users u ON p.user_id = u.id
         JOIN Specialties s ON wl.specialty_id = s.id
         WHERE wl.status IN ('waiting', 'offered')
         ORDER BY wl.priority_score DESC`
      )
      .all();

    const careResponses = db
      .prepare(
        `SELECT rr.*, u.full_name_ar as patient_name_ar, rp.title_ar as plan_title_ar, rp.plan_type
         FROM RecoveryResponses rr
         JOIN RecoveryPlans rp ON rr.plan_id = rp.id
         JOIN Patients p ON rr.patient_id = p.id
         JOIN Users u ON p.user_id = u.id
         ORDER BY rr.created_at DESC LIMIT 20`
      )
      .all();

    const changeRequests = db
      .prepare(
        `SELECT cr.*, u.full_name_ar as patient_name_ar, a.appointment_date
         FROM AppointmentChangeRequests cr
         JOIN Appointments a ON cr.appointment_id = a.id
         JOIN Patients p ON cr.patient_id = p.id
         JOIN Users u ON p.user_id = u.id
         ORDER BY cr.created_at DESC LIMIT 15`
      )
      .all();

    const optimizations = db
      .prepare('SELECT * FROM OptimizationRuns ORDER BY created_at DESC LIMIT 5')
      .all() as Array<Record<string, unknown>>;

    const notifications = db
      .prepare('SELECT * FROM Notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 10')
      .all(req.authUser!.id);

    res.json({
      todayStr,
      tomorrowStr,
      schedule,
      waitlist,
      careResponses,
      changeRequests,
      optimizations: optimizations.map((o) => ({ ...o, proposals: JSON.parse(String(o.proposals_json || '[]')) })),
      notifications,
    });
  });

  app.post('/api/doctor/review-response/:id', requireAuth, requireRole(['doctor', 'tech_supervisor']), (req, res) => {
    const respId = Number(req.params.id);
    const decision = ['acknowledged', 'priority_updated', 'contacted'].includes(String(req.body?.decision))
      ? String(req.body.decision)
      : 'acknowledged';
    db.prepare(`UPDATE RecoveryResponses SET doctor_reviewed = 1, doctor_decision = ? WHERE id = ?`).run(decision, respId);
    logAudit(req.authUser!.id, req.authUser!.roleCode, 'DOCTOR_REVIEW_CARE', `response:${respId}`, 'success', { decision });
    res.json({ ok: true });
  });

  app.post('/api/doctor/review-optimization/:runId', requireAuth, requireRole(['doctor', 'admin', 'tech_supervisor']), (req, res) => {
    const runId = Number(req.params.runId);
    const status = req.body?.decision === 'approved' ? 'approved' : 'rejected';
    db.prepare(`UPDATE OptimizationRuns SET status = ? WHERE id = ?`).run(status, runId);
    logAudit(req.authUser!.id, req.authUser!.roleCode, `OPTIMIZATION_${status.toUpperCase()}`, `run:${runId}`, 'success');
    res.json({ ok: true, status });
  });

  // ── 8. Command Center, ML Engines & WATEEN Green ────────────────────────
  app.get('/api/command/overview', requireAuth, requireRole(['admin', 'tech_supervisor', 'doctor']), (_req, res) => {
    const capSummary = db
      .prepare(
        `SELECT h.code, h.name_ar, h.name_en, h.wilayat_ar,
                ROUND(AVG(c.booked_count * 100.0 / c.total_capacity), 1) as occupancy_pct,
                ROUND(AVG(c.avg_wait_days), 1) as avg_wait_days,
                SUM(c.cancellations_count) as total_cancellations,
                SUM(c.no_shows_count) as total_no_shows,
                MAX(c.doctors_count) as doctors_count,
                MAX(c.waitlist_count) as waitlist_count
         FROM ClinicCapacity c
         JOIN Hospitals h ON c.hospital_id = h.id
         GROUP BY h.id`
      )
      .all();

    const rescuedCount = (db.prepare(`SELECT COUNT(*) as c FROM AppointmentOffers WHERE status = 'accepted'`).get() as { c: number }).c;
    const daysSavedSum = (
      db.prepare(`SELECT COALESCE(SUM(days_saved), 0) as s FROM AppointmentOffers WHERE status = 'accepted'`).get() as { s: number }
    ).s;
    const totalWaitlist = (db.prepare(`SELECT COUNT(*) as c FROM WaitingLists WHERE status IN ('waiting', 'offered')`).get() as { c: number }).c;
    const careCheckins = (db.prepare(`SELECT COUNT(*) as c FROM RecoveryResponses`).get() as { c: number }).c;
    const latestOpt = db.prepare(`SELECT * FROM OptimizationRuns ORDER BY id DESC LIMIT 1`).get() as Record<string, unknown> | undefined;

    res.json({
      hospitalLoads: capSummary,
      impact: {
        rescuedSlotsAccepted: rescuedCount,
        totalDaysSaved: daysSavedSum,
        activeWaitlistCount: totalWaitlist,
        careCheckinsLogged: careCheckins,
        latestOptimization: latestOpt
          ? {
              avgWaitBeforeDays: latestOpt.avg_wait_before_days,
              avgWaitAfterDays: latestOpt.avg_wait_after_days,
              utilizationBeforePct: latestOpt.utilization_before_pct,
              utilizationAfterPct: latestOpt.utilization_after_pct,
              constraintViolations: latestOpt.constraint_violations,
            }
          : null,
        dataProvenance: {
          facilities: 'MOH Public Directory Reference',
          schedulesAndMetrics: 'Synthetic Simulation Data (WATEEN Demo)',
          forecasts: 'Live Server ML Models (OLS / RF / GBDT)',
        },
      },
    });
  });

  app.get('/api/ml/forecast', (req, res) => {
    const result = runDemandForecast({
      hospitalCode: req.query.hospital ? String(req.query.hospital) : undefined,
      specialtyCode: req.query.specialty ? String(req.query.specialty) : undefined,
      doctorsOverride: req.query.doctors ? Number(req.query.doctors) : undefined,
      capacityOverride: req.query.capacity ? Number(req.query.capacity) : undefined,
      startDate: req.query.startDate ? String(req.query.startDate) : undefined,
    });
    res.json(result);
  });

  app.post('/api/ml/forecast', (req, res) => {
    const result = runDemandForecast({
      hospitalCode: req.body?.hospitalCode,
      specialtyCode: req.body?.specialtyCode,
      doctorsOverride: req.body?.doctorsOverride ? Number(req.body.doctorsOverride) : undefined,
      capacityOverride: req.body?.capacityOverride ? Number(req.body.capacityOverride) : undefined,
      startDate: req.body?.startDate,
    });
    res.json(result);
  });

  app.get('/api/ml/noshow', (_req, res) => {
    res.json(runNoShowPrediction());
  });

  app.post('/api/optimization/balance', (req, res) => {
    const result = runWateenBalance(req.body?.specialtyCode || undefined, req.authUser?.id);
    res.json(result);
  });

  app.post('/api/green/calculate', (req, res) => {
    const distanceBeforeKm = Math.max(0, Number(req.body?.distanceBeforeKm ?? 29));
    const distanceAfterKm = Math.max(0, Number(req.body?.distanceAfterKm ?? 12.4));
    const trips = Math.max(1, Math.min(10000, Number(req.body?.trips ?? 1)));
    const fuelLitersPer100Km = Math.max(1, Number(req.body?.fuelLitersPer100Km ?? 8.5));
    // DEFRA / EPA gasoline emission factor ~2.31 kg CO2 per liter
    const emissionFactorKgPerLiter = 2.31;

    const roundTripDeltaKm = (distanceBeforeKm - distanceAfterKm) * 2;
    const totalDistanceSavedKm = Number((roundTripDeltaKm * trips).toFixed(2));
    const fuelSavedLiters = Number(((totalDistanceSavedKm / 100) * fuelLitersPer100Km).toFixed(2));
    const co2SavedKg = Number((fuelSavedLiters * emissionFactorKgPerLiter).toFixed(2));

    res.json({
      distanceBeforeKm,
      distanceAfterKm,
      trips,
      roundTripDeltaKm: Number(roundTripDeltaKm.toFixed(2)),
      totalDistanceSavedKm,
      fuelSavedLiters,
      co2SavedKg,
      shorterDistanceAchieved: distanceAfterKm < distanceBeforeKm,
      methodology:
        'ΔDistance = (Before_km - After_km) × 2 (round-trip) × Trips; Fuel = (ΔDistance / 100) × L/100km; CO₂ = Fuel × 2.31 kg/L (petrol factor). Note: Earlier time slots do not automatically imply shorter distance unless verified geographically.',
    });
  });

  // ── 9. AI Lab, Training Studio, Notebooks & Competition Readiness ───────
  app.get('/api/ai-lab/models', async (_req, res) => {
    const models = db.prepare('SELECT * FROM AIModels ORDER BY id ASC').all() as Array<Record<string, unknown>>;
    const trainingRuns = db.prepare('SELECT * FROM TrainingRuns ORDER BY created_at DESC LIMIT 10').all();
    const datasetSummaryPath = path.resolve(process.cwd(), 'datasets', 'dataset_summary.json');
    const datasetSummary = fs.existsSync(datasetSummaryPath)
      ? JSON.parse(fs.readFileSync(datasetSummaryPath, 'utf-8'))
      : null;

    const visionImagesExist = ['train', 'val', 'test'].every((split) => {
      const dir = path.resolve(process.cwd(), 'vision_dataset', 'images', split);
      return fs.existsSync(dir) && fs.readdirSync(dir).some((f) => /\.(jpg|jpeg|png|webp)$/i.test(f));
    });

    const aiStatus = await probeAIStatus(undefined, false);
    const hasMicroLlmImport = db.prepare(`SELECT COUNT(*) as c FROM TrainingRuns WHERE model_slug = 'micro_llm'`).get() as { c: number };
    const hasVisionImport = db.prepare(`SELECT COUNT(*) as c FROM TrainingRuns WHERE model_slug = 'object_detection'`).get() as { c: number };

    const readiness = {
      microLlm: {
        hasGenerativeConfig: fs.existsSync(path.resolve(process.cwd(), 'micro-llm', 'micro_llm_config.json')),
        hasDataset: Boolean(datasetSummary && datasetSummary.total_samples >= 3000),
        datasetSamples: datasetSummary?.total_samples || 0,
        hasTrainingCode:
          fs.existsSync(path.resolve(process.cwd(), 'micro-llm', 'train_micro_llm.py')) &&
          fs.existsSync(path.resolve(process.cwd(), 'notebooks', 'WATEEN_Micro_LLM_Training.ipynb')),
        hasTrainedWeightsOrImport: hasMicroLlmImport.c > 0 || Boolean(process.env.MICRO_LLM_ENDPOINT),
        liveInferenceConnected: Boolean(process.env.MICRO_LLM_ENDPOINT),
        completionPct:
          (datasetSummary?.total_samples >= 3000 ? 35 : 0) +
          (fs.existsSync(path.resolve(process.cwd(), 'micro-llm', 'train_micro_llm.py')) ? 25 : 0) +
          (hasMicroLlmImport.c > 0 ? 20 : 0) +
          (process.env.MICRO_LLM_ENDPOINT ? 20 : 0),
      },
      objectDetection: {
        hasYamlAndScripts:
          fs.existsSync(path.resolve(process.cwd(), 'vision_dataset', 'data.yaml')) &&
          fs.existsSync(path.resolve(process.cwd(), 'object-detection', 'train_object_detection.py')) &&
          fs.existsSync(path.resolve(process.cwd(), 'notebooks', 'WATEEN_Object_Detection_Training.ipynb')),
        hasLabeledImages: visionImagesExist,
        hasTrainedWeightsOrImport: hasVisionImport.c > 0 || Boolean(process.env.VISION_ENDPOINT),
        liveInferenceConnected: Boolean(process.env.VISION_ENDPOINT),
        completionPct:
          (fs.existsSync(path.resolve(process.cwd(), 'object-detection', 'train_object_detection.py')) ? 30 : 0) +
          (visionImagesExist ? 25 : 0) +
          (hasVisionImport.c > 0 ? 25 : 0) +
          (process.env.VISION_ENDPOINT ? 20 : 0),
      },
      smartHealthcare: {
        forecastingOperational: true,
        optimizationOperational: true,
        slotRescueAtomicOperational: true,
        patientCareLinkedToDoctor: true,
        completionPct: 100,
      },
      userInterface: {
        bilingualRtlLtr: true,
        accessibilityControls: true,
        responsiveDesktopMobile: true,
        judgeExperienceFlow: true,
        completionPct: 100,
      },
      geminiChatbot: {
        connected: aiStatus.connected,
        provider: aiStatus.provider,
        model: aiStatus.model,
        toolsCount: 11,
      },
    };

    res.json({
      models: models.map((m) => ({ ...m, metrics: JSON.parse(String(m.metrics_json || '{}')) })),
      trainingRuns,
      datasetSummary,
      readiness,
    });
  });

  app.post('/api/training/import', requireAuth, requireRole(['tech_supervisor']), (req, res) => {
    const check = validateImportedTrainingJson(req.body);
    if (!check.valid || !check.data) {
      res.status(400).json({ error: 'Invalid training JSON schema', errors: check.errors });
      return;
    }
    const d = check.data;
    const ins = db
      .prepare(
        `INSERT INTO TrainingRuns (model_slug, run_source, base_model, epochs, learning_rate, batch_size, status, config_json, imported_metrics_json)
         VALUES (?, 'colab_import', ?, ?, ?, ?, 'trained_imported', ?, ?)`
      )
      .run(
        d.model_slug,
        d.base_model,
        d.epochs,
        d.learning_rate,
        d.batch_size,
        JSON.stringify({ train_loss: d.train_loss, val_loss: d.val_loss }),
        JSON.stringify(d.metrics)
      );
    const runId = Number(ins.lastInsertRowid);
    if (Array.isArray(d.history)) {
      const insMetric = db.prepare(
        `INSERT INTO TrainingMetrics (training_run_id, epoch, train_loss, val_loss, metric_name, metric_value) VALUES (?, ?, ?, ?, ?, ?)`
      );
      d.history.forEach((h, i) => {
        insMetric.run(runId, h.epoch ?? i + 1, h.loss ?? null, h.eval_loss ?? null, 'loss', h.loss ?? 0);
      });
    }
    db.prepare(`UPDATE AIModels SET status = 'trained', metrics_json = ?, updated_at = datetime('now') WHERE slug = ?`).run(
      JSON.stringify({ ...d.metrics, epochs: d.epochs, train_loss: d.train_loss, val_loss: d.val_loss, imported: true }),
      d.model_slug
    );
    logAudit(req.authUser!.id, 'tech_supervisor', 'TRAINING_RESULTS_IMPORTED', d.model_slug, 'success', { runId });
    res.status(201).json({ ok: true, runId });
  });

  app.get('/api/notebooks/:filename', (req, res) => {
    const allowed = ['WATEEN_Micro_LLM_Training.ipynb', 'WATEEN_Object_Detection_Training.ipynb'];
    const name = path.basename(req.params.filename);
    if (!allowed.includes(name)) {
      res.status(404).json({ error: 'Notebook not found' });
      return;
    }
    const fullPath = path.resolve(process.cwd(), 'notebooks', name);
    if (!fs.existsSync(fullPath)) {
      res.status(404).json({ error: 'Notebook missing' });
      return;
    }
    res.download(fullPath, name);
  });

  app.get('/api/admin/audit-logs', requireAuth, requireRole(['admin', 'tech_supervisor']), (_req, res) => {
    const logs = db.prepare('SELECT * FROM AuditLogs ORDER BY id DESC LIMIT 60').all();
    res.json({ logs });
  });

  // ── 9B. WATEEN Voice & WATEEN Voice AI (Community Feedback) ────────────
  const ALLOWED_VOICE_CATEGORIES = new Set([
    'اقتراح تطوير',
    'مشكلة تقنية',
    'بطء الاستجابة',
    'صعوبة الاستخدام',
    'ملاحظة على المواعيد',
    'ملاحظة على المساعد الذكي',
    'اقتراح خدمة جديدة',
    'تجربة إيجابية',
    'أخرى',
  ]);

  app.post('/api/voice', rateLimit(20, 60_000), (req, res) => {
    const starRating = Number(req.body?.starRating);
    if (!Number.isInteger(starRating) || starRating < 1 || starRating > 5) {
      res.status(400).json({ error_ar: 'يرجى اختيار تقييم من 1 إلى 5 نجوم.', error: 'Star rating 1..5 required' });
      return;
    }
    const category = String(req.body?.category || '').trim();
    if (!ALLOWED_VOICE_CATEGORIES.has(category)) {
      res.status(400).json({ error_ar: 'يرجى اختيار نوع الملاحظة الصحيح.', error: 'Valid category required' });
      return;
    }

    const clampScore = (v: unknown) => {
      const n = Number(v ?? starRating);
      return Number.isFinite(n) ? Math.min(5, Math.max(1, Math.round(n))) : starRating;
    };

    const isAnonymous = req.body?.isAnonymous !== false ? 1 : 0;
    const rawName = String(req.body?.displayName || '').trim().slice(0, 60);
    const displayName = isAnonymous || !rawName ? 'مستخدم مجهول' : rawName;
    const emojiMood = ['sad', 'confused', 'neutral', 'happy', 'love'].includes(String(req.body?.emojiMood))
      ? String(req.body.emojiMood)
      : starRating >= 4
      ? 'happy'
      : starRating === 3
      ? 'neutral'
      : 'sad';

    const suggestionText = String(req.body?.suggestionText || '').trim().slice(0, 1000);
    const issueText = String(req.body?.issueText || '').trim().slice(0, 1000);
    const userConsentPublish = req.body?.userConsentPublish ? 1 : 0;

    const ins = db
      .prepare(
        `INSERT INTO UserFeedback
         (user_id, is_anonymous, display_name, star_rating, emoji_mood, category, ease_score, speed_score, design_score, clarity_score, suggestion_text, issue_text, user_consent_publish, is_approved_public)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`
      )
      .run(
        isAnonymous ? null : req.authUser?.id ?? null,
        isAnonymous,
        displayName,
        starRating,
        emojiMood,
        category,
        clampScore(req.body?.easeScore),
        clampScore(req.body?.speedScore),
        clampScore(req.body?.designScore),
        clampScore(req.body?.clarityScore),
        suggestionText,
        issueText,
        userConsentPublish
      );

    res.status(201).json({
      ok: true,
      id: Number(ins.lastInsertRowid),
      messageAr: 'تم استلام رأيك وحفظه بنجاح في قاعدة البيانات. شكرًا لمساهمتك في تطوير وتين.',
      messageEn: 'Your feedback was saved in the database. Thank you for helping improve WATEEN.',
    });
  });

  // Public view ONLY shows reviews with explicit user publish consent AND admin review approval
  app.get('/api/voice/public', (_req, res) => {
    const approved = db
      .prepare(
        `SELECT id, display_name, star_rating, emoji_mood, category, suggestion_text, status, created_at
         FROM UserFeedback
         WHERE user_consent_publish = 1 AND is_approved_public = 1
         ORDER BY id DESC LIMIT 12`
      )
      .all();
    res.json({ reviews: approved });
  });

  app.get('/api/admin/voice', requireAuth, requireRole(['admin', 'tech_supervisor']), (_req, res) => {
    const rows = db.prepare('SELECT * FROM UserFeedback ORDER BY id DESC').all() as Array<Record<string, unknown>>;
    const total = rows.length;
    const avgRating =
      total > 0 ? Number((rows.reduce((s, r) => s + Number(r.star_rating), 0) / total).toFixed(2)) : 0;

    const distribution: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    const catCounts = new Map<string, number>();
    let easeSum = 0,
      speedSum = 0,
      designSum = 0,
      claritySum = 0;

    for (const r of rows) {
      const sr = Number(r.star_rating);
      if (distribution[sr] !== undefined) distribution[sr] += 1;
      const cat = String(r.category);
      catCounts.set(cat, (catCounts.get(cat) || 0) + 1);
      easeSum += Number(r.ease_score);
      speedSum += Number(r.speed_score);
      designSum += Number(r.design_score);
      claritySum += Number(r.clarity_score);
    }

    const topCategories = Array.from(catCounts.entries())
      .map(([category, count]) => ({ category, count }))
      .sort((a, b) => b.count - a.count);

    const aspectAverages =
      total > 0
        ? {
            ease: Number((easeSum / total).toFixed(2)),
            speed: Number((speedSum / total).toFixed(2)),
            design: Number((designSum / total).toFixed(2)),
            clarity: Number((claritySum / total).toFixed(2)),
          }
        : { ease: 0, speed: 0, design: 0, clarity: 0 };

    const latestAi = db.prepare('SELECT * FROM VoiceAiSummaries ORDER BY id DESC LIMIT 1').get() as
      | Record<string, unknown>
      | undefined;

    res.json({
      total,
      avgRating,
      distribution,
      topCategories,
      aspectAverages,
      feedbackList: rows,
      latestAiSummary: latestAi
        ? {
            ...latestAi,
            top_issues: JSON.parse(String(latestAi.top_issues_json || '[]')),
            recurring_keywords: JSON.parse(String(latestAi.recurring_keywords_json || '[]')),
            top_liked_services: JSON.parse(String(latestAi.top_liked_services_json || '[]')),
            improvement_suggestions: JSON.parse(String(latestAi.improvement_suggestions_json || '[]')),
          }
        : null,
    });
  });

  app.patch('/api/admin/voice/:id', requireAuth, requireRole(['admin', 'tech_supervisor']), (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT id, user_consent_publish FROM UserFeedback WHERE id = ?').get(id) as
      | { id: number; user_consent_publish: number }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Feedback not found' });
      return;
    }
    const validStatuses = ['جديدة', 'قيد المراجعة', 'تمت المعالجة', 'أضيفت إلى خطة التطوير'];
    const newStatus = validStatuses.includes(String(req.body?.status)) ? String(req.body.status) : null;
    if (newStatus) {
      db.prepare('UPDATE UserFeedback SET status = ? WHERE id = ?').run(newStatus, id);
    }
    // Never publish publicly without user's explicit consent
    if (typeof req.body?.isApprovedPublic === 'boolean') {
      const approveVal = req.body.isApprovedPublic && existing.user_consent_publish === 1 ? 1 : 0;
      db.prepare('UPDATE UserFeedback SET is_approved_public = ? WHERE id = ?').run(approveVal, id);
    }
    logAudit(req.authUser!.id, req.authUser!.roleCode, 'UPDATE_FEEDBACK_STATUS', `voice:${id}`, 'success');
    res.json({ ok: true });
  });

  app.post('/api/admin/voice/analyze', requireAuth, requireRole(['admin', 'tech_supervisor']), async (req, res) => {
    const rows = db
      .prepare('SELECT id, star_rating, category, suggestion_text, issue_text FROM UserFeedback ORDER BY id DESC LIMIT 40')
      .all() as Array<{ id: number; star_rating: number; category: string; suggestion_text: string; issue_text: string }>;

    const result = await analyzeCommunityFeedbackWithAI(rows);
    if (!result.ok || !result.analysis) {
      res.status(rows.length === 0 ? 400 : 503).json({
        ok: false,
        error: result.error || 'Analysis failed',
        error_ar: rows.length === 0 ? 'لا توجد آراء محفوظة لتحليلها بعد.' : `تعذر تشغيل WATEEN Voice AI: ${result.error}`,
      });
      return;
    }

    const a = result.analysis;
    const updStmt = db.prepare(`UPDATE UserFeedback SET ai_sentiment = ?, ai_topic = ?, ai_summary = ? WHERE id = ?`);
    for (const item of a.items || []) {
      const sent = ['positive', 'neutral', 'negative'].includes(item.sentiment) ? item.sentiment : 'neutral';
      updStmt.run(sent, String(item.topic || '').slice(0, 100), String(item.short_summary || '').slice(0, 240), item.id);
    }

    const ins = db
      .prepare(
        `INSERT INTO VoiceAiSummaries
         (total_analyzed, top_issues_json, recurring_keywords_json, top_liked_services_json, improvement_suggestions_json, summary_ar, summary_en, model_used)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        rows.length,
        JSON.stringify(a.top_issues || []),
        JSON.stringify(a.recurring_keywords || []),
        JSON.stringify(a.top_liked_services || []),
        JSON.stringify(a.improvement_suggestions || []),
        a.overall_summary_ar || '',
        a.overall_summary_en || '',
        result.model || 'gemini-4-hydrogen'
      );

    logAudit(req.authUser!.id, req.authUser!.roleCode, 'WATEEN_VOICE_AI_ANALYZE', `summary:${ins.lastInsertRowid}`, 'success');
    res.status(201).json({ ok: true, summaryId: Number(ins.lastInsertRowid), analysis: a, model: result.model });
  });

  // Safe Experience Session Reset (authenticated user restores demo scenario without unauthenticated DB wipe)
  app.post('/api/experience/reset', requireAuth, (req, res) => {
    if (!req.authUser?.patientId && req.authUser?.roleCode !== 'tech_supervisor') {
      res.status(403).json({ error: 'Authorized demo session required' });
      return;
    }
    resetDemoDatabase(req.authUser.id);
    res.json({ ok: true, messageAr: 'تمت إعادة ضبط سيناريو تجربة وتين بأمان.' });
  });

  app.post('/api/admin/reset-db', requireAuth, requireRole(['tech_supervisor']), (req, res) => {
    resetDemoDatabase(req.authUser!.id);
    res.json({ ok: true, messageAr: 'تمت إعادة ضبط قاعدة البيانات التجريبية بصلاحية المشرف التقني.' });
  });

  // JSON errors for bad/oversized request bodies (otherwise Express returns an HTML page the UI cannot parse)
  app.use('/api', (err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (!err) return next();
    const e = err as { status?: number; type?: string; message?: string };
    if (res.headersSent) return next(err);
    if (e.status === 413 || e.type === 'entity.too.large') {
      res.status(413).json({ error: 'Request too large (max 8 MB).', error_ar: 'حجم الطلب كبير جدًا (الحد الأقصى 8 ميجابايت). جرّب صورة أصغر.' });
      return;
    }
    res.status(e.status && e.status >= 400 && e.status < 600 ? e.status : 500).json({
      error: e.message || 'Server error',
      error_ar: 'حدث خطأ في الخادم أثناء معالجة الطلب.',
    });
  });

  // ── 10. Static Assets & Vite Middleware ─────────────────────────────────
  if (!IS_PROD) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`WATEEN AI server running on http://localhost:${PORT} (${IS_PROD ? 'production' : 'development'})`);
    console.log(`Gemini AI: ${process.env.GEMINI_API_KEY?.trim() ? 'API key found' : 'NOT configured (add GEMINI_API_KEY to .env to enable chat & Gemini Vision)'}`);
  });
  server.on('error', (err: NodeJS.ErrnoException) => {
    console.error(
      err.code === 'EADDRINUSE'
        ? `Port ${PORT} is already in use. Close the other program (or WATEEN window) or set PORT in .env.`
        : `Server error: ${err.message}`
    );
    process.exit(1);
  });
}

startServer().catch((err) => {
  console.error('Failed to start WATEEN AI server:', err);
  process.exit(1);
});
