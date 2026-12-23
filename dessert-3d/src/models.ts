// Procedural "vinyl toy" models. Each character is merged into one vertex-coloured
// geometry (one draw call) plus a few separately animated parts (wings, legs, crown).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { EnemyKind } from './data';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

class Builder {
  private parts: THREE.BufferGeometry[] = [];
  add(geo: THREE.BufferGeometry, color: number, pos: THREE.Vector3, rot = V(0, 0, 0), scale = V(1, 1, 1)) {
    let g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.deleteAttribute('uv');
    const m = new THREE.Matrix4().compose(pos, new THREE.Quaternion().setFromEuler(new THREE.Euler(rot.x, rot.y, rot.z, 'YXZ')), scale);
    g.applyMatrix4(m);
    const c = new THREE.Color(color);
    const n = g.attributes.position.count;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) arr.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    this.parts.push(g);
    return this;
  }
  build() {
    const g = mergeGeometries(this.parts, false)!;
    g.computeBoundingSphere();
    return g;
  }
}

// shared materials -------------------------------------------------------------
export const toyMat = new THREE.MeshPhysicalMaterial({
  vertexColors: true, roughness: 0.42, clearcoat: 0.7, clearcoatRoughness: 0.28, sheen: 0.4, sheenRoughness: 0.6,
});
export const goldMat = new THREE.MeshPhysicalMaterial({ color: 0xffc23a, metalness: 1, roughness: 0.22, clearcoat: 1 });
export const jellyMat = new THREE.MeshPhysicalMaterial({
  vertexColors: true, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.08, transparent: true, opacity: 0.88,
});
export const wingMat = new THREE.MeshPhysicalMaterial({
  color: 0xeaf3ff, transparent: true, opacity: 0.8, roughness: 0.15, iridescence: 1, iridescenceIOR: 1.6,
  side: THREE.DoubleSide, depthWrite: false,
});

const sph = (r: number, w = 28, h = 20) => new THREE.SphereGeometry(r, w, h);

// face --------------------------------------------------------------------------
type SurfZ = (x: number, y: number) => number;
const INK = 0x2b1a22;

function face(b: Builder, fz: SurfZ, cy: number, s = 1, wink = false) {
  const put = (x: number, y: number, inset: number) => {
    const z = fz(x, y) - inset;
    return { p: V(x, y, z), ry: Math.atan2(x, Math.max(0.05, z)) };
  };
  for (const side of [-1, 1]) {
    const ex = 0.155 * s * side;
    const ey = cy + 0.035 * s;
    const e = put(ex, ey, 0.03 * s);
    if (wink && side === 1) {
      b.add(new THREE.TorusGeometry(0.06 * s, 0.017 * s, 6, 14, Math.PI), INK, V(e.p.x, ey - 0.02 * s, e.p.z + 0.02 * s), V(0, e.ry, 0));
      continue;
    }
    b.add(sph(0.1 * s, 20, 16), INK, e.p, V(0, e.ry, 0), V(0.82, 1.08, 0.55));
    const h1 = put(ex + 0.03 * s, ey + 0.045 * s, -0.025 * s);
    b.add(sph(0.034 * s, 12, 10), 0xffffff, h1.p);
    const h2 = put(ex - 0.03 * s, ey - 0.035 * s, -0.02 * s);
    b.add(sph(0.016 * s, 10, 8), 0xffffff, h2.p);
    const bl = put(0.285 * s * side, cy - 0.075 * s, 0.035 * s);
    b.add(sph(0.075 * s, 18, 12), 0xff8fab, bl.p, V(0, bl.ry, 0), V(1, 0.58, 0.3));
  }
  const m = put(0, cy - 0.085 * s, 0.006 * s);
  b.add(new THREE.TorusGeometry(0.05 * s, 0.017 * s, 6, 14, Math.PI), INK, m.p, V(0, 0, Math.PI));
  b.add(sph(0.032 * s, 12, 8), 0xff5c7a, V(m.p.x, m.p.y - 0.03 * s, m.p.z - 0.008 * s), V(0, 0, 0), V(1, 0.6, 0.5));
}

function limbs(b: Builder, body: number, foot: number, armX: number, armY: number) {
  for (const side of [-1, 1]) {
    b.add(sph(0.085, 16, 12), foot, V(0.15 * side, 0.045, 0.06), V(0, 0, 0), V(1, 0.6, 1.35));
    b.add(sph(0.07, 16, 12), body, V(armX * side, armY, 0.06), V(0, 0, 0.5 * side), V(0.8, 1.15, 0.8));
  }
}

function latheR(pts: THREE.Vector2[]) {
  return (y: number) => {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], c = pts[i + 1];
      if (y >= a.y && y <= c.y) return a.x + ((y - a.y) / (c.y - a.y || 1)) * (c.x - a.x);
    }
    return 0.01;
  };
}

function smoothProfile(raw: [number, number][]) {
  const curve = new THREE.SplineCurve(raw.map(([x, y]) => new THREE.Vector2(x, y)));
  return curve.getPoints(28);
}

// families ------------------------------------------------------------------------
function strawberry() {
  const b = new Builder();
  const prof = smoothProfile([[0.001, 0.03], [0.2, 0.08], [0.39, 0.22], [0.48, 0.42], [0.47, 0.6], [0.39, 0.76], [0.22, 0.87], [0.001, 0.9]]);
  const r = latheR(prof);
  b.add(new THREE.LatheGeometry(prof, 40), 0xff4d6d, V(0, 0, 0));
  // seeds (golden-angle spiral, kept off the face)
  for (let i = 0; i < 46; i++) {
    const y = 0.14 + (i / 46) * 0.66;
    const th = i * 2.39996;
    if (Math.cos(th) > 0.35 && y > 0.3 && y < 0.7) continue;
    const rr = r(y);
    b.add(sph(0.024, 8, 6), 0xffe9a0, V(Math.sin(th) * rr, y, Math.cos(th) * rr), V(0, th, 0), V(0.9, 1.4, 0.5));
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    b.add(sph(0.1, 14, 10), 0x4cc46a, V(Math.sin(a) * 0.13, 0.875, Math.cos(a) * 0.13), V(0.5, a, 0), V(0.85, 0.28, 1.9));
  }
  b.add(new THREE.CylinderGeometry(0.03, 0.04, 0.15, 10), 0x3aa857, V(0.02, 0.96, 0), V(0, 0, -0.25));
  face(b, (x, y) => Math.sqrt(Math.max(0, r(y) ** 2 - x * x)), 0.47);
  limbs(b, 0xff4d6d, 0xd8345a, 0.47, 0.4);
  return b.build();
}

