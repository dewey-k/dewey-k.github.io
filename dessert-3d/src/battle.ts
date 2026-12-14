// Pure battle logic (no Phaser): summon, merge, toppings, waves, combat.
// The scene renders it and plays effects from the event queue.
import {
  BOSS_SPEED, BOSS_SUGAR, BOSS_WAVES, BOSS_WEIGHT, ENEMY_LIMIT, ENEMY_SPEED, FAMS, Fam, GRADES,
  ATK_MAX, ATK_STEP, KILL_SUGAR, ODDS_MAX, ODDS_TABLE, PATH_LEN, SEND_EVERY, SKILL_MAX, atkCost, oddsCost, skillCost, SKILLS, SLOTS, START_SUGAR, WAVES, WAVE_SUGAR, WAVE_TIME, bossHpMul, enemyHp, pathPos, waveSugar, TUNE,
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
  n: number; // attacks fired (choco meteor counter)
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
  stunT: number;
  stunImmune: number;
  incoming: number; // damage already in flight (overkill prevention)
  boss: boolean;
  alive: boolean;
  sent: boolean; // versus: sent by the opponent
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
  skill: boolean;
  freeze: number;
}

export interface Meteor {
  id: number;
  x: number;
  y: number;
  t: number;
  dmg: number;
  grade: number;
}

export type BattleEvent =
  | { t: 'summon'; slot: number; fam: Fam; grade: number }
  | { t: 'merge'; from: number; to: number; fam: Fam; grade: number; topping: boolean }
  | { t: 'shot'; id: number; slot: number }
  | { t: 'hit'; enemy: number; x: number; y: number; dmg: number; crit: boolean; fam: Fam; grade: number; splash: number }
  | { t: 'kill'; enemy: number; x: number; y: number; boss: boolean; sugar: number; fam: Fam }
  | { t: 'wave'; n: number; boss: boolean }
  | { t: 'topping'; fam: Fam; n: number }
  | { t: 'skill'; fam: Fam; slot: number; x: number; y: number; id: number }
  | { t: 'meteor'; id: number; x: number; y: number }
  | { t: 'freeze'; x: number; y: number }
  | { t: 'move'; from: number; to: number; swap: boolean }
  | { t: 'upgrade'; kind: UpgradeKind }
  | { t: 'received'; n: number }
  | { t: 'end'; won: boolean };

export interface BattleOpts {
  seed: number;
  atkMul: number;
  bonusSugar: number;
  versus?: boolean;
}

