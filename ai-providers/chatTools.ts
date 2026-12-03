import { Type, type FunctionDeclaration } from '@google/genai';
import type { AuthUser } from '../backend/auth.js';
import { logAudit } from '../backend/auth.js';
import { getDb } from '../database/db.js';
import { retrieveKnowledgeRAG } from '../knowledge-base/knowledgeRag.js';

export const CHAT_FUNCTION_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'searchHospitals',
    description: 'Search verified North Al Batinah hospitals and polyclinics by wilayat or specialty.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        wilayat: { type: Type.STRING, description: 'Wilayat name in Arabic or English, e.g. صحار, Sohar, صحم, Saham, السويق' },
        specialty: { type: Type.STRING, description: 'Specialty code or name, e.g. ophthalmology, عيون, cardiology' },
      },
    },
  },
  {
    name: 'searchSpecialties',
    description: 'List available medical specialties in the WATEEN North Al Batinah network.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING, description: 'Optional specialty keyword in Arabic or English' },
      },
    },
  },
  {
    name: 'getMyAppointments',
    description: 'Get the currently signed-in patient appointments from the database.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        status: { type: Type.STRING, description: 'Optional status filter: scheduled, confirmed, all' },
      },
    },
  },
  {
    name: 'findEarlierAppointments',
    description: 'Search for earlier open or rescued appointment slots for a specialty or current appointment.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        specialty: { type: Type.STRING, description: 'Specialty code or Arabic/English name (e.g. ophthalmology or عيون)' },
        beforeDate: { type: Type.STRING, description: 'Optional YYYY-MM-DD upper bound date' },
      },
    },
  },
  {
    name: 'getDoctorAvailability',
    description: 'Check doctors and their working schedules in North Al Batinah demo clinics.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        specialty: { type: Type.STRING, description: 'Optional specialty filter' },
        hospitalCode: { type: Type.STRING, description: 'Optional hospital code like SOHAR_HOSP or SOHAR_POLY' },
      },
    },
  },
  {
    name: 'getAvailableSlots',
    description: 'List open appointment slots filterable by date, hospital, or specialty.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        specialty: { type: Type.STRING, description: 'Specialty code or name' },
        date: { type: Type.STRING, description: 'Optional YYYY-MM-DD date or relative keyword: today, tomorrow' },
      },
    },
  },
  {
    name: 'getAuthorizedFamilyAppointments',
    description: 'Retrieve appointments ONLY for family members who have approved FamilyPermissions consent for the signed-in user.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        relationQuery: { type: Type.STRING, description: 'Optional relation keyword such as الوالدة, mother, الابن, son' },
      },
    },
  },
  {
    name: 'getRecoveryPlan',
    description: 'Retrieve the physician-authored waiting care or post-discharge recovery plan for the signed-in patient.',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: 'getMedicationSchedule',
    description: 'Retrieve prescribed medication schedule for the signed-in patient or authorized family member (read-only).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        includeFamily: { type: Type.BOOLEAN, description: 'Whether to include consent-authorized family members' },
      },
    },
  },
  {
    name: 'getMedicalDeviceInformation',
    description: 'Retrieve educational guidance from verified WHO/MOH knowledge sources about a home medical device.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        deviceQuery: { type: Type.STRING, description: 'Device name in Arabic or English, e.g. جهاز قياس الضغط, pulse oximeter, thermometer' },
      },
      required: ['deviceQuery'],
    },
  },
  {
    name: 'createAppointmentChangeRequest',
    description: 'Create a pending appointment change request (advance, postpone, cancel, transfer) that ALWAYS requires explicit user confirmation before execution.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        appointmentId: { type: Type.NUMBER, description: 'The patient appointment ID to modify' },
        requestType: { type: Type.STRING, description: 'One of: advance, postpone, cancel, transfer' },
        targetSlotId: { type: Type.NUMBER, description: 'Optional target AvailableSlots ID when advancing/transferring' },
        reason: { type: Type.STRING, description: 'Brief reason stated by the user' },
      },
      required: ['appointmentId', 'requestType'],
    },
  },
];

function matchSpecialtyKeyword(input?: string): string | null {
  if (!input) return null;
  const q = input.toLowerCase();
  if (q.includes('عيون') || q.includes('ophth') || q.includes('eye')) return 'ophthalmology';
  if (q.includes('قلب') || q.includes('cardio') || q.includes('heart')) return 'cardiology';
  if (q.includes('باطن') || q.includes('internal')) return 'internal_medicine';
  if (q.includes('أطفال') || q.includes('اطفال') || q.includes('pediat') || q.includes('child')) return 'pediatrics';
  if (q.includes('أسرة') || q.includes('اسرة') || q.includes('family')) return 'family_medicine';
  if (q.includes('عظام') || q.includes('ortho')) return 'orthopedics';
  return input;
}

