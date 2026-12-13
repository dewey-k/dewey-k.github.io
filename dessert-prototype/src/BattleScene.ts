import Phaser from 'phaser';
import { makeTextures } from './art';
import { Battle, BattleEvent } from './battle';
import {
  BOSS_WAVES, CELL, COLS, ENEMY_LIMIT, FAMS, Fam, GRADES, GRID_X, GRID_Y, H, PATH, ROWS, SLOTS, W, WAVES, WAVE_TIME, slotPos,
} from './data';
import { sfx, unlockAudio, vibrate, isMuted, setMuted } from './sfx';

export interface RunResult {
  won: boolean;
  wave: number;
  seconds: number;
  battle: Battle;
}

export interface SceneData {
  seed: number;
  atkMul: number;
  bonusSugar: number;
  juice: boolean;
  onEnd: (r: RunResult) => void;
  onOdds: () => void;
}

interface UnitView {
  c: Phaser.GameObjects.Container;
  body: Phaser.GameObjects.Image;
  deco: Phaser.GameObjects.Image | null;
  aura: Phaser.GameObjects.Image;
  revealing: boolean;
  bob: number;
}

interface EnemyView {
  img: Phaser.GameObjects.Image;
  boss: boolean;
  flash: number;
  squash: number;
  facing: number;
}

const FONT = 'Jua, "Pretendard Variable", sans-serif';
const STEP = 1 / 60;
const fmt = (n: number) => Math.round(n).toLocaleString('en-US');

export class BattleScene extends Phaser.Scene {
  private d!: SceneData;
  private b!: Battle;
  private juice = true;
  private acc = 0;
  private freezeMs = 0;
  private slow = 1;
  private slowMs = 0;
  private ended = false;

  private units: (UnitView | null)[] = [];
  private enemies = new Map<number, EnemyView>();
  private shots = new Map<number, Phaser.GameObjects.Image>();
  private dmgTexts: Phaser.GameObjects.Text[] = [];
  private emitters: Record<string, Phaser.GameObjects.Particles.ParticleEmitter> = {};

  // HUD
  private waveText!: Phaser.GameObjects.Text;
  private waveBar!: Phaser.GameObjects.Rectangle;
  private gaugeFill!: Phaser.GameObjects.Rectangle;
  private gaugeText!: Phaser.GameObjects.Text;
  private sugarText!: Phaser.GameObjects.Text;
  private sugarIcon!: Phaser.GameObjects.Image;
  private powerText!: Phaser.GameObjects.Text;
  private bossBar!: Phaser.GameObjects.Container;
  private bossFill!: Phaser.GameObjects.Rectangle;
  private summonBtn!: Phaser.GameObjects.Container;
  private summonCost!: Phaser.GameObjects.Text;
  private toppingBtns: { c: Phaser.GameObjects.Container; count: Phaser.GameObjects.Text; ring: Phaser.GameObjects.Image }[] = [];
  private trayLabel!: Phaser.GameObjects.Text;
  private shownArmed = -2;
  private vignette!: Phaser.GameObjects.Graphics;
  private dim!: Phaser.GameObjects.Rectangle;
  private shownSugar = 0;
  private shownPower = 0;
  private comboN = 0;
  private comboT = 0;
  private dragging = -1;
  private dragStart = { x: 0, y: 0 };
  private dragMoved = false;
  private targets: Phaser.GameObjects.Image[] = [];
  private toastText!: Phaser.GameObjects.Text;
  private coinStep = 0;

  constructor() {
    super('battle');
  }

  init(d: SceneData) {
    this.d = d;
    this.juice = d.juice;
    this.b = new Battle({ seed: d.seed, atkMul: d.atkMul, bonusSugar: d.bonusSugar });
    this.units = new Array(SLOTS).fill(null);
    this.enemies.clear();
    this.shots.clear();
    this.dmgTexts = [];
    this.toppingBtns = [];
    this.targets = [];
    this.acc = 0;
    this.freezeMs = 0;
    this.slow = 1;
    this.slowMs = 0;
    this.ended = false;
    this.comboN = 0;
    this.dragging = -1;
    this.shownArmed = -2;
  }

