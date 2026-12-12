// DOM layer: HUD, title, level-up cards, pause and result screens.
// Text lives in the DOM (crisp Korean type at any scale); the world is drawn by Phaser.

import { RUN_LENGTH, Sim } from './sim/sim';
import { CARD_BY_ID, CardDef } from './sim/rules';
import { exportJson, Fault, sessionSummary, totalRuns } from './telemetry';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, html?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  return e;
};

const fmtTime = (t: number) => {
  const s = Math.max(0, Math.floor(t));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

const KIND_LABEL: Record<string, string> = { weapon: 'WEAPON', rule: 'GLOBAL RULE', cursed: 'CURSED RULE', gear: 'GEAR' };

/** Seconds before a level-up card is chosen for you. */
export const AUTO_PICK_SECONDS = 10;

export class UI {
  private root = document.getElementById('ui')!;
  private hudEl = el('div', 'hud');
  private timerEl = el('div', 'timer');
  private hpFill = el('i');
  private hpLabel = el('div', 'hp-label');
  private dashFill = el('i');
  private anchorTag = el('span', 'anchor-tag', '⚓ ANCHORED');
  private obTotal = el('div', 'ob-total', '0');
  private subStats = el('div', 'sub-stats');
  private chips = el('div', 'hud-tc');
  private weaponsEl = el('div', 'weapons');
  private xpFill = el('i');
  private xpMeta = el('div', 'xp-meta');
  private debugEl = el('div', 'debug');
  private ledgeEl = el('div', 'ledge', 'LEDGE — DASH! (SPACE)');

  private titleOv = el('div', 'overlay');
  private lvlOv = el('div', 'overlay clear');
  private resultOv = el('div', 'overlay');
  private pauseOv = el('div', 'overlay');

  private lvlHandler: ((e: KeyboardEvent) => void) | null = null;
  private resultHandler: ((e: KeyboardEvent) => void) | null = null;
  private chipKey = '';
  debugOn = true;

  constructor() {
    // ---- HUD ----
    const tl = el('div', 'hud-tl');
    const hpBar = el('div', 'bar hp');
    hpBar.append(this.hpFill);
    const dashRow = el('div', 'dash-row');
    const pip = el('div', 'dash-pip');
    pip.append(this.dashFill);
    dashRow.append(el('span', '', 'DASH'), pip, this.anchorTag);
    tl.append(this.timerEl, hpBar, this.hpLabel, dashRow, this.weaponsEl);

    const tr = el('div', 'hud-tr');
    tr.append(this.obTotal, el('div', 'ob-label', 'OVERBOARD'), this.subStats);

    const xp = el('div', 'xp');
    const xpBar = el('div', 'bar');
    xpBar.append(this.xpFill);
    xp.append(this.xpMeta, xpBar);

    this.hudEl.append(tl, this.chips, tr, xp, this.debugEl, this.ledgeEl);
    this.root.append(this.hudEl, this.lvlOv, this.pauseOv, this.resultOv, this.titleOv);
  }

  // ------------------------------------------------------------------ HUD
  setHud(on: boolean) {
    this.hudEl.classList.toggle('on', on);
  }

  toggleDebug() {
    this.debugOn = !this.debugOn;
    this.debugEl.classList.toggle('off', !this.debugOn);
  }

  updateHud(s: Sim, fps: number, simMs: number) {
    this.timerEl.innerHTML = `${fmtTime(s.time)}<small>/ ${fmtTime(RUN_LENGTH)}</small>`;
    this.hpFill.style.transform = `scaleX(${s.hp / s.maxHp})`;
    this.hpLabel.innerHTML = `<span>HP ${Math.ceil(s.hp)} / ${s.maxHp}</span><span>LV ${s.level}</span>`;
    this.dashFill.style.transform = `scaleX(${1 - s.dashCd / s.dashCdMax})`;
    this.anchorTag.classList.toggle('on', s.anchored);
    this.obTotal.textContent = s.stats.overboard.toLocaleString('en-US');
    const tiltPct = Math.round((s.tiltMag / s.maxTilt) * 100);
    this.subStats.innerHTML = `처치 <b>${s.stats.kills.toLocaleString('en-US')}</b><br>기울기 <b>${tiltPct}%</b>`;
    this.xpFill.style.transform = `scaleX(${Math.min(1, s.xp / s.xpNeed)})`;
    this.xpMeta.innerHTML = `<span><b>LV ${s.level}</b></span><span>${Math.floor(s.xp)} / ${s.xpNeed} XP</span>`;
    this.debugEl.innerHTML = `FPS ${fps.toFixed(0)} · 적 ${s.enemyCount} · sim ${simMs.toFixed(2)}ms · seed ${s.seed} · F3 숨기기`;
    this.ledgeEl.classList.toggle('on', s.ledgeTime > 0);

    // only rebuild when the card set changes
    const key = JSON.stringify(s.cardCounts);
    if (key !== this.chipKey) {
      this.chipKey = key;
      const entries = Object.entries(s.cardCounts);
      const defs = entries.map(([id, n]) => ({ d: CARD_BY_ID[id], n })).filter((x) => x.d);
      // top centre: global rules only — the run's "patch notes"
      this.chips.innerHTML = '';
      const order = { rule: 0, cursed: 1 } as Record<string, number>;
      defs
        .filter((x) => x.d.kind === 'rule' || x.d.kind === 'cursed')
        .sort((a, b) => order[a.d.kind] - order[b.d.kind])
        .forEach(({ d, n }) => this.chips.append(el('span', `chip ${d.kind}`, d.name + (n > 1 ? `<span class="n">×${n}</span>` : ''))));
      // left: weapons with level pips
      this.weaponsEl.innerHTML = '';
      defs
        .filter((x) => x.d.kind === 'weapon')
        .forEach(({ d, n }) => {
          const pips = Array.from({ length: d.max }, (_, k) => `<i class="${k < n ? 'on' : ''}"></i>`).join('');
          this.weaponsEl.append(el('div', 'wpn', `<span>${d.name}</span><span class="pips">${pips}</span>`));
        });
      const gear = defs.filter((x) => x.d.kind === 'gear').reduce((a, x) => a + x.n, 0);
      if (gear) this.weaponsEl.append(el('div', 'gear-count', `장비 ${gear}개 · ESC에서 확인`));
    }
  }

  // ------------------------------------------------------------------ title
  showTitle(onStart: () => void) {
    const sum = sessionSummary();
    this.titleOv.innerHTML = '';
    const p = el('div', 'panel title-wrap interactive');
    p.innerHTML = `
      <div class="eyebrow">Prototype build · 테스트용</div>
      <div class="logo">FULCRUM<span>.</span></div>
      <p class="tagline">무게로 싸워라. 기울여서, 떨어뜨려라.</p>
      <div class="hint">적은 당신을 쫓아 몰려듭니다. 판은 <b>무게가 쏠린 쪽으로 기울어집니다.</b><br>
      적을 가장자리로 끌고 간 뒤 <b>대시로 빠져나오면</b>, 무리가 통째로 떨어집니다.</div>
      <div class="controls">
        <span><kbd>WASD</kbd> <kbd>↑↓←→</kbd></span><span>이동 (공격은 자동)</span>
        <span><kbd>SPACE</kbd> <kbd>SHIFT</kbd></span><span>대시 — 가장자리에서 버틸 때 탈출</span>
        <span><kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd></span><span>레벨업 카드 선택</span>
        <span><kbd>ESC</kbd> <kbd>P</kbd></span><span>일시정지</span>
        <span><kbd>🎮</kbd></span><span>게임패드: 왼쪽 스틱 이동 · A 대시</span>
      </div>`;
    const row = el('div', 'row');
    const start = el('button', 'btn primary', '시작하기<span class="k">ENTER</span>');
    const exp = el('button', 'btn ghost', '테스트 기록 복사');
    exp.addEventListener('click', async () => {
      const r = await exportJson();
      exp.textContent = r === 'copied' ? '복사됨 — 메신저에 붙여넣어 보내 주세요' : r === 'downloaded' ? '파일로 저장했습니다' : '복사하지 못했습니다';
      setTimeout(() => (exp.textContent = '테스트 기록 복사'), 2600);
    });
    row.append(start, exp);
    p.append(row, el('div', 'meta-line', `이번 세션 ${sum.runs}판 · 이 기기 누적 ${totalRuns()}판 · 10분 생존 시 승리`));
    this.titleOv.append(p);
    this.titleOv.classList.add('on');

    const go = () => {
      window.removeEventListener('keydown', onKey);
      this.titleOv.classList.remove('on');
      onStart();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        go();
      }
    };
    start.addEventListener('click', go);
    window.addEventListener('keydown', onKey);
    start.focus();
  }

  // ------------------------------------------------------------------ level up
  showLevelUp(choices: CardDef[], s: Sim, onPick: (i: number, auto: boolean) => void) {
    this.lvlOv.innerHTML = '';
    const wrap = el('div', 'lvl-wrap interactive');
    const queued = s.levelQueue > 0 ? ` · 남은 선택 ${s.levelQueue + 1}` : '';
    wrap.append(el('div', 'lvl-title', `LEVEL ${s.level}${queued}`), el('div', 'lvl-sub', '패치 노트를 하나 고르세요'));
    const cards = el('div', 'cards');
    const buttons: HTMLButtonElement[] = [];
    choices.forEach((c, i) => {
      const b = el('button', `card ${c.kind}`);
      const have = s.cardCounts[c.id] ?? 0;
      const kindLabel = c.kind === 'weapon' ? (have ? `WEAPON · LV ${have} → ${have + 1}` : 'NEW WEAPON') : KIND_LABEL[c.kind];
      const stack = c.id === 'mend' ? '반복 가능' : c.kind === 'weapon' ? `최대 LV ${c.max}` : c.max > 1 ? `보유 ${have} / ${c.max}` : '1회 한정';
      b.innerHTML = `
        <div class="card-top"><span class="card-kind">${kindLabel}</span><span class="card-key">${i + 1}</span></div>
        <div class="card-name">${c.name}</div>
        <div class="card-desc">${c.desc}</div>
        <div class="card-stack">${stack}</div>`;
      b.addEventListener('click', () => pick(i, false));
      cards.append(b);
      buttons.push(b);
    });
    wrap.append(cards);

    // auto-pick countdown: a draining bar plus the seconds left
    const timer = el('div', 'auto-timer');
    const bar = el('div', 'auto-bar');
    const fill = el('i');
    bar.append(fill);
    const label = el('div', 'auto-label');
    timer.append(bar, label);
    wrap.append(timer);
    this.lvlOv.append(wrap);
    this.lvlOv.classList.add('on');

    // brief input lock so a held movement key or a stray click can't pick a card
    let armed = false;
    let done = false;
    setTimeout(() => (armed = true), 280);
    const start = performance.now();
    const total = AUTO_PICK_SECONDS * 1000;
    const tick = () => {
      if (done) return;
      const left = Math.max(0, total - (performance.now() - start));
      fill.style.transform = `scaleX(${left / total})`;
      label.textContent = `${(left / 1000).toFixed(1)}초 후 무작위 선택`;
      timer.classList.toggle('urgent', left < 3000);
      if (left <= 0) {
        const i = Math.floor(Math.random() * choices.length);
        buttons[i]?.classList.add('auto-picked');
        armed = true;
        pick(i, true);
        return;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);

    const pick = (i: number, auto: boolean) => {
      if (!armed || done) return;
      done = true;
      this.hideLevelUp();
      onPick(i, auto);
    };
    this.lvlHandler = (e: KeyboardEvent) => {
      const n = Number(e.key);
      if (n >= 1 && n <= choices.length) pick(n - 1, false);
    };
    window.addEventListener('keydown', this.lvlHandler);
  }

  hideLevelUp() {
    this.lvlOv.classList.remove('on');
    if (this.lvlHandler) window.removeEventListener('keydown', this.lvlHandler);
    this.lvlHandler = null;
  }

  get levelUpOpen() {
    return this.lvlOv.classList.contains('on');
  }

  // ------------------------------------------------------------------ pause
  showPause(on: boolean, onResume: () => void, onQuit: () => void, sim?: Sim) {
    this.pauseOv.classList.toggle('on', on);
    if (!on) return;
    this.pauseOv.innerHTML = '';
    const p = el('div', 'panel pause-panel interactive');
    p.append(el('h3', '', 'PAUSED'));
    if (sim) {
      // current build, grouped by card kind
      const groups: [string, string][] = [['weapon', '무기'], ['gear', '장비'], ['rule', '규칙'], ['cursed', '저주']];
      const build = el('div', 'build');
      for (const [kind, label] of groups) {
        const items = Object.entries(sim.cardCounts)
          .map(([id, n]) => ({ d: CARD_BY_ID[id], n }))
          .filter((x) => x.d && x.d.kind === kind);
        if (!items.length) continue;
        const col = el('div', 'build-col');
        col.append(el('div', 'build-h', label));
        for (const { d, n } of items) col.append(el('div', `chip ${d.kind}`, d.name + (n > 1 ? `<span class="n">×${n}</span>` : '')));
        build.append(col);
      }
      if (build.childElementCount) p.append(build);
    }
    const row = el('div', 'row');
    row.style.justifyContent = 'center';
    const r = el('button', 'btn primary', '계속하기<span class="k">ESC</span>');
    const q = el('button', 'btn ghost', '포기하고 결과 보기');
    r.addEventListener('click', onResume);
    q.addEventListener('click', onQuit);
    row.append(r, q);
    p.append(row);
    this.pauseOv.append(p);
    r.focus();
  }

  // ------------------------------------------------------------------ result
  showResult(s: Sim, outcome: string, onFault: (f: Fault) => void, onRetry: () => void, onMenu: () => void) {
    this.resultOv.innerHTML = '';
    const won = outcome === 'won';
    const head = won ? 'SURVIVED' : outcome === 'fell' ? 'YOU FELL' : outcome === 'quit' ? 'RUN ENDED' : 'OVERWHELMED';
    const why = won
      ? '10분을 버텼습니다. 판은 아직 당신 편입니다.'
      : outcome === 'fell'
        ? '판 밖으로 떨어졌습니다.'
        : outcome === 'quit'
          ? '런을 중간에 끝냈습니다.'
          : '적에게 둘러싸여 쓰러졌습니다.';
    const xpTotal = s.stats.xpFromKills + s.stats.xpFromOverboard;
    const share = xpTotal > 0 ? Math.round((s.stats.xpFromOverboard / xpTotal) * 100) : 0;

    const p = el('div', 'panel result interactive');
    p.innerHTML = `
      <div class="eyebrow">Run report · seed ${s.seed}</div>
      <h2 class="${won ? 'win' : 'lose'}">${head}</h2>
      <p class="why">${why}</p>
      <div class="stats-grid">
        <div class="stat"><div class="v">${fmtTime(s.time)}</div><div class="l">생존 시간</div></div>
        <div class="stat gold"><div class="v">${s.stats.overboard.toLocaleString('en-US')}</div><div class="l">떨어뜨린 적</div></div>
        <div class="stat"><div class="v">${s.stats.kills.toLocaleString('en-US')}</div><div class="l">처치</div></div>
        <div class="stat gold"><div class="v">${s.stats.maxBurst}</div><div class="l">1초 최대 낙하</div></div>
        <div class="stat"><div class="v">${share}%</div><div class="l">낙하로 얻은 XP</div></div>
        <div class="stat"><div class="v">LV ${s.level}</div><div class="l">도달 레벨</div></div>
      </div>`;

    if (!won && outcome !== 'quit') {
      const sv = el('div', 'survey');
      sv.append(el('p', '', '이번 죽음은 누구 탓이었나요?'));
      const row = el('div', 'row');
      const mine = el('button', 'btn', '내 실수<span class="k">←</span>');
      const plate = el('button', 'btn', '억울함 (판 때문)<span class="k">→</span>');
      const thanks = el('div', 'thanks');
      const answer = (f: Fault) => {
        mine.classList.toggle('sel', f === 'mine');
        plate.classList.toggle('sel', f === 'plate');
        thanks.textContent = '기록했습니다. 감사합니다!';
        onFault(f);
      };
      mine.addEventListener('click', () => answer('mine'));
      plate.addEventListener('click', () => answer('plate'));
      row.append(mine, plate);
      sv.append(row, thanks);
      p.append(sv);
      this.resultHandler = (e: KeyboardEvent) => {
        if (e.key === 'ArrowLeft') answer('mine');
        else if (e.key === 'ArrowRight') answer('plate');
        else if (e.key === 'r' || e.key === 'R' || e.key === 'Enter') retry();
      };
    } else {
      this.resultHandler = (e: KeyboardEvent) => {
        if (e.key === 'r' || e.key === 'R' || e.key === 'Enter') retry();
      };
    }

    const row = el('div', 'row');
    const again = el('button', 'btn primary', '다시 하기<span class="k">R</span>');
    const menu = el('button', 'btn ghost', '타이틀로');
    row.append(again, menu);
    p.append(row);
    this.resultOv.append(p);
    this.resultOv.classList.add('on');

    const close = () => {
      this.resultOv.classList.remove('on');
      if (this.resultHandler) window.removeEventListener('keydown', this.resultHandler);
      this.resultHandler = null;
    };
    const retry = () => {
      close();
      onRetry();
    };
    again.addEventListener('click', retry);
    menu.addEventListener('click', () => {
      close();
      onMenu();
    });
    // delay key handling so the key that killed you doesn't skip the screen
    setTimeout(() => this.resultHandler && window.addEventListener('keydown', this.resultHandler), 400);
  }
}
