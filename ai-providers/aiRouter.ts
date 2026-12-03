export interface MicroLlmPrediction {
  connected: boolean;
  source: 'wateen_micro_llm_endpoint' | 'not_connected';
  modelName: string;
  isTrainedWateenModel: boolean;
  latencyMs: number | null;
  prediction: {
    intent: string;
    action?: string;
    specialty?: string;
    date?: string;
    language?: string;
    rawOutput?: string;
  } | null;
  baselineComparator?: {
    label: string;
    note_ar: string;
    note_en: string;
    intent: string;
    action?: string;
    specialty?: string;
    date?: string;
  };
  errorMessage?: string;
}

/**
 * Deterministic rule-based baseline comparator — explicitly NOT a generative Micro LLM.
 * Used only as a side-by-side comparison baseline when MICRO_LLM_ENDPOINT is offline.
 */
function deterministicBaselineIntent(text: string): NonNullable<MicroLlmPrediction['baselineComparator']> {
  const q = text.toLowerCase();
  const isEn = /^[a-z0-9\s.,?!']+$/i.test(text.trim());
  const base = {
    label: 'Deterministic Rule Baseline (Not Generative Micro LLM)',
    note_ar: 'هذا ناتج خط أساس برمجي للمقارنة فقط وليس استدلال نموذج لغوي توليدي مدرب.',
    note_en: 'Deterministic keyword baseline for comparison only — NOT the trained generative Micro LLM.',
  };

  if (q.includes('أقدم') || q.includes('اقدم') || q.includes('أقرب') || q.includes('اقرب') || q.includes('earlier') || q.includes('reschedule')) {
    return { ...base, intent: 'reschedule_appointment', action: 'search_earlier_slots' };
  }
  if (q.includes('الوالدة') || q.includes('أمي') || q.includes('ابني') || q.includes('أسرتي') || q.includes('family') || q.includes('mother')) {
    return { ...base, intent: 'family_appointment', action: 'open_authorized_family_profile' };
  }
  if (q.includes('عيون') || q.includes('ophth')) {
    return { ...base, intent: 'hospital_search', specialty: 'ophthalmology' };
  }
  if (q.includes('قلب') || q.includes('cardio')) {
    return { ...base, intent: 'hospital_search', specialty: 'cardiology' };
  }
  if (q.includes('جهاز') || q.includes('ضغط') || q.includes('oximeter') || q.includes('thermometer') || q.includes('حرارة')) {
    return { ...base, intent: 'device_guidance', action: 'open_vision_or_knowledge' };
  }
  if (q.includes('باكر') || q.includes('غدا') || q.includes('غدًا') || q.includes('tomorrow') || q.includes('appointment')) {
    return { ...base, intent: 'appointment_lookup', date: q.includes('باكر') || q.includes('tomorrow') ? 'tomorrow' : 'upcoming' };
  }
  if (q.includes('ألم') || q.includes('تعب') || q.includes('symptom') || q.includes('pain')) {
    return { ...base, intent: 'care_followup', action: 'open_waiting_care' };
  }
  return { ...base, intent: isEn ? 'general_navigation' : 'general_health_inquiry', action: 'route_to_gemini_chat' };
}

export async function predictWithMicroLLM(inputText: string): Promise<MicroLlmPrediction> {
  const endpoint = process.env.MICRO_LLM_ENDPOINT?.trim();
  const baselineComparator = deterministicBaselineIntent(inputText);

  if (!endpoint) {
    return {
      connected: false,
      source: 'not_connected',
      modelName: 'Qwen2.5-0.5B-Instruct + WATEEN LoRA (External Colab/FastAPI)',
      isTrainedWateenModel: false,
      latencyMs: null,
      prediction: null,
      baselineComparator,
      errorMessage:
        'MICRO_LLM_ENDPOINT is not configured. Run micro-llm/serve_micro_llm.py (with Colab-trained LoRA weights) and set MICRO_LLM_ENDPOINT to enable live generative Micro LLM inference.',
    };
  }

  const start = Date.now();
  try {
    const resp = await fetch(`${endpoint.replace(/\/$/, '')}/predict`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: inputText }),
      signal: AbortSignal.timeout(12000),
    });
    if (!resp.ok) {
      throw new Error(`Micro LLM service returned HTTP ${resp.status}`);
    }
    const data = (await resp.json()) as {
      model?: string;
      parsed?: Record<string, string>;
      raw_output?: string;
    };
    return {
      connected: true,
      source: 'wateen_micro_llm_endpoint',
      modelName: data.model || 'WATEEN-Qwen2.5-0.5B-LoRA',
      isTrainedWateenModel: true,
      latencyMs: Date.now() - start,
      prediction: {
        intent: data.parsed?.intent || 'unknown',
        action: data.parsed?.action,
        specialty: data.parsed?.specialty,
        date: data.parsed?.date,
        language: data.parsed?.language,
        rawOutput: data.raw_output,
      },
      baselineComparator,
    };
  } catch (err: unknown) {
    return {
      connected: false,
      source: 'not_connected',
      modelName: 'WATEEN-Qwen2.5-0.5B-LoRA',
      isTrainedWateenModel: false,
      latencyMs: Date.now() - start,
      prediction: null,
      baselineComparator,
      errorMessage: err instanceof Error ? err.message : 'Micro LLM inference endpoint unreachable',
    };
  }
}
