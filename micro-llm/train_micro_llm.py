#!/usr/bin/env python3
"""
WATEEN AI — Generative Micro LLM LoRA Fine-Tuning Script
Base model: Qwen/Qwen2.5-0.5B-Instruct (Apache 2.0)
Requires GPU environment (e.g., Google Colab T4/L4) with PyTorch, Transformers, and PEFT.
"""

import json
import os
from pathlib import Path
import torch
from datasets import load_dataset
from transformers import (
    AutoTokenizer,
    AutoModelForCausalLM,
    TrainingArguments,
    Trainer,
    DataCollatorForSeq2Seq,
    EarlyStoppingCallback,
)
from peft import LoraConfig, get_peft_model, TaskType

CONFIG_PATH = Path("micro-llm/micro_llm_config.json")
with open(CONFIG_PATH, "r", encoding="utf-8") as f:
    CFG = json.load(f)

BASE_MODEL = CFG["base_model"]
OUTPUT_DIR = Path("models/wateen-micro-llm-lora")
OUTPUT_DIR.mkdir(parents=True, exist_ok=True)


def format_chat_prompt(sample, tokenizer):
    messages = [
        {"role": "system", "content": sample["instruction"]},
        {"role": "user", "content": sample["input"]},
        {"role": "assistant", "content": sample["expected_output"]},
    ]
    text = tokenizer.apply_chat_template(messages, tokenize=False, add_generation_prompt=False)
    tokenized = tokenizer(
        text,
        truncation=True,
        max_length=CFG["training"]["max_seq_length"],
        padding=False,
    )
    tokenized["labels"] = tokenized["input_ids"].copy()
    return tokenized


def main():
    torch.manual_seed(CFG["training"]["seed"])
    tokenizer = AutoTokenizer.from_pretrained(BASE_MODEL, trust_remote_code=True)
    if tokenizer.pad_token is None:
        tokenizer.pad_token = tokenizer.eos_token

    model = AutoModelForCausalLM.from_pretrained(
        BASE_MODEL,
        torch_dtype=torch.float16 if torch.cuda.is_available() else torch.float32,
        device_map="auto" if torch.cuda.is_available() else None,
        trust_remote_code=True,
    )

    lora_cfg = LoraConfig(
        task_type=TaskType.CAUSAL_LM,
        r=CFG["lora"]["r"],
        lora_alpha=CFG["lora"]["lora_alpha"],
        lora_dropout=CFG["lora"]["lora_dropout"],
        target_modules=CFG["lora"]["target_modules"],
    )
    model = get_peft_model(model, lora_cfg)
    model.print_trainable_parameters()

    dataset = load_dataset(
        "json",
        data_files={
            "train": "datasets/micro_llm_train.jsonl",
            "validation": "datasets/micro_llm_val.jsonl",
        },
    )
    tokenized_ds = dataset.map(
        lambda row: format_chat_prompt(row, tokenizer),
        remove_columns=dataset["train"].column_names,
    )

    args = TrainingArguments(
        output_dir=str(OUTPUT_DIR),
        num_train_epochs=CFG["training"]["epochs"],
        per_device_train_batch_size=CFG["training"]["batch_size"],
        per_device_eval_batch_size=CFG["training"]["batch_size"],
        gradient_accumulation_steps=CFG["training"]["gradient_accumulation_steps"],
        learning_rate=CFG["training"]["learning_rate"],
        eval_strategy="epoch",
        save_strategy="epoch",
        logging_steps=20,
        load_best_model_at_end=True,
        metric_for_best_model="eval_loss",
        greater_is_better=False,
        seed=CFG["training"]["seed"],
        fp16=torch.cuda.is_available(),
        report_to="none",
    )

    trainer = Trainer(
        model=model,
        args=args,
        train_dataset=tokenized_ds["train"],
        eval_dataset=tokenized_ds["validation"],
        data_collator=DataCollatorForSeq2Seq(tokenizer=tokenizer, padding=True),
        callbacks=[EarlyStoppingCallback(early_stopping_patience=CFG["training"]["early_stopping_patience"])],
    )

    train_result = trainer.train()
    eval_result = trainer.evaluate()

    model.save_pretrained(str(OUTPUT_DIR))
    tokenizer.save_pretrained(str(OUTPUT_DIR))

    trainable_params = sum(p.numel() for p in model.parameters() if p.requires_grad)
    total_params = sum(p.numel() for p in model.parameters())

    log_payload = {
        "model_slug": "micro_llm",
        "base_model": BASE_MODEL,
        "total_parameters": total_params,
        "trainable_parameters": trainable_params,
        "epochs_completed": trainer.state.epoch,
        "learning_rate": CFG["training"]["learning_rate"],
        "batch_size": CFG["training"]["batch_size"],
        "train_loss": train_result.training_loss,
        "val_loss": eval_result.get("eval_loss"),
        "log_history": trainer.state.log_history,
    }
    Path("evaluation").mkdir(exist_ok=True)
    with open("evaluation/micro_llm_training_log.json", "w", encoding="utf-8") as f:
        json.dump(log_payload, f, ensure_ascii=False, indent=2)
    print("Saved adapter weights to", OUTPUT_DIR)


if __name__ == "__main__":
    main()
