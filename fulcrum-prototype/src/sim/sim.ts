// FULCRUM core simulation — pure TypeScript, no rendering dependency, so the
// same code runs in the browser and in the headless bot sweep (node).
//
// World: a circular plate of radius R centred on the pivot (0,0). The plate
// tilts toward the centre of mass of everything on it. Tilt is a 2D vector
// (direction = downhill, magnitude 0..maxTilt). Everything slides downhill;
// anything whose centre passes the rim falls off ("overboard").

import { Rng } from './rng';
import { CARDS, CARD_BY_ID, CardDef, MEND_CARD } from './rules';

export const FIXED_DT = 1 / 60;
export const MAX_ENEMIES = 2400;
const MAX_BOLTS = 400;
const MAX_GEMS = 900;

export const RUN_LENGTH = 600; // seconds — survive to win
export const BOSS_TIME = 420;

export interface KindDef {
  mass: number;
  radius: number;
  speed: number;
  hp: number;
  xp: number;
  dmg: number;
}

// 0 light, 1 medium, 2 heavy, 3 boss
export const KINDS: KindDef[] = [
  { mass: 1, radius: 6, speed: 64, hp: 3, xp: 1, dmg: 12 },
  { mass: 3, radius: 9, speed: 52, hp: 9, xp: 3, dmg: 20 },
  { mass: 10, radius: 15, speed: 36, hp: 40, xp: 8, dmg: 36 },
  { mass: 140, radius: 42, speed: 30, hp: 1400, xp: 120, dmg: 30 },
];

export interface Input {
  mx: number; // -1..1
  my: number;
  dash: boolean;
}

export type DeathCause = 'fell' | 'overwhelmed';

export interface FallEvent {
  x: number;
  y: number;
  vx: number;
  vy: number;
  kind: number;
}

export interface Stats {
  kills: number;
  overboard: number;
  xpFromOverboard: number;
  xpFromKills: number;
  maxBurst: number; // most overboards inside one 1s window
}

export class Sim {
  // ---- tuning (cards modify these) ----
  R = 360;
  baseFriction = 6; // velocity relaxation rate (1/s)
  frictionMul = 1;
  maxTilt = 0.55;
  tiltResponse = 2.2; // how fast tilt follows its target (1/s)
  tiltGain = 1.7;
  ballast = 70; // virtual mass at the pivot that resists tilting
  gravity = 900; // px/s² of slide acceleration at tilt = 1 (slide must beat chase speed)
  enemyMassMul = 1;
  xpMul = 1;
  overboardXpMul = 0.7;

  // ---- plate ----
  tiltX = 0;
  tiltY = 0;

  // ---- player ----
  px = 0;
  py = 0;
  pvx = 0;
  pvy = 0;
  pSpeed = 175;
  pRadius = 10;
  pMass = 4;
  pSlide = 1; // multiplier on how much the player slides
  hp = 100;
  maxHp = 100;
  iframes = 0;
  dashCd = 0;
  dashCdMax = 1.6;
  dashTime = 0;
  dashDirX = 1;
  dashDirY = 0;
  facingX = 1;
  facingY = 0;
  stillTime = 0;
  anchored = false;
  hasAnchor = false;
  ledgeTime = 0; // >0 while teetering past the rim
  readonly ledgeGrace = 0.55;

  // ---- weapon ----
  fireCd = 0;
  fireInterval = 0.55;
  shots = 1;
  boltDmg = 3;
  boltSpeed = 540;
  knock = 140;
  shockLevel = 0;
  shockCd = 4;

  // ---- progression ----
  level = 1;
  xp = 0;
  xpNeed = 8;
  pickup = 70;
  cardCounts: Record<string, number> = {};
  pendingChoices: CardDef[] | null = null;
  levelQueue = 0;

