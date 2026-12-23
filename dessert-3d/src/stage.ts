// The 3D stage: renderer, camera poses, lighting moods, board, decor and quality levels.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { CELL, COLS, GRADES, GRID_X, GRID_Y, PATH, ROWS, SLOTS, slotPos } from './data';
import { $, app } from './dom';
import * as M from './models';

export const params = new URLSearchParams(location.search);

// ---- world mapping: battle logic works in 1080-wide pixels, the scene in metres ----
export const S = 1.3 / CELL;
const CY = GRID_Y + (ROWS * CELL) / 2;
export const toW = (px: number, py: number, y = 0) => new THREE.Vector3((px - 540) * S, y, (py - CY) * S);
export const slotW = (i: number) => {
  const p = slotPos(i);
  return toW(p.x, p.y);
};
export function slotAt(p: THREE.Vector3) {
  const c = Math.floor((p.x / S + 540 - GRID_X) / CELL), r = Math.floor((p.z / S + CY - GRID_Y) / CELL);
  return c < 0 || r < 0 || c >= COLS || r >= ROWS ? -1 : r * COLS + c;
}

// ---- renderer ----
export const canvas = $('c') as HTMLCanvasElement;
export const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.92;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

export const scene = new THREE.Scene();
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.42;

export function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeat?: [number, number]) {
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

// ---- lights ----
const hemi = new THREE.HemisphereLight(0xfff0f6, 0xffc9a8, 0.45);
const sun = new THREE.DirectionalLight(0xfff1e2, 1.9);
sun.position.set(-4.5, 12, 7);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -8, right: 8, top: 9, bottom: -9, near: 1, far: 40 });
sun.shadow.radius = 5;
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.02;
const rim = new THREE.DirectionalLight(0xffd0e6, 0.9);
rim.position.set(5, 6, -8);
scene.add(hemi, sun, rim);

// ---- moods: the shop goes from morning to sunset to night as the waves climb ----
interface Mood { top: number; mid: number; low: number; sun: number; sunI: number; sky: number; ground: number; hemiI: number; rim: number; rimI: number; env: number; lamp: number; tint: number }
const MOODS: Record<string, Mood> = {
  day: { top: 0xffc6d6, mid: 0xffe3ea, low: 0xfff3e6, sun: 0xfff1e2, sunI: 1.9, sky: 0xfff0f6, ground: 0xffd8c4, hemiI: 0.62, rim: 0xffd0e6, rimI: 0.9, env: 0.42, lamp: 0.25, tint: 0xffffff },
  sunset: { top: 0xff9a8b, mid: 0xffc3a0, low: 0xffe6c4, sun: 0xffc48f, sunI: 2.0, sky: 0xffd9d0, ground: 0xff9f80, hemiI: 0.42, rim: 0xff8fc0, rimI: 1.5, env: 0.36, lamp: 0.7, tint: 0xffe3cf },
  night: { top: 0x4a3f86, mid: 0x8a6bb8, low: 0xe0a0c4, sun: 0xd9ccff, sunI: 1.45, sky: 0xc9bfff, ground: 0x8f6fb0, hemiI: 0.55, rim: 0xff9ae0, rimI: 1.9, env: 0.32, lamp: 1.5, tint: 0xcfc2f2 },
};
const bgCanvas = document.createElement('canvas');
bgCanvas.width = 8;
bgCanvas.height = 256;
const bgTex = new THREE.CanvasTexture(bgCanvas);
bgTex.colorSpace = THREE.SRGBColorSpace;
scene.background = bgTex;
scene.backgroundIntensity = 1.4; // keeps the pastel sky clean after tone mapping

