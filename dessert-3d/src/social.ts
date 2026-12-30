// Everything around the game: player profile, mailbox, news, weekly ranking, sharing a result, moving to another device.
import { bigPortrait, lookOf } from './actors';
import { DIFFS, FAMS } from './data';
import { $, app, fmt } from './dom';
import { confirmBox, pics, renderDiffs, syncGems, tabs } from './menus';
import * as Meta from './meta';
import { save } from './meta';
import * as Srv from './server';
import { sfx } from './sfx';

/** Names, titles and notices come from other people: never put them in the page as HTML. */
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const day = (iso: string) => {
  const d = new Date(iso);
  return `${d.getMonth() + 1}월 ${d.getDate()}일`;
};
const leftOf = (iso: string) => {
  const h = (new Date(iso).getTime() - Date.now()) / 36e5;
  return h > 24 ? `${Math.floor(h / 24)}일 남음` : `${Math.max(1, Math.floor(h))}시간 남음`;
};
const SAY: Record<string, string> = {
  offline: '서버에 연결하지 못했어요. 인터넷을 확인하고 다시 눌러 주세요.',
  too_many: '잠깐 쉬었다가 몇 분 뒤에 다시 해 주세요.',
  bad_nick: '한글, 영어, 숫자로 2~10자까지 쓸 수 있어요.',
  blocked_nick: '이 별명은 쓸 수 없어요. 다른 별명으로 정해 주세요.',
  not_found: '없는 코드예요. 글자를 다시 확인해 주세요.',
  used: '이미 사용한 쿠폰이에요.',
  expired: '사용 기간이 끝난 쿠폰이에요.',
  sold_out: '준비한 수량이 모두 나갔어요.',
  gone: '받을 수 있는 기간이 지났어요.',
  bad_key: '이 기록은 다른 기기로 옮겨졌어요.',
};
const say = (e: unknown) => SAY[(e as Error).message] ?? SAY.offline;

let toastT = 0;
export function toast(text: string) {
  const el = $('toast');
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toastT);
  toastT = window.setTimeout(() => (el.hidden = true), 2600);
}
/** One reward box for mails, coupons and free gifts. */
function rewarded(got: { gems: number; items: string[] }) {
  const parts = [got.gems ? `보석 ${fmt(got.gems)}개` : '', ...got.items].filter(Boolean);
  if (!parts.length) return;
  sfx.card(2);
  toast(`${parts.join(', ')} 받았어요!`);
  syncGems();
}
/** Runs a server call from a button: locks it meanwhile and explains a failure. */
async function run(btn: HTMLButtonElement | null, fn: () => Promise<void>, err?: HTMLElement) {
  if (btn) btn.disabled = true;
  if (err) err.textContent = '';
  try {
    await fn();
  } catch (e) {
    sfx.denied();
    if (err) err.textContent = say(e);
    else toast(say(e));
  } finally {
    if (btn) btn.disabled = false;
  }
}
const offline = (id: string) => `<div class="no-data"><b>서버에 연결하지 못했어요</b><p>인터넷을 확인하고 다시 시도해 주세요.<br>혼자 하기와 AI 대결은 그대로 할 수 있어요.</p><button class="claim" data-retry="${id}">다시 시도</button></div>`;
const loading = '<div class="no-data"><span class="f-spin"></span></div>';

// ---- lobby chip, dots, event ribbon, maintenance ----
export function syncSocial() {
  const { lv, left, need } = Meta.level();
  $('chipNick').textContent = Srv.account?.nick || '별명 정하기';
  $('chipLv').textContent = `Lv.${lv}`;
  $('chipBar').style.width = `${(left / need) * 100}%`;
  ($('chipFace') as HTMLImageElement).src = pics[0];
  $('mailDot').hidden = !Srv.mails.some((m) => !save.gotMail.includes(m.id));
  $('newsDot').hidden = !Srv.notices.some((n) => n.id > save.seenNotice);
  $('event').hidden = Meta.event.mul <= 1;
  $('eventName').textContent = Meta.event.name;
  $('shopDot').hidden = save.freeGem === Meta.today();
  const mt = Srv.config.maintenance;
  $('maint').hidden = !mt?.on && !Srv.moved;
  $('maintTitle').textContent = Srv.moved ? '다른 기기에서 이어하고 있어요' : '잠시 점검하고 있어요';
  $('maintText').textContent = Srv.moved ? '이 기기에서 새로 시작하거나, 이어하기 코드로 다시 가져올 수 있어요.' : mt?.text || '더 좋은 모습으로 곧 돌아올게요.';
  $('maintBtn').textContent = Srv.moved ? '새로 시작하기' : '다시 확인하기';
}

