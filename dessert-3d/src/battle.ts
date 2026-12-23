// Pure battle logic (no rendering): summon, merge, toppings, cards, party time, waves, combat.
// The scene draws it and plays effects from the event queue, so it also runs headless.
import {
  ATK_MAX, ATK_STEP, ATTACK_COST, ATTACK_KINDS, CARDS, CARD_ODDS, CARD_TIME, type Card, type EnemyKind, ENEMIES, FAMS, FAM_ATTACK, type Fam, GRADES, type Mods, ODDS_MAX,
  ODDS_TABLE, PARTY_NEED, PARTY_SPEED, PARTY_TIME, PATH_LEN, REROLL_COST, SELL_SUGAR, SETS, SET_NEED, SET_WEIGHT,
  SKILL_MAX, SKILLS, SLOTS, START_SUGAR, TUNE, VS, WAVES, WAVE_TIME, atkCost, cardById, enemyHp, giftSugar, isCardWave, isLuckyWave,
  noMods, oddsCost, pathPos, rageOf, skillCost, slotPos, summonCost, waveBoss, waveCount, waveKinds, waveSugar,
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
  dealt: number; // damage dealt, including the fairies merged into this one
}

export interface Enemy {
  id: number;
  kind: EnemyKind;
  hp: number;
  maxHp: number;
  shield: number;
  armor: number; // flat damage reduction per hit
  d: number; // distance along the path
  x: number;
  y: number;
  speed: number;
  slowT: number;
  slowAmt: number;
  stunT: number;
  stunImmune: number;
  dashT: number; // knight charge: faster and immune to control
  cd: number; // ability timer
  phase: number; // queen shield thresholds already used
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
  src: Unit | null;
}

export interface Meteor {
  id: number;
  x: number;
  y: number;
  t: number;
  dmg: number;
  grade: number;
  src: Unit;
}

export type UpgradeKind = 'odds' | 'atk' | 'skill0' | 'skill1' | 'skill2' | 'skill3';

/** Why an attack was launched. */
export type AttackWhy = 'merge' | 'combo' | 'summon' | 'kill' | 'clear' | 'boss' | 'lucky';
export type LuckyPrize = 'attack' | 'sugar' | 'topping' | 'grow';

export type BattleEvent =
  | { t: 'summon'; slot: number; fam: Fam; grade: number; free: boolean }
  | { t: 'merge'; from: number; to: number; fam: Fam; grade: number; topping: boolean; jackpot: boolean }
  | { t: 'sell'; slot: number; sugar: number }
  | { t: 'shot'; id: number; slot: number; tx: number; ty: number }
  | { t: 'hit'; enemy: number; x: number; y: number; dmg: number; crit: boolean; fam: Fam; grade: number; splash: number; shielded: boolean }
  | { t: 'kill'; enemy: number; kind: EnemyKind; x: number; y: number; boss: boolean; sugar: number; fam: Fam }
  | { t: 'wave'; n: number; boss: EnemyKind | null }
  | { t: 'topping'; fam: Fam; n: number }
  | { t: 'skill'; fam: Fam; slot: number; x: number; y: number; id: number }
  | { t: 'meteor'; id: number; x: number; y: number }
  | { t: 'freeze'; x: number; y: number }
  | { t: 'heal'; x: number; y: number; r: number }
  | { t: 'boss'; act: 'call' | 'shield' | 'dash' | 'split'; x: number; y: number }
  | { t: 'burst'; x: number; y: number; r: number }
  | { t: 'move'; from: number; to: number; swap: boolean }
  | { t: 'upgrade'; kind: UpgradeKind }
  | { t: 'set'; fam: Fam; lv: number; up: boolean }
  | { t: 'party'; on: boolean }
  | { t: 'partyReady' }
  | { t: 'offer' }
  | { t: 'card'; id: string; auto: boolean }
  | { t: 'attack'; why: AttackWhy; kind: EnemyKind; n: number; king: boolean; combo: number; slot: number }
  | { t: 'blocked'; n: number; left: number }
  | { t: 'incoming'; n: number; king: boolean }
  | { t: 'received'; n: number }
  | { t: 'rage'; mul: number }
  | { t: 'escape'; x: number; y: number }
  | { t: 'lucky'; prize: LuckyPrize; x: number; y: number; slot: number; fam: Fam; grade: number; sugar: number }
  | { t: 'end'; won: boolean };

export interface BattleOpts {
  seed: number;
  hpMul?: number;
  bonusSugar?: number;
  versus?: boolean;
}

export interface BattleStats {
  summons: number;
  merges: number;
  toppingMerges: number;
  kills: number;
  bosses: number;
  parties: number;
  bestGrade: number;
  dmg: number[]; // per family
}

const HEAL_R = 190;
const BURST_R = 130;