  // ---- run ----
  time = 0;
  over = false;
  won = false;
  cause: DeathCause | null = null;
  bossSpawned = false;
  stats: Stats = { kills: 0, overboard: 0, xpFromOverboard: 0, xpFromKills: 0, maxBurst: 0 };
  readonly rng: Rng;
  readonly seed: number;
  /** stress mode: keep this many enemies alive, player cannot die */
  stressCount = 0;
  /** debug: player takes no damage and is caught at the rim (?god=1) */
  invincible = false;
  aliveCap = 1400;
  spawnAcc = 0;

  // ---- enemies (struct of arrays) ----
  ex = new Float32Array(MAX_ENEMIES);
  ey = new Float32Array(MAX_ENEMIES);
  evx = new Float32Array(MAX_ENEMIES);
  evy = new Float32Array(MAX_ENEMIES);
  ehp = new Float32Array(MAX_ENEMIES);
  ekind = new Uint8Array(MAX_ENEMIES);
  ealive = new Uint8Array(MAX_ENEMIES);
  eflash = new Float32Array(MAX_ENEMIES);
  enemyCount = 0;
  bossIdx = -1;
  private freeE: number[] = [];

  // ---- bolts ----
  bx = new Float32Array(MAX_BOLTS);
  by = new Float32Array(MAX_BOLTS);
  bvx = new Float32Array(MAX_BOLTS);
  bvy = new Float32Array(MAX_BOLTS);
  blife = new Float32Array(MAX_BOLTS);
  balive = new Uint8Array(MAX_BOLTS);

  // ---- gems ----
  gx = new Float32Array(MAX_GEMS);
  gy = new Float32Array(MAX_GEMS);
  gvx = new Float32Array(MAX_GEMS);
  gvy = new Float32Array(MAX_GEMS);
  gval = new Float32Array(MAX_GEMS);
  galive = new Uint8Array(MAX_GEMS);

  // ---- spatial hash ----
  private readonly cell = 32;
  private gridW = 0;
  private gridOff = 0;
  private head = new Int32Array(1);
  private next = new Int32Array(MAX_ENEMIES);

  // ---- per-step events for the renderer (cleared by drainEvents) ----
  falls: FallEvent[] = [];
  enemyFalls = 0;
  shockFired = false;
  playerHit = false;
  dashed = false;
  private burstWindow: number[] = [];
  private burstHead = 0;

  constructor(seed = Date.now() >>> 0) {
    this.seed = seed;
    this.rng = new Rng(seed);
    for (let i = MAX_ENEMIES - 1; i >= 0; i--) this.freeE.push(i);
    this.resizeGrid();
  }

  private resizeGrid() {
    const extent = this.R + 120;
    this.gridW = Math.ceil((extent * 2) / this.cell);
    this.gridOff = extent;
    this.head = new Int32Array(this.gridW * this.gridW);
  }

  get tiltMag(): number {
    return Math.hypot(this.tiltX, this.tiltY);
  }

  // ------------------------------------------------------------------ cards
  rollChoices(): CardDef[] {
    const pool = CARDS.filter((c) => (this.cardCounts[c.id] ?? 0) < c.max);
    const out: CardDef[] = [];
    while (out.length < 3 && pool.length) {
      // gear is more common than global rules; cursed cards are rarer
      const weights = pool.map((c) => (c.kind === 'gear' ? 3 : c.kind === 'rule' ? 2 : 1));
      const total = weights.reduce((a, b) => a + b, 0);
      let r = this.rng.next() * total;
      let idx = 0;
      for (; idx < pool.length; idx++) {
        r -= weights[idx];
        if (r <= 0) break;
      }
      idx = Math.min(idx, pool.length - 1);
      out.push(pool[idx]);
      pool.splice(idx, 1);
    }
    // every card maxed out: offer a repeatable heal so the run never soft-locks
    if (!out.length) out.push(MEND_CARD);
    return out;
  }

