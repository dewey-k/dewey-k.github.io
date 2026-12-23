// The 3D stage: renderer, camera poses, lighting moods, board, decor and quality levels.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { CELL, COLS, GRADES, GRID_X, GRID_Y, PATH, ROWS, SLOTS, slotPos } from './data';
import { $, app } from './dom';
import * as M from './models';
import { toonMat, toy, toyMat } from './toon';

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
renderer.toneMapping = THREE.NeutralToneMapping; // keeps the pastels as drawn
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
// The stock filter rotates its samples with per-pixel noise. Behind a moving camera that grain shimmers, so use a fixed pattern.
THREE.ShaderChunk.shadowmap_pars_fragment = THREE.ShaderChunk.shadowmap_pars_fragment.replace(/float phi = interleavedGradientNoise\( gl_FragCoord\.xy \) \* PI2;/g, 'float phi = 0.6;');

export const scene = new THREE.Scene();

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
const hemi = new THREE.HemisphereLight(0xffffff, 0xffeae0, 1.85);
const sun = new THREE.DirectionalLight(0xfffaf0, 1.35);
sun.position.set(-4.5, 12, 7);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -8, right: 8, top: 9, bottom: -9, near: 1, far: 40 });
sun.shadow.radius = 2.2;
sun.shadow.bias = -0.0012;
sun.shadow.normalBias = 0.05;
const rim = new THREE.DirectionalLight(0xffd0e6, 0.9);
rim.position.set(5, 6, -8);
scene.add(hemi, sun, rim);

// ---- moods: the shop goes from morning to sunset to night as the waves climb ----
interface Mood { top: number; mid: number; low: number; sun: number; sunI: number; sky: number; ground: number; hemiI: number; rim: number; rimI: number; lamp: number; tint: number }
const MOODS: Record<string, Mood> = {
  day: { top: 0xbfe6ff, mid: 0xe3f5ff, low: 0xfffbe8, sun: 0xfffaf0, sunI: 1.35, sky: 0xffffff, ground: 0xffeae0, hemiI: 1.85, rim: 0xffffff, rimI: 0.1, lamp: 0.2, tint: 0xffffff },
  sunset: { top: 0xffc2b0, mid: 0xffdcc0, low: 0xfff2cf, sun: 0xffe2bd, sunI: 1.4, sky: 0xfff0e6, ground: 0xffd9c4, hemiI: 1.75, rim: 0xffb0b8, rimI: 0.3, lamp: 0.8, tint: 0xfff0dc },
  night: { top: 0x6c74c4, mid: 0x9d97dc, low: 0xe2c4ea, sun: 0xdcdcff, sunI: 1.15, sky: 0xd8d6ff, ground: 0xc8b8ee, hemiI: 1.7, rim: 0xffb8e8, rimI: 0.4, lamp: 1.5, tint: 0xc9f0ff },
};
const bgCanvas = document.createElement('canvas');
bgCanvas.width = 8;
bgCanvas.height = 256;
const bgTex = new THREE.CanvasTexture(bgCanvas);
bgTex.colorSpace = THREE.SRGBColorSpace;
scene.background = bgTex;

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
export const camera = new THREE.PerspectiveCamera(30, 9 / 16, 4, 90);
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
const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.32, 0.35, 2.6);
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
  renderer.setPixelRatio(Math.min(devicePixelRatio, [1.5, 1.6, 2][n]));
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
let fpsT = 0, fpsN = 0, warmup = 2; // the first seconds are slow while shaders compile, so they do not count
function autoQuality(dt: number) {
  if (quality !== 'auto' || level === 0) return;
  if ((warmup -= dt) > 0) return;
  fpsT += dt;
  fpsN++;
  if (fpsT < 2) return;
  if (fpsN / fpsT < 40) applyLevel(level - 1);
  fpsT = fpsN = 0;
}

