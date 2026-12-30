// Friend battle lobby: make or join a room with a 4-letter code, then the host starts.
import { enemyPortrait } from './actors';
import { $ } from './dom';
import { pics } from './menus';
import { FriendNet, cleanCode, makeCode } from './net';
import { account } from './server';
import { sfx, unlockAudio } from './sfx';

export const net = new FriendNet();
const NICK_KEY = 'dessert3d.nick';
let nick = '';
try {
  nick = localStorage.getItem(NICK_KEY) || '';
} catch {
  /* private mode */
}
let start: (seed: number) => void = () => {};

function begin(gid: string, seed: number) {
  net.set({ gid, seed, st: 'play', atk: '', lim: 40, t: 0, wave: 1, pr: 0, kills: 0 });
  void net.push(true);
  unlockAudio();
  start(net.me.host ? seed : seed + 7777); // same waves for both, but each has their own luck
}
export function hostStart() {
  if (net.me.host && net.opp) begin(Math.random().toString(36).slice(2, 10), Math.floor(Math.random() * 1e6));
}

let shown = '';
function render() {
  const st = net.status === 'ready' ? (net.inRoom ? 'room' : 'pick') : net.status;
  const body = $('fBody');
  if (st !== shown) {
    shown = st;
    if (st === 'connecting') {
      body.innerHTML = '<div class="f-msg"><span class="f-spin"></span><p>실시간 연결을 준비하고 있어요…</p></div>';
    } else if (st === 'unavailable') {
      body.innerHTML = net.kind === 'supabase'
        ? '<div class="f-msg"><b>대결 서버에 연결하지 못했어요</b><p>인터넷 연결을 확인하고 페이지를 새로고침해 주세요.</p></div>'
        : '<div class="f-msg"><b>이 화면에서는 친구 대결을 쓸 수 없어요</b><p>로그인 없이 바로 함께하려면 <em>dewey-k.github.io/dessert</em> 에서 열어 주세요.</p></div>';
    } else if (st === 'pick') {
      body.innerHTML = `
        <label class="f-field"><span>내 이름</span><input id="fNick" maxlength="10" autocomplete="off" placeholder="예) 딸기왕" /></label>
        <div class="f-cards">
          <div class="f-card"><b>방 만들기</b><p>코드를 상대에게 알려 주세요</p><button class="cta" id="fCreate">방 만들기</button></div>
          <div class="f-card"><b>코드로 입장</b><input id="fCode" maxlength="4" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="ABCD" aria-label="방 코드 4자리" /><button class="cta ghost" id="fJoin">입장</button></div>
        </div>
        <p class="f-err" id="fErr" role="alert"></p>`;
      ($('fNick') as HTMLInputElement).value = nick || account?.nick || '';
    } else {
      body.innerHTML = `
        <div class="f-code"><span>방 코드</span><b id="fCodeShow"></b><button class="f-copy" id="fCopy">복사</button></div>
        <div class="f-vs">
          <div class="f-slot me"><img alt="" src="${pics[0]}"><b id="fMe"></b><span id="fMeRole"></span></div>
          <i class="f-vs-mark">VS</i>
          <div class="f-slot opp" id="fOppSlot"><img alt="" src="${enemyPortrait('ant')}"><b id="fOpp"></b><span id="fOppRole"></span></div>
        </div>
        <p class="f-tip" id="fTip"></p>
        <button class="cta" id="fStart"></button>
        <button class="f-leave" id="fLeave">방 나가기</button>`;
    }
  }
  if (st !== 'room') return;
  const o = net.opp;
  $('fCodeShow').textContent = net.me.code;
  $('fMe').textContent = net.me.nick;
  $('fMeRole').textContent = net.me.host ? '방장 · 나' : '나';
  $('fOppSlot').classList.toggle('wait', !o);
  $('fOpp').textContent = o ? o.nick : '기다리는 중…';
  $('fOppRole').textContent = o ? (o.st === 'play' ? '게임 중' : o.host ? '방장' : '입장 완료') : '코드를 알려 주세요';
  $('fTip').innerHTML = net.stale && !o
    ? '상대방이 예전 버전으로 접속했어요.<br><em>상대방 화면을 새로고침</em>하고 다시 들어와 주세요.'
    : '<b>체력이 먼저 0이 되는 사람이 져요!</b><br>높은 단계를 만들거나 연달아 합성하면 공격이 날아가요.<br>공격이 올 때 합성하면 막을 수 있어요.';
  const sb = $('fStart') as HTMLButtonElement;
  sb.disabled = !net.me.host || !o;
  sb.textContent = !net.me.host ? '방장이 시작하면 바로 시작돼요' : o ? '대결 시작!' : '상대를 기다리는 중';
}

export function openFriend() {
  shown = '';
  render();
  $('friend').hidden = false;
}

async function enterRoom(code: string, host: boolean) {
  nick = (($('fNick') as HTMLInputElement | null)?.value ?? nick).trim().slice(0, 10) || (host ? '방장' : '친구');
  try {
    localStorage.setItem(NICK_KEY, nick);
  } catch {
    /* private mode */
  }
  unlockAudio();
  try {
    await net.enter(code, host, nick);
    sfx.reveal(1);
  } catch {
    const e = document.getElementById('fErr');
    if (e) e.textContent = '방에 들어가지 못했어요. 잠시 후 다시 시도해 주세요.';
    return;
  }
  shown = '';
  render();
}

export function wireFriend(onStart: (seed: number) => void) {
  start = onStart;
  let hadOpp = false;
  net.onChange = () => {
    if (!$('friend').hidden) render();
    const o = net.opp;
    if (o && !hadOpp) sfx.pop(1.3);
    hadOpp = !!o;
    // the guest follows the host's start (and rematches)
    if (!net.me.host && o?.host && o.st === 'play' && o.gid && o.gid !== net.me.gid) begin(o.gid, o.seed);
  };
  $('friendBtn').addEventListener('click', () => (sfx.tap(), openFriend()));
  const body = $('fBody');
  body.addEventListener('click', (ev) => {
    const id = (ev.target as HTMLElement).closest('button')?.id;
    if (id === 'fCreate') void enterRoom(makeCode(), true);
    else if (id === 'fJoin') {
      const code = cleanCode(($('fCode') as HTMLInputElement).value);
      if (code.length !== 4) {
        $('fErr').textContent = '코드 4자리를 입력해 주세요.';
        sfx.denied();
        return;
      }
      void enterRoom(code, false);
    } else if (id === 'fStart') hostStart();
    else if (id === 'fLeave') void net.exit().then(() => ((shown = ''), render()));
    else if (id === 'fCopy')
      navigator.clipboard?.writeText(net.me.code).then(
        () => ($('fCopy').textContent = '복사됨!'),
        () => ($('fCopy').textContent = '직접 알려 주세요'),
      );
  });
  body.addEventListener('input', (ev) => {
    const el = ev.target as HTMLInputElement;
    if (el.id === 'fCode') el.value = cleanCode(el.value);
  });
  body.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && (ev.target as HTMLElement).id === 'fCode') $('fJoin').click();
  });
}
