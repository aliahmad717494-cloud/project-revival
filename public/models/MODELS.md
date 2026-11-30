# Wake-word models (public/models/)

These are the genuine openWakeWord ONNX models, downloaded 14 Nov 2026 from the
official openWakeWord v0.5.1 GitHub release. They are served by Vite as static
assets so the browser wake-word engine can fetch them at runtime.

## Files and verification

| File | Size (bytes) | SHA-256 | Verified |
| --- | --- | --- | --- |
| `melspectrogram.onnx` | 1,087,958 | `ba2b0e0f8b7b875369a2c89cb13360ff53bac436f2895cced9f479fa65eb176f` | ✅ matches release |
| `embedding_model.onnx` | 1,326,578 | `70d164290c1d095d1d4ee149bc5e00543250a7316b59f31d056cff7bd3075c1f` | ✅ matches release |
| `hey_jarvis_v0.1.onnx` | 1,271,370 | `94a13cfe60075b132f6a472e7e462e8123ee70861bc3fb58434a73712ee0d2cb` | ✅ matches release |
| `silero_vad.onnx` (optional VAD) | 1,807,522 | `a35ebf52fd3ce5f1469b2a36158dba761bc47b973ea3382b3186ca15b1f5af28` | ⚠️ size matches the release asset listing; no official checksum was published for this file, so the hash above is the observed hash of the downloaded file, not a match against a publisher checksum |
| `hey_ali/wake.onnx` (Heed export for "Hey Ali") | 45,160 | `af0daca58ac190752fa1c12bb12602ffbf304d531c350ad05f4369d8d1375809` | ✅ signature verified with onnxruntime-web 1.31.1 (input `mel` [batch, 40, 101], output `logit`); see `hey_ali/MODELS.md` for the full identity and the `wake.json` sidecar (threshold 0.617) |

Source URLs (all under the v0.5.1 release):

- https://github.com/dscripka/openWakeWord/releases/download/v0.5.1/melspectrogram.onnx
- https://github.com/dscripka/openWakeWord/releases/download/v0.5.1/embedding_model.onnx
- https://github.com/dscripka/openWakeWord/releases/download/v0.5.1/hey_jarvis_v0.1.onnx
- https://github.com/dscripka/openWakeWord/releases/download/v0.5.1/silero_vad.onnx

Release page: https://github.com/dscripka/openWakeWord/releases/tag/v0.5.1

To re-verify: `sha256sum public/models/*.onnx` and compare with the table above.

## Licences

- openWakeWord **code** is Apache-2.0.
- The **pre-trained models** (including `hey_jarvis_v0.1.onnx`) are
  **CC BY-NC-SA 4.0 — non-commercial, prototype-only**. They may be used in
  this prototype but must not be used in a commercial product without a
  different licence / model.
- Silero VAD is part of the same release bundle; see the openWakeWord
  repository for its licence terms.

## What is (and is not) here

- ✅ `hey_jarvis_v0.1.onnx` — a pre-trained openWakeWord model. The phrase
  **"Hey Jarvis"** can be detected hands-free with the openWakeWord provider.
- ✅ `hey_ali/wake.onnx` — Ali's own Heed export for the phrase **"Hey Ali"**
  (uploaded 15 Nov 2026; threshold 0.617; see `hey_ali/MODELS.md`). It can be
  detected hands-free with the **Heed** provider only — it is a log-mel model
  (`mel` [?, 40, 101] → `logit`) and the openWakeWord engine cannot run it.
  The model registry (`src/modules/wake-word/model-registry.ts`) classifies
  every model file by its real ONNX signature before any engine loads it, so
  a Heed file is never handed to openWakeWord (and vice versa).
- ❌ There is **NO `hey_ali.onnx` file** (the LiveKit WakeWord 2.x format) in
  this folder, and none is needed: "Hey Ali" is served by the Heed export
  above. If a `hey_ali.onnx` ever appears, the registry classifies it by
  signature and reports it as `needs_livekit_client` — it is never treated
  as available, and no engine loads it.
- ❌ No model file in this folder is a placeholder, a renamed copy of another
  model, or generated locally. If a download or hash check fails, the file is
  not substituted — the engine refuses to start instead.

## How the engine uses them

The browser adapters load, in order: the openWakeWord adapter
(`src/modules/wake-word/openwakeword-adapter.ts`) loads `melspectrogram.onnx` →
`embedding_model.onnx` → `silero_vad.onnx` → the keyword model for the active
phrase (e.g. `hey_jarvis_v0.1.onnx`); the Heed adapter
(`src/modules/wake-word/heed-adapter.ts`) loads ONLY `hey_ali/wake.onnx` +
`hey_ali/wake.json` and no openWakeWord files. All inference runs locally in
the browser via `onnxruntime-web` (WASM); no audio leaves the device.
