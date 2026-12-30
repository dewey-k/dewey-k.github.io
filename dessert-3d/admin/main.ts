// Admin screen for 말랑 디저트 수비대 and 심심월드. This page only shows and asks: who may do what is decided
// by the adm_* functions in the database, so opening this page without an admin account gives nothing.
import './style.css';
import { createClient } from '@supabase/supabase-js';
import { SB_KEY, SB_URL } from '../src/config';
import { DIFFS } from '../src/data';
import { COSMETICS, cosById } from '../src/meta';
import { $, Raw, ago, ask, bars, codeOf, html, num, put, toast, when, wireTips } from './ui';

const root = $('#root');
// The session lives in this tab only: closing it signs out, and other pages on this address cannot read it.
const sb = createClient(SB_URL, SB_KEY, { auth: { storage: sessionStorage, persistSession: true, detectSessionInUrl: false } });

type App = 'dessert' | 'simsim';
interface Reward { gems: number; items: string[]; tickets: number }
let me: { name: string; role: 'owner' | 'operator' } | null = null;
const owner = () => me?.role === 'owner';
const APP: Record<App, string> = { dessert: '디저트 수비대', simsim: '심심월드' };
const RIDES: Record<string, string> = {
  'ai-coworker': 'AI 업무 스타일 테스트', 'customer-hero': '고객 응대 유형 테스트', 'company-match': '직장 성향 테스트', 'idol-debut': '아이돌 포지션 테스트', 'love-winter-snack': '겨울 간식 연인 테스트', 'year-end-2026': '2026 연말정산', 'past-life': '나의 전생 프로필', 'profile-card': '프로필 카드 만들기',
  'balance-life': '인생 밸런스 게임', 'balance-love': '연애 밸런스 게임', 'friend-quiz': '친구 퀴즈', reaction: '번쩍 반응 속도', ten: '딱 10초', odd: '다른 젤리 찾기', memory: '친구 짝 맞추기', shade: '명암 큐브', fence: '울타리 땅따먹기', 'one-more': '한 장 더?', 'chip-omok': '칩 오목',
};
/** Made but not released yet: named here so their numbers read well the day they go live. */
const SOON: Record<string, string> = {
  'side-quest': '사이드 프로젝트 유형 테스트', 'dream-team': '서비스 팀 직무 테스트', 'balance-work': '직장인 밸런스 게임', 'customer-me': '고객 유형 테스트', deadline: '일정 관리 유형 테스트', meeting: '회의 유형 테스트', 'work-battery': '직장인 에너지 테스트', 'work-chat': '직장인 말투 테스트', today: '오늘의 캡슐',
};
const rideName = (id: string) => {
  const name = { ...SOON, ...RIDES }[id.replace(/-online$/, '')];
  return name ? name + (id.endsWith('-online') ? ' (친구 방)' : '') : id;
};

const SAY: Record<string, string> = {
  not_admin: '관리자로 등록되지 않은 계정이에요.', owner_only: '대표 관리자만 할 수 있어요.', over_limit: '직원 계정은 한 번에 보석 5,000개까지 보낼 수 있어요.',
  not_found: '찾을 수 없어요. 번호나 이메일을 다시 확인해 주세요.', bad_input: '빈칸이나 숫자 범위를 다시 확인해 주세요.', bad_reward: '보상 숫자를 확인해 주세요. 보석은 100,000개까지 보낼 수 있어요.',
  exists: '이미 있는 쿠폰 코드예요. 다른 코드를 써 주세요.', already_paid: '지난주 보상은 이미 보냈어요.', not_self: '내 계정은 여기서 뺄 수 없어요.', mfa_required: '2단계 인증 번호가 필요해요.',
};
async function rpc<T>(fn: string, args: object = {}): Promise<T> {
  const { data, error } = await sb.rpc(fn, args);
  if (error) {
    if (error.message === 'mfa_required') void begin();
    throw new Error(SAY[error.message] ?? '서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.');
  }
  return data as T;
}
/** Runs an action from a button or form: locked while working, result said in words. */
async function act(from: HTMLElement, fn: () => Promise<string | void>) {
  const btn = from instanceof HTMLFormElement ? $<HTMLButtonElement>('button:not([type=button])', from) : (from as HTMLButtonElement);
  btn.disabled = true;
  try {
    const said = await fn();
    if (said) toast(said);
  } catch (e) {
    toast((e as Error).message, true);
  } finally {
    btn.disabled = false;
  }
}
const val = (f: HTMLFormElement, name: string) => String(new FormData(f).get(name) ?? '').trim();
const int = (f: HTMLFormElement, name: string) => Math.floor(Number(val(f, name))) || 0;
const rewardText = (r: Reward) => [r.gems ? `보석 ${num(r.gems)}개` : '', ...(r.items ?? []).map((i) => cosById(i)?.name ?? i), r.tickets ? `캡슐 뽑기권 ${r.tickets}장` : ''].filter(Boolean).join(', ') || '보상 없음';
const empty = (title: string, body: string) => html`<div class="empty"><b>${title}</b><p>${body}</p></div>`;