  choose(index: number) {
    if (!this.pendingChoices) return;
    const card = this.pendingChoices[index];
    if (!card) return;
    this.applyCard(card.id);
    this.pendingChoices = null;
    if (this.levelQueue > 0) {
      this.levelQueue--;
      this.pendingChoices = this.rollChoices();
    }
  }

  applyCard(id: string) {
    this.cardCounts[id] = (this.cardCounts[id] ?? 0) + 1;
    switch (id) {
      case 'ice': this.frictionMul *= 0.42; break;
      case 'steep': this.maxTilt *= 1.4; break;
      case 'loose': this.tiltResponse *= 2; break;
      case 'fat': this.enemyMassMul *= 1.6; this.xpMul *= 1.5; break;
      case 'shrink': this.R *= 0.88; this.xpMul *= 1.5; this.resizeGrid(); break;
      case 'bounty': this.overboardXpMul *= 2; break;
      case 'anchor': this.hasAnchor = true; break;
      case 'grip': this.pSlide *= 0.65; break;
      case 'heavy': this.knock *= 1.8; break;
      case 'shock': this.shockLevel += 1; break;
      case 'multi': this.shots += 1; break;
      case 'rapid': this.fireInterval /= 1.3; break;
      case 'dmg': this.boltDmg *= 1.6; break;
      case 'dash': this.dashCdMax *= 0.7; break;
      case 'magnet': this.pickup *= 1.6; break;
      case 'vital': this.maxHp += 30; this.hp = this.maxHp; break;
      case 'mend': this.hp = Math.min(this.maxHp, this.hp + this.maxHp * 0.3); break;
    }
  }

  // ------------------------------------------------------------------ step
  /** Advances one fixed step. Does nothing while a level-up choice is pending or the run is over. */
  step(input: Input) {
    if (this.over || this.pendingChoices) return;
    const dt = FIXED_DT;
    this.time += dt;

    this.updateTilt(dt);
    this.spawn(dt);
    this.updatePlayer(input, dt);
    this.buildGrid();
    this.updateEnemies(dt);
    this.updateWeapon(dt);
    this.updateBolts(dt);
    this.updateGems(dt);
    this.updateBurst();

    if (!this.over && this.time >= RUN_LENGTH && !this.stressCount) {
      this.over = true;
      this.won = true;
    }
  }

  private updateTilt(dt: number) {
    let mx = 0;
    let my = 0;
    let m = this.ballast;
    const mm = this.enemyMassMul;
    for (let i = 0; i < MAX_ENEMIES; i++) {
      if (!this.ealive[i]) continue;
      const w = KINDS[this.ekind[i]].mass * mm;
      mx += w * this.ex[i];
      my += w * this.ey[i];
      m += w;
    }
    const pm = this.anchored ? 40 : this.pMass;
    mx += pm * this.px;
    my += pm * this.py;
    m += pm;
    let tx = ((mx / m) / this.R) * this.tiltGain;
    let ty = ((my / m) / this.R) * this.tiltGain;
    const mag = Math.hypot(tx, ty);
    if (mag > this.maxTilt) {
      tx *= this.maxTilt / mag;
      ty *= this.maxTilt / mag;
    }
    const k = 1 - Math.exp(-this.tiltResponse * dt);
    this.tiltX += (tx - this.tiltX) * k;
    this.tiltY += (ty - this.tiltY) * k;
  }

