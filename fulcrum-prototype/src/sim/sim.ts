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
const MAX_ORBS = 320;

/** Stress mode spawns every regular kind, so orbs and lunges are exercised too. */
const STRESS_MIX = [0, 1, 2, 4, 5, 6];
export const RUN_LENGTH = 600; // seconds — survive to win
export const BOSS_TIME = 420;

export type Role = 'chase' | 'spit' | 'charge';

export interface KindDef {
  mass: number;
  radius: number;
  speed: number;
  hp: number;
  xp: number;
  dmg: number;
  /** how strongly the tilt moves it (1 = fully, clingers barely slide) */
  slide: number;
  role: Role;
}

// 0 light, 1 medium, 2 heavy, 3 boss, 4 spitter, 5 charger, 6 clinger
export const KINDS: KindDef[] = [
  { mass: 1, radius: 6, speed: 64, hp: 3, xp: 1, dmg: 12, slide: 1, role: 'chase' },
  { mass: 3, radius: 9, speed: 52, hp: 9, xp: 3, dmg: 20, slide: 1, role: 'chase' },
  { mass: 10, radius: 15, speed: 36, hp: 40, xp: 8, dmg: 36, slide: 1, role: 'chase' },
  { mass: 140, radius: 42, speed: 30, hp: 1400, xp: 120, dmg: 30, slide: 1, role: 'chase' },
  // spitter: keeps its distance and lobs orbs — punishes standing still
  { mass: 2, radius: 8, speed: 58, hp: 8, xp: 4, dmg: 14, slide: 1, role: 'spit' },
  // charger: winds up, then lunges — a dodged lunge can carry it over the rim
  { mass: 4, radius: 9, speed: 48, hp: 14, xp: 5, dmg: 24, slide: 1, role: 'charge' },
  // clinger: grips the plate (barely slides) and drags the tilt toward itself
  { mass: 18, radius: 13, speed: 30, hp: 70, xp: 14, dmg: 30, slide: 0.12, role: 'chase' },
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

export interface Well { x: number; y: number; t: number; dur: number; r: number }
export interface Weight { x: number; y: number; t: number; dur: number; mass: number }
export interface Mine { x: number; y: number; t: number }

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
  enemySpeedMul = 1;
  xpMul = 1;
  /** Additive XP bonuses (greed, curses) — summed, not multiplied, so they can't snowball. */
  private xpBonus = 0;
  contactMul = 1;
  spawnMul = 1;
  /** Shrink curse eases the rim inward instead of snapping. */
  private targetR = 0;
  overboardXpMul = 0.7;

  // ---- plate ----
  tiltX = 0;
  tiltY = 0;
  comX = 0; // horde centre of mass (for weapons that aim at the crowd)
  comY = 0;

  // ---- player ----
  px = 0;
  py = 0;
  pvx = 0;
  pvy = 0;
  pSpeed = 175;
  pRadius = 10;
  pMass = 4;
  pSlide = 1; // multiplier on how much the player slides
  pFriction = 1;
  hp = 100;
  maxHp = 100;
  regen = 0;
  armor = 1; // damage taken multiplier
  thorns = 0;
  iframes = 0;
  dashCd = 0;
  dashCdMax = 1.6;
  dashTime = 0;
  dashDirX = 1;
  dashDirY = 0;
  dashId = 0;
  facingX = 1;
  facingY = 0;
  stillTime = 0;
  anchored = false;
  hasAnchor = false;
  ledgeTime = 0; // >0 while teetering past the rim
  readonly ledgeGrace = 0.55;

  // ---- base weapon (auto bolts) ----
  fireCd = 0;
  fireInterval = 0.55;
  shots = 1;
  boltDmg = 3;
  boltSpeed = 540;
  knock = 140;
  pierce = 0;

  // ---- extra weapons (levels from cards) ----
  shockLevel = 0;
  shockCd = 4;
  orbitLevel = 0;
  orbitAngle = 0;
  wellLevel = 0;
  wellCd = 3;
  wells: Well[] = [];
  weightLevel = 0;
  weightCd = 2;
  weights: Weight[] = [];
  sparkLevel = 0;
  sparkCd = 1;
  mineLevel = 0;
  mines: Mine[] = [];
  ramLevel = 0;
  lanceLevel = 0;
  lanceCd = 1.5;
  chainRule = false;
  momentumRule = false;
  momentum = 0; // seconds of boosted attack speed left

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
  ecd = new Float32Array(MAX_ENEMIES); // ability cooldown (spit / charge)
  estate = new Uint8Array(MAX_ENEMIES); // charger: 0 walk, 1 wind-up, 2 lunge
  etimer = new Float32Array(MAX_ENEMIES);
  edx = new Float32Array(MAX_ENEMIES); // locked lunge direction
  edy = new Float32Array(MAX_ENEMIES);
  private eOrbitHit = new Float32Array(MAX_ENEMIES);
  private eRamId = new Uint32Array(MAX_ENEMIES);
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
  private bpierce = new Uint8Array(MAX_BOLTS);
  private blast = new Int32Array(MAX_BOLTS);

  // ---- enemy orbs ----
  ox = new Float32Array(MAX_ORBS);
  oy = new Float32Array(MAX_ORBS);
  ovx = new Float32Array(MAX_ORBS);
  ovy = new Float32Array(MAX_ORBS);
  olife = new Float32Array(MAX_ORBS);
  oalive = new Uint8Array(MAX_ORBS);
  private odmg = new Float32Array(MAX_ORBS);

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
  private nearBuf: number[] = [];
  private chainBudget = 0;

  // ---- per-step events for the renderer (cleared by drainEvents) ----
  falls: FallEvent[] = [];
  enemyFalls = 0;
  shockFired = false;
  playerHit = false;
  dashed = false;
  sparkSegs: number[] = []; // x1,y1,x2,y2,...
  lanceSegs: number[] = [];
  blasts: number[] = []; // x,y,r,...
  thornBurst = false;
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

  /** time-based difficulty: the horde keeps getting tougher no matter what you hold */
  get hpScale(): number {
    const t = this.time;
    return 1 + t / 300 + (t / 500) ** 2;
  }
  get dmgScale(): number {
    return 1 + this.time / 500;
  }

  // ------------------------------------------------------------------ cards
  rollChoices(): CardDef[] {
    const pool = CARDS.filter((c) => (this.cardCounts[c.id] ?? 0) < c.max);
    const out: CardDef[] = [];
    while (out.length < 3 && pool.length) {
      // new weapons are the most exciting pick; cursed cards are rare
      const weights = pool.map((c) => {
        const owned = this.cardCounts[c.id] ?? 0;
        if (c.kind === 'weapon') return owned ? 3 : 2.5;
        return c.kind === 'gear' ? 2 : c.kind === 'rule' ? 1.6 : 0.8;
      });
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
      // weapons
      case 'orbit': this.orbitLevel++; break;
      case 'well': this.wellLevel++; break;
      case 'weight': this.weightLevel++; break;
      case 'spark': this.sparkLevel++; break;
      case 'mine': this.mineLevel++; break;
      case 'ram': this.ramLevel++; break;
      case 'lance': this.lanceLevel++; break;
      case 'shock': this.shockLevel++; break;
      // gear
      case 'multi': this.shots += 1; break;
      case 'rapid': this.fireInterval /= 1.3; break;
      case 'dmg': this.boltDmg *= 1.6; break;
      case 'pierce': this.pierce += 1; break;
      case 'heavy': this.knock *= 1.8; break;
      case 'grip': this.pSlide *= 0.65; break;
      case 'anchor': this.hasAnchor = true; break;
      case 'swift': this.pSpeed *= 1.12; break;
      case 'dash': this.dashCdMax *= 0.7; break;
      case 'armor': this.armor *= 0.85; break;
      case 'regen': this.regen += 0.8; break;
      case 'thorns': this.thorns += 1; break;
      case 'vital': this.maxHp += 30; this.hp = this.maxHp; break;
      case 'magnet': this.pickup *= 1.6; break;
      case 'greed': this.addXpBonus(0.2); break;
      // rules
      case 'ice': this.frictionMul *= 0.42; break;
      case 'steep': this.maxTilt *= 1.4; break;
      case 'loose': this.tiltResponse *= 2; break;
      case 'trigger': this.ballast *= 0.5; this.tiltGain *= 1.2; break;
      case 'bounty': this.overboardXpMul *= 2; break;
      case 'chain': this.chainRule = true; break;
      case 'momentum': this.momentumRule = true; break;
      // cursed
      case 'fat': this.enemyMassMul *= 1.6; this.contactMul *= 1.3; this.addXpBonus(0.25); break;
      case 'shrink': this.targetR = this.R * 0.88; this.spawnMul *= 1.25; this.addXpBonus(0.25); break;
      case 'frenzy': this.enemySpeedMul *= 1.2; this.addXpBonus(0.35); break;
      case 'nobrakes': this.pFriction *= 0.5; this.pSlide *= 1.3; this.dashCdMax *= 0.6; this.addXpBonus(0.25); break;
      // fallback
      case 'mend': this.hp = Math.min(this.maxHp, this.hp + this.maxHp * 0.05); break;
    }
  }

  private addXpBonus(v: number) {
    this.xpBonus += v;
    this.xpMul = 1 + this.xpBonus;
  }

  /** Test helper: take every card to its maximum (used by the "maxed idle" check). */
  maxOutCards() {
    for (const c of CARDS) while ((this.cardCounts[c.id] ?? 0) < c.max) this.applyCard(c.id);
  }

  // ------------------------------------------------------------------ step
  /** Advances one fixed step. Does nothing while a level-up choice is pending or the run is over. */
  step(input: Input) {
    if (this.over || this.pendingChoices) return;
    const dt = FIXED_DT;
    this.time += dt;
    this.chainBudget = 160;

    if (this.targetR > 0) {
      // ease toward the shrunken radius over ~2.5 s; the grid only needs to shrink once at the end
      this.R = Math.max(this.targetR, this.R - this.R * 0.048 * dt);
      if (this.R <= this.targetR) { this.R = this.targetR; this.targetR = 0; this.resizeGrid(); }
    }
    this.updateTilt(dt);
    this.spawn(dt);
    this.updatePlayer(input, dt);
    this.buildGrid();
    this.updateEnemies(dt);
    this.updateOrbs(dt);
    if (this.over) return; // died this step: no weapons/XP on the death frame
    this.updateWeapon(dt);
    this.updateBolts(dt);
    this.updateExtraWeapons(dt);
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
    let hm = 0;
    const mm = this.enemyMassMul;
    for (let i = 0; i < MAX_ENEMIES; i++) {
      if (!this.ealive[i]) continue;
      const w = KINDS[this.ekind[i]].mass * mm;
      mx += w * this.ex[i];
      my += w * this.ey[i];
      hm += w;
    }
    this.comX = hm > 0 ? mx / hm : 0;
    this.comY = hm > 0 ? my / hm : 0;
    let m = this.ballast + hm;
    for (const wt of this.weights) {
      mx += wt.mass * wt.x;
      my += wt.mass * wt.y;
      m += wt.mass;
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

  private pickKind(t: number): number {
    // cumulative mix that shifts over the run
    const pHeavy = Math.min(0.15, Math.max(0, (t - 140) / 320));
    const pMed = Math.min(0.3, Math.max(0, (t - 40) / 220));
    const pCharge = Math.min(0.12, Math.max(0, (t - 110) / 300));
    const pSpit = Math.min(0.14, Math.max(0, (t - 100) / 300));
    const pCling = Math.min(0.07, Math.max(0, (t - 200) / 400));
    let r = this.rng.next();
    if ((r -= pHeavy) < 0) return 2;
    if ((r -= pMed) < 0) return 1;
    if ((r -= pCharge) < 0) return 5;
    if ((r -= pSpit) < 0) return 4;
    if ((r -= pCling) < 0) return 6;
    return 0;
  }

  private spawn(dt: number) {
    if (this.stressCount) {
      while (this.enemyCount < this.stressCount) this.spawnEnemy(STRESS_MIX[this.rng.int(STRESS_MIX.length)]);
      return;
    }
    const t = this.time;
    const rate = Math.min(30, 1.4 + t * 0.045 + (t / 60) ** 2 * 0.5) * this.spawnMul;
    this.spawnAcc += rate * dt;
    while (this.spawnAcc >= 1) {
      this.spawnAcc -= 1;
      if (this.enemyCount >= this.aliveCap) continue;
      const kind = this.pickKind(t);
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
    this.ehp[i] = KINDS[kind].hp * this.hpScale;
    this.ekind[i] = kind;
    this.ealive[i] = 1;
    this.eflash[i] = 0;
    this.ecd[i] = 1 + this.rng.next() * 2;
    this.estate[i] = 0;
    this.etimer[i] = 0;
    this.eOrbitHit[i] = 0;
    this.eRamId[i] = 0;
    this.enemyCount++;
    if (kind === 3) this.bossIdx = i;
    return i;
  }

  private killEnemy(i: number, overboard: boolean) {
    if (!this.ealive[i]) return;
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
      if (this.momentumRule) this.momentum = Math.min(4, this.momentum + 0.3);
      if (this.chainRule && this.chainBudget > 0) this.chainPull(this.ex[i], this.ey[i]);
    } else {
      this.stats.kills++;
      this.dropGem(this.ex[i], this.ey[i], KINDS[k].xp * this.xpMul);
    }
  }

  /** CHAIN REACTION: a falling enemy drags its neighbours toward the rim. */
  private chainPull(x: number, y: number) {
    const near = this.queryNear(x, y, 110);
    for (const j of near) {
      if (this.chainBudget-- <= 0) break;
      const d = Math.hypot(this.ex[j], this.ey[j]) || 1;
      const m = KINDS[this.ekind[j]].mass * this.enemyMassMul;
      const f = 520 / Math.sqrt(m);
      this.evx[j] += (this.ex[j] / d) * f;
      this.evy[j] += (this.ey[j] / d) * f;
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
    if (this.stressCount || this.over) return;
    this.xp += v;
    while (this.xp >= this.xpNeed) {
      this.xp -= this.xpNeed;
      this.level++;
      this.xpNeed = Math.floor(8 + this.level * 5 + this.level ** 2);
      if (this.pendingChoices) this.levelQueue++;
      else this.pendingChoices = this.rollChoices();
    }
  }

  private damagePlayer(amount: number) {
    if (this.iframes > 0 || this.stressCount || this.invincible) return;
    this.hp -= amount * this.armor * this.dmgScale;
    this.iframes = 0.6;
    this.playerHit = true;
    if (this.thorns > 0) this.thornsBurst();
    if (this.hp <= 0) {
      this.hp = 0;
      this.die('overwhelmed');
    }
  }

  private thornsBurst() {
    this.thornBurst = true;
    const rad = 60 + 15 * this.thorns;
    for (const j of this.queryNear(this.px, this.py, rad)) {
      this.hitEnemy(j, 8 * this.thorns, this.ex[j] - this.px, this.ey[j] - this.py, 320);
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
    if (this.regen > 0 && this.hp > 0) this.hp = Math.min(this.maxHp, this.hp + this.regen * dt);

    this.dashCd = Math.max(0, this.dashCd - dt);
    this.iframes = Math.max(0, this.iframes - dt);
    if (input.dash && this.dashCd <= 0) {
      this.dashCd = this.dashCdMax;
      this.dashTime = 0.16;
      this.dashId++;
      this.dashDirX = moving ? ix / Math.max(il, 1e-6) : this.facingX;
      this.dashDirY = moving ? iy / Math.max(il, 1e-6) : this.facingY;
      this.iframes = Math.max(this.iframes, 0.22);
      this.dashed = true;
      this.ledgeTime = 0; // a dash always rescues you from the ledge
      if (this.mineLevel > 0 && this.mines.length < 12) this.mines.push({ x: this.px, y: this.py, t: 0 });
    }

    const fr = this.baseFriction * 1.4 * this.frictionMul * this.pFriction;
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

  /** Alive enemies whose centre is within r of (x,y) (plus their radius). Reuses one buffer. */
  private queryNear(x: number, y: number, r: number): number[] {
    const out = this.nearBuf;
    out.length = 0;
    const w = this.gridW;
    const span = Math.ceil((r + 42) / this.cell);
    const cx = Math.floor((x + this.gridOff) / this.cell);
    const cy = Math.floor((y + this.gridOff) / this.cell);
    for (let yy = Math.max(0, cy - span); yy <= Math.min(w - 1, cy + span); yy++) {
      for (let xx = Math.max(0, cx - span); xx <= Math.min(w - 1, cx + span); xx++) {
        let j = this.head[yy * w + xx];
        while (j !== -1) {
          if (this.ealive[j]) {
            const rr = r + KINDS[this.ekind[j]].radius;
            const dx = this.ex[j] - x;
            const dy = this.ey[j] - y;
            if (dx * dx + dy * dy < rr * rr) out.push(j);
          }
          j = this.next[j];
        }
      }
    }
    return out;
  }

  /** Damage + knockback along (dx,dy). Returns true if it died. */
  private hitEnemy(j: number, dmg: number, dx: number, dy: number, force: number): boolean {
    if (!this.ealive[j]) return false;
    const d = Math.hypot(dx, dy) || 1;
    const m = KINDS[this.ekind[j]].mass * this.enemyMassMul;
    const f = force / Math.sqrt(m);
    this.evx[j] += (dx / d) * f;
    this.evy[j] += (dy / d) * f;
    this.ehp[j] -= dmg;
    this.eflash[j] = 0.07;
    if (this.ehp[j] <= 0) {
      this.killEnemy(j, false);
      return true;
    }
    return false;
  }

  private updateEnemies(dt: number) {
    const fr = this.baseFriction * this.frictionMul;
    const k = 1 - Math.exp(-fr * dt);
    const slideX = this.tiltX * this.gravity * dt;
    const slideY = this.tiltY * this.gravity * dt;
    const w = this.gridW;
    const px = this.px;
    const py = this.py;
    const spMul = this.enemySpeedMul;
    let contactDmg = 0;

    // shockwave
    if (this.shockLevel > 0) {
      this.shockCd -= dt;
      if (this.shockCd <= 0) {
        this.shockCd = 3;
        this.shockFired = true;
        const rad = 120 + 30 * this.shockLevel;
        const force = 360 + 160 * this.shockLevel;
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
      const kind = this.ekind[i];
      const kd = KINDS[kind];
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
      const isBoss = kind === 3;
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

      // ---- steering by role ----
      let wantX = dx;
      let wantY = dy;
      let want = kd.speed * spMul;
      let vx = this.evx[i];
      let vy = this.evy[i];
      let lunging = false;
      if (kd.role === 'spit') {
        // hold a ring 190-260px around the player, strafing; shoot on cooldown
        if (dist < 190) {
          wantX = -dx;
          wantY = -dy;
        } else if (dist < 260) {
          const s = i & 1 ? 1 : -1;
          wantX = -dy * s;
          wantY = dx * s;
          want *= 0.7;
        }
        // stillness tax: a player who stops moving gets shot at twice as often
        this.ecd[i] -= dt * (this.stillTime > 1 ? 2 : 1);
        if (this.ecd[i] <= 0 && dist < 440) {
          this.ecd[i] = Math.max(1.3, 2.6 - this.time / 400) + this.rng.next() * 0.6;
          this.fireOrb(x, y, dx, dy, kd.dmg);
        }
      } else if (kd.role === 'charge') {
        const st = this.estate[i];
        if (st === 0) {
          this.ecd[i] -= dt;
          if (this.ecd[i] <= 0 && dist < 250) {
            this.estate[i] = 1;
            this.etimer[i] = 0.55;
            this.edx[i] = dx;
            this.edy[i] = dy;
          }
        } else if (st === 1) {
          want = 0; // brace
          this.etimer[i] -= dt;
          if (this.etimer[i] <= 0) {
            this.estate[i] = 2;
            this.etimer[i] = 0.65;
          }
        } else {
          lunging = true;
          this.etimer[i] -= dt;
          vx = this.edx[i] * 440 * spMul;
          vy = this.edy[i] * 440 * spMul;
          if (this.etimer[i] <= 0) {
            this.estate[i] = 0;
            this.ecd[i] = 2.4 + this.rng.next();
          }
        }
      }

      if (!lunging) {
        vx += (wantX * want - vx) * k;
        vy += (wantY * want - vy) * k;
      }
      vx += slideX * kd.slide + sx * 90 * dt * 6;
      vy += slideY * kd.slide + sy * 90 * dt * 6;

      // gravity wells pull the crowd toward the rim
      for (const wl of this.wells) {
        const qx = wl.x - x;
        const qy = wl.y - y;
        const q2 = qx * qx + qy * qy;
        if (q2 < wl.r * wl.r && q2 > 1) {
          const q = Math.sqrt(q2);
          const pull = (1400 * (1 - q / wl.r) * dt) / Math.sqrt(kd.mass * this.enemyMassMul);
          vx += (qx / q) * pull;
          vy += (qy / q) * pull;
        }
      }

      this.evx[i] = vx;
      this.evy[i] = vy;
      const nx = x + vx * dt;
      const ny = y + vy * dt;
      this.ex[i] = nx;
      this.ey[i] = ny;
      if (this.eflash[i] > 0) this.eflash[i] -= dt;
      if (this.eOrbitHit[i] > 0) this.eOrbitHit[i] -= dt;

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
        contactDmg = Math.max(contactDmg, kd.dmg * this.contactMul * (lunging ? 1.3 : 1));
        // bodies push the player a little — heavy ones shove hard
        const m = kd.mass * this.enemyMassMul;
        const shove = Math.min(60, 6 * Math.sqrt(m)) * dt * 10;
        this.pvx += -dx * shove;
        this.pvy += -dy * shove;
      }
    }

    if (contactDmg > 0) this.damagePlayer(contactDmg);
  }

  private fireOrb(x: number, y: number, dx: number, dy: number, dmg: number) {
    for (let o = 0; o < MAX_ORBS; o++) {
      if (this.oalive[o]) continue;
      const sp = 170 + this.time / 8;
      this.oalive[o] = 1;
      this.ox[o] = x;
      this.oy[o] = y;
      this.ovx[o] = dx * sp;
      this.ovy[o] = dy * sp;
      this.olife[o] = 3.2;
      this.odmg[o] = dmg;
      return;
    }
  }

  private updateOrbs(dt: number) {
    const hit2 = (this.pRadius + 5) ** 2;
    for (let o = 0; o < MAX_ORBS; o++) {
      if (!this.oalive[o]) continue;
      this.olife[o] -= dt;
      this.ox[o] += this.ovx[o] * dt;
      this.oy[o] += this.ovy[o] * dt;
      if (this.olife[o] <= 0) {
        this.oalive[o] = 0;
        continue;
      }
      const dx = this.ox[o] - this.px;
      const dy = this.oy[o] - this.py;
      if (dx * dx + dy * dy < hit2) {
        this.oalive[o] = 0;
        if (this.dashTime <= 0) this.damagePlayer(this.odmg[o]);
      }
    }
  }

  private get attackSpeed(): number {
    return this.momentum > 0 ? 1.6 : 1;
  }

  private updateWeapon(dt: number) {
    if (this.momentum > 0) this.momentum = Math.max(0, this.momentum - dt);
    this.fireCd -= dt * this.attackSpeed;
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
      this.bpierce[b] = this.pierce;
      this.blast[b] = -1;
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
      const last = this.blast[b];
      const bi = this.bossIdx;
      if (bi >= 0 && bi !== last) {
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
            if (this.ealive[j] && j !== last) {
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
        if (this.bpierce[b] > 0) {
          this.bpierce[b]--;
          this.blast[b] = hit;
        } else {
          this.balive[b] = 0;
        }
        this.hitEnemy(hit, this.boltDmg, this.bvx[b], this.bvy[b], this.knock);
      }
    }
  }

  // ------------------------------------------------------------------ extra weapons
  private updateExtraWeapons(dt: number) {
    const as = this.attackSpeed;
    const px = this.px;
    const py = this.py;

    // ORBIT BLADES
    if (this.orbitLevel > 0) {
      this.orbitAngle += dt * 3.4;
      const n = 1 + this.orbitLevel;
      const dmg = 1 + this.orbitLevel;
      for (let s = 0; s < n; s++) {
        const a = this.orbitAngle + (s * Math.PI * 2) / n;
        const bx = px + Math.cos(a) * 62;
        const by = py + Math.sin(a) * 62;
        for (const j of this.queryNear(bx, by, 12)) {
          if (this.eOrbitHit[j] > 0) continue;
          this.eOrbitHit[j] = 0.35;
          this.hitEnemy(j, dmg, this.ex[j] - px, this.ey[j] - py, 380);
        }
      }
    }

    // GRAVITY WELL — opens on the low rim (or under the crowd when the plate is level)
    for (const wl of this.wells) wl.t += dt;
    this.wells = this.wells.filter((wl) => wl.t < wl.dur);
    if (this.wellLevel > 0) {
      this.wellCd -= dt * as;
      if (this.wellCd <= 0) {
        this.wellCd = 8 - this.wellLevel;
        let ax = this.tiltX;
        let ay = this.tiltY;
        if (Math.hypot(ax, ay) < 0.05) {
          ax = this.comX;
          ay = this.comY;
        }
        const a = Math.hypot(ax, ay) > 1e-4 ? Math.atan2(ay, ax) : this.rng.next() * Math.PI * 2;
        const r = this.R * 1.1;
        this.wells.push({ x: Math.cos(a) * r, y: Math.sin(a) * r, t: 0, dur: 2.6, r: 190 + 30 * this.wellLevel });
      }
    }

    // DEADWEIGHT — a heavy block that leans the plate toward where you dropped it
    for (const wt of this.weights) wt.t += dt;
    this.weights = this.weights.filter((wt) => wt.t < wt.dur);
    if (this.weightLevel > 0) {
      this.weightCd -= dt;
      if (this.weightCd <= 0) {
        this.weightCd = 9;
        this.weights.push({ x: px, y: py, t: 0, dur: 5, mass: 35 + 25 * this.weightLevel });
      }
    }

    // CHAIN SPARK
    if (this.sparkLevel > 0) {
      this.sparkCd -= dt * as;
      if (this.sparkCd <= 0) {
        this.sparkCd = 2.4;
        const hops = 3 + 2 * this.sparkLevel;
        const dmg = 2 + 2 * this.sparkLevel;
        let fromX = px;
        let fromY = py;
        let range = 300;
        const used = new Set<number>();
        for (let h = 0; h < hops; h++) {
          let best = -1;
          let bestD = range * range;
          for (const j of this.queryNear(fromX, fromY, range)) {
            if (used.has(j)) continue;
            const dx = this.ex[j] - fromX;
            const dy = this.ey[j] - fromY;
            const d2 = dx * dx + dy * dy;
            if (d2 < bestD) {
              bestD = d2;
              best = j;
            }
          }
          if (best < 0) break;
          used.add(best);
          const tx = this.ex[best];
          const ty = this.ey[best];
          if (this.sparkSegs.length < 400) this.sparkSegs.push(fromX, fromY, tx, ty);
          this.hitEnemy(best, dmg, tx - fromX, ty - fromY, 200);
          fromX = tx;
          fromY = ty;
          range = 130;
        }
      }
    }

    // DASH MINES
    if (this.mines.length) {
      const keep: Mine[] = [];
      for (const mn of this.mines) {
        mn.t += dt;
        const armed = mn.t > 0.3;
        const trigger = mn.t > 5 || (armed && this.queryNear(mn.x, mn.y, 24).length > 0);
        if (!trigger) {
          keep.push(mn);
          continue;
        }
        const rad = 90 + 20 * this.mineLevel;
        const dmg = 3 + 2 * this.mineLevel;
        for (const j of this.queryNear(mn.x, mn.y, rad).slice()) {
          this.hitEnemy(j, dmg, this.ex[j] - mn.x, this.ey[j] - mn.y, 640);
        }
        if (this.blasts.length < 90) this.blasts.push(mn.x, mn.y, rad);
      }
      this.mines = keep;
    }

    // BATTERING DASH
    if (this.ramLevel > 0 && this.dashTime > 0) {
      const dmg = 12 + 10 * this.ramLevel;
      for (const j of this.queryNear(px, py, this.pRadius + 8).slice()) {
        if (this.eRamId[j] === this.dashId) continue;
        this.eRamId[j] = this.dashId;
        this.hitEnemy(j, dmg, this.dashDirX, this.dashDirY, 520);
      }
    }

    // PIERCING LANCE — a line through everything toward the nearest enemy
    if (this.lanceLevel > 0) {
      this.lanceCd -= dt * as;
      if (this.lanceCd <= 0) {
        this.lanceCd = 2.8 - 0.4 * this.lanceLevel;
        let best = -1;
        let bestD = 460 * 460;
        for (let i = 0; i < MAX_ENEMIES; i++) {
          if (!this.ealive[i]) continue;
          const dx = this.ex[i] - px;
          const dy = this.ey[i] - py;
          const d2 = dx * dx + dy * dy;
          if (d2 < bestD) {
            bestD = d2;
            best = i;
          }
        }
        if (best >= 0) {
          const d = Math.sqrt(bestD) || 1;
          const ux = (this.ex[best] - px) / d;
          const uy = (this.ey[best] - py) / d;
          const L = 460;
          const dmg = 4 + 4 * this.lanceLevel;
          const hits: number[] = [];
          for (let i = 0; i < MAX_ENEMIES; i++) {
            if (!this.ealive[i]) continue;
            const rx = this.ex[i] - px;
            const ry = this.ey[i] - py;
            const along = rx * ux + ry * uy;
            if (along < 0 || along > L) continue;
            const perp = Math.abs(rx * uy - ry * ux);
            if (perp < 10 + KINDS[this.ekind[i]].radius) hits.push(i);
          }
          for (const j of hits) this.hitEnemy(j, dmg, ux, uy, 520);
          if (this.lanceSegs.length < 40) this.lanceSegs.push(px, py, px + ux * L, py + uy * L);
        }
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
      sparks: this.sparkSegs,
      lances: this.lanceSegs,
      blasts: this.blasts,
      thorns: this.thornBurst,
    };
    this.falls = [];
    this.enemyFalls = 0;
    this.shockFired = false;
    this.playerHit = false;
    this.dashed = false;
    this.sparkSegs = [];
    this.lanceSegs = [];
    this.blasts = [];
    this.thornBurst = false;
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