// ----------------------------------------------------------------------------- sign in
function gate(body: Raw) {
  put(root, html`<main class="gate"><p class="brand"><i></i><i></i>운영실</p>${body}</main>`);
  $<HTMLInputElement>('input', root)?.focus();
}
async function begin() {
  me = null;
  const { data } = await sb.auth.getSession();
  if (!data.session) return signIn();
  const { data: lv } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
  if (lv?.nextLevel === 'aal2' && lv.currentLevel !== 'aal2') return secondStep();
  try {
    me = await rpc('adm_me');
  } catch (e) {
    gate(html`<h1>들어갈 수 없어요</h1><p>${(e as Error).message}</p><button class="main" id="out">다른 계정으로 로그인</button>`);
    $('#out').onclick = leave;
    return;
  }
  shell();
}
async function leave() {
  await sb.auth.signOut();
  me = null;
  signIn();
}
function signIn(note = '') {
  gate(html`<h1>로그인</h1>${note ? html`<p>${note}</p>` : ''}<form id="f"><label>이메일<input name="email" type="email" autocomplete="username" required /></label><label>비밀번호<input name="pw" type="password" autocomplete="current-password" required /></label><p class="err" role="alert"></p><button class="main">로그인</button></form>`);
  const f = $<HTMLFormElement>('#f');
  f.onsubmit = async (ev) => {
    ev.preventDefault();
    const b = $<HTMLButtonElement>('button', f);
    b.disabled = true;
    const { error } = await sb.auth.signInWithPassword({ email: val(f, 'email'), password: String(new FormData(f).get('pw')) });
    b.disabled = false;
    if (error) $('.err', f).textContent = error.code === 'invalid_credentials' ? '이메일이나 비밀번호가 맞지 않아요.' : '로그인하지 못했어요. 잠시 후 다시 시도해 주세요.';
    else void begin();
  };
}
async function secondStep() {
  const { data } = await sb.auth.mfa.listFactors(), id = data?.totp[0]?.id;
  gate(html`<h1>인증 번호</h1><p>인증 앱에 보이는 6자리 숫자를 넣어 주세요.</p><form id="f"><label>인증 번호<input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required /></label><p class="err" role="alert"></p><button class="main">확인</button><button type="button" id="out">다른 계정으로 로그인</button></form>`);
  $('#out').onclick = leave;
  const f = $<HTMLFormElement>('#f');
  f.onsubmit = async (ev) => {
    ev.preventDefault();
    const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: id!, code: val(f, 'code') });
    if (error) $('.err', f).textContent = '번호가 맞지 않아요. 새 번호로 다시 넣어 주세요.';
    else void begin();
  };
}
// left open on a desk: sign out after 30 idle minutes
let idle = Date.now();
for (const e of ['pointerdown', 'keydown']) addEventListener(e, () => (idle = Date.now()));
setInterval(() => {
  if (me && Date.now() - idle > 18e5) void sb.auth.signOut().then(() => ((me = null), signIn('30분 동안 쓰지 않아서 로그아웃했어요.')));
}, 30000);

// ----------------------------------------------------------------------------- frame
const PAGES: { id: string; name: string; open: (el: HTMLElement) => Promise<void>; owner?: boolean }[] = [
  { id: 'today', name: '오늘', open: pageToday },
  { id: 'gift', name: '선물', open: pageGift },
  { id: 'coupon', name: '쿠폰', open: pageCoupon },
  { id: 'news', name: '소식', open: pageNews },
  { id: 'people', name: '이용자', open: pagePeople },
  { id: 'rank', name: '랭킹', open: pageRank },
  { id: 'setting', name: '설정', open: pageSetting },
  { id: 'log', name: '기록', open: pageLog },
];
let seq = 0;
function shell() {
  put(root, html`<header class="top"><p class="brand"><i></i><i></i>운영실</p><nav>${PAGES.map((p) => html`<a href="#${p.id}">${p.name}</a>`)}</nav><div class="who"><span>${me!.name} <small>${owner() ? '대표' : '직원'}</small></span><button id="out">로그아웃</button></div></header><main class="page" id="page"></main>`);
  $('#out').onclick = leave;
  wireTips(root);
  void go();
}
async function go() {
  if (!me) return;
  const [id] = location.hash.slice(1).split('/'), p = PAGES.find((x) => x.id === id) ?? PAGES[0], my = ++seq;
  root.querySelectorAll('nav a').forEach((a) => a.toggleAttribute('aria-current', a.getAttribute('href') === `#${p.id}`));
  const fresh = document.createElement('div');
  put($('#page'), html`<h1>${p.name}</h1><p class="wait">불러오는 중이에요</p>`);
  try {
    await p.open(fresh);
    if (my === seq) $('#page').replaceChildren(fresh);
  } catch (e) {
    if (my !== seq || !me) return;
    put($('#page'), html`<h1>${p.name}</h1><div class="empty"><b>불러오지 못했어요</b><p>${(e as Error).message}</p><button id="again">다시 불러오기</button></div>`);
    $('#again').onclick = go;
  }
}
addEventListener('hashchange', () => (scrollTo(0, 0), void go()));

// ----------------------------------------------------------------------------- today
interface Dash { players: number; week: number; days: { day: string; dau: number; new: number; runs: number; start: number; done: number; share: number }[]; modes: Record<string, number>; tests: { id: string; start: number | null; done: number | null; share: number | null }[] }
async function pageToday(el: HTMLElement) {
  const d = await rpc<Dash>('adm_dashboard'), t = d.days[13], y = d.days[12];
  const fig = (name: string, n: number, sub: string) => html`<div><dt>${name}</dt><dd>${num(n)}</dd><small>${sub}</small></div>`;
  const line = (k: 'dau' | 'runs' | 'start' | 'new') => d.days.map((x) => ({ day: x.day, n: Number(x[k]) }));
  const m = d.modes, all = Object.values(m).reduce((a, b) => a + Number(b), 0) || 1;
  put(el, html`<h1>오늘</h1>
    <section class="svc dessert"><h2>${APP.dessert}</h2>
      <dl class="figs">${fig('온 사람', t.dau, `어제 ${num(y.dau)}`)}${fig('새 이용자', t.new, `모두 ${num(d.players)}명`)}${fig('끝낸 게임', t.runs, `어제 ${num(y.runs)}`)}${fig('최근 7일', d.week, '한 번이라도 온 사람')}</dl>
      <div class="charts">${bars('온 사람', '하루에 한 번만 세요', line('dau'), 'dessert')}${bars('끝낸 게임', `7일 비율: 혼자 ${Math.round((Number(m.solo ?? 0) / all) * 100)}%, AI 대결 ${Math.round((Number(m.vs ?? 0) / all) * 100)}%, 친구 ${Math.round((Number(m.pvp ?? 0) / all) * 100)}%`, line('runs'), 'dessert')}</div></section>
    <section class="svc simsim"><h2>${APP.simsim}</h2>
      <dl class="figs">${fig('시작', t.start, `어제 ${num(y.start)}`)}${fig('끝까지', t.done, t.start ? `시작한 것의 ${Math.min(100, Math.round((t.done / t.start) * 100))}%` : '아직 없음')}${fig('공유', t.share, `어제 ${num(y.share)}`)}</dl>
      <div class="charts">${bars('시작한 놀이', '테스트와 게임을 모두 더했어요', line('start'), 'simsim')}
        <div class="tbl"><h3>7일 동안 인기 순위</h3>${d.tests.length ? html`<table><thead><tr><th>놀이</th><th class="n">시작</th><th class="n">끝까지</th><th class="n">공유</th></tr></thead><tbody>${d.tests.slice(0, 10).map((x) => html`<tr><td>${rideName(x.id)}</td><td class="n">${num(x.start)}</td><td class="n">${x.start ? `${Math.min(100, Math.round((Number(x.done) / x.start) * 100))}%` : '-'}</td><td class="n">${num(x.share)}</td></tr>`)}</tbody></table>` : empty('아직 숫자가 없어요', '방문이 생기면 여기에 쌓여요.')}</div></div></section>`);
}

