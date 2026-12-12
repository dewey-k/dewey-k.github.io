import Phaser from 'phaser';
import { FIXED_DT, KINDS, MAX_ENEMIES, Sim } from './sim/sim';
import { UI } from './ui';
import { Fault, nextRunIndex, recordRun, sessionId, setFault } from './telemetry';

type State = 'title' | 'play' | 'levelup' | 'paused' | 'over';

/** A lightning segment broken into a few jittered points. */
function jagged(x1: number, y1: number, x2: number, y2: number): number[] {
  const pts = [x1, y1];
  const n = 4;
  const nx = -(y2 - y1);
  const ny = x2 - x1;
  const len = Math.hypot(nx, ny) || 1;
  for (let k = 1; k < n; k++) {
    const t = k / n;
    const j = (Math.random() - 0.5) * 14;
    pts.push(x1 + (x2 - x1) * t + (nx / len) * j, y1 + (y2 - y1) * t + (ny / len) * j);
  }
  pts.push(x2, y2);
  return pts;
}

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
  // light, medium, heavy, boss, spitter, charger, clinger
  enemy: [0xff8a5c, 0xff5c8a, 0xb07cff, 0xff3df0, 0xe6ff5c, 0xff6b2c, 0x9aa6c8],
  orb: 0xe6ff5c,
  weapon: 0x7aa7ff,
  well: 0x9b7bff,
};

const TEX_SCALE = 2; // textures are drawn at 2x and displayed at 0.5 for crisp edges
const MAX_GHOSTS = 420;
const MAX_TRAIL = 6;

