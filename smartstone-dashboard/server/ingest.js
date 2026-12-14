// Validates and normalises an ESP32 payload. Nothing is invented here:
// a value that is missing, non-numeric or flagged invalid becomes null.

export const FORCE_LEVELS = ['NONE', 'LIGHT', 'MEDIUM', 'STRONG'];
export const SESSION_STATES = ['IDLE', 'WELCOME', 'SQUEEZE_EXERCISE', 'MOVEMENT_EXERCISE', 'WELLNESS_MEASUREMENT', 'COMPLETE'];
export const ACTIVE_STATES = ['WELCOME', 'SQUEEZE_EXERCISE', 'MOVEMENT_EXERCISE', 'WELLNESS_MEASUREMENT'];
export const LED_STATES = {
  READY: 'blue', LIGHT: 'cyan', MEDIUM: 'yellow', STRONG: 'magenta', TOUCH: 'green', ERROR: 'red', OFF: 'off',
};
const LED_COLOR_TO_STATE = Object.fromEntries(Object.entries(LED_STATES).map(([k, v]) => [v, k]));
const SENSOR_KEYS = ['fsr402', 'mpu6050', 'tmp117', 'sen0518', 'touch'];

// Plausibility limits for SEN0518 output. Outside these the reading is treated
// as "not valid yet" (the DFRobot library reports -1 / 0 while settling).
const HR_RANGE = [25, 250];
const SPO2_RANGE = [50, 100];

const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : (typeof v === 'string' && v.trim() !== '' && Number.isFinite(+v) ? +v : null));
const bool = v => (typeof v === 'boolean' ? v : v === 1 || v === '1' || v === 'true' ? true : v === 0 || v === '0' || v === 'false' ? false : null);
const str = (v, max = 64) => (typeof v === 'string' && v.length > 0 ? v.slice(0, max) : null);

function sensorFlag(v) {
  if (v === true || v === 'ok' || v === 'OK') return 'ok';
  if (v === 'paused' || v === 'PAUSED') return 'paused'; // e.g. not read during the protected heart measurement
  if (v === false || v === null || ['unavailable', 'error', 'ERROR', 'missing'].includes(v)) return 'unavailable';
  return undefined;
}

export class PayloadError extends Error {}

/**
 * @param {object} p   raw JSON payload from the ESP32
 * @param {object} ctx { transport: 'http'|'mqtt', ip?: string, receivedAt?: number }
 */
