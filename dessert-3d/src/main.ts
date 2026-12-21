import '@fontsource/jua/korean-400.css';
import '@fontsource/jua/latin-400.css';
import './style.css';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { Battle, type BattleEvent } from './battle';
import { ATK_MAX, ATK_STEP, CELL, COLS, ENEMY_LIMIT, FAMS, type Fam, GRADES, GRID_X, GRID_Y, ODDS_MAX, ODDS_TABLE, PATH, ROWS, SKILL_MAX, SKILLS, SLOTS, WAVES, WAVE_TIME, slotPos } from './data';
import * as Meta from './meta';
import { botThink } from './bot';
import { FriendNet, cleanCode, makeCode } from './net';
import type { UpgradeKind } from './battle';
import { isMuted, setMuted, sfx, unlockAudio, vibrate } from './sfx';
import * as M from './models';

const q = new URLSearchParams(location.search);
const NO_BLOOM = q.get('bloom') === '0';
const SEED = Number(q.get('seed')) || (Date.now() & 0xffff);
const DEBUG_SUGAR = Number(q.get('sugar')) || 0;
let save = Meta.load();

// ----------------------------------------------------------------------------- world mapping
const S = 1.3 / CELL;
const CY = GRID_Y + (ROWS * CELL) / 2;
const toW = (px: number, py: number, y = 0) => new THREE.Vector3((px - 540) * S, y, (py - CY) * S);
const toPx = (v: THREE.Vector3) => ({ x: v.x / S + 540, y: v.z / S + CY });
const slotW = (i: number) => {
  const p = slotPos(i);
  return toW(p.x, p.y);
};

// ----------------------------------------------------------------------------- renderer
const app = document.getElementById('app')!;
const canvas = document.getElementById('c') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.92;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environment = envTex;
scene.environmentIntensity = 0.42;

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeat?: [number, number]) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(...repeat);
  }
  return t;
}

scene.background = canvasTex(16, 512, (g) => {
  const gr = g.createLinearGradient(0, 0, 0, 512);
  gr.addColorStop(0, '#ffc6d6');
  gr.addColorStop(0.55, '#ffe3ea');
  gr.addColorStop(1, '#fff3e6');
  g.fillStyle = gr;
  g.fillRect(0, 0, 16, 512);
});

const hemi = new THREE.HemisphereLight(0xfff0f6, 0xffc9a8, 0.45);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff1e2, 1.9);
sun.position.set(-4.5, 12, 7);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -8, right: 8, top: 9, bottom: -9, near: 1, far: 40 });
sun.shadow.radius = 5;
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.02;
scene.add(sun);
const rim = new THREE.DirectionalLight(0xffd0e6, 0.9);
rim.position.set(5, 6, -8);
scene.add(rim);

const camera = new THREE.PerspectiveCamera(30, 9 / 16, 0.5, 120);
const camTarget = new THREE.Vector3(0, 0, -0.35);
let camBase = new THREE.Vector3();
let shake = 0;
let recvPending = 0;
let recvShownAt = -99;
function flushRecv() {
  if (!recvPending) return;
  floatText(new THREE.Vector3(-3.6, 0.6, -2.9), `개미 ${recvPending}마리 침공!`, 'warn', true);
  sfx.warn();
  recvPending = 0;
  recvShownAt = t;
}

const rt = new THREE.WebGLRenderTarget(1, 1, { samples: 4, type: THREE.HalfFloatType });
const composer = new EffectComposer(renderer, rt);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.55, 0.4, 2.2);
composer.addPass(bloom);
composer.addPass(new OutputPass());

function resize() {
  const w = app.clientWidth, h = app.clientHeight;
  renderer.setSize(w, h, false);
  composer.setSize(w, h);
  camera.aspect = w / h;
  const halfW = 4.6;
  const hf = Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect);
  const d = halfW / Math.tan(hf) + 1.2;
  const tilt = THREE.MathUtils.degToRad(49);
  camBase = camTarget.clone().add(new THREE.Vector3(0, Math.sin(tilt) * d, Math.cos(tilt) * d));
  camera.position.copy(camBase);
  camera.lookAt(camTarget);
  camera.setViewOffset(w, h, 0, h * 0.075, w, h);
  camera.updateProjectionMatrix();
}

// ----------------------------------------------------------------------------- set dressing
const wood = canvasTex(512, 512, (g) => {
  g.fillStyle = '#e9b47c';
  g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 8; i++) {
    g.fillStyle = i % 2 ? '#e2a86e' : '#efbd88';
    g.fillRect(0, i * 64, 512, 62);
    g.fillStyle = 'rgba(120,60,20,0.18)';
    g.fillRect(0, i * 64 + 62, 512, 2);
    for (let k = 0; k < 14; k++) {
      g.strokeStyle = `rgba(150,80,30,${0.05 + Math.random() * 0.07})`;
      g.lineWidth = 1 + Math.random() * 2;
      g.beginPath();
      const y = i * 64 + Math.random() * 60;
      g.moveTo(0, y);
      g.bezierCurveTo(170, y + Math.random() * 8 - 4, 340, y + Math.random() * 8 - 4, 512, y);
      g.stroke();
    }
  }
}, [3, 3]);
const table = new THREE.Mesh(new THREE.BoxGeometry(26, 0.6, 26), new THREE.MeshStandardMaterial({ map: wood, roughness: 0.62 }));
table.position.y = -0.34;
table.receiveShadow = true;
scene.add(table);

const gingham = canvasTex(256, 256, (g) => {
  g.fillStyle = '#fff6f8';
  g.fillRect(0, 0, 256, 256);
  g.fillStyle = 'rgba(255,128,160,0.38)';
  g.fillRect(0, 0, 128, 256);
  g.fillRect(0, 0, 256, 128);
  g.fillStyle = 'rgba(255,110,150,0.25)';
  g.fillRect(0, 0, 128, 128);
}, [5, 4]);
const boardW = COLS * 1.3 + 0.3, boardD = ROWS * 1.3 + 0.3;
const lace = new THREE.Mesh(new RoundedBoxGeometry(boardW + 0.34, 0.1, boardD + 0.34, 4, 0.12), new THREE.MeshPhysicalMaterial({ color: 0xfff4ea, roughness: 0.5, clearcoat: 0.4 }));
lace.position.y = 0.03;
lace.receiveShadow = true;
scene.add(lace);
const cloth = new THREE.Mesh(new RoundedBoxGeometry(boardW, 0.1, boardD, 4, 0.08), new THREE.MeshStandardMaterial({ map: gingham, roughness: 0.92 }));
cloth.position.y = 0.06;
cloth.receiveShadow = true;
scene.add(cloth);

// cookie path
{
  const x0 = (PATH.x0 - 540) * S, x1 = (PATH.x1 - 540) * S, z0 = (PATH.y0 - CY) * S, z1 = (PATH.y1 - CY) * S;
  const per = 2 * (x1 - x0) + 2 * (z1 - z0);
  const n = Math.round(per / 0.8);
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i < n; i++) {
    let t = (i / n) * per;
    const wv = x1 - x0, hv = z1 - z0;
    if (t < wv) pts.push(new THREE.Vector3(x0 + t, 0, z0));
    else if ((t -= wv) < hv) pts.push(new THREE.Vector3(x1, 0, z0 + t));
    else if ((t -= hv) < wv) pts.push(new THREE.Vector3(x1 - t, 0, z1));
    else pts.push(new THREE.Vector3(x0, 0, z1 - (t - wv)));
  }
  const path = new THREE.Mesh(M.cookieTilesGeo(pts), M.toyMat);
  path.receiveShadow = true;
  path.castShadow = true;
  scene.add(path);
  const nest = new THREE.Mesh(M.nestGeo(), M.toyMat);
  nest.position.set(x0 - 0.55, 0, z0 - 0.5);
  nest.rotation.y = -0.5;
  nest.castShadow = nest.receiveShadow = true;
  scene.add(nest);
}

// decor behind the board
function decor(geo: THREE.BufferGeometry, x: number, z: number, s: number, ry = 0) {
  const m = new THREE.Mesh(geo, M.toyMat);
  m.position.set(x, 0, z);
  m.scale.setScalar(s);
  m.rotation.y = ry;
  m.castShadow = m.receiveShadow = true;
  scene.add(m);
  return m;
}
decor(M.cupcakeGeo(0xffb3c9), -3.4, -6.3, 1.5, 0.3);
decor(M.cupcakeGeo(0xc8f1e2), 3.6, -6.6, 1.3, -0.4);
decor(M.macaronGeo(0xffa6c2), 0.2, -6.9, 1.25, 0.2);
decor(M.macaronGeo(0xffe28a), -1.6, -5.6, 0.8, 0.5);
decor(M.macaronGeo(0xb8e8ff), 1.8, -5.7, 0.75, -0.3);
decor(M.macaronGeo(0xd8c2ff), 5.2, -4.8, 0.9, 0.4);
decor(M.macaronGeo(0xa8ecd4), -5.3, -4.6, 0.9, -0.2);

// plates + grade rings
const plateMats: THREE.MeshPhysicalMaterial[] = [];
const rings: THREE.Mesh[] = [];
const glowTex = canvasTex(128, 128, (g) => {
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.35, 'rgba(255,255,255,0.45)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
});
const glows: THREE.Mesh[] = [];
const hiRings: THREE.Mesh[] = [];
for (let i = 0; i < SLOTS; i++) {
  const p = slotW(i);
  const mat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.1 });
  plateMats.push(mat);
  const plate = new THREE.Mesh(M.plateGeo, mat);
  plate.position.set(p.x, 0.1, p.z);
  plate.scale.set(0.86, 1, 0.86);
  plate.receiveShadow = true;
  plate.castShadow = true;
  scene.add(plate);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.045, 8, 48), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }));
  ring.rotation.x = Math.PI / 2;
  ring.position.set(p.x, 0.2, p.z);
  ring.visible = false;
  scene.add(ring);
  rings.push(ring);
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 1.9), new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  glow.rotation.x = -Math.PI / 2;
  glow.position.set(p.x, 0.21, p.z);
  glow.visible = false;
  scene.add(glow);
  glows.push(glow);
  const hi = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.05, 8, 48), new THREE.MeshBasicMaterial({ color: 0x7dffb0, toneMapped: false, transparent: true }));
  hi.rotation.x = Math.PI / 2;
  hi.position.set(p.x, 0.22, p.z);
  hi.visible = false;
  scene.add(hi);
  hiRings.push(hi);
}

