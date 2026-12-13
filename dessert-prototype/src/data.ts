// Static game data: dessert fairy families, grades, waves. Pure data, no Phaser.

export type Fam = 0 | 1 | 2 | 3; // berry, lemon, mint, choco

export interface FamDef {
  id: string;
  name: string; // Korean display name
  role: string;
  color: number; // main body colour
  dark: number; // outline / shading
  dmg: number; // base damage at grade 0
  cd: number; // seconds between attacks
  range: number; // px (logical 1080-wide space)
  splash: number; // 0 = single target
  slow: number; // 0..1 speed reduction while slowed
  crit: number; // crit chance
}

export const FAMS: FamDef[] = [
  { id: 'berry', name: '딸기', role: '강한 한 방', color: 0xff5c7a, dark: 0xc23656, dmg: 14, cd: 0.9, range: 340, splash: 0, slow: 0, crit: 0.15 },
  { id: 'lemon', name: '레몬', role: '빠른 연사', color: 0xffd94a, dark: 0xd9a514, dmg: 4.2, cd: 0.28, range: 310, splash: 0, slow: 0, crit: 0.05 },
  { id: 'mint', name: '민트', role: '범위 감속', color: 0x7fe0c4, dark: 0x3fa98b, dmg: 5, cd: 1.1, range: 330, splash: 95, slow: 0.45, crit: 0 },
  { id: 'choco', name: '초코', role: '광역 폭발', color: 0x9a5a3c, dark: 0x5e331f, dmg: 11, cd: 1.7, range: 370, splash: 135, slow: 0, crit: 0 },
];

export interface GradeDef {
  name: string;
  color: number;
  css: string;
  dmgMul: number;
  spdMul: number;
}

export const GRADES: GradeDef[] = [
  { name: '노멀', color: 0xffffff, css: '#ffffff', dmgMul: 1, spdMul: 1 },
  { name: '레어', color: 0x58b4ff, css: '#58b4ff', dmgMul: 2.7, spdMul: 1.1 },
  { name: '에픽', color: 0xb46bff, css: '#b46bff', dmgMul: 7.5, spdMul: 1.2 },
  { name: '레전더리', color: 0xffc23a, css: '#ffc23a', dmgMul: 20, spdMul: 1.3 },
  { name: '신화', color: 0xff5fd2, css: '#ff5fd2', dmgMul: 52, spdMul: 1.45 },
];

/** Summon odds per grade. Shown to the player verbatim (probability disclosure). */
export const SUMMON_ODDS = [0.86, 0.12, 0.018, 0.002, 0];

export const COLS = 5;
export const ROWS = 4;
export const SLOTS = COLS * ROWS;
export const ENEMY_LIMIT = 60;
export const BOSS_WEIGHT = 10; // a boss counts as this many enemies toward the limit
export const WAVES = 15;
export const WAVE_TIME = 20;
export const BOSS_WAVES = new Set([5, 10, 15]);

export const START_SUGAR = 100;
export const summonCost = (n: number) => 20 + n;
export const KILL_SUGAR = 2;
export const BOSS_SUGAR = 40;
export const WAVE_SUGAR = 10;

export const enemyHp = (wave: number) => 11 * Math.pow(1.31, wave - 1);
export const BOSS_HP_MUL = 15;
export const ENEMY_SPEED = 95;
export const BOSS_SPEED = 55;
export const waveCount = (wave: number) => (BOSS_WAVES.has(wave) ? 8 + wave : 14 + wave * 2);

// ---- logical layout (1080 x 1920) ----
export const W = 1080;
export const H = 1920;
export const CELL = 150;
export const GRID_X = (W - COLS * CELL) / 2; // 165
export const GRID_Y = 625;
export const PATH_PAD = 78;
export const PATH = {
  x0: GRID_X - PATH_PAD,
  y0: GRID_Y - PATH_PAD,
  x1: GRID_X + COLS * CELL + PATH_PAD,
  y1: GRID_Y + ROWS * CELL + PATH_PAD,
};
export const PATH_LEN = 2 * (PATH.x1 - PATH.x0) + 2 * (PATH.y1 - PATH.y0);

export function slotPos(slot: number) {
  const c = slot % COLS;
  const r = Math.floor(slot / COLS);
  return { x: GRID_X + c * CELL + CELL / 2, y: GRID_Y + r * CELL + CELL / 2 };
}

/** Position along the clockwise loop around the board. */
export function pathPos(d: number) {
  const w = PATH.x1 - PATH.x0;
  const h = PATH.y1 - PATH.y0;
  let t = ((d % PATH_LEN) + PATH_LEN) % PATH_LEN;
  if (t < w) return { x: PATH.x0 + t, y: PATH.y0, dir: 0 };
  t -= w;
  if (t < h) return { x: PATH.x1, y: PATH.y0 + t, dir: 1 };
  t -= h;
  if (t < w) return { x: PATH.x1 - t, y: PATH.y1, dir: 2 };
  t -= w;
  return { x: PATH.x0, y: PATH.y1 - t, dir: 3 };
}

/** Every Korean string drawn on the canvas, so the web font's subsets are loaded before first paint. */
export const CANVAS_GLYPHS =
  '딸기레몬민트초코노멀레어에픽레전더리신화소환합성콤보웨이브보스적전투력확정다음토핑설탕최대칸이꽉찼어요가득위험!처치승리패배강한한방빠른연사범위감속광역폭발레시피' +
  '0123456789+-×x/%.,:!?WAVEBOSSLEGENDARYMERGECOMBO';
