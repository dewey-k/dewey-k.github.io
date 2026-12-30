// Lobby menus: wardrobe, shop, missions, collection and the shared confirm box. Gems buy cosmetics only.
import { enemyPortrait, buildHeroes, lookOf, portrait } from './actors';
import { CARDS, CARD_ODDS, CARD_TIERS, DIFFS, ENEMIES, type EnemyKind, FAMS, GRADES, ODDS_TABLE, SETS, SET_NEED, SKILLS, type Fam } from './data';
import { $, app, fmt, hex, icon } from './dom';
import * as Meta from './meta';
import { save } from './meta';
import { sfx } from './sfx';
import { lobby, setTheme } from './stage';

/** Current portraits of the four fairies in their equipped looks. */
export let pics: string[] = [];
export function refreshPortraits() {
  pics = FAMS.map((_, f) => portrait(f, lookOf(f), 1));
  buildHeroes(lobby);
  document.querySelectorAll<HTMLImageElement>('.top-btn img').forEach((im, i) => (im.src = pics[i]));
}

export function syncGems() {
  $('gems').textContent = fmt(save.gems);
  document.querySelectorAll('.gemsNow').forEach((el) => (el.textContent = fmt(save.gems)));
  $('vsRecord').textContent = `${save.vsWins}승 ${save.vsLosses}패`;
  $('questDot').hidden = !Meta.hasReward();
  $('shopDot').hidden = save.freeGem === Meta.today();
}
export const tabs = (sel: string, key: string, now: string) =>
  document.querySelectorAll<HTMLElement>(`${sel} .tabs button`).forEach((t) => {
    t.classList.toggle('on', t.dataset[key] === now);
    t.setAttribute('aria-selected', String(t.dataset[key] === now));
  });

// ---- confirm ----
let onConfirm: (() => void) | null = null;
export function confirmBox(title: string, body: string, yes: string, fn: () => void) {
  $('cfTitle').textContent = title;
  $('cfBody').innerHTML = body;
  $('cfYes').textContent = yes;
  onConfirm = fn;
  $('confirm').hidden = false;
}

// ---- difficulty ----
export function renderDiffs() {
  if (!Meta.unlocked(save.diff)) save.diff = 0;
  $('diffs').innerHTML = DIFFS.map((d, i) => {
    const open = Meta.unlocked(i);
    return `<button role="radio" aria-checked="${save.diff === i}" class="${save.diff === i ? 'on' : ''}${open ? '' : ' lock'}" style="--dc:${d.css}" data-diff="${i}">
      <b>${d.name}</b><small>${open ? (save.cleared[i] ? '클리어!' : save.bests[i] ? `최고 W${save.bests[i]}` : '도전 전') : '잠김'}</small></button>`;
  }).join('');
  $('startSub').textContent = DIFFS[save.diff].desc === '기본 난이도' ? '30 웨이브' : DIFFS[save.diff].desc;
}

// ---- odds ----
export function openOdds(level: number) {
  const odds = ODDS_TABLE[level];
  $('oddsTitle').textContent = '확률 정보';
  $('oddsBody').innerHTML = `
    <table><caption>요정 소환 (확률 강화 Lv ${level})</caption><tbody>${GRADES.map((g, i) => `<tr><td><i style="background:${g.css}"></i>${g.name}</td><td>${(odds[i] * 100).toFixed(1)}%</td></tr>`).join('')}</tbody></table>
    <table><caption>레시피 카드 한 장마다</caption><tbody>${CARD_TIERS.map((n, i) => `<tr><td>${n} <small>${CARDS.filter((c) => c.tier === i).length}종</small></td><td>${(CARD_ODDS[i] * 100).toFixed(0)}%</td></tr>`).join('')}</tbody></table>`;
  $('oddsNote').textContent = '요정 종류는 4종이 같은 확률이에요. 확률은 설탕 강화로만 오르고, 결제로는 바뀌지 않아요. 카드를 최대로 모으면 다른 카드가 대신 나와요.';
  $('odds').hidden = false;
}

