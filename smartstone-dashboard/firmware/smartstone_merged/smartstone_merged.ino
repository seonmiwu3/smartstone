// ============================================================
// SMARTSTONE - FINAL INTEGRATED TEST
// ESP32-S3-DevKitC-1
//
// Arduino ESP32 core: 3.3.7
//
// SYSTEM:
//
// GPIO5  = FSR
// GPIO8  = I2C SDA
// GPIO9  = I2C SCL
// GPIO13 = Vibration MOSFET
// GPIO14 = NeoPixel DIN
// GPIO15 = Touch
// GPIO16 = MAX98357A DIN
// GPIO17 = MAX98357A BCLK
// GPIO18 = MAX98357A LRC / WS
//
// I2C:
// 0x36 MAX17048
// 0x48 TMP117
// 0x57 MAX30100
// 0x68 MPU6050
//
// AUDIO FILES IN LITTLEFS:
//
// /move_up.wav
// /move_down.wav
// /move_left.wav
// /move_right.wav
//
// Recommended WAV:
// PCM WAV
// 16-bit
// 16000 Hz
// Mono
//
// SERIAL COMMANDS:
//
// H = Heart rate + SpO2
// C = Cancel heart measurement
// B = Battery status
// L = NeoPixel test
// S = Speaker beep test
// V = Vibration test
// A = Test all 4 voice files
// T = Full status
// W = Wi-Fi / dashboard link status
//
// DASHBOARD: edit WIFI_SSID, WIFI_PASSWORD and SERVER_URL below.
// Extra library needed: ArduinoJson (v7) from the Library Manager.
//
// ============================================================


#include <Arduino.h>
#include <Wire.h>
#include <math.h>

#include <LittleFS.h>

#include <Adafruit_MPU6050.h>
#include <Adafruit_TMP117.h>
#include <Adafruit_Sensor.h>

#include <Adafruit_MAX1704X.h>
#include <Adafruit_NeoPixel.h>

#include "MAX30100_PulseOximeter.h"

#include <ESP_I2S.h>

// ============================================================
// >>> SMARTSTONE DASHBOARD CONNECTION — EDIT THESE <<<
// ============================================================
//
// Wi-Fi network (2.4 GHz) and the computer running the dashboard
// server (npm start). Use that computer's IP address, not "localhost".

#define WIFI_SSID      "YOUR_WIFI_NAME"
#define WIFI_PASSWORD  "YOUR_WIFI_PASSWORD"

#define SERVER_URL     "http://192.168.1.50:3000/api/ingest"

// Leave empty unless the server was started with INGEST_API_KEY.
#define API_KEY        ""

#define DEVICE_ID      "smartstone-01"
#define FIRMWARE_VER   "test1+wifi-1.0"

// How often a message is sent to the dashboard.
const unsigned long TELEMETRY_INTERVAL_MS = 500;

// Sending runs on the other CPU core, so pox.update() timing is not
// blocked. If heart readings ever become unreliable while Wi-Fi is on,
// set this to false: nothing is then sent during the 20 s heart
// measurement (set the dashboard Offline timeout to 30 s in that case).
const bool SEND_DURING_HEART_MEASUREMENT = true;

// FSR force categories for the dashboard (fsrDifference, ADC units).
// LIGHT starts at the existing release threshold. Tune MEDIUM/STRONG
// after trying a few squeezes.
const float FSR_LEVEL_LIGHT  = 70;
const float FSR_LEVEL_MEDIUM = 300;
const float FSR_LEVEL_STRONG = 600;

#include <WiFi.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>   // ArduinoJson v7 (Library Manager: "ArduinoJson" by Benoit Blanchon)
#include <time.h>

// Snapshot of current values handed from loop() to the Wi-Fi task.
struct TelemetrySnapshot
{
  bool valid;
  bool heartActive;           // HEART_WARMUP or HEART_MEASURE

  bool touch;
  int   fsrRaw;
  float fsrFiltered;
  float fsrBaseline;
  float fsrDifference;

  float temperatureC;
  float ax, ay, az, gx, gy, gz;

  bool mpuOK, tempOK, heartOK, batteryOK;

  bool  heartAvailable;
  float heartRate;
  float spo2;

  bool  batteryValid;
  float batteryVoltage;
  float batteryPercent;
  float batteryRate;

  uint32_t ledColor;

  char sessionState[24];
  char sessionId[40];
  char sessionStartedAt[24];
  int  completedExercises;
};



// ============================================================
// GPIO
// ============================================================

#define FSR_PIN         5

#define SDA_PIN         8
#define SCL_PIN         9

#define VIBRATION_PIN  13

#define NEOPIXEL_PIN   14

#define TOUCH_PIN      15

#define I2S_DIN        16
#define I2S_BCLK       17
#define I2S_LRC        18


// ============================================================
// I2C ADDRESSES
// ============================================================

#define MAX17048_ADDRESS 0x36
#define TMP117_ADDRESS   0x48
#define MAX30100_ADDRESS 0x57
#define MPU6050_ADDRESS  0x68


// ============================================================
// OBJECTS
// ============================================================

Adafruit_MAX17048 maxlipo;

Adafruit_TMP117 tmp117;

Adafruit_MPU6050 mpu;

PulseOximeter pox;

I2SClass I2S;


// ============================================================
// NEOPIXEL
// ============================================================

#define LED_COUNT 12

Adafruit_NeoPixel pixels(
  LED_COUNT,
  NEOPIXEL_PIN,
  NEO_GRB + NEO_KHZ800
);

const uint8_t LED_BRIGHTNESS = 35;

uint32_t currentRingColor = 0xFFFFFFFF;

uint32_t temporaryLEDColor = 0;

unsigned long ledEventUntil = 0;


// ============================================================
// AUDIO
// ============================================================

bool littleFSOK = false;
bool speakerOK  = false;

const size_t MAX_AUDIO_FILE_SIZE = 512000;


// Audio filenames
const char *AUDIO_UP =
  "/move_up.wav";

const char *AUDIO_DOWN =
  "/move_down.wav";

const char *AUDIO_LEFT =
  "/move_left.wav";

const char *AUDIO_RIGHT =
  "/move_right.wav";


// ============================================================
// DEVICE STATUS
// ============================================================

bool batteryOK = false;
bool tempOK    = false;
bool mpuOK     = false;
bool heartOK   = false;


// ============================================================
// BATTERY
// ============================================================

float batteryVoltage = 0.0;
float batteryPercent = 0.0;
float batteryRate    = 0.0;

bool batteryReadingValid = false;

unsigned long lastBatteryRead = 0;

const unsigned long BATTERY_READ_INTERVAL =
  5000;


// ============================================================
// HEART MODES
// ============================================================

enum HeartMode
{
  HEART_IDLE,
  HEART_WARMUP,
  HEART_MEASURE
};

HeartMode heartMode =
  HEART_IDLE;


// ============================================================
// HEART TIMING
// ============================================================

const unsigned long HEART_WARMUP_MS =
  5000;

const unsigned long HEART_MEASURE_MS =
  15000;

const unsigned long HEART_READ_MS =
  250;


// ============================================================
// HEART VALUES
// ============================================================

float rawHeartRate = 0.0;
float rawSpO2      = 0.0;

float heartRate = 0.0;
float spo2      = 0.0;

float hrTotal   = 0.0;
float spo2Total = 0.0;

unsigned int validSamples = 0;

volatile unsigned long beatCount = 0;

unsigned long heartStartTime   = 0;
unsigned long measureStartTime = 0;

unsigned long lastHeartRead  = 0;
unsigned long lastHeartPrint = 0;

bool heartMeasurementAvailable =
  false;


// ============================================================
// TEMPERATURE
// ============================================================

float temperatureC = 0.0;


