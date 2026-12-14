// SmartStone data service layer.
// The only place that talks to the backend for live data. Pages subscribe to
// events and read state from here; they never fetch or invent values themselves.
//
// Every sensor value starts as null and only changes when a real message from
// the ESP32 (relayed by the backend over WebSocket) arrives.
import { api } from './api.js';

const emptySensorData = () => ({
  fsrRaw: null, fsrFiltered: null, fsrBaseline: null, forceDifference: null, forceLevel: null,
  temperature: null,
  heartRate: null, spo2: null,          // only VALID SEN0518 readings are ever placed here
  heartRateValid: null, spo2Valid: null, // null = not reported, false = invalid reading
  touch: null,
  accelX: null, accelY: null, accelZ: null,
  gyroX: null, gyroY: null, gyroZ: null,
});

class DataService {
  constructor() {
    this.listeners = new Map();
    this.settings = null;
    this.link = 'connecting';     // WebSocket link between this browser and the server
    this.serverOffset = 0;        // serverTime - browserTime
    this.device = { id: null, online: false, lastSeen: null };
    this.deviceMeta = {};         // firmware, ip, transport, rssi, ...
    this.sensorData = emptySensorData();
    this.lastKnown = emptySensorData(); // kept to show "last received" when the device is offline
    this.availability = {};       // fsr402 / mpu6050 / tmp117 / sen0518 / touch -> 'ok' | 'unavailable'
    this.led = null;              // NeoPixel state reported by the ESP32
    this.liveSession = null;      // session block of the latest ESP32 message
    this.activeSession = null;    // active session row from the backend database
    this.source = null;           // 'device' | 'simulator'
    this.lastValid = { heartRate: null, spo2: null };
    this.lastMessage = null;
    this.buffer = [];             // short real-time buffer for live graphs
    this.ready = false;
    setInterval(() => this.#tick(), 1000);
  }

  // ---------- events ----------
  on(evt, fn) {
    if (!this.listeners.has(evt)) this.listeners.set(evt, new Set());
    this.listeners.get(evt).add(fn);
    return () => this.listeners.get(evt)?.delete(fn);
  }
  #emit(evt, data) { this.listeners.get(evt)?.forEach(fn => { try { fn(data); } catch (e) { console.error(e); } }); }

  now() { return Date.now() + this.serverOffset; }
  get deviceId() { return this.settings?.primaryDeviceId || 'smartstone-01'; }
  get offlineTimeoutMs() { return (this.settings?.offlineTimeoutSec ?? 10) * 1000; }
  get liveWindowMs() { return (this.settings?.liveWindowSec ?? 60) * 1000; }
  get hasEverReceived() { return this.device.lastSeen !== null; }

  // ---------- connection ----------
  connect() {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/ws`);
    this.ws = ws;
    ws.onopen = () => this.#setLink('open');
    ws.onmessage = ev => { let m; try { m = JSON.parse(ev.data); } catch { return; } this.#handle(m); };
    ws.onclose = () => {
      this.#setLink('closed');
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = setTimeout(() => this.connect(), 3000);
    };
    ws.onerror = () => ws.close();
  }
  #setLink(s) { this.link = s; this.#emit('link', s); }

  #handle(m) {
    if (m.serverTime) this.serverOffset = m.serverTime - Date.now();
    switch (m.type) {
      case 'hello': return this.#onHello(m);
      case 'telemetry': if (m.deviceId === this.deviceId) this.#applyMessage(m.data, true); return;
      case 'device_status':
        if (m.deviceId !== this.deviceId) return;
        this.device.online = m.online; this.device.lastSeen = m.lastSeen;
        this.#emit('status', this.device); return;
      case 'session_started':
      case 'session_updated':
        if (m.deviceId !== this.deviceId) return;
        this.activeSession = m.session; this.#emit('session', { kind: m.type, session: m.session }); return;
      case 'session_ended':
        if (m.deviceId !== this.deviceId) return;
        this.activeSession = null; this.#emit('session', { kind: m.type, session: m.session }); return;
      case 'settings': {
        const prevId = this.deviceId;
        this.settings = m.settings; this.#emit('settings', m.settings);
        if (prevId !== this.deviceId) this.#resetForDevice();
        return;
      }
    }
  }

  async #onHello(m) {
    this.settings = m.settings;
    this.#emit('settings', m.settings);
    this.devicesSnapshot = m.devices;
    await this.#resetForDevice();
  }

  async #resetForDevice() {
    const snap = (this.devicesSnapshot || []).find(d => d.id === this.deviceId) || await api.device(this.deviceId).catch(() => null);
    this.sensorData = emptySensorData(); this.lastKnown = emptySensorData();
    this.availability = {}; this.led = null; this.liveSession = null; this.source = null; this.buffer = [];
    this.device = { id: this.deviceId, online: false, lastSeen: null };
    if (snap) {
      this.device.online = snap.online; this.device.lastSeen = snap.lastSeen;
      this.#setMeta(snap);
      this.activeSession = snap.activeSession;
      if (snap.latest) this.#applyMessage(snap.latest, false);
      this.lastValid = {
        heartRate: snap.lastValid?.heartRate ? { value: snap.lastValid.heartRate.value, at: snap.lastValid.heartRate.at } : null,
        spo2: snap.lastValid?.spo2 ? { value: snap.lastValid.spo2.value, at: snap.lastValid.spo2.at } : null,
      };
    }
    await this.#prefillBuffer();
    this.ready = true;
    this.#emit('reset');
    this.#emit('status', this.device);
  }

  // Pre-fill the live graphs with the last N seconds stored in the database,
  // so reloading the page does not start with empty charts.
  async #prefillBuffer() {
    const to = this.now(); const from = to - this.liveWindowMs;
    try {
      const { rows } = await api.telemetry(this.deviceId, from, to, 2000);
      this.buffer = rows.map(r => ({
        t: r.t, fsrDiff: r.fsr_diff, fsrFiltered: r.fsr_filtered, fsrRaw: r.fsr_raw, fsrBaseline: r.fsr_baseline,
        ax: r.ax, ay: r.ay, az: r.az, gx: r.gx, gy: r.gy, gz: r.gz, temperature: r.temperature,
        heartRate: r.hr_valid ? r.heart_rate : null, spo2: r.spo2_valid ? r.spo2 : null, touch: r.touch,
      }));
    } catch { this.buffer = []; }
  }

  #setMeta(s) {
    this.deviceMeta = {
      firmware: s.firmware, ip: s.ip, transport: s.transport, rssi: s.rssi, uptimeMs: s.uptimeMs, battery: s.battery,
      messageCount: s.messageCount, firstSeen: s.firstSeen, source: s.source,
    };
  }

  /** Map one normalised backend message onto the frontend state. */
  #applyMessage(msg, isLive) {
    const sd = emptySensorData();
    if (msg.fsr) {
      sd.fsrRaw = msg.fsr.raw; sd.fsrFiltered = msg.fsr.filtered; sd.fsrBaseline = msg.fsr.baseline;
      sd.forceDifference = msg.fsr.difference; sd.forceLevel = msg.fsr.level;
    }
    sd.temperature = msg.temperature;
    sd.heartRateValid = msg.hrValid; sd.spo2Valid = msg.spo2Valid;
    sd.heartRate = msg.hrValid ? msg.heartRate : null;
    sd.spo2 = msg.spo2Valid ? msg.spo2 : null;
    sd.touch = msg.touch;
    if (msg.motion) Object.assign(sd, msg.motion);

    this.sensorData = sd;
    this.lastKnown = sd;
    this.availability = msg.sensors || {};
    this.led = msg.led;
    this.liveSession = msg.session;
    // Remember which session phases were actually reported (for the stepper).
    if (msg.session?.id) {
      if (this.seenStates?.id !== msg.session.id) this.seenStates = { id: msg.session.id, states: new Set() };
      this.seenStates.states.add(msg.session.state);
    }
    this.source = msg.source;
    this.lastMessage = msg;
    this.device.lastSeen = msg.receivedAt;
    if (isLive) {
      this.device.online = true;
      this.deviceMeta.firmware = msg.firmware ?? this.deviceMeta.firmware;
      this.deviceMeta.rssi = msg.rssi; this.deviceMeta.uptimeMs = msg.uptimeMs; this.deviceMeta.battery = msg.battery;
      this.deviceMeta.transport = msg.transport; this.deviceMeta.ip = msg.ip ?? this.deviceMeta.ip;
      this.deviceMeta.messageCount = (this.deviceMeta.messageCount || 0) + 1;
      if (sd.heartRate !== null) this.lastValid.heartRate = { value: sd.heartRate, at: msg.receivedAt };
      if (sd.spo2 !== null) this.lastValid.spo2 = { value: sd.spo2, at: msg.receivedAt };
      this.buffer.push({
        t: msg.receivedAt, fsrDiff: sd.forceDifference, fsrFiltered: sd.fsrFiltered, fsrRaw: sd.fsrRaw, fsrBaseline: sd.fsrBaseline,
        ax: sd.accelX, ay: sd.accelY, az: sd.accelZ, gx: sd.gyroX, gy: sd.gyroY, gz: sd.gyroZ,
        temperature: sd.temperature, heartRate: sd.heartRate, spo2: sd.spo2, touch: sd.touch === null ? null : +sd.touch,
      });
      this.#trimBuffer();
      this.#emit('telemetry', msg);
    }
  }

  #trimBuffer() {
    const cutoff = this.now() - this.liveWindowMs;
    while (this.buffer.length && this.buffer[0].t < cutoff) this.buffer.shift();
  }

  // Runs every second: applies the offline timeout locally too (covers a lost
  // server link) and lets pages refresh relative times like "2 seconds ago".
  #tick() {
    if (this.device.online && this.device.lastSeen && this.now() - this.device.lastSeen > this.offlineTimeoutMs) {
      this.device.online = false;
      this.#emit('status', this.device);
    }
    this.#trimBuffer();
    this.#emit('tick', this.now());
  }

  /**
   * Display state of one live value. Pages use this so that missing data is
   * always shown as a status text instead of a number.
   *  -> { kind: 'value', value } | { kind: 'waiting' | 'offline' | 'unavailable' | 'invalid', text, lastKnown? }
   */
  read(key, sensor) {
    if (!this.hasEverReceived) return { kind: 'waiting', text: 'Waiting for data' };
    if (!this.device.online) return { kind: 'offline', text: 'Device offline', lastKnown: this.lastKnown[key] };
    if (sensor && this.availability[sensor] === 'unavailable') return { kind: 'unavailable', text: 'Sensor unavailable' };
    if (sensor && this.availability[sensor] === 'paused') return { kind: 'paused', text: 'Paused (heart measurement)' };
    if (key === 'heartRate' && this.sensorData.heartRateValid === false) return { kind: 'invalid', text: 'Waiting for valid measurement' };
    if (key === 'spo2' && this.sensorData.spo2Valid === false) return { kind: 'invalid', text: 'Waiting for valid measurement' };
    const v = this.sensorData[key];
    if (v === null || v === undefined) return { kind: 'waiting', text: 'Waiting for data' };
    return { kind: 'value', value: v };
  }
}

export const dataService = new DataService();
