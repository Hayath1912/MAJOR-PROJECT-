"""Unit tests for preprocessing.py and feature_engineering.py."""

import numpy as np
import pandas as pd
import pytest

from src import DEFAULT_RAW_DATASET_PATH, FEATURE_COLUMNS
from src.data_loader import load_sensor_dataset
from src.feature_engineering import build_feature_vector
from src.preprocessing import EcoHoodsPreprocessor


def test_leakage_free_split_and_missing_imputation():
    df = load_sensor_dataset(DEFAULT_RAW_DATASET_PATH, validate=True).copy()
    # Inject NaNs across rows to verify median imputer handles them cleanly
    df.loc[0, "temperature_c"] = np.nan
    df.loc[45, "mq135_analog_raw_0_1023"] = np.nan

    prep = EcoHoodsPreprocessor(
        missing_strategy="median",
        normalization="minmax",
        test_size=0.20,
        random_state=42,
    )
    split = prep.fit_transform_split(df)

    assert split.X_train.shape == (160, 5)
    assert split.X_test.shape == (40, 5)
    assert not np.isnan(split.X_train).any()
    assert not np.isnan(split.X_test).any()
    assert (split.X_train >= -1e-6).all() and (split.X_train <= 1.0 + 1e-6).all()


def test_drop_missing_strategy():
    df = load_sensor_dataset(DEFAULT_RAW_DATASET_PATH, validate=True).copy()
    df.loc[0, "humidity_percent"] = np.nan

    prep = EcoHoodsPreprocessor(missing_strategy="drop", test_size=0.20, random_state=42)
    split = prep.fit_transform_split(df)
    assert split.metadata["processed_rows"] == 199


def test_single_feature_vector_validation():
    sample = {
        "temperature_c": 27.5,
        "humidity_percent": 50.0,
        "mq135_analog_raw_0_1023": 450,
        "gp2y1010_analog_raw_0_1023": 630,
        "gp2y1010_relative_dust_index": 35.0,
    }
    vec_df = build_feature_vector(sample)
    assert list(vec_df.columns) == FEATURE_COLUMNS
    assert vec_df.shape == (1, 5)

    with pytest.raises(ValueError):
        build_feature_vector({**sample, "mq135_analog_raw_0_1023": 1500})
