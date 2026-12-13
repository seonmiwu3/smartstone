# SmartStone – IoT for Healthy Aging

<p align="center">
  <img src="SmartStone.jpeg" alt="SmartStone prototype" width="650">
</p>

<p align="center">
  <strong>A handheld IoT device for guided hand exercises and wellness monitoring</strong><br>
  Savonia University of Applied Sciences · Information Technology · Internet of Things · 2026
</p>

<p align="center">
  <img src="https://img.shields.io/badge/ESP32-S3-333333" alt="ESP32-S3">
  <img src="https://img.shields.io/badge/Arduino-C%2B%2B-00979D" alt="Arduino C++">
  <img src="https://img.shields.io/badge/Communication-Wi--Fi%20%2F%20HTTP-2563EB" alt="HTTP">
  <img src="https://img.shields.io/badge/Status-Prototype-orange" alt="Prototype">
</p>

## About the project

SmartStone is an IoT wellness and exercise prototype developed as a team project at Savonia University of Applied Sciences. It is designed mainly for older adults, including people who have limited mobility and need simple hand exercises that can be performed while sitting or resting.

The device combines squeeze and movement exercises with visual, vibration and audio feedback. It also collects wellness-related sensor readings and sends data to a web dashboard, where a caregiver or project operator can follow device activity and review recorded sessions.

SmartStone is an educational prototype, not a medical device. Its measurements are not intended for diagnosis or clinical decisions.

## Main features

| Feature | Description |
| --- | --- |
| Squeeze exercises | Detects pressure using an FSR402 and classifies squeeze intensity. |
| Movement exercises | Uses the MPU6050 to detect hand movements. |
| Audio guidance | Plays recorded instructions for up, down, left and right movements. |
| Visual feedback | Uses a 12-LED NeoPixel ring to indicate device and exercise states. |
| Haptic feedback | Provides vibration through a coin motor. |
| Touch detection | Detects contact with the device. |
| Wellness monitoring | Estimates heart rate, SpO₂ and local sensor temperature. |
| Battery monitoring | Reports battery voltage and estimated charge level. |
| IoT dashboard | Displays live sensor data and recorded session history. |

## System architecture

```mermaid
flowchart LR
    A[Force, touch and motion sensors] --> E[ESP32-S3]
    B[Heart rate and temperature sensors] --> E
    C[Battery monitor] --> E
    E --> F[NeoPixel ring]
    E --> G[Vibration motor]
    E --> H[Audio amplifier and speaker]
    E -->|Wi-Fi / HTTP| I[Web dashboard and data storage]
    J[Rechargeable battery and power system] --> E
```

The ESP32-S3 is the main controller. It reads the sensors, processes the exercise inputs, controls the feedback components and communicates with the dashboard over Wi-Fi using HTTP.

## Hardware components

| Component | Purpose |
| --- | --- |
| ESP32-S3-DevKitC-1 | Main microcontroller and Wi-Fi communication |
| FSR402 | Squeeze detection |
| MPU6050 | Acceleration and angular movement |
| MIKROE Heart Rate Click (MAX30100) | Heart rate and SpO₂ estimation |
| TMP117 | Local temperature measurement |
| Capacitive touch sensor | Hand-contact detection |
| Adafruit 12-LED NeoPixel ring | Visual feedback |
| MAX98357A | I²S audio amplifier |
| 8 Ω speaker | Audio instructions |
| Adafruit 5648 MOSFET driver | Vibration motor control |
| JYC0827 coin vibration motor | Haptic feedback |
| MAX17048 | Battery monitoring |
| Adafruit USB-C Micro-Lipo charger (4410) | Battery charging |
| Adafruit MiniBoost (4654) | 5 V power conversion |
| 3.7 V, 550 mAh LiPo battery | Rechargeable power source |
| ON/OFF switch, resistors and capacitor | Power control and supporting circuitry |

## Electrical connections

### ESP32-S3 pin configuration

| GPIO | Connection |
| --- | --- |
| GPIO5 | FSR402 analog input |
| GPIO8 | I²C SDA |
| GPIO9 | I²C SCL |
| GPIO13 | MOSFET driver input |
| GPIO14 | NeoPixel data input |
| GPIO15 | Touch sensor output |
| GPIO16 | MAX98357A DIN |
| GPIO17 | MAX98357A BCLK |
| GPIO18 | MAX98357A LRC / WS |

### Shared I²C bus

| Sensor | Address |
| --- | --- |
| MAX17048 | `0x36` |
| TMP117 | `0x48` |
| MAX30100 | `0x57` |
| MPU6050 | `0x68` |

### Sensor wiring

<p align="center"><img src="sensor_wiring.png" alt="SmartStone sensor wiring diagram" width="850"></p>

The final heart-rate module is the MIKROE Heart Rate Click (MAX30100), powered from 3.3 V. The final force sensor is a bare FSR402 with a voltage-divider circuit. Earlier wiring illustrations may still show the SEN0518 or Grove force sensor used during development.

### Feedback and output wiring

<p align="center"><img src="outputs_wiring.png" alt="NeoPixel, audio and vibration wiring" width="850"></p>

### Power system

<p align="center"><img src="power_system.png" alt="SmartStone battery and power architecture" width="850"></p>

The rechargeable battery is connected to the charger and battery monitor. The MiniBoost supplies the 5 V power rail. The intended switched configuration powers the NeoPixel ring from the switched 5 V rail rather than directly from the battery, so it turns off with the device. Use a suitable 3.3 V-to-5 V logic level shifter for reliable NeoPixel signalling. All circuit grounds must be common.