// ----------------------------------------------------------------------------- gifts
interface Player { id: string; code: string; nick: string; level: number; gems: number; runs: number; banned: boolean; seen: string; created: string }
interface MailRow { id: number; to: string | null; nick: string | null; title: string; body: string; reward: Reward; at: string; until: string; claims: number }
const itemPicker = () => html`<fieldset class="items"><legend>꾸미기 (안 골라도 돼요)</legend>${([['hat', '모자'], ['skin', '스킨'], ['fx', '이펙트'], ['theme', '진열장']] as const).map(([k, n]) => html`<div><span>${n}</span>${COSMETICS.filter((c) => c.kind === k).map((c) => html`<label><input type="checkbox" name="item" value="${c.id}" /><span>${c.name}</span></label>`)}</div>`)}</fieldset>`;
const rewardOf = (f: HTMLFormElement): Reward => ({ gems: int(f, 'gems'), items: new FormData(f).getAll('item').map(String), tickets: int(f, 'tickets') });
async function pageGift(el: HTMLElement) {
  const to = location.hash.split('/')[1] ?? '', mails = await rpc<MailRow[]>('adm_mails');
  put(el, html`<h1>선물</h1><p class="lead">디저트 수비대 우편함으로 보내요. 이용자가 우편함에서 받기를 누르면 들어가요.</p>
    <form id="f" class="form">
      <fieldset class="seg"><legend>받는 사람</legend><label><input type="radio" name="who" value="one" checked /><span>한 명</span></label><label><input type="radio" name="who" value="all" /><span>모두에게</span></label></fieldset>
      <label id="toBox">이용자 번호<input name="code" value="${to}" placeholder="ABCD-2345" autocomplete="off" /><small id="toName">이용자의 내 프로필 아래쪽에 있는 번호예요.</small></label>
      <div class="two"><label>제목<input name="title" maxlength="40" required placeholder="예) 점검 보상" /></label><label>보석<input name="gems" type="number" min="0" max="${owner() ? 100000 : 5000}" step="10" value="100" inputmode="numeric" /></label></div>
      <label>전할 말 (안 써도 돼요)<textarea name="body" maxlength="300" rows="3"></textarea></label>
      ${itemPicker()}
      <label class="short">받을 수 있는 기간<span class="unit"><input name="days" type="number" min="1" max="90" value="14" inputmode="numeric" />일</span></label>
      <button class="main">선물 보내기</button></form>
    <h2>보낸 선물</h2>${mails.length ? html`<div class="scroll"><table><thead><tr><th>제목</th><th>받는 사람</th><th>보상</th><th class="n">받음</th><th>보낸 때</th><th></th></tr></thead><tbody>${mails.map((x) => {
      const live = new Date(x.until).getTime() > Date.now();
      return html`<tr class="${live ? '' : 'off'}"><td>${x.title}</td><td>${x.to ? html`${x.nick || '별명 없음'} <small>${codeOf(x.to)}</small>` : '모두'}</td><td>${rewardText(x.reward)}</td><td class="n">${num(x.claims)}</td><td>${when(x.at)}</td><td>${live ? html`<button data-stop="${x.id}">그만 주기</button>` : '끝남'}</td></tr>`;
    })}</tbody></table></div>` : empty('아직 보낸 선물이 없어요', '위에서 첫 선물을 보내 보세요.')}`);
  const f = $<HTMLFormElement>('#f', el), one = () => val(f, 'who') === 'one', name = $('#toName', el);
  let found: Player | null = null, k = 0;
  const look = async () => {
    const code = val(f, 'code').replace(/[^a-z0-9]/gi, ''), my = ++k;
    found = null;
    if (code.length !== 8) return void (name.textContent = '이용자의 내 프로필 아래쪽에 있는 번호예요.');
    const r = await rpc<Player[]>('adm_players', { p_q: code }).catch(() => []);
    if (my !== k) return;
    found = r[0] ?? null;
    name.textContent = found ? `${found.nick || '별명 없음'}, Lv.${found.level}, ${ago(found.seen)} 접속` : '이 번호의 이용자가 없어요.';
  };
  f.oninput = (ev) => {
    $('#toBox', el).hidden = !one();
    if ((ev.target as HTMLInputElement).name === 'code') void look();
  };
  if (to) void look();
  f.onsubmit = (ev) => {
    ev.preventDefault();
    void act(f, async () => {
      if (one() && !found) await look();
      if (one() && !found) throw new Error(SAY.not_found);
      const r = rewardOf(f), total = one() ? 1 : (await rpc<Dash>('adm_dashboard')).players;
      if (!(await ask('선물을 보낼까요?', html`<p><b>${one() ? found!.nick || codeOf(found!.code) : `지금까지의 이용자 ${num(total)}명 모두`}</b>에게</p><p><b>${rewardText(r)}</b></p><p>제목은 “${val(f, 'title')}”이고, ${int(f, 'days')}일 동안 받을 수 있어요.${one() ? '' : ' 기간 안에 새로 온 사람도 받아요.'}</p>`, '보내기'))) return;
      await rpc('adm_mail_send', { p_code: one() ? found!.code : null, p_title: val(f, 'title'), p_body: val(f, 'body'), p_reward: r, p_days: int(f, 'days') });
      void go();
      return '선물을 보냈어요.';
    });
  };
  el.addEventListener('click', (ev) => {
    const b = (ev.target as HTMLElement).closest<HTMLButtonElement>('[data-stop]');
    if (b) void act(b, async () => {
      if (!(await ask('그만 줄까요?', html`<p>아직 받지 않은 사람은 더 이상 받을 수 없어요. 이미 받은 선물은 그대로예요.</p>`, '그만 주기', true))) return;
      await rpc('adm_mail_stop', { p_mail: +b.dataset.stop! });
      void go();
      return '더 이상 나가지 않아요.';
    });
  });
}

