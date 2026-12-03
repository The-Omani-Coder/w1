export type Lang = 'ar' | 'en';

export type RoleCode = 'patient' | 'doctor' | 'admin' | 'tech_supervisor';

export type ActiveView = 'home' | 'care' | 'ai' | 'command' | 'lab' | 'voice' | 'about' | 'experience';

export interface AuthUser {
  id: number;
  civilId: string;
  fullNameAr: string;
  fullNameEn: string;
  roleCode: RoleCode;
  roleNameAr?: string;
  roleNameEn?: string;
  wilayat: string;
  isDemo: boolean;
  patientId?: number | null;
  doctorId?: number | null;
}

export interface Hospital {
  id: number;
  code: string;
  name_ar: string;
  name_en: string;
  wilayat_ar: string;
  wilayat_en: string;
  facility_type: string;
  latitude: number;
  longitude: number;
  official_phone: string;
  official_email: string;
  working_hours_ar: string;
  working_hours_en: string;
  services_ar: string;
  services_en: string;
  specialties: string[];
  directory_source: string;
  schedule_source: string;
}

export interface AIStatus {
  provider: 'gemini' | 'openai';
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

export interface AITelemetrySummary {
  model: string;
  provider: string;
  connectionStatus: string;
  connected: boolean;
  totalRequests: number;
  errorCount: number;
  errorRatePct: number;
  avgTtftMs: number | null;
  avgTotalMs: number | null;
  lastSample: {
    provider: string;
    model: string;
    ttft_ms: number | null;
    total_ms: number;
    success: number;
    error_code?: string | null;
    created_at: string;
  } | null;
  recentSamples: Array<{
    id: number;
    provider: string;
    model: string;
    ttft_ms: number | null;
    total_ms: number;
    success: number;
    error_code?: string | null;
    used_tools_count: number;
    created_at: string;
  }>;
}