// ============================================================
// MPU6050
// ============================================================

float accelX = 0.0;
float accelY = 0.0;
float accelZ = 0.0;

float gyroX = 0.0;
float gyroY = 0.0;
float gyroZ = 0.0;

float referenceX = 0.0;
float referenceY = 0.0;

const float MOVEMENT_THRESHOLD =
  2.5;

const unsigned long MOVEMENT_COOLDOWN =
  1200;

unsigned long lastMovementEvent =
  0;


// ============================================================
// TOUCH
// ============================================================

bool previousTouch =
  false;


// ============================================================
// FSR
// ============================================================

int fsrRaw = 0;

float fsrFiltered   = 0.0;
float fsrBaseline   = 0.0;
float fsrDifference = 0.0;

bool fsrPressed =
  false;

const float FSR_PRESS_THRESHOLD =
  150;

const float FSR_RELEASE_THRESHOLD =
  70;


// ============================================================
// VIBRATION
// ============================================================

bool vibrationActive =
  false;

unsigned long vibrationStart =
  0;

unsigned long vibrationDuration =
  0;


// ============================================================
// NORMAL TIMERS
// ============================================================

unsigned long lastTouchRead   = 0;
unsigned long lastFSRRead     = 0;
unsigned long lastMPURead     = 0;
unsigned long lastTempRead    = 0;
unsigned long lastSerialPrint = 0;


// ============================================================
// HEART BEAT CALLBACK
// ============================================================

void onBeatDetected()
{
  beatCount++;
}


// ============================================================
// I2C SCAN
// ============================================================

void scanI2C()
{
  Serial.println();

  Serial.println(
    "========== I2C SCAN =========="
  );

  int devices = 0;

  for (
    uint8_t address = 1;
    address < 127;
    address++
  )
  {
    Wire.beginTransmission(
      address
    );

    if (
      Wire.endTransmission() == 0
    )
    {
      Serial.print(
        "Found: 0x"
      );

      if (
        address < 16
      )
      {
        Serial.print("0");
      }

      Serial.println(
        address,
        HEX
      );

      devices++;
    }
  }

  Serial.print(
    "Devices found: "
  );

  Serial.println(
    devices
  );

  Serial.println(
    "=============================="
  );
}


// ============================================================
// I2C DEVICE CHECK
// ============================================================

bool i2cDevicePresent(
  uint8_t address
)
{
  Wire.beginTransmission(
    address
  );

  return
    Wire.endTransmission() == 0;
}


// ============================================================
// LITTLEFS AUDIO FILE CHECK
// ============================================================

void checkAudioFile(
  const char *filename
)
{
  Serial.print(
    filename
  );

  Serial.print(
    ": "
  );

  if (
    LittleFS.exists(filename)
  )
  {
    File file =
      LittleFS.open(
        filename,
        "r"
      );

    if (file)
    {
      Serial.print(
        "FOUND - "
      );

      Serial.print(
        file.size()
      );

      Serial.println(
        " bytes"
      );

      file.close();
    }

    else
    {
      Serial.println(
        "OPEN FAILED"
      );
    }
  }

  else
  {
    Serial.println(
      "NOT FOUND"
    );
  }
}


// ============================================================
// CHECK ALL AUDIO FILES
// ============================================================

void checkAudioFiles()
{
  if (!littleFSOK)
  {
    return;
  }

  Serial.println();

  Serial.println(
    "----- AUDIO FILES -----"
  );

  checkAudioFile(
    AUDIO_UP
  );

  checkAudioFile(
    AUDIO_DOWN
  );

  checkAudioFile(
    AUDIO_LEFT
  );

  checkAudioFile(
    AUDIO_RIGHT
  );

  Serial.println(
    "-----------------------"
  );
}


// ============================================================
// RESTORE I2S AFTER WAV
//
// playWAV automatically reconfigures I2S based on WAV header.
// Our beep generator uses 16kHz / 16-bit / stereo.
// ============================================================

void restoreBeepI2S()
{
  if (!speakerOK)
  {
    return;
  }

  I2S.configureTX(
    16000,
    I2S_DATA_BIT_WIDTH_16BIT,
    I2S_SLOT_MODE_STEREO
  );
}


// ============================================================
// PLAY WAV FROM LITTLEFS
// ============================================================

bool playAudioFile(
  const char *filename
)
{
  // Never play audio while MAX30100 measurement is active.
  if (
    heartMode != HEART_IDLE
  )
  {
    return false;
  }

  if (!speakerOK)
  {
    Serial.println(
      "Speaker unavailable."
    );

    return false;
  }

  if (!littleFSOK)
  {
    Serial.println(
      "LittleFS unavailable."
    );

    return false;
  }

  if (
    !LittleFS.exists(filename)
  )
  {
    Serial.print(
      "Audio file missing: "
    );

    Serial.println(
      filename
    );

    return false;
  }


  File file =
    LittleFS.open(
      filename,
      "r"
    );

  if (!file)
  {
    Serial.print(
      "Cannot open: "
    );

    Serial.println(
      filename
    );

    return false;
  }


  size_t fileSize =
    file.size();


  if (
    fileSize < 44
  )
  {
    Serial.println(
      "Invalid WAV file."
    );

    file.close();

    return false;
  }


  if (
    fileSize >
    MAX_AUDIO_FILE_SIZE
  )
  {
    Serial.println(
      "Audio file too large."
    );

    file.close();

    return false;
  }


  uint8_t *audioData =
    (uint8_t *)malloc(
      fileSize
    );


  if (
    audioData == nullptr
  )
  {
    Serial.println(
      "Not enough RAM for audio."
    );

    file.close();

    return false;
  }


  size_t bytesRead =
    file.read(
      audioData,
      fileSize
    );


  file.close();


  if (
    bytesRead != fileSize
  )
  {
    Serial.println(
      "Audio read incomplete."
    );

    free(
      audioData
    );

    return false;
  }


  // Basic WAV validation
  if (
    memcmp(
      audioData,
      "RIFF",
      4
    ) != 0
    ||
    memcmp(
      audioData + 8,
      "WAVE",
      4
    ) != 0
  )
  {
    Serial.println(
      "File is not a valid WAV."
    );

    free(
      audioData
    );

    return false;
  }


  Serial.print(
    "Playing: "
  );

  Serial.println(
    filename
  );


  // ESP32 library reads WAV header automatically.
  I2S.playWAV(
    audioData,
    fileSize
  );


  free(
    audioData
  );


  // Restore our normal beep format.
  restoreBeepI2S();


  Serial.println(
    "Audio finished."
  );

  return true;
}


// ============================================================
// TEST ALL FOUR AUDIO FILES
// ============================================================

void testAllAudio()
{
  if (
    heartMode != HEART_IDLE
  )
  {
    return;
  }

  Serial.println();

  Serial.println(
    "Testing movement audio..."
  );


  playAudioFile(
    AUDIO_UP
  );

  delay(
    200
  );


  playAudioFile(
    AUDIO_DOWN
  );

  delay(
    200
  );


  playAudioFile(
    AUDIO_LEFT
  );

  delay(
    200
  );


  playAudioFile(
    AUDIO_RIGHT
  );


  Serial.println(
    "Audio test complete."
  );
}


// ============================================================
// NEOPIXEL
// ============================================================

void setRingColor(
  uint32_t color
)
{
  if (
    color ==
    currentRingColor
  )
  {
    return;
  }

  currentRingColor =
    color;

  for (
    int i = 0;
    i < LED_COUNT;
    i++
  )
  {
    pixels.setPixelColor(
      i,
      color
    );
  }

  pixels.show();
}


// ============================================================
// TEMPORARY LED
// ============================================================

