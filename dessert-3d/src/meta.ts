// Persistent profile: gems buy cosmetics only. Power upgrades are bought in-run with sugar.
// Gems are earned by playing or sent by the operator; nothing is sold for money here.

import { DIFFS, ENEMIES, FAMS, GRADES, WAVES } from './data';

export type CosKind = 'hat' | 'skin' | 'fx' | 'theme';
export interface Cos {
  id: string;
  kind: CosKind;
  name: string;
  price: number; // gems
  fam?: number; // skins belong to one family
  tag?: string;
}

export const COSMETICS: Cos[] = [
  { id: 'ribbon', kind: 'hat', name: '하트 리본', price: 300 },
  { id: 'cat', kind: 'hat', name: '고양이 귀', price: 450, tag: '인기' },
  { id: 'beret', kind: 'hat', name: '파리 베레모', price: 450 },
  { id: 'flower', kind: 'hat', name: '꽃 화관', price: 600 },
  { id: 'santa', kind: 'hat', name: '산타 모자', price: 600, tag: '시즌' },
  { id: 'witch', kind: 'hat', name: '마녀 모자', price: 800 },
  { id: 'chef', kind: 'hat', name: '파티시에 모자', price: 500, tag: 'NEW' },
  { id: 'bunny', kind: 'hat', name: '토끼 귀', price: 600, tag: 'NEW' },
  { id: 'halo', kind: 'hat', name: '천사 링', price: 1000, tag: 'NEW' },
  { id: 'snow', kind: 'skin', name: '화이트 딸기', price: 700, fam: 0 },
  { id: 'goldberry', kind: 'skin', name: '골드 딸기', price: 1500, fam: 0, tag: '한정' },
  { id: 'lime', kind: 'skin', name: '라임', price: 700, fam: 1 },
  { id: 'goldlemon', kind: 'skin', name: '골드 레몬', price: 1500, fam: 1, tag: '한정' },
  { id: 'soda', kind: 'skin', name: '블루베리 소다', price: 700, fam: 2 },
  { id: 'goldmint', kind: 'skin', name: '골드 민트', price: 1500, fam: 2, tag: '한정' },
  { id: 'matcha', kind: 'skin', name: '말차 케이크', price: 700, fam: 3 },
  { id: 'goldcake', kind: 'skin', name: '골드 케이크', price: 1500, fam: 3, tag: '한정' },
  { id: 'heart', kind: 'fx', name: '하트 팡팡', price: 900 },
  { id: 'star', kind: 'fx', name: '별빛 샤워', price: 900 },
  { id: 'rainbow', kind: 'fx', name: '무지개 젤리', price: 1800, tag: '최고급' },
  { id: 'mintsoda', kind: 'theme', name: '민트 소다 보', price: 900, tag: 'NEW' },
  { id: 'chocolate', kind: 'theme', name: '초콜릿 판', price: 1200, tag: 'NEW' },
  { id: 'starnight', kind: 'theme', name: '별밤 담요', price: 1500, tag: 'NEW' },
];
/** Every fairy at every grade, plus every enemy. */
const DEX_TOTAL = FAMS.length * GRADES.length + Object.keys(ENEMIES).length;
export const cosById = (id: string) => COSMETICS.find((c) => c.id === id);

export interface Score { score: number; wave: number; diff: number; date: string }
export interface Save {
  gems: number;
  best: number; // best wave on any difficulty (31 = cleared)
  bests: number[]; // best wave per difficulty, endless included
  cleared: boolean[]; // per difficulty
  diff: number; // last chosen difficulty
  runs: number;
  wins: number;
  vsWins: number;
  vsLosses: number;
  xp: number;
  lvPaid: number; // level rewards given up to this level
  gotMail: number[]; // mails already added on this device
  gotCoupon: string[];
  freeGem: string; // day the free shop gift was taken
  seenNotice: number; // newest notice read
  pending: { score: number; wave: number; diff: number; date: string } | null; // best run not on the ranking yet
  owned: string[];
  hat: (string | null)[]; // per family
  skin: (string | null)[]; // per family
  fx: string | null;
  theme: string | null;
  scores: Score[]; // top five
  totals: Record<Stat, number>;
  seenFairy: string[]; // `${fam}${grade}`
  seenEnemy: string[];
  claimed: string[]; // achievement tiers
  day: { date: string; prog: Partial<Record<Stat, number>>; claimed: number[] };
  attend: { last: string; n: number };
  tutorial: boolean;
  bgm: boolean;
  sfx: boolean;
  vib: boolean;
  shake: boolean;
  quality: 'auto' | 'high' | 'low';
}

