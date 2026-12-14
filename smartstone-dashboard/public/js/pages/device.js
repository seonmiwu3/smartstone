// Device: connection details, sensor availability and the latest raw message.
import { api } from '../services/api.js';
import { esc, ago, fmtDateTime, fmtNum, cardHead, sensorPill, fmtDuration, simPill } from '../components/ui.js';

const HW = [
  { key: 'fsr402', name: 'FSR402 force-sensitive resistor', bus: 'Analog', where: 'GPIO5 (ADC)' },
  { key: 'mpu6050', name: 'MPU6050 accelerometer + gyroscope', bus: 'I²C', where: '0x68' },
  { key: 'tmp117', name: 'TMP117 temperature sensor', bus: 'I²C', where: '0x48' },
  { key: 'sen0518', name: 'MAX30100 heart rate + SpO₂', bus: 'I²C', where: '0x57' },
  { key: 'battery', name: 'MAX17048 battery gauge', bus: 'I²C', where: '0x36' },
  { key: 'touch', name: 'Grove touch sensor', bus: 'Digital', where: 'GPIO15' },
  { key: 'led', name: '12-pixel NeoPixel ring (output)', bus: 'Digital', where: 'GPIO14' },
];

export default {
  mount(el, ds) {
    el.innerHTML = `
      <div class="page-head"><div><h1>Device</h1><p>ESP32-S3 connection details and sensor availability.</p></div></div>
      <section class="grid cols-2">
        <div class="card" id="conn"></div>
        <div class="card" id="integr"></div>
      </section>
      <div class="card" id="sensors"></div>
      <div class="card" id="raw"></div>`;
    const $ = id => el.querySelector('#' + id);
    let system = null;
    api.system().then(s => { system = s; renderIntegration(); }).catch(() => {});

    function render() {
      const m = ds.deviceMeta; const online = ds.device.online;
      const row = (k, v) => `<div><span class="k">${esc(k)}</span><span class="v" style="font-size:16px">${v}</span></div>`;
      $('conn').innerHTML = cardHead('Connection', 'wifi', online ? '<span class="pill ok">Online</span>' : '<span class="pill off">Offline</span>') + `
        <div class="kv">
          ${row('Device ID', `<span class="mono">${esc(ds.deviceId)}</span>`)}
          ${row('Last data received', ds.hasEverReceived ? esc(ago(ds.device.lastSeen, ds.now())) : 'Never')}
          ${row('Last message time', esc(fmtDateTime(ds.device.lastSeen)))}
          ${row('Offline timeout', `${ds.settings?.offlineTimeoutSec ?? '—'} s`)}
          ${row('Transport', esc(m.transport ? m.transport.toUpperCase() : '—'))}
          ${row('IP address', esc(m.ip || '—'))}
          ${row('Firmware', esc(m.firmware || 'Not reported'))}
          ${row('Wi-Fi RSSI', m.rssi !== null && m.rssi !== undefined ? `${fmtNum(m.rssi)} dBm` : 'Not reported')}
          ${row('Uptime', m.uptimeMs ? esc(fmtDuration(m.uptimeMs / 1000)) : 'Not reported')}
          ${row('Battery', m.battery ? `${m.battery.percent !== null ? fmtNum(m.battery.percent) + ' %' : '—'}${m.battery.voltage !== null ? ' · ' + fmtNum(m.battery.voltage, 2) + ' V' : ''}` : 'Not reported')}
          ${row('Messages received', fmtNum(m.messageCount || 0))}
          ${row('First seen', esc(fmtDateTime(m.firstSeen)))}
          ${row('Data source', ds.source === 'simulator' ? simPill() : ds.source === 'device' ? 'ESP32 device' : '—')}
        </div>`;

      $('sensors').innerHTML = cardHead('Sensors & pins', 'device', '<span class="card-sub">I²C: SDA GPIO8 · SCL GPIO9</span>') + `
        <div class="table-wrap"><table>
          <thead><tr><th>Component</th><th>Bus</th><th>Pin / address</th><th>Status (latest message)</th></tr></thead>
          <tbody>${HW.map(h => {
            let st;
            if (!ds.hasEverReceived) st = '<span class="pill">Waiting for data</span>';
            else if (!online) st = '<span class="pill off">Device offline</span>';
            else if (h.key === 'battery') st = ds.deviceMeta.battery ? '<span class="pill ok">Reporting</span>' : '<span class="pill">Not reported</span>';
            else if (h.key === 'led') st = ds.led ? `<span class="pill ok">Reporting ${esc(ds.led.state)}</span>` : '<span class="pill">Not reported</span>';
            else st = sensorPill(ds.availability[h.key]);
            return `<tr style="cursor:default"><td>${esc(h.name)}</td><td>${h.bus}</td><td class="mono">${h.where}</td><td>${st}</td></tr>`;
          }).join('')}</tbody></table></div>`;

      $('raw').innerHTML = cardHead('Latest message (normalised)', 'live', ds.lastMessage ? `<span class="card-sub">${esc(fmtDateTime(ds.lastMessage.receivedAt))}</span>` : '') +
        (ds.lastMessage ? `<pre class="json">${esc(JSON.stringify(ds.lastMessage, null, 2))}</pre>` : '<div class="empty"><strong>Waiting for data</strong>No message received from the ESP32 yet.</div>');
    }

    function renderIntegration() {
      const host = location.host;
      $('integr').innerHTML = cardHead('ESP32 integration', 'settings') + `
        <div class="kv">
          <div style="grid-column:1/-1"><span class="k">HTTP endpoint</span><span class="v mono" style="font-size:14px;word-break:break-all">POST http://${esc(host)}/api/ingest</span></div>
          <div><span class="k">API key required</span><span class="v" style="font-size:16px">${system ? (system.ingestAuth ? 'Yes (X-API-Key header)' : 'No') : '—'}</span></div>
          <div><span class="k">MQTT bridge</span><span class="v" style="font-size:16px">${system ? (system.mqtt.enabled ? (system.mqtt.connected ? `Connected · ${esc(system.mqtt.topic)}` : `Not connected${system.mqtt.lastError ? ' · ' + esc(system.mqtt.lastError) : ''}`) : 'Disabled (set MQTT_URL)') : '—'}</span></div>
          <div><span class="k">Live push to browser</span><span class="v" style="font-size:16px">WebSocket /ws</span></div>
        </div>
        <div class="card-sub">Payload format, invalid readings and session states are documented in README.md.</div>`;
    }

    render(); renderIntegration();
    let last = 0;
    const offs = [
      ds.on('telemetry', () => { const n = performance.now(); if (n - last > 500) { last = n; render(); } }),
      ds.on('status', render), ds.on('tick', render), ds.on('reset', render),
    ];
    return () => offs.forEach(f => f());
  },
};