// ----------------------------------------------------------------------------- units
interface UnitView {
  g: THREE.Group;
  body: THREE.Mesh;
  wings: THREE.Mesh[];
  crown: THREE.Mesh | null;
  fam: Fam;
  grade: number;
  phase: number;
  pop: number; // 0..1 spawn animation progress
  drop: number; // height offset for summon drop
  kick: number;
  yaw: number;
  lifted: boolean;
}
const units: (UnitView | null)[] = new Array(SLOTS).fill(null);
const GRADE_SCALE = [1, 1.08, 1.17, 1.28, 1.4];
const unitScale = (grade: number) => 1.08 * GRADE_SCALE[grade];

// grade badges: N stars in the grade colour, always readable above the head
function starTex(grade: number) {
  const n = grade;
  return canvasTex(64 * n + 16, 80, (g) => {
    const css = GRADES[grade].css;
    for (let i = 0; i < n; i++) {
      const cx = 40 + i * 64, cy = 40, R = 28, r = 12;
      g.beginPath();
      for (let k = 0; k < 10; k++) {
        const a = -Math.PI / 2 + (k * Math.PI) / 5;
        const rr = k % 2 ? r : R;
        g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
      }
      g.closePath();
      g.lineJoin = 'round';
      g.lineWidth = 10;
      g.strokeStyle = '#4a2433';
      g.stroke();
      g.fillStyle = grade === 4 ? `hsl(${(i * 70 + 300) % 360} 95% 70%)` : css;
      g.fill();
      g.fillStyle = 'rgba(255,255,255,0.55)';
      g.beginPath();
      g.ellipse(cx - 6, cy - 9, 7, 4, -0.5, 0, Math.PI * 2);
      g.fill();
    }
  });
}
const starMats = [null, 1, 2, 3, 4].map((gr) => (gr ? new THREE.SpriteMaterial({ map: starTex(gr as number), depthTest: false, transparent: true }) : null));
const pillarTex = canvasTex(8, 128, (g) => {
  const gr = g.createLinearGradient(0, 0, 0, 128);
  gr.addColorStop(0, 'rgba(255,255,255,0)');
  gr.addColorStop(1, 'rgba(255,255,255,0.9)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 8, 128);
});
const pillarGeo = new THREE.CylinderGeometry(0.4, 0.48, 2.4, 28, 1, true);
const bodyMats = GRADES.map((gd, i) => {
  if (i === 0) return M.toyMat;
  const m = M.toyMat.clone();
  m.emissive = new THREE.Color(gd.color);
  m.emissiveIntensity = [0, 0.06, 0.1, 0.15, 0.2][i];
  if (i === 4) {
    m.iridescence = 1;
    m.iridescenceIOR = 1.8;
  }
  return m;
});
const hatGeos = new Map<string, THREE.BufferGeometry>();
const hatGeo = (id: string) => hatGeos.get(id) ?? (hatGeos.set(id, M.hatGeo(id)), hatGeos.get(id)!);

/** Gold skins get a metallic coat so they read as premium at a glance. */
const goldBodyMats = new Map<number, THREE.Material>();
function goldBody(grade: number) {
  let m = goldBodyMats.get(grade);
  if (!m) {
    const c = (bodyMats[grade] as THREE.MeshPhysicalMaterial).clone();
    c.metalness = 0.5;
    c.roughness = 0.28;
    c.clearcoat = 1;
    c.sheen = 0;
    goldBodyMats.set(grade, (m = c));
  }
  return m;
}
function makeFairy(fam: Fam, grade: number, look = { skin: save.skin[fam], hat: save.hat[fam] }, badge = true) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(M.famGeo(fam, look.skin), look.skin?.startsWith('gold') ? goldBody(grade) : bodyMats[grade]);
  body.castShadow = true;
  g.add(body);
  const wings: THREE.Mesh[] = [];
  const wy = fam === 2 ? 0.72 : fam === 3 ? 0.55 : 0.6;
  for (const s of [-1, 1]) {
    const w = new THREE.Mesh(M.wingGeo, M.wingMat);
    w.position.set(0.1 * s, wy, -0.28);
    w.scale.set(s * 1.35, 1.35, 1);
    w.rotation.set(0.15, s * -0.5, 0.25 * s);
    g.add(w);
    wings.push(w);
  }
  const top = M.HEAD_TOP[fam];
  if (look.hat) {
    const h = new THREE.Mesh(hatGeo(look.hat), M.toyMat);
    h.position.set(0, top - 0.02, 0.04);
    h.scale.setScalar(1.35);
    h.castShadow = true;
    g.add(h);
  }
  let crown: THREE.Mesh | null = null;
  if (grade >= 3) {
    crown = new THREE.Mesh(M.crownGeo, grade === 4 ? new THREE.MeshPhysicalMaterial({ color: 0xff7ad9, metalness: 0.9, roughness: 0.2, clearcoat: 1, iridescence: 1 }) : M.goldMat);
    crown.position.set(look.hat ? 0.26 : -0.1, top + (look.hat ? 0.05 : 0.09), 0.02);
    crown.scale.setScalar(look.hat ? 0.95 : 1.35);
    crown.rotation.z = look.hat ? -0.5 : 0.22;
    crown.castShadow = true;
    g.add(crown);
  }
  if (badge && grade >= 1) {
    const sp = new THREE.Sprite(starMats[grade]!);
    const w = 0.24 * grade + 0.06;
    sp.scale.set(w, 0.3, 1);
    sp.position.set(0, top + (look.hat ? 0.62 : 0.42), 0);
    sp.renderOrder = 10;
    g.add(sp);
  }
  if (badge && grade >= 3) {
    const pm = new THREE.MeshBasicMaterial({
      map: pillarTex, color: new THREE.Color(GRADES[grade].color).multiplyScalar(grade === 4 ? 1.6 : 1.3), transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, opacity: 0.55,
    });
    const pillar = new THREE.Mesh(pillarGeo, pm);
    pillar.position.y = 1.2;
    g.add(pillar);
  }
  return { g, body, wings, crown };
}

function setPlate(slot: number, grade: number | -1) {
  const mat = plateMats[slot];
  if (grade <= 0) {
    mat.color.set(0xffffff);
    rings[slot].visible = false;
    glows[slot].visible = false;
    return;
  }
  const gc = new THREE.Color(GRADES[grade].color);
  mat.color.set(0xffffff).lerp(gc, 0.7);
  (rings[slot].material as THREE.MeshBasicMaterial).color.copy(gc).multiplyScalar(2.8);
  rings[slot].scale.setScalar(1 + grade * 0.03);
  rings[slot].visible = true;
  glows[slot].visible = true;
  (glows[slot].material as THREE.MeshBasicMaterial).color.copy(gc).multiplyScalar([0, 0.45, 0.75, 1.1, 1.3][grade]);
}

function spawnUnit(slot: number, fam: Fam, grade: number, mode: 'summon' | 'merge') {
  removeUnit(slot);
  const f = makeFairy(fam, grade);
  const p = slotW(slot);
  f.g.position.set(p.x, 0.12, p.z);
  f.g.rotation.x = -0.22;
  scene.add(f.g);
  const v: UnitView = { ...f, fam, grade, phase: Math.random() * 6, pop: 0, drop: mode === 'summon' ? 3.2 : 0, kick: 0, yaw: 0, lifted: false };
  units[slot] = v;
  setPlate(slot, grade);
  return v;
}

function removeUnit(slot: number) {
  const v = units[slot];
  if (!v) return;
  scene.remove(v.g);
  units[slot] = null;
  setPlate(slot, -1);
}

// ----------------------------------------------------------------------------- enemies
interface EnemyView {
  g: THREE.Group;
  body: THREE.Mesh;
  legs: THREE.Mesh;
  mat: THREE.MeshPhysicalMaterial;
  bar: THREE.Group;
  fill: THREE.Mesh;
  flash: number;
  last: THREE.Vector3;
  base: number;
  dying: number;
  phase: number;
}
const enemies = new Map<number, EnemyView>();
const barBgGeo = new THREE.PlaneGeometry(0.8, 0.13);
const barFillGeo = new THREE.PlaneGeometry(0.74, 0.08).translate(0.37, 0, 0);
const barBgMat = new THREE.MeshBasicMaterial({ color: 0x3a1d2c, transparent: true, opacity: 0.85, depthWrite: false });
const barFillMat = new THREE.MeshBasicMaterial({ color: 0xff5c7a, toneMapped: false });
const barBossMat = new THREE.MeshBasicMaterial({ color: 0xffc23a, toneMapped: false });

function makeEnemy(id: number, boss: boolean, x: number, y: number) {
  const g = new THREE.Group();
  const mat = M.toyMat.clone();
  mat.emissive = new THREE.Color(0xffffff);
  mat.emissiveIntensity = 0;
  const body = new THREE.Mesh(M.antBodyGeo, mat);
  const legs = new THREE.Mesh(M.antLegGeo, mat);
  body.castShadow = legs.castShadow = true;
  const inner = new THREE.Group();
  inner.add(body, legs);
  g.add(inner);
  if (boss) {
    const crown = new THREE.Mesh(M.crownGeo, M.goldMat);
    crown.position.set(0, 0.78, 0.26);
    crown.scale.setScalar(1.25);
    crown.castShadow = true;
    body.add(crown);
  }
  const base = boss ? 1.6 : 0.85;
  g.scale.setScalar(base);
  const bar = new THREE.Group();
  const bg = new THREE.Mesh(barBgGeo, barBgMat);
  const fill = new THREE.Mesh(barFillGeo, boss ? barBossMat : barFillMat);
  fill.position.set(-0.37, 0, 0.002);
  bar.add(bg, fill);
  bar.position.y = boss ? 2.05 : 1.2;
  bar.scale.setScalar(boss ? 1.6 : 1);
  bar.visible = false;
  scene.add(bar);
  const p = toW(x, y, 0.13);
  g.position.copy(p);
  scene.add(g);
  const v: EnemyView = { g, body, legs, mat, bar, fill, flash: 0, last: p.clone(), base, dying: 0, phase: Math.random() * 6 };
  enemies.set(id, v);
  return v;
}

