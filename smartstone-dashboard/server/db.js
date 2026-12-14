// SQLite persistence using Node's built-in `node:sqlite` (no native build step).
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config, defaultSettings } from './config.js';

fs.mkdirSync(path.dirname(config.dbFile), { recursive: true });
export const db = new DatabaseSync(config.dbFile);

db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS devices (
  id            TEXT PRIMARY KEY,
  first_seen    INTEGER NOT NULL,
  last_seen     INTEGER NOT NULL,
  last_source   TEXT,
  last_transport TEXT,
  last_ip       TEXT,
  firmware      TEXT,
  message_count INTEGER NOT NULL DEFAULT 0
);

-- One row per received ESP32 message (values exactly as received; NULL = not available).
CREATE TABLE IF NOT EXISTS telemetry (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  device_id     TEXT NOT NULL,
  received_at   INTEGER NOT NULL,     -- server time, ms since epoch
  device_time   TEXT,                 -- timestamp string sent by the ESP32
  source        TEXT NOT NULL,        -- 'device' or 'simulator'
  session_id    TEXT,
  session_state TEXT,
  touch         INTEGER,
  fsr_raw       REAL, fsr_filtered REAL, fsr_baseline REAL, fsr_diff REAL, fsr_level TEXT,
  temperature   REAL,
  heart_rate    REAL, hr_valid INTEGER,
  spo2          REAL, spo2_valid INTEGER,
  ax REAL, ay REAL, az REAL, gx REAL, gy REAL, gz REAL,
  led_state     TEXT,
  sensors       TEXT                  -- JSON availability map
);
CREATE INDEX IF NOT EXISTS idx_tel_device_time ON telemetry(device_id, received_at);
CREATE INDEX IF NOT EXISTS idx_tel_session ON telemetry(session_id, received_at);

CREATE TABLE IF NOT EXISTS sessions (
  id                  TEXT PRIMARY KEY,
  device_id           TEXT NOT NULL,
  participant_id      TEXT NOT NULL,
  source              TEXT NOT NULL,
  started_at          INTEGER NOT NULL,
  ended_at            INTEGER,
  duration_sec        REAL,
  last_state          TEXT,
  completed_exercises INTEGER,
  total_exercises     INTEGER,
  fsr_data            TEXT,   -- JSON summary of the squeeze exercise
  movement_data       TEXT,   -- JSON summary of the movement exercise
  heart_rate          REAL,   -- valid measurement only, else NULL
  spo2                REAL,
  temperature         REAL,
  device_results      TEXT,   -- JSON: optional results reported by the ESP32 itself
  status              TEXT NOT NULL  -- active | completed | incomplete | interrupted
);
CREATE INDEX IF NOT EXISTS idx_sessions_start ON sessions(started_at);
`);

// ---------- settings ----------
export function getSettings() {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const s = { ...defaultSettings };
  for (const r of rows) {
    if (r.key in defaultSettings) {
      try { s[r.key] = JSON.parse(r.value); } catch { /* ignore */ }
    }
  }
  return s;
}

const SETTING_RULES = {
  primaryDeviceId: v => typeof v === 'string' && /^[\w.-]{1,64}$/.test(v),
  deviceDisplayName: v => typeof v === 'string' && v.length >= 1 && v.length <= 64,
  offlineTimeoutSec: v => Number.isFinite(v) && v >= 2 && v <= 3600,
  liveWindowSec: v => Number.isFinite(v) && v >= 10 && v <= 600,
  sessionAbandonSec: v => Number.isFinite(v) && v >= 30 && v <= 86400,
  retentionDays: v => Number.isFinite(v) && v >= 1 && v <= 3650,
  storeTelemetryEverySec: v => Number.isFinite(v) && v >= 0 && v <= 3600,
};

export function updateSettings(patch) {
  const errors = [];
  const stmt = db.prepare('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  for (const [k, v] of Object.entries(patch || {})) {
    if (!(k in SETTING_RULES)) { errors.push(`Unknown setting: ${k}`); continue; }
    if (!SETTING_RULES[k](v)) { errors.push(`Invalid value for ${k}`); continue; }
  }
  if (errors.length) return { ok: false, errors };
  for (const [k, v] of Object.entries(patch)) stmt.run(k, JSON.stringify(v));
  return { ok: true, settings: getSettings() };
}

// ---------- devices ----------
const upsertDeviceStmt = db.prepare(`
INSERT INTO devices(id, first_seen, last_seen, last_source, last_transport, last_ip, firmware, message_count)
VALUES(?, ?, ?, ?, ?, ?, ?, 1)
ON CONFLICT(id) DO UPDATE SET
  last_seen = excluded.last_seen,
  last_source = excluded.last_source,
  last_transport = excluded.last_transport,
  last_ip = COALESCE(excluded.last_ip, devices.last_ip),
  firmware = COALESCE(excluded.firmware, devices.firmware),
  message_count = devices.message_count + 1
