// Persistent profile: gems (paid currency) buy cosmetics only. Power upgrades are bought in-run with sugar.
// The web prototype uses TEST purchases only: no real payment is ever taken.

export type CosKind = 'hat' | 'skin' | 'fx';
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
];
export const cosById = (id: string) => COSMETICS.find((c) => c.id === id);

export interface Save {
  gems: number;
  best: number;
  runs: number;
  wins: number;
  vsWins: number;
  vsLosses: number;
  firstBuy: boolean;
  spentKrw: number;
  owned: string[];
  hat: (string | null)[]; // per family
  skin: (string | null)[]; // per family
  fx: string | null;
}

const KEY = 'dessert3d.save.v2';
const fresh = (): Save => ({
  gems: 300, best: 0, runs: 0, wins: 0, vsWins: 0, vsLosses: 0, firstBuy: true, spentKrw: 0,
  owned: [], hat: [null, null, null, null], skin: [null, null, null, null], fx: null,
});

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

/** Small gem trickle so non-payers can earn a cosmetic now and then. */
export const gemsForRun = (wave: number, won: boolean) => wave + (won ? 50 : 0);
export const gemsForVersus = (won: boolean) => (won ? 25 : 5);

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
