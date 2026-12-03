import type { DatabaseSync } from 'node:sqlite';

export function createSchema(db: DatabaseSync): void {
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;

    CREATE TABLE IF NOT EXISTS Roles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name_ar TEXT NOT NULL,
      name_en TEXT NOT NULL,
      permissions_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS Users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      civil_id TEXT NOT NULL UNIQUE,
      full_name_ar TEXT NOT NULL,
      full_name_en TEXT NOT NULL,
      role_id INTEGER NOT NULL,
      password_hash TEXT NOT NULL,
      password_salt TEXT NOT NULL,
      wilayat TEXT NOT NULL DEFAULT 'Sohar',
      phone_masked TEXT NOT NULL DEFAULT '9XXXX000',
      is_demo INTEGER NOT NULL DEFAULT 1,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (role_id) REFERENCES Roles(id)
    );

    CREATE TABLE IF NOT EXISTS Sessions (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      role_code TEXT NOT NULL,
      demo_session_tag TEXT,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES Users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS Patients (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL UNIQUE,
      mrn_synthetic TEXT NOT NULL UNIQUE,
      age INTEGER NOT NULL,
      gender TEXT NOT NULL,
      mobility_need TEXT NOT NULL DEFAULT 'none',
      preferred_wilayat TEXT NOT NULL DEFAULT 'Sohar',
      chronic_summary_synthetic TEXT NOT NULL DEFAULT '',
      no_show_count INTEGER NOT NULL DEFAULT 0,
      completed_visits_count INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (user_id) REFERENCES Users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS Specialties (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name_ar TEXT NOT NULL,
      name_en TEXT NOT NULL,
      category_ar TEXT NOT NULL,
      category_en TEXT NOT NULL,
      avg_consult_minutes INTEGER NOT NULL DEFAULT 20
    );

    CREATE TABLE IF NOT EXISTS Hospitals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name_ar TEXT NOT NULL,
      name_en TEXT NOT NULL,
      wilayat_ar TEXT NOT NULL,
      wilayat_en TEXT NOT NULL,
      facility_type TEXT NOT NULL,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      official_phone TEXT NOT NULL,
      official_email TEXT NOT NULL,
      working_hours_ar TEXT NOT NULL,
      working_hours_en TEXT NOT NULL,
      services_ar TEXT NOT NULL,
      services_en TEXT NOT NULL,
      specialties_json TEXT NOT NULL,
      directory_source TEXT NOT NULL,
      schedule_source TEXT NOT NULL DEFAULT 'SYNTHETIC_DEMO'
    );

    CREATE TABLE IF NOT EXISTS Doctors (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER UNIQUE,
      hospital_id INTEGER NOT NULL,
      specialty_id INTEGER NOT NULL,
      name_ar TEXT NOT NULL,
      name_en TEXT NOT NULL,
      title_ar TEXT NOT NULL,
      title_en TEXT NOT NULL,
      is_synthetic INTEGER NOT NULL DEFAULT 1,
      is_available INTEGER NOT NULL DEFAULT 1,
      FOREIGN KEY (user_id) REFERENCES Users(id) ON DELETE SET NULL,
      FOREIGN KEY (hospital_id) REFERENCES Hospitals(id),
      FOREIGN KEY (specialty_id) REFERENCES Specialties(id)
    );

    CREATE TABLE IF NOT EXISTS DoctorSchedules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      doctor_id INTEGER NOT NULL,
      hospital_id INTEGER NOT NULL,
      day_of_week INTEGER NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      max_slots INTEGER NOT NULL DEFAULT 14,
      FOREIGN KEY (doctor_id) REFERENCES Doctors(id) ON DELETE CASCADE,
      FOREIGN KEY (hospital_id) REFERENCES Hospitals(id)
    );

    CREATE TABLE IF NOT EXISTS ClinicCapacity (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      hospital_id INTEGER NOT NULL,
      specialty_id INTEGER NOT NULL,
      record_date TEXT NOT NULL,
      day_of_week INTEGER NOT NULL,
      shift TEXT NOT NULL,
      doctors_count INTEGER NOT NULL,
      total_capacity INTEGER NOT NULL,
      booked_count INTEGER NOT NULL,
      cancellations_count INTEGER NOT NULL,
      no_shows_count INTEGER NOT NULL,
      waitlist_count INTEGER NOT NULL,
      avg_wait_days REAL NOT NULL,
      is_historical INTEGER NOT NULL DEFAULT 1,
      FOREIGN KEY (hospital_id) REFERENCES Hospitals(id),
      FOREIGN KEY (specialty_id) REFERENCES Specialties(id),
      UNIQUE(hospital_id, specialty_id, record_date, shift)
    );

    CREATE TABLE IF NOT EXISTS AvailableSlots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      hospital_id INTEGER NOT NULL,
      specialty_id INTEGER NOT NULL,
      doctor_id INTEGER NOT NULL,
      slot_date TEXT NOT NULL,
      slot_time TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'held', 'booked', 'cancelled')),
      source TEXT NOT NULL DEFAULT 'regular' CHECK(source IN ('regular', 'rescued_cancellation', 'balanced_transfer')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (hospital_id) REFERENCES Hospitals(id),
      FOREIGN KEY (specialty_id) REFERENCES Specialties(id),
      FOREIGN KEY (doctor_id) REFERENCES Doctors(id),
      UNIQUE(doctor_id, slot_date, slot_time)
    );

    CREATE TABLE IF NOT EXISTS Appointments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      patient_id INTEGER NOT NULL,
      hospital_id INTEGER NOT NULL,
      specialty_id INTEGER NOT NULL,
      doctor_id INTEGER NOT NULL,
      slot_id INTEGER,
      appointment_date TEXT NOT NULL,
      appointment_time TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'scheduled' CHECK(status IN ('scheduled', 'confirmed', 'completed', 'cancelled', 'no_show', 'rescheduled')),
      priority_level TEXT NOT NULL DEFAULT 'routine' CHECK(priority_level IN ('routine', 'priority', 'urgent_review')),
      attendance_confirmed INTEGER NOT NULL DEFAULT 0,
      distance_km REAL NOT NULL DEFAULT 12.0,
      wait_days_from_booking INTEGER NOT NULL DEFAULT 14,
      reminder_confirmed INTEGER NOT NULL DEFAULT 0,
      notes_synthetic TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (patient_id) REFERENCES Patients(id) ON DELETE CASCADE,
      FOREIGN KEY (hospital_id) REFERENCES Hospitals(id),
      FOREIGN KEY (specialty_id) REFERENCES Specialties(id),
      FOREIGN KEY (doctor_id) REFERENCES Doctors(id),
      FOREIGN KEY (slot_id) REFERENCES AvailableSlots(id)
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_appointments_unique_active_slot
      ON Appointments(slot_id)
      WHERE slot_id IS NOT NULL AND status IN ('scheduled', 'confirmed');

    CREATE TABLE IF NOT EXISTS WaitingLists (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      patient_id INTEGER NOT NULL,
      specialty_id INTEGER NOT NULL,
      preferred_hospital_id INTEGER,
      current_appointment_id INTEGER,
      referral_eligible INTEGER NOT NULL DEFAULT 1,
      priority_score INTEGER NOT NULL DEFAULT 50,
      max_distance_km REAL NOT NULL DEFAULT 45.0,
      joined_at TEXT NOT NULL DEFAULT (datetime('now')),
      status TEXT NOT NULL DEFAULT 'waiting' CHECK(status IN ('waiting', 'offered', 'matched', 'removed')),
      FOREIGN KEY (patient_id) REFERENCES Patients(id) ON DELETE CASCADE,
      FOREIGN KEY (specialty_id) REFERENCES Specialties(id),
      FOREIGN KEY (preferred_hospital_id) REFERENCES Hospitals(id),
      FOREIGN KEY (current_appointment_id) REFERENCES Appointments(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS AppointmentOffers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slot_id INTEGER NOT NULL,
      patient_id INTEGER NOT NULL,
      previous_appointment_id INTEGER,
      days_saved INTEGER NOT NULL DEFAULT 0,
      distance_delta_km REAL NOT NULL DEFAULT 0,
      reason_ar TEXT NOT NULL,
      reason_en TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'accepted', 'declined', 'expired', 'taken_by_other')),
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      responded_at TEXT,
      FOREIGN KEY (slot_id) REFERENCES AvailableSlots(id) ON DELETE CASCADE,
      FOREIGN KEY (patient_id) REFERENCES Patients(id) ON DELETE CASCADE,
      FOREIGN KEY (previous_appointment_id) REFERENCES Appointments(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS AppointmentChangeRequests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      appointment_id INTEGER NOT NULL,
      patient_id INTEGER NOT NULL,
      request_type TEXT NOT NULL CHECK(request_type IN ('advance', 'postpone', 'cancel', 'transfer')),
      target_slot_id INTEGER,
      reason TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'awaiting_confirmation' CHECK(status IN ('awaiting_confirmation', 'confirmed', 'rejected', 'executed')),
      created_via TEXT NOT NULL DEFAULT 'ui',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (appointment_id) REFERENCES Appointments(id) ON DELETE CASCADE,
      FOREIGN KEY (patient_id) REFERENCES Patients(id) ON DELETE CASCADE,
      FOREIGN KEY (target_slot_id) REFERENCES AvailableSlots(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS AppointmentHistory (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      appointment_id INTEGER NOT NULL,
      action TEXT NOT NULL,
      old_date TEXT,
      new_date TEXT,
      old_hospital_id INTEGER,
      new_hospital_id INTEGER,
      actor_user_id INTEGER,
      details TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (appointment_id) REFERENCES Appointments(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS Forecasts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      hospital_id INTEGER NOT NULL,
      specialty_id INTEGER NOT NULL,
      forecast_date TEXT NOT NULL,
      model_name TEXT NOT NULL,
      predicted_demand REAL NOT NULL,
      predicted_occupancy_pct REAL NOT NULL,
      estimated_wait_days REAL NOT NULL,
      mae REAL NOT NULL,
      rmse REAL NOT NULL,
      r2 REAL NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (hospital_id) REFERENCES Hospitals(id),
      FOREIGN KEY (specialty_id) REFERENCES Specialties(id)
    );

    CREATE TABLE IF NOT EXISTS OptimizationRuns (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      specialty_id INTEGER,
      run_by_user_id INTEGER,
      avg_wait_before_days REAL NOT NULL,
      avg_wait_after_days REAL NOT NULL,
      transfers_proposed INTEGER NOT NULL,
      utilization_before_pct REAL NOT NULL,
      utilization_after_pct REAL NOT NULL,
      constraint_violations INTEGER NOT NULL DEFAULT 0,
      proposals_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'proposed' CHECK(status IN ('proposed', 'approved', 'rejected')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS RecoveryPlans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      patient_id INTEGER NOT NULL,
      doctor_id INTEGER NOT NULL,
      plan_type TEXT NOT NULL CHECK(plan_type IN ('waiting_care', 'post_discharge')),
      title_ar TEXT NOT NULL,
      title_en TEXT NOT NULL,
      instructions_ar TEXT NOT NULL,
      instructions_en TEXT NOT NULL,
      questions_json TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (patient_id) REFERENCES Patients(id) ON DELETE CASCADE,
      FOREIGN KEY (doctor_id) REFERENCES Doctors(id)
    );

    CREATE TABLE IF NOT EXISTS RecoveryResponses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      plan_id INTEGER NOT NULL,
      patient_id INTEGER NOT NULL,
      feeling_score INTEGER NOT NULL,
      pain_level INTEGER NOT NULL DEFAULT 0,
      symptom_changed INTEGER NOT NULL DEFAULT 0,
      following_instructions INTEGER NOT NULL DEFAULT 1,
      needs_contact INTEGER NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      triage_flag TEXT NOT NULL DEFAULT 'routine' CHECK(triage_flag IN ('routine', 'review_suggested')),
      doctor_reviewed INTEGER NOT NULL DEFAULT 0,
      doctor_decision TEXT NOT NULL DEFAULT 'pending' CHECK(doctor_decision IN ('pending', 'acknowledged', 'priority_updated', 'contacted')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (plan_id) REFERENCES RecoveryPlans(id) ON DELETE CASCADE,
      FOREIGN KEY (patient_id) REFERENCES Patients(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS MedicalReports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      patient_id INTEGER NOT NULL,
      report_type TEXT NOT NULL CHECK(report_type IN ('lab', 'radiology', 'visit', 'doctor_note', 'uploaded_demo')),
      title_ar TEXT NOT NULL,
      title_en TEXT NOT NULL,
      summary_ar TEXT NOT NULL,
      summary_en TEXT NOT NULL,
      file_name TEXT,
      report_date TEXT NOT NULL,
      is_synthetic INTEGER NOT NULL DEFAULT 1,
      FOREIGN KEY (patient_id) REFERENCES Patients(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS Medications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      patient_id INTEGER NOT NULL,
      name_ar TEXT NOT NULL,
      name_en TEXT NOT NULL,
      dosage TEXT NOT NULL,
      schedule_time TEXT NOT NULL,
      instructions_ar TEXT NOT NULL,
      instructions_en TEXT NOT NULL,
      adherence_status TEXT NOT NULL DEFAULT 'taken' CHECK(adherence_status IN ('taken', 'pending', 'missed')),
      prescribed_by_doctor TEXT NOT NULL,
      reminder_enabled INTEGER NOT NULL DEFAULT 1,
      FOREIGN KEY (patient_id) REFERENCES Patients(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS FamilyPermissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guardian_user_id INTEGER NOT NULL,
      member_patient_id INTEGER NOT NULL,
      relationship_ar TEXT NOT NULL,
      relationship_en TEXT NOT NULL,
      care_category TEXT NOT NULL CHECK(care_category IN ('child', 'elderly', 'disability', 'authorized_adult')),
      scope_json TEXT NOT NULL,
      consent_status TEXT NOT NULL DEFAULT 'approved' CHECK(consent_status IN ('approved', 'revoked', 'pending')),
      consent_granted_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (guardian_user_id) REFERENCES Users(id) ON DELETE CASCADE,
      FOREIGN KEY (member_patient_id) REFERENCES Patients(id) ON DELETE CASCADE,
      UNIQUE(guardian_user_id, member_patient_id)
    );

    CREATE TABLE IF NOT EXISTS Notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      category TEXT NOT NULL,
      title_ar TEXT NOT NULL,
      title_en TEXT NOT NULL,
      body_ar TEXT NOT NULL,
      body_en TEXT NOT NULL,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES Users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS ChatSessions (
      id TEXT PRIMARY KEY,
      user_id INTEGER,
      title TEXT NOT NULL,
      provider TEXT NOT NULL DEFAULT 'gemini',
      messages_json TEXT NOT NULL DEFAULT '[]',
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS KnowledgeSources (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      category TEXT NOT NULL,
      title_ar TEXT NOT NULL,
      title_en TEXT NOT NULL,
      summary_ar TEXT NOT NULL,
      summary_en TEXT NOT NULL,
      guidance_ar TEXT NOT NULL,
      guidance_en TEXT NOT NULL,
      safety_note_ar TEXT NOT NULL,
      safety_note_en TEXT NOT NULL,
      source_org TEXT NOT NULL,
      source_url TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS AIModels (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name_ar TEXT NOT NULL,
      name_en TEXT NOT NULL,
      model_family TEXT NOT NULL,
      status TEXT NOT NULL,
      version TEXT NOT NULL,
      dataset_source TEXT NOT NULL,
      train_samples INTEGER NOT NULL DEFAULT 0,
      val_samples INTEGER NOT NULL DEFAULT 0,
      test_samples INTEGER NOT NULL DEFAULT 0,
      metrics_json TEXT NOT NULL,
      notes_ar TEXT NOT NULL,
      notes_en TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS TrainingRuns (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      model_slug TEXT NOT NULL,
      run_source TEXT NOT NULL,
      base_model TEXT NOT NULL,
      epochs INTEGER NOT NULL,
      learning_rate REAL NOT NULL,
      batch_size INTEGER NOT NULL,
      status TEXT NOT NULL,
      config_json TEXT NOT NULL,
      imported_metrics_json TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS TrainingMetrics (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      training_run_id INTEGER NOT NULL,
      epoch INTEGER NOT NULL,
      train_loss REAL,
      val_loss REAL,
      metric_name TEXT NOT NULL,
      metric_value REAL NOT NULL,
      FOREIGN KEY (training_run_id) REFERENCES TrainingRuns(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS VisionDetections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      detected_class TEXT NOT NULL,
      confidence REAL,
      backend_used TEXT NOT NULL,
      bbox_json TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS AuditLogs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      role_code TEXT,
      action TEXT NOT NULL,
      resource TEXT NOT NULL,
      outcome TEXT NOT NULL,
      details_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS UserFeedback (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      is_anonymous INTEGER NOT NULL DEFAULT 1,
      display_name TEXT NOT NULL DEFAULT 'مستخدم مجهول',
      star_rating INTEGER NOT NULL CHECK(star_rating BETWEEN 1 AND 5),
      emoji_mood TEXT NOT NULL DEFAULT 'neutral',
      category TEXT NOT NULL,
      ease_score INTEGER NOT NULL DEFAULT 5 CHECK(ease_score BETWEEN 1 AND 5),
      speed_score INTEGER NOT NULL DEFAULT 5 CHECK(speed_score BETWEEN 1 AND 5),
      design_score INTEGER NOT NULL DEFAULT 5 CHECK(design_score BETWEEN 1 AND 5),
      clarity_score INTEGER NOT NULL DEFAULT 5 CHECK(clarity_score BETWEEN 1 AND 5),
      suggestion_text TEXT NOT NULL DEFAULT '',
      issue_text TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'جديدة' CHECK(status IN ('جديدة', 'قيد المراجعة', 'تمت المعالجة', 'أضيفت إلى خطة التطوير')),
      ai_sentiment TEXT CHECK(ai_sentiment IN ('positive', 'neutral', 'negative') OR ai_sentiment IS NULL),
      ai_topic TEXT,
      ai_summary TEXT,
      user_consent_publish INTEGER NOT NULL DEFAULT 0,
      is_approved_public INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS VoiceAiSummaries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      total_analyzed INTEGER NOT NULL,
      top_issues_json TEXT NOT NULL DEFAULT '[]',
      recurring_keywords_json TEXT NOT NULL DEFAULT '[]',
      top_liked_services_json TEXT NOT NULL DEFAULT '[]',
      improvement_suggestions_json TEXT NOT NULL DEFAULT '[]',
      summary_ar TEXT NOT NULL,
      summary_en TEXT NOT NULL,
      model_used TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ChatFeedback (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT NOT NULL,
      user_id INTEGER,
      message_index INTEGER NOT NULL,
      prompt_snippet TEXT NOT NULL DEFAULT '',
      response_snippet TEXT NOT NULL DEFAULT '',
      rating TEXT NOT NULL CHECK(rating IN ('helpful', 'not_helpful', 'incorrect_report', 'simpler_requested')),
      details TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS AITelemetryLogs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      provider TEXT NOT NULL,
      model TEXT NOT NULL,
      ttft_ms INTEGER,
      total_ms INTEGER NOT NULL,
      success INTEGER NOT NULL,
      error_code TEXT,
      error_message TEXT,
      used_tools_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
}