// ---- wardrobe ----
let dressFam = 0;
let dressTab: Meta.CosKind = 'hat';
let dressKey = '';
function renderDress() {
  tabs('#dress', 'tab', dressTab);
  document.querySelectorAll<HTMLElement>('#dressFams button').forEach((bt, i) => {
    bt.classList.toggle('on', i === dressFam);
    (bt.firstElementChild as HTMLImageElement).src = pics[i];
  });
  $('dressPrev').innerHTML = `<img src="${pics[dressFam]}" alt="${FAMS[dressFam].name} 요정 미리보기">`;
  $('dressName').textContent = `${FAMS[dressFam].name} 요정`;
  const items = Meta.COSMETICS.filter((c) => c.kind === dressTab && (c.kind !== 'skin' || c.fam === dressFam));
  const equipped = dressTab === 'hat' ? save.hat[dressFam] : dressTab === 'skin' ? save.skin[dressFam] : save[dressTab];
  const none = `<button class="cos${equipped ? '' : ' on'}" data-equip="">
      <span class="cos-img none">기본</span><b>${{ fx: '기본 이펙트', hat: '없음', skin: '기본 스킨', theme: '딸기 체크' }[dressTab]}</b>
      <span class="cos-st">${equipped ? '장착' : '장착 중'}</span></button>`;
  if (dressKey !== (dressKey = `${dressFam}${dressTab}`)) $('dressGrid').scrollTop = 0;
  $('dressGrid').innerHTML = none + items.map((c) => {
    const owned = save.owned.includes(c.id), on = equipped === c.id;
    const img = c.kind === 'fx' || c.kind === 'theme'
      ? `<span class="cos-img ${c.kind} ${c.id}"></span>`
      : `<img class="cos-img" src="${portrait(dressFam, c.kind === 'hat' ? { skin: save.skin[dressFam], hat: c.id } : { skin: c.id, hat: save.hat[dressFam] }, 1)}" alt="">`;
    return `<button class="cos${on ? ' on' : ''}${owned ? ' owned' : ''}" data-cos="${c.id}">
      ${owned ? '' : Meta.priceOf(c) < c.price ? '<span class="ptag sale">오늘 30%</span>' : c.tag ? `<span class="ptag">${c.tag}</span>` : ''}${img}<b>${c.name}</b>
      <span class="cos-st">${on ? '장착 중' : owned ? '장착' : `<i class="gem"></i>${fmt(Meta.priceOf(c))}`}</span></button>`;
  }).join('');
  syncGems();
}
function equip(id: string) {
  const kind = Meta.cosById(id)?.kind ?? dressTab;
  if (kind === 'hat') save.hat[dressFam] = id || null;
  else if (kind === 'skin') save.skin[dressFam] = id || null;
  else save[kind] = id || null;
  Meta.store();
  sfx.pop(1.2);
  if (kind === 'theme') setTheme(save.theme);
  refreshPortraits();
  renderDress();
}
export function openDress() {
  renderDress();
  $('dress').hidden = false;
}

