// DOM screens layered over the canvas: title, result (with upgrades + survey), odds sheet.
import { FAMS, GRADES, SUMMON_ODDS } from './data';
import { Save, UPGRADES, upgradeCost } from './meta';
import { spriteUrl } from './assets';

const img = (key: string, cls = '') => {
  const u = spriteUrl(key);
  return u ? `<img class="${cls}" src="${u}" alt="" draggable="false">` : '';
};

const FAVOURITES = [
  { id: 'reveal', label: '소환 결과가 공개될 때' },
  { id: 'merge', label: '합성할 때' },
  { id: 'legend', label: '레전더리·신화가 떴을 때' },
  { id: 'topping', label: '토핑으로 원하는 요정을 만들 때' },
  { id: 'boss', label: '보스를 잡았을 때' },
  { id: 'none', label: '딱히 없었어요' },
];

export interface ResultView {
  won: boolean;
  wave: number;
  seconds: number;
  legendaries: number;
  merges: number;
  toppingMerges: number;
  bestGrade: number;
  starsEarned: number;
}

export class UI {
  private root: HTMLElement;

  constructor() {
    this.root = document.getElementById('ui')!;
  }

  private mount(html: string) {
    this.root.innerHTML = html;
    this.root.classList.add('on');
    return this.root;
  }

  hide() {
    this.root.classList.remove('on');
    this.root.innerHTML = '';
  }

  private upgradesHtml(save: Save) {
    const row = (key: 'atk' | 'sugar', lv: number) => {
      const u = UPGRADES[key];
      const maxed = lv >= u.max;
      const cost = upgradeCost(lv);
      const val = key === 'atk' ? `+${Math.round(lv * u.per * 100)}%` : `+${lv * u.per}`;
      const next = key === 'atk' ? `+${Math.round((lv + 1) * u.per * 100)}%` : `+${(lv + 1) * u.per}`;
      return `<button class="upg" data-up="${key}" ${maxed || save.stars < cost ? 'disabled' : ''}>
        <span class="upg-name">${u.name} <em>Lv.${lv}</em></span>
        <span class="upg-desc">${u.desc} ${val}${maxed ? '' : ` → <b>${next}</b>`}</span>
        <span class="upg-cost">${maxed ? 'MAX' : `★ ${cost}`}</span>
      </button>`;
    };
    return `<div class="book">
      <div class="book-head"><span class="ribbon">레시피북</span><span class="stars">★ ${save.stars}</span></div>
      ${row('atk', save.atkLv)}${row('sugar', save.sugarLv)}
    </div>`;
  }

  showTitle(save: Save, h: { onStart: () => void; onUpgrade: (k: 'atk' | 'sugar') => void; onOdds: () => void; onCopy: () => Promise<boolean> }) {
    const el = this.mount(`
      <div class="screen title">
        <div class="hero">${img('fam1', 'h1')}${img('fam0', 'h2')}${img('fam2', 'h3')}${img('fam3', 'h4')}</div>
        <div class="logo-wrap">
          <div class="logo-sub">달콤 랜덤 디펜스</div>
          <h1 class="logo">말랑 디저트<br/>수비대</h1>
        </div>
        <ol class="howto">
          <li><b>소환</b> 버튼으로 디저트 요정을 불러요. 등급은 운!</li>
          <li>같은 요정 두 마리를 <b>드래그</b>해 겹치면 한 등급 위로 합성돼요.</li>
          <li><b>토핑</b>을 고르고 합성하면 원하는 요정이 나와요.</li>
          <li>몰려온 적이 <b>60</b>이 되면 패배. 15웨이브를 버텨요!</li>
        </ol>
        ${save.runs > 0 ? this.upgradesHtml(save) : ''}
        <button class="primary" data-act="start">${save.runs > 0 ? '다시 지키러 가기' : '시작하기'}</button>
        <div class="links">
          <button class="link" data-act="odds">확률 정보</button>
          <button class="link" data-act="copy">테스트 기록 복사</button>
        </div>
      </div>`);
    this.wire(el, h);
  }

