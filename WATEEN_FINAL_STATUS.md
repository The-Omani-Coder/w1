# WATEEN — Final Status Report

**Date:** 2026-12-03 · **Scope:** repair of the existing project (no redesign, no new features). Only 8 files were changed (plus the esbuild version fix in `package.json`) and 2 were added (launcher). Design, colours, Arabic RTL layout, navigation and content are unchanged.

## What was broken → what was fixed

| # | Problem (verified) | Fix | File |
|---|---|---|---|
| 1 | **Vision Lab showed an empty panel on any error** (no Gemini key, bad key, busy model, too-large image). `error` / `error_ar` were never displayed. | The error is shown in a red box with the technical detail and a button to the static device guide (Knowledge tab). The response status (`resp.ok`) is now checked. | `src/components/ChatAndVisionView.tsx` |
| 2 | **Camera never worked.** The `<video>` element appears only after the stream starts, so the stream was never attached. The preview was black and "Capture" saved a blank image. | The stream is attached once the video element exists. Capture waits for a real frame. A clear message appears when the page is not secure (needs https or localhost). | same |
| 3 | **Phone photos failed.** A normal 12 MB photo became a 16 MB upload, over the server's 8 MB limit. | Uploads and captures are resized to at most 1280 px JPEG before sending (tested: 12 MB → 0.65 MB). | same |
| 4 | Oversized or malformed requests got an HTML error page the UI could not read. | `/api` errors now return bilingual JSON (413 says "image too large"). | `server.ts` |
| 5 | **No fallback when the Gemini model is unavailable for the key** (404, quota 429). Only 503 was handled, so chat and vision failed completely. | Chat, status check, Gemini Vision and Voice AI retry automatically on `gemini-3.1-flash-lite`. | `ai-providers/providerAdapter.ts`, `server.ts` |
| 6 | Gemini Vision ignored the shared model setting and returned errors without Arabic text. | It uses the same model selection plus fallback, and gives clear Arabic errors (bad key / busy / failed). | `server.ts` |
| 7 | Error messages told users to use "Settings > Secrets" (AI Studio only). | Messages now point to the `.env` file / Render Environment. | `providerAdapter.ts`, `server.ts` |
| 8 | **Render deploy would fail.** `NODE_ENV=production` makes `npm install` skip devDependencies (`tsx`, `typescript`, `tailwindcss`), so the build and start fail. The Node version was not pinned (`node:sqlite` needs 22.13+). | Build uses `npm install --include=dev`, `NODE_VERSION=22`, and `"engines": ">=22.13.0"`. | `render.yaml`, `package.json` |
| 9 | Test runner could not start on Windows (`.bin/tsx` shim, negative-PID kill). | Runs tsx through `node` and stops the server in a Windows-safe way. | `tests/run_tests.ts` |
| 10 | No one-click start. | Added `START_WATEEN.bat` + `scripts/start-wateen.mjs`. | new |
| 11 | **`npm install` failed (ERESOLVE)**: devDependency `esbuild ^0.25` conflicts with Vite 8's required `esbuild ^0.27/^0.28` (Bun, used by AI Studio, does not enforce this; npm does). Found on a real Windows run. | `esbuild` → `^0.28.0`. All other peer requirements in `bun.lock` checked: no other conflicts. Launcher retries once with `--legacy-peer-deps` as a safety net. | `package.json`, `scripts/start-wateen.mjs` |

**Checked and found NOT broken:** the model id `gemini-4-hydrogen` is a real, current Gemini model (released 12 Nov 2026), and `gemini-3.1-flash-lite` is a stable id. Every frontend API call matches an existing server route. All package versions exist (they match the bundled `bun.lock`).

**YOLO:** no YOLO training or hosting was added, as instructed. YOLO mode still honestly reports "not connected" and never makes up detection boxes. Real image analysis uses the existing Gemini mode, which is clearly labelled as not YOLO.

## Tests actually run

The test machine had **no access to the npm registry**, so the real packages (Express, Vite, Tailwind, @google/genai, lucide-react) could not be installed. Testing used the real project code with small temporary substitutes for those packages. The substitutes are not included in the ZIP.

| Test | Result |
|---|---|
| Project's own 12 integration tests (auth, RBAC, atomic booking, slot rescue, care→doctor alerts, ML forecast / no-show / balance, Green, vision honesty, AI status/SSE chat, telemetry, Voice) | **12/12 pass**, before and after the fixes (no regressions) |
| Headless Chromium: all 7 views as guest and as each of the 4 demo roles (35 page visits) | **No JS errors, no stuck loaders, all 4 logins work, RTL kept** |
| Vision without a key: sample image, 12 MB upload, camera capture | Clear error shown every time (before: empty panel) |
| Vision with a working key and with a "model not found" key | Results shown with transparency note and device guide. Automatic fallback works for sample, upload and camera |
| Camera (Chromium fake camera) | Before: no stream, blank 3 KB capture. After: live 640×480 stream, real frame captured |
| Chat: no key / bad key / working key / model-404 key | Clear bilingual error, or a streamed answer through the fallback |
| Launcher on Linux (same script the `.bat` runs) | Creates `.env`, explains a failed first install, skips the build when up to date, rebuilds after edits, avoids ports in use, reuses a running copy (no duplicate), waits for health, Ctrl+C stops the server, data kept after restart |

## Not verified here (needs your machine)

- **Real Google Gemini calls.** No API key was provided, so live AI answers are untested. The code paths were tested with a simulated SDK.
- **`npm install` + `vite build` + `tsc` with the real packages.** The registry was unreachable. The first run of `START_WATEEN.bat` performs these steps.
- **Running `START_WATEEN.bat` on Windows itself.** The batch file was reviewed. Its logic was tested on Linux through the shared Node script.
- **The public Render deployment.** Not accessed.
- Full Tailwind styling and mobile layout in a real browser. These were not changed, but not visually re-checked.

## What you still need to do

1. Install **Node.js 22.13+ LTS** (one time).
2. For the AI features, put a **Gemini API key** in `.env` (see `START_HERE.md`).
3. Optional, Render: set `GEMINI_API_KEY` in the Render Environment tab. The `starter` plan + 1 GB disk in `render.yaml` are paid Render features (unchanged from the original).
