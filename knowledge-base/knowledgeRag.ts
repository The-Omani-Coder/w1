import { getDb } from '../database/db.js';

export interface KnowledgeArticle {
  id: number;
  slug: string;
  category: string;
  title_ar: string;
  title_en: string;
  summary_ar: string;
  summary_en: string;
  guidance_ar: string;
  guidance_en: string;
  safety_note_ar: string;
  safety_note_en: string;
  source_org: string;
  source_url: string;
}

const SYNONYMS: Record<string, string[]> = {
  blood_pressure_monitor: ['ضغط', 'ضغط الدم', 'blood pressure', 'bp', 'cuff', 'سوار', 'hypertension'],
  digital_thermometer: ['حرارة', 'ميزان', 'thermometer', 'fever', 'حمى', 'سخونة', 'temperature'],
  glucose_meter: ['سكر', 'السكري', 'جلوكوز', 'glucose', 'diabetes', 'glucometer', 'شريط'],
  pulse_oximeter: ['أكسجين', 'اكسجين', 'نبض', 'oximeter', 'spo2', 'pulse', 'تشبع'],
  stethoscope: ['سماعة', 'stethoscope', 'قلب', 'رئة', 'auscultation'],
  appointment_adherence: ['موعد', 'مواعيد', 'تأكيد', 'إلغاء', 'انتظار', 'appointment', 'cancel', 'waitlist'],
};

export function retrieveKnowledgeRAG(query: string, limit = 3): KnowledgeArticle[] {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM KnowledgeSources').all() as unknown as KnowledgeArticle[];
  const q = query.toLowerCase().trim();
  if (!q) return rows.slice(0, limit);

  const tokens = q.split(/[\s،,.;:!?/]+/).filter((t) => t.length > 1);
  const scored = rows.map((row) => {
    const haystack = [
      row.slug,
      row.category,
      row.title_ar,
      row.title_en,
      row.summary_ar,
      row.summary_en,
      row.guidance_ar,
      row.guidance_en,
    ]
      .join(' ')
      .toLowerCase();

    let score = 0;
    for (const token of tokens) {
      if (haystack.includes(token)) score += 3;
    }
    const synList = SYNONYMS[row.slug] || [];
    for (const syn of synList) {
      if (q.includes(syn.toLowerCase())) score += 5;
    }
    return { row, score };
  });

  scored.sort((a, b) => b.score - a.score);
  const matched = scored.filter((s) => s.score > 0).slice(0, limit).map((s) => s.row);
  return matched.length > 0 ? matched : rows.slice(0, limit);
}