const mix = (a: number, b: number, k: number) => new THREE.Color(a).lerp(new THREE.Color(b), k);
let moodFrom = MOODS.day, moodTo = MOODS.day, moodK = 1;
function applyMood(a: Mood, b: Mood, k: number) {
  const n = (x: number, y: number) => x + (y - x) * k;
  sun.color.copy(mix(a.sun, b.sun, k));
  sun.intensity = n(a.sunI, b.sunI);
  hemi.color.copy(mix(a.sky, b.sky, k));
  hemi.groundColor.copy(mix(a.ground, b.ground, k));
  hemi.intensity = n(a.hemiI, b.hemiI);
  rim.color.copy(mix(a.rim, b.rim, k));
  rim.intensity = n(a.rimI, b.rimI);
  scene.environmentIntensity = n(a.env, b.env);
  lampMat.color.setHex(0xffd890).multiplyScalar(0.8 + 1.7 * n(a.lamp, b.lamp));
  haloMat.opacity = Math.min(0.85, 0.1 + 0.4 * n(a.lamp, b.lamp));
  tableMat.color.copy(mix(a.tint, b.tint, k)).multiply(themeTable);
  const g = bgCanvas.getContext('2d')!;
  const gr = g.createLinearGradient(0, 0, 0, 256);
  gr.addColorStop(0, `#${mix(a.top, b.top, k).getHexString()}`);
  gr.addColorStop(0.55, `#${mix(a.mid, b.mid, k).getHexString()}`);
  gr.addColorStop(1, `#${mix(a.low, b.low, k).getHexString()}`);
  g.fillStyle = gr;
  g.fillRect(0, 0, 8, 256);
  bgTex.needsUpdate = true;
}
export function setMood(id: 'day' | 'sunset' | 'night', now = false) {
  if (moodTo === MOODS[id] && !now) return;
  moodFrom = moodTo;
  moodTo = MOODS[id];
  moodK = now ? 1 : 0;
  if (now) applyMood(moodTo, moodTo, 1);
}
export const moodForWave = (w: number) => (['day', 'sunset', 'night'] as const)[Math.floor(((w - 1) % 30) / 10)];

// ---- camera: a low hero shot for the lobby, a high board view in play ----
export const camera = new THREE.PerspectiveCamera(30, 9 / 16, 0.5, 120);
interface Pose { pos: THREE.Vector3; at: THREE.Vector3; shift: number }
const poses: { lobby: Pose; play: Pose } = {
  lobby: { pos: new THREE.Vector3(), at: new THREE.Vector3(0, 1.3, 0), shift: 0.105 },
  play: { pos: new THREE.Vector3(), at: new THREE.Vector3(0, 0, -0.35), shift: 0.075 },
};
let poseK = 0; // 0 lobby, 1 play
let poseGoal = 0;
export let shake = 0;
export let shakeOn = true;
export const setShakeOn = (v: boolean) => (shakeOn = v);
export const addShake = (v: number) => (shake = Math.max(shake, v));

const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { samples: 4, type: THREE.HalfFloatType }));
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.55, 0.4, 2.2);
composer.addPass(bloom);
composer.addPass(new OutputPass());

export function resize() {
  const w = app.clientWidth, h = app.clientHeight;
  renderer.setSize(w, h, false);
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.setSize(w, h);
  camera.aspect = w / h;
  const hf = Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect);
  const place = (p: Pose, halfW: number, deg: number, pad: number) => {
    const d = halfW / Math.tan(hf) + pad, a = THREE.MathUtils.degToRad(deg);
    p.pos.copy(p.at).add(new THREE.Vector3(0, Math.sin(a) * d, Math.cos(a) * d));
  };
  place(poses.play, 4.6, 49, 1.2);
  place(poses.lobby, 2.85, 14, 1.6);
}
const _at = new THREE.Vector3(), _pos = new THREE.Vector3();
function updateCamera(dt: number, t: number) {
  poseK += (poseGoal - poseK) * Math.min(1, dt * 4.2);
  if (Math.abs(poseGoal - poseK) < 0.002) poseK = poseGoal;
  const k = poseK * poseK * (3 - 2 * poseK);
  _at.lerpVectors(poses.lobby.at, poses.play.at, k);
  _pos.lerpVectors(poses.lobby.pos, poses.play.pos, k);
  _pos.x += Math.sin(t * 0.35) * 0.55 * (1 - k); // slow drift around the cake stand
  shake = Math.max(0, shake - dt * 1.2);
  if (shake > 0 && shakeOn) _pos.add(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(shake));
  camera.position.copy(_pos);
  camera.lookAt(_at);
  const h = app.clientHeight, w = app.clientWidth;
  camera.setViewOffset(w, h, 0, h * THREE.MathUtils.lerp(poses.lobby.shift, poses.play.shift, k), w, h);
}