const KEY = 'dessert3d.save.v2';
const zero = (): Record<Stat, number> => ({ kill: 0, merge: 0, summon: 0, boss: 0, party: 0, topping: 0, vs: 0, wave: 0, card: 0, run: 0, mythic: 0 });
const fresh = (): Save => ({
  gems: 300, best: 0, bests: [0, 0, 0], cleared: [false, false, false], diff: 0, runs: 0, wins: 0, vsWins: 0, vsLosses: 0,
  xp: 0, lvPaid: 1, gotMail: [], gotCoupon: [], freeGem: '', seenNotice: 0, pending: null,
  owned: [], hat: [null, null, null, null], skin: [null, null, null, null], fx: null, theme: null,
  scores: [], totals: zero(), seenFairy: [], seenEnemy: [], claimed: [], day: { date: '', prog: {}, claimed: [] }, attend: { last: '', n: 0 },
  tutorial: false, bgm: true, sfx: true, vib: true, shake: true, quality: 'auto',
});

function load(): Save {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (s && typeof s.gems === 'number') {
      const out: Save = { ...fresh(), ...s, totals: { ...zero(), ...s.totals } };
      if (!s.bests) {
        // saves from before the big update: keep records, skip the tutorial for people who already played
        out.bests = [out.best, 0, 0];
        out.cleared = [out.wins > 0, false, false];
        out.tutorial = out.runs + out.vsWins + out.vsLosses > 0;
        if (localStorage.getItem('dessert.muted') === '1') out.sfx = out.bgm = false;
      }
      if (typeof s.xp !== 'number') {
        // people who played before levels existed start where their games put them
        out.xp = out.runs * 90 + out.vsWins * 80 + out.vsLosses * 40;
        out.lvPaid = level(out.xp).lv;
      }
      return out;
    }
  } catch {
    /* corrupted save: start fresh */
  }
  return fresh();
}
export const save = load();
let frozen = false;
let onStore = () => {};
export const whenStored = (fn: () => void) => (onStore = fn);
/** Swap the whole save (moving to this device, or erasing). The page reloads right after. */
export function replace(s: object | null) {
  frozen = true;
  try {
    if (s) localStorage.setItem(KEY, JSON.stringify(s));
    else localStorage.removeItem(KEY);
  } catch {
    /* private mode */
  }
}
export function store() {
  if (frozen) return;
  onStore();
  try {
    localStorage.setItem(KEY, JSON.stringify(save));
  } catch {
    /* private mode: progress lasts for this visit */
  }
}

// ---- baker level: every game adds experience; each level pays gems ----
export function level(xp = save.xp) {
  let lv = 1, left = xp, need = 100;
  while (left >= need && lv < 200) {
    left -= need;
    lv++;
    need = 100 + 40 * (lv - 1);
  }
  return { lv, left, need };
}
const TITLES: [number, string][] = [[50, '디저트의 신'], [35, '전설의 파티시에'], [20, '왕실 파티시에'], [10, '디저트 장인'], [5, '동네 빵집 사장'], [1, '견습 제빵사']];
export const titleOf = (lv: number) => TITLES.find(([n]) => lv >= n)![1];
export const levelGems = (lv: number) => (lv % 5 ? 20 : 100);
/** Adds experience and pays for every level reached. */
export function addXp(n: number) {
  save.xp += Math.round(n);
  const { lv } = level();
  let gems = 0;
  for (let l = save.lvPaid + 1; l <= lv; l++) gems += levelGems(l);
  const up = lv > save.lvPaid;
  save.lvPaid = Math.max(save.lvPaid, lv);
  save.gems += gems;
  return { up, lv, gems };
}

