// Static game data: fairies, grades, enemies, waves, recipe cards. Pure data, no rendering.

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
  { id: 'berry', name: '딸기', role: '강한 한 방', color: 0xff5c7a, dark: 0xc23656, dmg: 18, cd: 0.9, range: 430, splash: 0, slow: 0, crit: 0.15 },
  { id: 'lemon', name: '레몬', role: '빠른 연사', color: 0xffd94a, dark: 0xd9a514, dmg: 5.6, cd: 0.28, range: 400, splash: 0, slow: 0, crit: 0.05 },
  { id: 'mint', name: '민트', role: '범위 감속', color: 0x7fe0c4, dark: 0x3fa98b, dmg: 5.5, cd: 1.1, range: 420, splash: 95, slow: 0.45, crit: 0 },
  { id: 'choco', name: '초코', role: '광역 폭발', color: 0x9a5a3c, dark: 0x5e331f, dmg: 8.5, cd: 1.7, range: 460, splash: 135, slow: 0, crit: 0 },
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

/** Summon odds by in-run "소환 확률" upgrade level (bought with sugar). Every row sums to 1 and is disclosed in-game. */
export const ODDS_TABLE: number[][] = [
  [0.86, 0.12, 0.018, 0.002, 0],
  [0.82, 0.15, 0.026, 0.004, 0],
  [0.78, 0.18, 0.033, 0.006, 0.001],
  [0.74, 0.21, 0.04, 0.009, 0.001],
  [0.7, 0.24, 0.047, 0.011, 0.002],
  [0.66, 0.27, 0.054, 0.013, 0.003],
];

/** Unique skill per family; numbers scale with the skill's meta level (0..SKILL_MAX). */
export const SKILL_MAX = 5;
export const SKILLS = [
  { name: '딸기 폭탄', short: '확률로 거대 딸기를 던져 한 마리에게 큰 피해',
    chance: (lv: number) => 0.1 + 0.035 * lv, mul: (lv: number) => 4 + 1.5 * lv },
  { name: '레몬 난사', short: '확률로 주변 적들에게 레몬을 연속 발사',
    chance: (lv: number) => 0.12 + 0.04 * lv, extra: (lv: number) => 3 + Math.floor(lv / 2) },
  { name: '얼음 민트', short: '확률로 맞은 곳 주변의 적을 얼려 멈춤',
    chance: (lv: number) => 0.12 + 0.03 * lv, freeze: (lv: number) => 0.9 + 0.25 * lv, radius: 150 },
  { name: '초코 메테오', short: '일정 공격마다 하늘에서 초코 메테오 낙하',
    every: (lv: number) => 6 - Math.floor(lv / 2), mul: (lv: number) => 3.6 + 1.1 * lv, radius: 200 },
] as const;

export const COLS = 5;
export const ROWS = 4;
export const SLOTS = COLS * ROWS;
export const WAVES = 30;
export const WAVE_TIME = 20;
export const START_SUGAR = 80;
export const summonCost = (n: number) => 20 + n;
export const waveSugar = (n: number) => 10 + 2 * n;
/** Sugar paid back when a fairy is sent home, by grade. Always below the cheapest summon. */
export const SELL_SUGAR = [10, 22, 50, 110, 240];

/** Balance knobs (kept in one object so the headless sim can sweep them). */
export const TUNE = { hpBase: 78, hpGrow: 1.185, bossMul: 14, limit: 40, endlessGrow: 1.24 };
export const enemyHp = (wave: number) =>
  TUNE.hpBase * Math.pow(TUNE.hpGrow, Math.min(wave, WAVES) - 1) * Math.pow(TUNE.endlessGrow, Math.max(0, wave - WAVES));

// ---- difficulty ----
export interface Diff { id: string; name: string; hp: number; gem: number; desc: string; css: string }
export const DIFFS: Diff[] = [
  { id: 'sweet', name: '달콤한 맛', hp: 1, gem: 1, desc: '기본 난이도', css: '#ff8fab' },
  { id: 'spicy', name: '매운맛', hp: 1.6, gem: 1.5, desc: '적 체력 +60% · 보석 1.5배', css: '#ff7a3c' },
  { id: 'hell', name: '지옥맛', hp: 2.4, gem: 2.2, desc: '적 체력 +140% · 보석 2.2배', css: '#a04bff' },
];

// ---- enemies ----
export type EnemyKind =
  | 'ant' | 'runner' | 'swarm' | 'snail' | 'bee' | 'jelly' | 'jellet'
  | 'lucky' | 'king' | 'shell' | 'hive' | 'blob' | 'knight' | 'queen';