// ---- meadow, cloth, path ----
/** Hand-drawn grass: soft patches, tufts and tiny flowers. Seeded so it never changes between visits. */
const meadow = (() => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  return canvasTex(1024, 1024, (g) => {
    g.fillStyle = '#cdeaa9';
    g.fillRect(0, 0, 1024, 1024);
    const wrap = (x: number, y: number, r: number, f: (x: number, y: number) => void) => {
      for (const dx of [-1024, 0, 1024]) for (const dy of [-1024, 0, 1024]) if (x + dx > -r && x + dx < 1024 + r && y + dy > -r && y + dy < 1024 + r) f(x + dx, y + dy);
    };
    for (let i = 0; i < 22; i++) {
      const x = rnd() * 1024, y = rnd() * 1024, r = 60 + rnd() * 110;
      g.fillStyle = i % 2 ? 'rgba(190,226,146,0.6)' : 'rgba(222,243,190,0.65)';
      wrap(x, y, r, (px, py) => { g.beginPath(); g.ellipse(px, py, r, r * 0.55, 0, 0, Math.PI * 2); g.fill(); });
    }
    g.lineCap = 'round';
    g.lineWidth = 5;
    g.strokeStyle = '#a5d07c';
    for (let i = 0; i < 64; i++) {
      const x = rnd() * 1024, y = rnd() * 1024;
      wrap(x, y, 24, (px, py) => { for (const k of [-1, 0, 1]) { g.beginPath(); g.moveTo(px + k * 7, py); g.quadraticCurveTo(px + k * 9, py - 10, px + k * 14, py - 18 + Math.abs(k) * 5); g.stroke(); } });
    }
    const cols = ['#ffffff', '#ffd0dc', '#fff0a6', '#ffffff'];
    for (let i = 0; i < 34; i++) {
      const x = rnd() * 1024, y = rnd() * 1024, r = 6 + rnd() * 3;
      wrap(x, y, 20, (px, py) => {
        g.fillStyle = cols[i % 4];
        for (let k = 0; k < 5; k++) { const a = (k / 5) * Math.PI * 2; g.beginPath(); g.arc(px + Math.cos(a) * r, py + Math.sin(a) * r, r * 0.8, 0, Math.PI * 2); g.fill(); }
        g.fillStyle = '#ffc95c';
        g.beginPath(); g.arc(px, py, r * 0.7, 0, Math.PI * 2); g.fill();
      });
    }
  }, [5, 4.4]);
})();
/** Ground height. Keep it clearly below every outline: surfaces at the same height flicker as the camera moves. */
const GROUND = -0.09;
const tableMat = toonMat({ map: meadow });
const themeTable = new THREE.Color(0xffffff);
const table = new THREE.Mesh(new THREE.PlaneGeometry(44, 38).rotateX(-Math.PI / 2), tableMat);
table.position.set(0, GROUND, 1);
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
  '': { tex: () => cloth2D('#fffaf5', 'rgba(255,160,180,0.42)', 'rgba(255,140,165,0.25)'), lace: 0xffffff, table: 0xffffff },
  mintsoda: { tex: () => cloth2D('#f4fffb', 'rgba(95,214,176,0.42)', 'rgba(60,180,150,0.28)'), lace: 0xffffff, table: 0xdff5ff },
  chocolate: {
    tex: () => canvasTex(256, 256, (g) => {
      g.fillStyle = '#a97a5e';
      g.fillRect(0, 0, 256, 256);
      for (const [x, y] of [[0, 0], [128, 0], [0, 128], [128, 128]]) {
        g.fillStyle = '#936449';
        g.fillRect(x + 6, y + 6, 116, 116);
        g.fillStyle = '#cfa486';
        g.fillRect(x + 12, y + 12, 104, 104);
        g.fillStyle = '#bf9073';
        g.fillRect(x + 20, y + 20, 96, 96);
      }
    }, [5, 4]),
    lace: 0xffe0b8, table: 0xfffbe6,
  },
  starnight: {
    tex: () => cloth2D('#b3a9e8', 'rgba(140,126,214,0.55)', 'rgba(120,104,198,0.4)', (g) => {
      g.fillStyle = '#fff0b0';
      star(g, 64, 64, 20);
      star(g, 192, 192, 20);
      g.fillStyle = 'rgba(255,255,255,0.85)';
      for (const [x, y] of [[190, 50], [30, 200], [110, 150], [230, 110]]) g.fillRect(x, y, 6, 6);
    }),
    lace: 0xfff3c4, table: 0xe2f2ff,
  },
};
const boardW = COLS * 1.3 + 0.3, boardD = ROWS * 1.3 + 0.3;
const laceMat = toonMat({ color: 0xffffff });
const lace = new THREE.Mesh(M.laceGeo(boardW + 0.12, boardD + 0.12), laceMat);
lace.position.y = 0;
const clothMat = toonMat();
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
  const path = toy(M.cookieTilesGeo(pts));
  path.receiveShadow = path.castShadow = true;
  const nest = toy(M.nestGeo());
  nest.position.set(x0 - 0.55, 0, z0 - 0.5);
  nest.rotation.y = -0.5;
  nest.castShadow = nest.receiveShadow = true;
  scene.add(path, nest);
}

