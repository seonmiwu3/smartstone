// Small Chart.js wrapper with a consistent, quiet style.
// Lines break where data is missing (null) — gaps are never interpolated.

export const SERIES = { s1: '#257de0', s2: '#f47230', s3: '#00b894' };
const GRID = '#edf1f5';
const AXIS_TEXT = '#586879';

function baseOptions({ yTitle, mode, windowSec, stepped, yMin, yMax }) {
  const live = mode === 'live';
  return {
    responsive: true, maintainAspectRatio: false, animation: false, parsing: false, normalized: true,
    interaction: { mode: 'nearest', axis: 'x', intersect: false },
    elements: { point: { radius: 0, hoverRadius: 5, hitRadius: 8 }, line: { borderWidth: 2, tension: stepped ? 0 : 0.25, stepped: stepped ? 'before' : false } },
    plugins: {
      legend: { display: false },
      tooltip: {
        backgroundColor: '#15202b', titleColor: '#fff', bodyColor: '#e3ebf3', padding: 10, cornerRadius: 8, displayColors: true, boxPadding: 4,
        callbacks: {
          title: items => {
            const x = items[0]?.parsed.x;
            if (live) return `${Math.abs(x).toFixed(1)} s ago`;
            return new Date(x).toLocaleString('en-GB');
          },
        },
      },
    },
    scales: {
      x: {
        type: 'linear',
        min: live ? -windowSec : undefined,
        max: live ? 0 : undefined,
        grid: { color: GRID, drawTicks: false }, border: { display: false },
        ticks: {
          color: AXIS_TEXT, maxRotation: 0, autoSkipPadding: 24, padding: 6,
          callback: v => (live ? (v === 0 ? 'now' : `${v}s`) : fmtAxisTime(v)),
        },
      },
      y: {
        min: yMin, max: yMax,
        grid: { color: GRID, drawTicks: false }, border: { display: false },
        ticks: { color: AXIS_TEXT, padding: 6, maxTicksLimit: 6 },
        title: yTitle ? { display: true, text: yTitle, color: AXIS_TEXT, font: { size: 12 } } : undefined,
      },
    },
  };
}

let rangeSpanMs = 0;
function fmtAxisTime(v) {
  const d = new Date(v);
  if (rangeSpanMs > 2 * 86400_000) return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }) + ' ' + d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return d.toLocaleTimeString('en-GB', rangeSpanMs > 3600_000 ? { hour: '2-digit', minute: '2-digit' } : undefined);
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {{series: {key:string,label:string,color:string}[], yTitle?:string, mode?:'live'|'time', windowSec?:number, stepped?:boolean}} opts
 */
export function createChart(canvas, opts) {
  const mode = opts.mode || 'live';
  const chart = new window.Chart(canvas, {
    type: 'line',
    data: {
      datasets: opts.series.map(s => ({ label: s.label, data: [], borderColor: s.color, backgroundColor: s.color, spanGaps: false, pointBackgroundColor: s.color })),
    },
    options: baseOptions({ ...opts, mode }),
  });
  return {
    chart,
    /** rows: [{t, [key]: number|null}], now = current server time (live mode) */
    update(rows, now) {
      if (mode === 'time' && rows.length) rangeSpanMs = rows[rows.length - 1].t - rows[0].t;
      opts.series.forEach((s, i) => {
        chart.data.datasets[i].data = rows.map(r => ({
          x: mode === 'live' ? (r.t - now) / 1000 : r.t,
          y: r[s.key] === undefined ? null : r[s.key],
        }));
        // Show single isolated points (e.g. one valid HR reading) as dots.
        chart.data.datasets[i].pointRadius = opts.points ? 3 : 0;
      });
      if (mode === 'live') chart.options.scales.x.min = -(opts.windowSec || 60);
      chart.update('none');
    },
    setWindow(sec) { opts.windowSec = sec; },
    destroy() { chart.destroy(); },
  };
}

export function legendHTML(series) {
  return `<div class="chart-legend">${series.map(s => `<span><i style="background:${s.color}"></i>${s.label}</span>`).join('')}</div>`;
}
