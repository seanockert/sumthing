const SOUND_KEY = 'sumthing_sound';
const TICK_GAP_MS = 35;

let ctx = null;
let lastTick = 0;

export function isSoundOn() {
  return localStorage.getItem(SOUND_KEY) !== 'off';
}

export function setSoundOn(on) {
  try { localStorage.setItem(SOUND_KEY, on ? 'on' : 'off'); } catch {}
}

function audio() {
  if (!isSoundOn()) return null;
  if (!ctx) {
    // "ambient" obeys the iOS silent switch and does not stop music
    if (navigator.audioSession) navigator.audioSession.type = 'ambient';
    try { ctx = new AudioContext(); } catch { return null; }
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function tone({ freq, to = freq, dur = 0.08, gain = 0.06, type = 'sine', delay = 0 }) {
  const ac = audio();
  if (!ac) return;
  const t = ac.currentTime + delay;
  const osc = ac.createOscillator();
  const amp = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  osc.frequency.exponentialRampToValueAtTime(to, t + dur);
  amp.gain.setValueAtTime(0.0001, t);
  amp.gain.exponentialRampToValueAtTime(gain, t + 0.005);
  amp.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(amp).connect(ac.destination);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

export function haptic(ms = 6) {
  navigator.vibrate?.(ms);
}

export const sounds = {
  copy() {
    tone({ freq: 660, to: 990, dur: 0.07 });
    tone({ freq: 1320, dur: 0.06, gain: 0.03, delay: 0.05 });
    haptic(8);
  },
  tick(up) {
    const now = performance.now();
    if (now - lastTick < TICK_GAP_MS) return;
    lastTick = now;
    tone({ freq: up ? 1800 : 1400, dur: 0.025, gain: 0.025, type: 'triangle' });
    haptic(3);
  },
  grab() {
    tone({ freq: 440, to: 520, dur: 0.06, gain: 0.04 });
    haptic(12);
  },
  add() {
    tone({ freq: 520, to: 780, dur: 0.1 });
  },
  remove() {
    tone({ freq: 600, to: 300, dur: 0.12, gain: 0.05 });
  },
  undo() {
    tone({ freq: 700, to: 500, dur: 0.06, gain: 0.03 });
    haptic(6);
  },
  error() {
    tone({ freq: 300, dur: 0.08, gain: 0.04, type: 'triangle' });
  },
};