// ----------------------------------------------------------------------------- coupons
interface CouponRow { code: string; app: App; reward: Reward; max_uses: number; used: number; active: boolean; note: string; expires_at: string }
async function pageCoupon(el: HTMLElement) {
  const list = await rpc<CouponRow[]>('adm_coupons');
  put(el, html`<h1>쿠폰</h1><p class="lead">코드를 만들어 SNS나 이벤트에 나눠 주세요. 디저트 수비대는 한 사람이 한 번, 심심월드는 한 기기에서 한 번 쓸 수 있어요.</p>
    <form id="f" class="form">
      <fieldset class="seg"><legend>어디에서 쓰나요</legend><label><input type="radio" name="app" value="dessert" checked /><span>${APP.dessert}</span></label><label><input type="radio" name="app" value="simsim" /><span>${APP.simsim}</span></label></fieldset>
      <div class="two"><label>쿠폰 코드<input name="code" maxlength="20" autocomplete="off" placeholder="비워 두면 자동으로 만들어요" /></label><label id="gemBox">보석<input name="gems" type="number" min="0" max="${owner() ? 100000 : 5000}" step="10" value="200" inputmode="numeric" /></label><label id="tickBox" hidden>캡슐 뽑기권<input name="tickets" type="number" min="0" max="50" value="0" inputmode="numeric" /></label></div>
      <div id="itemBox">${itemPicker()}</div>
      <div class="two"><label>모두 몇 번까지<input name="max" type="number" min="1" max="1000000" value="100" inputmode="numeric" /></label><label>며칠 동안<input name="days" type="number" min="1" max="365" value="30" inputmode="numeric" /></label></div>
      <label>메모 (나만 봐요)<input name="note" maxlength="100" placeholder="예) 인스타 이벤트" /></label>
      <button class="main">쿠폰 만들기</button></form>
    <h2>만든 쿠폰</h2>${list.length ? html`<div class="scroll"><table><thead><tr><th>코드</th><th>서비스</th><th>보상</th><th class="n">쓴 횟수</th><th>끝나는 날</th><th></th></tr></thead><tbody>${list.map((c) => {
      const past = new Date(c.expires_at).getTime() < Date.now();
      return html`<tr class="${c.active && !past ? '' : 'off'}"><td><button class="copy" data-copy="${c.code}">${c.code}</button>${c.note ? html`<small>${c.note}</small>` : ''}</td><td>${APP[c.app]}</td><td>${rewardText(c.reward)}</td><td class="n">${num(c.used)} / ${num(c.max_uses)}</td><td>${when(c.expires_at).split(' ')[0]}</td><td>${past ? '끝남' : html`<button data-set="${c.code}" data-on="${!c.active}">${c.active ? '멈추기' : '다시 켜기'}</button>`}</td></tr>`;
    })}</tbody></table></div>` : empty('아직 만든 쿠폰이 없어요', '위에서 첫 쿠폰을 만들어 보세요.')}`);
  const f = $<HTMLFormElement>('#f', el), sim = () => val(f, 'app') === 'simsim';
  f.oninput = () => {
    $('#gemBox', el).hidden = $('#itemBox', el).hidden = sim();
    $('#tickBox', el).hidden = !sim();
    const t = f.elements.namedItem('tickets') as HTMLInputElement;
    if (sim() && t.value === '0') t.value = '3';
  };
  f.onsubmit = (ev) => {
    ev.preventDefault();
    void act(f, async () => {
      const r: Reward = sim() ? { gems: 0, items: [], tickets: int(f, 'tickets') } : { ...rewardOf(f), tickets: 0 };
      if (!r.gems && !r.items.length && !r.tickets) throw new Error('보상을 하나 이상 골라 주세요.');
      const c = await rpc<{ code: string }>('adm_coupon_add', { p_app: val(f, 'app'), p_code: val(f, 'code'), p_reward: r, p_max: int(f, 'max'), p_days: int(f, 'days'), p_note: val(f, 'note') });
      void go();
      return `쿠폰 ${c.code}을 만들었어요.`;
    });
  };
  el.addEventListener('click', (ev) => {
    const b = (ev.target as HTMLElement).closest<HTMLButtonElement>('[data-set], [data-copy]');
    if (!b) return;
    if (b.dataset.copy) void navigator.clipboard?.writeText(b.dataset.copy).then(() => toast('코드를 복사했어요.'), () => {});
    else void act(b, async () => {
      await rpc('adm_coupon_set', { p_code: b.dataset.set, p_active: b.dataset.on === 'true' });
      void go();
      return b.dataset.on === 'true' ? '쿠폰을 다시 켰어요.' : '쿠폰을 멈췄어요.';
    });
  });
}

