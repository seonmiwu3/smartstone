import express from 'express';
import { config } from './config.js';
import * as store from './db.js';
import { hub, publicSession } from './hub.js';
import { normalizePayload, PayloadError } from './ingest.js';

export const api = express.Router();
api.use(express.json({ limit: '64kb' }));

function checkKey(req, res, next) {
  if (!config.ingestApiKey) return next();
  if (req.get('X-API-Key') === config.ingestApiKey) return next();
  res.status(401).json({ ok: false, error: 'Missing or wrong X-API-Key' });
}

// ---------- ESP32 ingest ----------
// POST /api/ingest  (alias: /api/telemetry)   body = one JSON message or an array of messages
function ingestHandler(req, res) {
  const items = Array.isArray(req.body) ? req.body : [req.body];
  if (items.length > 50) return res.status(413).json({ ok: false, error: 'At most 50 messages per request' });
  const ip = (req.ip || '').replace('::ffff:', '');
  try {
    const now = Date.now();
    const msgs = items.map((p, i) => normalizePayload(p, { transport: 'http', ip, receivedAt: now - (items.length - 1 - i) }));
    msgs.forEach(m => hub.ingest(m));
    res.json({ ok: true, received: msgs.length, serverTime: new Date().toISOString() });
  } catch (e) {
    if (e instanceof PayloadError) return res.status(400).json({ ok: false, error: e.message });
    console.error(e);
    res.status(500).json({ ok: false, error: 'Internal error' });
  }
}
api.post('/ingest', checkKey, ingestHandler);
api.post('/telemetry', checkKey, ingestHandler);

// ---------- Read API for the dashboard ----------
api.get('/health', (_req, res) => res.json({ ok: true, serverTime: Date.now(), mqtt: mqttStatus() }));

api.get('/devices', (_req, res) => res.json(hub.allSnapshots()));
api.get('/devices/:id', (req, res) => res.json(hub.snapshot(req.params.id)));

// Overview: since = start of the viewer's local day (ms), sent by the frontend.
api.get('/overview', (req, res) => {
  const deviceId = req.query.deviceId || hub.settings.primaryDeviceId;
  const since = Number(req.query.since) || new Date().setHours(0, 0, 0, 0);
  const stats = store.sessionStats(deviceId, since);
  res.json({
    device: hub.snapshot(deviceId),
    sessionsToday: stats.today,
    sessionsTodayCompleted: stats.todayCompleted,
    lastCompletedSession: publicSession(stats.lastCompleted),
    latestWellness: store.latestValid(deviceId),
  });
});

api.get('/sessions', (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 50, 500);
  const offset = Math.max(Number(req.query.offset) || 0, 0);
  const { rows, total } = store.listSessionRows({ deviceId: req.query.deviceId, limit, offset, source: req.query.source });
  res.json({ total, sessions: rows.map(publicSession) });
});

api.get('/sessions/:id', (req, res) => {
  const row = store.getSessionRow(req.params.id);
  if (!row) return res.status(404).json({ error: 'Session not found' });
  const { rows, total } = store.sessionTelemetry(row.id, Number(req.query.maxPoints) || 2000);
  res.json({ session: publicSession(row), sampleCount: total, samples: rows });
});

api.delete('/sessions/:id', (req, res) => {
  hub.forgetSession(req.params.id);
  res.json({ deleted: store.deleteSession(req.params.id) });
});

// Historical telemetry for the Sensor Data page and for pre-filling live graphs.
api.get('/telemetry', (req, res) => {
  const deviceId = req.query.deviceId || hub.settings.primaryDeviceId;
  const to = Number(req.query.to) || Date.now();
  const from = Number(req.query.from) || to - 15 * 60_000;
  if (to - from > 31 * 86400_000) return res.status(400).json({ error: 'Range too large (max 31 days)' });
  res.json(store.queryTelemetry(deviceId, from, to, Math.min(Number(req.query.maxPoints) || 1500, 5000)));
});

api.get('/settings', (_req, res) => res.json(hub.settings));
api.put('/settings', (req, res) => {
  const r = store.updateSettings(req.body);
  if (!r.ok) return res.status(400).json(r);
  hub.setSettings(r.settings);
  res.json(r.settings);
});

api.delete('/data/simulated', (_req, res) => {
  for (const d of hub.devices.values()) if (d.source === 'simulator') d.activeSessionId = null;
  res.json(store.deleteSimulatedData());
});

api.get('/system', (_req, res) => res.json({
  ingestAuth: Boolean(config.ingestApiKey), mqtt: mqttStatus(), node: process.version, dbFile: config.dbFile,
}));

let mqttStatusFn = () => ({ enabled: false });
export function setMqttStatusProvider(fn) { mqttStatusFn = fn; }
function mqttStatus() { return mqttStatusFn(); }
