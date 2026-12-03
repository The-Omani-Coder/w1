import { getDb } from '../database/db.js';
import { logAudit } from './auth.js';

export interface RescueAcceptanceResult {
  success: boolean;
  conflict?: boolean;
  messageAr: string;
  messageEn: string;
  daysSaved?: number;
  newAppointmentId?: number;
  slotDate?: string;
  slotTime?: string;
}

/**
 * Atomically accepts an AppointmentOffer inside a SQLite BEGIN IMMEDIATE transaction.
 * Prevents double-booking even if two concurrent users attempt to claim the same rescued slot.
 */
export function acceptRescueOfferAtomic(offerId: number, patientId: number, actorUserId: number): RescueAcceptanceResult {
  const db = getDb();
  db.exec('BEGIN IMMEDIATE');
  try {
    const offer = db
      .prepare(
        `SELECT ao.*, sl.status as slot_status, sl.hospital_id, sl.specialty_id, sl.doctor_id, sl.slot_date, sl.slot_time
         FROM AppointmentOffers ao
         JOIN AvailableSlots sl ON ao.slot_id = sl.id
         WHERE ao.id = ?`
      )
      .get(offerId) as
      | {
          id: number;
          slot_id: number;
          patient_id: number;
          previous_appointment_id: number | null;
          days_saved: number;
          status: string;
          expires_at: string;
          slot_status: string;
          hospital_id: number;
          specialty_id: number;
          doctor_id: number;
          slot_date: string;
          slot_time: string;
        }
      | undefined;

    if (!offer) {
      db.exec('ROLLBACK');
      return { success: false, messageAr: 'العرض غير موجود.', messageEn: 'Offer not found.' };
    }

    if (offer.patient_id !== patientId) {
      db.exec('ROLLBACK');
      return { success: false, messageAr: 'هذا العرض مخصص لمستفيد آخر.', messageEn: 'This offer belongs to another patient.' };
    }

    if (offer.status !== 'pending' || offer.slot_status !== 'open') {
      db.exec('ROLLBACK');
      return {
        success: false,
        conflict: true,
        messageAr: 'عذرًا، تم حجز هذا الموعد بالفعل أو انتهت صلاحية العرض (منع الحجز المزدوج).',
        messageEn: 'Slot was already claimed by another user or offer is no longer open (double-booking prevented).',
      };
    }

    if (new Date(offer.expires_at).getTime() < Date.now()) {
      db.prepare(`UPDATE AppointmentOffers SET status = 'expired' WHERE id = ?`).run(offerId);
      db.exec('COMMIT');
      return {
        success: false,
        conflict: true,
        messageAr: 'انتهت مهلة قبول العرض وتم تمريره للمريض التالي في القائمة.',
        messageEn: 'Offer window expired; escalated to next eligible patient.',
      };
    }

    // 1. Mark slot as booked ONLY if still open
    const slotUpdate = db
      .prepare(`UPDATE AvailableSlots SET status = 'booked' WHERE id = ? AND status = 'open'`)
      .run(offer.slot_id);
    if (slotUpdate.changes !== 1) {
      db.exec('ROLLBACK');
      return {
        success: false,
        conflict: true,
        messageAr: 'تم حجز الموعد في نفس اللحظة من مستفيد آخر.',
        messageEn: 'Concurrent claim conflict: slot already taken.',
      };
    }

    // 2. Calculate actual days saved from recorded dates
    let actualDaysSaved = offer.days_saved;
    let prevDate: string | null = null;
    if (offer.previous_appointment_id) {
      const prevAppt = db
        .prepare(`SELECT appointment_date FROM Appointments WHERE id = ? AND patient_id = ?`)
        .get(offer.previous_appointment_id, patientId) as { appointment_date: string } | undefined;
      if (prevAppt) {
        prevDate = prevAppt.appointment_date;
        const diffMs = new Date(prevAppt.appointment_date + 'T00:00:00Z').getTime() - new Date(offer.slot_date + 'T00:00:00Z').getTime();
        actualDaysSaved = Math.max(0, Math.round(diffMs / 86400000));
        // Cancel original appointment ONLY AFTER slot is locked!
        db.prepare(`UPDATE Appointments SET status = 'rescheduled' WHERE id = ?`).run(offer.previous_appointment_id);
      }
    }

    const waitFromNow = Math.max(1, Math.round((new Date(offer.slot_date + 'T00:00:00Z').getTime() - Date.now()) / 86400000));

    // 3. Insert confirmed new appointment (protected by unique index idx_appointments_unique_active_slot)
    const ins = db
      .prepare(
        `INSERT INTO Appointments (patient_id, hospital_id, specialty_id, doctor_id, slot_id, appointment_date, appointment_time, status, priority_level, attendance_confirmed, distance_km, wait_days_from_booking, reminder_confirmed, notes_synthetic)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'confirmed', 'priority', 1, 6.2, ?, 1, 'تم الحجز عبر محرك إنقاذ المواعيد الملغاة WATEEN Slot Rescue')`
      )
      .run(patientId, offer.hospital_id, offer.specialty_id, offer.doctor_id, offer.slot_id, offer.slot_date, offer.slot_time, waitFromNow);

    const newAppointmentId = Number(ins.lastInsertRowid);

    // 4. Mark offer accepted & competing offers on same slot taken_by_other
    db.prepare(`UPDATE AppointmentOffers SET status = 'accepted', responded_at = datetime('now'), days_saved = ? WHERE id = ?`).run(
      actualDaysSaved,
      offerId
    );
    db.prepare(`UPDATE AppointmentOffers SET status = 'taken_by_other' WHERE slot_id = ? AND id != ? AND status = 'pending'`).run(
      offer.slot_id,
      offerId
    );
    db.prepare(`UPDATE WaitingLists SET status = 'matched' WHERE patient_id = ? AND specialty_id = ? AND status IN ('waiting', 'offered')`).run(
      patientId,
      offer.specialty_id
    );

    db.prepare(
      `INSERT INTO AppointmentHistory (appointment_id, action, old_date, new_date, new_hospital_id, actor_user_id, details)
       VALUES (?, 'SLOT_RESCUED', ?, ?, ?, ?, ?)`
    ).run(newAppointmentId, prevDate, offer.slot_date, offer.hospital_id, actorUserId, `Saved ${actualDaysSaved} days`);

    db.exec('COMMIT');
    logAudit(actorUserId, 'patient', 'SLOT_RESCUE_ACCEPTED', `offer:${offerId}`, 'success', {
      newAppointmentId,
      daysSaved: actualDaysSaved,
    });

    return {
      success: true,
      messageAr: `تم تأكيد الموعد البديل بنجاح وتوفير ${actualDaysSaved} يومًا من الانتظار.`,
      messageEn: `Rescued slot confirmed! Saved ${actualDaysSaved} waiting days.`,
      daysSaved: actualDaysSaved,
      newAppointmentId,
      slotDate: offer.slot_date,
      slotTime: offer.slot_time,
    };
  } catch (err: unknown) {
    db.exec('ROLLBACK');
    const msg = err instanceof Error ? err.message : 'Transaction failed';
    return {
      success: false,
      conflict: msg.includes('UNIQUE'),
      messageAr: msg.includes('UNIQUE')
        ? 'تم منع الحجز المزدوج تلقائيًا عبر قيد قاعدة البيانات.'
        : `تعذر إتمام العملية: ${msg}`,
      messageEn: msg,
    };
  }
}

