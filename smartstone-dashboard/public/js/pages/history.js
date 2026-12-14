// Session History: every row comes from the backend database.
import { api } from '../services/api.js';
import { esc, fmtNum, fmtDateTime, fmtDuration, cardHead, statusPill, simPill, naHTML, STATE_LABELS, LEVEL_LABELS } from '../components/ui.js';
import { createChart, legendHTML, SERIES } from '../components/charts.js';

const PAGE = 20;
const PHASE_COLORS = { WELCOME: '#8aa4c8', SQUEEZE_EXERCISE: '#257de0', MOVEMENT_EXERCISE: '#00a37f', WELLNESS_MEASUREMENT: '#d9822b', COMPLETE: '#1d7f52', IDLE: '#b8c2cd' };

function squeezeCell(f) {
  if (!f || !f.performed) return naHTML('Not performed');
  if (!f.samples) return naHTML('No FSR data');
  return `${f.squeezeCount ?? '—'} squeezes · max ${esc(LEVEL_LABELS[f.maxLevel] || '—')}`;
}
function movementCell(m) {
  if (!m || !m.performed) return naHTML('Not performed');
  if (!m.samples) return naHTML('No motion data');
  return `${fmtDuration(m.durationSec)} · peak ${fmtNum(m.peakAccelMagnitude, 1)}`;
}

