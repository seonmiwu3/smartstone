/*
 * SmartStone ESP32-S3 -> dashboard HTTP sender (integration example)
 * -------------------------------------------------------------------
 * This sketch shows ONLY the networking / payload part. Plug in your existing
 * sensor code in the read*() functions marked TODO. Never put fixed example
 * values in them: if a sensor is not responding, report it as unavailable.
 *
 * Libraries: ArduinoJson (v7), WiFi + HTTPClient (ESP32 Arduino core).
 */
#include <WiFi.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>
#include <time.h>

const char* WIFI_SSID     = "YOUR_WIFI";
const char* WIFI_PASSWORD = "YOUR_PASSWORD";
const char* SERVER_URL    = "http://192.168.1.50:3000/api/ingest"; // computer running the dashboard
const char* API_KEY       = "";            // set if the server uses INGEST_API_KEY
const char* DEVICE_ID     = "smartstone-01";
const uint32_t SEND_INTERVAL_MS = 500;     // 2 messages per second

// ---------- values filled in by YOUR sensor code ----------
struct FsrReading   { bool ok; int raw; int filtered; int baseline; int difference; const char* level; };
struct MotionReading{ bool ok; float ax, ay, az, gx, gy, gz; };
struct WellnessReading { bool sensorOk; bool valid; int heartRate; int spo2; };

FsrReading readFsr()          { FsrReading r{};  /* TODO: your FSR402 code (GPIO5) */ return r; }
MotionReading readMotion()    { MotionReading r{}; /* TODO: MPU6050 @0x68 */ return r; }
bool readTemperature(float& c){ /* TODO: TMP117 @0x48; return false if not responding */ return false; }
WellnessReading readWellness(){ WellnessReading r{}; /* TODO: SEN0518 @0x57 */ return r; }
bool readTouch(bool& touched) { touched = digitalRead(15); return true; }
const char* currentLedState() { /* TODO: return what you commanded the NeoPixels: READY/LIGHT/MEDIUM/STRONG/TOUCH/ERROR/OFF */ return "READY"; }

// Session state machine owned by the firmware.
const char* sessionState = "IDLE";   // IDLE, WELCOME, SQUEEZE_EXERCISE, MOVEMENT_EXERCISE, WELLNESS_MEASUREMENT, COMPLETE
String sessionId = "";               // e.g. "s-" + millis() when a session starts; empty when IDLE
String participantId = "anonymous";
int completedExercises = 0, totalExercises = 3;

void setup() {
  Serial.begin(115200);
  pinMode(15, INPUT);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  while (WiFi.status() != WL_CONNECTED) { delay(300); Serial.print('.'); }
  configTime(0, 0, "pool.ntp.org");   // UTC timestamps for the payload
}

void loop() {
  static uint32_t last = 0;
  if (millis() - last < SEND_INTERVAL_MS) return;
  last = millis();
  if (WiFi.status() != WL_CONNECTED) { WiFi.reconnect(); return; }

  JsonDocument doc;
  doc["deviceId"] = DEVICE_ID;
  doc["firmware"] = "1.0.0";
  doc["uptimeMs"] = millis();
  doc["wifiRssi"] = WiFi.RSSI();
  time_t now = time(nullptr);
  if (now > 1700000000) { char ts[25]; strftime(ts, sizeof ts, "%Y-%m-%dT%H:%M:%SZ", gmtime(&now)); doc["timestamp"] = ts; }

  JsonObject sensors = doc["sensors"].to<JsonObject>();

  bool touched; bool touchOk = readTouch(touched);
  sensors["touch"] = touchOk;
  if (touchOk) doc["touch"] = touched;

  FsrReading f = readFsr();
  sensors["fsr402"] = f.ok;
  if (f.ok) {
    JsonObject fsr = doc["fsr"].to<JsonObject>();
    fsr["raw"] = f.raw; fsr["filtered"] = f.filtered; fsr["baseline"] = f.baseline;
    fsr["difference"] = f.difference; fsr["level"] = f.level;   // NONE / LIGHT / MEDIUM / STRONG
  }

  float tC; bool tOk = readTemperature(tC);
  sensors["tmp117"] = tOk;
  if (tOk) doc["temperature"] = tC;

  WellnessReading w = readWellness();
  sensors["sen0518"] = w.sensorOk;
  if (w.sensorOk) {
    doc["wellnessValid"] = w.valid;          // false => dashboard shows "Waiting for valid measurement"
    doc["heartRate"] = w.valid ? w.heartRate : -1;
    doc["spo2"]      = w.valid ? w.spo2 : -1;
  }

  MotionReading m = readMotion();
  sensors["mpu6050"] = m.ok;
  if (m.ok) {
    JsonObject mo = doc["motion"].to<JsonObject>();
    mo["accelX"] = m.ax; mo["accelY"] = m.ay; mo["accelZ"] = m.az;
    mo["gyroX"] = m.gx;  mo["gyroY"] = m.gy;  mo["gyroZ"] = m.gz;
  }

  doc["led"]["state"] = currentLedState();

  JsonObject s = doc["session"].to<JsonObject>();
  s["state"] = sessionState;
  if (sessionId.length()) {
    s["id"] = sessionId;
    s["participantId"] = participantId;
    s["completedExercises"] = completedExercises;
    s["totalExercises"] = totalExercises;
  }

  String body; serializeJson(doc, body);
  HTTPClient http;
  http.begin(SERVER_URL);
  http.addHeader("Content-Type", "application/json");
  if (strlen(API_KEY)) http.addHeader("X-API-Key", API_KEY);
  http.setTimeout(1500);
  int code = http.POST(body);
  if (code != 200) Serial.printf("POST failed: %d\n", code);
  http.end();
}
