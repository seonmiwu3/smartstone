SmartStone
IoT-based hand exercise and wellness monitoring device for healthy aging

Savonia University of Applied Sciences · Information Technology (IoT) · 2026
<p align="center">
  <img src="SmartStone.jpeg" alt="SmartStone prototype" width="480">
</p>Contents
- Project overview
- Main features
- System architecture
- Hardware components
- Electrical connections
- Embedded software
- Web dashboard
- 3D design and assembly
- Getting started
- Repository structure
- Testing and limitations
1. Project overview
SmartStone is a handheld IoT prototype designed to support simple hand exercises and wellness monitoring for older adults, including people with limited mobility. The device combines squeeze and movement exercises with visual, audio and vibration feedback. It is designed to be used while sitting or resting, without requiring walking exercises.

An ESP32-S3 collects sensor data, controls the feedback components and communicates with a web dashboard. The dashboard allows caregivers to follow device activity, view measurements and review recorded sessions.
2. Main features
Feature	Description
Squeeze exercise	Detects pressure applied to the force sensor.
Movement exercise	Detects hand movements in four directions.
Touch detection	Detects contact with the device.
Wellness monitoring	Measures heart rate, estimated SpO₂ and local temperature.
Visual feedback	Uses a 12-pixel RGB LED ring.
Audio guidance	Plays recorded directional instructions.
Haptic feedback	Provides vibration during interactions.
Battery monitoring	Reports battery voltage and estimated charge level.
Remote monitoring	Displays live sensor data and recorded sessions in a web dashboard.
3. System architecture
```mermaid
flowchart TD
    S[Force, motion, touch and wellness sensors] --> E[ESP32-S3]
    B[Battery fuel gauge] --> E
    E --> L[RGB LED ring]
    E --> V[Vibration motor]
    E --> A[I2S amplifier and speaker]
    E -->|Wi-Fi / HTTP| W[Dashboard server]
    W --> D[Web dashboard]
    W --> H[Stored session data]
```
The system consists of the embedded device, rechargeable power supply, mechanical enclosure and web application. Sensor readings are processed by the microcontroller before being used for feedback or transmitted to the dashboard.
4. Hardware components
Component	Function
ESP32-S3-DevKitC-1	Main controller and wireless communication
FSR402	Squeeze pressure detection
MPU6050	Three-axis acceleration and angular velocity
TMP117	Local temperature measurement
MIKROE Heart Rate Click (MAX30100)	Optical heart-rate and SpO₂ estimation
Grove capacitive touch sensor	Contact detection
Adafruit 12-LED NeoPixel ring	Visual feedback
MAX98357A	I2S audio amplifier
8 Ω speaker	Audio instructions
Adafruit 5648 MOSFET driver	Vibration motor control
JYC0827 ERM motor	Haptic feedback
3.7 V, 550 mAh LiPo battery	Rechargeable power source
Adafruit MAX17048 (5580)	Battery voltage and charge estimation
Adafruit USB-C Micro-Lipo (4410)	Battery charging
Adafruit MiniBoost (4654)	Boosted 5 V power supply
Switch, resistors and capacitor	Power control and supporting circuitry
5. Electrical connections
5.1 ESP32-S3 pin configuration
GPIO	Connection	Interface
5	FSR402	Analog input
8	Shared SDA	I²C
9	Shared SCL	I²C
13	MOSFET driver IN	Digital output
14	NeoPixel DIN	Digital output
15	Touch sensor SIG	Digital input
16	MAX98357A DIN	I2S
17	MAX98357A BCLK	I2S
18	MAX98357A LRC	I2S
5.2 Sensor wiring
The MPU6050, TMP117, MAX30100 and MAX17048 share the same I²C bus.
I²C device	Address
MAX17048	0x36
TMP117	0x48
MAX30100	0x57
MPU6050	0x68
<p align="center"><img src="sensor_wiring.png" alt="Sensor wiring diagram" width="620"></p>The sensor diagram shows an earlier SEN0518 module. The final optical sensor is the MAX30100 Heart Rate Click, connected to 3.3 V, GND, SDA and SCL. The bare FSR402 uses a voltage divider with a 10 kΩ resistor, rather than a powered Grove force module.
5.3 Output wiring
The LED ring provides visual feedback, the MOSFET driver controls the vibration motor, and the MAX98357A drives the speaker using digital audio from the ESP32-S3.
<p align="center"><img src="outputs_wiring.png" alt="Output wiring diagram" width="620"></p>
The speaker connects across SPK+ and SPK− on the amplifier, not to ground. The vibration motor requires a suitable supply for its 3 V rating.
5.4 Power system
The battery charger and fuel gauge connect in parallel with the single-cell battery. The MiniBoost supplies the switched 5 V rail. The ESP32 provides regulated 3.3 V for the logic-side sensors. All circuit grounds share a common reference.
<p align="center"><img src="power_system.png" alt="Power system diagram" width="620"></p>
The power diagram represents an earlier wiring arrangement. For the revised arrangement, the NeoPixel ring is supplied from the switched 5 V rail rather than directly from the battery, so it switches off with the device. A suitable 3.3 V-to-5 V logic level shifter is recommended for reliable LED data transmission. The switch controls the MiniBoost EN pin; grounding EN disables the converter. The charger and fuel gauge remain connected to the battery.

