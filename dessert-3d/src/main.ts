import '@fontsource/jua/korean-400.css';
import '@fontsource/jua/latin-400.css';
import './style.css';
import * as THREE from 'three';
import {
  clearActors, dropMeteor, endMeteor, enemies, enemyPortrait, fxColor, lookOf, bigPortrait, portrait, removeUnit, spawnUnit, units, updateActors,
} from './actors';
import { Battle, type BattleEvent, type UpgradeKind } from './battle';
import { botThink } from './bot';
import {
  ATK_MAX, ATK_STEP, ATTACK_COST, ATTACK_KINDS, CARD_TIERS, CARD_TIME, DIFFS, ENEMIES, type EnemyKind, FAMS, type Fam, GRADES, ODDS_MAX, ODDS_TABLE, PARTY_NEED,
  PARTY_TIME, REROLL_COST, SELL_SUGAR, SETS, SET_NEED, SKILL_MAX, SKILLS, SLOTS, VS, WAVES, WAVE_TIME, cardById, giftSugar,
  type Standing, isLuckyWave, standing, waveBoss, waveKinds,
} from './data';
import { $, app, banner, fmt, hex, icon, pct, pulse, setText, setWidth, updateBanner } from './dom';
import { hostStart, net, openFriend, wireFriend } from './friend';
import { readAtk } from './net';
import { confirmBox, openOdds, pics, refreshPortraits, renderDiffs, seeFairy, setText2, syncGems, wireMenus } from './menus';
import * as Meta from './meta';
import { canInstall, finishRun, install, setShare, wireSocial } from './social';
import { save } from './meta';
import { setTune, sfx, syncAudio, unlockAudio, vibrate } from './sfx';
import {
  S, addShake, camera, canvas, hiRings, moodForWave, params, rangeRing, render, resize, screenOf, setMood, setPlate, setQuality,
  scene, setShakeOn, setTheme, showScene, slotAt, slotW, toW, updateStage,
} from './stage';
import { burst, confetti, floatText, later, shock, tween, updateVfx } from './vfx';

// ----------------------------------------------------------------------------- game state
type Mode = 'solo' | 'vs' | 'pvp';
const AI_NAME = '쿠키냥';
const PVP_SPEED = 1.5; // both players run at the same pace, whatever their own speed setting
const SPEEDS = [1, 2, 3];
const STEP = 1 / 60;

let b: Battle | null = null;
let ai: Battle | null = null;
let mode: Mode = 'solo';
let diff = 0;
let running = false;
let paused = false;
let acc = 0;
let aiThink = 0;
let t = 0;
let slowmo = 0;
let comboN = 0, comboT = 0;
let selected = -1;
let idleT = 0;
let settledWave = 0; // endless: waves already paid out
let speed = (() => {
  try {
    const s = Number(localStorage.getItem('dessert3d.speed'));
    return SPEEDS.includes(s) ? s : 1;
  } catch {
    return 1;
  }
})();
let atkSeen: number[] = [], fallT = 0, meLow = false; // versus
let lead: Standing = 0, lastLead: Standing = 0, turnAt = -99, judgedAt = 0, hpMe = 1, hpOpp = 1; // who is ahead
let oppLeftT = -1, oppEmo = 0, forfeitWin = false;
let recvPending = 0, recvShownAt = -99;
const skillFloatT = [0, 0, 0, 0];
const versusLike = () => mode !== 'solo';
const oppName = () => (mode === 'pvp' ? net.opp?.nick || '친구' : AI_NAME);

function newGame(m: Mode = mode, seedIn?: number) {
  mode = m;
  diff = m === 'solo' ? save.diff : 0;
  clearActors();
  const seed = seedIn ?? (Number(params.get('seed')) || Math.floor(Math.random() * 1e9));
  b = new Battle({ seed, hpMul: DIFFS[diff].hp, bonusSugar: Number(params.get('sugar')) || 0, versus: versusLike() });
  ai = m === 'vs' ? new Battle({ seed: seed + 7777, versus: true }) : null;
  aiThink = acc = slowmo = comboN = comboT = idleT = settledWave = recvPending = fallT = 0;
  atkSeen = [];
  meLow = false;
  lead = lastLead = 0;
  turnAt = -99;
  judgedAt = 0;
  hpMe = hpOpp = 1;
  oppLeftT = -1;
  oppEmo = net.opp?.emoN ?? 0;
  recvShownAt = -99;
  forfeitWin = false;
  running = true;
  paused = false;
  lastBoss = null;
  select(-1);
  app.classList.remove('in-lobby', 'party');
  app.classList.toggle('vs', versusLike());
  app.classList.toggle('pvp', m === 'pvp');
  $('start').classList.add('hide');
  for (const id of ['friend', 'upPanel', 'over', 'cards', 'pause', 'emoPick', 'emoSay', 'intro']) $(id).hidden = true;
  $('vsName').textContent = oppName();
  syncSpeed();
  syncSets();
  showScene('play');
  setMood('day');
  setTune('battle');
  banner(versusLike() ? `VS ${oppName()}` : 'WAVE 1', 'wave', versusLike() ? '체력이 먼저 0이 되면 져요' : DIFFS[diff].name);
  sfx.wave();
  if (versusLike()) versusTips();
  if (m === 'solo' && !save.tutorial && !params.has('notut')) startTutorial();
  else endTutorial(false);
  Object.assign(window, { __b: b, __ai: ai });
}

function toLobby() {
  running = false;
  paused = false;
  b = ai = null;
  clearActors();
  select(-1);
  endTutorial(false);
  for (const id of ['over', 'pause', 'cards', 'upPanel', 'intro', 'emoPick', 'emoSay']) $(id).hidden = true;
  if (mode === 'pvp') net.set({ st: 'lobby' });
  app.classList.remove('vs', 'pvp', 'party');
  app.classList.add('in-lobby');
  $('start').classList.remove('hide');
  showScene('lobby');
  setMood('day');
  setTune('lobby');
  syncGems();
  renderDiffs();
}

