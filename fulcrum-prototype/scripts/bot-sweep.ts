// FULCRUM bot sweep — headless QA/balance harness.
//
//   npx tsx scripts/bot-sweep.ts [--seeds 20] [--tmax 600] [--jobs 4]
//                                [--policies idle,kite,...] [--name label]
//                                [--react 8] [--set gravity=900,baseFriction=6] [--kind 0.speed=60] [--spawnR 0.85] [--spawnUphill 1]
//
// Runs N seeds x movement policies with deterministic (seeded-random) card
// picks and prints median/p25/p75 survival, overboards, kills, XP share from
// overboard, level reached and death causes.
//
// The harness never edits src/: parameter overrides are applied at runtime by
// setting public Sim fields and (temporarily) mutating the exported KINDS table.
// Bots read sim state directly (it is a test harness, not a fair player).
//
// All movement policies live in this file (section "POLICIES").

import { fork } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Sim, KINDS, MAX_ENEMIES, FIXED_DT, KindDef, Input } from '../src/sim/sim';
import { Rng } from '../src/sim/rng';
import { CARDS, CARD_BY_ID, CardDef } from '../src/sim/rules';

// ============================================================== config

export interface Config {
  name: string;
  /** public Sim fields to override right after construction */
  sim?: Record<string, number>;
  /** per-kind overrides of the KINDS table, e.g. {0: {speed: 60}} */
  kinds?: Record<number, Partial<KindDef>>;
  /** behaviour changes that need code (emulated here by subclassing Sim) */
  mods?: {
    /** spawn radius as a fraction of R (src currently spawns at R - radius - 4, i.e. ~0.97R) */
    spawnR?: number;
    /** 0..1: with probability spawnUphill * (tilt/maxTilt), spawn within +-70 deg of the UPHILL rim */
    spawnUphill?: number;
  };
  /** run-start state (maxed / forced-card audits) */
  start?: {
    /** jump the clock to this time before the first step (horde scaling + spawn rate follow) */
    time?: number;
    /** apply every card to max at start (Sim.maxOutCards) */
    maxOut?: boolean;
    /** with maxOut: set level/xpNeed to what holding every card implies (default in audit) */
    realLevel?: boolean;
    /** card id -> level to apply at start */
    force?: Record<string, number>;
  };
  /** card ids (or kinds: 'weapon','gear','rule','cursed') never picked on level-up */
  ban?: string[];
  /** disable the telegraph-dodge reflex (charger lunges, spitter orbs) of the moving policies */
  noDodge?: boolean;
}

/** set per run from cfg.noDodge (policies are plain closures) */
let DODGE = true;

/** Picks a level-up card honouring cfg.ban (re-rolls; falls back to MEND). */
function pickCard(s: Sim, rng: Rng, ban?: string[]): void {
  const ok = (c: CardDef) => !ban || (!ban.includes(c.id) && !ban.includes(c.kind));
  let ch = s.pendingChoices!.filter(ok);
  for (let k = 0; k < 20 && !ch.length; k++) ch = s.rollChoices().filter(ok);
  if (!ch.length) {
    if (ban?.includes('mend')) { s.pendingChoices = null; s.levelQueue = 0; return; } // level-up does nothing
    ch = [CARD_BY_ID.mend];
  }
  s.pendingChoices = [ch[rng.int(ch.length)]];
  s.choose(0);
}

/** Sim with harness-only behaviour mods (prototypes of recommended src changes). */
class SimX extends Sim {
  spawnR = 0;
  spawnUphill = 0;
  spawnEnemy(kind: number, angle?: number): number {
    if (angle === undefined && this.spawnUphill > 0 && kind !== 3) {
      const tn = this.tiltMag / this.maxTilt;
      if (this.rng.next() < this.spawnUphill * tn) {
        angle = Math.atan2(-this.tiltY, -this.tiltX) + (this.rng.next() * 2 - 1) * (70 * Math.PI / 180);
      }
    }
    const i = super.spawnEnemy(kind, angle);
    if (i >= 0 && this.spawnR > 0) {
      const r = Math.hypot(this.ex[i], this.ey[i]) || 1;
      const want = this.spawnR * this.R - KINDS[kind].radius;
      this.ex[i] *= want / r;
      this.ey[i] *= want / r;
    }
    return i;
  }
}

export const BASELINE: Config = { name: 'baseline' };

// ============================================================== scan helpers