export async function executeChatTool(
  name: string,
  args: Record<string, unknown>,
  authUser?: AuthUser
): Promise<Record<string, unknown>> {
  const db = getDb();
  logAudit(authUser?.id ?? null, authUser?.roleCode ?? 'guest', `CHAT_TOOL:${name}`, 'chat_tools', 'success', { args });

  switch (name) {
    case 'searchHospitals': {
      const wilayat = String(args.wilayat || '').toLowerCase();
      const spec = matchSpecialtyKeyword(args.specialty ? String(args.specialty) : undefined);
      const rows = db.prepare('SELECT * FROM Hospitals').all() as Array<Record<string, unknown>>;
      const filtered = rows.filter((h) => {
        const wMatch =
          !wilayat ||
          String(h.wilayat_ar).toLowerCase().includes(wilayat) ||
          String(h.wilayat_en).toLowerCase().includes(wilayat) ||
          String(h.name_ar).toLowerCase().includes(wilayat) ||
          String(h.name_en).toLowerCase().includes(wilayat);
        const sMatch = !spec || String(h.specialties_json).toLowerCase().includes(spec.toLowerCase());
        return wMatch && sMatch;
      });
      return {
        source: 'WATEEN North Al Batinah Directory (MOH Public Reference)',
        count: filtered.length,
        hospitals: filtered.map((h) => ({
          code: h.code,
          name_ar: h.name_ar,
          name_en: h.name_en,
          wilayat_ar: h.wilayat_ar,
          wilayat_en: h.wilayat_en,
          official_phone: h.official_phone,
          official_email: h.official_email,
          working_hours_ar: h.working_hours_ar,
          working_hours_en: h.working_hours_en,
          specialties: JSON.parse(String(h.specialties_json)),
        })),
      };
    }

    case 'searchSpecialties': {
      const q = String(args.query || '').toLowerCase();
      const rows = db.prepare('SELECT * FROM Specialties').all() as Array<Record<string, unknown>>;
      const filtered = q
        ? rows.filter(
            (s) =>
              String(s.code).toLowerCase().includes(q) ||
              String(s.name_ar).toLowerCase().includes(q) ||
              String(s.name_en).toLowerCase().includes(q)
          )
        : rows;
      return { specialties: filtered };
    }

    case 'getMyAppointments': {
      if (!authUser?.patientId) {
        return {
          authRequired: true,
          message_ar: 'يرجى تسجيل الدخول بحساب المريض لعرض مواعيدك الشخصية.',
          message_en: 'Please sign in with a patient account to view personal appointments.',
        };
      }
      const rows = db
        .prepare(
          `SELECT a.id, a.appointment_date, a.appointment_time, a.status, a.priority_level,
                  a.attendance_confirmed, a.wait_days_from_booking, a.distance_km,
                  h.name_ar as hospital_ar, h.name_en as hospital_en,
                  s.name_ar as specialty_ar, s.name_en as specialty_en,
                  d.name_ar as doctor_ar, d.name_en as doctor_en
           FROM Appointments a
           JOIN Hospitals h ON a.hospital_id = h.id
           JOIN Specialties s ON a.specialty_id = s.id
           JOIN Doctors d ON a.doctor_id = d.id
           WHERE a.patient_id = ? AND a.status IN ('scheduled', 'confirmed')
           ORDER BY a.appointment_date ASC`
        )
        .all(authUser.patientId);
      return { appointments: rows, isSyntheticDemo: true };
    }

    case 'findEarlierAppointments': {
      const spec = matchSpecialtyKeyword(args.specialty ? String(args.specialty) : undefined);
      const beforeDate = args.beforeDate ? String(args.beforeDate) : null;
      const rows = db
        .prepare(
          `SELECT sl.id as slot_id, sl.slot_date, sl.slot_time, sl.source,
                  h.code as hospital_code, h.name_ar as hospital_ar, h.name_en as hospital_en, h.wilayat_ar,
                  s.code as specialty_code, s.name_ar as specialty_ar, s.name_en as specialty_en,
                  d.name_ar as doctor_ar, d.name_en as doctor_en
           FROM AvailableSlots sl
           JOIN Hospitals h ON sl.hospital_id = h.id
           JOIN Specialties s ON sl.specialty_id = s.id
           JOIN Doctors d ON sl.doctor_id = d.id
           WHERE sl.status = 'open'
             AND (? IS NULL OR s.code = ?)
             AND (? IS NULL OR sl.slot_date < ?)
           ORDER BY sl.slot_date ASC, sl.slot_time ASC
           LIMIT 8`
        )
        .all(spec, spec, beforeDate, beforeDate);

      let offers: unknown[] = [];
      if (authUser?.patientId) {
        offers = db
          .prepare(
            `SELECT ao.id as offer_id, ao.slot_id, ao.days_saved, ao.distance_delta_km, ao.reason_ar, ao.reason_en,
                    sl.slot_date, sl.slot_time, h.name_ar as hospital_ar, h.name_en as hospital_en
             FROM AppointmentOffers ao
             JOIN AvailableSlots sl ON ao.slot_id = sl.id
             JOIN Hospitals h ON sl.hospital_id = h.id
             WHERE ao.patient_id = ? AND ao.status = 'pending'`
          )
          .all(authUser.patientId);
      }
      return { earlierSlots: rows, pendingRescueOffers: offers, isSyntheticDemo: true };
    }

    case 'getDoctorAvailability': {
      const spec = matchSpecialtyKeyword(args.specialty ? String(args.specialty) : undefined);
      const hospCode = args.hospitalCode ? String(args.hospitalCode) : null;
      const rows = db
        .prepare(
          `SELECT d.id, d.name_ar, d.name_en, d.title_ar, d.title_en, d.is_available, d.is_synthetic,
                  h.name_ar as hospital_ar, h.name_en as hospital_en,
                  s.name_ar as specialty_ar, s.name_en as specialty_en
           FROM Doctors d
           JOIN Hospitals h ON d.hospital_id = h.id
           JOIN Specialties s ON d.specialty_id = s.id
           WHERE (? IS NULL OR s.code = ?)
             AND (? IS NULL OR h.code = ?)`
        )
        .all(spec, spec, hospCode, hospCode);
      return { doctors: rows, note: 'Synthetic demo doctor profiles' };
    }

    case 'getAvailableSlots': {
      const spec = matchSpecialtyKeyword(args.specialty ? String(args.specialty) : undefined);
      let dateFilter: string | null = args.date ? String(args.date) : null;
      if (dateFilter === 'today') dateFilter = new Date().toISOString().slice(0, 10);
      if (dateFilter === 'tomorrow') {
        const t = new Date();
        t.setUTCDate(t.getUTCDate() + 1);
        dateFilter = t.toISOString().slice(0, 10);
      }
      const rows = db
        .prepare(
          `SELECT sl.id as slot_id, sl.slot_date, sl.slot_time, sl.source,
                  h.name_ar as hospital_ar, h.name_en as hospital_en,
                  s.name_ar as specialty_ar, s.name_en as specialty_en,
                  d.name_ar as doctor_ar, d.name_en as doctor_en
           FROM AvailableSlots sl
           JOIN Hospitals h ON sl.hospital_id = h.id
           JOIN Specialties s ON sl.specialty_id = s.id
           JOIN Doctors d ON sl.doctor_id = d.id
           WHERE sl.status = 'open'
             AND (? IS NULL OR s.code = ?)
             AND (? IS NULL OR sl.slot_date = ?)
           ORDER BY sl.slot_date ASC LIMIT 10`
        )
        .all(spec, spec, dateFilter, dateFilter);
      return { slots: rows };
    }

    case 'getAuthorizedFamilyAppointments': {
      if (!authUser) {
        return {
          authRequired: true,
          message_ar: 'يلزم تسجيل الدخول للتحقق من تفويض الأسرة.',
          message_en: 'Sign in required to verify family consent authorization.',
        };
      }
      const q = String(args.relationQuery || '').toLowerCase();
      const familyRows = db
        .prepare(
          `SELECT fp.member_patient_id, fp.relationship_ar, fp.relationship_en, fp.care_category, fp.scope_json,
                  u.full_name_ar, u.full_name_en
           FROM FamilyPermissions fp
           JOIN Patients p ON fp.member_patient_id = p.id
           JOIN Users u ON p.user_id = u.id
           WHERE fp.guardian_user_id = ? AND fp.consent_status = 'approved'`
        )
        .all(authUser.id) as Array<Record<string, unknown>>;

      const matched = q
        ? familyRows.filter(
            (f) =>
              String(f.relationship_ar).toLowerCase().includes(q) ||
              String(f.relationship_en).toLowerCase().includes(q) ||
              String(f.full_name_ar).toLowerCase().includes(q) ||
              String(f.full_name_en).toLowerCase().includes(q)
          )
        : familyRows;

      const results = matched.map((member) => {
        const appts = db
          .prepare(
            `SELECT a.id, a.appointment_date, a.appointment_time, a.status,
                    h.name_ar as hospital_ar, h.name_en as hospital_en,
                    s.name_ar as specialty_ar, s.name_en as specialty_en
             FROM Appointments a
             JOIN Hospitals h ON a.hospital_id = h.id
             JOIN Specialties s ON a.specialty_id = s.id
             WHERE a.patient_id = ? AND a.status IN ('scheduled', 'confirmed')`
          )
          .all(Number(member.member_patient_id));
        return {
          memberNameAr: member.full_name_ar,
          memberNameEn: member.full_name_en,
          relationshipAr: member.relationship_ar,
          relationshipEn: member.relationship_en,
          appointments: appts,
        };
      });
      return { authorizedFamilyMembers: results };
    }

    case 'getRecoveryPlan': {
      if (!authUser?.patientId) {
        return { authRequired: true, message_ar: 'يلزم تسجيل الدخول بحساب المريض.' };
      }
      const plans = db
        .prepare(
          `SELECT rp.*, d.name_ar as doctor_ar, d.name_en as doctor_en
           FROM RecoveryPlans rp
           JOIN Doctors d ON rp.doctor_id = d.id
           WHERE rp.patient_id = ? AND rp.is_active = 1`
        )
        .all(authUser.patientId);
      return { recoveryPlans: plans };
    }

    case 'getMedicationSchedule': {
      if (!authUser?.patientId) {
        return { authRequired: true, message_ar: 'يلزم تسجيل الدخول بحساب المريض.' };
      }
      const selfMeds = db.prepare('SELECT * FROM Medications WHERE patient_id = ?').all(authUser.patientId);
      let familyMeds: unknown[] = [];
      if (args.includeFamily) {
        familyMeds = db
          .prepare(
            `SELECT m.*, u.full_name_ar as member_name_ar
             FROM Medications m
             JOIN FamilyPermissions fp ON fp.member_patient_id = m.patient_id
             JOIN Patients p ON p.id = m.patient_id
             JOIN Users u ON p.user_id = u.id
             WHERE fp.guardian_user_id = ? AND fp.consent_status = 'approved'`
          )
          .all(authUser.id);
      }
      return {
        note: 'Prescribed medication log only — AI cannot prescribe or alter dosages.',
        medications: selfMeds,
        authorizedFamilyMedications: familyMeds,
      };
    }

    case 'getMedicalDeviceInformation': {
      const q = String(args.deviceQuery || '');
      const articles = retrieveKnowledgeRAG(q, 2);
      return {
        educationalOnly: true,
        disclaimer_ar: 'معلومات توعوية عامة ولا تغني عن استشارة الطبيب.',
        articles,
      };
    }

    case 'createAppointmentChangeRequest': {
      if (!authUser?.patientId) {
        return { authRequired: true, message_ar: 'يلزم تسجيل الدخول لإنشاء طلب تعديل موعد.' };
      }
      const appointmentId = Number(args.appointmentId);
      const requestType = String(args.requestType || 'advance');
      const targetSlotId = args.targetSlotId ? Number(args.targetSlotId) : null;
      const reason = String(args.reason || 'طلب عبر المساعد الذكي وتين');

      const appt = db
        .prepare('SELECT id, appointment_date, appointment_time, hospital_id FROM Appointments WHERE id = ? AND patient_id = ?')
        .get(appointmentId, authUser.patientId) as Record<string, unknown> | undefined;

      if (!appt) {
        return {
          error: 'Appointment not found or does not belong to signed-in patient',
          error_ar: 'لم يتم العثور على الموعد ضمن مواعيدك المصرح بها.',
        };
      }

      const validTypes = ['advance', 'postpone', 'cancel', 'transfer'];
      const safeType = validTypes.includes(requestType) ? requestType : 'advance';

      const res = db
        .prepare(
          `INSERT INTO AppointmentChangeRequests (appointment_id, patient_id, request_type, target_slot_id, reason, status, created_via)
           VALUES (?, ?, ?, ?, ?, 'awaiting_confirmation', 'chatbot')`
        )
        .run(appointmentId, authUser.patientId, safeType, targetSlotId, reason);

      return {
        requiresUserConfirmation: true,
        changeRequestId: Number(res.lastInsertRowid),
        appointmentId,
        requestType: safeType,
        targetSlotId,
        status: 'awaiting_confirmation',
        summary_ar: `تم تجهيز مسودة طلب (${safeType}) للموعد رقم #${appointmentId}. لن يتم تنفيذ التعديل إلا بعد ضغطك على زر «تأكيد الطلب».`,
        summary_en: `Prepared pending (${safeType}) request #${res.lastInsertRowid} for appointment #${appointmentId}. Explicit user confirmation is required before modifying the appointment.`,
      };
    }

    default:
      return { error: `Unknown tool: ${name}` };
  }
}