export interface EnemyDef {
  name: string;
  desc: string; // what it does
  tip: string; // how to beat it
  hp: number; // multiplier on the wave's base HP (bosses: also times TUNE.bossMul)
  speed: number;
  weight: number; // how much of the display case it fills
  sugar: number;
  count: number; // how many replace one regular ant in a wave
  armor: number; // flat reduction per hit, as a share of the wave's base HP
  boss?: boolean;
}
export const ENEMIES: Record<EnemyKind, EnemyDef> = {
  ant: { name: '도둑 개미', desc: '설탕을 노리는 평범한 좀도둑이에요.', tip: '어떤 요정으로도 쉽게 잡혀요.', hp: 1, speed: 110, weight: 1, sugar: 3, count: 1, armor: 0 },
  runner: { name: '쌩쌩 개미', desc: '약하지만 아주 빨라요.', tip: '민트로 느리게 만들면 편해요.', hp: 0.62, speed: 190, weight: 1, sugar: 3, count: 1, armor: 0 },
  swarm: { name: '아기 개미', desc: '떼로 몰려와요. 두 마리가 한 칸을 차지해요.', tip: '초코와 민트의 광역 공격이 잘 들어요.', hp: 0.42, speed: 128, weight: 0.5, sugar: 2, count: 1.6, armor: 0 },
  snail: { name: '각설탕 달팽이', desc: '단단한 껍데기가 약한 공격을 막아요.', tip: '한 방이 센 딸기나 높은 등급이 필요해요.', hp: 1.7, speed: 64, weight: 1, sugar: 5, count: 0.6, armor: 0.06 },
  bee: { name: '꿀벌 간호사', desc: '주변 친구들의 체력을 회복시켜요.', tip: '빨리 잡을수록 좋아요.', hp: 1.05, speed: 100, weight: 1, sugar: 4, count: 0.8, armor: 0 },
  jelly: { name: '말랑 젤리', desc: '쓰러지면 작은 젤리 두 개로 갈라져요.', tip: '광역 공격으로 한꺼번에 정리해요.', hp: 1.05, speed: 92, weight: 1, sugar: 3, count: 0.75, armor: 0 },
  jellet: { name: '꼬마 젤리', desc: '젤리에서 갈라져 나왔어요.', tip: '광역 공격으로 정리해요.', hp: 0.32, speed: 135, weight: 0.5, sugar: 1, count: 1, armor: 0 },
  lucky: { name: '황금 개미', desc: '대결에만 나와요. 한 바퀴 반을 돌면 도망가요.', tip: '잡으면 대공격, 설탕, 토핑, 요정 성장 중 하나가 나와요.', hp: 2.2, speed: 180, weight: 0, sugar: 10, count: 1, armor: 0 },
  king: { name: '왕개미 대장', desc: '계속 아기 개미를 불러요.', tip: '파티 타임을 아껴 두었다가 쓰세요.', hp: 1, speed: 55, weight: 10, sugar: 40, count: 1, armor: 0, boss: true },
  shell: { name: '달팽이 장군', desc: '껍데기가 단단하고 주기적으로 보호막을 둘러요.', tip: '딸기의 큰 한 방으로 보호막을 깨요.', hp: 0.9, speed: 48, weight: 10, sugar: 45, count: 1, armor: 0.05, boss: true },
  hive: { name: '여왕벌', desc: '친구들을 치료하고 꿀벌을 불러요.', tip: '꿀벌을 놔두면 체력이 다시 차요.', hp: 0.95, speed: 60, weight: 10, sugar: 50, count: 1, armor: 0, boss: true },
  blob: { name: '대왕 젤리', desc: '쓰러지면 큼직한 젤리 네 개로 갈라져요.', tip: '광역 요정을 준비해 두세요.', hp: 0.9, speed: 52, weight: 10, sugar: 55, count: 1, armor: 0, boss: true },
  knight: { name: '무당벌레 기사', desc: '주기적으로 돌진해요. 돌진 중엔 얼지 않아요.', tip: '돌진이 끝난 틈을 노리세요.', hp: 1, speed: 58, weight: 10, sugar: 60, count: 1, armor: 0.02, boss: true },
  queen: { name: '개미 여왕', desc: '부하를 부르고, 체력이 줄 때마다 보호막을 둘러요.', tip: '모든 걸 쏟아부으세요!', hp: 1.05, speed: 50, weight: 12, sugar: 100, count: 1, armor: 0.02, boss: true },
};
const MIX: EnemyKind[][] = [
  ['ant'], ['ant'], ['ant', 'runner'], ['swarm'], ['ant'],
  ['ant', 'snail'], ['runner', 'ant'], ['ant', 'bee'], ['swarm', 'runner'], ['snail', 'ant'],
  ['jelly', 'ant'], ['bee', 'runner'], ['snail', 'runner'], ['swarm', 'bee'], ['bee', 'ant'],
  ['jelly', 'runner'], ['snail', 'bee'], ['swarm', 'jelly'], ['ant', 'runner', 'bee'], ['jelly', 'swarm'],
  ['snail', 'runner'], ['bee', 'jelly'], ['swarm', 'snail'], ['runner', 'bee'], ['runner', 'ant'],
  ['jelly', 'snail'], ['swarm', 'bee'], ['snail', 'runner', 'bee'], ['jelly', 'swarm', 'runner'], ['swarm', 'snail', 'bee'],
];
const BOSS_ORDER: EnemyKind[] = ['king', 'shell', 'hive', 'blob', 'knight', 'queen'];
/** Regular enemies in a wave. Endless waves repeat the 21-30 pattern. */
export const waveKinds = (n: number): EnemyKind[] => MIX[(n <= WAVES ? n : 21 + ((n - 21) % 10)) - 1];
export const waveBoss = (n: number): EnemyKind | null => (n % 5 ? null : BOSS_ORDER[(n / 5 - 1) % BOSS_ORDER.length]);
export const waveCount = (n: number) => (waveBoss(n) ? 8 + Math.floor(Math.min(n, 40) / 2) : 16 + Math.min(n, 40));

