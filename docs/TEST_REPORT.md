# WATEEN AI — Automated Verification & Test Report

- Executed At: 2026-12-02T08:52:40.550Z
- Target: Live Express + SQLite + Vite server on port 3244
- Summary: **12/12 Passed**, **0 Failed**

| # | Test Case | Status | Duration | Observed Output |
|---|-----------|--------|----------|-----------------|
| 1 | 1. Health & Database Initialization | PASS | 6ms | Seeded 7 MOH directory facilities in SQLite |
| 2 | 2. Demo Login Across All 4 Roles + Invalid PIN Rejection | PASS | 330ms | All 4 roles authenticated; wrong PIN rejected with HTTP 401 |
| 3 | 3. Real Civil ID Registration Blocked & SIM Registration Forced to Patient Role | PASS | 61ms | Real Civil ID blocked (400); SIM-9876 created strictly as patient role (201) |
| 4 | 4. Strict RBAC & Family Consent Enforcement | PASS | 18ms | Doctor dashboard, Command overview, Training import, and unauthorized Family access all enforced HTTP 403 |
| 5 | 5. Atomic Concurrency Double-Booking Prevention & Slot Rescue | PASS | 75ms | Concurrent slot race resolved strictly as [200, 409]; Rescue offer saved 42 days |
| 6 | 6. Patient Care Check-In -> Doctor Alert Linkage | PASS | 13ms | Patient check-in #2 flagged review_suggested and surfaced in Doctor dashboard |
| 7 | 7. Live ML Forecasting, No-Show Classifier & Zero-Violation Optimization | PASS | 63ms | Forecast (Random Forest (12 Trees)), No-Show (Logistic Regression), Balance violations=0 |
| 8 | 8. WATEEN Green Carbon Delta Verification | PASS | 8ms | Shorter trip saved 651.88 kg CO2; longer trip honestly flagged shorterDistanceAchieved=false |
| 9 | 9. Honest Micro LLM, Vision Detection & Training Schema Gate | PASS | 14ms | Micro LLM source=not_connected, Vision honest status=awaiting_yolo_weights, Training schema rejected invalid & accepted valid run |
| 10 | 10. Live AI Status Probe, SSE Chat Error/Stream Handling & Authenticated Reset | PASS | 470ms | AI Status: disconnected (gemini/gemini-4-hydrogen); SSE responded cleanly; authenticated reset 200 |
| 11 | 11. Real AI Telemetry & Chatbot Answer Satisfaction Metrics | PASS | 129ms | Telemetry totalRequests=1, model=gemini-4-hydrogen; Chat UX satisfaction=100% with scientific disclaimer |
| 12 | 12. WATEEN Voice Feedback, Privacy Consent Gate & Status Workflow | PASS | 25ms | Voice saved (2 reviews, avg 4.5); privacy consent gate enforced; Voice AI HTTP 503 |

## Notes on Unconnected External GPU Runtimes
- `MICRO_LLM_ENDPOINT` and `VISION_ENDPOINT` run as separate Python FastAPI microservices (`micro-llm/serve_micro_llm.py`, `object-detection/serve_object_detection.py`) backed by Google Colab T4 GPU weights.
- When those external endpoints are unconfigured, WATEEN AI explicitly reports `not_connected` / `awaiting_yolo_weights` without generating synthetic bounding boxes or fabricated training metrics.