`);
export function touchDevice(m) {
  upsertDeviceStmt.run(m.deviceId, m.receivedAt, m.receivedAt, m.source, m.transport, m.ip ?? null, m.firmware ?? null);
}
export function getDeviceRow(id) {
  return db.prepare('SELECT * FROM devices WHERE id = ?').get(id);
}
export function listDeviceRows() {
  return db.prepare('SELECT * FROM devices ORDER BY last_seen DESC').all();
}

// ---------- telemetry ----------
const insertTelStmt = db.prepare(`
INSERT INTO telemetry(device_id, received_at, device_time, source, session_id, session_state, touch,
  fsr_raw, fsr_filtered, fsr_baseline, fsr_diff, fsr_level, temperature,
  heart_rate, hr_valid, spo2, spo2_valid, ax, ay, az, gx, gy, gz, led_state, sensors)
VALUES(?,?,?,?,?,?,?, ?,?,?,?,?,?, ?,?,?,?, ?,?,?,?,?,?, ?,?)`);

const b = v => (v === null || v === undefined ? null : v ? 1 : 0);
export function insertTelemetry(m, sessionId) {
  const f = m.fsr || {}; const mo = m.motion || {};
  insertTelStmt.run(
    m.deviceId, m.receivedAt, m.deviceTime ?? null, m.source, sessionId ?? null, m.session?.state ?? null, b(m.touch),
    f.raw ?? null, f.filtered ?? null, f.baseline ?? null, f.difference ?? null, f.level ?? null, m.temperature ?? null,
    m.heartRate ?? null, b(m.hrValid), m.spo2 ?? null, b(m.spo2Valid),
    mo.accelX ?? null, mo.accelY ?? null, mo.accelZ ?? null, mo.gyroX ?? null, mo.gyroY ?? null, mo.gyroZ ?? null,
    m.led?.state ?? null, JSON.stringify(m.sensors)
  );
}

const TEL_COLS = `received_at AS t, session_state, touch, fsr_raw, fsr_filtered, fsr_baseline, fsr_diff, fsr_level,
  temperature, heart_rate, hr_valid, spo2, spo2_valid, ax, ay, az, gx, gy, gz, led_state, source`;

// Evenly thin a series down to maxPoints rows (keeps first and last).
function thin(rows, maxPoints) {
  if (!maxPoints || rows.length <= maxPoints) return rows;
  const step = rows.length / maxPoints;
  const out = [];
  for (let i = 0; i < maxPoints; i++) out.push(rows[Math.floor(i * step)]);
  out[out.length - 1] = rows[rows.length - 1];
  return out;
}

export function queryTelemetry(deviceId, from, to, maxPoints = 1500) {
  const rows = db.prepare(`SELECT ${TEL_COLS} FROM telemetry WHERE device_id = ? AND received_at BETWEEN ? AND ? ORDER BY received_at`)
    .all(deviceId, from, to);
  return { total: rows.length, rows: thin(rows, maxPoints) };
}

export function sessionTelemetry(sessionId, maxPoints = 2000) {
  const rows = db.prepare(`SELECT ${TEL_COLS} FROM telemetry WHERE session_id = ? ORDER BY received_at`).all(sessionId);
  return { total: rows.length, rows: thin(rows, maxPoints) };
}

export function latestValid(deviceId) {
  const one = (sql) => db.prepare(sql).get(deviceId) || null;
  return {
    heartRate: one('SELECT heart_rate AS value, received_at AS at, source FROM telemetry WHERE device_id = ? AND hr_valid = 1 ORDER BY received_at DESC LIMIT 1'),
    spo2: one('SELECT spo2 AS value, received_at AS at, source FROM telemetry WHERE device_id = ? AND spo2_valid = 1 ORDER BY received_at DESC LIMIT 1'),
    temperature: one('SELECT temperature AS value, received_at AS at, source FROM telemetry WHERE device_id = ? AND temperature IS NOT NULL ORDER BY received_at DESC LIMIT 1'),
  };
}

export function purgeOldTelemetry(retentionDays) {
  const cutoff = Date.now() - retentionDays * 86400000;
  return db.prepare('DELETE FROM telemetry WHERE session_id IS NULL AND received_at < ?').run(cutoff).changes;
}

// ---------- sessions ----------
export function createSession(s) {
  db.prepare(`INSERT INTO sessions(id, device_id, participant_id, source, started_at, last_state, completed_exercises, total_exercises, status)
    VALUES(?,?,?,?,?,?,?,?, 'active')`)
    .run(s.id, s.deviceId, s.participantId, s.source, s.startedAt, s.state, s.completedExercises ?? null, s.totalExercises ?? null);
}
export function updateSessionProgress(id, state, completed, total, participantId) {
  db.prepare(`UPDATE sessions SET last_state = ?, completed_exercises = COALESCE(?, completed_exercises),
    total_exercises = COALESCE(?, total_exercises), participant_id = COALESCE(?, participant_id) WHERE id = ?`)
    .run(state, completed ?? null, total ?? null, participantId ?? null, id);
}
export function finishSession(id, fields) {
  db.prepare(`UPDATE sessions SET ended_at = ?, duration_sec = ?, status = ?, fsr_data = ?, movement_data = ?,
    heart_rate = ?, spo2 = ?, temperature = ?, device_results = ? WHERE id = ?`)
    .run(fields.endedAt, fields.durationSec, fields.status, JSON.stringify(fields.fsrData), JSON.stringify(fields.movementData),
      fields.heartRate ?? null, fields.spo2 ?? null, fields.temperature ?? null,
      fields.deviceResults ? JSON.stringify(fields.deviceResults) : null, id);
}
export function getSessionRow(id) {
  return db.prepare('SELECT * FROM sessions WHERE id = ?').get(id);
}
export function activeSessionRows() {
  return db.prepare("SELECT * FROM sessions WHERE status = 'active'").all();
}
export function listSessionRows({ deviceId, limit = 50, offset = 0, source }) {
  const where = []; const args = [];
  if (deviceId) { where.push('device_id = ?'); args.push(deviceId); }
  if (source) { where.push('source = ?'); args.push(source); }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const rows = db.prepare(`SELECT * FROM sessions ${w} ORDER BY started_at DESC LIMIT ? OFFSET ?`).all(...args, limit, offset);
  const total = db.prepare(`SELECT COUNT(*) AS n FROM sessions ${w}`).get(...args).n;
  return { rows, total };
}
export function sessionStats(deviceId, sinceMs) {
  const today = db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE device_id = ? AND started_at >= ?').get(deviceId, sinceMs).n;
  const todayCompleted = db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE device_id = ? AND started_at >= ? AND status = 'completed'").get(deviceId, sinceMs).n;
  const lastCompleted = db.prepare("SELECT * FROM sessions WHERE device_id = ? AND status = 'completed' ORDER BY ended_at DESC LIMIT 1").get(deviceId) || null;
  return { today, todayCompleted, lastCompleted };
}
export function deleteSimulatedData() {
  const t = db.prepare("DELETE FROM telemetry WHERE source = 'simulator'").run().changes;
  const s = db.prepare("DELETE FROM sessions WHERE source = 'simulator'").run().changes;
  return { telemetry: t, sessions: s };
}
export function deleteSession(id) {
  db.prepare('DELETE FROM telemetry WHERE session_id = ?').run(id);
  return db.prepare('DELETE FROM sessions WHERE id = ?').run(id).changes;
}