void temporaryLED(
  uint32_t color,
  unsigned long durationMs
)
{
  temporaryLEDColor =
    color;

  ledEventUntil =
    millis() +
    durationMs;
}


// ============================================================
// UPDATE LED
// ============================================================

void updateLEDState()
{
  if (
    heartMode ==
    HEART_WARMUP
  )
  {
    // BLUE
    setRingColor(
      pixels.Color(
        0,
        0,
        100
      )
    );

    return;
  }


  if (
    heartMode ==
    HEART_MEASURE
  )
  {
    // PURPLE
    setRingColor(
      pixels.Color(
        80,
        0,
        80
      )
    );

    return;
  }


  if (
    millis() <
    ledEventUntil
  )
  {
    setRingColor(
      temporaryLEDColor
    );

    return;
  }


  if (
    batteryReadingValid &&
    batteryPercent <= 20.0
  )
  {
    // RED
    setRingColor(
      pixels.Color(
        100,
        0,
        0
      )
    );

    return;
  }


  // GREEN = READY
  setRingColor(
    pixels.Color(
      0,
      60,
      0
    )
  );
}


// ============================================================
// LED TEST
// ============================================================

void testNeoPixel()
{
  if (
    heartMode != HEART_IDLE
  )
  {
    return;
  }


  Serial.println(
    "NeoPixel test..."
  );


  setRingColor(
    pixels.Color(
      100,
      0,
      0
    )
  );

  delay(300);


  setRingColor(
    pixels.Color(
      0,
      100,
      0
    )
  );

  delay(300);


  setRingColor(
    pixels.Color(
      0,
      0,
      100
    )
  );

  delay(300);


  setRingColor(
    pixels.Color(
      80,
      0,
      80
    )
  );

  delay(300);


  currentRingColor =
    0xFFFFFFFF;


  Serial.println(
    "NeoPixel test finished."
  );
}


// ============================================================
// BATTERY
// ============================================================

void updateBattery()
{
  if (!batteryOK)
  {
    return;
  }


  float voltage =
    maxlipo.cellVoltage();


  if (
    isnan(voltage)
  )
  {
    batteryReadingValid =
      false;

    return;
  }


  batteryVoltage =
    voltage;


  batteryPercent =
    maxlipo.cellPercent();


  batteryRate =
    maxlipo.chargeRate();


  batteryReadingValid =
    true;
}


// ============================================================
// PRINT BATTERY
// ============================================================

void printBatteryStatus()
{
  Serial.println();

  Serial.println(
    "--- BATTERY ---"
  );


  if (!batteryOK)
  {
    Serial.println(
      "MAX17048 not connected."
    );

    return;
  }


  if (!batteryReadingValid)
  {
    Serial.println(
      "Battery reading unavailable."
    );

    return;
  }


  Serial.print(
    "Voltage: "
  );

  Serial.print(
    batteryVoltage,
    3
  );

  Serial.println(
    " V"
  );


  Serial.print(
    "Battery: "
  );

  Serial.print(
    batteryPercent,
    1
  );

  Serial.println(
    " %"
  );


  Serial.print(
    "Charge rate: "
  );

  Serial.print(
    batteryRate,
    1
  );

  Serial.println(
    " %/hour"
  );


  Serial.print(
    "Status: "
  );


  if (
    batteryRate >
    0.5
  )
  {
    Serial.println(
      "Charging"
    );
  }

  else if (
    batteryRate <
    -0.5
  )
  {
    Serial.println(
      "Discharging"
    );
  }

  else
  {
    Serial.println(
      "Stable"
    );
  }


  if (
    batteryPercent <=
    20
  )
  {
    Serial.println(
      "WARNING: LOW BATTERY"
    );
  }
}


// ============================================================
// VIBRATION
// ============================================================

void stopVibration()
{
  digitalWrite(
    VIBRATION_PIN,
    LOW
  );

  vibrationActive =
    false;
}


void startVibration(
  unsigned long durationMs
)
{
  if (
    heartMode != HEART_IDLE
  )
  {
    return;
  }


  if (
    vibrationActive
  )
  {
    return;
  }


  digitalWrite(
    VIBRATION_PIN,
    HIGH
  );


  vibrationActive =
    true;


  vibrationStart =
    millis();


  vibrationDuration =
    durationMs;
}


void updateVibration()
{
  if (
    !vibrationActive
  )
  {
    return;
  }


  if (
    millis() -
    vibrationStart >=
    vibrationDuration
  )
  {
    stopVibration();
  }
}


// ============================================================
// GENERATED BEEP
// ============================================================

void speakerBeep(
  int frequency,
  int durationMs
)
{
  if (!speakerOK)
  {
    return;
  }


  if (
    heartMode != HEART_IDLE
  )
  {
    return;
  }


  // Make sure I2S is stereo after any WAV playback.
  restoreBeepI2S();


  const int sampleRate =
    16000;

  const int amplitude =
    2500;


  int totalSamples =
    sampleRate *
    durationMs /
    1000;


  float phase =
    0.0;


  for (
    int i = 0;
    i < totalSamples;
    i++
  )
  {
    int16_t sample =
      (int16_t)(
        sin(phase) *
        amplitude
      );


    int16_t frame[2];

    frame[0] =
      sample;

    frame[1] =
      sample;


    I2S.write(
      reinterpret_cast<const uint8_t *>(
        frame
      ),
      sizeof(frame)
    );


    phase +=
      2.0 *
      PI *
      frequency /
      sampleRate;


    if (
      phase >=
      2.0 * PI
    )
    {
      phase -=
        2.0 * PI;
    }


    if (
      heartOK &&
      i % 16 == 0
    )
    {
      pox.update();
    }
  }
}


// ============================================================
// SPEAKER TEST
// ============================================================

void testSpeaker()
{
  Serial.println(
    "Speaker beep test..."
  );


  speakerBeep(
    600,
    200
  );


  delay(
    150
  );


  speakerBeep(
    900,
    200
  );


  Serial.println(
    "Speaker test complete."
  );
}


// ============================================================
// MAX30100 INITIALIZATION
// ============================================================

bool initializeMAX30100()
{
  Serial.println();

  Serial.println(
    "Reinitializing MAX30100..."
  );


  Wire.setPins(
    SDA_PIN,
    SCL_PIN
  );


  bool result =
    pox.begin();


  if (!result)
  {
    Serial.println(
      "MAX30100 FAILED"
    );

    return false;
  }


  // IMPORTANT:
  // Keep default LED current.
  // This is the configuration that worked.


  pox.setOnBeatDetectedCallback(
    onBeatDetected
  );


  Serial.println(
    "MAX30100 SUCCESS"
  );


  return true;
}


// ============================================================
// START HEART MEASUREMENT
// ============================================================

void startHeartMeasurement()
{
  if (
    heartMode != HEART_IDLE
  )
  {
    return;
  }


  Serial.println();

  Serial.println(
    "================================"
  );

  Serial.println(
    "START HEART MEASUREMENT"
  );

  Serial.println(
    "================================"
  );


  stopVibration();


  heartOK =
    initializeMAX30100();


  if (!heartOK)
  {
    return;
  }


  rawHeartRate = 0.0;
  rawSpO2      = 0.0;

  heartRate = 0.0;
  spo2      = 0.0;

  hrTotal   = 0.0;
  spo2Total = 0.0;

  validSamples = 0;
  beatCount    = 0;

  heartMeasurementAvailable =
    false;


  heartStartTime =
    millis();

  lastHeartRead =
    millis();

  lastHeartPrint =
    millis();


  heartMode =
    HEART_WARMUP;


  Serial.println();

  Serial.println(
    "Place finger on sensor."
  );

  Serial.println(
    "Keep SmartStone still."
  );

  Serial.println();

  Serial.println(
    "Stabilizing 5 seconds..."
  );
}


