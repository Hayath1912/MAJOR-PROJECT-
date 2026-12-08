"""EcoHoods Phase 1 Streamlit Dashboard.

Supports two operating modes:
1. Simulation Mode — Reads the synthetic starter CSV (clearly labeled SIMULATED DATA).
2. Live Mode — Receives real ESP32 telemetry over USB serial.
"""

import json
import sys
from pathlib import Path
from typing import Dict

import pandas as pd
import streamlit as st

PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from src import (  # noqa: E402
    ACTIVITY_CLASSES,
    DEFAULT_MODEL_PATH,
    DEFAULT_RAW_DATASET_PATH,
    DEFAULT_RESULTS_DIR,
    FEATURE_COLUMNS,
    SYNTHETIC_LIMITATION_NOTICE,
)
from src.data_loader import load_sensor_dataset, validate_dataset_schema  # noqa: E402
from src.prediction import EcoHoodsPredictor  # noqa: E402
from src.serial_communication import (  # noqa: E402
    ESP32SerialClient,
    list_available_serial_ports,
)
from src.train_model import train_random_forest  # noqa: E402
from src.ventilation_control import (  # noqa: E402
    FAN_CONTROL_DISCLAIMER,
    calculate_fan_demand,
)


st.set_page_config(
    page_title="EcoHoods ML Studio — Phase 1",
    page_icon="🌿",
    layout="wide",
)


@st.cache_resource
def load_predictor(model_path: str) -> EcoHoodsPredictor:
    return EcoHoodsPredictor(model_path)


def ensure_baseline_model() -> EcoHoodsPredictor:
    if not DEFAULT_MODEL_PATH.exists():
        train_random_forest()
    return load_predictor(str(DEFAULT_MODEL_PATH))


def init_session_state() -> None:
    if "history" not in st.session_state:
        st.session_state.history = []
    if "sim_index" not in st.session_state:
        st.session_state.sim_index = 0
    if "serial_client" not in st.session_state:
        st.session_state.serial_client = None
    if "serial_connected" not in st.session_state:
        st.session_state.serial_connected = False


def append_history(reading: Dict[str, float], activity: str, score: float, fan_pct: float) -> None:
    entry = {
        "step": len(st.session_state.history) + 1,
        "temperature_c": reading["temperature_c"],
        "humidity_percent": reading["humidity_percent"],
        "mq135_analog_raw_0_1023": reading["mq135_analog_raw_0_1023"],
        "gp2y1010_analog_raw_0_1023": reading["gp2y1010_analog_raw_0_1023"],
        "gp2y1010_relative_dust_index": reading["gp2y1010_relative_dust_index"],
        "predicted_activity": activity,
        "activity_score": score,
        "fan_demand_percent": fan_pct,
    }
    st.session_state.history.append(entry)
    if len(st.session_state.history) > 100:
        st.session_state.history.pop(0)


def render_sensor_and_control_panel(reading: Dict[str, float], predictor: EcoHoodsPredictor) -> None:
    pred = predictor.predict_one(reading)
    vent = calculate_fan_demand(pred["predicted_activity"])

    append_history(
        reading,
        pred["predicted_activity"],
        vent["activity_score"],
        vent["fan_demand_percent"],
    )

    st.subheader("Current Sensor Readings (3-Sensor Scope)")
    c1, c2, c3, c4, c5 = st.columns(5)
    c1.metric("Temperature (DHT11)", f"{reading['temperature_c']:.2f} °C")
    c2.metric("Humidity (DHT11)", f"{reading['humidity_percent']:.2f} %")
    c3.metric("MQ-135 Raw (0–1023)", f"{int(round(reading['mq135_analog_raw_0_1023']))}")
    c4.metric("GP2Y1010 Raw (0–1023)", f"{int(round(reading['gp2y1010_analog_raw_0_1023']))}")
    c5.metric("Dust Index (GP2Y1010)", f"{reading['gp2y1010_relative_dust_index']:.2f}")

    st.divider()
    st.subheader("Random Forest Activity Prediction & Decoupled Ventilation Demand")
    p1, p2, p3 = st.columns(3)
    p1.metric("Predicted Activity Category", pred["predicted_activity"])
    p2.metric("Reference Activity Score", f"{vent['activity_score']:.2f}")
    p3.metric("Fan Demand Command", f"{vent['fan_demand_percent']:.1f} %")

    st.caption(FAN_CONTROL_DISCLAIMER)

    prob_df = pd.DataFrame(
        {
            "Activity Class": ACTIVITY_CLASSES,
            "Probability": [pred["class_probabilities"].get(c, 0.0) for c in ACTIVITY_CLASSES],
        }
    ).set_index("Activity Class")
    st.bar_chart(prob_df)