function lemon() {
  const b = new Builder();
  const R = 0.42, sx = 1.13, sy = 0.95, cy = 0.46;
  b.add(sph(R, 40, 28), 0xffd84a, V(0, cy, 0), V(0, 0, 0), V(sx, sy, 0.95));
  for (const s of [-1, 1]) b.add(sph(0.09, 14, 10), 0xffcc2e, V(s * 0.49, cy + 0.02, 0), V(0, 0, 0), V(1.5, 0.75, 0.75));
  b.add(sph(0.12, 16, 10), 0x5ccf72, V(0.1, 0.86, -0.02), V(0.2, 0.3, -0.5), V(1.5, 0.22, 0.7));
  b.add(new THREE.CylinderGeometry(0.025, 0.03, 0.08, 8), 0x3aa857, V(0, 0.86, 0));
  face(b, (x, y) => {
    const u = x / (R * sx), v = (y - cy) / (R * sy);
    return 0.95 * R * Math.sqrt(Math.max(0, 1 - u * u - v * v));
  }, cy, 1, true);
  limbs(b, 0xffd84a, 0xe8b020, 0.5, 0.36);
  return b.build();
}

function mint() {
  const b = new Builder();
  const cone = new THREE.ConeGeometry(0.25, 0.48, 28, 1, true);
  b.add(cone, 0xe2a560, V(0, 0.26, 0), V(Math.PI, 0, 0));
  for (let i = 0; i < 3; i++) {
    const y = 0.14 + i * 0.12;
    const rr = 0.25 * ((y - 0.02) / 0.48);
    b.add(new THREE.TorusGeometry(rr, 0.012, 6, 28), 0xbf8240, V(0, y, 0), V(Math.PI / 2, 0, 0));
  }
  const cy = 0.68, R = 0.37;
  b.add(sph(R, 40, 28), 0xa6ecd4, V(0, cy, 0));
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    b.add(sph(0.085, 14, 10), 0xa6ecd4, V(Math.sin(a) * 0.33, 0.47, Math.cos(a) * 0.33), V(0, 0, 0), V(1, 1.25, 1));
  }
  for (let i = 0; i < 22; i++) {
    const th = i * 2.39996, y = cy - 0.2 + (i / 22) * 0.52;
    if (Math.cos(th) > 0.3 && y > cy - 0.18 && y < cy + 0.14) continue;
    const rr = Math.sqrt(Math.max(0, R * R - (y - cy) ** 2)) + 0.004;
    b.add(new RoundedBoxGeometry(0.05, 0.035, 0.05, 1, 0.012), 0x4a2a1f, V(Math.sin(th) * rr, y, Math.cos(th) * rr), V(0.4, th, 0.3));
  }
  face(b, (x, y) => Math.sqrt(Math.max(0, R * R - x * x - (y - cy) ** 2)), cy - 0.02, 0.92);
  for (const s of [-1, 1]) b.add(sph(0.065, 14, 10), 0xa6ecd4, V(0.38 * s, 0.6, 0.05), V(0, 0, 0.5 * s), V(0.8, 1.1, 0.8));
  return b.build();
}

function choco() {
  const b = new Builder();
  const R = 0.43;
  b.add(new THREE.CylinderGeometry(R, R, 0.5, 40), 0x7a4330, V(0, 0.27, 0));
  b.add(new THREE.TorusGeometry(R, 0.035, 8, 40), 0xfff1dc, V(0, 0.1, 0), V(Math.PI / 2, 0, 0));
  b.add(new THREE.CylinderGeometry(R + 0.035, R + 0.03, 0.09, 40), 0xfff4e6, V(0, 0.55, 0));
  b.add(sph(R + 0.035, 40, 10, ), 0xfff4e6, V(0, 0.595, 0), V(0, 0, 0), V(1, 0.18, 1));
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    if (Math.cos(a) > 0.55) continue;
    const len = 0.05 + ((i * 37) % 7) * 0.018;
    b.add(new THREE.CapsuleGeometry(0.04, len, 4, 10), 0xfff4e6, V(Math.sin(a) * (R + 0.02), 0.5 - len / 2, Math.cos(a) * (R + 0.02)));
  }
  b.add(sph(0.1, 20, 16), 0xe8203a, V(0, 0.73, 0));
  b.add(sph(0.03, 8, 6), 0xffffff, V(0.04, 0.78, 0.06));
  b.add(new THREE.CylinderGeometry(0.012, 0.014, 0.16, 6), 0x3aa857, V(0.04, 0.85, 0), V(0, 0, -0.4));
  face(b, (x) => Math.sqrt(Math.max(0, R * R - x * x)), 0.34);
  limbs(b, 0x7a4330, 0x5e331f, 0.45, 0.3);
  return b.build();
}

export const famGeos: THREE.BufferGeometry[] = [strawberry(), lemon(), mint(), choco()];

// wings ---------------------------------------------------------------------------
const wingShape = new THREE.Shape();
wingShape.moveTo(0, 0);
wingShape.bezierCurveTo(0.12, 0.22, 0.42, 0.34, 0.42, 0.14);
wingShape.bezierCurveTo(0.42, 0.02, 0.24, -0.04, 0.3, -0.14);
wingShape.bezierCurveTo(0.22, -0.26, 0.04, -0.14, 0, 0);
export const wingGeo = new THREE.ShapeGeometry(wingShape, 24);