function disposeEnemy(id: number) {
  const v = enemies.get(id);
  if (!v) return;
  scene.remove(v.g, v.bar);
  v.mat.dispose();
  enemies.delete(id);
}

// ----------------------------------------------------------------------------- shots
const shotGeo = new THREE.SphereGeometry(1, 16, 12);
const shotMats = FAMS.map((f) => new THREE.MeshBasicMaterial({ color: new THREE.Color(f.color).multiplyScalar(3.4), toneMapped: false }));
const shotSize = [0.13, 0.08, 0.12, 0.17];
const shots = new Map<number, THREE.Mesh>();
// paid FX themes reshape and recolour projectiles and particles
const heartGeo = (() => {
  const sh = new THREE.Shape();
  sh.moveTo(0, -0.9);
  sh.bezierCurveTo(-1.3, 0, -0.8, 1.1, 0, 0.45);
  sh.bezierCurveTo(0.8, 1.1, 1.3, 0, 0, -0.9);
  return new THREE.ShapeGeometry(sh, 12);
})();
const starGeo = (() => {
  const sh = new THREE.Shape();
  for (let k = 0; k < 10; k++) {
    const a = Math.PI / 2 + (k * Math.PI) / 5, r = k % 2 ? 0.45 : 1.05;
    k ? sh.lineTo(Math.cos(a) * r, Math.sin(a) * r) : sh.moveTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  return new THREE.ShapeGeometry(sh);
})();
let tNow = 0;
function fxColor(fam: number, k = 0): number {
  if (save.fx === 'heart') return k % 2 ? 0xffb3c9 : 0xff5c8a;
  if (save.fx === 'star') return k % 2 ? 0xffffff : 0xffd34a;
  if (save.fx === 'rainbow') return new THREE.Color().setHSL((tNow * 0.35 + k * 0.17 + fam * 0.09) % 1, 0.9, 0.62).getHex();
  return k % 2 ? 0xffffff : FAMS[fam].color;
}
function makeShotMesh(fam: number) {
  if (!save.fx) return new THREE.Mesh(shotGeo, shotMats[fam]);
  const geo = save.fx === 'heart' ? heartGeo : save.fx === 'star' ? starGeo : shotGeo;
  const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(fxColor(fam)).multiplyScalar(3), toneMapped: false, side: THREE.DoubleSide });
  const m = new THREE.Mesh(geo, mat);
  m.userData.own = true;
  return m;
}
const meteorGeo = new THREE.IcosahedronGeometry(0.42, 2);
const meteorMat = new THREE.MeshPhysicalMaterial({ color: 0x6b3a2a, roughness: 0.35, clearcoat: 1, emissive: 0xff7a1a, emissiveIntensity: 0.35 });

// ----------------------------------------------------------------------------- particles
const PMAX = 900;
const pMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6), new THREE.MeshBasicMaterial({ toneMapped: false }), PMAX);
pMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
pMesh.frustumCulled = false;
scene.add(pMesh);
interface P { p: THREE.Vector3; v: THREE.Vector3; life: number; max: number; size: number; grav: number; c: THREE.Color }
const parts: P[] = [];
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _c = new THREE.Color();
for (let i = 0; i < PMAX; i++) pMesh.setColorAt(i, _c.set(0xffffff));

function burst(at: THREE.Vector3, n: number, colors: number[], speed = 3, size = 0.07, grav = 9, life = 0.55, up = 2.5) {
  for (let i = 0; i < n; i++) {
    if (parts.length >= PMAX) parts.shift();
    const a = Math.random() * Math.PI * 2;
    const sp = speed * (0.4 + Math.random() * 0.6);
    parts.push({
      p: at.clone(),
      v: new THREE.Vector3(Math.cos(a) * sp, up * (0.5 + Math.random()), Math.sin(a) * sp),
      life: life * (0.6 + Math.random() * 0.6), max: life, size: size * (0.6 + Math.random() * 0.8), grav,
      c: new THREE.Color(colors[i % colors.length]).multiplyScalar(2.6),
    });
  }
}
function trail(at: THREE.Vector3, color: number, size: number) {
  if (parts.length >= PMAX) return;
  parts.push({ p: at.clone(), v: new THREE.Vector3(0, 0.3, 0), life: 0.22, max: 0.22, size, grav: 0, c: new THREE.Color(color).multiplyScalar(3) });
}
function updateParts(dt: number) {
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i];
    p.life -= dt;
    if (p.life <= 0) {
      parts.splice(i, 1);
      continue;
    }
    p.v.y -= p.grav * dt;
    p.p.addScaledVector(p.v, dt);
    if (p.p.y < 0.15 && p.grav > 0) {
      p.p.y = 0.15;
      p.v.y *= -0.35;
      p.v.x *= 0.7;
      p.v.z *= 0.7;
    }
  }
  for (let i = 0; i < PMAX; i++) {
    const p = parts[i];
    if (!p) {
      _m.makeScale(0, 0, 0);
      pMesh.setMatrixAt(i, _m);
      continue;
    }
    const k = Math.min(1, (p.life / p.max) * 1.6);
    _s.setScalar(p.size * k);
    _m.compose(p.p, _q, _s);
    pMesh.setMatrixAt(i, _m);
    pMesh.setColorAt(i, p.c);
  }
  pMesh.instanceMatrix.needsUpdate = true;
  if (pMesh.instanceColor) pMesh.instanceColor.needsUpdate = true;
}

// shockwave rings
const waves: { m: THREE.Mesh; t: number; max: number; size: number }[] = [];
const ringGeo = new THREE.RingGeometry(0.82, 1, 48);
function shock(at: THREE.Vector3, color: number, size = 1.6, max = 0.45) {
  const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(3), transparent: true, toneMapped: false, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
  m.rotation.x = -Math.PI / 2;
  m.position.copy(at).setY(0.25);
  scene.add(m);
  waves.push({ m, t: 0, max, size });
}
function updateWaves(dt: number) {
  for (let i = waves.length - 1; i >= 0; i--) {
    const w = waves[i];
    w.t += dt;
    const k = w.t / w.max;
    if (k >= 1) {
      scene.remove(w.m);
      (w.m.material as THREE.Material).dispose();
      waves.splice(i, 1);
      continue;
    }
    const e = 1 - Math.pow(1 - k, 3);
    w.m.scale.setScalar(0.2 + e * w.size);
    (w.m.material as THREE.MeshBasicMaterial).opacity = 1 - k;
  }
}

// ----------------------------------------------------------------------------- DOM helpers
const $ = (id: string) => document.getElementById(id)!;
const fx = $('fx');
const _v = new THREE.Vector3();
function screenOf(p: THREE.Vector3) {
  _v.copy(p).project(camera);
  return { x: ((_v.x + 1) / 2) * 100, y: ((1 - _v.y) / 2) * 100 };
}
let floaters = 0;
function floatText(at: THREE.Vector3, text: string, cls: string, force = false) {
  if (!force && floaters > 26) return;
  const s = screenOf(at);
  const el = document.createElement('span');
  el.className = `float ${cls}`;
  el.textContent = text;
  el.style.left = `${s.x + (Math.random() * 4 - 2)}%`;
  el.style.top = `${s.y}%`;
  fx.appendChild(el);
  floaters++;
  el.addEventListener('animationend', () => {
    el.remove();
    floaters--;
  });
}
let bannerT = 0;
function banner(text: string, cls = '') {
  const b = $('banner');
  b.className = '';
  void b.offsetWidth;
  b.textContent = text;
  b.className = `show ${cls}`;
  bannerT = performance.now();
}
const fmt = (n: number) => Math.floor(n).toLocaleString('ko-KR');

// ----------------------------------------------------------------------------- game state
let b: Battle;
let running = false;
let acc = 0;
let comboN = 0, comboT = 0;
let shownArmed: number = -2;
let speed = localStorage.getItem('dessert3d.speed') === '2' ? 2 : 1;
const skillFloatT = [0, 0, 0, 0];
const meteorMeshes = new Map<number, { m: THREE.Mesh; t: number; from: THREE.Vector3; to: THREE.Vector3 }>();

type Mode = 'solo' | 'vs' | 'pvp';
let mode: Mode = 'solo';
const net = new FriendNet();
let oppSentSeen = 0;
let oppLeftT = -1;
const versusLike = () => mode === 'vs' || mode === 'pvp';
const oppName = () => (mode === 'pvp' ? net.opp?.nick || '친구' : AI_NAME);
let ai: Battle | null = null;
let aiThink = 0;
const AI_NAME = '쿠키냥';

function newGame(m: Mode = mode, seedIn?: number) {
  mode = m;
  for (let i = 0; i < SLOTS; i++) removeUnit(i);
  for (const id of [...enemies.keys()]) disposeEnemy(id);
  for (const [id, m] of shots) {
    scene.remove(m);
    shots.delete(id);
  }
  const seed = seedIn ?? SEED + Math.floor(Math.random() * 1000);
  b = new Battle({ seed, atkMul: 1, bonusSugar: DEBUG_SUGAR, versus: versusLike() });
  ai = mode === 'vs' ? new Battle({ seed: seed + 7777, atkMul: 1, bonusSugar: 0, versus: true }) : null;
  aiThink = 0;
  app.classList.toggle('vs', versusLike());
  $('vsName').textContent = oppName();
  oppSentSeen = 0;
  oppLeftT = -1;
  recvPending = 0;
  recvShownAt = -99;
  $('friend').hidden = true;
  $('upPanel').hidden = true;
  for (const [, mm] of meteorMeshes) scene.remove(mm.m);
  meteorMeshes.clear();
  running = true;
  shownArmed = -2;
  acc = 0;
  $('over').hidden = true;
  $('start').classList.add('hide');
  banner(versusLike() ? `VS ${oppName()}` : 'WAVE 1', 'wave');
  sfx.wave();
  (window as unknown as { __b: Battle }).__b = b;
  (window as unknown as { __ai: Battle | null }).__ai = ai;
}
(window as unknown as { __slot: (i: number) => { x: number; y: number } }).__slot = (i: number) => {
  const sp = screenOf(slotW(i).setY(0.1));
  const r = canvas.getBoundingClientRect();
  return { x: r.left + (sp.x / 100) * r.width, y: r.top + (sp.y / 100) * r.height };
};

