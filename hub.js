// Central live-state hub: receives normalised messages (HTTP or MQTT),
// stores them, tracks online/offline and sessions, and broadcasts events.
import { EventEmitter } from 'node:events';
import crypto from 'node:crypto';
import * as store from './db.js';
import { ACTIVE_STATES } from './ingest.js';
import { summarizeSession } from './sessionSummary.js';

class Hub extends EventEmitter {
  constructor() {
    super();
    this.devices = new Map(); // deviceId -> live snapshot
    this.settings = store.getSettings();
    this.lastStoredAt = new Map();
    this.rate = new Map();    // deviceId -> timestamps of last messages (for msg/s)
  }

  start() {
    // Restore devices known from the database (always start as offline).
    for (const row of store.listDeviceRows()) {
      this.devices.set(row.id, this.#emptySnapshot(row.id, row));
    }
    // Restore active sessions after a server restart.
    for (const s of store.activeSessionRows()) {
      const d = this.#device(s.device_id);
      d.activeSessionId = s.id;
    }
    this.timer = setInterval(() => this.#tick(), 1000);
    this.purgeTimer = setInterval(() => store.purgeOldTelemetry(this.settings.retentionDays), 3600_000);
    store.purgeOldTelemetry(this.settings.retentionDays);
  }

  stop() { clearInterval(this.timer); clearInterval(this.purgeTimer); }

  setSettings(s) { this.settings = s; this.emit('broadcast', { type: 'settings', settings: s }); }

  #emptySnapshot(id, row) {
    return {
      id,
      online: false,
      lastSeen: row?.last_seen ?? null,
      firstSeen: row?.first_seen ?? null,
      messageCount: row?.message_count ?? 0,
      transport: row?.last_transport ?? null,
      source: row?.last_source ?? null,
      ip: row?.last_ip ?? null,
      firmware: row?.firmware ?? null,
      rssi: null,
      battery: null,
      uptimeMs: null,
      latest: null,           // last normalised message
      lastValid: { heartRate: null, spo2: null, temperature: null },
      activeSessionId: null,
    };
  }

  #device(id) {
    if (!this.devices.has(id)) this.devices.set(id, this.#emptySnapshot(id));
    return this.devices.get(id);
  }

  snapshot(id) {
    const d = this.devices.get(id) || this.#emptySnapshot(id);
    const active = d.activeSessionId ? store.getSessionRow(d.activeSessionId) : null;
    const times = this.rate.get(id) || [];
    const msgPerMin = times.filter(t => Date.now() - t < 60_000).length;
    return {
      ...d,
      activeSession: active ? publicSession(active) : null,
      messagesLastMinute: msgPerMin,
      lastValid: store.latestValid(id),
      offlineTimeoutSec: this.settings.offlineTimeoutSec,
    };
  }

  allSnapshots() { return [...this.devices.keys()].map(id => this.snapshot(id)); }

  /** Handle one normalised message. */
  ingest(m) {
    const d = this.#device(m.deviceId);
    const wasOnline = d.online;
    Object.assign(d, {
      online: true, lastSeen: m.receivedAt, transport: m.transport, source: m.source,
      ip: m.ip ?? d.ip, firmware: m.firmware ?? d.firmware, rssi: m.rssi, uptimeMs: m.uptimeMs, battery: m.battery,
      messageCount: d.messageCount + 1, latest: m,
    });
    if (!d.firstSeen) d.firstSeen = m.receivedAt;
    const times = this.rate.get(m.deviceId) || []; times.push(m.receivedAt);
    while (times.length && m.receivedAt - times[0] > 60_000) times.shift();
    this.rate.set(m.deviceId, times);

    store.touchDevice(m);
    const sessionId = this.#trackSession(d, m);

    // Store every message during a session; outside sessions optionally throttle.
    const every = this.settings.storeTelemetryEverySec * 1000;
    const last = this.lastStoredAt.get(m.deviceId) || 0;
    if (sessionId || !every || m.receivedAt - last >= every) {
      store.insertTelemetry(m, sessionId);
      this.lastStoredAt.set(m.deviceId, m.receivedAt);
    }

    // Session summary is computed after the last row is stored.
    if (d.pendingFinish) { this.#finishSession(d, d.pendingFinish.status, d.pendingFinish.results); d.pendingFinish = null; }

    this.emit('broadcast', { type: 'telemetry', deviceId: m.deviceId, data: m });
    if (!wasOnline) this.emit('broadcast', { type: 'device_status', deviceId: m.deviceId, online: true, lastSeen: m.receivedAt });
  }

  #trackSession(d, m) {
    const s = m.session;
    if (!s) return d.activeSessionId;
    const isActive = ACTIVE_STATES.includes(s.state);
    let current = d.activeSessionId ? store.getSessionRow(d.activeSessionId) : null;

    // A new session id from the ESP32 while another is open: close the old one.
    if (current && s.id && s.id !== (d.activeSessionKey ?? current.id) && isActive) {
      this.#finishSession(d, 'incomplete'); current = null;
    }

    if (!current && isActive) {
      const startedAt = s.startedAt && !Number.isNaN(Date.parse(s.startedAt)) ? Date.parse(s.startedAt) : m.receivedAt;
      const row = {
        id: s.id || `${m.deviceId}-${new Date(m.receivedAt).toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)}-${crypto.randomBytes(2).toString('hex')}`,
        deviceId: m.deviceId,
        participantId: s.participantId || 'anonymous',
        source: m.source,
        startedAt: Math.min(startedAt, m.receivedAt),
        state: s.state,
        completedExercises: s.completedExercises,
        totalExercises: s.totalExercises,
      };
      if (store.getSessionRow(row.id)) row.id += '-' + crypto.randomBytes(2).toString('hex');
      store.createSession(row);
      d.activeSessionId = row.id;
      d.activeSessionKey = s.id || row.id; // id as sent by the ESP32 (row id may get a suffix)
      this.emit('broadcast', { type: 'session_started', deviceId: m.deviceId, session: publicSession(store.getSessionRow(row.id)) });
      return row.id;
    }

    if (current) {
      const changed = current.last_state !== s.state || current.completed_exercises !== s.completedExercises;
      store.updateSessionProgress(current.id, s.state, s.completedExercises, s.totalExercises, s.participantId);
      if (s.state === 'COMPLETE') d.pendingFinish = { status: 'completed', results: s.results };
      else if (s.state === 'IDLE') d.pendingFinish = { status: 'incomplete', results: s.results };
      else if (changed) this.emit('broadcast', { type: 'session_updated', deviceId: m.deviceId, session: publicSession(store.getSessionRow(current.id)) });
      return current.id;
    }
    return null;
  }

  #finishSession(d, status, results) {
    const id = d.activeSessionId;
    if (!id) return;
    const row = store.getSessionRow(id);
    const { rows } = store.sessionTelemetry(id, 0);
    const endedAt = rows.length ? rows[rows.length - 1].t : (d.lastSeen || Date.now());
    const summary = summarizeSession(rows);
    store.finishSession(id, {
      endedAt, durationSec: Math.max(0, (endedAt - row.started_at) / 1000), status,
      ...summary, deviceResults: results || null,
    });
    d.activeSessionId = null; d.activeSessionKey = null;
    this.emit('broadcast', { type: 'session_ended', deviceId: d.id, session: publicSession(store.getSessionRow(id)) });
  }