The diagrams document development-stage wiring and should be checked against the final physical assembly before reproducing the circuit. Do not connect external 5 V and USB power to the ESP32 simultaneously without suitable power isolation. Charge the prototype with the load switched off and use a charge current and discharge load supported by the battery.

## Firmware and installation

The embedded software is written in Arduino C++.

**Main firmware:** [SmartStone_V3.ino](SmartStone_V3.ino)

### Requirements

- Arduino IDE 2.x
- Espressif ESP32 board package (development used version 3.3.7)
- Adafruit MPU6050, Adafruit TMP117, Adafruit Unified Sensor and Adafruit BusIO
- MAX30100lib by OXullo Intersecans
- Adafruit MAX1704X and Adafruit NeoPixel
- ESP32 core libraries for I²C, I²S, LittleFS and networking

Check the firmware's include statements for any additional dependencies.

### Uploading the firmware

1. Download or clone this repository.
2. Create a local folder named `SmartStone_V3` and place `SmartStone_V3.ino` inside it.
3. Open the sketch in Arduino IDE and install the required libraries.
4. Select **ESP32S3 Dev Module** and the correct COM port.
5. For the native USB connection, enable **USB CDC On Boot**. Use **115200 baud** in the Serial Monitor.
6. Configure the local Wi-Fi and dashboard server settings in the firmware as needed. Do not commit private credentials.
7. Compile and upload the firmware.

### Audio files and LittleFS

The recorded movement instructions are available here:

| Direction | Audio file |
| --- | --- |
| Up | [move_up.wav](move_up.wav) |
| Down | [move_down.wav](move_down.wav) |
| Left | [move_left.wav](move_left.wav) |
| Right | [move_right.wav](move_right.wav) |

Create a `data` folder inside the local sketch folder and copy all four WAV files into it. Close the Serial Monitor, select the correct port and use a compatible LittleFS uploader to upload the audio files to the ESP32 flash filesystem. Use the same partition configuration for the sketch and filesystem upload.

```text
SmartStone_V3/
├── SmartStone_V3.ino
└── data/
    ├── move_up.wav
    ├── move_down.wav
    ├── move_left.wav
    └── move_right.wav
```

The audio is played through the MAX98357A amplifier and 8 Ω speaker. The project used mono, 16-bit PCM WAV audio at 24 kHz.

## Web dashboard

<p align="center"><img src="Dashboard.jpeg" alt="SmartStone web dashboard" width="950"></p>

The dashboard provides an interface for monitoring the device and reviewing collected data. Its main functions include:

- Device connection status and latest received data
- Live exercise and sensor activity
- Force, acceleration and gyroscope charts
- Heart rate, SpO₂ and temperature readings
- NeoPixel status and recorded session history

The dashboard was tested with data transmitted by the ESP32. The dashboard source code and its installation instructions are pending upload by the responsible team member.

## Mechanical design and assembly

The enclosure was designed around a rounded egg-like shape for a comfortable right-hand grip. The four-layer concept separates the user-facing sensors, controller, feedback electronics and power system.

| Layer | Planned component arrangement |
| --- | --- |
| 1 – Interaction | Heart Rate Click, NeoPixel ring, speaker, touch sensor and right-side FSR mechanism |
| 2 – Control | ESP32-S3 and MPU6050 |
| 3 – Feedback | MAX98357A, MOSFET driver, vibration motor, capacitor and wiring passages |
| 4 – Power | Battery, MiniBoost, charger, battery monitor and thermally isolated temperature sensor |

The design includes dedicated component holders, screw-connected layers, clearance for jumper connectors, a left-side switch and an accessible USB-C charging port. A soft silicone outer cover is part of the enclosure concept.

The CAD and 3D-printing files are pending upload. The final mechanical fit should be checked against the assembled components.

## Testing and limitations

Individual components and the integrated system were tested during development. Testing included sensor readings, audio playback, vibration feedback, battery monitoring and communication with the dashboard.

The prototype has several limitations:

- The FSR readings are relative ADC values, not calibrated force measurements in Newtons.
- Heart rate and SpO₂ depend on stable finger contact and measurement conditions.
- The TMP117 measures local sensor temperature, not core body temperature.
- Battery runtime and final enclosure durability require further validation.
- The prototype has not been clinically validated.

## Repository contents

```text
.
├── README.md
├── SmartStone_V3.ino
├── SmartStone.jpeg
├── Dashboard.jpeg
├── move_down.wav
├── move_left.wav
├── move_right.wav
├── move_up.wav
├── sensor_wiring.png
├── outputs_wiring.png
└── power_system.png
```

| Project files | Status |
| --- | --- |
| Embedded firmware | Available |
| Audio instructions | Available |
| Prototype and dashboard pictures | Available |
| Electrical diagrams | Available |
| Dashboard source code | Pending upload |
| CAD / 3D-printing files | Pending upload |

## Team contributions

| Team member | Contributions |
| --- | --- |
| **Anass** | Component testing, embedded circuit design and connections, coding, integration, 3D-printing support, assembly and soldering. |
| **Madushan** | Embedded connections, coding, temperature sensor testing, assembly and soldering. |
| **Seonmi** | Heart-rate sensor testing and 3D printing. |
| **Nelson** | SmartStone firmware development and force sensor testing. |
| **Ahmed** | Dashboard development and testing of the battery, battery monitor and charger. |

---

<p align="center"><strong>SmartStone · IoT for Healthy Aging</strong><br>Developed by a student team at Savonia University of Applied Sciences, 2026.</p>
