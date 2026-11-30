# Hey Ali wake-word model (Heed export) — public/models/hey_ali/

Browser-served Heed model for the phrase **"hey ali"**. The browser loads
ONLY `wake.onnx` from this folder (plus `wake.json` for its metadata).
`wake.int8.onnx` is the INT8-quantized export of the same model, kept here
for a future mobile path — it is bundled and recorded, but never loaded in
the browser. A copy also lives in `training/models/hey_ali/`.

## Files and verification

| File | Size (bytes) | SHA-256 | Verified |
| --- | --- | --- | --- |
| `wake.onnx` | 45,160 | `af0daca58ac190752fa1c12bb12602ffbf304d531c350ad05f4369d8d1375809` | ✅ input/output signatures verified with onnxruntime 1.32.0 (see below); smoke inference runs |
| `wake.int8.onnx` | 24,255 | `dacb5e613bd88df9e31bbc8dfc1a7989d87319b4db1205746677dd819fb74819` | ✅ INT8 export, same `mel` [batch, 40, 101] → `logit` signature verified with onnxruntime; mobile-only, never loaded in the browser |
| `wake.json` | 1,780 | `a9ba1bb2a9c45a00b96a3e5c4861d62dafaac1859fa30603e94657f06bd0b6a0` | ✅ read in full; threshold 0.617, phrase "hey ali" |
| `README.md` | 5,329 | `285294aaaf9397a73adf6efe5cf64b8db7bcbe7e621d577a5be43556d8e20d4e` | ✅ the export's own README, copied verbatim from the uploaded zip |

Source zip: `training/models/hey_ali/hey_ali_model.zip`
(57,368 bytes, SHA-256
`5c36615023d8edb3db5090ec050a844e7c053e51af846a3caea9f270d16e7a73`),
uploaded by Ali 15 Nov 2026. Original upload path:
`~/workspace/user/files/hey_ali_model.zip`.

To re-verify: `sha256sum public/models/hey_ali/*` and compare with the table
above.

## Model identity (verified on disk, 15 Nov 2026)

- **Phrase:** "hey ali"
- **Threshold:** 0.617 (sigmoid probability; trigger when raw prob >
  threshold for 2 consecutive frames, then 0.7 s refractory — see
  `wake.json`)
- **Architecture:** Heed "small" — 32 channels, 3 blocks (depthwise-separable
  convs), BatchNorm-style `input_norm`, single-logit classifier
- **ONNX opset:** 17 (matches the Heed exporter default)
- **Graph:** 11 nodes (fp32), Conv+ReLU fused (ORT extended graph
  optimization, per the export README)
- **Input:** `mel` — `['batch', 40, 101]` tensor(float) — log-mel features,
  NOT raw audio
- **Output:** `logit` — `['batch']` tensor(float); probability =
  `1 / (1 + exp(-logit))`
- **Parameters:** export README claims 10,513; the ONNX initializer tensors
  sum to 10,466 (difference 47 — counting-method difference or stale README
  figure; the graph loads and runs, so this is not a functional issue)

## Preprocessing contract (from wake.json — governs)

The model expects log-mel features, NOT raw audio. Apply in this exact
order (full constants table in the Stream 1 report / `heed` reference at
`training/heed-reference/`):

1. 8th-order Butterworth high-pass at 100 Hz (causal, single-pass) +
   50 Hz and 60 Hz notch filters (Q=30)
2. Peak normalize to −3 dBFS (≈ 0.707) — optional at inference; CMN makes
   log-mel invariant to constant scaling
3. Log-mel: STFT n_fft=512, win_length=400 (25 ms Hann, zero-padded to 512,
   centered), hop=160 (10 ms), 40 mel bins, 0–8000 Hz, `log(max(power, 1e-9))`
4. CMN: subtract per-clip mean across time per mel bin — **critical**;
   omitting it makes the model wildly inaccurate

Streaming: 1-second (16,000-sample) rolling buffer, score every ~100 ms hop
(1,600 samples), 101 mel frames per window.

Energy gate (skip the model entirely when it fails): RMS < −55 dBFS, or
voice-band (100–7000 Hz) power fraction < 0.15.

## Runtime

- Browser: `onnxruntime-web`, WASM execution provider. The Heed browser
  example pins `onnxruntime-web@1.18.0` via CDN; this project pins
  **`onnxruntime-web` 1.31.1** in `package.json` (newer; opset 17 is
  supported since 1.13+). The adapter stream must confirm 1.31.1 loads this
  opset-17 model at runtime — not yet tested.
- Reference implementation: `training/heed-reference/examples/inference_browser/`
  (`preprocessing.js`, `wakeword.js`, `filter-coeffs.js`) — read-only clone
  of https://github.com/AndreiBulzan/heed-wakeword (Heed v0.1.4, Apache-2.0).

## Licence / provenance

- Heed reference code is Apache-2.0 (see `training/heed-reference/LICENSE`).
- This model was trained by Ali and supplied as a Heed export (`heed_export_version: 1`).
  It is Ali's own model for his own phrase; no third-party model licence applies.

## What is NOT here

- ❌ No `wake.tflite` was supplied (the export README mentions TFLite for
  NNAPI/Core ML mobile delegates, but no `.tflite` file was in the zip).
  Mobile NPU deployment needs a separate export.
- ❌ No live-mic verification yet — the model loads and runs on synthetic
  input; detection of real "hey ali" speech on a device is untested.