export default {
  mount(el, ds, params) {
    let offset = 0; let source = ''; let selected = params?.[0] ? decodeURIComponent(params[0]) : null;
    let detailCharts = [];
    el.innerHTML = `
      <div class="page-head"><div><h1>Session History</h1><p>Completed and recorded SmartStone sessions stored in the database.</p></div>
        <div class="seg" role="group" aria-label="Data source">
          <button data-src="" aria-pressed="true">All</button><button data-src="device" aria-pressed="false">ESP32 device</button><button data-src="simulator" aria-pressed="false">Simulator</button>
        </div></div>
      <div class="card" id="list"></div>
      <div id="detail"></div>`;
    const $ = id => el.querySelector('#' + id);
    el.querySelectorAll('.seg button').forEach(b => b.addEventListener('click', () => {
      source = b.dataset.src; offset = 0;
      el.querySelectorAll('.seg button').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
      loadList();
    }));

    async function loadList() {
      let data;
      try { data = await api.sessions({ deviceId: ds.deviceId, limit: PAGE, offset, source: source || undefined }); }
      catch (e) { $('list').innerHTML = `<div class="notice bad">Could not load sessions: ${esc(e.message)}</div>`; return; }
      const rows = data.sessions;
      if (!rows.length) {
        $('list').innerHTML = '<div class="empty"><strong>No sessions found</strong>Sessions are stored automatically when the ESP32 reports a session (WELCOME → … → COMPLETE).</div>';
        return;
      }
      $('list').innerHTML = `
        <div class="table-wrap"><table>
          <thead><tr><th>Date</th><th>Participant</th><th>Duration</th><th>Squeeze exercise</th><th>Movement exercise</th><th>Heart rate</th><th>SpO₂</th><th>Temperature</th><th>Completion status</th></tr></thead>
          <tbody>${rows.map(s => `
            <tr data-id="${esc(s.id)}" tabindex="0" class="${s.id === selected ? 'selected' : ''}">
              <td>${esc(fmtDateTime(s.startedAt))} ${s.source === 'simulator' ? simPill() : ''}</td>
              <td>${esc(s.participantId)}</td>
              <td class="num">${s.status === 'active' ? 'running' : esc(fmtDuration(s.durationSec))}</td>
              <td>${squeezeCell(s.fsr)}</td>
              <td>${movementCell(s.movement)}</td>
              <td class="num">${s.heartRate !== null ? fmtNum(s.heartRate) + ' BPM' : naHTML('No valid reading')}</td>
              <td class="num">${s.spo2 !== null ? fmtNum(s.spo2) + ' %' : naHTML('No valid reading')}</td>
              <td class="num">${s.temperature !== null ? fmtNum(s.temperature, 1) + ' °C' : naHTML()}</td>
              <td>${statusPill(s.status)}</td>
            </tr>`).join('')}
          </tbody></table></div>
        <div class="row between small muted">
          <span>Showing ${offset + 1}–${offset + rows.length} of ${data.total}</span>
          <span class="row"><button class="btn" id="prev" ${offset === 0 ? 'disabled' : ''}>Previous</button><button class="btn" id="next" ${offset + PAGE >= data.total ? 'disabled' : ''}>Next</button></span>
        </div>`;
      $('prev').onclick = () => { offset = Math.max(0, offset - PAGE); loadList(); };
      $('next').onclick = () => { offset += PAGE; loadList(); };
      $('list').querySelectorAll('tr[data-id]').forEach(tr => {
        const open = () => { history.replaceState(null, '', `#/history/${encodeURIComponent(tr.dataset.id)}`); selected = tr.dataset.id; loadList(); loadDetail(); };
        tr.addEventListener('click', open);
        tr.addEventListener('keydown', e => { if (e.key === 'Enter') open(); });
      });
    }

    async function loadDetail() {
      detailCharts.forEach(c => c.destroy()); detailCharts = [];
      if (!selected) { $('detail').innerHTML = ''; return; }
      $('detail').innerHTML = '<div class="card"><div class="muted">Loading session…</div></div>';
      let d;
      try { d = await api.session(selected); } catch (e) { $('detail').innerHTML = `<div class="card"><div class="notice bad">${esc(e.message)}</div></div>`; return; }
      const s = d.session; const rows = d.samples;
      const f = s.fsr || {}; const m = s.movement || {};
      const kv = (k, v) => `<div><span class="k">${esc(k)}</span><span class="v ${v === null || v === undefined ? 'na' : ''}">${v ?? 'No data'}</span></div>`;

      // Phase strip from the session states recorded in telemetry.
      const phases = [];
      for (const r of rows) { const st = r.session_state || 'IDLE'; if (!phases.length || phases.at(-1).st !== st) phases.push({ st, t0: r.t, t1: r.t }); else phases.at(-1).t1 = r.t; }
      const span = rows.length > 1 ? rows.at(-1).t - rows[0].t : 1;

      const fsrS = [{ key: 'fsr_diff', label: 'Force difference', color: SERIES.s1 }];
      const accS = [{ key: 'ax', label: 'Accel X', color: SERIES.s1 }, { key: 'ay', label: 'Accel Y', color: SERIES.s2 }, { key: 'az', label: 'Accel Z', color: SERIES.s3 }];
      const gyrS = [{ key: 'gx', label: 'Gyro X', color: SERIES.s1 }, { key: 'gy', label: 'Gyro Y', color: SERIES.s2 }, { key: 'gz', label: 'Gyro Z', color: SERIES.s3 }];
      const hrS = [{ key: 'hr', label: 'Heart rate (valid)', color: SERIES.s1 }];
      const spS = [{ key: 'sp', label: 'SpO₂ (valid)', color: SERIES.s1 }];
      const tS = [{ key: 'temperature', label: 'Temperature', color: SERIES.s1 }];
      const data = rows.map(r => ({ ...r, hr: r.hr_valid ? r.heart_rate : null, sp: r.spo2_valid ? r.spo2 : null }));

      $('detail').innerHTML = `
        <div class="card">
          ${cardHead('Session details', 'session', `<span class="row">${s.source === 'simulator' ? simPill() : ''}${statusPill(s.status)}<button class="btn" id="close" aria-label="Close details">Close</button></span>`)}
          <div class="card-sub mono">${esc(s.id)} · device ${esc(s.deviceId)} · ${d.sampleCount} stored measurements</div>
          <div class="kv">
            ${kv('Participant', esc(s.participantId))}
            ${kv('Start', esc(fmtDateTime(s.startedAt)))}
            ${kv('End', s.endedAt ? esc(fmtDateTime(s.endedAt)) : null)}
            ${kv('Duration', s.durationSec !== null ? esc(fmtDuration(s.durationSec)) : null)}
            ${kv('Exercises completed', s.completedExercises !== null && s.totalExercises ? `${s.completedExercises} of ${s.totalExercises}` : null)}
            ${kv('Last state', esc(STATE_LABELS[s.state] || s.state))}
          </div>
          <h3>Squeeze exercise (FSR402)</h3>
          <div class="kv">
            ${kv('Squeezes', f.squeezeCount)}${kv('Peak difference', f.peakDifference !== null && f.peakDifference !== undefined ? fmtNum(f.peakDifference) + ' ADC' : null)}
            ${kv('Mean difference', f.meanDifference !== null && f.meanDifference !== undefined ? fmtNum(f.meanDifference) + ' ADC' : null)}
            ${kv('Max level', f.maxLevel ? LEVEL_LABELS[f.maxLevel] : null)}${kv('Duration', f.durationSec !== null && f.durationSec !== undefined ? fmtDuration(f.durationSec) : null)}
          </div>
          <h3>Movement exercise (MPU6050)</h3>
          <div class="kv">
            ${kv('Peak accel magnitude', m.peakAccelMagnitude !== null && m.peakAccelMagnitude !== undefined ? fmtNum(m.peakAccelMagnitude, 2) : null)}
            ${kv('Mean accel magnitude', m.meanAccelMagnitude !== null && m.meanAccelMagnitude !== undefined ? fmtNum(m.meanAccelMagnitude, 2) : null)}
            ${kv('Peak gyro magnitude', m.peakGyroMagnitude !== null && m.peakGyroMagnitude !== undefined ? fmtNum(m.peakGyroMagnitude, 2) : null)}
            ${kv('Duration', m.durationSec !== null && m.durationSec !== undefined ? fmtDuration(m.durationSec) : null)}
          </div>
          <h3>Wellness measurement</h3>
          <div class="kv">
            ${kv('Heart rate', s.heartRate !== null ? fmtNum(s.heartRate) + ' BPM' : 'No valid reading')}
            ${kv('SpO₂', s.spo2 !== null ? fmtNum(s.spo2) + ' %' : 'No valid reading')}
            ${kv('Temperature', s.temperature !== null ? fmtNum(s.temperature, 2) + ' °C' : null)}
          </div>
          ${s.deviceResults ? `<h3>Results reported by the ESP32</h3><pre class="json">${esc(JSON.stringify(s.deviceResults, null, 2))}</pre>` : ''}
        </div>
        ${rows.length ? `
        <div class="card">
          ${cardHead('Session timeline', 'history')}
          <div class="phase-strip" aria-label="Session phases">${phases.map(p => `<div title="${esc(STATE_LABELS[p.st])}: ${fmtDuration((p.t1 - p.t0) / 1000)}" style="flex:${Math.max(p.t1 - p.t0, span / 200)};background:${PHASE_COLORS[p.st] || '#999'}">${esc(STATE_LABELS[p.st])}</div>`).join('')}</div>
          <div class="grid cols-2">
            <div><h3>Force difference (ADC)</h3><div class="chart-box short"><canvas id="h-fsr"></canvas></div></div>
            <div><h3>Temperature (°C)</h3><div class="chart-box short"><canvas id="h-t"></canvas></div></div>
            <div><h3>Acceleration</h3>${legendHTML(accS)}<div class="chart-box short"><canvas id="h-acc"></canvas></div></div>
            <div><h3>Gyroscope</h3>${legendHTML(gyrS)}<div class="chart-box short"><canvas id="h-gyr"></canvas></div></div>
            <div><h3>Heart rate (valid readings, BPM)</h3><div class="chart-box short"><canvas id="h-hr"></canvas></div></div>
            <div><h3>SpO₂ (valid readings, %)</h3><div class="chart-box short"><canvas id="h-sp"></canvas></div></div>
          </div>
        </div>` : '<div class="card"><div class="empty"><strong>No measurements stored for this session</strong></div></div>'}
        <div class="row"><button class="btn danger" id="del">Delete this session</button></div>`;

      $('close').onclick = () => { selected = null; history.replaceState(null, '', '#/history'); loadList(); loadDetail(); };
      $('del').onclick = async () => {
        if (!$('del').dataset.confirm) { $('del').dataset.confirm = '1'; $('del').textContent = 'Click again to permanently delete'; return; }
        await api.deleteSession(s.id); selected = null; history.replaceState(null, '', '#/history'); loadList(); loadDetail();
      };
      if (rows.length) {
        const mk = (id, series, extra = {}) => { const c = createChart($(id), { series, mode: 'time', ...extra }); c.update(data); detailCharts.push(c); };
        mk('h-fsr', fsrS); mk('h-t', tS); mk('h-acc', accS); mk('h-gyr', gyrS); mk('h-hr', hrS, { points: true }); mk('h-sp', spS, { points: true });
      }
      $('detail').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    loadList(); loadDetail();
    const offs = [ds.on('session', () => { loadList(); }), ds.on('reset', loadList)];
    return () => { offs.forEach(f => f()); detailCharts.forEach(c => c.destroy()); };
  },
};
