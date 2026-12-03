import { getDb } from '../../database/db.js';

interface ApptFeatureRow {
  id: number;
  wait_days_from_booking: number;
  no_show_count: number;
  reminder_confirmed: number;
  distance_km: number;
  appointment_time: string;
  appointment_date: string;
  status: string;
  hospital_ar: string;
  specialty_ar: string;
  patient_name_ar: string;
}

export interface NoShowModelEvaluation {
  model: string;
  accuracy: number;
  precision: number;
  recall: number;
  f1Score: number;
  rocAuc: number;
  confusionMatrix: { tp: number; fp: number; tn: number; fn: number };
}

export interface NoShowPredictionResult {
  sampleCount: number;
  trainCount: number;
  testCount: number;
  bestModel: string;
  policyNoticeAr: string;
  policyNoticeEn: string;
  models: NoShowModelEvaluation[];
  calibrationBuckets: Array<{ bucket: string; predictedAvg: number; observedRate: number; count: number }>;
  upcomingRiskList: Array<{
    appointmentId: number;
    patientLabel: string;
    hospitalAr: string;
    specialtyAr: string;
    appointmentDate: string;
    noShowProbability: number;
    riskTier: 'high' | 'moderate' | 'low';
    recommendedSupportActionAr: string;
    recommendedSupportActionEn: string;
    autoCancelAllowed: false;
  }>;
}

function sigmoid(z: number): number {
  return 1 / (1 + Math.exp(-Math.max(-20, Math.min(20, z))));
}

function toFeatures(r: ApptFeatureRow): number[] {
  const hour = Number(r.appointment_time.split(':')[0] || 9);
  const isAfternoon = hour >= 12 ? 1 : 0;
  return [
    1,
    r.wait_days_from_booking / 45,
    r.no_show_count / 3,
    r.reminder_confirmed ? 0 : 1,
    r.distance_km / 60,
    isAfternoon,
  ];
}

function trainLogisticRegression(X: number[][], y: number[]): (x: number[]) => number {
  const dims = X[0].length;
  const w = Array(dims).fill(0);
  const lr = 0.35;
  for (let epoch = 0; epoch < 250; epoch++) {
    const grad = Array(dims).fill(0);
    for (let i = 0; i < X.length; i++) {
      const p = sigmoid(X[i].reduce((s, xi, j) => s + xi * w[j], 0));
      const err = p - y[i];
      for (let j = 0; j < dims; j++) grad[j] += err * X[i][j];
    }
    for (let j = 0; j < dims; j++) {
      w[j] -= (lr / X.length) * (grad[j] + 0.01 * w[j]);
    }
  }
  return (x: number[]) => sigmoid(x.reduce((s, xi, j) => s + xi * w[j], 0));
}

function trainStumpEnsemble(X: number[][], y: number[], boosted: boolean): (x: number[]) => number {
  // Reproducible decision stump ensemble (simulating RF / GBDT classifiers)
  const stumps: Array<{ feature: number; thresh: number; highProb: number; lowProb: number; weight: number }> = [];
  const dims = X[0].length;
  for (let f = 1; f < dims; f++) {
    const vals = Array.from(new Set(X.map((r) => r[f]))).sort((a, b) => a - b);
    const thresh = vals[Math.floor(vals.length / 2)] ?? 0.5;
    let highPos = 0,
      highTot = 0,
      lowPos = 0,
      lowTot = 0;
    for (let i = 0; i < X.length; i++) {
      if (X[i][f] > thresh) {
        highTot++;
        highPos += y[i];
      } else {
        lowTot++;
        lowPos += y[i];
      }
    }
    const highProb = (highPos + 0.5) / (highTot + 1);
    const lowProb = (lowPos + 0.5) / (lowTot + 1);
    const separation = Math.abs(highProb - lowProb);
    stumps.push({
      feature: f,
      thresh,
      highProb,
      lowProb,
      weight: boosted ? 1 + separation * 2.5 : 1,
    });
  }
  const totalWeight = stumps.reduce((s, st) => s + st.weight, 0) || 1;
  return (x: number[]) => {
    const score = stumps.reduce((s, st) => s + st.weight * (x[st.feature] > st.thresh ? st.highProb : st.lowProb), 0);
    return Math.min(0.98, Math.max(0.02, score / totalWeight));
  };
}