interface Params {
  seed?: number;
  stress?: number;
  god?: boolean;
  cards?: string;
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
  private orbImgs: Phaser.GameObjects.Image[] = [];
  private bladeImgs: Phaser.GameObjects.Image[] = [];
  private weightImgs: Phaser.GameObjects.Image[] = [];
  private zaps: { t: number; life: number; kind: 'spark' | 'lance'; pts: number[] }[] = [];
  private rings: { t: number; life: number; x: number; y: number; r: number; color: number }[] = [];
  private autoPicks = 0;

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
      god: q.has('god'),
      cards: q.get('cards') ?? undefined,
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
    // spitter: diamond with a glowing mouth
    const r4 = KINDS[4].radius;
    make('e4', r4 * 2 + 4, r4 * 2 + 4, () => {
      const c = (r4 + 2) * S;
      g.fillStyle(COL.enemy[4]).fillPoints(
        [{ x: c, y: c - r4 * S }, { x: c + r4 * S, y: c }, { x: c, y: c + r4 * S }, { x: c - r4 * S, y: c }],
        true,
      );
      g.fillStyle(0x06070c, 0.55).fillCircle(c, c, r4 * 0.42 * S);
      g.fillStyle(COL.enemy[4]).fillCircle(c, c, r4 * 0.2 * S);
    });
    // charger: arrowhead that faces where it is going
    const r5 = KINDS[5].radius;
    make('e5', r5 * 2 + 6, r5 * 2 + 6, () => {
      const c = (r5 + 3) * S;
      g.fillStyle(COL.enemy[5]).fillTriangle(c + r5 * 1.25 * S, c, c - r5 * S, c - r5 * S, c - r5 * S, c + r5 * S);
      g.fillStyle(0x000000, 0.3).fillTriangle(c + r5 * 0.2 * S, c, c - r5 * 0.6 * S, c - r5 * 0.45 * S, c - r5 * 0.6 * S, c + r5 * 0.45 * S);
    });
    // clinger: steel octagon with four claws gripping the plate
    const r6 = KINDS[6].radius;
    make('e6', r6 * 2 + 12, r6 * 2 + 12, () => {
      const c = (r6 + 6) * S;
      g.fillStyle(0x5a6385);
      for (let k = 0; k < 4; k++) {
        const a = (Math.PI / 2) * k + Math.PI / 4;
        g.fillCircle(c + Math.cos(a) * (r6 + 2) * S, c + Math.sin(a) * (r6 + 2) * S, 3.2 * S);
      }
      const oct: Phaser.Types.Math.Vector2Like[] = [];
      for (let k = 0; k < 8; k++) {
        const a = (Math.PI / 4) * k + Math.PI / 8;
        oct.push({ x: c + Math.cos(a) * r6 * S, y: c + Math.sin(a) * r6 * S });
      }
      g.fillStyle(COL.enemy[6]).fillPoints(oct, true);
      g.lineStyle(2 * S, 0x06070c, 0.45).strokeCircle(c, c, r6 * 0.5 * S);
    });
    make('orb', 14, 14, () => {
      g.fillStyle(COL.orb, 0.25).fillCircle(7 * S, 7 * S, 7 * S);
      g.fillStyle(COL.orb).fillCircle(7 * S, 7 * S, 4.5 * S);
      g.fillStyle(0xffffff, 0.8).fillCircle(6 * S, 6 * S, 1.6 * S);
    });
    make('blade', 26, 10, () => {
      g.fillStyle(COL.weapon).fillPoints([{ x: 0, y: 5 * S }, { x: 13 * S, y: 0 }, { x: 26 * S, y: 5 * S }, { x: 13 * S, y: 10 * S }], true);
      g.fillStyle(0xffffff, 0.7).fillRect(6 * S, 4.2 * S, 14 * S, 1.6 * S);
    });
    make('weight', 34, 34, () => {
      g.fillStyle(0x000000, 0.4).fillRoundedRect(3 * S, 5 * S, 30 * S, 30 * S, 5 * S);
      g.fillStyle(0x2a3150).fillRoundedRect(1 * S, 1 * S, 30 * S, 30 * S, 5 * S);
      g.lineStyle(2.5 * S, COL.gold).strokeRoundedRect(2 * S, 2 * S, 28 * S, 28 * S, 4 * S);
      g.fillStyle(COL.gold).fillRect(10 * S, 14.5 * S, 12 * S, 3 * S);
      g.fillRect(14.5 * S, 10 * S, 3 * S, 12 * S);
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
    this.sim.invincible = !!this.params.god;
    // debug: ?cards=all or ?cards=orbit,well,... grants cards at the start
    const cards = this.params.cards;
    if (cards === 'all') this.sim.maxOutCards();
    else if (cards) for (const id of cards.split(',')) this.sim.applyCard(id.trim());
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
    this.zaps = [];
    this.rings = [];
    for (const img of [...this.orbImgs, ...this.bladeImgs, ...this.weightImgs]) img.setVisible(false);
    this.burst = { n: 0, sx: 0, sy: 0, start: 0, last: 0 };
    this.acc = 0;
  }

  private startRun() {
    this.newSim();
    this.state = 'play';
    this.ui.setHud(true);
    this.runIndex = nextRunIndex();
    this.runStartedAt = Date.now();
    this.autoPicks = 0;
    this.dashQueued = false;
  }

  // ------------------------------------------------------------------ flow
  private togglePause() {
    if (this.state === 'play') {
      this.state = 'paused';
      this.ui.showPause(
        true,
        () => this.togglePause(),
        () => {
          this.ui.showPause(false, () => {}, () => {});
          this.endRun('quit');
        },
        this.sim,
      );
    } else if (this.state === 'paused') {
      this.state = 'play';
      this.ui.showPause(false, () => {}, () => {});
    }
  }

  private openLevelUp() {
    const choices = this.sim.pendingChoices;
    if (!choices) return;
    this.state = 'levelup';
    this.ui.showLevelUp(choices, this.sim, (i, auto) => {
      if (auto) this.autoPicks++;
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
      autoPicks: this.autoPicks,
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
    for (let k = 0; k < ev.sparks.length; k += 4) {
      this.zaps.push({ t: 0, life: 0.16, kind: 'spark', pts: jagged(ev.sparks[k], ev.sparks[k + 1], ev.sparks[k + 2], ev.sparks[k + 3]) });
    }
    for (let k = 0; k < ev.lances.length; k += 4) {
      this.zaps.push({ t: 0, life: 0.22, kind: 'lance', pts: ev.lances.slice(k, k + 4) });
    }
    for (let k = 0; k < ev.blasts.length; k += 3) {
      this.rings.push({ t: 0, life: 0.32, x: ev.blasts[k], y: ev.blasts[k + 1], r: ev.blasts[k + 2], color: COL.danger });
    }
    if (ev.thorns) this.rings.push({ t: 0, life: 0.25, x: this.sim.px, y: this.sim.py, r: 60 + 15 * this.sim.thorns, color: COL.weapon });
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
      if (kind === 5) {
        // charger faces its lunge, and blinks while winding up
        const st = s.estate[i];
        const a = st === 0 ? Math.atan2(s.py - s.ey[i], s.px - s.ex[i]) : Math.atan2(s.edy[i], s.edx[i]);
        img.setRotation(a);
        img.setScale(st === 1 ? (0.5 + 0.12 * Math.sin(spin * 40)) : 1 / TEX_SCALE);
      } else if (kind === 4) img.setRotation(spin * 1.5 + i);
      else if (kind >= 2) img.setRotation(spin * (kind === 3 ? 0.4 : kind === 6 ? 0.15 : 0.8) + i);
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

    // ---- enemy orbs ----
    let oi = 0;
    for (let i = 0; i < s.oalive.length; i++) {
      if (!s.oalive[i]) continue;
      let img = this.orbImgs[oi];
      if (!img) {
        img = this.add.image(0, 0, 'orb').setScale(1 / TEX_SCALE).setDepth(3.5);
        this.orbImgs.push(img);
      }
      img.setPosition(s.ox[i], s.oy[i]).setVisible(true);
      oi++;
    }
    for (let i = oi; i < this.orbImgs.length; i++) this.orbImgs[i].setVisible(false);

    // ---- orbit blades ----
    const nBlades = s.orbitLevel > 0 ? 1 + s.orbitLevel : 0;
    for (let k = 0; k < Math.max(nBlades, this.bladeImgs.length); k++) {
      let img = this.bladeImgs[k];
      if (!img) {
        img = this.add.image(0, 0, 'blade').setScale(1 / TEX_SCALE).setDepth(4);
        this.bladeImgs.push(img);
      }
      if (k >= nBlades) {
        img.setVisible(false);
        continue;
      }
      const a = s.orbitAngle + (k * Math.PI * 2) / nBlades;
      img.setPosition(s.px + Math.cos(a) * 62, s.py + Math.sin(a) * 62).setRotation(a + Math.PI / 2).setVisible(true);
    }

    // ---- deadweights ----
    for (let k = 0; k < Math.max(s.weights.length, this.weightImgs.length); k++) {
      let img = this.weightImgs[k];
      if (!img) {
        img = this.add.image(0, 0, 'weight').setDepth(1.5);
        this.weightImgs.push(img);
      }
      const wt = s.weights[k];
      if (!wt) {
        img.setVisible(false);
        continue;
      }
      const pop = Math.min(1, wt.t / 0.15);
      const fade = wt.t > wt.dur - 0.5 ? (wt.dur - wt.t) / 0.5 : 1;
      const sc = (0.38 + wt.mass / 400) * (1.5 - 0.5 * pop);
      img.setPosition(wt.x, wt.y).setScale(sc).setAlpha(fade).setVisible(true);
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

    // gravity wells: a swirl that tightens toward its centre
    for (const wl of s.wells) {
      const life = Math.min(1, wl.t / 0.2) * Math.min(1, (wl.dur - wl.t) / 0.3);
      fx.fillStyle(COL.well, 0.08 * life).fillCircle(wl.x, wl.y, wl.r);
      for (let k = 0; k < 3; k++) {
        const rr = wl.r * (1 - (((this.realTime * 0.9 + k / 3) % 1)));
        fx.lineStyle(2, COL.well, 0.5 * life * (1 - rr / wl.r) + 0.1).strokeCircle(wl.x, wl.y, rr);
      }
      fx.fillStyle(COL.well, 0.9 * life).fillCircle(wl.x, wl.y, 7);
    }

    // dash mines
    for (const mn of s.mines) {
      const armed = mn.t > 0.3;
      const blink = armed && Math.floor(this.realTime * 6) % 2 === 0;
      fx.lineStyle(2, COL.danger, armed ? 0.9 : 0.4).strokeCircle(mn.x, mn.y, 7);
      fx.fillStyle(blink ? 0xffffff : COL.danger, 0.9).fillCircle(mn.x, mn.y, 2.5);
    }

    // sparks and lances
    for (const z of this.zaps) {
      z.t += dt;
      const a = 1 - z.t / z.life;
      if (z.kind === 'spark') {
        fx.lineStyle(2.5, 0xbfe9ff, a);
        fx.beginPath();
        fx.moveTo(z.pts[0], z.pts[1]);
        for (let k = 2; k < z.pts.length; k += 2) fx.lineTo(z.pts[k], z.pts[k + 1]);
        fx.strokePath();
      } else {
        fx.lineStyle(10 * a + 2, COL.weapon, 0.35 * a).lineBetween(z.pts[0], z.pts[1], z.pts[2], z.pts[3]);
        fx.lineStyle(2.5, 0xffffff, a).lineBetween(z.pts[0], z.pts[1], z.pts[2], z.pts[3]);
      }
    }
    this.zaps = this.zaps.filter((z) => z.t < z.life);

    // mine blasts and thorn bursts
    for (const rg of this.rings) {
      rg.t += dt;
      const k = rg.t / rg.life;
      fx.fillStyle(rg.color, 0.18 * (1 - k)).fillCircle(rg.x, rg.y, rg.r * Math.min(1, k * 1.6));
      fx.lineStyle(3 * (1 - k), rg.color, 0.8 * (1 - k)).strokeCircle(rg.x, rg.y, rg.r * Math.min(1, k * 1.3));
    }
    this.rings = this.rings.filter((rg) => rg.t < rg.life);

    this.flushBurst();
  }
}
