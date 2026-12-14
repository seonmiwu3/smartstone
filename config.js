// Static server configuration, read from environment variables.
// Runtime-adjustable settings (offline timeout, live window, ...) live in the
// database `settings` table and are edited from the Settings page.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const config = {
  root,
  port: Number(process.env.PORT || 3000),
  host: process.env.HOST || '0.0.0.0',
  dbFile: process.env.DB_FILE || path.join(root, 'data', 'smartstone.db'),
  // Optional shared secret. When set, the ESP32 must send header `X-API-Key`.
  ingestApiKey: process.env.INGEST_API_KEY || '',
  // Optional MQTT bridge. Leave empty to use HTTP only.
  mqttUrl: process.env.MQTT_URL || '',
  mqttUsername: process.env.MQTT_USERNAME || '',
  mqttPassword: process.env.MQTT_PASSWORD || '',
  mqttTopic: process.env.MQTT_TOPIC || 'smartstone/+/telemetry',
};

// Defaults for settings stored in the database (editable at runtime).
export const defaultSettings = {
  primaryDeviceId: 'smartstone-01',
  deviceDisplayName: 'SmartStone 01',
  offlineTimeoutSec: 10,       // no message for this long => Offline
  liveWindowSec: 60,           // length of the real-time graph buffer
  sessionAbandonSec: 300,      // active session with no data for this long => "interrupted"
  retentionDays: 30,           // raw telemetry outside sessions is purged after this
  storeTelemetryEverySec: 0,   // 0 = store every message; >0 = at most one row per N seconds outside sessions
};