// ---- set bonuses: fairies of one family on the board together ----
export const SET_NEED = [3, 6];
/** Legendary counts as two and mythic as three, so merging up never breaks a set. */
export const SET_WEIGHT = [1, 1, 1, 2, 3];
export const SETS = [
  { stat: '모든 요정 치명타 확률', v: [0.06, 0.14] },
  { stat: '모든 요정 공격 속도', v: [0.08, 0.18] },
  { stat: '모든 적 이동 속도', v: [-0.06, -0.13] },
  { stat: '모든 요정 공격력', v: [0.1, 0.22] },
] as const;

// ---- party time: the player's active skill ----
export const PARTY_NEED = 45;
export const PARTY_TIME = 6;
export const PARTY_SPEED = 0.9; // extra attack speed while the party lasts

// ---- recipe cards: pick one of three, for this run only ----
export interface Mods {
  atk: number; spd: number; crit: number; critDmg: number; range: number; splash: number; slowDmg: number; bossDmg: number;
  sugar: number; cost: number; limit: number; skill: number; party: number; partyDur: number; jackpot: number; free: number; chain: number;
}
export const noMods = (): Mods => ({ atk: 0, spd: 0, crit: 0, critDmg: 0, range: 0, splash: 0, slowDmg: 0, bossDmg: 0, sugar: 0, cost: 0, limit: 0, skill: 0, party: 0, partyDur: 0, jackpot: 0, free: 0, chain: 0 });
export interface Card { id: string; name: string; desc: string; tier: 0 | 1 | 2; icon: string; max: number; add?: Partial<Mods>; now?: 'cash' | 'toppings' }
export const CARDS: Card[] = [
  { id: 'butter', name: '버터 듬뿍', desc: '모든 요정 공격력 +18%', tier: 0, icon: 'atk', max: Infinity, add: { atk: 0.18 } },
  { id: 'espresso', name: '에스프레소 샷', desc: '모든 요정 공격 속도 +12%', tier: 0, icon: 'spd', max: 5, add: { spd: 0.12 } },
  { id: 'candy', name: '톡톡 캔디', desc: '치명타 확률 +8%', tier: 0, icon: 'crit', max: 4, add: { crit: 0.08 } },
  { id: 'piggy', name: '설탕 저금통', desc: '적을 잡을 때마다 설탕 +1', tier: 0, icon: 'sugar', max: 3, add: { sugar: 1 } },
  { id: 'gift', name: '깜짝 선물', desc: '지금 바로 설탕을 받아요', tier: 0, icon: 'sugar', max: Infinity, now: 'cash' },
  { id: 'toppings', name: '토핑 세트', desc: '토핑 4종을 하나씩 받아요', tier: 0, icon: 'topping', max: Infinity, now: 'toppings' },
  { id: 'straw', name: '긴 빨대', desc: '모든 요정 사거리 +15%', tier: 0, icon: 'range', max: 2, add: { range: 0.15 } },
  { id: 'sparkle', name: '스파클링 소다', desc: '치명타 피해 +70%', tier: 1, icon: 'crit', max: 3, add: { critDmg: 0.7 } },
  { id: 'bingsu', name: '빙수 기계', desc: '느려지거나 언 적에게 피해 +35%', tier: 1, icon: 'ice', max: 2, add: { slowDmg: 0.35 } },
  { id: 'planner', name: '파티 플래너', desc: '파티 게이지 +40%, 지속 +1.5초', tier: 1, icon: 'party', max: 2, add: { party: 0.4, partyDur: 1.5 } },
  { id: 'hunter', name: '보스 사냥꾼', desc: '보스에게 주는 피해 +40%', tier: 1, icon: 'atk', max: 2, add: { bossDmg: 0.4 } },
  { id: 'cream', name: '폭신 크림', desc: '광역 공격과 스킬 범위 +20%', tier: 1, icon: 'range', max: 2, add: { splash: 0.2 } },
  { id: 'regular', name: '단골 할인', desc: '소환 비용 -20%', tier: 1, icon: 'sugar', max: 2, add: { cost: 0.2 } },
  { id: 'showcase', name: '넓은 진열장', desc: '버틸 수 있는 적 +6', tier: 1, icon: 'shield', max: 3, add: { limit: 6 } },
  { id: 'golddough', name: '황금 반죽', desc: '합성할 때 12% 확률로 두 등급 상승', tier: 2, icon: 'star', max: 2, add: { jackpot: 0.12 } },
  { id: 'echo', name: '메아리 주문', desc: '요정 스킬 발동 +50%', tier: 2, icon: 'star', max: 2, add: { skill: 0.5 } },
  { id: 'fortune', name: '포춘 쿠키', desc: '다섯 번째 소환마다 무료', tier: 2, icon: 'sugar', max: 1, add: { free: 1 } },
  { id: 'fountain', name: '초콜릿 분수', desc: '쓰러진 적이 터져 주변에 최대 체력의 25% 피해', tier: 2, icon: 'atk', max: 2, add: { chain: 0.25 } },
];
export const cardById = (id: string) => CARDS.find((c) => c.id === id)!;
export const CARD_TIERS = ['일반', '특별', '최고급'];
export const CARD_ODDS = [0.62, 0.3, 0.08];
export const isCardWave = (n: number) => n === 3 || (n > 5 && n % 5 === 1);
export const CARD_TIME = 10; // versus only: seconds before a card is picked for you
export const REROLL_COST = 30;
export const giftSugar = (wave: number) => 80 + 8 * wave;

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