// ----------------------------------------------------------------------------- events
let lastBoss: EnemyKind | null = null;
function reveal(grade: number, note = '') {
  banner(`${GRADES[grade].name}!`, `g${grade}`, note || `${grade + 1}단계로 변신`);
  sfx.reveal(grade);
}
function handle(e: BattleEvent) {
  if (!b) return;
  switch (e.t) {
    case 'summon':
      spawnUnit(e.slot, e.fam, e.grade, 'summon');
      seeFairy(e.fam, e.grade);
      Meta.count('summon');
      if (e.grade === 4) Meta.count('mythic');
      sfx.pop(1 + e.grade * 0.1);
      if (e.free) floatText(slotW(e.slot).setY(1.4), '무료!', 'tag', true);
      if (e.grade >= 2) reveal(e.grade);
      break;
    case 'merge': {
      const fv = units[e.from], to = slotW(e.to);
      units[e.from] = null;
      setPlate(e.from, -1);
      if (selected === e.from || selected === e.to) select(-1);
      Meta.count('merge');
      if (e.topping) Meta.count('topping');
      if (e.grade === 4) Meta.count('mythic');
      seeFairy(e.fam, e.grade);
      if (fv) {
        const from = fv.g.position.clone();
        tween(0.13, (k) => fv.g.position.lerpVectors(from, to, k * k).setY(0.12 + Math.sin(k * Math.PI) * 0.6), () => fv.g.removeFromParent());
      }
      comboN = comboT > 0 ? comboN + 1 : 0;
      comboT = 2.2;
      const combo = comboN;
      const owner = b, uid = b.units[e.to]?.uid;
      later(0.13, () => {
        // the board may have changed during the hop: draw the fairy wherever it stands now, if it still exists
        const slot = b === owner ? owner.units.findIndex((u) => u && u.uid === uid) : -1;
        if (slot < 0) return;
        spawnUnit(slot, e.fam, e.grade, 'merge');
        const gc = GRADES[e.grade].color, at = to.clone().setY(0.6);
        // duels merge in quick chains: keep the rings small so the board stays readable
        const calm = versusLike();
        shock(to, gc, calm ? 1 : 1.4 + e.grade * 0.35);
        burst(at, 22 + e.grade * 12, [gc, 0xffffff, fxColor(e.fam), fxColor(e.fam, 1)], 3 + e.grade * 0.6, 0.075);
        sfx.merge(combo);
        vibrate(e.grade >= 3 ? [20, 40, 60] : 18);
        addShake(0.06 + e.grade * 0.04);
        if (combo >= 2) floatText(at.clone().setY(1.9), `${combo + 1} 콤보!`, 'combo', true);
        if (e.jackpot) floatText(at.clone().setY(1.5), '황금 반죽! 두 등급 상승', 'tag', true);
        else if (e.topping) floatText(at.clone().setY(1.5), `${FAMS[e.fam].name} 토핑!`, 'tag', true);
        if (e.grade >= 2) reveal(e.grade);
        if (e.grade >= 3) {
          if (!calm) for (let i = 0; i < 3; i++) later(i * 0.12, () => shock(to, gc, 3 + i * 1.4, 0.7));
          burst(at, 90, [gc, 0xffffff, 0xff8fab, 0x7fe0c4, 0x58b4ff], 6, 0.09, 7, 1.1, 5);
          addShake(0.3);
          if (mode === 'solo') slowmo = e.grade === 4 ? 0.55 : 0.3;
          if (e.grade === 4) confetti(110);
        }
      });
      break;
    }
    case 'sell':
      burst(slotW(e.slot).setY(0.5), 20, [0xffffff, 0xffe28a, 0xffb3c9], 3, 0.07);
      floatText(slotW(e.slot).setY(0.9), `+${e.sugar}`, 'sugar', true);
      removeUnit(e.slot);
      select(-1);
      sfx.coin(3);
      break;
    case 'shot': {
      const v = units[e.slot];
      if (!v) break;
      const p = toW(e.tx, e.ty), u = slotW(e.slot);
      v.kick = 1;
      v.yaw = THREE.MathUtils.clamp(Math.atan2(p.x - u.x, p.z - u.z), -0.9, 0.9);
      break;
    }
    case 'hit': {
      const v = enemies.get(e.enemy), at = toW(e.x, e.y, 0.45);
      if (v) {
        v.flash = 1;
        v.g.scale.setScalar(v.base * 1.12);
      }
      const fc = e.shielded ? 0x9be8ff : fxColor(e.fam);
      burst(at, e.crit ? 12 : 5, [fc, e.shielded ? 0xffffff : fxColor(e.fam, 1)], e.crit ? 3.4 : 2.2, 0.05, 8, 0.4, 2);
      if (e.splash > 0) shock(toW(e.x, e.y), fc, (e.splash * S) / 0.9, 0.35);
      if (e.shielded) sfx.shield();
      else if (e.crit) {
        floatText(at.setY(1.1), `${fmt(e.dmg)}!`, `crit f${e.fam}`, e.grade >= 2);
        sfx.crit();
        addShake(0.04);
      } else {
        floatText(at.setY(0.9), fmt(Math.max(1, e.dmg)), `f${e.fam}`);
        sfx.hit(e.fam);
      }
      break;
    }
    case 'kill': {
      const at = toW(e.x, e.y, 0.4);
      Meta.count('kill');
      burst(at, e.boss ? 80 : 14, [0xffffff, 0xffe28a, 0xc8a2ff, 0xff9ec0], e.boss ? 6 : 3, e.boss ? 0.12 : 0.07);
      floatText(at.setY(0.9), `+${e.sugar}`, 'sugar');
      if (!e.boss) {
        sfx.kill();
        break;
      }
      Meta.count('boss');
      shock(toW(e.x, e.y), 0xffc23a, 4, 0.7);
      confetti(70);
      banner('보스 처치!', 'g3', ENEMIES[e.kind].name);
      sfx.bossDown();
      addShake(0.35);
      vibrate([40, 30, 80]);
      if (mode === 'solo') slowmo = 0.5;
      break;
    }
    case 'skill': {
      const v = units[e.slot];
      if (v) v.kick = 1.4;
      const now = performance.now();
      if (now - skillFloatT[e.fam] > 1100) {
        skillFloatT[e.fam] = now;
        floatText(slotW(e.slot).setY(1.5), SKILLS[e.fam].name + '!', `skill f${e.fam}`, true);
      }
      if (e.fam === 3) {
        dropMeteor(e.id, e.x, e.y);
        sfx.charge(4);
      } else if (e.fam === 0) sfx.crit();
      else if (e.fam === 1) sfx.coin(2);
      break;
    }
    case 'meteor': {
      endMeteor(e.id);
      const at = toW(e.x, e.y);
      shock(at, 0xff9a3c, SKILLS[3].radius * S * 1.15, 0.5);
      shock(at, 0x9a5a3c, SKILLS[3].radius * S * 0.7, 0.35);
      burst(at.setY(0.4), 40, [0x7a4330, 0xff9a3c, 0xffe28a, 0xffffff], 5, 0.1, 10, 0.8, 4);
      addShake(0.18);
      sfx.hit(3);
      vibrate(20);
      break;
    }
    case 'freeze': {
      const at = toW(e.x, e.y);
      shock(at, 0x9be8ff, SKILLS[2].radius * S, 0.45);
      burst(at.setY(0.4), 18, [0xc8f4ff, 0xffffff, 0x7fd8ff], 2.6, 0.06, 3, 0.7, 1.5);
      break;
    }
    case 'heal': {
      const at = toW(e.x, e.y);
      shock(at, 0x8dffb0, e.r * S, 0.6);
      floatText(at.setY(1.3), '회복', 'heal');
      sfx.heal();
      break;
    }
    case 'burst':
      shock(toW(e.x, e.y), 0xc98a5a, e.r * S, 0.35);
      break;
    case 'boss': {
      const at = toW(e.x, e.y, 0.5);
      const say = { call: '부하 호출!', shield: '보호막!', dash: '돌진!', split: '갈라졌다!' }[e.act];
      floatText(at.clone().setY(2.2), say, 'boss-say', true);
      shock(at, e.act === 'shield' ? 0x9be8ff : 0xff6f91, 2, 0.5);
      if (e.act === 'shield') sfx.shield();
      else sfx.warn();
      break;
    }
    case 'move': {
      // battle already swapped; views still sit at their old slots
      const va = units[e.to], vb = units[e.from];
      units[e.to] = vb;
      units[e.from] = va;
      for (const [slot, v] of [[e.to, vb], [e.from, va]] as const) {
        setPlate(slot, v ? v.grade : -1);
        if (!v) continue;
        const st = v.g.position.clone(), home = slotW(slot).setY(0.12);
        tween(0.18, (k) => v.g.position.lerpVectors(st, home, 1 - Math.pow(1 - k, 3)));
      }
      select(-1);
      sfx.pop(0.8);
      break;
    }
    case 'set':
      syncSets();
      if (e.up) {
        pulse(document.querySelectorAll('#sets span')[e.fam], 'bump');
        floatText(new THREE.Vector3(-2.2, 0.4, -2.6), `${FAMS[e.fam].name} 세트 ${e.lv}단계!`, 'tag', true);
        sfx.topping();
      }
      break;
    case 'wave':
      onWave(e.n, e.boss);
      break;
    case 'topping':
      sfx.topping();
      pulse(topBtns[e.fam], 'bump');
      break;
    case 'party':
      app.classList.toggle('party', e.on);
      if (e.on) {
        Meta.count('party');
        banner('파티 타임!', 'party', '공격 속도 대폭 상승');
        sfx.party();
        confetti(120);
        vibrate([20, 30, 20, 30, 60]);
        addShake(0.15);
      }
      break;
    case 'partyReady':
      pulse($('party'), 'bump');
      sfx.reveal(1);
      if (!save.tutorial || save.runs < 1) coachTip('파티 게이지가 가득 찼어요! 눌러서 모두를 신나게 해 주세요', $('party'), 4.5);
      break;
    case 'offer':
      showCards();
      break;
    case 'card': {
      const c = cardById(e.id);
      Meta.count('card');
      $('cards').hidden = true;
      sfx.card(c.tier);
      banner(c.name, `card t${c.tier}`, c.now === 'cash' ? `설탕 +${giftSugar(b.wave)}` : c.desc);
      for (let i = 0; i < SLOTS; i++) if (units[i]) burst(slotW(i).setY(0.6), 5, [0xffe27a, 0xffffff], 1.6, 0.05, 6, 0.5, 2);
      break;
    }
    case 'upgrade': {
      sfx.reveal(1);
      vibrate(15);
      const label = e.kind === 'odds' ? '소환 확률 UP!' : e.kind === 'atk' ? '공격력 UP!' : `${SKILLS[+e.kind.slice(5)].name} UP!`;
      floatText(new THREE.Vector3(0, 0.8, 0), label, 'tag', true);
      for (let i = 0; i < SLOTS; i++) {
        const v = units[i];
        if (!v || (e.kind.startsWith('skill') && v.fam !== +e.kind.slice(5))) continue;
        v.kick = 1.2;
        burst(slotW(i).setY(0.6), 5, [0xffe27a, 0xffffff], 1.6, 0.05, 6, 0.5, 2);
      }
      renderUpPanel();
      renderUnitBar();
      break;
    }
    case 'attack': {
      pulse($('dOppFace'), 'hit');
      const from = e.slot >= 0 ? slotW(e.slot).setY(0.8) : new THREE.Vector3(0, 0.6, 0);
      fly(e.king ? 'king' : e.kind, from, $('dOppFace'), Math.min(6, e.n + (e.king ? 1 : 0)));
      if (e.why === 'kill') break;
      const n = e.n + (e.king ? 1 : 0), big = e.king || n >= 5;
      const say = e.king ? '왕개미 대장 출동!' : e.why === 'combo' ? `${e.combo}콤보 공격! ${n}마리` : e.why === 'clear' ? `싹쓸이 공격! ${n}마리` : `공격! ${n}마리`;
      floatText(from.clone().setY(2.3), say, big ? 'atk big' : 'atk', true);
      sfx.coin(big ? 5 : 3);
      if (big) vibrate([15, 25, 40]);
      break;
    }
    case 'incoming':
      pulse($('raid'), 'in');
      sfx.warn();
      if (e.king || e.n >= 6) vibrate([30, 40, 30]);
      if (save.vsWins + save.vsLosses < 5) coachTip('공격이 와요! 지금 합성하면 막을 수 있어요', null, 3.5);
      break;
    case 'blocked':
      floatText(new THREE.Vector3(-1.6, 0.9, -2.6), e.left ? `${e.n}마리 막았다!` : '전부 막았다!', 'block', true);
      sfx.shield();
      break;
    case 'received':
      // calm feedback: pulse the counter, and announce batches at most every 4 s
      recvPending += e.n;
      pulse($('dMeFace'), 'hit');
      if (t - recvShownAt > 4) flushRecv();
      break;
    case 'rage':
      later(1.3, () => running && banner(`공격 ${e.mul}배!`, 'party', '이제부터 모든 공격이 세져요'));
      break;
    case 'escape':
      floatText(toW(e.x, e.y, 1), '황금 개미가 도망갔어요', 'warn', true);
      break;
    case 'lucky': {
      const at = toW(e.x, e.y, 0.6);
      burst(at, 60, [0xffd65c, 0xfff3b0, 0xffffff], 5, 0.09, 7, 1, 4);
      const [title, sub] = e.sugar ? ['설탕 대박!', `설탕 +${e.sugar}`]
        : e.prize === 'attack' ? ['대공격!', '한꺼번에 몰려가요'] : e.prize === 'topping' ? ['토핑 대박!', '토핑 3개를 받았어요']
          : ['요정이 쑥쑥!', `${FAMS[e.fam].name} 요정이 ${e.grade + 1}단계로 자랐어요`];
      banner(title, 'g3', sub);
      if (e.slot >= 0) {
        if (selected === e.slot) select(-1);
        spawnUnit(e.slot, e.fam, e.grade, 'merge');
        seeFairy(e.fam, e.grade);
        shock(slotW(e.slot), GRADES[e.grade].color, 2.6, 0.6);
      }
      sfx.reveal(3);
      confetti(50);
      break;
    }
    case 'end':
      if (!running) break;
      if (mode === 'pvp') {
        // tell the other side when we fell; pvpTick settles it, in case both fell at the same moment
        net.set({ st: 'over', t: clockOf(b), wave: b.wave, kills: b.stats.kills });
        void net.push(true);
      } else if (mode === 'vs') endVersus(false);
      else endSolo(e.won);
      break;
  }
}
function flushRecv() {
  if (!recvPending) return;
  floatText(new THREE.Vector3(-3, 0.6, -2.9), `개미 ${recvPending}마리 침공!`, 'warn', true);
  sfx.warn();
  recvPending = 0;
  recvShownAt = t;
}