// ---- profile ----
function renderProfile() {
  const { lv, left, need } = Meta.level(), a = Srv.account;
  const next = lv + 1;
  $('profileBody').innerHTML = `
    <div class="pf-top"><img src="${bigPortrait(0, lookOf(0), 1)}" alt=""><div>
      <span class="pf-title">${Meta.titleOf(lv)}</span>
      <b class="pf-nick">${esc(a?.nick || '별명을 정해 주세요')}</b>
      <div class="bar"><i style="width:${(left / need) * 100}%"></i></div>
      <small>Lv.${lv} · 다음 레벨까지 ${fmt(need - left)} · 선물 <i class="gem"></i>${Meta.levelGems(next)}</small></div></div>
    <form class="q-card pf-form" id="nickForm"><label for="nickIn">별명</label>
      <div class="line"><input id="nickIn" maxlength="10" autocomplete="off" value="${esc(a?.nick ?? '')}" placeholder="2~10자" /><button class="claim ready still">${a?.nick ? '바꾸기' : '정하기'}</button></div>
      <p class="f-err" id="nickErr" role="alert"></p><p class="q-d">랭킹과 친구 대결에 보여요. 실명이나 전화번호는 쓰지 마세요.</p></form>
    <div class="pf-stats">${([['게임', save.runs], ['대결 승리', save.vsWins], ['최고 점수', save.scores[0]?.score ?? 0], ['도감', save.seenFairy.length + save.seenEnemy.length]] as const).map(([k, v]) => `<div><span>${k}</span><b>${fmt(v)}</b></div>`).join('')}</div>
    <div class="q-card pf-move"><b>다른 기기에서 이어하기</b>
      <p class="q-d">코드를 만들어 새 기기에 넣으면 기록이 그대로 옮겨져요. 코드는 24시간 동안 한 번만 쓸 수 있어요.</p>
      <div class="f-code" id="moveCode" hidden><b></b><button class="f-copy" id="moveCopy" type="button">복사</button></div>
      <div class="row2"><button class="claim" id="moveMake">코드 만들기</button><button class="claim" id="moveTake">코드 넣기</button></div>
      <form class="line" id="moveForm" hidden><input id="moveIn" maxlength="14" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-label="이어하기 코드" placeholder="ABCD-EFGH-JKLM" /><button class="claim ready still">가져오기</button></form>
      <p class="f-err" id="moveErr" role="alert"></p></div>
    <p class="note">${a ? `내 번호 <button class="link" id="codeCopy">${a.code.slice(0, 4)}-${a.code.slice(4)}</button> 문의할 때 알려 주세요.` : ''}</p>
    <p class="note"><a href="./terms/">이용 안내와 개인정보</a><button class="link" id="wipe">기록 모두 지우기</button></p>`;
}
function openProfile() {
  renderProfile();
  $('profile').hidden = false;
  if (!Srv.account) Srv.join().then(() => !$('profile').hidden && document.activeElement?.id !== 'nickIn' && renderProfile()).catch(() => {});
}
const copy = (text: string) => navigator.clipboard?.writeText(text).then(() => toast('복사했어요'), () => toast('길게 눌러 복사해 주세요'));

// ---- mailbox ----
function renderMail() {
  const fresh = Srv.mails.filter((m) => !save.gotMail.includes(m.id)), old = Srv.mails.filter((m) => save.gotMail.includes(m.id));
  const prize = (r: Srv.Reward) => [r.gems ? `<i class="gem"></i>${fmt(r.gems)}` : '', ...r.items.map((i) => esc(Meta.cosById(i)?.name ?? ''))].filter(Boolean).join(' + ');
  $('mailBody').innerHTML = `
    ${fresh.length > 1 ? '<button class="claim ready still wide" id="mailAll">모두 받기</button>' : ''}
    ${[...fresh, ...old].map((m) => {
      const got = save.gotMail.includes(m.id);
      return `<div class="q-card row${got ? ' read' : ''}"><div class="q-t"><b>${esc(m.title)}</b>${m.body ? `<span class="q-d">${esc(m.body)}</span>` : ''}<small>${day(m.at)} · ${leftOf(m.until)}</small></div>
        <button class="claim ${got ? 'done' : 'ready still'}" data-mail="${m.id}" ${got ? 'disabled' : ''}>${got ? '받았어요' : prize(m.reward) || '확인'}</button></div>`;
    }).join('') || (Srv.online ? '<div class="no-data"><b>우편함이 비어 있어요</b><p>이벤트 선물과 랭킹 보상이 여기로 와요.</p></div>' : offline('mail'))}
    <form class="q-card pf-form" id="couponForm"><label for="couponIn">쿠폰 코드</label>
      <div class="line"><input id="couponIn" maxlength="20" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="받은 코드를 넣어 주세요" /><button class="claim ready still">받기</button></div>
      <p class="f-err" id="couponErr" role="alert"></p></form>`;
}
async function openMail() {
  $('mail').hidden = false;
  $('mailBody').innerHTML = loading;
  try {
    await Srv.join();
    await Srv.refresh();
  } catch {
    /* shown as offline */
  }
  renderMail();
}