export class Battle {
  readonly rng: Rng;
  sugar: number;
  summonN = 0;
  units: (Unit | null)[] = new Array(SLOTS).fill(null);
  enemies: Enemy[] = [];
  shots: Shot[] = [];
  meteors: Meteor[] = [];
  wave = 0;
  waveT = 0;
  time = 0;
  over = false;
  won = false;
  endless = false;
  toppings = [0, 0, 0, 0];
  armed: Fam | -1 = -1;
  events: BattleEvent[] = [];
  stats: BattleStats = { summons: 0, merges: 0, toppingMerges: 0, kills: 0, bosses: 0, parties: 0, bestGrade: 0, dmg: [0, 0, 0, 0] };
  oddsLv = 0;
  atkLv = 0;
  skillLv = [0, 0, 0, 0];
  mods: Mods = noMods();
  cards: Record<string, number> = {};
  /** three card ids waiting for a choice */
  offer: string[] | null = null;
  offerT = 0;
  rerolled = false;
  setN = [0, 0, 0, 0];
  setLv = [0, 0, 0, 0];
  partyPts = 0;
  partyT = 0;
  readonly versus: boolean;
  /** versus: attackers sent so far, by ATTACK_KINDS. Only ever grows, so the other side can take the difference. */
  atk = ATTACK_KINDS.map(() => 0);
  sent = 0;
  received = 0;
  blocked = 0;
  bigHit = 0;
  /** attackers on their way: each lands when its timer runs out, unless blocked by attacking back */
  incoming: { k: number; t: number }[] = [];
  chain = 0;
  private chainT = 0;
  private ap = 0;
  private clearedWave = 0;
  private hpMul: number;
  private queue: EnemyKind[] = [];
  private spawnT = 0;
  private spawnGap = 1;
  private nextId = 1;
  private byId = new Map<number, Enemy>();
  private killPts = 0;
  private sendAcc = 0;

  constructor(o: BattleOpts) {
    this.rng = new Rng(o.seed);
    this.hpMul = o.hpMul ?? 1;
    this.versus = !!o.versus;
    this.sugar = START_SUGAR + (o.bonusSugar ?? 0);
    this.toppings = [1, 0, 0, 1]; // a starter pair so the twist shows up in the first minute
    this.startWave(1);
  }

  // ---- derived numbers -------------------------------------------------------------------
  get odds() {
    return ODDS_TABLE[this.oddsLv];
  }
  private setBonus(f: Fam) {
    const lv = this.setLv[f];
    return lv ? SETS[f].v[lv - 1] : 0;
  }
  private get atkMul() {
    return (1 + ATK_STEP * this.atkLv) * (1 + this.mods.atk + this.setBonus(3));
  }
  private get spdMul() {
    return (1 + this.mods.spd + this.setBonus(1)) * (this.partyT > 0 ? 1 + PARTY_SPEED : 1);
  }
  critOf(f: Fam) {
    return FAMS[f].crit + this.mods.crit + this.setBonus(0);
  }
  get critMul() {
    return 2 + this.mods.critDmg;
  }
  rangeOf(f: Fam) {
    return FAMS[f].range * (1 + this.mods.range);
  }
  get limit() {
    return TUNE.limit + this.mods.limit;
  }
  /** The free summon (포춘 쿠키) comes round every fifth pull. */
  get nextFree() {
    return this.mods.free > 0 && this.summonN % 5 === 4;
  }
  get cost() {
    return this.nextFree ? 0 : Math.round(summonCost(this.summonN) * (1 - this.mods.cost));
  }
  /** How full the display case is. Bosses take a lot of room, babies half a space. */
  get pressure() {
    let p = 0;
    for (const e of this.enemies) if (e.alive) p += ENEMIES[e.kind].weight;
    return Math.ceil(p);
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
    const splash = f.splash ? 1 + f.splash / 100 : 1;
    return ((f.dmg * g.dmgMul * this.atkMul) / (f.cd / (g.spdMul * this.spdMul))) * (1 + this.critOf(u.fam) * (this.critMul - 1)) * splash;
  }
  get partyReady() {
    return this.partyT <= 0 && this.partyPts >= PARTY_NEED;
  }
  get score() {
    return Math.round((this.wave * 120 + this.stats.kills * 4 + this.stats.bosses * 250 + (this.won ? 2000 : 0)) * this.hpMul);
  }
  /** True when the wave is done early and the next one can be called in. */
  get canCallNext() {
    return !this.over && !this.offer && this.waveT > 3 && !this.queue.length && !this.incoming.length && !this.enemies.length && (this.wave < WAVES || this.endless || this.versus);
  }
  get callBonus() {
    return Math.ceil((WAVE_TIME - this.waveT) * 0.8);
  }

  // ---- player actions --------------------------------------------------------------------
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

  private rollGrade() {
    let r = this.rng.next();
    for (let g = 0; g < this.odds.length; g++) {
      if (r < this.odds[g]) return g;
      r -= this.odds[g];
    }
    return 0;
  }