export function normalizePayload(p, ctx = {}) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) throw new PayloadError('Payload must be a JSON object');
  const deviceId = str(p.deviceId);
  if (!deviceId || !/^[\w.-]{1,64}$/.test(deviceId)) throw new PayloadError('deviceId is required (letters, digits, - _ .)');

  const m = {
    deviceId,
    receivedAt: ctx.receivedAt ?? Date.now(),
    deviceTime: str(p.timestamp, 40),
    transport: ctx.transport || 'http',
    ip: ctx.ip ?? null,
    // Anything not explicitly from the simulator is treated as device data.
    source: p.source === 'simulator' ? 'simulator' : 'device',
    firmware: str(p.firmware, 32),
    rssi: num(p.wifiRssi ?? p.rssi),
    uptimeMs: num(p.uptimeMs),
  };

  // Explicit availability flags sent by the ESP32: "sensors": {"sen0518": false, ...}
  const flags = {};
  if (p.sensors && typeof p.sensors === 'object') {
    for (const k of SENSOR_KEYS) { const f = sensorFlag(p.sensors[k]); if (f) flags[k] = f; }
    // The heart sensor may be reported as MAX30100 (current hardware) or SEN0518.
    if (!flags.sen0518) { const f = sensorFlag(p.sensors.max30100); if (f) flags.sen0518 = f; }
  }
  const off = k => flags[k] === 'unavailable' || flags[k] === 'paused';

  // --- Touch ---
  m.touch = off('touch') ? null : bool(p.touch);

  // --- FSR402 ---
  if (p.fsr && typeof p.fsr === 'object' && !off('fsr402')) {
    const level = typeof p.fsr.level === 'string' ? p.fsr.level.toUpperCase() : null;
    m.fsr = {
      raw: num(p.fsr.raw), filtered: num(p.fsr.filtered), baseline: num(p.fsr.baseline),
      difference: num(p.fsr.difference), level: FORCE_LEVELS.includes(level) ? level : null,
    };
  } else m.fsr = null;

  // --- TMP117 ---
  m.temperature = off('tmp117') ? null : num(p.temperature);
  if (m.temperature !== null && (m.temperature < -55 || m.temperature > 150)) m.temperature = null; // outside TMP117 range

  // --- SEN0518 ---
  const sen = p.sen0518 && typeof p.sen0518 === 'object' ? p.sen0518 : {};
  const hr = num(p.heartRate ?? sen.heartRate);
  const sp = num(p.spo2 ?? sen.spo2);
  const explicitValid = bool(p.wellnessValid ?? sen.valid);
  const hrFlag = bool(p.heartRateValid ?? sen.heartRateValid);
  const spFlag = bool(p.spo2Valid ?? sen.spo2Valid);
  const inRange = (v, [lo, hi]) => v !== null && v >= lo && v <= hi;
  if (off('sen0518')) {
    m.heartRate = null; m.spo2 = null; m.hrValid = null; m.spo2Valid = null;
  } else {
    m.hrValid = explicitValid !== false && hrFlag !== false && inRange(hr, HR_RANGE);
    m.spo2Valid = explicitValid !== false && spFlag !== false && inRange(sp, SPO2_RANGE);
    // Keep the received number for the record, but only valid readings are ever displayed.
    m.heartRate = hr; m.spo2 = sp;
    if (hr === null && sp === null && explicitValid === null && !('heartRate' in p) && !('spo2' in p) && !p.sen0518) {
      m.hrValid = null; m.spo2Valid = null; // sensor not reported at all
    }
  }

  // --- MPU6050 ---
  if (p.motion && typeof p.motion === 'object' && !off('mpu6050')) {
    const mo = p.motion;
    m.motion = {
      accelX: num(mo.accelX), accelY: num(mo.accelY), accelZ: num(mo.accelZ),
      gyroX: num(mo.gyroX), gyroY: num(mo.gyroY), gyroZ: num(mo.gyroZ),
    };
  } else m.motion = null;

  // --- NeoPixel state as commanded by the ESP32 (display only) ---
  // Accepts a known state (READY, LIGHT, ...), a colour name, or any firmware
  // state name together with the actual "rgb" it is showing and a "label".
  m.led = null;
  if (p.led !== undefined && p.led !== null) {
    let state = null; let rgb = null; let label = null;
    if (typeof p.led === 'string') state = p.led.toUpperCase();
    else if (typeof p.led === 'object') {
      state = (str(p.led.state) || '').toUpperCase() || LED_COLOR_TO_STATE[(str(p.led.color) || '').toLowerCase()] || null;
      if (Array.isArray(p.led.rgb) && p.led.rgb.length === 3 && p.led.rgb.every(v => Number.isInteger(v) && v >= 0 && v <= 255)) rgb = p.led.rgb;
      label = str(p.led.label, 80);
    }
    if (state && LED_COLOR_TO_STATE[state.toLowerCase()]) state = LED_COLOR_TO_STATE[state.toLowerCase()];
    if (state && !/^[A-Z0-9_]{1,24}$/.test(state)) state = null;
    if (state || rgb) m.led = { state: state || 'CUSTOM', color: LED_STATES[state] || null, rgb, label, brightness: num(p.led?.brightness) };
  }

  // --- Battery (optional, e.g. MAX17048) ---
  m.battery = null;
  if (p.battery && typeof p.battery === 'object') {
    const v = num(p.battery.voltage), pc = num(p.battery.percent);
    if (v !== null || pc !== null) m.battery = { voltage: v, percent: pc, chargeRate: num(p.battery.chargeRate) };
  }

  // --- Session state machine (driven by the ESP32) ---
  m.session = null;
  if (p.session && typeof p.session === 'object') {
    const st = (str(p.session.state) || '').toUpperCase();
    if (SESSION_STATES.includes(st)) {
      m.session = {
        id: str(p.session.id),
        state: st,
        participantId: str(p.session.participantId),
        startedAt: str(p.session.startedAt, 40),
        completedExercises: num(p.session.completedExercises),
        totalExercises: num(p.session.totalExercises),
        results: p.session.results && typeof p.session.results === 'object' ? p.session.results : null,
      };
    }
  } else if (typeof p.state === 'string' && SESSION_STATES.includes(p.state.toUpperCase())) {
    m.session = { id: null, state: p.state.toUpperCase(), participantId: null, startedAt: null, completedExercises: null, totalExercises: null, results: null };
  }

  // --- Final availability map shown on the dashboard ---
  // ok          = data present in this message
  // unavailable = ESP32 flagged it, or the field was null / missing
  // paused      = ESP32 is deliberately not reading it right now
  m.sensors = {
    fsr402: flags.fsr402 ?? (m.fsr ? 'ok' : 'unavailable'),
    mpu6050: flags.mpu6050 ?? (m.motion ? 'ok' : 'unavailable'),
    tmp117: flags.tmp117 ?? (m.temperature !== null ? 'ok' : 'unavailable'),
    sen0518: flags.sen0518 ?? (m.hrValid === null ? 'unavailable' : 'ok'),
    touch: flags.touch ?? (m.touch !== null ? 'ok' : 'unavailable'),
  };
  return m;
}