// ---- news ----
function openNews() {
  $('newsBody').innerHTML = Srv.notices.map((n) => `<article class="q-card news"><header><span class="n-tag">${esc(n.tag)}</span><small>${day(n.at)}</small></header><b>${esc(n.title)}</b><p>${esc(n.body).replace(/\n/g, '<br>')}</p>${/^https:\/\//.test(n.link) ? `<a class="claim" href="${esc(n.link)}" target="_blank" rel="noopener">자세히 보기</a>` : ''}</article>`).join('')
    || (Srv.online ? '<div class="no-data"><b>새 소식이 없어요</b><p>업데이트와 이벤트가 생기면 여기에 알려 드릴게요.</p></div>' : offline('news'));
  save.seenNotice = Math.max(save.seenNotice, ...Srv.notices.map((n) => n.id));
  Meta.store();
  syncSocial();
  $('news').hidden = false;
}

// ---- ranking ----
let rankTab = 'now', rankSeq = 0;
async function renderRank() {
  tabs('#rank', 'r', rankTab);
  const body = $('rankBody'), foot = $('rankMine'), my = ++rankSeq;
  foot.hidden = true;
  body.scrollTop = 0;
  if (rankTab === 'mine') {
    body.innerHTML = save.scores.length
      ? save.scores.map((s, i) => `<div class="q-card row rank r${i + 1}"><span class="q-ico"><b>${i + 1}</b></span><div class="q-t"><b>${fmt(s.score)}점</b><small>${DIFFS[s.diff].name} · 웨이브 ${s.wave} · ${s.date}</small></div></div>`).join('')
      : '<div class="no-data"><b>아직 기록이 없어요</b><p>한 판을 끝내면 점수가 여기에 남아요.</p></div>';
    return;
  }
  body.innerHTML = loading;
  let r: Srv.Ranks;
  try {
    r = await Srv.ranks(rankTab === 'last');
  } catch {
    if (my === rankSeq) body.innerHTML = offline('rank');
    return;
  }
  if (my !== rankSeq) return;
  const p = Srv.config.prize;
  const info = rankTab === 'now' ? `<p class="note">혼자 하기 최고 점수로 겨뤄요. 월요일 0시에 새로 시작해요.</p>${p ? `<div class="prizes">${([['1위', p.g1], ['2~3위', p.g3], ['4~10위', p.g10], ['11~50위', p.g50]] as const).map(([k, g]) => `<span>${k}<b><i class="gem"></i>${fmt(+g || 0)}</b></span>`).join('')}</div>` : ''}` : '';
  const row = (t: { nick: string; score: number; wave: number; diff?: number; level?: number; me?: boolean }, i: number) =>
    `<div class="q-card row rank r${i}${t.me ? ' me' : ''}"><span class="q-ico"><b>${i}</b></span><div class="q-t"><b>${esc(t.nick)}</b><small>${t.level ? `Lv.${t.level} · ` : ''}${t.diff === undefined ? '' : `${DIFFS[t.diff]?.name ?? ''} · `}웨이브 ${t.wave}</small></div><strong>${fmt(t.score)}</strong></div>`;
  body.innerHTML = info + (r.top.map((t, i) => row(t, i + 1)).join('') || `<div class="no-data"><b>${rankTab === 'now' ? '이번 주 첫 1위를 노려 보세요' : '지난주 기록이 없어요'}</b><p>${rankTab === 'now' ? '혼자 하기를 한 판 끝내면 이름이 올라가요.' : '이번 주 랭킹에 도전해 보세요.'}</p></div>`);
  if (!Srv.account?.nick) {
    foot.innerHTML = '<div class="q-card row"><div class="q-t"><b>별명을 정하면 랭킹에 올라가요</b></div><button class="claim ready still" id="rankNick">정하기</button></div>';
    foot.hidden = false;
  } else if (r.mine && r.mine.rank > 5) {
    foot.innerHTML = row({ nick: Srv.account.nick, score: r.mine.score, wave: r.mine.wave, me: true }, r.mine.rank);
    foot.hidden = false;
  }
}
function openRank() {
  $('rank').hidden = false;
  void renderRank();
}