export type UpgradeKind = 'odds' | 'atk' | 'skill0' | 'skill1' | 'skill2' | 'skill3';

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
  oddsLv = 0;
  atkLv = 0;
  skillLv = [0, 0, 0, 0];
  readonly versus: boolean;
  /** versus: ants earned to send to the opponent, drained by the mode controller */
  outgoing = 0;
  sent = 0;
  received = 0;
  private sendAcc = 0;
  private extraLeft = 0;
  private extraT = 0;
  meteors: Meteor[] = [];

  constructor(o: BattleOpts) {
    this.rng = new Rng(o.seed);
    this.atkMul = o.atkMul;
    this.versus = !!o.versus;
    this.sugar = START_SUGAR + o.bonusSugar;
    this.toppings = [1, 0, 0, 1]; // a starter pair so the twist shows up in the first minute
    this.startWave(1);
  }

  get odds() {
    return ODDS_TABLE[this.oddsLv];
  }

  private get dmgMul() {
    return this.atkMul * (1 + ATK_STEP * this.atkLv);
  }

  upgradeCost(k: UpgradeKind) {
    if (k === 'odds') return this.oddsLv >= ODDS_MAX ? Infinity : oddsCost(this.oddsLv);
    if (k === 'atk') return this.atkLv >= ATK_MAX ? Infinity : atkCost(this.atkLv);
    const f = +k.slice(5);
    return this.skillLv[f] >= SKILL_MAX ? Infinity : skillCost(this.skillLv[f]);
  }

  upgrade(k: UpgradeKind): boolean {
    const c = this.upgradeCost(k);
    if (this.over || !isFinite(c) || this.sugar < c) return false;
    this.sugar -= c;
    if (k === 'odds') this.oddsLv++;
    else if (k === 'atk') this.atkLv++;
    else this.skillLv[+k.slice(5)]++;
    this.events.push({ t: 'upgrade', kind: k });
    return true;
  }

  /** versus: the opponent's kills arrive here as extra ants */
  receive(n: number) {
    if (this.over || n <= 0) return;
    this.extraLeft += n;
    this.received += n;
    this.events.push({ t: 'received', n });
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
    return ((f.dmg * g.dmgMul * this.dmgMul) / (f.cd / g.spdMul)) * (1 + f.crit) * splashBonus;
  }

  rollGrade() {
    let r = this.rng.next();
    for (let g = 0; g < this.odds.length; g++) {
      if (r < this.odds[g]) return g;
      r -= this.odds[g];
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

  /** Move a unit to an empty slot, or swap two units (positioning matters for range). */
  move(a: number, b: number): boolean {
    if (this.over || a === b || !this.units[a] || this.canMerge(a, b)) return false;
    const t = this.units[b];
    this.units[b] = this.units[a];
    this.units[a] = t;
    this.events.push({ t: 'move', from: a, to: b, swap: !!t });
    return true;
  }

  arm(f: Fam) {
    if (this.toppings[f] <= 0) return;
    this.armed = this.armed === f ? -1 : f;
  }

  private place(slot: number, fam: Fam, grade: number) {
    this.units[slot] = { fam, grade, cd: 0.4 + this.rng.next() * 0.4, uid: this.nextId++, n: 0 };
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
    if (n > 1) this.sugar += waveSugar(n);
    if (boss) this.spawnEnemy(true);
    this.events.push({ t: 'wave', n, boss });
  }

  private spawnEnemy(boss: boolean, sent = false) {
    const hp = enemyHp(this.wave) * (boss ? bossHpMul(this.wave) : 1);
    const p = pathPos(0);
    this.enemies.push({
      id: this.nextId++, hp, maxHp: hp, d: 0, x: p.x, y: p.y, speed: boss ? BOSS_SPEED : ENEMY_SPEED,
      slowT: 0, slowAmt: 0, stunT: 0, stunImmune: 0, incoming: 0, boss, alive: true, sent,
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

    // versus: ants sent by the opponent trickle in quickly
    if (this.extraLeft > 0) {
      this.extraT -= dt;
      if (this.extraT <= 0) {
        this.spawnEnemy(false, true);
        this.extraLeft--;
        this.extraT = 0.35;
      }
    }

    // enemies walk the loop
    for (const e of this.enemies) {
      if (!e.alive) continue;
      if (e.stunT > 0) {
        e.stunT -= dt;
        if (e.stunT <= 0) e.stunImmune = 1.6;
        continue;
      }
      if (e.stunImmune > 0) e.stunImmune -= dt;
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
      const dmg = f.dmg * g.dmgMul * this.dmgMul * (crit ? 2 : 1);
      const shot = this.fire(u.fam, u.grade, sp.x, sp.y, target, dmg, crit);
      this.events.push({ t: 'shot', id: shot.id, slot: s });
      u.n++;
      this.skill(s, u, shot, target, sp.x, sp.y, f.range);
    }

    // choco meteors land after a short fall
    for (const m of this.meteors) {
      m.t -= dt;
      if (m.t > 0) continue;
      const R = SKILLS[3].radius;
      this.events.push({ t: 'meteor', id: m.id, x: m.x, y: m.y });
      const fake: Shot = { fam: 3, grade: m.grade, x: m.x, y: m.y, target: -1, tx: m.x, ty: m.y, dmg: m.dmg, crit: true, alive: false, id: m.id, skill: true, freeze: 0 };
      for (const e of this.enemies) {
        if (!e.alive) continue;
        if ((e.x - m.x) ** 2 + (e.y - m.y) ** 2 > R * R) continue;
        this.damage(e, m.dmg, fake, R);
      }
    }
    this.meteors = this.meteors.filter((m) => m.t > 0);

    // shots home in
    const SHOT_SPEED = 1500;
    for (const sh of this.shots) {
      if (!sh.alive) continue;
      let tgt = this.enemies.find((e) => e.id === sh.target && e.alive);
      if (!tgt && sh.target !== -1) {
        // target died mid-flight: retarget the nearest live enemy instead of wasting the shot
        const nt = this.pickTarget(sh.x, sh.y, 260);
        if (nt) {
          sh.target = nt.id;
          nt.incoming += sh.dmg;
          tgt = nt;
        } else sh.target = -1;
      }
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
        if (tgt) tgt.incoming = Math.max(0, tgt.incoming - sh.dmg);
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
    if (pr >= TUNE.limit) return this.finish(false);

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

  private fire(fam: Fam, grade: number, x: number, y: number, target: Enemy, dmg: number, crit: boolean) {
    const shot: Shot = { fam, grade, x, y: y - 20, target: target.id, tx: target.x, ty: target.y, dmg, crit, alive: true, id: this.nextId++, skill: false, freeze: 0 };
    this.shots.push(shot);
    target.incoming += dmg;
    return shot;
  }

  /** Unique family skills, rolled on each attack. */
  private skill(slot: number, u: Unit, shot: Shot, target: Enemy, x: number, y: number, range: number) {
    const lv = this.skillLv[u.fam];
    const push = (tx: number, ty: number) => this.events.push({ t: 'skill', fam: u.fam, slot, x: tx, y: ty, id: shot.id });
    if (u.fam === 0) {
      const k = SKILLS[0];
      if (this.rng.next() < k.chance(lv)) {
        shot.dmg *= k.mul(lv);
        shot.skill = true;
        shot.crit = true;
        push(target.x, target.y);
      }
    } else if (u.fam === 1) {
      const k = SKILLS[1];
      if (this.rng.next() < k.chance(lv)) {
        const inRange = this.enemies.filter((e) => e.alive && (e.x - x) ** 2 + (e.y - y) ** 2 <= range * range);
        const n = k.extra(lv);
        for (let i = 0; i < n && inRange.length; i++) {
          const t = inRange[i % inRange.length];
          const sh = this.fire(1, u.grade, x, y, t, shot.dmg, false);
          sh.skill = true;
        }
        push(target.x, target.y);
      }
    } else if (u.fam === 2) {
      const k = SKILLS[2];
      if (this.rng.next() < k.chance(lv)) {
        shot.freeze = k.freeze(lv);
        shot.skill = true;
        push(target.x, target.y);
      }
    } else {
      const k = SKILLS[3];
      if (u.n % k.every(lv) === 0) {
        const id = this.nextId++;
        this.meteors.push({ id, x: target.x, y: target.y, t: 0.55, dmg: shot.dmg * k.mul(lv), grade: u.grade });
        this.events.push({ t: 'skill', fam: 3, slot, x: target.x, y: target.y, id });
      }
    }
  }

  private pickTarget(x: number, y: number, range: number): Enemy | null {
    // furthest along the path within range: the classic "first" targeting
    // skip enemies that in-flight shots will already kill, unless nothing else is in range
    let best: Enemy | null = null;
    let fallback: Enemy | null = null;
    const r2 = range * range;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const dx = e.x - x;
      const dy = e.y - y;
      if (dx * dx + dy * dy > r2) continue;
      if (!fallback || e.d > fallback.d) fallback = e;
      if (e.incoming >= e.hp) continue;
      if (!best || (e.boss && !best.boss) || (e.boss === best.boss && e.d > best.d)) best = e;
    }
    return best ?? fallback;
  }

  private impact(sh: Shot, tgt: Enemy | undefined) {
    const f = FAMS[sh.fam];
    if (sh.freeze > 0) {
      const R = SKILLS[2].radius;
      this.events.push({ t: 'freeze', x: sh.tx, y: sh.ty });
      for (const e of this.enemies) {
        if (!e.alive) continue;
        if ((e.x - sh.tx) ** 2 + (e.y - sh.ty) ** 2 > R * R) continue;
        if (e.stunImmune > 0) continue;
        e.stunT = Math.max(e.stunT, e.boss ? sh.freeze * 0.4 : sh.freeze);
      }
    }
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
      if (this.versus && !e.sent) {
        this.sendAcc += e.boss ? 10 : 1;
        while (this.sendAcc >= SEND_EVERY) {
          this.sendAcc -= SEND_EVERY;
          this.outgoing++;
          this.sent++;
        }
      }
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
