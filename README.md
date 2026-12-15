
# SmartStone

**IoT-Based Hand Exercise and Wellness Monitoring Device for Healthy Aging**

Savonia University of Applied Sciences | Information Technology (IoT) | 2026

<p align="center">
  <img src="SmartStone.jpeg" alt="SmartStone prototype" width="480">
</p>

---

## Table of Contents

- [1. Project Overview](#1-project-overview)
- [2. Main Features](#2-main-features)
- [3. System Architecture](#3-system-architecture)
- [4. Hardware Components](#4-hardware-components)
- [5. Electrical Connections](#5-electrical-connections)
- [6. Embedded Software](#6-embedded-software)
- [7. Web Dashboard](#7-web-dashboard)
- [8. 3D Design and Assembly](#8-3d-design-and-assembly)
- [9. Getting Started](#9-getting-started)
- [10. Repository Structure](#10-repository-structure)
- [11. Testing and Limitations](#11-testing-and-limitations)

---

## 1. Project Overview

SmartStone is a handheld IoT device developed to support simple hand exercises and wellness monitoring for older adults, particularly people with limited mobility.

The device combines squeeze and movement exercises with visual, audio and vibration feedback. Its ergonomic design allows users to perform exercises while sitting or resting without requiring walking or other demanding physical activities.

An ESP32-S3 microcontroller collects sensor measurements, processes user interactions, controls the feedback components and communicates with a web dashboard through Wi-Fi.

The dashboard allows caregivers to monitor device activity, view sensor measurements and review recorded exercise sessions.

The project combines embedded systems, electronics, IoT communication, web development and 3D printing into a single functional prototype.

---

## 2. Main Features

| Feature | Description |
|---|---|
| Squeeze exercise | Detects pressure applied by the user's hand. |
| Movement exercise | Detects hand movements in four directions. |
| Touch detection | Detects physical contact with the device. |
| Heart-rate monitoring | Estimates heart rate in beats per minute (BPM). |
| SpO₂ monitoring | Estimates blood oxygen saturation. |
| Temperature monitoring | Measures local sensor temperature. |
| Visual feedback | Provides feedback through a 12-LED RGB ring. |
| Audio guidance | Plays recorded directional exercise instructions. |
| Vibration feedback | Provides physical feedback during interactions. |
| Battery monitoring | Measures battery voltage and estimated charge level. |
| Wireless communication | Transfers device data through Wi-Fi and HTTP. |
| Web dashboard | Displays live measurements and recorded sessions. |
| Rechargeable battery | Supports portable operation and USB-C charging. |
| Modular enclosure | Provides dedicated mounting positions for electronic components. |

---

## 3. System Architecture

SmartStone consists of four main parts:

- Embedded electronics and sensors
- Feedback and exercise guidance
- Wireless communication and web dashboard
- Mechanical enclosure and rechargeable power system

The ESP32-S3 acts as the central controller of the system.

```mermaid
flowchart TD
    S[Force, Motion, Touch and Wellness Sensors] --> E[ESP32-S3]
    B[Battery Fuel Gauge] --> E
    E --> L[NeoPixel LED Ring]
    E --> V[Vibration Motor]
    E --> A[I2S Amplifier and Speaker]
    E -->|Wi-Fi / HTTP| W[Dashboard Server]
    W --> D[Web Dashboard]
    W --> H[Stored Session Data]
```

Sensor measurements are processed by the microcontroller and used to detect user interactions, provide exercise feedback and transmit information to the dashboard.

---

## 4. Hardware Components

### 4.1 Microcontroller and Sensors

| Component | Function |
|---|---|
| ESP32-S3-DevKitC-1 | Main controller and wireless communication |
| FSR402 | Squeeze pressure detection |
| MPU6050 | Acceleration, rotation and movement detection |
| TMP117 | Local temperature measurement |
| MIKROE Heart Rate Click (MAX30100) | Heart-rate and SpO₂ estimation |
| Grove capacitive touch sensor | Hand contact detection |
| MAX17048 | Battery voltage and charge estimation |

### 4.2 Feedback Components

| Component | Function |
|---|---|
| Adafruit NeoPixel 12-LED ring | Visual feedback |
| MAX98357A | I2S digital audio amplifier |
| 8 Ω speaker | Audio guidance and notifications |
| Adafruit 5648 MOSFET driver | Vibration motor control |
| JYC0827 ERM vibration motor | Haptic feedback |

### 4.3 Power Management

| Component | Specification / Function |
|---|---|
| LiPo battery | 3.7 V, 550 mAh |
| Adafruit USB-C Micro-Lipo 4410 | Battery charging |
| Adafruit MAX17048 5580 | Battery monitoring |
| Adafruit MiniBoost 4654 | Boosted 5 V power supply |
| ON/OFF switch | Device power control |
| Capacitor | Power supply stabilization |
| Resistors | Signal protection and voltage divider |

---

## 5. Electrical Connections

### 5.1 ESP32-S3 Pin Configuration

| ESP32-S3 Pin | Connected Component | Interface |
|---|---|---|
| GPIO5 | FSR402 | Analog input |
| GPIO8 | Shared SDA | I²C |
| GPIO9 | Shared SCL | I²C |
| GPIO13 | MOSFET driver | Digital output |
| GPIO14 | NeoPixel LED ring | Digital output |
| GPIO15 | Capacitive touch sensor | Digital input |
| GPIO16 | MAX98357A DIN | I2S |
| GPIO17 | MAX98357A BCLK | I2S |
| GPIO18 | MAX98357A LRC | I2S |
| 3V3 | Logic-side sensor power | 3.3 V |
| 5V | MiniBoost power supply | 5 V |
| GND | Common ground | Ground |

### 5.2 Sensor Wiring

The MPU6050, TMP117, MAX30100 and MAX17048 communicate with the ESP32-S3 through a shared I²C bus.

| Sensor | I²C Address |
|---|---|
| MAX17048 | `0x36` |
| TMP117 | `0x48` |
| MAX30100 | `0x57` |
| MPU6050 | `0x68` |

<p align="center">
  <img src="sensor_wiring.png" alt="SmartStone sensor wiring diagram" width="620">
</p>

<p align="center">
  <em>Figure 1. Sensor wiring and communication interfaces.</em>
</p>

The FSR402 is connected to an analog input using a voltage divider with a 10 kΩ resistor. The capacitive touch sensor provides a digital signal when contact is detected.

The wiring diagram represents an earlier development configuration using the SEN0518 heart-rate sensor. The final prototype uses the MIKROE Heart Rate Click with the MAX30100 sensor, connected through the same I²C bus.

### 5.3 Output Wiring

SmartStone uses three types of feedback: visual, audio and vibration.

The NeoPixel ring provides different colours according to device activity and exercise conditions. The MAX98357A amplifier receives digital audio through the I2S interface, while the MOSFET driver controls the vibration motor.

<p align="center">
  <img src="outputs_wiring.png" alt="SmartStone output wiring diagram" width="620">
</p>

<p align="center">
  <em>Figure 2. LED ring, audio amplifier and vibration motor connections.</em>
</p>

The speaker is connected directly to the SPK+ and SPK− terminals of the MAX98357A amplifier. The vibration motor is powered using a suitable supply for its 3 V rating.

### 5.4 Power Supply and Battery Management

The device uses a rechargeable 3.7 V, 550 mAh lithium-polymer battery.

The USB-C charging module and MAX17048 battery monitor are connected in parallel with the battery. The MiniBoost converter provides the 5 V power supply required by the system, while the ESP32-S3 provides regulated 3.3 V for the logic-side sensors.

<p align="center">
  <img src="power_system.png" alt="SmartStone power management diagram" width="620">
</p>

<p align="center">
  <em>Figure 3. Battery charging, monitoring and power distribution.</em>
</p>

The ON/OFF switch controls the enable pin of the MiniBoost converter. Grounding the EN pin disables the converter.

The revised power configuration supplies the NeoPixel ring from the switched 5 V output instead of directly from the battery. This allows the LED ring to switch off together with the device. A suitable logic level shifter is recommended for reliable communication between the ESP32-S3 and the 5 V LED ring.

All electronic components share a common ground.

The battery charger and battery monitor remain connected to the battery when the device is switched off, allowing battery charging without operating the complete system.

---

## 6. Embedded Software

The embedded software was developed using the Arduino programming environment for the ESP32-S3 microcontroller.

**Main firmware:** [SmartStone_V3.ino](SmartStone_V3.ino)

### 6.1 Firmware Functions

The embedded software is responsible for:

- Initializing sensors and electronic components.
- Reading and processing force sensor measurements.
- Detecting hand movements using the MPU6050.
- Detecting contact with the touch sensor.
- Measuring local temperature.
- Measuring heart rate and estimating SpO₂.
- Monitoring battery voltage and charge level.
- Controlling LED colours and visual feedback.
- Playing audio instructions.
- Controlling vibration feedback.
- Managing exercise activities.
- Establishing Wi-Fi communication.
- Transmitting measurements to the dashboard.

### 6.2 Exercise and Feedback System

The force sensor detects the pressure applied by the user's hand. The measured values are processed and classified into different squeeze levels.

The MPU6050 detects movement and orientation changes, supporting directional hand exercises.

Visual, audio and vibration feedback help the user understand device activity and exercise instructions.

Heart-rate and SpO₂ measurements use a dedicated measurement period to reduce interference from other device operations.

### 6.3 Audio Guidance

The audio guidance system uses WAV files stored in the ESP32 flash memory through the LittleFS filesystem.

| Audio File | Instruction |
|---|---|
| `move_up.wav` | Move up |
| `move_down.wav` | Move down |
| `move_left.wav` | Move left |
| `move_right.wav` | Move right |

The audio files are available in the following folder:

[Audio data](Audio%20data/)

Audio is transmitted from the ESP32-S3 through the I2S interface to the MAX98357A amplifier and played through the speaker.

---

## 7. Web Dashboard

The SmartStone web dashboard provides an interface for monitoring the device, viewing sensor measurements and reviewing recorded exercise sessions.

The ESP32-S3 communicates with the dashboard server through Wi-Fi using HTTP.

<p align="center">
  <img src="Dashboard.jpeg" alt="SmartStone web dashboard" width="680">
</p>

<p align="center">
  <em>Figure 4. SmartStone web dashboard.</em>
</p>

### 7.1 Dashboard Functions

| Section | Function |
|---|---|
| Dashboard | Device status, wellness measurements and recent sessions |
| Live Session | Real-time sensor measurements and device activity |
| Session History | Previously recorded exercise and wellness sessions |
| Sensor Data | Historical measurements and graphical visualization |
| Device | Device information and connection status |
| Settings | Application configuration |

### 7.2 Dashboard Software

The dashboard software includes the frontend interface, backend server, communication API, configuration files and testing tools.

The application uses Node.js and npm for dependency management and operation.

**Dashboard source code:**

[smartstone-dashboard](smartstone-dashboard/)

**Dashboard documentation and installation instructions:**

[Dashboard README](smartstone-dashboard/README.md)

---

## 8. 3D Design and Assembly

The SmartStone enclosure uses a modular, layered mechanical structure designed for 3D printing.

The enclosure is intended to provide an ergonomic shape suitable for older adults, with dedicated positions for electronic components, sensor contact surfaces, wiring and mechanical connections.

The design is intended for right-handed use and accommodates a soft silicone outer cover.

### 8.1 Mechanical Design

The internal structure separates the battery and power management components, microcontroller, supporting electronic boards and user interaction components.

The mechanical design includes:

- Dedicated mounting positions for electronic components.
- Separate layers for power management and embedded electronics.
- Wiring passages between the layers.
- Screw-based assembly.
- Clearance for soldered pin headers and jumper-wire connections.
- Accessible USB-C charging port.
- Accessible ON/OFF switch on the left side.
- Dedicated heart-rate sensor housing.
- Side-mounted force sensor mechanism.
- Dedicated LED ring and speaker mounting positions.

The optical heart-rate sensor is positioned for thumb contact. The temperature and touch sensors are positioned to support contact with the user's hand.

The force sensor is positioned to detect pressure transferred through the side of the enclosure.

### 8.2 Printable Components

The mechanical design consists of 11 STL files.

| Component | Function |
|---|---|
| Base plate | Bottom structural support |
| Battery deck | Battery and power management mounting |
| ESP32 deck | Microcontroller mounting |
| Top cavity block | Upper enclosure structure |
| Small boards deck | Supporting electronic component mounting |
| Top core plate | Upper structural support |
| LED ring plate | NeoPixel ring mounting |
| HR housing | Heart-rate sensor mounting |
| FSR housing | Force sensor compartment |
| FSR lid | Force sensor compartment cover |
| FSR puck | Mechanical pressure transfer |

**3D design files:**

[3D design](3D%20design/)

The modular structure supports component installation, maintenance and replacement without requiring the complete enclosure to be redesigned.

Component clearances and mechanical fit should be checked before printing and final assembly.

---

## 9. Getting Started

### 9.1 Software Requirements

- Arduino IDE
- ESP32 Arduino board package
- Required Arduino libraries
- LittleFS filesystem uploader
- Node.js
- npm
- Wi-Fi network

### 9.2 Arduino Libraries

The firmware uses libraries for sensor communication, LED control, audio playback and wireless communication.

The main external libraries include:

- Adafruit MPU6050
- Adafruit TMP117
- Adafruit Unified Sensor
- Adafruit MAX1704X
- Adafruit NeoPixel
- MAX30100lib

The ESP32 Arduino board package also provides the required Wi-Fi, HTTP, I2S and filesystem functionality.

### 9.3 ESP32 Configuration

The following configuration was used during development:

| Setting | Configuration |
|---|---|
| Board | ESP32S3 Dev Module |
| ESP32 board package | 3.3.7 |
| USB CDC On Boot | Enabled |
| USB Mode | Hardware CDC and JTAG |
| Serial Monitor | 115200 baud |
| Filesystem | LittleFS |

### 9.4 Firmware Installation

1. Download or clone this repository.
2. Install Arduino IDE and the ESP32 board package.
3. Install the required Arduino libraries.
4. Create an Arduino sketch folder named `SmartStone_V3`.
5. Place `SmartStone_V3.ino` inside the sketch folder.
6. Connect the ESP32-S3 to the computer through USB.
7. Select the correct board and COM port.
8. Configure the Wi-Fi and dashboard server settings.
9. Upload the firmware.
10. Open the Serial Monitor at 115200 baud.

### 9.5 Audio File Installation

Create a folder named `data` inside the Arduino sketch folder and copy the four WAV files into it.

```text
SmartStone_V3/
├── SmartStone_V3.ino
└── data/
    ├── move_up.wav
    ├── move_down.wav
    ├── move_left.wav
    └── move_right.wav
```

Upload the audio files to the ESP32 LittleFS filesystem using a compatible filesystem uploader and the same partition configuration used by the firmware.

### 9.6 Dashboard Installation

Install Node.js and npm before running the dashboard.

Open a terminal inside the repository and execute:

```bash
cd smartstone-dashboard
npm ci
npm run
```

Follow the instructions in the [Dashboard README](smartstone-dashboard/README.md) to configure the environment and select the appropriate startup command.

The ESP32-S3 must be configured with a reachable dashboard server address.

Do not publish personal Wi-Fi credentials, passwords or private participant data in the repository.

---

## 10. Repository Structure

```text
smartstone/
│
├── 3D design/
│   └── Printable STL files
│
├── Audio data/
│   ├── move_down.wav
│   ├── move_left.wav
│   ├── move_right.wav
│   └── move_up.wav
│
├── smartstone-dashboard/
│   ├── data/
│   ├── firmware/
│   ├── public/
│   ├── server/
│   ├── tests/
│   ├── tools/
│   ├── .env.example
│   ├── .gitignore
│   ├── package.json
│   ├── package-lock.json
│   └── README.md
│
├── SmartStone_V3.ino
├── SmartStone.jpeg
├── Dashboard.jpeg
├── sensor_wiring.png
├── outputs_wiring.png
├── power_system.png
└── README.md
```

| File or Folder | Description |
|---|---|
| [3D design](3D%20design/) | Mechanical design and printable components |
| [Audio data](Audio%20data/) | Recorded exercise instructions |
| [smartstone-dashboard](smartstone-dashboard/) | Dashboard application and source code |
| [SmartStone_V3.ino](SmartStone_V3.ino) | Main embedded software |
| [SmartStone.jpeg](SmartStone.jpeg) | SmartStone prototype photograph |
| [Dashboard.jpeg](Dashboard.jpeg) | Dashboard screenshot |
| [sensor_wiring.png](sensor_wiring.png) | Sensor connection diagram |
| [outputs_wiring.png](outputs_wiring.png) | Feedback component connection diagram |
| [power_system.png](power_system.png) | Power management diagram |

---

## 11. Testing and Limitations

### 11.1 Prototype Testing

During development, individual electronic components were tested before being integrated into the complete system.

Testing activities included:

- Force sensor measurements.
- Motion and direction detection.
- Capacitive touch detection.
- Temperature measurements.
- Heart-rate and SpO₂ measurements.
- LED colour control.
- Vibration motor operation.
- Audio playback through LittleFS and I2S.
- Battery voltage and charge monitoring.
- Battery charging and power management.
- Wireless communication.
- Dashboard data visualization.
- Session data storage.
- Mechanical design and component assembly.

Dashboard testing demonstrated live sensor measurements and the storage of a wellness session. An example recorded session displayed a heart rate of 68 BPM and an estimated SpO₂ of 95%.

These results demonstrate prototype functionality but do not establish clinical measurement accuracy.

### 11.2 Limitations and Future Development

SmartStone was developed as an educational IoT prototype. Further development could include:

- Improved force sensor calibration.
- More reliable optical measurements during use.
- Improved battery runtime and power optimization.
- Reduced internal wiring through a custom PCB.
- Improved enclosure design and component integration.
- Additional exercise modes.
- Personalized exercise difficulty.
- Improved dashboard security and user management.
- Usability testing with older adults and caregivers.
- Further validation of sensor measurement accuracy.

The force sensor currently provides relative ADC measurements rather than calibrated force values in Newtons. The temperature sensor measures local temperature rather than core body temperature.

SmartStone is a wellness and exercise prototype and is not intended to replace professional medical equipment or clinical monitoring.

---

<p align="center">
  <strong>SmartStone</strong><br>
  IoT Technology for Healthy Aging<br><br>
  Savonia University of Applied Sciences<br>
  Information Technology – Internet of Things<br>
  2026
</p>