// ---- after a game: experience, ranking, level up ----
/** Returns the line shown on the result card. */
export function finishRun(mode: 'solo' | 'vs' | 'pvp', xp: number, score = 0, wave = 1, diff = 0) {
  const up = Meta.addXp(xp);
  Meta.store();
  void Srv.ran(mode, score, wave, diff).then((ok) => {
    if (ok && mode === 'solo') $('overSub').textContent = `${DIFFS[diff].name} · 웨이브 ${wave} · 랭킹 등록 완료`;
  }, () => {});
  syncSocial();
  const lv = Meta.level();
  $('overXp').innerHTML = `<b>Lv.${lv.lv}</b><div class="bar"><i style="width:${(lv.left / lv.need) * 100}%"></i></div><span>+${fmt(xp)}</span>`;
  $('overLv').hidden = !up.up;
  if (up.up) $('overLv').innerHTML = `Lv.${up.lv} ${Meta.titleOf(up.lv)} 달성! <i class="gem"></i>+${up.gems}`;
}

// ---- share card ----
const img = (src: string) => new Promise<HTMLImageElement>((ok, no) => {
  const i = new Image();
  i.onload = () => ok(i);
  i.onerror = no;
  i.src = src;
});
export interface ShareInfo { title: string; big: string; unit: string; line: string; fam: number; grade: number }
async function shareCard(o: ShareInfo) {
  const c = document.createElement('canvas'), g = c.getContext('2d')!;
  c.width = 1080;
  c.height = 1350;
  const text = (s: string, y: number, size: number, fill: string, stroke = 0) => {
    g.font = `${size}px Jua`;
    g.textAlign = 'center';
    g.lineJoin = 'round';
    if (stroke) {
      g.lineWidth = stroke;
      g.strokeStyle = '#6b4a3c';
      g.strokeText(s, 540, y);
    }
    g.fillStyle = fill;
    g.fillText(s, 540, y);
  };
  g.fillStyle = '#ffe3e8';
  g.fillRect(0, 0, 1080, 1350);
  g.fillStyle = '#ffd3dc'; // gingham tablecloth, like the board
  for (let x = 0; x < 1080; x += 180) g.fillRect(x, 0, 90, 1350);
  g.globalAlpha = 0.6;
  for (let y = 0; y < 1350; y += 180) g.fillRect(0, y, 1080, 90);
  g.globalAlpha = 1;
  g.fillStyle = '#fffaf0';
  g.strokeStyle = '#6b4a3c';
  g.lineWidth = 12;
  g.beginPath();
  g.roundRect(70, 70, 940, 1210, 80);
  g.fill();
  g.stroke();
  text('말랑 디저트 수비대', 205, 78, '#ffa3b3', 20);
  text(o.title, 310, 52, '#6b4a3c');
  g.fillStyle = '#e6f6d8';
  g.beginPath();
  g.ellipse(540, 800, 330, 60, 0, 0, 7);
  g.fill();
  const [hero, ...rest] = await Promise.all([img(bigPortrait(o.fam, lookOf(o.fam), o.grade)), ...FAMS.map((_, f) => f).filter((f) => f !== o.fam).map((f) => img(pics[f]))]);
  rest.slice(0, 2).forEach((im, i) => g.drawImage(im, [110, 740][i], 600, 230, 230));
  g.drawImage(hero, 240, 285, 600, 600);
  text(o.big, 1010, 170, '#ffc93a', 30);
  text(o.unit, 1090, 46, '#9a7a68');
  text(o.line, 1180, 46, '#6b4a3c');
  text(location.host + location.pathname.replace(/\/(index\.html)?$/, ''), 1245, 32, '#b3958a');
  return new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('blob'))), 'image/png'));
}
let shareInfo: ShareInfo | null = null;
export const setShare = (o: ShareInfo) => (shareInfo = o);
async function share() {
  if (!shareInfo) return;
  const file = new File([await shareCard(shareInfo)], '말랑디저트수비대.png', { type: 'image/png' });
  const data = { files: [file], text: `${shareInfo.big}${shareInfo.unit}! 말랑 디저트 수비대 같이 할래?\n${location.origin}${location.pathname}` };
  if (navigator.canShare?.(data)) {
    await navigator.share(data).catch(() => {});
    return;
  }
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: file.name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  toast('이미지를 저장했어요');
}