  private spawn(dt: number) {
    if (this.stressCount) {
      while (this.enemyCount < this.stressCount) this.spawnEnemy(this.rng.int(3));
      return;
    }
    const t = this.time;
    const rate = Math.min(26, 1.4 + t * 0.045 + (t / 60) ** 2 * 0.5);
    this.spawnAcc += rate * dt;
    while (this.spawnAcc >= 1) {
      this.spawnAcc -= 1;
      if (this.enemyCount >= this.aliveCap) continue;
      const pMed = Math.min(0.35, Math.max(0, (t - 40) / 220));
      const pHeavy = Math.min(0.18, Math.max(0, (t - 140) / 320));
      const r = this.rng.next();
      const kind = r < pHeavy ? 2 : r < pHeavy + pMed ? 1 : 0;
      // light enemies arrive in small packs so herding has something to grab
      const pack = kind === 0 ? 1 + this.rng.int(3) : 1;
      const first = this.spawnEnemy(kind);
      if (first >= 0 && pack > 1) {
        const base = Math.atan2(this.ey[first], this.ex[first]);
        for (let p = 1; p < pack && this.enemyCount < this.aliveCap; p++) {
          this.spawnEnemy(kind, base + this.rng.range(-0.08, 0.08));
        }
        this.spawnAcc -= pack - 1; // a pack counts against the spawn budget
      }
    }
    if (!this.bossSpawned && t >= BOSS_TIME) {
      this.bossSpawned = true;
      this.spawnEnemy(3);
    }
  }

  spawnEnemy(kind: number, angle?: number): number {
    const i = this.freeE.pop();
    if (i === undefined) return -1;
    let a = angle;
    if (a === undefined) {
      // the more the plate leans, the more the horde climbs on from the high side —
      // this breaks the "pinned horde" stalemate where a pile parks on the low rim
      const tn = this.tiltMag / this.maxTilt;
      a =
        kind !== 3 && this.rng.next() < tn
          ? Math.atan2(-this.tiltY, -this.tiltX) + (this.rng.next() * 2 - 1) * ((70 * Math.PI) / 180)
          : this.rng.next() * Math.PI * 2;
    }
    // spawn a little inside the rim so fresh spawns can't fall off for free
    const r = 0.85 * this.R - KINDS[kind].radius;
    this.ex[i] = Math.cos(a) * r;
    this.ey[i] = Math.sin(a) * r;
    this.evx[i] = 0;
    this.evy[i] = 0;
    this.ehp[i] = KINDS[kind].hp * (1 + this.time / 400);
    this.ekind[i] = kind;
    this.ealive[i] = 1;
    this.eflash[i] = 0;
    this.enemyCount++;
    if (kind === 3) this.bossIdx = i;
    return i;
  }

  private killEnemy(i: number, overboard: boolean) {
    this.ealive[i] = 0;
    this.enemyCount--;
    if (i === this.bossIdx) this.bossIdx = -1;
    this.freeE.push(i);
    const k = this.ekind[i];
    if (overboard) {
      this.stats.overboard++;
      this.enemyFalls++;
      this.burstWindow.push(this.time);
      if (this.falls.length < 600) this.falls.push({ x: this.ex[i], y: this.ey[i], vx: this.evx[i], vy: this.evy[i], kind: k });
      const gain = KINDS[k].xp * this.xpMul * this.overboardXpMul;
      this.stats.xpFromOverboard += gain;
      this.addXp(gain);
    } else {
      this.stats.kills++;
      this.dropGem(this.ex[i], this.ey[i], KINDS[k].xp * this.xpMul);
    }
  }

  private dropGem(x: number, y: number, v: number) {
    for (let g = 0; g < MAX_GEMS; g++) {
      if (this.galive[g]) continue;
      this.galive[g] = 1;
      this.gx[g] = x;
      this.gy[g] = y;
      this.gvx[g] = 0;
      this.gvy[g] = 0;
      this.gval[g] = v;
      return;
    }
    this.stats.xpFromKills += v;
    this.addXp(v); // pool full: award directly
  }

  private addXp(v: number) {
    if (this.stressCount) return;
    this.xp += v;
    while (this.xp >= this.xpNeed) {
      this.xp -= this.xpNeed;
      this.level++;
      this.xpNeed = Math.floor(8 + this.level * 5 + this.level ** 2);
      if (this.pendingChoices) this.levelQueue++;
      else this.pendingChoices = this.rollChoices();
    }
  }

