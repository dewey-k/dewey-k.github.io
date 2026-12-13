import Phaser from 'phaser';
import '@fontsource/jua/korean-400.css';
import '@fontsource/jua/latin-400.css';
import './style.css';
import { BattleScene, RunResult } from './BattleScene';
import { CANVAS_GLYPHS, H, W } from './data';
import { UPGRADES, copyLog, loadSave, logRun, patchLastRun, starsFor, upgradeCost, writeSave } from './meta';
import { UI } from './ui';
import { unlockAudio } from './sfx';

const params = new URLSearchParams(location.search);
const juice = params.get('juice') !== '0';
const fixedSeed = params.get('seed');
const debugSugar = +(params.get('sugar') ?? 0); // playtest/debug: extra starting sugar

async function loadFonts() {
  try {
    await Promise.all([document.fonts.load(`40px Jua`, CANVAS_GLYPHS), document.fonts.load('40px Jua', '진열장을지켰어요털렸어요몰려온드래그같은요정끼리합성돼요고르고하면결과계열이고정확률정보연출비교용부족해요꽉찼어요보세요처치마다얻어요획득적용')]);
  } catch {
    /* system font fallback */
  }
}

async function boot() {
  await loadFonts();
  const ui = new UI();
  let save = loadSave();
  let runIndex = 0;
  let awaitingReplay = false;

  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: 'game',
    backgroundColor: '#ffeaf0',
    scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH, width: W, height: H },
    render: { antialias: true },
    banner: false,
  });
  game.scene.add('battle', BattleScene, false);

  const upgrade = (k: 'atk' | 'sugar', rerender: () => void) => {
    const lvKey = k === 'atk' ? 'atkLv' : 'sugarLv';
    const lv = save[lvKey];
    const cost = upgradeCost(lv);
    if (lv >= UPGRADES[k].max || save.stars < cost) return;
    save.stars -= cost;
    save[lvKey] = lv + 1;
    writeSave(save);
    rerender();
  };

  const start = (voluntaryReplay: boolean) => {
    unlockAudio();
    if (awaitingReplay) patchLastRun({ replayedVoluntarily: voluntaryReplay });
    awaitingReplay = false;
    ui.hide();
    const seed = fixedSeed ? +fixedSeed : (Math.random() * 2 ** 31) | 0;
    runIndex++;
    game.scene.start('battle', {
      seed,
      juice,
      atkMul: 1 + save.atkLv * UPGRADES.atk.per,
      bonusSugar: save.sugarLv * UPGRADES.sugar.per + debugSugar,
      onOdds: () => {
        game.scene.pause('battle');
        ui.showOdds(() => game.scene.resume('battle'));
      },
      onEnd: (r: RunResult) => end(r, seed),
    });
  };

  const end = (r: RunResult, seed: number) => {
    const st = r.battle.stats;
    const earned = starsFor(r.wave, st.bosses, r.won);
    save.stars += earned;
    save.runs++;
    writeSave(save);
    logRun({
      runIndex, seed, juice, outcome: r.won ? 'win' : 'lose', wave: r.wave, seconds: Math.round(r.seconds), summons: st.summons, merges: st.merges,
      toppingMerges: st.toppingMerges, toppingsOffered: st.bosses * 2 + Math.floor(st.kills / 25) + 2, legendaries: st.legendaries, bestGrade: st.bestGrade,
      bosses: st.bosses, atkLv: save.atkLv,
    });
    awaitingReplay = true;
    game.scene.stop('battle');
    let chosen: string | undefined;
    const view = { won: r.won, wave: r.wave, seconds: r.seconds, legendaries: st.legendaries, merges: st.merges, toppingMerges: st.toppingMerges, bestGrade: st.bestGrade, starsEarned: earned };
    const show = () =>
      ui.showResult(view, save, {
        onReplay: () => start(true),
        onHome: () => {
          patchLastRun({ replayedVoluntarily: false });
          awaitingReplay = false;
          title();
        },
        onUpgrade: (k) => upgrade(k, show),
        onFavourite: (id) => {
          chosen = id;
          patchLastRun({ favourite: id });
        },
      }, chosen);
    show();
  };

  const title = () => {
    save = loadSave();
    ui.showTitle(save, {
      onStart: () => start(false),
      onUpgrade: (k) => upgrade(k, title),
      onOdds: () => ui.showOdds(title),
      onCopy: copyLog,
    });
  };

  title();
}

boot();