  #tick() {
    const now = Date.now();
    const timeout = this.settings.offlineTimeoutSec * 1000;
    for (const d of this.devices.values()) {
      if (d.online && d.lastSeen && now - d.lastSeen > timeout) {
        d.online = false;
        this.emit('broadcast', { type: 'device_status', deviceId: d.id, online: false, lastSeen: d.lastSeen });
      }
      if (d.activeSessionId && (!d.lastSeen || now - d.lastSeen > this.settings.sessionAbandonSec * 1000)) {
        this.#finishSession(d, 'interrupted');
      }
    }
  }

  forgetSession(id) {
    for (const d of this.devices.values()) if (d.activeSessionId === id) d.activeSessionId = null;
  }
}

export function publicSession(r) {
  if (!r) return null;
  const parse = v => { try { return v ? JSON.parse(v) : null; } catch { return null; } };
  return {
    id: r.id, deviceId: r.device_id, participantId: r.participant_id, source: r.source,
    startedAt: r.started_at, endedAt: r.ended_at, durationSec: r.duration_sec,
    state: r.last_state, completedExercises: r.completed_exercises, totalExercises: r.total_exercises,
    fsr: parse(r.fsr_data), movement: parse(r.movement_data),
    heartRate: r.heart_rate, spo2: r.spo2, temperature: r.temperature,
    deviceResults: parse(r.device_results), status: r.status,
  };
}

export const hub = new Hub();
