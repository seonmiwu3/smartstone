# SmartStone

**An IoT-based hand exercise and wellness monitoring device for healthy aging**

Savonia University of Applied Sciences · Bachelor of Engineering, Information Technology (IoT) · 2026

<p align="center">
  <img src="./SmartStone.jpeg" alt="SmartStone prototype" width="520">
</p>

SmartStone combines embedded electronics, guided hand exercises and a web-based monitoring dashboard in a handheld device designed for older adults with limited mobility.

---

## Table of contents

- [1. Project overview](#1-project-overview)
- [2. Main features](#2-main-features)
- [3. Hardware architecture](#3-hardware-architecture)
- [4. Electrical connections](#4-electrical-connections)
- [5. Embedded software](#5-embedded-software)
- [6. Web dashboard](#6-web-dashboard)
- [7. 3D design and enclosure](#7-3d-design-and-enclosure)

## 1. Project overview

The aim of SmartStone is to support simple hand exercises that can be performed while sitting or lying down. The device detects squeezing and hand movements and provides visual, audio and vibration feedback. Sensor readings are transmitted through Wi-Fi to a web dashboard, where exercise activity and recorded sessions can be reviewed.

## 2. Main features

| Feature | Description |
| --- | --- |
| Squeeze exercises | Detects different levels of pressure using a force-sensitive resistor. |
| Movement exercises | Detects hand movements in four directions: up, down, left and right. |
| Interactive feedback | Uses RGB LEDs, vibration and spoken movement instructions. |
| Wellness monitoring | Estimates heart rate and SpO₂ and measures local temperature. |
| Touch detection | Detects contact with the device. |
| Wireless monitoring | Sends sensor readings and session information to the dashboard. |
| Portable operation | Uses a rechargeable battery with charge-level monitoring. |

## 3. Hardware architecture

The ESP32-S3 is the main controller. It processes sensor inputs, controls the feedback components and manages wireless communication.

| Component | Function |
| --- | --- |
| ESP32-S3-DevKitC-1 | Main controller and Wi-Fi communication |
| FSR402 | Squeeze detection |
| MPU6050 | Movement detection |
| Heart Rate Click (MAX30100) | Heart rate and SpO₂ estimation |
| TMP117 | Local temperature measurement |
| Capacitive touch sensor | Hand-contact detection |
| 12-LED NeoPixel ring | Visual feedback |
| MAX98357A and 8 Ω speaker | Audio guidance |
| MOSFET driver and vibration motor | Vibration feedback |
| MAX17048 | Battery monitoring |
| USB-C Micro-Lipo charger | Battery charging |
| MiniBoost | 5 V power supply |
| 3.7 V, 550 mAh LiPo battery | Rechargeable power source |
| ON/OFF switch | Power control |

## 4. Electrical connections

### 4.1 GPIO configuration

| GPIO | Connection |
| --- | --- |
| GPIO5 | FSR402 analog input |
| GPIO8 | I²C SDA |
| GPIO9 | I²C SCL |
| GPIO13 | MOSFET driver |
| GPIO14 | NeoPixel data |
| GPIO15 | Touch sensor |
| GPIO16 | MAX98357A DIN |
| GPIO17 | MAX98357A BCLK |
| GPIO18 | MAX98357A LRC |

### 4.2 Sensor wiring

The TMP117, MPU6050, MAX30100 and MAX17048 share the I²C bus on GPIO8 (SDA) and GPIO9 (SCL).

| I²C device | Address |
| --- | --- |
| MAX17048 | `0x36` |
| TMP117 | `0x48` |
| MAX30100 | `0x57` |
| MPU6050 | `0x68` |

<p align="center">
  <img src="./sensor_wiring.png" alt="Sensor wiring" width="650">
</p>

*Figure 1. Sensor wiring during prototype development.*

### 4.3 Feedback and output wiring

The NeoPixel ring provides visual feedback, the MOSFET driver controls the vibration motor, and the MAX98357A amplifier drives the speaker through the I²S interface.

<p align="center">
  <img src="./outputs_wiring.png" alt="Output wiring" width="650">
</p>

*Figure 2. Feedback component connections.*

### 4.4 Power system

The power system consists of a 3.7 V, 550 mAh LiPo battery, USB-C charger, MAX17048 battery monitor, MiniBoost converter and ON/OFF switch.

<p align="center">
  <img src="./power_system.png" alt="Power system" width="650">
</p>

*Figure 3. Power system during prototype development.*

> **Wiring note:** The diagrams document earlier development configurations. The updated design uses the Heart Rate Click (MAX30100), a bare FSR402 with a voltage divider and a switched 5 V NeoPixel supply. The diagrams are not final assembly schematics. A 5 V NeoPixel supply should use appropriate logic-level conversion. All circuit grounds must be common.

## 5. Embedded software

The firmware is written in C++ using the Arduino framework. It handles sensor acquisition, exercise logic, feedback, battery monitoring and HTTP communication with the dashboard.

**Source code:** [SmartStone_V3.ino](./SmartStone_V3.ino)

### 5.1 Development environment

- Arduino IDE 2.3.7
- ESP32 Arduino core 3.3.7
- Board: ESP32S3 Dev Module
- Serial Monitor: 115200 baud
- USB CDC On Boot: Enabled for native USB communication

### 5.2 Required libraries

- Adafruit MPU6050, Adafruit TMP117 and Adafruit Unified Sensor
- Adafruit MAX1704X and Adafruit NeoPixel
- MAX30100lib
- ArduinoJson 7
- ESP32 core libraries: Wire, LittleFS, ESP_I2S, WiFi and HTTPClient

### 5.3 Audio files

The spoken movement instructions are stored in the ESP32 LittleFS filesystem.

| Instruction | Audio file |
| --- | --- |
| Move up | [move_up.wav](./Audio%20data/move_up.wav) |
| Move down | [move_down.wav](./Audio%20data/move_down.wav) |
| Move left | [move_left.wav](./Audio%20data/move_left.wav) |
| Move right | [move_right.wav](./Audio%20data/move_right.wav) |

### 5.4 Firmware setup

1. Download the firmware and open it in Arduino IDE.
2. Install the required libraries and select the ESP32 board and port.
3. Configure the local Wi-Fi credentials and dashboard server URL in the sketch. Do not commit private credentials.
4. Copy the four WAV files from the repository’s [Audio data](./Audio%20data/) folder into the sketch's `data` folder and upload them using a compatible LittleFS uploader.
5. Upload the firmware and open the Serial Monitor to check system initialization.

## 6. Web dashboard

The dashboard provides an interface for viewing live sensor readings and reviewing stored exercise sessions. Communication between SmartStone and the server uses Wi-Fi and HTTP.

<p align="center">
  <img src="./Dashboard.jpeg" alt="SmartStone dashboard" width="700">
</p>

*Figure 4. SmartStone web dashboard.*

The interface includes device connection status, live sensor data, LED status, wellness measurements, historical charts and session history.

## 7. 3D design and enclosure

The enclosure design uses a rounded, egg-like shape for comfortable right-handed use. The internal layout is organized into four functional levels, with separate printable mounting plates and sensor housings.

| Layer | Components and purpose |
| --- | --- |
| 1 – Interaction | Heart Rate Click, NeoPixel ring, touch sensor, speaker and side-mounted FSR. |
| 2 – Control | ESP32-S3 and MPU6050. |
| 3 – Feedback | Audio amplifier, MOSFET driver, vibration motor and capacitor. |
| 4 – Power | Battery, charger, battery monitor, MiniBoost and thermally isolated temperature sensor. |

The enclosure design uses dedicated component holders to prevent movement during squeezing and vibration. The design uses screw-based assembly, with wide wiring passages and additional clearance for header pins and jumper connectors. The planned charging port is positioned at the enclosure edge, the ON/OFF switch on the left side and the FSR on the right side. A soft silicone cover is intended to improve grip and comfort.

---

**Academic project · Savonia University of Applied Sciences · 2026**

SmartStone is an educational wellness and exercise prototype, not a medical device. Its measurements are not intended for clinical use.
