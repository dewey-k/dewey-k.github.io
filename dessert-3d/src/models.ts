// Procedural "vinyl toy" models. Each character is merged into one vertex-coloured
// geometry (one draw call) plus a few separately animated parts (wings, legs, crown).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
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

// ant enemy -------------------------------------------------------------------------
export const antBodyGeo = (() => {
  const b = new Builder();
  const P = 0x8a5ad0, PD = 0x6c40b0;
  b.add(sph(0.3, 28, 20), PD, V(0, 0.33, -0.4), V(-0.3, 0, 0), V(1, 0.88, 1.2));
  b.add(sph(0.15, 18, 12), P, V(0, 0.3, -0.06));
  b.add(sph(0.3, 32, 24), P, V(0, 0.44, 0.27));
  b.add(new THREE.CylinderGeometry(0.306, 0.306, 0.12, 32, 1, true), 0x2a1830, V(0, 0.47, 0.27));
  for (const s of [-1, 1]) {
    b.add(sph(0.075, 16, 12), 0xffffff, V(0.12 * s, 0.48, 0.53), V(0, 0.3 * s, 0), V(1, 1.05, 0.55));
    b.add(sph(0.04, 12, 10), INK, V(0.115 * s, 0.47, 0.57), V(0, 0, 0), V(1, 1.1, 0.5));
    b.add(sph(0.014, 8, 6), 0xffffff, V(0.1 * s + 0.01, 0.49, 0.6));
    const curve = new THREE.CatmullRomCurve3([V(0.08 * s, 0.68, 0.3), V(0.16 * s, 0.86, 0.36), V(0.24 * s, 0.92, 0.5)]);
    b.add(new THREE.TubeGeometry(curve, 10, 0.016, 6), 0x2a1830, V(0, 0, 0));
    b.add(sph(0.05, 12, 10), 0xff8fc8, V(0.24 * s, 0.92, 0.5));
    b.add(sph(0.06, 12, 8), 0xff8fab, V(0.21 * s, 0.37, 0.5), V(0, 0.5 * s, 0), V(1, 0.6, 0.3));
  }
  b.add(new THREE.TorusGeometry(0.045, 0.014, 6, 12, Math.PI), INK, V(0, 0.37, 0.565), V(0, 0, Math.PI));
  b.add(new RoundedBoxGeometry(0.3, 0.3, 0.3, 3, 0.05), 0xffffff, V(0, 0.72, -0.36), V(0.3, 0.5, 0.1));
  b.add(new RoundedBoxGeometry(0.31, 0.06, 0.31, 2, 0.02), 0xffd6e2, V(0, 0.86, -0.38), V(0.3, 0.5, 0.1));
  return b.build();
})();

export const antLegGeo = (() => {
  const b = new Builder();
  for (const s of [-1, 1])
    for (let i = 0; i < 3; i++) {
      const z = -0.16 + i * 0.12;
      b.add(new THREE.CapsuleGeometry(0.022, 0.26, 3, 6), 0x4b2c78, V(0.18 * s, 0.16, z), V(0, 0, 1.0 * s));
    }
  return b.build();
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
  }
  return b.build();
}
/** Where hats sit on each family's head (y) */
export const HEAD_TOP = [0.88, 0.86, 1.02, 0.62];