// ============================================================
// CANCEL HEART
// ============================================================

void cancelHeartMeasurement()
{
  if (
    heartMode ==
    HEART_IDLE
  )
  {
    return;
  }


  heartMode =
    HEART_IDLE;


  Serial.println(
    "Heart measurement cancelled."
  );
}


// ============================================================
// VALID HEART SAMPLE
// ============================================================

bool heartSampleValid(
  float hr,
  float oxygen
)
{
  if (
    hr < 40 ||
    hr > 200
  )
  {
    return false;
  }


  if (
    oxygen < 70 ||
    oxygen > 100
  )
  {
    return false;
  }


  if (
    validSamples >= 5
  )
  {
    float averageHR =
      hrTotal /
      validSamples;


    float averageSpO2 =
      spo2Total /
      validSamples;


    if (
      fabs(
        hr -
        averageHR
      ) > 30
    )
    {
      return false;
    }


    if (
      fabs(
        oxygen -
        averageSpO2
      ) > 7
    )
    {
      return false;
    }
  }


  return true;
}


// ============================================================
// FINISH HEART
// ============================================================

void finishHeartMeasurement()
{
  bool success =
    validSamples >= 5 &&
    beatCount >= 3;


  heartMode =
    HEART_IDLE;


  Serial.println();

  Serial.println(
    "================================"
  );

  Serial.println(
    "HEART MEASUREMENT FINISHED"
  );

  Serial.println(
    "================================"
  );


  if (success)
  {
    heartRate =
      hrTotal /
      validSamples;


    spo2 =
      spo2Total /
      validSamples;


    heartMeasurementAvailable =
      true;


    Serial.println(
      "SUCCESS"
    );


    Serial.print(
      "Heart Rate: "
    );

    Serial.print(
      heartRate,
      1
    );

    Serial.println(
      " BPM"
    );


    Serial.print(
      "SpO2: "
    );

    Serial.print(
      spo2,
      1
    );

    Serial.println(
      " %"
    );


    temporaryLED(
      pixels.Color(
        0,
        100,
        0
      ),
      2000
    );


    startVibration(
      350
    );


    speakerBeep(
      900,
      100
    );
  }

  else
  {
    heartMeasurementAvailable =
      false;


    Serial.println(
      "FAILED"
    );


    Serial.println(
      "Try again and keep finger still."
    );


    temporaryLED(
      pixels.Color(
        100,
        30,
        0
      ),
      2000
    );
  }


  Serial.print(
    "Beats: "
  );

  Serial.println(
    beatCount
  );


  Serial.print(
    "Valid samples: "
  );

  Serial.println(
    validSamples
  );
}


// ============================================================
// SERVICE MAX30100
// ============================================================

void serviceMAX30100()
{
  if (!heartOK)
  {
    return;
  }


  // Critical.
  pox.update();


  unsigned long now =
    millis();


  // ----------------------------------------------------------
  // WARM-UP
  // ----------------------------------------------------------

  if (
    heartMode ==
    HEART_WARMUP
  )
  {
    if (
      now -
      lastHeartPrint >=
      1000
    )
    {
      lastHeartPrint =
        now;


      Serial.print(
        "Stabilizing: "
      );

      Serial.print(
        (now - heartStartTime) /
        1000
      );

      Serial.println(
        " / 5 sec"
      );
    }


    if (
      now -
      heartStartTime >=
      HEART_WARMUP_MS
    )
    {
      beatCount =
        0;


      measureStartTime =
        now;


      lastHeartRead =
        now;


      lastHeartPrint =
        now;


      heartMode =
        HEART_MEASURE;


      Serial.println();

      Serial.println(
        "Collecting pulse data..."
      );
    }


    return;
  }


  // ----------------------------------------------------------
  // MEASURE
  // ----------------------------------------------------------

  if (
    heartMode ==
    HEART_MEASURE
  )
  {
    if (
      now -
      lastHeartRead >=
      HEART_READ_MS
    )
    {
      lastHeartRead =
        now;


      rawHeartRate =
        pox.getHeartRate();


      rawSpO2 =
        pox.getSpO2();


      if (
        heartSampleValid(
          rawHeartRate,
          rawSpO2
        )
      )
      {
        hrTotal +=
          rawHeartRate;


        spo2Total +=
          rawSpO2;


        validSamples++;
      }
    }


    if (
      now -
      lastHeartPrint >=
      1000
    )
    {
      lastHeartPrint =
        now;


      Serial.print(
        "Time: "
      );

      Serial.print(
        (now - measureStartTime) /
        1000
      );

      Serial.print(
        "/15 sec"
      );


      Serial.print(
        " | HR: "
      );

      Serial.print(
        rawHeartRate,
        1
      );


      Serial.print(
        " | SpO2: "
      );

      Serial.print(
        rawSpO2,
        1
      );


      Serial.print(
        " | Beats: "
      );

      Serial.print(
        beatCount
      );


      Serial.print(
        " | Valid: "
      );

      Serial.println(
        validSamples
      );
    }


    if (
      now -
      measureStartTime >=
      HEART_MEASURE_MS
    )
    {
      finishHeartMeasurement();
    }


    return;
  }
}


// ============================================================
// TOUCH
// ============================================================

void updateTouch()
{
  bool touched =
    digitalRead(
      TOUCH_PIN
    ) == HIGH;


  if (
    touched &&
    !previousTouch
  )
  {
    Serial.println(
      ">>> TOUCH DETECTED"
    );


    temporaryLED(
      pixels.Color(
        100,
        80,
        0
      ),
      500
    );


    startVibration(
      250
    );


    speakerBeep(
      600,
      50
    );
  }


  previousTouch =
    touched;
}


// ============================================================
// FSR
// ============================================================

void updateFSR()
{
  fsrRaw =
    analogRead(
      FSR_PIN
    );


  fsrFiltered =
    0.85 *
    fsrFiltered +
    0.15 *
    fsrRaw;


  fsrDifference =
    fsrFiltered -
    fsrBaseline;


  if (
    fsrDifference < 0
  )
  {
    fsrDifference =
      0;
  }


  if (
    !fsrPressed &&
    fsrDifference >=
    FSR_PRESS_THRESHOLD
  )
  {
    fsrPressed =
      true;


    Serial.println(
      ">>> FORCE PRESS"
    );


    temporaryLED(
      pixels.Color(
        80,
        0,
        100
      ),
      500
    );


    startVibration(
      250
    );


    speakerBeep(
      1100,
      50
    );
  }


  if (
    fsrPressed &&
    fsrDifference <=
    FSR_RELEASE_THRESHOLD
  )
  {
    fsrPressed =
      false;
  }
}


// ============================================================
// FSR CALIBRATION
// ============================================================

void calibrateFSR()
{
  Serial.println();

  Serial.println(
    "FSR calibration..."
  );

  Serial.println(
    "Do not press FSR."
  );


  long total =
    0;


  for (
    int i = 0;
    i < 50;
    i++
  )
  {
    total +=
      analogRead(
        FSR_PIN
      );

    delay(
      5
    );
  }


  fsrBaseline =
    total /
    50.0;


  fsrFiltered =
    fsrBaseline;


  Serial.print(
    "FSR baseline: "
  );

  Serial.println(
    fsrBaseline
  );
}


// ============================================================
// MPU CALIBRATION
// ============================================================