function onWave(n: number, boss: EnemyKind | null) {
  Meta.count('wave', n);
  setMood(moodForWave(n));
  if (boss) {
    lastBoss = boss;
    $('bName').textContent = ENEMIES[boss].name;
    $('bIco').innerHTML = `<img src="${enemyPortrait(boss)}" alt="">`;
    banner('보스 등장!', 'boss', ENEMIES[boss].name);
    sfx.boss();
  } else if (n > 1) {
    banner(`WAVE ${n}`, 'wave', versusLike() ? (isLuckyWave(n) ? '황금 개미를 잡아라!' : '') : n === WAVES ? '마지막 웨이브!' : '');
    sfx.wave();
  }
  setTune(boss ? 'boss' : 'battle');
  const kinds = [...(boss ? [boss] : []), ...waveKinds(n), ...(versusLike() && isLuckyWave(n) ? ['lucky' as const] : [])];
  const fresh = kinds.filter((k) => !save.seenEnemy.includes(k));
  for (const k of fresh) save.seenEnemy.push(k);
  if (fresh.length && n > 1) introduce(fresh[0]);
  const nb = waveBoss(n + 1), last = n >= WAVES && !b?.endless && !versusLike();
  $('next').innerHTML = last ? '' : `<span>다음</span>${[...(nb ? [nb] : []), ...waveKinds(n + 1)].map((k) => `<img class="${ENEMIES[k].boss ? 'bossy' : ''}" src="${enemyPortrait(k)}" alt="${ENEMIES[k].name}">`).join('')}`;
}
/** First meeting with an enemy: a short non-blocking card with how to beat it. */
let introSeq = 0;
function introduce(k: EnemyKind) {
  const el = $('intro'), my = ++introSeq;
  el.innerHTML = `<img src="${enemyPortrait(k)}" alt=""><div><small>${ENEMIES[k].boss ? '새로운 보스' : '새로운 적'}</small><b>${ENEMIES[k].name}</b><p>${ENEMIES[k].desc}<br>${ENEMIES[k].tip}</p></div>`;
  if (versusLike()) $('coach').hidden = true; // same spot in a duel
  el.hidden = false;
  pulse(el, 'in');
  setTimeout(() => my === introSeq && (el.hidden = true), 5200);
}