  showResult(r: ResultView, save: Save, h: { onReplay: () => void; onHome: () => void; onUpgrade: (k: 'atk' | 'sugar') => void; onFavourite: (id: string) => void }, chosen?: string) {
    const best = GRADES[r.bestGrade];
    const el = this.mount(`
      <div class="screen result ${r.won ? 'won' : 'lost'}">
        <div class="res-hero">${r.won ? img('fam0', 'rh') + img('deco3', 'rc') : img('ant', 'rh')}</div>
        <div class="res-title">${r.won ? '진열장을 지켰어요!' : '진열장이 털렸어요…'}</div>
        <div class="res-sub">${r.won ? '모든 웨이브 클리어' : `WAVE ${r.wave}까지 버텼어요`}</div>
        <div class="grid">
          <div><span>최고 등급</span><b style="color:${best.css === '#ffffff' ? '#8a6a7a' : best.css}">${best.name}</b></div>
          <div><span>레전더리+</span><b>${r.legendaries}</b></div>
          <div><span>합성</span><b>${r.merges}</b></div>
          <div><span>토핑 합성</span><b>${r.toppingMerges}</b></div>
        </div>
        <div class="earned">★ +${r.starsEarned} 획득</div>
        ${this.upgradesHtml(save)}
        <div class="survey">
          <div class="q">이번 판에서 가장 기분 좋았던 순간은?</div>
          <div class="chips">${FAVOURITES.map((f) => `<button class="chip ${chosen === f.id ? 'on' : ''}" data-fav="${f.id}">${f.label}</button>`).join('')}</div>
        </div>
        <button class="primary" data-act="replay">한 판 더!</button>
        <button class="link" data-act="home">처음으로</button>
      </div>`);
    this.wire(el, h);
  }

  showOdds(onClose: () => void) {
    const prev = this.root.innerHTML;
    const wasOn = this.root.classList.contains('on');
    const el = this.mount(`
      <div class="screen sheet">
        <div class="res-title small">확률 정보</div>
        <table class="odds">
          <tr><th>등급</th><th>소환 확률</th></tr>
          ${GRADES.map((g, i) => `<tr><td style="color:${g.css === '#ffffff' ? '#8a6a7a' : g.css}">${g.name}</td><td>${(SUMMON_ODDS[i] * 100).toFixed(1)}%${SUMMON_ODDS[i] === 0 ? ' (합성 전용)' : ''}</td></tr>`).join('')}
        </table>
        <p class="note">소환되는 요정 계열(${FAMS.map((f) => f.name).join('·')})은 각 25%입니다.<br/>
        합성: 같은 요정·같은 등급 2마리 → 한 등급 위 요정 1마리(계열 각 25%).<br/>
        토핑을 사용하면 합성 결과의 계열이 100% 확정됩니다.</p>
        <button class="primary" data-act="close">닫기</button>
      </div>`);
    el.querySelector('[data-act="close"]')!.addEventListener('click', () => {
      if (wasOn && prev) {
        this.root.innerHTML = prev;
        onClose();
      } else {
        this.hide();
        onClose();
      }
    });
  }

  private wire(el: HTMLElement, h: Record<string, unknown>) {
    el.querySelectorAll<HTMLButtonElement>('[data-act]').forEach((b) =>
      b.addEventListener('click', async () => {
        const act = b.dataset.act!;
        if (act === 'start') (h.onStart as () => void)();
        if (act === 'replay') (h.onReplay as () => void)();
        if (act === 'home') (h.onHome as () => void)();
        if (act === 'odds') (h.onOdds as () => void)();
        if (act === 'copy') {
          const ok = await (h.onCopy as () => Promise<boolean>)();
          b.textContent = ok ? '복사됐어요! 대화창에 붙여 넣어 주세요' : '복사 실패';
        }
      }),
    );
    el.querySelectorAll<HTMLButtonElement>('[data-up]').forEach((b) => b.addEventListener('click', () => (h.onUpgrade as (k: string) => void)(b.dataset.up!)));
    el.querySelectorAll<HTMLButtonElement>('[data-fav]').forEach((b) =>
      b.addEventListener('click', () => {
        el.querySelectorAll('.chip').forEach((c) => c.classList.remove('on'));
        b.classList.add('on');
        (h.onFavourite as (id: string) => void)(b.dataset.fav!);
      }),
    );
  }
}