/** One pass over the enemy SoA computing everything the policies need. */
export interface Scan {
  n: number;
  nearD: number; // distance to nearest enemy surface-ish (centre distance)
  nearX: number; // unit vector player -> nearest enemy
  nearY: number;
  // repulsion: sum over close enemies of (p-e)/d^2, scaled
  repX: number;
  repY: number;
  close: number; // enemies within 40px
  // local centroid (enemies within 220px, weight 1/d)
  locX: number;
  locY: number;
  locW: number;
  // mass-weighted global centre of mass of enemies (plate coords) and total mass
  comX: number;
  comY: number;
  mass: number;
  // count of enemies in 12 angular sectors (by plate angle), radius > 0.25R
  sector: number[];
  // radial distribution: mass with r > 0.7R
  rimMass: number;
  // telegraphed threats (charger wind-up/lunge lines, incoming spitter orbs): sidestep vector, 0 if none
  dodgeX: number;
  dodgeY: number;
}

export function scan(s: Sim): Scan {
  const sc: Scan = {
    n: 0, nearD: 1e9, nearX: 1, nearY: 0, repX: 0, repY: 0, close: 0,
    locX: 0, locY: 0, locW: 0, comX: 0, comY: 0, mass: 0,
    sector: new Array(12).fill(0), rimMass: 0, dodgeX: 0, dodgeY: 0,
  };
  const px = s.px, py = s.py, R = s.R;
  for (let i = 0; i < MAX_ENEMIES; i++) {
    if (!s.ealive[i]) continue;
    const x = s.ex[i], y = s.ey[i];
    const kd = KINDS[s.ekind[i]];
    const m = kd.mass * s.enemyMassMul;
    sc.n++;
    sc.comX += m * x; sc.comY += m * y; sc.mass += m;
    const r = Math.hypot(x, y);
    if (r > 0.7 * R) sc.rimMass += m;
    if (r > 0.25 * R) {
      let a = Math.atan2(y, x); if (a < 0) a += Math.PI * 2;
      sc.sector[Math.floor((a / (Math.PI * 2)) * 12) % 12]++;
    }
    const dx = x - px, dy = y - py;
    const d = Math.hypot(dx, dy) || 1;
    const surf = d - kd.radius;
    if (surf < sc.nearD) { sc.nearD = surf; sc.nearX = dx / d; sc.nearY = dy / d; }
    if (surf < 40) sc.close++;
    if (d < 130) {
      const w = (m ** 0.5) / Math.max(surf, 4) ** 2;
      sc.repX -= (dx / d) * w; sc.repY -= (dy / d) * w;
    }
    if (d < 220) {
      const w = 1 / Math.max(d, 10);
      sc.locX += x * w; sc.locY += y * w; sc.locW += w;
    }
    // charger about to lunge / lunging along a locked line through us: step off the line
    if (s.ekind[i] === 5 && s.estate[i] > 0 && d < 300) {
      const ux = s.edx[i], uy = s.edy[i];
      const rx = px - x, ry = py - y;
      const along = rx * ux + ry * uy, perp = rx * uy - ry * ux;
      if (along > 0 && along < 260 && Math.abs(perp) < kd.radius + s.pRadius + 16) {
        let side = Math.sign(perp);
        if (side === 0) side = Math.sign(-px * uy + py * ux) || 1;
        const urg = s.estate[i] === 2 ? 2 : 1;
        sc.dodgeX += uy * side * urg; sc.dodgeY += -ux * side * urg;
      }
    }
  }
  for (let o = 0; o < s.oalive.length; o++) {
    if (!s.oalive[o]) continue;
    const rx = px - s.ox[o], ry = py - s.oy[o];
    const vx = s.ovx[o], vy = s.ovy[o];
    const v2 = vx * vx + vy * vy || 1;
    const tca = (rx * vx + ry * vy) / v2;
    if (tca <= 0 || tca > 0.7) continue;
    const mx = rx - vx * tca, my = ry - vy * tca; // miss vector at closest approach
    const md = Math.hypot(mx, my);
    if (md > s.pRadius + 14) continue;
    const vl = Math.sqrt(v2);
    let nx = -vy / vl, ny = vx / vl;
    if (md > 1e-3 ? nx * mx + ny * my < 0 : nx * -px + ny * -py < 0) { nx = -nx; ny = -ny; }
    sc.dodgeX += nx * 1.5; sc.dodgeY += ny * 1.5;
  }
  if (sc.mass > 0) { sc.comX /= sc.mass; sc.comY /= sc.mass; }
  if (sc.locW > 0) { sc.locX /= sc.locW; sc.locY /= sc.locW; }
  return sc;
}

function norm(x: number, y: number): [number, number] {
  const l = Math.hypot(x, y);
  return l < 1e-9 ? [0, 0] : [x / l, y / l];
}

// ============================================================== POLICIES
//
// A policy is created per run (may keep state) and returns an Input each step.
// Shared "reflexes" (used by every policy except idle):
//   - ledge rescue: if teetering past the rim, dash toward the centre.
// Shared by the "skilled-ish" policies (parkPivot, orbitRim, kite, baitDash):
//   - panic dash: if >= 3 bodies are touching-close and dash is ready, dash
//     along the repulsion vector (but never outward past 0.85R).