def render_history_charts() -> None:
    st.subheader("Historical Sensor Graphs")
    if not st.session_state.history:
        st.info("No telemetry samples recorded yet. Step through a sample or read from ESP32.")
        return

    hist_df = pd.DataFrame(st.session_state.history).set_index("step")
    col_a, col_b = st.columns(2)
    with col_a:
        st.caption("DHT11 Temperature (°C) & Humidity (%)")
        st.line_chart(hist_df[["temperature_c", "humidity_percent"]])
    with col_b:
        st.caption("MQ-135 & GP2Y1010AU0F Raw Analog Responses (0–1023)")
        st.line_chart(hist_df[["mq135_analog_raw_0_1023", "gp2y1010_analog_raw_0_1023"]])

    col_c, col_d = st.columns(2)
    with col_c:
        st.caption("GP2Y1010AU0F Relative Dust-Response Index")
        st.line_chart(hist_df[["gp2y1010_relative_dust_index"]])
    with col_d:
        st.caption("Reference Fan Demand Command (%) — Not Measured Airflow")
        st.line_chart(hist_df[["fan_demand_percent"]])


def render_evaluation_section() -> None:
    st.subheader("Model Evaluation Results (Held-Out Test Set)")
    eval_json_path = DEFAULT_RESULTS_DIR / "evaluation_report.json"
    cm_img_path = DEFAULT_RESULTS_DIR / "confusion_matrix.png"

    if not eval_json_path.exists():
        st.warning("Evaluation report not generated yet. Click 'Retrain Baseline Model' in the sidebar.")
        return

    with open(eval_json_path, "r", encoding="utf-8") as f:
        ev = json.load(f)

    if ev.get("is_synthetic_placeholder", True):
        st.warning(f"SIMULATED DATA LIMITATION: {ev.get('limitation_notice', SYNTHETIC_LIMITATION_NOTICE)}")

    m = ev["metrics"]
    m1, m2, m3, m4 = st.columns(4)
    m1.metric("Accuracy", f"{m['accuracy'] * 100:.1f}%")
    m2.metric("Balanced Accuracy", f"{m['balanced_accuracy'] * 100:.1f}%")
    m3.metric("Macro F1-Score", f"{m['f1_macro'] * 100:.1f}%")
    m4.metric("Weighted F1-Score", f"{m['f1_weighted'] * 100:.1f}%")

    col_cm, col_rep = st.columns(2)
    with col_cm:
        if cm_img_path.exists():
            st.image(str(cm_img_path), caption="5x5 Confusion Matrix (Simulated Development Split)")
        else:
            cm_df = pd.DataFrame(ev["confusion_matrix"], index=ACTIVITY_CLASSES, columns=ACTIVITY_CLASSES)
            st.dataframe(cm_df)

    with col_rep:
        st.caption("Per-Class Classification Report")
        rep_df = pd.DataFrame(ev["classification_report"]).transpose()
        st.dataframe(rep_df, use_container_width=True)
        st.caption("Random Forest Feature Importances")
        fi_df = pd.DataFrame.from_dict(ev.get("feature_importances", {}), orient="index", columns=["Importance"])
        st.bar_chart(fi_df)