  create() {
    if (!this.textures.exists('fam0')) makeTextures(this);
    this.shownSugar = this.b.sugar;
    this.shownPower = 0;
    this.drawBackground();
    this.makeEmitters();
    this.makeHud();
    this.makeControls();
    this.dim = this.add.rectangle(W / 2, H / 2, W, H, 0x1a0b24, 0).setDepth(40);
    this.vignette = this.add.graphics().setDepth(39);
    this.toastText = this.add
      .text(W / 2, GRID_Y + (ROWS * CELL) / 2, '', { fontFamily: FONT, fontSize: '52px', color: '#ffffff', stroke: '#c23656', strokeThickness: 10 })
      .setOrigin(0.5)
      .setDepth(60)
      .setAlpha(0);

    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => this.onDown(p));
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => this.onMove(p));
    this.input.on('pointerup', (p: Phaser.Input.Pointer) => this.onUp(p));
    this.input.keyboard?.on('keydown-SPACE', () => this.trySummon());

    this.processEvents(this.b.drain());
    if (new URLSearchParams(location.search).has('debug')) (window as unknown as { __b: Battle }).__b = this.b;
  }

  // ------------------------------------------------------------------ scenery
  private drawBackground() {
    const g = this.add.graphics().setDepth(0);
    // warm pastel gradient
    const top = Phaser.Display.Color.ValueToColor(0xffe9ef);
    const bot = Phaser.Display.Color.ValueToColor(0xfff6e4);
    for (let i = 0; i < 48; i++) {
      const c = Phaser.Display.Color.Interpolate.ColorWithColor(top, bot, 47, i);
      g.fillStyle(Phaser.Display.Color.GetColor(c.r, c.g, c.b), 1);
      g.fillRect(0, (H / 48) * i, W, H / 48 + 1);
    }
    // polka dots
    g.fillStyle(0xffffff, 0.5);
    for (let y = 30; y < H; y += 90) for (let x = (y / 90) % 2 ? 45 : 0; x < W; x += 90) g.fillCircle(x, y, 7);

    // shop counter (the board) with a gingham cloth
    const bx = PATH.x0 - 52;
    const by = PATH.y0 - 52;
    const bw = PATH.x1 - PATH.x0 + 104;
    const bh = PATH.y1 - PATH.y0 + 104;
    g.fillStyle(0xd88aa0, 0.35);
    g.fillRoundedRect(bx + 6, by + 16, bw, bh, 48);
    g.fillStyle(0xfff9f3, 1);
    g.fillRoundedRect(bx, by, bw, bh, 48);
    // biscuit road
    g.lineStyle(92, 0xf3c98b, 1);
    g.strokeRoundedRect(PATH.x0, PATH.y0, PATH.x1 - PATH.x0, PATH.y1 - PATH.y0, 22);
    g.lineStyle(74, 0xf8dba8, 1);
    g.strokeRoundedRect(PATH.x0, PATH.y0, PATH.x1 - PATH.x0, PATH.y1 - PATH.y0, 22);
    g.fillStyle(0xe7b16e, 1);
    const per = (PATH.x1 - PATH.x0) / 9;
    for (let i = 0; i <= 9; i++) {
      for (const y of [PATH.y0, PATH.y1]) g.fillCircle(PATH.x0 + i * per, y, 4);
    }
    const perY = (PATH.y1 - PATH.y0) / 9;
    for (let i = 0; i <= 9; i++) for (const x of [PATH.x0, PATH.x1]) g.fillCircle(x, PATH.y0 + i * perY, 4);

    // gingham inside
    const ix = GRID_X - 18;
    const iy = GRID_Y - 18;
    const iw = COLS * CELL + 36;
    const ih = ROWS * CELL + 36;
    g.fillStyle(0xffeef2, 1);
    g.fillRoundedRect(ix, iy, iw, ih, 26);
    g.fillStyle(0xffc7d6, 0.45);
    for (let c = 0; c < COLS * 2; c++) g.fillRect(GRID_X + c * (CELL / 2), iy, CELL / 4, ih);
    for (let r = 0; r < ROWS * 2; r++) g.fillRect(ix, GRID_Y + r * (CELL / 2), iw, CELL / 4);
    g.lineStyle(6, 0xffffff, 1);
    g.strokeRoundedRect(ix, iy, iw, ih, 26);

    // enemy entrance: little mouse hole at the start of the loop
    g.fillStyle(0x6a3a4c, 1);
    g.fillEllipse(PATH.x0, PATH.y0, 70, 54);
    g.fillStyle(0x3a1f2c, 1);
    g.fillEllipse(PATH.x0, PATH.y0 + 4, 54, 40);

    for (let s = 0; s < SLOTS; s++) {
      const p = slotPos(s);
      this.add.image(p.x, p.y + 8, 'plate').setDepth(1).setAlpha(0.95);
    }
  }

  private makeEmitters() {
    const mk = (key: string, cfg: Phaser.Types.GameObjects.Particles.ParticleEmitterConfig) => {
      const e = this.add.particles(0, 0, key, { emitting: false, ...cfg });
      e.setDepth(30);
      this.emitters[key] = e;
    };
    mk('star', { speed: { min: 260, max: 720 }, scale: { start: 1.1, end: 0 }, lifespan: { min: 380, max: 760 }, rotate: { min: 0, max: 360 }, gravityY: 600 });
    mk('dot', { speed: { min: 120, max: 420 }, scale: { start: 0.9, end: 0 }, lifespan: { min: 260, max: 520 }, gravityY: 300 });
    mk('confetti', { speed: { min: 260, max: 800 }, scale: { start: 1.2, end: 0.6 }, lifespan: { min: 600, max: 1100 }, rotate: { min: 0, max: 360 }, gravityY: 1100, angle: { min: 200, max: 340 } });
    mk('heart', { speed: { min: 150, max: 380 }, scale: { start: 0.9, end: 0 }, lifespan: { min: 500, max: 900 }, gravityY: -120 });
  }

  private burst(key: string, x: number, y: number, n: number, tint: number | number[]) {
    if (!this.juice) return;
    const e = this.emitters[key];
    const tints = Array.isArray(tint) ? tint : [tint];
    // spread the count across the tints so multi-colour bursts look like confetti
    const per = Math.max(1, Math.round(n / tints.length));
    for (const t of tints) {
      e.particleTint = t;
      e.explode(per, x, y);
    }
  }

  // ------------------------------------------------------------------ HUD
  private makeHud() {
    const panel = this.add.graphics().setDepth(20);
    panel.fillStyle(0xffffff, 0.92);
    panel.fillRoundedRect(40, 40, W - 80, 300, 44);
    panel.lineStyle(6, 0xffd0dc, 1);
    panel.strokeRoundedRect(40, 40, W - 80, 300, 44);

    this.waveText = this.add.text(90, 72, '', { fontFamily: FONT, fontSize: '64px', color: '#c23656' }).setDepth(21);
    const wb = this.add.rectangle(90, 156, 470, 14, 0xffe0e8).setOrigin(0, 0.5).setDepth(21);
    this.waveBar = this.add.rectangle(90, 156, 470, 14, 0xff7a98).setOrigin(0, 0.5).setDepth(21);
    void wb;

    // sugar
    this.sugarIcon = this.add.image(660, 108, 'sugar').setScale(1.6).setDepth(21);
    this.sugarText = this.add.text(700, 72, '', { fontFamily: FONT, fontSize: '64px', color: '#5a3a4a' }).setDepth(21);

    // mute
    const mute = this.add.text(W - 96, 70, isMuted() ? '🔇' : '🔊', { fontSize: '52px' }).setOrigin(0.5, 0).setDepth(21).setInteractive({ useHandCursor: true });
    mute.on('pointerdown', (_p: unknown, _x: unknown, _y: unknown, ev: Phaser.Types.Input.EventData) => {
      ev.stopPropagation();
      setMuted(!isMuted());
      mute.setText(isMuted() ? '🔇' : '🔊');
    });

    // enemy pressure gauge
    this.add.text(90, 196, '몰려온 적', { fontFamily: FONT, fontSize: '36px', color: '#8a6a7a' }).setDepth(21);
    const gx = 90;
    const gw = W - 180;
    const gy = 270;
    this.add.rectangle(gx, gy, gw, 46, 0xf4e6ec).setOrigin(0, 0.5).setDepth(21);
    this.gaugeFill = this.add.rectangle(gx, gy, gw, 46, 0x7fe0c4).setOrigin(0, 0.5).setDepth(21);
    this.gaugeText = this.add.text(gx + gw - 12, gy, '', { fontFamily: FONT, fontSize: '36px', color: '#5a3a4a' }).setOrigin(1, 0.5).setDepth(22);
    this.powerText = this.add.text(W - 90, 196, '', { fontFamily: FONT, fontSize: '36px', color: '#8a6a7a' }).setOrigin(1, 0).setDepth(21);

    // boss bar (hidden until a boss walks in)
    this.bossBar = this.add.container(W / 2, 412).setDepth(21).setVisible(false);
    const bbg = this.add.graphics();
    bbg.fillStyle(0x3a1f2c, 0.9);
    bbg.fillRoundedRect(-420, -40, 840, 80, 40);
    const bTrack = this.add.rectangle(-300, 0, 680, 30, 0x6e1c3c).setOrigin(0, 0.5);
    this.bossFill = this.add.rectangle(-300, 0, 680, 30, 0xff5c7a).setOrigin(0, 0.5);
    const bIcon = this.add.image(-360, 0, 'boss').setScale(0.42);
    this.bossBar.add([bbg, bTrack, this.bossFill, bIcon]);
  }

  private makeControls() {
    // topping tray
    const trayY = 1510;
    const tg = this.add.graphics().setDepth(20);
    tg.fillStyle(0xffffff, 0.85);
    tg.fillRoundedRect(80, trayY - 86, W - 160, 172, 40);
    this.trayLabel = this.add.text(W / 2, trayY - 124, '', { fontFamily: FONT, fontSize: '36px', color: '#a07888' }).setOrigin(0.5).setDepth(20);
    for (let f = 0; f < 4; f++) {
      const x = 205 + f * 223;
      const c = this.add.container(x, trayY).setDepth(21);
      const ring = this.add.image(0, 0, 'glow').setScale(1.15).setTint(FAMS[f].color).setAlpha(0);
      const bg = this.add.graphics();
      bg.fillStyle(0xfff4f7, 1);
      bg.fillCircle(0, 0, 66);
      bg.lineStyle(5, FAMS[f].color, 1);
      bg.strokeCircle(0, 0, 66);
      const icon = this.add.image(0, -4, `top${f}`).setScale(1.05);
      const badge = this.add.graphics();
      badge.fillStyle(0xc23656, 1);
      badge.fillCircle(48, -46, 26);
      const count = this.add.text(48, -47, '0', { fontFamily: FONT, fontSize: '36px', color: '#ffffff' }).setOrigin(0.5);
      c.add([ring, bg, icon, badge, count]);
      c.setSize(140, 140).setInteractive({ useHandCursor: true });
      c.on('pointerdown', (_p: unknown, _x: unknown, _y: unknown, ev: Phaser.Types.Input.EventData) => {
        ev.stopPropagation();
        this.onTopping(f as Fam);
      });
      this.toppingBtns.push({ c, count, ring });
    }

    // summon button
    const by = 1728;
    this.summonBtn = this.add.container(W / 2, by).setDepth(21);
    const sh = this.add.graphics();
    sh.fillStyle(0xc23656, 1);
    sh.fillRoundedRect(-300, -88, 600, 190, 95);
    const face = this.add.graphics();
    face.fillStyle(0xff6f91, 1);
    face.fillRoundedRect(-300, -100, 600, 186, 93);
    face.fillStyle(0xffffff, 0.25);
    face.fillRoundedRect(-260, -88, 520, 52, 26);
    const label = this.add.text(-40, -14, '소환', { fontFamily: FONT, fontSize: '96px', color: '#ffffff' }).setOrigin(0.5);
    const icon = this.add.image(108, -10, 'sugar').setScale(1.5);
    this.summonCost = this.add.text(138, -10, '', { fontFamily: FONT, fontSize: '56px', color: '#ffffff' }).setOrigin(0, 0.5);
    this.summonBtn.add([sh, face, label, icon, this.summonCost]);
    this.summonBtn.setSize(600, 200).setInteractive({ useHandCursor: true });
    this.summonBtn.on('pointerdown', (_p: unknown, _x: unknown, _y: unknown, ev: Phaser.Types.Input.EventData) => {
      ev.stopPropagation();
      unlockAudio();
      this.tweens.add({ targets: this.summonBtn, scaleX: 0.93, scaleY: 0.9, duration: 60, yoyo: true, ease: 'Quad.out' });
      this.trySummon();
    });

    const odds = this.add.text(90, 1900, '확률 정보', { fontFamily: FONT, fontSize: '34px', color: '#a07888' }).setOrigin(0, 1).setDepth(21).setInteractive({ useHandCursor: true });
    odds.on('pointerdown', (_p: unknown, _x: unknown, _y: unknown, ev: Phaser.Types.Input.EventData) => {
      ev.stopPropagation();
      this.d.onOdds();
    });
    if (!this.juice) this.add.text(W - 90, 1900, '연출 OFF (비교용)', { fontFamily: FONT, fontSize: '34px', color: '#a07888' }).setOrigin(1, 1).setDepth(21);
    this.add.text(W / 2, 1900, '드래그: 같은 요정끼리 합성', { fontFamily: FONT, fontSize: '34px', color: '#a07888' }).setOrigin(0.5, 1).setDepth(21);
  }

  // ------------------------------------------------------------------ input
  private slotAt(x: number, y: number) {
    const c = Math.floor((x - GRID_X) / CELL);
    const r = Math.floor((y - GRID_Y) / CELL);
    if (c < 0 || r < 0 || c >= COLS || r >= ROWS) return -1;
    return r * COLS + c;
  }

  private onDown(p: Phaser.Input.Pointer) {
    unlockAudio();
    if (this.ended) return;
    const s = this.slotAt(p.worldX, p.worldY);
    const v = s >= 0 ? this.units[s] : null;
    if (!v || v.revealing) return;
    this.dragging = s;
    this.dragStart = { x: p.worldX, y: p.worldY };
    this.dragMoved = false;
    v.c.setDepth(25);
    this.tweens.add({ targets: v.c, scale: 1.18, duration: 90, ease: 'Back.out' });
    // highlight valid partners
    for (let o = 0; o < SLOTS; o++) {
      if (!this.b.canMerge(s, o)) continue;
      const sp = slotPos(o);
      const t = this.add.image(sp.x, sp.y, 'glow').setTint(GRADES[this.b.units[o]!.grade].color).setDepth(2).setScale(1.2).setAlpha(0.9);
      this.tweens.add({ targets: t, scale: 1.4, alpha: 0.5, duration: 420, yoyo: true, repeat: -1 });
      this.targets.push(t);
    }
    if (this.juice) sfx.tap();
  }

  private onMove(p: Phaser.Input.Pointer) {
    if (this.dragging < 0) return;
    const v = this.units[this.dragging];
    if (!v) return;
    if (Math.hypot(p.worldX - this.dragStart.x, p.worldY - this.dragStart.y) > 14) this.dragMoved = true;
    if (this.dragMoved) v.c.setPosition(p.worldX, p.worldY - 30);
  }

  private onUp(p: Phaser.Input.Pointer) {
    if (this.dragging < 0) return;
    const from = this.dragging;
    this.dragging = -1;
    this.targets.forEach((t) => t.destroy());
    this.targets = [];
    const v = this.units[from];
    if (!v) return;
    const to = this.slotAt(p.worldX, p.worldY);
    if (this.dragMoved && to >= 0 && to !== from && this.b.canMerge(from, to)) {
      this.b.merge(from, to);
      this.processEvents(this.b.drain());
      return;
    }
    const home = slotPos(from);
    v.c.setDepth(5);
    this.tweens.add({ targets: v.c, x: home.x, y: home.y, scale: 1, duration: 180, ease: 'Back.out' });
    if (!this.dragMoved) {
      const u = this.b.units[from]!;
      this.toast(`${GRADES[u.grade].name} ${FAMS[u.fam].name} · ${FAMS[u.fam].role}`, GRADES[u.grade].css === '#ffffff' ? '#c23656' : GRADES[u.grade].css, 900);
    } else if (to >= 0 && to !== from && this.b.units[to]) {
      this.toast('같은 등급·같은 요정끼리만 합성돼요', '#c23656', 1100);
      if (this.juice) sfx.denied();
    }
  }

  private onTopping(f: Fam) {
    unlockAudio();
    if (this.b.toppings[f] <= 0) {
      this.toast('토핑은 보스 처치·적 25마리마다 얻어요', '#c23656', 1300);
      if (this.juice) sfx.denied();
      return;
    }
    this.b.arm(f);
    if (this.juice) sfx.arm();
    const btn = this.toppingBtns[f];
    this.tweens.add({ targets: btn.c, scale: 1.15, duration: 90, yoyo: true, ease: 'Quad.out' });
  }

  private trySummon() {
    if (this.ended) return;
    if (this.b.sugar < this.b.cost) {
      this.toast('설탕이 부족해요', '#c23656', 900);
      this.denyShake();
      return;
    }
    if (this.b.freeSlots === 0) {
      this.toast('자리가 꽉 찼어요! 합성해 보세요', '#c23656', 1100);
      this.denyShake();
      return;
    }
    this.b.summon();
    this.processEvents(this.b.drain());
  }

  private denyShake() {
    if (this.juice) sfx.denied();
    this.tweens.add({ targets: this.summonBtn, x: { from: W / 2 - 14, to: W / 2 }, duration: 260, ease: 'Elastic.out' });
  }

  private toast(msg: string, color: string, ms: number) {
    this.toastText.setText(msg).setStroke(color, 10).setAlpha(1).setScale(0.8).setY(GRID_Y + (ROWS * CELL) / 2);
    this.tweens.killTweensOf(this.toastText);
    this.tweens.add({ targets: this.toastText, scale: 1, duration: 160, ease: 'Back.out' });
    this.tweens.add({ targets: this.toastText, alpha: 0, y: '-=30', delay: ms, duration: 260 });
  }

  // ------------------------------------------------------------------ loop
  update(_t: number, dtMs: number) {
    dtMs = Math.min(dtMs, 100);
    if (this.slowMs > 0) {
      this.slowMs -= dtMs;
      if (this.slowMs <= 0) {
        this.slow = 1;
        this.tweens.timeScale = 1;
        this.tweens.add({ targets: this.dim, fillAlpha: 0, duration: 250 });
      }
    }
    if (this.freezeMs > 0) {
      this.freezeMs -= dtMs;
    } else if (!this.ended) {
      this.acc += (dtMs / 1000) * this.slow;
      while (this.acc >= STEP) {
        this.acc -= STEP;
        this.b.step(STEP);
      }
      this.processEvents(this.b.drain());
    }
    this.render(dtMs / 1000);
  }

  private render(dt: number) {
    const b = this.b;
    // enemies
    for (const e of b.enemies) {
      let v = this.enemies.get(e.id);
      if (!v) {
        const img = this.add.image(e.x, e.y, e.boss ? 'boss' : 'ant').setDepth(e.boss ? 9 : 8).setScale(0);
        this.tweens.add({ targets: img, scale: e.boss ? 0.85 : 0.9, duration: 220, ease: 'Back.out' });
        v = { img, boss: e.boss, flash: 0, squash: 0, facing: 1 };
        this.enemies.set(e.id, v);
      }
      const wob = Math.sin(b.time * 14 + e.id) * 4;
      v.img.setPosition(e.x, e.y - 8 + (v.boss ? 0 : Math.abs(wob)));
      v.img.setAngle(wob * 1.2);
      if (v.flash > 0) {
        v.flash -= dt;
        if (v.flash <= 0) v.img.clearTint();
      } else if (e.slowT > 0) v.img.setTint(0xb8f3ff);
      else v.img.clearTint();
      if (v.squash > 0) {
        v.squash = Math.max(0, v.squash - dt * 6);
        const base = v.boss ? 0.85 : 0.9;
        v.img.setScale(base * (1 + v.squash * 0.25), base * (1 - v.squash * 0.18));
      }
    }
    // shots
    const live = new Set<number>();
    for (const sh of b.shots) {
      live.add(sh.id);
      let img = this.shots.get(sh.id);
      if (!img) {
        const key = sh.fam === 2 ? 'star' : sh.fam === 1 ? 'drop' : 'dot';
        img = this.add.image(sh.x, sh.y, key).setDepth(12).setTint(FAMS[sh.fam].color).setScale(0.9 + sh.grade * 0.25);
        this.shots.set(sh.id, img);
      }
      img.setPosition(sh.x, sh.y);
      img.setRotation(Math.atan2(sh.ty - sh.y, sh.tx - sh.x) + Math.PI / 2);
      if (sh.fam === 2) img.rotation += b.time * 10;
    }
    for (const [id, img] of this.shots) if (!live.has(id)) {
      img.destroy();
      this.shots.delete(id);
    }

    // idle bob for units
    for (let s = 0; s < SLOTS; s++) {
      const v = this.units[s];
      if (!v || v.revealing || s === this.dragging) continue;
      v.bob += dt * (2.2 + (s % 3) * 0.3);
      v.body.setY(Math.sin(v.bob) * 4 - 6);
      v.body.setScale(1 + Math.sin(v.bob * 2) * 0.02, 1 - Math.sin(v.bob * 2) * 0.02);
      if (v.deco) v.deco.setY(v.body.y);
      if (this.b.units[s] && this.b.units[s]!.grade >= 3) v.aura.rotation += dt * 0.8;
    }

    // HUD
    this.waveText.setText(BOSS_WAVES.has(b.wave) ? `WAVE ${b.wave}/${WAVES} · 보스` : `WAVE ${b.wave}/${WAVES}`);
    this.waveBar.scaleX = Math.min(1, b.waveT / WAVE_TIME);
    const pr = b.pressure / ENEMY_LIMIT;
    this.gaugeFill.scaleX = Math.min(1, pr);
    const col = pr < 0.5 ? 0x7fe0c4 : pr < 0.75 ? 0xffc23a : 0xff5c7a;
    this.gaugeFill.setFillStyle(col);
    this.gaugeText.setText(`${b.pressure} / ${ENEMY_LIMIT}`);
    this.vignette.clear();
    if (pr >= 0.7 && !this.ended) {
      const pulse = 0.25 + 0.2 * Math.sin(b.time * 8);
      this.vignette.lineStyle(60, 0xff3355, pulse * (pr - 0.6) * 2.5);
      this.vignette.strokeRect(0, 0, W, H);
      if (this.juice) sfx.warn();
    }

    // rolling numbers
    const ds = b.sugar - this.shownSugar;
    this.shownSugar += Math.abs(ds) < 1 ? ds : ds * Math.min(1, dt * 12);
    this.sugarText.setText(fmt(this.shownSugar));
    const pw = b.power;
    const dp = pw - this.shownPower;
    this.shownPower += Math.abs(dp) < 1 ? dp : dp * Math.min(1, dt * (this.juice ? 6 : 60));
    this.powerText.setText(`전투력 ${fmt(this.shownPower)}`);
    this.summonCost.setText(`${b.cost}`);
    const canSummon = b.sugar >= b.cost && b.freeSlots > 0;
    this.summonBtn.setAlpha(canSummon ? 1 : 0.55);

    // toppings
    for (let f = 0; f < 4; f++) {
      const t = this.toppingBtns[f];
      t.count.setText(`${b.toppings[f]}`);
      t.c.setAlpha(b.toppings[f] > 0 ? 1 : 0.45);
      t.ring.setAlpha(b.armed === f ? 0.8 + Math.sin(b.time * 10) * 0.2 : 0);
    }
    if (b.armed !== this.shownArmed && this.trayLabel.active) {
      this.shownArmed = b.armed;
      if (b.armed >= 0) this.trayLabel.setText(`다음 합성: ${FAMS[b.armed].name} 확정!`).setColor('#c23656');
      else this.trayLabel.setText('토핑을 고르고 합성하면 결과 계열이 고정돼요').setColor('#a07888');
    }

    // boss bar
    const boss = b.enemies.find((e) => e.boss);
    this.bossBar.setVisible(!!boss);
    if (boss) this.bossFill.scaleX = Math.max(0, boss.hp / boss.maxHp);

    if (this.comboT > 0) {
      this.comboT -= dt;
      if (this.comboT <= 0) this.comboN = 0;
    }
  }

  // ------------------------------------------------------------------ events
  private processEvents(evs: BattleEvent[]) {
    for (const e of evs) {
      switch (e.t) {
        case 'summon':
          this.spawnUnitView(e.slot, e.fam, e.grade, false);
          break;
        case 'merge':
          this.onMerge(e.from, e.to, e.fam, e.grade, e.topping);
          break;
        case 'shot':
          if (this.juice) {
            const v = this.units[e.slot];
            if (v && !v.revealing) this.tweens.add({ targets: v.body, scaleX: 1.12, scaleY: 0.9, duration: 50, yoyo: true });
          }
          break;
        case 'hit':
          this.onHit(e);
          break;
        case 'kill':
          this.onKill(e.enemy, e.x, e.y, e.boss, e.sugar, e.fam);
          break;
        case 'wave':
          this.banner(e.boss ? '보스 등장!' : `WAVE ${e.n}`, e.boss ? '#ff5c7a' : '#ffffff', e.boss ? '#3a1f2c' : '#c23656', e.boss ? 1.2 : 0.8);
          if (this.juice) e.boss ? sfx.boss() : sfx.wave();
          if (e.boss && this.juice) this.cameras.main.shake(400, 0.006);
          break;
        case 'topping':
          this.onToppingGain(e.fam);
          break;
        case 'end':
          this.onEnd(e.won);
          break;
      }
    }
  }

  private makeUnitView(slot: number, fam: Fam, grade: number): UnitView {
    const p = slotPos(slot);
    const c = this.add.container(p.x, p.y).setDepth(5);
    const aura = this.add.image(0, 0, grade >= 3 ? 'star' : 'glow').setTint(GRADES[grade].color);
    if (grade === 0) aura.setAlpha(0);
    else if (grade < 3) aura.setScale(1.05).setAlpha(0.55);
    else aura.setScale(4.6).setAlpha(0.45);
    const body = this.add.image(0, -6, `fam${fam}`).setScale(1);
    const deco = grade > 0 ? this.add.image(0, -6, `deco${grade}`) : null;
    c.add(deco ? [aura, body, deco] : [aura, body]);
    return { c, body, deco, aura, revealing: false, bob: Math.random() * 6 };
  }

  private spawnUnitView(slot: number, fam: Fam, grade: number, merged: boolean) {
    this.units[slot]?.c.destroy();
    const v = this.makeUnitView(slot, fam, grade);
    this.units[slot] = v;
    if (!this.juice) {
      this.powerPop();
      return;
    }
    v.revealing = true;
    v.c.setVisible(false);
    const p = slotPos(slot);
    const speedUp = merged ? 0.55 : 1;
    const stepMs = 230 * speedUp;
    const steps = grade + 1;

    // anticipation: a cupcake pod shakes while its glow climbs the grade ladder
    const glow = this.add.image(p.x, p.y, 'glow').setDepth(6).setScale(0.6).setTint(GRADES[0].color).setAlpha(0.9);
    const pod = this.add.image(p.x, p.y, 'pod').setDepth(7).setScale(0);
    this.tweens.add({ targets: pod, scale: 0.9, duration: 140, ease: 'Back.out' });
    for (let i = 0; i < steps; i++) {
      this.time.delayedCall(i * stepMs, () => {
        glow.setTint(GRADES[i].color);
        this.tweens.add({ targets: glow, scale: 0.9 + i * 0.35, duration: stepMs * 0.8, ease: 'Quad.out' });
        this.tweens.add({ targets: pod, angle: { from: -8 - i * 4, to: 8 + i * 4 }, duration: 50, yoyo: true, repeat: Math.max(1, Math.floor(stepMs / 100)) });
        sfx.charge(i * 2 + (merged ? 2 : 0));
        if (i >= 2) this.burst('dot', p.x, p.y, 6, GRADES[i].color);
      });
    }
    this.time.delayedCall(steps * stepMs, () => {
      pod.destroy();
      this.tweens.add({ targets: glow, scale: 2.4, alpha: 0, duration: 300, onComplete: () => glow.destroy() });
      const ring = this.add.image(p.x, p.y, 'ring').setDepth(7).setTint(GRADES[grade].color).setScale(0.3);
      this.tweens.add({ targets: ring, scale: 1.4 + grade * 0.3, alpha: 0, duration: 380, ease: 'Quad.out', onComplete: () => ring.destroy() });
      this.burst('star', p.x, p.y, 8 + grade * 8, grade === 0 ? [0xffffff, 0xffc7d6] : [GRADES[grade].color, 0xffffff]);
      v.revealing = false;
      v.c.setVisible(true).setScale(0.2);
      this.tweens.add({ targets: v.c, scale: 1, duration: 420, ease: 'Back.out', easeParams: [3] });
      sfx.reveal(grade);
      vibrate(grade >= 2 ? [25, 40, 60] : 12);
      if (grade >= 1) this.floatLabel(p.x, p.y - 90, GRADES[grade].name + '!', GRADES[grade].css, 44 + grade * 8);
      if (grade >= 3) this.legendary(slot, fam, grade);
      this.powerPop();
    });
  }

  private legendary(slot: number, fam: Fam, grade: number) {
    const p = slotPos(slot);
    this.slow = 0.25;
    this.slowMs = 1100;
    this.tweens.timeScale = 0.6;
    this.tweens.add({ targets: this.dim, fillAlpha: 0.55, duration: 120 });
    const col = GRADES[grade].color;
    const rays = this.add.container(p.x, p.y).setDepth(41);
    for (let i = 0; i < 12; i++) {
      const r = this.add.image(0, 0, 'ray').setOrigin(0.5, 1).setTint(i % 2 ? col : 0xffffff).setAlpha(0.55).setScale(1.2, 1.4);
      r.rotation = (i / 12) * Math.PI * 2;
      rays.add(r);
    }
    this.tweens.add({ targets: rays, rotation: 1.2, duration: 1800 });
    this.tweens.add({ targets: rays, alpha: 0, delay: 1300, duration: 400, onComplete: () => rays.destroy() });
    const hero = this.add.image(p.x, p.y, `fam${fam}`).setDepth(42).setScale(0.5);
    const heroDeco = this.add.image(p.x, p.y, `deco${grade}`).setDepth(42).setScale(0.5);
    this.tweens.add({ targets: [hero, heroDeco], scale: 2.2, x: W / 2, y: GRID_Y + 250, duration: 380, ease: 'Back.out' });
    this.tweens.add({ targets: [hero, heroDeco], scale: 1, x: p.x, y: p.y - 6, alpha: 0, delay: 1250, duration: 320, onComplete: () => { hero.destroy(); heroDeco.destroy(); } });
    this.banner(grade === 4 ? `신화 ${FAMS[fam].name}!` : `레전더리 ${FAMS[fam].name}!`, GRADES[grade].css, '#4a2a3a', 1.4, 43);
    this.cameras.main.flash(260, (col >> 16) & 255, (col >> 8) & 255, col & 255);
    this.cameras.main.shake(380, 0.008);
    this.burst('confetti', W / 2, GRID_Y + 250, 60, [0xff6f91, 0xffd94a, 0x7fe0c4, 0x58b4ff, 0xb46bff]);
    this.burst('heart', W / 2, GRID_Y + 250, 12, 0xff8fab);
    vibrate([30, 50, 30, 50, 120]);
  }

  private onMerge(from: number, to: number, fam: Fam, grade: number, topping: boolean) {
    const fv = this.units[from];
    this.units[from] = null;
    const tp = slotPos(to);
    this.comboN = this.comboT > 0 ? this.comboN + 1 : 0;
    this.comboT = 2.2;
    if (fv) {
      if (this.juice) {
        this.tweens.add({ targets: fv.c, x: tp.x, y: tp.y, scale: 0.6, duration: 110, ease: 'Quad.in', onComplete: () => fv.c.destroy() });
      } else fv.c.destroy();
    }
    const tv = this.units[to];
    if (tv && this.juice) this.tweens.add({ targets: tv.c, scaleX: 1.35, scaleY: 0.7, duration: 110, ease: 'Quad.out' });
    const go = () => {
      if (this.juice) {
        sfx.merge(this.comboN);
        sfx.pop(1 + this.comboN * 0.08);
        this.burst('heart', tp.x, tp.y, 6, [0xff8fab, 0xffffff]);
        vibrate(15);
        if (this.comboN >= 1) this.floatLabel(tp.x, tp.y - 130, `합성 콤보 ×${this.comboN + 1}`, '#ff6f91', 40 + this.comboN * 4);
        if (topping) this.floatLabel(tp.x, tp.y + 70, `${FAMS[fam].name} 토핑 적용!`, '#3fa98b', 34);
      }
      this.spawnUnitView(to, fam, grade, true);
    };
    if (this.juice) this.time.delayedCall(110, go);
    else go();
  }

  private onHit(e: Extract<BattleEvent, { t: 'hit' }>) {
    const v = this.enemies.get(e.enemy);
    if (v && this.juice) {
      v.img.setTintFill(0xffffff);
      v.flash = 0.05;
      v.squash = 1;
    }
    if (this.juice) {
      sfx.hit(e.fam);
      if (e.crit) sfx.crit();
      if (e.splash > 0 && (e.grade >= 1 || Math.random() < 0.3)) {
        const r = this.add.image(e.x, e.y, 'ring').setDepth(11).setTint(FAMS[e.fam].color).setScale(0.2).setAlpha(0.8);
        this.tweens.add({ targets: r, scale: e.splash / 72, alpha: 0, duration: 260, onComplete: () => r.destroy() });
      }
      if (e.fam === 3 && e.grade >= 3) this.cameras.main.shake(90, 0.003);
    }
    this.damageNumber(e.x, e.y, e.dmg, e.crit, e.grade);
  }

  private damageNumber(x: number, y: number, dmg: number, crit: boolean, grade: number) {
    if (!this.juice && !crit) return;
    let t = this.dmgTexts.find((d) => !d.active);
    if (!t) {
      if (this.dmgTexts.length > 70) return;
      t = this.add.text(0, 0, '', { fontFamily: FONT, fontSize: '40px', color: '#ffffff', stroke: '#4a2a3a', strokeThickness: 8 }).setOrigin(0.5).setDepth(35);
      this.dmgTexts.push(t);
    }
    const size = crit ? 60 : 34 + grade * 5;
    t.setActive(true).setVisible(true).setText(crit ? `${fmt(dmg)}!` : fmt(dmg)).setFontSize(size).setColor(crit ? '#ffd94a' : grade >= 2 ? GRADES[grade].css : '#ffffff').setAlpha(1);
    t.setPosition(x + (Math.random() - 0.5) * 40, y - 40).setScale(crit ? 1.4 : 0.8);
    this.tweens.add({ targets: t, scale: 1, duration: 120, ease: 'Back.out' });
    this.tweens.add({
      targets: t, y: y - 110, alpha: 0, delay: 200, duration: 420, ease: 'Quad.in',
      onComplete: () => t!.setActive(false).setVisible(false),
    });
  }

  private onKill(id: number, x: number, y: number, boss: boolean, sugar: number, fam: Fam) {
    const v = this.enemies.get(id);
    this.enemies.delete(id);
    if (v) {
      if (this.juice) {
        v.img.setTexture(boss ? 'bossKo' : 'antKo').clearTint();
        this.tweens.add({ targets: v.img, scale: v.img.scale * 1.35, alpha: 0, angle: 30, duration: boss ? 600 : 180, ease: 'Quad.out', onComplete: () => v.img.destroy() });
      } else v.img.destroy();
    }
    if (!this.juice) return;
    sfx.kill();
    this.burst('confetti', x, y, boss ? 70 : 7, [FAMS[fam].color, 0xffffff, 0xffc7d6]);
    const cubes = boss ? 10 : 1;
    for (let i = 0; i < cubes; i++) this.flySugar(x, y, i * 40);
    if (boss) {
      this.freezeMs = 140;
      this.cameras.main.shake(500, 0.014);
      this.cameras.main.flash(200, 255, 240, 200);
      this.burst('star', x, y, 40, [0xffc23a, 0xffffff, 0xff6f91]);
      sfx.bossDown();
      vibrate([60, 40, 120]);
      this.banner('보스 처치!', '#ffc23a', '#4a2a3a', 1.2);
    }
    void sugar;
  }

  private flySugar(x: number, y: number, delay: number) {
    const s = this.add.image(x, y, 'sugar').setDepth(36).setScale(0.9);
    const tx = this.sugarIcon.x;
    const ty = this.sugarIcon.y;
    const mx = x + (Math.random() - 0.5) * 220;
    const my = y - 120 - Math.random() * 120;
    const curve = new Phaser.Curves.QuadraticBezier(new Phaser.Math.Vector2(x, y), new Phaser.Math.Vector2(mx, my), new Phaser.Math.Vector2(tx, ty));
    const o = { t: 0 };
    this.tweens.add({
      targets: o, t: 1, delay, duration: 520, ease: 'Quad.in',
      onUpdate: () => {
        const pt = curve.getPoint(o.t);
        s.setPosition(pt.x, pt.y).setScale(0.9 - o.t * 0.3);
      },
      onComplete: () => {
        s.destroy();
        sfx.coin(this.coinStep++);
        this.tweens.add({ targets: this.sugarIcon, scale: 2, duration: 60, yoyo: true });
      },
    });
  }

  private onToppingGain(f: Fam) {
    const btn = this.toppingBtns[f];
    if (!this.juice) return;
    const icon = this.add.image(W / 2, GRID_Y + 300, `top${f}`).setDepth(45).setScale(0);
    this.tweens.add({ targets: icon, scale: 2, duration: 260, ease: 'Back.out' });
    this.tweens.add({
      targets: icon, x: btn.c.x, y: btn.c.y, scale: 1, delay: 650, duration: 420, ease: 'Quad.in',
      onComplete: () => {
        icon.destroy();
        this.tweens.add({ targets: btn.c, scale: 1.25, duration: 120, yoyo: true, ease: 'Quad.out' });
        this.burst('star', btn.c.x, btn.c.y, 10, FAMS[f].color);
      },
    });
    this.floatLabel(W / 2, GRID_Y + 180, `${FAMS[f].name} 토핑 획득!`, '#3fa98b', 46);
    sfx.topping();
  }

  private powerPop() {
    if (!this.juice) return;
    const gain = this.b.power - Math.round(this.shownPower);
    if (gain <= 0) return;
    this.floatLabel(this.powerText.x - this.powerText.width - 70, this.powerText.y + 20, `+${fmt(gain)}`, '#3fa98b', 40, 22);
  }

  private floatLabel(x: number, y: number, msg: string, color: string, size: number, depth = 50) {
    const t = this.add.text(x, y, msg, { fontFamily: FONT, fontSize: `${size}px`, color, stroke: '#ffffff', strokeThickness: 10 }).setOrigin(0.5).setDepth(depth).setScale(0.4);
    this.tweens.add({ targets: t, scale: 1, duration: 200, ease: 'Back.out' });
    this.tweens.add({ targets: t, y: y - 70, alpha: 0, delay: 650, duration: 380, onComplete: () => t.destroy() });
  }

  private banner(msg: string, color: string, stroke: string, scale = 1, depth = 50) {
    const t = this.add.text(W / 2, GRID_Y + (ROWS * CELL) / 2 - 40, msg, { fontFamily: FONT, fontSize: '110px', color, stroke, strokeThickness: 16 }).setOrigin(0.5).setDepth(depth).setScale(0);
    this.tweens.add({ targets: t, scale, duration: 300, ease: 'Back.out', easeParams: [2.5] });
    this.tweens.add({ targets: t, alpha: 0, scale: scale * 1.1, delay: 900, duration: 300, onComplete: () => t.destroy() });
  }

  private onEnd(won: boolean) {
    this.ended = true;
    this.tweens.timeScale = 1;
    this.slow = 1;
    if (this.juice) won ? sfx.win() : sfx.lose();
    if (won && this.juice) this.burst('confetti', W / 2, 300, 120, [0xff6f91, 0xffd94a, 0x7fe0c4, 0x58b4ff, 0xb46bff]);
    this.banner(won ? '진열장을 지켰어요!' : '진열장이 털렸어요…', won ? '#ffc23a' : '#ffffff', won ? '#4a2a3a' : '#6a4a8c', 0.75, 60);
    this.time.delayedCall(1500, () => this.d.onEnd({ won, wave: this.b.wave, seconds: this.b.time, battle: this.b }));
  }
}