  private updatePlayer(input: Input, dt: number) {
    let ix = input.mx;
    let iy = input.my;
    const il = Math.hypot(ix, iy);
    if (il > 1) {
      ix /= il;
      iy /= il;
    }
    const moving = il > 0.1;
    if (moving) {
      this.facingX = ix / Math.max(il, 1e-6);
      this.facingY = iy / Math.max(il, 1e-6);
      this.stillTime = 0;
    } else {
      this.stillTime += dt;
    }
    this.anchored = this.hasAnchor && this.stillTime >= 0.4;

    this.dashCd = Math.max(0, this.dashCd - dt);
    this.iframes = Math.max(0, this.iframes - dt);
    if (input.dash && this.dashCd <= 0) {
      this.dashCd = this.dashCdMax;
      this.dashTime = 0.16;
      this.dashDirX = moving ? ix / Math.max(il, 1e-6) : this.facingX;
      this.dashDirY = moving ? iy / Math.max(il, 1e-6) : this.facingY;
      this.iframes = Math.max(this.iframes, 0.22);
      this.dashed = true;
      this.ledgeTime = 0; // a dash always rescues you from the ledge
    }

    const fr = this.baseFriction * 1.4 * this.frictionMul;
    if (this.dashTime > 0) {
      this.dashTime -= dt;
      this.pvx = this.dashDirX * 640;
      this.pvy = this.dashDirY * 640;
    } else {
      const k = 1 - Math.exp(-(fr + 6) * dt);
      this.pvx += (ix * this.pSpeed - this.pvx) * k;
      this.pvy += (iy * this.pSpeed - this.pvy) * k;
      if (!this.anchored) {
        const slide = this.gravity * this.pSlide * dt;
        this.pvx += this.tiltX * slide;
        this.pvy += this.tiltY * slide;
      } else {
        this.pvx *= 0.5;
        this.pvy *= 0.5;
      }
    }
    // ledge slows you so the rim feels like teetering, not a cliff
    const speedMul = this.ledgeTime > 0 ? 0.45 : 1;
    this.px += this.pvx * dt * speedMul;
    this.py += this.pvy * dt * speedMul;

    const d = Math.hypot(this.px, this.py);
    if (d > this.R) {
      // the ledge only counts down while you are not trying to climb back in,
      // so a fall always reads as a choice ("my mistake"), never a surprise
      const inward = moving && (ix * this.px + iy * this.py) / d < -0.3;
      if (!inward) this.ledgeTime += dt;
      else this.ledgeTime = Math.max(this.ledgeTime, 0.0001);
      // never drift further than a little past the rim while teetering
      const maxD = this.R + 14;
      if (d > maxD) {
        this.px *= maxD / d;
        this.py *= maxD / d;
      }
      if (this.ledgeTime >= this.ledgeGrace) {
        if (this.stressCount || this.invincible) {
          this.px = 0;
          this.py = 0;
          this.ledgeTime = 0;
        } else {
          this.die('fell');
        }
      }
    } else {
      this.ledgeTime = 0;
    }
  }

  private die(cause: DeathCause) {
    this.over = true;
    this.cause = cause;
  }

  private buildGrid() {
    this.head.fill(-1);
    const c = this.cell;
    const w = this.gridW;
    const off = this.gridOff;
    for (let i = 0; i < MAX_ENEMIES; i++) {
      if (!this.ealive[i]) continue;
      let gx = Math.floor((this.ex[i] + off) / c);
      let gy = Math.floor((this.ey[i] + off) / c);
      gx = gx < 0 ? 0 : gx >= w ? w - 1 : gx;
      gy = gy < 0 ? 0 : gy >= w ? w - 1 : gy;
      const h = gy * w + gx;
      this.next[i] = this.head[h];
      this.head[h] = i;
    }
  }

