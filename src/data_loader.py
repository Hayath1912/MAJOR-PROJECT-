"""Dataset loading and schema validation for EcoHoods-ML."""

import logging
from pathlib import Path
from typing import Any, Dict, Tuple, Union

import pandas as pd

from src import (
    ACTIVITY_CLASSES,
    DEFAULT_RAW_DATASET_PATH,
    FEATURE_BOUNDS,
    FEATURE_COLUMNS,
    SYNTHETIC_LIMITATION_NOTICE,
    TARGET_COLUMN,
)

logger = logging.getLogger(__name__)


class DatasetValidationError(ValueError):
    """Raised when the input dataset violates required EcoHoods schema rules."""


def load_sensor_dataset(
    csv_path: Union[str, Path] = DEFAULT_RAW_DATASET_PATH,
    validate: bool = True,
) -> pd.DataFrame:
    """Load a sensor CSV dataset in read-only fashion without modifying the source file.

    Args:
        csv_path: Path to the CSV file.
        validate: Whether to run strict schema and label validation.

    Returns:
        Loaded Pandas DataFrame.
    """
    path = Path(csv_path)
    if not path.exists():
        raise FileNotFoundError(f"Dataset CSV not found at: {path}")

    try:
        df = pd.read_csv(path)
    except Exception as exc:
        raise DatasetValidationError(f"Failed to parse CSV at {path}: {exc}") from exc

    if df.empty:
        raise DatasetValidationError(f"Dataset CSV at {path} is empty.")

    if validate:
        is_valid, message, _ = validate_dataset_schema(df)
        if not is_valid:
            raise DatasetValidationError(message)

    if "data_source" in df.columns and (df["data_source"] == "SYNTHETIC_PLACEHOLDER").any():
        logger.warning(SYNTHETIC_LIMITATION_NOTICE)

    logger.info("Loaded %d rows from %s", len(df), path)
    return df


def validate_dataset_schema(df: pd.DataFrame) -> Tuple[bool, str, Dict[str, Any]]:
    """Validate required feature columns, target column, class labels, and numeric types.

    Args:
        df: Candidate DataFrame.

    Returns:
        Tuple of (is_valid, status_message, diagnostics_dict).
    """
    required = FEATURE_COLUMNS + [TARGET_COLUMN]
    missing_cols = [col for col in required if col not in df.columns]
    if missing_cols:
        return (
            False,
            f"Missing required column(s): {', '.join(missing_cols)}. Expected: {', '.join(required)}",
            {},
        )

    labels_series = df[TARGET_COLUMN].dropna().astype(str).str.strip()
    invalid_labels = sorted(set(labels_series.unique()) - set(ACTIVITY_CLASSES))
    if invalid_labels:
        return (
            False,
            f"Invalid {TARGET_COLUMN} label(s): {invalid_labels}. Allowed: {ACTIVITY_CLASSES}",
            {},
        )

    missing_counts: Dict[str, int] = {}
    out_of_bounds_counts: Dict[str, int] = {}

    for col in FEATURE_COLUMNS:
        numeric = pd.to_numeric(df[col], errors="coerce")
        missing_counts[col] = int(numeric.isna().sum())
        low, high = FEATURE_BOUNDS[col]
        oob = int(((numeric < low) | (numeric > high)).sum())
        out_of_bounds_counts[col] = oob

    data_sources = (
        sorted(df["data_source"].dropna().astype(str).unique().tolist())
        if "data_source" in df.columns
        else ["UNKNOWN"]
    )
    is_synthetic = "SYNTHETIC_PLACEHOLDER" in data_sources

    class_counts = {
        cls: int((df[TARGET_COLUMN].astype(str).str.strip() == cls).sum())
        for cls in ACTIVITY_CLASSES
    }

    diagnostics: Dict[str, Any] = {
        "total_rows": int(len(df)),
        "feature_columns": list(FEATURE_COLUMNS),
        "target_column": TARGET_COLUMN,
        "class_counts": class_counts,
        "missing_counts": missing_counts,
        "total_missing_features": int(sum(missing_counts.values())),
        "out_of_bounds_counts": out_of_bounds_counts,
        "duplicate_feature_rows": int(df.duplicated(subset=FEATURE_COLUMNS).sum()),
        "data_sources": data_sources,
        "is_synthetic_placeholder": is_synthetic,
        "limitation_notice": SYNTHETIC_LIMITATION_NOTICE if is_synthetic else None,
    }

    return True, "Dataset schema validated successfully.", diagnostics


def summarize_dataset(df: pd.DataFrame) -> Dict[str, Any]:
    """Return validation diagnostics and descriptive statistics for a loaded dataset."""
    is_valid, message, diagnostics = validate_dataset_schema(df)
    if not is_valid:
        raise DatasetValidationError(message)

    numeric_df = df[FEATURE_COLUMNS].apply(pd.to_numeric, errors="coerce")
    diagnostics["feature_statistics"] = numeric_df.describe().round(3).to_dict()
    return diagnostics
