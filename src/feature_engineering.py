"""Feature selection, ordering, and single-sample vector construction for EcoHoods-ML."""

import math
from typing import Dict, Mapping, Union

import numpy as np
import pandas as pd

from src import FEATURE_BOUNDS, FEATURE_COLUMNS


def select_model_features(df: pd.DataFrame) -> pd.DataFrame:
    """Extract and coerce the exact 5 model input features in canonical order.

    Args:
        df: Source DataFrame containing all 5 required sensor feature columns.

    Returns:
        DataFrame with columns strictly ordered as FEATURE_COLUMNS and float dtype.
    """
    missing = [col for col in FEATURE_COLUMNS if col not in df.columns]
    if missing:
        raise ValueError(f"Cannot build feature matrix; missing columns: {missing}")

    features_df = df[FEATURE_COLUMNS].copy()
    for col in FEATURE_COLUMNS:
        features_df[col] = pd.to_numeric(features_df[col], errors="coerce")
    return features_df


def build_feature_vector(reading: Mapping[str, Union[int, float]]) -> pd.DataFrame:
    """Validate a single sensor reading mapping and build a 1-row feature DataFrame.

    Args:
        reading: Mapping containing the 5 sensor feature keys.

    Returns:
        Single-row Pandas DataFrame ordered by FEATURE_COLUMNS.
    """
    missing = [col for col in FEATURE_COLUMNS if col not in reading]
    if missing:
        raise ValueError(f"Sensor reading missing required field(s): {missing}")

    validated: Dict[str, float] = {}
    for col in FEATURE_COLUMNS:
        raw_val = reading[col]
        try:
            val = float(raw_val)
        except (TypeError, ValueError) as exc:
            raise ValueError(f"Feature '{col}' must be numeric; got {raw_val!r}") from exc

        if math.isnan(val) or math.isinf(val):
            raise ValueError(f"Feature '{col}' cannot be NaN or infinite.")

        low, high = FEATURE_BOUNDS[col]
        if val < low or val > high:
            raise ValueError(
                f"Feature '{col}' value {val} is outside valid bounds [{low}, {high}]."
            )
        validated[col] = val

    return pd.DataFrame([validated], columns=FEATURE_COLUMNS)


def validate_feature_array(X: np.ndarray) -> np.ndarray:
    """Ensure a 2D NumPy feature matrix has 5 columns and float64 dtype."""
    arr = np.asarray(X, dtype=float)
    if arr.ndim != 2 or arr.shape[1] != len(FEATURE_COLUMNS):
        raise ValueError(
            f"Expected 2D array with {len(FEATURE_COLUMNS)} features; got shape {arr.shape}."
        )
    return arr
