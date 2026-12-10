// Level-up cards. Guardrail from the evaluation: global rules may only change
// mass, friction, tilt or the pivot — never split or spawn entities.

export type CardKind = 'rule' | 'cursed' | 'gear';

export interface CardDef {
  id: string;
  name: string; // shown in caps, terminal style
  desc: string; // Korean description
  kind: CardKind;
  max: number; // how many times it can be taken
}

export const CARDS: CardDef[] = [
  { id: 'ice', name: 'PLATE IS ICE', desc: '판 마찰이 크게 줄어듭니다. 모두가 더 잘 미끄러집니다 (당신도).', kind: 'rule', max: 1 },
  { id: 'steep', name: 'STEEPER PIVOT', desc: '판이 최대 40% 더 깊게 기울어집니다.', kind: 'rule', max: 2 },
  { id: 'loose', name: 'LOOSE PIVOT', desc: '판이 무게 변화에 2배 빨리 반응합니다.', kind: 'rule', max: 1 },
  { id: 'fat', name: 'FAT HORDE', desc: '[저주] 적의 무게 ×1.6 — 판이 더 크게 기울고 넉백에 강해집니다. 경험치 ×1.5', kind: 'cursed', max: 1 },
  { id: 'shrink', name: 'SHRINKING PLATE', desc: '[저주] 판 반지름 −12%. 경험치 ×1.5', kind: 'cursed', max: 1 },
  { id: 'bounty', name: 'EDGE BOUNTY', desc: '판 밖으로 떨어뜨린 적의 경험치 ×2.', kind: 'rule', max: 2 },
  { id: 'anchor', name: 'ANCHOR', desc: '0.4초 멈춰 서면 닻을 내립니다: 미끄러지지 않고, 당신의 무게(40)로 판을 기울입니다.', kind: 'gear', max: 1 },
  { id: 'grip', name: 'GRIP BOOTS', desc: '당신이 미끄러지는 정도 −35%.', kind: 'gear', max: 2 },
  { id: 'heavy', name: 'HEAVY BOLTS', desc: '탄환 넉백 ×1.8. 적을 가장자리로 밀어냅니다.', kind: 'gear', max: 3 },
  { id: 'shock', name: 'SHOCKWAVE', desc: '4초마다 주변 적을 바깥으로 밀어내는 충격파 (중첩 시 범위·힘 증가).', kind: 'gear', max: 3 },
  { id: 'multi', name: 'SPLIT BARREL', desc: '탄환 +1발 (서로 다른 적을 조준).', kind: 'gear', max: 4 },
  { id: 'rapid', name: 'RAPID FIRE', desc: '연사 속도 +30%.', kind: 'gear', max: 3 },
  { id: 'dmg', name: 'HOT ROUNDS', desc: '탄환 피해 +60%.', kind: 'gear', max: 3 },
  { id: 'dash', name: 'SHORT FUSE', desc: '대시 재사용 대기시간 −30%.', kind: 'gear', max: 2 },
  { id: 'magnet', name: 'MAGNET', desc: '경험치 보석 획득 범위 +60%.', kind: 'gear', max: 2 },
  { id: 'vital', name: 'BALLAST HEART', desc: '최대 체력 +30, 체력 전부 회복.', kind: 'gear', max: 3 },
];

// Offered only once every other card is maxed out (prevents a late-run soft-lock).
export const MEND_CARD: CardDef = { id: 'mend', name: 'HOTFIX: MEND', desc: '체력 30% 회복. (모든 카드를 최대로 모았을 때만 등장)', kind: 'gear', max: 9999 };

export const CARD_BY_ID: Record<string, CardDef> = Object.fromEntries([...CARDS, MEND_CARD].map((c) => [c.id, c]));
