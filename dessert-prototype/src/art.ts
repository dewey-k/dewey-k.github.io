// Procedural cute art: every sprite is drawn with vector Graphics at boot and baked to a texture.
import Phaser from 'phaser';
import { FAMS } from './data';

type G = Phaser.GameObjects.Graphics;

const INK = 0x4a2a3a;
const BLUSH = 0xff8fab;

function face(g: G, cx: number, cy: number, s: number, mood: 'happy' | 'smug' | 'ko' | 'wink' = 'happy') {
  const ex = 15 * s;
  const ey = 2 * s;
  if (mood === 'ko') {
    g.lineStyle(4 * s, INK, 1);
    for (const sx of [-1, 1]) {
      const x = cx + sx * ex;
      g.lineBetween(x - 6 * s, cy - ey - 6 * s, x + 6 * s, cy - ey + 6 * s);
      g.lineBetween(x + 6 * s, cy - ey - 6 * s, x - 6 * s, cy - ey + 6 * s);
    }
    g.fillStyle(INK, 1);
    g.fillEllipse(cx, cy + 14 * s, 10 * s, 12 * s);
    return;
  }
  g.fillStyle(INK, 1);
  if (mood === 'wink') {
    g.fillCircle(cx - ex, cy - ey, 6.5 * s);
    g.lineStyle(4 * s, INK, 1);
    g.beginPath();
    g.arc(cx + ex, cy - ey + 2 * s, 6 * s, Math.PI * 1.1, Math.PI * 1.9);
    g.strokePath();
  } else {
    g.fillCircle(cx - ex, cy - ey, 6.5 * s);
    g.fillCircle(cx + ex, cy - ey, 6.5 * s);
  }
  g.fillStyle(0xffffff, 1);
  g.fillCircle(cx - ex + 2.2 * s, cy - ey - 2.4 * s, 2.4 * s);
  if (mood !== 'wink') g.fillCircle(cx + ex + 2.2 * s, cy - ey - 2.4 * s, 2.4 * s);
  g.fillStyle(BLUSH, 0.75);
  g.fillEllipse(cx - ex - 9 * s, cy + 8 * s, 13 * s, 8 * s);
  g.fillEllipse(cx + ex + 9 * s, cy + 8 * s, 13 * s, 8 * s);
  g.lineStyle(3.6 * s, INK, 1);
  g.beginPath();
  if (mood === 'smug') {
    g.arc(cx + 3 * s, cy + 6 * s, 7 * s, Math.PI * 0.15, Math.PI * 0.85);
  } else {
    g.arc(cx, cy + 5 * s, 6 * s, Math.PI * 0.15, Math.PI * 0.85);
  }
  g.strokePath();
}

function shine(g: G, x: number, y: number, s: number) {
  g.fillStyle(0xffffff, 0.55);
  g.fillEllipse(x, y, 16 * s, 9 * s);
  g.fillCircle(x + 12 * s, y + 4 * s, 3 * s);
}

function bake(scene: Phaser.Scene, key: string, w: number, h: number, draw: (g: G) => void) {
  if (scene.textures.exists(key)) return; // generated sprite art (or an earlier bake) wins
  const g = scene.make.graphics({}, false);
  draw(g);
  g.generateTexture(key, w, h);
  g.destroy();
}