// ----------------------------------------------------------------------------- results
let lastScore: Meta.Score | null = null;
function endSolo(cleared: boolean) {
  const bt = b!;
  running = false;
  const wasEndless = bt.endless;
  const gems = wasEndless
    ? Math.round((bt.wave - settledWave) * 3 * DIFFS[diff].gem * Meta.event.mul)
    : Meta.gemsForRun(bt.wave, cleared, diff);
  const xp = Math.round((wasEndless ? bt.wave - settledWave : bt.wave + (cleared ? 20 : 0)) * 6 * DIFFS[diff].gem);
  settledWave = bt.wave;
  save.gems += gems;
  if (!wasEndless) {
    save.runs++;
    Meta.count('run');
  }
  const opened = cleared && !save.cleared[diff] && diff < 2;
  if (cleared) {
    save.wins++;
    save.cleared[diff] = true;
  }
  save.best = Math.max(save.best, cleared ? WAVES + 1 : Math.min(bt.wave, WAVES));
  save.bests[diff] = Math.max(save.bests[diff], bt.wave);
  save.tutorial = true;
  // a cleared run that went on into endless mode is ranked once, with its final score
  if (wasEndless) save.scores = save.scores.filter((x) => x !== lastScore);
  const s = bt.score;
  lastScore = { score: s, wave: bt.wave, diff, date: Meta.today().slice(5).replace('-', '/') };
  const best = Meta.addScore(lastScore);
  Meta.store();
  setTune('lobby');
  if (cleared) {
    confetti(200);
    sfx.win();
  } else sfx.lose();
  later(cleared ? 1.3 : 0.9, () => {
    if (b !== bt || running) return;
    $('overTitle').textContent = cleared ? '진열장을 지켰어요!' : wasEndless ? '무한 도전 끝!' : '진열장이 털렸어요…';
    $('overSub').textContent = `${DIFFS[diff].name} · ${cleared ? `${WAVES} 웨이브 전부 클리어` : `웨이브 ${bt.wave}까지 버텼어요`}`;
    $('overScore').innerHTML = `<b>${fmt(s)}</b><span>점</span>${best ? '<em>신기록!</em>' : ''}`;
    $('overHint').textContent = opened ? `${DIFFS[diff + 1].name} 난이도가 열렸어요!` : cleared ? '무한 모드에서 더 높은 점수를 노려 보세요' : tipFor(bt);
    finishRun('solo', xp, s, bt.wave, diff);
    showOver(gems, cleared && !wasEndless, { title: `${DIFFS[diff].name} · 웨이브 ${bt.wave}`, big: fmt(s), unit: '점', line: cleared ? '진열장을 끝까지 지켰어요!' : '너는 어디까지 버틸 수 있어?' });
  });
}
/** One concrete suggestion based on how the run was played. */
function tipFor(bt: Battle) {
  if (bt.stats.parties === 0) return '파티 게이지가 차면 파티 버튼을 눌러 보세요';
  if (bt.atkLv + bt.oddsLv + bt.skillLv.reduce((a, x) => a + x, 0) < 6) return '남는 설탕은 강화에 쓰면 훨씬 세져요';
  if (bt.stats.toppingMerges < 3) return '토핑을 켜고 합성하면 원하는 세트를 맞출 수 있어요';
  if (bt.setLv.every((l) => l < 2)) return `같은 종류 ${SET_NEED[1]}마리를 모으면 세트 효과가 커져요`;
  if (lastBoss && bt.enemies.some((e) => e.boss)) return `${ENEMIES[lastBoss].name}: ${ENEMIES[lastBoss].tip}`;
  return '보스가 나올 때까지 파티 타임을 아껴 보세요';
}
const clockOf = (bt: Battle) => Math.floor(bt.time * 10);
const rateOf = () => (mode === 'pvp' ? PVP_SPEED : speed);
/** One concrete suggestion for the next match. */
function versusTip(bt: Battle) {
  if (!bt.setLv.includes(2)) return `같은 종류 ${SET_NEED[1]}마리를 모으면 공격이 ${VS.setBonus}배가 돼요`;
  if (bt.received > 10 && bt.blocked < bt.received * 0.3) return '공격 예고가 뜨면 바로 합성해서 막아 보세요';
  if (bt.bigHit < 6) return '짝을 모아 두었다가 연달아 합성하면 큰 공격이 돼요';
  if (bt.atkLv < 4) return '남는 설탕은 전체 공격력 강화에 써 보세요';
  return '황금 개미를 꼭 잡아 보세요. 한 방에 뒤집을 수 있어요';
}
/** The first few matches explain the rules while playing. */
function versusTips() {
  if (save.vsWins + save.vsLosses >= 3) return;
  const bt = b, say = (at: number, text: string) => later(at, () => b === bt && running && !b?.offer && coachTip(text, null, 4.5));
  later(2, () => b === bt && running && !b?.offer && coachTip('막대는 두 사람의 체력이에요<br>먼저 0이 되면 져요!', $('dMeHp'), 5.5));
  say(9, '3단계 이상을 만들면 상대에게 공격이 날아가요');
  say(16, '짝을 모아 두었다가 연달아 합성하면<br>콤보로 더 큰 공격이 돼요');
  say(26, '가장 많이 모은 요정에 따라<br>보내는 적의 종류가 달라져요');
}
function endVersus(won: boolean) {
  if (!running || !b) return;
  const bt = b, st = bt.stats, name = oppName();
  running = false;
  bt.over = true;
  if (ai) ai.over = true;
  if (mode === 'pvp') {
    // the winner's clock is always later, so both sides agree
    net.set({ st: 'over', wave: bt.wave, kills: st.kills, t: Math.max(clockOf(bt), won ? (net.opp?.t ?? 0) + 1 : 0) });
    void net.push(true);
  }
  const gems = Meta.gemsForVersus(won);
  save.gems += gems;
  if (won) save.vsWins++;
  else save.vsLosses++;
  Meta.count('vs');
  Meta.store();
  setTune('lobby');
  $('cards').hidden = true;
  banner(won ? '승리!' : '패배…', won ? 'g3' : 'boss');
  if (won) {
    confetti(200);
    sfx.win();
  } else sfx.lose();
  later(1.3, () => {
    if (b !== bt || running) return;
    $('overTitle').textContent = won ? '대결 승리!' : '대결 패배…';
    const secs = Math.floor(bt.time / rateOf());
    $('overSub').textContent = `${name} 상대로 ${Math.floor(secs / 60)}분 ${secs % 60}초 · 웨이브 ${bt.wave}`;
    $('overScore').innerHTML = `<b>${fmt(bt.sent)}</b><span>보냄</span><i></i><b>${fmt(bt.blocked)}</b><span>막음</span>`;
    $('overHint').textContent = forfeitWin ? '상대가 대결을 떠나서 승리했어요' : won ? `가장 큰 공격: ${bt.bigHit >= 10 ? '왕개미 대장' : `한 번에 ${bt.bigHit}마리`}` : versusTip(bt);
    finishRun(mode === 'pvp' ? 'pvp' : 'vs', won ? 80 : 40);
    showOver(gems, false, { title: won ? '대결 승리!' : '아쉬운 한 판', big: `웨이브 ${bt.wave}`, unit: '까지 버텼어요', line: `공격 ${bt.sent}마리를 보내고 ${bt.blocked}마리를 막았어요` });
  });
}
function showOver(gems: number, canEndless: boolean, card: { title: string; big: string; unit: string; line: string }) {
  const st = b!.stats, total = Math.max(1, st.dmg.reduce((a, x) => a + x, 0));
  const mvp = b!.units.reduce((m, u) => (u && (!m || u.dealt > m.dealt) ? u : m), null);
  $('overMvp').innerHTML = `${mvp ? `<figure><img src="${portrait(mvp.fam, lookOf(mvp.fam), mvp.grade)}" alt=""><figcaption>오늘의 MVP<b>${GRADES[mvp.grade].name} ${FAMS[mvp.fam].name}</b></figcaption></figure>` : ''}
    <div class="share">${FAMS.map((f, i) => `<div><span>${f.name}</span><i><u style="width:${(st.dmg[i] / Math.max(...st.dmg, 1)) * 100}%;background:${hex(f.color)}"></u></i><b>${Math.round((st.dmg[i] / total) * 100)}%</b></div>`).join('')}</div>`;
  const rows: [string, string][] = [['처치', fmt(st.kills)], ['보스', fmt(st.bosses)], ['합성', fmt(st.merges)]];
  $('overStats').innerHTML = rows.map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('');
  setShare({ ...card, fam: mvp?.fam ?? 0, grade: mvp?.grade ?? 1 });
  $('overGems').textContent = `+${gems}`;
  $('endless').hidden = !canEndless;
  $('again').textContent = mode === 'pvp' ? (net.me.host ? '다시 대결' : '대기실로') : '다시 하기';
  $('over').hidden = false;
  syncGems();
}

// ----------------------------------------------------------------------------- cards
function showCards() {
  if (!b?.offer) return;
  $('upPanel').hidden = true;
  $('cardRow').innerHTML = b.offer.map((id, i) => {
    const c = cardById(id), n = b!.cards[id] ?? 0;
    return `<button class="rcard t${c.tier}" data-card="${i}" style="--i:${i}"><span class="r-tier">${CARD_TIERS[c.tier]}</span><span class="r-ico">${icon(c.icon)}</span><b>${c.name}</b><p>${c.now === 'cash' ? `지금 바로 설탕 +${giftSugar(b!.wave)}` : c.desc}</p>${n ? `<small>보유 ${n}장</small>` : ''}</button>`;
  }).join('');
  const rr = $('reroll') as HTMLButtonElement;
  rr.innerHTML = b.rerolled ? '다시 뽑기는 한 번만 돼요' : `다시 뽑기 <i class="cube"></i>${REROLL_COST}`;
  rr.disabled = b.rerolled || b.sugar < REROLL_COST;
  $('cardsSub').textContent = '한 장을 골라요. 이번 판 동안 계속 적용돼요.';
  $('cards').classList.toggle('live', versusLike());
  $('cards').hidden = false;
  sfx.card(0);
}

// ----------------------------------------------------------------------------- input: tap to inspect, double-tap or drag to merge
const ray = new THREE.Raycaster();
const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.1);
const ndc = new THREE.Vector2();
const hitPt = new THREE.Vector3();
let drag: { slot: number; uid: number; moved: boolean; sx: number; sy: number } | null = null;
let lastTap = { slot: -1, at: 0 };

function pick(ev: PointerEvent) {
  const r = canvas.getBoundingClientRect();
  ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  return ray.ray.intersectPlane(ground, hitPt) ? hitPt : null;
}
const playable = () => running && !paused && !!b;
canvas.addEventListener('pointerdown', (ev) => {
  if (!playable() || drag) return;
  $('upPanel').hidden = true;
  $('emoPick').hidden = true;
  const p = pick(ev), s = p ? slotAt(p) : -1;
  if (s < 0 || !units[s] || !b!.units[s]) return select(-1);
  drag = { slot: s, uid: b!.units[s]!.uid, moved: false, sx: ev.clientX, sy: ev.clientY };
  units[s]!.lifted = true;
  canvas.setPointerCapture(ev.pointerId);
  sfx.tap();
  for (let i = 0; i < SLOTS; i++) hiRings[i].visible = b!.canMerge(s, i);
});
canvas.addEventListener('pointermove', (ev) => {
  if (!drag) return;
  if (Math.hypot(ev.clientX - drag.sx, ev.clientY - drag.sy) > 8) drag.moved = true;
  const p = pick(ev), v = units[drag.slot];
  if (drag.moved && p && v) v.g.position.set(p.x, v.g.position.y, p.z + 0.25);
});
function endDrag(ev: PointerEvent) {
  if (!drag) return;
  const { slot: from, uid, moved } = drag;
  drag = null;
  hiRings.forEach((h) => (h.visible = false));
  const v = units[from];
  if (v) v.lifted = false;
  if (!playable() || b!.units[from]?.uid !== uid) return;
  const p = pick(ev), to = p ? slotAt(p) : -1;
  if (!moved) {
    const now = performance.now();
    if (lastTap.slot === from && now - lastTap.at < 340) {
      lastTap.slot = -1;
      const mate = b!.partner(from);
      if (mate >= 0) b!.merge(mate, from);
      else floatText(slotW(from).setY(1.2), '합칠 짝이 없어요', 'warn', true);
      return;
    }
    lastTap = { slot: from, at: now };
    return select(selected === from ? -1 : from);
  }
  if (to >= 0 && to !== from && (b!.canMerge(from, to) ? b!.merge(from, to) : b!.move(from, to))) return;
  if (v) {
    const home = slotW(from).setY(0.12), st = v.g.position.clone();
    tween(0.16, (k) => v.g.position.lerpVectors(st, home, 1 - Math.pow(1 - k, 3)));
  }
}
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);

