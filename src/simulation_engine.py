"""Centralized illustrative environmental response engine for EcoHoods Digital Twin.

Scientific limitation notice:
- Generates SIMULATED SENSOR DATA only, never real physical measurements.
- MQ-135 raw analog values (0-1023) are not calibrated gas ppm and are not CO2-selective.
- GP2Y1010AU0F raw analog values and relative dust index are illustrative indicators only,
  not calibrated PM2.5 mass concentration measurements.
"""

from dataclasses import dataclass
import math
from typing import Dict


BASELINE_STATE: Dict[str, float] = {
    "temperature_c": 25.0,
    "humidity_percent": 45.0,
    "mq135_analog_raw_0_1023": 185.0,
    "gp2y1010_analog_raw_0_1023": 855.0,
    "gp2y1010_relative_dust_index": 10.0,
}

SIMULATION_DISCLAIMER = (
    "SIMULATED SENSOR DATA: Illustrative response curves aligned to synthetic development "
    "bounds only. Not validated real-world kitchen physics or calibrated measurements."
)


@dataclass
class SimulationConfig:
    """Configurable time constants (seconds) and illustrative response gains."""

    tau_temp_rise: float = 10.0
    tau_temp_cool: float = 14.0
    tau_humidity_rise: float = 8.0
    tau_humidity_cool: float = 12.0
    tau_gas_rise: float = 6.0
    tau_gas_clear: float = 10.0
    tau_dust_rise: float = 5.5
    tau_dust_clear: float = 9.0
    fan_extraction_gain: float = 0.14
    fan_clearing_speedup: float = 1.20


