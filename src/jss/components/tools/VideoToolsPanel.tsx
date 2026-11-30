// @ts-nocheck
/**
 * Video tools (#79 Video to MP3, #80 Video Trimmer) — HONESTLY
 * UNAVAILABLE as conversions, and this panel says so instead of
 * offering a fake download. There is no free (MIT/Apache/BSD)
 * in-browser video/audio transcoder (ffmpeg.wasm is excluded — not a
 * compliant licence) and the app has no server transcode farm.
 *
 * What IS real here: reading the video file's own metadata (name,
 * size, duration, dimensions) with the browser's <video> element, and
 * an in/out preview range (playback only — no new file is produced).
 */
import { useRef, useState } from 'react';
import { getApiBaseUrl } from '../../modules/config';
import { GateNotice, LimitNote, fmtSize, useToolGate, type SectionProps } from './ToolsKit';
import { VIDEO_TOOLS_UNAVAILABLE } from '../../modules/actions/tools-s5-core';

export function VideoToolsPanel({ baseUrl = getApiBaseUrl(), csrfToken, fetchFn }: SectionProps) {
  // Stage C5: the info/preview surface of #79/#80 passes through the
  // Free-plan gate — one file inspection counts one use against EACH
  // of the two tools it serves (same rule as the S2 shared-fix tools).
  const mp3Gate = useToolGate('tool_video_to_mp3', baseUrl, csrfToken, fetchFn);
  const trimGate = useToolGate('tool_video_trimmer', baseUrl, csrfToken, fetchFn);
  const [file, setFile] = useState<File | null>(null);
  const [info, setInfo] = useState<{ duration: string; width: number; height: number } | null>(null);
  const [error, setError] = useState('');
  const [inPoint, setInPoint] = useState('0');
  const [outPoint, setOutPoint] = useState('');
  const [url, setUrl] = useState('');
  const videoRef = useRef<HTMLVideoElement | null>(null);

  function onFile(f: File | undefined) {
    setError(''); setInfo(null);
    if (!f) return;
    void (async () => {
      if (!(await mp3Gate.reserveUse())) return;
      if (!(await trimGate.reserveUse())) return;
      loadFile(f);
    })();
  }

  function loadFile(f: File) {
    const u = URL.createObjectURL(f);
    setUrl(u); setFile(f);
    const v = document.createElement('video');
    v.preload = 'metadata';
    v.onloadedmetadata = () => {
      setInfo({ duration: Number.isFinite(v.duration) ? `${v.duration.toFixed(1)} s` : 'unknown', width: v.videoWidth, height: v.videoHeight });
      setOutPoint(Number.isFinite(v.duration) ? String(Math.floor(v.duration)) : '');
      URL.revokeObjectURL(u);
    };
    v.onerror = () => setError('Could not read this video file.');
    v.src = u;
  }

  function onPreviewRange() {
    const v = videoRef.current;
    if (!v || !info) return;
    const start = Math.max(0, Number(inPoint) || 0);
    const end = Number(outPoint) || v.duration || 0;
    if (end <= start) { setError('The end time must be after the start time.'); return; }
    setError('');
    v.currentTime = start;
    void v.play();
    const stopAt = end;
    const tick = () => {
      if (v.currentTime >= stopAt) { v.pause(); return; }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  return (
    <section aria-label="Video tools">
      <h3>Video to MP3 &amp; Video Trimmer</h3>
      <LimitNote text={VIDEO_TOOLS_UNAVAILABLE} />
      <GateNotice gate={mp3Gate} />
      <GateNotice gate={trimGate} />
      <p>Shows your video file&apos;s real information, and previews an in/out range (playback only).</p>
      <label>Video <input type="file" accept="video/*" onChange={(e) => onFile(e.target.files?.[0])} /></label>
      {file && <p>{file.name} — {fmtSize(file.size)} — {file.type || 'unknown type'}</p>}
      {info && <p>Duration: {info.duration} — {info.width}×{info.height}</p>}
      {url && <video ref={videoRef} src={url} controls style={{ maxWidth: '100%' }} />}
      {info && (
        <>
          <label>Preview from (seconds) <input type="number" min={0} value={inPoint} onChange={(e) => setInPoint(e.target.value)} /></label>
          <label>Preview to (seconds) <input type="number" min={0} value={outPoint} onChange={(e) => setOutPoint(e.target.value)} /></label>
          <button type="button" onClick={onPreviewRange}>Preview range</button>
          <p>No trimmed file can be exported — see the note above.</p>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