  private updateEnemies(dt: number) {
    const fr = this.baseFriction * this.frictionMul;
    const k = 1 - Math.exp(-fr * dt);
    const slideX = this.tiltX * this.gravity * dt;
    const slideY = this.tiltY * this.gravity * dt;
    const w = this.gridW;
    const px = this.px;
    const py = this.py;
    let contactDmg = 0;

    // shockwave
    if (this.shockLevel > 0) {
      this.shockCd -= dt;
      if (this.shockCd <= 0) {
        this.shockCd = 4;
        this.shockFired = true;
        const rad = 120 + 30 * this.shockLevel;
        const force = 260 + 120 * this.shockLevel;
        for (let i = 0; i < MAX_ENEMIES; i++) {
          if (!this.ealive[i]) continue;
          const dx = this.ex[i] - px;
          const dy = this.ey[i] - py;
          const d = Math.hypot(dx, dy);
          if (d > rad || d < 1) continue;
          const m = KINDS[this.ekind[i]].mass * this.enemyMassMul;
          const f = (force * (1 - d / rad)) / Math.sqrt(m);
          this.evx[i] += (dx / d) * f;
          this.evy[i] += (dy / d) * f;
        }
      }
    }

    for (let i = 0; i < MAX_ENEMIES; i++) {
      if (!this.ealive[i]) continue;
      const kd = KINDS[this.ekind[i]];
      const x = this.ex[i];
      const y = this.ey[i];
      let dx = px - x;
      let dy = py - y;
      const dist = Math.hypot(dx, dy) || 1;
      dx /= dist;
      dy /= dist;

      // separation (spatial hash). Each cell is capped on its own so a dense
      // neighbourhood can't starve the far side and push the crowd one way.
      let sx = 0;
      let sy = 0;
      const isBoss = this.ekind[i] === 3;
      const span = isBoss ? 2 : 1; // the boss is wider than one cell
      let cx = Math.floor((x + this.gridOff) / this.cell);
      let cy = Math.floor((y + this.gridOff) / this.cell);
      cx = cx < 0 ? 0 : cx >= w ? w - 1 : cx;
      cy = cy < 0 ? 0 : cy >= w ? w - 1 : cy;
      for (let oy = -span; oy <= span; oy++) {
        const yy = cy + oy;
        if (yy < 0 || yy >= w) continue;
        for (let ox = -span; ox <= span; ox++) {
          const xx = cx + ox;
          if (xx < 0 || xx >= w) continue;
          let j = this.head[yy * w + xx];
          let checks = 0;
          while (j !== -1 && checks < 10) {
            if (j !== i) {
              const ddx = x - this.ex[j];
              const ddy = y - this.ey[j];
              const rr = kd.radius + KINDS[this.ekind[j]].radius;
              const d2 = ddx * ddx + ddy * ddy;
              if (d2 < rr * rr && d2 > 0.0001) {
                const d = Math.sqrt(d2);
                const push = (rr - d) / rr;
                sx += (ddx / d) * push;
                sy += (ddy / d) * push;
              }
              checks++;
            }
            j = this.next[j];
          }
        }
      }
      // small enemies may sit two cells from the boss centre: test it directly
      const b = this.bossIdx;
      if (!isBoss && b >= 0) {
        const ddx = x - this.ex[b];
        const ddy = y - this.ey[b];
        const rr = kd.radius + KINDS[3].radius;
        const d2 = ddx * ddx + ddy * ddy;
        if (d2 < rr * rr && d2 > 0.0001) {
          const d = Math.sqrt(d2);
          sx += (ddx / d) * ((rr - d) / rr) * 2;
          sy += (ddy / d) * ((rr - d) / rr) * 2;
        }
      }

      const want = kd.speed;
      let vx = this.evx[i];
      let vy = this.evy[i];
      vx += (dx * want - vx) * k;
      vy += (dy * want - vy) * k;
      vx += slideX + sx * 90 * dt * 6;
      vy += slideY + sy * 90 * dt * 6;
      this.evx[i] = vx;
      this.evy[i] = vy;
      const nx = x + vx * dt;
      const ny = y + vy * dt;
      this.ex[i] = nx;
      this.ey[i] = ny;
      if (this.eflash[i] > 0) this.eflash[i] -= dt;

      // overboard: centre passed the rim
      if (nx * nx + ny * ny > this.R * this.R) {
        this.killEnemy(i, true);
        continue;
      }

      // contact with player
      const pr = kd.radius + this.pRadius;
      const qx = nx - px;
      const qy = ny - py;
      if (qx * qx + qy * qy < pr * pr) {
        contactDmg = Math.max(contactDmg, kd.dmg);
        // bodies push the player a little — heavy ones shove hard
        const m = kd.mass * this.enemyMassMul;
        const shove = Math.min(60, 6 * Math.sqrt(m)) * dt * 10;
        this.pvx += -dx * shove;
        this.pvy += -dy * shove;
      }
    }

    if (contactDmg > 0 && this.iframes <= 0 && !this.stressCount && !this.invincible) {
      this.hp -= contactDmg;
      this.iframes = 0.6;
      this.playerHit = true;
      if (this.hp <= 0) {
        this.hp = 0;
        this.die('overwhelmed');
      }
    }
  }

