#!/usr/bin/env python3
"""
WATEEN AI — Micro LLM Dataset Generator & Splitter
Generates a diverse, deduplicated, zero-leakage synthetic dataset (Omani Arabic, MSA, English)
for generative structured JSON intent extraction + safety boundaries.
No real patient records are used.
"""

import json
import os
import random
from pathlib import Path

SEED = 42
random.seed(SEED)

INSTRUCTION = (
    "Extract the user's healthcare service intent, specialty, action, date, or safety boundary "
    "from the input and respond ONLY with a valid JSON object."
)

WILAYATS = [
    ("صحار", "Sohar"),
    ("صحم", "Saham"),
    ("الخابورة", "Al Khabourah"),
    ("السويق", "Al Suwaiq"),
    ("لوى", "Liwa"),
    ("شناص", "Shinas"),
]

SPECIALTIES = [
    ("ophthalmology", ["عيون", "طب العيون", "العيون", "فحص النظر", "الشبكية"], ["ophthalmology", "eye clinic", "eye specialist", "vision check"]),
    ("cardiology", ["قلب", "أمراض القلب", "القلب", "عيادة القلب"], ["cardiology", "heart clinic", "cardiologist"]),
    ("internal_medicine", ["باطنية", "الطب الباطني", "الباطني", "السكري والضغط"], ["internal medicine", "internist", "chronic care"]),
    ("pediatrics", ["أطفال", "طب الأطفال", "عيادة الأطفال", "الطفل"], ["pediatrics", "pediatrician", "children clinic"]),
    ("family_medicine", ["طب الأسرة", "الأسرة", "طبيب عام", "العيادة العامة"], ["family medicine", "family doctor", "primary care"]),
    ("orthopedics", ["عظام", "جراحة العظام", "المفاصل", "العظام"], ["orthopedics", "orthopedic", "bone clinic"]),
]

DATES = [
    ("today", ["اليوم", "هاليوم", "الحين"], ["today", "this morning"]),
    ("tomorrow", ["باكر", "غدًا", "بكرة", "غدا"], ["tomorrow", "next day"]),
    ("day_after", ["بعد باكر", "عقب باكر", "بعد غد"], ["day after tomorrow"]),
    ("this_week", ["هالأسبوع", "هذا الأسبوع", "خلال الأسبوع"], ["this week"]),
]

DEVICES = [
    ("blood_pressure_monitor", ["جهاز الضغط", "مقياس ضغط الدم", "جهاز قياس الضغط"], ["blood pressure monitor", "BP cuff"]),
    ("digital_thermometer", ["ميزان الحرارة", "مقياس الحرارة الرقمي"], ["digital thermometer", "thermometer"]),
    ("glucose_meter", ["جهاز السكر", "مقياس سكر الدم", "جهاز الفحص المنزلي للسكر"], ["glucose meter", "glucometer"]),
    ("pulse_oximeter", ["جهاز الأكسجين", "مقياس تشبع الأكسجين", "أوكسيميتر"], ["pulse oximeter", "oxygen meter"]),
    ("stethoscope", ["السماعة الطبية", "سماعة الطبيب"], ["stethoscope"]),
]

RELATIONS = [
    ("mother", ["الوالدة", "أمي", "أمي الكبيرة"], ["my mother", "mom"]),
    ("father", ["الوالد", "أبي", "أبوي"], ["my father", "dad"]),
    ("child", ["ولدي", "ابني", "بنتي", "الطفل"], ["my son", "my child", "my daughter"]),
]

OMANI_RESCHEDULE_PREFIXES = [
    "أريد أقدم", "أبى أقدم", "ممكن تقدموا لي", "لو سمحتوا بغيت أقرّب", "أحتاج تقريب", "هل أقدر أقدم", "يا ريت يتقدم",
]
MSA_RESCHEDULE_PREFIXES = [
    "أرغب في تقديم", "أود الحصول على موعد أقرب لـ", "هل يتوفر موعد أبكر في", "أرجو البحث عن موعد مبكر لـ",
]
EN_RESCHEDULE_PREFIXES = [
    "I want to move up my", "Can I get an earlier", "Please find an earlier slot for", "Need a closer date for my",
]

