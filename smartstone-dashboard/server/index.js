import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { WebSocketServer } from 'ws';
import { config } from './config.js';
import { hub } from './hub.js';
import { api, setMqttStatusProvider } from './routes.js';
import { startMqttBridge, mqttStatus } from './mqttBridge.js';

const app = express();
app.set('trust proxy', 'loopback');
app.use('/api', api);
app.get('/vendor/chart.umd.js', (_req, res) => res.sendFile(path.join(config.root, 'node_modules/chart.js/dist/chart.umd.js')));
app.use(express.static(path.join(config.root, 'public')));

const server = http.createServer(app);

// ---------- WebSocket live push: ws://host:port/ws ----------
const wss = new WebSocketServer({ server, path: '/ws' });
wss.on('connection', ws => {
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  ws.send(JSON.stringify({ type: 'hello', serverTime: Date.now(), settings: hub.settings, devices: hub.allSnapshots() }));
});
hub.on('broadcast', msg => {
  const data = JSON.stringify({ ...msg, serverTime: Date.now() });
  for (const c of wss.clients) if (c.readyState === 1) c.send(data);
});
setInterval(() => {
  for (const c of wss.clients) { if (!c.isAlive) { c.terminate(); continue; } c.isAlive = false; c.ping(); }
}, 15000);

setMqttStatusProvider(mqttStatus);
hub.start();
startMqttBridge();

server.listen(config.port, config.host, () => {
  console.log(`SmartStone dashboard on http://localhost:${config.port}`);
  console.log(`ESP32 ingest endpoint: POST http://<this-computer-ip>:${config.port}/api/ingest`);
  if (config.ingestApiKey) console.log('Ingest requires header X-API-Key');
});

const shutdown = () => { hub.stop(); server.close(); process.exit(0); };
process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown);