// crown ---------------------------------------------------------------------------
export const crownGeo = (() => {
  const parts: THREE.BufferGeometry[] = [];
  const base = new THREE.CylinderGeometry(0.17, 0.15, 0.1, 28, 1, true);
  parts.push(base.toNonIndexed());
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const c = new THREE.ConeGeometry(0.05, 0.13, 10).toNonIndexed();
    c.translate(Math.sin(a) * 0.16, 0.11, Math.cos(a) * 0.16);
    parts.push(c);
    const s = new THREE.SphereGeometry(0.03, 10, 8).toNonIndexed();
    s.translate(Math.sin(a) * 0.16, 0.18, Math.cos(a) * 0.16);
    parts.push(s);
  }
  parts.forEach((p) => p.deleteAttribute('uv'));
  return mergeGeometries(parts)!;
})();

// enemies ---------------------------------------------------------------------------
// Every enemy faces +z and stands about 0.9 tall. `legs` waggle while walking; bees get flapping wings instead.
export interface EnemyModel { body: THREE.BufferGeometry; legs?: THREE.BufferGeometry; wings?: number; hover?: number; scale: number; bar: number; jelly?: boolean }

function enemyFace(b: Builder, y: number, z: number, s = 1, brow = 0, cheek = 0xff8fab) {
  for (const k of [-1, 1]) {
    b.add(sph(0.08 * s, 16, 12), 0xffffff, V(0.12 * s * k, y, z), V(0, 0.3 * k, 0), V(1, 1.08, 0.55));
    b.add(sph(0.046 * s, 12, 10), INK, V(0.115 * s * k, y - 0.008 * s, z + 0.036 * s), V(0, 0, 0), V(1, 1.1, 0.5));
    b.add(sph(0.016 * s, 8, 6), 0xffffff, V(0.1 * s * k + 0.012 * s, y + 0.018 * s, z + 0.062 * s));
    b.add(sph(0.055 * s, 12, 8), cheek, V(0.21 * s * k, y - 0.1 * s, z - 0.04 * s), V(0, 0.6 * k, 0), V(1, 0.6, 0.3));
    if (brow) b.add(new THREE.CapsuleGeometry(0.015 * s, 0.09 * s, 3, 6), INK, V(0.12 * s * k, y + 0.115 * s, z + 0.02 * s), V(0, 0, Math.PI / 2 + brow * k));
  }
  b.add(new THREE.TorusGeometry(0.042 * s, 0.013 * s, 6, 12, Math.PI), INK, V(0, y - 0.1 * s, z + 0.03 * s), V(0, 0, Math.PI));
}
function antennae(b: Builder, y: number, z: number, tip: number, s = 1) {
  for (const k of [-1, 1]) {
    const c = new THREE.CatmullRomCurve3([V(0.08 * k * s, y, z), V(0.16 * k * s, y + 0.18 * s, z + 0.06 * s), V(0.24 * k * s, y + 0.24 * s, z + 0.2 * s)]);
    b.add(new THREE.TubeGeometry(c, 8, 0.016 * s, 6), 0x2a1830, V(0, 0, 0));
    b.add(sph(0.05 * s, 12, 8), tip, V(0.24 * k * s, y + 0.24 * s, z + 0.2 * s));
  }
}
function crownOn(b: Builder, y: number, z: number, s = 1, gem = 0xff5c8a) {
  b.add(new THREE.CylinderGeometry(0.17 * s, 0.15 * s, 0.09 * s, 20), 0xffc23a, V(0, y, z));
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    b.add(new THREE.ConeGeometry(0.05 * s, 0.15 * s, 8), 0xffc23a, V(Math.sin(a) * 0.14 * s, y + 0.1 * s, z + Math.cos(a) * 0.14 * s));
    b.add(sph(0.028 * s, 8, 6), gem, V(Math.sin(a) * 0.14 * s, y + 0.18 * s, z + Math.cos(a) * 0.14 * s));
  }
}
function capeOn(b: Builder, color: number, trim: number, y: number, z: number, s = 1) {
  b.add(sph(0.42 * s, 24, 16), color, V(0, y, z), V(-0.35, 0, 0), V(1, 1.05, 0.95));
  b.add(new THREE.TorusGeometry(0.24 * s, 0.075 * s, 10, 26), trim, V(0, y + 0.2 * s, z + 0.32 * s), V(-0.25, 0, 0), V(1, 1, 0.9));
}
function legsGeo(color: number, w = 0.18, s = 1) {
  const b = new Builder();
  for (const k of [-1, 1]) for (let i = 0; i < 3; i++) b.add(new THREE.CapsuleGeometry(0.022 * s, 0.26 * s, 3, 6), color, V(w * k, 0.16 * s, (-0.16 + i * 0.12) * s), V(0, 0, 1.0 * k));
  return b.build();
}