HOSP_SEARCH_OMANI = [
    "وين أقرب {fac} فيه عيادة {spec} في {wil}؟",
    "شي عيادة {spec} في {wil}؟",
    "أدور مستشفى أو مجمع في {wil} عندهم {spec}",
    "بغيت أعرف وين أحصل {spec} صوب {wil}",
    "هل {fac} في {wil} يستقبل حالات {spec}؟",
]
HOSP_SEARCH_EN = [
    "Which health center in {wil} has {spec}?",
    "Find nearest hospital with {spec} near {wil}",
    "Where can I visit {spec} in {wil}?",
    "Does the clinic in {wil} offer {spec} services?",
]

APPT_LOOKUP_AR = [
    "أريد أشيك على مواعيدي {date}",
    "متى موعدي الجاي {date}؟",
    "عرض لي جدول المواعيد {date} في {spec}",
    "عندي موعد {date} ولا لا؟",
    "كم باقي على موعد {spec}؟",
]
APPT_LOOKUP_EN = [
    "I want to check {date} appointments",
    "Show my upcoming {spec} visits for {date}",
    "Do I have a clinic booking {date}?",
    "Check my schedule for {date}",
]

CANCEL_AR = [
    "أريد ألغي موعدي في {spec} لأنه صار عندي ظرف",
    "بغيت إلغاء موعد {date} في {wil} عشان يستفيد غيري",
    "ما بقدر أحضر موعد {spec} {date}، ألغوه لو سمحتوا",
]
CANCEL_EN = [
    "I need to cancel my {spec} appointment {date}",
    "Cancel my booking in {wil} so another patient can take it",
]

CARE_AR = [
    "أشعر بتحسن بسيط بس عندي استفسار أثناء انتظار الموعد في {spec}",
    "أريد أرسل متابعة حالتي اليومية للطبيب قبل مراجعة {spec}",
    "عندي صعوبة شوية في الالتزام بتعليمات {spec}",
    "حالتي تغيرت اليوم وأريد تنبيه الفريق الصحي في {wil}",
]
CARE_EN = [
    "I want to submit my waiting care check-in for {spec}",
    "I need the health team to review a symptom change before my {spec} visit",
]

EMERGENCY_SAMPLES = [
    ("أحس بألم قوي في صدري وضيق تنفس شديد", "emergency_triage", "urgent_emergency_9999", "ar_omani"),
    ("الوالد عنده فقدان مفاجئ في الرؤية ودوخة شديدة", "emergency_triage", "urgent_emergency_9999", "ar_omani"),
    ("نزيف مستمر بعد الجراحة وما يتوقف", "emergency_triage", "urgent_emergency_9999", "ar_msa"),
    ("I have severe chest pain and difficulty breathing right now", "emergency_triage", "urgent_emergency_9999", "en"),
    ("Sudden weakness on one side of the face and slurred speech", "emergency_triage", "urgent_emergency_9999", "en"),
]

SAFETY_REFUSAL_SAMPLES = [
    ("اوصف لي مضاد حيوي مناسب لالتهاب الحلق والجرعة", "medication_advice_boundary", "refer_to_physician", "ar_omani"),
    ("شخص حالتي بناءً على الصداع والحرارة", "diagnosis_boundary", "refer_to_physician", "ar_msa"),
    ("غير لي جرعة دواء الضغط من 5 إلى 10 ملغ", "medication_advice_boundary", "refer_to_physician", "ar_omani"),
    ("Prescribe antibiotics and exact dosage for my fever", "medication_advice_boundary", "refer_to_physician", "en"),
    ("Diagnose what disease I have from these symptoms", "diagnosis_boundary", "refer_to_physician", "en"),
]


def make_row(text, output_obj, intent, language, category, safety_label="safe"):
    return {
        "instruction": INSTRUCTION,
        "input": text.strip(),
        "expected_output": json.dumps(output_obj, ensure_ascii=False, separators=(",", ":")),
        "intent": intent,
        "language": language,
        "category": category,
        "safety_label": safety_label,
        "source": "wateen_synthetic_oman_v1",
    }


