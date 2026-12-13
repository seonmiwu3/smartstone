SmartStone – IoT for Healthy Aging
Savonia University of Applied Sciences | Information Technology – IoT | 2026
<p align="center">
  <img src="SmartStone.jpeg" alt="SmartStone prototype" width="650">
</p>1. About the project
SmartStone is a handheld IoT prototype designed to support simple hand exercises for older adults, especially people with limited mobility. The device combines squeezing and movement exercises with LED, vibration and audio feedback. It also collects sensor data and sends it to a web dashboard for monitoring and reviewing exercise sessions.
2. Main features
- Squeeze detection and pressure-level feedback.
- Guided hand movements: up, down, left and right.
- LED, vibration and audio feedback.
- Heart rate, SpO₂, local temperature and touch measurements.
- Rechargeable battery with battery-level monitoring.
- Live sensor data and session history through a web dashboard.
3. Hardware components
Component	Function
ESP32-S3-DevKitC-1	Main controller and Wi-Fi communication
FSR402	Squeeze detection
MPU6050	Movement detection
Heart Rate Click (MAX30100)	Heart rate and SpO₂ estimation
TMP117	Local temperature measurement
Capacitive touch sensor	Hand-contact detection
12-LED NeoPixel ring	Visual feedback
MAX98357A and 8 Ω speaker	Audio guidance
MOSFET driver and vibration motor	Vibration feedback
MAX17048	Battery monitoring
USB-C Micro-Lipo charger	Battery charging
MiniBoost	5 V power supply
3.7 V, 550 mAh LiPo battery	Rechargeable power source
ON/OFF switch	Power control


4. Electrical connections
Sensor wiring
<p align="center">
  <img src="sensor_wiring.png" alt="Sensor wiring diagram" width="800">
</p>The sensors are connected to the ESP32-S3 using analog, digital and shared I²C connections.
Output wiring
<p align="center">
  <img src="outputs_wiring.png" alt="Output wiring diagram" width="800">
</p>The ESP32 controls the NeoPixel ring, vibration motor and audio amplifier to provide feedback during exercises.
Power system
<p align="center">
  <img src="power_system.png" alt="Power system diagram" width="800">
</p>The power system includes a rechargeable LiPo battery, USB-C charger, battery monitor, MiniBoost converter and ON/OFF switch.

Note: The wiring diagrams show earlier development configurations. The final prototype uses the Heart Rate Click (MAX30100) instead of the SEN0518, a bare FSR402 with a voltage divider, and a switched 5 V supply for the NeoPixel ring. The diagrams should not be treated as final assembly schematics.
ESP32 pin configuration
GPIO	Connection
GPIO5	FSR402 analog input
GPIO8	I²C SDA
GPIO9	I²C SCL
GPIO13	MOSFET driver
GPIO14	NeoPixel data
GPIO15	Touch sensor
GPIO16	MAX98357A DIN
GPIO17	MAX98357A BCLK
GPIO18	MAX98357A LRC


5. Embedded software
The firmware is written in C++ using Arduino IDE. It reads sensor values, processes exercise inputs, controls the feedback components and sends data to the dashboard using Wi-Fi and HTTP.

Firmware: [SmartStone_V3.ino](SmartStone_V3.ino)
Audio files
The following WAV files provide movement instructions:
- [move_up.wav](move_up.wav)
- [move_down.wav](move_down.wav)
- [move_left.wav](move_left.wav)
- [move_right.wav](move_right.wav)
The files are stored in the ESP32 LittleFS filesystem for playback through the MAX98357A amplifier and speaker.
6. Web dashboard
<p align="center">
  <img src="Dashboard.jpeg" alt="SmartStone web dashboard" width="900">
</p>The dashboard displays device connection status, live sensor readings, exercise activity, wellness measurements and recorded session history. It provides a way to monitor SmartStone activity and review collected data.
7. Mechanical design
SmartStone uses an ergonomic, egg-shaped enclosure designed for comfortable one-handed use. The internal design is divided into four layers for sensors, the ESP32, feedback components and the power system. Dedicated component holders, screw connections and wiring passages are included in the enclosure design to improve stability and assembly.
8. Project team
Team member	Contributions
Anass	Component testing, embedded circuits, wiring, coding, 3D printing support, assembly and soldering.
Madushan	Embedded connections, coding, temperature sensor testing, assembly and soldering.
Seonmi	Heart rate sensor testing and 3D printing.
Nelson	SmartStone firmware development and force sensor testing.
Ahmed	Dashboard development and testing of the battery, battery monitor and charger.


SmartStone is an educational wellness and exercise prototype developed at Savonia University of Applied Sciences. It is not a medical device, and its measurements are not intended for clinical use.