/** Live event from the server: gems from finished games are multiplied. */
export const event = { mul: 1, name: '' };

/** Small gem trickle so non-payers can earn a cosmetic now and then. */
export const gemsForRun = (wave: number, won: boolean, diff: number) => Math.round((Math.min(wave, 60) + (won ? 50 : 0)) * DIFFS[diff].gem * event.mul);
export const gemsForVersus = (won: boolean) => Math.round((won ? 25 : 5) * event.mul);
/** Each difficulty opens once the one before it is cleared. */
export const unlocked = (d: number) => d === 0 || save.cleared[d - 1];

export function addScore(s: Score) {
  const top = save.scores[0]?.score ?? 0;
  save.scores = [...save.scores, s].sort((a, b) => b.score - a.score).slice(0, 5);
  return s.score > top;
}

// ---- progress counters, daily missions, attendance, achievements ----
export type Stat = 'kill' | 'merge' | 'summon' | 'boss' | 'party' | 'topping' | 'vs' | 'wave' | 'card' | 'run' | 'mythic';
export interface Mission { stat: Stat; need: number; gems: number; text: string; icon: string }
const MISSION_POOL: Mission[] = [
  { stat: 'kill', need: 200, gems: 25, text: '적 200마리 잡기', icon: 'atk' },
  { stat: 'merge', need: 40, gems: 20, text: '요정 40번 합성하기', icon: 'star' },
  { stat: 'summon', need: 60, gems: 20, text: '요정 60번 소환하기', icon: 'spd' },
  { stat: 'boss', need: 3, gems: 25, text: '보스 3마리 물리치기', icon: 'crit' },
  { stat: 'party', need: 4, gems: 20, text: '파티 타임 4번 열기', icon: 'party' },
  { stat: 'topping', need: 5, gems: 20, text: '토핑으로 5번 합성하기', icon: 'topping' },
  { stat: 'wave', need: 15, gems: 25, text: '웨이브 15 도달하기', icon: 'shield' },
  { stat: 'card', need: 5, gems: 20, text: '레시피 카드 5장 고르기', icon: 'sugar' },
  { stat: 'vs', need: 1, gems: 25, text: '대결 모드 1판 하기', icon: 'range' },
];
export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
export function rollDay() {
  const t = today();
  if (save.day.date !== t) {
    save.day = { date: t, prog: {}, claimed: [] };
    store();
  }
}
/** Three missions a day: the same for the whole day, different the next. */
export function missions(): Mission[] {
  rollDay();
  let h = 2166136261;
  for (const c of save.day.date) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  const pool = MISSION_POOL.slice(), out: Mission[] = [];
  for (let i = 0; i < 3; i++) {
    out.push(pool.splice(h % pool.length, 1)[0]);
    h = Math.imul(h ^ (h >>> 13), 16777619) >>> 0;
  }
  return out;
}
export const missionProg = (m: Mission) => Math.min(m.need, save.day.prog[m.stat] ?? 0);
export function claimMission(i: number) {
  const m = missions()[i];
  if (!m || save.day.claimed.includes(i) || missionProg(m) < m.need) return 0;
  save.day.claimed.push(i);
  save.gems += m.gems;
  store();
  return m.gems;
}
/** Count something. Waves keep the best value; everything else adds up. Saved at the end of a run. */
export function count(stat: Stat, n = 1) {
  rollDay();
  const put = (o: Partial<Record<Stat, number>>) => (o[stat] = stat === 'wave' ? Math.max(o[stat] ?? 0, n) : (o[stat] ?? 0) + n);
  put(save.totals);
  put(save.day.prog);
}

export const ATTEND = [30, 30, 40, 40, 50, 50, 100];
export const canAttend = () => save.attend.last !== today();
export function attend() {
  if (!canAttend()) return 0;
  const g = ATTEND[save.attend.n % 7];
  save.attend = { last: today(), n: save.attend.n + 1 };
  save.gems += g;
  store();
  return g;
}

