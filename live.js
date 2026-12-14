// Live Session: updates on every ESP32 message pushed over WebSocket.
import { esc, fmtNum, fmtTime, fmtDuration, cardHead, valueHTML, kvItem, STATE_LABELS, LEVEL_LABELS, simPill } from '../components/ui.js';
import { createChart, legendHTML, SERIES } from '../components/charts.js';
import { ledRingHTML } from '../components/ledRing.js';

const STEPS = ['WELCOME', 'SQUEEZE_EXERCISE', 'MOVEMENT_EXERCISE', 'WELLNESS_MEASUREMENT', 'COMPLETE'];
const AXES = [
  { key: 'X', color: SERIES.s1 }, { key: 'Y', color: SERIES.s2 }, { key: 'Z', color: SERIES.s3 },
];

export default {
  mount(el, ds) {
    const fsrSeries = [{ key: 'fsrDiff', label: 'Force difference (filtered − baseline, ADC)', color: SERIES.s1 }];
    const accSeries = AXES.map(a => ({ key: 'a' + a.key.toLowerCase(), label: `Accel ${a.key}`, color: a.color }));
    const gyrSeries = AXES.map(a => ({ key: 'g' + a.key.toLowerCase(), label: `Gyro ${a.key}`, color: a.color }));
    const hrSeries = [{ key: 'heartRate', label: 'Heart rate (valid readings)', color: SERIES.s1 }];

    el.innerHTML = `
      <div class="page-head"><div><h1>Live Session</h1><p>Updates automatically as measurements arrive from the ESP32-S3.</p></div><div id="src"></div></div>
      <section class="grid cols-3">
        <div class="card span-2" id="session"></div>
        <div class="card" id="led"></div>
      </section>
      <section class="grid cols-3">
        <div class="card span-2">
          ${cardHead('FSR402 · Force', 'hand', '<span class="card-sub">GPIO5 · ADC units (not calibrated to Newtons)</span>')}
          <div id="fsr-vals"></div>
          ${legendHTML(fsrSeries)}
          <div class="chart-box"><canvas id="ch-fsr" aria-label="Live force difference graph"></canvas></div>
        </div>
        <div class="grid" style="align-content:start">
          <div class="card" id="touch"></div>
          <div class="card" id="temp"></div>
        </div>
      </section>
      <section class="grid cols-3">
        <div class="card span-2">
          ${cardHead('MPU6050 · Motion', 'move', '<span class="card-sub">I²C 0x68 · values as sent by ESP32</span>')}
          <div id="mpu-vals"></div>
          <div class="grid cols-2">
            <div><h3>Acceleration</h3>${legendHTML(accSeries)}<div class="chart-box short"><canvas id="ch-acc" aria-label="Live acceleration graph"></canvas></div></div>
            <div><h3>Gyroscope</h3>${legendHTML(gyrSeries)}<div class="chart-box short"><canvas id="ch-gyr" aria-label="Live gyroscope graph"></canvas></div></div>
          </div>
        </div>
        <div class="card">
          ${cardHead('MAX30100 · Heart rate & SpO₂', 'heart', '<span class="card-sub">I²C 0x57</span>')}
          <div id="sen"></div>
          <div class="chart-box short"><canvas id="ch-hr" aria-label="Valid heart-rate readings"></canvas></div>
          <div class="card-sub">Wellness indication only. Not a medical measurement.</div>
        </div>
      </section>`;
    const $ = id => el.querySelector('#' + id);

    const win = () => ds.settings?.liveWindowSec || 60;
    const charts = {
      fsr: createChart($('ch-fsr'), { series: fsrSeries, yTitle: 'ADC difference', windowSec: win() }),
      acc: createChart($('ch-acc'), { series: accSeries, yTitle: 'Acceleration', windowSec: win() }),
      gyr: createChart($('ch-gyr'), { series: gyrSeries, yTitle: 'Angular rate', windowSec: win() }),
      hr: createChart($('ch-hr'), { series: hrSeries, yTitle: 'BPM', windowSec: win(), points: true }),
    };
    function drawCharts() {
      const now = ds.now(); const rows = ds.buffer;
      for (const c of Object.values(charts)) { c.setWindow(win()); c.update(rows, now); }
    }

    function renderValues() {
      $('src').innerHTML = ds.source === 'simulator' && ds.device.online ? simPill() : '';
      // FSR
      const lvl = ds.read('forceLevel', 'fsr402');
      $('fsr-vals').innerHTML = `
        <div class="kv">
          ${kvItem('Raw ADC', ds.read('fsrRaw', 'fsr402'))}
          ${kvItem('Filtered ADC', ds.read('fsrFiltered', 'fsr402'))}
          ${kvItem('Baseline', ds.read('fsrBaseline', 'fsr402'))}
          ${kvItem('Force difference', ds.read('forceDifference', 'fsr402'))}
        </div>
        <div style="margin-top:12px">
          <div class="stat-label" style="margin-bottom:6px">Current force category${lvl.kind !== 'value' ? ` — <span class="muted">${esc(lvl.text)}</span>` : ''}</div>
          <div class="levels" role="list">${['NONE', 'LIGHT', 'MEDIUM', 'STRONG'].map(l => `<span role="listitem" class="${lvl.kind === 'value' && lvl.value === l ? 'on' : ''}" ${lvl.kind === 'value' && lvl.value === l ? 'aria-current="true"' : ''}>${l}</span>`).join('')}</div>
        </div>`;

      // MPU6050
      const o = { digits: 2 };
      $('mpu-vals').innerHTML = `<div class="kv kv-3">
        ${kvItem('Accel X', ds.read('accelX', 'mpu6050'), o)}${kvItem('Accel Y', ds.read('accelY', 'mpu6050'), o)}${kvItem('Accel Z', ds.read('accelZ', 'mpu6050'), o)}
        ${kvItem('Gyro X', ds.read('gyroX', 'mpu6050'), o)}${kvItem('Gyro Y', ds.read('gyroY', 'mpu6050'), o)}${kvItem('Gyro Z', ds.read('gyroZ', 'mpu6050'), o)}
      </div>`;

      // Touch
      const t = ds.read('touch', 'touch');
      const on = t.kind === 'value' && t.value === true;
      $('touch').innerHTML = cardHead('Touch', 'touch', '<span class="card-sub">Grove · GPIO15</span>') + (t.kind === 'value'
        ? `<div class="touch-state"><div class="touch-indicator ${on ? 'on' : ''}" aria-hidden="true"></div><div class="stat md">${on ? 'Touched' : 'Not touched'}</div></div>`
        : valueHTML(t));

      // Temperature
      $('temp').innerHTML = cardHead('Temperature', 'thermo', '<span class="card-sub">TMP117 · I²C 0x48</span>') +
        valueHTML(ds.read('temperature', 'tmp117'), { digits: 2, unit: '°C' });

      // MAX30100 (heart sensor, payload key sen0518 or max30100)
      const hr = ds.read('heartRate', 'sen0518'); const sp = ds.read('spo2', 'sen0518');
      const lastValid = (lv, unit) => (lv && (hr.kind === 'invalid' || sp.kind === 'invalid')
        ? `<div class="lastknown">Last valid: ${fmtNum(lv.value)} ${unit} at ${esc(fmtTime(lv.at))}</div>` : '');
      $('sen').innerHTML = `<div class="grid cols-2">
        <div><div class="stat-label">Heart rate</div>${valueHTML(hr, { unit: 'BPM' })}${hr.kind === 'invalid' ? lastValid(ds.lastValid.heartRate, 'BPM') : ''}</div>
        <div><div class="stat-label">SpO₂</div>${valueHTML(sp, { unit: '%' })}${sp.kind === 'invalid' ? lastValid(ds.lastValid.spo2, '%') : ''}</div>
      </div>`;

      $('led').innerHTML = cardHead('SmartStone LED state', 'led', '<span class="card-sub">NeoPixel · GPIO14</span>') +
        ledRingHTML(ds.led, { online: ds.device.online, hasData: ds.hasEverReceived }) +
        '<div class="card-sub">Shows the colour the ESP32 reports it is displaying. The dashboard does not control the LEDs.</div>';
      renderSession();
    }

    function renderSession() {
      const s = ds.activeSession; const ls = ds.liveSession;
      let body;
      if (!ds.hasEverReceived) body = '<div class="empty"><strong>Waiting for data</strong>No message has been received from SmartStone yet.</div>';
      else if (!ds.device.online && !s) body = '<div class="empty"><strong>Device offline</strong>Live session data appears when the ESP32 reconnects.</div>';
      else if (!s) body = `<div class="empty"><strong>No active session</strong>SmartStone reports state: ${esc(STATE_LABELS[ls?.state] || 'not reported')}</div>`;
      else {
        const state = ls?.state || s.state;
        const idx = STEPS.indexOf(state);
        const done = ls?.completedExercises ?? s.completedExercises;
        const total = ls?.totalExercises ?? s.totalExercises;
        const pct = done !== null && total ? Math.min(100, (done / total) * 100) : null;
        body = `
          ${!ds.device.online ? '<div class="notice bad">Device offline — session will be marked interrupted if the ESP32 does not reconnect.</div>' : ''}
          <div class="stepper">${STEPS.map((st, i) => {
            // A phase is "done" only if the ESP32 actually reported it in this session.
            const seen = ds.seenStates?.id === (ls?.id ?? null) && ds.seenStates.states.has(st);
            const cls = i === idx ? 'current' : i < idx && seen ? 'done' : '';
            const note = i < idx && !seen ? '<span class="n">not in this session</span>' : '';
            return `<div class="step ${cls}"><span class="n">Step ${i + 1}</span>${esc(STATE_LABELS[st])}${note}</div>`;
          }).join('')}</div>
          <div class="kv">
            <div><span class="k">Current exercise</span><span class="v">${esc(STATE_LABELS[state] || state)}</span></div>
            <div><span class="k">Session start</span><span class="v">${esc(fmtTime(s.startedAt))}</span></div>
            <div><span class="k">Elapsed</span><span class="v">${esc(fmtDuration((ds.now() - s.startedAt) / 1000))}</span></div>
            <div><span class="k">Completed exercises</span><span class="v">${done !== null && total ? `${done} of ${total}` : '<small class="muted">Not reported</small>'}</span></div>
            <div><span class="k">Participant</span><span class="v" style="font-size:16px">${esc(s.participantId)}</span></div>
          </div>
          ${pct !== null ? `<div class="progress" role="progressbar" aria-valuenow="${done}" aria-valuemin="0" aria-valuemax="${total}"><div style="width:${pct}%"></div></div>` : ''}
          <div><div class="stat-label">Current sensor activity</div><div class="stat sm">${activityText(state)}</div></div>`;
      }
      $('session').innerHTML = cardHead('SmartStone session', 'session', s ? `<span class="card-sub mono">${esc(s.id)}</span>` : '') + body;
    }

    function activityText(state) {
      const r = (k, sen) => ds.read(k, sen);
      const show = (x, f) => (x.kind === 'value' ? f(x.value) : `<span class="muted">${esc(x.text)}</span>`);
      switch (state) {
        case 'SQUEEZE_EXERCISE': return `Force: ${show(r('forceLevel', 'fsr402'), v => esc(LEVEL_LABELS[v]))}`;
        case 'MOVEMENT_EXERCISE': {
          const ax = r('accelX', 'mpu6050'), ay = r('accelY', 'mpu6050'), az = r('accelZ', 'mpu6050');
          if ([ax, ay, az].every(x => x.kind === 'value')) return `Acceleration magnitude: ${fmtNum(Math.hypot(ax.value, ay.value, az.value), 2)}`;
          return show(ax, () => '');
        }
        case 'WELLNESS_MEASUREMENT': return `Heart rate: ${show(r('heartRate', 'sen0518'), v => fmtNum(v) + ' BPM')} · SpO₂: ${show(r('spo2', 'sen0518'), v => fmtNum(v) + ' %')}`;
        case 'WELCOME': return `Touch: ${show(r('touch', 'touch'), v => (v ? 'Touched' : 'Not touched'))}`;
        case 'COMPLETE': return 'Session complete';
        default: return '—';
      }
    }

    renderValues(); drawCharts();
    let pending = false;
    const schedule = () => { if (pending) return; pending = true; requestAnimationFrame(() => { pending = false; renderValues(); drawCharts(); }); };
    const offs = [
      ds.on('telemetry', schedule),
      ds.on('status', schedule),
      ds.on('session', schedule),
      ds.on('reset', schedule),
      ds.on('tick', () => { drawCharts(); renderSession(); }),
    ];
    return () => { offs.forEach(f => f()); Object.values(charts).forEach(c => c.destroy()); };
  },
};