/**
 * Direct atomic slot booking (used to test concurrent double-booking prevention between two users).
 */
export function bookOpenSlotAtomic(
  slotId: number,
  patientId: number,
  actorUserId: number
): RescueAcceptanceResult {
  const db = getDb();
  db.exec('BEGIN IMMEDIATE');
  try {
    const slot = db.prepare(`SELECT * FROM AvailableSlots WHERE id = ?`).get(slotId) as
      | {
          id: number;
          hospital_id: number;
          specialty_id: number;
          doctor_id: number;
          slot_date: string;
          slot_time: string;
          status: string;
        }
      | undefined;

    if (!slot || slot.status !== 'open') {
      db.exec('ROLLBACK');
      return {
        success: false,
        conflict: true,
        messageAr: 'الموعد غير متاح أو محجوز مسبقًا (منع الحجز المزدوج).',
        messageEn: 'Slot is not open or already booked (double-booking prevented).',
      };
    }

    db.prepare(`UPDATE AvailableSlots SET status = 'booked' WHERE id = ? AND status = 'open'`).run(slotId);
    const waitDays = Math.max(0, Math.round((new Date(slot.slot_date + 'T00:00:00Z').getTime() - Date.now()) / 86400000));
    const ins = db
      .prepare(
        `INSERT INTO Appointments (patient_id, hospital_id, specialty_id, doctor_id, slot_id, appointment_date, appointment_time, status, priority_level, attendance_confirmed, distance_km, wait_days_from_booking, reminder_confirmed, notes_synthetic)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'confirmed', 'routine', 1, 10.0, ?, 1, 'حجز مباشر عبر منصة وتين')`
      )
      .run(patientId, slot.hospital_id, slot.specialty_id, slot.doctor_id, slot.id, slot.slot_date, slot.slot_time, waitDays);

    db.exec('COMMIT');
    logAudit(actorUserId, 'patient', 'SLOT_BOOKED', `slot:${slotId}`, 'success', {
      appointmentId: Number(ins.lastInsertRowid),
    });
    return {
      success: true,
      messageAr: 'تم حجز الموعد بنجاح.',
      messageEn: 'Appointment booked successfully.',
      newAppointmentId: Number(ins.lastInsertRowid),
      slotDate: slot.slot_date,
      slotTime: slot.slot_time,
    };
  } catch (err: unknown) {
    db.exec('ROLLBACK');
    return {
      success: false,
      conflict: true,
      messageAr: 'تعذر الحجز: تم منع التعارض عبر المعاملة الذرية.',
      messageEn: err instanceof Error ? err.message : 'Double-booking prevented',
    };
  }
}

/**
 * Cancels an existing appointment, converts it into an open rescued slot,
 * and creates a timed offer for the highest-priority eligible waiting-list patient.
 */