// ----------------------------------------------------------------------------- news
interface NoticeRow { id: number; app: App; tag: string; title: string; body: string; link: string; active: boolean; starts_at: string; ends_at: string }
async function pageNews(el: HTMLElement) {
  const list = await rpc<NoticeRow[]>('adm_notices');
  put(el, html`<h1>소식</h1><p class="lead">디저트 수비대는 로비의 소식 버튼에, 심심월드는 한국어 첫 화면 맨 위 한 줄 알림에 보여요.</p>
    <form id="f" class="form"><input type="hidden" name="id" />
      <fieldset class="seg"><legend>어디에 올리나요</legend><label><input type="radio" name="app" value="dessert" checked /><span>${APP.dessert}</span></label><label><input type="radio" name="app" value="simsim" /><span>${APP.simsim}</span></label></fieldset>
      <fieldset class="seg"><legend>종류</legend>${['공지', '이벤트', '업데이트'].map((t, i) => html`<label><input type="radio" name="tag" value="${t}" ${i ? '' : 'checked'} /><span>${t}</span></label>`)}</fieldset>
      <label>제목<input name="title" maxlength="50" required /></label><label>내용<textarea name="body" maxlength="1000" rows="4"></textarea></label>
      <div class="two"><label>링크 (안 써도 돼요)<input name="link" maxlength="200" placeholder="https://" /></label><label>며칠 동안<input name="days" type="number" min="1" max="365" value="14" inputmode="numeric" /></label></div>
      <button class="main">소식 올리기</button></form>
    <h2>올린 소식</h2>${list.length ? html`<ul class="posts">${list.map((n) => {
      const live = n.active && new Date(n.ends_at).getTime() > Date.now();
      return html`<li class="${live ? '' : 'off'}"><div><small>${APP[n.app]}, ${n.tag}, ${when(n.ends_at).split(' ')[0]}까지</small><b>${n.title}</b><p>${n.body}</p></div><span><button data-edit="${n.id}">고치기</button>${live ? html`<button data-off="${n.id}">내리기</button>` : '내려감'}</span></li>`;
    })}</ul>` : empty('아직 올린 소식이 없어요', '업데이트나 이벤트를 알려 보세요.')}`);
  const f = $<HTMLFormElement>('#f', el), set = (k: string, v: string) => ((f.elements.namedItem(k) as HTMLInputElement | RadioNodeList).value = v);
  f.onsubmit = (ev) => {
    ev.preventDefault();
    void act(f, async () => {
      await rpc('adm_notice_save', { p_id: val(f, 'id') ? +val(f, 'id') : null, p_app: val(f, 'app'), p_tag: val(f, 'tag'), p_title: val(f, 'title'), p_body: val(f, 'body'), p_link: val(f, 'link'), p_days: int(f, 'days') });
      void go();
      return '소식을 올렸어요.';
    });
  };
  el.addEventListener('click', (ev) => {
    const b = (ev.target as HTMLElement).closest<HTMLButtonElement>('[data-edit], [data-off]');
    if (!b) return;
    if (b.dataset.edit) {
      const n = list.find((x) => x.id === +b.dataset.edit!)!;
      set('id', String(n.id)), set('app', n.app), set('tag', n.tag), set('title', n.title), set('body', n.body), set('link', n.link);
      $('button', f).textContent = '고친 내용 올리기';
      f.scrollIntoView({ block: 'start' });
    } else void act(b, async () => {
      await rpc('adm_notice_off', { p_id: +b.dataset.off! });
      void go();
      return '소식을 내렸어요.';
    });
  });
}

// ----------------------------------------------------------------------------- people
interface Detail extends Player { note: string; owned: string[]; vsWins: number; vsLosses: number; bests: number[]; mails: { title: string; reward: Reward; at: string; claimed: string | null }[]; scores: { week: string; score: number; wave: number }[] }
async function pagePeople(el: HTMLElement) {
  const id = location.hash.split('/')[1];
  if (id) return person(el, id);
  put(el, html`<h1>이용자</h1><form id="f" class="search" role="search"><label class="sr" for="q">별명이나 번호</label><input id="q" name="q" placeholder="별명이나 번호로 찾기" autocomplete="off" /><button class="main">찾기</button></form><div id="list"></div>`);
  const f = $<HTMLFormElement>('#f', el), show = async () => {
    const r = await rpc<Player[]>('adm_players', { p_q: val(f, 'q') });
    put($('#list', el), r.length ? html`<div class="scroll"><table><thead><tr><th>별명</th><th>번호</th><th class="n">레벨</th><th class="n">보석</th><th class="n">게임</th><th>마지막 접속</th></tr></thead><tbody>${r.map((p) => html`<tr><td><a href="#people/${p.id}">${p.nick || '별명 없음'}</a>${p.banned ? html` <em class="warn">랭킹 제외</em>` : ''}</td><td>${codeOf(p.code)}</td><td class="n">${p.level}</td><td class="n">${num(p.gems)}</td><td class="n">${num(p.runs)}</td><td>${ago(p.seen)}</td></tr>`)}</tbody></table></div><p class="hint">최근에 접속한 50명까지 보여요.</p>` : empty('찾는 사람이 없어요', '별명의 일부나 8자리 번호로 다시 찾아보세요.'));
  };
  f.onsubmit = (ev) => (ev.preventDefault(), void act(f, show));
  await show();
}
async function person(el: HTMLElement, id: string) {
  const p = await rpc<Detail>('adm_player', { p_player: id });
  const nameOf = p.nick || '별명 없음';
  put(el, html`<a class="back" href="#people">이용자 목록</a><h1>${nameOf}</h1><p class="lead">번호 ${codeOf(p.code)}, ${when(p.created)} 시작, ${ago(p.seen)} 접속</p>
    <dl class="figs">${([['레벨', p.level], ['보석', p.gems], ['게임', p.runs], ['대결 승', p.vsWins ?? 0], ['대결 패', p.vsLosses ?? 0]] as const).map(([k, v]) => html`<div><dt>${k}</dt><dd>${num(v)}</dd></div>`)}</dl>
    <p><a class="btn main" href="#gift/${p.code}">선물 보내기</a></p>
    <div class="cols"><section><h2>받은 선물</h2>${p.mails.length ? html`<table><tbody>${p.mails.map((m) => html`<tr><td>${m.title}<small>${rewardText(m.reward)}</small></td><td>${m.claimed ? `${when(m.claimed)} 받음` : '아직 안 받음'}</td></tr>`)}</tbody></table>` : html`<p class="hint">이 사람에게만 보낸 선물이 없어요.</p>`}</section>
    <section><h2>주간 랭킹 점수</h2>${p.scores.length ? html`<table><tbody>${p.scores.map((s) => html`<tr><td>${s.week} 주</td><td class="n">${num(s.score)}점</td><td class="n">웨이브 ${s.wave}</td></tr>`)}</tbody></table>` : html`<p class="hint">랭킹에 올린 점수가 없어요.</p>`}</section></div>
    <h2>관리</h2><form id="f" class="form"><label class="check"><input type="checkbox" name="ban" ${p.banned ? 'checked' : ''} /><span>랭킹에서 빼기</span></label><label class="check"><input type="checkbox" name="reset" ${p.nick ? '' : 'disabled'} /><span>별명 지우기 (다시 정하게 해요)</span></label><label>메모 (관리자만 봐요)<textarea name="note" maxlength="300" rows="2">${p.note}</textarea></label><button class="main">저장하기</button></form>`);
  const f = $<HTMLFormElement>('#f', el);
  f.onsubmit = (ev) => {
    ev.preventDefault();
    void act(f, async () => {
      await rpc('adm_player_set', { p_player: p.id, p_banned: !!val(f, 'ban'), p_reset_nick: !!val(f, 'reset'), p_note: val(f, 'note') });
      void go();
      return '저장했어요.';
    });
  };
}