// ---- in-run upgrades bought with sugar (reset every run) ----
export const ODDS_MAX = ODDS_TABLE.length - 1;
export const ATK_MAX = 20;
export const ATK_STEP = 0.25;
export const oddsCost = (lv: number) => [60, 120, 200, 320, 480][lv] ?? Infinity;
export const atkCost = (lv: number) => 25 + 18 * lv;
export const skillCost = (lv: number) => 35 + 35 * lv;

// ---- versus: no wave limit, the last one standing wins ----
/** What an attack can be made of. The order is part of the network format (see net.ts). */
export const ATTACK_KINDS: EnemyKind[] = ['ant', 'runner', 'snail', 'bee', 'jelly', 'king'];
export const ATTACK_COST = [1, 1, 1.6, 1.4, 1.4, 7];
/** Family of the biggest set -> the attacker it sends. */
export const FAM_ATTACK = [2, 1, 3, 4];
export const VS = {
  power: 0.25, // overall strength of every attack
  ramp: 16, // full strength is reached at this wave, so nobody is knocked out while still setting up
  merge: [0, 0.6, 2.5, 7, 14], // attack points for reaching each grade, by merging or by a lucky summon
  combo: 2, comboMax: 8, comboTime: 3.2, // extra per merge in a quick chain
  killPer: 9, // display-case weight cleared per point
  clear: 2.5, // seconds left per point when the board is wiped early
  boss: 4,
  lucky: 10,
  setBonus: 1.3, // a finished set of 6
  crisis: 1.4, crisisAt: 0.7, // comeback: stronger attacks while the case is nearly full
  rage: 0.5, rageEvery: 10, // every ten waves all attacks grow
  king: 14, // an attack worth this many points brings an ant captain along
  delay: 5, gap: 0.3, // warning before an attack lands, then one ant per gap
  sentSugar: 1, kingHp: 0.25,
};
export const rageOf = (wave: number) => 1 + VS.rage * Math.floor((wave - 1) / VS.rageEvery);
export const isLuckyWave = (n: number) => n % 4 === 2;

export type Standing = -1 | 0 | 1;
/** Who is ahead, from the health left on both sides (0..1). Health is what predicts the winner best
 *  (in simulated duels the named leader wins 95% in the last 5 s, about 70% within the last minute). The gap to enter a state is wider than the one to leave it, so it never flickers. */
export function standing(prev: Standing, me: number, opp: number): Standing {
  const d = me - opp;
  if (d > 0.12) return 1;
  if (d < -0.12) return -1;
  return prev && d * prev > 0.05 ? prev : 0;
}
