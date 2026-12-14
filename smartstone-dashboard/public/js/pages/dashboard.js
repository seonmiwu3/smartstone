// Dashboard overview: live device information + figures computed from the database.
import { api } from '../services/api.js';
import { esc, ago, fmtNum, fmtDateTime, fmtDuration, cardHead, statusPill, simPill, valueHTML, STATE_LABELS, LEVEL_LABELS, naHTML } from '../components/ui.js';
import { ledRingHTML } from '../components/ledRing.js';
import { icon } from '../components/icons.js';

export default {
  mount(el, ds) {
    el.innerHTML = `
      <div class="page-head"><div><h1>Dashboard</h1><p>Live status of SmartStone and figures from stored sessions.</p></div></div>
      <section class="grid cols-4" aria-label="Summary">
        <div class="card" id="c-device"></div>
        <div class="card" id="c-session"></div>
        <div class="card" id="c-today"></div>
        <div class="card" id="c-last"></div>
      </section>
      <section class="grid cols-3">
        <div class="card span-2" id="c-wellness"></div>
        <div class="card" id="c-led"></div>
      </section>
      <section class="grid cols-3">
        <div class="card" id="c-now"></div>
        <div class="card span-2" id="c-recent"></div>
      </section>`;
    const $ = id => el.querySelector('#' + id);
    let overview = null; let recent = null; let loadErr = null;

    async function load() {
      try {
        const since = new Date().setHours(0, 0, 0, 0);
        [overview, recent] = await Promise.all([api.overview(ds.deviceId, since), api.sessions({ deviceId: ds.deviceId, limit: 5 })]);
        loadErr = null;
      } catch (e) { loadErr = e.message; }
      renderDb();
    }

    function renderLive() {
      const online = ds.device.online; const has = ds.hasEverReceived;
      $('c-device').innerHTML = cardHead('Device status', 'wifi') + `
        <div class="stat md" style="display:flex;align-items:center;gap:10px"><span class="dot ${online ? 'ok' : 'off'}"></span>${online ? 'Online' : 'Offline'}</div>
        <div class="card-sub">${has ? `Last data ${esc(ago(ds.device.lastSeen, ds.now()))}` : 'No data received from the ESP32 yet'}</div>
        ${ds.source === 'simulator' && online ? `<div>${simPill()}</div>` : ''}`;

      const s = ds.activeSession; const ls = ds.liveSession;
      $('c-session').innerHTML = cardHead('Current session', 'session') + (s
        ? `<div class="stat md">Active</div>
           <div class="card-sub">${esc(STATE_LABELS[ls?.state] || STATE_LABELS[s.state] || '')} · ${esc(fmtDuration((ds.now() - s.startedAt) / 1000))}</div>
           <div class="card-sub">Participant ${esc(s.participantId)}</div>`
        : `<div class="stat md">No active session</div><div class="card-sub">${online ? 'SmartStone is idle' : 'Device offline'}</div>`);

      // Current activity
      const lvl = ds.read('forceLevel', 'fsr402');
      const touch = ds.read('touch', 'touch');
      $('c-now').innerHTML = cardHead('Current sensor activity', 'live') + `
        <div class="kv">
          <div><span class="k">Force</span><span class="v ${lvl.kind === 'value' ? '' : 'na'}">${esc(lvl.kind === 'value' ? LEVEL_LABELS[lvl.value] : lvl.text)}</span></div>
          <div><span class="k">Touch</span><span class="v ${touch.kind === 'value' ? '' : 'na'}">${esc(touch.kind === 'value' ? (touch.value ? 'Touched' : 'Not touched') : touch.text)}</span></div>
          <div><span class="k">Temperature</span>${(() => { const t = ds.read('temperature', 'tmp117'); return t.kind === 'value' ? `<span class="v">${fmtNum(t.value, 1)} <small class="muted">°C</small></span>` : `<span class="v na">${esc(t.text)}</span>`; })()}</div>
        </div>
        <a href="#/live" class="small">Open Live Session →</a>`;

      $('c-led').innerHTML = cardHead('SmartStone LED state', 'led', '<span class="card-sub">as reported by ESP32</span>') + ledRingHTML(ds.led, { online, hasData: has });
      renderWellness();
    }

    function renderWellness() {
      // Latest VALID values. Live values while online; otherwise latest valid values stored in the database.
      const lw = overview?.latestWellness;
      const cell = (label, ico, liveKey, sensor, dbVal, unit, digits) => {
        const r = ds.read(liveKey, sensor);
        let main;
        if (r.kind === 'value') main = valueHTML(r, { unit, digits });
        else if (r.kind === 'invalid') main = valueHTML(r);
        else main = valueHTML(r);
        const stored = dbVal
          ? `<div class="lastknown">Latest stored valid value: <strong>${fmtNum(dbVal.value, digits)} ${unit}</strong> · ${esc(fmtDateTime(dbVal.at))}${dbVal.source === 'simulator' ? ' · simulated' : ''}</div>`
          : '<div class="lastknown">No valid value stored yet</div>';
        return `<div style="display:flex;flex-direction:column;gap:6px;padding:4px 0">
          <div class="stat-label" style="display:flex;gap:6px;align-items:center">${icon(ico)}${label}</div>${main}${stored}</div>`;
      };
      $('c-wellness').innerHTML = cardHead('Latest wellness measurement', 'heart', '<span class="card-sub">MAX30100 · TMP117 — wellness indication only, not medical</span>') + `
        <div class="grid cols-3">
          ${cell('Heart rate', 'heart', 'heartRate', 'sen0518', lw?.heartRate, 'BPM', 0)}
          ${cell('SpO₂', 'drop', 'spo2', 'sen0518', lw?.spo2, '%', 0)}
          ${cell('Temperature', 'thermo', 'temperature', 'tmp117', lw?.temperature, '°C', 2)}
        </div>`;
      el.querySelectorAll('#c-wellness .stat-label svg').forEach(s => { s.style.width = '16px'; s.style.height = '16px'; });
    }

    function renderDb() {
      if (loadErr) {
        $('c-today').innerHTML = cardHead('Sessions today', 'calendar') + `<div class="notice bad">Could not load: ${esc(loadErr)}</div>`;
        return;
      }
      if (!overview) return;
      $('c-today').innerHTML = cardHead('Sessions today', 'calendar') + `
        <div class="stat">${overview.sessionsToday}</div>
        <div class="card-sub">${overview.sessionsTodayCompleted} completed · from database</div>`;
      const lc = overview.lastCompletedSession;
      $('c-last').innerHTML = cardHead('Last completed session', 'check') + (lc
        ? `<div class="stat sm">${esc(fmtDateTime(lc.endedAt))}</div>
           <div class="card-sub">${esc(ago(lc.endedAt, ds.now()))} · ${esc(fmtDuration(lc.durationSec))} ${lc.source === 'simulator' ? simPill() : ''}</div>
           <a class="small" href="#/history/${encodeURIComponent(lc.id)}">View details →</a>`
        : '<div class="stat sm">None yet</div><div class="card-sub">No completed session in the database</div>');

      const rows = recent?.sessions || [];
      $('c-recent').innerHTML = cardHead('Recent sessions', 'history', '<a class="small" href="#/history">All sessions →</a>') + (rows.length
        ? `<div class="table-wrap"><table><thead><tr><th>Started</th><th>Participant</th><th>Duration</th><th>Heart rate</th><th>Status</th></tr></thead><tbody>
          ${rows.map(s => `<tr data-id="${esc(s.id)}"><td>${esc(fmtDateTime(s.startedAt))} ${s.source === 'simulator' ? simPill() : ''}</td><td>${esc(s.participantId)}</td>
            <td class="num">${s.status === 'active' ? 'running' : esc(fmtDuration(s.durationSec))}</td>
            <td class="num">${s.heartRate !== null ? fmtNum(s.heartRate) + ' BPM' : naHTML()}</td>
            <td>${statusPill(s.status)}</td></tr>`).join('')}
          </tbody></table></div>`
        : '<div class="empty"><strong>No sessions stored yet</strong>Sessions appear here when SmartStone runs an exercise session.</div>');
      $('c-recent').querySelectorAll('tr[data-id]').forEach(tr => tr.addEventListener('click', () => { location.hash = `#/history/${encodeURIComponent(tr.dataset.id)}`; }));
      renderWellness();
    }

    renderLive(); load();
    let lastRender = 0;
    const offs = [
      ds.on('telemetry', () => { const n = performance.now(); if (n - lastRender > 250) { lastRender = n; renderLive(); } }),
      ds.on('status', renderLive),
      ds.on('tick', renderLive),
      ds.on('session', () => { renderLive(); load(); }),
      ds.on('reset', () => { renderLive(); load(); }),
    ];
    return () => offs.forEach(f => f());
  },
};