// ---- decor: a picnic in a dessert meadow ----
function decor(geo: THREE.BufferGeometry, x: number, z: number, s: number, ry = 0, y = GROUND) {
  const m = toy(geo, toyMat, 0.022 / Math.max(1, s * 0.8));
  m.position.set(x, y, z);
  m.scale.setScalar(s);
  m.rotation.y = ry;
  m.castShadow = m.receiveShadow = true;
  scene.add(m);
  return m;
}
decor(M.houseGeo(0xffc6d3, 0xfff0c2, 0xffdc8c), -3.35, -6.5, 1.5, 0.3);
decor(M.houseGeo(0xc9f2e4, 0xffd3dc, 0xffb3c4), 3.5, -6.9, 1.3, -0.35);
decor(M.treeGeo(0xffc9dc, 0xffe8f0), -5.6, -8.2, 1.5);
decor(M.treeGeo(0xcfe3ff, 0xeef6ff), 5.7, -8.6, 1.6);
decor(M.treeGeo(0xffe3a6, 0xfff6dc), -1.0, -9.2, 1.25);
decor(M.treeGeo(0xd9ccff, 0xf1ebff), 1.5, -9.6, 1.4);
decor(M.lollipopGeo(0xffaabf, 0xffffff), -4.9, -5.2, 0.75, 0.3);
decor(M.lollipopGeo(0xa9dcff, 0xffffff), 5.1, -5.4, 0.8, -0.3);
decor(M.toadstoolGeo(0xff9aa8), -1.7, -5.7, 1.0);
decor(M.toadstoolGeo(0xffd27a), -1.15, -5.45, 0.65);
decor(M.toadstoolGeo(0xb8a4f5), 1.75, -5.7, 0.9);
decor(M.macaronGeo(0xffc4d4), 0.35, -5.9, 0.62, 0.2);
decor(M.macaronGeo(0xc9f0e0), 5.25, 4.9, 0.7, 0.4);
decor(M.toadstoolGeo(0xff9aa8), -5.0, 4.7, 0.9);
decor(M.hillGeo(0xbfe3a0), -7.5, -13.5, 7.5, 0, -0.2);
decor(M.hillGeo(0xd3edb4), 2.5, -15, 9, 0, -0.2);
decor(M.hillGeo(0xb4dc98), 10.5, -13, 6.5, 0, -0.2);
const clouds: THREE.Mesh[] = [];
{
  const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.92 });
  for (const [x, y, s] of [[-5.5, 6.6, 1.2], [1.2, 7.9, 0.9], [6, 6.1, 1.35], [-1.5, 5.2, 0.7]] as const) {
    const c = new THREE.Mesh(M.cloudPuffGeo(), mat);
    c.position.set(x, y, -19);
    c.scale.setScalar(s);
    scene.add(c);
    clouds.push(c);
  }
}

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
  scene.add(bulbs, new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(wire), 90, 0.02, 5), new THREE.MeshBasicMaterial({ color: 0xb08a72 })));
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
  const st = toy(M.standGeo());
  st.castShadow = st.receiveShadow = true;
  lobby.add(st);
  scene.add(lobby);
}

// ---- plates, rings, glows ----
const plateMats: THREE.MeshToonMaterial[] = [];
const rings: THREE.Mesh[] = [], glows: THREE.Mesh[] = [];
export const hiRings: THREE.Mesh[] = [];
const board = new THREE.Group();
scene.add(board);
{
  const ringGeo = new THREE.TorusGeometry(0.46, 0.028, 8, 48).rotateX(Math.PI / 2);
  const hiGeo = new THREE.TorusGeometry(0.5, 0.05, 8, 48).rotateX(Math.PI / 2);
  const glowGeo = new THREE.PlaneGeometry(1.9, 1.9).rotateX(-Math.PI / 2);
  for (let i = 0; i < SLOTS; i++) {
    const p = slotW(i);
    const mat = toonMat({ color: 0xffffff });
    plateMats.push(mat);
    const plate = toy(M.plateGeo, mat, 0.016);
    plate.position.set(p.x, 0.1, p.z);
    plate.scale.set(0.86, 1, 0.86);
    plate.receiveShadow = true;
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
const PLATE = [0xffffff, 0xbfe2ff, 0xdcc8ff, 0xffe59a, 0xffc9ec];
export function setPlate(slot: number, grade: number) {
  const on = grade > 0;
  rings[slot].visible = on;
  glows[slot].visible = grade > 2;
  plateMats[slot].color.setHex(PLATE[Math.max(0, grade)]);
  if (!on) return;
  const gc = new THREE.Color(GRADES[grade].color);
  (rings[slot].material as THREE.MeshBasicMaterial).color.copy(gc).multiplyScalar(grade > 2 ? 1.5 : 1);
  (glows[slot].material as THREE.MeshBasicMaterial).color.copy(gc).multiplyScalar(grade > 3 ? 0.55 : 0.4);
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
  for (const c of clouds) {
    c.position.x += dt * 0.12;
    if (c.position.x > 10) c.position.x = -10;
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
  // the lobby has nothing that glows, so it skips post-processing
  useBloom() && poseGoal === 1 ? composer.render() : renderer.render(scene, camera);
}
applyMood(MOODS.day, MOODS.day, 1);