function ant() {
  const b = new Builder();
  const P = 0x8a5ad0, PD = 0x6c40b0;
  b.add(sph(0.3, 24, 16), PD, V(0, 0.33, -0.4), V(-0.3, 0, 0), V(1, 0.88, 1.2));
  b.add(sph(0.15, 16, 10), P, V(0, 0.3, -0.06));
  b.add(sph(0.3, 28, 20), P, V(0, 0.44, 0.27));
  b.add(new THREE.CylinderGeometry(0.306, 0.306, 0.13, 28, 1, true), 0x2a1830, V(0, 0.48, 0.27)); // burglar mask
  enemyFace(b, 0.48, 0.53);
  antennae(b, 0.68, 0.3, 0xff8fc8);
  b.add(new RoundedBoxGeometry(0.3, 0.3, 0.3, 3, 0.05), 0xffffff, V(0, 0.72, -0.36), V(0.3, 0.5, 0.1)); // stolen sugar
  b.add(new RoundedBoxGeometry(0.31, 0.06, 0.31, 2, 0.02), 0xffd6e2, V(0, 0.86, -0.38), V(0.3, 0.5, 0.1));
  return b.build();
}
function runner() {
  const b = new Builder();
  const P = 0xff7a3c, PD = 0xe0521e;
  b.add(sph(0.24, 22, 14), PD, V(0, 0.32, -0.42), V(-0.15, 0, 0), V(0.85, 0.8, 1.55));
  b.add(sph(0.13, 14, 10), P, V(0, 0.32, -0.04));
  b.add(sph(0.27, 26, 18), P, V(0, 0.42, 0.26), V(0, 0, 0), V(1, 0.95, 1.05));
  b.add(new THREE.TorusGeometry(0.272, 0.028, 8, 28), 0x3a2a4a, V(0, 0.56, 0.24), V(Math.PI / 2 - 0.35, 0, 0));
  for (const k of [-1, 1]) {
    b.add(new THREE.CylinderGeometry(0.085, 0.085, 0.05, 18), 0xffe27a, V(0.095 * k, 0.6, 0.45), V(0.9, 0.2 * k, 0)); // goggles
    b.add(new THREE.CylinderGeometry(0.06, 0.06, 0.056, 18), 0x9be8ff, V(0.095 * k, 0.604, 0.455), V(0.9, 0.2 * k, 0));
  }
  enemyFace(b, 0.42, 0.51, 0.95, 0.35);
  b.add(new THREE.TorusGeometry(0.17, 0.055, 8, 22), 0x4fc3ff, V(0, 0.32, 0.08), V(-0.2, 0, 0)); // scarf
  for (const k of [-1, 1]) b.add(sph(0.12, 12, 8), 0x4fc3ff, V(0.09 * k, 0.5, -0.34 - 0.07 * k), V(0.25, 0.2 * k, 0), V(0.55, 0.22, 2.1));
  return b.build();
}
function swarm() {
  const b = new Builder();
  const P = 0xff9ec4, PD = 0xf277a8;
  b.add(sph(0.2, 16, 12), PD, V(0, 0.24, -0.26), V(-0.2, 0, 0), V(1, 0.9, 1.1));
  b.add(sph(0.33, 22, 16), P, V(0, 0.42, 0.14), V(0, 0, 0), V(1, 0.95, 0.95));
  enemyFace(b, 0.44, 0.43, 1.1);
  b.add(new THREE.TorusGeometry(0.05, 0.02, 6, 14), 0xffe27a, V(0, 0.31, 0.49)); // pacifier
  b.add(sph(0.04, 10, 8), 0xffffff, V(0, 0.31, 0.47));
  b.add(new THREE.TorusGeometry(0.07, 0.02, 6, 14, Math.PI * 1.5), 0x7a3558, V(0.02, 0.79, 0.14), V(0, 0, -0.6));
  return b.build();
}
function snailParts(b: Builder, body: number, shell: number, top: number) {
  b.add(sph(0.26, 22, 14), body, V(0, 0.13, -0.05), V(0, 0, 0), V(1, 0.5, 2.1));
  b.add(sph(0.23, 22, 16), body, V(0, 0.34, 0.42), V(0, 0, 0), V(1, 1.05, 0.95));
  for (const k of [-1, 1]) {
    b.add(new THREE.CapsuleGeometry(0.03, 0.18, 4, 8), body, V(0.1 * k, 0.62, 0.42), V(0, 0, -0.3 * k));
    b.add(sph(0.055, 12, 8), top, V(0.14 * k, 0.75, 0.42));
  }
  enemyFace(b, 0.36, 0.61, 0.85);
  b.add(new RoundedBoxGeometry(0.56, 0.5, 0.56, 4, 0.09), shell, V(0, 0.44, -0.16), V(0, 0.4, 0));
  b.add(new RoundedBoxGeometry(0.4, 0.34, 0.4, 4, 0.07), shell, V(0.02, 0.82, -0.17), V(0, 0.9, 0));
}
function snail() {
  const b = new Builder();
  snailParts(b, 0x9fdcc8, 0xffffff, 0x5fb89c);
  b.add(new RoundedBoxGeometry(0.57, 0.08, 0.57, 2, 0.03), 0xb9d4ff, V(0, 0.5, -0.16), V(0, 0.4, 0));
  b.add(new RoundedBoxGeometry(0.41, 0.07, 0.41, 2, 0.03), 0xffc6d8, V(0.02, 0.86, -0.17), V(0, 0.9, 0));
  return b.build();
}
function beeParts(b: Builder, main: number, stripe: number) {
  b.add(sph(0.32, 28, 20), main, V(0, 0.44, 0), V(0, 0, 0), V(1, 0.95, 1.15));
  for (const z of [-0.2, -0.03]) {
    const r = 0.32 * Math.sqrt(Math.max(0, 1 - (z / 0.368) ** 2));
    b.add(new THREE.TorusGeometry(r * 0.985, 0.036, 8, 28), stripe, V(0, 0.44, z), V(0, 0, 0), V(1, 0.95, 1));
  }
  b.add(new THREE.ConeGeometry(0.05, 0.14, 10), stripe, V(0, 0.42, -0.42), V(-Math.PI / 2, 0, 0));
  enemyFace(b, 0.46, 0.34, 1);
  antennae(b, 0.7, 0.14, main, 0.8);
}
function bee() {
  const b = new Builder();
  beeParts(b, 0xffd23f, 0x5a3520);
  b.add(new RoundedBoxGeometry(0.3, 0.15, 0.13, 3, 0.04), 0xffffff, V(0, 0.79, 0.1), V(-0.25, 0, 0)); // nurse cap
  for (const k of [-1, 1]) b.add(sph(0.032, 10, 8), 0xff5c8a, V(0.022 * k, 0.81, 0.165));
  b.add(new THREE.ConeGeometry(0.044, 0.06, 10), 0xff5c8a, V(0, 0.775, 0.165), V(Math.PI, 0, 0));
  return b.build();
}
function jellyParts(b: Builder, main: number, light: number, s = 1) {
  const prof = smoothProfile([[0.001, 0.02], [0.4, 0.03], [0.45, 0.14], [0.4, 0.38], [0.27, 0.58], [0.001, 0.66]]);
  b.add(new THREE.LatheGeometry(prof, 32), main, V(0, 0, 0), V(0, 0, 0), V(s, s, s));
  b.add(sph(0.1, 14, 10), light, V(-0.18 * s, 0.5 * s, 0.14 * s), V(0, 0, 0.5), V(0.8 * s, 1.2 * s, 0.5 * s));
  const r = latheR(prof);
  const z = Math.sqrt(Math.max(0, r(0.3) ** 2 - 0.012));
  enemyFace(b, 0.31 * s, (z - 0.012) * s, 1.05 * s);
}
function jelly() {
  const b = new Builder();
  jellyParts(b, 0x7be07a, 0xe4ffd9);
  b.add(sph(0.075, 14, 10), 0xe8203a, V(0, 0.71, 0));
  b.add(new THREE.CylinderGeometry(0.01, 0.012, 0.12, 6), 0x3aa857, V(0.03, 0.8, 0), V(0, 0, -0.4));
  return b.build();
}
function jellet() {
  const b = new Builder();
  jellyParts(b, 0xb4f08a, 0xf2ffe4);
  return b.build();
}
// bosses
function king() {
  const b = new Builder();
  const P = 0x7a48c8, PD = 0x5a2fa0;
  b.add(sph(0.3, 24, 16), PD, V(0, 0.33, -0.4), V(-0.3, 0, 0), V(1, 0.88, 1.2));
  capeOn(b, 0xe0355a, 0xfff4e6, 0.42, -0.24, 0.9);
  b.add(sph(0.32, 28, 20), P, V(0, 0.48, 0.27));
  enemyFace(b, 0.5, 0.55, 1.05, 0.4);
  for (const k of [-1, 1]) b.add(sph(0.075, 14, 8), 0x3a2038, V(0.075 * k, 0.4, 0.6), V(0, 0.2 * k, 0.35 * k), V(1.35, 0.5, 0.5)); // moustache
  antennae(b, 0.7, 0.3, 0xffc23a);
  crownOn(b, 0.83, 0.24, 1.15);
  return b.build();
}
function shell() {
  const b = new Builder();
  snailParts(b, 0xb7a6f0, 0xffe9b8, 0x7d63d8);
  b.add(new RoundedBoxGeometry(0.58, 0.1, 0.58, 2, 0.03), 0xffc23a, V(0, 0.5, -0.16), V(0, 0.4, 0));
  b.add(new RoundedBoxGeometry(0.42, 0.09, 0.42, 2, 0.03), 0xffc23a, V(0.02, 0.86, -0.17), V(0, 0.9, 0));
  b.add(new RoundedBoxGeometry(0.24, 0.2, 0.24, 3, 0.05), 0xffe9b8, V(0, 1.1, -0.18), V(0, 0.2, 0));
  b.add(new THREE.SphereGeometry(0.245, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2.3), 0xc9d3e6, V(0, 0.4, 0.42)); // helmet
  b.add(sph(0.075, 12, 10), 0xff5c8a, V(0, 0.68, 0.4), V(0, 0, 0), V(0.8, 1.7, 1.3));
  return b.build();
}
function hive() {
  const b = new Builder();
  beeParts(b, 0xffb92c, 0x6b3a1c);
  b.add(new THREE.TorusGeometry(0.25, 0.085, 10, 26), 0xfff4e6, V(0, 0.36, 0.13), V(-0.15, 0, 0));
  crownOn(b, 0.79, 0.05, 1.05, 0x7fd8ff);
  return b.build();
}
function blob() {
  const b = new Builder();
  jellyParts(b, 0xff7fc0, 0xffe4f3);
  crownOn(b, 0.68, 0, 1.05, 0x7be07a);
  const c = [0xffe27a, 0x7fd8ff, 0xc8a2ff, 0x9be15d];
  for (let i = 0; i < 9; i++) {
    const a = 0.9 + (i / 9) * (Math.PI * 2 - 1.8);
    b.add(sph(0.05, 10, 8), c[i % 4], V(Math.sin(a) * 0.43, 0.13 + (i % 3) * 0.09, Math.cos(a) * 0.43));
  }
  return b.build();
}
function knight() {
  const b = new Builder();
  b.add(new THREE.SphereGeometry(0.42, 30, 16, 0, Math.PI * 2, 0, Math.PI / 2), 0xf0384f, V(0, 0.16, -0.12), V(0, 0, 0), V(1, 1.02, 1.1));
  b.add(new THREE.CylinderGeometry(0.42, 0.38, 0.1, 30), 0x2a1c28, V(0, 0.12, -0.12), V(0, 0, 0), V(1, 1, 1.1));
  b.add(new THREE.TorusGeometry(0.425, 0.014, 6, 30, Math.PI), 0x2a1c28, V(0, 0.16, -0.12), V(0, Math.PI / 2, 0), V(1.1, 1.02, 1));
  for (const [a, y] of [[0.8, 0.34], [2.3, 0.34], [1.55, 0.44], [-0.8, 0.34], [-2.3, 0.34], [-1.55, 0.44]] as const) {
    const r = 0.42 * Math.sqrt(1 - ((y - 0.16) / 0.43) ** 2);
    b.add(sph(0.075, 12, 8), 0x2a1c28, V(Math.sin(a) * r, y, -0.12 + Math.cos(a) * r * 1.1), V(0, a, 0), V(1, 1, 0.35));
  }
  b.add(sph(0.25, 24, 16), 0x3d2a3a, V(0, 0.36, 0.36));
  enemyFace(b, 0.34, 0.57, 0.9, 0.45);
  b.add(new THREE.SphereGeometry(0.272, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2.4), 0xd4dcec, V(0, 0.38, 0.35)); // helmet
  b.add(new THREE.TorusGeometry(0.262, 0.026, 6, 24), 0xffc23a, V(0, 0.45, 0.35), V(Math.PI / 2, 0, 0));
  for (let i = 0; i < 4; i++) b.add(sph(0.085 - i * 0.012, 12, 8), 0x4fc3ff, V(0, 0.68 + (i === 1 ? 0.05 : 0.02), 0.34 - i * 0.1)); // plume
  b.add(new THREE.CylinderGeometry(0.02, 0.03, 0.85, 8), 0xf6e2b8, V(0.4, 0.34, 0.3), V(Math.PI / 2 - 0.12, 0, 0)); // toothpick lance
  b.add(new THREE.ConeGeometry(0.055, 0.2, 10), 0xffc23a, V(0.4, 0.4, 0.8), V(Math.PI / 2 - 0.12, 0, 0));
  return b.build();
}
function queen() {
  const b = new Builder();
  const P = 0xc2459a, PD = 0x8e2c7c;
  b.add(sph(0.4, 28, 18), PD, V(0, 0.42, -0.5), V(-0.35, 0, 0), V(1, 0.95, 1.25));
  for (let i = 0; i < 3; i++) b.add(new THREE.TorusGeometry(0.385 - i * 0.05, 0.022, 6, 30), 0xffc23a, V(0, 0.44 + i * 0.03, -0.46 - i * 0.16), V(-0.35, 0, 0));
  b.add(sph(0.17, 16, 12), P, V(0, 0.36, -0.05));
  b.add(new THREE.TorusGeometry(0.27, 0.1, 12, 28), 0xfff4e6, V(0, 0.42, 0.08), V(-0.2, 0, 0));
  b.add(sph(0.32, 28, 20), P, V(0, 0.56, 0.27));
  enemyFace(b, 0.57, 0.55, 1.08, -0.3, 0xffb3d8);
  for (const k of [-1, 1]) b.add(new THREE.CapsuleGeometry(0.012, 0.06, 3, 6), INK, V(0.215 * k, 0.65, 0.52), V(0, 0, -0.9 * k)); // lashes
  antennae(b, 0.8, 0.3, 0xffe27a);
  crownOn(b, 0.92, 0.22, 1.35, 0x7fd8ff);
  b.add(sph(0.06, 12, 10), 0xff5c8a, V(0, 0.96, 0.45), V(0, 0, 0), V(1, 1.3, 0.6));
  return b.build();
}

