// Pure battle logic (no Phaser): summon, merge, toppings, waves, combat.
// The scene renders it and plays effects from the event queue.
import {
  BOSS_HP_MUL, BOSS_SPEED, BOSS_SUGAR, BOSS_WAVES, BOSS_WEIGHT, ENEMY_LIMIT, ENEMY_SPEED, FAMS, Fam, GRADES,
  KILL_SUGAR, PATH_LEN, SLOTS, START_SUGAR, SUMMON_ODDS, WAVES, WAVE_SUGAR, WAVE_TIME, enemyHp, pathPos,
  slotPos, summonCost, waveCount,
} from './data';

export class Rng {
  private s: number;
  constructor(seed: number) {
    this.s = seed >>> 0 || 1;
  }
  next() {
    let t = (this.s += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  int(n: number) {
    return Math.floor(this.next() * n);
  }
}

export interface Unit {
  fam: Fam;
  grade: number;
  cd: number;
  uid: number;
}

export interface Enemy {
  id: number;
  hp: number;
  maxHp: number;
  d: number; // distance along the path
  x: number;
  y: number;
  speed: number;
  slowT: number;
  slowAmt: number;
  boss: boolean;
  alive: boolean;
}

export interface Shot {
  fam: Fam;
  grade: number;
  x: number;
  y: number;
  target: number; // enemy id
  tx: number;
  ty: number;
  dmg: number;
  crit: boolean;
  alive: boolean;
  id: number;
}

export type BattleEvent =
  | { t: 'summon'; slot: number; fam: Fam; grade: number }
  | { t: 'merge'; from: number; to: number; fam: Fam; grade: number; topping: boolean }
  | { t: 'shot'; id: number; slot: number }
  | { t: 'hit'; enemy: number; x: number; y: number; dmg: number; crit: boolean; fam: Fam; grade: number; splash: number }
  | { t: 'kill'; enemy: number; x: number; y: number; boss: boolean; sugar: number; fam: Fam }
  | { t: 'wave'; n: number; boss: boolean }
  | { t: 'topping'; fam: Fam; n: number }
  | { t: 'end'; won: boolean };

export interface BattleOpts {
  seed: number;
  atkMul: number;
  bonusSugar: number;
}

export interface BattleStats {
  summons: number;
  merges: number;
  toppingMerges: number;
  kills: number;
  bosses: number;
  legendaries: number;
  bestGrade: number;
  gradeCounts: number[];
}

export class Battle {
  readonly rng: Rng;
  sugar: number;
  summonN = 0;
  units: (Unit | null)[] = new Array(SLOTS).fill(null);
  enemies: Enemy[] = [];
  shots: Shot[] = [];
  wave = 0;
  waveT = 0;
  time = 0;
  over = false;
  won = false;
  toppings = [0, 0, 0, 0];
  armed: Fam | -1 = -1;
  events: BattleEvent[] = [];
  stats: BattleStats = { summons: 0, merges: 0, toppingMerges: 0, kills: 0, bosses: 0, legendaries: 0, bestGrade: 0, gradeCounts: [0, 0, 0, 0, 0] };
  peakPressure = 0;
  private spawnLeft = 0;
  private spawnT = 0;
  private nextId = 1;
  private atkMul: number;

  constructor(o: BattleOpts) {
    this.rng = new Rng(o.seed);
    this.atkMul = o.atkMul;
    this.sugar = START_SUGAR + o.bonusSugar;
    this.toppings = [1, 0, 0, 1]; // a starter pair so the twist shows up in the first minute
    this.startWave(1);
  }

  get cost() {
    return summonCost(this.summonN);
  }

  /** Enemy pressure counted toward the loss limit (bosses weigh more). */
  get pressure() {
    let p = 0;
    for (const e of this.enemies) if (e.alive) p += e.boss ? BOSS_WEIGHT : 1;
    return p;
  }

  get bossAlive() {
    return this.enemies.some((e) => e.alive && e.boss);
  }

  get freeSlots() {
    let n = 0;
    for (const u of this.units) if (!u) n++;
    return n;
  }

  /** Damage per second of the whole board: the "전투력" growth number. */
  get power() {
    let p = 0;
    for (const u of this.units) if (u) p += this.unitDps(u);
    return Math.round(p * 10);
  }

  unitDps(u: Unit) {
    const f = FAMS[u.fam];
    const g = GRADES[u.grade];
    const splashBonus = f.splash ? 1 + f.splash / 100 : 1;
    return ((f.dmg * g.dmgMul * this.atkMul) / (f.cd / g.spdMul)) * (1 + f.crit) * splashBonus;
  }

  rollGrade() {
    let r = this.rng.next();
    for (let g = 0; g < SUMMON_ODDS.length; g++) {
      if (r < SUMMON_ODDS[g]) return g;
      r -= SUMMON_ODDS[g];
    }
    return 0;
  }

  summon(): number {
    if (this.over || this.sugar < this.cost) return -1;
    const free: number[] = [];
    this.units.forEach((u, i) => !u && free.push(i));
    if (!free.length) return -1;
    this.sugar -= this.cost;
    this.summonN++;
    const slot = free[this.rng.int(free.length)];
    const fam = this.rng.int(4) as Fam;
    const grade = this.rollGrade();
    this.place(slot, fam, grade);
    this.stats.summons++;
    this.events.push({ t: 'summon', slot, fam, grade });
    return slot;
  }

  canMerge(a: number, b: number) {
    const ua = this.units[a];
    const ub = this.units[b];
    return !!ua && !!ub && a !== b && ua.fam === ub.fam && ua.grade === ub.grade && ua.grade < GRADES.length - 1;
  }

  /** Merge a onto b: both consumed, b becomes grade+1 of a random family (or the armed topping's). */
  merge(a: number, b: number): boolean {
    if (this.over || !this.canMerge(a, b)) return false;
    const grade = this.units[b]!.grade + 1;
    let fam: Fam;
    const topping = this.armed !== -1 && this.toppings[this.armed] > 0;
    if (topping) {
      fam = this.armed as Fam;
      this.toppings[fam]--;
      if (this.toppings[fam] <= 0) this.armed = -1;
      this.stats.toppingMerges++;
    } else {
      fam = this.rng.int(4) as Fam;
    }
    this.units[a] = null;
    this.place(b, fam, grade);
    this.stats.merges++;
    this.events.push({ t: 'merge', from: a, to: b, fam, grade, topping });
    return true;
  }

  arm(f: Fam) {
    if (this.toppings[f] <= 0) return;
    this.armed = this.armed === f ? -1 : f;
  }

  private place(slot: number, fam: Fam, grade: number) {
    this.units[slot] = { fam, grade, cd: 0.4 + this.rng.next() * 0.4, uid: this.nextId++ };
    this.stats.gradeCounts[grade]++;
    if (grade > this.stats.bestGrade) this.stats.bestGrade = grade;
    if (grade >= 3) this.stats.legendaries++;
  }

  private startWave(n: number) {
    this.wave = n;
    this.waveT = 0;
    const boss = BOSS_WAVES.has(n);
    this.spawnLeft = waveCount(n);
    this.spawnT = 0;
    if (n > 1) this.sugar += WAVE_SUGAR;
    if (boss) this.spawnEnemy(true);
    this.events.push({ t: 'wave', n, boss });
  }

  private spawnEnemy(boss: boolean) {
    const hp = enemyHp(this.wave) * (boss ? BOSS_HP_MUL : 1);
    const p = pathPos(0);
    this.enemies.push({
      id: this.nextId++, hp, maxHp: hp, d: 0, x: p.x, y: p.y, speed: boss ? BOSS_SPEED : ENEMY_SPEED,
      slowT: 0, slowAmt: 0, boss, alive: true,
    });
  }

  step(dt: number) {
    if (this.over) return;
    this.time += dt;
    this.waveT += dt;

    // spawning: spread the wave over the first 12 s
    if (this.spawnLeft > 0) {
      this.spawnT -= dt;
      if (this.spawnT <= 0) {
        this.spawnEnemy(false);
        this.spawnLeft--;
        this.spawnT = 12 / waveCount(this.wave);
      }
    }

    // enemies walk the loop
    for (const e of this.enemies) {
      if (!e.alive) continue;
      let sp = e.speed;
      if (e.slowT > 0) {
        e.slowT -= dt;
        sp *= 1 - e.slowAmt;
      }
      e.d = (e.d + sp * dt) % (PATH_LEN * 1000);
      const p = pathPos(e.d);
      e.x = p.x;
      e.y = p.y;
    }

    // units fire
    for (let s = 0; s < this.units.length; s++) {
      const u = this.units[s];
      if (!u) continue;
      u.cd -= dt;
      if (u.cd > 0) continue;
      const f = FAMS[u.fam];
      const g = GRADES[u.grade];
      const sp = slotPos(s);
      const target = this.pickTarget(sp.x, sp.y, f.range);
      if (!target) {
        u.cd = 0.1;
        continue;
      }
      u.cd = f.cd / g.spdMul;
      const crit = this.rng.next() < f.crit;
      const dmg = f.dmg * g.dmgMul * this.atkMul * (crit ? 2 : 1);
      const shot: Shot = { fam: u.fam, grade: u.grade, x: sp.x, y: sp.y - 20, target: target.id, tx: target.x, ty: target.y, dmg, crit, alive: true, id: this.nextId++ };
      this.shots.push(shot);
      this.events.push({ t: 'shot', id: shot.id, slot: s });
    }

    // shots home in
    const SHOT_SPEED = 1500;
    for (const sh of this.shots) {
      if (!sh.alive) continue;
      const tgt = this.enemies.find((e) => e.id === sh.target && e.alive);
      if (tgt) {
        sh.tx = tgt.x;
        sh.ty = tgt.y;
      }
      const dx = sh.tx - sh.x;
      const dy = sh.ty - sh.y;
      const dist = Math.hypot(dx, dy);
      const stepLen = SHOT_SPEED * dt;
      if (dist <= stepLen + 4) {
        sh.alive = false;
        this.impact(sh, tgt);
      } else {
        sh.x += (dx / dist) * stepLen;
        sh.y += (dy / dist) * stepLen;
      }
    }
    this.shots = this.shots.filter((s) => s.alive);
    this.enemies = this.enemies.filter((e) => e.alive);

    const pr = this.pressure;
    if (pr > this.peakPressure) this.peakPressure = pr;
    if (pr >= ENEMY_LIMIT) return this.finish(false);

    if (this.waveT >= WAVE_TIME) {
      if (this.wave >= WAVES) {
        // final wave: win once the board is clear, lose if the boss survives 15 s of overtime
        if (!this.enemies.length) return this.finish(true);
        if (this.waveT >= WAVE_TIME + 15) return this.finish(false);
      } else {
        this.startWave(this.wave + 1);
      }
    }
  }

  private pickTarget(x: number, y: number, range: number): Enemy | null {
    // furthest along the path within range: the classic "first" targeting
    let best: Enemy | null = null;
    const r2 = range * range;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const dx = e.x - x;
      const dy = e.y - y;
      if (dx * dx + dy * dy > r2) continue;
      if (!best || e.d > best.d || (e.boss && !best.boss)) best = e;
    }
    return best;
  }

  private impact(sh: Shot, tgt: Enemy | undefined) {
    const f = FAMS[sh.fam];
    if (f.splash > 0) {
      const r2 = f.splash * f.splash;
      for (const e of this.enemies) {
        if (!e.alive) continue;
        const dx = e.x - sh.tx;
        const dy = e.y - sh.ty;
        if (dx * dx + dy * dy > r2) continue;
        this.damage(e, sh.dmg * (e === tgt ? 1 : 0.7), sh, f.splash);
        if (f.slow) {
          e.slowT = 1.5;
          e.slowAmt = e.boss ? f.slow * 0.5 : f.slow;
        }
      }
    } else if (tgt) {
      this.damage(tgt, sh.dmg, sh, 0);
    }
  }

  private damage(e: Enemy, dmg: number, sh: Shot, splash: number) {
    e.hp -= dmg;
    this.events.push({ t: 'hit', enemy: e.id, x: e.x, y: e.y, dmg, crit: sh.crit, fam: sh.fam, grade: sh.grade, splash });
    if (e.hp <= 0 && e.alive) {
      e.alive = false;
      const sugar = e.boss ? BOSS_SUGAR : KILL_SUGAR;
      this.sugar += sugar;
      this.stats.kills++;
      this.events.push({ t: 'kill', enemy: e.id, x: e.x, y: e.y, boss: e.boss, sugar, fam: sh.fam });
      if (e.boss) {
        this.stats.bosses++;
        this.giveTopping(2);
      } else if (this.stats.kills % 25 === 0) {
        this.giveTopping(1);
      }
    }
  }

  private giveTopping(n: number) {
    for (let i = 0; i < n; i++) {
      const f = this.rng.int(4) as Fam;
      this.toppings[f]++;
      this.events.push({ t: 'topping', fam: f, n: this.toppings[f] });
    }
  }

  private finish(won: boolean) {
    this.over = true;
    this.won = won;
    this.events.push({ t: 'end', won });
  }

  drain(): BattleEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }
}
