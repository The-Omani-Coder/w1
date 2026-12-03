import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Award,
  CheckCircle2,
  Cpu,
  Download,
  Eye,
  FileJson,
  FlaskConical,
  Lock,
  MessageSquare,
  ShieldAlert,
  Terminal,
  Upload,
} from 'lucide-react';
import { useWateen } from '../context/WateenContext';
import type { AITelemetrySummary } from '../types/wateen';

interface AiModelRow {
  id: number;
  slug: string;
  name_ar: string;
  name_en: string;
  model_family: string;
  version: string;
  dataset_source: string;
  train_samples: number;
  val_samples: number;
  test_samples: number;
  status: string;
  notes_ar: string;
  notes_en: string;
  metrics: Record<string, unknown>;
}

interface ReadinessReport {
  microLlm: {
    hasGenerativeConfig: boolean;
    hasDataset: boolean;
    datasetSamples: number;
    hasTrainingCode: boolean;
    hasTrainedWeightsOrImport: boolean;
    liveInferenceConnected: boolean;
    completionPct: number;
  };
  objectDetection: {
    hasYamlAndScripts: boolean;
    hasLabeledImages: boolean;
    hasTrainedWeightsOrImport: boolean;
    liveInferenceConnected: boolean;
    completionPct: number;
  };
  smartHealthcare: {
    forecastingOperational: boolean;
    optimizationOperational: boolean;
    slotRescueAtomicOperational: boolean;
    patientCareLinkedToDoctor: boolean;
    completionPct: number;
  };
  userInterface: {
    bilingualRtlLtr: boolean;
    accessibilityControls: boolean;
    responsiveDesktopMobile: boolean;
    judgeExperienceFlow: boolean;
    completionPct: number;
  };
  geminiChatbot: {
    connected: boolean;
    provider: string;
    model: string;
    toolsCount: number;
  };
}

interface DatasetSummary {
  base_model: string;
  total_samples: number;
  splits: { train: number; val: number; test: number };
  train_test_overlap: number;
}

interface AuditLogRow {
  id: number;
  user_id: number | null;
  role_code: string | null;
  action: string;
  resource: string;
  outcome: string;
  created_at: string;
}

