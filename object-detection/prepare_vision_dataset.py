#!/usr/bin/env python3
"""
WATEEN AI — Vision Dataset Structure & Verification Helper
Verifies vision_dataset/{images,labels}/{train,val,test} folders, checks label format,
and reports per-class bounding box counts without fabricating images.
"""

import json
from pathlib import Path

CLASSES = [
    "blood_pressure_monitor",
    "digital_thermometer",
    "glucose_meter",
    "pulse_oximeter",
    "stethoscope",
]

BASE = Path("vision_dataset")


def ensure_structure():
    for split in ["train", "val", "test"]:
        (BASE / "images" / split).mkdir(parents=True, exist_ok=True)
        (BASE / "labels" / split).mkdir(parents=True, exist_ok=True)


def audit_dataset():
    ensure_structure()
    report = {"splits": {}, "total_images": 0, "total_boxes": 0, "ready_for_training": False}
    for split in ["train", "val", "test"]:
        imgs = [p for p in (BASE / "images" / split).glob("*") if p.suffix.lower() in {".jpg", ".jpeg", ".png", ".webp"}]
        lbls = list((BASE / "labels" / split).glob("*.txt"))
        class_counts = {c: 0 for c in CLASSES}
        boxes = 0
        for lbl in lbls:
            for line in lbl.read_text(encoding="utf-8").splitlines():
                parts = line.strip().split()
                if len(parts) == 5:
                    cls_id = int(parts[0])
                    if 0 <= cls_id < len(CLASSES):
                        class_counts[CLASSES[cls_id]] += 1
                        boxes += 1
        report["splits"][split] = {
            "images": len(imgs),
            "label_files": len(lbls),
            "boxes": boxes,
            "per_class": class_counts,
        }
        report["total_images"] += len(imgs)
        report["total_boxes"] += boxes

    report["ready_for_training"] = (
        report["splits"]["train"]["images"] >= 25
        and report["splits"]["val"]["images"] >= 5
        and report["splits"]["test"]["images"] >= 5
    )
    print(json.dumps(report, indent=2))
    return report


if __name__ == "__main__":
    audit_dataset()