export const ENEMY_MODELS: Record<EnemyKind, EnemyModel> = {
  ant: { body: ant(), legs: legsGeo(0x4b2c78), scale: 0.85, bar: 1.2 },
  runner: { body: runner(), legs: legsGeo(0x7a2c14), scale: 0.78, bar: 1.05 },
  swarm: { body: swarm(), legs: legsGeo(0x9a3f6c, 0.14, 0.8), scale: 0.56, bar: 0.8 },
  snail: { body: snail(), scale: 0.92, bar: 1.35 },
  bee: { body: bee(), wings: 1.1, hover: 0.34, scale: 0.82, bar: 1.5 },
  jelly: { body: jelly(), scale: 0.9, bar: 1.15, jelly: true },
  jellet: { body: jellet(), scale: 0.52, bar: 0.75, jelly: true },
  king: { body: king(), legs: legsGeo(0x3a2064), scale: 1.65, bar: 2.2 },
  shell: { body: shell(), scale: 1.6, bar: 2.35 },
  hive: { body: hive(), wings: 1.35, hover: 0.4, scale: 1.65, bar: 2.5 },
  blob: { body: blob(), scale: 1.8, bar: 2.1, jelly: true },
  knight: { body: knight(), legs: legsGeo(0x2a1c28, 0.3), scale: 1.7, bar: 1.9 },
  queen: { body: queen(), legs: legsGeo(0x5e1c52), scale: 1.75, bar: 2.6 },
};