void calibrateMPU()
{
  if (!mpuOK)
  {
    return;
  }


  Serial.println();

  Serial.println(
    "MPU calibration..."
  );

  Serial.println(
    "Keep SmartStone still."
  );


  float totalX =
    0;

  float totalY =
    0;


  for (
    int i = 0;
    i < 30;
    i++
  )
  {
    sensors_event_t accel;
    sensors_event_t gyro;
    sensors_event_t temp;


    mpu.getEvent(
      &accel,
      &gyro,
      &temp
    );


    totalX +=
      accel.acceleration.x;


    totalY +=
      accel.acceleration.y;


    delay(
      5
    );
  }


  referenceX =
    totalX /
    30.0;


  referenceY =
    totalY /
    30.0;


  Serial.print(
    "MPU X reference: "
  );

  Serial.println(
    referenceX,
    2
  );


  Serial.print(
    "MPU Y reference: "
  );

  Serial.println(
    referenceY,
    2
  );
}


// ============================================================
// MPU + VOICE DIRECTIONS
// ============================================================

void updateMPU()
{
  if (!mpuOK)
  {
    return;
  }


  sensors_event_t accel;
  sensors_event_t gyro;
  sensors_event_t temp;


  mpu.getEvent(
    &accel,
    &gyro,
    &temp
  );


  accelX =
    accel.acceleration.x;

  accelY =
    accel.acceleration.y;

  accelZ =
    accel.acceleration.z;


  gyroX =
    gyro.gyro.x;

  gyroY =
    gyro.gyro.y;

  gyroZ =
    gyro.gyro.z;


  if (
    millis() -
    lastMovementEvent <
    MOVEMENT_COOLDOWN
  )
  {
    return;
  }


  float dx =
    accelX -
    referenceX;


  float dy =
    accelY -
    referenceY;


  bool moved =
    false;


  // ==========================================================
  // RIGHT
  // ==========================================================

  if (
    dx >
    MOVEMENT_THRESHOLD
  )
  {
    Serial.println(
      ">>> MOVE RIGHT"
    );


    temporaryLED(
      pixels.Color(
        0,
        80,
        100
      ),
      700
    );


    startVibration(
      220
    );


    playAudioFile(
      AUDIO_RIGHT
    );


    moved =
      true;
  }


  // ==========================================================
  // LEFT
  // ==========================================================

  else if (
    dx <
    -MOVEMENT_THRESHOLD
  )
  {
    Serial.println(
      ">>> MOVE LEFT"
    );


    temporaryLED(
      pixels.Color(
        0,
        80,
        100
      ),
      700
    );


    startVibration(
      220
    );


    playAudioFile(
      AUDIO_LEFT
    );


    moved =
      true;
  }


  // ==========================================================
  // UP
  // ==========================================================

  else if (
    dy >
    MOVEMENT_THRESHOLD
  )
  {
    Serial.println(
      ">>> MOVE UP"
    );


    temporaryLED(
      pixels.Color(
        0,
        80,
        100
      ),
      700
    );


    startVibration(
      220
    );


    playAudioFile(
      AUDIO_UP
    );


    moved =
      true;
  }


  // ==========================================================
  // DOWN
  // ==========================================================

  else if (
    dy <
    -MOVEMENT_THRESHOLD
  )
  {
    Serial.println(
      ">>> MOVE DOWN"
    );


    temporaryLED(
      pixels.Color(
        0,
        80,
        100
      ),
      700
    );


    startVibration(
      220
    );


    playAudioFile(
      AUDIO_DOWN
    );


    moved =
      true;
  }


  if (moved)
  {
    lastMovementEvent =
      millis();


    // New resting reference after movement.
    referenceX =
      accelX;

    referenceY =
      accelY;
  }
}


// ============================================================
// TEMPERATURE
// ============================================================

void updateTemperature()
{
  if (!tempOK)
  {
    return;
  }


  sensors_event_t temperature;


  tmp117.getEvent(
    &temperature
  );


  temperatureC =
    temperature.temperature;
}


// ============================================================
// FULL STATUS
// ============================================================

void printSystemStatus()
{
  Serial.println();

  Serial.println(
    "========== SMARTSTONE =========="
  );


  Serial.print(
    "Touch: "
  );

  Serial.println(
    digitalRead(
      TOUCH_PIN
    )
    ? "TOUCHED"
    : "Not touched"
  );


  Serial.print(
    "FSR raw: "
  );

  Serial.println(
    fsrRaw
  );


  Serial.print(
    "FSR difference: "
  );

  Serial.println(
    fsrDifference,
    0
  );


  Serial.print(
    "Temperature: "
  );

  if (tempOK)
  {
    Serial.print(
      temperatureC,
      2
    );

    Serial.println(
      " C"
    );
  }

  else
  {
    Serial.println(
      "Unavailable"
    );
  }


  Serial.print(
    "Accel X: "
  );

  Serial.print(
    accelX,
    2
  );

  Serial.print(
    " Y: "
  );

  Serial.print(
    accelY,
    2
  );

  Serial.print(
    " Z: "
  );

  Serial.println(
    accelZ,
    2
  );


  Serial.print(
    "Gyro X: "
  );

  Serial.print(
    gyroX,
    2
  );

  Serial.print(
    " Y: "
  );

  Serial.print(
    gyroY,
    2
  );

  Serial.print(
    " Z: "
  );

  Serial.println(
    gyroZ,
    2
  );


  printBatteryStatus();


  Serial.println();

  Serial.println(
    "--- HEART ---"
  );


  Serial.print(
    "MAX30100: "
  );

  Serial.println(
    heartOK
    ? "CONNECTED"
    : "FAILED"
  );


  if (
    heartMeasurementAvailable
  )
  {
    Serial.print(
      "Heart Rate: "
    );

    Serial.print(
      heartRate,
      1
    );

    Serial.println(
      " BPM"
    );


    Serial.print(
      "SpO2: "
    );

    Serial.print(
      spo2,
      1
    );

    Serial.println(
      " %"
    );
  }

  else
  {
    Serial.println(
      "No completed measurement."
    );
  }


  Serial.println();

  Serial.print(
    "LittleFS: "
  );

  Serial.println(
    littleFSOK
    ? "READY"
    : "FAILED"
  );


  Serial.print(
    "Speaker: "
  );

  Serial.println(
    speakerOK
    ? "READY"
    : "FAILED"
  );


  Serial.println();

  Serial.println(
    "Commands:"
  );

  Serial.println(
    "H Heart measurement"
  );

  Serial.println(
    "C Cancel heart measurement"
  );

  Serial.println(
    "B Battery"
  );

  Serial.println(
    "L LED test"
  );

  Serial.println(
    "S Speaker test"
  );

  Serial.println(
    "V Vibration test"
  );

  Serial.println(
    "A Voice test"
  );

  Serial.println(
    "T Full status"
  );

  Serial.println(
    "================================"
  );
}


// ============================================================
// SERIAL COMMANDS
// ============================================================

void handleSerialCommands()
{
  while (
    Serial.available()
  )
  {
    char command =
      Serial.read();

    if (
      command == 'W' ||
      command == 'w'
    )
    {
      printTelemetryStatus();
      continue;
    }


    // Cancel is allowed during heart measurement.
    if (
      command == 'C' ||
      command == 'c'
    )
    {
      cancelHeartMeasurement();

      continue;
    }


    // Ignore all other commands while heart measurement runs.
    if (
      heartMode !=
      HEART_IDLE
    )
    {
      continue;
    }


    if (
      command == 'H' ||
      command == 'h'
    )
    {
      startHeartMeasurement();
    }


    else if (
      command == 'B' ||
      command == 'b'
    )
    {
      updateBattery();

      printBatteryStatus();
    }


    else if (
      command == 'L' ||
      command == 'l'
    )
    {
      testNeoPixel();
    }


    else if (
      command == 'S' ||
      command == 's'
    )
    {
      testSpeaker();
    }


    else if (
      command == 'V' ||
      command == 'v'
    )
    {
      Serial.println(
        "Vibration test..."
      );

      startVibration(
        600
      );
    }


    else if (
      command == 'A' ||
      command == 'a'
    )
    {
      testAllAudio();
    }


    else if (
      command == 'T' ||
      command == 't'
    )
    {
      printSystemStatus();
    }
  }
}