// ----------------------------------------------------------------------------- ranking
interface Prize { g1: number; g3: number; g10: number; g50: number }
async function pageRank(el: HTMLElement) {
  const last = location.hash.endsWith('/last');
  const [r, cfg] = await Promise.all([rpc<{ week: string; paid: { at: string; sent: number } | null; top: { id: string; code: string; nick: string; score: number; wave: number; diff: number; banned: boolean; runs: number }[] }>('adm_ranks', { p_last: last }), rpc<{ dessert: { prize?: Prize } }>('adm_config')]);
  const z = cfg.dessert.prize ?? { g1: 1000, g3: 500, g10: 200, g50: 50 };
  put(el, html`<h1>랭킹</h1><div class="seg links"><a href="#rank" ${last ? '' : new Raw('aria-current="true"')}>이번 주</a><a href="#rank/last" ${last ? new Raw('aria-current="true"') : ''}>지난주</a></div>
    ${last ? html`<section class="pay">${r.paid ? html`<p><b>보상을 보냈어요.</b> ${when(r.paid.at)}, ${num(r.paid.sent)}명</p>` : owner() ? html`<p>지난주 50위까지 우편함으로 보석을 보내요. 한 주에 한 번만 보낼 수 있어요.</p><button class="main" id="pay">지난주 보상 보내기</button>` : html`<p>아직 보상을 보내지 않았어요. 대표 관리자가 보낼 수 있어요.</p>`}</section>` : ''}
    ${r.top.length ? html`<div class="scroll"><table><thead><tr><th class="n">순위</th><th>별명</th><th class="n">점수</th><th class="n">웨이브</th><th>난이도</th><th class="n">게임</th><th></th></tr></thead><tbody>${r.top.map((t, i) => html`<tr class="${t.banned ? 'off' : ''}"><td class="n">${i + 1}</td><td><a href="#people/${t.id}">${t.nick || '별명 없음'}</a>${t.banned ? html` <em class="warn">제외됨</em>` : ''}</td><td class="n">${num(t.score)}</td><td class="n">${t.wave}</td><td>${DIFFS[t.diff]?.name}</td><td class="n">${num(t.runs)}</td><td><button data-del="${t.id}" data-nick="${t.nick}">점수 지우기</button></td></tr>`)}</tbody></table></div>` : empty('아직 점수가 없어요', '혼자 하기를 끝낸 사람이 여기에 올라와요.')}
    ${owner() ? html`<h2>순위 보상</h2><form id="f" class="form"><p class="hint">게임의 랭킹 화면에도 이 숫자가 보여요.</p><div class="four">${([['g1', '1위'], ['g3', '2~3위'], ['g10', '4~10위'], ['g50', '11~50위']] as const).map(([k, n]) => html`<label>${n}<input name="${k}" type="number" min="0" max="20000" step="10" value="${z[k]}" inputmode="numeric" /></label>`)}</div><button class="main">보상 저장하기</button></form>` : ''}`);
  const f = el.querySelector<HTMLFormElement>('#f');
  if (f) f.onsubmit = (ev) => {
    ev.preventDefault();
    void act(f, async () => {
      await rpc('adm_config_set', { p_app: 'dessert', p_key: 'prize', p_value: { g1: int(f, 'g1'), g3: int(f, 'g3'), g10: int(f, 'g10'), g50: int(f, 'g50') } });
      void go();
      return '순위 보상을 저장했어요.';
    });
  };
  el.addEventListener('click', (ev) => {
    const b = (ev.target as HTMLElement).closest<HTMLButtonElement>('#pay, [data-del]');
    if (!b) return;
    void act(b, async () => {
      if (b.id === 'pay') {
        if (!(await ask('지난주 보상을 보낼까요?', html`<p>1위 <b>${num(z.g1)}</b>개, 2~3위 <b>${num(z.g3)}</b>개, 4~10위 <b>${num(z.g10)}</b>개, 11~50위 <b>${num(z.g50)}</b>개</p><p>이상한 점수가 있으면 먼저 지워 주세요. 보낸 뒤에는 되돌릴 수 없어요.</p>`, '보상 보내기'))) return;
        const s = await rpc<{ sent: number }>('adm_pay_week', { p_g1: z.g1, p_g3: z.g3, p_g10: z.g10, p_g50: z.g50 });
        void go();
        return `${num(s.sent)}명에게 보냈어요.`;
      }
      if (!(await ask('점수를 지울까요?', html`<p><b>${b.dataset.nick || '별명 없음'}</b>의 ${last ? '지난주' : '이번 주'} 점수가 랭킹에서 사라져요. 되돌릴 수 없어요.</p>`, '점수 지우기', true))) return;
      await rpc('adm_score_delete', { p_player: b.dataset.del, p_week: r.week });
      void go();
      return '점수를 지웠어요.';
    });
  });
}

