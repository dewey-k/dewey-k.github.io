import Phaser from 'phaser';
import { FIXED_DT, KINDS, MAX_ENEMIES, Sim } from './sim/sim';
import { UI } from './ui';
import { Fault, nextRunIndex, recordRun, sessionId, setFault } from './telemetry';

type State = 'title' | 'play' | 'levelup' | 'paused' | 'over';

const COL = {
  plateTop: 0x141a2c,
  plateSide: 0x0a0d18,
  ring: 0x222a45,
  spoke: 0x1a2038,
  rim: 0x3a4470,
  danger: 0xff4d6d,
  gold: 0xffd24a,
  cyan: 0x4cf2ff,
  gem: 0x5cffb0,
  enemy: [0xff8a5c, 0xff5c8a, 0xb07cff, 0xff3df0],
};

const TEX_SCALE = 2; // textures are drawn at 2x and displayed at 0.5 for crisp edges
const MAX_GHOSTS = 420;
const MAX_TRAIL = 6;

interface Params {
  seed?: number;
  stress?: number;
}

export class GameScene extends Phaser.Scene {
  private ui!: UI;
  private sim!: Sim;
  private state: State = 'title';
  private params: Params = {};

  private plateG!: Phaser.GameObjects.Graphics;
  private fxG!: Phaser.GameObjects.Graphics;
  private player!: Phaser.GameObjects.Image;
  private enemyImgs: (Phaser.GameObjects.Image | undefined)[] = [];
  private enemyImgKind = new Int8Array(MAX_ENEMIES).fill(-1);
  private enemyTinted = new Uint8Array(MAX_ENEMIES);
  private boltImgs: Phaser.GameObjects.Image[] = [];
  private gemImgs: Phaser.GameObjects.Image[] = [];

  // falling ghosts (purely visual)
  private ghosts: Phaser.GameObjects.Image[] = [];
  private ghostT = new Float32Array(MAX_GHOSTS);
  private ghostVx = new Float32Array(MAX_GHOSTS);
  private ghostVy = new Float32Array(MAX_GHOSTS);
  private ghostS0 = new Float32Array(MAX_GHOSTS);
  private ghostNext = 0;

  private popups: Phaser.GameObjects.Text[] = [];
  private burst = { n: 0, sx: 0, sy: 0, start: 0, last: 0 };
  private shocks: { t: number; x: number; y: number; r: number }[] = [];
  private trail: { x: number; y: number; t: number }[] = [];

  private keys!: Record<string, Phaser.Input.Keyboard.Key>;
  private dashQueued = false;
  private acc = 0;
  private simMs = 0;
  private runIndex = 0;
  private runStartedAt = 0;
  private realTime = 0;

  constructor() {
    super('game');
  }

  init(data: { ui: UI }) {
    this.ui = data.ui;
    const q = new URLSearchParams(location.search);
    this.params = {
      seed: q.has('seed') ? Number(q.get('seed')) >>> 0 : undefined,
      stress: q.has('stress') ? Math.min(MAX_ENEMIES, Number(q.get('stress')) || 1500) : undefined,
    };
  }

  create() {
    this.makeTextures();
    this.makeBackground();

    this.plateG = this.add.graphics().setDepth(0);
    this.fxG = this.add.graphics().setDepth(5);
    this.player = this.add.image(0, 0, 'player').setScale(1 / TEX_SCALE).setDepth(4);

    for (let i = 0; i < MAX_GHOSTS; i++) {
      this.ghosts.push(this.add.image(0, 0, 'e0').setVisible(false).setDepth(-5));
    }
    for (let i = 0; i < 8; i++) {
      this.popups.push(
        this.add
          .text(0, 0, '', {
            fontFamily: '"JetBrains Mono", monospace',
            fontStyle: '800',
            fontSize: '28px',
            color: '#ffd24a',
            stroke: '#06070c',
            strokeThickness: 6,
          })
          .setOrigin(0.5)
          .setDepth(10)
          .setVisible(false),
      );
    }

    const kb = this.input.keyboard!;
    this.keys = kb.addKeys('W,A,S,D,UP,DOWN,LEFT,RIGHT,SPACE,SHIFT,ESC,P,F3') as Record<string, Phaser.Input.Keyboard.Key>;
    kb.addCapture('SPACE,UP,DOWN,LEFT,RIGHT');
    kb.on('keydown-SPACE', () => (this.dashQueued = true));
    kb.on('keydown-SHIFT', () => (this.dashQueued = true));
    kb.on('keydown-ESC', () => this.togglePause());
    kb.on('keydown-P', () => this.togglePause());
    kb.on('keydown-F3', () => this.ui.toggleDebug());
    this.input.gamepad?.on('down', (_pad: Phaser.Input.Gamepad.Gamepad, button: Phaser.Input.Gamepad.Button) => {
      if (button.index === 0 && this.state === 'play') this.dashQueued = true;
      if (button.index === 9) this.togglePause();
    });

    this.scale.on('resize', () => this.fitCamera());
    this.newSim();
    this.fitCamera();

    if (this.params.stress) this.startRun();
    else this.ui.showTitle(() => this.startRun());
  }