function drawBerry(g: G, s = 1, cx = 70, cy = 76) {
  const c = FAMS[0];
  const shape = (pad: number, col: number) => {
    g.fillStyle(col, 1);
    g.fillEllipse(cx, cy - 6 * s, (104 + pad) * s, (88 + pad) * s);
    g.fillTriangle(cx - (48 + pad / 2) * s, cy, cx + (48 + pad / 2) * s, cy, cx, cy + (50 + pad / 2) * s);
    g.fillEllipse(cx, cy + 14 * s, (80 + pad) * s, (60 + pad) * s);
  };
  shape(8, c.dark);
  shape(0, c.color);
  g.fillStyle(0xfff3a6, 1);
  for (const [x, y] of [[-30, -8], [28, -10], [-20, 22], [22, 20], [0, 36], [-38, 10], [38, 8]]) g.fillEllipse(cx + x * s, cy + y * s, 4.5 * s, 7 * s);
  g.fillStyle(0x4fbf5e, 1);
  for (const a of [-0.9, -0.35, 0.2, 0.75]) {
    const lx = cx + Math.sin(a) * 30 * s;
    const ly = cy - 46 * s - Math.cos(a) * 6 * s;
    g.fillTriangle(cx, cy - 44 * s, lx - 10 * s, ly - 4 * s, lx + 10 * s, ly - 2 * s);
  }
  g.fillStyle(0x3d9a4b, 1);
  g.fillRoundedRect(cx - 3 * s, cy - 62 * s, 6 * s, 16 * s, 3 * s);
  shine(g, cx - 26 * s, cy - 26 * s, s);
  face(g, cx, cy + 2 * s, s);
}

function drawLemon(g: G, s = 1, cx = 70, cy = 74) {
  const c = FAMS[1];
  g.fillStyle(c.dark, 1);
  g.fillEllipse(cx, cy, 118 * s, 98 * s);
  g.fillEllipse(cx - 56 * s, cy, 20 * s, 16 * s);
  g.fillEllipse(cx + 56 * s, cy, 20 * s, 16 * s);
  g.fillStyle(c.color, 1);
  g.fillEllipse(cx, cy, 110 * s, 90 * s);
  g.fillEllipse(cx - 54 * s, cy, 14 * s, 10 * s);
  g.fillEllipse(cx + 54 * s, cy, 14 * s, 10 * s);
  g.fillStyle(0xfff0a0, 0.8);
  g.fillEllipse(cx - 6 * s, cy - 10 * s, 80 * s, 54 * s);
  g.fillStyle(0x6fcf6a, 1);
  g.fillEllipse(cx + 18 * s, cy - 46 * s, 30 * s, 13 * s);
  shine(g, cx - 28 * s, cy - 22 * s, s);
  face(g, cx, cy + 4 * s, s, 'wink');
}

function drawMint(g: G, s = 1, cx = 70, cy = 70) {
  const c = FAMS[2];
  // cone
  g.fillStyle(0xc98d4a, 1);
  g.fillTriangle(cx - 34 * s, cy + 20 * s, cx + 34 * s, cy + 20 * s, cx, cy + 66 * s);
  g.fillStyle(0xe8b26a, 1);
  g.fillTriangle(cx - 29 * s, cy + 22 * s, cx + 29 * s, cy + 22 * s, cx, cy + 60 * s);
  g.lineStyle(2.4 * s, 0xc98d4a, 1);
  for (let i = -2; i <= 2; i++) g.lineBetween(cx + i * 11 * s, cy + 22 * s, cx + i * 3 * s, cy + 52 * s);
  // scoop
  g.fillStyle(c.dark, 1);
  g.fillCircle(cx, cy - 6 * s, 50 * s);
  for (let i = -3; i <= 3; i++) g.fillCircle(cx + i * 14 * s, cy + 24 * s, 11 * s);
  g.fillStyle(c.color, 1);
  g.fillCircle(cx, cy - 6 * s, 46 * s);
  for (let i = -3; i <= 3; i++) g.fillCircle(cx + i * 14 * s, cy + 22 * s, 9 * s);
  g.fillStyle(0x4a2c22, 1);
  for (const [x, y] of [[-30, -22], [26, -30], [-36, 6], [34, 2], [8, -42]]) g.fillRoundedRect(cx + x * s - 4 * s, cy + y * s - 3 * s, 8 * s, 6 * s, 2 * s);
  shine(g, cx - 22 * s, cy - 32 * s, s);
  face(g, cx, cy - 2 * s, s);
}

