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
import { CELL, COLS, ENEMY_LIMIT, FAMS, type Fam, GRADES, GRID_X, GRID_Y, ODDS_TABLE, PATH, ROWS, SKILLS, SLOTS, WAVES, WAVE_TIME, slotPos } from './data';
import * as Meta from './meta';
import { isMuted, setMuted, sfx, unlockAudio, vibrate } from './sfx';
import * as M from './models';

const q = new URLSearchParams(location.search);
const NO_BLOOM = q.get('bloom') === '0';
const SEED = Number(q.get('seed')) || (Date.now() & 0xffff);
const DEBUG_SUGAR = Number(q.get('sugar')) || 0;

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
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.03, 8, 48), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }));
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
const unitScale = (grade: number) => 1.12 * (1 + grade * 0.05);

function makeFairy(fam: Fam, grade: number) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(M.famGeos[fam], M.toyMat);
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
  let crown: THREE.Mesh | null = null;
  if (grade >= 3) {
    crown = new THREE.Mesh(M.crownGeo, grade === 4 ? new THREE.MeshPhysicalMaterial({ color: 0xff7ad9, metalness: 0.9, roughness: 0.2, clearcoat: 1, iridescence: 1 }) : M.goldMat);
    const top = fam === 3 ? 0.86 : fam === 2 ? 1.06 : 0.97;
    crown.position.set(-0.1, top, 0.02);
    crown.scale.setScalar(1.35);
    crown.rotation.z = 0.22;
    crown.castShadow = true;
    g.add(crown);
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
  mat.color.set(0xffffff).lerp(gc, 0.55);
  (rings[slot].material as THREE.MeshBasicMaterial).color.copy(gc).multiplyScalar(2.6);
  rings[slot].visible = true;
  glows[slot].visible = grade >= 2;
  (glows[slot].material as THREE.MeshBasicMaterial).color.copy(gc).multiplyScalar(grade >= 3 ? 1.1 : 0.7);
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
let save = Meta.load();
let speed = localStorage.getItem('dessert3d.speed') === '2' ? 2 : 1;
const skillFloatT = [0, 0, 0, 0];
const meteorMeshes = new Map<number, { m: THREE.Mesh; t: number; from: THREE.Vector3; to: THREE.Vector3 }>();

function newGame() {
  for (let i = 0; i < SLOTS; i++) removeUnit(i);
  for (const id of [...enemies.keys()]) disposeEnemy(id);
  for (const [id, m] of shots) {
    scene.remove(m);
    shots.delete(id);
  }
  b = new Battle({
    seed: SEED + Math.floor(Math.random() * 1000), atkMul: Meta.atkMul(save.atkLv), bonusSugar: DEBUG_SUGAR,
    odds: ODDS_TABLE[save.oddsLv], skillLv: save.skillLv,
  });
  for (const [, mm] of meteorMeshes) scene.remove(mm.m);
  meteorMeshes.clear();
  running = true;
  shownArmed = -2;
  acc = 0;
  $('over').hidden = true;
  $('start').classList.add('hide');
  banner('WAVE 1', 'wave');
  sfx.wave();
  (window as unknown as { __b: Battle }).__b = b;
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
        burst(at, 22 + e.grade * 12, [gc, 0xffffff, FAMS[e.fam].color], 3 + e.grade * 0.6, 0.075);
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
      const fc = FAMS[e.fam].color;
      burst(at, e.crit ? 14 : 6, [fc, 0xffffff], e.crit ? 3.4 : 2.2, 0.05, 8, 0.4, 2);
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
      running = false;
      settleRun(e.won);
      later(0.9, () => showOver(e.won));
      e.won ? sfx.win() : sfx.lose();
      break;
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
    const odds = b ? b.odds : ODDS_TABLE[save.oddsLv];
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
  $('overTitle').textContent = won ? '진열장을 지켰어요!' : '진열장이 털렸어요…';
  $('overSub').textContent = won ? `15 웨이브 클리어` : `WAVE ${b.wave}까지 버텼어요`;
  $('overStats').innerHTML = [
    ['최고 등급', GRADES[st.bestGrade].name],
    ['처치', fmt(st.kills)],
    ['합성', fmt(st.merges)],
    ['전투력', fmt(b.power)],
  ].map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('');
  $('overGems').textContent = `+${Meta.gemsForRun(b.wave, won)}`;
  const canUp = cheapestUpgrade();
  $('overHint').textContent = won ? '보석으로 요정을 더 강하게 만들어 보세요' : canUp ? `보석 ${fmt(canUp)}개면 강화할 수 있어요` : '강화하면 더 멀리 갈 수 있어요';
  $('over').hidden = false;
}

// ----------------------------------------------------------------------------- meta: lobby, upgrades, shop
let pics: string[] = [];
function settleRun(won: boolean) {
  save.gems += Meta.gemsForRun(b.wave, won);
  save.best = Math.max(save.best, won ? WAVES + 1 : b.wave);
  save.runs++;
  if (won) save.wins++;
  Meta.store(save);
  syncGems();
}
function syncGems() {
  $('gems').textContent = fmt(save.gems);
  document.querySelectorAll('.gemsNow').forEach((el) => (el.textContent = fmt(save.gems)));
  $('bestWave').textContent = save.best > WAVES ? '전체 클리어' : save.best ? `WAVE ${save.best}` : '첫 도전!';
}
function cheapestUpgrade() {
  const c: number[] = [];
  if (save.oddsLv < Meta.ODDS_MAX) c.push(Meta.ODDS_COST[save.oddsLv]);
  if (save.atkLv < Meta.ATK_MAX) c.push(Meta.atkCost(save.atkLv));
  save.skillLv.forEach((l) => l < Meta.SKILL_MAX && c.push(Meta.SKILL_COST[l]));
  const m = Math.min(...c);
  return m > save.gems ? m - save.gems : 0;
}
let upTab = 'odds';
const pct = (x: number) => `${(x * 100).toFixed(x < 0.01 && x > 0 ? 1 : x < 0.1 ? 1 : 0)}%`;
function buyBtn(cost: number, maxed: boolean, act: string) {
  if (maxed) return `<button class="buy max" disabled>MAX</button>`;
  return `<button class="buy ${save.gems < cost ? 'poor' : ''}" data-buy="${act}"><i class="gem"></i>${fmt(cost)}</button>`;
}
function pips(lv: number, max: number) {
  return `<span class="pips">${Array.from({ length: max }, (_, i) => `<i class="${i < lv ? 'on' : ''}"></i>`).join('')}</span>`;
}
function renderUp() {
  document.querySelectorAll<HTMLElement>('#up .tabs button').forEach((t) => t.classList.toggle('on', t.dataset.tab === upTab));
  const body = $('upBody');
  if (upTab === 'odds') {
    const lv = save.oddsLv, cur = ODDS_TABLE[lv], nxt = ODDS_TABLE[Math.min(lv + 1, Meta.ODDS_MAX)];
    body.innerHTML = `
      <div class="up-card wide">
        <div class="up-h"><b>소환 확률 강화</b><span>Lv ${lv} / ${Meta.ODDS_MAX}</span></div>
        ${pips(lv, Meta.ODDS_MAX)}
        <p class="desc">높은 등급 요정이 나올 확률이 올라가요.</p>
        <table class="odds-cmp"><thead><tr><th>등급</th><th>현재</th><th>${lv < Meta.ODDS_MAX ? '다음' : ''}</th></tr></thead><tbody>
        ${GRADES.map((g, i) => `<tr><td><i style="background:${g.css}"></i>${g.name}</td><td>${pct(cur[i])}</td><td class="${nxt[i] > cur[i] ? 'up' : nxt[i] < cur[i] ? 'down' : ''}">${lv < Meta.ODDS_MAX ? pct(nxt[i]) : ''}</td></tr>`).join('')}
        </tbody></table>
        ${buyBtn(Meta.ODDS_COST[lv] ?? 0, lv >= Meta.ODDS_MAX, 'odds')}
      </div>`;
  } else if (upTab === 'atk') {
    const lv = save.atkLv;
    body.innerHTML = `
      <div class="up-card wide">
        <div class="up-h"><b>전체 공격력 강화</b><span>Lv ${lv} / ${Meta.ATK_MAX}</span></div>
        <div class="atk-big">+${Math.round((Meta.atkMul(lv) - 1) * 100)}%${lv < Meta.ATK_MAX ? `<small>→ +${Math.round((Meta.atkMul(lv + 1) - 1) * 100)}%</small>` : ''}</div>
        <div class="bar"><i style="width:${(lv / Meta.ATK_MAX) * 100}%"></i></div>
        <p class="desc">모든 요정의 공격력이 올라가요. 모든 판에 계속 적용돼요.</p>
        <div class="hero-mini">${pics.slice(0, 4).map((p) => `<img src="${p}" alt="">`).join('')}</div>
        ${buyBtn(Meta.atkCost(lv), lv >= Meta.ATK_MAX, 'atk')}
      </div>`;
  } else {
    body.innerHTML = SKILLS.map((k, f) => {
      const lv = save.skillLv[f];
      const n = Math.min(lv + 1, Meta.SKILL_MAX);
      const stat =
        f === 0 ? `발동 ${pct(SKILLS[0].chance(lv))} · 피해 ×${SKILLS[0].mul(lv)}${lv < Meta.SKILL_MAX ? ` <em>→ ${pct(SKILLS[0].chance(n))} · ×${SKILLS[0].mul(n)}</em>` : ''}`
        : f === 1 ? `발동 ${pct(SKILLS[1].chance(lv))} · ${SKILLS[1].extra(lv)}연발${lv < Meta.SKILL_MAX ? ` <em>→ ${pct(SKILLS[1].chance(n))} · ${SKILLS[1].extra(n)}연발</em>` : ''}`
        : f === 2 ? `발동 ${pct(SKILLS[2].chance(lv))} · ${SKILLS[2].freeze(lv).toFixed(2)}초 빙결${lv < Meta.SKILL_MAX ? ` <em>→ ${pct(SKILLS[2].chance(n))} · ${SKILLS[2].freeze(n).toFixed(2)}초</em>` : ''}`
        : `${SKILLS[3].every(lv)}회 공격마다 · 피해 ×${SKILLS[3].mul(lv)}${lv < Meta.SKILL_MAX ? ` <em>→ ${SKILLS[3].every(n)}회 · ×${SKILLS[3].mul(n)}</em>` : ''}`;
      return `<div class="up-card skill" style="--fc:#${FAMS[f].color.toString(16).padStart(6, '0')}">
        <img src="${pics[f]}" alt="">
        <div class="sk-main"><div class="up-h"><b>${k.name}</b><span>Lv ${lv}</span></div>${pips(lv, Meta.SKILL_MAX)}<p class="desc">${k.short}</p><p class="stat">${stat}</p></div>
        ${buyBtn(Meta.SKILL_COST[lv] ?? 0, lv >= Meta.SKILL_MAX, `skill${f}`)}
      </div>`;
    }).join('');
  }
  syncGems();
}
function buy(act: string) {
  let cost = 0;
  if (act === 'odds') cost = Meta.ODDS_COST[save.oddsLv];
  else if (act === 'atk') cost = Meta.atkCost(save.atkLv);
  else cost = Meta.SKILL_COST[save.skillLv[+act.slice(5)]];
  if (save.gems < cost) {
    sfx.denied();
    openShop();
    return;
  }
  save.gems -= cost;
  if (act === 'odds') save.oddsLv++;
  else if (act === 'atk') save.atkLv++;
  else save.skillLv[+act.slice(5)]++;
  Meta.store(save);
  sfx.reveal(2);
  vibrate(20);
  renderUp();
  const card = $('upBody').querySelector('.up-card');
  card?.classList.add('flashy');
}
function openUp(tab?: string) {
  if (tab) upTab = tab;
  renderUp();
  $('up').hidden = false;
}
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
let pendingPack = -1;
function wireMeta() {
  syncGems();
  $('upBtn').addEventListener('click', () => (sfx.tap(), openUp()));
  $('shopBtn').addEventListener('click', () => (sfx.tap(), openShop()));
  $('gemTop').addEventListener('click', () => (sfx.tap(), openShop()));
  document.querySelectorAll<HTMLElement>('[data-close]').forEach((x) => x.addEventListener('click', () => ((x.closest('.overlay') as HTMLElement).hidden = true)));
  document.querySelectorAll<HTMLElement>('#up .tabs button').forEach((t) => t.addEventListener('click', () => ((upTab = t.dataset.tab!), sfx.tap(), renderUp())));
  $('upBody').addEventListener('click', (ev) => {
    const btn = (ev.target as HTMLElement).closest<HTMLElement>('[data-buy]');
    if (btn) buy(btn.dataset.buy!);
  });
  $('packs').addEventListener('click', (ev) => {
    const btn = (ev.target as HTMLElement).closest<HTMLElement>('[data-pack]');
    if (!btn) return;
    pendingPack = +btn.dataset.pack!;
    const p = Meta.PACKS[pendingPack];
    const g = pendingPack === 0 && save.firstBuy ? p.gems * 2 : p.gems;
    $('cfTitle').textContent = `${p.name} 구매`;
    $('cfBody').innerHTML = `보석 <b>${fmt(g)}</b>개 · ₩${fmt(p.krw)}<br><small>테스트 결제라 실제로 돈이 나가지 않아요.</small>`;
    $('confirm').hidden = false;
  });
  $('cfNo').addEventListener('click', () => ($('confirm').hidden = true));
  $('cfYes').addEventListener('click', () => {
    const p = Meta.PACKS[pendingPack];
    if (!p) return;
    save.gems += pendingPack === 0 && save.firstBuy ? p.gems * 2 : p.gems;
    if (pendingPack === 0) save.firstBuy = false;
    save.spentKrw += p.krw;
    Meta.store(save);
    $('confirm').hidden = true;
    sfx.win();
    openShop();
    if (!$('up').hidden) renderUp();
  });
  $('toLobby').addEventListener('click', () => {
    $('over').hidden = true;
    $('start').classList.remove('hide');
    openUp();
  });
}

// ----------------------------------------------------------------------------- portraits (render the toys to images for the DOM UI)
function portraits() {
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  r.setSize(256, 256);
  r.toneMapping = THREE.ACESFilmicToneMapping;
  const sc = new THREE.Scene();
  sc.environment = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture;
  sc.environmentIntensity = 0.45;
  sc.add(new THREE.HemisphereLight(0xfff0f6, 0xffc9a8, 0.5));
  const d = new THREE.DirectionalLight(0xffffff, 2.0);
  r.toneMappingExposure = 0.92;
  d.position.set(-2, 4, 5);
  sc.add(d);
  const cam = new THREE.PerspectiveCamera(26, 1, 0.1, 20);
  const out: string[] = [];
  const shoot = (obj: THREE.Object3D, y: number, dist: number) => {
    sc.add(obj);
    cam.position.set(0.6, y + 0.35, dist);
    cam.lookAt(0, y, 0);
    r.render(sc, cam);
    out.push(r.domElement.toDataURL('image/png'));
    sc.remove(obj);
  };
  for (let f = 0; f < 4; f++) {
    const m = makeFairy(f as Fam, 0);
    m.g.rotation.y = 0.12;
    shoot(m.g, 0.5, 3.1);
  }
  const ant = new THREE.Group();
  ant.add(new THREE.Mesh(M.antBodyGeo, M.toyMat), new THREE.Mesh(M.antLegGeo, M.toyMat));
  ant.rotation.y = 0.5;
  shoot(ant, 0.45, 2.6);
  r.dispose();
  return out;
}

// ----------------------------------------------------------------------------- loop
const STEP = 1 / 60;
const clock = new THREE.Clock();
let t = 0;
function frame() {
  const dt = Math.min(0.05, clock.getDelta());
  t += dt;
  if (running) {
    acc += dt * speed;
    while (acc >= STEP) {
      b.step(STEP);
      acc -= STEP;
    }
    for (const e of b.drain()) handle(e);
  }
  comboT = Math.max(0, comboT - dt);
  updateTweens(dt);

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
      v.mat.emissiveIntensity = v.flash * 0.9;
      v.mat.color.setRGB(1, 1, 1);
      if (e.slowT > 0) v.mat.color.setRGB(0.75, 1, 0.92);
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
        m = new THREE.Mesh(shotGeo, shotMats[s.fam]);
        m.scale.setScalar(shotSize[s.fam] * (1 + s.grade * 0.15) * (s.skill && s.fam === 0 ? 2.6 : 1));
        scene.add(m);
        shots.set(s.id, m);
      }
      m.position.copy(toW(s.x, s.y, 0.62));
      trail(m.position, FAMS[s.fam].color, shotSize[s.fam] * 0.7);
    }
    for (const [id, m] of shots)
      if (!live.has(id)) {
        scene.remove(m);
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
  pics = portraits();
  buildHud(pics.slice(0, 4), pics[4]);
  $('heroRow').innerHTML = pics.slice(0, 4).map((src, i) => `<img src="${src}" style="--d:${i * 0.18}s" alt="">`).join('');
  wireMeta();
  // show a few toys on the board behind the title screen
  [[6, 0], [8, 2], [12, 1], [13, 3]].forEach(([s, f]) => spawnUnit(s, f as Fam, 0, 'merge'));
  $('startBtn').addEventListener('click', () => {
    unlockAudio();
    newGame();
  });
  $('again').addEventListener('click', () => newGame());
  requestAnimationFrame(frame);
}
boot();