export function cancelAndTriggerSlotRescue(appointmentId: number, patientId: number, actorUserId: number) {
  const db = getDb();
  db.exec('BEGIN IMMEDIATE');
  try {
    const appt = db
      .prepare(`SELECT * FROM Appointments WHERE id = ? AND patient_id = ? AND status IN ('scheduled', 'confirmed')`)
      .get(appointmentId, patientId) as
      | {
          id: number;
          hospital_id: number;
          specialty_id: number;
          doctor_id: number;
          slot_id: number | null;
          appointment_date: string;
          appointment_time: string;
        }
      | undefined;

    if (!appt) {
      db.exec('ROLLBACK');
      return { success: false, messageAr: 'الموعد غير موجود أو ملغى مسبقًا.' };
    }

    db.prepare(`UPDATE Appointments SET status = 'cancelled' WHERE id = ?`).run(appointmentId);

    let rescuedSlotId = appt.slot_id;
    if (rescuedSlotId) {
      db.prepare(`UPDATE AvailableSlots SET status = 'open', source = 'rescued_cancellation' WHERE id = ?`).run(rescuedSlotId);
    } else {
      const existingSlot = db
        .prepare(`SELECT id FROM AvailableSlots WHERE doctor_id = ? AND slot_date = ? AND slot_time = ?`)
        .get(appt.doctor_id, appt.appointment_date, appt.appointment_time) as { id: number } | undefined;
      if (existingSlot) {
        rescuedSlotId = existingSlot.id;
        db.prepare(`UPDATE AvailableSlots SET status = 'open', source = 'rescued_cancellation' WHERE id = ?`).run(rescuedSlotId);
      } else {
        const insSlot = db
          .prepare(
            `INSERT INTO AvailableSlots (hospital_id, specialty_id, doctor_id, slot_date, slot_time, status, source)
             VALUES (?, ?, ?, ?, ?, 'open', 'rescued_cancellation')`
          )
          .run(appt.hospital_id, appt.specialty_id, appt.doctor_id, appt.appointment_date, appt.appointment_time);
        rescuedSlotId = Number(insSlot.lastInsertRowid);
      }
    }

    // Match next eligible patient in WaitingLists
    const nextWaiter = db
      .prepare(
        `SELECT wl.*, p.user_id as waiter_user_id
         FROM WaitingLists wl
         JOIN Patients p ON wl.patient_id = p.id
         WHERE wl.specialty_id = ? AND wl.referral_eligible = 1 AND wl.status = 'waiting' AND wl.patient_id != ?
         ORDER BY wl.priority_score DESC, wl.joined_at ASC
         LIMIT 1`
      )
      .get(appt.specialty_id, patientId) as
      | { id: number; patient_id: number; waiter_user_id: number; current_appointment_id: number | null }
      | undefined;

    let offerCreatedId: number | null = null;
    if (nextWaiter && rescuedSlotId) {
      const expiresAt = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
      const offerRes = db
        .prepare(
          `INSERT INTO AppointmentOffers (slot_id, patient_id, previous_appointment_id, days_saved, distance_delta_km, reason_ar, reason_en, status, expires_at)
           VALUES (?, ?, ?, 14, 0, ?, ?, 'pending', ?)`
        )
        .run(
          rescuedSlotId,
          nextWaiter.patient_id,
          nextWaiter.current_appointment_id,
          'موعد ملغى تم إنقاذه تلقائيًا وطرحه لأولوية قائمة الانتظار.',
          'Rescued cancellation slot automatically offered to top eligible waitlist patient.',
          expiresAt
        );
      offerCreatedId = Number(offerRes.lastInsertRowid);
      db.prepare(`UPDATE WaitingLists SET status = 'offered' WHERE id = ?`).run(nextWaiter.id);
      db.prepare(
        `INSERT INTO Notifications (user_id, category, title_ar, title_en, body_ar, body_en)
         VALUES (?, 'slot_rescue', 'تم إنقاذ موعد أقرب لك', 'Rescued Slot Offered', 'توفر موعد ملغى في نفس التخصص، يمكنك قبوله قبل انتهاء المهلة.', 'A cancelled slot is now available for your specialty.')`
      ).run(nextWaiter.waiter_user_id);
    }

    db.prepare(
      `INSERT INTO AppointmentHistory (appointment_id, action, old_date, actor_user_id, details)
       VALUES (?, 'CANCELLED_AND_RESCUED', ?, ?, ?)`
    ).run(appointmentId, appt.appointment_date, actorUserId, `Rescued slot #${rescuedSlotId}`);

    db.exec('COMMIT');
    return {
      success: true,
      rescuedSlotId,
      offerCreatedId,
      messageAr: nextWaiter
        ? 'تم إلغاء الموعد وإتاحة الفترة فورًا لأول مريض مؤهل في قائمة الانتظار.'
        : 'تم إلغاء الموعد وتحويل الفترة إلى قائمة المواعيد المتاحة.',
    };
  } catch (err: unknown) {
    db.exec('ROLLBACK');
    return { success: false, messageAr: err instanceof Error ? err.message : 'Error cancelling appointment' };
  }
}
