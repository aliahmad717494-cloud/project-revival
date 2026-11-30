// @ts-nocheck
/**
 * Tools §AG Stream 4 — mobile & daily panel: #46 flashlight, #47 sound
 * level meter, #48 voice recorder, #49 TTS, #50 STT, #51 notes,
 * #52 password generator, #53 random number, #54 random picker,
 * #55 screen magnifier.
 *
 * #49/#50/#51 already existed — they are EXPOSED here, not rebuilt:
 *   - TTS uses the existing BrowserTextToSpeech (modules/text-to-speech).
 *   - STT uses the existing BrowserSpeechToText (modules/speech-to-text).
 *   - Notes use the existing voice-notes store (modules/voice/voice-notes.ts,
 *     local-only by design — no server notes route exists).
 */
import { useEffect, useRef, useState } from 'react';
import type { SectionProps } from '../_shared/SectionKit';
import {
  toolByKey,
  generatePassword,
  passwordStrength,
  randomInt,
  randomPick,
  parsePickerOptions,
  dbfsBand,
} from '../../modules/tools-s4/logic';
import { startSoundMeter, isVoiceRecorderSupported, recordVoice } from '../../modules/tools-s4/media';
import { setTorch } from '../../modules/tools-s4/device';
import { BrowserTextToSpeech } from '../../modules/text-to-speech/browser-provider';
import { BrowserSpeechToText } from '../../modules/speech-to-text/browser-provider';
import { listVoiceNotes, addVoiceNote, deleteVoiceNote, VOICE_NOTES_NOTE } from '../../modules/voice/voice-notes';
import { ToolCard, ToolError, useToolGate } from './s4-shared';

