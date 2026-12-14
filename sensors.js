// Sensor Data: historical graphs loaded from the database.
import { api } from '../services/api.js';
import { esc, cardHead, fmtNum } from '../components/ui.js';
import { createChart, legendHTML, SERIES } from '../components/charts.js';

const RANGES = [['15 min', 15 * 60e3], ['1 hour', 3600e3], ['6 hours', 6 * 3600e3], ['24 hours', 86400e3], ['7 days', 7 * 86400e3]];
const GROUPS = [
  { id: 'fsr', title: 'FSR402 force (ADC)', icon: 'hand', series: [{ key: 'fsr_raw', label: 'Raw', color: SERIES.s1 }, { key: 'fsr_filtered', label: 'Filtered', color: SERIES.s2 }, { key: 'fsr_baseline', label: 'Baseline', color: SERIES.s3 }] },
  { id: 'diff', title: 'Force difference (ADC)', icon: 'hand', series: [{ key: 'fsr_diff', label: 'Difference', color: SERIES.s1 }] },
  { id: 'acc', title: 'MPU6050 acceleration', icon: 'move', series: [{ key: 'ax', label: 'X', color: SERIES.s1 }, { key: 'ay', label: 'Y', color: SERIES.s2 }, { key: 'az', label: 'Z', color: SERIES.s3 }] },
  { id: 'gyr', title: 'MPU6050 gyroscope', icon: 'move', series: [{ key: 'gx', label: 'X', color: SERIES.s1 }, { key: 'gy', label: 'Y', color: SERIES.s2 }, { key: 'gz', label: 'Z', color: SERIES.s3 }] },
  { id: 'temp', title: 'TMP117 temperature (°C)', icon: 'thermo', series: [{ key: 'temperature', label: 'Temperature', color: SERIES.s1 }] },
  { id: 'touch', title: 'Touch (1 = touched)', icon: 'touch', series: [{ key: 'touch', label: 'Touch', color: SERIES.s1 }], stepped: true, yMin: 0, yMax: 1 },
  { id: 'hr', title: 'MAX30100 heart rate — valid readings (BPM)', icon: 'heart', series: [{ key: 'hr', label: 'Heart rate', color: SERIES.s1 }], points: true },
  { id: 'sp', title: 'MAX30100 SpO₂ — valid readings (%)', icon: 'drop', series: [{ key: 'sp', label: 'SpO₂', color: SERIES.s1 }], points: true },
];

export default {
  mount(el, ds) {
    let range = RANGES[0][1]; let rows = []; let charts = [];
    el.innerHTML = `
      <div class="page-head"><div><h1>Sensor Data</h1><p>Stored measurements from the database. Gaps mean no data was received.</p></div>
        <div class="row">
          <div class="seg" role="group" aria-label="Time range">${RANGES.map(([l, v], i) => `<button data-r="${v}" aria-pressed="${i === 0}">${l}</button>`).join('')}</div>
          <button class="btn" id="csv">Export CSV</button>
        </div></div>
      <div id="meta" class="muted small"></div>
      <section class="grid cols-2" id="charts">
        ${GROUPS.map(g => `<div class="card">${cardHead(g.title, g.icon)}${g.series.length > 1 ? legendHTML(g.series) : ''}<div class="chart-box short"><canvas id="s-${g.id}"></canvas></div><div class="card-sub" id="n-${g.id}"></div></div>`).join('')}
      </section>`;
    const $ = id => el.querySelector('#' + id);
    charts = GROUPS.map(g => ({ g, c: createChart($('s-' + g.id), { series: g.series, mode: 'time', stepped: g.stepped, yMin: g.yMin, yMax: g.yMax, points: g.points }) }));

    el.querySelectorAll('.seg button').forEach(b => b.addEventListener('click', () => {
      range = Number(b.dataset.r);
      el.querySelectorAll('.seg button').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
      load();
    }));
    $('csv').onclick = () => {
      const cols = ['t', 'source', 'session_state', 'touch', 'fsr_raw', 'fsr_filtered', 'fsr_baseline', 'fsr_diff', 'fsr_level', 'temperature', 'heart_rate', 'hr_valid', 'spo2', 'spo2_valid', 'ax', 'ay', 'az', 'gx', 'gy', 'gz', 'led_state'];
      const csv = [['time_iso', ...cols].join(',')].concat(rows.map(r => [new Date(r.t).toISOString(), ...cols.map(c => r[c] ?? '')].join(','))).join('\n');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
      a.download = `smartstone-${ds.deviceId}-${new Date().toISOString().slice(0, 16).replace(':', '')}.csv`;
      a.click(); URL.revokeObjectURL(a.href);
    };

    async function load() {
      const to = ds.now(); const from = to - range;
      let res;
      try { res = await api.telemetry(ds.deviceId, from, to, 1500); }
      catch (e) { $('meta').innerHTML = `<span class="notice bad">${esc(e.message)}</span>`; return; }
      rows = res.rows.map(r => ({ ...r, hr: r.hr_valid ? r.heart_rate : null, sp: r.spo2_valid ? r.spo2 : null }));
      const sim = rows.filter(r => r.source === 'simulator').length;
      $('meta').textContent = res.total
        ? `${fmtNum(res.total)} stored messages in range${res.total > rows.length ? ` (showing ${fmtNum(rows.length)} evenly sampled points)` : ''}${sim ? ` · ${fmtNum(sim)} of the shown points are from the development simulator` : ''}.`
        : 'No measurements stored in this time range.';
      for (const { g, c } of charts) {
        c.update(rows);
        const n = rows.filter(r => g.series.some(s => r[s.key] !== null && r[s.key] !== undefined)).length;
        $('n-' + g.id).textContent = n ? `${fmtNum(n)} points` : 'No data in this range';
      }
    }
    load();
    const timer = setInterval(load, 15000);
    const off = ds.on('reset', load);
    return () => { clearInterval(timer); off(); charts.forEach(x => x.c.destroy()); };
  },
};