function drawChoco(g: G, s = 1, cx = 70, cy = 74) {
  const c = FAMS[3];
  g.fillStyle(c.dark, 1);
  g.fillRoundedRect(cx - 52 * s, cy - 42 * s, 104 * s, 92 * s, 24 * s);
  g.fillStyle(c.color, 1);
  g.fillRoundedRect(cx - 48 * s, cy - 38 * s, 96 * s, 84 * s, 21 * s);
  // cream drip
  g.fillStyle(0xfff4e4, 1);
  g.fillRoundedRect(cx - 46 * s, cy - 40 * s, 92 * s, 22 * s, 11 * s);
  for (const [x, h] of [[-34, 14], [-12, 22], [12, 12], [32, 18]]) g.fillRoundedRect(cx + x * s - 6 * s, cy - 26 * s, 12 * s, h * s, 6 * s);
  // cherry
  g.lineStyle(3 * s, 0x3d9a4b, 1);
  g.lineBetween(cx + 4 * s, cy - 50 * s, cx + 14 * s, cy - 66 * s);
  g.fillStyle(0xd8283f, 1);
  g.fillCircle(cx, cy - 48 * s, 12 * s);
  g.fillStyle(0xffffff, 0.7);
  g.fillCircle(cx - 4 * s, cy - 52 * s, 3.5 * s);
  face(g, cx, cy + 10 * s, s, 'smug');
}

const DRAW_FAM = [drawBerry, drawLemon, drawMint, drawChoco];

function star(g: G, cx: number, cy: number, r: number, inner = 0.45, points = 5) {
  const pts: Phaser.Types.Math.Vector2Like[] = [];
  for (let i = 0; i < points * 2; i++) {
    const a = (i * Math.PI) / points - Math.PI / 2;
    const rr = i % 2 ? r * inner : r;
    pts.push({ x: cx + Math.cos(a) * rr, y: cy + Math.sin(a) * rr });
  }
  g.fillPoints(pts, true);
}

function crown(g: G, cx: number, cy: number, w: number, col: number, gem: number) {
  g.fillStyle(0x7a4a00, 0.35);
  g.fillPoints([{ x: cx - w / 2, y: cy + 4 }, { x: cx - w / 2, y: cy - 22 }, { x: cx - w / 4, y: cy - 8 }, { x: cx, y: cy - 30 }, { x: cx + w / 4, y: cy - 8 }, { x: cx + w / 2, y: cy - 22 }, { x: cx + w / 2, y: cy + 4 }], true);
  g.fillStyle(col, 1);
  g.fillPoints([{ x: cx - w / 2 + 2, y: cy }, { x: cx - w / 2 + 2, y: cy - 22 }, { x: cx - w / 4, y: cy - 10 }, { x: cx, y: cy - 30 }, { x: cx + w / 4, y: cy - 10 }, { x: cx + w / 2 - 2, y: cy - 22 }, { x: cx + w / 2 - 2, y: cy }], true);
  g.fillStyle(gem, 1);
  g.fillCircle(cx, cy - 8, 5);
  g.fillStyle(0xffffff, 0.9);
  g.fillCircle(cx - w / 2 + 2, cy - 22, 3.5);
  g.fillCircle(cx, cy - 30, 3.5);
  g.fillCircle(cx + w / 2 - 2, cy - 22, 3.5);
}