export type Policy = (s: Sim, sc: Scan) => Input;
export type PolicyFactory = (rng: Rng) => Policy;

function ledgeRescue(s: Sim): Input | null {
  if (s.ledgeTime > 0) {
    const [ux, uy] = norm(-s.px, -s.py);
    return { mx: ux, my: uy, dash: s.dashCd <= 0 };
  }
  return null;
}

/** Telegraph dodge: sidestep charger lines / orbs (blended toward the centre near the rim). */
function dodge(s: Sim, sc: Scan): Input | null {
  if (!DODGE || (sc.dodgeX === 0 && sc.dodgeY === 0)) return null;
  let [ux, uy] = norm(sc.dodgeX, sc.dodgeY);
  const r = Math.hypot(s.px, s.py);
  if (r > 0.7 * s.R && ux * s.px + uy * s.py > 0) { const [cx, cy] = norm(-s.px, -s.py); [ux, uy] = norm(ux + cx, uy + cy); }
  return { mx: ux, my: uy, dash: false };
}

function panicDash(s: Sim, sc: Scan): Input | null {
  if (s.dashCd > 0 || sc.close < 3) return null;
  let [ux, uy] = norm(sc.repX, sc.repY);
  // don't dash off the plate: blend toward centre when far out
  const r = Math.hypot(s.px, s.py);
  if (r > 0.55 * s.R) {
    const [cx, cy] = norm(-s.px, -s.py);
    const b = Math.min(1, (r - 0.55 * s.R) / (0.3 * s.R));
    [ux, uy] = norm(ux * (1 - b) + cx * b, uy * (1 - b) + cy * b);
  }
  return { mx: ux, my: uy, dash: true };
}

/** Repulsion-weighted steering: go toward (tx,ty) direction but sidestep bodies. */
function steer(tx: number, ty: number, sc: Scan, repW = 40): Input {
  let [ax, ay] = norm(tx, ty);
  // same nearest-enemy sidestep parkPivot uses, so every mover dodges equally well
  if (sc.nearD < 60) { ax -= sc.nearX * 1.5; ay -= sc.nearY * 1.5; }
  const [mx, my] = norm(ax + sc.repX * repW, ay + sc.repY * repW);
  return { mx, my, dash: false };
}

