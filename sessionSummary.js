// Computes the stored summary of a session from the telemetry rows that the
// ESP32 actually sent during that session. Missing data stays null.

const mean = a => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null);
const round = (v, d = 2) => (v === null || v === undefined ? null : Math.round(v * 10 ** d) / 10 ** d);
const median = a => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

export function summarizeSession(rows) {
  const phase = st => rows.filter(r => r.session_state === st);

  // ---- Squeeze exercise (FSR402) ----
  const sq = phase('SQUEEZE_EXERCISE');
  const sqFsr = sq.filter(r => r.fsr_diff !== null);
  let squeezeCount = 0; let prev = 'NONE';
  const levelCounts = { NONE: 0, LIGHT: 0, MEDIUM: 0, STRONG: 0 };
  for (const r of sqFsr) {
    const lv = r.fsr_level || null;
    if (lv && lv in levelCounts) levelCounts[lv]++;
    if (lv && lv !== 'NONE' && prev === 'NONE') squeezeCount++;
    if (lv) prev = lv;
  }
  const order = ['NONE', 'LIGHT', 'MEDIUM', 'STRONG'];
  const maxLevel = sqFsr.reduce((best, r) => (order.indexOf(r.fsr_level) > order.indexOf(best) ? r.fsr_level : best), null);
  const fsrData = {
    performed: sq.length > 0,
    samples: sqFsr.length,
    durationSec: sq.length ? round((sq[sq.length - 1].t - sq[0].t) / 1000, 1) : null,
    squeezeCount: sqFsr.length ? squeezeCount : null,
    peakDifference: sqFsr.length ? Math.max(...sqFsr.map(r => r.fsr_diff)) : null,
    meanDifference: round(mean(sqFsr.map(r => r.fsr_diff)), 1),
    maxLevel,
    levelCounts: sqFsr.length ? levelCounts : null,
  };

  // ---- Movement exercise (MPU6050) ----
  const mv = phase('MOVEMENT_EXERCISE');
  const mvOk = mv.filter(r => r.ax !== null && r.ay !== null && r.az !== null);
  const accMag = mvOk.map(r => Math.hypot(r.ax, r.ay, r.az));
  const gyrOk = mv.filter(r => r.gx !== null && r.gy !== null && r.gz !== null);
  const gyrMag = gyrOk.map(r => Math.hypot(r.gx, r.gy, r.gz));
  const movementData = {
    performed: mv.length > 0,
    samples: mvOk.length,
    durationSec: mv.length ? round((mv[mv.length - 1].t - mv[0].t) / 1000, 1) : null,
    peakAccelMagnitude: accMag.length ? round(Math.max(...accMag)) : null,
    meanAccelMagnitude: round(mean(accMag)),
    peakGyroMagnitude: gyrMag.length ? round(Math.max(...gyrMag), 3) : null,
    meanGyroMagnitude: round(mean(gyrMag), 3),
  };

  // ---- Wellness (SEN0518 / TMP117) ----
  // Prefer readings from the WELLNESS_MEASUREMENT phase, otherwise any valid reading in the session.
  const wl = phase('WELLNESS_MEASUREMENT');
  const pick = (key, validKey) => {
    const inPhase = wl.filter(r => r[validKey] === 1).map(r => r[key]);
    const any = rows.filter(r => r[validKey] === 1).map(r => r[key]);
    const src = inPhase.length ? inPhase : any;
    return src.length ? round(median(src.slice(-10)), 0) : null; // median of the last 10 valid readings
  };
  const temps = (wl.some(r => r.temperature !== null) ? wl : rows).filter(r => r.temperature !== null).map(r => r.temperature);

  return {
    fsrData, movementData,
    heartRate: pick('heart_rate', 'hr_valid'),
    spo2: pick('spo2', 'spo2_valid'),
    temperature: temps.length ? round(mean(temps.slice(-10)), 2) : null,
  };
}