// ----------------------------------------------------------------------------- events
function handle(e: BattleEvent) {
  switch (e.t) {
    case 'summon': {
      spawnUnit(e.slot, e.fam, e.grade, 'summon');
      sfx.pop(1 + e.grade * 0.1);
      if (e.grade >= 2) {
        banner(`${GRADES[e.grade].name}!`, `g${e.grade}`);
        sfx.reveal(e.grade);
      }
      break;
    }
    case 'merge': {
      const fv = units[e.from];
      units[e.from] = null;
      setPlate(e.from, -1);
      const to = slotW(e.to);
      if (fv) {
        const from = fv.g.position.clone();
        tween(0.13, (k) => fv.g.position.lerpVectors(from, to, k * k).setY(0.12 + Math.sin(k * Math.PI) * 0.6), () => scene.remove(fv.g));
      }
      comboN = comboT > 0 ? comboN + 1 : 0;
      comboT = 2.2;
      later(0.13, () => {
        const v = spawnUnit(e.to, e.fam, e.grade, 'merge');
        v.pop = 0;
        const gc = GRADES[e.grade].color;
        const at = to.clone().setY(0.6);
        shock(to, gc, 1.4 + e.grade * 0.35);
        burst(at, 22 + e.grade * 12, [gc, 0xffffff, fxColor(e.fam), fxColor(e.fam, 1)], 3 + e.grade * 0.6, 0.075);
        sfx.merge(comboN);
        vibrate(e.grade >= 3 ? [20, 40, 60] : 18);
        shake = Math.max(shake, 0.06 + e.grade * 0.04);
        if (e.topping) floatText(at.clone().setY(1.5), `${FAMS[e.fam].name} 토핑!`, 'tag', true);
        if (e.grade >= 2) {
          banner(`${GRADES[e.grade].name}!`, `g${e.grade}`);
          sfx.reveal(e.grade);
        }
        if (e.grade >= 3) legendaryFx(to, e.grade);
      });
      break;
    }
    case 'shot': {
      const v = units[e.slot];
      const s = b.shots.find((x) => x.id === e.id);
      if (v && s) {
        v.kick = 1;
        const tp = toW(s.tx, s.ty);
        const up = slotW(e.slot);
        const yaw = Math.atan2(tp.x - up.x, tp.z - up.z);
        v.yaw = THREE.MathUtils.clamp(yaw, -0.9, 0.9);
      }
      break;
    }
    case 'hit': {
      const v = enemies.get(e.enemy);
      const at = toW(e.x, e.y, 0.45);
      if (v) {
        v.flash = 1;
        v.g.scale.setScalar(v.base * 1.12);
      }
      const fc = fxColor(e.fam);
      burst(at, e.crit ? 14 : 6, [fc, fxColor(e.fam, 1)], e.crit ? 3.4 : 2.2, 0.05, 8, 0.4, 2);
      if (e.splash > 0) shock(toW(e.x, e.y), fc, (e.splash * S) / 0.9, 0.35);
      if (e.crit) {
        floatText(at.clone().setY(1.1), `${fmt(e.dmg)}!`, `crit f${e.fam}`, true);
        sfx.crit();
        shake = Math.max(shake, 0.05);
      } else {
        floatText(at.clone().setY(0.9), fmt(e.dmg), `f${e.fam}`);
        sfx.hit(e.fam);
      }
      break;
    }
    case 'kill': {
      const v = enemies.get(e.enemy);
      const at = toW(e.x, e.y, 0.4);
      if (v) v.dying = 0.001;
      burst(at, e.boss ? 70 : 16, [0xffffff, 0xffe28a, 0xc8a2ff, 0xff9ec0], e.boss ? 6 : 3, e.boss ? 0.12 : 0.07);
      floatText(at.clone().setY(0.9), `+${e.sugar}`, 'sugar');
      if (e.boss) {
        shock(toW(e.x, e.y), 0xffc23a, 4, 0.7);
        banner('보스 처치!', 'g3');
        sfx.bossDown();
        shake = 0.35;
        vibrate([40, 30, 80]);
      } else sfx.kill();
      break;
    }
    case 'skill': {
      const v = units[e.slot];
      if (v) v.kick = 1.4;
      const now = performance.now();
      if (now - skillFloatT[e.fam] > 900) {
        skillFloatT[e.fam] = now;
        floatText(slotW(e.slot).setY(1.5), SKILLS[e.fam].name + '!', `skill f${e.fam}`, true);
      }
      if (e.fam === 3) {
        const to = toW(e.x, e.y, 0.3);
        const from = to.clone().add(new THREE.Vector3(-1.2, 7, -1.5));
        const m = new THREE.Mesh(meteorGeo, meteorMat);
        m.position.copy(from);
        m.castShadow = true;
        scene.add(m);
        meteorMeshes.set(e.id, { m, t: 0, from, to });
        sfx.charge(4);
      } else if (e.fam === 0) sfx.crit();
      else if (e.fam === 1) sfx.coin(2);
      break;
    }
    case 'meteor': {
      const mm = meteorMeshes.get(e.id);
      if (mm) {
        scene.remove(mm.m);
        meteorMeshes.delete(e.id);
      }
      const at = toW(e.x, e.y);
      shock(at, 0xff9a3c, SKILLS[3].radius * S * 1.15, 0.5);
      shock(at, 0x9a5a3c, SKILLS[3].radius * S * 0.7, 0.35);
      burst(at.clone().setY(0.4), 46, [0x7a4330, 0xff9a3c, 0xffe28a, 0xffffff], 5, 0.1, 10, 0.8, 4);
      shake = Math.max(shake, 0.22);
      sfx.bossDown();
      vibrate(30);
      break;
    }
    case 'freeze': {
      const at = toW(e.x, e.y);
      shock(at, 0x9be8ff, SKILLS[2].radius * S, 0.45);
      burst(at.clone().setY(0.4), 18, [0xc8f4ff, 0xffffff, 0x7fd8ff], 2.6, 0.06, 3, 0.7, 1.5);
      break;
    }
    case 'move': {
      const va = units[e.to], vb = units[e.from];
      // battle already swapped; views still sit at their old slots
      units[e.to] = vb;
      units[e.from] = va;
      for (const [slot, v] of [[e.to, vb], [e.from, va]] as const) {
        setPlate(slot, v ? v.grade : -1);
        if (!v) continue;
        const st = v.g.position.clone();
        const home = slotW(slot).setY(0.12);
        tween(0.18, (k) => v.g.position.lerpVectors(st, home, 1 - Math.pow(1 - k, 3)));
      }
      sfx.pop(0.8);
      break;
    }
    case 'wave':
      if (e.n > 1 || e.boss) {
        banner(e.boss ? `WAVE ${e.n} · 보스 등장!` : `WAVE ${e.n}`, e.boss ? 'boss' : 'wave');
        e.boss ? sfx.boss() : sfx.wave();
      }
      break;
    case 'topping': {
      sfx.topping();
      const btn = document.querySelectorAll<HTMLElement>('.top-btn')[e.fam];
      btn?.classList.remove('bump');
      void btn?.offsetWidth;
      btn?.classList.add('bump');
      break;
    }
    case 'end':
      if (!running) break;
      if (mode === 'pvp') {
        // clearing all 30 waves wins outright; being overrun loses
        net.set({ st: 'over', cleared: e.won, wave: b.wave, kills: b.stats.kills });
        void net.push(true);
        endVersus(e.won);
        break;
      }
      if (mode === 'vs') {
        // clearing all waves in versus: the side with more kills takes it
        endVersus(e.won ? b.stats.kills >= (ai?.stats.kills ?? 0) : false);
        break;
      }
      running = false;
      settleRun(e.won);
      later(0.9, () => showOver(e.won));
      e.won ? sfx.win() : sfx.lose();
      break;
    case 'upgrade': {
      sfx.reveal(1);
      vibrate(15);
      const label = e.kind === 'odds' ? '소환 확률 UP!' : e.kind === 'atk' ? '공격력 UP!' : `${SKILLS[+e.kind.slice(5)].name} UP!`;
      floatText(new THREE.Vector3(0, 0.8, 0), label, 'tag', true);
      for (let i = 0; i < SLOTS; i++) {
        const v = units[i];
        if (v && (e.kind === 'atk' || e.kind === 'odds' || v.fam === +e.kind.slice(5))) {
          v.kick = 1.2;
          burst(slotW(i).setY(0.6), 5, [0xffe27a, 0xffffff], 1.6, 0.05, 6, 0.5, 2);
        }
      }
      renderUpPanel();
      break;
    }
    case 'received': {
      // calm feedback: pulse the counter, and announce batches at most every 4 s
      recvPending += e.n;
      const el = $('vsRecv');
      el.classList.remove('pulse');
      void el.offsetWidth;
      el.classList.add('pulse');
      if (t - recvShownAt > 4) flushRecv();
      break;
    }
  }
}

function legendaryFx(at: THREE.Vector3, grade: number) {
  const col = GRADES[grade].color;
  shake = 0.32;
  for (let i = 0; i < 3; i++) later(i * 0.12, () => shock(at, col, 3 + i * 1.4, 0.7));
  burst(at.clone().setY(0.8), 90, [col, 0xffffff, 0xff8fab, 0x7fe0c4, 0x58b4ff], 6, 0.09, 7, 1.1, 5);
  app.classList.remove('flash');
  void app.offsetWidth;
  app.classList.add('flash');
}

