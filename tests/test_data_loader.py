"""Unit tests for data_loader.py and starter CSV validation."""

import pandas as pd
import pytest

from src import ACTIVITY_CLASSES, DEFAULT_RAW_DATASET_PATH, FEATURE_COLUMNS, TARGET_COLUMN
from src.data_loader import (
    DatasetValidationError,
    load_sensor_dataset,
    summarize_dataset,
    validate_dataset_schema,
)


def test_starter_csv_loads_with_expected_shape_and_classes():
    df = load_sensor_dataset(DEFAULT_RAW_DATASET_PATH, validate=True)
    assert len(df) == 200
    for col in FEATURE_COLUMNS + [TARGET_COLUMN]:
        assert col in df.columns

    summary = summarize_dataset(df)
    assert summary["is_synthetic_placeholder"] is True
    assert summary["total_missing_features"] == 0
    for cls in ACTIVITY_CLASSES:
        assert summary["class_counts"][cls] == 40


def test_missing_feature_column_fails_validation():
    df = load_sensor_dataset(DEFAULT_RAW_DATASET_PATH, validate=True)
    broken = df.drop(columns=["mq135_analog_raw_0_1023"])
    is_valid, msg, _ = validate_dataset_schema(broken)
    assert is_valid is False
    assert "mq135_analog_raw_0_1023" in msg


def test_invalid_activity_label_raises_validation_error(tmp_path):
    df = pd.DataFrame(
        [
            {
                "temperature_c": 25.0,
                "humidity_percent": 45.0,
                "mq135_analog_raw_0_1023": 200,
                "gp2y1010_analog_raw_0_1023": 830,
                "gp2y1010_relative_dust_index": 10.0,
                "activity_label": "InvalidClass",
            }
        ]
    )
    bad_csv = tmp_path / "bad.csv"
    df.to_csv(bad_csv, index=False)
    with pytest.raises(DatasetValidationError):
        load_sensor_dataset(bad_csv, validate=True)