// ---- quality ----
export type Quality = 'auto' | 'high' | 'low';
let level = 2; // 2 full, 1 lighter pixels, 0 no bloom + small shadows
let quality: Quality = 'auto';
function applyLevel(n: number) {
  level = n;
  renderer.setPixelRatio(Math.min(devicePixelRatio, [1.1, 1.5, 2][n]));
  const size = n ? 2048 : 1024;
  if (sun.shadow.mapSize.x !== size) {
    sun.shadow.mapSize.set(size, size);
    sun.shadow.map?.dispose();
    sun.shadow.map = null;
  }
  resize();
}
export function setQuality(q: Quality) {
  quality = q;
  applyLevel(q === 'low' ? 0 : 2);
}
export const useBloom = () => level > 0 && params.get('bloom') !== '0';
// auto: step down when two seconds in a row run below ~40 fps
let fpsT = 0, fpsN = 0;
function autoQuality(dt: number) {
  if (quality !== 'auto' || level === 0) return;
  fpsT += dt;
  fpsN++;
  if (fpsT < 2) return;
  if (fpsN / fpsT < 40) applyLevel(level - 1);
  fpsT = fpsN = 0;
}

// ---- table, cloth, path ----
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
const tableMat = new THREE.MeshStandardMaterial({ map: wood, roughness: 0.62 });
const themeTable = new THREE.Color(0xffffff);
const table = new THREE.Mesh(new THREE.BoxGeometry(30, 0.6, 26), tableMat);
table.position.set(0, -0.34, 1);
table.receiveShadow = true;
scene.add(table);

/** Board themes (cosmetic): cloth pattern, border and table tint. */
const cloth2D = (base: string, a: string, b: string, extra?: (g: CanvasRenderingContext2D) => void) =>
  canvasTex(256, 256, (g) => {
    g.fillStyle = base;
    g.fillRect(0, 0, 256, 256);
    g.fillStyle = a;
    g.fillRect(0, 0, 128, 256);
    g.fillRect(0, 0, 256, 128);
    g.fillStyle = b;
    g.fillRect(0, 0, 128, 128);
    extra?.(g);
  }, [5, 4]);