// ----------------------------------------------------------------------------- tiny tween / timers
const tweens: { t: number; d: number; f: (k: number) => void; done?: () => void }[] = [];
function tween(d: number, f: (k: number) => void, done?: () => void) {
  tweens.push({ t: 0, d, f, done });
}
function later(d: number, fn: () => void) {
  tween(d, () => {}, fn);
}
function updateTweens(dt: number) {
  for (let i = tweens.length - 1; i >= 0; i--) {
    const tw = tweens[i];
    tw.t += dt;
    const k = Math.min(1, tw.t / tw.d);
    tw.f(k);
    if (k >= 1) {
      tweens.splice(i, 1);
      tw.done?.();
    }
  }
}
const elastic = (k: number) => (k === 0 ? 0 : k === 1 ? 1 : Math.pow(2, -10 * k) * Math.sin((k * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1);

// ----------------------------------------------------------------------------- input (drag to merge)
const ray = new THREE.Raycaster();
const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.1);
const ndc = new THREE.Vector2();
let drag: { slot: number; moved: boolean; sx: number; sy: number } | null = null;
const hitPt = new THREE.Vector3();

function pick(ev: PointerEvent) {
  const r = canvas.getBoundingClientRect();
  ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  if (!ray.ray.intersectPlane(ground, hitPt)) return null;
  return hitPt.clone();
}
function slotAt(p: THREE.Vector3) {
  const px = toPx(p);
  const c = Math.floor((px.x - GRID_X) / CELL), r = Math.floor((px.y - GRID_Y) / CELL);
  if (c < 0 || r < 0 || c >= COLS || r >= ROWS) return -1;
  return r * COLS + c;
}
canvas.addEventListener('pointerdown', (ev) => {
  if (!running) return;
  const p = pick(ev);
  if (!p) return;
  const s = slotAt(p);
  if (s < 0 || !units[s]) return;
  drag = { slot: s, moved: false, sx: ev.clientX, sy: ev.clientY };
  units[s]!.lifted = true;
  canvas.setPointerCapture(ev.pointerId);
  sfx.tap();
  for (let i = 0; i < SLOTS; i++) hiRings[i].visible = i !== s && b.canMerge(s, i);
});
canvas.addEventListener('pointermove', (ev) => {
  if (!drag) return;
  if (Math.hypot(ev.clientX - drag.sx, ev.clientY - drag.sy) > 6) drag.moved = true;
  const p = pick(ev);
  const v = units[drag.slot];
  if (p && v) v.g.position.set(p.x, v.g.position.y, p.z + 0.25);
});
function endDrag(ev: PointerEvent) {
  if (!drag) return;
  const from = drag.slot;
  const v = units[from];
  hiRings.forEach((h) => (h.visible = false));
  const p = pick(ev);
  const to = p ? slotAt(p) : -1;
  drag = null;
  if (v) v.lifted = false;
  if (to >= 0 && to !== from && b.canMerge(from, to)) {
    b.merge(from, to);
    return;
  }
  if (to >= 0 && to !== from && b.move(from, to)) {
    for (const ev2 of b.drain()) handle(ev2);
    return;
  }
  if (v) {
    const home = slotW(from).setY(0.12);
    const st = v.g.position.clone();
    tween(0.16, (k) => v.g.position.lerpVectors(st, home, 1 - Math.pow(1 - k, 3)));
  }
}
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);

// ----------------------------------------------------------------------------- HUD
const topBtns: HTMLButtonElement[] = [];
function buildHud(portraits: string[], antIcon: string) {
  const tray = $('tray');
  FAMS.forEach((f, i) => {
    const bt = document.createElement('button');
    bt.className = 'top-btn';
    bt.style.setProperty('--fc', `#${f.color.toString(16).padStart(6, '0')}`);
    bt.innerHTML = `<img src="${portraits[i]}" alt=""><span class="name">${f.name}</span><b class="badge">0</b>`;
    bt.addEventListener('click', () => {
      if (!running) return;
      if (b.toppings[i] <= 0) {
        sfx.denied();
        return;
      }
      b.arm(i as Fam);
      sfx.arm();
    });
    tray.appendChild(bt);
    topBtns.push(bt);
  });
  $('gIco').innerHTML = `<img src="${antIcon}" alt="">`;
  $('summon').addEventListener('click', () => {
    if (!running) return;
    if (b.summon() < 0) {
      sfx.denied();
      const el = $('summon');
      el.classList.remove('no');
      void el.offsetWidth;
      el.classList.add('no');
      floatText(new THREE.Vector3(0, 0.5, 3.2), b.freeSlots === 0 ? '자리가 꽉 찼어요' : '설탕이 부족해요', 'warn', true);
    }
  });
  const mute = $('mute');
  const syncMute = () => mute.classList.toggle('off', isMuted());
  syncMute();
  mute.addEventListener('click', () => {
    setMuted(!isMuted());
    syncMute();
  });
  $('oddsBtn').addEventListener('click', () => {
    const odds = b ? b.odds : ODDS_TABLE[0];
    $('oddsBody').innerHTML = GRADES.map((g, i) => `<tr><td><i style="background:${g.css}"></i>${g.name}</td><td>${(odds[i] * 100).toFixed(1)}%</td></tr>`).join('');
    $('odds').hidden = false;
  });
  $('oddsClose').addEventListener('click', () => ($('odds').hidden = true));
  const sp = $('speed');
  const syncSpeed = () => {
    sp.querySelector('b')!.textContent = `×${speed}`;
    sp.classList.toggle('fast', speed === 2);
  };
  syncSpeed();
  sp.addEventListener('click', () => {
    speed = speed === 2 ? 1 : 2;
    localStorage.setItem('dessert3d.speed', String(speed));
    syncSpeed();
    sfx.tap();
  });
}

function updateHud() {
  $('sugar').textContent = fmt(b.sugar);
  $('cost').textContent = String(b.cost);
  $('summon').classList.toggle('poor', b.sugar < b.cost || b.freeSlots === 0);
  $('waveT').textContent = `WAVE ${b.wave}/${WAVES}`;
  ($('waveBar') as HTMLElement).style.width = `${Math.min(100, (b.waveT / WAVE_TIME) * 100)}%`;
  const pr = b.pressure;
  ($('gBar') as HTMLElement).style.width = `${Math.min(100, (pr / ENEMY_LIMIT) * 100)}%`;
  $('gauge').classList.toggle('danger', pr >= ENEMY_LIMIT * 0.7);
  $('gTxt').textContent = `${pr} / ${ENEMY_LIMIT}`;
  $('power').textContent = fmt(b.power);
  const op = mode === 'vs' && ai ? { wave: ai.wave, pr: ai.pressure } : mode === 'pvp' && net.opp ? net.opp : null;
  if (op) {
    $('vsWave').textContent = `W${op.wave}`;
    ($('vsBar') as HTMLElement).style.width = `${Math.min(100, (op.pr / ENEMY_LIMIT) * 100)}%`;
    $('vsSent').textContent = fmt(b.sent);
    $('vsRecv').textContent = fmt(b.received);
  }
  syncUpAfford();
  const boss = b.enemies.find((e) => e.alive && e.boss);
  $('boss').hidden = !boss;
  if (boss) ($('bBar') as HTMLElement).style.width = `${(boss.hp / boss.maxHp) * 100}%`;
  topBtns.forEach((bt, i) => {
    bt.classList.toggle('empty', b.toppings[i] <= 0);
    bt.classList.toggle('armed', b.armed === i);
    bt.querySelector('.badge')!.textContent = String(b.toppings[i]);
  });
  if (b.armed !== shownArmed) {
    shownArmed = b.armed;
    $('trayLabel').innerHTML = b.armed >= 0 ? `다음 합성 결과: <b>${FAMS[b.armed].name}</b> 확정!` : '토핑을 켜고 합성하면 결과 요정이 정해져요';
  }
}

function showOver(won: boolean) {
  const st = b.stats;
  const vs = versusLike();
  $('overTitle').textContent = vs ? (won ? '대결 승리!' : '대결 패배…') : won ? '진열장을 지켰어요!' : '진열장이 털렸어요…';
  $('overSub').textContent = vs ? `나 WAVE ${b.wave} · ${oppName()} WAVE ${mode === 'pvp' ? net.opp?.wave ?? '-' : ai?.wave ?? 0}` : won ? `${WAVES} 웨이브 전부 클리어` : `WAVE ${b.wave}/${WAVES}까지 버텼어요`;
  const rows: [string, string][] = vs
    ? [['보낸 개미', fmt(b.sent)], ['받은 개미', fmt(b.received)], ['처치', fmt(st.kills)], ['최고 등급', GRADES[st.bestGrade].name]]
    : [['최고 등급', GRADES[st.bestGrade].name], ['처치', fmt(st.kills)], ['합성', fmt(st.merges)], ['전투력', fmt(b.power)]];
  $('overStats').innerHTML = rows.map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('');
  $('overGems').textContent = `+${vs ? Meta.gemsForVersus(won) : Meta.gemsForRun(b.wave, won)}`;
  $('overHint').textContent = mode === 'pvp' && forfeitWin
    ? '상대가 대결을 떠나서 승리했어요'
    : vs
    ? won ? '많이 처치할수록 상대에게 개미가 더 몰려가요' : '빠르게 합성해서 처치 수를 늘려 보세요'
    : won ? '대결 모드에서 실력을 겨뤄 보세요' : '설탕으로 확률·공격력·스킬을 강화해 보세요';
  $('again').textContent = mode === 'pvp' ? (net.me.host ? '다시 대결' : '대기실로') : '다시 하기';
  $('over').hidden = false;
}

// ----------------------------------------------------------------------------- meta: results, versus, sugar upgrades, wardrobe, shop
let pics: string[] = [];
function settleRun(won: boolean) {
  save.gems += Meta.gemsForRun(b.wave, won);
  save.best = Math.max(save.best, won ? WAVES + 1 : b.wave);
  save.runs++;
  if (won) save.wins++;
  Meta.store(save);
  syncGems();
}
function endVersus(won: boolean) {
  if (!running) return;
  running = false;
  b.over = true;
  if (ai) ai.over = true;
  if (mode === 'pvp') {
    net.set({ st: 'over', wave: b.wave, kills: b.stats.kills, sent: b.sent });
    void net.push(true);
  }
  save.gems += Meta.gemsForVersus(won);
  won ? save.vsWins++ : save.vsLosses++;
  Meta.store(save);
  syncGems();
  banner(won ? '승리!' : '패배…', won ? 'g3' : 'boss');
  won ? sfx.win() : sfx.lose();
  later(1.1, () => showOver(won));
}
function sentPulse(n: number) {
  const el = $('vsSent');
  el.classList.remove('pulse');
  void el.offsetWidth;
  el.classList.add('pulse');
  floatText(new THREE.Vector3(3.2, 0.6, -2.9), `+${n} 보냄`, 'sent', true);
}
function syncGems() {
  $('gems').textContent = fmt(save.gems);
  document.querySelectorAll('.gemsNow').forEach((el) => (el.textContent = fmt(save.gems)));
  $('bestWave').textContent = save.best > WAVES ? '전체 클리어' : save.best ? `WAVE ${save.best}` : '첫 도전!';
  $('vsRecord').textContent = `${save.vsWins}승 ${save.vsLosses}패`;
}
const pct = (x: number) => `${(x * 100).toFixed(x > 0 && x < 0.1 ? 1 : 0)}%`;