export const POLICIES: Record<string, PolicyFactory> = {
  // Stand still. Never dashes.
  idle: () => () => ({ mx: 0, my: 0, dash: false }),

  // Stay near the pivot, stepping away from the nearest enemy.
  parkPivot: () => (s, sc) => {
    const r = ledgeRescue(s) ?? dodge(s, sc) ?? panicDash(s, sc);
    if (r) return r;
    const toC = Math.min(1, Math.hypot(s.px, s.py) / 60);
    const [cx, cy] = norm(-s.px, -s.py);
    let mx = cx * toC, my = cy * toC;
    if (sc.nearD < 60) { mx -= sc.nearX * 1.5; my -= sc.nearY * 1.5; }
    [mx, my] = norm(mx, my);
    return { mx, my, dash: false };
  },

  // Circle counter-clockwise at ~0.8R.
  orbitRim: () => (s, sc) => {
    const r0 = ledgeRescue(s) ?? dodge(s, sc) ?? panicDash(s, sc);
    if (r0) return r0;
    const r = Math.hypot(s.px, s.py) || 1;
    const ux = s.px / r, uy = s.py / r;
    const radial = Math.max(-1.5, Math.min(1.5, (0.8 * s.R - r) / 30));
    // counter the downhill slide component as well
    const tx = -uy + ux * radial - s.tiltX * 0.6;
    const ty = ux + uy * radial - s.tiltY * 0.6;
    return steer(tx, ty, sc, 15);
  },

  // Move away from the local enemy centroid, staying inside 0.75R.
  kite: () => {
    let spin = 1;
    return (s, sc) => {
      const r0 = ledgeRescue(s) ?? dodge(s, sc) ?? panicDash(s, sc);
      if (r0) return r0;
      let ax = 0, ay = 0;
      if (sc.locW > 0) [ax, ay] = norm(s.px - sc.locX, s.py - sc.locY);
      const r = Math.hypot(s.px, s.py) || 1;
      const ux = s.px / r, uy = s.py / r;
      const lim = 0.75 * s.R;
      if (r > lim - 40) {
        // at the boundary: remove the outward component and slide tangentially
        const out = ax * ux + ay * uy;
        if (out > 0) { ax -= ux * out; ay -= uy * out; }
        const tang = -uy * ax + ux * ay;
        if (Math.abs(tang) > 0.05) spin = Math.sign(tang);
        ax += -uy * spin * 0.8 - ux * Math.min(1.5, (r - (lim - 40)) / 30);
        ay += ux * spin * 0.8 - uy * Math.min(1.5, (r - (lim - 40)) / 30);
      }
      return steer(ax - s.tiltX * 0.5, ay - s.tiltY * 0.5, sc, 30);
    };
  },

  // "Intended play": (1) when the plate is level, walk the horde toward the rim
  // through the emptiest lane; (2) once the plate leans that way, dash back past
  // the pivot; (3) stand UPHILL of the pivot while the leaning horde slides off,
  // sidestepping chasers; when the plate levels out again, repeat.
  baitDash: () => {
    let phase: 'uphill' | 'drag' | 'return' = 'uphill';
    let phaseT = 0, levelT = 0;
    let ang = 0;
    const go = (p: typeof phase) => { phase = p; phaseT = 0; };
    return (s, sc) => {
      phaseT += FIXED_DT;
      const resc = ledgeRescue(s);
      if (resc) { go('return'); return resc; }
      const dg = dodge(s, sc); if (dg) return dg;
      const R = s.R;
      const r = Math.hypot(s.px, s.py);
      const tn = s.tiltMag / Math.max(s.maxTilt, 1e-6);
      const [tdx, tdy] = norm(s.tiltX, s.tiltY);

      if (phase === 'uphill') {
        levelT = tn < 0.3 ? levelT + FIXED_DT : 0;
        if (levelT > 1.5 && sc.n >= 10) {
          // pick a drag lane: few bodies in the way, mild preference for where the mass already is
          const comA = Math.atan2(sc.comY, sc.comX), comW = Math.hypot(sc.comX, sc.comY) / R;
          let best = 0, bestV = 1e9;
          for (let k = 0; k < 12; k++) {
            const a = ((k + 0.5) / 12) * Math.PI * 2;
            const v = sc.sector[k] * 2 + sc.sector[(k + 1) % 12] + sc.sector[(k + 11) % 12] - 6 * comW * Math.cos(a - comA);
            if (v < bestV) { bestV = v; best = k; }
          }
          ang = ((best + 0.5) / 12) * Math.PI * 2;
          go('drag');
        } else {
          const p = panicDash(s, sc); if (p) return p;
          const k = Math.min(1, tn / 0.5);
          return steer(-tdx * 0.12 * R * k - s.px, -tdy * 0.12 * R * k - s.py + 1e-3, sc, 50);
        }
      }

      if (phase === 'drag') {
        const tiltAlong = (s.tiltX * Math.cos(ang) + s.tiltY * Math.sin(ang)) / Math.max(s.maxTilt, 1e-6);
        const tx = Math.cos(ang) * 0.7 * R - s.px;
        const ty = Math.sin(ang) * 0.7 * R - s.py;
        const there = Math.hypot(tx, ty) < 30;
        const crowded = sc.close >= 3 && r > 0.45 * R;
        if ((tiltAlong > 0.6 && r > 0.5 * R) || (there && (tiltAlong > 0.35 || phaseT > 4)) || phaseT > 6 || crowded) {
          go('return');
          const [ux, uy] = norm(-s.px, -s.py);
          const side = Math.sign(-uy * sc.repX + ux * sc.repY) || 1;
          const [dx, dy] = norm(ux - uy * side * 0.5, uy + ux * side * 0.5);
          return { mx: dx, my: dy, dash: s.dashCd <= 0 };
        }
        const p = panicDash(s, sc); if (p) return p;
        return steer(tx - s.tiltX * 40, ty - s.tiltY * 40, sc, 35);
      }

      // return: cross the pivot to the uphill side, then hold there
      const p = panicDash(s, sc); if (p) return p;
      const gx = -Math.cos(ang) * 0.12 * R - s.px;
      const gy = -Math.sin(ang) * 0.12 * R - s.py;
      if (Math.hypot(gx, gy) < 30 || phaseT > 3) go('uphill');
      return steer(gx, gy, sc, 45);
    };
  },

  // Random walk: new heading every 0.4-1.4 s; bounce inward near the rim.
  random: (rng) => {
    let hx = 1, hy = 0, t = 0;
    return (s) => {
      const r0 = ledgeRescue(s);
      if (r0) return r0;
      t -= FIXED_DT;
      const r = Math.hypot(s.px, s.py);
      if (t <= 0 || r > 0.85 * s.R) {
        let a = rng.next() * Math.PI * 2;
        if (r > 0.85 * s.R) a = Math.atan2(-s.py, -s.px) + (rng.next() - 0.5) * 2;
        hx = Math.cos(a); hy = Math.sin(a); t = 0.4 + rng.next();
      }
      return { mx: hx, my: hy, dash: false };
    };
  },
};

export const POLICY_NAMES = Object.keys(POLICIES);

// ============================================================== single run