function evaluateClassifier(name: string, yTrue: number[], probs: number[]): NoShowModelEvaluation {
  let tp = 0,
    fp = 0,
    tn = 0,
    fn = 0;
  for (let i = 0; i < yTrue.length; i++) {
    const pred = probs[i] >= 0.45 ? 1 : 0;
    if (pred === 1 && yTrue[i] === 1) tp++;
    else if (pred === 1 && yTrue[i] === 0) fp++;
    else if (pred === 0 && yTrue[i] === 0) tn++;
    else fn++;
  }
  const n = Math.max(1, yTrue.length);
  const accuracy = Number(((tp + tn) / n).toFixed(3));
  const precision = tp + fp > 0 ? Number((tp / (tp + fp)).toFixed(3)) : 0;
  const recall = tp + fn > 0 ? Number((tp / (tp + fn)).toFixed(3)) : 0;
  const f1Score = precision + recall > 0 ? Number(((2 * precision * recall) / (precision + recall)).toFixed(3)) : 0;

  // Compute ROC-AUC via pairwise concordance
  const pos = probs.filter((_, i) => yTrue[i] === 1);
  const neg = probs.filter((_, i) => yTrue[i] === 0);
  let wins = 0;
  for (const p of pos) {
    for (const q of neg) {
      if (p > q) wins += 1;
      else if (p === q) wins += 0.5;
    }
  }
  const rocAuc = pos.length && neg.length ? Number((wins / (pos.length * neg.length)).toFixed(3)) : 0.5;

  return { model: name, accuracy, precision, recall, f1Score, rocAuc, confusionMatrix: { tp, fp, tn, fn } };
}

