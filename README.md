# SmartStone IoT Dashboard

Data-driven monitoring dashboard for the **SmartStone** ESP32-S3 wellness and exercise prototype.

Every value on the dashboard comes from a message sent by the ESP32-S3, is calculated from those messages,
or is shown as a status text (*Waiting for data*, *Sensor unavailable*, *Waiting for valid measurement*,
*Device offline*, *No active session*). The frontend contains no sensor values of its own.

> SmartStone is a wellness and exercise prototype, not a medical device.

```
ESP32-S3 sensors ──Wi-Fi──▶ HTTP POST /api/ingest ─┐
                         └▶ MQTT broker (optional) ─┴▶ Node.js backend ─▶ SQLite database
                                                           │
                                         WebSocket /ws + REST /api
                                                           ▼
                                               SmartStone dashboard (browser)
```

## Quick start

Requirements: **Node.js 22.13 or newer** (uses the built-in `node:sqlite`, so nothing needs compiling).

```bash
npm install
npm start                 # http://localhost:3000
```

The ESP32 and the computer must be on the same network. Find the computer's IP address
(`ipconfig` on Windows, `ip addr` / `ifconfig` on Linux/macOS) and point the ESP32 at
`http://<that-ip>:3000/api/ingest`. Allow port 3000 through the firewall.

Optional configuration: copy `.env.example` to `.env` (see the table at the end).

### Testing without the hardware (development only)

```bash
npm run simulate                       # endless sessions at 2 Hz
node tools/simulator.js --sessions 1   # one session then stop
node tools/simulator.js --no-sen0518   # test "Sensor unavailable"
```

`tools/simulator.js` is a separate development tool. Its messages carry `"source": "simulator"`. The backend stores
that flag, the dashboard shows a purple **Development simulator active** banner and **Simulated** badges on
every session and stored value it produced, and **Settings → Delete all simulated data** removes it.
Stop the simulator before connecting the real ESP32. Both use the same device ID and would otherwise mix.

## Project structure

```
server/
  index.js          HTTP server, static files, WebSocket push (/ws)
  routes.js         REST API + ESP32 ingest endpoint
  ingest.js         payload validation / normalisation (invalid -> null, never invented)
  hub.js            live device state, online/offline timeout, session tracking
  sessionSummary.js per-session results computed from stored measurements
  db.js             SQLite schema and queries
  mqttBridge.js     optional MQTT subscriber feeding the same ingest path
public/
  index.html, css/styles.css
  js/services/dataService.js   frontend data service layer (WebSocket + state + live buffer)
  js/services/api.js           REST client
  js/components/               charts, LED ring, icons, formatting helpers
  js/pages/                    dashboard, live, history, sensors, device, settings
tools/simulator.js             DEV ONLY payload simulator
firmware/smartstone_merged/       team sketch + Wi-Fi/HTTP sending (upload this)
firmware/smartstone_http_sender/  minimal example of the payload sender
```

## Pages

| Page | Data source |
|---|---|
| **Dashboard** | Live device state over WebSocket. Sessions today, last completed session and latest valid wellness values come from the database. |
| **Live Session** | Every ESP32 message: FSR402, MPU6050, TMP117, SEN0518, touch, LED state, session progress. The live graphs use an in-memory buffer (default 60 s, pre-filled from the database when the page loads). |
| **Session History** | `sessions` table. Click a row for the stored measurements, the phase timeline and graphs of that session. |
| **Sensor Data** | Historical graphs from the `telemetry` table (15 min to 7 days), plus CSV export. |
| **Device** | Connection details, firmware, RSSI, uptime, sensor availability, pins and I²C addresses, latest raw message. |
| **Settings** | Offline timeout, live window, device ID, retention, delete simulated data. |

## ESP32 integration

### Endpoint

```
POST http://<server>:3000/api/ingest
Content-Type: application/json
X-API-Key: <key>            (only if INGEST_API_KEY is set)
```

The body is one JSON message, or an array of up to 50 messages (for batching).
The response is `{"ok":true,"received":1,"serverTime":"..."}`. A `400` response means the payload was rejected,
for example because `deviceId` is missing.

Send a message **every 0.25–1 s**. The dashboard marks the device **Offline** when nothing has arrived for
`offlineTimeoutSec` seconds (default 10, set on the Settings page). The server uses its **own** receive time for
"last data received", so an unsynchronised ESP32 clock does not affect the online status.

### Payload