// ============================================================
// DASHBOARD TELEMETRY (Wi-Fi + HTTP)
//
// loop() (core 1) copies the current values into a small snapshot.
// A separate FreeRTOS task on core 0 turns the snapshot into JSON
// and POSTs it, so slow Wi-Fi never delays the sensor loop or the
// MAX30100 service.
//
// Honesty rules for the dashboard:
//  - heartRate / spo2 are sent only when heartMeasurementAvailable
//    is true, otherwise -1 ("Waiting for valid measurement").
//  - During the protected heart measurement the other sensors are
//    not read, so they are reported as "paused", not as old values.
//  - led reports the colour this sketch actually shows.
// ============================================================

// (struct TelemetrySnapshot is defined near the top of the file so the
// Arduino IDE's automatic function prototypes can see it.)


TelemetrySnapshot telemetrySnap;
portMUX_TYPE telemetryMux = portMUX_INITIALIZER_UNLOCKED;
unsigned long lastSnapshotUpdate = 0;

// ---- session derived from the heart measurement ----
// Pressing H starts a "wellness measurement" session. It is sent as
// WELLNESS_MEASUREMENT while measuring, COMPLETE for a few seconds
// after a successful result, and IDLE after cancel / failure
// (the dashboard then stores it as incomplete).
HeartMode previousHeartModeForSession = HEART_IDLE;
char telemetrySessionId[40] = "";
char telemetrySessionStart[24] = "";
unsigned long sessionCompleteUntil = 0;
unsigned long heartResultAt = 0;          // millis() of the last successful result

// A finished heart result is shown on the dashboard for this long,
// then it shows "Waiting for valid measurement" (the last value stays
// in the dashboard history with its time).
const unsigned long HEART_RESULT_SHOW_MS = 60000;
uint32_t bootId = 0;
unsigned int sessionCounter = 0;

bool clockIsSet()
{
  return time(nullptr) > 1700000000;
}

void isoTimeNow(char *buf, size_t len)
{
  time_t t = time(nullptr);
  struct tm tmUtc;
  gmtime_r(&t, &tmUtc);
  strftime(buf, len, "%Y-%m-%dT%H:%M:%SZ", &tmUtc);
}

void updateTelemetrySession()
{
  HeartMode m = heartMode;

  // New heart measurement started.
  if (previousHeartModeForSession == HEART_IDLE && m != HEART_IDLE)
  {
    sessionCounter++;
    snprintf(
      telemetrySessionId, sizeof(telemetrySessionId),
      "hr-%08lx-%u", (unsigned long)bootId, sessionCounter
    );
    if (clockIsSet())
    {
      isoTimeNow(telemetrySessionStart, sizeof(telemetrySessionStart));
    }
    else
    {
      telemetrySessionStart[0] = '\0';
    }
    sessionCompleteUntil = 0;
  }

  // Heart measurement ended: success -> COMPLETE for 3 s, else IDLE.
  if (previousHeartModeForSession != HEART_IDLE && m == HEART_IDLE)
  {
    if (heartMeasurementAvailable)
    {
      sessionCompleteUntil = millis() + 3000;
      heartResultAt = millis();
    }
    else
    {
      telemetrySessionId[0] = '\0';
    }
  }

  if (sessionCompleteUntil != 0 && millis() > sessionCompleteUntil)
  {
    sessionCompleteUntil = 0;
    telemetrySessionId[0] = '\0';
  }

  previousHeartModeForSession = m;
}

void updateTelemetrySnapshot()
{
  updateTelemetrySession();

  unsigned long now = millis();
  if (now - lastSnapshotUpdate < 50)
  {
    return;
  }
  lastSnapshotUpdate = now;

  TelemetrySnapshot s;
  s.valid = true;
  s.heartActive = heartMode != HEART_IDLE;

  s.touch = previousTouch;
  s.fsrRaw = fsrRaw;
  s.fsrFiltered = fsrFiltered;
  s.fsrBaseline = fsrBaseline;
  s.fsrDifference = fsrDifference;

  s.temperatureC = temperatureC;
  s.ax = accelX; s.ay = accelY; s.az = accelZ;
  s.gx = gyroX;  s.gy = gyroY;  s.gz = gyroZ;

  s.mpuOK = mpuOK;
  s.tempOK = tempOK;
  s.heartOK = heartOK;
  s.batteryOK = batteryOK;

  s.heartAvailable = heartMeasurementAvailable &&
                     heartResultAt != 0 &&
                     millis() - heartResultAt < HEART_RESULT_SHOW_MS;
  s.heartRate = heartRate;
  s.spo2 = spo2;

  s.batteryValid = batteryReadingValid;
  s.batteryVoltage = batteryVoltage;
  s.batteryPercent = batteryPercent;
  s.batteryRate = batteryRate;

  s.ledColor = currentRingColor;

  s.completedExercises = 0;
  if (heartMode != HEART_IDLE)
  {
    strlcpy(s.sessionState, "WELLNESS_MEASUREMENT", sizeof(s.sessionState));
  }
  else if (sessionCompleteUntil != 0)
  {
    strlcpy(s.sessionState, "COMPLETE", sizeof(s.sessionState));
    s.completedExercises = 1;
  }
  else
  {
    strlcpy(s.sessionState, "IDLE", sizeof(s.sessionState));
  }
  strlcpy(s.sessionId, telemetrySessionId, sizeof(s.sessionId));
  strlcpy(s.sessionStartedAt, telemetrySessionStart, sizeof(s.sessionStartedAt));

  portENTER_CRITICAL(&telemetryMux);
  telemetrySnap = s;
  portEXIT_CRITICAL(&telemetryMux);
}

// Name of the colour this sketch is showing (see updateLEDState(),
// updateTouch(), updateFSR(), updateMPU(), finishHeartMeasurement()).
const char *ledStateName(uint32_t c, const char **label)
{
  struct LedName { uint8_t r, g, b; const char *state; const char *text; };
  static const LedName names[] = {
    {   0,  60,   0, "READY",         "Ready (green)" },
    {   0, 100,   0, "OK",            "Ready / measurement OK (green)" },
    {   0,   0, 100, "HEART_WARMUP",  "Heart measurement: stabilising (blue)" },
    {  80,   0,  80, "HEART_MEASURE", "Heart measurement: measuring (purple)" },
    { 100,   0,   0, "LOW_BATTERY",   "Low battery (red)" },
    { 100,  80,   0, "TOUCH",         "Touch detected (yellow)" },
    {  80,   0, 100, "FORCE",         "Force press detected (violet)" },
    {   0,  80, 100, "MOVEMENT",      "Movement detected (cyan)" },
    { 100,  30,   0, "HEART_FAIL",    "Heart measurement failed (orange)" },
  };
  for (const LedName &n : names)
  {
    if (c == pixels.Color(n.r, n.g, n.b))
    {
      *label = n.text;
      return n.state;
    }
  }
  if (c == 0)
  {
    *label = "Off";
    return "OFF";
  }
  *label = "Other colour (e.g. LED test)";
  return "CUSTOM";
}

const char *fsrLevelName(float diff)
{
  if (diff >= FSR_LEVEL_STRONG) return "STRONG";
  if (diff >= FSR_LEVEL_MEDIUM) return "MEDIUM";
  if (diff >= FSR_LEVEL_LIGHT)  return "LIGHT";
  return "NONE";
}

