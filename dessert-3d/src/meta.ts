// Persistent meta progression bought with gems (the paid currency).
// The web prototype uses TEST purchases only: no real payment is ever taken.
import { ODDS_TABLE, SKILL_MAX } from './data';

export interface Save {
  gems: number;
  oddsLv: number;
  atkLv: number;
  skillLv: number[];
  best: number;
  runs: number;
  wins: number;
  firstBuy: boolean;
  spentKrw: number;
}

const KEY = 'dessert3d.save.v1';
const fresh = (): Save => ({ gems: 300, oddsLv: 0, atkLv: 0, skillLv: [0, 0, 0, 0], best: 0, runs: 0, wins: 0, firstBuy: true, spentKrw: 0 });

export function load(): Save {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (s && typeof s.gems === 'number') return { ...fresh(), ...s };
  } catch {
    /* corrupted save: start fresh */
  }
  return fresh();
}
export function store(s: Save) {
  localStorage.setItem(KEY, JSON.stringify(s));
}

// ---- upgrade tracks ----
export const ATK_MAX = 15;
export const ODDS_MAX = ODDS_TABLE.length - 1;
export const atkMul = (lv: number) => 1 + 0.2 * lv;
export const atkCost = (lv: number) => 60 + 45 * lv;
export const ODDS_COST = [300, 600, 1200, 2200, 4000];
export const SKILL_COST = [150, 350, 700, 1200, 2000];
export { SKILL_MAX };

/** Gems a run pays out, so non-payers progress too (slower). */
export const gemsForRun = (wave: number, won: boolean) => wave * 3 + (won ? 60 : 0);

export interface Pack {
  krw: number;
  gems: number;
  name: string;
  tag?: string;
}
export const PACKS: Pack[] = [
  { krw: 1200, gems: 100, name: '보석 한 줌', tag: '첫 구매 2배' },
  { krw: 5900, gems: 550, name: '보석 주머니' },
  { krw: 12000, gems: 1200, name: '보석 상자', tag: '인기' },
  { krw: 33000, gems: 3500, name: '보석 바구니' },
  { krw: 59000, gems: 6500, name: '보석 진열장' },
  { krw: 99000, gems: 12000, name: '보석 금고', tag: '최고 효율' },
];
