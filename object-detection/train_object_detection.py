#!/usr/bin/env python3
"""
WATEEN AI — YOLO Object Detection Training Script
Trains Ultralytics YOLO11n on labeled home medical device images (vision_dataset/data.yaml).
Exports best.pt and ONNX weights plus real training logs.
"""

import json
from pathlib import Path
from ultralytics import YOLO

CONFIG_PATH = Path("object-detection/vision_config.json")
with open(CONFIG_PATH, "r", encoding="utf-8") as f:
    CFG = json.load(f)


def main():
    model = YOLO("yolo11n.pt")
    results = model.train(
        data="vision_dataset/data.yaml",
        epochs=CFG["training"]["epochs"],
        imgsz=CFG["training"]["imgsz"],
        batch=CFG["training"]["batch"],
        patience=CFG["training"]["patience"],
        seed=CFG["training"]["seed"],
        augment=CFG["training"]["augment"],
        project="models/yolo_runs",
        name="wateen_medical_tools",
        exist_ok=True,
    )

    weights_dir = Path("models/weights")
    weights_dir.mkdir(parents=True, exist_ok=True)
    best_pt = Path("models/yolo_runs/wateen_medical_tools/weights/best.pt")
    if best_pt.exists():
        best_model = YOLO(str(best_pt))
        best_model.export(format="onnx", imgsz=CFG["training"]["imgsz"])
        print("Exported ONNX and best.pt weights for WATEEN Vision.")
    print("Training complete:", results.save_dir)


if __name__ == "__main__":
    main()
