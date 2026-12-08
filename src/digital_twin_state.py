"""Centralized digital twin state coordinator connecting simulation, ML inference, control, and ESP32 serial."""

import datetime
import json
import logging
import threading
import time
from collections import deque
from pathlib import Path
from typing import Any, Deque, Dict, List, Optional

from src import (
    DEFAULT_MODEL_PATH,
    DEFAULT_RESULTS_DIR,
    FEATURE_COLUMNS,
    PROJECT_ROOT,
    SYNTHETIC_LIMITATION_NOTICE,
)
from src.prediction import EcoHoodsPredictor
from src.serial_communication import ESP32SerialClient, list_available_serial_ports
from src.simulation_engine import EnvironmentalSimulationEngine, SIMULATION_DISCLAIMER
from src.ventilation_control import calculate_fan_demand

logger = logging.getLogger(__name__)

VALID_MODES = ("manual", "auto", "live")


class EcoHoodsDigitalTwinState:
    """Single source of truth for the EcoHoods 3D kitchen, hardware lab, AI engine, and analytics."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self.mode: str = "manual"
        self.auto_phase: str = "Manual Control"

        if not DEFAULT_MODEL_PATH.exists():
            from src.train_model import train_random_forest

            train_random_forest()
        self.predictor = EcoHoodsPredictor(DEFAULT_MODEL_PATH)

        self.sim = EnvironmentalSimulationEngine()
        self.serial_client: Optional[ESP32SerialClient] = None
        self.serial_error: Optional[str] = None
        self.physical_fan_actuation_enabled: bool = False

        self.history: Deque[Dict[str, Any]] = deque(maxlen=120)
        self.prediction_history: Deque[Dict[str, Any]] = deque(maxlen=40)

        self.latest_readings: Dict[str, float] = self.sim.get_readings()
        self.latest_prediction: Dict[str, Any] = {}
        self.latest_ventilation: Dict[str, Any] = {}
        self.last_inference_ms: float = 0.0
        self.last_updated_iso: str = ""

        # Run initial baseline inference so dashboard has coherent initial state
        self._run_inference_locked(self.latest_readings, record_history=True)

    def _run_inference_locked(
        self, readings: Dict[str, float], record_history: bool = True
    ) -> None:
        t0 = time.perf_counter()
        pred = self.predictor.predict_one(readings)
        self.last_inference_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        vent = calculate_fan_demand(pred["predicted_activity"])

        self.latest_readings = dict(readings)
        self.latest_prediction = pred
        self.latest_ventilation = vent
        self.last_updated_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()

        if record_history:
            point = {
                "t": round(self.sim.elapsed_seconds, 1),
                "timestamp": self.last_updated_iso,
                **readings,
                "predicted_activity": pred["predicted_activity"],
                "activity_score": vent["activity_score"],
                "fan_demand_percent": vent["fan_demand_percent"],
            }
            self.history.append(point)

            if (
                not self.prediction_history
                or self.prediction_history[0]["predicted_activity"] != pred["predicted_activity"]
                or len(self.prediction_history) == 0
            ):
                self.prediction_history.appendleft(
                    {
                        "timestamp": self.last_updated_iso,
                        "t": point["t"],
                        "predicted_activity": pred["predicted_activity"],
                        "confidence": max(pred["class_probabilities"].values()),
                        "fan_demand_percent": vent["fan_demand_percent"],
                        "mode": self.mode,
                    }
                )

    def set_mode(self, mode: str) -> Dict[str, Any]:
        """Switch deliberately between 'manual', 'auto', and 'live' hardware modes."""
        if mode not in VALID_MODES:
            raise ValueError(f"Unsupported mode '{mode}'. Must be one of {VALID_MODES}.")
        with self._lock:
            prev_mode = self.mode
            self.mode = mode
            self.serial_error = None
            if mode in ("manual", "auto"):
                if mode == "auto" and prev_mode != "auto":
                    self.sim.reset()
                    self.history.clear()
                    self.prediction_history.clear()
                self.auto_phase = (
                    self.sim.apply_automatic_schedule()["phase"]
                    if mode == "auto"
                    else "Manual Control"
                )
                self._run_inference_locked(self.sim.get_readings(), record_history=True)
            else:
                self.auto_phase = "Live ESP32 USB Serial"
            return self.get_snapshot_locked()

    def update_controls(
        self,
        stove_on: Optional[bool] = None,
        cooking_intensity: Optional[float] = None,
        smoke_intensity: Optional[float] = None,
        time_speed: Optional[float] = None,
    ) -> Dict[str, Any]:
        """Update stove and simulation controls in manual/auto simulation mode."""
        with self._lock:
            if self.mode == "live":
                raise RuntimeError("Cannot apply virtual stove controls while in Live Hardware mode.")
            self.sim.set_controls(
                stove_on=self.sim.stove_on if stove_on is None else stove_on,
                cooking_intensity=(
                    self.sim.cooking_intensity if cooking_intensity is None else cooking_intensity
                ),
                smoke_intensity=(
                    self.sim.smoke_intensity if smoke_intensity is None else smoke_intensity
                ),
                time_speed=self.sim.time_speed if time_speed is None else time_speed,
            )
            return self.get_snapshot_locked()

    def step(
        self,
        dt_seconds: float = 0.5,
        sync_mode: Optional[str] = None,
        sync_controls: Optional[Dict[str, Any]] = None,
        sync_sensors: Optional[Dict[str, float]] = None,
    ) -> Dict[str, Any]:
        """Advance simulation (manual/auto) or poll live ESP32 serial packet (live mode)."""
        with self._lock:
            # Stateless-resilient handoff for serverless cold starts: restore client state
            # only if this worker instance is still at clean initial baseline (elapsed == 0).
            if (
                self.sim.elapsed_seconds == 0.0
                and sync_mode in ("manual", "auto")
                and sync_controls is not None
                and (
                    float(sync_controls.get("elapsed_seconds", 0.0)) > 0.0
                    or bool(sync_controls.get("stove_on", False))
                )
            ):
                self.mode = sync_mode
                self.sim.elapsed_seconds = max(0.0, float(sync_controls.get("elapsed_seconds", 0.0)))
                self.sim.set_controls(
                    stove_on=bool(sync_controls.get("stove_on", False)),
                    cooking_intensity=float(sync_controls.get("cooking_intensity", 0.0)),
                    smoke_intensity=float(sync_controls.get("smoke_intensity", 0.0)),
                    time_speed=float(sync_controls.get("time_speed", 1.0)),
                )
                if sync_sensors:
                    for key in self.sim.state:
                        if key in sync_sensors and sync_sensors[key] is not None:
                            self.sim.state[key] = float(sync_sensors[key])

            if self.mode == "live":
                return self._step_live_locked()

            if self.mode == "auto":
                sched = self.sim.apply_automatic_schedule()
                self.auto_phase = str(sched["phase"])
            else:
                self.auto_phase = "Manual Control"

            fan_pct = float(self.latest_ventilation.get("fan_demand_percent", 37.0))
            readings = self.sim.step(dt_seconds=dt_seconds, fan_demand_percent=fan_pct)
            self._run_inference_locked(readings, record_history=True)
            return self.get_snapshot_locked()

    def _step_live_locked(self) -> Dict[str, Any]:
        if not self.serial_client or not self.serial_client.is_connected:
            self.serial_error = "ESP32 USB serial is not connected."
            return self.get_snapshot_locked()

        try:
            packet = self.serial_client.read_telemetry()
            if packet and packet.get("type") == "telemetry":
                readings = {col: float(packet[col]) for col in FEATURE_COLUMNS}
                self._run_inference_locked(readings, record_history=True)
                self.serial_error = None
                # Physical fan actuation stays disabled until electrical verification
                if self.physical_fan_actuation_enabled:
                    self.serial_client.send_fan_command(
                        self.latest_ventilation["fan_demand_percent"]
                    )
        except Exception as exc:
            self.serial_error = str(exc)
            logger.warning("Live serial read error: %s", exc)
        return self.get_snapshot_locked()

    def reset(self) -> Dict[str, Any]:
        """Reset simulation state, clear history buffers, and run baseline inference."""
        with self._lock:
            self.history.clear()
            self.prediction_history.clear()
            readings = self.sim.reset()
            self.auto_phase = "Manual Control" if self.mode == "manual" else "Ambient Baseline (Stove OFF)"
            self._run_inference_locked(readings, record_history=True)
            return self.get_snapshot_locked()

    def connect_serial(self, port: str, baudrate: int = 115200) -> Dict[str, Any]:
        """Connect to a physical ESP32 over USB serial."""
        with self._lock:
            if self.serial_client and self.serial_client.is_connected:
                self.serial_client.disconnect()
            client = ESP32SerialClient(port=port, baudrate=baudrate)
            client.connect()
            self.serial_client = client
            self.serial_error = None
            return self.get_snapshot_locked()

    def disconnect_serial(self) -> Dict[str, Any]:
        """Disconnect active USB serial client safely."""
        with self._lock:
            if self.serial_client:
                self.serial_client.disconnect()
                self.serial_client = None
            return self.get_snapshot_locked()

    def get_model_and_evaluation_info(self) -> Dict[str, Any]:
        """Return saved Random Forest metadata and real evaluation metrics from disk."""
        eval_file = DEFAULT_RESULTS_DIR / "evaluation_report.json"
        eval_data: Dict[str, Any] = {}
        if eval_file.exists():
            with open(eval_file, "r", encoding="utf-8") as f:
                eval_data = json.load(f)

        return {
            "model_filename": DEFAULT_MODEL_PATH.name,
            "model_path": str(DEFAULT_MODEL_PATH),
            "model_type": self.predictor.artifact.get("model_type", "RandomForestClassifier"),
            "feature_columns": list(FEATURE_COLUMNS),
            "hyperparameters": self.predictor.artifact.get("hyperparameters", {}),
            "preprocessing": self.predictor.artifact.get("preprocessing_metadata", {}),
            "is_synthetic_placeholder": self.predictor.is_synthetic_placeholder,
            "limitation_notice": self.predictor.limitation_notice or SYNTHETIC_LIMITATION_NOTICE,
            "evaluation": eval_data,
        }

    def get_firmware_source(self) -> Dict[str, Any]:
        """Read the real esp32/ecohoods_controller.ino source file."""
        ino_path = PROJECT_ROOT / "esp32" / "ecohoods_controller.ino"
        if not ino_path.exists():
            raise FileNotFoundError(f"Firmware file not found at {ino_path}")
        code = ino_path.read_text(encoding="utf-8")
        return {
            "filename": "esp32/ecohoods_controller.ino",
            "line_count": len(code.splitlines()),
            "uploaded_to_hardware": False,
            "actuation_enabled": False,
            "code": code,
        }

    def get_snapshot(self) -> Dict[str, Any]:
        with self._lock:
            return self.get_snapshot_locked()

    def get_snapshot_locked(self) -> Dict[str, Any]:
        is_live = self.mode == "live"
        serial_connected = bool(self.serial_client and self.serial_client.is_connected)
        return {
            "mode": self.mode,
            "data_label": "LIVE HARDWARE TELEMETRY" if is_live else "SIMULATED SENSOR DATA",
            "is_simulated": not is_live,
            "simulation_disclaimer": SIMULATION_DISCLAIMER,
            "auto_phase": self.auto_phase,
            "controls": {
                "stove_on": self.sim.stove_on,
                "cooking_intensity": self.sim.cooking_intensity,
                "smoke_intensity": self.sim.smoke_intensity,
                "time_speed": self.sim.time_speed,
                "elapsed_seconds": round(self.sim.elapsed_seconds, 1),
            },
            "sensors": self.latest_readings,
            "prediction": self.latest_prediction,
            "ventilation": self.latest_ventilation,
            "model_status": {
                "loaded": True,
                "model_filename": DEFAULT_MODEL_PATH.name,
                "feature_columns": list(FEATURE_COLUMNS),
                "last_inference_ms": self.last_inference_ms,
                "last_updated_iso": self.last_updated_iso,
                "is_synthetic_trained": self.predictor.is_synthetic_placeholder,
                "limitation_notice": self.predictor.limitation_notice,
            },
            "hardware_status": {
                "serial_connected": serial_connected,
                "serial_port": self.serial_client.port if self.serial_client else None,
                "serial_error": self.serial_error,
                "physical_fan_actuation_enabled": self.physical_fan_actuation_enabled,
                "available_ports": list_available_serial_ports(),
            },
            "history": list(self.history),
            "prediction_history": list(self.prediction_history),
        }