// grade costume ------------------------------------------------------------------------
/** A little cape for legendary and mythic fairies; coloured through its material. */
export const capeGeo = (() => {
  const g = new THREE.CylinderGeometry(0.3, 0.56, 0.62, 24, 6, true, Math.PI * 0.62, Math.PI * 0.76);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i), a = Math.atan2(p.getX(i), p.getZ(i));
    const k = (0.31 - y) / 0.62; // 0 at the collar, 1 at the hem
    const f = 1 + Math.sin(a * 11) * 0.07 * k;
    p.setXYZ(i, p.getX(i) * f, y + Math.cos(a * 11) * 0.02 * k, p.getZ(i) * f);
  }
  g.computeVertexNormals();
  return g;
})();

// board pieces -----------------------------------------------------------------------
export const plateGeo = (() => {
  const prof = smoothProfile([[0.001, 0], [0.42, 0.0], [0.52, 0.03], [0.6, 0.085], [0.57, 0.095], [0.46, 0.05], [0.001, 0.045]]);
  return new THREE.LatheGeometry(prof, 48);
})();

export function cookieTilesGeo(points: THREE.Vector3[]) {
  const b = new Builder();
  points.forEach((p, i) => {
    const rot = ((i * 47) % 10) / 10 - 0.5;
    b.add(new RoundedBoxGeometry(0.74, 0.16, 0.74, 3, 0.07), 0xe4a85c, V(p.x, 0.06, p.z), V(0, rot * 0.25, 0));
    b.add(new RoundedBoxGeometry(0.66, 0.04, 0.66, 2, 0.02), 0xf2c27e, V(p.x, 0.14, p.z), V(0, rot * 0.25, 0));
    for (let k = 0; k < 3; k++) {
      const a = i * 1.7 + k * 2.1;
      b.add(sph(0.05, 10, 8), 0x5a2e22, V(p.x + Math.cos(a) * 0.2, 0.16, p.z + Math.sin(a) * 0.2), V(0, 0, 0), V(1, 0.55, 1));
    }
  });
  return b.build();
}

export function macaronGeo(color: number) {
  const b = new Builder();
  b.add(sph(0.5, 32, 16), color, V(0, 0.42, 0), V(0, 0, 0), V(1, 0.42, 1));
  b.add(new THREE.CylinderGeometry(0.46, 0.46, 0.14, 32), 0xfff4e6, V(0, 0.28, 0));
  b.add(sph(0.5, 32, 16), color, V(0, 0.14, 0), V(0, 0, 0), V(1, 0.3, 1));
  return b.build();
}