  private updateWeapon(dt: number) {
    this.fireCd -= dt;
    if (this.fireCd > 0) return;
    this.fireCd = this.fireInterval;
    // pick the N nearest enemies within range
    const range2 = 460 * 460;
    const n = this.shots;
    const bestI: number[] = [];
    const bestD: number[] = [];
    for (let i = 0; i < MAX_ENEMIES; i++) {
      if (!this.ealive[i]) continue;
      const dx = this.ex[i] - this.px;
      const dy = this.ey[i] - this.py;
      const d2 = dx * dx + dy * dy;
      if (d2 > range2) continue;
      if (bestI.length < n || d2 < bestD[bestD.length - 1]) {
        let p = bestD.length;
        while (p > 0 && bestD[p - 1] > d2) p--;
        bestD.splice(p, 0, d2);
        bestI.splice(p, 0, i);
        if (bestI.length > n) {
          bestI.pop();
          bestD.pop();
        }
      }
    }
    for (const i of bestI) {
      const dx = this.ex[i] - this.px;
      const dy = this.ey[i] - this.py;
      const d = Math.hypot(dx, dy) || 1;
      this.fireBolt(dx / d, dy / d);
    }
  }

  private fireBolt(dx: number, dy: number) {
    for (let b = 0; b < MAX_BOLTS; b++) {
      if (this.balive[b]) continue;
      this.balive[b] = 1;
      this.bx[b] = this.px;
      this.by[b] = this.py;
      this.bvx[b] = dx * this.boltSpeed;
      this.bvy[b] = dy * this.boltSpeed;
      this.blife[b] = 0.95;
      return;
    }
  }