function select(slot: number) {
  selected = slot;
  const u = slot >= 0 ? b?.units[slot] : null;
  rangeRing.visible = !!u;
  $('unitBar').hidden = !u;
  $('trayLabel').style.visibility = u ? 'hidden' : '';
  if (!u) return;
  const p = slotW(slot);
  rangeRing.position.set(p.x, 0.24, p.z);
  (rangeRing.material as THREE.MeshBasicMaterial).color.set(FAMS[u.fam].color).multiplyScalar(1.5);
  renderUnitBar();
}
function renderUnitBar() {
  const u = selected >= 0 ? b?.units[selected] : null;
  if (!u || !b) return;
  rangeRing.scale.setScalar(b.rangeOf(u.fam) * S);
  const g = GRADES[u.grade];
  $('unitBar').innerHTML = `<img src="${portrait(u.fam, lookOf(u.fam), u.grade)}" alt=""><div><b style="--gc:${u.grade ? g.css : '#fff'}">${g.name} ${FAMS[u.fam].name}</b><span>${u.grade + 1}단계 · 공격 ${fmt(b.unitDps(u) * 10)}</span></div>
    ${b.partner(selected) >= 0 ? '<button id="uMerge">합성</button>' : ''}<button id="uSell">보내기 <i class="cube"></i>${SELL_SUGAR[u.grade]}</button>`;
}

// ----------------------------------------------------------------------------- HUD
const topBtns: HTMLButtonElement[] = [];
function trySummon(quiet = false) {
  if (!playable() || !b) return false;
  if (tut.on && tut.step === 0) return tutorialSummon();
  if (b.summon() >= 0) return true;
  if (quiet) return false;
  sfx.denied();
  pulse($('summon'), 'no');
  floatText(new THREE.Vector3(0, 0.5, 3.2), b.freeSlots === 0 ? '자리가 꽉 찼어요. 합치거나 보내 주세요' : '설탕이 부족해요', 'warn', true);
  return false;
}
function tryArm(i: number) {
  if (!playable() || !b) return;
  if (b.toppings[i] <= 0) return sfx.denied();
  b.arm(i as Fam);
  sfx.arm();
}
function tryParty() {
  if (!playable() || !b) return;
  if (!b.party()) {
    sfx.denied();
    if (b.partyT <= 0) floatText(new THREE.Vector3(2.4, 0.5, 3.2), '적을 잡으면 게이지가 차요', 'warn', true);
  }
}
function syncSpeed() {
  const v = mode === 'pvp' && !app.classList.contains('in-lobby') ? PVP_SPEED : speed;
  $('speed').querySelector('b')!.textContent = `×${v}`;
  $('speed').classList.toggle('fast', v > 1);
  $('speed').classList.toggle('turbo', v === 3);
}
function setPaused(on: boolean) {
  if (!running) return;
  // a friend battle cannot be stopped: the menu opens, the game goes on
  paused = on && mode !== 'pvp';
  $('pauseTitle').textContent = mode === 'pvp' ? '대결은 계속돼요!' : '잠깐 쉬어요';
  if (on) openOptions(true);
  else $('pause').hidden = true;
}
function openOptions(inGame: boolean) {
  const row = (k: 'bgm' | 'sfx' | 'vib' | 'shake', name: string) => `<button role="switch" aria-checked="${save[k]}" data-opt="${k}"><span>${name}</span><i></i></button>`;
  $('opts').innerHTML = `${row('bgm', '배경 음악')}${row('sfx', '효과음')}${row('vib', '진동')}${row('shake', '화면 흔들림')}
    <div class="seg"><span>그래픽</span>${([['auto', '자동'], ['high', '높음'], ['low', '낮음']] as const).map(([k, n]) => `<button class="${save.quality === k ? 'on' : ''}" data-q="${k}">${n}</button>`).join('')}</div>`;
  if (!inGame) $('opts').insertAdjacentHTML('beforeend', `${canInstall() ? '<button data-act="install"><span>홈 화면에 추가</span></button>' : ''}<button data-act="terms"><span>이용 안내와 개인정보</span></button>`);
  const cards = inGame && b ? Object.entries(b.cards) : [];
  $('myCards').innerHTML = cards.length ? `<small>모은 레시피</small>${cards.map(([id, n]) => `<span class="t${cardById(id).tier}" title="${cardById(id).desc}">${icon(cardById(id).icon)}${cardById(id).name}${n > 1 ? ` ×${n}` : ''}</span>`).join('')}` : '';
  if (!inGame) $('pauseTitle').textContent = '설정';
  $('quit').hidden = !inGame;
  $('resume').textContent = inGame ? '계속하기' : '닫기';
  $('pause').hidden = false;
}
function syncSets() {
  if (!b) return;
  $('sets').innerHTML = FAMS.map((f, i) => {
    const n = b!.setN[i], lv = b!.setLv[i];
    return `<span class="l${lv}" style="--fc:${hex(f.color)}"><img src="${pics[i]}" alt="${f.name}"><b>${n}/${lv ? SET_NEED[1] : SET_NEED[0]}</b></span>`;
  }).join('');
}