Use the charger at its default 100 mA setting unless the battery specifications permit a higher current. Charge with the device switched off. Disconnect the external 5 V feed before powering the ESP32 through USB. Verify the battery discharge rating and power budget before operating all outputs together.
6. Embedded software
The main Arduino firmware is available in [SmartStone_V3.ino](SmartStone_V3.ino). It handles sensor acquisition, exercise detection, feedback control and communication with the dashboard.

Heart-rate and SpO₂ acquisition uses a dedicated measurement period to reduce interference from other processing. Invalid readings should not be treated as valid wellness measurements. Force readings are relative ADC values rather than calibrated measurements in Newtons.
Audio guidance
The directional WAV files are stored in the [Audio data](Audio%20data/) folder:
File	Instruction
move_up.wav	Move up
move_down.wav	Move down
move_left.wav	Move left
move_right.wav	Move right
The audio files are stored in the ESP32 flash filesystem (LittleFS) and played through the I2S amplifier.
7. Web dashboard
The web dashboard provides an interface for monitoring SmartStone without using the Arduino Serial Monitor. It receives data from the device through HTTP and presents live and historical information.
<p align="center"><img src="Dashboard.jpeg" alt="SmartStone web dashboard" width="680"></p>Dashboard section	Function
Dashboard	Device status, latest wellness readings and recent sessions
Live Session	Current sensor readings and activity
Session History	Recorded exercise and wellness sessions
Sensor Data	Historical sensor charts
Device	Device information and connection status
Settings	Application configuration
The [dashboard source code](smartstone-dashboard/) includes the frontend, server, configuration and supporting development files. See the [dashboard README](smartstone-dashboard/README.md) for its configuration and operating instructions.
8. 3D design and assembly
The enclosure is designed as a modular, layered structure with an ergonomic shape intended for right-handed use. Dedicated mounting positions keep electronic components stable, while wiring passages and screw connections allow the layers to be assembled and serviced.

The design places the battery and power management boards together, separates the ESP32 and motion sensor, and provides additional space for small boards and jumper-wire connections. The charging port and power switch are accessible from the enclosure edge. The optical sensor is positioned for thumb contact, with the LED ring and speaker positioned to remain accessible during use. The temperature and touch sensing surfaces are intended to contact the hand. The force sensor uses a side-mounted mechanical pressure-transfer mechanism.

The [3D design folder](3D%20design/) contains 11 printable STL files:
Parts	Purpose
Base plate and battery deck	Lower structure and power components
ESP32 deck	Microcontroller mounting
Top cavity block and core plate	Upper enclosure structure
Small boards deck	Supporting electronic modules
LED ring plate	Visual feedback mounting
HR housing	Optical sensor mounting
FSR housing, lid and puck	Pressure sensing mechanism
The enclosure is intended to accommodate a soft silicone outer cover. Component clearances, connector height and fit should be checked before printing and final assembly.
9. Getting started
9.1 Firmware
1. Install Arduino IDE and the ESP32 board package (development used version 3.3.7).
2. Open SmartStone_V3.ino in a sketch folder named SmartStone_V3.
3. Install the libraries required by the sketch, including Adafruit MPU6050, Adafruit TMP117, Adafruit MAX1704X, Adafruit NeoPixel and MAX30100lib.
4. Select ESP32S3 Dev Module, the correct USB port and USB CDC On Boot: Enabled for native USB operation.
5. Copy the four WAV files into a folder named data inside the Arduino sketch folder. Upload them using a compatible LittleFS uploader and the same partition configuration as the firmware.
6. Configure the Wi-Fi and dashboard server settings in the firmware as required by the local installation.
7. Upload the sketch and open the Serial Monitor at 115200 baud.
9.2 Dashboard
Install Node.js and npm, then open a terminal in the dashboard directory:
cd smartstone-dashboard
npm ci
npm run
Use the dashboard README to configure the environment from .env.example and select the documented start command from the available npm scripts. Configure the ESP32 to use the reachable server address on the same network. Do not commit real credentials or private participant data.
10. Repository structure
smartstone/
├── 3D design/              # Printable STL files
├── Audio data/             # Directional WAV files
├── smartstone-dashboard/   # Web application and supporting files
├── SmartStone_V3.ino       # Main embedded firmware
├── SmartStone.jpeg         # Prototype image
├── Dashboard.jpeg          # Dashboard screenshot
├── sensor_wiring.png       # Sensor connections
├── outputs_wiring.png      # Feedback component connections
├── power_system.png        # Power supply diagram
└── README.md               # Project documentation
11. Testing and limitations
Development included individual component tests, circuit integration, audio playback, battery monitoring and communication with the web dashboard. Dashboard testing demonstrated live sensor readings and storage of a wellness session. An example recorded session displayed 68 BPM and 95% SpO₂; these are prototype readings, not evidence of clinical accuracy.

Further validation is needed for squeeze-force calibration, reliable measurements during use, battery runtime, enclosure fit and usability with older adults. The TMP117 measures local sensor temperature and does not establish core body temperature. SmartStone is an educational wellness and exercise prototype, not a medical device or a substitute for clinical monitoring.
Developed as a team project at Savonia University of Applied Sciences, Information Technology (IoT), 2026.
