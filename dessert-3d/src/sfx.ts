// Procedural sound effects (WebAudio). No audio files: every sound is synthesised,
// so there is nothing to license and pitch can follow combos and grades.

import { save } from './meta';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let music: GainNode | null = null;
const lastPlay: Record<string, number> = {};

export function unlockAudio() {
  if (!ctx) {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    comp.connect(ctx.destination);
    master = ctx.createGain();
    master.connect(comp);
    music = ctx.createGain();
    music.connect(comp);
    syncAudio();
    startMusic();
  }
  if (ctx.state === 'suspended' && !document.hidden) void ctx.resume();
}
/** Apply the sound settings. */
export function syncAudio() {
  if (!ctx) return;
  master!.gain.setTargetAtTime(save.sfx ? 0.55 : 0, ctx.currentTime, 0.02);
  music!.gain.setTargetAtTime(save.bgm ? 0.3 : 0, ctx.currentTime, 0.12);
}
document.addEventListener('visibilitychange', () => {
  if (!ctx) return;
  if (document.hidden) void ctx.suspend();
  else void ctx.resume();
});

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
  card(tier: number) {
    [0, 4, 7, 12, 16].slice(0, 3 + tier).forEach((n, i) => tone(semis(659, n), 0.28, { type: 'triangle', vol: 0.15, delay: i * 0.06 }));
  },
  party() {
    [0, 4, 7, 12, 16, 19, 24].forEach((n, i) => {
      tone(semis(523, n), 0.22, { type: 'square', vol: 0.05, delay: i * 0.05 });
      tone(semis(1046, n), 0.3, { type: 'triangle', vol: 0.12, delay: i * 0.05 });
    });
    noise(0.7, { vol: 0.08, freq: 8000, q: 0.5, type: 'highpass', delay: 0.1 });
  },
  shield() {
    if (!gate('shield', 200)) return;
    tone(1568, 0.25, { type: 'sine', vol: 0.12, to: 2093 });
  },
  heal() {
    if (!gate('heal', 500)) return;
    [0, 5].forEach((n, i) => tone(semis(880, n), 0.16, { type: 'sine', vol: 0.06, delay: i * 0.07 }));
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
  if (!save.vib) return;
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* unsupported */
  }
}

// ----------------------------------------------------------------------------- music
// A small music-box band played by a look-ahead step sequencer. Lobby: gentle. Battle: drums join. Boss: minor and faster.
export type Tune = 'lobby' | 'battle' | 'boss';
let tune: Tune = 'lobby';
export const setTune = (t: Tune) => (tune = t);
const CHORDS: Record<Tune, number[][]> = {
  lobby: [[0, 4, 7, 11], [9, 12, 16, 19], [5, 9, 12, 16], [7, 11, 14, 17]],
  battle: [[0, 4, 7, 12], [7, 11, 14, 19], [9, 12, 16, 21], [5, 9, 12, 17], [0, 4, 7, 12], [4, 7, 11, 16], [5, 9, 12, 17], [7, 11, 14, 19]],
  boss: [[9, 12, 16, 21], [5, 9, 12, 17], [2, 5, 9, 14], [4, 8, 11, 16]],
};
// scale steps over the current chord; -1 rests
const LEAD: Record<Tune, number[][]> = {
  lobby: [[3, -1, 2, -1, 1, -1, 2, -1], [2, -1, -1, 3, -1, 2, 1, -1]],
  battle: [[3, -1, 2, 3, -1, 2, 1, -1], [2, 3, -1, 2, 1, -1, 2, -1], [3, -1, 3, 2, -1, 1, 2, 3], [1, -1, 2, -1, 3, 2, 1, -1]],
  boss: [[0, 2, 1, 2, 3, 2, 1, 2], [3, 2, 3, 1, 2, 0, 1, 2]],
};
function note(freq: number, at: number, dur: number, type: OscillatorType, vol: number) {
  const o = ctx!.createOscillator(), g = ctx!.createGain();
  o.type = type;
  o.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(vol, at + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g).connect(music!);
  o.start(at);
  o.stop(at + dur + 0.02);
}
let hatBuf: AudioBuffer | null = null;
function hat(at: number, vol: number, freq: number) {
  if (!hatBuf) {
    hatBuf = ctx!.createBuffer(1, Math.floor(ctx!.sampleRate * 0.06), ctx!.sampleRate);
    const d = hatBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3);
  }
  const s = ctx!.createBufferSource(), f = ctx!.createBiquadFilter(), g = ctx!.createGain();
  s.buffer = hatBuf;
  f.type = 'highpass';
  f.frequency.value = freq;
  g.gain.value = vol;
  s.connect(f).connect(g).connect(music!);
  s.start(at);
}
function startMusic() {
  let step = 0, next = ctx!.currentTime + 0.1, cur: Tune = tune;
  setInterval(() => {
    if (!ctx || ctx.state !== 'running') return;
    if (next < ctx.currentTime) next = ctx.currentTime + 0.05;
    while (next < ctx.currentTime + 0.25) {
      if (step % 8 === 0 && cur !== tune) {
        cur = tune;
        step = 0;
      }
      if (save.bgm) {
        const bar = Math.floor(step / 8), i = step % 8;
        const ch = CHORDS[cur][bar % CHORDS[cur].length], line = LEAD[cur][bar % LEAD[cur].length];
        const l = line[i];
        if (l >= 0) {
          const f = semis(523.25, ch[l]);
          note(f, next, 0.5, 'triangle', 0.3);
          note(f * 2, next, 0.28, 'sine', 0.1);
        }
        if (i % 2 === 0) note(semis(261.6, ch[(i / 2 + 1) % 3]), next, 0.3, 'sine', 0.12);
        if (cur === 'lobby') {
          if (i === 0) note(semis(130.8, ch[0] % 12), next, 1.1, 'sine', 0.3);
        } else {
          if (i % 4 === 0 || (cur === 'boss' && i % 2 === 0)) note(semis(130.8, ch[0] % 12), next, 0.26, cur === 'boss' ? 'triangle' : 'sine', 0.36);
          hat(next, i % 2 ? 0.1 : 0.16, 7000);
          if (i === 2 || i === 6) hat(next, 0.4, 1800);
        }
      }
      next += { lobby: 0.27, battle: 0.2, boss: 0.17 }[cur];
      step++;
    }
  }, 80);
}
