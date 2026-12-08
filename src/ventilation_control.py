"""Ventilation demand calculation stage (strictly decoupled from ML prediction)."""

from typing import Any, Dict

from src import ACTIVITY_CLASSES

ACTIVITY_SCORES: Dict[str, float] = {
    "Idle": 0.10,
    "Low": 0.30,
    "Medium": 0.55,
    "High": 0.75,
    "Very High": 0.95,
}

FAN_DEMAND_MIN_PERCENT = 30.0
FAN_DEMAND_SPAN_PERCENT = 70.0

FAN_CONTROL_DISCLAIMER = (
    "Reference command only (30%–100%). Requested fan demand percentage does not "
    "equal actual fan rotational speed or measured airflow."
)


def get_activity_score(activity_label: str) -> float:
    """Return the configured reference activity score in [0.10, 0.95] for an activity class."""
    cleaned = str(activity_label).strip()
    if cleaned not in ACTIVITY_SCORES:
        raise ValueError(
            f"Unknown activity_label '{activity_label}'. Expected one of {ACTIVITY_CLASSES}."
        )
    return ACTIVITY_SCORES[cleaned]


def calculate_fan_demand(activity_label: str) -> Dict[str, Any]:
    """Compute reference fan demand percentage from predicted cooking activity.

    Formula:
        Fan Demand (%) = 30 + Activity Score * 70
    """
    score = get_activity_score(activity_label)
    fan_demand = round(FAN_DEMAND_MIN_PERCENT + score * FAN_DEMAND_SPAN_PERCENT, 2)
    fan_demand = max(30.0, min(100.0, fan_demand))

    return {
        "activity_label": str(activity_label).strip(),
        "activity_score": score,
        "fan_demand_percent": fan_demand,
        "serial_command": f"FAN={int(round(fan_demand))}",
        "disclaimer": FAN_CONTROL_DISCLAIMER,
    }