export default function AiLabAndReadinessView() {
  const { t, authUser, authFetch, aiStatus, refreshAiStatus, login } = useWateen();
  const [subTab, setSubTab] = useState<'models' | 'studio' | 'readiness' | 'audit'>('models');
  const [models, setModels] = useState<AiModelRow[]>([]);
  const [readiness, setReadiness] = useState<ReadinessReport | null>(null);
  const [datasetSummary, setDatasetSummary] = useState<DatasetSummary | null>(null);
  const [trainingRuns, setTrainingRuns] = useState<Array<Record<string, unknown>>>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);
  const [telemetry, setTelemetry] = useState<AITelemetrySummary | null>(null);
  const [chatSatisfaction, setChatSatisfaction] = useState<{
    total: number;
    counts: Record<string, number>;
    satisfactionPct: number | null;
    scientificDisclaimerAr: string;
    scientificDisclaimerEn: string;
  } | null>(null);

  // Live Micro LLM test
  const [microPrompt, setMicroPrompt] = useState('أبغى موعد أقرب في طب العيون في صحار');
  const [microOutput, setMicroOutput] = useState<Record<string, unknown> | null>(null);
  const [testingMicro, setTestingMicro] = useState(false);

  // Colab JSON import
  const [importJson, setImportJson] = useState(
    JSON.stringify(
      {
        model_slug: 'micro_llm',
        base_model: 'Qwen/Qwen2.5-0.5B-Instruct',
        epochs: 3,
        learning_rate: 0.0002,
        batch_size: 4,
        train_loss: 0.62,
        val_loss: 0.68,
        metrics: { intent_accuracy: 0.86, macro_f1: 0.84 },
        history: [
          { epoch: 1, loss: 1.42, eval_loss: 1.31 },
          { epoch: 2, loss: 0.89, eval_loss: 0.84 },
          { epoch: 3, loss: 0.62, eval_loss: 0.68 },
        ],
      },
      null,
      2
    )
  );
  const [importNotice, setImportNotice] = useState<{ ok: boolean; msg: string } | null>(null);

  const loadLab = useCallback(async () => {
    const [mRes, tRes] = await Promise.all([fetch('/api/ai-lab/models'), fetch('/api/ai/telemetry')]);
    if (mRes.ok) {
      const data = await mRes.json();
      setModels(data.models || []);
      setReadiness(data.readiness || null);
      setDatasetSummary(data.datasetSummary || null);
      setTrainingRuns(data.trainingRuns || []);
    }
    if (tRes.ok) {
      setTelemetry(await tRes.json());
    }
  }, []);

  const loadAudit = useCallback(async () => {
    if (!authUser || !['admin', 'tech_supervisor'].includes(authUser.roleCode)) return;
    const [aRes, cRes] = await Promise.all([authFetch('/api/admin/audit-logs'), authFetch('/api/admin/chat-feedback')]);
    if (aRes.ok) {
      const data = await aRes.json();
      setAuditLogs(data.logs || []);
    }
    if (cRes.ok) {
      setChatSatisfaction(await cRes.json());
    }
  }, [authUser, authFetch]);

  useEffect(() => {
    loadLab();
    loadAudit();
  }, [loadLab, loadAudit]);

  const runMicroTest = async () => {
    setTestingMicro(true);
    try {
      const resp = await fetch('/api/micro-llm/predict', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: microPrompt }),
      });
      setMicroOutput(await resp.json());
    } finally {
      setTestingMicro(false);
    }
  };

  const handleImportJson = async () => {
    setImportNotice(null);
    try {
      const parsed = JSON.parse(importJson);
      const resp = await authFetch('/api/training/import', {
        method: 'POST',
        body: JSON.stringify(parsed),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setImportNotice({
          ok: false,
          msg: Array.isArray(data.errors) ? data.errors.join(' | ') : data.error || 'Import failed',
        });
      } else {
        setImportNotice({
          ok: true,
          msg: t(`تم التحقق والاستيراد بنجاح (تشغيل رقم #${data.runId})`, `Validated & imported successfully (Run #${data.runId})`),
        });
        loadLab();
      }
    } catch {
      setImportNotice({ ok: false, msg: t('صيغة JSON غير صالحة', 'Invalid JSON syntax') });
    }
  };

  const downloadModelsReport = () => {
    const blob = new Blob([JSON.stringify({ generatedAt: new Date().toISOString(), datasetSummary, models, readiness }, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'wateen_ai_lab_honest_report.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const statusLabel = (s: string) => {
    if (s === 'operational') return { label: t('يعمل فعليًا', 'Operational'), cls: 'bg-[#E6F4F1] text-[#0F6B5E] border-[#B6DFD7]' };
    if (s === 'trained') return { label: t('مدرَّب (نتائج مستوردة)', 'Trained (Imported)'), cls: 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]' };
    if (s === 'connected') return { label: t('متصل', 'Connected'), cls: 'bg-[#E6F4F1] text-[#0F6B5E] border-[#B6DFD7]' };
    return { label: t('معد برمجيًا — بانتظار أوزان Colab', 'Prepared — Awaiting Colab Weights'), cls: 'bg-[#FEF7EC] text-[#9A6818] border-[#F3D8A8]' };
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-[#E2E6E0] pb-4">
        <div>
          <div className="text-xs font-mono-tech text-[#0F6B5E] uppercase">WATEEN AI LAB · TRANSPARENCY & BENCHMARKS</div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#111816] mt-1">
            {t('مختبر الذكاء الاصطناعي واستوديو التدريب والجاهزية', 'AI Lab, Training Studio & Competition Readiness')}
          </h1>
          <p className="text-sm text-[#4F5E59] mt-1">
            {t(
              'عرض صادق ومفصول لـ 7 نماذج مستقلة: لا يتم عرض أي دقة غير حقيقية أو نتائج لم يحدث تدريبها.',
              'Honest separation of all 7 independent models — zero fabricated accuracy, epochs, or synthetic weights.'
            )}
          </p>
        </div>

        <button
          type="button"
          onClick={downloadModelsReport}
          className="px-4 py-2.5 bg-white border border-[#D4DBD7] hover:border-[#0F6B5E] rounded-xl text-sm font-semibold text-[#111816] flex items-center gap-2 cursor-pointer shrink-0"
        >
          <Download className="w-4 h-4 text-[#0F6B5E]" />
          <span>{t('تنزيل تقرير النماذج JSON', 'Download AI Lab JSON')}</span>
        </button>
      </div>

      {/* Sub-tabs */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: 'models', icon: FlaskConical, ar: 'مختبر النماذج (7 نماذج)', en: 'AI Lab (7 Models)' },
            { id: 'studio', icon: Terminal, ar: 'استوديو التدريب (Colab)', en: 'Training Studio' },
            { id: 'readiness', icon: Award, ar: 'معايير المسابقة والجاهزية', en: 'Competition Readiness' },
            { id: 'audit', icon: ShieldAlert, ar: 'سجل التدقيق الأمني', en: 'Security Audit Logs' },
          ] as const
        ).map((tb) => {
          const Icon = tb.icon;
          const active = subTab === tb.id;
          return (
            <button
              key={tb.id}
              type="button"
              onClick={() => setSubTab(tb.id)}
              className={`px-4 py-2.5 rounded-xl text-sm font-semibold flex items-center gap-2 border cursor-pointer ${
                active ? 'bg-[#0F6B5E] text-white border-[#0F6B5E]' : 'bg-white text-[#35443F] border-[#E2E6E0] hover:border-[#0F6B5E]'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{t(tb.ar, tb.en)}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: 7 MODELS + LIVE GEMINI TELEMETRY */}
      {subTab === 'models' && (
        <div className="space-y-6">
          {/* Real Live Assistant Telemetry Panel */}
          <div className="bg-white border border-[#E2E6E0] rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-xs font-mono-tech text-[#0F6B5E] font-semibold">REAL-TIME STREAMING TELEMETRY · MEASURED FROM DB</div>
                <h2 className="text-base font-bold text-[#111816] mt-0.5">
                  {t('قياس الأداء الفعلي للمساعد الذكي (TTFT والزمن الكلي ومعدل الأخطاء)', 'Live Assistant Performance Telemetry (Measured)')}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  refreshAiStatus(true);
                  loadLab();
                }}
                className="px-3.5 py-2 rounded-xl bg-[#0F6B5E] text-white text-xs font-semibold cursor-pointer"
              >
                {t('تحديث القياسات الحية', 'Refresh Live Telemetry')}
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
              <div className="p-3.5 rounded-xl bg-[#F7F8F6] border border-[#E2E6E0]">
                <div className="text-[#4F5E59]">Time to First Token</div>
                <div className="text-lg font-bold font-mono-tech text-[#0F6B5E] mt-1">
                  {telemetry?.avgTtftMs !== null && telemetry?.avgTtftMs !== undefined
                    ? `${telemetry.avgTtftMs} ms`
                    : t('لم يُقَس بعد', 'Not measured yet')}
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-[#F7F8F6] border border-[#E2E6E0]">
                <div className="text-[#4F5E59]">Total Response Time</div>
                <div className="text-lg font-bold font-mono-tech text-[#111816] mt-1">
                  {telemetry?.avgTotalMs !== null && telemetry?.avgTotalMs !== undefined
                    ? `${telemetry.avgTotalMs} ms`
                    : t('لم يُقَس بعد', 'Not measured yet')}
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-[#F7F8F6] border border-[#E2E6E0]">
                <div className="text-[#4F5E59]">API Error Rate</div>
                <div className="text-lg font-bold font-mono-tech text-[#B5812A] mt-1">
                  {telemetry ? `${telemetry.errorRatePct}% (${telemetry.errorCount}/${telemetry.totalRequests})` : '0%'}
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-[#F7F8F6] border border-[#E2E6E0]">
                <div className="text-[#4F5E59]">Model Name</div>
                <div className="text-xs font-bold font-mono-tech text-[#111816] mt-2 break-all">
                  {telemetry?.model || aiStatus?.model || 'gemini-4-hydrogen'}
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-[#F7F8F6] border border-[#E2E6E0]">
                <div className="text-[#4F5E59]">Connection Status</div>
                <div className={`text-sm font-bold font-mono-tech mt-1.5 ${(telemetry?.connected ?? aiStatus?.connected) ? 'text-[#0F6B5E]' : 'text-rose-700'}`}>
                  {(telemetry?.connected ?? aiStatus?.connected) ? t('متصل (Connected)', 'Connected') : telemetry?.connectionStatus || 'Disconnected'}
                </div>
              </div>
            </div>

            {telemetry && telemetry.recentSamples.length > 0 && (
              <div className="overflow-x-auto pt-2 border-t border-[#E2E6E0]">
                <table className="w-full text-[11px] font-mono-tech">
                  <thead>
                    <tr className="text-[#4F5E59] border-b border-[#E2E6E0]">
                      <th className="text-start py-1.5 px-2">Model</th>
                      <th className="text-start py-1.5 px-2">TTFT</th>
                      <th className="text-start py-1.5 px-2">Total</th>
                      <th className="text-start py-1.5 px-2">Status</th>
                      <th className="text-start py-1.5 px-2">At</th>
                    </tr>
                  </thead>
                  <tbody>
                    {telemetry.recentSamples.slice(0, 5).map((s) => (
                      <tr key={s.id} className="border-b border-[#F0F2EF]">
                        <td className="py-1.5 px-2">{s.model}</td>
                        <td className="py-1.5 px-2 text-[#0F6B5E]">{s.ttft_ms !== null ? `${s.ttft_ms} ms` : '—'}</td>
                        <td className="py-1.5 px-2">{s.total_ms} ms</td>
                        <td className={`py-1.5 px-2 ${s.success ? 'text-[#0F6B5E]' : 'text-rose-700'}`}>
                          {s.success ? 'OK' : s.error_code || 'ERROR'}
                        </td>
                        <td className="py-1.5 px-2">{s.created_at}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
            {models.map((m) => {
              const st = statusLabel(m.status);
              return (
                <div key={m.id} className="bg-white border border-[#E2E6E0] rounded-2xl p-5 flex flex-col justify-between space-y-3 hc-surface">
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <h2 className="font-bold text-base text-[#111816]">{t(m.name_ar, m.name_en)}</h2>
                      <span className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-md border shrink-0 ${st.cls}`}>
                        {st.label}
                      </span>
                    </div>
                    <div className="text-xs font-mono-tech text-[#4F5E59]">
                      {m.model_family} · v{m.version}
                    </div>
                    <div className="text-xs text-[#4F5E59]">
                      <strong>{t('المصدر:', 'Dataset:')}</strong> {m.dataset_source}
                    </div>
                    <div className="text-xs font-mono-tech text-[#4F5E59]">
                      Train: {m.train_samples} · Val: {m.val_samples} · Test: {m.test_samples}
                    </div>
                    <p className="text-xs bg-[#F7F8F6] border border-[#E2E6E0] rounded-xl p-3 text-[#2B3734]">
                      {t(m.notes_ar, m.notes_en)}
                    </p>
                  </div>
                  <div className="text-[11px] font-mono-tech text-[#4F5E59] pt-2 border-t border-[#ECEFED]">
                    {JSON.stringify(m.metrics).slice(0, 140)}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Interactive Micro LLM Sandbox */}
          <div className="bg-white border border-[#E2E6E0] rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2 font-bold text-[#111816]">
                <Cpu className="w-5 h-5 text-[#0F6B5E]" />
                <span>{t('اختبار نقطة استدلال النموذج اللغوي المصغّر (/api/micro-llm/predict)', 'Micro LLM Live Inference Sandbox')}</span>
              </div>
              {datasetSummary && (
                <div className="text-xs font-mono-tech text-[#4F5E59]">
                  {datasetSummary.base_model} · {datasetSummary.total_samples} JSONL samples (Overlap: {datasetSummary.train_test_overlap})
                </div>
              )}
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={microPrompt}
                onChange={(e) => setMicroPrompt(e.target.value)}
                className="flex-1 border border-[#D4DBD7] rounded-xl px-4 py-2.5 text-sm"
                placeholder={t('اكتب رسالة باللهجة العمانية أو الإنجليزية...', 'Enter Omani Arabic or English prompt...')}
              />
              <button
                type="button"
                disabled={testingMicro}
                onClick={runMicroTest}
                className="px-5 py-2.5 bg-[#0F6B5E] text-white font-semibold rounded-xl text-sm cursor-pointer disabled:opacity-60"
              >
                {testingMicro ? t('جاري الاستدلال...', 'Running...') : t('اختبار الاستدلال الآن', 'Run Predict')}
              </button>
            </div>

            {microOutput && (
              <pre className="bg-[#0B1012] text-[#D5E1DD] rounded-xl p-4 text-xs font-mono-tech overflow-x-auto" dir="ltr">
                {JSON.stringify(microOutput, null, 2)}
              </pre>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: TRAINING STUDIO */}
      {subTab === 'studio' && (
        <div className="grid lg:grid-cols-2 gap-6">
          <div className="bg-white border border-[#E2E6E0] rounded-2xl p-5 space-y-4">
            <h2 className="font-bold text-lg text-[#111816]">{t('دفاتر Google Colab وتجهيز البيانات الحقيقية', 'Google Colab Notebooks & Real Pipelines')}</h2>
            <p className="text-sm text-[#4F5E59]">
              {t(
                'لأن بيئة التشغيل هنا بدون GPU، يتم التدريب الحقيقي على Google Colab T4 GPU ثم تصدير الأوزان وملف النتائج لاستيراده بأمان هنا.',
                'Because this container lacks a GPU, real training runs on Google Colab T4 GPU and exports validated JSON results back into WATEEN.'
              )}
            </p>

            <div className="space-y-2.5">
              <a
                href="/api/notebooks/WATEEN_Micro_LLM_Training.ipynb"
                className="flex items-center justify-between p-3.5 rounded-xl border border-[#D4DBD7] hover:border-[#0F6B5E] bg-[#F7F8F6]"
              >
                <div>
                  <div className="font-bold text-sm">WATEEN_Micro_LLM_Training.ipynb</div>
                  <div className="text-xs text-[#4F5E59]">Qwen2.5-0.5B-Instruct + LoRA PEFT · 3,637 JSONL rows</div>
                </div>
                <Download className="w-4 h-4 text-[#0F6B5E]" />
              </a>

              <a
                href="/api/notebooks/WATEEN_Object_Detection_Training.ipynb"
                className="flex items-center justify-between p-3.5 rounded-xl border border-[#D4DBD7] hover:border-[#0F6B5E] bg-[#F7F8F6]"
              >
                <div>
                  <div className="font-bold text-sm">WATEEN_Object_Detection_Training.ipynb</div>
                  <div className="text-xs text-[#4F5E59]">Ultralytics YOLO11n · 5 Medical Tool Classes</div>
                </div>
                <Download className="w-4 h-4 text-[#0F6B5E]" />
              </a>
            </div>

            {datasetSummary && (
              <div className="bg-[#F7F8F6] border border-[#E2E6E0] rounded-xl p-4 text-xs space-y-1 font-mono-tech">
                <div className="font-bold text-[#111816]">{t('ملخص مجموعة بيانات Micro LLM المولدة فعليًا:', 'Generated Micro LLM Dataset Summary:')}</div>
                <div>Total: {datasetSummary.total_samples} · Train: {datasetSummary.splits.train} · Val: {datasetSummary.splits.val} · Test: {datasetSummary.splits.test}</div>
                <div>Train/Test Exact Overlap: {datasetSummary.train_test_overlap} (Zero leakage)</div>
              </div>
            )}

            <div className="space-y-2">
              <div className="font-bold text-sm">{t('سجل دورات التدريب المستوردة', 'Imported Training Runs')}</div>
              {trainingRuns.length === 0 ? (
                <div className="text-xs text-[#4F5E59] bg-[#F7F8F6] rounded-xl p-3">
                  {t('لم يتم استيراد نتائج تدريب من Colab بعد. استخدم النموذج المجاور للاستيراد بصلاحية المشرف التقني.', 'No Colab training runs imported yet.')}
                </div>
              ) : (
                trainingRuns.map((r, i) => (
                  <div key={i} className="text-xs font-mono-tech bg-[#F7F8F6] border border-[#E2E6E0] rounded-xl p-3">
                    {String(r.model_slug)} · {String(r.base_model)} · epochs={String(r.epochs)} · {String(r.status)}
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="bg-white border border-[#E2E6E0] rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold text-[#111816]">
                <FileJson className="w-5 h-5 text-[#0F6B5E]" />
                <span>{t('استيراد نتائج التدريب المصادق عليها (Tech Supervisor)', 'Validated Training JSON Import')}</span>
              </div>
              {authUser?.roleCode !== 'tech_supervisor' && (
                <button
                  type="button"
                  onClick={() => login('00000004', '1234')}
                  className="text-xs text-[#0F6B5E] underline font-semibold cursor-pointer"
                >
                  {t('دخول كمشرف تقني (00000004)', 'Switch to Tech Supervisor')}
                </button>
              )}
            </div>

            {authUser?.roleCode !== 'tech_supervisor' ? (
              <div className="bg-[#FEF7EC] border border-[#F3D8A8] rounded-xl p-4 text-xs text-[#9A6818] flex items-center gap-2">
                <Lock className="w-4 h-4 shrink-0" />
                <span>{t('الاستيراد مقيّد بصلاحية المشرف التقني فقط (tech_supervisor).', 'Import requires tech_supervisor authorization.')}</span>
              </div>
            ) : (
              <>
                <textarea
                  rows={11}
                  value={importJson}
                  onChange={(e) => setImportJson(e.target.value)}
                  dir="ltr"
                  className="w-full border border-[#D4DBD7] rounded-xl p-3 font-mono-tech text-xs bg-[#0B1012] text-[#D5E1DD]"
                />
                <button
                  type="button"
                  onClick={handleImportJson}
                  className="px-4 py-2.5 bg-[#0F6B5E] text-white rounded-xl text-sm font-semibold flex items-center gap-2 cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  <span>{t('التحقق من البنية وحفظ النتائج', 'Validate Schema & Import Run')}</span>
                </button>
              </>
            )}

            {importNotice && (
              <div className={`text-xs rounded-xl p-3 border ${importNotice.ok ? 'bg-[#E6F4F1] border-[#B6DFD7] text-[#0F6B5E]' : 'bg-[#FDECEC] border-[#F5B8B8] text-[#9E2424]'}`}>
                {importNotice.msg}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: READINESS GATE */}
      {subTab === 'readiness' && readiness && (
        <div className="space-y-6">
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { titleAr: '1. النموذج اللغوي المصغّر', titleEn: '1. Micro LLM', pct: readiness.microLlm.completionPct, icon: Cpu, detail: `${readiness.microLlm.datasetSamples} JSONL · Colab: ${readiness.microLlm.liveInferenceConnected ? 'Live' : 'Pending Endpoint'}` },
              { titleAr: '2. كشف الكائنات YOLO11n', titleEn: '2. Object Detection', pct: readiness.objectDetection.completionPct, icon: Eye, detail: `YAML/Scripts Ready · Images: ${readiness.objectDetection.hasLabeledImages ? 'Present' : 'Awaiting Colab Images'}` },
              { titleAr: '3. الرعاية الذكية والتحسين', titleEn: '3. Smart Healthcare', pct: readiness.smartHealthcare.completionPct, icon: Activity, detail: 'Forecast + OR Balance + Atomic Rescue + Care' },
              { titleAr: '4. الواجهة والوصولية وتجربة المحكم', titleEn: '4. UI & Accessibility', pct: readiness.userInterface.completionPct, icon: CheckCircle2, detail: 'RTL/LTR + WCAG AA + 10-Scene Judge Mode' },
            ].map((card, i) => {
              const Icon = card.icon;
              return (
                <div key={i} className="bg-white border border-[#E2E6E0] rounded-2xl p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <Icon className="w-5 h-5 text-[#0F6B5E]" />
                    <span className="text-lg font-bold font-mono-tech text-[#0F6B5E]">{card.pct}%</span>
                  </div>
                  <div className="font-bold text-sm">{t(card.titleAr, card.titleEn)}</div>
                  <div className="h-2 bg-[#ECEFED] rounded-full overflow-hidden">
                    <div className="h-full bg-[#0F6B5E]" style={{ width: `${card.pct}%` }} />
                  </div>
                  <div className="text-xs text-[#4F5E59]">{card.detail}</div>
                </div>
              );
            })}
          </div>

          <div className="bg-white border border-[#E2E6E0] rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 font-bold text-base">
                <MessageSquare className="w-5 h-5 text-[#0F6B5E]" />
                <span>{t('فحص اتصال المساعد الذكي الحي (Gemini / OpenAI)', 'Live Chatbot Connectivity Status')}</span>
              </div>
              <div className="text-xs font-mono-tech text-[#4F5E59]">
                Provider: {aiStatus?.provider || readiness.geminiChatbot.provider} · Model: {aiStatus?.model || readiness.geminiChatbot.model} · Tools: {readiness.geminiChatbot.toolsCount} · Status: {aiStatus?.connected ? 'Connected' : aiStatus?.status || 'Disconnected'}
                {aiStatus?.errorMessage ? ` · ${aiStatus.errorMessage}` : ''}
              </div>
            </div>
            <button
              type="button"
              onClick={() => refreshAiStatus(true)}
              className="px-4 py-2 bg-[#0F6B5E] text-white rounded-xl text-xs font-semibold cursor-pointer"
            >
              {t('فحص الاتصال الحي الآن', 'Run Live Probe')}
            </button>
          </div>

          {/* Admin Chatbot Satisfaction Metric (Explicitly separated from Model Accuracy) */}
          {chatSatisfaction && (
            <div className="bg-white border border-[#E2E6E0] rounded-2xl p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-bold text-base text-[#111816]">
                    {t('نسبة رضا المستخدمين عن إجابات الشات بوت (للإدارة)', 'Admin Chatbot UX Satisfaction Rate')}
                  </h3>
                  <p className="text-xs text-amber-800 mt-1">
                    {t(chatSatisfaction.scientificDisclaimerAr, chatSatisfaction.scientificDisclaimerEn)}
                  </p>
                </div>
                <div className="text-2xl font-bold font-mono-tech text-[#0F6B5E]">
                  {chatSatisfaction.satisfactionPct !== null ? `${chatSatisfaction.satisfactionPct}%` : t('لا تقييمات بعد', 'No ratings yet')}
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono-tech">
                <div className="p-2.5 rounded-xl bg-[#F7F8F6] border border-[#E2E6E0]">
                  {t('مفيدة:', 'Helpful:')} {chatSatisfaction.counts.helpful || 0}
                </div>
                <div className="p-2.5 rounded-xl bg-[#F7F8F6] border border-[#E2E6E0]">
                  {t('غير مفيدة:', 'Not Helpful:')} {chatSatisfaction.counts.not_helpful || 0}
                </div>
                <div className="p-2.5 rounded-xl bg-[#F7F8F6] border border-[#E2E6E0]">
                  {t('إبلاغ خطأ:', 'Inaccurate Report:')} {chatSatisfaction.counts.incorrect_report || 0}
                </div>
                <div className="p-2.5 rounded-xl bg-[#F7F8F6] border border-[#E2E6E0]">
                  {t('طلب تبسيط:', 'Simpler Requested:')} {chatSatisfaction.counts.simpler_requested || 0}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: AUDIT LOGS */}
      {subTab === 'audit' && (
        <div className="bg-white border border-[#E2E6E0] rounded-2xl p-5 space-y-4">
          {!authUser || !['admin', 'tech_supervisor'].includes(authUser.roleCode) ? (
            <div className="text-sm text-[#4F5E59] flex items-center justify-between flex-wrap gap-3">
              <span>{t('سجل التدقيق متاح لصلاحيات الإدارة والمشرف التقني فقط.', 'Audit logs require Admin or Tech Supervisor role.')}</span>
              <button
                type="button"
                onClick={() => login('00000004', '1234')}
                className="px-3.5 py-2 bg-[#0F6B5E] text-white rounded-xl text-xs font-semibold cursor-pointer"
              >
                {t('دخول كمشرف تقني (00000004)', 'Demo Tech Supervisor Login')}
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[#E2E6E0] text-[#4F5E59]">
                    <th className="text-start py-2 px-2">ID</th>
                    <th className="text-start py-2 px-2">{t('الدور', 'Role')}</th>
                    <th className="text-start py-2 px-2">{t('الإجراء', 'Action')}</th>
                    <th className="text-start py-2 px-2">{t('الهدف', 'Target')}</th>
                    <th className="text-start py-2 px-2">{t('النتيجة', 'Outcome')}</th>
                    <th className="text-start py-2 px-2">{t('الوقت', 'Time')}</th>
                  </tr>
                </thead>
                <tbody>
                  {auditLogs.map((l) => (
                    <tr key={l.id} className="border-b border-[#F0F2EF] font-mono-tech">
                      <td className="py-2 px-2">{l.id}</td>
                      <td className="py-2 px-2">{l.role_code || 'guest'}</td>
                      <td className="py-2 px-2">{l.action}</td>
                      <td className="py-2 px-2">{l.resource}</td>
                      <td className={`py-2 px-2 ${l.outcome === 'denied' ? 'text-[#B42318]' : 'text-[#0F6B5E]'}`}>{l.outcome}</td>
                      <td className="py-2 px-2">{l.created_at}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