const star = (g: CanvasRenderingContext2D, x: number, y: number, r: number) => {
  g.beginPath();
  for (let k = 0; k < 10; k++) {
    const an = -Math.PI / 2 + (k * Math.PI) / 5, rr = k % 2 ? r * 0.45 : r;
    g.lineTo(x + Math.cos(an) * rr, y + Math.sin(an) * rr);
  }
  g.fill();
};
const THEMES: Record<string, { tex: () => THREE.Texture; lace: number; table: number }> = {
  '': { tex: () => cloth2D('#fff6f8', 'rgba(255,128,160,0.38)', 'rgba(255,110,150,0.25)'), lace: 0xfff4ea, table: 0xffffff },
  mintsoda: { tex: () => cloth2D('#f4fffb', 'rgba(95,214,176,0.42)', 'rgba(60,180,150,0.28)'), lace: 0xffffff, table: 0xdff5ff },
  chocolate: {
    tex: () => canvasTex(256, 256, (g) => {
      g.fillStyle = '#7a4a34';
      g.fillRect(0, 0, 256, 256);
      for (const [x, y] of [[0, 0], [128, 0], [0, 128], [128, 128]]) {
        g.fillStyle = '#5e3424';
        g.fillRect(x + 6, y + 6, 116, 116);
        g.fillStyle = '#9a6248';
        g.fillRect(x + 12, y + 12, 104, 104);
        g.fillStyle = '#87533c';
        g.fillRect(x + 20, y + 20, 96, 96);
      }
    }, [5, 4]),
    lace: 0xffe0b8, table: 0xffe0c8,
  },
  starnight: {
    tex: () => cloth2D('#6d5fb8', 'rgba(70,56,140,0.55)', 'rgba(50,38,110,0.4)', (g) => {
      g.fillStyle = '#ffe89a';
      star(g, 64, 64, 20);
      star(g, 192, 192, 20);
      g.fillStyle = 'rgba(255,255,255,0.85)';
      for (const [x, y] of [[190, 50], [30, 200], [110, 150], [230, 110]]) g.fillRect(x, y, 6, 6);
    }),
    lace: 0xffe89a, table: 0xd6c8ff,
  },
};
const boardW = COLS * 1.3 + 0.3, boardD = ROWS * 1.3 + 0.3;
const laceMat = new THREE.MeshPhysicalMaterial({ color: 0xfff4ea, roughness: 0.5, clearcoat: 0.4 });
const lace = new THREE.Mesh(new RoundedBoxGeometry(boardW + 0.34, 0.1, boardD + 0.34, 4, 0.12), laceMat);
lace.position.y = 0.03;
const clothMat = new THREE.MeshStandardMaterial({ roughness: 0.92 });
const cloth = new THREE.Mesh(new RoundedBoxGeometry(boardW, 0.1, boardD, 4, 0.08), clothMat);
cloth.position.y = 0.06;
lace.receiveShadow = cloth.receiveShadow = true;
scene.add(lace, cloth);
const themeTex = new Map<string, THREE.Texture>();
export function setTheme(id: string | null) {
  const key = id && THEMES[id] ? id : '';
  const th = THEMES[key];
  if (!themeTex.has(key)) themeTex.set(key, th.tex());
  clothMat.map = themeTex.get(key)!;
  clothMat.needsUpdate = true;
  laceMat.color.setHex(th.lace);
  themeTable.setHex(th.table);
  applyMood(moodFrom, moodTo, moodK);
}

{
  const x0 = (PATH.x0 - 540) * S, x1 = (PATH.x1 - 540) * S, z0 = (PATH.y0 - CY) * S, z1 = (PATH.y1 - CY) * S;
  const wv = x1 - x0, hv = z1 - z0, per = 2 * (wv + hv), n = Math.round(per / 0.8);
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i < n; i++) {
    let t = (i / n) * per;
    if (t < wv) pts.push(new THREE.Vector3(x0 + t, 0, z0));
    else if ((t -= wv) < hv) pts.push(new THREE.Vector3(x1, 0, z0 + t));
    else if ((t -= hv) < wv) pts.push(new THREE.Vector3(x1 - t, 0, z1));
    else pts.push(new THREE.Vector3(x0, 0, z1 - (t - wv)));
  }
  const path = new THREE.Mesh(M.cookieTilesGeo(pts), M.toyMat);
  path.receiveShadow = path.castShadow = true;
  const nest = new THREE.Mesh(M.nestGeo(), M.toyMat);
  nest.position.set(x0 - 0.55, 0, z0 - 0.5);
  nest.rotation.y = -0.5;
  nest.castShadow = nest.receiveShadow = true;
  scene.add(path, nest);
}