export const REACT_DEFAULT = 8; // ~133 ms: bots decide at ~7.5 Hz like a human, not every frame

export interface RunResult {
  config: string;
  policy: string;
  seed: number;
  time: number;
  won: boolean;
  cause: string;
  level: number;
  kills: number;
  overboard: number;
  xpOB: number;
  xpKill: number;
  obShare: number;
  maxBurst: number;
  meanTilt: number; // time-averaged tilt / maxTilt (fraction 0..1)
  ledgeEvents: number; // times the player went past the rim
  ledgeRescues: number; // ... and came back
  softlocks: number; // times the empty-card-pool soft-lock was hit (src bug)
  freshFallShare: number; // share of overboards that fell < 1.5 s after spawning
  maxLvlJump3s: number; // most levels gained inside a 3 s window (XP dump size)
  dmgPerMin: number; // HP lost per minute survived
  ms: number;
  /** time survived after cfg.start.time */
  survived: number;
  obByKind: number[];
  killByKind: number[];
  spawnByKind: number[];
  /** charger overboards that happened while lunging (estate 2) */
  lungeOB: number;
  /** HP lost by source: 'orb' or contact kind index */
  dmgBySrc: Record<string, number>;
  /** first non-finite state seen (empty = none) */
  nan: string;
}

/** react: policy is re-evaluated every `react` steps and its input held in between (1 = superhuman 60 Hz; 8 ~ 133 ms human-ish reaction). */
export function runOne(cfg: Config, policyName: string, seed: number, tmax = 600, react = REACT_DEFAULT): RunResult {
  const kSnap = KINDS.map((k) => ({ ...k }));
  try {
    if (cfg.kinds) for (const [k, v] of Object.entries(cfg.kinds)) Object.assign(KINDS[+k], v);
    DODGE = !cfg.noDodge;
    const s = new SimX(seed);
    const startT = cfg.start?.time ?? 0;
    if (startT) s.time = startT;
    if (cfg.start?.maxOut) {
      s.maxOutCards();
      // a real run that holds every card has taken one level per card: start at that
      // level so post-max levels (MEND heals) cost what they would in play
      if (cfg.start.realLevel) {
        s.level = 1 + CARDS.reduce((n, c) => n + c.max, 0);
        s.xpNeed = Math.floor(8 + s.level * 5 + s.level ** 2);
      }
    }
    if (cfg.start?.force) for (const [id, n] of Object.entries(cfg.start.force)) for (let k = 0; k < n; k++) s.applyCard(id);
    s.hp = s.maxHp;
    // damage attribution: orb vs contact (contact kind inferred from the raw amount)
    const dmgBySrc: Record<string, number> = {};
    let inOrbs = false;
    const anyS = s as any;
    const origOrbs = anyS.updateOrbs, origDmg = anyS.damagePlayer;
    anyS.updateOrbs = function (dt: number) { inOrbs = true; try { origOrbs.call(this, dt); } finally { inOrbs = false; } };
    anyS.damagePlayer = function (amount: number) {
      const hp0 = this.hp;
      origDmg.call(this, amount);
      const lost = hp0 - this.hp;
      if (lost <= 0) return;
      let src = 'orb';
      if (!inOrbs) {
        let bk = -1, be = 1e9;
        KINDS.forEach((kd, k) => { for (const m of k === 5 ? [1, 1.3] : [1]) { const e = Math.abs(kd.dmg * m - amount); if (e < be) { be = e; bk = k; } } });
        src = bk === 5 && amount > KINDS[5].dmg * 1.15 ? '5L' : String(bk);
      }
      dmgBySrc[src] = (dmgBySrc[src] ?? 0) + lost;
    };
    const obByKind = new Array(KINDS.length).fill(0), killByKind = new Array(KINDS.length).fill(0), spawnByKind = new Array(KINDS.length).fill(0);
    let lungeOB = 0, nan = '';
    if (cfg.mods?.spawnR) s.spawnR = cfg.mods.spawnR;
    if (cfg.mods?.spawnUphill) s.spawnUphill = cfg.mods.spawnUphill;
    if (cfg.sim) {
      for (const [k, v] of Object.entries(cfg.sim)) (s as any)[k] = v;
      if ('R' in cfg.sim) (s as any).resizeGrid();
    }
    const pickRng = new Rng((seed * 2654435761) ^ 0x5bd1e995);
    const policy = POLICIES[policyName](new Rng(seed ^ 0x1234567));
    const t0 = performance.now();
    const prevAlive = new Uint8Array(MAX_ENEMIES);
    const bornAt = new Float32Array(MAX_ENEMIES);
    const lvlBySec: number[] = [1];
    let freshFalls = 0, maxLvlJump3s = 0, dmgTaken = 0;
    let held: Input | null = null;
    let softlocks = 0, tiltAcc = 0, steps = 0, ledgeEvents = 0, ledgeRescues = 0, wasLedge = false;
    const maxSteps = Math.round(tmax / FIXED_DT) + 3; // +3: float time accumulation reaches 600 a step late
    while (!s.over && steps < maxSteps) {
      while (s.pendingChoices) {
        // BUG WORKAROUND (src): once every card is maxed (34 picks) rollChoices()
        // returns [] and the sim soft-locks (step() refuses to run while
        // pendingChoices is non-null, choose() can't clear an empty list).
        if (s.pendingChoices.length === 0) { s.pendingChoices = null; s.levelQueue = 0; softlocks++; break; }
        pickCard(s, pickRng, cfg.ban);
      }
      if (steps % react === 0 || !held) held = policy(s, scan(s));
      else held = { mx: held.mx, my: held.my, dash: false }; // a dash press is a single decision, not held
      prevAlive.set(s.ealive);
      const hp0 = s.hp;
      s.step(held);
      if (s.hp < hp0) dmgTaken += hp0 - s.hp;
      s.drainEvents(); // headless: falls[] would otherwise grow forever
      steps++;
      // spawn-age bookkeeping: which overboards were "fresh spawns falling straight off the rim"?
      const R2 = s.R * s.R;
      for (let i = 0; i < MAX_ENEMIES; i++) {
        const was = prevAlive[i], now = s.ealive[i];
        if (was === now) continue;
        if (now) { bornAt[i] = s.time; spawnByKind[s.ekind[i]]++; continue; }
        const k = s.ekind[i];
        if (s.ex[i] * s.ex[i] + s.ey[i] * s.ey[i] > R2) {
          obByKind[k]++;
          if (k === 5 && s.estate[i] === 2) lungeOB++;
          if (s.time - bornAt[i] < 1.5) freshFalls++;
        } else killByKind[k]++;
      }
      if (steps % 60 === 0) {
        lvlBySec.push(s.level);
        const n = lvlBySec.length;
        if (n > 3) maxLvlJump3s = Math.max(maxLvlJump3s, lvlBySec[n - 1] - lvlBySec[n - 4]);
      }
      tiltAcc += s.tiltMag / s.maxTilt;
      const onLedge = s.ledgeTime > 0;
      if (onLedge && !wasLedge) ledgeEvents++;
      if (!onLedge && wasLedge && !s.over) ledgeRescues++;
      wasLedge = onLedge;
      if (!nan && steps % 30 === 0) {
        if (!Number.isFinite(s.px + s.py + s.pvx + s.pvy + s.hp + s.tiltX + s.tiltY + s.comX + s.comY)) nan = `player/tilt @${s.time.toFixed(1)}`;
        else for (let i = 0; i < MAX_ENEMIES; i++) if (s.ealive[i] && !Number.isFinite(s.ex[i] + s.ey[i] + s.evx[i] + s.evy[i] + s.ehp[i])) { nan = `enemy ${i} kind ${s.ekind[i]} @${s.time.toFixed(1)}`; break; }
      }
    }
    const st = s.stats;
    const tot = st.xpFromOverboard + st.xpFromKills;
    return {
      config: cfg.name, policy: policyName, seed,
      time: s.time, won: s.won, cause: s.over ? (s.won ? 'won' : s.cause ?? '?') : 'tmax',
      level: s.level, kills: st.kills, overboard: st.overboard,
      xpOB: st.xpFromOverboard, xpKill: st.xpFromKills, obShare: tot > 0 ? st.xpFromOverboard / tot : 0,
      maxBurst: st.maxBurst, meanTilt: tiltAcc / Math.max(1, steps),
      ledgeEvents, ledgeRescues, softlocks,
      freshFallShare: st.overboard > 0 ? freshFalls / st.overboard : 0, maxLvlJump3s,
      dmgPerMin: dmgTaken / Math.max(s.time / 60, 1e-6),
      ms: performance.now() - t0,
      survived: s.time - startT, obByKind, killByKind, spawnByKind, lungeOB, dmgBySrc, nan,
    };
  } finally {
    KINDS.forEach((k, i) => Object.assign(k, kSnap[i]));
  }
}