// ---- add to home screen ----
let installEv: (Event & { prompt: () => Promise<void> }) | null = null;
export const canInstall = () => !matchMedia('(display-mode: standalone)').matches && (!!installEv || /iphone|ipad/i.test(navigator.userAgent));
export function install() {
  if (installEv) void installEv.prompt();
  else confirmBox('홈 화면에 추가', '아래쪽 <b>공유</b> 버튼을 누르고<br><b>홈 화면에 추가</b>를 선택하면<br>앱처럼 바로 열 수 있어요.', '알겠어요', () => {});
}

export function wireSocial() {
  const on = (id: string, fn: () => void) => $(id).addEventListener('click', () => (sfx.tap(), fn()));
  on('profileBtn', openProfile);
  on('mailBtn', () => void openMail());
  on('newsBtn', openNews);
  on('rankBtn', openRank);
  on('event', openNews);
  on('shareBtn', () => void run($('shareBtn') as HTMLButtonElement, share));
  on('maintBtn', () => {
    if (Srv.moved) {
      Srv.forgetHere();
      Meta.replace(null);
    }
    location.reload();
  });
  $('rank').querySelectorAll<HTMLElement>('.tabs button').forEach((t) => t.addEventListener('click', () => ((rankTab = t.dataset.r!), void renderRank())));
  app.addEventListener('click', (ev) => {
    const bt = (ev.target as HTMLElement).closest('button');
    if (!bt) return;
    const id = bt.id, retry = bt.dataset.retry;
    if (bt.dataset.mail) {
      const m = Srv.mails.find((x) => x.id === +bt.dataset.mail!)!;
      void run(bt, async () => (rewarded(await Srv.claim(m)), renderMail()));
    } else if (id === 'mailAll') {
      void run(bt, async () => {
        const sum = { gems: 0, items: [] as string[] };
        for (const m of Srv.mails.filter((x) => !save.gotMail.includes(x.id))) {
          const g = await Srv.claim(m).catch((e) => (m.claimed ? null : Promise.reject(e)));
          if (g) (sum.gems += g.gems), sum.items.push(...g.items);
        }
        rewarded(sum);
        renderMail();
      });
    } else if (id === 'rankNick') openProfile();
    else if (id === 'codeCopy') void copy(bt.textContent!);
    else if (id === 'moveCopy') void copy($('moveCode').querySelector('b')!.textContent!);
    else if (id === 'moveTake') {
      $('moveForm').hidden = false;
      $('moveIn').focus();
    } else if (id === 'moveMake')
      void run(bt, async () => {
        const c = await Srv.makeTransfer();
        $('moveCode').querySelector('b')!.textContent = c.match(/.{4}/g)!.join('-');
        $('moveCode').hidden = false;
      }, $('moveErr'));
    else if (id === 'wipe')
      confirmBox('기록을 모두 지울까요?', '레벨, 보석, 꾸미기, 랭킹이 모두 사라지고<br><b>되돌릴 수 없어요.</b>', '모두 지우기', () => void run(null, Srv.deleteAll));
    else if (retry === 'mail') void openMail();
    else if (retry === 'rank') void renderRank();
    else if (retry === 'news') void Srv.refresh().catch(() => {}).then(openNews);
  });
  app.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const f = ev.target as HTMLFormElement, bt = f.querySelector('button');
    if (f.id === 'nickForm') void run(bt, async () => {
      await Srv.setNick(($('nickIn') as HTMLInputElement).value.trim());
      sfx.reveal(1);
      toast('별명을 정했어요');
      renderProfile();
      if (!$('rank').hidden) void renderRank();
    }, $('nickErr'));
    else if (f.id === 'couponForm') void run(bt, async () => {
      const code = ($('couponIn') as HTMLInputElement).value.trim();
      if (!code) throw new Error('not_found');
      rewarded(await Srv.coupon(code));
      renderMail();
    }, $('couponErr'));
    else if (f.id === 'moveForm') {
      const code = ($('moveIn') as HTMLInputElement).value;
      confirmBox('기록을 가져올까요?', '이 기기의 지금 기록은 사라지고<br>코드의 기록으로 바뀌어요.', '가져오기', () => void run(bt, () => Srv.takeTransfer(code), $('moveErr')));
    }
  });
  addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    installEv = e as typeof installEv;
  });
  Meta.whenStored(() => Srv.pushSoon());
  Srv.onServer(() => (syncSocial(), syncGems(), renderDiffs()));
  syncSocial();
  const check = () => void Srv.refresh().catch(() => {});
  check();
  let last = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) void Srv.push().catch(() => {});
    else if (Date.now() - last > 6e5) (last = Date.now()), check();
  });
}
