import { dataService as ds } from './services/dataService.js';
import { icon } from './components/icons.js';
import { esc, ago, STATE_LABELS } from './components/ui.js';
import dashboard from './pages/dashboard.js';
import live from './pages/live.js';
import history from './pages/history.js';
import sensors from './pages/sensors.js';
import device from './pages/device.js';
import settings from './pages/settings.js';

const ROUTES = [
  { path: 'dashboard', label: 'Dashboard', icon: 'dashboard', page: dashboard },
  { path: 'live', label: 'Live Session', icon: 'live', page: live },
  { path: 'history', label: 'Session History', icon: 'history', page: history },
  { path: 'sensors', label: 'Sensor Data', icon: 'sensors', page: sensors },
  { path: 'device', label: 'Device', icon: 'device', page: device },
  { path: 'settings', label: 'Settings', icon: 'settings', page: settings },
];

const nav = document.getElementById('nav');
nav.innerHTML = ROUTES.map(r => `<a href="#/${r.path}" data-path="${r.path}">${icon(r.icon)}<span>${r.label}</span></a>`).join('');

const view = document.getElementById('view');
let cleanup = null;

function route() {
  const path = (location.hash.replace(/^#\/?/, '').split('/')[0]) || 'dashboard';
  const r = ROUTES.find(x => x.path === path) || ROUTES[0];
  nav.querySelectorAll('a').forEach(a => { if (a.dataset.path !== r.path) a.removeAttribute('aria-current'); else a.setAttribute('aria-current', 'page'); });
  if (cleanup) { try { cleanup(); } catch (e) { console.error(e); } }
  view.innerHTML = '';
  document.title = `${r.label} · SmartStone`;
  cleanup = r.page.mount(view, ds, location.hash.split('/').slice(2));
  view.focus({ preventScroll: true });
}

// ---------- top bar: device name, connection, last data received ----------
const topbar = document.getElementById('topbar');
const simBanner = document.getElementById('sim-banner');
function renderTopbar() {
  const name = ds.settings?.deviceDisplayName || 'SmartStone 01';
  const has = ds.hasEverReceived;
  const online = ds.device.online;
  const conn = !ds.ready ? '<span class="dot wait"></span>Connecting…'
    : online ? '<span class="dot ok"></span>Online' : '<span class="dot off"></span>Offline';
  const lastTxt = has ? ago(ds.device.lastSeen, ds.now()) : 'No data received yet';
  const sess = ds.activeSession
    ? `<span class="pill blue">${esc(STATE_LABELS[ds.liveSession?.state] || 'Session active')}</span>`
    : '<span class="pill">No active session</span>';
  const via = ds.deviceMeta.transport ? `${ds.deviceMeta.transport.toUpperCase()}` : '—';
  topbar.innerHTML = `
    <div class="device-name">${esc(name)}</div>
    <div class="field"><span class="label">Connection</span><span class="value">${conn}</span></div>
    <div class="field"><span class="label">Last data received</span><span class="value">${esc(lastTxt)}</span></div>
    <div class="field"><span class="label">Transport</span><span class="value">${esc(via)}</span></div>
    <div class="spacer"></div>
    <div class="field"><span class="label">Session</span><span class="value">${sess}</span></div>`;
  const sim = ds.source === 'simulator' && online;
  simBanner.hidden = !sim;
  if (sim) simBanner.innerHTML = `${icon('flask')}<span>Development simulator active — the values shown are generated test data, not measurements from the physical SmartStone.</span>`;
}

function renderLink() {
  const el = document.getElementById('link-status');
  const map = { open: ['ok', 'Live link to server'], connecting: ['wait', 'Connecting to server…'], closed: ['off', 'Server link lost — reconnecting'] };
  const [c, t] = map[ds.link];
  el.innerHTML = `<span class="dot ${c}"></span>${t}`;
}

['status', 'telemetry', 'tick', 'session', 'settings', 'reset'].forEach(e => ds.on(e, renderTopbar));
ds.on('link', () => { renderLink(); renderTopbar(); });

window.addEventListener('hashchange', route);
window.addEventListener('DOMContentLoaded', () => {
  renderLink(); renderTopbar();
  ds.connect();
  // Pages mount once the first server hello has arrived (settings known).
  const off = ds.on('reset', () => { off(); route(); });
});