// ----------------------------------------------------------------------------- settings
async function pageSetting(el: HTMLElement) {
  const { data } = await sb.auth.mfa.listFactors(), on = !!data?.totp.length;
  const safe = html`<h2>내 계정 보호</h2><div class="form" id="mfa">${on ? html`<p><b>2단계 인증이 켜져 있어요.</b> 로그인할 때 인증 앱의 번호도 물어봐요.</p>` : html`<p>2단계 인증을 켜면 비밀번호가 새어 나가도 다른 사람이 들어올 수 없어요. 꼭 켜 두는 걸 권해요.</p><button class="main" id="mfaOn">2단계 인증 켜기</button>`}</div>`;
  if (!owner()) put(el, html`<h1>설정</h1>${safe}`);
  else {
    const [c, team] = await Promise.all([
      rpc<{ dessert: { maintenance?: { on: boolean; text: string }; boost?: { mul: number; name: string; until: string } }; simsim: { ads?: { on: boolean }; featured?: string[] } }>('adm_config'),
      rpc<{ id: string; name: string; role: string; me: boolean }[]>('adm_team')]);
    const m = c.dessert.maintenance, b = c.dessert.boost, live = !!b && b.mul > 1 && (!b.until || new Date(b.until).getTime() > Date.now()), feat = c.simsim.featured ?? [];
    put(el, html`<h1>설정</h1>
      <h2>${APP.dessert}</h2>
      <form id="boost" class="form"><h3>보석 이벤트 <em class="${live ? 'live' : ''}">${live ? `진행 중, ${b!.until ? `${when(b!.until)}까지` : '끝나는 날 없음'}` : '꺼짐'}</em></h3><p class="hint">게임이 끝날 때 받는 보석이 늘어나고, 로비에 이벤트 이름이 보여요.</p>
        <div class="two"><label>이벤트 이름<input name="name" maxlength="20" required value="${b?.name ?? '주말 보석 2배'}" /></label><label>몇 배<select name="mul">${[1.5, 2, 3].map((x) => html`<option ${b?.mul === x || (!b && x === 2) ? 'selected' : ''}>${x}</option>`)}</select></label><label>며칠 동안<input name="days" type="number" min="1" max="60" value="3" inputmode="numeric" /></label></div>
        <div class="btns"><button class="main">이벤트 시작하기</button>${live ? html`<button type="button" id="boostOff">지금 끝내기</button>` : ''}</div></form>
      <form id="maint" class="form"><h3>점검 모드 <em class="${m?.on ? 'live' : ''}">${m?.on ? '켜짐, 게임이 막혀 있어요' : '꺼짐'}</em></h3><label>안내 문구<input name="text" maxlength="80" value="${m?.text || '더 좋은 모습으로 곧 돌아올게요.'}" /></label><button class="${m?.on ? 'main' : 'danger'}">${m?.on ? '점검 끝내기' : '점검 시작하기'}</button></form>
      <h2>${APP.simsim}</h2>
      <form id="feat" class="form"><h3>첫 화면 추천</h3><p class="hint">고른 놀이가 첫 화면의 인기 놀이 맨 앞에 나와요. 3개까지 고를 수 있어요.</p><fieldset class="items"><legend class="sr">추천할 놀이</legend><div>${Object.entries(RIDES).map(([id, n]) => html`<label><input type="checkbox" name="ride" value="${id}" ${feat.includes(id) ? 'checked' : ''} /><span>${n}</span></label>`)}</div></fieldset><button class="main">추천 저장하기</button></form>
      <form id="ads" class="form"><h3>광고 <em class="${c.simsim.ads?.on ? 'live' : ''}">${c.simsim.ads?.on ? '켜짐' : '꺼짐'}</em></h3><p class="hint">광고 회사 심사를 통과하고 광고 번호를 사이트에 넣은 뒤에 켜 주세요. 번호가 없으면 켜도 아무것도 보이지 않아요.</p><button>${c.simsim.ads?.on ? '광고 끄기' : '광고 켜기'}</button></form>
      <h2>관리자</h2><div class="form"><table><tbody>${team.map((t) => html`<tr><td>${t.name}${t.me ? ' (나)' : ''}</td><td>${t.role === 'owner' ? '대표' : '직원'}</td><td>${t.me ? '' : html`<button data-out="${t.id}" data-name="${t.name}">빼기</button>`}</td></tr>`)}</tbody></table>
        <form id="team"><h3>관리자 더하기</h3><p class="hint">Supabase의 Authentication, Users에서 로그인 계정을 먼저 만든 다음 여기에 그 이메일을 넣어 주세요. 직원은 선물을 한 번에 보석 5,000개까지 보낼 수 있고 설정은 바꿀 수 없어요.</p><div class="two"><label>이메일<input name="email" type="email" required autocomplete="off" /></label><label>이름<input name="name" maxlength="20" required /></label><label>역할<select name="role"><option value="operator">직원</option><option value="owner">대표</option></select></label></div><button class="main">관리자 더하기</button></form></div>
      ${safe}`);
    const save = (key: string, app: App, value: unknown) => rpc('adm_config_set', { p_app: app, p_key: key, p_value: value });
    const on = (id: string, fn: (f: HTMLFormElement) => Promise<string | void>) => ($<HTMLFormElement>(id, el).onsubmit = (ev) => {
      ev.preventDefault();
      const f = ev.currentTarget as HTMLFormElement;
      void act(f, async () => {
        const said = await fn(f);
        if (said) void go();
        return said;
      });
    });
    on('#boost', async (f) => {
      const until = new Date(Date.now() + int(f, 'days') * 864e5).toISOString();
      if (!(await ask('이벤트를 시작할까요?', html`<p>${when(until)}까지 모든 이용자의 게임 보석이 <b>${val(f, 'mul')}배</b>가 돼요.</p>`, '시작하기'))) return;
      await save('boost', 'dessert', { mul: Number(val(f, 'mul')), name: val(f, 'name'), until });
      return '이벤트를 시작했어요.';
    });
    const off = el.querySelector<HTMLButtonElement>('#boostOff');
    if (off) off.onclick = () => void act(off, async () => (await save('boost', 'dessert', { mul: 1, name: b!.name, until: '' }), void go(), '이벤트를 끝냈어요.'));
    on('#maint', async (f) => {
      if (!m?.on && !(await ask('점검을 시작할까요?', html`<p>게임을 새로 여는 사람은 안내 문구만 보고 <b>게임을 할 수 없어요.</b> 점검이 끝나면 꼭 꺼 주세요.</p>`, '점검 시작하기', true))) return;
      await save('maintenance', 'dessert', { on: !m?.on, text: val(f, 'text') });
      return m?.on ? '점검을 끝냈어요.' : '점검을 시작했어요.';
    });
    on('#feat', async (f) => {
      const ids = new FormData(f).getAll('ride').map(String);
      if (ids.length > 3) throw new Error('3개까지만 골라 주세요.');
      await save('featured', 'simsim', ids);
      return '추천을 저장했어요.';
    });
    on('#ads', async () => (await save('ads', 'simsim', { on: !c.simsim.ads?.on }), c.simsim.ads?.on ? '광고를 껐어요.' : '광고를 켰어요.'));
    on('#team', async (f) => (await rpc('adm_team_add', { p_email: val(f, 'email'), p_name: val(f, 'name'), p_role: val(f, 'role') }), '관리자를 더했어요.'));
    el.addEventListener('click', (ev) => {
      const x = (ev.target as HTMLElement).closest<HTMLButtonElement>('[data-out]');
      if (x) void act(x, async () => {
        if (!(await ask('관리자에서 뺄까요?', html`<p><b>${x.dataset.name}</b>님은 바로 운영실에 들어올 수 없어요.</p>`, '빼기', true))) return;
        await rpc('adm_team_remove', { p_user: x.dataset.out });
        void go();
        return '관리자에서 뺐어요.';
      });
    });
  }
  const start = el.querySelector<HTMLButtonElement>('#mfaOn');
  if (start) start.onclick = () => void act(start, async () => {
    // an earlier try that was never finished blocks a new one
    for (const f of (await sb.auth.mfa.listFactors()).data?.all ?? []) if (f.status === 'unverified') await sb.auth.mfa.unenroll({ factorId: f.id });
    const { data: d, error } = await sb.auth.mfa.enroll({ factorType: 'totp', friendlyName: '운영실' });
    if (error) throw new Error('2단계 인증을 시작하지 못했어요. 잠시 후 다시 시도해 주세요.');
    put($('#mfa', el), html`<ol><li>휴대폰에 Google Authenticator 같은 인증 앱을 설치해요.</li><li>앱에서 더하기를 누르고 아래 그림을 찍어요.</li><li>앱에 나온 6자리 숫자를 넣어요.</li></ol><img class="qr" alt="인증 앱으로 찍는 QR 코드" src="${d.totp.qr_code}" /><form><label class="short">인증 번호<input name="code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code" required /></label><button class="main">확인하고 켜기</button></form>`);
    const f = $<HTMLFormElement>('#mfa form', el);
    f.onsubmit = (ev) => {
      ev.preventDefault();
      void act(f, async () => {
        const { error: e2 } = await sb.auth.mfa.challengeAndVerify({ factorId: d.id, code: val(f, 'code') });
        if (e2) throw new Error('번호가 맞지 않아요. 새 번호로 다시 넣어 주세요.');
        void go();
        return '2단계 인증을 켰어요.';
      });
    };
  });
}

