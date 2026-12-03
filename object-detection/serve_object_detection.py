#!/usr/bin/env python3
"""
WATEEN AI — YOLO Object Detection Inference Server (FastAPI)
Exposes POST /detect accepting multipart/form-data or base64 image and returns real YOLO detections.
Connect by setting VISION_ENDPOINT=http://<host>:<port>
"""

import base64
import io
import os
from pathlib import Path
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel
from PIL import Image
from ultralytics import YOLO

WEIGHTS = Path(os.getenv("YOLO_WEIGHTS_PATH", "models/yolo_runs/wateen_medical_tools/weights/best.pt"))
app = FastAPI(title="WATEEN Vision Object Detection Service")

model = YOLO(str(WEIGHTS)) if WEIGHTS.exists() else None


class DetectRequest(BaseModel):
    image_base64: str
    conf: float = 0.35


@app.get("/health")
def health():
    return {"status": "ok" if model is not None else "awaiting_weights", "weights_loaded": model is not None}


@app.post("/detect")
def detect(req: DetectRequest):
    if model is None:
        raise HTTPException(status_code=503, detail="Trained YOLO weights not loaded on Vision server.")
    raw_b64 = req.image_base64.split(",")[-1]
    img = Image.open(io.BytesIO(base64.b64decode(raw_b64))).convert("RGB")
    w, h = img.size
    preds = model.predict(img, conf=req.conf, verbose=False)
    detections = []
    for box in preds[0].boxes:
        x1, y1, x2, y2 = [float(v) for v in box.xyxy[0].tolist()]
        cls_id = int(box.cls[0])
        conf = float(box.conf[0])
        detections.append({
            "class_name": model.names[cls_id],
            "confidence": round(conf, 4),
            "bbox": {
                "x": round(x1 / w, 4),
                "y": round(y1 / h, 4),
                "width": round((x2 - x1) / w, 4),
                "height": round((y2 - y1) / h, 4),
            },
        })
    return {"detections": detections, "count": len(detections), "model": "WATEEN-YOLO11n"}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=int(os.getenv("PORT", "8002")))
