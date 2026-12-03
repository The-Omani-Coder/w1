import { getDb } from '../../database/db.js';

interface CapacityRow {
  record_date: string;
  day_of_week: number;
  doctors_count: number;
  total_capacity: number;
  booked_count: number;
  cancellations_count: number;
  no_shows_count: number;
  waitlist_count: number;
  avg_wait_days: number;
}

export interface ForecastModelMetrics {
  model: string;
  mae: number;
  rmse: number;
  r2: number;
}

export interface ForecastOutput {
  hospitalCode: string;
  hospitalNameAr: string;
  hospitalNameEn: string;
  specialtyCode: string;
  specialtyNameAr: string;
  specialtyNameEn: string;
  sampleCount: number;
  trainCount: number;
  testCount: number;
  bestModel: string;
  disclaimer_ar: string;
  disclaimer_en: string;
  modelComparison: ForecastModelMetrics[];
  evaluationSeries: Array<{
    date: string;
    actual: number;
    predicted: number;
    error: number;
    capacity: number;
  }>;
  upcomingForecast: Array<{
    date: string;
    dayOfWeek: number;
    predictedDemand: number;
    capacity: number;
    occupancyPct: number;
    estimatedWaitDays: number;
    pressureLevel: 'high' | 'moderate' | 'available';
  }>;
  availableAlternatives: Array<{
    hospitalCode: string;
    hospitalNameAr: string;
    hospitalNameEn: string;
    avgOccupancyPct: number;
    avgWaitDays: number;
  }>;
}

function extractFeatures(r: CapacityRow, idx: number, totalLen: number): number[] {
  const isSunMon = r.day_of_week === 0 || r.day_of_week === 1 ? 1 : 0;
  const isThu = r.day_of_week === 4 ? 1 : 0;
  const t = totalLen > 1 ? idx / (totalLen - 1) : 0.5;
  return [1, t, isSunMon, isThu, r.doctors_count, r.waitlist_count / 30];
}

// OLS Ridge Regression via Gaussian elimination
function trainLinearRegression(X: number[][], y: number[]): (x: number[]) => number {
  const dims = X[0].length;
  const A: number[][] = Array.from({ length: dims }, () => Array(dims).fill(0));
  const b: number[] = Array(dims).fill(0);
  const lambda = 0.05;

  for (let i = 0; i < X.length; i++) {
    for (let j = 0; j < dims; j++) {
      b[j] += X[i][j] * y[i];
      for (let k = 0; k < dims; k++) {
        A[j][k] += X[i][j] * X[i][k];
      }
    }
  }
  for (let d = 0; d < dims; d++) A[d][d] += lambda;

  // Solve A * w = b
  const aug = A.map((row, i) => [...row, b[i]]);
  for (let i = 0; i < dims; i++) {
    let maxRow = i;
    for (let k = i + 1; k < dims; k++) {
      if (Math.abs(aug[k][i]) > Math.abs(aug[maxRow][i])) maxRow = k;
    }
    [aug[i], aug[maxRow]] = [aug[maxRow], aug[i]];
    const pivot = aug[i][i] || 1e-8;
    for (let j = i; j <= dims; j++) aug[i][j] /= pivot;
    for (let k = 0; k < dims; k++) {
      if (k !== i) {
        const factor = aug[k][i];
        for (let j = i; j <= dims; j++) aug[k][j] -= factor * aug[i][j];
      }
    }
  }
  const w = aug.map((row) => row[dims]);
  return (x: number[]) => x.reduce((sum, xi, idx) => sum + xi * w[idx], 0);
}

interface TreeNode {
  feature?: number;
  threshold?: number;
  left?: TreeNode;
  right?: TreeNode;
  value?: number;
}