// ---- in-run upgrades (sugar) ----
const UP_KINDS: UpgradeKind[] = ['odds', 'atk', 'skill0', 'skill1', 'skill2', 'skill3'];
function upInfo(k: UpgradeKind) {
  if (k === 'odds') {
    const lv = b.oddsLv, cur = ODDS_TABLE[lv], nx = ODDS_TABLE[Math.min(lv + 1, ODDS_MAX)];
    return { title: '소환 확률', lv, max: ODDS_MAX, img: '', icon: 'odds', line: lv < ODDS_MAX ? `레어+ ${pct(1 - cur[0])} → <em>${pct(1 - nx[0])}</em>` : `레어+ ${pct(1 - cur[0])}` };
  }
  if (k === 'atk') {
    const lv = b.atkLv;
    return { title: '전체 공격력', lv, max: ATK_MAX, img: '', icon: 'atk', line: lv < ATK_MAX ? `+${Math.round(lv * ATK_STEP * 100)}% → <em>+${Math.round((lv + 1) * ATK_STEP * 100)}%</em>` : `+${Math.round(lv * ATK_STEP * 100)}%` };
  }
  const f = +k.slice(5), lv = b.skillLv[f], n = Math.min(lv + 1, SKILL_MAX);
  const line =
    f === 0 ? `${pct(SKILLS[0].chance(lv))} ×${SKILLS[0].mul(lv)}${lv < SKILL_MAX ? ` → <em>${pct(SKILLS[0].chance(n))} ×${SKILLS[0].mul(n)}</em>` : ''}`
    : f === 1 ? `${pct(SKILLS[1].chance(lv))} ${SKILLS[1].extra(lv)}연발${lv < SKILL_MAX ? ` → <em>${pct(SKILLS[1].chance(n))}</em>` : ''}`
    : f === 2 ? `${pct(SKILLS[2].chance(lv))} ${SKILLS[2].freeze(lv).toFixed(1)}초${lv < SKILL_MAX ? ` → <em>${SKILLS[2].freeze(n).toFixed(1)}초</em>` : ''}`
    : `${SKILLS[3].every(lv)}타마다 ×${SKILLS[3].mul(lv)}${lv < SKILL_MAX ? ` → <em>×${SKILLS[3].mul(n)}</em>` : ''}`;
  return { title: SKILLS[f].name, lv, max: SKILL_MAX, img: pics[f], icon: '', line };
}
function renderUpPanel() {
  if ($('upPanel').hidden || !b) return;
  $('upGrid').innerHTML = UP_KINDS.map((k) => {
    const i = upInfo(k), c = b.upgradeCost(k);
    const maxed = !isFinite(c);
    return `<div class="up-cell" data-k="${k}">
      ${i.img ? `<img src="${i.img}" alt="">` : `<span class="up-ico ${i.icon}"></span>`}
      <div class="uc-t"><b>${i.title}</b><span>Lv ${i.lv}/${i.max}</span></div>
      <p class="uc-l">${i.line}</p>
      <button class="ubuy${maxed ? ' max' : ''}" data-up="${k}" ${maxed ? 'disabled' : ''}>${maxed ? 'MAX' : `<i class="cube"></i>${c}`}</button>
    </div>`;
  }).join('');
  syncUpAfford();
}
function syncUpAfford() {
  if (!b) return;
  document.querySelectorAll<HTMLElement>('#upGrid [data-up]').forEach((bt) => bt.classList.toggle('poor', b.sugar < b.upgradeCost(bt.dataset.up as UpgradeKind)));
  const any = UP_KINDS.some((k) => b.sugar >= b.upgradeCost(k));
  $('upIn').classList.toggle('ready', any);
}

// ---- wardrobe (paid cosmetics) ----
let dressFam = 0;
let dressTab: Meta.CosKind = 'hat';
let dressKey = '';
const look = (fam: number) => ({ skin: save.skin[fam], hat: save.hat[fam] });
function renderDress() {
  document.querySelectorAll<HTMLElement>('#dress .tabs button').forEach((t) => t.classList.toggle('on', t.dataset.tab === dressTab));
  document.querySelectorAll<HTMLElement>('#dressFams button').forEach((bt, i) => {
    bt.classList.toggle('on', i === dressFam);
    (bt.firstElementChild as HTMLImageElement).src = pics[i];
  });
  $('dressPrev').innerHTML = `<img src="${portrait(dressFam, look(dressFam))}" alt="${FAMS[dressFam].name} 요정 미리보기">`;
  $('dressName').textContent = `${FAMS[dressFam].name} 요정`;
  const items = Meta.COSMETICS.filter((c) => c.kind === dressTab && (c.kind !== 'skin' || c.fam === dressFam));
  const equipped = dressTab === 'hat' ? save.hat[dressFam] : dressTab === 'skin' ? save.skin[dressFam] : save.fx;
  const none = `<button class="cos${equipped ? '' : ' on'}" data-equip="">
      <span class="cos-img none">기본</span><b>${dressTab === 'fx' ? '기본 이펙트' : dressTab === 'hat' ? '없음' : '기본 스킨'}</b>
      <span class="cos-st">${equipped ? '장착' : '장착 중'}</span></button>`;
  if (dressKey !== (dressKey = `${dressFam}${dressTab}`)) $('dressGrid').scrollTop = 0;
  $('dressGrid').innerHTML = none + items.map((c) => {
    const owned = save.owned.includes(c.id);
    const on = equipped === c.id;
    const img = c.kind === 'fx'
      ? `<span class="cos-img fx ${c.id}"></span>`
      : `<img class="cos-img" src="${portrait(dressFam, c.kind === 'hat' ? { skin: save.skin[dressFam], hat: c.id } : { skin: c.id, hat: save.hat[dressFam] })}" alt="">`;
    return `<button class="cos${on ? ' on' : ''}${owned ? ' owned' : ''}" data-cos="${c.id}">
      ${c.tag ? `<span class="ptag">${c.tag}</span>` : ''}${img}<b>${c.name}</b>
      <span class="cos-st">${on ? '장착 중' : owned ? '장착' : `<i class="gem"></i>${fmt(c.price)}`}</span></button>`;
  }).join('');
  syncGems();
}
function equip(id: string) {
  const c = Meta.cosById(id);
  const kind = c?.kind ?? dressTab;
  if (kind === 'hat') save.hat[dressFam] = id || null;
  else if (kind === 'skin') save.skin[dressFam] = id || null;
  else save.fx = id || null;
  Meta.store(save);
  sfx.pop(1.2);
  refreshPortraits();
  renderDress();
}

// ---- shop + confirm ----
function openShop() {
  $('packs').innerHTML = Meta.PACKS.map((p, i) => {
    const first = i === 0 && save.firstBuy;
    return `<button class="pack" data-pack="${i}">
      ${p.tag && (i !== 0 || save.firstBuy) ? `<span class="ptag">${p.tag}</span>` : ''}
      <span class="gem-stack">${'<i class="gem"></i>'.repeat(Math.min(5, i + 1))}</span>
      <b>${fmt(first ? p.gems * 2 : p.gems)}</b>
      <span class="pname">${p.name}</span>
      <span class="price">₩${fmt(p.krw)}</span>
    </button>`;
  }).join('');
  syncGems();
  $('shop').hidden = false;
}
let onConfirm: (() => void) | null = null;
function confirmBox(title: string, body: string, yes: string, fn: () => void) {
  $('cfTitle').textContent = title;
  $('cfBody').innerHTML = body;
  $('cfYes').textContent = yes;
  onConfirm = fn;
  $('confirm').hidden = false;
}

function wireMeta() {
  syncGems();
  $('dressBtn').addEventListener('click', () => (sfx.tap(), renderDress(), ($('dress').hidden = false)));
  $('shopBtn').addEventListener('click', () => (sfx.tap(), openShop()));
  $('gemTop').addEventListener('click', () => (sfx.tap(), openShop()));
  document.querySelectorAll<HTMLElement>('[data-close]').forEach((x) => x.addEventListener('click', () => ((x.closest('.overlay, .up-panel') as HTMLElement).hidden = true)));
  document.querySelectorAll<HTMLElement>('#dress .tabs button').forEach((t) => t.addEventListener('click', () => ((dressTab = t.dataset.tab as Meta.CosKind), sfx.tap(), renderDress())));
  $('dressFams').innerHTML = FAMS.map((f, i) => `<button style="--fc:#${f.color.toString(16).padStart(6, '0')}" data-fam="${i}"><img src="${pics[i]}" alt="${f.name}"></button>`).join('');
  $('dressFams').addEventListener('click', (ev) => {
    const bt = (ev.target as HTMLElement).closest<HTMLElement>('[data-fam]');
    if (!bt) return;
    dressFam = +bt.dataset.fam!;
    sfx.tap();
    renderDress();
  });
  $('dressGrid').addEventListener('click', (ev) => {
    const bt = (ev.target as HTMLElement).closest<HTMLElement>('[data-cos], [data-equip]');
    if (!bt) return;
    if (bt.dataset.equip !== undefined) return equip('');
    const c = Meta.cosById(bt.dataset.cos!)!;
    if (save.owned.includes(c.id)) return equip(c.id);
    if (save.gems < c.price) {
      sfx.denied();
      confirmBox('보석이 부족해요', `${c.name}에는 보석 <b>${fmt(c.price)}</b>개가 필요해요.`, '상점 가기', () => openShop());
      return;
    }
    confirmBox(`${c.name}`, `보석 <b>${fmt(c.price)}</b>개로 구매할까요?<br><small>능력치에는 영향이 없는 꾸미기 아이템이에요.</small>`, '구매', () => {
      save.gems -= c.price;
      save.owned.push(c.id);
      Meta.store(save);
      sfx.win();
      equip(c.id);
    });
  });
  $('packs').addEventListener('click', (ev) => {
    const btn = (ev.target as HTMLElement).closest<HTMLElement>('[data-pack]');
    if (!btn) return;
    const i = +btn.dataset.pack!;
    const p = Meta.PACKS[i];
    const g = i === 0 && save.firstBuy ? p.gems * 2 : p.gems;
    confirmBox(`${p.name} 구매`, `보석 <b>${fmt(g)}</b>개 · ₩${fmt(p.krw)}<br><small>테스트 결제라 실제로 돈이 나가지 않아요.</small>`, '구매', () => {
      save.gems += g;
      if (i === 0) save.firstBuy = false;
      save.spentKrw += p.krw;
      Meta.store(save);
      sfx.win();
      openShop();
      if (!$('dress').hidden) renderDress();
    });
  });
  $('cfNo').addEventListener('click', () => ($('confirm').hidden = true));
  $('cfYes').addEventListener('click', () => {
    $('confirm').hidden = true;
    const fn = onConfirm;
    onConfirm = null;
    fn?.();
  });
  $('toLobby').addEventListener('click', () => {
    $('over').hidden = true;
    if (mode === 'pvp') net.set({ st: 'lobby' });
    app.classList.remove('vs');
    $('start').classList.remove('hide');
  });
  // in-run sugar upgrades
  $('upIn').addEventListener('click', () => {
    if (!running) return;
    sfx.tap();
    $('upPanel').hidden = !$('upPanel').hidden;
    renderUpPanel();
  });
  $('upGrid').addEventListener('click', (ev) => {
    const bt = (ev.target as HTMLElement).closest<HTMLElement>('[data-up]');
    if (!bt || !running) return;
    if (!b.upgrade(bt.dataset.up as UpgradeKind)) sfx.denied();
  });
}

