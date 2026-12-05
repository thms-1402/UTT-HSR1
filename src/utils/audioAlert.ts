import type { SignalAspect } from '../types/signalling';

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    if (!sharedAudioCtx) {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (Ctx) {
        sharedAudioCtx = new Ctx();
      }
    }
    if (sharedAudioCtx && sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume();
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

/**
 * Plays a crisp, authentic railway cab ATP tone when signal aspect escalates.
 */
export function playSignallingTone(aspect: SignalAspect, enabled: boolean): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    const now = ctx.currentTime;
    const playBeep = (freq: number, startOffset: number, duration: number, gainPeak: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = aspect === 'danger' ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now + startOffset);

      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(gainPeak, now + startOffset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.02);
    };

    if (aspect === 'danger') {
      // Twin urgent cab ATP warning tones
      playBeep(960, 0, 0.14, 0.08);
      playBeep(720, 0.17, 0.18, 0.08);
    } else if (aspect === 'risk') {
      // Single soft caution chime
      playBeep(660, 0, 0.12, 0.05);
    } else {
      // Subtle clear confirmation ping
      playBeep(880, 0, 0.09, 0.035);
    }
  } catch {
    // Ignore audio context errors cleanly
  }
}
