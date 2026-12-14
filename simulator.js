#!/usr/bin/env node
// =====================================================================
//  DEVELOPMENT TOOL ONLY — SmartStone ESP32 payload simulator
// ---------------------------------------------------------------------
//  Generates *synthetic* SmartStone messages so the dashboard can be
//  developed and tested while the physical ESP32-S3 is not available.
//
//  Every message carries "source": "simulator". The backend stores that
//  flag and the dashboard labels all such data as "Simulated" — it is
//  never presented as a real measurement. Delete it from Settings →
//  "Delete all simulated data" before presenting real results.
//
//  Usage:
//    node tools/simulator.js [--url http://localhost:3000] [--device smartstone-01]
//                            [--rate 2] [--key SECRET] [--no-sen0518] [--no-tmp117]
//                            [--sessions 1] [--idle 8]
// =====================================================================

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, arr) => {
  if (a.startsWith('--')) acc.push([a.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : true]);
  return acc;
}, []));
const URL_BASE = args.url || 'http://localhost:3000';
const DEVICE = args.device || 'smartstone-01';
const RATE_HZ = Number(args.rate || 2);
const SESSIONS = args.sessions === undefined ? Infinity : Number(args.sessions);
const IDLE_SEC = Number(args.idle || 8);

// Phase plan of one exercise session (seconds).
const PLAN = [
  ['WELCOME', 6], ['SQUEEZE_EXERCISE', 24], ['MOVEMENT_EXERCISE', 18], ['WELLNESS_MEASUREMENT', 24], ['COMPLETE', 3],
];
const TOTAL_EX = 3; // squeeze, movement, wellness
const rnd = (a, b) => a + Math.random() * (b - a);
const r2 = v => Math.round(v * 100) / 100;

let baseline = 430; let filtered = 430; let session = null; let sessionsRun = 0;
let phaseIdx = -1; let phaseStart = 0; let idleUntil = Date.now() + IDLE_SEC * 1000;
const t0 = Date.now();

function forceLevel(diff) { return diff < 60 ? 'NONE' : diff < 250 ? 'LIGHT' : diff < 450 ? 'MEDIUM' : 'STRONG'; }

function step() {
  const now = Date.now();
  // ---- session state machine (what the ESP32 firmware would do) ----
  if (!session && now >= idleUntil && sessionsRun < SESSIONS) {
    session = { id: `sim-${new Date(now).toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)}`, participantId: `P-${String(Math.floor(rnd(1, 40))).padStart(3, '0')}`, startedAt: new Date(now).toISOString() };
    phaseIdx = 0; phaseStart = now; sessionsRun++;
  }
  let state = 'IDLE';
  if (session) {
    if ((now - phaseStart) / 1000 > PLAN[phaseIdx][1]) { phaseIdx++; phaseStart = now; }
    if (phaseIdx >= PLAN.length) { session = null; idleUntil = now + IDLE_SEC * 1000; }
    else state = PLAN[phaseIdx][0];
  }
  const tp = (now - phaseStart) / 1000;

  // ---- FSR: squeezes during the squeeze exercise ----
  let target = baseline + rnd(-6, 6);
  if (state === 'SQUEEZE_EXERCISE') {
    const cycle = tp % 4; // squeeze for 2 s every 4 s, getting stronger
    if (cycle < 2) target = baseline + [180, 340, 520, 620, 400, 300][Math.floor(tp / 4) % 6] * Math.sin((cycle / 2) * Math.PI) + rnd(-15, 15);
  }
  const raw = Math.round(Math.max(0, Math.min(4095, target + rnd(-20, 20))));
  filtered = Math.round(filtered * 0.6 + raw * 0.4);
  const diff = Math.max(0, filtered - baseline);
  if (state !== 'SQUEEZE_EXERCISE') baseline = Math.round(baseline * 0.98 + filtered * 0.02);
  const level = forceLevel(diff);

  // ---- motion ----
  const moving = state === 'MOVEMENT_EXERCISE';
  const w = (now - t0) / 1000;
  const motion = {
    accelX: r2((moving ? 3.5 * Math.sin(w * 2.1) : 0.4) + rnd(-0.08, 0.08)),
    accelY: r2((moving ? 2.8 * Math.cos(w * 1.7) : -0.2) + rnd(-0.08, 0.08)),
    accelZ: r2((moving ? 9.81 + 2 * Math.sin(w * 1.3) : 9.75) + rnd(-0.08, 0.08)),
    gyroX: r2((moving ? 1.6 * Math.cos(w * 2.1) : -0.05) + rnd(-0.03, 0.03)),
    gyroY: r2((moving ? 1.2 * Math.sin(w * 1.9) : -0.04) + rnd(-0.03, 0.03)),
    gyroZ: r2((moving ? 0.9 * Math.sin(w * 0.8) : -0.03) + rnd(-0.03, 0.03)),
  };

  // ---- touch: held during welcome + wellness ----
  const touch = (state === 'WELCOME' && tp > 1.5) || (state === 'WELLNESS_MEASUREMENT');

  // ---- SEN0518: invalid (-1) until a finger has rested ~8 s ----
  let heartRate = -1; let spo2 = -1;
  if (state === 'WELLNESS_MEASUREMENT' && tp > 8) { heartRate = Math.round(rnd(68, 78)); spo2 = Math.round(rnd(96, 99)); }

  // ---- LED colour the firmware would command ----
  let led = 'READY';
  if (touch && level === 'NONE') led = 'TOUCH';
  if (level !== 'NONE') led = level;

  const payload = {
    deviceId: DEVICE,
    source: 'simulator',
    firmware: 'sim-1.0',
    timestamp: new Date(now).toISOString(),
    uptimeMs: now - t0,
    wifiRssi: Math.round(rnd(-62, -55)),
    touch,
    fsr: { raw, filtered, baseline, difference: diff, level },
    temperature: args['no-tmp117'] ? null : r2(22.8 + (touch ? Math.min(6, tp * 0.15) : 0) + rnd(-0.03, 0.03)),
    heartRate, spo2,
    motion,
    led: { state: led },
    sensors: { sen0518: !args['no-sen0518'], tmp117: !args['no-tmp117'], mpu6050: true, fsr402: true, touch: true },
    session: session ? {
      id: session.id, state, participantId: session.participantId, startedAt: session.startedAt,
      completedExercises: state === 'COMPLETE' ? TOTAL_EX : Math.max(0, phaseIdx - 1),
      totalExercises: TOTAL_EX,
    } : { state: 'IDLE' },
  };
  return payload;
}

async function send(payload) {
  try {
    const res = await fetch(`${URL_BASE}/api/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(args.key ? { 'X-API-Key': args.key } : {}) },
      body: JSON.stringify(payload),
    });
    if (!res.ok) console.error('Server replied', res.status, await res.text());
  } catch (e) { console.error('Send failed:', e.message); }
}

console.log(`[SIMULATOR — dev only] sending synthetic data for "${DEVICE}" to ${URL_BASE} at ${RATE_HZ} Hz. Ctrl+C to stop.`);
let lastState = '';
const timer = setInterval(async () => {
  const p = step();
  if (p.session.state !== lastState) { console.log(new Date().toLocaleTimeString(), 'state →', p.session.state); lastState = p.session.state; }
  await send(p);
  if (sessionsRun >= SESSIONS && !session && Date.now() > idleUntil) { console.log('Done.'); clearInterval(timer); }
}, 1000 / RATE_HZ);
