"""Leakage-free preprocessing pipeline for EcoHoods-ML."""

import logging
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Dict, Optional, Tuple

import numpy as np
import pandas as pd
from sklearn.impute import SimpleImputer
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import MinMaxScaler, StandardScaler

from src import (
    ACTIVITY_CLASSES,
    DEFAULT_PROCESSED_DIR,
    FEATURE_BOUNDS,
    FEATURE_COLUMNS,
    TARGET_COLUMN,
)
from src.feature_engineering import select_model_features

logger = logging.getLogger(__name__)


@dataclass
class SplitResult:
    """Container for leakage-free train/test arrays and preprocessing metadata."""

    X_train: np.ndarray
    X_test: np.ndarray
    y_train: np.ndarray
    y_test: np.ndarray
    feature_names: list = field(default_factory=lambda: list(FEATURE_COLUMNS))
    metadata: Dict[str, Any] = field(default_factory=dict)


class EcoHoodsPreprocessor:
    """Handles bounds clipping, missing values, optional scaling, and stratified splitting.

    Imputers and scalers are strictly fitted ONLY on X_train after train_test_split
    so no test-set statistics leak into preprocessing.
    """

    def __init__(
        self,
        missing_strategy: str = "median",
        normalization: str = "none",
        drop_duplicates: bool = False,
        test_size: float = 0.20,
        random_state: int = 42,
    ) -> None:
        if missing_strategy not in ("median", "mean", "drop"):
            raise ValueError("missing_strategy must be 'median', 'mean', or 'drop'.")
        if normalization not in ("none", "standard", "minmax"):
            raise ValueError("normalization must be 'none', 'standard', or 'minmax'.")
        if not 0.05 <= test_size <= 0.50:
            raise ValueError("test_size must be between 0.05 and 0.50.")

        self.missing_strategy = missing_strategy
        self.normalization = normalization
        self.drop_duplicates = drop_duplicates
        self.test_size = float(test_size)
        self.random_state = int(random_state)

        self.imputer: Optional[SimpleImputer] = None
        self.scaler: Optional[Any] = None
        self.is_fitted: bool = False

    def fit_transform_split(
        self,
        df: pd.DataFrame,
        save_processed_dir: Optional[Path] = None,
    ) -> SplitResult:
        """Split df into stratified train/test sets, then fit transformers on X_train only."""
        work_df = df.copy()
        initial_rows = len(work_df)

        # Clean target labels and validate allowed classes
        work_df = work_df.dropna(subset=[TARGET_COLUMN]).copy()
        work_df[TARGET_COLUMN] = work_df[TARGET_COLUMN].astype(str).str.strip()
        invalid = set(work_df[TARGET_COLUMN].unique()) - set(ACTIVITY_CLASSES)
        if invalid:
            raise ValueError(f"Unsupported target labels in dataset: {sorted(invalid)}")

        X_df = select_model_features(work_df)

        if self.drop_duplicates:
            keep_mask = ~X_df.duplicated()
            X_df = X_df.loc[keep_mask].copy()
            work_df = work_df.loc[keep_mask].copy()

        missing_detected = int(X_df.isna().sum().sum())
        if self.missing_strategy == "drop":
            valid_mask = ~X_df.isna().any(axis=1)
            X_df = X_df.loc[valid_mask].copy()
            work_df = work_df.loc[valid_mask].copy()

        # Deterministic physical/ADC bounds clipping
        for col in FEATURE_COLUMNS:
            low, high = FEATURE_BOUNDS[col]
            X_df[col] = X_df[col].clip(lower=low, upper=high)

        X_raw = X_df.to_numpy(dtype=float)
        y_raw = work_df[TARGET_COLUMN].to_numpy()

        stratify_arg = y_raw if len(np.unique(y_raw)) > 1 else None
        X_train_raw, X_test_raw, y_train, y_test = train_test_split(
            X_raw,
            y_raw,
            test_size=self.test_size,
            random_state=self.random_state,
            stratify=stratify_arg,
        )

        # Fit imputer strictly on X_train_raw
        impute_mode = "median" if self.missing_strategy == "drop" else self.missing_strategy
        self.imputer = SimpleImputer(strategy=impute_mode)
        X_train_imp = self.imputer.fit_transform(X_train_raw)
        X_test_imp = self.imputer.transform(X_test_raw)

        # Optional scaling fitted strictly on X_train_imp
        if self.normalization == "standard":
            self.scaler = StandardScaler()
            X_train = self.scaler.fit_transform(X_train_imp)
            X_test = self.scaler.transform(X_test_imp)
        elif self.normalization == "minmax":
            self.scaler = MinMaxScaler()
            X_train = self.scaler.fit_transform(X_train_imp)
            X_test = self.scaler.transform(X_test_imp)
        else:
            self.scaler = None
            X_train = X_train_imp
            X_test = X_test_imp

        self.is_fitted = True

        if save_processed_dir is not None:
            out_dir = Path(save_processed_dir)
            out_dir.mkdir(parents=True, exist_ok=True)
            train_out = pd.DataFrame(X_train, columns=FEATURE_COLUMNS)
            train_out[TARGET_COLUMN] = y_train
            test_out = pd.DataFrame(X_test, columns=FEATURE_COLUMNS)
            test_out[TARGET_COLUMN] = y_test
            train_out.to_csv(out_dir / "train_processed.csv", index=False)
            test_out.to_csv(out_dir / "test_processed.csv", index=False)
            logger.info("Saved processed splits to %s", out_dir)

        metadata = {
            "initial_rows": int(initial_rows),
            "processed_rows": int(len(X_raw)),
            "missing_values_detected": missing_detected,
            "missing_strategy": self.missing_strategy,
            "normalization": self.normalization,
            "test_size": self.test_size,
            "random_state": self.random_state,
            "train_samples": int(len(X_train)),
            "test_samples": int(len(X_test)),
            "impute_statistics": {
                col: round(float(val), 4)
                for col, val in zip(FEATURE_COLUMNS, self.imputer.statistics_)
            },
        }

        return SplitResult(
            X_train=X_train,
            X_test=X_test,
            y_train=y_train,
            y_test=y_test,
            metadata=metadata,
        )

    def transform(self, X_df: pd.DataFrame) -> np.ndarray:
        """Transform inference features using the already-fitted imputer and scaler."""
        if not self.is_fitted or self.imputer is None:
            raise RuntimeError("Preprocessor must be fitted before calling transform().")

        df_ordered = select_model_features(X_df).copy()
        for col in FEATURE_COLUMNS:
            low, high = FEATURE_BOUNDS[col]
            df_ordered[col] = df_ordered[col].clip(lower=low, upper=high)

        arr = self.imputer.transform(df_ordered.to_numpy(dtype=float))
        if self.scaler is not None:
            arr = self.scaler.transform(arr)
        return arr
