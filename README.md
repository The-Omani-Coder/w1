# WATEEN AI | وَتِين — الحياة تستحق ألا تنتظر
> **Predict. Connect. Care.** — National Artificial Intelligence Hackathon (Sultanate of Oman · North Al Batinah Pilot)

WATEEN AI is a bilingual (Arabic RTL / English LTR), WCAG 2.2 AA accessible healthcare capacity forecasting, appointment balancing, atomic slot-rescue, post-visit care coordination, and medical AI platform built specifically for **North Al Batinah** (Sohar, Saham, Al Khabourah, Al Suwaiq, Liwa, Shinas) and aligned with all **10 priorities of Oman Vision 2040**.

---

## Core Pillars & Architecture

1. **Generative Micro LLM (`micro-llm/`, `datasets/`, `notebooks/WATEEN_Micro_LLM_Training.ipynb`)**
   - Base architecture: `Qwen/Qwen2.5-0.5B-Instruct` with LoRA PEFT (`peft`, `transformers`).
   - Generated bilingual Omani Arabic / MSA / English JSONL dataset (`3,637` deduplicated examples across `train`/`val`/`test` with `0` train/test overlap).
   - Serves via `POST /api/micro-llm/predict` proxying `MICRO_LLM_ENDPOINT` (`micro-llm/serve_micro_llm.py`) or reporting `not_connected` honestly when GPU weights are not yet attached.

2. **Object Detection (`object-detection/`, `vision_dataset/`, `notebooks/WATEEN_Object_Detection_Training.ipynb`)**
   - Ultralytics `YOLO11n` pipeline targeting 5 home medical devices: `blood_pressure_monitor`, `digital_thermometer`, `glucose_meter`, `pulse_oximeter`, `stethoscope`.
   - `POST /api/vision/detect` connects to `VISION_ENDPOINT` (`object-detection/serve_object_detection.py`), or offers a clearly separated **Gemini Multimodal Educational Inspection** option. Never emits fake bounding boxes.

3. **Smart Healthcare & Sustainable Integration**
   - **WATEEN Flow**: Live OLS Linear Regression, Random Forest, and Gradient Boosting clinic demand forecasting + What-If simulator.
   - **WATEEN Balance**: Constraint-based optimizer enforcing zero violations (`specialtyMatch`, `serviceAvailable`, `referralEligible`, `doctorAvailable`, `capacityNotExceeded`, `priorityRespected`, `requiresPatientApproval`) + Python OR-Tools script (`optimization/wateen_balance_ortools.py`).
   - **WATEEN Slot Rescue**: Atomic SQLite transactions (`BEGIN IMMEDIATE` + partial `UNIQUE` index) converting cancellations into instant waitlist rescues without double booking.
   - **WATEEN Predict**: No-show risk classification (Logistic Regression / Random Forest / Gradient Boosting) strictly for supportive reminders — auto-cancellation prohibited.
   - **WATEEN Care & Doctor**: Pre-visit & post-discharge check-ins linked directly to clinician alerts.
   - **WATEEN أسرتي & Knowledge**: Consent-gated family access and MOH/WHO RAG guidance.
   - **WATEEN Green**: Travel distance, fuel, and CO₂ emission delta verification + future solar remote clinic concept.

4. **WATEEN Chat, RBAC & Judge Experience**
   - Real `@google/genai` SDK (`gemini-4-hydrogen`) + optional OpenAI provider adapter with SSE streaming and 11 live SQLite database tools.
   - 4 Demo Accounts (PIN `1234`): Patient `00000001`, Doctor `00000002`, Health Admin `00000003`, Tech Supervisor `00000004`.
   - `THE WATEEN EXPERIENCE`: 10-scene interactive judge walkthrough with authenticated session reset.

---

## Local Setup & Commands

```bash
npm install
cp .env.example .env
# Add GEMINI_API_KEY in .env (server-side only)
npm run dev
```

### Verification & Testing
```bash
npm run lint     # TypeScript typecheck (tsc --noEmit)
npm run build    # Production Vite bundle
npm test         # Runs full integration suite & generates docs/TEST_REPORT.md
```

### External Colab GPU Training (Micro LLM & YOLO11n)
1. Upload `notebooks/WATEEN_Micro_LLM_Training.ipynb` + `datasets/*.jsonl` to Google Colab (T4 GPU), run training, export JSON metrics, and import them inside **Training Studio** (`00000004`).
2. Populate `vision_dataset/images/{train,val,test}` & labels, run `notebooks/WATEEN_Object_Detection_Training.ipynb` in Colab, and set `MICRO_LLM_ENDPOINT` / `VISION_ENDPOINT` in `.env` when running `serve_micro_llm.py` and `serve_object_detection.py`.

### Render Deployment
Configured via `render.yaml` (`npm install --include=dev && npm run build` and `npm start` serving Express + built Vite bundle on port `3000`/`$PORT`).
