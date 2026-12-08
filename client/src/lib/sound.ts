/**
 * Exact pxxl.app Web Audio API procedural UI sound synthesizer (soft preset).
 * Respects prefers-reduced-motion and user mute preference.
 */
type SoundName =
  | 'hover'
  | 'click'
  | 'toggle-on'
  | 'toggle-off'
  | 'modal-open'
  | 'modal-close'
  | 'success'
  | 'error'
  | 'delete'
  | 'pop';

interface PlayOpts {
  volume?: number;
  pitch?: 'low' | 'mid' | 'high' | number;
  speed?: 'fast' | 'slow';
  stereo?: number;
}

const SOFT = {
  oscillatorType: 'sine' as OscillatorType,
  attackTime: 0.002,
  filterType: 'lowpass' as BiquadFilterType,
  filterFreq: 2000,
  filterQ: 0.7,
  pitchMultiplier: 1,
};

let ctx: AudioContext | null = null;
let unlocked = false;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return null;
  if (localStorage.getItem('pinkysign_sound') === '0') return null;
  const AC = window.AudioContext || (window as any).webkitAudioContext;
  if (!AC) return null;
  if (!ctx) ctx = new AC();
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}

if (typeof window !== 'undefined') {
  const unlock = () => {
    unlocked = true;
    if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
  };
  window.addEventListener('pointerdown', unlock, { passive: true, capture: true });
  window.addEventListener('keydown', unlock, { passive: true, capture: true });
}

function synth(ac: AudioContext, opts: PlayOpts, baseFreq: number) {
  const vol = opts.volume ?? 0.3;
  let pitch = SOFT.pitchMultiplier;
  if (opts.pitch === 'low') pitch *= 0.6;
  else if (opts.pitch === 'high') pitch *= 1.6;
  else if (typeof opts.pitch === 'number') pitch *= opts.pitch;
  const speed = opts.speed === 'fast' ? 0.6 : opts.speed === 'slow' ? 1.8 : 1;

  const osc = ac.createOscillator();
  const gain = ac.createGain();
  const filter = ac.createBiquadFilter();
  const panner = ac.createStereoPanner ? ac.createStereoPanner() : null;

  osc.type = SOFT.oscillatorType;
  osc.frequency.value = baseFreq * pitch;
  filter.type = SOFT.filterType;
  filter.frequency.value = SOFT.filterFreq;
  filter.Q.value = SOFT.filterQ;

  const t0 = ac.currentTime;
  gain.gain.setValueAtTime(0, t0);
  gain.gain.linearRampToValueAtTime(vol, t0 + SOFT.attackTime * speed);

  osc.connect(filter);
  filter.connect(gain);
  if (panner) {
    panner.pan.value = opts.stereo ?? 0;
    gain.connect(panner);
    panner.connect(ac.destination);
  } else {
    gain.connect(ac.destination);
  }

  return {
    osc,
    start: () => osc.start(t0),
    stop: (dur: number) => {
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.stop(t0 + dur + 0.015);
    },
  };
}

export function playSound(name: SoundName, opts: PlayOpts = {}) {
  if (!unlocked && name === 'hover') return;
  const ac = getCtx();
  if (!ac || ac.state !== 'running') return;
  try {
    const t0 = ac.currentTime;
    switch (name) {
      case 'hover': {
        const s = synth(ac, { volume: 0.006, ...opts }, 900);
        s.start(); s.stop(0.035); break;
      }
      case 'click': {
        const s = synth(ac, { volume: 0.014, ...opts }, 1100);
        s.start(); s.stop(0.045); break;
      }
      case 'toggle-on': {
        const s = synth(ac, { volume: 0.035, ...opts }, 700);
        s.osc.frequency.linearRampToValueAtTime(1000, t0 + 0.05);
        s.start(); s.stop(0.07); break;
      }
      case 'toggle-off': {
        const s = synth(ac, { volume: 0.035, ...opts }, 600);
        s.osc.frequency.linearRampToValueAtTime(350, t0 + 0.05);
        s.start(); s.stop(0.07); break;
      }
      case 'modal-open': {
        const s = synth(ac, { volume: 0.02, ...opts }, 320);
        s.osc.frequency.linearRampToValueAtTime(860, t0 + 0.14);
        s.start(); s.stop(0.16); break;
      }
      case 'modal-close': {
        const s = synth(ac, { volume: 0.02, ...opts }, 860);
        s.osc.frequency.linearRampToValueAtTime(220, t0 + 0.14);
        s.start(); s.stop(0.16); break;
      }
      case 'success': {
        const s = synth(ac, { volume: 0.035, ...opts }, 600);
        s.osc.frequency.setValueAtTime(600, t0);
        s.osc.frequency.setValueAtTime(900, t0 + 0.09);
        s.start(); s.stop(0.2); break;
      }
      case 'error': {
        const s = synth(ac, { volume: 0.04, ...opts }, 180);
        s.osc.frequency.linearRampToValueAtTime(120, t0 + 0.1);
        s.start(); s.stop(0.14); break;
      }
      case 'delete': {
        const s = synth(ac, { volume: 0.035, ...opts }, 500);
        s.osc.frequency.exponentialRampToValueAtTime(80, t0 + 0.12);
        s.start(); s.stop(0.14); break;
      }
      case 'pop': {
        const s = synth(ac, { volume: 0.02, ...opts }, 1400);
        s.osc.frequency.exponentialRampToValueAtTime(400, t0 + 0.04);
        s.start(); s.stop(0.05); break;
      }
    }
  } catch {
    // ignore audio context errors
  }
}

export const isSoundEnabled = () => localStorage.getItem('pinkysign_sound') !== '0';
export const setSoundEnabled = (on: boolean) => localStorage.setItem('pinkysign_sound', on ? '1' : '0');