// ----------------------------------------------------------------------------- portraits (render the toys to images for the DOM UI)
const pr = (() => {
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  r.setSize(256, 256);
  r.toneMapping = THREE.ACESFilmicToneMapping;
  r.toneMappingExposure = 0.92;
  const sc = new THREE.Scene();
  sc.environment = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture;
  sc.environmentIntensity = 0.45;
  sc.add(new THREE.HemisphereLight(0xfff0f6, 0xffc9a8, 0.5));
  const d = new THREE.DirectionalLight(0xffffff, 2.0);
  d.position.set(-2, 4, 5);
  sc.add(d);
  const cam = new THREE.PerspectiveCamera(26, 1, 0.1, 20);
  return { r, sc, cam, cache: new Map<string, string>() };
})();
/** Render a fairy (fam 0-3, with a cosmetic look) or the ant (fam -1) to a data URL. Cached. */
function portrait(fam: number, lk?: { skin: string | null; hat: string | null }) {
  const key = `${fam}|${lk?.skin ?? ''}|${lk?.hat ?? ''}`;
  const hit = pr.cache.get(key);
  if (hit) return hit;
  let obj: THREE.Object3D, y = 0.5, dist = 3.1;
  if (fam < 0) {
    const ant = new THREE.Group();
    ant.add(new THREE.Mesh(M.antBodyGeo, M.toyMat), new THREE.Mesh(M.antLegGeo, M.toyMat));
    ant.rotation.y = 0.5;
    obj = ant;
    y = 0.45;
    dist = 2.6;
  } else {
    const m = makeFairy(fam as Fam, 0, lk ?? { skin: null, hat: null }, false);
    m.g.rotation.y = 0.12;
    obj = m.g;
    if (lk?.hat) {
      y = 0.62;
      dist = 3.5;
    }
  }
  pr.sc.add(obj);
  pr.cam.position.set(0.6, y + 0.35, dist);
  pr.cam.lookAt(0, y, 0);
  pr.r.render(pr.sc, pr.cam);
  const url = pr.r.domElement.toDataURL('image/png');
  pr.sc.remove(obj);
  pr.cache.set(key, url);
  return url;
}
function refreshPortraits() {
  pics = [0, 1, 2, 3].map((f) => portrait(f, look(f)));
  $('heroRow').innerHTML = pics.map((src, i) => `<img src="${src}" style="--d:${i * 0.18}s" alt="">`).join('');
  document.querySelectorAll<HTMLImageElement>('.top-btn img').forEach((im, i) => (im.src = pics[i]));
}


// ----------------------------------------------------------------------------- friend battle (room capability)
const NICK_KEY = 'dessert3d.nick';
let nick = (() => {
  try {
    return localStorage.getItem(NICK_KEY) || '';
  } catch {
    return '';
  }
})();
let forfeitWin = false;

function pvpTick(dt: number) {
  if (b.outgoing > 0) {
    sentPulse(b.outgoing);
    b.outgoing = 0;
  }
  net.set({ wave: b.wave, pr: b.pressure, kills: b.stats.kills, sent: b.sent });
  const o = net.opp;
  if (o && o.gid === net.me.gid) {
    oppLeftT = -1;
    if (o.sent > oppSentSeen) {
      b.receive(o.sent - oppSentSeen);
      oppSentSeen = o.sent;
    }
    if (o.st === 'over') endVersus(!o.cleared);
    else if (o.st === 'lobby') {
      forfeitWin = true;
      endVersus(true);
    }
    return;
  }
  // the opponent left or never started this game: they forfeit after a grace period
  oppLeftT = oppLeftT < 0 ? 0 : oppLeftT + dt;
  if (oppLeftT > 8) {
    forfeitWin = true;
    endVersus(true);
  }
}

function hostStart() {
  if (!net.me.host || !net.opp) return;
  const gid = Math.random().toString(36).slice(2, 10);
  const seed = Math.floor(Math.random() * 1e6);
  net.set({ gid, seed, st: 'play', sent: 0, cleared: false, wave: 1, pr: 0, kills: 0 });
  void net.push(true);
  forfeitWin = false;
  unlockAudio();
  newGame('pvp', seed);
}

let fKey = '';
function renderFriend() {
  const st = net.status === 'ready' ? (net.inRoom ? 'room' : 'pick') : net.status;
  const body = $('fBody');
  if (st !== fKey) {
    fKey = st;
    if (st === 'connecting') {
      body.innerHTML = `<div class="f-msg"><span class="f-spin"></span><p>실시간 연결을 준비하고 있어요…</p></div>`;
    } else if (st === 'unavailable') {
      body.innerHTML = net.kind === 'supabase'
        ? `<div class="f-msg"><b>대결 서버에 연결하지 못했어요</b><p>인터넷 연결을 확인하고 페이지를 새로고침해 주세요.</p></div>`
        : `<div class="f-msg"><b>이 화면에서는 친구 대결을 쓸 수 없어요</b>
        <p>로그인 없이 바로 함께하려면 <em>dewey-k.github.io/dessert</em> 에서 열어 주세요.</p></div>`;
    } else if (st === 'pick') {
      body.innerHTML = `
        <label class="f-field"><span>내 이름</span><input id="fNick" maxlength="10" autocomplete="off" placeholder="예) 딸기왕" /></label>
        <div class="f-cards">
          <div class="f-card"><b>방 만들기</b><p>코드를 상대에게 알려 주세요</p><button class="cta" id="fCreate">방 만들기</button></div>
          <div class="f-card"><b>코드로 입장</b><input id="fCode" maxlength="4" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="ABCD" aria-label="방 코드 4자리" /><button class="cta ghost" id="fJoin">입장</button></div>
        </div>
        <p class="f-err" id="fErr" role="alert"></p>`;
      ($('fNick') as HTMLInputElement).value = nick;
    } else {
      body.innerHTML = `
        <div class="f-code"><span>방 코드</span><b id="fCodeShow"></b><button class="f-copy" id="fCopy">복사</button></div>
        <div class="f-vs">
          <div class="f-slot me"><img alt="" src="${pics[0]}"><b id="fMe"></b><span id="fMeRole"></span></div>
          <i class="f-vs-mark">VS</i>
          <div class="f-slot opp" id="fOppSlot"><img alt="" src="${portrait(-1)}"><b id="fOpp"></b><span id="fOppRole"></span></div>
        </div>
        <p class="f-tip">개미 4마리를 잡을 때마다 상대에게 1마리가 넘어가요.<br>먼저 털리면 패배, 30웨이브를 먼저 막으면 승리!</p>
        <button class="cta" id="fStart"></button>
        <button class="link f-leave" id="fLeave">방 나가기</button>`;
    }
  }
  if (st !== 'room') return;
  $('fCodeShow').textContent = net.me.code;
  $('fMe').textContent = net.me.nick;
  $('fMeRole').textContent = net.me.host ? '방장 · 나' : '나';
  const o = net.opp;
  $('fOppSlot').classList.toggle('wait', !o);
  $('fOpp').textContent = o ? o.nick : '기다리는 중…';
  $('fOppRole').textContent = o ? (o.st === 'play' ? '게임 중' : o.host ? '방장' : '입장 완료') : '코드를 알려 주세요';
  const sb = $('fStart') as HTMLButtonElement;
  sb.disabled = !net.me.host || !o;
  sb.textContent = !net.me.host ? '방장이 시작하면 바로 시작돼요' : o ? '대결 시작!' : '상대를 기다리는 중';
}

function openFriend() {
  fKey = '';
  renderFriend();
  $('friend').hidden = false;
}

async function enterRoom(code: string, host: boolean) {
  const n = (($('fNick') as HTMLInputElement | null)?.value ?? nick).trim().slice(0, 10) || (host ? '방장' : '친구');
  nick = n;
  try {
    localStorage.setItem(NICK_KEY, n);
  } catch {
    /* private mode */
  }
  unlockAudio();
  try {
    await net.enter(code, host, n);
    sfx.reveal(1);
  } catch {
    const e = document.getElementById('fErr');
    if (e) e.textContent = '방에 들어가지 못했어요. 잠시 후 다시 시도해 주세요.';
  }
  fKey = '';
  renderFriend();
}

