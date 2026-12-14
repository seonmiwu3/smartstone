import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizePayload, PayloadError } from '../server/ingest.js';
import { summarizeSession } from '../server/sessionSummary.js';

const example = {
  deviceId: 'smartstone-01', timestamp: '2026-11-19T08:45:00Z', touch: false,
  fsr: { raw: 924, filtered: 910, baseline: 430, difference: 480, level: 'LIGHT' },
  temperature: 22.88, heartRate: 74, spo2: 97,
  motion: { accelX: 0.45, accelY: -0.21, accelZ: 8.64, gyroX: -0.08, gyroY: -0.04, gyroZ: -0.03 },
};

test('accepts the example payload from the brief unchanged', () => {
  const m = normalizePayload(example);
  assert.equal(m.source, 'device');
  assert.equal(m.fsr.difference, 480);
  assert.equal(m.heartRate, 74); assert.equal(m.hrValid, true);
  assert.equal(m.spo2Valid, true);
  assert.equal(m.motion.accelZ, 8.64);
  assert.deepEqual(m.sensors, { fsr402: 'ok', mpu6050: 'ok', tmp117: 'ok', sen0518: 'ok', touch: 'ok' });
});

test('rejects payload without deviceId', () => {
  assert.throws(() => normalizePayload({ touch: true }), PayloadError);
});

test('SEN0518 -1 readings are invalid, never displayed', () => {
  const m = normalizePayload({ ...example, heartRate: -1, spo2: -1 });
  assert.equal(m.hrValid, false); assert.equal(m.spo2Valid, false);
  assert.equal(m.sensors.sen0518, 'ok');
});

test('wellnessValid=false marks both readings invalid', () => {
  const m = normalizePayload({ ...example, wellnessValid: false });
  assert.equal(m.hrValid, false); assert.equal(m.spo2Valid, false);
});

test('sensor flags and missing fields become "unavailable"', () => {
  const m = normalizePayload({ deviceId: 'x', sensors: { tmp117: false }, temperature: 21, fsr: example.fsr });
  assert.equal(m.temperature, null);
  assert.equal(m.sensors.tmp117, 'unavailable');
  assert.equal(m.sensors.mpu6050, 'unavailable');
  assert.equal(m.sensors.fsr402, 'ok');
});

test('unknown force level is dropped, not guessed', () => {
  const m = normalizePayload({ ...example, fsr: { ...example.fsr, level: 'HUGE' } });
  assert.equal(m.fsr.level, null);
});

test('session summary uses only valid wellness readings', () => {
  const base = { fsr_diff: null, fsr_level: null, ax: null, ay: null, az: null, gx: null, gy: null, gz: null, temperature: null };
  const rows = [
    { ...base, t: 0, session_state: 'SQUEEZE_EXERCISE', fsr_diff: 10, fsr_level: 'NONE' },
    { ...base, t: 1000, session_state: 'SQUEEZE_EXERCISE', fsr_diff: 300, fsr_level: 'MEDIUM' },
    { ...base, t: 2000, session_state: 'SQUEEZE_EXERCISE', fsr_diff: 5, fsr_level: 'NONE' },
    { ...base, t: 3000, session_state: 'WELLNESS_MEASUREMENT', heart_rate: -1, hr_valid: 0, spo2: -1, spo2_valid: 0, temperature: 30 },
    { ...base, t: 4000, session_state: 'WELLNESS_MEASUREMENT', heart_rate: 72, hr_valid: 1, spo2: 98, spo2_valid: 1, temperature: 31 },
  ];
  const s = summarizeSession(rows);
  assert.equal(s.fsrData.squeezeCount, 1);
  assert.equal(s.fsrData.maxLevel, 'MEDIUM');
  assert.equal(s.heartRate, 72); assert.equal(s.spo2, 98);
  assert.equal(s.movementData.performed, false);
  assert.equal(s.temperature, 30.5);
});

test('session without valid wellness readings stores null', () => {
  const s = summarizeSession([{ t: 0, session_state: 'WELLNESS_MEASUREMENT', heart_rate: -1, hr_valid: 0, spo2: -1, spo2_valid: 0, temperature: null }]);
  assert.equal(s.heartRate, null); assert.equal(s.spo2, null); assert.equal(s.temperature, null);
});

test('ESP32 firmware payload: MAX30100 alias, paused sensors, real LED rgb, battery', () => {
  const m = normalizePayload({
    deviceId: 'smartstone-01', touch: true, fsr: { raw: 1, filtered: 1, baseline: 1, difference: 0, level: 'NONE' },
    sensors: { max30100: true, touch: 'paused', fsr402: 'paused', mpu6050: 'paused', tmp117: 'paused' },
    heartRate: -1, spo2: -1, wellnessValid: false,
    led: { state: 'HEART_WARMUP', label: 'Heart measurement: stabilising (blue)', rgb: [0, 0, 100] },
    battery: { voltage: 3.91, percent: 78, chargeRate: -1.2 },
  });
  assert.equal(m.touch, null); assert.equal(m.fsr, null);
  assert.equal(m.sensors.touch, 'paused'); assert.equal(m.sensors.fsr402, 'paused');
  assert.equal(m.sensors.sen0518, 'ok'); assert.equal(m.hrValid, false);
  assert.deepEqual(m.led.rgb, [0, 0, 100]); assert.equal(m.led.state, 'HEART_WARMUP');
  assert.equal(m.battery.percent, 78);
});

test('max30100 flagged false makes heart sensor unavailable', () => {
  const m = normalizePayload({ deviceId: 'a', sensors: { max30100: false } });
  assert.equal(m.sensors.sen0518, 'unavailable');
});