export function runNoShowPrediction(): NoShowPredictionResult {
  const db = getDb();
  const histRows = db
    .prepare(
      `SELECT a.id, a.wait_days_from_booking, p.no_show_count, a.reminder_confirmed, a.distance_km,
              a.appointment_time, a.appointment_date, a.status,
              h.name_ar as hospital_ar, s.name_ar as specialty_ar, u.full_name_ar as patient_name_ar
       FROM Appointments a
       JOIN Patients p ON a.patient_id = p.id
       JOIN Users u ON p.user_id = u.id
       JOIN Hospitals h ON a.hospital_id = h.id
       JOIN Specialties s ON a.specialty_id = s.id
       WHERE a.status IN ('completed', 'no_show')
       ORDER BY a.appointment_date ASC`
    )
    .all() as unknown as ApptFeatureRow[];

  const X = histRows.map(toFeatures);
  const y = histRows.map((r) => (r.status === 'no_show' ? 1 : 0));

  const split = Math.max(8, Math.floor(histRows.length * 0.75));
  const XTrain = X.slice(0, split);
  const yTrain = y.slice(0, split);
  const XTest = X.slice(split);
  const yTest = y.slice(split);

  const logFn = trainLogisticRegression(XTrain, yTrain);
  const rfFn = trainStumpEnsemble(XTrain, yTrain, false);
  const gbFn = trainStumpEnsemble(XTrain, yTrain, true);

  const logProbs = XTest.map(logFn);
  const rfProbs = XTest.map(rfFn);
  const gbProbs = XTest.map(gbFn);

  const evals = [
    evaluateClassifier('Logistic Regression', yTest, logProbs),
    evaluateClassifier('Random Forest Ensemble', yTest, rfProbs),
    evaluateClassifier('Gradient Boosted Classifier', yTest, gbProbs),
  ].sort((a, b) => b.f1Score - a.f1Score);

  const bestName = evals[0].model;
  const fullFn =
    bestName.startsWith('Logistic')
      ? trainLogisticRegression(X, y)
      : bestName.startsWith('Random')
      ? trainStumpEnsemble(X, y, false)
      : trainStumpEnsemble(X, y, true);

  const bestTestProbs = bestName.startsWith('Logistic') ? logProbs : bestName.startsWith('Random') ? rfProbs : gbProbs;
  const buckets = [
    { label: '0%–33%', min: 0, max: 0.33 },
    { label: '33%–66%', min: 0.33, max: 0.66 },
    { label: '66%–100%', min: 0.66, max: 1.01 },
  ].map((b) => {
    const idxs = bestTestProbs.map((p, idx) => (p >= b.min && p < b.max ? idx : -1)).filter((i) => i >= 0);
    const predAvg = idxs.length ? idxs.reduce((s, i) => s + bestTestProbs[i], 0) / idxs.length : 0;
    const obsRate = idxs.length ? idxs.reduce((s, i) => s + yTest[i], 0) / idxs.length : 0;
    return {
      bucket: b.label,
      predictedAvg: Number(predAvg.toFixed(2)),
      observedRate: Number(obsRate.toFixed(2)),
      count: idxs.length,
    };
  });

  const upcomingRows = db
    .prepare(
      `SELECT a.id, a.wait_days_from_booking, p.no_show_count, a.reminder_confirmed, a.distance_km,
              a.appointment_time, a.appointment_date, a.status,
              h.name_ar as hospital_ar, s.name_ar as specialty_ar, u.full_name_ar as patient_name_ar
       FROM Appointments a
       JOIN Patients p ON a.patient_id = p.id
       JOIN Users u ON p.user_id = u.id
       JOIN Hospitals h ON a.hospital_id = h.id
       JOIN Specialties s ON a.specialty_id = s.id
       WHERE a.status IN ('scheduled', 'confirmed')
       ORDER BY a.appointment_date ASC`
    )
    .all() as unknown as ApptFeatureRow[];

  const upcomingRiskList = upcomingRows.map((r) => {
    const prob = Number(fullFn(toFeatures(r)).toFixed(2));
    const riskTier: 'high' | 'moderate' | 'low' = prob >= 0.55 ? 'high' : prob >= 0.3 ? 'moderate' : 'low';
    return {
      appointmentId: r.id,
      patientLabel: r.patient_name_ar,
      hospitalAr: r.hospital_ar,
      specialtyAr: r.specialty_ar,
      appointmentDate: r.appointment_date,
      noShowProbability: prob,
      riskTier,
      recommendedSupportActionAr:
        riskTier === 'high'
          ? 'إرسال تذكير صوتي/رسالة قبل 72 ساعة وعرض نقل الموعد لمركز أقرب أو موعد مبكر.'
          : riskTier === 'moderate'
          ? 'تذكير تأكيد الحضور قبل 48 ساعة مع تسهيل إعادة الجدولة.'
          : 'تذكير قياسي قبل الموعد بـ 24 ساعة.',
      recommendedSupportActionEn:
        riskTier === 'high'
          ? 'Send 72h supportive reminder + offer closer clinic or earlier slot.'
          : riskTier === 'moderate'
          ? 'Send 48h attendance confirmation prompt.'
          : 'Standard 24h reminder.',
      autoCancelAllowed: false as const,
    };
  });

  return {
    sampleCount: histRows.length,
    trainCount: XTrain.length,
    testCount: XTest.length,
    bestModel: bestName,
    policyNoticeAr: 'توقعات عدم الحضور تُستخدم لتحسين التذكيرات وتوفير بدائل مناسبة فقط، ويُمنع تمامًا إلغاء موعد المريض آليًا.',
    policyNoticeEn: 'No-show probabilities support tailored reminders only; automated appointment cancellation is strictly prohibited.',
    models: evals,
    calibrationBuckets: buckets,
    upcomingRiskList,
  };
}