function wireFriend() {
  let hadOpp = false;
  net.onChange = () => {
    if (!$('friend').hidden) renderFriend();
    const o = net.opp;
    if (o && !hadOpp) sfx.pop(1.3);
    hadOpp = !!o;
    // the guest follows the host's start (and rematches)
    if (!net.me.host && o?.host && o.st === 'play' && o.gid && o.gid !== net.me.gid) {
      net.set({ gid: o.gid, seed: o.seed, st: 'play', sent: 0, cleared: false, wave: 1, pr: 0, kills: 0 });
      void net.push(true);
      forfeitWin = false;
      newGame('pvp', o.seed);
    }
  };
  $('friendBtn').addEventListener('click', () => {
    sfx.tap();
    openFriend();
  });
  $('fBody').addEventListener('click', (ev) => {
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
    else if (id === 'fLeave') {
      void net.exit().then(() => {
        fKey = '';
        renderFriend();
      });
    } else if (id === 'fCopy') {
      navigator.clipboard?.writeText(net.me.code).then(
        () => ($('fCopy').textContent = '복사됨!'),
        () => ($('fCopy').textContent = '직접 알려 주세요'),
      );
    }
  });
  $('fBody').addEventListener('input', (ev) => {
    const el = ev.target as HTMLInputElement;
    if (el.id === 'fCode') el.value = cleanCode(el.value);
  });
  $('fBody').addEventListener('keydown', (ev) => {
    if ((ev as KeyboardEvent).key === 'Enter' && (ev.target as HTMLElement).id === 'fCode') $('fJoin').click();
  });
}

// ----------------------------------------------------------------------------- loop
const STEP = 1 / 60;
const clock = new THREE.Clock();
let t = 0;
function frame() {
  const dt = Math.min(0.05, clock.getDelta());
  t += dt;
  tNow = t;
  if (running) {
    acc += dt * speed;
    while (acc >= STEP) {
      b.step(STEP);
      acc -= STEP;
    }
    if (ai && running) {
      // the AI opponent plays in lockstep; kills on each side become ants on the other
      const steps = Math.round(dt * speed / STEP);
      for (let k = 0; k < steps && !ai.over; k++) ai.step(STEP);
      aiThink -= dt * speed;
      if (aiThink <= 0) {
        aiThink = 0.7;
        botThink(ai);
      }
      ai.drain();
      if (b.outgoing > 0) {
        ai.receive(b.outgoing);
        sentPulse(b.outgoing);
        b.outgoing = 0;
      }
      if (ai.outgoing > 0) {
        b.receive(ai.outgoing);
        ai.outgoing = 0;
      }
      if (ai.over && running) endVersus(!ai.won || b.stats.kills >= ai.stats.kills);
    }
    if (mode === 'pvp' && running) pvpTick(dt);
    for (const e of b.drain()) handle(e);
  }
  comboT = Math.max(0, comboT - dt);
  if (recvPending && running && t - recvShownAt > 4) flushRecv();
  updateTweens(dt);
  net.tick(dt);

  // units
  for (let i = 0; i < SLOTS; i++) {
    const v = units[i];
    if (!v) continue;
    v.pop = Math.min(1, v.pop + dt * 1.6);
    if (v.drop > 0) {
      const prev = v.drop;
      v.drop = Math.max(0, v.drop - dt * 14);
      if (prev > 0 && v.drop === 0) {
        const at = slotW(i);
        shock(at, GRADES[v.grade].color === 0xffffff ? FAMS[v.fam].color : GRADES[v.grade].color, 1.3, 0.4);
        burst(at.clone().setY(0.3), 14, [FAMS[v.fam].color, 0xffffff], 2.5, 0.06, 9, 0.5, 2);
        v.pop = 0.35;
      }
    }
    const sc = unitScale(v.grade) * (v.drop > 0 ? 1 : elastic(Math.min(1, v.pop * 1.3)));
    const bob = Math.sin(t * 3.2 + v.phase);
    v.kick = Math.max(0, v.kick - dt * 6);
    const squash = 1 + bob * 0.03 - v.kick * 0.12;
    v.g.scale.set(sc * (2 - squash), sc * squash, sc * (2 - squash));
    if (!v.lifted && v.drop >= 0) v.g.position.y = 0.12 + v.drop + v.kick * 0.12;
    if (v.lifted) v.g.position.y += (0.75 - v.g.position.y) * Math.min(1, dt * 14);
    v.yaw *= Math.pow(0.2, dt);
    v.g.rotation.y += (v.yaw - v.g.rotation.y) * Math.min(1, dt * 10);
    const flap = Math.sin(t * 16 + v.phase) * 0.35;
    v.wings[0].rotation.y = 0.5 + flap;
    v.wings[1].rotation.y = -0.5 - flap;
    if (v.crown) v.crown.position.y += Math.sin(t * 4 + v.phase) * 0.0008;
    if (v.grade >= 3 && Math.random() < dt * 8) {
      const p = slotW(i);
      trail(new THREE.Vector3(p.x + (Math.random() - 0.5) * 0.8, 0.3 + Math.random() * 0.9, p.z + (Math.random() - 0.5) * 0.6), GRADES[v.grade].color, 0.045);
    }
  }
  for (let i = 0; i < SLOTS; i++) if (hiRings[i].visible) (hiRings[i].material as THREE.MeshBasicMaterial).opacity = 0.55 + Math.sin(t * 10) * 0.35;
  for (let i = 0; i < SLOTS; i++) if (glows[i].visible) glows[i].scale.setScalar(1 + Math.sin(t * 2.5 + i) * 0.06);

  // enemies
  if (b) {
    const seen = new Set<number>();
    for (const e of b.enemies) {
      if (!e.alive) continue;
      seen.add(e.id);
      let v = enemies.get(e.id);
      if (!v) v = makeEnemy(e.id, e.boss, e.x, e.y);
      const p = toW(e.x, e.y, 0.13);
      const dir = p.clone().sub(v.last);
      if (dir.lengthSq() > 1e-6) {
        const yaw = Math.atan2(dir.x, dir.z);
        let dy = yaw - v.g.rotation.y;
        dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        v.g.rotation.y += dy * Math.min(1, dt * 12);
      }
      v.last.copy(p);
      const frozen = e.stunT > 0;
      const hop = frozen ? 0 : Math.abs(Math.sin(t * (e.slowT > 0 ? 7 : 13) + v.phase));
      v.g.position.set(p.x, 0.13 + hop * 0.07, p.z);
      if (!frozen) v.legs.rotation.x = Math.sin(t * 26 + v.phase) * 0.3;
      v.flash = Math.max(0, v.flash - dt * 7);
      v.mat.emissiveIntensity = v.flash * 0.3;
      v.mat.color.setRGB(1, 1, 1);
      if (e.slowT > 0) v.mat.color.setRGB(0.75, 1, 0.92);
      if (e.sent) v.mat.color.setRGB(1.35, 0.62, 0.66);
      if (frozen) v.mat.color.setRGB(0.55, 0.85, 1.25);
      const sc = v.g.scale.x + (v.base - v.g.scale.x) * Math.min(1, dt * 12);
      v.g.scale.setScalar(sc);
      v.bar.visible = e.hp < e.maxHp;
      v.bar.position.set(p.x, v.bar.position.y, p.z);
      v.bar.quaternion.copy(camera.quaternion);
      v.fill.scale.x = Math.max(0.001, e.hp / e.maxHp);
    }
    for (const [id, v] of enemies) {
      if (seen.has(id)) continue;
      if (v.dying > 0 || v.dying === 0) {
        v.dying += dt;
        v.bar.visible = false;
        const k = v.dying / 0.16;
        v.g.scale.setScalar(v.base * (k < 0.4 ? 1 + k : Math.max(0, 1.4 * (1 - (k - 0.4) / 0.6))));
        v.mat.emissiveIntensity = 1;
        if (k >= 1) disposeEnemy(id);
      }
    }
    // shots
    const live = new Set<number>();
    for (const s of b.shots) {
      if (!s.alive) continue;
      live.add(s.id);
      let m = shots.get(s.id);
      if (!m) {
        m = makeShotMesh(s.fam);
        m.scale.setScalar(shotSize[s.fam] * (1 + s.grade * 0.15) * (s.skill && s.fam === 0 ? 2.6 : 1));
        scene.add(m);
        shots.set(s.id, m);
      }
      m.position.copy(toW(s.x, s.y, 0.62));
      if (m.userData.own) {
        m.quaternion.copy(camera.quaternion);
        if (save.fx === 'rainbow') (m.material as THREE.MeshBasicMaterial).color.setHex(fxColor(s.fam)).multiplyScalar(3);
      }
      trail(m.position, fxColor(s.fam, s.id), shotSize[s.fam] * 0.7);
    }
    for (const [id, m] of shots)
      if (!live.has(id)) {
        scene.remove(m);
        if (m.userData.own) (m.material as THREE.Material).dispose();
        shots.delete(id);
      }
    updateHud();
  }
  for (const [, mm] of meteorMeshes) {
    mm.t = Math.min(1, mm.t + (dt * speed) / 0.55);
    mm.m.position.lerpVectors(mm.from, mm.to, mm.t * mm.t);
    mm.m.rotation.x += dt * 8;
    trail(mm.m.position, 0xff9a3c, 0.16);
  }
  updateParts(dt);
  updateWaves(dt);

  shake = Math.max(0, shake - dt * 1.2);
  camera.position.copy(camBase);
  if (shake > 0) camera.position.add(new THREE.Vector3((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake));
  if (performance.now() - bannerT > 1400) $('banner').className = '';
  NO_BLOOM ? renderer.render(scene, camera) : composer.render();
  requestAnimationFrame(frame);
}

// ----------------------------------------------------------------------------- boot
async function boot() {
  try {
    await document.fonts.load('40px Jua', '말랑디저트수비대소환');
  } catch {
    /* fonts optional */
  }
  resize();
  addEventListener('resize', resize);
  refreshPortraits();
  buildHud(pics.slice(0, 4), portrait(-1));
  wireMeta();
  // show a few toys on the board behind the title screen
  [[6, 0], [8, 2], [12, 1], [13, 3]].forEach(([s, f]) => spawnUnit(s, f as Fam, 0, 'merge'));
  $('startBtn').addEventListener('click', () => {
    unlockAudio();
    newGame('solo');
  });
  $('vsBtn').addEventListener('click', () => {
    unlockAudio();
    newGame('vs');
  });
  $('again').addEventListener('click', () => {
    if (mode !== 'pvp') return newGame();
    $('over').hidden = true;
    if (net.me.host && net.opp) return hostStart();
    openFriend();
  });
  wireFriend();
  requestAnimationFrame(frame);
}
boot();
