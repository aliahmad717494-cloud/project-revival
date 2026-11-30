// @ts-nocheck
/** First-run setup wizard — "Welcome to Ali AI / Let's set up your voice assistant".
 *
 * Shown once (localStorage flag in modules/setup/setup.ts). Skippable at
 * EVERY step and as a whole ("Skip setup"); skipping never blocks the app.
 *
 * Honesty rules built into the copy (not just docs):
 * - Step 4 (calibration) is labelled microphone calibration / audio-quality
 *   check / local evaluation ONLY — never "training a universal model".
 * - Step 5 (final test) states exactly what it can prove: mic + tap-to-talk
 *   recognition, and — when the wake phrase has no model — it explicitly
 *   does NOT test "Hey Ali" detection.
 * - Calibration recordings stay on this device (localStorage, same prefix
 *   the Privacy screen counts/deletes) and the step has a delete control.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  SETUP_STEPS, completeSetupState, finalTestExpectation, nextStepId, skipSetupState, stepIndex,
  type SetupStepId,
} from '../modules/setup/setup';
import {
  deleteAllCalibrationSamples, listCalibrationSamples, saveCalibrationSample,
  type CalibrationSample,
} from '../modules/setup/calibration-samples';
import { BrowserSpeechToText } from '../modules/speech-to-text/browser-provider';
import { sttLocalesForLanguage } from '../modules/speech-to-text/locales';
import { resolveModel } from '../modules/wake-word/model-registry';
import StartupPermissions, { startupPermissionsDecided } from './StartupPermissions';

const CALIBRATION_CLIP_MS = 2500;
const LEVEL_PASS = 0.05;

interface Props {
  wakePhrase: string;
  onComplete: () => void;
  onSkip: () => void;
}

function uid(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : String(Date.now() + Math.random());
}

export default function FirstRunSetup({ wakePhrase, onComplete, onSkip }: Props) {
  // §AL Stream 2: the startup permission flow (mic / notifications /
  // off-screen wake + battery guidance) runs first, once. The wizard
  // below is untouched — this only gates it on the permissions step.
  const [permsDone, setPermsDone] = useState(() => startupPermissionsDecided());
  const [step, setStep] = useState<SetupStepId>('welcome');
  const [micStatus, setMicStatus] = useState<'unknown' | 'granted' | 'denied' | 'unavailable'>('unknown');
  const [micError, setMicError] = useState<string | null>(null);
  const [level, setLevel] = useState(0);
  const [peak, setPeak] = useState(0);
  const [samples, setSamples] = useState<CalibrationSample[]>(() => listCalibrationSamples(localStorage));
  const [recording, setRecording] = useState(false);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<string | null>(null);
  const [testRunning, setTestRunning] = useState(false);

  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const peakRef = useRef(0);
  const rafRef = useRef(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const sttRef = useRef<BrowserSpeechToText | null>(null);

  const wakeModel = resolveModel(wakePhrase);
  const stepDef = SETUP_STEPS[stepIndex(step)];

  const stopStream = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    try { recorderRef.current?.stop(); } catch { /* ignore */ }
    recorderRef.current = null;
    sttRef.current?.abort();
    audioCtxRef.current?.close().catch(() => { /* ignore */ });
    audioCtxRef.current = null;
    analyserRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setLevel(0);
  }, []);

  useEffect(() => stopStream, [stopStream]);

  // Live level meter from the real mic analyser (shared by mic-test + calibration).
  const startMeter = useCallback((stream: MediaStream) => {
    try {
      const ctx = new AudioContext();
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const an = ctx.createAnalyser();
      an.fftSize = 256;
      source.connect(an);
      analyserRef.current = an;
      const data = new Uint8Array(64);
      const tick = () => {
        an.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += Math.abs(data[i] - 128);
        const lv = Math.min(1, sum / data.length / 18);
        peakRef.current = Math.max(peakRef.current, lv);
        setLevel(lv);
        setPeak(peakRef.current);
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch { /* meter unavailable — the permission result still stands */ }
  }, []);

  const requestMic = useCallback(async (): Promise<MediaStream | null> => {
    setMicError(null);
    if (streamRef.current) return streamRef.current;
    if (!navigator.mediaDevices?.getUserMedia) {
      setMicStatus('unavailable');
      setMicError('This browser cannot open a microphone (getUserMedia is unavailable). Tap-to-talk still needs a microphone, so try Chrome or Edge.');
      return null;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      setMicStatus('granted');
      return stream;
    } catch (e) {
      const name = e instanceof DOMException ? e.name : '';
      setMicStatus('denied');
      setMicError(name === 'NotAllowedError'
        ? 'Microphone access was denied. Allow the microphone in your browser address bar (or site settings), then try again — or skip this step.'
        : 'No microphone was found, or it could not be opened. Check that a microphone is connected and not used by another app.');
      return null;
    }
  }, []);

  const goNext = useCallback(() => {
    const next = nextStepId(step);
    setStep(next);
    if (next === 'done') {
      stopStream();
      completeSetupState(next);
      onComplete();
    }
  }, [step, stopStream, onComplete]);

  const skipAll = useCallback(() => {
    stopStream();
    skipSetupState(step);
    onSkip();
  }, [step, stopStream, onSkip]);

  const refreshSamples = useCallback(() => {
    setSamples(listCalibrationSamples(localStorage));
  }, []);

  const audioStoredNote = (dataUrl: string | null) =>
    dataUrl ? 'audio stored on this device only' : 'audio could not be stored here — level check only';

  const recordOne = useCallback(async () => {
    setSaveNotice(null);
    const stream = await requestMic();
    if (!stream) return;
    if (!analyserRef.current) startMeter(stream);
    peakRef.current = 0;
    const startedAt = Date.now();
    const finish = (blob: Blob | null) => {
      const durationMs = Date.now() - startedAt;
      const peakLevel = peakRef.current;
      const save = (dataUrl: string | null) => {
        const sample: CalibrationSample = {
          id: uid(), phrase: wakePhrase, at: Date.now(), durationMs,
          peakLevel, mimeType: blob?.type ?? '', dataUrl, audioStored: dataUrl !== null,
        };
        const res = saveCalibrationSample(localStorage, sample);
        if (res.ok) {
          setSaveNotice(`Saved sample ${samples.length + 1} of 10 — ${Math.round(peakLevel * 100)}% peak level, ${audioStoredNote(dataUrl)}. This is a local calibration sample only; it does not train a wake-word model.`);
          refreshSamples();
        } else if (res.reason === 'max-reached') {
          setSaveNotice('You already have 10 samples saved. Delete some below before recording more.');
        } else {
          setSaveNotice('Could not save this sample on this device (storage full or blocked). The level check above still stands.');
        }
        setRecording(false);
      };
      if (blob && blob.size > 0 && typeof FileReader !== 'undefined') {
        const reader = new FileReader();
        reader.onload = () => save(typeof reader.result === 'string' ? reader.result : null);
        reader.onerror = () => save(null);
        reader.readAsDataURL(blob);
      } else {
        save(null); // MediaRecorder produced nothing — keep the level check only
      }
    };
    if (!('MediaRecorder' in window)) {
      // No recorder in this browser: record the level check only, honestly.
      setRecording(true);
      setTimeout(() => finish(null), CALIBRATION_CLIP_MS);
      return;
    }
    try {
      const chunks: Blob[] = [];
      const rec = new MediaRecorder(stream);
      recorderRef.current = rec;
      rec.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };
      rec.onstop = () => finish(new Blob(chunks, { type: rec.mimeType || 'audio/webm' }));
      rec.onerror = () => { setRecording(false); setSaveNotice('Recording failed in this browser. The level meter above still works.'); };
      setRecording(true);
      rec.start();
      window.setTimeout(() => { try { if (rec.state !== 'inactive') rec.stop(); } catch { /* ignore */ } }, CALIBRATION_CLIP_MS);
    } catch {
      setRecording(false);
      setSaveNotice('Recording is not available in this browser. The level meter above still works.');
    }
  }, [requestMic, startMeter, wakePhrase, samples.length, refreshSamples]);

  const deleteSamples = useCallback(() => {
    const n = deleteAllCalibrationSamples(localStorage);
    refreshSamples();
    setSaveNotice(n > 0 ? `Deleted ${n} saved sample(s) from this device.` : 'No saved samples to delete.');
  }, [refreshSamples]);

  // Rules of Hooks: every hook must run on EVERY render, in the same
  // order — including this one. It used to sit below the early return
  // for the permissions step, so the first render (permissions) ran
  // 27 hooks and the next render (wizard) ran 28; React threw
  // "Rendered more hooks than during the previous render" (minified
  // error #310) the moment the user left the permissions step, on
  // BOTH the Skip and Continue paths, and the wizard could never be
  // left. The callback is only *called* from the final-test step,
  // which renders only after the permissions step, so moving the
  // definition up here changes no behaviour — it only makes the
  // hook order identical on every render.
  const runFinalTest = useCallback(() => {
    const stt = new BrowserSpeechToText();
    sttRef.current = stt;
    if (!stt.isSupported) {
      setTestResult('Speech recognition is not supported in this browser, so this test cannot run here. Try Chrome or Edge on desktop, or Chrome on Android.');
      return;
    }
    setTestRunning(true);
    setTestResult(null);
    const lang = sttLocalesForLanguage('ur-en')[0];
    stt.start(lang, {
      onResult: (r) => {
        if (r.isFinal) {
          stt.stop();
          setTestRunning(false);
          setTestResult(`Heard: “${r.transcript}”. Microphone and speech recognition work. This proves tap-to-talk — it does not prove “${wakePhrase}” wake-word detection.`);
        }
      },
      onError: (code) => {
        setTestRunning(false);
        setTestResult(code === 'no-speech'
          ? 'I did not hear any speech. Try again, a little closer to the microphone.'
          : code === 'not-allowed'
            ? 'Microphone access was denied for speech recognition. Allow it in site settings and try again.'
            : `Speech recognition failed (${code}). Check your connection and try again.`);
      },
      onEnd: () => setTestRunning(false),
    }, { locales: sttLocalesForLanguage('ur-en') });
  }, [wakePhrase]);

  // §AL Stream 2: permissions first — the wizard renders only after
  // the user finishes (or skips) the permission flow.
  if (!permsDone) {
    return <StartupPermissions onComplete={() => setPermsDone(true)} />;
  }

  return (
    <div className="setup-card" aria-label="First-run setup">
      <div className="setup-progress" aria-label={`Step ${stepIndex(step) + 1} of ${SETUP_STEPS.length}`}>
        {SETUP_STEPS.map((s) => (
          <span key={s.id} className={`setup-dot ${stepIndex(s.id) <= stepIndex(step) ? 'done' : ''}`} aria-hidden />
        ))}
      </div>
      <h2>{stepDef.title}</h2>
      <p className="setup-desc">{stepDef.description}</p>

      {step === 'welcome' && (
        <p className="setup-desc">
          Your voice assistant runs in this browser with free browser speech services.
          Your wake phrase is “{wakePhrase}”. Nothing is uploaded by this app itself.
        </p>
      )}

      {step === 'mic-permission' && (
        <div className="setup-step">
          <p>Microphone: <strong>{micStatus}</strong></p>
          {micError && <p className="error-banner" role="alert">{micError}</p>}
          <button className="btn primary" onClick={() => void requestMic()} disabled={micStatus === 'granted'}>
            {micStatus === 'granted' ? '✓ Microphone allowed' : 'Allow microphone'}
          </button>
        </div>
      )}

      {step === 'mic-test' && (
        <div className="setup-step">
          <p>Tap “Test microphone”, then speak normally. The bar should move and the peak should pass 5%.</p>
          <div className="level-meter" aria-label={`Microphone level ${Math.round(level * 100)} percent`}>
            <div className="level-fill" style={{ width: `${Math.round(level * 100)}%` }} />
          </div>
          <p>Live level: <strong>{Math.round(level * 100)}%</strong> · Peak: <strong>{Math.round(peak * 100)}%</strong> · {peak >= LEVEL_PASS ? '✓ Microphone hears you' : 'Speak to test — peak below 5% so far'}</p>
          <button className="btn primary" onClick={() => void (async () => { const s = await requestMic(); if (s) startMeter(s); })()}>Test microphone</button>
        </div>
      )}

      {step === 'wake-phrase' && (
        <div className="setup-step">
          <p className="current-phrase">Your wake phrase is “{wakePhrase}”.</p>
          <p>{wakeModel.explanation}</p>
          <p className="setup-desc">
            {wakeModel.status === 'available'
              ? 'A model for this phrase is bundled, so hands-free waking can work when wake-word listening is switched on in Admin.'
              : 'There is no model for this phrase in this build, so hands-free waking is not possible yet. Tap-to-talk works now; the phrase can be changed by an Admin.'}
          </p>
          <p>Lock-screen wake-up is OFF by default — you choose.</p>
        </div>
      )}

      {step === 'calibration' && (
        <div className="setup-step">
          <p>
            <strong>Optional — microphone calibration and audio-quality check only.</strong>{' '}
            Saying “{wakePhrase}” here does <strong>not</strong> train a universal wake-word model
            and does not make the phrase detectable hands-free. It only checks that your
            microphone records the phrase clearly.
          </p>
          <div className="level-meter" aria-label={`Microphone level ${Math.round(level * 100)} percent`}>
            <div className="level-fill" style={{ width: `${Math.round(level * 100)}%` }} />
          </div>
          <p>Samples saved on this device: <strong>{samples.length} / 10</strong></p>
          <div className="admin-actions">
            <button className="btn primary" onClick={() => void recordOne()} disabled={recording || samples.length >= 10}>
              {recording ? '● Recording… say “Hey Ali”' : `Record “${wakePhrase}” (${CALIBRATION_CLIP_MS / 1000}s)`}
            </button>
            <button className="btn" onClick={deleteSamples} disabled={samples.length === 0}>
              Delete saved samples ({samples.length})
            </button>
          </div>
          {samples.length > 0 && (
            <ul className="transcript-list">
              {samples.map((s) => (
                <li key={s.id}>“{s.phrase}” · {new Date(s.at).toLocaleTimeString()} · peak {Math.round(s.peakLevel * 100)}% · {s.audioStored ? 'audio on this device' : 'level check only'}</li>
              ))}
            </ul>
          )}
          {saveNotice && <p className="notice notice-info" role="status">{saveNotice}</p>}
          <p className="setup-desc">Calibration is optional — you can skip this step.</p>
        </div>
      )}

      {step === 'final-test' && (
        <div className="setup-step">
          <p>{finalTestExpectation(wakePhrase, wakeModel.status)}</p>
          <div className="admin-actions">
            <button className="btn primary" onClick={runFinalTest} disabled={testRunning}>
              {testRunning ? 'Listening… speak a command' : 'Test tap-to-talk'}
            </button>
          </div>
          {testResult && <p className="notice notice-ok" role="status">{testResult}</p>}
          <p className="setup-desc">Try: “create task buy milk”. The reply is parsed on this device; TXS / Tempo actions are not connected yet.</p>
        </div>
      )}

      {step === 'done' && (
        <p className="setup-desc">You can replay this setup any time from Settings → Replay setup.</p>
      )}

      <div className="setup-actions">
        {step !== 'done' && (
          <>
            <button className="btn primary" onClick={goNext}>
              {step === 'final-test' ? 'Finish setup' : step === 'calibration' ? 'Continue (skip recording)' : 'Continue'}
            </button>
            <button className="link-btn" onClick={goNext}>Skip this step</button>
            <button className="link-btn" onClick={skipAll}>Skip setup</button>
          </>
        )}
      </div>
    </div>
  );
}