  /** `force` scripts the tutorial pulls; it is never used in a normal game. */
  summon(force?: { fam: Fam; slot: number }): number {
    const cost = this.cost;
    if (this.over || this.sugar < cost) return -1;
    const free: number[] = [];
    this.units.forEach((u, i) => !u && free.push(i));
    if (!free.length) return -1;
    const wasFree = this.nextFree;
    this.sugar -= cost;
    this.summonN++;
    const slot = force && !this.units[force.slot] ? force.slot : free[this.rng.int(free.length)];
    const fam = force ? force.fam : (this.rng.int(4) as Fam);
    const grade = force ? 0 : this.rollGrade();
    this.place(slot, fam, grade, 0);
    this.stats.summons++;
    this.events.push({ t: 'summon', slot, fam, grade, free: wasFree });
    this.recount();
    if (grade >= 2) this.attack(VS.merge[grade], 'summon', slot);
    return slot;
  }

  canMerge(a: number, b: number) {
    const ua = this.units[a];
    const ub = this.units[b];
    return !!ua && !!ub && a !== b && ua.fam === ub.fam && ua.grade === ub.grade && ua.grade < GRADES.length - 1;
  }

  /** The nearest fairy this one can merge with, or -1. */
  partner(a: number) {
    const pa = slotPos(a);
    let best = -1, bd = Infinity;
    for (let i = 0; i < SLOTS; i++) {
      if (!this.canMerge(a, i)) continue;
      const p = slotPos(i);
      const d = (p.x - pa.x) ** 2 + (p.y - pa.y) ** 2;
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    return best;
  }

  /** Merge a onto b: both consumed, b becomes grade+1 of a random family (or the armed topping's). */
  merge(a: number, b: number): boolean {
    if (this.over || !this.canMerge(a, b)) return false;
    let grade = this.units[b]!.grade + 1;
    const jackpot = this.mods.jackpot > 0 && grade < GRADES.length - 1 && this.rng.next() < this.mods.jackpot;
    if (jackpot) grade++;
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
    const dealt = this.units[a]!.dealt + this.units[b]!.dealt;
    this.units[a] = null;
    this.place(b, fam, grade, dealt);
    this.stats.merges++;
    this.events.push({ t: 'merge', from: a, to: b, fam, grade, topping, jackpot });
    this.recount();
    this.chain = this.chainT > 0 ? this.chain + 1 : 1;
    this.chainT = VS.comboTime;
    this.attack(VS.merge[grade] + VS.combo * Math.min(this.chain - 1, VS.comboMax), this.chain > 2 ? 'combo' : 'merge', b);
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

  sell(slot: number): boolean {
    const u = this.units[slot];
    if (this.over || !u) return false;
    this.units[slot] = null;
    const sugar = SELL_SUGAR[u.grade];
    this.sugar += sugar;
    this.events.push({ t: 'sell', slot, sugar });
    this.recount();
    return true;
  }

  arm(f: Fam) {
    if (this.toppings[f] <= 0) return;
    this.armed = this.armed === f ? -1 : f;
  }

  party(): boolean {
    if (this.over || !this.partyReady) return false;
    this.partyPts = 0;
    this.partyT = PARTY_TIME + this.mods.partyDur;
    this.stats.parties++;
    this.events.push({ t: 'party', on: true });
    return true;
  }

  callNext(): boolean {
    if (!this.canCallNext) return false;
    this.sugar += this.callBonus;
    this.startWave(this.wave + 1);
    return true;
  }

  pick(i: number, auto = false): boolean {
    const id = this.offer?.[i];
    if (!id) return false;
    const c = cardById(id);
    this.offer = null;
    this.cards[id] = (this.cards[id] ?? 0) + 1;
    for (const k of Object.keys(c.add ?? {}) as (keyof Mods)[]) this.mods[k] += c.add![k]!;
    if (c.now === 'cash') this.sugar += giftSugar(this.wave);
    if (c.now === 'toppings') for (let f = 0; f < 4; f++) this.giveTopping(1, f as Fam);
    this.events.push({ t: 'card', id, auto });
    return true;
  }

  reroll(): boolean {
    if (!this.offer || this.rerolled || this.sugar < REROLL_COST) return false;
    this.sugar -= REROLL_COST;
    this.rerolled = true;
    this.offer = this.rollCards(this.offer);
    this.offerT = 0;
    this.events.push({ t: 'offer' });
    return true;
  }

  // ---- versus ----------------------------------------------------------------------------
  /** Nearly overrun: attacks hit harder, so a match can still turn around. */
  get crisis() {
    return this.pressure >= this.limit * VS.crisisAt;
  }
  /** The attacker this board sends: decided by its biggest set. */
  get attackKind() {
    const top = Math.max(...this.setN);
    return top >= SET_NEED[0] ? FAM_ATTACK[this.setN.indexOf(top)] : 0;
  }
  get attackMul() {
    return VS.power * (0.5 + 0.5 * Math.min(1, this.wave / VS.ramp)) * rageOf(this.wave) * (this.setLv.includes(2) ? VS.setBonus : 1) * (this.crisis ? VS.crisis : 1);
  }
  /** Turn points into attackers. Whatever is flying at us is knocked out first, the rest goes to the opponent. */
  private attack(points: number, why: AttackWhy, slot = -1) {
    if (!this.versus || this.over || points <= 0) return;
    const gain = points * this.attackMul;
    this.ap += gain;
    let cut = 0;
    for (let i = 0; i < this.incoming.length; ) {
      const c = ATTACK_COST[this.incoming[i].k];
      if (c <= this.ap) {
        this.ap -= c;
        this.incoming.splice(i, 1);
        cut++;
      } else i++;
    }
    if (cut) {
      this.blocked += cut;
      this.events.push({ t: 'blocked', n: cut, left: this.incoming.length });
    }
    const boss = ATTACK_KINDS.length - 1, king = points >= VS.king && this.ap >= ATTACK_COST[boss];
    if (king) {
      this.ap -= ATTACK_COST[boss];
      this.atk[boss]++;
      this.sent++;
    }
    const k = this.attackKind, n = Math.floor(this.ap / ATTACK_COST[k] + 1e-9);
    this.ap -= n * ATTACK_COST[k];
    this.atk[k] += n;
    this.sent += n;
    if (!n && !king) return;
    this.bigHit = Math.max(this.bigHit, n + (king ? 10 : 0));
    this.events.push({ t: 'attack', why, kind: ATTACK_KINDS[k], n, king, combo: this.chain, slot });
  }

  /** The opponent's attack: a count per ATTACK_KINDS. It lands after a warning. */
  receive(hit: readonly number[]) {
    if (this.over) return;
    let n = 0;
    let t = Math.max(VS.delay, (this.incoming.at(-1)?.t ?? 0) + VS.gap);
    hit.forEach((c, k) => {
      for (let i = 0; i < Math.min(c, 60) && k < ATTACK_KINDS.length; i++, n++, t += VS.gap) this.incoming.push({ k, t });
    });
    if (n) this.events.push({ t: 'incoming', n, king: hit[ATTACK_KINDS.length - 1] > 0 });
  }

  private stepVersus(dt: number) {
    if (this.chainT > 0) this.chainT -= dt;
    let landed = 0;
    for (const a of this.incoming) {
      a.t -= dt;
      if (a.t > 0) continue;
      const kind = ATTACK_KINDS[a.k];
      this.spawn(kind, 0, true, ENEMIES[kind].boss ? VS.kingHp : 1);
      landed++;
    }
    if (landed) {
      this.incoming = this.incoming.filter((a) => a.t > 0);
      this.received += landed;
      this.events.push({ t: 'received', n: landed });
    }
    for (const e of this.enemies) {
      if (e.kind !== 'lucky' || !e.alive || e.d < PATH_LEN * 1.5) continue;
      e.alive = false;
      this.events.push({ t: 'escape', x: e.x, y: e.y });
    }
    if (this.clearedWave < this.wave && this.waveT > 3 && !this.queue.length && this.enemies.every((e) => e.kind === 'lucky')) {
      this.clearedWave = this.wave;
      this.attack(1 + Math.floor((WAVE_TIME - this.waveT) / VS.clear), 'clear');
    }
  }

  /** The golden ant drops one of four prizes. */
  private luckyPrize(x: number, y: number) {
    const prize = (['attack', 'sugar', 'topping', 'grow'] as const)[this.rng.int(4)];
    const ev = { t: 'lucky' as const, prize, x, y, slot: -1, fam: 0 as Fam, grade: 0, sugar: 0 };
    this.events.push(ev);
    if (prize === 'attack') this.attack(VS.lucky, 'lucky');
    else if (prize === 'topping') this.giveTopping(3);
    else if (prize === 'sugar') this.sugar += ev.sugar = 60 + 10 * this.wave;
    else {
      const can = this.units.flatMap((u, i) => (u && u.grade < GRADES.length - 1 ? [i] : []));
      if (!can.length) return void (this.sugar += ev.sugar = 60 + 10 * this.wave);
      const slot = can[this.rng.int(can.length)], u = this.units[slot]!;
      this.place(slot, u.fam, u.grade + 1, u.dealt);
      Object.assign(ev, { slot, fam: u.fam, grade: u.grade + 1 });
      this.recount();
      this.attack(VS.merge[u.grade + 1], 'lucky', slot);
    }
  }

  /** Keep playing after a clear, for the record. */
  continueEndless() {
    if (!this.won) return;
    this.over = false;
    this.endless = true;
    this.startWave(this.wave + 1);
  }

  // ---- internals -------------------------------------------------------------------------
  private rollCards(avoid: string[] = []) {
    const out: string[] = [];
    for (let i = 0; i < 3; i++) {
      let r = this.rng.next();
      let tier = 0;
      while (tier < 2 && r >= CARD_ODDS[tier]) r -= CARD_ODDS[tier++];
      const open = (c: Card) => !out.includes(c.id) && !avoid.includes(c.id) && (this.cards[c.id] ?? 0) < c.max;
      let pool = CARDS.filter((c) => c.tier === tier && open(c));
      if (!pool.length) pool = CARDS.filter(open);
      // late endless: only the unlimited cards are left, so a reroll may repeat them
      if (!pool.length) pool = CARDS.filter((c) => !out.includes(c.id) && (this.cards[c.id] ?? 0) < c.max);
      out.push(pool[this.rng.int(pool.length)].id);
    }
    return out;
  }

  private recount() {
    const n = [0, 0, 0, 0];
    for (const u of this.units) if (u) n[u.fam] += SET_WEIGHT[u.grade];
    this.setN = n;
    for (let f = 0; f < 4; f++) {
      const lv = n[f] >= SET_NEED[1] ? 2 : n[f] >= SET_NEED[0] ? 1 : 0;
      if (lv === this.setLv[f]) continue;
      const up = lv > this.setLv[f];
      this.setLv[f] = lv;
      this.events.push({ t: 'set', fam: f as Fam, lv, up });
    }
  }

  private place(slot: number, fam: Fam, grade: number, dealt: number) {
    this.units[slot] = { fam, grade, cd: 0.4 + this.rng.next() * 0.4, uid: this.nextId++, n: 0, dealt };
    if (grade > this.stats.bestGrade) this.stats.bestGrade = grade;
  }

  private startWave(n: number) {
    this.wave = n;
    this.waveT = 0;
    const boss = waveBoss(n);
    const kinds = waveKinds(n);
    const per = waveCount(n) / kinds.length;
    const q: EnemyKind[] = [];
    for (const k of kinds) for (let i = Math.round(per * ENEMIES[k].count); i > 0; i--) q.push(k);
    for (let i = q.length - 1; i > 0; i--) {
      const j = this.rng.int(i + 1);
      [q[i], q[j]] = [q[j], q[i]];
    }
    this.queue = this.queue.concat(q);
    this.spawnGap = 12 / this.queue.length;
    this.spawnT = 0;
    if (n > 1) this.sugar += waveSugar(n);
    if (boss) this.spawn(boss, 0);
    if (this.versus && isLuckyWave(n)) this.queue.splice(Math.floor(this.queue.length / 3), 0, 'lucky');
    this.events.push({ t: 'wave', n, boss });
    if (this.versus && n > 1 && rageOf(n) > rageOf(n - 1)) this.events.push({ t: 'rage', mul: rageOf(n) });
    if (isCardWave(n)) {
      if (this.offer) this.pick(this.rng.int(3), true); // an unanswered offer never blocks the next one
      this.offer = this.rollCards();
      this.offerT = 0;
      this.rerolled = false;
      this.events.push({ t: 'offer' });
    }
  }

  private spawn(kind: EnemyKind, d: number, sent = false, hpScale = 1) {
    const def = ENEMIES[kind];
    // harder tastes ramp in over the first waves so the opening stays playable
    const base = enemyHp(this.wave) * (1 + (this.hpMul - 1) * Math.min(1, this.wave / 8));
    const hp = base * def.hp * (def.boss ? TUNE.bossMul : 1) * hpScale;
    const p = pathPos(d);
    const e: Enemy = {
      id: this.nextId++, kind, hp, maxHp: hp, shield: 0, armor: def.armor * base, d, x: p.x, y: p.y, speed: def.speed,
      slowT: 0, slowAmt: 0, stunT: 0, stunImmune: 0, dashT: 0, cd: 2.5 + this.rng.next(), phase: 0, incoming: 0, boss: !!def.boss, alive: true, sent,
    };
    this.enemies.push(e);
    this.byId.set(e.id, e);
    return e;
  }

  private healAround(e: Enemy, share: number) {
    let any = false;
    for (const o of this.enemies) {
      if (!o.alive || o === e || o.boss || o.hp >= o.maxHp) continue;
      if ((o.x - e.x) ** 2 + (o.y - e.y) ** 2 > HEAL_R * HEAL_R) continue;
      o.hp = Math.min(o.maxHp, o.hp + o.maxHp * share);
      any = true;
    }
    return any;
  }

  private ability(e: Enemy) {
    const act = (a: 'call' | 'shield' | 'dash') => this.events.push({ t: 'boss', act: a, x: e.x, y: e.y });
    switch (e.kind) {
      case 'bee':
        e.cd = 3;
        if (this.healAround(e, 0.12)) this.events.push({ t: 'heal', x: e.x, y: e.y, r: HEAL_R });
        break;
      case 'king':
        e.cd = 4.5;
        for (let i = 0; i < 3; i++) this.spawn('swarm', e.d + 30 - i * 45);
        act('call');
        break;
      case 'shell':
        e.cd = 7;
        e.shield = Math.max(e.shield, e.maxHp * 0.08);
        act('shield');
        break;
      case 'hive':
        e.cd = 5;
        this.healAround(e, 0.15);
        e.hp = Math.min(e.maxHp, e.hp + e.maxHp * 0.015);
        this.spawn('bee', Math.max(0, e.d - 40));
        this.events.push({ t: 'heal', x: e.x, y: e.y, r: HEAL_R });
        break;
      case 'knight':
        e.cd = 6;
        e.dashT = 1.4;
        e.slowT = e.stunT = 0;
        act('dash');
        break;
      case 'queen':
        e.cd = 5;
        this.spawn('swarm', e.d + 30);
        this.spawn('runner', e.d - 20);
        this.spawn('swarm', e.d - 60);
        act('call');
        break;
      default:
        e.cd = 999;
    }
  }

  step(dt: number) {
    if (this.over) return;
    this.time += dt;
    this.waveT += dt;

    if (this.offer) {
      this.offerT += dt;
      if (this.versus && this.offerT >= CARD_TIME) this.pick(this.rng.int(3), true);
    }
    if (this.partyT > 0) {
      this.partyT -= dt;
      if (this.partyT <= 0) this.events.push({ t: 'party', on: false });
    }

    // spawning: spread the wave over the first 12 s
    if (this.queue.length) {
      this.spawnT -= dt;
      if (this.spawnT <= 0) {
        this.spawn(this.queue.shift()!, 0);
        this.spawnT = this.spawnGap;
      }
    }
    if (this.versus) this.stepVersus(dt);

    // enemies walk the loop (index loop: abilities append to the list)
    const chill = 1 + this.setBonus(2);
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (!e.alive) continue;
      if (e.stunT > 0) {
        e.stunT -= dt;
        if (e.stunT <= 0) e.stunImmune = 1.6;
        continue;
      }
      if (e.stunImmune > 0) e.stunImmune -= dt;
      e.cd -= dt;
      if (e.cd <= 0) this.ability(e);
      let sp = e.speed * chill;
      if (e.dashT > 0) {
        e.dashT -= dt;
        sp = e.speed * 4.2;
      } else if (e.slowT > 0) {
        e.slowT -= dt;
        sp *= 1 - e.slowAmt;
      }
      if (e.kind === 'queen' && e.phase >= 2) sp *= 1.35;
      e.d += sp * dt;
      const p = pathPos(e.d);
      e.x = p.x;
      e.y = p.y;
    }

    this.fireUnits(dt);
    this.landMeteors(dt);
    this.flyShots(dt);

    this.shots = this.shots.filter((s) => s.alive);
    if (this.enemies.some((e) => !e.alive)) {
      for (const e of this.enemies) if (!e.alive) this.byId.delete(e.id);
      this.enemies = this.enemies.filter((e) => e.alive);
    }

    if (this.pressure >= this.limit) return this.finish(false);

    const last = this.wave >= WAVES && !this.endless && !this.versus;
    if (last) {
      // final wave: win once the board is clear, lose if anything survives 20 s of overtime
      if (!this.enemies.length && !this.queue.length) return this.finish(true);
      if (this.waveT >= WAVE_TIME + 20) return this.finish(false);
    } else if (this.waveT >= WAVE_TIME) this.startWave(this.wave + 1);
  }

  private fireUnits(dt: number) {
    const spd = this.spdMul;
    for (let s = 0; s < this.units.length; s++) {
      const u = this.units[s];
      if (!u) continue;
      u.cd -= dt;
      if (u.cd > 0) continue;
      const f = FAMS[u.fam];
      const g = GRADES[u.grade];
      const sp = slotPos(s);
      const range = this.rangeOf(u.fam);
      const target = this.pickTarget(sp.x, sp.y, range, u.fam);
      if (!target) {
        u.cd = 0.1;
        continue;
      }
      u.cd = f.cd / (g.spdMul * spd);
      const crit = this.rng.next() < this.critOf(u.fam);
      const dmg = f.dmg * g.dmgMul * this.atkMul * (crit ? this.critMul : 1);
      const shot = this.fire(u, sp.x, sp.y, target, dmg, crit);
      this.events.push({ t: 'shot', id: shot.id, slot: s, tx: target.x, ty: target.y });
      u.n++;
      this.skill(s, u, shot, target, sp.x, sp.y, range);
    }
  }

  private landMeteors(dt: number) {
    for (const m of this.meteors) {
      m.t -= dt;
      if (m.t > 0) continue;
      const R = SKILLS[3].radius * (1 + this.mods.splash);
      this.events.push({ t: 'meteor', id: m.id, x: m.x, y: m.y });
      const sh: Shot = { fam: 3, grade: m.grade, x: m.x, y: m.y, target: -1, tx: m.x, ty: m.y, dmg: m.dmg, crit: true, alive: false, id: m.id, skill: true, freeze: 0, src: m.src };
      for (const e of this.enemies.slice()) if (e.alive && (e.x - m.x) ** 2 + (e.y - m.y) ** 2 <= R * R) this.damage(e, m.dmg, sh, R);
    }
    this.meteors = this.meteors.filter((m) => m.t > 0);
  }

  private flyShots(dt: number) {
    const SHOT_SPEED = 1500;
    for (const sh of this.shots) {
      if (!sh.alive) continue;
      let tgt = this.byId.get(sh.target);
      if (tgt && !tgt.alive) tgt = undefined;
      if (!tgt && sh.target !== -1) {
        // target died mid-flight: retarget the nearest live enemy instead of wasting the shot
        const nt = this.pickTarget(sh.x, sh.y, 260, sh.fam);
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
  }

  private fire(u: Unit, x: number, y: number, target: Enemy, dmg: number, crit: boolean) {
    const shot: Shot = { fam: u.fam, grade: u.grade, x, y: y - 20, target: target.id, tx: target.x, ty: target.y, dmg, crit, alive: true, id: this.nextId++, skill: false, freeze: 0, src: u };
    this.shots.push(shot);
    target.incoming += dmg;
    return shot;
  }

  /** Unique family skills, rolled on each attack. Mythic fairies cast far more often. */
  private skill(slot: number, u: Unit, shot: Shot, target: Enemy, x: number, y: number, range: number) {
    const lv = this.skillLv[u.fam];
    const boost = (1 + this.mods.skill) * (u.grade === 4 ? 1.6 : 1);
    const push = (id: number) => this.events.push({ t: 'skill', fam: u.fam, slot, x: target.x, y: target.y, id });
    if (u.fam === 0) {
      const k = SKILLS[0];
      if (this.rng.next() >= k.chance(lv) * boost) return;
      target.incoming += shot.dmg * (k.mul(lv) - 1);
      shot.dmg *= k.mul(lv);
      shot.skill = true;
      shot.crit = true;
      push(shot.id);
    } else if (u.fam === 1) {
      const k = SKILLS[1];
      if (this.rng.next() >= k.chance(lv) * boost) return;
      const near = this.enemies.filter((e) => e.alive && (e.x - x) ** 2 + (e.y - y) ** 2 <= range * range);
      for (let i = 0; i < k.extra(lv) && near.length; i++) this.fire(u, x, y, near[i % near.length], shot.dmg, false).skill = true;
      push(shot.id);
    } else if (u.fam === 2) {
      const k = SKILLS[2];
      if (this.rng.next() >= k.chance(lv) * boost) return;
      shot.freeze = k.freeze(lv);
      shot.skill = true;
      push(shot.id);
    } else {
      const k = SKILLS[3];
      if (u.n % Math.max(2, Math.round(k.every(lv) / boost)) !== 0) return;
      const id = this.nextId++;
      this.meteors.push({ id, x: target.x, y: target.y, t: 0.55, dmg: shot.dmg * k.mul(lv), grade: u.grade, src: u });
      push(id);
    }
  }

  /**
   * Furthest along the path within range ("first" targeting), skipping enemies that in-flight shots will
   * already kill. Berry goes for bosses; mint spreads its slow to enemies that are not slowed yet.
   */
  private pickTarget(x: number, y: number, range: number, fam: Fam): Enemy | null {
    let best: Enemy | null = null;
    let bs = -Infinity;
    let fallback: Enemy | null = null;
    const r2 = range * range;
    for (const e of this.enemies) {
      if (!e.alive || (e.x - x) ** 2 + (e.y - y) ** 2 > r2) continue;
      if (!fallback || e.d > fallback.d) fallback = e;
      if (e.incoming >= e.hp + e.shield) continue;
      let s = e.d;
      if (fam === 0 && e.boss) s += 1e6;
      if (fam === 2 && e.slowT > 0.3) s -= 1e6;
      if (s > bs) {
        bs = s;
        best = e;
      }
    }
    return best ?? fallback;
  }

  private impact(sh: Shot, tgt: Enemy | undefined) {
    const f = FAMS[sh.fam];
    const wide = 1 + this.mods.splash;
    if (sh.freeze > 0) {
      const R = SKILLS[2].radius * wide;
      this.events.push({ t: 'freeze', x: sh.tx, y: sh.ty });
      for (const e of this.enemies) {
        if (!e.alive || e.stunImmune > 0 || e.dashT > 0) continue;
        if ((e.x - sh.tx) ** 2 + (e.y - sh.ty) ** 2 > R * R) continue;
        e.stunT = Math.max(e.stunT, e.boss ? sh.freeze * 0.4 : sh.freeze);
      }
    }
    if (f.splash > 0) {
      const R = f.splash * wide;
      for (const e of this.enemies.slice()) {
        if (!e.alive || (e.x - sh.tx) ** 2 + (e.y - sh.ty) ** 2 > R * R) continue;
        this.damage(e, sh.dmg * (e === tgt ? 1 : 0.7), sh, R);
        if (f.slow && e.dashT <= 0) {
          e.slowT = 1.5;
          e.slowAmt = e.boss ? f.slow * 0.5 : f.slow;
        }
      }
    } else if (tgt) this.damage(tgt, sh.dmg, sh, 0);
  }

  private damage(e: Enemy, raw: number, sh: Shot, splash: number) {
    let dmg = raw;
    if (e.boss) dmg *= 1 + this.mods.bossDmg;
    if (e.slowT > 0 || e.stunT > 0) dmg *= 1 + this.mods.slowDmg;
    if (e.armor > 0) dmg = Math.max(dmg * 0.35, dmg - e.armor);
    const shielded = e.shield > 0;
    let left = dmg;
    if (shielded) {
      const a = Math.min(e.shield, left);
      e.shield -= a;
      left -= a;
    }
    const done = Math.min(left, e.hp);
    e.hp -= left;
    this.stats.dmg[sh.fam] += done;
    if (sh.src) sh.src.dealt += done;
    this.events.push({ t: 'hit', enemy: e.id, x: e.x, y: e.y, dmg, crit: sh.crit, fam: sh.fam, grade: sh.grade, splash, shielded });
    if (e.kind === 'queen' && e.hp > 0) {
      const need = e.phase === 0 ? 0.66 : e.phase === 1 ? 0.33 : 0;
      if (need && e.hp < e.maxHp * need) {
        e.phase++;
        e.shield = e.maxHp * 0.1;
        this.events.push({ t: 'boss', act: 'shield', x: e.x, y: e.y });
      }
    }
    if (e.hp <= 0) this.kill(e, sh);
  }

  private kill(e: Enemy, sh: Shot) {
    const def = ENEMIES[e.kind];
    e.alive = false;
    const sugar = e.sent && !e.boss ? VS.sentSugar : def.sugar + (def.weight >= 1 ? this.mods.sugar : 0);
    this.sugar += sugar;
    this.stats.kills++;
    if (this.versus && !e.sent) {
      this.sendAcc += e.boss ? 0 : def.weight;
      const pts = Math.floor(this.sendAcc / VS.killPer);
      this.sendAcc -= pts * VS.killPer;
      this.attack(pts, 'kill');
    }
    if (this.partyT <= 0 && this.partyPts < PARTY_NEED) {
      this.partyPts = Math.min(PARTY_NEED, this.partyPts + def.weight * (1 + this.mods.party));
      if (this.partyPts >= PARTY_NEED) this.events.push({ t: 'partyReady' });
    }
    this.events.push({ t: 'kill', enemy: e.id, kind: e.kind, x: e.x, y: e.y, boss: e.boss, sugar, fam: sh.fam });
    if (e.kind === 'lucky') this.luckyPrize(e.x, e.y);
    if (e.kind === 'jelly') for (const o of [-22, 22]) this.spawn('jellet', Math.max(0, e.d + o), e.sent);
    if (e.kind === 'blob') {
      for (const o of [-75, -25, 25, 75]) this.spawn('jelly', Math.max(0, e.d + o), false, 2.2);
      this.events.push({ t: 'boss', act: 'split', x: e.x, y: e.y });
    }
    if (e.boss) {
      this.stats.bosses++;
      this.giveTopping(e.sent ? 1 : 2);
      if (!e.sent) this.attack(VS.boss, 'boss');
    } else {
      this.killPts += def.weight;
      if (this.killPts >= 25) {
        this.killPts -= 25;
        this.giveTopping(1);
      }
      // chocolate fountain: one burst per direct kill, bursts never chain into each other
      if (this.mods.chain > 0 && sh.target !== -2) {
        this.events.push({ t: 'burst', x: e.x, y: e.y, r: BURST_R });
        const boom: Shot = { ...sh, target: -2, crit: false, skill: false };
        for (const o of this.enemies.slice())
          if (o.alive && (o.x - e.x) ** 2 + (o.y - e.y) ** 2 <= BURST_R * BURST_R) this.damage(o, e.maxHp * this.mods.chain, boom, 0);
      }
    }
  }

  private giveTopping(n: number, fam?: Fam) {
    for (let i = 0; i < n; i++) {
      const f = fam ?? (this.rng.int(4) as Fam);
      this.toppings[f]++;
      this.events.push({ t: 'topping', fam: f, n: this.toppings[f] });
    }
  }

  private finish(won: boolean) {
    this.over = true;
    this.won = won || (this.endless && !this.versus); // an endless run already cleared the game
    this.events.push({ t: 'end', won });
  }

  drain(): BattleEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }
}
