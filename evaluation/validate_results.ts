export interface ImportedTrainingResult {
  model_slug: 'micro_llm' | 'object_detection';
  base_model: string;
  epochs: number;
  learning_rate: number;
  batch_size: number;
  train_loss?: number;
  val_loss?: number;
  metrics: Record<string, unknown>;
  history?: Array<{ epoch?: number; loss?: number; eval_loss?: number }>;
}

export function validateImportedTrainingJson(payload: unknown): {
  valid: boolean;
  errors: string[];
  data?: ImportedTrainingResult;
} {
  const errors: string[] = [];
  if (!payload || typeof payload !== 'object') {
    return { valid: false, errors: ['Payload must be a JSON object'] };
  }
  const obj = payload as Record<string, unknown>;
  if (obj.model_slug !== 'micro_llm' && obj.model_slug !== 'object_detection') {
    errors.push('model_slug must be "micro_llm" or "object_detection"');
  }
  if (typeof obj.base_model !== 'string' || obj.base_model.trim().length < 3) {
    errors.push('base_model string is required');
  }
  if (typeof obj.epochs !== 'number' || obj.epochs <= 0 || obj.epochs > 500) {
    errors.push('epochs must be a positive number (1..500)');
  }
  if (typeof obj.learning_rate !== 'number' || obj.learning_rate <= 0 || obj.learning_rate > 1) {
    errors.push('learning_rate must be a valid positive number (0..1)');
  }
  if (typeof obj.batch_size !== 'number' || obj.batch_size <= 0) {
    errors.push('batch_size must be a positive number');
  }
  if (!obj.metrics || typeof obj.metrics !== 'object') {
    errors.push('metrics object is required');
  } else {
    const m = obj.metrics as Record<string, unknown>;
    if (obj.model_slug === 'micro_llm') {
      if (typeof m.intent_accuracy !== 'number' || typeof m.macro_f1 !== 'number') {
        errors.push('micro_llm metrics must include numeric intent_accuracy and macro_f1');
      }
    }
    if (obj.model_slug === 'object_detection') {
      if (typeof m.mAP50 !== 'number' || typeof m.precision !== 'number' || typeof m.recall !== 'number') {
        errors.push('object_detection metrics must include numeric mAP50, precision, and recall');
      }
    }
  }

  if (errors.length > 0) return { valid: false, errors };
  return { valid: true, errors: [], data: obj as unknown as ImportedTrainingResult };
}