def main() -> None:
    init_session_state()
    predictor = ensure_baseline_model()

    st.title("EcoHoods — AI-Assisted Demand-Controlled Kitchen Ventilation")
    st.caption(
        "Fixed Phase 1 Hardware Scope: DHT11 (Temp/Humidity) · MQ-135 (Raw Analog) · "
        "GP2Y1010AU0F (Dust Raw & Index) · ESP32 · 12V DC Fan + L298N (Pending Electrical Verification)"
    )

    # Sidebar: Mode & System Connection Status
    with st.sidebar:
        st.header("System Controls")
        mode = st.radio(
            "Operating Mode",
            ["Simulation Mode (Synthetic CSV)", "Live Mode (ESP32 USB Serial)"],
        )

        st.subheader("System Connection Status")
        is_live = mode.startswith("Live")
        if is_live and st.session_state.serial_connected:
            st.success("ESP32 USB Serial: CONNECTED")
        elif is_live:
            st.warning("ESP32 USB Serial: DISCONNECTED")
        else:
            st.info("Simulation Mode Active (No Hardware Required)")

        st.divider()
        if st.button("Retrain Baseline Random Forest"):
            train_random_forest()
            load_predictor.clear()
            st.success("Model retrained and saved.")
            st.rerun()

        if st.button("Clear Telemetry History"):
            st.session_state.history = []
            st.rerun()

    # Main Content by Mode
    if mode.startswith("Simulation"):
        st.error(
            "SIMULATED DATA — Reads `EcoHoods_Three_Sensor_Final_Scope_Starter.csv` "
            "(SYNTHETIC_PLACEHOLDER). Not collected from physical sensors."
        )
        df = load_sensor_dataset(DEFAULT_RAW_DATASET_PATH, validate=True)
        _, _, diag = validate_dataset_schema(df)

        tab_sim, tab_manual, tab_eval = st.tabs(
            ["Dataset Replay", "Manual Sensor Test", "Model Evaluation"]
        )

        with tab_sim:
            col_ctrl1, col_ctrl2, col_ctrl3 = st.columns([1, 1, 2])
            if col_ctrl1.button("Next CSV Sample"):
                st.session_state.sim_index = (st.session_state.sim_index + 1) % len(df)
            if col_ctrl2.button("Reset to Sample #1"):
                st.session_state.sim_index = 0
            selected_idx = col_ctrl3.slider(
                "Select Row Index", 0, len(df) - 1, st.session_state.sim_index
            )
            st.session_state.sim_index = selected_idx

            row = df.iloc[selected_idx]
            st.info(
                f"Sample #{int(row.get('sample_id', selected_idx + 1))} · "
                f"Ground Truth (Synthetic): **{row['activity_label']}** · "
                f"Source: `{row.get('data_source', 'SYNTHETIC_PLACEHOLDER')}`"
            )
            reading = {col: float(row[col]) for col in FEATURE_COLUMNS}
            render_sensor_and_control_panel(reading, predictor)
            render_history_charts()

        with tab_manual:
            st.caption("Test custom sensor inputs through the trained Scikit-learn pipeline.")
            m_col1, m_col2 = st.columns(2)
            t_c = m_col1.number_input("Temperature (°C)", min_value=-10.0, max_value=80.0, value=28.0, step=0.5)
            rh = m_col1.number_input("Humidity (%)", min_value=0.0, max_value=100.0, value=52.0, step=1.0)
            mq = m_col2.number_input("MQ-135 Raw (0–1023)", min_value=0, max_value=1023, value=480, step=10)
            dust_raw = m_col2.number_input("GP2Y1010 Raw (0–1023)", min_value=0, max_value=1023, value=620, step=10)
            dust_idx = st.slider("GP2Y1010 Relative Dust Index", min_value=0.0, max_value=150.0, value=35.0, step=0.5)

            if st.button("Predict & Calculate Fan Demand", type="primary"):
                manual_reading = {
                    "temperature_c": float(t_c),
                    "humidity_percent": float(rh),
                    "mq135_analog_raw_0_1023": float(mq),
                    "gp2y1010_analog_raw_0_1023": float(dust_raw),
                    "gp2y1010_relative_dust_index": float(dust_idx),
                }
                render_sensor_and_control_panel(manual_reading, predictor)

        with tab_eval:
            st.caption(f"Dataset Summary: {diag['total_rows']} rows across {diag['class_counts']}")
            render_evaluation_section()

    else:
        st.info("LIVE MODE — Expects ESP32 USB Serial JSON telemetry at 115200 baud.")
        ports = list_available_serial_ports()
        port_options = [p["device"] for p in ports]

        col_p1, col_p2, col_p3 = st.columns([2, 1, 1])
        chosen_port = col_p1.selectbox(
            "Detected USB Serial Port",
            options=port_options if port_options else ["No serial ports detected"],
        )
        baud = col_p2.number_input("Baud Rate", value=115200, step=9600)

        if col_p3.button("Connect" if not st.session_state.serial_connected else "Disconnect"):
            if st.session_state.serial_connected and st.session_state.serial_client:
                st.session_state.serial_client.disconnect()
                st.session_state.serial_connected = False
            elif port_options:
                try:
                    client = ESP32SerialClient(chosen_port, baudrate=int(baud))
                    client.connect()
                    st.session_state.serial_client = client
                    st.session_state.serial_connected = True
                except Exception as exc:
                    st.error(f"Failed to open {chosen_port}: {exc}")

        if st.session_state.serial_connected and st.session_state.serial_client:
            if st.button("Read Next Live Packet"):
                packet = st.session_state.serial_client.read_telemetry()
                if packet and packet.get("type") == "telemetry":
                    reading = {col: float(packet[col]) for col in FEATURE_COLUMNS}
                    render_sensor_and_control_panel(reading, predictor)
                    vent = calculate_fan_demand(predictor.predict_one(reading)["predicted_activity"])
                    st.session_state.serial_client.send_fan_command(vent["fan_demand_percent"])
                else:
                    st.warning("No valid telemetry packet received yet.")
            render_history_charts()
        else:
            st.warning(
                "Connect an ESP32 programmed with `esp32/ecohoods_controller.ino` over USB to stream live readings."
            )
            render_evaluation_section()


if __name__ == "__main__":
    main()