export function makeTextures(scene: Phaser.Scene) {
  // dessert fairies
  for (let f = 0; f < 4; f++) bake(scene, `fam${f}`, 140, 140, (g) => DRAW_FAM[f](g));

  // grade decorations, drawn over the fairy (same 140 box)
  bake(scene, 'deco1', 140, 140, (g) => {
    // blue ribbon bow
    g.fillStyle(0x2f86d6, 1);
    g.fillTriangle(104, 26, 86, 14, 86, 38);
    g.fillTriangle(104, 26, 122, 14, 122, 38);
    g.fillStyle(0x58b4ff, 1);
    g.fillTriangle(104, 26, 89, 17, 89, 35);
    g.fillTriangle(104, 26, 119, 17, 119, 35);
    g.fillStyle(0x2f86d6, 1);
    g.fillCircle(104, 26, 6);
  });
  bake(scene, 'deco2', 140, 140, (g) => {
    g.fillStyle(0xb46bff, 1);
    star(g, 112, 22, 13);
    star(g, 24, 40, 9);
    g.fillStyle(0xffffff, 1);
    star(g, 120, 110, 7);
    // tiara
    g.fillStyle(0xd8b4ff, 1);
    g.fillRoundedRect(46, 8, 48, 8, 4);
    g.fillStyle(0xb46bff, 1);
    star(g, 70, 8, 10);
  });
  bake(scene, 'deco3', 140, 140, (g) => crown(g, 70, 30, 60, 0xffc23a, 0xff4f6d));
  bake(scene, 'deco4', 140, 140, (g) => {
    // wings + rainbow crown
    for (const sx of [-1, 1]) {
      g.fillStyle(0xffffff, 0.95);
      g.fillEllipse(70 + sx * 62, 64, 34, 52);
      g.fillStyle(0xffd6f3, 1);
      g.fillEllipse(70 + sx * 60, 66, 22, 40);
    }
    crown(g, 70, 30, 66, 0xff5fd2, 0x6fe8ff);
  });

  // plate under a slot
  bake(scene, 'plate', 150, 64, (g) => {
    g.fillStyle(0x5a2e3a, 1);
    g.fillEllipse(75, 34, 140, 54);
    g.fillStyle(0xd9d2d6, 1);
    g.fillEllipse(75, 36, 130, 44);
    g.fillStyle(0xffffff, 1);
    g.fillEllipse(75, 31, 130, 42);
    g.fillStyle(0xf1eaee, 1);
    g.fillEllipse(75, 31, 94, 26);
  });
  for (let gr = 1; gr <= 4; gr++) {
    const col = [0, 0x58b4ff, 0xb46bff, 0xffc23a, 0xff5fd2][gr];
    bake(scene, `gem${gr}`, 52, 52, (g) => {
      g.fillStyle(0x5a2e3a, 1);
      g.fillCircle(26, 26, 25);
      g.fillStyle(col, 1);
      g.fillCircle(26, 26, 20);
      g.fillStyle(0xffffff, 1);
      star(g, 26, 27, 12, 0.48);
    });
  }

  // enemies: ant thief (normal / hit) and boss beetle
  const ant = (g: G, ko: boolean) => {
    const body = 0x6a4a8c;
    g.lineStyle(5, 0x3e2a55, 1);
    for (const sx of [-1, 1]) {
      g.lineBetween(46 + sx * 10, 62, 46 + sx * 34, 76);
      g.lineBetween(46 + sx * 8, 66, 46 + sx * 30, 86);
    }
    g.lineBetween(38, 22, 28, 6);
    g.lineBetween(54, 22, 64, 6);
    g.fillStyle(0xff6f91, 1);
    g.fillCircle(28, 6, 5);
    g.fillCircle(64, 6, 5);
    g.fillStyle(0x3e2a55, 1);
    g.fillEllipse(46, 66, 50, 34);
    g.fillCircle(46, 38, 27);
    g.fillStyle(body, 1);
    g.fillEllipse(46, 64, 44, 28);
    g.fillCircle(46, 38, 24);
    // thief mask
    g.fillStyle(0x2a1d3a, 1);
    g.fillRoundedRect(22, 30, 48, 14, 7);
    if (ko) face(g, 46, 40, 0.8, 'ko');
    else {
      g.fillStyle(0xffffff, 1);
      g.fillCircle(36, 36, 6);
      g.fillCircle(56, 36, 6);
      g.fillStyle(INK, 1);
      g.fillCircle(38, 37, 3.4);
      g.fillCircle(58, 37, 3.4);
      g.lineStyle(3, 0xffffff, 1);
      g.beginPath();
      g.arc(46, 48, 6, Math.PI * 0.2, Math.PI * 0.8);
      g.strokePath();
    }
    // stolen sugar cube on its back
    g.fillStyle(0xffffff, 1);
    g.fillRoundedRect(58, 50, 20, 18, 4);
    g.fillStyle(0xd9ecff, 1);
    g.fillRoundedRect(62, 60, 14, 6, 2);
  };
  bake(scene, 'ant', 92, 96, (g) => ant(g, false));
  bake(scene, 'antKo', 92, 96, (g) => ant(g, true));
  const beetle = (g: G, ko: boolean) => {
    g.lineStyle(9, 0x3a1f2c, 1);
    for (const sx of [-1, 1]) for (const dy of [0, 24, 48]) g.lineBetween(90 + sx * 40, 92 + dy, 90 + sx * 78, 104 + dy);
    g.fillStyle(0x3a1f2c, 1);
    g.fillEllipse(90, 112, 132, 112);
    g.fillStyle(0xa8325a, 1);
    g.fillEllipse(90, 110, 122, 102);
    g.lineStyle(4, 0x6e1c3c, 1);
    g.lineBetween(90, 70, 90, 160);
    g.fillStyle(0xffffff, 0.35);
    g.fillEllipse(62, 92, 34, 18);
    // head + horn
    g.fillStyle(0x3a1f2c, 1);
    g.fillCircle(90, 58, 40);
    g.fillTriangle(78, 30, 102, 30, 90, -4 + 8);
    g.fillStyle(0x5a2a44, 1);
    g.fillCircle(90, 58, 36);
    g.fillStyle(0xffc23a, 1);
    g.fillTriangle(81, 30, 99, 30, 90, 10);
    if (ko) face(g, 90, 60, 1.2, 'ko');
    else {
      g.fillStyle(0xffffff, 1);
      g.fillCircle(74, 54, 10);
      g.fillCircle(106, 54, 10);
      g.fillStyle(INK, 1);
      g.fillCircle(77, 56, 5.5);
      g.fillCircle(103, 56, 5.5);
      g.lineStyle(5, 0x2a1020, 1);
      g.lineBetween(62, 40, 84, 46);
      g.lineBetween(118, 40, 96, 46);
      // moustache
      g.fillStyle(0x2a1020, 1);
      g.fillEllipse(80, 76, 22, 9);
      g.fillEllipse(100, 76, 22, 9);
    }
  };
  bake(scene, 'boss', 180, 180, (g) => beetle(g, false));
  bake(scene, 'bossKo', 180, 180, (g) => beetle(g, true));

  // summon pod: a cupcake case with a lid, tinted by the reveal step
  bake(scene, 'pod', 140, 140, (g) => {
    g.fillStyle(0x5a2e3a, 1);
    g.fillPoints([{ x: 22, y: 60 }, { x: 118, y: 60 }, { x: 105, y: 132 }, { x: 35, y: 132 }], true);
    g.fillEllipse(70, 56, 112, 56);
    g.fillEllipse(70, 34, 74, 46);
    g.fillCircle(70, 16, 15);
    g.fillStyle(0xe7a3b8, 1);
    g.fillPoints([{ x: 28, y: 64 }, { x: 112, y: 64 }, { x: 100, y: 126 }, { x: 40, y: 126 }], true);
    g.fillStyle(0xffc4d4, 1);
    for (let i = 0; i < 6; i++) g.fillRect(34 + i * 13, 66, 6, 58);
    g.fillStyle(0xffffff, 1);
    g.fillEllipse(70, 58, 100, 44);
    g.fillEllipse(70, 36, 62, 34);
    g.fillStyle(0xff6f91, 1);
    g.fillCircle(70, 18, 10);
    g.fillStyle(0xffffff, 0.8);
    g.fillCircle(66, 14, 3);
  });

  // particles and fx
  bake(scene, 'dot', 24, 24, (g) => {
    g.fillStyle(0xffffff, 1);
    g.fillCircle(12, 12, 11);
  });
  bake(scene, 'star', 40, 40, (g) => {
    g.fillStyle(0xffffff, 1);
    star(g, 20, 21, 19);
  });
  bake(scene, 'heart', 36, 32, (g) => {
    g.fillStyle(0xffffff, 1);
    g.fillCircle(11, 11, 10);
    g.fillCircle(25, 11, 10);
    g.fillTriangle(2, 15, 34, 15, 18, 31);
  });
  bake(scene, 'confetti', 12, 20, (g) => {
    g.fillStyle(0xffffff, 1);
    g.fillRoundedRect(0, 0, 12, 20, 3);
  });
  bake(scene, 'sugar', 96, 96, (g) => {
    g.fillStyle(0x5a2e3a, 1);
    g.fillRoundedRect(8, 10, 80, 80, 20);
    g.fillStyle(0xc9d8f2, 1);
    g.fillRoundedRect(14, 16, 68, 68, 15);
    g.fillStyle(0xffffff, 1);
    g.fillRoundedRect(14, 14, 68, 56, 15);
    g.fillStyle(0xe9f0ff, 1);
    g.fillRoundedRect(22, 22, 26, 18, 7);
    g.fillStyle(0xff8fab, 1);
    star(g, 70, 22, 13, 0.45);
  });
  bake(scene, 'ring', 160, 160, (g) => {
    g.lineStyle(10, 0xffffff, 1);
    g.strokeCircle(80, 80, 72);
  });
  bake(scene, 'glow', 160, 160, (g) => {
    for (let i = 16; i > 0; i--) {
      g.fillStyle(0xffffff, 0.06);
      g.fillCircle(80, 80, i * 5);
    }
  });
  bake(scene, 'ray', 40, 400, (g) => {
    g.fillStyle(0xffffff, 1);
    g.fillTriangle(20, 400, 0, 0, 40, 0);
  });
  bake(scene, 'drop', 26, 34, (g) => {
    g.fillStyle(0xffffff, 1);
    g.fillCircle(13, 21, 12);
    g.fillTriangle(2, 18, 24, 18, 13, 0);
  });

  // topping icons
  bake(scene, 'top0', 90, 90, (g) => drawBerry(g, 0.55, 45, 48));
  bake(scene, 'top1', 90, 90, (g) => {
    g.fillStyle(0xd9a514, 1);
    g.slice(45, 58, 38, Math.PI, 0, false);
    g.fillPath();
    g.fillStyle(0xffd94a, 1);
    g.slice(45, 56, 33, Math.PI, 0, false);
    g.fillPath();
    g.fillStyle(0xfff3b0, 1);
    g.slice(45, 56, 26, Math.PI, 0, false);
    g.fillPath();
    g.lineStyle(3, 0xffd94a, 1);
    for (let i = 1; i < 5; i++) {
      const a = Math.PI + (i * Math.PI) / 5;
      g.lineBetween(45, 56, 45 + Math.cos(a) * 26, 56 + Math.sin(a) * 26);
    }
  });
  bake(scene, 'top2', 90, 90, (g) => {
    g.fillStyle(0x3fa98b, 1);
    g.fillEllipse(34, 46, 36, 60);
    g.fillEllipse(58, 44, 36, 60);
    g.fillStyle(0x7fe0c4, 1);
    g.fillEllipse(34, 46, 28, 52);
    g.fillEllipse(58, 44, 28, 52);
    g.lineStyle(3, 0x3fa98b, 1);
    g.lineBetween(34, 24, 34, 70);
    g.lineBetween(58, 22, 58, 68);
  });
  bake(scene, 'top3', 90, 90, (g) => {
    g.fillStyle(0x5e331f, 1);
    g.fillCircle(45, 54, 26);
    g.fillTriangle(22, 46, 68, 46, 45, 12);
    g.fillStyle(0x9a5a3c, 1);
    g.fillCircle(45, 54, 21);
    g.fillTriangle(27, 46, 63, 46, 45, 18);
    g.fillStyle(0xffffff, 0.5);
    g.fillEllipse(37, 46, 10, 6);
  });
}