  private updateBolts(dt: number) {
    const w = this.gridW;
    for (let b = 0; b < MAX_BOLTS; b++) {
      if (!this.balive[b]) continue;
      this.blife[b] -= dt;
      if (this.blife[b] <= 0) {
        this.balive[b] = 0;
        continue;
      }
      const x = (this.bx[b] += this.bvx[b] * dt);
      const y = (this.by[b] += this.bvy[b] * dt);
      let cx = Math.floor((x + this.gridOff) / this.cell);
      let cy = Math.floor((y + this.gridOff) / this.cell);
      cx = cx < 0 ? 0 : cx >= w ? w - 1 : cx;
      cy = cy < 0 ? 0 : cy >= w ? w - 1 : cy;
      let hit = -1;
      const bi = this.bossIdx;
      if (bi >= 0) {
        const r = KINDS[3].radius + 4;
        const dx = this.ex[bi] - x;
        const dy = this.ey[bi] - y;
        if (dx * dx + dy * dy < r * r) hit = bi;
      }
      if (hit < 0) outer: for (let oy = -1; oy <= 1; oy++) {
        const yy = cy + oy;
        if (yy < 0 || yy >= w) continue;
        for (let ox = -1; ox <= 1; ox++) {
          const xx = cx + ox;
          if (xx < 0 || xx >= w) continue;
          let j = this.head[yy * w + xx];
          while (j !== -1) {
            if (this.ealive[j]) {
              const r = KINDS[this.ekind[j]].radius + 4;
              const dx = this.ex[j] - x;
              const dy = this.ey[j] - y;
              if (dx * dx + dy * dy < r * r) {
                hit = j;
                break outer;
              }
            }
            j = this.next[j];
          }
        }
      }
      if (hit >= 0) {
        this.balive[b] = 0;
        const m = KINDS[this.ekind[hit]].mass * this.enemyMassMul;
        const sp = this.boltSpeed;
        this.evx[hit] += (this.bvx[b] / sp) * (this.knock / Math.sqrt(m));
        this.evy[hit] += (this.bvy[b] / sp) * (this.knock / Math.sqrt(m));
        this.ehp[hit] -= this.boltDmg;
        this.eflash[hit] = 0.07;
        if (this.ehp[hit] <= 0) this.killEnemy(hit, false);
      }
    }
  }

  private updateGems(dt: number) {
    const k = 1 - Math.exp(-3 * this.frictionMul * dt);
    const slideX = this.tiltX * this.gravity * 0.6 * dt;
    const slideY = this.tiltY * this.gravity * 0.6 * dt;
    const pr2 = this.pickup * this.pickup;
    const R2 = this.R * this.R;
    for (let g = 0; g < MAX_GEMS; g++) {
      if (!this.galive[g]) continue;
      const dx = this.px - this.gx[g];
      const dy = this.py - this.gy[g];
      const d2 = dx * dx + dy * dy;
      if (d2 < 14 * 14) {
        this.galive[g] = 0;
        this.stats.xpFromKills += this.gval[g];
        this.addXp(this.gval[g]);
        continue;
      }
      if (d2 < pr2) {
        const d = Math.sqrt(d2);
        this.gvx[g] = (dx / d) * 420;
        this.gvy[g] = (dy / d) * 420;
      } else {
        this.gvx[g] += -this.gvx[g] * k + slideX;
        this.gvy[g] += -this.gvy[g] * k + slideY;
      }
      this.gx[g] += this.gvx[g] * dt;
      this.gy[g] += this.gvy[g] * dt;
      if (this.gx[g] ** 2 + this.gy[g] ** 2 > R2) this.galive[g] = 0; // gems fall too
    }
  }

  private updateBurst() {
    const t = this.time;
    const w = this.burstWindow;
    while (this.burstHead < w.length && w[this.burstHead] < t - 1) this.burstHead++;
    if (this.burstHead > 512) {
      w.splice(0, this.burstHead);
      this.burstHead = 0;
    }
    const n = w.length - this.burstHead;
    if (n > this.stats.maxBurst) this.stats.maxBurst = n;
  }

  /** Renderer helper: take and clear this frame's discrete events. */
  drainEvents() {
    const out = {
      falls: this.falls,
      enemyFalls: this.enemyFalls,
      shock: this.shockFired,
      hit: this.playerHit,
      dashed: this.dashed,
    };
    this.falls = [];
    this.enemyFalls = 0;
    this.shockFired = false;
    this.playerHit = false;
    this.dashed = false;
    return out;
  }

  cardList(): CardDef[] {
    const out: CardDef[] = [];
    for (const [id, n] of Object.entries(this.cardCounts)) {
      for (let i = 0; i < n; i++) out.push(CARD_BY_ID[id]);
    }
    return out;
  }
}