// ---- shop ----
function buy(c: Meta.Cos, after: () => void) {
  const price = Meta.priceOf(c);
  if (save.gems < price) {
    sfx.denied();
    confirmBox('보석이 부족해요', `${c.name}에는 보석 <b>${fmt(price)}</b>개가 필요해요.<br>지금 <b>${fmt(save.gems)}</b>개 있어요.<br><small>매일 미션, 출석, 레벨 업으로 모을 수 있어요.</small>`, '미션 보기', openQuest);
    return;
  }
  confirmBox(c.name, `보석 <b>${fmt(price)}</b>개로 구매할까요?<br><small>능력치에는 영향이 없는 꾸미기 아이템이에요.</small>`, '구매', () => {
    save.gems -= price;
    save.owned.push(c.id);
    Meta.store();
    sfx.win();
    after();
  });
}
const cosPic = (c: Meta.Cos) => (c.kind === 'fx' || c.kind === 'theme' ? `<span class="cos-img ${c.kind} ${c.id}"></span>` : `<img class="cos-img" src="${portrait(c.fam ?? 0, c.kind === 'hat' ? { skin: null, hat: c.id } : { skin: c.id, hat: null }, 1)}" alt="">`);
const KIND = { hat: '모자', skin: '스킨', fx: '이펙트', theme: '진열장' };
export function openShop() {
  const got = save.freeGem === Meta.today();
  $('shopBody').innerHTML = `
    <div class="q-card row free"><span class="gem-stack"><i class="gem"></i><i class="gem"></i><i class="gem"></i></span><div class="q-t"><b>오늘의 무료 보석</b><small>매일 한 번 받을 수 있어요</small></div>
      <button class="claim ${got ? 'done' : 'ready'}" id="freeBtn" ${got ? 'disabled' : ''}>${got ? '내일 또 와요' : `<i class="gem"></i>${Meta.FREE_GEMS}`}</button></div>
    <h3>오늘만 30% 할인</h3>
    <div class="deal-grid">${Meta.deals().map((c) => {
      const own = save.owned.includes(c.id);
      return `<button class="cos${own ? ' owned' : ''}" data-deal="${c.id}" ${own ? 'disabled' : ''}>${cosPic(c)}<b>${c.name}</b><small>${KIND[c.kind]}</small><span class="cos-st">${own ? '가지고 있어요' : `<s>${fmt(c.price)}</s> <i class="gem"></i>${fmt(Meta.priceOf(c))}`}</span></button>`;
    }).join('')}</div>
    <button class="claim wide" id="toDress">모든 꾸미기 보기</button>
    <h3>보석 모으는 법</h3>
    <div class="ways"><span><b>출석</b>7일이면 340개</span><span><b>오늘의 미션</b>하루 최대 75개</span><span><b>레벨 업</b>5레벨마다 100개</span></div>`;
  syncGems();
  $('shop').hidden = false;
}

// ---- missions ----
let questTab = 'day';
function rewardBtn(attrs: string, gems: number, state: 'ready' | 'wait' | 'done') {
  return `<button class="claim ${state}" ${attrs} ${state === 'ready' ? '' : 'disabled'}>${state === 'done' ? '받았어요' : `<i class="gem"></i>${gems}`}</button>`;
}
function renderQuest() {
  tabs('#quest', 'q', questTab);
  if (questTab === 'day') {
    const can = Meta.canAttend(), n = save.attend.n;
    const pos = can ? n % 7 : (n - 1) % 7;
    $('questBody').innerHTML = `
      <div class="q-card attend"><div class="q-h"><b>출석 선물</b><button class="claim ${can ? 'ready' : 'done'}" id="attendBtn" ${can ? '' : 'disabled'}>${can ? '오늘 선물 받기' : '내일 또 만나요'}</button></div>
        <div class="days">${Meta.ATTEND.map((g, i) => `<span class="${i < pos || (i === pos && !can) ? 'got' : i === pos ? 'now' : ''}"><small>${i + 1}일</small><i class="gem"></i><b>${g}</b></span>`).join('')}</div></div>
      ${Meta.missions().map((m, i) => {
        const p = Meta.missionProg(m), got = save.day.claimed.includes(i);
        return `<div class="q-card row"><span class="q-ico">${icon(m.icon)}</span><div class="q-t"><b>${m.text}</b><div class="bar"><i style="width:${(p / m.need) * 100}%"></i></div><small>${fmt(p)} / ${fmt(m.need)}</small></div>
          ${rewardBtn(`data-mission="${i}"`, m.gems, got ? 'done' : p >= m.need ? 'ready' : 'wait')}</div>`;
      }).join('')}
      <p class="note">미션은 매일 자정에 바뀌어요.</p>`;
  } else {
    $('questBody').innerHTML = Meta.ACHIEVEMENTS.map((a) => {
      const { i, done } = Meta.achTier(a), [need, gems] = a.tiers[i], v = Math.min(need, a.value());
      return `<div class="q-card row"><span class="q-ico t${done ? 3 : i}">${icon(a.icon)}</span><div class="q-t"><b>${a.name} <em>${'★'.repeat(done ? 3 : i)}${'☆'.repeat(done ? 0 : 3 - i)}</em></b><span class="q-d">${a.text(need)}</span><div class="bar"><i style="width:${(v / need) * 100}%"></i></div><small>${fmt(v)} / ${fmt(need)}</small></div>
        ${rewardBtn(`data-ach="${a.id}"`, gems, done ? 'done' : v >= need ? 'ready' : 'wait')}</div>`;
    }).join('');
  }
  syncGems();
}