// ---- decor ----
function decor(geo: THREE.BufferGeometry, x: number, z: number, s: number, ry = 0) {
  const m = new THREE.Mesh(geo, M.toyMat);
  m.position.set(x, -0.04, z);
  m.scale.setScalar(s);
  m.rotation.y = ry;
  m.castShadow = m.receiveShadow = true;
  scene.add(m);
}
decor(M.cupcakeGeo(0xffb3c9), -3.5, -6.6, 1.55, 0.3);
decor(M.cupcakeGeo(0xc8f1e2), 3.5, -6.9, 1.35, -0.4);
decor(M.jarGeo(0xff8fab, [0xff6f91, 0xffe27a, 0x7fe0c4, 0xc8a2ff]), -1.2, -7.6, 1.15, 0.2);
decor(M.jarGeo(0x7fcfff, [0xffffff, 0x7fd8ff, 0xffa6c2]), 1.35, -8.1, 1.0, 0.4);
decor(M.lollipopGeo(0xff8fab, 0xffffff), -5.5, -7.6, 1.5, 0.35);
decor(M.lollipopGeo(0x9be0ff, 0xffffff), 5.6, -7.9, 1.6, -0.3);
decor(M.lollipopGeo(0xc8a2ff, 0xffffff), 4.75, -8.7, 1.2, -0.15);
decor(M.macaronGeo(0xffa6c2), 0.15, -6.3, 0.9, 0.2);
decor(M.macaronGeo(0xffe28a), -1.9, -5.7, 0.75, 0.5);
decor(M.macaronGeo(0xb8e8ff), 1.95, -5.8, 0.72, -0.3);
decor(M.macaronGeo(0xd8c2ff), 5.3, -4.9, 0.9, 0.4);
decor(M.macaronGeo(0xa8ecd4), -5.4, -4.7, 0.9, -0.2);

// string lights and soft bokeh behind the counter
const softTex = canvasTex(128, 128, (g) => {
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.35, 'rgba(255,255,255,0.45)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
});
const lampMat = new THREE.MeshBasicMaterial({ color: 0xffd890, toneMapped: false });
const haloMat = new THREE.SpriteMaterial({ map: softTex, color: 0xffc66a, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false });
{
  const bulb = new THREE.SphereGeometry(0.13, 14, 10);
  const wire: THREE.Vector3[] = [];
  const bulbs = new THREE.InstancedMesh(bulb, lampMat, 22);
  const m = new THREE.Matrix4();
  for (let i = 0; i < 22; i++) {
    const x = -8.4 + i * 0.8, y = 5.3 + Math.pow(((i % 7) - 3) / 3, 2) * 0.75, z = -10;
    wire.push(new THREE.Vector3(x, y + 0.14, z));
    bulbs.setMatrixAt(i, m.makeTranslation(x, y, z));
    const h = new THREE.Sprite(haloMat);
    h.position.set(x, y, z + 0.1);
    h.scale.setScalar(1.5);
    scene.add(h);
  }
  scene.add(bulbs, new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(wire), 90, 0.02, 5), new THREE.MeshStandardMaterial({ color: 0x7a4a5e })));
}
const bokeh: THREE.Sprite[] = [];
{
  const disc = canvasTex(128, 128, (g) => {
    g.fillStyle = 'rgba(255,255,255,0.55)';
    g.beginPath();
    g.arc(64, 64, 56, 0, Math.PI * 2);
    g.fill();
    g.lineWidth = 4;
    g.strokeStyle = 'rgba(255,255,255,0.95)';
    g.stroke();
  });
  const cols = [0xffffff, 0xffd0e0, 0xfff0b8, 0xd8c8ff, 0xc8f4e6];
  for (let i = 0; i < 16; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: disc, color: cols[i % 5], transparent: true, opacity: 0.16 + (i % 4) * 0.06, depthWrite: false }));
    s.position.set(-9 + ((i * 7.3) % 18), 1.4 + ((i * 3.7) % 7), -14);
    s.scale.setScalar(0.8 + (i % 5) * 0.4);
    s.userData.p = i;
    scene.add(s);
    bokeh.push(s);
  }
}

// ---- lobby cake stand ----
export const lobby = new THREE.Group();
{
  const st = new THREE.Mesh(M.standGeo(), M.toyMat);
  st.castShadow = st.receiveShadow = true;
  lobby.add(st);
  scene.add(lobby);
}

