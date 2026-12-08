"""Evaluation metrics, confusion matrix plotting, and report persistence for EcoHoods-ML."""

import json
import logging
from pathlib import Path
from typing import Any, Dict, Optional, Union

import joblib
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from sklearn.metrics import (
    accuracy_score,
    balanced_accuracy_score,
    classification_report,
    confusion_matrix,
    f1_score,
    precision_score,
    recall_score,
)

from src import (
    ACTIVITY_CLASSES,
    DEFAULT_MODEL_PATH,
    DEFAULT_PROCESSED_DIR,
    DEFAULT_RESULTS_DIR,
    FEATURE_COLUMNS,
    SYNTHETIC_LIMITATION_NOTICE,
    TARGET_COLUMN,
)

logger = logging.getLogger(__name__)


def evaluate_classifier(
    classifier: Any,
    X_test: np.ndarray,
    y_test: np.ndarray,
    is_synthetic: bool = True,
    results_dir: Optional[Union[str, Path]] = DEFAULT_RESULTS_DIR,
) -> Dict[str, Any]:
    """Evaluate a fitted classifier on held-out test data and optionally save reports."""
    y_pred = classifier.predict(X_test)

    acc = float(accuracy_score(y_test, y_pred))
    bal_acc = float(balanced_accuracy_score(y_test, y_pred))
    prec_macro = float(
        precision_score(y_test, y_pred, labels=ACTIVITY_CLASSES, average="macro", zero_division=0)
    )
    rec_macro = float(
        recall_score(y_test, y_pred, labels=ACTIVITY_CLASSES, average="macro", zero_division=0)
    )
    f1_macro = float(
        f1_score(y_test, y_pred, labels=ACTIVITY_CLASSES, average="macro", zero_division=0)
    )
    f1_weighted = float(
        f1_score(y_test, y_pred, labels=ACTIVITY_CLASSES, average="weighted", zero_division=0)
    )

    cm = confusion_matrix(y_test, y_pred, labels=ACTIVITY_CLASSES)
    cls_report_dict = classification_report(
        y_test,
        y_pred,
        labels=ACTIVITY_CLASSES,
        target_names=ACTIVITY_CLASSES,
        output_dict=True,
        zero_division=0,
    )
    cls_report_text = classification_report(
        y_test,
        y_pred,
        labels=ACTIVITY_CLASSES,
        target_names=ACTIVITY_CLASSES,
        zero_division=0,
    )

    feature_importances = {}
    if hasattr(classifier, "feature_importances_"):
        for col, imp in zip(FEATURE_COLUMNS, classifier.feature_importances_):
            feature_importances[col] = round(float(imp), 6)

    notice = (
        SYNTHETIC_LIMITATION_NOTICE
        if is_synthetic
        else "Evaluated on non-synthetic sensor dataset."
    )

    evaluation: Dict[str, Any] = {
        "is_synthetic_placeholder": bool(is_synthetic),
        "limitation_notice": notice,
        "test_samples": int(len(y_test)),
        "classes": list(ACTIVITY_CLASSES),
        "metrics": {
            "accuracy": round(acc, 4),
            "balanced_accuracy": round(bal_acc, 4),
            "precision_macro": round(prec_macro, 4),
            "recall_macro": round(rec_macro, 4),
            "f1_macro": round(f1_macro, 4),
            "f1_weighted": round(f1_weighted, 4),
        },
        "confusion_matrix": cm.tolist(),
        "classification_report": cls_report_dict,
        "classification_report_text": cls_report_text,
        "feature_importances": feature_importances,
    }

    if results_dir is not None:
        out_dir = Path(results_dir)
        out_dir.mkdir(parents=True, exist_ok=True)
        with open(out_dir / "evaluation_report.json", "w", encoding="utf-8") as f:
            json.dump(evaluation, f, indent=2)

        pd.DataFrame(cls_report_dict).transpose().to_csv(
            out_dir / "classification_report.csv"
        )
        save_confusion_matrix_plot(
            cm,
            ACTIVITY_CLASSES,
            out_dir / "confusion_matrix.png",
            is_synthetic=is_synthetic,
        )
        logger.info("Saved evaluation reports and confusion matrix to %s", out_dir)

    return evaluation


def save_confusion_matrix_plot(
    cm: np.ndarray,
    classes: list,
    output_path: Union[str, Path],
    is_synthetic: bool = True,
) -> Path:
    """Render and save a clean 5x5 confusion matrix heatmap PNG."""
    fig, ax = plt.subplots(figsize=(7, 5.5))
    im = ax.imshow(cm, interpolation="nearest", cmap="YlGn")
    fig.colorbar(im, ax=ax, fraction=0.046, pad=0.04)

    ticks = np.arange(len(classes))
    ax.set_xticks(ticks)
    ax.set_yticks(ticks)
    ax.set_xticklabels(classes, rotation=25, ha="right")
    ax.set_yticklabels(classes)
    ax.set_xlabel("Predicted Activity Label")
    ax.set_ylabel("True Activity Label")

    subtitle = "SIMULATED DATA — DEVELOPMENT ONLY" if is_synthetic else "Experimental Test Set"
    ax.set_title(f"EcoHoods Random Forest Confusion Matrix\n({subtitle})", fontsize=11)

    thresh = cm.max() / 2.0 if cm.size else 0.0
    for i in range(cm.shape[0]):
        for j in range(cm.shape[1]):
            ax.text(
                j,
                i,
                format(cm[i, j], "d"),
                ha="center",
                va="center",
                color="white" if cm[i, j] > thresh else "black",
                fontweight="bold",
            )

    fig.tight_layout()
    out_path = Path(output_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(out_path, dpi=150)
    plt.close(fig)
    return out_path


def main() -> None:
    """CLI entrypoint to evaluate the saved Random Forest artifact against test_processed.csv."""
    logging.basicConfig(level=logging.INFO, format="%(levelname)s: %(message)s")
    if not DEFAULT_MODEL_PATH.exists():
        raise FileNotFoundError(
            f"Saved model not found at {DEFAULT_MODEL_PATH}. Run `python -m src.train_model` first."
        )
    test_csv = DEFAULT_PROCESSED_DIR / "test_processed.csv"
    if not test_csv.exists():
        raise FileNotFoundError(
            f"Processed test split not found at {test_csv}. Run `python -m src.train_model` first."
        )

    artifact = joblib.load(DEFAULT_MODEL_PATH)
    test_df = pd.read_csv(test_csv)
    X_test = test_df[FEATURE_COLUMNS].to_numpy(dtype=float)
    y_test = test_df[TARGET_COLUMN].to_numpy()

    ev = evaluate_classifier(
        artifact["classifier"],
        X_test,
        y_test,
        is_synthetic=artifact.get("is_synthetic_placeholder", True),
        results_dir=DEFAULT_RESULTS_DIR,
    )
    print(ev["limitation_notice"])
    print(f"Accuracy: {ev['metrics']['accuracy']:.4f} | Macro F1: {ev['metrics']['f1_macro']:.4f}")
    print(ev["classification_report_text"])


if __name__ == "__main__":
    main()
