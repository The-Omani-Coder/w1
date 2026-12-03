#!/usr/bin/env python3
"""
WATEEN AI — Micro LLM Before-vs-After Evaluation Script
Evaluates Base Qwen2.5-0.5B-Instruct vs Fine-Tuned LoRA Adapter on independent test split.
Outputs evaluation/micro_llm_eval_results.json importable into WATEEN Training Studio.
"""

import json
import time
from pathlib import Path
import torch
from transformers import AutoTokenizer, AutoModelForCausalLM
from peft import PeftModel
from sklearn.metrics import f1_score, accuracy_score

BASE_MODEL = "Qwen/Qwen2.5-0.5B-Instruct"
ADAPTER_DIR = Path("models/wateen-micro-llm-lora")
TEST_PATH = Path("datasets/micro_llm_test.jsonl")


def run_eval(model, tokenizer, samples, label):
    preds_intent = []
    true_intent = []
    exact_matches = 0
    json_valid = 0
    latencies = []
    correct_examples = []
    error_examples = []

    model.eval()
    for row in samples:
        messages = [
            {"role": "system", "content": row["instruction"]},
            {"role": "user", "content": row["input"]},
        ]
        prompt = tokenizer.apply_chat_template(messages, tokenize=False, add_generation_prompt=True)
        inputs = tokenizer(prompt, return_tensors="pt").to(model.device)
        t0 = time.perf_counter()
        with torch.no_grad():
            out_ids = model.generate(**inputs, max_new_tokens=96, do_sample=False)
        latencies.append((time.perf_counter() - t0) * 1000)

        gen_text = tokenizer.decode(out_ids[0][inputs["input_ids"].shape[1]:], skip_special_tokens=True).strip()
        expected = json.loads(row["expected_output"])
        true_intent.append(expected["intent"])

        parsed_intent = "invalid_json"
        try:
            parsed = json.loads(gen_text)
            if isinstance(parsed, dict):
                json_valid += 1
                parsed_intent = parsed.get("intent", "missing_intent")
                if parsed == expected:
                    exact_matches += 1
        except Exception:
            pass

        preds_intent.append(parsed_intent)
        if parsed_intent == expected["intent"] and len(correct_examples) < 5:
            correct_examples.append({"input": row["input"], "expected": expected, "predicted": gen_text})
        elif parsed_intent != expected["intent"] and len(error_examples) < 5:
            error_examples.append({"input": row["input"], "expected": expected, "predicted": gen_text})

    n = len(samples)
    acc = accuracy_score(true_intent, preds_intent)
    macro_f1 = f1_score(true_intent, preds_intent, average="macro", zero_division=0)
    return {
        "stage": label,
        "test_samples": n,
        "intent_accuracy": round(float(acc), 4),
        "macro_f1": round(float(macro_f1), 4),
        "exact_match": round(exact_matches / max(1, n), 4),
        "json_validity_rate": round(json_valid / max(1, n), 4),
        "avg_inference_ms": round(sum(latencies) / max(1, len(latencies)), 2),
        "correct_examples": correct_examples,
        "error_examples": error_examples,
    }


def main():
    with open(TEST_PATH, "r", encoding="utf-8") as f:
        test_samples = [json.loads(line) for line in f][:200]

    tokenizer = AutoTokenizer.from_pretrained(BASE_MODEL, trust_remote_code=True)
    base_model = AutoModelForCausalLM.from_pretrained(
        BASE_MODEL,
        torch_dtype=torch.float16 if torch.cuda.is_available() else torch.float32,
        device_map="auto" if torch.cuda.is_available() else None,
        trust_remote_code=True,
    )

    before_metrics = run_eval(base_model, tokenizer, test_samples, "before_finetuning")

    finetuned_model = PeftModel.from_pretrained(base_model, str(ADAPTER_DIR))
    after_metrics = run_eval(finetuned_model, tokenizer, test_samples, "after_lora_finetuning")

    report = {
        "model_slug": "micro_llm",
        "model_name": "Qwen2.5-0.5B-Instruct + WATEEN LoRA",
        "before": before_metrics,
        "after": after_metrics,
    }
    Path("evaluation").mkdir(exist_ok=True)
    with open("evaluation/micro_llm_eval_results.json", "w", encoding="utf-8") as f:
        json.dump(report, f, ensure_ascii=False, indent=2)
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
