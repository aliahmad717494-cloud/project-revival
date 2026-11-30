// @ts-nocheck
import { useEffect, useRef } from 'react';
import type { AssistantState } from '../lib/types';

/**
 * Audio waveform.
 * - Listening: bars driven by the REAL microphone AnalyserNode when one is attached.
 * - Speaking: bars animate while SpeechSynthesis is actually speaking.
 * - Idle/Processing: calm static bars (processing pulses gently).
 * It never pretends to show audio it is not receiving.
 */
export default function Waveform({ state, analyser }: { state: AssistantState; analyser: AnalyserNode | null }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    let raf = 0;
    const data = new Uint8Array(64);
    const draw = (t: number) => {
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);
      const bars = 48;
      const gap = 3;
      const bw = (w - gap * (bars - 1)) / bars;
      let level = 0;
      if (state === 'listening' && analyser) {
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += Math.abs(data[i] - 128);
        level = Math.min(1, (sum / data.length) / 18);
      }
      for (let i = 0; i < bars; i++) {
        let amp: number;
        if (state === 'listening' && analyser) {
          amp = 0.12 + level * (0.55 + 0.45 * Math.abs(Math.sin(i * 0.9 + t / 160)));
        } else if (state === 'speaking') {
          amp = 0.2 + 0.6 * Math.abs(Math.sin(i * 0.7 + t / 130));
        } else if (state === 'processing') {
          amp = 0.15 + 0.25 * Math.abs(Math.sin(i * 0.5 + t / 300));
        } else {
          amp = 0.1 + 0.06 * Math.abs(Math.sin(i * 0.8));
        }
        const bh = Math.max(3, amp * h);
        const x = i * (bw + gap);
        const y = (h - bh) / 2;
        const grad = ctx.createLinearGradient(0, y, 0, y + bh);
        grad.addColorStop(0, '#7dd3fc');
        grad.addColorStop(1, '#2dd4bf');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.roundRect(x, y, bw, bh, bw / 2);
        ctx.fill();
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [state, analyser]);

  return <canvas ref={canvasRef} width={560} height={72} className="waveform" aria-label={`Audio waveform, ${state}`} role="img" />;
}