class EnvironmentalSimulationEngine:
    """Progressive first-order environmental simulator driven by stove & fan state."""

    def __init__(self, config: SimulationConfig = SimulationConfig()) -> None:
        self.config = config
        self.reset()

    def reset(self) -> Dict[str, float]:
        """Reset environmental state and elapsed timer to ambient kitchen baseline."""
        self.elapsed_seconds: float = 0.0
        self.stove_on: bool = False
        self.cooking_intensity: float = 0.0
        self.smoke_intensity: float = 0.0
        self.time_speed: float = 1.0
        self.state: Dict[str, float] = dict(BASELINE_STATE)
        return self.get_readings()

    def set_controls(
        self,
        stove_on: bool,
        cooking_intensity: float,
        smoke_intensity: float,
        time_speed: float = 1.0,
    ) -> None:
        """Update user stove and simulation speed controls safely within bounds."""
        self.stove_on = bool(stove_on)
        self.cooking_intensity = max(0.0, min(100.0, float(cooking_intensity)))
        self.smoke_intensity = max(0.0, min(100.0, float(smoke_intensity)))
        self.time_speed = max(0.25, min(10.0, float(time_speed)))

    def apply_automatic_schedule(self) -> Dict[str, object]:
        """Compute deterministic demonstration controls based on elapsed simulation time."""
        cycle_t = self.elapsed_seconds % 90.0
        if cycle_t < 10.0:
            phase = "Ambient Baseline (Stove OFF)"
            self.set_controls(False, 0.0, 0.0, self.time_speed)
        elif cycle_t < 26.0:
            phase = "Stage 1: Gentle Simmering"
            self.set_controls(True, 26.0, 20.0, self.time_speed)
        elif cycle_t < 44.0:
            phase = "Stage 2: Medium Sautéing"
            self.set_controls(True, 56.0, 50.0, self.time_speed)
        elif cycle_t < 62.0:
            phase = "Stage 3: High Pan Frying"
            self.set_controls(True, 80.0, 75.0, self.time_speed)
        elif cycle_t < 76.0:
            phase = "Stage 4: Very High Searing"
            self.set_controls(True, 98.0, 95.0, self.time_speed)
        else:
            phase = "Cooldown & Hood Extraction (Stove OFF)"
            self.set_controls(False, 0.0, 0.0, self.time_speed)

        return {
            "phase": phase,
            "cycle_seconds": round(cycle_t, 1),
            "stove_on": self.stove_on,
            "cooking_intensity": self.cooking_intensity,
            "smoke_intensity": self.smoke_intensity,
        }

    def _compute_targets(self, fan_demand_percent: float) -> Dict[str, float]:
        """Compute steady-state targets from active cooking, smoke, and fan extraction."""
        ext = max(0.0, min(1.0, (float(fan_demand_percent) - 30.0) / 70.0))
        damping = 1.0 - self.config.fan_extraction_gain * ext

        if not self.stove_on:
            return dict(BASELINE_STATE)

        c = self.cooking_intensity / 100.0
        s = self.smoke_intensity / 100.0
        blend = 0.55 * c + 0.45 * s
        dust_drive = (0.30 * c + 0.70 * s) ** 1.35

        t_target = BASELINE_STATE["temperature_c"] + (7.5 * (c ** 1.25)) * damping
        rh_target = BASELINE_STATE["humidity_percent"] + (17.5 * (blend ** 1.15)) * damping
        mq_target = BASELINE_STATE["mq135_analog_raw_0_1023"] + (690.0 * (blend ** 1.15)) * damping
        dust_idx_target = (
            BASELINE_STATE["gp2y1010_relative_dust_index"] + (82.0 * dust_drive) * damping
        )
        dust_raw_target = BASELINE_STATE["gp2y1010_analog_raw_0_1023"] - (
            (dust_idx_target - BASELINE_STATE["gp2y1010_relative_dust_index"]) * 6.5
        )

        return {
            "temperature_c": max(-10.0, min(80.0, t_target)),
            "humidity_percent": max(0.0, min(100.0, rh_target)),
            "mq135_analog_raw_0_1023": max(0.0, min(1023.0, mq_target)),
            "gp2y1010_analog_raw_0_1023": max(50.0, min(1023.0, dust_raw_target)),
            "gp2y1010_relative_dust_index": max(0.0, min(500.0, dust_idx_target)),
        }

    def step(self, dt_seconds: float, fan_demand_percent: float = 37.0) -> Dict[str, float]:
        """Advance environmental simulation by dt_seconds * time_speed."""
        eff_dt = max(0.0, float(dt_seconds)) * self.time_speed
        if eff_dt <= 0.0:
            return self.get_readings()

        self.elapsed_seconds += eff_dt
        targets = self._compute_targets(fan_demand_percent)
        ext = max(0.0, min(1.0, (float(fan_demand_percent) - 30.0) / 70.0))
        clear_boost = 1.0 + self.config.fan_clearing_speedup * ext

        tau_map = {
            "temperature_c": (
                self.config.tau_temp_rise
                if targets["temperature_c"] >= self.state["temperature_c"]
                else self.config.tau_temp_cool / clear_boost
            ),
            "humidity_percent": (
                self.config.tau_humidity_rise
                if targets["humidity_percent"] >= self.state["humidity_percent"]
                else self.config.tau_humidity_cool / clear_boost
            ),
            "mq135_analog_raw_0_1023": (
                self.config.tau_gas_rise
                if targets["mq135_analog_raw_0_1023"] >= self.state["mq135_analog_raw_0_1023"]
                else self.config.tau_gas_clear / clear_boost
            ),
            "gp2y1010_relative_dust_index": (
                self.config.tau_dust_rise
                if targets["gp2y1010_relative_dust_index"] >= self.state["gp2y1010_relative_dust_index"]
                else self.config.tau_dust_clear / clear_boost
            ),
            "gp2y1010_analog_raw_0_1023": (
                self.config.tau_dust_rise
                if targets["gp2y1010_analog_raw_0_1023"] <= self.state["gp2y1010_analog_raw_0_1023"]
                else self.config.tau_dust_clear / clear_boost
            ),
        }

        for key, target_val in targets.items():
            tau = max(0.2, tau_map[key])
            alpha = 1.0 - math.exp(-eff_dt / tau)
            self.state[key] = self.state[key] + alpha * (target_val - self.state[key])

        return self.get_readings()

    def get_readings(self) -> Dict[str, float]:
        """Return rounded sensor readings conforming to the 5-feature ML schema."""
        return {
            "temperature_c": round(self.state["temperature_c"], 2),
            "humidity_percent": round(self.state["humidity_percent"], 2),
            "mq135_analog_raw_0_1023": round(self.state["mq135_analog_raw_0_1023"], 1),
            "gp2y1010_analog_raw_0_1023": round(self.state["gp2y1010_analog_raw_0_1023"], 1),
            "gp2y1010_relative_dust_index": round(self.state["gp2y1010_relative_dust_index"], 2),
        }
