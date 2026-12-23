// Particles, shockwaves, tweens and floating combat text.
import * as THREE from 'three';
import { $ } from './dom';
import { scene, screenOf } from './stage';

// ---- tweens / timers ----
const tweens: { t: number; d: number; f: (k: number) => void; done?: () => void }[] = [];
export function tween(d: number, f: (k: number) => void, done?: () => void) {
  tweens.push({ t: 0, d, f, done });
}
export const later = (d: number, fn: () => void) => tween(d, () => {}, fn);
export const elastic = (k: number) => (k === 0 ? 0 : k === 1 ? 1 : Math.pow(2, -10 * k) * Math.sin((k * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1);

// ---- particles ----
const PMAX = 900;
const pMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6), new THREE.MeshBasicMaterial({ toneMapped: false }), PMAX);
pMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
pMesh.frustumCulled = false;
pMesh.count = 0;
scene.add(pMesh);
interface P { p: THREE.Vector3; v: THREE.Vector3; life: number; max: number; size: number; grav: number; c: THREE.Color }
const parts: P[] = [];
const pool: P[] = [];
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _c = new THREE.Color();
for (let i = 0; i < PMAX; i++) pMesh.setColorAt(i, _c.set(0xffffff));

function emit(at: THREE.Vector3, vx: number, vy: number, vz: number, life: number, max: number, size: number, grav: number, color: number, glow: number) {
  if (parts.length >= PMAX) return;
  const p = pool.pop() ?? { p: new THREE.Vector3(), v: new THREE.Vector3(), life: 0, max: 0, size: 0, grav: 0, c: new THREE.Color() };
  p.p.copy(at);
  p.v.set(vx, vy, vz);
  p.life = life;
  p.max = max;
  p.size = size;
  p.grav = grav;
  p.c.setHex(color).multiplyScalar(glow);
  parts.push(p);
}
export function burst(at: THREE.Vector3, n: number, colors: number[], speed = 3, size = 0.07, grav = 9, life = 0.55, up = 2.5) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, sp = speed * (0.4 + Math.random() * 0.6);
    emit(at, Math.cos(a) * sp, up * (0.5 + Math.random()), Math.sin(a) * sp, life * (0.6 + Math.random() * 0.6), life, size * (0.6 + Math.random() * 0.8), grav, colors[i % colors.length], 2.6);
  }
}
export function trail(at: THREE.Vector3, color: number, size: number) {
  emit(at, 0, 0.3, 0, 0.22, 0.22, size, 0, color, 3);
}
/** Paper confetti falling over the whole board. */
export function confetti(n: number) {
  const cols = [0xff6f91, 0xffd34a, 0x5fd6b0, 0x7fb6ff, 0xc56bff, 0xffffff];
  const at = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    at.set((Math.random() - 0.5) * 9, 5 + Math.random() * 3, (Math.random() - 0.5) * 8);
    emit(at, (Math.random() - 0.5) * 1.5, -0.5, (Math.random() - 0.5) * 1.5, 2 + Math.random(), 2.6, 0.075, 2.2, cols[i % 6], 1.3);
  }
}
function updateParts(dt: number) {
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i];
    p.life -= dt;
    if (p.life <= 0) {
      pool.push(p);
      parts[i] = parts[parts.length - 1];
      parts.pop();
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
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    _s.setScalar(p.size * Math.min(1, (p.life / p.max) * 1.6));
    pMesh.setMatrixAt(i, _m.compose(p.p, _q, _s));
    pMesh.setColorAt(i, p.c);
  }
  pMesh.count = parts.length;
  if (!parts.length) return;
  pMesh.instanceMatrix.needsUpdate = true;
  pMesh.instanceColor!.needsUpdate = true;
}

// ---- shockwave rings ----
const waves: { m: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>; t: number; max: number; size: number }[] = [];
const ringGeo = new THREE.RingGeometry(0.82, 1, 48).rotateX(-Math.PI / 2);
export function shock(at: THREE.Vector3, color: number, size = 1.6, max = 0.45) {
  if (waves.length > 40) return;
  const m = new THREE.Mesh(ringGeo as THREE.RingGeometry, new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(3), transparent: true, toneMapped: false, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
  m.position.copy(at).setY(0.25);
  scene.add(m);
  waves.push({ m, t: 0, max, size });
}

// ---- floating text (DOM, so Korean stays crisp) ----
let floaters = 0;
export function floatText(at: THREE.Vector3, text: string, cls: string, force = false) {
  if (!force && floaters > 22) return;
  const s = screenOf(at);
  const el = document.createElement('span');
  el.className = `float ${cls}`;
  el.textContent = text;
  el.style.left = `${Math.max(9, Math.min(91, s.x + (Math.random() * 4 - 2)))}%`;
  el.style.top = `${s.y}%`;
  $('fx').appendChild(el);
  floaters++;
  el.addEventListener('animationend', () => {
    el.remove();
    floaters--;
  });
}

export function updateVfx(dt: number) {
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
  updateParts(dt);
  for (let i = waves.length - 1; i >= 0; i--) {
    const w = waves[i];
    w.t += dt;
    const k = w.t / w.max;
    if (k >= 1) {
      scene.remove(w.m);
      w.m.material.dispose();
      waves.splice(i, 1);
      continue;
    }
    w.m.scale.setScalar(0.2 + (1 - Math.pow(1 - k, 3)) * w.size);
    w.m.material.opacity = 1 - k;
  }
}
