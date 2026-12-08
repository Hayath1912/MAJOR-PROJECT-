"""Unit tests for decoupled ventilation_control.py."""

import pytest

from src.ventilation_control import (
    ACTIVITY_SCORES,
    FAN_CONTROL_DISCLAIMER,
    calculate_fan_demand,
)


@pytest.mark.parametrize(
    "activity,expected_score,expected_fan",
    [
        ("Idle", 0.10, 37.0),
        ("Low", 0.30, 51.0),
        ("Medium", 0.55, 68.5),
        ("High", 0.75, 82.5),
        ("Very High", 0.95, 96.5),
    ],
)
def test_fan_demand_formula_for_all_classes(activity, expected_score, expected_fan):
    res = calculate_fan_demand(activity)
    assert ACTIVITY_SCORES[activity] == expected_score
    assert res["activity_score"] == expected_score
    assert res["fan_demand_percent"] == expected_fan
    assert res["serial_command"] == f"FAN={int(round(expected_fan))}"
    assert res["disclaimer"] == FAN_CONTROL_DISCLAIMER


def test_invalid_activity_raises_value_error():
    with pytest.raises(ValueError):
        calculate_fan_demand("Extreme")
