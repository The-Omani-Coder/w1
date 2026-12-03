#!/usr/bin/env python3
"""
WATEEN AI — Micro LLM Inference Server (FastAPI)
Serves fine-tuned Qwen2.5-0.5B-Instruct + LoRA weights at POST /predict.
Connect by setting MICRO_LLM_ENDPOINT=http://<host>:<port>
"""

import json
import os
from pathlib import Path
from fastapi import FastAPI
from pydantic import BaseModel
import torch
from transformers import AutoTokenizer, AutoModelForCausalLM
from peft import PeftModel

BASE_MODEL = os.getenv("MICRO_LLM_BASE_MODEL", "Qwen/Qwen2.5-0.5B-Instruct")
ADAPTER_DIR = os.getenv("MICRO_LLM_ADAPTER_DIR", "models/wateen-micro-llm-lora")
INSTRUCTION = (
    "Extract the user's healthcare service intent, specialty, action, date, or safety boundary "
    "from the input and respond ONLY with a valid JSON object."
)

app = FastAPI(title="WATEEN Micro LLM Inference Service")

tokenizer = AutoTokenizer.from_pretrained(BASE_MODEL, trust_remote_code=True)
base_model = AutoModelForCausalLM.from_pretrained(
    BASE_MODEL,
    torch_dtype=torch.float16 if torch.cuda.is_available() else torch.float32,
    device_map="auto" if torch.cuda.is_available() else None,
    trust_remote_code=True,
)
if Path(ADAPTER_DIR).exists():
    model = PeftModel.from_pretrained(base_model, ADAPTER_DIR)
    model_label = f"{BASE_MODEL}+wateen-lora"
else:
    model = base_model
    model_label = f"{BASE_MODEL}(base-untrained)"
model.eval()


class PredictRequest(BaseModel):
    text: str


@app.get("/health")
def health():
    return {"status": "ok", "model": model_label, "adapter_loaded": Path(ADAPTER_DIR).exists()}


@app.post("/predict")
def predict(req: PredictRequest):
    messages = [
        {"role": "system", "content": INSTRUCTION},
        {"role": "user", "content": req.text},
    ]
    prompt = tokenizer.apply_chat_template(messages, tokenize=False, add_generation_prompt=True)
    inputs = tokenizer(prompt, return_tensors="pt").to(model.device)
    with torch.no_grad():
        out = model.generate(**inputs, max_new_tokens=96, do_sample=False)
    raw = tokenizer.decode(out[0][inputs["input_ids"].shape[1]:], skip_special_tokens=True).strip()
    try:
        parsed = json.loads(raw)
    except Exception:
        parsed = {"intent": "parse_error", "raw": raw}
    return {"model": model_label, "raw_output": raw, "parsed": parsed}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=int(os.getenv("PORT", "8001")))