export function cupcakeGeo(top: number) {
  const b = new Builder();
  b.add(new THREE.CylinderGeometry(0.42, 0.32, 0.45, 24), 0xff9eb8, V(0, 0.22, 0));
  for (let i = 0; i < 3; i++) b.add(sph(0.42 - i * 0.11, 28, 16), top, V(0, 0.5 + i * 0.17, 0), V(0, 0, 0), V(1, 0.6, 1));
  b.add(sph(0.09, 16, 12), 0xe8203a, V(0, 0.98, 0));
  for (let i = 0; i < 16; i++) {
    const a = i * 2.4, y = 0.52 + (i % 4) * 0.08, rr = 0.36 - (i % 4) * 0.07;
    const cols = [0xffffff, 0x7fe0c4, 0xffd94a, 0x58b4ff];
    b.add(new THREE.CapsuleGeometry(0.018, 0.05, 2, 6), cols[i % 4], V(Math.sin(a) * rr, y, Math.cos(a) * rr), V(1, a, 0.5));
  }
  return b.build();
}

/** Tiered cake stand the fairies pose on in the lobby. */
export function standGeo() {
  const b = new Builder();
  const plate = (y: number, r: number, c: number) => {
    b.add(new THREE.CylinderGeometry(r, r * 0.95, 0.12, 64), c, V(0, y, 0));
    for (let i = 0, n = Math.round(r * 13); i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      b.add(sph(0.12, 12, 8), 0xffffff, V(Math.sin(a) * r, y - 0.04, Math.cos(a) * r), V(0, a, 0), V(1, 1, 0.7));
    }
  };
  b.add(new THREE.CylinderGeometry(0.5, 1.1, 0.42, 40), 0xfff4ea, V(0, 0.2, 0));
  plate(0.5, 2.55, 0xffd3df);
  b.add(new THREE.CylinderGeometry(1.35, 1.4, 0.62, 56), 0xfffaf4, V(0, 0.87, -0.55)); // cream tier
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    b.add(sph(0.16, 14, 10), i % 2 ? 0xffb3c9 : 0xffffff, V(Math.sin(a) * 1.35, 0.62, -0.55 + Math.cos(a) * 1.35));
    b.add(sph(0.11, 12, 8), 0xffffff, V(Math.sin(a) * 1.28, 1.19, -0.55 + Math.cos(a) * 1.28));
  }
  return b.build();
}
export function lollipopGeo(c1: number, c2: number) {
  const b = new Builder();
  b.add(new THREE.CylinderGeometry(0.045, 0.045, 1.5, 10), 0xffffff, V(0, 0.7, 0));
  b.add(new THREE.CylinderGeometry(0.5, 0.5, 0.16, 40), c1, V(0, 1.75, 0), V(Math.PI / 2, 0, 0));
  for (const k of [-1, 1]) for (const r of [0.38, 0.24, 0.1]) b.add(new THREE.TorusGeometry(r, 0.045, 8, 32), c2, V(0, 1.75, 0.075 * k));
  return b.build();
}
export function jarGeo(lid: number, candies: number[]) {
  const b = new Builder();
  b.add(new THREE.CylinderGeometry(0.62, 0.62, 0.12, 32), 0xffffff, V(0, 0.06, 0));
  for (let i = 0; i < 42; i++) {
    const a = i * 2.39996, r = 0.5 * Math.sqrt(((i * 7) % 42) / 42);
    b.add(sph(0.15, 12, 8), candies[i % candies.length], V(Math.sin(a) * r, 0.24 + (i / 42) * 0.85, Math.cos(a) * r));
  }
  b.add(new THREE.CylinderGeometry(0.64, 0.64, 0.22, 32), lid, V(0, 1.42, 0));
  b.add(sph(0.14, 16, 12), lid, V(0, 1.62, 0));
  return b.build();
}

export function nestGeo() {
  const b = new Builder();
  b.add(sph(0.75, 32, 20), 0xd8935a, V(0, 0, 0), V(0, 0, 0), V(1, 0.55, 1));
  b.add(sph(0.3, 24, 16), 0x2a1418, V(0.18, 0.18, 0.4), V(0, 0.4, 0), V(1, 0.8, 0.4));
  for (let i = 0; i < 9; i++) {
    const a = i * 0.7;
    b.add(sph(0.08, 8, 6), 0xc27e46, V(Math.cos(a) * 0.6, 0.12, Math.sin(a) * 0.6));
  }
  return b.build();
}

// ---- cosmetics: skins (vertex-colour remaps) ------------------------------------------------
function remap(src: THREE.BufferGeometry, map: [number, number][]) {
  const g = src.clone();
  const col = g.getAttribute('color') as THREE.BufferAttribute;
  const pairs = map.map(([a, b]) => [new THREE.Color(a), new THREE.Color(b)] as const);
  for (let i = 0; i < col.count; i++) {
    const r = col.getX(i), gg = col.getY(i), bb = col.getZ(i);
    for (const [a, b] of pairs)
      if (Math.abs(a.r - r) < 0.004 && Math.abs(a.g - gg) < 0.004 && Math.abs(a.b - bb) < 0.004) {
        col.setXYZ(i, b.r, b.g, b.b);
        break;
      }
  }
  col.needsUpdate = true;
  return g;
}
export const SKIN_MAPS: Record<string, [number, [number, number][]]> = {
  snow: [0, [[0xff4d6d, 0xfff1ee], [0xffe9a0, 0xff4d6d], [0xd8345a, 0xf2c2cb]]],
  goldberry: [0, [[0xff4d6d, 0xffcf4a], [0xffe9a0, 0xfff6c8], [0xd8345a, 0xe0a420], [0x4cc46a, 0xfff1a8]]],
  lime: [1, [[0xffd84a, 0x9be15d], [0xffcc2e, 0x7fcf3f], [0xe8b020, 0x5aa838]]],
  goldlemon: [1, [[0xffd84a, 0xffcf4a], [0xffcc2e, 0xffb020], [0xe8b020, 0xd98a14], [0x5ccf72, 0xfff1a8]]],
  soda: [2, [[0xa6ecd4, 0xb2cdff], [0x4a2a1f, 0x6b4fd8]]],
  goldmint: [2, [[0xa6ecd4, 0xffdc6a], [0x4a2a1f, 0xfff6c8], [0xe2a560, 0xc98a2a]]],
  matcha: [3, [[0x7a4330, 0x8fbf6a], [0x5e331f, 0x5f8f45], [0xe8203a, 0xff8fab]]],
  goldcake: [3, [[0x7a4330, 0xffc93c], [0x5e331f, 0xd98a14], [0xe8203a, 0xff5c7a], [0xfff4e6, 0xfffbe8]]],
};
const skinCache = new Map<string, THREE.BufferGeometry>();
export function famGeo(fam: number, skin: string | null) {
  if (!skin || !SKIN_MAPS[skin] || SKIN_MAPS[skin][0] !== fam) return famGeos[fam];
  let g = skinCache.get(skin);
  if (!g) skinCache.set(skin, (g = remap(famGeos[fam], SKIN_MAPS[skin][1])));
  return g;
}

