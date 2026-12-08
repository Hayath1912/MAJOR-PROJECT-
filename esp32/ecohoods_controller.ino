/*
  EcoHoods Phase 1 — ESP32 Three-Sensor Controller Sketch
  Target MCU: ESP32 DevKit V1 / ESP32-WROOM-32

  FIXED THREE-SENSOR HARDWARE SCOPE:
    1. DHT11        — Temperature (°C) and Relative Humidity (%)
    2. MQ-135       — Gas-sensitive analog response (scaled 0–1023 for model consistency)
    3. GP2Y1010AU0F — Optical dust sensor response (raw 0–1023 and relative dust index)

  COMMUNICATION:
    - USB Serial at 115200 baud between ESP32 and laptop Python dashboard.
    - Emits one JSON telemetry packet every 2000 ms.
    - Receives commands of the form: FAN=30 ... FAN=100

  SAFETY & HARDWARE COMPATIBILITY NOTICE:
    1. All GPIO pins below are CONFIGURABLE constants — verify your physical wiring
       before flashing.
    2. ESP32 ADC pins are 3.3V max (12-bit 0–4095). MQ-135 and GP2Y1010AU0F analog
       outputs typically swing up to 5V; use appropriate voltage dividers before
       connecting to ESP32 ADC pins!
    3. Never connect 12V fan power rails to ESP32 pins.
    4. Physical motor driver output (L298N) is DISABLED by default
       (ENABLE_FAN_ACTUATION = 0) until the actual 12V DC exhaust fan current
       rating and L298N thermal/current compatibility are confirmed on the bench.
*/

#include <Arduino.h>
#include <DHT.h>
#include <math.h>
#include <stdlib.h>
#include <string.h>

// ============================================================================
// CONFIGURABLE GPIO PIN DEFINITIONS (Documented — Update for Your Wiring)
// ============================================================================
#define DHT_PIN               4    // Configurable digital GPIO for DHT11 DATA
#define DHT_TYPE              DHT11

#define MQ135_ADC_PIN         34   // Configurable ADC1 pin (input-only, 3.3V max!)
#define GP2Y1010_VO_PIN       35   // Configurable ADC1 pin for dust Vo (3.3V max!)
#define GP2Y1010_LED_PIN      25   // Configurable digital GPIO for dust IR LED pulse

// L298N Motor Driver Pins (Used ONLY when ENABLE_FAN_ACTUATION == 1)
#define ENABLE_FAN_ACTUATION  0    // Keep 0 until 12V fan & L298N compatibility verified!
#define L298N_ENA_PIN         26   // Configurable PWM output pin -> L298N ENA
#define L298N_IN1_PIN         27   // Configurable direction pin  -> L298N IN1
#define L298N_IN2_PIN         14   // Configurable direction pin  -> L298N IN2

// ============================================================================
// TIMING & CALIBRATION CONSTANTS
// ============================================================================
static const uint32_t SAMPLE_INTERVAL_MS = 2000;
static const uint16_t GP2Y_SAMPLING_US   = 280;
static const uint16_t GP2Y_DELTA_US      = 40;
static const uint16_t GP2Y_SLEEP_US      = 9680;

// Reference baseline ADC value (0-1023 scale) for relative dust index only
// (Not a calibrated PM2.5 reading).
static const float GP2Y_CLEAN_AIR_BASELINE_RAW = 830.0f;

DHT dht(DHT_PIN, DHT_TYPE);

float temperatureC = NAN;
float humidityPercent = NAN;
int mq135Raw0To1023 = 0;
int gp2y1010Raw0To1023 = 0;
float gp2y1010RelativeDustIndex = 0.0f;

int requestedFanCommandPct = 30;  // Reference command from laptop (30..100)
uint32_t lastSampleMs = 0;

char cmdBuffer[32];
size_t cmdLen = 0;

void applySafeFanOutput(int demandPct) {
#if ENABLE_FAN_ACTUATION
  // Enabled ONLY after confirming 12V fan stall/running current <= L298N limits
  digitalWrite(L298N_IN1_PIN, HIGH);
  digitalWrite(L298N_IN2_PIN, LOW);
  int pwmDuty = map(constrain(demandPct, 30, 100), 0, 100, 0, 255);
  ledcWrite(L298N_ENA_PIN, pwmDuty);
#else
  (void)demandPct; // Intentionally no physical motor output in Phase 1 software stage
#endif
}