String buildTelemetryJson(const TelemetrySnapshot &s)
{
  JsonDocument doc;

  doc["deviceId"] = DEVICE_ID;
  doc["firmware"] = FIRMWARE_VER;
  doc["uptimeMs"] = millis();
  doc["wifiRssi"] = WiFi.RSSI();
  if (clockIsSet())
  {
    char ts[24];
    isoTimeNow(ts, sizeof(ts));
    doc["timestamp"] = ts;
  }

  JsonObject sensors = doc["sensors"].to<JsonObject>();
  // The MAX30100 is only read during a heart measurement; its result
  // is reported as heartRate / spo2 below.
  sensors["max30100"] = s.heartOK;

  if (s.heartActive)
  {
    // Protected heart mode: these sensors are not being read right now.
    sensors["touch"]   = "paused";
    sensors["fsr402"]  = "paused";
    sensors["mpu6050"] = "paused";
    sensors["tmp117"]  = "paused";
  }
  else
  {
    sensors["touch"]   = true;
    sensors["fsr402"]  = true;
    sensors["mpu6050"] = s.mpuOK;
    sensors["tmp117"]  = s.tempOK;

    doc["touch"] = s.touch;

    JsonObject fsr = doc["fsr"].to<JsonObject>();
    fsr["raw"]        = s.fsrRaw;
    fsr["filtered"]   = roundf(s.fsrFiltered);
    fsr["baseline"]   = roundf(s.fsrBaseline);
    fsr["difference"] = roundf(s.fsrDifference);
    fsr["level"]      = fsrLevelName(s.fsrDifference);

    if (s.tempOK)
    {
      doc["temperature"] = roundf(s.temperatureC * 100) / 100.0;
    }

    if (s.mpuOK)
    {
      JsonObject mo = doc["motion"].to<JsonObject>();   // m/s^2 and rad/s (Adafruit units)
      mo["accelX"] = roundf(s.ax * 100) / 100.0;
      mo["accelY"] = roundf(s.ay * 100) / 100.0;
      mo["accelZ"] = roundf(s.az * 100) / 100.0;
      mo["gyroX"]  = roundf(s.gx * 1000) / 1000.0;
      mo["gyroY"]  = roundf(s.gy * 1000) / 1000.0;
      mo["gyroZ"]  = roundf(s.gz * 1000) / 1000.0;
    }
  }

  // Heart rate / SpO2: only a finished, successful measurement.
  if (s.heartOK)
  {
    bool ok = s.heartAvailable && !s.heartActive;
    doc["wellnessValid"] = ok;
    doc["heartRate"] = ok ? roundf(s.heartRate) : -1;
    doc["spo2"]      = ok ? roundf(s.spo2) : -1;
  }

  if (s.batteryOK && s.batteryValid)
  {
    JsonObject bat = doc["battery"].to<JsonObject>();
    bat["voltage"]    = roundf(s.batteryVoltage * 100) / 100.0;
    bat["percent"]    = roundf(s.batteryPercent);
    bat["chargeRate"] = roundf(s.batteryRate * 10) / 10.0;   // %/hour, from MAX17048
  }

  const char *ledLabel = "";
  const char *ledState = ledStateName(s.ledColor, &ledLabel);
  JsonObject led = doc["led"].to<JsonObject>();
  led["state"] = ledState;
  led["label"] = ledLabel;
  JsonArray rgb = led["rgb"].to<JsonArray>();
  rgb.add((s.ledColor >> 16) & 0xFF);
  rgb.add((s.ledColor >> 8) & 0xFF);
  rgb.add(s.ledColor & 0xFF);

  JsonObject session = doc["session"].to<JsonObject>();
  session["state"] = s.sessionState;
  if (s.sessionId[0] != '\0')
  {
    session["id"] = s.sessionId;
    session["participantId"] = "anonymous";
    session["completedExercises"] = s.completedExercises;
    session["totalExercises"] = 1;
    if (s.sessionStartedAt[0] != '\0')
    {
      session["startedAt"] = s.sessionStartedAt;
    }
  }

  String body;
  serializeJson(doc, body);
  return body;
}

volatile bool telemetryLastOk = false;
volatile int  telemetryLastCode = 0;
volatile unsigned long telemetrySent = 0;
volatile unsigned long telemetryFailed = 0;

void telemetryTask(void *param)
{
  HTTPClient http;
  unsigned long lastWifiAttempt = 0;
  bool ntpStarted = false;

  for (;;)
  {
    vTaskDelay(pdMS_TO_TICKS(TELEMETRY_INTERVAL_MS));

    if (WiFi.status() != WL_CONNECTED)
    {
      telemetryLastOk = false;
      if (millis() - lastWifiAttempt > 10000)
      {
        lastWifiAttempt = millis();
        WiFi.disconnect();
        WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
      }
      continue;
    }

    if (!ntpStarted)
    {
      configTime(0, 0, "pool.ntp.org", "time.google.com");
      ntpStarted = true;
    }

    TelemetrySnapshot s;
    portENTER_CRITICAL(&telemetryMux);
    s = telemetrySnap;
    portEXIT_CRITICAL(&telemetryMux);

    if (!s.valid)
    {
      continue;
    }
    if (s.heartActive && !SEND_DURING_HEART_MEASUREMENT)
    {
      continue;
    }

    String body = buildTelemetryJson(s);

    http.setConnectTimeout(1500);
    http.setTimeout(1500);
    http.setReuse(true);
    if (!http.begin(SERVER_URL))
    {
      telemetryFailed++;
      continue;
    }
    http.addHeader("Content-Type", "application/json");
    if (strlen(API_KEY) > 0)
    {
      http.addHeader("X-API-Key", API_KEY);
    }

    int code = http.POST(body);
    telemetryLastCode = code;
    telemetryLastOk = (code == 200);
    if (code == 200)
    {
      telemetrySent++;
    }
    else
    {
      telemetryFailed++;
      http.end();   // drop the connection so the next try starts clean
      continue;
    }
    http.getString();   // read the reply so the connection can be reused
    http.end();         // keeps the connection open for reuse
  }
}

void startTelemetry()
{
  bootId = esp_random();
  telemetrySnap.valid = false;

  WiFi.mode(WIFI_STA);
  WiFi.setSleep(false);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);   // does not wait; the task reconnects

  // Core 0 (the Wi-Fi core). loop() keeps running on core 1.
  xTaskCreatePinnedToCore(
    telemetryTask, "telemetry", 12288, nullptr, 1, nullptr, 0
  );

  Serial.println();
  Serial.print("Dashboard: sending to ");
  Serial.println(SERVER_URL);
  Serial.println("W = Wi-Fi / dashboard status");
}

void printTelemetryStatus()
{
  Serial.println();
  Serial.println("------ DASHBOARD LINK ------");
  Serial.print("Wi-Fi: ");
  if (WiFi.status() == WL_CONNECTED)
  {
    Serial.print("connected, IP ");
    Serial.print(WiFi.localIP());
    Serial.print(", RSSI ");
    Serial.print(WiFi.RSSI());
    Serial.println(" dBm");
  }
  else
  {
    Serial.println("NOT connected (check WIFI_SSID / WIFI_PASSWORD, 2.4 GHz only)");
  }
  Serial.print("Server: ");
  Serial.println(SERVER_URL);
  Serial.print("Last HTTP result: ");
  Serial.print(telemetryLastCode);
  Serial.println(telemetryLastOk ? " (OK)" : "  (<0 = server not reachable, 401 = wrong API key)");
  Serial.print("Sent: ");
  Serial.print(telemetrySent);
  Serial.print(" | Failed: ");
  Serial.println(telemetryFailed);
  Serial.print("Clock (NTP): ");
  Serial.println(clockIsSet() ? "set" : "not set yet");
}



// ============================================================
// SETUP
// ============================================================