export function MobileDailyPanel(props: SectionProps) {
  const { gateMessage, gateBusy, reserve } = useToolGate(props);
  const [error, setError] = useState<string | null>(null);

  // #46 flashlight
  const [torchOn, setTorchOn] = useState(false);
  const [torchNote, setTorchNote] = useState<string | null>(null);
  async function toggleTorch() {
    setError(null);
    setTorchNote(null);
    if (!(await reserve('tool_flashlight'))) return;
    const res = await setTorch(!torchOn);
    if (!res.available) {
      setTorchNote(res.reason ?? 'Flashlight is unavailable here.');
      return;
    }
    setTorchOn(res.on ?? !torchOn);
  }

  // #47 sound meter
  const [dbfs, setDbfs] = useState<number | null>(null);
  const [meter, setMeter] = useState(0);
  const meterRef = useRef<Awaited<ReturnType<typeof startSoundMeter>> | null>(null);
  const [metering, setMetering] = useState(false);
  // D3: the mic error renders INSIDE this card (next to the button),
  // not only in the shared panel-top notice.
  const [meterError, setMeterError] = useState<string | null>(null);
  async function toggleMeter() {
    if (metering) {
      meterRef.current?.stop();
      meterRef.current = null;
      setMetering(false);
      return;
    }
    setError(null);
    setMeterError(null);
    if (!(await reserve('tool_sound_level'))) return;
    try {
      meterRef.current = await startSoundMeter((d, m) => {
        setDbfs(d);
        setMeter(m);
      });
      setMetering(true);
    } catch (e) {
      setMeterError(e instanceof Error ? e.message : 'Sound meter failed to start.');
    }
  }
  useEffect(() => () => meterRef.current?.stop(), []);

  // #48 voice recorder
  const [recording, setRecording] = useState(false);
  const [recResult, setRecResult] = useState<{ url: string; mimeType: string; durationMs: number; sizeBytes: number } | null>(null);
  const recRef = useRef<Awaited<ReturnType<typeof recordVoice>> | null>(null);
  // D3: the mic error renders INSIDE this card (next to the button),
  // not only in the shared panel-top notice.
  const [recError, setRecError] = useState<string | null>(null);
  async function toggleRecording() {
    if (recording) {
      const handle = recRef.current;
      recRef.current = null;
      setRecording(false);
      if (!handle) return;
      try {
        const r = await handle.stop();
        setRecResult({ url: URL.createObjectURL(r.blob), mimeType: r.mimeType, durationMs: r.durationMs, sizeBytes: r.sizeBytes });
      } catch (e) {
        setRecError(e instanceof Error ? e.message : 'Recording failed.');
      }
      return;
    }
    setError(null);
    setRecError(null);
    if (!(await reserve('tool_voice_recorder'))) return;
    try {
      recRef.current = await recordVoice();
      setRecording(true);
    } catch (e) {
      setRecError(e instanceof Error ? e.message : 'Could not start recording — check microphone permission.');
    }
  }

  // #49 TTS (existing provider)
  const [ttsText, setTtsText] = useState('');
  const [ttsNote, setTtsNote] = useState<string | null>(null);
  const ttsRef = useRef<BrowserTextToSpeech | null>(null);
  function speakText() {
    setError(null);
    setTtsNote(null);
    if (!ttsText.trim()) {
      setTtsNote('Type something to speak first.');
      return;
    }
    void reserve('tool_tts').then((allowed) => {
      if (!allowed) return;
      try {
        if (!ttsRef.current) ttsRef.current = new BrowserTextToSpeech();
        ttsRef.current.speak(ttsText.trim(), {
          rate: 1,
          lang: 'en-US',
          voiceName: null,
          onEnd: () => setTtsNote('Finished speaking.'),
          onError: (err) => setTtsNote(`Speaking failed: ${err}`),
        });
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Text to speech failed.');
      }
    });
  }

  // #50 STT (existing provider)
  const [sttText, setSttText] = useState('');
  const [sttNote, setSttNote] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const sttRef = useRef<BrowserSpeechToText | null>(null);
  function toggleListen() {
    setError(null);
    setSttNote(null);
    if (listening) {
      sttRef.current?.stop();
      setListening(false);
      return;
    }
    void reserve('tool_stt').then((allowed) => {
      if (!allowed) return;
      try {
        if (!sttRef.current) sttRef.current = new BrowserSpeechToText();
        const stt = sttRef.current;
        if (!stt.isSupported) {
          setSttNote('Speech to text is not supported in this browser.');
          return;
        }
        setListening(true);
        stt.start('en-US', {
          onResult: (r) => setSttText(r.transcript),
          onError: (code) => {
            setListening(false);
            setSttNote(`Speech to text failed: ${code}.`);
          },
          onEnd: () => setListening(false),
        });
      } catch (e) {
        setListening(false);
        setError(e instanceof Error ? e.message : 'Speech to text failed.');
      }
    });
  }

  // #51 notes (existing local store)
  const [notes, setNotes] = useState(() => listVoiceNotes());
  const [noteText, setNoteText] = useState('');
  function saveNote() {
    setError(null);
    void reserve('tool_notes').then((allowed) => {
      if (!allowed) return;
      const note = addVoiceNote(noteText);
      if (!note) {
        setError('Type a note first.');
        return;
      }
      setNoteText('');
      setNotes(listVoiceNotes());
    });
  }

  // #52 password generator
  const [pwLength, setPwLength] = useState('16');
  const [pwSymbols, setPwSymbols] = useState(true);
  const [password, setPassword] = useState<string | null>(null);
  function makePassword() {
    setError(null);
    void reserve('tool_password_generator').then((allowed) => {
      if (!allowed) return;
      try {
        setPassword(generatePassword({ length: Number(pwLength), symbols: pwSymbols }));
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Could not generate a password.');
      }
    });
  }

  // #53 random number
  const [randMin, setRandMin] = useState('1');
  const [randMax, setRandMax] = useState('100');
  const [randValue, setRandValue] = useState<number | null>(null);
  function makeRandomNumber() {
    setError(null);
    void reserve('tool_random_number').then((allowed) => {
      if (!allowed) return;
      try {
        setRandValue(randomInt(Number(randMin), Number(randMax)));
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Could not pick a random number.');
      }
    });
  }

  // #54 random picker
  const [pickOptions, setPickOptions] = useState('');
  const [picked, setPicked] = useState<string | null>(null);
  function makePick() {
    setError(null);
    void reserve('tool_random_picker').then((allowed) => {
      if (!allowed) return;
      const options = parsePickerOptions(pickOptions);
      const result = randomPick(options);
      if (result === null) {
        setError('Type at least two options, separated by commas, to pick from.');
        return;
      }
      setPicked(result);
    });
  }

  // #55 magnifier
  const [magText, setMagText] = useState('Magnified text — type here to enlarge it.');
  const [magZoom, setMagZoom] = useState(2);
  // Stage C5: the magnifier has no submit button (live text zoom), so
  // it reserves ONE use the first time its text/zoom changes in a visit.
  const magCountedRef = useRef(false);
  function reserveMagnifierOnce() {
    if (magCountedRef.current) return;
    magCountedRef.current = true;
    void reserve('tool_magnifier');
  }

  return (
    <div>
      <h2>Mobile &amp; Daily Tools</h2>
      <ToolError message={gateMessage ?? error} />
      <ToolCard title="#46 · Flashlight" limit={toolByKey('flashlight')?.limit ?? ''}>
        <button className="btn" disabled={gateBusy} onClick={() => void toggleTorch()}>
          {torchOn ? 'Turn torch off' : 'Turn torch on'}
        </button>
        {torchNote && <p>{torchNote}</p>}
      </ToolCard>
      <ToolCard title="#47 · Sound Level Meter" limit={toolByKey('sound_level')?.limit ?? ''}>
        <button className="btn" disabled={gateBusy} onClick={() => void toggleMeter()}>
          {metering ? 'Stop meter' : 'Start meter'}
        </button>
        {meterError && <p role="alert">{meterError}</p>}
        {metering && (
          <p>
            Level: {dbfs === null ? 'no signal' : `${dbfs.toFixed(1)} dBFS`} — {dbfsBand(dbfs)} (meter {meter}/100).
            <br />
            <small>This is a relative dBFS reading from your mic, not a calibrated dB SPL measurement.</small>
          </p>
        )}
      </ToolCard>
      <ToolCard title="#48 · Voice Recorder" limit={toolByKey('voice_recorder')?.limit ?? ''}>
        {!isVoiceRecorderSupported() ? (
          <p>Voice recording is not supported in this browser.</p>
        ) : (
          <>
            <button className="btn" disabled={gateBusy} onClick={() => void toggleRecording()}>
              {recording ? 'Stop recording' : 'Start recording'}
            </button>
            {recError && <p role="alert">{recError}</p>}
            {recResult && (
              <p>
                Recorded {(recResult.durationMs / 1000).toFixed(1)}s, {recResult.sizeBytes} bytes ({recResult.mimeType}).{' '}
                <a href={recResult.url} download="voice-note.webm">Download recording</a>
              </p>
            )}
          </>
        )}
      </ToolCard>
      <ToolCard title="#49 · Text to Speech" limit={toolByKey('tts')?.limit ?? ''}>
        <textarea aria-label="Text to speak" value={ttsText} onChange={(e) => setTtsText(e.target.value)} placeholder="Type text to hear it spoken…" style={{ width: '100%' }} />
        <button className="btn" disabled={gateBusy} onClick={speakText}>Speak</button>{' '}
        <button className="btn" onClick={() => ttsRef.current?.cancel()}>Stop</button>
        {ttsNote && <p>{ttsNote}</p>}
        <p><small>Uses the assistant’s existing text-to-speech (browser SpeechSynthesis).</small></p>
      </ToolCard>
      <ToolCard title="#50 · Speech to Text" limit={toolByKey('stt')?.limit ?? ''}>
        <button className="btn" disabled={gateBusy} onClick={toggleListen}>
          {listening ? 'Stop listening' : 'Start listening'}
        </button>
        {sttText && <p>Heard: {sttText}</p>}
        {sttNote && <p>{sttNote}</p>}
        <p><small>Uses the assistant’s existing speech-to-text (Web Speech API).</small></p>
      </ToolCard>
      <ToolCard title="#51 · Notes & Quick Memo" limit={toolByKey('notes')?.limit ?? ''}>
        <input aria-label="New note" value={noteText} onChange={(e) => setNoteText(e.target.value)} placeholder="Write a quick note…" style={{ width: '100%', marginBottom: 8 }} />
        <button className="btn" disabled={gateBusy} onClick={saveNote}>Save note</button>
        <ul>
          {notes.map((n) => (
            <li key={n.id}>
              {n.text}{' '}
              <button className="btn small-btn" onClick={() => { deleteVoiceNote(n.id); setNotes(listVoiceNotes()); }}>Delete</button>
            </li>
          ))}
        </ul>
        {notes.length === 0 && <p>No notes yet.</p>}
        <p><small>{VOICE_NOTES_NOTE}</small></p>
      </ToolCard>
      <ToolCard title="#52 · Password Generator" limit={toolByKey('password_generator')?.limit ?? ''}>
        <label>
          Length{' '}
          <input type="number" min={4} max={128} value={pwLength} onChange={(e) => setPwLength(e.target.value)} style={{ width: 70 }} />
        </label>{' '}
        <label>
          <input type="checkbox" checked={pwSymbols} onChange={(e) => setPwSymbols(e.target.checked)} /> Symbols
        </label>{' '}
        <button className="btn" disabled={gateBusy} onClick={makePassword}>Generate password</button>
        {password && (
          <p>
            <code>{password}</code> — strength: {passwordStrength(password)}
            <br />
            <small>Generated on this device with crypto randomness. It is never sent anywhere or stored.</small>
          </p>
        )}
      </ToolCard>
      <ToolCard title="#53 · Random Number Generator" limit={toolByKey('random_number')?.limit ?? ''}>
        <label>
          From <input type="number" value={randMin} onChange={(e) => setRandMin(e.target.value)} style={{ width: 80 }} />
        </label>{' '}
        <label>
          To <input type="number" value={randMax} onChange={(e) => setRandMax(e.target.value)} style={{ width: 80 }} />
        </label>{' '}
        <button className="btn" disabled={gateBusy} onClick={makeRandomNumber}>Pick a number</button>
        {randValue !== null && <p>Result: <strong>{randValue}</strong></p>}
      </ToolCard>
      <ToolCard title="#54 · Random Picker" limit={toolByKey('random_picker')?.limit ?? ''}>
        <textarea aria-label="Options to pick from" value={pickOptions} onChange={(e) => setPickOptions(e.target.value)} placeholder="Tea, Coffee, Juice — comma separated" style={{ width: '100%' }} />
        <button className="btn" disabled={gateBusy} onClick={makePick}>Pick one</button>
        {picked && <p>Picked: <strong>{picked}</strong></p>}
      </ToolCard>
      <ToolCard title="#55 · Screen Magnifier" limit={toolByKey('magnifier')?.limit ?? ''}>
        <textarea aria-label="Text to magnify" value={magText} onChange={(e) => { reserveMagnifierOnce(); setMagText(e.target.value); }} style={{ width: '100%' }} />
        <label>
          Zoom{' '}
          <input type="range" min={1} max={4} step={0.5} value={magZoom} onChange={(e) => { reserveMagnifierOnce(); setMagZoom(Number(e.target.value)); }} />
          {' '}{magZoom}×
        </label>
        <div style={{ fontSize: `${magZoom}em`, border: '1px solid var(--hatch-widget-border, #ddd)', borderRadius: 8, padding: 12, marginTop: 8, overflowWrap: 'break-word' }}>
          {magText}
        </div>
      </ToolCard>
    </div>
  );
}
