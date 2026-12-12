// Level-up cards. Guardrail from the evaluation: global rules may only change
// mass, friction, tilt or the pivot — never split or spawn enemies.
//
// Kinds:
//   weapon — a new way to attack (levels 1..max)
//   gear   — stat upgrades for you
//   rule   — global "patch notes" that change the plate for everyone
//   cursed — a global rule that helps the horde, paid back in XP

export type CardKind = 'weapon' | 'gear' | 'rule' | 'cursed';

export interface CardDef {
  id: string;
  name: string; // shown in caps, terminal style
  desc: string; // Korean description
  kind: CardKind;
  max: number; // how many times it can be taken
}

export const CARDS: CardDef[] = [
  // ---- weapons: each one plays with the plate differently ----
  { id: 'orbit', name: 'ORBIT BLADES', desc: '주위를 도는 칼날. 닿은 적을 강하게 밀어냅니다(피해는 약함). 레벨마다 칼날 +1.', kind: 'weapon', max: 3 },
  { id: 'well', name: 'GRAVITY WELL', desc: '판이 기운 쪽 가장자리에 중력 우물을 엽니다. 판 바깥쪽에서 주변 적을 강하게 끌어당겨 떨어뜨립니다.', kind: 'weapon', max: 3 },
  { id: 'weight', name: 'DEADWEIGHT', desc: '9초마다 발밑에 무거운 추를 내려놓습니다. 추 쪽으로 판이 기웁니다.', kind: 'weapon', max: 3 },
  { id: 'spark', name: 'CHAIN SPARK', desc: '번개가 적 사이를 튀며 맞은 적을 밀쳐냅니다. 레벨마다 연쇄 +2.', kind: 'weapon', max: 3 },
  { id: 'mine', name: 'DASH MINES', desc: '대시한 자리에 지뢰를 남깁니다. 폭발이 적을 사방으로 날려 보냅니다.', kind: 'weapon', max: 3 },
  { id: 'ram', name: 'BATTERING DASH', desc: '대시로 부딪힌 적에게 큰 피해와 넉백을 줍니다.', kind: 'weapon', max: 3 },
  { id: 'lance', name: 'PIERCING LANCE', desc: '가장 가까운 적을 향해 일직선의 창을 쏩니다. 줄 선 적을 모두 꿰뚫고 멀리 밀어냅니다.', kind: 'weapon', max: 3 },
  { id: 'shock', name: 'SHOCKWAVE', desc: '3초마다 주변 적을 바깥으로 밀어내는 충격파. 레벨마다 범위·힘 증가.', kind: 'weapon', max: 3 },

  // ---- gear ----
  { id: 'multi', name: 'SPLIT BARREL', desc: '기본 탄환 +1발 (서로 다른 적을 조준).', kind: 'gear', max: 4 },
  { id: 'rapid', name: 'RAPID FIRE', desc: '기본 탄환 연사 속도 +30%.', kind: 'gear', max: 3 },
  { id: 'dmg', name: 'HOT ROUNDS', desc: '기본 탄환 피해 +60%.', kind: 'gear', max: 3 },
  { id: 'pierce', name: 'TUNGSTEN TIPS', desc: '기본 탄환이 적 1명을 더 관통합니다.', kind: 'gear', max: 3 },
  { id: 'heavy', name: 'HEAVY BOLTS', desc: '기본 탄환 넉백 ×1.8. 적을 가장자리로 밀어냅니다.', kind: 'gear', max: 3 },
  { id: 'grip', name: 'GRIP BOOTS', desc: '당신이 미끄러지는 정도 −35%.', kind: 'gear', max: 2 },
  { id: 'anchor', name: 'ANCHOR', desc: '0.4초 멈춰 서면 닻을 내립니다: 미끄러지지 않고, 당신의 무게(40)로 판을 기울입니다.', kind: 'gear', max: 1 },
  { id: 'swift', name: 'LIGHT FEET', desc: '이동 속도 +12%.', kind: 'gear', max: 3 },
  { id: 'dash', name: 'SHORT FUSE', desc: '대시 재사용 대기시간 −30%.', kind: 'gear', max: 2 },
  { id: 'armor', name: 'PLATED HULL', desc: '받는 피해 −15%.', kind: 'gear', max: 3 },
  { id: 'regen', name: 'NANO REPAIR', desc: '초당 체력 0.8 회복.', kind: 'gear', max: 2 },
  { id: 'thorns', name: 'BARBED SHELL', desc: '피격 시 주변 적에게 피해를 주고 밀쳐냅니다.', kind: 'gear', max: 2 },
  { id: 'vital', name: 'BALLAST HEART', desc: '최대 체력 +30, 체력 전부 회복.', kind: 'gear', max: 3 },
  { id: 'magnet', name: 'MAGNET', desc: '경험치 보석 획득 범위 +60%.', kind: 'gear', max: 2 },
  { id: 'greed', name: 'SCRAP SENSE', desc: '얻는 경험치 +20%.', kind: 'gear', max: 2 },

  // ---- global rules ----
  { id: 'ice', name: 'PLATE IS ICE', desc: '판 마찰이 크게 줄어듭니다. 모두가 더 잘 미끄러집니다 (당신도).', kind: 'rule', max: 1 },
  { id: 'steep', name: 'STEEPER PIVOT', desc: '판이 최대 40% 더 깊게 기울어집니다.', kind: 'rule', max: 2 },
  { id: 'loose', name: 'LOOSE PIVOT', desc: '판이 무게 변화에 2배 빨리 반응합니다.', kind: 'rule', max: 1 },
  { id: 'trigger', name: 'HAIR TRIGGER', desc: '판 중심의 균형추가 절반으로. 작은 무게 차이에도 크게 기웁니다.', kind: 'rule', max: 1 },
  { id: 'bounty', name: 'EDGE BOUNTY', desc: '판 밖으로 떨어뜨린 적의 경험치 ×2.', kind: 'rule', max: 2 },
  { id: 'chain', name: 'CHAIN REACTION', desc: '적이 떨어질 때 주변 적을 가장자리 쪽으로 끌고 갑니다. 눈사태를 만드세요.', kind: 'rule', max: 1 },
  { id: 'momentum', name: 'MOMENTUM', desc: '적이 떨어질 때마다 잠시 모든 공격 속도가 빨라집니다.', kind: 'rule', max: 1 },

  // ---- cursed ----
  { id: 'fat', name: 'FAT HORDE', desc: '[저주] 적의 무게 ×1.6, 접촉 피해 +30% — 판이 크게 기울고 넉백에 강해집니다. 경험치 +25%', kind: 'cursed', max: 1 },
  { id: 'shrink', name: 'SHRINKING PLATE', desc: '[저주] 판이 서서히 12% 줄어들고 적이 25% 더 자주 나옵니다. 경험치 +25%', kind: 'cursed', max: 1 },
  { id: 'frenzy', name: 'FRENZY', desc: '[저주] 적 이동 속도 +20%. 경험치 +35%', kind: 'cursed', max: 1 },
  { id: 'nobrakes', name: 'NO BRAKES', desc: '[저주] 당신이 더 미끄러집니다. 대신 대시 대기시간 −40%, 경험치 +25%', kind: 'cursed', max: 1 },
];

// Offered only once every other card is maxed out (prevents a late-run soft-lock).
export const MEND_CARD: CardDef = { id: 'mend', name: 'HOTFIX: MEND', desc: '체력 5% 회복. (모든 카드를 최대로 모았을 때만 등장)', kind: 'gear', max: 9999 };

export const CARD_BY_ID: Record<string, CardDef> = Object.fromEntries([...CARDS, MEND_CARD].map((c) => [c.id, c]));
