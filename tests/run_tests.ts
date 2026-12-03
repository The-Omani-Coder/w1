import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const TEST_PORT = 3200 + Math.floor(Math.random() * 500);
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
const TEST_DB_REL = path.join('database', 'wateen_test_run.db');
const TEST_DB_ABS = path.resolve(process.cwd(), TEST_DB_REL);

interface TestResult {
  name: string;
  passed: boolean;
  details: string;
  durationMs: number;
}

const results: TestResult[] = [];

async function runCase(name: string, fn: () => Promise<string>) {
  const start = Date.now();
  try {
    const details = await fn();
    results.push({ name, passed: true, details, durationMs: Date.now() - start });
    console.log(`PASS: ${name} — ${details}`);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    results.push({ name, passed: false, details: msg, durationMs: Date.now() - start });
    console.error(`FAIL: ${name} — ${msg}`);
  }
}

async function waitForServer(timeoutMs = 30000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(`${BASE_URL}/api/health`);
      if (r.ok) return;
    } catch {
      // Wait for boot
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error('Test server failed to become ready within timeout');
}

async function loginAs(civilId: string, pin = '1234'): Promise<{ token: string; user: Record<string, unknown> }> {
  const resp = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ civilId, pin }),
  });
  assert.equal(resp.status, 200, `Expected 200 login for ${civilId}, got ${resp.status}`);
  return resp.json();
}

function cleanupTestDb() {
  for (const suffix of ['', '-wal', '-shm']) {
    const f = TEST_DB_ABS + suffix;
    if (fs.existsSync(f)) fs.unlinkSync(f);
  }
}