function buildRegressionTree(X: number[][], y: number[], depth: number, maxDepth: number): TreeNode {
  if (depth >= maxDepth || y.length <= 4) {
    const mean = y.reduce((a, b) => a + b, 0) / Math.max(1, y.length);
    return { value: mean };
  }
  let bestFeature = -1;
  let bestThreshold = 0;
  let bestLoss = Infinity;
  const dims = X[0].length;

  for (let f = 1; f < dims; f++) {
    const vals = Array.from(new Set(X.map((r) => r[f]))).sort((a, b) => a - b);
    for (let v = 0; v < vals.length - 1; v++) {
      const thresh = (vals[v] + vals[v + 1]) / 2;
      const leftY: number[] = [];
      const rightY: number[] = [];
      for (let i = 0; i < X.length; i++) {
        if (X[i][f] <= thresh) leftY.push(y[i]);
        else rightY.push(y[i]);
      }
      if (leftY.length === 0 || rightY.length === 0) continue;
      const lMean = leftY.reduce((a, b) => a + b, 0) / leftY.length;
      const rMean = rightY.reduce((a, b) => a + b, 0) / rightY.length;
      const loss =
        leftY.reduce((s, val) => s + (val - lMean) ** 2, 0) +
        rightY.reduce((s, val) => s + (val - rMean) ** 2, 0);
      if (loss < bestLoss) {
        bestLoss = loss;
        bestFeature = f;
        bestThreshold = thresh;
      }
    }
  }

  if (bestFeature === -1) {
    return { value: y.reduce((a, b) => a + b, 0) / y.length };
  }
  const leftX: number[][] = [];
  const leftY: number[] = [];
  const rightX: number[][] = [];
  const rightY: number[] = [];
  for (let i = 0; i < X.length; i++) {
    if (X[i][bestFeature] <= bestThreshold) {
      leftX.push(X[i]);
      leftY.push(y[i]);
    } else {
      rightX.push(X[i]);
      rightY.push(y[i]);
    }
  }
  return {
    feature: bestFeature,
    threshold: bestThreshold,
    left: buildRegressionTree(leftX, leftY, depth + 1, maxDepth),
    right: buildRegressionTree(rightX, rightY, depth + 1, maxDepth),
  };
}

function evalTree(node: TreeNode, x: number[]): number {
  if (node.value !== undefined) return node.value;
  if (x[node.feature!] <= node.threshold!) return evalTree(node.left!, x);
  return evalTree(node.right!, x);
}

function trainRandomForest(X: number[][], y: number[]): (x: number[]) => number {
  const trees: TreeNode[] = [];
  const n = X.length;
  for (let t = 0; t < 12; t++) {
    const sampleX: number[][] = [];
    const sampleY: number[] = [];
    for (let i = 0; i < n; i++) {
      // Deterministic pseudo-bootstrap (reproducible seed)
      const idx = (i * 7 + t * 13) % n;
      sampleX.push(X[idx]);
      sampleY.push(y[idx]);
    }
    trees.push(buildRegressionTree(sampleX, sampleY, 0, 3));
  }
  return (x: number[]) => trees.reduce((s, tr) => s + evalTree(tr, x), 0) / trees.length;
}

function trainGradientBoosting(X: number[][], y: number[]): (x: number[]) => number {
  const baseMean = y.reduce((a, b) => a + b, 0) / Math.max(1, y.length);
  const preds = Array(y.length).fill(baseMean);
  const trees: TreeNode[] = [];
  const lr = 0.22;

  for (let m = 0; m < 15; m++) {
    const residuals = y.map((yi, i) => yi - preds[i]);
    const tree = buildRegressionTree(X, residuals, 0, 2);
    trees.push(tree);
    for (let i = 0; i < X.length; i++) {
      preds[i] += lr * evalTree(tree, X[i]);
    }
  }
  return (x: number[]) => baseMean + trees.reduce((s, tr) => s + lr * evalTree(tr, x), 0);
}