export interface Achievement { id: string; name: string; text: (n: number) => string; icon: string; value: () => number; tiers: [number, number][] }
export const ACHIEVEMENTS: Achievement[] = [
  { id: 'kill', name: '해충 퇴치사', text: (n) => `적 ${n.toLocaleString('ko-KR')}마리 잡기`, icon: 'atk', value: () => save.totals.kill, tiers: [[500, 30], [3000, 60], [15000, 120]] },
  { id: 'merge', name: '합성 달인', text: (n) => `요정 ${n.toLocaleString('ko-KR')}번 합성하기`, icon: 'star', value: () => save.totals.merge, tiers: [[100, 30], [600, 60], [3000, 120]] },
  { id: 'boss', name: '보스 사냥꾼', text: (n) => `보스 ${n}마리 물리치기`, icon: 'crit', value: () => save.totals.boss, tiers: [[5, 30], [40, 60], [150, 120]] },
  { id: 'mythic', name: '신화의 손길', text: (n) => `신화 요정 ${n}번 만들기`, icon: 'star', value: () => save.totals.mythic, tiers: [[1, 50], [10, 80], [50, 150]] },
  { id: 'clear', name: '진열장 수호자', text: (n) => `난이도 ${n}단계까지 클리어`, icon: 'shield', value: () => save.cleared.lastIndexOf(true) + 1, tiers: [[1, 100], [2, 200], [3, 400]] },
  { id: 'endless', name: '끝없는 티타임', text: (n) => `웨이브 ${n} 도달하기`, icon: 'range', value: () => save.totals.wave, tiers: [[20, 40], [35, 80], [45, 200]] },
  { id: 'vs', name: '대결의 별', text: (n) => `대결에서 ${n}번 승리하기`, icon: 'party', value: () => save.vsWins, tiers: [[1, 30], [10, 80], [50, 200]] },
  { id: 'dex', name: '디저트 박사', text: (n) => `도감 ${n}칸 채우기`, icon: 'sugar', value: () => save.seenFairy.length + save.seenEnemy.length, tiers: [[10, 30], [20, 60], [DEX_TOTAL, 200]] },
];
/** The tier to show: the first unclaimed one, or the last when all are done. */
export function achTier(a: Achievement) {
  const i = a.tiers.findIndex((_, k) => !save.claimed.includes(a.id + k));
  return { i: i < 0 ? a.tiers.length - 1 : i, done: i < 0 };
}
export function claimAch(id: string) {
  const a = ACHIEVEMENTS.find((x) => x.id === id);
  if (!a) return 0;
  const { i, done } = achTier(a);
  if (done || a.value() < a.tiers[i][0]) return 0;
  save.claimed.push(a.id + i);
  save.gems += a.tiers[i][1];
  store();
  return a.tiers[i][1];
}
export const hasReward = () =>
  canAttend() ||
  missions().some((m, i) => !save.day.claimed.includes(i) && missionProg(m) >= m.need) ||
  ACHIEVEMENTS.some((a) => !achTier(a).done && a.value() >= a.tiers[achTier(a).i][0]);
export const bestText = () => {
  const w = Math.max(...save.bests, save.best > WAVES ? 0 : save.best);
  return w > WAVES ? `무한 ${w}` : save.cleared.some(Boolean) ? '전체 클리어' : w ? `WAVE ${w}` : '첫 도전!';
};

// ---- shop: a free gift and two discounts, new every day ----
export const FREE_GEMS = 20;
export function takeFree() {
  if (save.freeGem === today()) return 0;
  save.freeGem = today();
  save.gems += FREE_GEMS;
  store();
  return FREE_GEMS;
}
const DEAL = 0.7;
export function deals(): Cos[] {
  let h = 7;
  for (const c of today()) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  const a = h % COSMETICS.length;
  return [COSMETICS[a], COSMETICS[(a + 1 + ((h >>> 8) % (COSMETICS.length - 1))) % COSMETICS.length]];
}
export const priceOf = (c: Cos) => (deals().includes(c) ? Math.round((c.price * DEAL) / 10) * 10 : c.price);
