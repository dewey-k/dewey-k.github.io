// Procedural sound effects (WebAudio). No audio files: every sound is synthesised,
// so there is nothing to license and pitch can follow combos and grades.

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let muted = localStorage.getItem('dessert.muted') === '1';
const lastPlay: Record<string, number> = {};

export function unlockAudio() {
  if (!ctx) {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.55;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    master.connect(comp).connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
}

export function isMuted() {
  return muted;
}

export function setMuted(m: boolean) {
  muted = m;
  localStorage.setItem('dessert.muted', m ? '1' : '0');
  if (master) master.gain.value = m ? 0 : 0.55;
}

/** Rate limiter so dense combat doesn't turn into noise. */
function gate(key: string, minGapMs: number) {
  const now = performance.now();
  if ((lastPlay[key] ?? 0) + minGapMs > now) return false;
  lastPlay[key] = now;
  return true;
}

function tone(freq: number, dur: number, opts: { type?: OscillatorType; vol?: number; to?: number; delay?: number; attack?: number } = {}) {
  if (!ctx || !master) return;
  const t0 = ctx.currentTime + (opts.delay ?? 0);
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = opts.type ?? 'sine';
  osc.frequency.setValueAtTime(freq, t0);
  if (opts.to) osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.to), t0 + dur);
  const vol = opts.vol ?? 0.3;
  const atk = opts.attack ?? 0.005;
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + atk);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g).connect(master);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

function noise(dur: number, opts: { vol?: number; freq?: number; q?: number; delay?: number; type?: BiquadFilterType } = {}) {
  if (!ctx || !master) return;
  const t0 = ctx.currentTime + (opts.delay ?? 0);
  const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const f = ctx.createBiquadFilter();
  f.type = opts.type ?? 'bandpass';
  f.frequency.value = opts.freq ?? 1200;
  f.Q.value = opts.q ?? 1;
  const g = ctx.createGain();
  g.gain.value = opts.vol ?? 0.2;
  src.connect(f).connect(g).connect(master);
  src.start(t0);
}

const semis = (base: number, n: number) => base * Math.pow(2, n / 12);

// C major pentatonic ladder used by every rising effect
const LADDER = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];

export const sfx = {
  tap() {
    tone(880, 0.06, { type: 'triangle', vol: 0.12, to: 1200 });
  },
  denied() {
    tone(220, 0.12, { type: 'square', vol: 0.08, to: 180 });
    tone(200, 0.12, { type: 'square', vol: 0.06, to: 160, delay: 0.09 });
  },
  /** One tick of the summon anticipation; step climbs the ladder. */
  charge(step: number) {
    tone(semis(523, LADDER[Math.min(step, LADDER.length - 1)]), 0.09, { type: 'triangle', vol: 0.14 });
  },
  /** Reveal chime: brighter and longer the higher the grade. */
  reveal(grade: number) {
    const base = 523.25;
    const notes = [[0, 7], [0, 4, 7, 12], [0, 4, 7, 12, 16], [0, 4, 7, 12, 16, 19, 24], [0, 4, 7, 11, 12, 16, 19, 23, 24]][grade];
    notes.forEach((n, i) => {
      tone(semis(base, n), 0.35 + grade * 0.1, { type: 'triangle', vol: 0.18, delay: i * 0.045 });
      if (grade >= 2) tone(semis(base * 2, n), 0.3, { type: 'sine', vol: 0.06, delay: i * 0.045 + 0.02 });
    });
    noise(0.08, { vol: 0.12, freq: 6000, q: 0.7, type: 'highpass' });
    if (grade >= 3) {
      tone(130.8, 0.9, { type: 'sawtooth', vol: 0.06, to: 261.6 });
      noise(0.6, { vol: 0.06, freq: 9000, q: 0.5, type: 'highpass', delay: 0.1 });
    }
  },
  pop(pitch = 1) {
    tone(620 * pitch, 0.09, { type: 'sine', vol: 0.22, to: 240 * pitch });
    noise(0.04, { vol: 0.08, freq: 3000 });
  },
  merge(combo: number) {
    const n = LADDER[Math.min(combo, LADDER.length - 1)];
    tone(semis(392, n), 0.12, { type: 'square', vol: 0.06 });
    tone(semis(784, n), 0.18, { type: 'triangle', vol: 0.16, delay: 0.05 });
  },
  hit(fam: number) {
    if (!gate('hit' + fam, 55)) return;
    const f = [900, 1400, 1100, 300][fam] * (0.92 + Math.random() * 0.16);
    if (fam === 3) noise(0.12, { vol: 0.16, freq: 260, q: 0.8, type: 'lowpass' });
    else tone(f, 0.05, { type: 'triangle', vol: 0.07, to: f * 0.6 });
  },
  crit() {
    if (!gate('crit', 90)) return;
    tone(1320, 0.08, { type: 'square', vol: 0.06, to: 2200 });
  },
  kill() {
    if (!gate('kill', 45)) return;
    tone(semis(1046, LADDER[Math.floor(Math.random() * 5)]), 0.07, { type: 'sine', vol: 0.1 });
  },
  coin(step = 0) {
    if (!gate('coin', 35)) return;
    tone(semis(1568, LADDER[step % 6]), 0.06, { type: 'triangle', vol: 0.07 });
  },
  boss() {
    tone(98, 0.7, { type: 'sawtooth', vol: 0.12, to: 73 });
    tone(147, 0.7, { type: 'sawtooth', vol: 0.06, to: 110, delay: 0.15 });
  },
  bossDown() {
    noise(0.5, { vol: 0.3, freq: 180, q: 0.6, type: 'lowpass' });
    tone(110, 0.6, { type: 'sine', vol: 0.3, to: 40 });
    [0, 4, 7, 12, 16, 19, 24].forEach((n, i) => tone(semis(523, n), 0.25, { type: 'triangle', vol: 0.14, delay: 0.25 + i * 0.06 }));
  },
  wave() {
    tone(659, 0.1, { type: 'triangle', vol: 0.12 });
    tone(988, 0.16, { type: 'triangle', vol: 0.12, delay: 0.08 });
  },
  warn() {
    if (!gate('warn', 900)) return;
    tone(82, 0.18, { type: 'sine', vol: 0.3 });
    tone(82, 0.18, { type: 'sine', vol: 0.22, delay: 0.22 });
  },
  topping() {
    [0, 7, 12].forEach((n, i) => tone(semis(1046, n), 0.12, { type: 'sine', vol: 0.12, delay: i * 0.05 }));
  },
  arm() {
    tone(784, 0.08, { type: 'triangle', vol: 0.12, to: 1175 });
  },
  win() {
    [0, 4, 7, 12, 7, 12, 16, 19, 24].forEach((n, i) => tone(semis(523, n), 0.3, { type: 'triangle', vol: 0.16, delay: i * 0.09 }));
  },
  lose() {
    [7, 4, 0, -5].forEach((n, i) => tone(semis(392, n), 0.35, { type: 'triangle', vol: 0.14, delay: i * 0.16 }));
  },
};

export function vibrate(pattern: number | number[]) {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* unsupported */
  }
}