function computeMetrics(actual: number[], predicted: number[]): { mae: number; rmse: number; r2: number } {
  const n = Math.max(1, actual.length);
  let absSum = 0;
  let sqSum = 0;
  const mean = actual.reduce((a, b) => a + b, 0) / n;
  let totSum = 0;
  for (let i = 0; i < actual.length; i++) {
    const err = actual[i] - predicted[i];
    absSum += Math.abs(err);
    sqSum += err * err;
    totSum += (actual[i] - mean) ** 2;
  }
  const mae = Number((absSum / n).toFixed(2));
  const rmse = Number(Math.sqrt(sqSum / n).toFixed(2));
  const r2 = totSum > 1e-6 ? Number((1 - sqSum / totSum).toFixed(3)) : 0;
  return { mae, rmse, r2 };
}

export function runDemandForecast(params: {
  hospitalCode?: string;
  specialtyCode?: string;
  doctorsOverride?: number;
  capacityOverride?: number;
  startDate?: string;
}): ForecastOutput {
  const db = getDb();
  const hospitalCode = params.hospitalCode || 'SOHAR_HOSP';
  const specialtyCode = params.specialtyCode || 'ophthalmology';

  const hosp = db
    .prepare('SELECT id, code, name_ar, name_en FROM Hospitals WHERE code = ?')
    .get(hospitalCode) as { id: number; code: string; name_ar: string; name_en: string } | undefined;
  const spec = db
    .prepare('SELECT id, code, name_ar, name_en FROM Specialties WHERE code = ?')
    .get(specialtyCode) as { id: number; code: string; name_ar: string; name_en: string } | undefined;

  const targetHosp = hosp || (db.prepare('SELECT id, code, name_ar, name_en FROM Hospitals LIMIT 1').get() as { id: number; code: string; name_ar: string; name_en: string });
  const targetSpec = spec || (db.prepare('SELECT id, code, name_ar, name_en FROM Specialties LIMIT 1').get() as { id: number; code: string; name_ar: string; name_en: string });

  let rows = db
    .prepare(
      `SELECT record_date, day_of_week, doctors_count, total_capacity, booked_count, cancellations_count, no_shows_count, waitlist_count, avg_wait_days
       FROM ClinicCapacity
       WHERE hospital_id = ? AND specialty_id = ?
       ORDER BY record_date ASC`
    )
    .all(targetHosp.id, targetSpec.id) as unknown as CapacityRow[];

  if (rows.length < 10) {
    rows = db
      .prepare(
        `SELECT record_date, day_of_week, doctors_count, total_capacity, booked_count, cancellations_count, no_shows_count, waitlist_count, avg_wait_days
         FROM ClinicCapacity
         ORDER BY record_date ASC
         LIMIT 45`
      )
      .all() as unknown as CapacityRow[];
  }

  const X = rows.map((r, i) => extractFeatures(r, i, rows.length));
  const y = rows.map((r) => r.booked_count);

  const splitIdx = Math.max(5, Math.floor(rows.length * 0.8));
  const XTrain = X.slice(0, splitIdx);
  const yTrain = y.slice(0, splitIdx);
  const XTest = X.slice(splitIdx);
  const yTest = y.slice(splitIdx);
  const testRows = rows.slice(splitIdx);

  const lrPredict = trainLinearRegression(XTrain, yTrain);
  const rfPredict = trainRandomForest(XTrain, yTrain);
  const gbPredict = trainGradientBoosting(XTrain, yTrain);

  const lrPreds = XTest.map(lrPredict);
  const rfPreds = XTest.map(rfPredict);
  const gbPreds = XTest.map(gbPredict);

  const models: Array<{ name: string; fn: (x: number[]) => number; metrics: { mae: number; rmse: number; r2: number }; preds: number[] }> = [
    { name: 'Linear Regression (OLS)', fn: lrPredict, metrics: computeMetrics(yTest, lrPreds), preds: lrPreds },
    { name: 'Random Forest (12 Trees)', fn: rfPredict, metrics: computeMetrics(yTest, rfPreds), preds: rfPreds },
    { name: 'Gradient Boosting (15 Trees)', fn: gbPredict, metrics: computeMetrics(yTest, gbPreds), preds: gbPreds },
  ];

  models.sort((a, b) => a.metrics.rmse - b.metrics.rmse);
  const winner = models[0];

  const evaluationSeries = testRows.map((r, i) => {
    const pred = Number(winner.preds[i].toFixed(1));
    return {
      date: r.record_date,
      actual: r.booked_count,
      predicted: pred,
      error: Number((r.booked_count - pred).toFixed(2)),
      capacity: r.total_capacity,
    };
  });

  // Generate 7 working-day forecast using full dataset trained winner model
  const fullWinner =
    winner.name.startsWith('Linear')
      ? trainLinearRegression(X, y)
      : winner.name.startsWith('Random')
      ? trainRandomForest(X, y)
      : trainGradientBoosting(X, y);

  const lastRow = rows[rows.length - 1];
  const baseDoctors = params.doctorsOverride ?? lastRow.doctors_count;
  const baseCapacity = params.capacityOverride ?? Math.round((lastRow.total_capacity / Math.max(1, lastRow.doctors_count)) * baseDoctors);

  const start = params.startDate ? new Date(params.startDate + 'T00:00:00Z') : new Date();
  const upcomingForecast: ForecastOutput['upcomingForecast'] = [];
  let cursor = new Date(start);
  while (upcomingForecast.length < 7) {
    const dow = cursor.getUTCDay();
    if (dow !== 5 && dow !== 6) {
      const dateStr = cursor.toISOString().slice(0, 10);
      const feat = [1, 1.0, dow === 0 || dow === 1 ? 1 : 0, dow === 4 ? 1 : 0, baseDoctors, lastRow.waitlist_count / 30];
      const rawPred = Math.max(4, Number(fullWinner(feat).toFixed(1)));
      const occ = Number(((rawPred / Math.max(1, baseCapacity)) * 100).toFixed(1));
      const estWait = Number(Math.max(2, lastRow.avg_wait_days * (occ / 100) * (lastRow.doctors_count / Math.max(1, baseDoctors))).toFixed(1));
      upcomingForecast.push({
        date: dateStr,
        dayOfWeek: dow,
        predictedDemand: rawPred,
        capacity: baseCapacity,
        occupancyPct: occ,
        estimatedWaitDays: estWait,
        pressureLevel: occ >= 95 ? 'high' : occ >= 75 ? 'moderate' : 'available',
      });
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  // Alternative facilities with available capacity for the specialty
  const alternatives = db
    .prepare(
      `SELECT h.code as hospitalCode, h.name_ar as hospitalNameAr, h.name_en as hospitalNameEn,
              ROUND(AVG(c.booked_count * 100.0 / c.total_capacity), 1) as avgOccupancyPct,
              ROUND(AVG(c.avg_wait_days), 1) as avgWaitDays
       FROM ClinicCapacity c
       JOIN Hospitals h ON c.hospital_id = h.id
       JOIN Specialties s ON c.specialty_id = s.id
       WHERE s.code = ? AND h.code != ?
       GROUP BY h.id
       ORDER BY avgOccupancyPct ASC`
    )
    .all(targetSpec.code, targetHosp.code) as ForecastOutput['availableAlternatives'];

  return {
    hospitalCode: targetHosp.code,
    hospitalNameAr: targetHosp.name_ar,
    hospitalNameEn: targetHosp.name_en,
    specialtyCode: targetSpec.code,
    specialtyNameAr: targetSpec.name_ar,
    specialtyNameEn: targetSpec.name_en,
    sampleCount: rows.length,
    trainCount: XTrain.length,
    testCount: XTest.length,
    bestModel: winner.name,
    disclaimer_ar: 'هذه التوقعات مبنية على نماذج تعلم آلة مدرّبة على بيانات عرض اصطناعية للمساعدة في التخطيط، ولا تمثل حقيقة سريرية مؤكدة.',
    disclaimer_en: 'Forecasts are computed by ML models trained on synthetic clinic data to assist capacity planning, not guaranteed clinical outcomes.',
    modelComparison: models.map((m) => ({ model: m.name, ...m.metrics })),
    evaluationSeries,
    upcomingForecast,
    availableAlternatives: alternatives,
  };
}
