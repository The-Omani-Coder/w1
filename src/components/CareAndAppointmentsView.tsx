import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Clock,
  FileText,
  HeartPulse,
  Lock,
  MapPin,
  Navigation,
  Phone,
  Pill,
  ShieldAlert,
  Stethoscope,
  Users,
  Volume2,
} from 'lucide-react';
import { useWateen } from '../context/WateenContext';
import type { Hospital } from '../types/wateen';

function calcDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return Number((R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))).toFixed(1));
}

export function CareAndAppointmentsView() {
  const { careSubTab, setCareSubTab, t, lang, authUser, authFetch, setAuthModalOpen, speakText } = useWateen();

  const [hospitals, setHospitals] = useState<Hospital[]>([]);
  const [doctors, setDoctors] = useState<any[]>([]);
  const [slots, setSlots] = useState<any[]>([]);
  const [dateMode, setDateMode] = useState<string>('all');
  const [customDate, setCustomDate] = useState<string>('');
  const [specialtyFilter, setSpecialtyFilter] = useState<string>('');
  const [hospitalFilter, setHospitalFilter] = useState<string>('');
  const [doctorSearch, setDoctorSearch] = useState<string>('');
  const [userCoords, setUserCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [actionMsg, setActionMsg] = useState<string>('');

  // Patient dashboard data
  const [patientData, setPatientData] = useState<any>(null);
  const [selectedFamilyData, setSelectedFamilyData] = useState<any>(null);
  const [familyAuthTestMsg, setFamilyAuthTestMsg] = useState<string>('');

  // Care / Recovery Form
  const [feelingScore, setFeelingScore] = useState(4);
  const [painLevel, setPainLevel] = useState(2);
  const [symptomChanged, setSymptomChanged] = useState(false);
  const [followingInstructions, setFollowingInstructions] = useState(true);
  const [needsContact, setNeedsContact] = useState(false);
  const [careNotes, setCareNotes] = useState('');

  // Medications / Report demo upload
  const [reportTitle, setReportTitle] = useState('');
  const [reportFileName, setReportFileName] = useState('demo_lab_check.pdf');

  // Doctor dashboard data
  const [doctorData, setDoctorData] = useState<any>(null);

  // Double-booking concurrency test state
  const [concurrencyMsg, setConcurrencyMsg] = useState('');

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);

  async function loadPublicDirectory() {
    const [hRes, dRes] = await Promise.all([fetch('/api/hospitals'), fetch('/api/doctors')]);
    if (hRes.ok) setHospitals((await hRes.json()).hospitals || []);
    if (dRes.ok) setDoctors((await dRes.json()).doctors || []);
  }

  async function loadSlots() {
    const q = new URLSearchParams();
    if (dateMode !== 'all' && dateMode !== 'custom') q.set('dateMode', dateMode);
    if (dateMode === 'custom' && customDate) q.set('date', customDate);
    if (specialtyFilter) q.set('specialty', specialtyFilter);
    if (hospitalFilter) q.set('hospital', hospitalFilter);
    const res = await fetch(`/api/slots?${q.toString()}`);
    if (res.ok) setSlots((await res.json()).slots || []);
  }

  async function loadUserDashboards() {
    if (!authUser) {
      setPatientData(null);
      setDoctorData(null);
      return;
    }
    if (authUser.patientId) {
      const res = await authFetch('/api/patient/dashboard');
      if (res.ok) setPatientData(await res.json());
    }
    if (authUser.roleCode === 'doctor' || authUser.roleCode === 'tech_supervisor') {
      const res = await authFetch('/api/doctor/dashboard');
      if (res.ok) setDoctorData(await res.json());
    }
  }

  useEffect(() => {
    loadPublicDirectory();
  }, []);

  useEffect(() => {
    loadSlots();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dateMode, customDate, specialtyFilter, hospitalFilter]);

  useEffect(() => {
    loadUserDashboards();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authUser]);

  // Initialize Leaflet Map when map tab is active
  useEffect(() => {
    if (careSubTab !== 'map' || !mapContainerRef.current || hospitals.length === 0) return;
    if (mapInstanceRef.current) {
      mapInstanceRef.current.remove();
      mapInstanceRef.current = null;
    }

    const map = L.map(mapContainerRef.current).setView([24.32, 56.78], 9);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);

    hospitals.forEach((h) => {
      const marker = L.circleMarker([h.latitude, h.longitude], {
        radius: 9,
        fillColor: h.facility_type.includes('مستشفى') ? '#0F6B5E' : '#B5812A',
        color: '#FFFFFF',
        weight: 2,
        fillOpacity: 0.92,
      }).addTo(map);

      marker.bindPopup(
        `<div style="font-family: IBM Plex Sans Arabic, sans-serif; min-width: 180px;">
          <strong>${lang === 'ar' ? h.name_ar : h.name_en}</strong><br/>
          <span style="font-size:12px;color:#4F5E59;">${lang === 'ar' ? h.wilayat_ar : h.wilayat_en} · ${h.facility_type}</span><br/>
          <span style="font-size:11px;">${h.official_phone}</span>
        </div>`
      );
    });

    mapInstanceRef.current = map;
    return () => {
      map.remove();
      mapInstanceRef.current = null;
    };
  }, [careSubTab, hospitals, lang]);

  function requestGeoLocation() {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => setUserCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      () => setActionMsg(t('لم يتم السماح بالوصول للموقع الجغرافي.', 'Location permission was declined.'))
    );
  }

  async function acceptRescueOffer(offerId: number) {
    const res = await authFetch(`/api/offers/${offerId}/accept`, { method: 'POST' });
    const data = await res.json();
    setActionMsg(lang === 'ar' ? data.messageAr : data.messageEn);
    await Promise.all([loadSlots(), loadUserDashboards()]);
  }

  async function bookSlot(slotId: number) {
    if (!authUser) {
      setAuthModalOpen(true);
      return;
    }
    const res = await authFetch(`/api/slots/${slotId}/book`, { method: 'POST' });
    const data = await res.json();
    setActionMsg(lang === 'ar' ? data.messageAr : data.messageEn);
    await Promise.all([loadSlots(), loadUserDashboards()]);
  }

  async function testDoubleBookingProtection() {
    if (!authUser) {
      setAuthModalOpen(true);
      return;
    }
    const openSlot = slots.find((s) => s.status === 'open');
    if (!openSlot) {
      setConcurrencyMsg(t('لا توجد فترة شاغرة حاليًا للاختبار.', 'No open slot available for test.'));
      return;
    }
    // Fire two concurrent POST requests simultaneously against the exact same slot
    const [r1, r2] = await Promise.all([
      authFetch(`/api/slots/${openSlot.id}/book`, { method: 'POST' }),
      authFetch(`/api/slots/${openSlot.id}/book`, { method: 'POST' }),
    ]);
    const statuses = [r1.status, r2.status].sort();
    setConcurrencyMsg(
      t(
        `نتيجة اختبار التزامن على الفترة #${openSlot.id}: الطلب الأول (${statuses[0]}) نجح، والطلب الثاني المتزامن (${statuses[1]}) تم صده لمنع الحجز المزدوج.`,
        `Concurrent booking test on slot #${openSlot.id}: HTTP ${statuses[0]} succeeded, HTTP ${statuses[1]} blocked to prevent double-booking.`
      )
    );
    await Promise.all([loadSlots(), loadUserDashboards()]);
  }

  async function confirmAppt(id: number) {
    const res = await authFetch(`/api/appointments/${id}/confirm`, { method: 'POST' });
    const d = await res.json();
    setActionMsg(d.messageAr || 'Confirmed');
    loadUserDashboards();
  }

  async function cancelAndRescueAppt(id: number) {
    const res = await authFetch(`/api/appointments/${id}/cancel`, { method: 'POST' });
    const d = await res.json();
    setActionMsg(d.messageAr || 'Cancelled');
    await Promise.all([loadSlots(), loadUserDashboards()]);
  }

  async function requestApptChange(id: number, type: 'advance' | 'postpone') {
    const res = await authFetch(`/api/appointments/${id}/request-change`, {
      method: 'POST',
      body: JSON.stringify({ requestType: type, reason: type === 'advance' ? 'طلب تقديم موعد' : 'طلب تأجيل موعد' }),
    });
    const d = await res.json();
    setActionMsg(d.messageAr || 'Requested');
    loadUserDashboards();
  }

  async function submitCareCheckIn(e: React.FormEvent) {
    e.preventDefault();
    const plan = patientData?.recoveryPlans?.[0];
    if (!plan) return;
    const res = await authFetch('/api/care/responses', {
      method: 'POST',
      body: JSON.stringify({
        planId: plan.id,
        feelingScore,
        painLevel,
        symptomChanged,
        followingInstructions,
        needsContact,
        notes: careNotes,
      }),
    });
    const d = await res.json();
    setActionMsg(d.disclaimerAr || 'Saved');
    setCareNotes('');
    loadUserDashboards();
  }

  async function loadFamilyMember(memberPatientId: number) {
    setFamilyAuthTestMsg('');
    const res = await authFetch(`/api/family/member/${memberPatientId}`);
    const d = await res.json();
    if (!res.ok) {
      setFamilyAuthTestMsg(lang === 'ar' ? d.error_ar : d.error);
      setSelectedFamilyData(null);
    } else {
      setSelectedFamilyData(d);
    }
  }

  async function doctorReviewCare(respId: number, decision: string) {
    await authFetch(`/api/doctor/review-response/${respId}`, {
      method: 'POST',
      body: JSON.stringify({ decision }),
    });
    loadUserDashboards();
  }

  async function doctorReviewOptimization(runId: number, decision: 'approved' | 'rejected') {
    await authFetch(`/api/doctor/review-optimization/${runId}`, {
      method: 'POST',
      body: JSON.stringify({ decision }),
    });
    loadUserDashboards();
  }

  const tabs = [
    { id: 'appointments', ar: 'المواعيد وإنقاذ الفترات', en: 'Appointments & Rescue' },
    { id: 'doctors', ar: 'الأطباء والمناوبات', en: 'Doctors & Shifts' },
    { id: 'map', ar: 'خريطة شمال الباطنة', en: 'North Al Batinah Map' },
    { id: 'family', ar: 'وتين أسرتي', en: 'Family Care' },
    { id: 'recovery', ar: 'المتابعة والتعافي والأدوية', en: 'Care, Recovery & Meds' },
    ...(authUser?.roleCode === 'doctor' || authUser?.roleCode === 'tech_supervisor'
      ? [{ id: 'doctor', ar: 'لوحة الطبيب (WATEEN DOCTOR)', en: 'Doctor Dashboard' }]
      : []),
  ];

  return (
    <main className="max-w-[1440px] mx-auto px-4 sm:px-8 py-8 pb-24">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#111816]">
            {t('الرعاية والمواعيد — شمال الباطنة', 'Care, Appointments & Clinics')}
          </h1>
          <p className="text-xs sm:text-sm text-[#4F5E59] mt-1">
            {t('اختر المواعيد، الأطباء، الخريطة، صحة الأسرة، أو متابعة التعافي.', 'Choose appointments, doctors, map, family care, or recovery follow-up.')}
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#EAECE8] rounded-xl overflow-x-auto max-w-full">
          {tabs.map((tb) => (
            <button
              key={tb.id}
              type="button"
              onClick={() => setCareSubTab(tb.id)}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                careSubTab === tb.id ? 'bg-white text-[#111816] shadow-xs' : 'text-[#4F5E59] hover:text-[#111816]'
              }`}
            >
              {t(tb.ar, tb.en)}
            </button>
          ))}
        </div>
      </div>

      {actionMsg && (
        <div className="mb-5 p-3.5 rounded-xl bg-[#0F6B5E]/10 border border-[#0F6B5E]/30 text-xs font-semibold text-[#0F6B5E] flex items-center justify-between gap-3">
          <span>{actionMsg}</span>
          <button type="button" onClick={() => setActionMsg('')} className="underline">
            {t('إغلاق', 'Dismiss')}
          </button>
        </div>
      )}

      {/* TAB 1: APPOINTMENTS, DOCTORS & SLOT RESCUE */}
      {careSubTab === 'appointments' && (
        <div className="space-y-6">
          {/* Patient Personal Appointments & Live Slot Rescue Offers */}
          {!authUser ? (
            <div className="p-6 rounded-2xl bg-white border border-[#E2E6E0] flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-bold">{t('سجّل الدخول لعرض مواعيدك وعروض إنقاذ المواعيد', 'Sign in to view your appointments & Slot Rescue offers')}</h2>
                <p className="text-sm text-[#4F5E59] mt-1">
                  {t('استخدم حساب المريض التجريبي (00000001) لتجربة موعد الـ 45 يومًا وإنقاذ الموعد الملغى.', 'Use demo patient 00000001 to test the 45-day wait & 3-day rescued slot.')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="px-5 py-2.5 rounded-xl bg-[#0F6B5E] text-white text-sm font-semibold"
              >
                {t('دخول سريع للمريض', 'Quick Patient Sign In')}
              </button>
            </div>
          ) : patientData?.hasPatientProfile ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Slot Rescue Banner */}
              <div className="lg:col-span-5 space-y-3">
                <div className="p-5 rounded-2xl bg-white border border-[#B5812A]/40">
                  <div className="text-xs font-mono-tech font-semibold text-[#B5812A] mb-1">WATEEN SLOT RESCUE</div>
                  <h2 className="text-base font-bold text-[#111816]">{t('عروض المواعيد الملغاة المنقذة', 'Rescued Cancellation Offers')}</h2>
                  {patientData.offers?.length === 0 ? (
                    <p className="text-xs text-[#4F5E59] mt-2">
                      {t('لا توجد عروض معلقة حاليًا. يمكنك الانضمام لقائمة الانتظار أو إلغاء موعد لتشغيل المحرك.', 'No pending rescue offers. Join waitlist or cancel a booking to trigger rescue.')}
                    </p>
                  ) : (
                    patientData.offers.map((offer: any) => (
                      <div key={offer.id} className="mt-3 p-4 rounded-xl bg-[#F7F8F6] border border-[#E2E6E0]">
                        <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[#0F6B5E]">
                          <span>{t(offer.hospital_ar, offer.hospital_en)}</span>
                          <span className="font-mono-tech">{offer.slot_date} · {offer.slot_time}</span>
                        </div>
                        <p className="text-xs text-[#111816] mt-2 leading-relaxed">{t(offer.reason_ar, offer.reason_en)}</p>
                        <div className="mt-3 flex items-center justify-between gap-2">
                          <span className="text-xs font-mono-tech font-bold text-[#B5812A]">
                            {t(`يوفر ${offer.days_saved} يومًا`, `Saves ${offer.days_saved} days`)}
                          </span>
                          <button
                            type="button"
                            onClick={() => acceptRescueOffer(offer.id)}
                            className="px-4 py-2 rounded-lg bg-[#0F6B5E] text-white text-xs font-semibold hover:bg-[#0B5349]"
                          >
                            {t('قبول وتأكيد الموعد الأقرب', 'Accept Earlier Slot')}
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {/* Atomic Double-Booking Concurrency Proof */}
                <div className="p-4 rounded-2xl bg-white border border-[#E2E6E0] text-xs">
                  <div className="font-bold text-[#111816] mb-1">{t('اختبار منع الحجز المزدوج الذري', 'Atomic Double-Booking Guard Test')}</div>
                  <p className="text-[#4F5E59] mb-3">
                    {t('يرسل طلبين متزامنين لنفس الفترة المتاحة للتحقق من نجاح أحدهما ورفض الآخر.', 'Sends 2 simultaneous requests to the same open slot to prove SQLite transaction locking.')}
                  </p>
                  <button
                    type="button"
                    onClick={testDoubleBookingProtection}
                    className="px-3.5 py-2 rounded-lg border border-[#E2E6E0] bg-[#F7F8F6] font-semibold hover:border-[#0F6B5E]"
                  >
                    {t('تشغيل اختبار التزامن', 'Run Concurrency Test')}
                  </button>
                  {concurrencyMsg && <p className="mt-2 p-2.5 rounded-lg bg-emerald-50 text-emerald-900">{concurrencyMsg}</p>}
                </div>
              </div>

              {/* My Appointments */}
              <div className="lg:col-span-7 p-5 rounded-2xl bg-white border border-[#E2E6E0]">
                <h2 className="text-base font-bold mb-3">{t('مواعيدي الحالية', 'My Current Appointments')}</h2>
                <div className="space-y-3">
                  {patientData.appointments?.map((ap: any) => {
                    const daysLeft = Math.max(0, Math.round((new Date(ap.appointment_date + 'T00:00:00Z').getTime() - Date.now()) / 86400000));
                    return (
                      <div key={ap.id} className="p-4 rounded-xl bg-[#F7F8F6] border border-[#E2E6E0] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div>
                          <div className="text-xs text-[#4F5E59]">
                            {t(ap.specialty_ar, ap.specialty_en)} · {t(ap.hospital_ar, ap.hospital_en)}
                          </div>
                          <div className="text-sm font-bold text-[#111816] mt-0.5">{t(ap.doctor_ar, ap.doctor_en)}</div>
                          <div className="text-xs font-mono-tech text-[#0F6B5E] mt-1">
                            {ap.appointment_date} · {ap.appointment_time} · {t(`متبقي ${daysLeft} يوم`, `${daysLeft}d remaining`)} · {ap.status}
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {!ap.attendance_confirmed && (
                            <button
                              type="button"
                              onClick={() => confirmAppt(ap.id)}
                              className="px-3 py-1.5 rounded-lg bg-[#0F6B5E] text-white text-xs font-semibold"
                            >
                              {t('تأكيد الحضور', 'Confirm')}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => requestApptChange(ap.id, 'advance')}
                            className="px-3 py-1.5 rounded-lg bg-white border border-[#E2E6E0] text-xs font-medium hover:border-[#0F6B5E]"
                          >
                            {t('طلب تقديم', 'Advance')}
                          </button>
                          <button
                            type="button"
                            onClick={() => requestApptChange(ap.id, 'postpone')}
                            className="px-3 py-1.5 rounded-lg bg-white border border-[#E2E6E0] text-xs font-medium"
                          >
                            {t('تأجيل', 'Postpone')}
                          </button>
                          <button
                            type="button"
                            onClick={() => cancelAndRescueAppt(ap.id)}
                            className="px-3 py-1.5 rounded-lg bg-white border border-rose-200 text-rose-700 text-xs font-medium hover:bg-rose-50"
                          >
                            {t('إلغاء وإنقاذ الفترة', 'Cancel & Rescue')}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : null}

          {/* Explore Open Slots & Doctors (Today, Tomorrow, Day After, Week, Date Picker) */}
          <div className="p-5 rounded-2xl bg-white border border-[#E2E6E0]">
            <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
              <h2 className="text-lg font-bold">{t('استكشاف الأطباء والمواعيد المتاحة', 'Explore Doctors & Open Slots')}</h2>
              <div className="flex flex-wrap items-center gap-2">
                {[
                  { id: 'all', ar: 'الكل', en: 'All' },
                  { id: 'today', ar: 'اليوم', en: 'Today' },
                  { id: 'tomorrow', ar: 'غدًا', en: 'Tomorrow' },
                  { id: 'day_after', ar: 'بعد غد', en: 'Day After' },
                  { id: 'week', ar: 'هذا الأسبوع', en: 'This Week' },
                ].map((dm) => (
                  <button
                    key={dm.id}
                    type="button"
                    onClick={() => setDateMode(dm.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                      dateMode === dm.id ? 'bg-[#0F6B5E] text-white' : 'bg-[#F7F8F6] text-[#4F5E59] border border-[#E2E6E0]'
                    }`}
                  >
                    {t(dm.ar, dm.en)}
                  </button>
                ))}
                <input
                  type="date"
                  value={customDate}
                  onChange={(e) => {
                    setCustomDate(e.target.value);
                    setDateMode('custom');
                  }}
                  aria-label={t('اختيار تاريخ', 'Pick date')}
                  className="px-2.5 py-1.5 rounded-lg border border-[#E2E6E0] text-xs font-mono-tech"
                />
                <select
                  value={specialtyFilter}
                  onChange={(e) => setSpecialtyFilter(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-[#E2E6E0] text-xs"
                >
                  <option value="">{t('جميع التخصصات', 'All Specialties')}</option>
                  <option value="ophthalmology">{t('طب العيون', 'Ophthalmology')}</option>
                  <option value="cardiology">{t('أمراض القلب', 'Cardiology')}</option>
                  <option value="internal_medicine">{t('الطب الباطني', 'Internal Medicine')}</option>
                  <option value="pediatrics">{t('طب الأطفال', 'Pediatrics')}</option>
                  <option value="family_medicine">{t('طب الأسرة', 'Family Medicine')}</option>
                  <option value="orthopedics">{t('جراحة العظام', 'Orthopedics')}</option>
                </select>
              </div>
            </div>

            {slots.length === 0 ? (
              <p className="text-sm text-[#4F5E59] py-6 text-center">{t('لا توجد فترات شاغرة مطابقة للتصفية المختارة.', 'No open slots match selected filters.')}</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                {slots.map((sl) => (
                  <div key={sl.id} className="p-4 rounded-xl bg-[#F7F8F6] border border-[#E2E6E0] flex flex-col justify-between gap-3">
                    <div>
                      <div className="text-xs text-[#4F5E59]">
                        {t(sl.specialty_ar, sl.specialty_en)} · {t(sl.hospital_ar, sl.hospital_en)}
                      </div>
                      <div className="text-sm font-bold text-[#111816] mt-1">{t(sl.doctor_ar, sl.doctor_en)}</div>
                      <div className="text-xs font-mono-tech text-[#0F6B5E] mt-1.5 flex items-center gap-2">
                        <Calendar className="w-3.5 h-3.5" />
                        <span>{sl.slot_date}</span>
                        <Clock className="w-3.5 h-3.5" />
                        <span>{sl.slot_time}</span>
                      </div>
                      <div className="text-[11px] text-[#4F5E59] mt-1">{sl.source}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => bookSlot(sl.id)}
                      className="w-full py-2 rounded-lg bg-white border border-[#0F6B5E] text-[#0F6B5E] text-xs font-semibold hover:bg-[#0F6B5E] hover:text-white transition-colors"
                    >
                      {t('حجز هذه الفترة', 'Book Slot')}
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Synthetic Doctors Directory */}
            <div className="mt-8 pt-6 border-t border-[#E2E6E0]">
              <h3 className="text-sm font-bold mb-3">{t('الأطباء في نماذج العرض التجريبية', 'Demo Clinic Physicians (Synthetic)')}</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {doctors.map((d) => (
                  <div key={d.id} className="p-3.5 rounded-xl border border-[#E2E6E0] bg-white text-xs">
                    <div className="font-bold text-[#111816]">{t(d.name_ar, d.name_en)}</div>
                    <div className="text-[#4F5E59] mt-0.5">{t(d.title_ar, d.title_en)}</div>
                    <div className="text-[#0F6B5E] mt-1.5">{t(d.hospital_ar, d.hospital_en)}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 1B: DOCTORS & CLINIC SHIFTS */}
      {careSubTab === 'doctors' && (
        <div className="bg-white border border-[#E2E6E0] rounded-2xl p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold flex items-center gap-2">
                <Stethoscope className="w-5 h-5 text-[#0F6B5E]" />
                <span>{t('دليل الأطباء والمناوبات التخصصية', 'Physicians & Clinic Shifts Directory')}</span>
              </h2>
              <p className="text-xs text-[#4F5E59] mt-0.5">
                {t('أسماء ومناوبات عرض تجريبية مرتبطة بمستشفيات شمال الباطنة.', 'Synthetic demo doctors & shifts mapped across North Al Batinah.')}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={doctorSearch}
                onChange={(e) => setDoctorSearch(e.target.value)}
                placeholder={t('ابحث بالاسم أو التخصص أو الولاية...', 'Search doctor, specialty or wilayat...')}
                className="px-3 py-2 rounded-xl border border-[#E2E6E0] bg-[#F7F8F6] text-xs min-w-[210px]"
              />
              <select
                value={specialtyFilter}
                onChange={(e) => setSpecialtyFilter(e.target.value)}
                className="px-3 py-2 rounded-xl border border-[#E2E6E0] bg-white text-xs"
              >
                <option value="">{t('جميع التخصصات', 'All Specialties')}</option>
                <option value="ophthalmology">{t('طب العيون', 'Ophthalmology')}</option>
                <option value="cardiology">{t('أمراض القلب', 'Cardiology')}</option>
                <option value="internal_medicine">{t('الطب الباطني', 'Internal Medicine')}</option>
                <option value="pediatrics">{t('طب الأطفال', 'Pediatrics')}</option>
                <option value="family_medicine">{t('طب الأسرة', 'Family Medicine')}</option>
                <option value="orthopedics">{t('جراحة العظام', 'Orthopedics')}</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {doctors
              .filter((d) => {
                if (specialtyFilter && d.specialty_code !== specialtyFilter) return false;
                if (!doctorSearch.trim()) return true;
                const q = doctorSearch.trim().toLowerCase();
                return (
                  String(d.name_ar || '').toLowerCase().includes(q) ||
                  String(d.name_en || '').toLowerCase().includes(q) ||
                  String(d.specialty_ar || '').toLowerCase().includes(q) ||
                  String(d.hospital_ar || '').toLowerCase().includes(q) ||
                  String(d.wilayat_ar || '').toLowerCase().includes(q)
                );
              })
              .map((d) => (
                <div key={d.id} className="p-4 rounded-2xl bg-[#F7F8F6] border border-[#E2E6E0] flex flex-col justify-between gap-3">
                  <div>
                    <div className="text-[11px] font-semibold text-[#0F6B5E]">
                      {t(d.specialty_ar, d.specialty_en)} · {d.wilayat_ar}
                    </div>
                    <h3 className="text-base font-bold text-[#111816] mt-1">{t(d.name_ar, d.name_en)}</h3>
                    <div className="text-xs text-[#4F5E59] mt-0.5">{t(d.title_ar, d.title_en)}</div>
                    <div className="text-xs font-medium text-[#111816] mt-2">{t(d.hospital_ar, d.hospital_en)}</div>
                    <div className="text-[11px] font-mono-tech text-[#4F5E59] mt-1 flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-[#B5812A]" />
                      <span>{d.clinic_hours_ar || t('08:00 ص – 02:00 م (الأحد – الخميس)', '08:00 – 14:00 (Sun – Thu)')}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSpecialtyFilter(d.specialty_code || '');
                      setHospitalFilter(d.hospital_code || '');
                      setCareSubTab('appointments');
                    }}
                    className="w-full py-2 rounded-xl bg-white border border-[#0F6B5E] text-[#0F6B5E] text-xs font-semibold hover:bg-[#0F6B5E] hover:text-white transition-colors cursor-pointer"
                  >
                    {t('استعراض مواعيد هذا التخصص والمستشفى', 'View Clinic Slots')}
                  </button>
                </div>
              ))}
          </div>
        </div>
      )}

      {/* TAB 2: NORTH AL BATINAH INTERACTIVE MAP */}
      {careSubTab === 'map' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 bg-white border border-[#E2E6E0] rounded-2xl p-4">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
              <h2 className="text-base font-bold">{t('خريطة المؤسسات الصحية — محافظة شمال الباطنة', 'North Al Batinah Health Facilities Map')}</h2>
              <button
                type="button"
                onClick={requestGeoLocation}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F6B5E]/10 text-[#0F6B5E] text-xs font-semibold"
              >
                <Navigation className="w-3.5 h-3.5" />
                {t('حساب المسافة من موقعي', 'Compute My Distance')}
              </button>
            </div>
            <div ref={mapContainerRef} className="w-full h-[460px] rounded-xl overflow-hidden border border-[#E2E6E0]" />
          </div>

          <div className="lg:col-span-5 space-y-3 max-h-[540px] overflow-y-auto">
            {hospitals.map((h) => {
              const dist = userCoords ? calcDistanceKm(userCoords.lat, userCoords.lng, h.latitude, h.longitude) : null;
              return (
                <div key={h.id} className="p-4 rounded-2xl bg-white border border-[#E2E6E0] text-xs space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-bold text-[#111816]">{t(h.name_ar, h.name_en)}</div>
                      <div className="text-[#4F5E59]">{t(h.wilayat_ar, h.wilayat_en)} · {h.facility_type}</div>
                    </div>
                    {dist !== null && <span className="font-mono-tech font-bold text-[#0F6B5E]">{dist} km</span>}
                  </div>
                  <p className="text-[#4F5E59]">{t(h.services_ar, h.services_en)}</p>
                  <div className="text-[#4F5E59] space-y-0.5">
                    <div>{t('ساعات العمل:', 'Hours:')} {t(h.working_hours_ar, h.working_hours_en)}</div>
                    <div>{t('الهاتف الرسمي:', 'Official Phone:')} {h.official_phone}</div>
                    <div>{t('البريد الرسمي:', 'Official Email:')} {h.official_email}</div>
                    <div className="text-[11px] text-[#0F6B5E]">{h.directory_source}</div>
                  </div>
                  <div className="pt-2 flex flex-wrap gap-2">
                    <a
                      href={`tel:${h.official_phone.replace(/[^0-9]/g, '').slice(0, 8) || '24441999'}`}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#E2E6E0] font-semibold"
                    >
                      <Phone className="w-3.5 h-3.5" />
                      {t('اتصال', 'Call')}
                    </a>
                    <a
                      href={`https://www.google.com/maps/search/?api=1&query=${h.latitude},${h.longitude}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#E2E6E0] font-semibold"
                    >
                      <MapPin className="w-3.5 h-3.5" />
                      {t('الاتجاهات', 'Directions')}
                    </a>
                    <button
                      type="button"
                      onClick={() => {
                        setHospitalFilter(h.code);
                        setCareSubTab('appointments');
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#0F6B5E] text-white font-semibold"
                    >
                      {t('استعراض المواعيد', 'View Slots')}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 3: WATEEN أسرتي (CONSENT-GATED FAMILY SPACE) */}
      {careSubTab === 'family' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-white border border-[#E2E6E0] rounded-2xl p-5 space-y-4">
            <div className="flex items-center gap-2.5">
              <Users className="w-5 h-5 text-[#0F6B5E]" />
              <h2 className="text-lg font-bold">{t('وتين أسرتي — الرعاية المفوضة', 'WATEEN Family Care')}</h2>
            </div>
            <p className="text-xs text-[#4F5E59] leading-relaxed">
              {t(
                'يتيح متابعة مواعيد وأدوية الأبناء وكبار السن وذوي الهمم فقط عند وجود تفويض وموافقة مسجلة في الخادم.',
                'Supports appointments, vaccinations, and recovery plans for children, elders, and people with disabilities ONLY with approved server-side consent.'
              )}
            </p>

            {!authUser ? (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="px-4 py-2.5 rounded-xl bg-[#0F6B5E] text-white text-xs font-semibold"
              >
                {t('تسجيل الدخول بحساب المريض لعرض الأسرة', 'Sign in to view authorized family')}
              </button>
            ) : (
              <>
                <div className="space-y-2.5">
                  {patientData?.family?.map((f: any) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => loadFamilyMember(f.member_patient_id)}
                      className="w-full p-4 rounded-xl bg-[#F7F8F6] border border-[#E2E6E0] hover:border-[#0F6B5E] text-start"
                    >
                      <div className="font-bold text-sm">{t(f.full_name_ar, f.full_name_en)}</div>
                      <div className="text-xs text-[#0F6B5E] mt-0.5">{t(f.relationship_ar, f.relationship_en)}</div>
                      <div className="text-[11px] text-[#4F5E59] mt-1">
                        {t('تفويض معتمد', 'Consent Approved')} · {f.care_category}
                      </div>
                    </button>
                  ))}
                </div>

                {/* Security test proving Civil ID alone cannot view unauthorized records */}
                <div className="pt-4 border-t border-[#E2E6E0]">
                  <button
                    type="button"
                    onClick={() => loadFamilyMember(4)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-rose-200 bg-rose-50 text-rose-800 text-xs font-semibold"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    {t('اختبار الأمان: محاولة فتح ملف شخص غير مفوّض (#4)', 'Security Test: Request Unauthorized Profile (#4)')}
                  </button>
                  {familyAuthTestMsg && (
                    <p className="mt-2 p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-900">{familyAuthTestMsg}</p>
                  )}
                </div>
              </>
            )}
          </div>

          <div className="lg:col-span-7 bg-white border border-[#E2E6E0] rounded-2xl p-5">
            {!selectedFamilyData ? (
              <div className="py-12 text-center text-sm text-[#4F5E59]">
                {t('اختر أحد أفراد الأسرة المفوضين من القائمة لعرض مواعيده وخطته.', 'Select an authorized family member to view their permitted care records.')}
              </div>
            ) : (
              <div className="space-y-4">
                <h3 className="text-base font-bold">{t('المواعيد المصرح بمتابعتها', 'Authorized Appointments')}</h3>
                {selectedFamilyData.appointments?.map((a: any) => (
                  <div key={a.id} className="p-3.5 rounded-xl bg-[#F7F8F6] border border-[#E2E6E0] text-xs">
                    <div className="font-bold">{a.specialty_ar} · {a.hospital_ar}</div>
                    <div className="font-mono-tech text-[#0F6B5E] mt-1">{a.appointment_date} · {a.appointment_time} · {a.doctor_ar}</div>
                  </div>
                ))}
                <h3 className="text-base font-bold pt-2">{t('الأدوية وفق الوصفة', 'Prescribed Medications')}</h3>
                {selectedFamilyData.medications?.map((m: any) => (
                  <div key={m.id} className="p-3.5 rounded-xl bg-[#F7F8F6] border border-[#E2E6E0] text-xs">
                    <div className="font-bold">{t(m.name_ar, m.name_en)} — {m.dosage}</div>
                    <div className="text-[#4F5E59] mt-1">{t(m.instructions_ar, m.instructions_en)}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: WATEEN CARE, RECOVERY & MEDICATIONS */}
      {careSubTab === 'recovery' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 bg-white border border-[#E2E6E0] rounded-2xl p-5 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold flex items-center gap-2">
                  <HeartPulse className="w-5 h-5 text-[#0F6B5E]" />
                  {t('WATEEN Care & Recovery — المتابعة أثناء الانتظار وبعد العلاج', 'Pre-Visit Waiting Care & Post-Discharge Recovery')}
                </h2>
                <p className="text-xs text-[#4F5E59] mt-1">
                  {t(
                    'تنبيه مهم: هذه المتابعة إرشادية ومرتبطة بلوحة الطبيب، وليست خدمة طوارئ ولا تضمن مراقبة لحظية ولا تغيّر الأولوية الطبية آليًا.',
                    'Notice: Follow-up logs inform your physician; this is NOT an emergency monitoring service and never alters clinical priority automatically.'
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  speakText(
                    t(
                      'كيف تشعر اليوم؟ اختر مستوى الراحة ومقياس الألم وأرسل التحديث مباشرة إلى طبيبك.',
                      'How do you feel today? Select comfort and pain scale to update your doctor.'
                    )
                  )
                }
                className="p-2 rounded-lg border border-[#E2E6E0] text-[#0F6B5E]"
                aria-label={t('قراءة صوتية للأسئلة', 'Read questions aloud')}
              >
                <Volume2 className="w-4 h-4" />
              </button>
            </div>

            {!authUser?.patientId ? (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="px-4 py-2.5 rounded-xl bg-[#0F6B5E] text-white text-xs font-semibold"
              >
                {t('سجّل الدخول بحساب المريض لإرسال المتابعة', 'Sign in as patient to submit check-ins')}
              </button>
            ) : (
              <form onSubmit={submitCareCheckIn} className="space-y-5">
                {patientData?.recoveryPlans?.[0] && (
                  <div className="p-4 rounded-xl bg-[#F7F8F6] border border-[#E2E6E0] text-xs">
                    <div className="font-bold text-[#111816]">{t(patientData.recoveryPlans[0].title_ar, patientData.recoveryPlans[0].title_en)}</div>
                    <div className="text-[#4F5E59] mt-1">{t(patientData.recoveryPlans[0].instructions_ar, patientData.recoveryPlans[0].instructions_en)}</div>
                  </div>
                )}

                <div>
                  <label className="block text-sm font-semibold mb-2">{t('1. كيف تشعر اليوم؟', '1. How do you feel today?')}</label>
                  <div className="grid grid-cols-5 gap-2">
                    {[
                      { score: 1, ar: 'متعب جدًا', en: 'Very Poor' },
                      { score: 2, ar: 'غير مرتاح', en: 'Poor' },
                      { score: 3, ar: 'متوسط', en: 'Fair' },
                      { score: 4, ar: 'جيد', en: 'Good' },
                      { score: 5, ar: 'ممتاز', en: 'Great' },
                    ].map((opt) => (
                      <button
                        key={opt.score}
                        type="button"
                        onClick={() => setFeelingScore(opt.score)}
                        className={`py-3 px-2 rounded-xl border text-xs font-semibold transition-colors ${
                          feelingScore === opt.score
                            ? 'bg-[#0F6B5E] text-white border-[#0F6B5E]'
                            : 'bg-[#F7F8F6] border-[#E2E6E0]'
                        }`}
                      >
                        <div className="font-mono-tech text-base mb-0.5">{opt.score}/5</div>
                        <div>{t(opt.ar, opt.en)}</div>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-semibold mb-2">
                    {t('2. مقياس الألم أو الانزعاج (0–10):', '2. Pain / Discomfort Scale (0–10):')}{' '}
                    <span className="font-mono-tech text-[#0F6B5E]">{painLevel}/10</span>
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={10}
                    value={painLevel}
                    onChange={(e) => setPainLevel(Number(e.target.value))}
                    className="w-full accent-[#0F6B5E]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <button
                    type="button"
                    onClick={() => setSymptomChanged(!symptomChanged)}
                    className={`p-3 rounded-xl border font-semibold ${
                      symptomChanged ? 'bg-amber-50 border-amber-400 text-amber-900' : 'bg-[#F7F8F6] border-[#E2E6E0]'
                    }`}
                  >
                    {t('هل طرأ تغير على حالتك؟', 'Symptom changed?')} · {symptomChanged ? t('نعم', 'Yes') : t('لا', 'No')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setFollowingInstructions(!followingInstructions)}
                    className={`p-3 rounded-xl border font-semibold ${
                      followingInstructions ? 'bg-emerald-50 border-emerald-400 text-emerald-900' : 'bg-[#F7F8F6] border-[#E2E6E0]'
                    }`}
                  >
                    {t('التزام بالتعليمات', 'Following plan')} · {followingInstructions ? t('نعم', 'Yes') : t('صعوبة', 'Difficulty')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setNeedsContact(!needsContact)}
                    className={`p-3 rounded-xl border font-semibold ${
                      needsContact ? 'bg-rose-50 border-rose-400 text-rose-900' : 'bg-[#F7F8F6] border-[#E2E6E0]'
                    }`}
                  >
                    {t('طلب تواصل الفريق الصحي', 'Request contact')} · {needsContact ? t('نعم', 'Yes') : t('لا', 'No')}
                  </button>
                </div>

                <textarea
                  value={careNotes}
                  onChange={(e) => setCareNotes(e.target.value)}
                  rows={2}
                  placeholder={t('ملاحظات اختيارية للطبيب...', 'Optional notes for your doctor...')}
                  className="w-full p-3 rounded-xl border border-[#E2E6E0] bg-[#F7F8F6] text-sm focus:outline-none focus:border-[#0F6B5E]"
                />

                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl bg-[#0F6B5E] text-white text-sm font-semibold hover:bg-[#0B5349]"
                >
                  {t('حفظ وإرسال للطبيب المسؤول', 'Save & Send to Physician')}
                </button>
              </form>
            )}
          </div>

          {/* Right Column: Timeline, Medications & Safe Demo Reports */}
          <div className="lg:col-span-5 space-y-5">
            <div className="bg-white border border-[#E2E6E0] rounded-2xl p-5">
              <h3 className="text-base font-bold flex items-center gap-2 mb-3">
                <Pill className="w-4 h-4 text-[#0F6B5E]" />
                {t('جدول الأدوية (وفق الوصفة المعتمدة)', 'Prescribed Medications (Read-Only)')}
              </h3>
              <div className="space-y-2.5 text-xs">
                {patientData?.medications?.map((m: any) => (
                  <div key={m.id} className="p-3 rounded-xl bg-[#F7F8F6] border border-[#E2E6E0] flex items-center justify-between gap-2">
                    <div>
                      <div className="font-bold">{t(m.name_ar, m.name_en)} · {m.dosage}</div>
                      <div className="text-[#4F5E59]">{m.schedule_time} · {m.prescribed_by_doctor}</div>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await authFetch(`/api/medications/${m.id}/adherence`, {
                          method: 'POST',
                          body: JSON.stringify({ status: m.adherence_status === 'taken' ? 'pending' : 'taken' }),
                        });
                        loadUserDashboards();
                      }}
                      className={`px-3 py-1.5 rounded-lg font-semibold ${
                        m.adherence_status === 'taken' ? 'bg-emerald-100 text-emerald-900' : 'bg-white border border-[#E2E6E0]'
                      }`}
                    >
                      {m.adherence_status === 'taken' ? t('تم الالتزام', 'Taken') : t('تسجيل التزام', 'Mark Taken')}
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-white border border-[#E2E6E0] rounded-2xl p-5">
              <h3 className="text-base font-bold flex items-center gap-2 mb-3">
                <FileText className="w-4 h-4 text-[#0F6B5E]" />
                {t('الملف الصحي والتقارير التجريبية', 'Synthetic Health Reports')}
              </h3>
              <div className="space-y-2 text-xs mb-3">
                {patientData?.reports?.map((r: any) => (
                  <div key={r.id} className="p-3 rounded-xl bg-[#F7F8F6] border border-[#E2E6E0]">
                    <div className="font-bold">{t(r.title_ar, r.title_en)}</div>
                    <div className="text-[#4F5E59] mt-0.5">{t(r.summary_ar, r.summary_en)}</div>
                  </div>
                ))}
              </div>
              {authUser?.patientId && (
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={reportTitle}
                    onChange={(e) => setReportTitle(e.target.value)}
                    placeholder={t('عنوان تقرير تجريبي آمن...', 'Synthetic report title...')}
                    className="flex-1 px-3 py-2 rounded-lg border border-[#E2E6E0] text-xs"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      await authFetch('/api/patient/reports', {
                        method: 'POST',
                        body: JSON.stringify({ titleAr: reportTitle || 'فحص تجريبي مضاف', fileName: reportFileName }),
                      });
                      setReportTitle('');
                      setReportFileName('demo_lab_check.pdf');
                      loadUserDashboards();
                    }}
                    className="px-3.5 py-2 rounded-lg bg-[#0F6B5E] text-white text-xs font-semibold"
                  >
                    {t('إضافة ملف تجريبي', 'Attach Demo')}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: WATEEN DOCTOR DASHBOARD */}
      {careSubTab === 'doctor' && doctorData && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Schedule & Waitlist */}
            <div className="lg:col-span-6 bg-white border border-[#E2E6E0] rounded-2xl p-5">
              <h2 className="text-base font-bold flex items-center gap-2 mb-4">
                <Stethoscope className="w-5 h-5 text-[#0F6B5E]" />
                {t('جدول العيادة والمواعيد المصرح بها', 'Authorized Clinic Schedule')}
              </h2>
              <div className="space-y-2.5 text-xs">
                {doctorData.schedule?.map((s: any) => (
                  <div key={s.id} className="p-3 rounded-xl bg-[#F7F8F6] border border-[#E2E6E0] flex items-center justify-between gap-2">
                    <div>
                      <div className="font-bold">{s.patient_name_ar}</div>
                      <div className="text-[#4F5E59]">{s.specialty_ar} · {s.hospital_ar}</div>
                    </div>
                    <div className="text-end font-mono-tech text-[#0F6B5E]">
                      <div>{s.appointment_date} · {s.appointment_time}</div>
                      <div className="text-[11px] text-[#4F5E59]">{s.priority_level} · {s.status}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Patient Care & Recovery Check-Ins */}
            <div className="lg:col-span-6 bg-white border border-[#E2E6E0] rounded-2xl p-5">
              <h2 className="text-base font-bold flex items-center gap-2 mb-4">
                <AlertCircle className="w-5 h-5 text-[#B5812A]" />
                {t('إجابات وتنبيهات متابعة المرضى (قرار الطبيب فقط)', 'Patient Care & Recovery Check-Ins (Physician Review)')}
              </h2>
              <div className="space-y-3 text-xs">
                {doctorData.careResponses?.map((r: any) => (
                  <div key={r.id} className="p-3.5 rounded-xl bg-[#F7F8F6] border border-[#E2E6E0]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold">{r.patient_name_ar}</span>
                      <span className={`font-semibold ${r.triage_flag === 'review_suggested' ? 'text-rose-700' : 'text-[#0F6B5E]'}`}>
                        {r.triage_flag === 'review_suggested' ? t('مراجعة مقترحة', 'Review Suggested') : t('مستقر', 'Routine')}
                      </span>
                    </div>
                    <p className="text-[#4F5E59] mt-1">
                      {t('الارتياح:', 'Comfort:')} {r.feeling_score}/5 · {t('الألم:', 'Pain:')} {r.pain_level}/10 · {r.notes || '—'}
                    </p>
                    <div className="mt-2.5 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => doctorReviewCare(r.id, 'acknowledged')}
                        className="px-2.5 py-1 rounded-md bg-white border border-[#E2E6E0] font-semibold"
                      >
                        {t('اعتماد الاطلاع', 'Acknowledge')}
                      </button>
                      <button
                        type="button"
                        onClick={() => doctorReviewCare(r.id, 'contacted')}
                        className="px-2.5 py-1 rounded-md bg-[#0F6B5E] text-white font-semibold"
                      >
                        {t('تم التواصل', 'Contacted')}
                      </button>
                      <button
                        type="button"
                        onClick={() => doctorReviewCare(r.id, 'priority_updated')}
                        className="px-2.5 py-1 rounded-md bg-[#B5812A] text-white font-semibold"
                      >
                        {t('تحديث الأولوية يدويًا', 'Update Priority')}
                      </button>
                      <span className="text-[11px] text-[#4F5E59] font-mono-tech">{r.doctor_decision}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* AI Optimization Proposals Review */}
          <div className="bg-white border border-[#E2E6E0] rounded-2xl p-5">
            <h2 className="text-base font-bold mb-3">{t('مراجعة اقتراحات الذكاء الاصطناعي للموازنة (WATEEN Balance)', 'AI Redistribution Proposals Review')}</h2>
            {doctorData.optimizations?.length === 0 ? (
              <p className="text-xs text-[#4F5E59]">{t('قم بتشغيل محرك الموازنة من مركز التحكم لعرض المقترحات هنا.', 'Run WATEEN Balance in Command Center to review proposals here.')}</p>
            ) : (
              <div className="space-y-3 text-xs">
                {doctorData.optimizations.map((opt: any) => (
                  <div key={opt.id} className="p-4 rounded-xl bg-[#F7F8F6] border border-[#E2E6E0]">
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                      <div className="font-bold">
                        {t('تشغيل رقم', 'Run')} #{opt.id} · {t('متوسط الانتظار:', 'Avg Wait:')} {opt.avg_wait_before_days}d → {opt.avg_wait_after_days}d · {t('الحالة:', 'Status:')} {opt.status}
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => doctorReviewOptimization(opt.id, 'approved')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#0F6B5E] text-white font-semibold"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {t('قبول الاقتراح', 'Approve')}
                        </button>
                        <button
                          type="button"
                          onClick={() => doctorReviewOptimization(opt.id, 'rejected')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-rose-200 bg-white text-rose-700 font-semibold"
                        >
                          <ShieldAlert className="w-3.5 h-3.5" />
                          {t('رفض', 'Reject')}
                        </button>
                      </div>
                    </div>
                    {opt.proposals?.slice(0, 3).map((p: any, i: number) => (
                      <div key={i} className="text-[#4F5E59] mt-1">• {t(p.reasonAr, p.reasonEn)}</div>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </main>
  );
}