// ============================================================== parallel pool

export interface Job { cfg: Config; policy: string; seed: number; tmax: number; react?: number }

const SELF = fileURLToPath(import.meta.url);

/** Runs jobs across `jobs` forked worker processes (each re-uses this file in --worker mode). */
export async function runJobs(list: Job[], jobs = 4, onDone?: (r: RunResult, done: number) => void): Promise<RunResult[]> {
  if (jobs <= 1) {
    const out: RunResult[] = [];
    for (const j of list) { const r = runOne(j.cfg, j.policy, j.seed, j.tmax, j.react); out.push(r); onDone?.(r, out.length); }
    return out;
  }
  // longest-first-ish: interleave so each worker gets a mix
  const shards: Job[][] = Array.from({ length: jobs }, () => []);
  list.forEach((j, i) => shards[i % jobs].push(j));
  const out: RunResult[] = [];
  await Promise.all(
    shards.map(
      (shard) =>
        new Promise<void>((resolve, reject) => {
          if (!shard.length) return resolve();
          const child = fork(SELF, ['--worker'], { execArgv: process.execArgv, stdio: ['pipe', 'pipe', 'inherit', 'ipc'] });
          child.on('message', (m: any) => {
            if (m.type === 'result') { out.push(m.r); onDone?.(m.r, out.length); }
            if (m.type === 'done') { child.kill(); resolve(); }
          });
          child.on('error', reject);
          child.on('exit', (code) => (code && code !== 0 && code !== null ? reject(new Error('worker exit ' + code)) : resolve()));
          child.send({ type: 'jobs', jobs: shard });
        }),
    ),
  );
  return out;
}