function buildHud() {
  const tray = $('tray');
  FAMS.forEach((f, i) => {
    const bt = document.createElement('button');
    bt.className = 'top-btn';
    bt.style.setProperty('--fc', hex(f.color));
    bt.innerHTML = `<img src="${pics[i]}" alt=""><span class="name">${f.name}</span><b class="badge">0</b>`;
    bt.addEventListener('click', () => tryArm(i));
    tray.appendChild(bt);
    topBtns.push(bt);
  });
  const pb = document.createElement('button');
  pb.id = 'party';
  pb.className = 'party-btn';
  pb.innerHTML = `<span class="p-in">${icon('party')}</span><span class="name">파티</span>`;
  pb.addEventListener('click', tryParty);
  tray.appendChild(pb);
  $('gIco').innerHTML = $('dOppFace').innerHTML = `<img src="${enemyPortrait('ant')}" alt="">`;
  $('dMeFace').innerHTML = `<img src="${pics[0]}" alt="">`;

  // hold the button to keep summoning
  const sm = $('summon');
  let hold = 0;
  const stop = () => clearTimeout(hold);
  sm.addEventListener('pointerdown', () => {
    if (!trySummon()) return;
    const again = () => {
      if (trySummon(true)) hold = window.setTimeout(again, 130);
    };
    hold = window.setTimeout(again, 380);
  });
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) sm.addEventListener(ev, stop);
  sm.addEventListener('click', (ev) => ev.detail === 0 && trySummon()); // keyboard activation

  $('waveBtn').addEventListener('click', () => {
    if (playable() && b!.callNext()) sfx.coin(4);
  });
  $('menuBtn').addEventListener('click', () => (sfx.tap(), setPaused(true)));
  $('setBtn').addEventListener('click', () => (sfx.tap(), openOptions(false)));
  $('resume').addEventListener('click', () => (sfx.tap(), running ? setPaused(false) : ($('pause').hidden = true)));
  $('quit').addEventListener('click', () => {
    confirmBox('그만할까요?', mode === 'solo' ? '지금까지 막은 웨이브만큼 보석을 받아요.' : '지금 나가면 패배로 기록돼요.', '그만하기', () => {
      if (!running || !b) return;
      paused = false;
      $('pause').hidden = $('cards').hidden = true;
      b.offer = null;
      if (mode === 'solo') {
        b.over = true;
        endSolo(false);
      } else endVersus(false);
    });
  });
  $('opts').addEventListener('click', (ev) => {
    const bt = (ev.target as HTMLElement).closest<HTMLElement>('button');
    if (!bt) return;
    if (bt.dataset.act) return bt.dataset.act === 'install' ? install() : void (location.href = './terms/');
    if (bt.dataset.q) {
      save.quality = bt.dataset.q as typeof save.quality;
      setQuality(save.quality);
    } else {
      const k = bt.dataset.opt as 'bgm' | 'sfx' | 'vib' | 'shake';
      save[k] = !save[k];
      setShakeOn(save.shake);
      unlockAudio();
      syncAudio();
    }
    Meta.store();
    sfx.tap();
    openOptions(running);
  });
  $('oddsBtn').addEventListener('click', () => (sfx.tap(), openOdds(b?.oddsLv ?? 0)));
  $('speed').addEventListener('click', () => {
    if (mode === 'pvp') return floatText(new THREE.Vector3(1.5, 0.5, -3), '친구 대결은 같은 속도로 해요', 'warn', true);
    speed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
    try {
      localStorage.setItem('dessert3d.speed', String(speed));
    } catch {
      /* private mode */
    }
    syncSpeed();
    sfx.tap();
  });
  $('sets').addEventListener('click', () => {
    if (!b) return;
    sfx.tap();
    $('oddsTitle').textContent = '세트 효과';
    $('oddsBody').innerHTML = `<div class="set-list">${FAMS.map((_, i) => `<p class="l${b!.setLv[i]}"><img src="${pics[i]}" alt=""><span>${setText2(i)}<small>지금 ${b!.setN[i]}마리${b!.setLv[i] ? ` · ${b!.setLv[i]}단계 적용 중` : ''}</small></span></p>`).join('')}</div>`;
    $('oddsNote').textContent = '진열장에 같은 종류가 모이면 모두가 강해져요. 레전더리는 2마리, 신화는 3마리로 쳐요.';
    $('odds').hidden = false;
  });
  $('unitBar').addEventListener('click', (ev) => {
    const id = (ev.target as HTMLElement).closest('button')?.id;
    if (!playable() || selected < 0 || !id) return;
    if (id === 'uSell') {
      const s = selected;
      if (b!.units[s]!.grade >= 3) confirmBox('정말 보낼까요?', `${GRADES[b!.units[s]!.grade].name} ${FAMS[b!.units[s]!.fam].name} 요정을 돌려보내요.`, '보내기', () => playable() && b!.sell(s));
      else b!.sell(s);
    } else if (id === 'uMerge') {
      const mate = b!.partner(selected);
      if (mate >= 0) b!.merge(mate, selected);
    }
  });
  $('cardRow').addEventListener('click', (ev) => {
    const bt = (ev.target as HTMLElement).closest<HTMLElement>('[data-card]');
    if (bt && running) b?.pick(+bt.dataset.card!);
  });
  $('reroll').addEventListener('click', () => running && b?.reroll());
  $('upIn').addEventListener('click', () => {
    if (!playable()) return;
    sfx.tap();
    $('upPanel').hidden = !$('upPanel').hidden;
    renderUpPanel();
  });
  $('upGrid').addEventListener('click', (ev) => {
    const bt = (ev.target as HTMLElement).closest<HTMLElement>('[data-up]');
    if (bt && playable() && !b!.upgrade(bt.dataset.up as UpgradeKind)) sfx.denied();
  });
  $('endless').addEventListener('click', () => {
    if (!b?.won) return;
    $('over').hidden = true;
    running = true;
    b.continueEndless();
    sfx.party();
  });
  $('toLobby').addEventListener('click', () => (sfx.tap(), toLobby()));
  $('again').addEventListener('click', () => {
    if (mode !== 'pvp') return newGame();
    if (net.me.host && net.opp) return hostStart();
    toLobby();
    openFriend();
  });
  $('talk').addEventListener('click', () => {
    if (mode !== 'pvp') return;
    sfx.tap();
    $('emoPick').hidden = !$('emoPick').hidden;
  });
  $('emoPick').innerHTML = EMOTES.map((e, i) => `<button data-emo="${i}"><img src="${pics[e.fam]}" alt=""><span>${e.text}</span></button>`).join('');
  $('emoPick').addEventListener('click', (ev) => {
    const bt = (ev.target as HTMLElement).closest<HTMLElement>('[data-emo]');
    if (!bt) return;
    net.set({ emo: +bt.dataset.emo!, emoN: net.me.emoN + 1 });
    void net.push(true);
    $('emoPick').hidden = true;
    sfx.pop(1.2);
  });
  addEventListener('keydown', (ev) => {
    if ((ev.target as HTMLElement).tagName === 'INPUT' || ev.repeat) return;
    if (ev.key === 'Escape' && running) setPaused(!!$('pause').hidden);
    if (!playable() || (ev.target as HTMLElement).tagName === 'BUTTON') return;
    if (ev.key === ' ') trySummon();
    else if (ev.key >= '1' && ev.key <= '4') tryArm(+ev.key - 1);
    else if (ev.key.toLowerCase() === 'q') tryParty();
  });
  addEventListener('contextmenu', (ev) => ev.preventDefault());
}
const EMOTES = [
  { fam: 0, text: '사랑해!' },
  { fam: 1, text: '메롱~' },
  { fam: 2, text: '살려줘!' },
  { fam: 3, text: '대단해!' },
];
let emoSeq = 0;
function sayEmote(i: number) {
  const e = EMOTES[i];
  if (!e) return;
  const el = $('emoSay'), my = ++emoSeq;
  el.innerHTML = `<img src="${pics[e.fam]}" alt=""><b>${e.text}</b>`;
  el.hidden = false;
  pulse(el, 'in');
  sfx.pop(1.4);
  setTimeout(() => my === emoSeq && (el.hidden = true), 2600);
}

function updateHud() {
  if (!b) return;
  setText('sugar', fmt(b.sugar));
  setText('cost', b.nextFree ? '무료' : String(b.cost));
  $('summon').classList.toggle('poor', b.sugar < b.cost || b.freeSlots === 0);
  setText('waveT', b.versus ? `WAVE ${b.wave}` : b.endless ? `무한 ${b.wave}` : `WAVE ${b.wave}/${WAVES}`);
  setWidth('waveBar', b.waveT / WAVE_TIME);
  const call = b.canCallNext && running;
  $('waveBtn').classList.toggle('call', call);
  $('waveNext').hidden = !call;
  if (call) setText('callBonus', `+${b.callBonus}`);
  const pr = b.pressure;
  setWidth('gBar', pr / b.limit);
  $('gauge').classList.toggle('danger', pr >= b.limit * 0.7);
  setText('gTxt', `${pr} / ${b.limit}`);
  setText('power', fmt(b.power));
  const op = mode === 'vs' && ai ? { pr: ai.pressure, max: ai.limit } : mode === 'pvp' && net.opp ? { ...net.opp, max: net.opp.lim } : null;
  if (op) {
    updateRaid();
    updateDuel(op.pr / op.max);
  }
  syncUpAfford();
  const boss = b.enemies.find((e) => e.alive && e.boss);
  $('boss').hidden = !boss;
  $('next').hidden = !!boss;
  if (boss) {
    setWidth('bBar', boss.hp / boss.maxHp);
    setWidth('bShield', boss.shield / boss.maxHp);
  }
  topBtns.forEach((bt, i) => {
    bt.classList.toggle('empty', b!.toppings[i] <= 0);
    bt.classList.toggle('armed', b!.armed === i);
    const bd = bt.lastElementChild!;
    if (bd.textContent !== String(b!.toppings[i])) bd.textContent = String(b!.toppings[i]);
  });
  const pb = $('party');
  const k = b.partyT > 0 ? b.partyT / (PARTY_TIME + b.mods.partyDur) : b.partyPts / PARTY_NEED;
  pb.style.setProperty('--k', `${Math.round(k * 100)}%`);
  pb.classList.toggle('ready', b.partyReady);
  pb.classList.toggle('on', b.partyT > 0);
  const lab = b.armed >= 0 ? `다음 합성 결과: <b>${FAMS[b.armed].name}</b> 확정!` : '토핑을 켜고 합성하면 결과 요정이 정해져요';
  if ($('trayLabel').dataset.v !== lab) {
    $('trayLabel').dataset.v = lab;
    $('trayLabel').innerHTML = lab;
  }
  if (b.offer && versusLike()) setText('cardsSub', `${Math.max(0, Math.ceil(CARD_TIME - b.offerT))}초 뒤에 자동으로 골라요. 게임은 계속돼요!`);
}