void setup()
{
  Serial.begin(
    115200
  );


  delay(
    2000
  );


  Serial.println();

  Serial.println(
    "================================"
  );

  Serial.println(
    "SMARTSTONE FINAL SYSTEM"
  );

  Serial.println(
    "================================"
  );


  // ==========================================================
  // GPIO
  // ==========================================================

  pinMode(
    TOUCH_PIN,
    INPUT
  );


  pinMode(
    FSR_PIN,
    INPUT
  );


  pinMode(
    VIBRATION_PIN,
    OUTPUT
  );


  digitalWrite(
    VIBRATION_PIN,
    LOW
  );


  // ==========================================================
  // ADC
  // ==========================================================

  analogReadResolution(
    12
  );


  analogSetPinAttenuation(
    FSR_PIN,
    ADC_11db
  );


  // ==========================================================
  // NEOPIXEL
  // ==========================================================

  pixels.begin();

  pixels.setBrightness(
    LED_BRIGHTNESS
  );

  pixels.clear();

  pixels.show();


  // ==========================================================
  // LITTLEFS
  // ==========================================================

  Serial.print(
    "LittleFS: "
  );


  littleFSOK =
    LittleFS.begin(
      true
    );


  Serial.println(
    littleFSOK
    ? "SUCCESS"
    : "FAILED"
  );


  if (littleFSOK)
  {
    checkAudioFiles();
  }


  // ==========================================================
  // I2C
  // ==========================================================

  Wire.setPins(
    SDA_PIN,
    SCL_PIN
  );


  Wire.begin();


  Wire.setClock(
    400000
  );


  scanI2C();


  // ==========================================================
  // MAX17048 BATTERY
  // ==========================================================

  Serial.print(
    "MAX17048: "
  );


  batteryOK =
    maxlipo.begin(
      &Wire
    );


  Serial.println(
    batteryOK
    ? "SUCCESS"
    : "FAILED"
  );


  if (batteryOK)
  {
    updateBattery();
  }


  // ==========================================================
  // MPU6050
  // ==========================================================

  Serial.print(
    "MPU6050: "
  );


  mpuOK =
    mpu.begin(
      MPU6050_ADDRESS,
      &Wire
    );


  Serial.println(
    mpuOK
    ? "SUCCESS"
    : "FAILED"
  );


  if (mpuOK)
  {
    mpu.setAccelerometerRange(
      MPU6050_RANGE_8_G
    );


    mpu.setGyroRange(
      MPU6050_RANGE_500_DEG
    );


    mpu.setFilterBandwidth(
      MPU6050_BAND_21_HZ
    );
  }


  // ==========================================================
  // TMP117
  // ==========================================================

  Serial.print(
    "TMP117: "
  );


  tempOK =
    tmp117.begin(
      TMP117_ADDRESS,
      &Wire
    );


  Serial.println(
    tempOK
    ? "SUCCESS"
    : "FAILED"
  );


  // ==========================================================
  // I2S SPEAKER
  // ==========================================================

  I2S.setPins(
    I2S_BCLK,
    I2S_LRC,
    I2S_DIN
  );


  speakerOK =
    I2S.begin(
      I2S_MODE_STD,
      16000,
      I2S_DATA_BIT_WIDTH_16BIT,
      I2S_SLOT_MODE_STEREO
    );


  Serial.print(
    "Speaker: "
  );


  Serial.println(
    speakerOK
    ? "SUCCESS"
    : "FAILED"
  );


  // ==========================================================
  // CALIBRATION
  // ==========================================================

  calibrateFSR();

  calibrateMPU();


  // ==========================================================
  // MAX30100 LAST
  // ==========================================================

  heartOK =
    initializeMAX30100();


  // ==========================================================
  // DEVICE CHECK
  // ==========================================================

  Serial.println();

  Serial.println(
    "----- I2C DEVICE CHECK -----"
  );


  Serial.print(
    "MAX17048 0x36: "
  );

  Serial.println(
    i2cDevicePresent(
      MAX17048_ADDRESS
    )
    ? "FOUND"
    : "NOT FOUND"
  );


  Serial.print(
    "TMP117   0x48: "
  );

  Serial.println(
    i2cDevicePresent(
      TMP117_ADDRESS
    )
    ? "FOUND"
    : "NOT FOUND"
  );


  Serial.print(
    "MAX30100 0x57: "
  );

  Serial.println(
    i2cDevicePresent(
      MAX30100_ADDRESS
    )
    ? "FOUND"
    : "NOT FOUND"
  );


  Serial.print(
    "MPU6050  0x68: "
  );

  Serial.println(
    i2cDevicePresent(
      MPU6050_ADDRESS
    )
    ? "FOUND"
    : "NOT FOUND"
  );


  // ==========================================================
  // READY LED
  // ==========================================================

  temporaryLED(
    pixels.Color(
      0,
      100,
      0
    ),
    1500
  );


  Serial.println();

  Serial.println(
    "================================"
  );

  Serial.println(
    "SMARTSTONE READY"
  );

  Serial.println(
    "================================"
  );


  Serial.println();

  Serial.println(
    "H = Heart measurement"
  );

  Serial.println(
    "A = Test all voice files"
  );

  Serial.println(
    "L = Test LEDs"
  );

  Serial.println(
    "S = Test speaker"
  );

  Serial.println(
    "V = Test vibration"
  );

  Serial.println(
    "B = Battery"
  );

  Serial.println(
    "T = Full status"
  );

  // ==========================================================
  // DASHBOARD (Wi-Fi + HTTP on core 0)
  // ==========================================================

  startTelemetry();
}


// ============================================================
// LOOP
// ============================================================

void loop()
{
  unsigned long now =
    millis();


  // ==========================================================
  // MAX30100 ALWAYS FIRST
  // ==========================================================

  serviceMAX30100();


  // ==========================================================
  // SERIAL COMMANDS
  // ==========================================================

  handleSerialCommands();


  // ==========================================================
  // LED STATE
  // ==========================================================

  updateLEDState();

  // Copy current values for the dashboard sender (cheap, non-blocking).
  // Runs before the protected-heart-mode return so the dashboard
  // still sees the session / LED state while measuring.
  updateTelemetrySnapshot();


  // ==========================================================
  // PROTECTED HEART MODE
  //
  // Nothing else runs while measuring HR + SpO2.
  // ==========================================================

  if (
    heartMode !=
    HEART_IDLE
  )
  {
    return;
  }


  // ==========================================================
  // VIBRATION
  // ==========================================================

  updateVibration();


  // ==========================================================
  // TOUCH - 20ms
  // ==========================================================

  if (
    now -
    lastTouchRead >=
    20
  )
  {
    lastTouchRead =
      now;

    updateTouch();
  }


  // ==========================================================
  // FSR - 20ms
  // ==========================================================

  if (
    now -
    lastFSRRead >=
    20
  )
  {
    lastFSRRead =
      now;

    updateFSR();
  }


  // ==========================================================
  // MPU - 100ms
  // ==========================================================

  if (
    now -
    lastMPURead >=
    100
  )
  {
    lastMPURead =
      now;

    updateMPU();
  }


  // ==========================================================
  // TEMPERATURE - 500ms
  // ==========================================================

  if (
    now -
    lastTempRead >=
    500
  )
  {
    lastTempRead =
      now;

    updateTemperature();
  }


  // ==========================================================
  // BATTERY - 5 sec
  // ==========================================================

  if (
    now -
    lastBatteryRead >=
    BATTERY_READ_INTERVAL
  )
  {
    lastBatteryRead =
      now;

    updateBattery();
  }


  // ==========================================================
  // STATUS - 3 sec
  // ==========================================================

  if (
    now -
    lastSerialPrint >=
    3000
  )
  {
    lastSerialPrint =
      now;

    printSystemStatus();
  }
}