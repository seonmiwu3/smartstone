// Optional MQTT bridge: subscribes to the ESP32 topic and feeds messages into
// the same ingest path as HTTP. Enabled only when MQTT_URL is set.
import { config } from './config.js';
import { hub } from './hub.js';
import { normalizePayload } from './ingest.js';

const status = { enabled: false, connected: false, url: null, topic: null, lastError: null, messages: 0 };
export const mqttStatus = () => ({ ...status });

export async function startMqttBridge() {
  if (!config.mqttUrl) return;
  status.enabled = true; status.url = config.mqttUrl.replace(/\/\/[^@]*@/, '//***@'); status.topic = config.mqttTopic;
  let mqtt;
  try { mqtt = await import('mqtt'); } catch {
    status.lastError = 'Package "mqtt" is not installed (npm install mqtt)';
    console.warn('[mqtt]', status.lastError); return;
  }
  const client = mqtt.connect(config.mqttUrl, {
    username: config.mqttUsername || undefined, password: config.mqttPassword || undefined, reconnectPeriod: 5000,
  });
  client.on('connect', () => {
    status.connected = true; status.lastError = null;
    client.subscribe(config.mqttTopic, { qos: 0 });
    console.log(`[mqtt] connected, subscribed to ${config.mqttTopic}`);
  });
  client.on('close', () => { status.connected = false; });
  client.on('error', e => { status.lastError = e.message; });
  client.on('message', (topic, buf) => {
    try {
      const payload = JSON.parse(buf.toString('utf8'));
      // Topic smartstone/<deviceId>/telemetry supplies the id if the payload lacks one.
      if (!payload.deviceId) payload.deviceId = topic.split('/')[1];
      hub.ingest(normalizePayload(payload, { transport: 'mqtt' }));
      status.messages++;
    } catch (e) { status.lastError = `Bad message on ${topic}: ${e.message}`; }
  });
}
