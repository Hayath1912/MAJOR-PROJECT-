"""Tests for the EcoHoods simulation engine, digital twin state, and FastAPI backend."""

from fastapi.testclient import TestClient

from src.digital_twin_state import EcoHoodsDigitalTwinState
from src.simulation_engine import BASELINE_STATE, EnvironmentalSimulationEngine
from src.api_server import app


def test_simulation_engine_rise_and_cooldown() -> None:
    engine = EnvironmentalSimulationEngine()
    baseline = engine.get_readings()
    assert baseline["temperature_c"] == BASELINE_STATE["temperature_c"]
    assert baseline["gp2y1010_analog_raw_0_1023"] == BASELINE_STATE["gp2y1010_analog_raw_0_1023"]

    # Turn stove ON with high cooking & smoke intensity
    engine.set_controls(stove_on=True, cooking_intensity=95.0, smoke_intensity=90.0, time_speed=2.0)
    for _ in range(25):
        readings = engine.step(dt_seconds=1.0, fan_demand_percent=40.0)

    assert readings["temperature_c"] > baseline["temperature_c"] + 4.0
    assert readings["humidity_percent"] > baseline["humidity_percent"] + 6.0
    assert readings["mq135_analog_raw_0_1023"] > baseline["mq135_analog_raw_0_1023"] + 250.0
    assert readings["gp2y1010_relative_dust_index"] > 45.0
    # GP2Y1010AU0F raw attenuation matches negative correlation in starter CSV
    assert readings["gp2y1010_analog_raw_0_1023"] < baseline["gp2y1010_analog_raw_0_1023"] - 200.0

    # Turn stove OFF and ventilate at high fan demand
    engine.set_controls(stove_on=False, cooking_intensity=0.0, smoke_intensity=0.0, time_speed=2.0)
    for _ in range(45):
        cooled = engine.step(dt_seconds=1.0, fan_demand_percent=96.5)

    assert cooled["temperature_c"] < readings["temperature_c"] - 3.0
    assert cooled["mq135_analog_raw_0_1023"] < readings["mq135_analog_raw_0_1023"] - 250.0
    assert cooled["gp2y1010_relative_dust_index"] < 20.0


def test_digital_twin_state_modes_and_rf_linkage() -> None:
    state = EcoHoodsDigitalTwinState()
    snap_init = state.get_snapshot()
    assert snap_init["mode"] == "manual"
    assert snap_init["data_label"] == "SIMULATED SENSOR DATA"
    assert snap_init["hardware_status"]["physical_fan_actuation_enabled"] is False
    assert snap_init["prediction"]["predicted_activity"] == "Idle"
    assert snap_init["ventilation"]["fan_demand_percent"] == 37.0

    # Switch to live mode -> controls update must raise RuntimeError
    state.set_mode("live")
    snap_live = state.get_snapshot()
    assert snap_live["mode"] == "live"
    assert snap_live["data_label"] == "LIVE HARDWARE TELEMETRY"

    try:
        state.update_controls(stove_on=True)
        raised = False
    except RuntimeError:
        raised = True
    assert raised is True

    # Switch back to manual and reset
    state.set_mode("manual")
    state.reset()
    snap_reset = state.get_snapshot()
    assert snap_reset["prediction"]["predicted_activity"] == "Idle"


def test_fastapi_endpoints_end_to_end() -> None:
    client = TestClient(app)

    res_health = client.get("/api/health")
    assert res_health.status_code == 200
    assert res_health.json()["model_loaded"] is True

    res_reset = client.post("/api/sim/reset")
    assert res_reset.status_code == 200
    assert res_reset.json()["prediction"]["predicted_activity"] == "Idle"

    res_ctrl = client.post(
        "/api/sim/controls",
        json={"stove_on": True, "cooking_intensity": 96, "smoke_intensity": 94, "time_speed": 4},
    )
    assert res_ctrl.status_code == 200

    snap = None
    for _ in range(18):
        step_res = client.post("/api/sim/step", json={"dt_seconds": 1.0})
        assert step_res.status_code == 200
        snap = step_res.json()

    assert snap is not None
    assert snap["prediction"]["predicted_activity"] in {"High", "Very High"}
    assert snap["ventilation"]["fan_demand_percent"] >= 82.5

    res_model = client.get("/api/model/info")
    assert res_model.status_code == 200
    model_json = res_model.json()
    assert model_json["is_synthetic_placeholder"] is True
    assert "metrics" in model_json["evaluation"]

    res_fw = client.get("/api/firmware")
    assert res_fw.status_code == 200
    fw_json = res_fw.json()
    assert fw_json["actuation_enabled"] is False
    assert "DHT_PIN" in fw_json["code"]

    res_ports = client.get("/api/serial/ports")
    assert res_ports.status_code == 200
    assert "ports" in res_ports.json()

    # Reset back cleanly after test
    client.post("/api/sim/reset")