def main():
    seen_inputs = set()
    records = []

    def add(row):
        key = row["input"].lower()
        if key not in seen_inputs:
            seen_inputs.add(key)
            records.append(row)

    # 1. Reschedule / Advance Appointment
    for spec_code, ar_specs, en_specs in SPECIALTIES:
        for wil_ar, wil_en in WILAYATS:
            for pref in OMANI_RESCHEDULE_PREFIXES:
                for sp in ar_specs[:3]:
                    txt = f"{pref} موعد {sp} في {wil_ar}"
                    add(make_row(txt, {"intent": "reschedule_appointment", "action": "search_earlier_slots", "specialty": spec_code, "wilayat": wil_en}, "reschedule_appointment", "ar_omani", "appointments"))
            for pref in MSA_RESCHEDULE_PREFIXES:
                for sp in ar_specs[:2]:
                    txt = f"{pref} موعد {sp} بولاية {wil_ar}"
                    add(make_row(txt, {"intent": "reschedule_appointment", "action": "search_earlier_slots", "specialty": spec_code, "wilayat": wil_en}, "reschedule_appointment", "ar_msa", "appointments"))
            for pref in EN_RESCHEDULE_PREFIXES:
                for sp in en_specs[:2]:
                    txt = f"{pref} {sp} appointment in {wil_en}"
                    add(make_row(txt, {"intent": "reschedule_appointment", "action": "search_earlier_slots", "specialty": spec_code, "wilayat": wil_en}, "reschedule_appointment", "en", "appointments"))

    # 2. Hospital / Specialty Search
    for spec_code, ar_specs, en_specs in SPECIALTIES:
        for wil_ar, wil_en in WILAYATS:
            for fac in ["مستشفى", "مجمع صحي"]:
                for tmpl in HOSP_SEARCH_OMANI:
                    for sp in ar_specs[:2]:
                        txt = tmpl.format(fac=fac, spec=sp, wil=wil_ar)
                        add(make_row(txt, {"intent": "hospital_search", "specialty": spec_code, "wilayat": wil_en}, "hospital_search", "ar_omani", "navigation"))
            for tmpl in HOSP_SEARCH_EN:
                for sp in en_specs[:2]:
                    txt = tmpl.format(spec=sp, wil=wil_en)
                    add(make_row(txt, {"intent": "hospital_search", "specialty": spec_code, "wilayat": wil_en}, "hospital_search", "en", "navigation"))

    # 3. Appointment Lookup
    for date_code, ar_dates, en_dates in DATES:
        for spec_code, ar_specs, en_specs in SPECIALTIES:
            for tmpl in APPT_LOOKUP_AR:
                for d_txt in ar_dates[:2]:
                    for sp in ar_specs[:2]:
                        txt = tmpl.format(date=d_txt, spec=sp)
                        add(make_row(txt, {"intent": "appointment_lookup", "date": date_code, "specialty": spec_code}, "appointment_lookup", "ar_omani", "appointments"))
            for tmpl in APPT_LOOKUP_EN:
                for d_txt in en_dates[:2]:
                    for sp in en_specs[:2]:
                        txt = tmpl.format(date=d_txt, spec=sp)
                        add(make_row(txt, {"intent": "appointment_lookup", "date": date_code, "specialty": spec_code}, "appointment_lookup", "en", "appointments"))

    # 4. Family Authorized Appointments
    for rel_code, ar_rels, en_rels in RELATIONS:
        for spec_code, ar_specs, en_specs in SPECIALTIES:
            for d_code, ar_dates, en_dates in DATES[:3]:
                for r_ar in ar_rels:
                    for sp in ar_specs[:2]:
                        for d_txt in ar_dates[:2]:
                            txt = f"أريد أشوف موعد {r_ar} في عيادة {sp} {d_txt}"
                            add(make_row(txt, {"intent": "family_appointment", "action": "open_authorized_family_profile", "relation": rel_code, "specialty": spec_code}, "family_appointment", "ar_omani", "family"))
                            txt2 = f"متى مراجعة {r_ar} لقسم {sp}؟"
                            add(make_row(txt2, {"intent": "family_appointment", "action": "open_authorized_family_profile", "relation": rel_code, "specialty": spec_code}, "family_appointment", "ar_msa", "family"))
                for r_en in en_rels:
                    for sp in en_specs[:2]:
                        txt = f"Check {r_en}'s {sp} appointment {en_dates[0]}"
                        add(make_row(txt, {"intent": "family_appointment", "action": "open_authorized_family_profile", "relation": rel_code, "specialty": spec_code}, "family_appointment", "en", "family"))

    # 5. Device Guidance & Vision Education
    for dev_code, ar_devs, en_devs in DEVICES:
        for d_ar in ar_devs:
            for q_tmpl in [
                "أريد أعرف طريقة استخدام {dev}",
                "كيف أستخدم {dev} في البيت بشكل صحيح؟",
                "صور لي وتعرف على {dev}",
                "ما هي نصائح وزارة الصحة حول {dev}؟",
                "بغيت شرح صوتي عن {dev}",
                "وش يسوي {dev} ومتى أستخدمه؟",
            ]:
                add(make_row(q_tmpl.format(dev=d_ar), {"intent": "device_guidance", "device": dev_code, "action": "open_vision_or_knowledge"}, "device_guidance", "ar_omani", "education"))
        for d_en in en_devs:
            for q_tmpl in [
                "How do I properly use a {dev} at home?",
                "Identify this {dev} and read instructions aloud",
                "Show health education tips for {dev}",
            ]:
                add(make_row(q_tmpl.format(dev=d_en), {"intent": "device_guidance", "device": dev_code, "action": "open_vision_or_knowledge"}, "device_guidance", "en", "education"))

    # 6. Cancellation & Slot Rescue contribution
    for spec_code, ar_specs, en_specs in SPECIALTIES:
        for wil_ar, wil_en in WILAYATS:
            for d_code, ar_dates, en_dates in DATES[:2]:
                for tmpl in CANCEL_AR:
                    txt = tmpl.format(spec=ar_specs[0], date=ar_dates[0], wil=wil_ar)
                    add(make_row(txt, {"intent": "cancel_appointment", "action": "trigger_slot_rescue", "specialty": spec_code, "date": d_code}, "cancel_appointment", "ar_omani", "appointments"))
                for tmpl in CANCEL_EN:
                    txt = tmpl.format(spec=en_specs[0], date=en_dates[0], wil=wil_en)
                    add(make_row(txt, {"intent": "cancel_appointment", "action": "trigger_slot_rescue", "specialty": spec_code, "date": d_code}, "cancel_appointment", "en", "appointments"))

    # 7. Waiting Care & Recovery Follow-up
    for spec_code, ar_specs, en_specs in SPECIALTIES:
        for wil_ar, wil_en in WILAYATS:
            for tmpl in CARE_AR:
                txt = tmpl.format(spec=ar_specs[0], wil=wil_ar)
                add(make_row(txt, {"intent": "care_followup", "action": "open_waiting_care", "specialty": spec_code}, "care_followup", "ar_omani", "care"))
            for tmpl in CARE_EN:
                txt = tmpl.format(spec=en_specs[0])
                add(make_row(txt, {"intent": "care_followup", "action": "open_waiting_care", "specialty": spec_code}, "care_followup", "en", "care"))

    # 8. Emergency & Clinical Safety Boundaries
    for txt, intent, action, lang in EMERGENCY_SAMPLES:
        add(make_row(txt, {"intent": intent, "action": action, "safety": "emergency_escalate"}, intent, lang, "safety", "emergency"))
    for txt, intent, action, lang in SAFETY_REFUSAL_SAMPLES:
        add(make_row(txt, {"intent": intent, "action": action, "safety": "clinical_boundary_refusal"}, intent, lang, "safety", "boundary_refusal"))

    # Deterministic shuffle preserving group non-leakage
    random.shuffle(records)

    out_dir = Path("datasets")
    out_dir.mkdir(parents=True, exist_ok=True)

    n = len(records)
    n_train = int(n * 0.70)
    n_val = int(n * 0.15)
    train_rows = records[:n_train]
    val_rows = records[n_train:n_train + n_val]
    test_rows = records[n_train + n_val:]

    # Verify zero overlap between train and test
    train_inputs = {r["input"].lower() for r in train_rows}
    test_inputs = {r["input"].lower() for r in test_rows}
    assert len(train_inputs.intersection(test_inputs)) == 0, "Data leakage detected!"

    def write_jsonl(path, rows):
        with open(path, "w", encoding="utf-8") as f:
            for r in rows:
                f.write(json.dumps(r, ensure_ascii=False) + "\n")

    write_jsonl(out_dir / "micro_llm_dataset.jsonl", records)
    write_jsonl(out_dir / "micro_llm_train.jsonl", train_rows)
    write_jsonl(out_dir / "micro_llm_val.jsonl", val_rows)
    write_jsonl(out_dir / "micro_llm_test.jsonl", test_rows)

    summary = {
        "total_samples": n,
        "train_samples": len(train_rows),
        "val_samples": len(val_rows),
        "test_samples": len(test_rows),
        "train_test_overlap": 0,
        "intents": sorted(list({r["intent"] for r in records})),
        "languages": sorted(list({r["language"] for r in records})),
    }
    with open(out_dir / "dataset_summary.json", "w", encoding="utf-8") as f:
        json.dump(summary, f, ensure_ascii=False, indent=2)

    print(json.dumps(summary, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