function openQuest() {
  renderQuest();
  for (const id of ['shop', 'dress']) $(id).hidden = true;
  $('quest').hidden = false;
}

// ---- collection ----
let dexTab = 'fairy';
const skillText = ['한 방이 아주 센 거대 딸기를 던져요.', '주변 적에게 레몬을 연달아 쏴요.', '맞은 곳 주변을 꽁꽁 얼려요.', '하늘에서 초코 메테오를 떨어뜨려요.'];
export const setText2 = (f: number) => `${FAMS[f].name} ${SET_NEED[0]} · ${SET_NEED[1]}마리: ${SETS[f].stat} ${SETS[f].v.map((v) => `${v > 0 ? '+' : '-'}${Math.round(Math.abs(v) * 100)}%`).join(' · ')}`;
function renderDex() {
  tabs('#dex', 'd', dexTab);
  const enemies = Object.keys(ENEMIES) as EnemyKind[];
  $('dexN').textContent = `${save.seenFairy.length + save.seenEnemy.length} / ${FAMS.length * GRADES.length + enemies.length}`;
  const body = $('dexBody');
  body.scrollTop = 0;
  if (dexTab === 'fairy') {
    body.innerHTML = FAMS.map((f, i) => `<div class="q-card fam" style="--fc:${hex(f.color)}">
      <div class="q-h"><b>${f.name} 요정</b><span>${f.role}</span></div>
      <div class="grades">${GRADES.map((g, k) => {
        const seen = save.seenFairy.includes(`${i}${k}`);
        return `<span class="${seen ? '' : 'unseen'}" style="--gc:${k ? g.css : '#e9c9d3'}"><img src="${portrait(i, lookOf(i), k)}" alt=""><small>${k + 1}단계<br>${seen ? g.name : '???'}</small></span>`;
      }).join('')}</div>
      <p><em>${SKILLS[i].name}</em> ${skillText[i]}</p><p><em>세트</em> ${setText2(i)}</p></div>`).join('') +
      '<p class="note">레전더리는 2마리, 신화는 3마리로 세트에 계산돼요. 신화는 스킬을 1.6배 자주 써요.</p>';
  } else if (dexTab === 'enemy') {
    body.innerHTML = `<div class="foes">${enemies.map((k) => {
      const e = ENEMIES[k], seen = save.seenEnemy.includes(k);
      return `<div class="q-card foe${e.boss ? ' boss-c' : ''}${seen ? '' : ' unseen'}"><img src="${enemyPortrait(k)}" alt=""><b>${seen ? e.name : '???'}</b><p>${seen ? e.desc : '아직 만나지 못했어요.'}</p>${seen ? `<p class="tip">${e.tip}</p>` : ''}</div>`;
    }).join('')}</div>`;
  }
}

export function seeFairy(fam: Fam, grade: number) {
  const k = `${fam}${grade}`;
  if (!save.seenFairy.includes(k)) save.seenFairy.push(k);
}