function workerMain() {
  process.on('message', (m: any) => {
    if (m.type !== 'jobs') return;
    for (const j of m.jobs as Job[]) process.send!({ type: 'result', r: runOne(j.cfg, j.policy, j.seed, j.tmax, j.react) });
    process.send!({ type: 'done' });
  });
}

// ============================================================== stats / report

export function quant(xs: number[], q: number): number {
  if (!xs.length) return NaN;
  const a = [...xs].sort((x, y) => x - y);
  const p = (a.length - 1) * q;
  const lo = Math.floor(p), hi = Math.ceil(p);
  return a[lo] + (a[hi] - a[lo]) * (p - lo);
}
export const med = (xs: number[]) => quant(xs, 0.5);

export interface Summary {
  policy: string;
  n: number;
  tMed: number; tP25: number; tP75: number;
  obMed: number; killMed: number; obShareAgg: number; obShareMed: number;
  lvlMed: number; tiltMean: number; wins: number;
  causes: Record<string, number>;
  ledgeEvents: number; ledgeRescues: number; softlockRuns: number;
  freshFall: number; lvlJumpMed: number; dmgMed: number;
}

export function summarise(rs: RunResult[], policy: string): Summary {
  const r = rs.filter((x) => x.policy === policy);
  const causes: Record<string, number> = {};
  for (const x of r) causes[x.cause] = (causes[x.cause] ?? 0) + 1;
  const ob = r.reduce((a, x) => a + x.xpOB, 0), kx = r.reduce((a, x) => a + x.xpKill, 0);
  return {
    policy, n: r.length,
    tMed: med(r.map((x) => x.time)), tP25: quant(r.map((x) => x.time), 0.25), tP75: quant(r.map((x) => x.time), 0.75),
    obMed: med(r.map((x) => x.overboard)), killMed: med(r.map((x) => x.kills)),
    obShareAgg: ob + kx > 0 ? ob / (ob + kx) : 0, obShareMed: med(r.map((x) => x.obShare)),
    lvlMed: med(r.map((x) => x.level)), tiltMean: r.reduce((a, x) => a + x.meanTilt, 0) / Math.max(1, r.length),
    wins: r.filter((x) => x.won).length, causes,
    ledgeEvents: r.reduce((a, x) => a + x.ledgeEvents, 0), ledgeRescues: r.reduce((a, x) => a + x.ledgeRescues, 0),
    softlockRuns: r.filter((x) => x.softlocks > 0).length,
    freshFall: (() => { const ob = r.reduce((a, x) => a + x.overboard, 0); return ob ? r.reduce((a, x) => a + x.freshFallShare * x.overboard, 0) / ob : 0; })(),
    lvlJumpMed: med(r.map((x) => x.maxLvlJump3s)),
    dmgMed: med(r.map((x) => x.dmgPerMin)),
  };
}

const f0 = (v: number) => v.toFixed(0);
const f1 = (v: number) => v.toFixed(1);
const pct = (v: number) => (v * 100).toFixed(0) + '%';

export function table(sums: Summary[]): string {
  const head = '| policy | n | survival med [p25–p75] s | overboard med | kills med | XP from overboard (agg / med) | level med | mean tilt / max | wins | death causes | ledge (events/rescued) | card-pool softlock runs | overboards that were fresh spawns (<1.5s) | max levels in 3s (med) | HP lost/min (med) |';
  const sep = '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|';
  const rows = sums.map((s) =>
    `| ${s.policy} | ${s.n} | ${f1(s.tMed)} [${f1(s.tP25)}–${f1(s.tP75)}] | ${f0(s.obMed)} | ${f0(s.killMed)} | ${pct(s.obShareAgg)} / ${pct(s.obShareMed)} | ${f0(s.lvlMed)} | ${pct(s.tiltMean)} | ${s.wins} | ${Object.entries(s.causes).map(([k, v]) => `${k}:${v}`).join(' ')} | ${s.ledgeEvents}/${s.ledgeRescues} | ${s.softlockRuns} | ${pct(s.freshFall)} | ${f0(s.lvlJumpMed)} | ${f0(s.dmgMed)} |`,
  );
  return [head, sep, ...rows].join('\n');
}