void processSerialCommand(const char *cmd) {
  if (strncmp(cmd, "FAN=", 4) == 0) {
    int val = atoi(cmd + 4);
    requestedFanCommandPct = constrain(val, 30, 100);
    applySafeFanOutput(requestedFanCommandPct);
  }
}

void pollLaptopCommands() {
  while (Serial.available() > 0) {
    char c = (char)Serial.read();
    if (c == '\n' || c == '\r') {
      if (cmdLen > 0) {
        cmdBuffer[cmdLen] = '\0';
        processSerialCommand(cmdBuffer);
        cmdLen = 0;
      }
    } else if (cmdLen < sizeof(cmdBuffer) - 1) {
      cmdBuffer[cmdLen++] = c;
    } else {
      cmdLen = 0;
    }
  }
}

void sampleSensors() {
  // 1. DHT11
  float h = dht.readHumidity();
  float t = dht.readTemperature();
  if (!isnan(h) && !isnan(t)) {
    humidityPercent = h;
    temperatureC = t;
  }

  // 2. MQ-135 (ESP32 12-bit 0..4095 mapped to 0..1023 to match model feature scale)
  int mq12Bit = analogRead(MQ135_ADC_PIN);
  mq135Raw0To1023 = constrain(mq12Bit / 4, 0, 1023);

  // 3. GP2Y1010AU0F Optical Dust Sensor pulse sequence (Active-LOW LED drive if NPN/PNP matched)
  digitalWrite(GP2Y1010_LED_PIN, LOW);
  delayMicroseconds(GP2Y_SAMPLING_US);
  int dust12Bit = analogRead(GP2Y1010_VO_PIN);
  delayMicroseconds(GP2Y_DELTA_US);
  digitalWrite(GP2Y1010_LED_PIN, HIGH);
  delayMicroseconds(GP2Y_SLEEP_US);

  gp2y1010Raw0To1023 = constrain(dust12Bit / 4, 0, 1023);
  // Relative dust-response index derived from baseline deviation (not calibrated PM2.5)
  float diff = gp2y1010Raw0To1023 - GP2Y_CLEAN_AIR_BASELINE_RAW;
  gp2y1010RelativeDustIndex = diff > 0.0f ? (diff * 0.2f) : 0.0f;
}

void printFloatOrNull(float val, int decimals) {
  if (isnan(val) || isinf(val)) {
    Serial.print(F("null"));
  } else {
    Serial.print(val, decimals);
  }
}

void emitJsonTelemetry() {
  Serial.print(F("{\"type\":\"telemetry\",\"millis\":"));
  Serial.print(millis());
  Serial.print(F(",\"temperature_c\":"));
  printFloatOrNull(temperatureC, 2);
  Serial.print(F(",\"humidity_percent\":"));
  printFloatOrNull(humidityPercent, 2);
  Serial.print(F(",\"mq135_analog_raw_0_1023\":"));
  Serial.print(mq135Raw0To1023);
  Serial.print(F(",\"gp2y1010_analog_raw_0_1023\":"));
  Serial.print(gp2y1010Raw0To1023);
  Serial.print(F(",\"gp2y1010_relative_dust_index\":"));
  printFloatOrNull(gp2y1010RelativeDustIndex, 2);
  Serial.print(F(",\"suggested_fan_command_pct\":"));
  Serial.print(requestedFanCommandPct);
  Serial.print(F(",\"fan_actuation_enabled\":"));
  Serial.print(ENABLE_FAN_ACTUATION ? F("true") : F("false"));
  Serial.println(F("}"));
}

void setup() {
  Serial.begin(115200);
  delay(300);

  dht.begin();
  pinMode(GP2Y1010_LED_PIN, OUTPUT);
  digitalWrite(GP2Y1010_LED_PIN, HIGH);

#if ENABLE_FAN_ACTUATION
  pinMode(L298N_IN1_PIN, OUTPUT);
  pinMode(L298N_IN2_PIN, OUTPUT);
  ledcAttach(L298N_ENA_PIN, 25000, 8);
#endif

  Serial.println(F("{\"type\":\"status\",\"message\":\"EcoHoods 3-sensor controller initialized\"}"));
}

void loop() {
  pollLaptopCommands();

  uint32_t now = millis();
  if (now - lastSampleMs >= SAMPLE_INTERVAL_MS) {
    lastSampleMs = now;
    sampleSensors();
    emitJsonTelemetry();
  }
}