  // ------------------------------------------------------------------ setup
  private makeTextures() {
    const g = this.add.graphics();
    const S = TEX_SCALE;
    const make = (key: string, w: number, h: number, draw: () => void) => {
      g.clear();
      draw();
      g.generateTexture(key, w * S, h * S);
    };
    // light: round body
    const r0 = KINDS[0].radius;
    make('e0', r0 * 2 + 4, r0 * 2 + 4, () => {
      g.fillStyle(COL.enemy[0]).fillCircle((r0 + 2) * S, (r0 + 2) * S, r0 * S);
      g.fillStyle(0x000000, 0.25).fillCircle((r0 + 2) * S, (r0 + 3.5) * S, r0 * 0.45 * S);
    });
    // medium: rounded square
    const r1 = KINDS[1].radius;
    make('e1', r1 * 2 + 4, r1 * 2 + 4, () => {
      g.fillStyle(COL.enemy[1]).fillRoundedRect(2 * S, 2 * S, r1 * 2 * S, r1 * 2 * S, 4 * S);
      g.lineStyle(2 * S, 0x000000, 0.22).strokeRoundedRect(6 * S, 6 * S, (r1 * 2 - 8) * S, (r1 * 2 - 8) * S, 2 * S);
    });
    // heavy and boss: hexagons
    const hex = (cx: number, cy: number, r: number) => {
      const pts: Phaser.Types.Math.Vector2Like[] = [];
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI / 3) * i + Math.PI / 6;
        pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
      }
      return pts;
    };
    const r2 = KINDS[2].radius;
    make('e2', r2 * 2 + 6, r2 * 2 + 6, () => {
      const c = (r2 + 3) * S;
      g.fillStyle(COL.enemy[2]).fillPoints(hex(c, c, r2 * 1.08 * S), true);
      g.fillStyle(0x000000, 0.28).fillPoints(hex(c, c, r2 * 0.55 * S), true);
    });
    const r3 = KINDS[3].radius;
    make('e3', r3 * 2 + 10, r3 * 2 + 10, () => {
      const c = (r3 + 5) * S;
      g.fillStyle(COL.enemy[3]).fillPoints(hex(c, c, r3 * 1.08 * S), true);
      g.fillStyle(0x000000, 0.32).fillPoints(hex(c, c, r3 * 0.7 * S), true);
      g.fillStyle(COL.enemy[3]).fillPoints(hex(c, c, r3 * 0.38 * S), true);
      g.lineStyle(3 * S, 0xffffff, 0.35).strokePoints(hex(c, c, r3 * 1.08 * S), true);
    });
    // player: bright core with a facing notch (rotated at runtime)
    make('player', 30, 30, () => {
      g.fillStyle(COL.cyan, 0.18).fillCircle(15 * S, 15 * S, 14 * S);
      g.fillStyle(COL.cyan).fillCircle(15 * S, 15 * S, 10 * S);
      g.fillStyle(0x06070c).fillTriangle(21 * S, 15 * S, 14 * S, 11 * S, 14 * S, 19 * S);
    });
    make('bolt', 16, 6, () => {
      g.fillStyle(0xd9fcff).fillRoundedRect(0, 0, 16 * S, 6 * S, 3 * S);
    });
    make('gem', 10, 10, () => {
      g.fillStyle(COL.gem).fillPoints(
        [
          { x: 5 * S, y: 0 },
          { x: 10 * S, y: 5 * S },
          { x: 5 * S, y: 10 * S },
          { x: 0, y: 5 * S },
        ],
        true,
      );
    });
    g.destroy();
  }

  private makeBackground() {
    // deep void with faint drifting specks far below the plate (parallax)
    const tex = this.textures.createCanvas('void', 512, 512)!;
    const ctx = tex.getContext();
    const grd = ctx.createRadialGradient(256, 256, 20, 256, 256, 256);
    grd.addColorStop(0, '#101528');
    grd.addColorStop(1, '#06070c');
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, 512, 512);
    tex.refresh();
    this.add.image(0, 0, 'void').setDisplaySize(2600, 2600).setDepth(-30).setScrollFactor(0.2);
    const specks = this.add.graphics().setDepth(-29).setScrollFactor(0.35);
    let s = 7;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 260; i++) {
      const a = rnd() * Math.PI * 2;
      const d = 200 + rnd() * 1100;
      specks.fillStyle(0x8a92b4, 0.06 + rnd() * 0.18).fillCircle(Math.cos(a) * d, Math.sin(a) * d, 0.6 + rnd() * 1.4);
    }
  }

  private fitCamera() {
    const cam = this.cameras.main;
    const w = this.scale.width;
    const h = this.scale.height;
    const R = 360;
    // leave room for the HUD at top and the XP bar at the bottom
    const zoom = Math.min(w / (2 * R + 220), (h - 90) / (2 * R + 70));
    cam.setZoom(zoom);
    cam.centerOn(0, 10);
  }

  private newSim() {
    const seed = this.params.seed ?? (Math.random() * 2 ** 32) >>> 0;
    this.sim = new Sim(seed);
    if (this.params.stress) {
      this.sim.stressCount = this.params.stress;
      this.sim.aliveCap = MAX_ENEMIES;
    }
    for (const img of this.enemyImgs) img?.setVisible(false);
    for (const img of this.boltImgs) img.setVisible(false);
    for (const img of this.gemImgs) img.setVisible(false);
    for (const gh of this.ghosts) gh.setVisible(false);
    for (const p of this.popups) p.setVisible(false);
    this.ghostT.fill(0);
    this.shocks = [];
    this.trail = [];
    this.burst = { n: 0, sx: 0, sy: 0, start: 0, last: 0 };
    this.acc = 0;
  }

  private startRun() {
    this.newSim();
    this.state = 'play';
    this.ui.setHud(true);
    this.runIndex = nextRunIndex();
    this.runStartedAt = Date.now();
    this.dashQueued = false;
  }

  // ------------------------------------------------------------------ flow
  private togglePause() {
    if (this.state === 'play') {
      this.state = 'paused';
      this.ui.showPause(true, () => this.togglePause(), () => {
        this.ui.showPause(false, () => {}, () => {});
        this.endRun('quit');
      });
    } else if (this.state === 'paused') {
      this.state = 'play';
      this.ui.showPause(false, () => {}, () => {});
    }
  }

  private openLevelUp() {
    const choices = this.sim.pendingChoices;
    if (!choices) return;
    this.state = 'levelup';
    this.ui.showLevelUp(choices, this.sim, (i) => {
      this.sim.choose(i);
      if (this.sim.pendingChoices) this.openLevelUp();
      else {
        this.state = 'play';
        this.dashQueued = false;
      }
    });
  }

  private endRun(outcome: 'fell' | 'overwhelmed' | 'won' | 'quit') {
    this.state = 'over';
    const s = this.sim;
    const xpTotal = s.stats.xpFromKills + s.stats.xpFromOverboard;
    recordRun({
      session: sessionId,
      runIndex: this.runIndex,
      seed: s.seed,
      startedAt: this.runStartedAt,
      endedAt: Date.now(),
      duration: Math.round(s.time * 10) / 10,
      outcome,
      level: s.level,
      kills: s.stats.kills,
      overboard: s.stats.overboard,
      overboardXpShare: xpTotal > 0 ? s.stats.xpFromOverboard / xpTotal : 0,
      maxBurst: s.stats.maxBurst,
      cards: s.cardList().map((c) => c.id),
    });
    if (outcome === 'fell' || outcome === 'overwhelmed') this.cameras.main.shake(260, 0.006);
    this.time.delayedCall(outcome === 'quit' ? 0 : 650, () => {
      this.ui.setHud(false);
      this.ui.showResult(
        s,
        outcome,
        (f: Fault) => setFault(f),
        () => this.startRun(),
        () => {
          this.newSim();
          this.state = 'title';
          this.ui.showTitle(() => this.startRun());
        },
      );
    });
  }

  // ------------------------------------------------------------------ loop
  private readInput() {
    const k = this.keys;
    let mx = (k.D.isDown || k.RIGHT.isDown ? 1 : 0) - (k.A.isDown || k.LEFT.isDown ? 1 : 0);
    let my = (k.S.isDown || k.DOWN.isDown ? 1 : 0) - (k.W.isDown || k.UP.isDown ? 1 : 0);
    const pad = this.input.gamepad?.pad1;
    if (pad) {
      const ax = pad.leftStick.x;
      const ay = pad.leftStick.y;
      if (Math.hypot(ax, ay) > 0.18) {
        mx = ax;
        my = ay;
      }
    }
    return { mx, my };
  }

  update(_t: number, deltaMs: number) {
    const dt = Math.min(deltaMs, 100) / 1000;
    this.realTime += dt;

    if (this.state === 'play') {
      const { mx, my } = this.readInput();
      this.acc += dt;
      let steps = 0;
      const t0 = performance.now();
      while (this.acc >= FIXED_DT && steps < 6) {
        this.sim.step({ mx, my, dash: this.dashQueued });
        this.dashQueued = false;
        this.acc -= FIXED_DT;
        steps++;
        if (this.sim.pendingChoices || this.sim.over) break;
      }
      if (steps === 6) this.acc = 0; // spiral-of-death guard
      if (steps) this.simMs = this.simMs * 0.9 + ((performance.now() - t0) / steps) * 0.1;

      this.consumeEvents();
      if (this.sim.over) {
        this.endRun(this.sim.won ? 'won' : (this.sim.cause ?? 'overwhelmed'));
      } else if (this.sim.pendingChoices) {
        this.openLevelUp();
      }
    }

    this.renderWorld(dt);
    if (this.state !== 'title') this.ui.updateHud(this.sim, this.game.loop.actualFps, this.simMs);
  }

  private consumeEvents() {
    const ev = this.sim.drainEvents();
    const now = this.realTime;
    for (const f of ev.falls) {
      this.spawnGhost(f.x, f.y, f.vx, f.vy, f.kind);
      if (this.burst.n === 0) this.burst.start = now;
      this.burst.n++;
      this.burst.sx += f.x;
      this.burst.sy += f.y;
      this.burst.last = now;
    }
    if (ev.shock) this.shocks.push({ t: 0, x: this.sim.px, y: this.sim.py, r: 120 + 30 * this.sim.shockLevel });
    if (ev.hit) {
      this.cameras.main.flash(90, 255, 60, 90, false);
      this.cameras.main.shake(90, 0.003);
    }
  }

  private spawnGhost(x: number, y: number, vx: number, vy: number, kind: number) {
    const i = this.ghostNext;
    this.ghostNext = (this.ghostNext + 1) % MAX_GHOSTS;
    const g = this.ghosts[i];
    g.setTexture(`e${kind}`).setPosition(x, y).setVisible(true).setAlpha(1).setScale(1 / TEX_SCALE);
    // fling outward over the rim, then drop away
    const d = Math.hypot(x, y) || 1;
    this.ghostVx[i] = vx * 0.6 + (x / d) * 70;
    this.ghostVy[i] = vy * 0.6 + (y / d) * 70;
    this.ghostT[i] = 0.001;
    this.ghostS0[i] = 1 / TEX_SCALE;
  }

  private flushBurst() {
    const b = this.burst;
    if (b.n === 0) return;
    const now = this.realTime;
    if (now - b.last < 0.28 && now - b.start < 1.0) return;
    const n = b.n;
    let x = b.sx / n;
    let y = b.sy / n;
    const d = Math.hypot(x, y) || 1;
    const R = this.sim.R;
    // keep the label inside the plate so it stays on screen
    x = (x / d) * Math.min(d, R * 0.78);
    y = (y / d) * Math.min(d, R * 0.78);
    this.burst = { n: 0, sx: 0, sy: 0, start: 0, last: 0 };
    if (n < 3) return; // single strays are not worth a label

    const t = this.popups.find((p) => !p.visible) ?? this.popups[0];
    this.tweens.killTweensOf(t);
    const size = Math.round(22 + Math.min(42, Math.sqrt(n) * 4.5));
    t.setText(`+${n} OVERBOARD`).setFontSize(size).setPosition(x, y).setVisible(true).setAlpha(1).setScale(0.6);
    this.tweens.add({ targets: t, scale: 1, duration: 140, ease: 'Back.Out' });
    this.tweens.add({
      targets: t,
      y: y - 46,
      alpha: 0,
      delay: 650,
      duration: 520,
      ease: 'Quad.In',
      onComplete: () => t.setVisible(false),
    });
    if (n >= 20) this.cameras.main.shake(220, Math.min(0.012, 0.003 + n / 6000));
  }

  // ------------------------------------------------------------------ render
  private renderWorld(dt: number) {
    const s = this.sim;
    const R = s.R;
    const tx = s.tiltX;
    const ty = s.tiltY;
    const tm = Math.hypot(tx, ty);
    const ux = tm > 1e-4 ? tx / tm : 0;
    const uy = tm > 1e-4 ? ty / tm : 0;
    const tn = Math.min(1, tm / 0.55); // normalised for visuals

    // camera leans a little toward the low side
    const cam = this.cameras.main;
    cam.centerOn(tx * 40, 10 + ty * 40);

    // ---- plate ----
    const g = this.plateG;
    g.clear();
    // drop shadow and visible thickness on the low side
    g.fillStyle(0x000000, 0.45).fillCircle(ux * (18 + 50 * tn), uy * (18 + 50 * tn) + 16, R + 6);
    g.fillStyle(COL.plateSide).fillCircle(ux * (6 + 18 * tn), uy * (6 + 18 * tn) + 10, R);
    g.fillStyle(COL.plateTop).fillCircle(0, 0, R);
    // the high side catches light, the low side darkens
    g.fillStyle(0xffffff, 0.035 * tn).fillCircle(-ux * R * 0.35, -uy * R * 0.35, R * 0.7);
    g.fillStyle(0x000000, 0.18 * tn).fillCircle(ux * R * 0.45, uy * R * 0.45, R * 0.6);
    // re-clip by redrawing the rim area: simplest is to stroke rings on top
    for (let r = 60; r < R; r += 60) g.lineStyle(1.5, COL.ring, 0.9).strokeCircle(0, 0, r);
    for (let i = 0; i < 12; i++) {
      const a = (Math.PI / 6) * i;
      g.lineStyle(1, COL.spoke, 0.9).lineBetween(Math.cos(a) * 24, Math.sin(a) * 24, Math.cos(a) * R, Math.sin(a) * R);
    }
    g.lineStyle(3, COL.rim).strokeCircle(0, 0, R);
    // danger arc on the downhill rim
    if (tn > 0.05) {
      const ang = Math.atan2(uy, ux);
      const span = 0.5 + tn * 0.9;
      g.lineStyle(4 + tn * 6, COL.danger, 0.25 + tn * 0.6);
      g.beginPath();
      g.arc(0, 0, R, ang - span, ang + span, false);
      g.strokePath();
    }
    // pivot + tilt needle
    g.fillStyle(COL.rim).fillCircle(0, 0, 10);
    g.lineStyle(2, COL.gold, 0.9).strokeCircle(0, 0, 10);
    if (tn > 0.02) {
      const L = 22 + tn * 120;
      g.lineStyle(4, COL.gold, 0.85).lineBetween(ux * 12, uy * 12, ux * L, uy * L);
      g.fillStyle(COL.gold, 0.9).fillTriangle(
        ux * (L + 12), uy * (L + 12),
        ux * L - uy * 7, uy * L + ux * 7,
        ux * L + uy * 7, uy * L - ux * 7,
      );
    }

    // ---- gems ----
    let gi = 0;
    for (let i = 0; i < s.galive.length; i++) {
      if (!s.galive[i]) continue;
      let img = this.gemImgs[gi];
      if (!img) {
        img = this.add.image(0, 0, 'gem').setScale(1 / TEX_SCALE).setDepth(1);
        this.gemImgs.push(img);
      }
      img.setPosition(s.gx[i], s.gy[i]).setVisible(true);
      gi++;
    }
    for (let i = gi; i < this.gemImgs.length; i++) this.gemImgs[i].setVisible(false);

    // ---- enemies ----
    const spin = this.realTime;
    for (let i = 0; i < MAX_ENEMIES; i++) {
      let img = this.enemyImgs[i];
      if (!s.ealive[i]) {
        if (img && img.visible) img.setVisible(false);
        continue;
      }
      const kind = s.ekind[i];
      if (!img) {
        img = this.add.image(0, 0, `e${kind}`).setScale(1 / TEX_SCALE).setDepth(2);
        this.enemyImgs[i] = img;
        this.enemyImgKind[i] = kind;
      } else if (this.enemyImgKind[i] !== kind) {
        img.setTexture(`e${kind}`);
        this.enemyImgKind[i] = kind;
      }
      img.setPosition(s.ex[i], s.ey[i]);
      if (!img.visible) img.setVisible(true);
      if (kind >= 2) img.setRotation(spin * (kind === 3 ? 0.4 : 0.8) + i);
      const flash = s.eflash[i] > 0 ? 1 : 0;
      if (flash !== this.enemyTinted[i]) {
        if (flash) img.setTintFill(0xffffff);
        else img.clearTint();
        this.enemyTinted[i] = flash;
      }
    }

    // ---- bolts ----
    let bi = 0;
    for (let i = 0; i < s.balive.length; i++) {
      if (!s.balive[i]) continue;
      let img = this.boltImgs[bi];
      if (!img) {
        img = this.add.image(0, 0, 'bolt').setScale(1 / TEX_SCALE).setDepth(3);
        this.boltImgs.push(img);
      }
      img.setPosition(s.bx[i], s.by[i]).setRotation(Math.atan2(s.bvy[i], s.bvx[i])).setVisible(true);
      bi++;
    }
    for (let i = bi; i < this.boltImgs.length; i++) this.boltImgs[i].setVisible(false);

    // ---- falling ghosts ----
    for (let i = 0; i < MAX_GHOSTS; i++) {
      if (this.ghostT[i] <= 0) continue;
      const t = (this.ghostT[i] += dt);
      const life = 0.7;
      const gh = this.ghosts[i];
      if (t >= life) {
        this.ghostT[i] = 0;
        gh.setVisible(false);
        continue;
      }
      const k = t / life;
      gh.x += this.ghostVx[i] * dt;
      gh.y += this.ghostVy[i] * dt + 220 * k * dt; // drops "down" the screen as it falls away
      gh.setScale(this.ghostS0[i] * (1 - 0.7 * k)).setAlpha(1 - k);
      gh.setTint(k > 0.15 ? 0x6a6f8a : 0xffffff);
    }

    // ---- player & fx ----
    const fx = this.fxG;
    fx.clear();
    this.player.setPosition(s.px, s.py).setRotation(Math.atan2(s.facingY, s.facingX));
    this.player.setAlpha(s.iframes > 0 && s.dashTime <= 0 ? (Math.floor(this.realTime * 20) % 2 ? 0.45 : 1) : 1);
    this.player.setVisible(!(s.over && s.cause === 'fell'));

    if (this.state === 'play' && s.dashTime > 0) this.trail.push({ x: s.px, y: s.py, t: 0 });
    for (const tr of this.trail) tr.t += dt;
    this.trail = this.trail.filter((tr) => tr.t < 0.25).slice(-MAX_TRAIL * 3);
    for (const tr of this.trail) fx.fillStyle(COL.cyan, 0.35 * (1 - tr.t / 0.25)).fillCircle(tr.x, tr.y, 9);

    if (s.anchored) {
      fx.lineStyle(2, COL.gold, 0.9).strokeRect(s.px - 16, s.py - 16, 32, 32);
    }
    // pickup radius hint (very faint)
    fx.lineStyle(1, COL.gem, 0.08).strokeCircle(s.px, s.py, s.pickup);

    // edge proximity warning
    const pd = Math.hypot(s.px, s.py);
    if (pd > R * 0.82 && !s.over) {
      const k = Math.min(1, (pd - R * 0.82) / (R * 0.18));
      const pulse = 0.5 + 0.5 * Math.sin(this.realTime * (s.ledgeTime > 0 ? 30 : 10));
      fx.lineStyle(2 + 3 * k, COL.danger, (0.3 + 0.5 * pulse) * k).strokeCircle(s.px, s.py, 20 + 6 * pulse);
    }

    for (const sh of this.shocks) {
      sh.t += dt;
      const k = sh.t / 0.35;
      fx.lineStyle(3 * (1 - k), COL.cyan, 0.7 * (1 - k)).strokeCircle(sh.x, sh.y, sh.r * Math.min(1, k * 1.1));
    }
    this.shocks = this.shocks.filter((sh) => sh.t < 0.35);

    this.flushBurst();
  }
}