export interface Verdict { pass: boolean; lines: string[] }

/** Prototype pass criterion. */
export function degeneracy(sums: Summary[]): Verdict {
  const lines: string[] = [];
  const allMed = med(sums.map((s) => s.tMed));
  const best = [...sums].sort((a, b) => b.tMed - a.tMed)[0];
  const bait = sums.find((s) => s.policy === 'baitDash');
  const fixed = sums.filter((s) => s.policy !== 'baitDash');
  const dominant = fixed.filter((s) => s.tMed > 1.5 * allMed);
  const c1 = dominant.length === 0;
  lines.push(`median of policy medians = ${f1(allMed)} s; 1.5x = ${f1(1.5 * allMed)} s`);
  lines.push(`[${c1 ? 'PASS' : 'FAIL'}] no fixed policy > 1.5x median` + (c1 ? '' : `: ${dominant.map((d) => `${d.policy} ${f1(d.tMed)}s`).join(', ')}`));
  let c2 = false, c3 = false;
  if (bait) {
    c2 = bait.tMed >= 0.9 * best.tMed;
    lines.push(`[${c2 ? 'PASS' : 'FAIL'}] baitDash best or within 10% of best (baitDash ${f1(bait.tMed)} s, best ${best.policy} ${f1(best.tMed)} s)`);
    c3 = bait.obShareAgg >= 0.35;
    lines.push(`[${c3 ? 'PASS' : 'FAIL'}] baitDash XP share from overboard >= 35% (${pct(bait.obShareAgg)})`);
  }
  return { pass: c1 && c2 && c3, lines };
}

// ============================================================== CLI

function parseArgs(argv: string[]) {
  const a: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) if (argv[i].startsWith('--')) a[argv[i].slice(2)] = argv[i + 1]?.startsWith('--') || argv[i + 1] === undefined ? '1' : argv[++i];
  return a;
}

/** --set a=1,b=2  /  --kind 0.speed=60,2.mass=12 */
export function configFromArgs(a: Record<string, string>): Config {
  const cfg: Config = { name: a.name ?? 'cli' };
  if (a.set) {
    cfg.sim = {};
    for (const kv of a.set.split(',')) { const [k, v] = kv.split('='); cfg.sim[k] = +v; }
  }
  if (a.kind) {
    cfg.kinds = {};
    for (const kv of a.kind.split(',')) {
      const [lhs, v] = kv.split('='); const [ki, f] = lhs.split('.');
      ((cfg.kinds[+ki] ??= {}) as Record<string, number>)[f] = +v;
    }
  }
  if (a.nododge) cfg.noDodge = true;
  if (a.spawnR || a.spawnUphill) cfg.mods = { spawnR: +(a.spawnR ?? 0), spawnUphill: +(a.spawnUphill ?? 0) };
  if (!a.set && !a.kind && !a.spawnR && !a.spawnUphill) cfg.name = a.nododge ? 'baseline-nododge' : 'baseline';
  return cfg;
}

async function main() {
  const a = parseArgs(process.argv.slice(2));
  const seeds = +(a.seeds ?? 20);
  const tmax = +(a.tmax ?? 600);
  const jobs = +(a.jobs ?? 4);
  const pols = (a.policies ?? POLICY_NAMES.join(',')).split(',');
  const cfg = configFromArgs(a);
  const list: Job[] = [];
  const react = +(a.react ?? REACT_DEFAULT);
  for (const p of pols) for (let k = 0; k < seeds; k++) list.push({ cfg, policy: p, seed: 1000 + k * 7919, tmax, react });
  const t0 = Date.now();
  const rs = await runJobs(list, jobs, (_, d) => { if (process.stderr.isTTY) process.stderr.write(`\r${d}/${list.length}`); });
  if (process.stderr.isTTY) process.stderr.write('\n');
  const sums = pols.map((p) => summarise(rs, p));
  console.log(`config: ${JSON.stringify(cfg)}  seeds=${seeds} tmax=${tmax}s react=${react} steps  wall=${((Date.now() - t0) / 1000).toFixed(1)}s\n`);
  console.log(table(sums));
  console.log('');
  const v = degeneracy(sums);
  for (const l of v.lines) console.log(l);
  console.log(`DEGENERACY TEST: ${v.pass ? 'PASS' : 'FAIL'}`);
  if (a.json) console.log(JSON.stringify(rs));
}

if (process.argv.includes('--worker')) workerMain();
else if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