async function main() {
  cleanupTestDb();

  const hasDist = fs.existsSync(path.resolve(process.cwd(), 'dist', 'index.html'));
  // Run tsx through the current Node binary so this works on Windows too (no .bin shell shim needed)
  const tsxCli = path.resolve(process.cwd(), 'node_modules', 'tsx', 'dist', 'cli.mjs');
  const serverProc = spawn(process.execPath, [tsxCli, 'server.ts'], {
    cwd: process.cwd(),
    detached: process.platform !== 'win32',
    env: {
      ...process.env,
      NODE_ENV: hasDist ? 'production' : 'development',
      PORT: String(TEST_PORT),
      DISABLE_HMR: 'true',
      DATABASE_PATH: TEST_DB_REL,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let serverStderr = '';
  serverProc.stderr?.on('data', (d) => {
    serverStderr += d.toString();
  });

  try {
    try {
      await waitForServer();
    } catch (err) {
      throw new Error(`${err instanceof Error ? err.message : String(err)} | stderr: ${serverStderr}`);
    }

    let patientToken = '';
    let doctorToken = '';
    let adminToken = '';
    let techToken = '';

    await runCase('1. Health & Database Initialization', async () => {
      const r = await fetch(`${BASE_URL}/api/health`);
      const d = await r.json();
      assert.equal(r.status, 200);
      assert.equal(d.database, 'sqlite_connected');
      assert.ok(d.hospitalsSeeded >= 7, 'Expected >= 7 seeded North Al Batinah facilities across 6 wilayats');
      return `Seeded ${d.hospitalsSeeded} MOH directory facilities in SQLite`;
    });

    await runCase('2. Demo Login Across All 4 Roles + Invalid PIN Rejection', async () => {
      const p = await loginAs('00000001');
      const d = await loginAs('00000002');
      const a = await loginAs('00000003');
      const t = await loginAs('00000004');
      patientToken = p.token;
      doctorToken = d.token;
      adminToken = a.token;
      techToken = t.token;

      const bad = await fetch(`${BASE_URL}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ civilId: '00000001', pin: '9999' }),
      });
      assert.equal(bad.status, 401);
      return 'All 4 roles authenticated; wrong PIN rejected with HTTP 401';
    });

    await runCase('3. Real Civil ID Registration Blocked & SIM Registration Forced to Patient Role', async () => {
      const realBlocked = await fetch(`${BASE_URL}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ civilId: '12345678', pin: '4321', fullNameAr: 'اختبار رقم حقيقي', wilayat: 'Sohar' }),
      });
      assert.equal(realBlocked.status, 400);

      const simReg = await fetch(`${BASE_URL}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          civilId: 'SIM-9876',
          pin: '4321',
          fullNameAr: 'سعيد التجريبي',
          roleCode: 'admin', // Must be ignored server-side!
          wilayat: 'Saham',
        }),
      });
      assert.equal(simReg.status, 201);
      const regData = await simReg.json();
      assert.equal(regData.user.roleCode, 'patient', 'Server must ignore client roleCode and force patient');
      return 'Real Civil ID blocked (400); SIM-9876 created strictly as patient role (201)';
    });

    await runCase('4. Strict RBAC & Family Consent Enforcement', async () => {
      const docDeny = await fetch(`${BASE_URL}/api/doctor/dashboard`, {
        headers: { Authorization: `Bearer ${patientToken}` },
      });
      assert.equal(docDeny.status, 403);

      const cmdDeny = await fetch(`${BASE_URL}/api/command/overview`, {
        headers: { Authorization: `Bearer ${patientToken}` },
      });
      assert.equal(cmdDeny.status, 403);

      const impDeny = await fetch(`${BASE_URL}/api/training/import`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      assert.equal(impDeny.status, 403);

      const famDeny = await fetch(`${BASE_URL}/api/family/member/999`, {
        headers: { Authorization: `Bearer ${patientToken}` },
      });
      assert.equal(famDeny.status, 403);
      return 'Doctor dashboard, Command overview, Training import, and unauthorized Family access all enforced HTTP 403';
    });

    await runCase('5. Atomic Concurrency Double-Booking Prevention & Slot Rescue', async () => {
      const slotsResp = await fetch(`${BASE_URL}/api/slots`);
      const slotsData = await slotsResp.json();
      assert.ok(slotsData.slots.length > 0, 'Expected open slots available for booking');
      const targetSlotId = slotsData.slots[0].id;

      // Also register a second patient to race for the exact same open slot concurrently
      const secondReg = await fetch(`${BASE_URL}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ civilId: 'SIM-7777', pin: '4321', fullNameAr: 'منافس الحجز', wilayat: 'Sohar' }),
      });
      const secondData = await secondReg.json();

      const [r1, r2] = await Promise.all([
        fetch(`${BASE_URL}/api/slots/${targetSlotId}/book`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${patientToken}` },
        }),
        fetch(`${BASE_URL}/api/slots/${targetSlotId}/book`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${secondData.token}` },
        }),
      ]);

      const statuses = [r1.status, r2.status].sort((a, b) => a - b);
      assert.deepEqual(statuses, [200, 409], `Expected one 200 and one 409 conflict, got ${statuses.join(',')}`);

      // Also accept Salem's rescue offer (45d -> 3d)
      const dash = await (await fetch(`${BASE_URL}/api/patient/dashboard`, { headers: { Authorization: `Bearer ${patientToken}` } })).json();
      const offer = dash.offers[0];
      assert.ok(offer, 'Expected pending rescue offer for Salem');
      const acceptResp = await fetch(`${BASE_URL}/api/offers/${offer.id}/accept`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${patientToken}` },
      });
      assert.equal(acceptResp.status, 200);
      const acceptData = await acceptResp.json();
      assert.ok(acceptData.daysSaved >= 30, 'Expected >= 30 days saved from 45d -> 3d rescue');
      return `Concurrent slot race resolved strictly as [200, 409]; Rescue offer saved ${acceptData.daysSaved} days`;
    });

    await runCase('6. Patient Care Check-In -> Doctor Alert Linkage', async () => {
      const dash = await (await fetch(`${BASE_URL}/api/patient/dashboard`, { headers: { Authorization: `Bearer ${patientToken}` } })).json();
      const plan = dash.recoveryPlans[0];
      assert.ok(plan, 'Expected seeded recovery plan');

      const postResp = await fetch(`${BASE_URL}/api/care/responses`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${patientToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          planId: plan.id,
          feelingScore: 2,
          painLevel: 8,
          symptomChanged: true,
          followingInstructions: true,
          needsContact: true,
          notes: 'Automated integration test pain check-in',
        }),
      });
      assert.equal(postResp.status, 201);
      const postData = await postResp.json();
      assert.equal(postData.triageFlag, 'review_suggested');

      const docDash = await (await fetch(`${BASE_URL}/api/doctor/dashboard`, { headers: { Authorization: `Bearer ${doctorToken}` } })).json();
      const found = docDash.careResponses.some((r: { id: number; triage_flag: string }) => r.id === postData.responseId && r.triage_flag === 'review_suggested');
      assert.ok(found, 'Expected patient check-in visible in Doctor Dashboard');
      return `Patient check-in #${postData.responseId} flagged review_suggested and surfaced in Doctor dashboard`;
    });

    await runCase('7. Live ML Forecasting, No-Show Classifier & Zero-Violation Optimization', async () => {
      const fResp = await fetch(`${BASE_URL}/api/ml/forecast?hospital=SOHAR_HOSP&specialty=ophthalmology`);
      const fData = await fResp.json();
      assert.equal(fResp.status, 200);
      assert.equal(fData.modelComparison.length, 3);

      const nResp = await fetch(`${BASE_URL}/api/ml/noshow`);
      const nData = await nResp.json();
      assert.equal(nResp.status, 200);
      assert.equal(nData.models.length, 3);
      assert.ok(nData.upcomingRiskList.every((u: { autoCancelAllowed: boolean }) => u.autoCancelAllowed === false));

      const oResp = await fetch(`${BASE_URL}/api/optimization/balance`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const oData = await oResp.json();
      assert.equal(oResp.status, 200);
      assert.equal(oData.constraintViolations, 0, 'Zero constraint violations required');
      return `Forecast (${fData.bestModel}), No-Show (${nData.bestModel}), Balance violations=${oData.constraintViolations}`;
    });

    await runCase('8. WATEEN Green Carbon Delta Verification', async () => {
      const g1 = await (
        await fetch(`${BASE_URL}/api/green/calculate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ distanceBeforeKm: 29, distanceAfterKm: 12.4, trips: 100 }),
        })
      ).json();
      assert.equal(g1.shorterDistanceAchieved, true);
      assert.ok(g1.co2SavedKg > 0);

      const g2 = await (
        await fetch(`${BASE_URL}/api/green/calculate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ distanceBeforeKm: 10, distanceAfterKm: 22, trips: 10 }),
        })
      ).json();
      assert.equal(g2.shorterDistanceAchieved, false);
      return `Shorter trip saved ${g1.co2SavedKg} kg CO2; longer trip honestly flagged shorterDistanceAchieved=false`;
    });

    await runCase('9. Honest Micro LLM, Vision Detection & Training Schema Gate', async () => {
      const mResp = await fetch(`${BASE_URL}/api/micro-llm/predict`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: 'أبغى موعد عيون أقرب في صحم' }),
      });
      const mData = await mResp.json();
      assert.equal(mResp.status, 200);
      assert.ok(['wateen_micro_llm_endpoint', 'not_connected'].includes(mData.source));

      const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
      const vResp = await fetch(`${BASE_URL}/api/vision/detect`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageBase64: tinyPng, mode: 'yolo' }),
      });
      const vData = await vResp.json();
      assert.equal(vResp.status, 200);
      assert.equal(vData.isTrainedYoloModel, false, 'Without VISION_ENDPOINT must honestly report isTrainedYoloModel=false');

      const badImport = await fetch(`${BASE_URL}/api/training/import`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${techToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model_slug: 'micro_llm', epochs: -2 }),
      });
      assert.equal(badImport.status, 400);

      const goodImport = await fetch(`${BASE_URL}/api/training/import`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${techToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model_slug: 'micro_llm',
          base_model: 'Qwen/Qwen2.5-0.5B-Instruct',
          epochs: 3,
          learning_rate: 0.0002,
          batch_size: 4,
          train_loss: 0.61,
          val_loss: 0.67,
          metrics: { intent_accuracy: 0.87, macro_f1: 0.85 },
        }),
      });
      assert.equal(goodImport.status, 201);
      return `Micro LLM source=${mData.source}, Vision honest status=${vData.status}, Training schema rejected invalid & accepted valid run`;
    });

    await runCase('10. Live AI Status Probe, SSE Chat Error/Stream Handling & Authenticated Reset', async () => {
      const sResp = await fetch(`${BASE_URL}/api/ai/status?live=true`);
      assert.equal(sResp.status, 200);
      const sData = await sResp.json();

      const cResp = await fetch(`${BASE_URL}/api/chat`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${patientToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: 'هل يوجد موعد أقرب في صحار؟', language: 'ar' }),
      });
      assert.equal(cResp.status, 200);
      const sseText = await cResp.text();
      assert.ok(sseText.includes('event: done') || sseText.includes('event: error'), 'Chat SSE must terminate cleanly with done or structured error');

      const resetResp = await fetch(`${BASE_URL}/api/experience/reset`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${patientToken}` },
      });
      assert.equal(resetResp.status, 200);
      return `AI Status: ${sData.status} (${sData.provider}/${sData.model}); SSE responded cleanly; authenticated reset 200`;
    });

    await runCase('11. Real AI Telemetry & Chatbot Answer Satisfaction Metrics', async () => {
      // Re-login after Test 10 resetDemoDatabase and log a real chat attempt on the fresh DB
      const freshPatient = await loginAs('00000001');
      const freshAdmin = await loginAs('00000003');
      patientToken = freshPatient.token;
      adminToken = freshAdmin.token;

      await fetch(`${BASE_URL}/api/chat`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${patientToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: 'كيف حالك يا وتين؟', language: 'ar', speedTier: 'lite' }),
      }).then((r) => r.text());

      const tResp = await fetch(`${BASE_URL}/api/ai/telemetry`);
      assert.equal(tResp.status, 200);
      const tData = await tResp.json();
      assert.ok(tData.totalRequests >= 1, 'Expected chat attempt recorded in AITelemetryLogs');
      assert.ok(typeof tData.model === 'string');

      const fb1 = await fetch(`${BASE_URL}/api/chat/feedback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: 'test-sess-1',
          messageIndex: 1,
          rating: 'helpful',
          promptSnippet: 'أريد موعد أقرب',
          responseSnippet: 'تم العثور على موعد متاح',
        }),
      });
      assert.equal(fb1.status, 201);

      const fbDeny = await fetch(`${BASE_URL}/api/admin/chat-feedback`, {
        headers: { Authorization: `Bearer ${patientToken}` },
      });
      assert.equal(fbDeny.status, 403);

      const fbAdmin = await fetch(`${BASE_URL}/api/admin/chat-feedback`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.equal(fbAdmin.status, 200);
      const fbSummary = await fbAdmin.json();
      assert.equal(fbSummary.satisfactionPct, 100);
      assert.ok(fbSummary.scientificDisclaimerAr.includes('ليست مقياس دقة'));
      return `Telemetry totalRequests=${tData.totalRequests}, model=${tData.model}; Chat UX satisfaction=${fbSummary.satisfactionPct}% with scientific disclaimer`;
    });

    await runCase('12. WATEEN Voice Feedback, Privacy Consent Gate & Status Workflow', async () => {
      // Unconsented review without login or Civil ID
      const v1 = await fetch(`${BASE_URL}/api/voice`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          starRating: 4,
          emojiMood: 'happy',
          category: 'اقتراح تطوير',
          easeScore: 5,
          speedScore: 4,
          designScore: 5,
          clarityScore: 5,
          suggestionText: 'إضافة تذكير قبل الموعد بساعة',
          isAnonymous: true,
          userConsentPublish: false,
        }),
      });
      assert.equal(v1.status, 201);
      const d1 = await v1.json();

      // Even if admin tries to approve public, unconsented item must NOT become public
      await fetch(`${BASE_URL}/api/admin/voice/${d1.id}`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'قيد المراجعة', isApprovedPublic: true }),
      });

      const pub1 = await (await fetch(`${BASE_URL}/api/voice/public`)).json();
      assert.equal(
        pub1.reviews.some((r: { id: number }) => r.id === d1.id),
        false,
        'Review without userConsentPublish MUST NOT be published publicly'
      );

      // Consented + admin approved review SHOULD appear publicly
      const v2 = await (
        await fetch(`${BASE_URL}/api/voice`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            starRating: 5,
            emojiMood: 'love',
            category: 'تجربة إيجابية',
            suggestionText: 'واجهة سريعة وواضحة جدًا',
            isAnonymous: true,
            userConsentPublish: true,
          }),
        })
      ).json();
      await fetch(`${BASE_URL}/api/admin/voice/${v2.id}`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'أضيفت إلى خطة التطوير', isApprovedPublic: true }),
      });
      const pub2 = await (await fetch(`${BASE_URL}/api/voice/public`)).json();
      assert.equal(
        pub2.reviews.some((r: { id: number }) => r.id === v2.id),
        true,
        'Consented + admin approved review should appear in public list'
      );

      const adm = await (await fetch(`${BASE_URL}/api/admin/voice`, { headers: { Authorization: `Bearer ${adminToken}` } })).json();
      assert.ok(adm.total >= 2 && adm.avgRating >= 4);

      const aiRes = await fetch(`${BASE_URL}/api/admin/voice/analyze`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.ok([201, 503].includes(aiRes.status), `Voice AI analyze expected 201 or 503, got ${aiRes.status}`);
      return `Voice saved (${adm.total} reviews, avg ${adm.avgRating}); privacy consent gate enforced; Voice AI HTTP ${aiRes.status}`;
    });

    // Write TEST_REPORT.md with exact executed outcomes
    const passedCount = results.filter((r) => r.passed).length;
    const failedCount = results.length - passedCount;
    const reportLines = [
      '# WATEEN AI — Automated Verification & Test Report',
      '',
      `- Executed At: ${new Date().toISOString()}`,
      `- Target: Live Express + SQLite + Vite server on port ${TEST_PORT}`,
      `- Summary: **${passedCount}/${results.length} Passed**, **${failedCount} Failed**`,
      '',
      '| # | Test Case | Status | Duration | Observed Output |',
      '|---|-----------|--------|----------|-----------------|',
      ...results.map(
        (r, i) => `| ${i + 1} | ${r.name} | ${r.passed ? 'PASS' : 'FAIL'} | ${r.durationMs}ms | ${r.details.replace(/\|/g, '/')} |`
      ),
      '',
      '## Notes on Unconnected External GPU Runtimes',
      '- `MICRO_LLM_ENDPOINT` and `VISION_ENDPOINT` run as separate Python FastAPI microservices (`micro-llm/serve_micro_llm.py`, `object-detection/serve_object_detection.py`) backed by Google Colab T4 GPU weights.',
      '- When those external endpoints are unconfigured, WATEEN AI explicitly reports `not_connected` / `awaiting_yolo_weights` without generating synthetic bounding boxes or fabricated training metrics.',
      '',
    ];
    fs.mkdirSync(path.resolve(process.cwd(), 'docs'), { recursive: true });
    fs.writeFileSync(path.resolve(process.cwd(), 'docs', 'TEST_REPORT.md'), reportLines.join('\n'), 'utf-8');

    if (failedCount > 0) {
      process.exitCode = 1;
    }
  } finally {
    if (serverProc.pid) {
      try {
        if (process.platform === 'win32') serverProc.kill();
        else process.kill(-serverProc.pid, 'SIGKILL');
      } catch {
        // Ignore if already exited
      }
    }
    cleanupTestDb();
  }
  process.exit(process.exitCode ?? 0);
}

main().catch((err) => {
  console.error(err);
  cleanupTestDb();
  process.exit(1);
});