export function wireMenus() {
  const on = (id: string, fn: () => void) => $(id).addEventListener('click', () => (sfx.tap(), fn()));
  syncGems();
  renderDiffs();
  on('dressBtn', openDress);
  on('shopBtn', openShop);
  on('gemTop', openShop);
  on('questBtn', openQuest);
  on('dexBtn', () => (renderDex(), ($('dex').hidden = false)));
  on('oddsClose', () => ($('odds').hidden = true));
  document.querySelectorAll<HTMLElement>('[data-close]').forEach((x) => x.addEventListener('click', () => ((x.closest('.overlay, .up-panel') as HTMLElement).hidden = true)));
  $('diffs').addEventListener('click', (ev) => {
    const bt = (ev.target as HTMLElement).closest<HTMLElement>('[data-diff]');
    if (!bt) return;
    const d = +bt.dataset.diff!;
    if (!Meta.unlocked(d)) {
      sfx.denied();
      $('startSub').textContent = `${DIFFS[d - 1].name}을 클리어하면 열려요`;
      return;
    }
    save.diff = d;
    Meta.store();
    sfx.pop(1 + d * 0.15);
    renderDiffs();
  });
  app.querySelectorAll<HTMLElement>('.tabs button').forEach((t) =>
    t.addEventListener('click', () => {
      sfx.tap();
      if (t.dataset.tab) ((dressTab = t.dataset.tab as Meta.CosKind), renderDress());
      if (t.dataset.q) ((questTab = t.dataset.q), renderQuest());
      if (t.dataset.d) ((dexTab = t.dataset.d), renderDex());
    }),
  );
  $('questBody').addEventListener('click', (ev) => {
    const bt = (ev.target as HTMLElement).closest<HTMLElement>('.claim');
    if (!bt) return;
    const got = bt.id === 'attendBtn' ? Meta.attend() : bt.dataset.mission ? Meta.claimMission(+bt.dataset.mission) : Meta.claimAch(bt.dataset.ach!);
    if (!got) return;
    sfx.card(2);
    renderQuest();
  });
  $('dressFams').innerHTML = FAMS.map((f, i) => `<button style="--fc:${hex(f.color)}" data-fam="${i}"><img src="${pics[i]}" alt="${f.name}"></button>`).join('');
  $('dressFams').addEventListener('click', (ev) => {
    const bt = (ev.target as HTMLElement).closest<HTMLElement>('[data-fam]');
    if (!bt) return;
    dressFam = +bt.dataset.fam!;
    sfx.tap();
    renderDress();
  });
  $('dressGrid').addEventListener('click', (ev) => {
    const bt = (ev.target as HTMLElement).closest<HTMLElement>('[data-cos], [data-equip]');
    if (!bt) return;
    if (bt.dataset.equip !== undefined) return equip('');
    const c = Meta.cosById(bt.dataset.cos!)!;
    if (save.owned.includes(c.id)) return equip(c.id);
    buy(c, () => equip(c.id));
  });
  $('shopBody').addEventListener('click', (ev) => {
    const bt = (ev.target as HTMLElement).closest('button');
    if (!bt) return;
    if (bt.id === 'freeBtn' && Meta.takeFree()) (sfx.card(2), openShop());
    else if (bt.id === 'toDress') (($('shop').hidden = true), openDress());
    else if (bt.dataset.deal) {
      const c = Meta.cosById(bt.dataset.deal)!;
      buy(c, () => (openShop(), confirmBox(`${c.name} 구매 완료`, '꾸미기에서 바로 입힐 수 있어요.', '꾸미러 가기', () => (($('shop').hidden = true), openDress()))));
    }
  });
  $('cfNo').addEventListener('click', () => ($('confirm').hidden = true));
  $('cfYes').addEventListener('click', () => {
    $('confirm').hidden = true;
    const fn = onConfirm;
    onConfirm = null;
    fn?.();
  });
}