// ---- in-run upgrades (sugar) ----
const UP_KINDS: UpgradeKind[] = ['odds', 'atk', 'skill0', 'skill1', 'skill2', 'skill3'];
function upInfo(k: UpgradeKind) {
  const bt = b!;
  const to = (a: string, z: string, more: boolean) => (more ? `${a} → <em>${z}</em>` : a);
  if (k === 'odds') {
    const lv = bt.oddsLv, n = Math.min(lv + 1, ODDS_MAX);
    return { title: '소환 확률', lv, max: ODDS_MAX, img: '', line: `레어 이상 ${to(pct(1 - ODDS_TABLE[lv][0]), pct(1 - ODDS_TABLE[n][0]), lv < ODDS_MAX)}` };
  }
  if (k === 'atk') {
    const lv = bt.atkLv, p = (l: number) => `+${Math.round(l * ATK_STEP * 100)}%`;
    return { title: '전체 공격력', lv, max: ATK_MAX, img: '', line: to(p(lv), p(lv + 1), lv < ATK_MAX) };
  }
  const f = +k.slice(5), lv = bt.skillLv[f], more = lv < SKILL_MAX, n = Math.min(lv + 1, SKILL_MAX);
  const s0 = SKILLS[0], s1 = SKILLS[1], s2 = SKILLS[2], s3 = SKILLS[3];
  const text = [
    (l: number) => `${pct(s0.chance(l))} 확률 ×${s0.mul(l)}`,
    (l: number) => `${pct(s1.chance(l))} 확률 ${s1.extra(l)}연발`,
    (l: number) => `${pct(s2.chance(l))} 확률 ${s2.freeze(l).toFixed(1)}초`,
    (l: number) => `${s3.every(l)}타마다 ×${s3.mul(l).toFixed(1)}`,
  ][f];
  return { title: SKILLS[f].name, lv, max: SKILL_MAX, img: pics[f], line: to(text(lv), text(n), more) };
}
function renderUpPanel() {
  if ($('upPanel').hidden || !b) return;
  $('upGrid').innerHTML = UP_KINDS.map((k) => {
    const i = upInfo(k), c = b!.upgradeCost(k), maxed = !isFinite(c);
    return `<div class="up-cell" data-k="${k}">
      ${i.img ? `<img src="${i.img}" alt="">` : `<span class="up-ico ${k}"></span>`}
      <div class="uc-t"><b>${i.title}</b><span>Lv ${i.lv}/${i.max}</span></div>
      <p class="uc-l">${i.line}</p>
      <button class="ubuy${maxed ? ' max' : ''}" data-up="${k}" ${maxed ? 'disabled' : ''}>${maxed ? 'MAX' : `<i class="cube"></i>${c}`}</button>
    </div>`;
  }).join('');
  syncUpAfford();
}
function syncUpAfford() {
  if (!$('upPanel').hidden) document.querySelectorAll<HTMLElement>('#upGrid [data-up]').forEach((bt) => bt.classList.toggle('poor', b!.sugar < b!.upgradeCost(bt.dataset.up as UpgradeKind)));
  $('upIn').classList.toggle('ready', UP_KINDS.some((k) => b!.sugar >= b!.upgradeCost(k)));
}

// ----------------------------------------------------------------------------- first-run tutorial
const tut = { on: false, step: 0, t: 0, a: 11, z: 13 };
let coachT = 0;
/** Point at something with a speech bubble. Never blocks input. */
function coachTip(text: string, at: HTMLElement | null, secs: number) {
  if (versusLike() && running && !$('intro').hidden) return; // the new-enemy card uses that spot
  $('coachMsg').innerHTML = text;
  $('coach').hidden = false;
  coachT = secs;
  const f = $('finger');
  f.hidden = !at;
  f.style.animationName = '';
  if (!at) return;
  const r = at.getBoundingClientRect(), a = app.getBoundingClientRect();
  f.style.left = `${((r.left + r.width / 2 - a.left) / a.width) * 100}%`;
  f.style.top = `${((r.top + r.height * 0.55 - a.top) / a.height) * 100}%`;
}
function startTutorial() {
  Object.assign(tut, { on: true, step: 0, t: 0 });
  coachTip('소환을 눌러 디저트 요정을 불러 보세요!', $('summon'), 999);
}
function endTutorial(done: boolean) {
  tut.on = false;
  coachT = 0;
  $('coach').hidden = true;
  if (done) {
    save.tutorial = true;
    Meta.store();
  }
}
function tutorialSummon() {
  const slot = b!.summon({ fam: 0, slot: b!.summonN === 0 ? tut.a : tut.z });
  if (b!.summonN >= 2) {
    tut.step = 1;
    coachTip('똑같은 아기 요정 둘을 끌어서 합치면<br>디저트 옷을 입고 2단계가 돼요!', null, 999);
    $('finger').hidden = false;
  }
  return slot >= 0;
}
function updateTutorial(dt: number) {
  if (coachT > 0 && coachT < 900) {
    coachT -= dt;
    if (coachT <= 0) $('coach').hidden = true;
  }
  if (!tut.on || !b) return;
  tut.t += dt;
  if (tut.step === 1) {
    if (b.stats.merges > 0) {
      tut.step = 2;
      tut.t = 0;
      coachTip('잘했어요! 개미가 40칸을 채우면 지니까, 계속 소환하고 합쳐 주세요', $('gauge'), 5);
    } else {
      // ghost hand drags from one twin to the other
      const k = (tut.t % 1.8) / 1.3, p = slotW(tut.a).lerp(slotW(tut.z), Math.min(1, k)).setY(0.3), s = screenOf(p);
      $('finger').style.left = `${s.x}%`;
      $('finger').style.top = `${s.y}%`;
    }
  } else if (tut.step === 2 && tut.t > 7) {
    tut.step = 3;
    coachTip('토핑을 켜고 합성하면 원하는 요정이 나와요', topBtns[0], 5);
  } else if (tut.step === 3 && tut.t > 15) {
    tut.step = 4;
    coachTip('설탕이 남으면 강화로 더 세질 수 있어요', $('upIn'), 5);
  } else if (tut.step === 4 && tut.t > 21) endTutorial(true);
}
const tutorialHold = () => tut.on && tut.step < 2;

// ----------------------------------------------------------------------------- versus HUD
/** Little portraits hop from the board to the opponent's panel. */
function fly(kind: EnemyKind, from: THREE.Vector3, to: HTMLElement, n: number) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const s = screenOf(from), r = to.getBoundingClientRect(), a = app.getBoundingClientRect();
  const x1 = ((r.left + r.width / 2 - a.left) / a.width) * 100, y1 = ((r.top + r.height / 2 - a.top) / a.height) * 100;
  for (let i = 0; i < n; i++) {
    const el = Object.assign(document.createElement('img'), { src: enemyPortrait(kind), className: `fly${kind === 'king' && !i ? ' big' : ''}`, alt: '' });
    $('fx').appendChild(el);
    const mx = (s.x + x1) / 2 + (i % 2 ? 7 : -9), my = Math.min(s.y, y1) - 3 - i * 1.5;
    el.animate(
      [{ left: `${s.x}%`, top: `${s.y}%`, scale: 0.4 }, { left: `${mx}%`, top: `${my}%`, scale: 1.15, offset: 0.55 }, { left: `${x1}%`, top: `${y1}%`, scale: 0.5 }],
      { duration: 620, delay: i * 70, easing: 'cubic-bezier(.4, .1, .6, 1)', fill: 'both' },
    ).onfinish = () => el.remove();
  }
}
let kindShown = '', raidShown = '';
function updateRaid() {
  const bt = b!, inc = bt.incoming;
  // what is about to land, and how full it will make the case
  const room = inc.reduce((n, a) => n + ENEMIES[ATTACK_KINDS[a.k]].weight, 0);
  const el = $('raid');
  if (el.hidden === inc.length > 0) el.hidden = !inc.length;
  $('next').classList.toggle('off', inc.length > 0);
  // the striped part of my health is what this attack will take unless I block it
  const hp = Math.max(0, 1 - bt.pressure / bt.limit), hit = Math.min(hp, room / bt.limit);
  $('dMeHit').style.left = `${((hp - hit) * 100).toFixed(1)}%`;
  setWidth('dMeHit', hit);
  $('myAtk').classList.toggle('off', inc.length > 0);
  if (inc.length) {
    const by = ATTACK_KINDS.map((_, k) => inc.filter((a) => a.k === k).length);
    const key = by.join('.');
    if (key !== raidShown) {
      raidShown = key;
      const kinds = by.flatMap((n, k) => (n ? [k] : [])).sort((x, y) => ATTACK_COST[y] - ATTACK_COST[x] || by[y] - by[x]);
      $('raidWho').innerHTML = `${kinds.slice(0, 2).map((k) => `<img src="${enemyPortrait(ATTACK_KINDS[k])}" alt="${ENEMIES[ATTACK_KINDS[k]].name}">`).join('')}&nbsp;${inc.length}마리`;
    }
    setText('raidT', `${Math.max(0, inc[0].t / rateOf()).toFixed(1)}초`);
  } else raidShown = '';
  const kind = ATTACK_KINDS[bt.attackKind];
  if (kind !== kindShown) {
    kindShown = kind;
    $('vsKind').innerHTML = `<img src="${enemyPortrait(kind)}" alt="" title="지금 보내는 적: ${ENEMIES[kind].name}">`;
  }
}
/** Two health bars face to face, and one plain word for who is ahead. */
function updateDuel(oppShare: number) {
  const bt = b!, me = Math.max(0, 1 - bt.pressure / bt.limit), op = Math.max(0, 1 - oppShare);
  setWidth('dMeBar', me);
  setWidth('dOppBar', op);
  setText('dMeHp', `${Math.ceil(me * 100)}`);
  setText('dOppHp', `${Math.ceil(op * 100)}`);
  // judge on a short average: one big wave spawning must not flip the word
  const k = 1 - Math.exp((judgedAt - bt.time) / 0.9);
  judgedAt = bt.time;
  hpMe += (me - hpMe) * k;
  hpOpp += (op - hpOpp) * k;
  lead = standing(lead, hpMe, hpOpp);
  const lowMe = me < 1 - VS.crisisAt, lowOpp = op < 1 - VS.crisisAt;
  const say = lead > 0 ? (lowOpp ? '승리 눈앞!' : '이기는 중') : lead < 0 ? (lowMe ? '위험해요!' : '지는 중') : lowMe && lowOpp ? '둘 다 위험!' : '팽팽해요';
  const el = $('dSay');
  if (el.textContent !== say) {
    el.textContent = say;
    el.className = `d-say ${lead > 0 ? 'win' : lead < 0 ? 'lose' : ''}`;
    pulse(el, 'in');
  }
  $('dMe').classList.toggle('lead', lead > 0);
  $('dOpp').classList.toggle('lead', lead < 0);
  $('dMe').classList.toggle('low', lowMe);
  $('dOpp').classList.toggle('low', lowOpp);
  if (lead && lead !== lastLead) {
    if (lastLead && bt.time - turnAt > 8) {
      floatText(new THREE.Vector3(0, 0.8, -1), lead > 0 ? '역전했어요!' : '역전당했어요', lead > 0 ? 'atk big' : 'warn', true);
      turnAt = bt.time;
      if (lead > 0) sfx.coin(5);
    }
    lastLead = lead;
  }
  if (bt.crisis && !meLow) floatText(new THREE.Vector3(0, 0.8, 0.6), `역전 찬스! 공격 ${VS.crisis}배`, 'atk big', true);
  meLow = bt.crisis || (meLow && bt.pressure > bt.limit * 0.5);
}