// ---- plates, rings, glows ----
const plateMats: THREE.MeshPhysicalMaterial[] = [];
const rings: THREE.Mesh[] = [], glows: THREE.Mesh[] = [];
export const hiRings: THREE.Mesh[] = [];
const board = new THREE.Group();
scene.add(board);
{
  const ringGeo = new THREE.TorusGeometry(0.44, 0.045, 8, 48).rotateX(Math.PI / 2);
  const hiGeo = new THREE.TorusGeometry(0.5, 0.05, 8, 48).rotateX(Math.PI / 2);
  const glowGeo = new THREE.PlaneGeometry(1.9, 1.9).rotateX(-Math.PI / 2);
  for (let i = 0; i < SLOTS; i++) {
    const p = slotW(i);
    const mat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.1 });
    plateMats.push(mat);
    const plate = new THREE.Mesh(M.plateGeo, mat);
    plate.position.set(p.x, 0.1, p.z);
    plate.scale.set(0.86, 1, 0.86);
    plate.receiveShadow = plate.castShadow = true;
    const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ toneMapped: false }));
    ring.position.set(p.x, 0.2, p.z);
    const glow = new THREE.Mesh(glowGeo, new THREE.MeshBasicMaterial({ map: softTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    glow.position.set(p.x, 0.21, p.z);
    const hi = new THREE.Mesh(hiGeo, new THREE.MeshBasicMaterial({ color: 0x7dffb0, toneMapped: false, transparent: true }));
    hi.position.set(p.x, 0.22, p.z);
    ring.visible = glow.visible = hi.visible = false;
    rings.push(ring);
    glows.push(glow);
    hiRings.push(hi);
    board.add(plate, ring, glow, hi);
  }
}
export function setPlate(slot: number, grade: number) {
  const on = grade > 0;
  rings[slot].visible = glows[slot].visible = on;
  plateMats[slot].color.set(0xffffff);
  if (!on) return;
  const gc = new THREE.Color(GRADES[grade].color);
  plateMats[slot].color.lerp(gc, 0.7);
  (rings[slot].material as THREE.MeshBasicMaterial).color.copy(gc).multiplyScalar(2.8);
  rings[slot].scale.setScalar(1 + grade * 0.03);
  (glows[slot].material as THREE.MeshBasicMaterial).color.copy(gc).multiplyScalar([0, 0.45, 0.75, 1.1, 1.3][grade]);
}

/** Range preview for the selected fairy. */
export const rangeRing = new THREE.Mesh(
  new THREE.RingGeometry(0.975, 1, 96).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffffff).multiplyScalar(1.6), transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false }),
);
const rangeFill = new THREE.Mesh(new THREE.CircleGeometry(1, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.14, depthWrite: false }));
rangeRing.add(rangeFill);
rangeRing.visible = false;
rangeRing.position.y = 0.24;
scene.add(rangeRing);

export function showScene(which: 'lobby' | 'play', now = false) {
  poseGoal = which === 'play' ? 1 : 0;
  if (now) poseK = poseGoal;
  board.visible = which === 'play';
  lobby.visible = which === 'lobby';
}

/** Position on screen as percentages of the game frame. */
const _v = new THREE.Vector3();
export function screenOf(p: THREE.Vector3) {
  _v.copy(p).project(camera);
  return { x: ((_v.x + 1) / 2) * 100, y: ((1 - _v.y) / 2) * 100 };
}

export function updateStage(dt: number, t: number) {
  if (moodK < 1) {
    moodK = Math.min(1, moodK + dt / 2.5);
    applyMood(moodFrom, moodTo, moodK);
  }
  for (const b of bokeh) {
    b.position.y += dt * 0.12;
    if (b.position.y > 9) b.position.y = 1.2;
    b.position.x += Math.sin(t * 0.4 + b.userData.p) * dt * 0.08;
  }
  for (let i = 0; i < SLOTS; i++) {
    if (hiRings[i].visible) (hiRings[i].material as THREE.MeshBasicMaterial).opacity = 0.55 + Math.sin(t * 10) * 0.35;
    if (glows[i].visible) glows[i].scale.setScalar(1 + Math.sin(t * 2.5 + i) * 0.06);
  }
  updateCamera(dt, t);
  autoQuality(dt);
}
export function render() {
  useBloom() ? composer.render() : renderer.render(scene, camera);
}
applyMood(MOODS.day, MOODS.day, 1);
