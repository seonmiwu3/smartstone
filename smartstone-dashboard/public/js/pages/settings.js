// Settings: runtime configuration stored in the backend database.
import { api } from '../services/api.js';
import { esc, cardHead } from '../components/ui.js';

const FIELDS = [
  ['deviceDisplayName', 'Device display name', 'text', 'Shown in the top bar.'],
  ['primaryDeviceId', 'Device ID to monitor', 'text', 'Must match "deviceId" in the ESP32 payload.'],
  ['offlineTimeoutSec', 'Offline timeout (seconds)', 'number', 'No message for this long → status changes to Offline.'],
  ['liveWindowSec', 'Live graph window (seconds)', 'number', 'Length of the in-memory real-time buffer (10–600).'],
  ['sessionAbandonSec', 'Session interruption timeout (seconds)', 'number', 'An active session with no data for this long is stored as “interrupted”.'],
  ['retentionDays', 'Keep raw data outside sessions (days)', 'number', 'Session measurements are always kept.'],
  ['storeTelemetryEverySec', 'Store idle data at most every N seconds', 'number', '0 = store every message. Session data is always stored in full.'],
];

export default {
  mount(el, ds) {
    el.innerHTML = `
      <div class="page-head"><div><h1>Settings</h1><p>Stored on the server and applied immediately for all viewers.</p></div></div>
      <div class="card">
        ${cardHead('Monitoring', 'settings')}
        <form class="form" id="form">${FIELDS.map(([k, label, type, help]) => `
          <label>${esc(label)}<input name="${k}" type="${type}" ${type === 'number' ? 'step="1" min="0"' : ''} required><small>${esc(help)}</small></label>`).join('')}
        </form>
        <div class="row"><button class="btn primary" id="save">Save settings</button><span id="msg"></span></div>
      </div>
      <div class="card">
        ${cardHead('Development data', 'flask')}
        <p class="muted" style="margin:0">Data produced by <span class="mono">tools/simulator.js</span> is stored with source “simulator” and is always labelled as simulated in the dashboard. Remove it before presenting real measurements.</p>
        <div class="row"><button class="btn danger" id="delsim">Delete all simulated data</button><span id="msg2"></span></div>
      </div>`;
    const $ = id => el.querySelector('#' + id);
    const form = $('form');

    function fill(s) { for (const [k] of FIELDS) form.elements[k].value = s[k]; }
    api.settings().then(fill).catch(e => { $('msg').innerHTML = `<span class="notice bad">${esc(e.message)}</span>`; });

    $('save').onclick = async () => {
      const patch = {};
      for (const [k, , type] of FIELDS) patch[k] = type === 'number' ? Number(form.elements[k].value) : form.elements[k].value.trim();
      try { const s = await api.saveSettings(patch); fill(s); $('msg').innerHTML = '<span class="notice ok">Saved</span>'; }
      catch (e) { $('msg').innerHTML = `<span class="notice bad">${esc(e.message)}</span>`; }
    };
    $('delsim').onclick = async () => {
      const b = $('delsim');
      if (!b.dataset.confirm) { b.dataset.confirm = '1'; b.textContent = 'Click again to confirm'; return; }
      try { const r = await api.deleteSimulated(); $('msg2').innerHTML = `<span class="notice ok">Deleted ${r.sessions} sessions and ${r.telemetry} measurements</span>`; }
      catch (e) { $('msg2').innerHTML = `<span class="notice bad">${esc(e.message)}</span>`; }
      b.dataset.confirm = ''; b.textContent = 'Delete all simulated data';
    };
    return () => {};
  },
};