// ----------------------------------------------------------------------------- friend battle and AI
/** The part of the opponent's running totals that has not been delivered yet. */
function takeNew(total: readonly number[]) {
  const d = total.map((n, k) => Math.max(0, n - (atkSeen[k] ?? 0)));
  atkSeen = total.map((n, k) => Math.max(n, atkSeen[k] ?? 0));
  return d;
}
function pvpTick(dt: number) {
  const bt = b!, o = net.opp, here = !!o && o.gid === net.me.gid;
  if (bt.over) {
    // I fell. If the opponent fell in the same moment, whoever held out longer wins.
    if (here && o.st === 'over') return endVersus(net.me.t > o.t || (net.me.t === o.t && (net.me.kills > o.kills || (net.me.kills === o.kills && net.me.host))));
    fallT += dt;
    if (fallT > 1.2) endVersus(false);
    return;
  }
  net.set({ wave: bt.wave, pr: bt.pressure, lim: bt.limit, kills: bt.stats.kills, atk: bt.atk.join('.'), t: clockOf(bt) });
  if (here) {
    oppLeftT = -1;
    const hit = takeNew(readAtk(o.atk));
    if (o.st === 'play') bt.receive(hit);
    if (o.emoN !== oppEmo) {
      oppEmo = o.emoN;
      sayEmote(o.emo);
    }
    if (o.st === 'over') endVersus(true);
    else if (o.st === 'lobby') {
      forfeitWin = true;
      endVersus(true);
    }
    return;
  }
  // the opponent left or never started this game: they forfeit after a grace period
  oppLeftT = oppLeftT < 0 ? 0 : oppLeftT + dt;
  if (oppLeftT > 15) {
    forfeitWin = true;
    endVersus(true);
  }
}
let aiGiven: number[] = [];
function aiTick(steps: number, dt: number) {
  if (!ai || !b) return;
  if (!ai.sent && !b.sent) aiGiven = [];
  for (let k = 0; k < steps && !ai.over; k++) ai.step(STEP);
  aiThink -= dt;
  if (aiThink <= 0) {
    aiThink = 0.9;
    botThink(ai);
  }
  ai.drain();
  const mine = b.atk.map((n, k) => n - (aiGiven[k] ?? 0));
  if (mine.some((n) => n > 0)) {
    ai.receive(mine);
    aiGiven = [...b.atk];
  }
  b.receive(takeNew(ai.atk));
  if (ai.over && running && !b.over) endVersus(true);
}

// ----------------------------------------------------------------------------- loop
const clock = new THREE.Clock();
const QUIET = new Set(['hit', 'shot', 'kill', 'skill', 'freeze', 'burst', 'heal']);
function frame() {
  requestAnimationFrame(frame);
  const raw = clock.getDelta(), dt = Math.min(0.05, raw);
  t += dt;
  let rate = 0;
  if (running && b && !paused && !tutorialHold() && !(b.offer && mode === 'solo')) {
    rate = mode === 'pvp' ? PVP_SPEED : speed;
    if (slowmo > 0) {
      slowmo -= dt;
      rate = 0.3;
    }
    // a friend battle never waits: catch up after the tab was in the background
    const lag = mode === 'pvp' && raw > 0.5 ? Math.min(raw, 40) : 0;
    acc += (lag || dt) * rate;
    let steps = 0;
    while (acc >= STEP && !b.over) {
      b.step(STEP);
      acc -= STEP;
      steps++;
    }
    if (lag) b.events = b.events.filter((e) => !QUIET.has(e.t));
    if (mode === 'vs') aiTick(steps, dt * rate);
    else if (mode === 'pvp') pvpTick(lag || dt);
  }
  if (b) for (const e of b.drain()) handle(e);
  if (recvPending && running && t - recvShownAt > 4) flushRecv();
  comboT = Math.max(0, comboT - dt);
  updateTutorial(dt);
  hintMerge(dt);
  updateVfx(dt);
  updateActors(b, dt, t, rate, app.classList.contains('in-lobby'));
  updateHud();
  updateBanner();
  net.tick(dt);
  updateStage(dt, t);
  render();
}
/** After a few idle seconds, wiggle a pair that can merge. */
function hintMerge(dt: number) {
  idleT = drag || comboT > 0 || !playable() ? 0 : idleT + dt;
  if (idleT < 4 || !b) return;
  idleT = 1;
  for (let i = 0; i < SLOTS; i++) {
    const m = b.units[i] ? b.partner(i) : -1;
    if (m < 0) continue;
    if (units[i]) units[i]!.hint = 0.9;
    if (units[m]) units[m]!.hint = 0.9;
    return;
  }
}

// ----------------------------------------------------------------------------- boot
async function boot() {
  try {
    await document.fonts.load('40px Jua', '말랑디저트수비대소환');
  } catch {
    /* fonts optional */
  }
  const forced = params.get('q'); // ?q=high or ?q=low pins the graphics level for testing
  setQuality(forced === 'high' || forced === 'low' ? forced : save.quality);
  setShakeOn(save.shake);
  addEventListener('resize', resize);
  refreshPortraits();
  buildHud();
  setTheme(save.theme);
  wireMenus();
  wireSocial();
  showScene('lobby', true);
  wireFriend((seed) => newGame('pvp', seed));
  $('startBtn').addEventListener('click', () => (unlockAudio(), newGame('solo')));
  $('vsBtn').addEventListener('click', () => (unlockAudio(), newGame('vs')));
  addEventListener('pointerdown', unlockAudio, { passive: true });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) return;
    Meta.store();
    if (running && !paused && mode !== 'pvp') setPaused(true);
  });
  // test hook: where a board slot is on screen
  Object.assign(window, {
    __net: net,
    __scene: scene,
    __portrait: portrait,
    __big: bigPortrait,
    __enemy: enemyPortrait,
    __slot: (i: number) => {
      const sp = screenOf(slotW(i).setY(0.1)), r = canvas.getBoundingClientRect();
      return { x: r.left + (sp.x / 100) * r.width, y: r.top + (sp.y / 100) * r.height };
    },
  });
  requestAnimationFrame(frame);
  requestAnimationFrame(() => requestAnimationFrame(() => {
    $('splash').classList.add('go');
    setTimeout(() => $('splash').remove(), 500);
  }));
}
boot();
