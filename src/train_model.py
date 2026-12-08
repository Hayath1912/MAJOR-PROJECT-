"""Random Forest training pipeline for EcoHoods-ML."""

import datetime
import logging
from pathlib import Path
from typing import Any, Dict, Optional, Union

import joblib
from sklearn.ensemble import RandomForestClassifier

from src import (
    ACTIVITY_CLASSES,
    DEFAULT_MODEL_PATH,
    DEFAULT_PROCESSED_DIR,
    DEFAULT_RAW_DATASET_PATH,
    DEFAULT_RESULTS_DIR,
    FEATURE_COLUMNS,
    SYNTHETIC_LIMITATION_NOTICE,
)
from src.data_loader import load_sensor_dataset, validate_dataset_schema
from src.evaluate_model import evaluate_classifier
from src.preprocessing import EcoHoodsPreprocessor

logger = logging.getLogger(__name__)


def train_random_forest(
    csv_path: Union[str, Path] = DEFAULT_RAW_DATASET_PATH,
    model_output_path: Union[str, Path] = DEFAULT_MODEL_PATH,
    processed_dir: Optional[Union[str, Path]] = DEFAULT_PROCESSED_DIR,
    results_dir: Optional[Union[str, Path]] = DEFAULT_RESULTS_DIR,
    n_estimators: int = 100,
    max_depth: Optional[int] = None,
    min_samples_split: int = 2,
    min_samples_leaf: int = 1,
    random_state: int = 42,
    missing_strategy: str = "median",
    normalization: str = "none",
    test_size: float = 0.20,
) -> Dict[str, Any]:
    """Load data, run leakage-free preprocessing, train RandomForestClassifier, and save artifact."""
    df = load_sensor_dataset(csv_path, validate=True)
    _, _, schema_info = validate_dataset_schema(df)
    is_synthetic = bool(schema_info.get("is_synthetic_placeholder", True))

    preprocessor = EcoHoodsPreprocessor(
        missing_strategy=missing_strategy,
        normalization=normalization,
        test_size=test_size,
        random_state=random_state,
    )
    split = preprocessor.fit_transform_split(
        df,
        save_processed_dir=Path(processed_dir) if processed_dir is not None else None,
    )

    clf = RandomForestClassifier(
        n_estimators=n_estimators,
        max_depth=max_depth,
        min_samples_split=min_samples_split,
        min_samples_leaf=min_samples_leaf,
        random_state=random_state,
    )
    clf.fit(split.X_train, split.y_train)

    evaluation = evaluate_classifier(
        clf,
        split.X_test,
        split.y_test,
        is_synthetic=is_synthetic,
        results_dir=results_dir,
    )

    artifact = {
        "model_type": "RandomForestClassifier",
        "trained_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "feature_columns": list(FEATURE_COLUMNS),
        "activity_classes": list(ACTIVITY_CLASSES),
        "is_synthetic_placeholder": is_synthetic,
        "limitation_notice": SYNTHETIC_LIMITATION_NOTICE if is_synthetic else None,
        "hyperparameters": {
            "n_estimators": n_estimators,
            "max_depth": max_depth,
            "min_samples_split": min_samples_split,
            "min_samples_leaf": min_samples_leaf,
            "random_state": random_state,
        },
        "preprocessing_metadata": split.metadata,
        "preprocessor": preprocessor,
        "classifier": clf,
        "evaluation": evaluation,
    }

    out_path = Path(model_output_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    joblib.dump(artifact, out_path)
    logger.info("Saved Random Forest model artifact to %s", out_path)

    return {
        "model_path": str(out_path),
        "split_metadata": split.metadata,
        "evaluation": evaluation,
    }


def main() -> None:
    """CLI entrypoint to train and evaluate the baseline EcoHoods Random Forest model."""
    logging.basicConfig(level=logging.INFO, format="%(levelname)s: %(message)s")
    summary = train_random_forest()
    ev = summary["evaluation"]
    print(ev["limitation_notice"])
    print(f"Model saved to: {summary['model_path']}")
    print(
        f"Train samples: {summary['split_metadata']['train_samples']} | "
        f"Test samples: {summary['split_metadata']['test_samples']}"
    )
    print(
        f"Test Accuracy: {ev['metrics']['accuracy']:.4f} | "
        f"Balanced Accuracy: {ev['metrics']['balanced_accuracy']:.4f} | "
        f"Macro F1: {ev['metrics']['f1_macro']:.4f}"
    )


if __name__ == "__main__":
    main()