// ----------------------------------------------------------------------------- log
async function pageLog(el: HTMLElement) {
  const l = await rpc<{ at: string; who: string; action: string; detail: any }[]>('adm_logs');
  const text: Record<string, (d: any) => string> = {
    mail_send: (d) => `${d.all ? '모두에게' : `${codeOf(d.to)}에게`} 선물 “${d.title}” (${rewardText(d.reward)})`, mail_stop: (d) => `선물 ${d.mail}번을 그만 주기`,
    coupon_add: (d) => `쿠폰 ${d.code} 만들기 (${rewardText(d.reward)}, ${num(d.max)}번)`, coupon_set: (d) => `쿠폰 ${d.code} ${d.active ? '다시 켜기' : '멈추기'}`,
    notice_save: (d) => `${APP[d.app as App]} 소식 “${d.title}” 올리기`, notice_off: (d) => `소식 ${d.id}번 내리기`,
    player_set: (d) => `${codeOf(d.code)} ${d.banned ? '랭킹에서 빼기' : '정보 저장'}${d.reset_nick ? ', 별명 지우기' : ''}`, score_delete: (d) => `${codeOf(d.code ?? '')} ${d.week} 주 점수 ${num(d.score)}점 지우기`,
    pay_week: (d) => `${d.week} 주 랭킹 보상을 ${num(d.sent)}명에게 보내기`, team_add: (d) => `관리자 ${d.name} 더하기 (${d.role === 'owner' ? '대표' : '직원'})`, team_remove: (d) => `관리자 ${d.name} 빼기`,
    config_set: (d) => `${APP[d.app as App]} ${({ boost: d.value?.mul > 1 ? `보석 ${d.value.mul}배 이벤트 시작` : '보석 이벤트 끝내기', maintenance: d.value?.on ? '점검 시작' : '점검 끝내기', prize: '순위 보상 바꾸기', ads: d.value?.on ? '광고 켜기' : '광고 끄기', featured: '첫 화면 추천 바꾸기' } as Record<string, string>)[d.key] ?? d.key}`,
  };
  put(el, html`<h1>기록</h1><p class="lead">누가 언제 무엇을 했는지 남아요. 지우거나 고칠 수 없어요.</p>${l.length ? html`<div class="scroll"><table><thead><tr><th>때</th><th>관리자</th><th>한 일</th></tr></thead><tbody>${l.map((x) => html`<tr><td class="t">${when(x.at)}</td><td>${x.who}</td><td>${text[x.action]?.(x.detail) ?? x.action}</td></tr>`)}</tbody></table></div>` : empty('아직 기록이 없어요', '선물을 보내거나 설정을 바꾸면 여기에 남아요.')}`);
}

void begin();
