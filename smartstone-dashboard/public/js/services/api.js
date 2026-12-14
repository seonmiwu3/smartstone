// Thin REST client for the SmartStone backend.
async function request(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || (data.errors || []).join(', ') || `HTTP ${res.status}`);
  return data;
}

export const api = {
  overview: (deviceId, since) => request('GET', `/api/overview?deviceId=${encodeURIComponent(deviceId)}&since=${since}`),
  device: id => request('GET', `/api/devices/${encodeURIComponent(id)}`),
  sessions: ({ deviceId, limit = 25, offset = 0, source } = {}) => {
    const q = new URLSearchParams({ limit, offset });
    if (deviceId) q.set('deviceId', deviceId);
    if (source) q.set('source', source);
    return request('GET', `/api/sessions?${q}`);
  },
  session: id => request('GET', `/api/sessions/${encodeURIComponent(id)}`),
  deleteSession: id => request('DELETE', `/api/sessions/${encodeURIComponent(id)}`),
  telemetry: (deviceId, from, to, maxPoints = 1500) =>
    request('GET', `/api/telemetry?deviceId=${encodeURIComponent(deviceId)}&from=${from}&to=${to}&maxPoints=${maxPoints}`),
  settings: () => request('GET', '/api/settings'),
  saveSettings: patch => request('PUT', '/api/settings', patch),
  system: () => request('GET', '/api/system'),
  deleteSimulated: () => request('DELETE', '/api/data/simulated'),
};