// ---- cosmetics: outfits (hats), origin = top of the head --------------------------------------
export function hatGeo(id: string) {
  const b = new Builder();
  if (id === 'ribbon') {
    for (const s of [-1, 1]) b.add(sph(0.13, 18, 12), 0xff6f91, V(0.13 * s, 0.02, 0), V(0, 0, 0.5 * s), V(1.2, 0.75, 0.45));
    b.add(sph(0.06, 12, 10), 0xe04a72, V(0, 0.02, 0.02));
  } else if (id === 'beret') {
    b.add(sph(0.3, 28, 16), 0xe04a5a, V(0, 0.04, 0), V(0, 0, 0.18), V(1, 0.32, 1));
    b.add(new THREE.CylinderGeometry(0.02, 0.03, 0.08, 8), 0xb8303f, V(0.02, 0.15, 0));
  } else if (id === 'cat') {
    for (const s of [-1, 1]) {
      b.add(new THREE.ConeGeometry(0.13, 0.27, 4), 0x6b4a5a, V(0.2 * s, 0.04, 0), V(0, Math.PI / 4, 0.34 * s));
      b.add(new THREE.ConeGeometry(0.075, 0.17, 4), 0xff8fb3, V(0.2 * s, 0.02, 0.045), V(0, Math.PI / 4, 0.34 * s));
    }
  } else if (id === 'santa') {
    b.add(new THREE.TorusGeometry(0.2, 0.06, 10, 28), 0xffffff, V(0, 0, 0), V(Math.PI / 2, 0, 0));
    b.add(new THREE.ConeGeometry(0.2, 0.38, 24), 0xe8203a, V(0.04, 0.2, -0.02), V(0, 0, -0.35));
    b.add(sph(0.065, 14, 10), 0xffffff, V(0.15, 0.36, -0.03));
  } else if (id === 'flower') {
    const cols = [0xff8fab, 0xfff1a8, 0xffffff, 0xc8a2ff, 0xa8ecd4];
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      b.add(sph(0.06, 12, 8), cols[i % cols.length], V(Math.sin(a) * 0.22, 0.02, Math.cos(a) * 0.22), V(0, 0, 0), V(1, 0.7, 1));
      b.add(sph(0.025, 8, 6), 0xffc93c, V(Math.sin(a) * 0.22, 0.06, Math.cos(a) * 0.22));
    }
    b.add(new THREE.TorusGeometry(0.22, 0.018, 6, 30), 0x5ccf72, V(0, 0, 0), V(Math.PI / 2, 0, 0));
  } else if (id === 'witch') {
    b.add(new THREE.CylinderGeometry(0.34, 0.34, 0.03, 32), 0x5b3a8c, V(0, 0, 0));
    b.add(new THREE.ConeGeometry(0.19, 0.46, 24), 0x6b45a8, V(0.03, 0.24, 0), V(0, 0, -0.25));
    b.add(new THREE.CylinderGeometry(0.19, 0.2, 0.06, 24), 0xffc93c, V(0, 0.05, 0));
  } else if (id === 'bunny') {
    for (const s of [-1, 1]) {
      b.add(sph(0.1, 16, 12), 0xffffff, V(0.13 * s, 0.24, 0), V(0, 0, -0.2 * s), V(0.75, 2.5, 0.5));
      b.add(sph(0.06, 14, 10), 0xffa9c4, V(0.132 * s, 0.24, 0.035), V(0, 0, -0.2 * s), V(0.75, 2.8, 0.4));
    }
  } else if (id === 'chef') {
    b.add(new THREE.CylinderGeometry(0.2, 0.19, 0.17, 24), 0xffffff, V(0, 0.06, 0));
    b.add(new THREE.TorusGeometry(0.197, 0.02, 6, 24), 0xff8fab, V(0, 0.03, 0), V(Math.PI / 2, 0, 0));
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      b.add(sph(0.13, 16, 12), 0xffffff, V(Math.sin(a) * 0.13, 0.2, Math.cos(a) * 0.13));
    }
    b.add(sph(0.16, 16, 12), 0xffffff, V(0, 0.26, 0));
  } else if (id === 'halo') {
    b.add(new THREE.TorusGeometry(0.2, 0.034, 10, 32), 0xffe27a, V(0, 0.24, 0), V(Math.PI / 2 - 0.2, 0, 0));
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      b.add(sph(0.035, 10, 8), 0xffffff, V(Math.sin(a) * 0.2, 0.24 + Math.cos(a) * 0.04, Math.cos(a) * 0.2));
    }
  }
  return b.build();
}
/** Where hats sit on each family's head (y) */
export const HEAD_TOP = [0.88, 0.86, 1.02, 0.62];
