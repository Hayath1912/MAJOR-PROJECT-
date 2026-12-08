# EcoHoods-ML — Phase 1 Software Development

AI-assisted demand-controlled kitchen ventilation system using a **fixed three-sensor architecture**:

1. **DHT11** — Temperature (`°C`) and relative humidity (`%`)
2. **MQ-135** — Gas-sensitive analog response (`0–1023`, uncalibrated raw ADC)
3. **GP2Y1010AU0F** — Optical dust sensor response (`0–1023` raw ADC and `gp2y1010_relative_dust_index`)

Controller: **ESP32** · Communication: **USB Serial (115200 baud)** · Fan & Driver: **12V DC exhaust fan** + **L298N** (pending electrical compatibility verification before physical actuation).

> **DEVELOPMENT DATA NOTICE:** `dataset/raw/EcoHoods_Three_Sensor_Final_Scope_Starter.csv` contains `SYNTHETIC_PLACEHOLDER` readings for software pipeline development only. Model accuracy on this dataset must never be represented as validated real-world sensor performance.

---

## Project Structure

```text
EcoHoods-ML/
├── dataset/
│   ├── raw/EcoHoods_Three_Sensor_Final_Scope_Starter.csv
│   └── processed/
├── models/
├── notebooks/
├── src/
│   ├── data_loader.py
│   ├── preprocessing.py
│   ├── feature_engineering.py
│   ├── train_model.py
│   ├── evaluate_model.py
│   ├── prediction.py
│   ├── ventilation_control.py
│   └── serial_communication.py
├── dashboard/
│   └── app.py
├── esp32/
│   └── ecohoods_controller.ino
├── results/
├── tests/
├── requirements.txt
└── README.md
```

---

## Machine Learning & Control Pipeline

- **Input Features (5):**
  - `temperature_c`
  - `humidity_percent`
  - `mq135_analog_raw_0_1023`
  - `gp2y1010_analog_raw_0_1023`
  - `gp2y1010_relative_dust_index`
- **Target Classes (5):** `Idle`, `Low`, `Medium`, `High`, `Very High`
- **Algorithm:** `RandomForestClassifier` (Scikit-learn) with leakage-free stratified train/test splitting before fitting imputer/scaler transformers.
- **Decoupled Ventilation Control:**
  - Reference activity scores: `Idle=0.10`, `Low=0.30`, `Medium=0.55`, `High=0.75`, `Very High=0.95`
  - Formula: `Fan Demand (%) = 30 + Activity Score × 70` (range `30%–100%`)
  - *Note: Requested fan demand percentage is a reference command only and does not equal actual fan RPM or measured airflow.*

---

## Quick Start

```bash
# 1. Install dependencies
pip install -r requirements.txt

# 2. Run unit & integration tests
pytest -v

# 3. Train & evaluate the baseline Random Forest model
python -m src.train_model
python -m src.evaluate_model

# 4. Launch the Interactive 3D Digital Twin & FastAPI Backend (http://127.0.0.1:8000)
cd frontend && npm install && npm run build && cd ..
python -m src.api_server

# 5. Or launch the original Streamlit dashboard (Simulation Mode & Live USB Serial Mode)
streamlit run dashboard/app.py
```

---

## Hardware Safety Before Physical Fan Actuation

1. Confirm rated voltage (`12V DC`) and stall/running current of the actual exhaust fan against the `L298N` driver limits (`2A` continuous per bridge, thermal dissipation, and flyback protection).
2. Never connect `12V` rails to any `3.3V` ESP32 GPIO pin.
3. Verify `MQ-135` and `GP2Y1010AU0F` analog output voltage dividers do not exceed `3.3V` on ESP32 ADC pins.
4. Keep `ENABLE_FAN_OUTPUT = 0` in `esp32/ecohoods_controller.ino` until bench electrical verification passes.
