// Visualises the NeoPixel ring state *as reported by the ESP32*.
// The dashboard never decides the colour itself.
import { esc } from './ui.js';

export const LED_COLORS = {
  blue: '#2f6fed', cyan: '#1fc3d8', yellow: '#f4c20d', magenta: '#d23bc6', green: '#26b36b', red: '#e5484d', off: '#d5dbe3',
};
export const LED_MEANING = [
  ['READY', 'blue', 'Ready / no pressure'],
  ['LIGHT', 'cyan', 'Light squeeze'],
  ['MEDIUM', 'yellow', 'Medium squeeze'],
  ['STRONG', 'magenta', 'Strong squeeze'],
  ['TOUCH', 'green', 'Touch detected'],
  ['ERROR', 'red', 'Sensor / device error'],
];

export function ledRingHTML(led, { online, hasData }) {
  // Firmware that reports the actual "rgb" it shows is drawn in that colour
  // (scaled to full brightness so dim ring colours stay visible on screen).
  let color = LED_COLORS.off;
  if (online && led) {
    if (led.rgb) {
      const max = Math.max(...led.rgb);
      color = max ? `rgb(${led.rgb.map(v => Math.round((v / max) * 255)).join(',')})` : LED_COLORS.off;
    } else color = LED_COLORS[led.color] || LED_COLORS.off;
  }
  const lit = online && led && color !== LED_COLORS.off;
  const pixels = Array.from({ length: 12 }, (_, i) => {
    const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
    const x = 66 + Math.cos(a) * 48, y = 66 + Math.sin(a) * 48;
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="9" fill="${color}" ${lit ? `style="filter:drop-shadow(0 0 5px ${color})"` : ''} stroke="${lit ? 'rgba(0,0,0,.08)' : '#c2cad4'}" ${lit ? '' : 'stroke-dasharray="3 3"'}/>`;
  }).join('');
  let caption;
  if (!hasData) caption = 'Waiting for data';
  else if (!online) caption = 'Device offline';
  else if (!led) caption = 'LED state not reported by device';
  else caption = led.label || (LED_MEANING.find(m => m[0] === led.state)?.[2]) || (led.state === 'OFF' ? 'LEDs off' : led.state);

  const custom = online && led && led.rgb && !LED_MEANING.some(m => m[0] === led.state);
  const legend = custom
    ? `<i style="background:${color}"></i><span class="cur">${esc(led.state)} · RGB ${led.rgb.join(', ')}</span>`
    : LED_MEANING.map(([state, c, label]) => {
    const cur = online && led && led.state === state;
    return `<i style="background:${LED_COLORS[c]}"></i><span class="${cur ? 'cur' : ''}">${esc(label)}${cur ? ' ← now' : ''}</span>`;
  }).join('');

  return `<div class="led-wrap">
    <svg class="led-ring" viewBox="0 0 132 132" role="img" aria-label="NeoPixel ring: ${esc(caption)}">
      <circle cx="66" cy="66" r="48" fill="none" stroke="#e8edf2" stroke-width="22"/>${pixels}
    </svg>
    <div style="display:flex;flex-direction:column;gap:8px">
      <div class="stat sm">${esc(caption)}</div>
      <div class="led-legend">${legend}</div>
    </div>
  </div>`;
}
