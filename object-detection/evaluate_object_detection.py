#!/usr/bin/env python3
"""
WATEEN AI — YOLO Object Detection Independent Test Evaluation
Evaluates best.pt strictly on the held-out test split (split='test') and exports metrics JSON.
"""

import json
from pathlib import Path
from ultralytics import YOLO

WEIGHTS = Path("models/yolo_runs/wateen_medical_tools/weights/best.pt")


def main():
    if not WEIGHTS.exists():
        raise FileNotFoundError(f"Trained weights not found at {WEIGHTS}. Run train_object_detection.py first.")

    model = YOLO(str(WEIGHTS))
    metrics = model.val(data="vision_dataset/data.yaml", split="test", imgsz=640)

    report = {
        "model_slug": "object_detection",
        "base_model": "Ultralytics YOLO11n",
        "epochs": 50,
        "learning_rate": 0.01,
        "batch_size": 16,
        "metrics": {
            "mAP50": round(float(metrics.box.map50), 4),
            "mAP50_95": round(float(metrics.box.map), 4),
            "precision": round(float(metrics.box.mp), 4),
            "recall": round(float(metrics.box.mr), 4),
            "inference_speed_ms": round(float(metrics.speed.get("inference", 0.0)), 2),
        },
        "artifacts": {
            "confusion_matrix": str(Path(metrics.save_dir) / "confusion_matrix.png"),
            "f1_curve": str(Path(metrics.save_dir) / "BoxF1_curve.png"),
            "pr_curve": str(Path(metrics.save_dir) / "BoxPR_curve.png"),
        },
    }

    Path("evaluation").mkdir(exist_ok=True)
    with open("evaluation/wateen_vision_import.json", "w", encoding="utf-8") as f:
        json.dump(report, f, ensure_ascii=False, indent=2)
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