```json
{
  "deviceId": "smartstone-01",
  "timestamp": "2026-11-19T08:45:00Z",
  "firmware": "1.0.0",
  "uptimeMs": 123456,
  "wifiRssi": -58,

  "touch": false,
  "fsr": { "raw": 924, "filtered": 910, "baseline": 430, "difference": 480, "level": "LIGHT" },
  "temperature": 22.88,
  "heartRate": 74,
  "spo2": 97,
  "wellnessValid": true,
  "motion": { "accelX": 0.45, "accelY": -0.21, "accelZ": 8.64, "gyroX": -0.08, "gyroY": -0.04, "gyroZ": -0.03 },

  "led": { "state": "LIGHT" },
  "session": {
    "id": "s-20261119-0845",
    "state": "SQUEEZE_EXERCISE",
    "participantId": "P-007",
    "startedAt": "2026-11-19T08:44:10Z",
    "completedExercises": 1,
    "totalExercises": 3
  },
  "sensors": { "fsr402": true, "mpu6050": true, "tmp117": true, "sen0518": true, "touch": true }
}
```

Only `deviceId` is required. The original example payload from the project brief is accepted unchanged.
`firmware`, `uptimeMs`, `wifiRssi`, `led`, `session`, `sensors` and `wellnessValid` are optional additions.

| Field | Notes |
|---|---|
| `fsr.level` | `NONE`, `LIGHT`, `MEDIUM` or `STRONG`, decided by the firmware. The dashboard shows ADC units. It does not convert to Newtons (no physical calibration). |
| `motion.*` | Shown exactly as sent. Use consistent units (e.g. m/s² and rad/s) and state them in your report. |
| `temperature` | °C from the TMP117. |
| `led.state` | What the firmware is currently showing on the NeoPixel ring: `READY` (blue), `LIGHT` (cyan), `MEDIUM` (yellow), `STRONG` (magenta), `TOUCH` (green), `ERROR` (red), `OFF`. `{"color":"cyan"}` or a plain string also works. The dashboard only **displays** this value and never controls the LEDs. If the field is omitted, the dashboard shows "LED state not reported by device". Firmware with its own colour scheme can send `{"state": "HEART_WARMUP", "label": "Heart measurement: stabilising (blue)", "rgb": [0, 0, 100]}`. The ring is then drawn in that actual colour with that label. |

### Heart sensor: MAX30100 or SEN0518

The current hardware uses a **MAX30100** at I²C 0x57. The dashboard labels it MAX30100. Its availability flag can be sent
as `sensors.max30100` or `sensors.sen0518`; both mean the same heart-rate / SpO₂ sensor.

### Invalid heart-rate / SpO₂ readings

While the finger is not placed or the algorithm is still settling, send any of the following:

- `"heartRate": -1, "spo2": -1` (what the DFRobot library returns), or `0` or `null`
- `"wellnessValid": false` (applies to both values)
- `"heartRateValid": false` / `"spo2Valid": false` (per value)
- the nested form `"sen0518": {"heartRate": 74, "spo2": 97, "valid": true}`

A reading is also treated as not valid if it is outside 25–250 BPM or 50–100 % SpO₂.
In that case the dashboard shows **Waiting for valid measurement**, with the last valid reading in small text
and its time. Invalid numbers are stored with `hr_valid = 0` for traceability, but they are never displayed
or used in session results.

### Paused sensors

If the firmware deliberately stops reading some sensors (the team sketch does this during its protected 20 s heart
measurement), send `"sensors": {"fsr402": "paused", "mpu6050": "paused", "tmp117": "paused", "touch": "paused"}` and leave
those values out. The dashboard shows **Paused (heart measurement)** instead of old values.

### Battery (optional)

`"battery": {"voltage": 3.91, "percent": 78, "chargeRate": -1.2}` (e.g. from a MAX17048) is shown on the Device page.

### Unavailable sensors

When a sensor does not respond on I²C or returns an error, either:

- set its flag in `"sensors"` to `false` (keys: `fsr402`, `mpu6050`, `tmp117`, `sen0518`, `touch`), or
- omit the field or send `null` (e.g. `"temperature": null`, no `"motion"` object).

The dashboard then shows **Sensor unavailable** for that sensor. The flags are the most explicit option. Use them
when you can, for example from your `begin()` / I²C ACK checks.

### Session state messages

The ESP32 owns the exercise flow. Put the current state in every message:

```
IDLE → WELCOME → SQUEEZE_EXERCISE → MOVEMENT_EXERCISE → WELLNESS_MEASUREMENT → COMPLETE → IDLE
```

How the backend reacts:

| ESP32 sends | Backend does |
|---|---|
| first active state (`WELCOME`, `SQUEEZE_EXERCISE`, `MOVEMENT_EXERCISE` or `WELLNESS_MEASUREMENT`) | creates a session row (uses `session.id` if given, otherwise generates one). `startedAt` is taken from `session.startedAt` if valid, else the server time. |
| further active states | stores every message linked to the session and updates progress (`completedExercises` / `totalExercises`). |
| `COMPLETE` | closes the session with status **completed** and computes the summary. |
| `IDLE` while a session is open | closes it with status **incomplete**. |
| a **new** `session.id` while one is open | closes the old one as **incomplete** and starts the new one. |
| nothing for `sessionAbandonSec` (default 300 s) | closes it with status **interrupted**. |

`participantId` is optional (default `anonymous`). Use an anonymous code such as `P-007`, not a name.
`session.results` is an optional object of results your firmware computes itself (e.g. `{"squeezeTarget": 5, "squeezesDone": 5}`).
It is stored unchanged and shown in the session details.

**Stored per session** (computed from the measurements received during each phase):

- squeeze exercise: number of squeezes (`NONE` → other level transitions), peak and mean force difference, maximum level, time in each level
- movement exercise: peak and mean acceleration magnitude, peak and mean gyroscope magnitude, duration
- heart rate and SpO₂: median of the last 10 **valid** readings in the `WELLNESS_MEASUREMENT` phase (else any valid reading in the session), otherwise empty
- temperature: mean of the last 10 readings in the wellness phase
- start, end, duration, participant, completion status, and all raw measurements for the detail graphs

### MQTT (optional)

```bash
npm install mqtt          # already an optional dependency
MQTT_URL=mqtt://192.168.1.10:1883 npm start
```

Publish the same JSON to `smartstone/<deviceId>/telemetry` (configurable with `MQTT_TOPIC`). If the payload has no
`deviceId`, it is taken from the topic. HTTP and MQTT can be used at the same time. The Device page shows the bridge status.

### Team firmware (merged sketch)

`firmware/smartstone_merged/smartstone_merged.ino` is the team's integrated test sketch with Wi-Fi + HTTP sending added.
Sending runs in a FreeRTOS task on core 0, so the sensor loop and `pox.update()` on core 1 are never blocked by Wi-Fi.
A heart measurement (serial command `H`) is reported as a one-step session: `WELLNESS_MEASUREMENT` → `COMPLETE` on success,
`IDLE` on cancel or failure. The result is sent as valid for 60 s, then the dashboard shows "Waiting for valid measurement"
again, while the value stays in history. Serial command `W` prints the Wi-Fi / dashboard link status.
Extra library: **ArduinoJson v7**.

### Arduino example

`firmware/smartstone_http_sender/smartstone_http_sender.ino` builds this payload with ArduinoJson and posts it.
It contains only the networking part, with `TODO` hooks where your existing sensor code goes. It reports a
sensor as unavailable instead of filling in a value.

## REST API (used by the frontend)

| Method & path | Purpose |
|---|---|
| `POST /api/ingest` (alias `/api/telemetry`) | ESP32 messages |
| `GET /api/devices`, `/api/devices/:id` | live snapshot (online, lastSeen, latest message, active session) |
| `GET /api/overview?deviceId=&since=` | dashboard figures (`since` = start of local day, ms) |
| `GET /api/sessions?limit=&offset=&source=` | session list |
| `GET /api/sessions/:id` | session with its stored measurements |
| `DELETE /api/sessions/:id` | delete one session |
| `GET /api/telemetry?deviceId=&from=&to=&maxPoints=` | historical measurements (evenly thinned) |
| `GET/PUT /api/settings` | runtime settings |
| `DELETE /api/data/simulated` | remove all simulator data |
| `WS /ws` | live events: `hello`, `telemetry`, `device_status`, `session_started`, `session_updated`, `session_ended`, `settings` |

Quick manual test:

```bash
curl -X POST http://localhost:3000/api/ingest -H "Content-Type: application/json" \
  -d '{"deviceId":"smartstone-01","touch":true,"temperature":23.1,"heartRate":-1,"spo2":-1}'
```

This message is **not** marked as simulated, so use it only for quick checks and delete the data afterwards.

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | 3000 | HTTP port |
| `INGEST_API_KEY` | (empty) | if set, the ESP32 must send `X-API-Key` |
| `MQTT_URL`, `MQTT_USERNAME`, `MQTT_PASSWORD`, `MQTT_TOPIC` | disabled | MQTT bridge |
| `DB_FILE` | `data/smartstone.db` | SQLite file |

Runtime settings (on the Settings page, stored in the database): device display name, device ID, offline timeout,
live window, session interruption timeout, retention of idle data, idle storage interval.

## Tests

```bash
npm test
```
