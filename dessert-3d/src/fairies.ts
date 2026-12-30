// The dessert fairies: small mochi creatures that visibly grow up.
// 1 bare baby · 2 dessert outfit · 3 bow, cape and a big utensil · 4 crown and wings · 5 riding a cloud
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { Builder, INK, V, sph } from './toon';

interface Pal { base: number; main: number; dark: number; dot: number; rim: number; leaf: number; extra: number; gold?: boolean }
const PALS: Pal[] = [
  { base: 0xffd3d8, main: 0xff6f86, dark: 0xe9506b, dot: 0xffe9a8, rim: 0xfffaf2, leaf: 0x7fcf7a, extra: 0xffffff },
  { base: 0xfff0ad, main: 0xffd53e, dark: 0xf5b92a, dot: 0xfff6cf, rim: 0xfffbe6, leaf: 0x8fd672, extra: 0xffffff },
  { base: 0xd6f6ea, main: 0x8fe3ca, dark: 0x62cbae, dot: 0x6b4636, rim: 0xb9f0df, leaf: 0xeebb7c, extra: 0xd79a55 },
  { base: 0xf0d6ba, main: 0x8d5a42, dark: 0x6f4331, dot: 0xffffff, rim: 0xa9735a, leaf: 0x7fcf7a, extra: 0xfff6e6 },
];
export const SKINS: Record<string, [number, Partial<Pal>]> = {
  snow: [0, { base: 0xffffff, main: 0xfff6f4, dark: 0xf7cdd4, dot: 0xff7f95, rim: 0xffd9df }],
  // Gold skins keep each family's own colour, richer than usual, and wear the gold as trim: the board must read at a glance.
  goldberry: [0, { base: 0xffc2cc, main: 0xe8304f, dark: 0xc21f3d, dot: 0xffd65c, rim: 0xffc93a, leaf: 0xffc93a, gold: true }],
  lime: [1, { base: 0xe9f8c0, main: 0xa8e05f, dark: 0x86c846, dot: 0xf3ffd8, rim: 0xf9ffe9 }],
  goldlemon: [1, { base: 0xfffbc4, main: 0xffee4a, dark: 0xf2a81d, dot: 0xfff6cf, rim: 0xffb52e, leaf: 0x5fc04a, gold: true }],
  soda: [2, { base: 0xdfe9ff, main: 0xa6c5ff, dark: 0x7fa6f2, dot: 0x7a62d8, rim: 0xcfdfff }],
  goldmint: [2, { base: 0xbdf3e2, main: 0x2fc4a0, dark: 0x1fa083, dot: 0xffd65c, rim: 0xffc93a, leaf: 0xffc93a, extra: 0xe09a1e, gold: true }],
  matcha: [3, { base: 0xf0dcb4, main: 0x7fa548, dark: 0x628537, rim: 0xb9d695, extra: 0xdfeab8 }],
  goldcake: [3, { base: 0xe6bf9a, main: 0x5b2f20, dark: 0x452116, rim: 0xffc93a, leaf: 0xffc93a, extra: 0xffd65c, gold: true }],
};

const PROFILE = new THREE.SplineCurve(
  ([[0.001, 0.02], [0.26, 0.03], [0.415, 0.13], [0.45, 0.31], [0.42, 0.52], [0.31, 0.71], [0.15, 0.805], [0.001, 0.825]] as const).map(([x, y]) => new THREE.Vector2(x, y)),
).getPoints(18);
/** Body radius at a height. */
function rad(y: number) {
  for (let i = 0; i < PROFILE.length - 1; i++) {
    const a = PROFILE[i], c = PROFILE[i + 1];
    if (y >= a.y && y <= c.y) return a.x + ((y - a.y) / (c.y - a.y || 1)) * (c.x - a.x);
  }
  return 0.01;
}
const bodyGeo = new THREE.LatheGeometry(PROFILE, 30);
const onBody = (x: number, y: number, out = 0) => {
  const z = Math.sqrt(Math.max(0, rad(y) ** 2 - x * x));
  return { p: V(x, y, z + out), ry: Math.atan2(x, Math.max(0.05, z)) };
};

/** Dot eyes, blushing cheeks and a tiny mouth. Each family has its own expression. */
function face(b: Builder, fam: number) {
  const ey = 0.42;
  const arc = (x: number, y: number, r: number, up: boolean, w = 0.014) => {
    const s = onBody(x, y, 0.004);
    b.dot(new THREE.TorusGeometry(r, w, 5, 10, Math.PI), INK, s.p, V(0, s.ry, up ? 0 : Math.PI));
  };
  for (const s of [-1, 1]) {
    const e = onBody(0.165 * s, ey, -0.004);
    if (fam === 2) arc(0.165 * s, ey + 0.012, 0.047, false, 0.016); // sleepy, content
    else if (fam === 1 && s === 1) arc(0.165, ey - 0.012, 0.047, true, 0.016); // wink
    else {
      b.dot(sph(0.056, 18, 14), INK, e.p, V(0, e.ry, 0), V(0.92, 1.16, 0.4));
      const h = onBody(0.165 * s + 0.016, ey + 0.026, 0.018);
      b.dot(sph(0.019, 10, 8), 0xffffff, h.p, V(0, 0, 0), V(1, 1, 0.6));
    }
    const c = onBody(0.285 * s, ey - 0.088, -0.006);
    b.dot(sph(0.066, 16, 10), 0xff9fae, c.p, V(0, c.ry, 0), V(1, 0.6, 0.22));
    if (fam === 3) {
      const w = onBody(0.165 * s, ey + 0.105, 0.002); // earnest little brows
      b.dot(new THREE.CapsuleGeometry(0.012, 0.05, 1, 5), INK, w.p, V(0, w.ry, Math.PI / 2 - 0.3 * s));
    }
  }
  if (fam === 0) {
    const m = onBody(0, ey - 0.072, -0.004); // delighted open mouth
    b.dot(sph(0.04, 14, 10), 0xb5404f, m.p, V(0, 0, 0), V(1, 0.95, 0.35));
    b.dot(sph(0.024, 12, 8), 0xff9aa6, V(0, m.p.y - 0.016, m.p.z + 0.007), V(0, 0, 0), V(1, 0.7, 0.4));
  } else if (fam === 3) arc(0, ey - 0.066, 0.028, false, 0.011);
  else for (const s of [-1, 1]) arc(0.026 * s, ey - 0.062, 0.026, false, 0.011); // cat mouth
}

function limbs(b: Builder, c: number, holding: boolean) {
  for (const s of [-1, 1]) {
    b.add(sph(0.095, 16, 12), c, V(0.17 * s, 0.035, 0.1), V(0, 0, 0), V(1, 0.75, 1.15));
    const up = holding && s === 1;
    b.add(sph(0.075, 16, 12), c, V(0.42 * s, up ? 0.33 : 0.27, 0.17), V(0, 0, (up ? 1.1 : 0.5) * s), V(0.85, 1.3, 0.9));
  }
}
const leaf = (b: Builder, c: number, p: THREE.Vector3, rot: THREE.Vector3, s = 1) => b.add(sph(0.1, 16, 10), c, p, rot, V(0.75 * s, 0.26 * s, 1.5 * s));

/** Hood: a slightly bigger shell set back, so the face shows through a round window. */
function hood(b: Builder, main: number, rim: number) {
  b.add(sph(0.475, 38, 26), main, V(0, 0.475, -0.085), V(0, 0, 0), V(1.03, 0.95, 1));
  b.add(new THREE.TorusGeometry(0.335, 0.036, 8, 30), rim, V(0, 0.405, 0.252), V(-0.06, 0, 0), V(1.08, 0.93, 1));
}
const HC = V(0, 0.475, -0.085);
/** Points on the hood that stay clear of the face. */
function onHood(n: number, f: (p: THREE.Vector3, dir: THREE.Vector3, i: number) => void) {
  for (let i = 0; i < n; i++) {
    const y = 1 - ((i + 0.5) / n) * 1.55, th = i * 2.39996, r = Math.sqrt(1 - y * y);
    const d = V(Math.sin(th) * r, y, Math.cos(th) * r);
    if (d.z > 0.52 && d.y < 0.68) continue;
    if (d.y > 0.86) continue;
    f(V(d.x * 0.489, d.y * 0.451, d.z * 0.475).add(HC), d, i);
  }
}

// Each family: [baby topper, dessert outfit]. `hat` leaves room on the head for a bought hat.
const LOOKS: { baby(b: Builder, p: Pal): void; outfit(b: Builder, p: Pal, hat: boolean): void }[] = [
  {
    baby(b, p) {
      b.add(new THREE.CapsuleGeometry(0.02, 0.07, 2, 8), p.leaf, V(0, 0.86, 0)); // a two-leaf sprout, like a seedling
      for (const s of [-1, 1]) b.add(sph(0.1, 16, 10), p.leaf, V(0.095 * s, 0.95, 0.01), V(0, 0, 0.55 * s), V(1.15, 0.6, 0.4));
    },
    outfit(b, p, hat) {
      hood(b, p.main, p.rim);
      onHood(44, (at, d) => b.dot(sph(0.023, 8, 6), p.dot, at, V(0, Math.atan2(d.x, d.z), 0), V(0.8, 1.35, 0.8)));
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + 0.3;
        leaf(b, p.leaf, V(Math.sin(a) * 0.15, 0.9, -0.085 + Math.cos(a) * 0.15), V(0.42, a, 0), 1.25);
      }
      if (!hat) b.add(new THREE.CapsuleGeometry(0.03, 0.1, 4, 10), p.leaf, V(0.02, 0.99, -0.085), V(0, 0, -0.3));
    },
  },
  {
    baby(b, p) {
      b.add(new THREE.CapsuleGeometry(0.02, 0.07, 2, 8), p.dark, V(0, 0.86, 0));
      b.add(sph(0.1, 16, 10), p.leaf, V(0.1, 0.92, 0.01), V(0, 0, 0.3), V(1.3, 0.62, 0.4));
    },
    outfit(b, p, hat) {
      hood(b, p.main, p.rim);
      for (const s of [-1, 1]) b.add(sph(0.13, 18, 12), p.main, V(0.5 * s, 0.5, -0.085), V(0, 0, 0), V(1.25, 0.8, 0.8)); // the two lemon tips
      onHood(26, (at, d) => b.dot(sph(0.02, 8, 6), p.dark, at, V(0, Math.atan2(d.x, d.z), 0), V(1, 1, 0.8)));
      if (hat) return;
      // a lemon slice worn like a beret
      b.add(new THREE.CylinderGeometry(0.25, 0.25, 0.07, 36), p.main, V(0.09, 0.93, 0), V(0.5, 0, -0.32));
      b.dot(new THREE.CylinderGeometry(0.215, 0.215, 0.08, 36), p.rim, V(0.09, 0.93, 0), V(0.5, 0, -0.32));
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.5, 0, -0.32, 'YXZ'));
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2, o = V(Math.sin(a) * 0.115, 0.038, Math.cos(a) * 0.115).applyQuaternion(q);
        const e = new THREE.Euler().setFromQuaternion(q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), a)), 'YXZ');
        b.dot(sph(0.05, 10, 8), p.main, V(0.09, 0.93, 0).add(o), V(e.x, e.y, e.z), V(0.8, 0.28, 1.5));
      }
      leaf(b, p.leaf, V(-0.13, 0.95, 0.02), V(0.2, -1.1, -0.35), 1.1);
    },
  },
  {
    baby(b, p) {
      b.add(sph(0.11, 16, 12), p.base, V(0, 0.83, 0), V(0, 0, 0), V(1.1, 0.8, 1.1));
      b.add(new THREE.ConeGeometry(0.07, 0.14, 16), p.base, V(0.025, 0.93, 0), V(0, 0, -0.45));
    },
    outfit(b, p, hat) {
      // waffle-cone trousers
      const cone = [[0.24, 0.0], [0.3, 0.02], [0.43, 0.12], [0.485, 0.25], [0.49, 0.29], [0.44, 0.3]].map(([x, y]) => new THREE.Vector2(x, y));
      b.add(new THREE.LatheGeometry(cone, 28), p.leaf, V(0, 0, 0));
      for (let i = 0; i < 16; i++) for (const k of [-1, 1]) {
        const a = (i / 16) * Math.PI * 2;
        b.dot(new THREE.CapsuleGeometry(0.009, 0.2, 1, 5), p.extra, V(Math.sin(a) * 0.462, 0.185, Math.cos(a) * 0.462), V(0.36, a, 0.6 * k));
      }
      // a scoop on the head, dripping over the brow
      b.add(sph(0.4, 34, 22), p.main, V(0, 0.72, -0.05), V(0, 0, 0), V(1.08, 0.62, 1.04));
      for (let i = 0; i < 13; i++) {
        const a = (i / 13) * Math.PI * 2, front = Math.cos(a) > 0.5;
        b.add(sph(0.095, 10, 7), p.main, V(Math.sin(a) * 0.38, front ? 0.64 : 0.57 - (i % 3) * 0.04, -0.05 + Math.cos(a) * 0.37), V(0, 0, 0), V(1, front ? 0.8 : 1.25, 0.9));
      }
      for (let i = 0; i < 22; i++) {
        const y = 0.95 - (i / 22) * 0.85, th = i * 2.39996 + 0.5, r = Math.sqrt(1 - y * y);
        b.dot(new THREE.BoxGeometry(0.05, 0.03, 0.05), p.dot, V(Math.sin(th) * r * 0.436, 0.72 + y * 0.252, -0.05 + Math.cos(th) * r * 0.42), V(0.3, th, 0.4));
      }
      if (hat) return;
      b.add(sph(0.2, 22, 14), p.main, V(0, 0.98, -0.04), V(0, 0, 0), V(1.1, 0.68, 1.1));
      b.add(new THREE.ConeGeometry(0.11, 0.2, 18), p.main, V(0.03, 1.12, -0.04), V(0, 0, -0.35));
    },
  },
  {
    baby(b, p) {
      b.add(sph(0.12, 18, 12), p.extra, V(0, 0.83, 0), V(0, 0, 0), V(1.15, 0.6, 1.15));
      b.add(sph(0.06, 14, 10), p.extra, V(0.01, 0.9, 0));
    },
    outfit(b, p, hat) {
      // chocolate glaze poured over the head
      b.add(sph(0.41, 36, 22), p.main, V(0, 0.61, -0.045), V(0, 0, 0), V(1.09, 0.72, 1.06));
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * Math.PI * 2, front = Math.cos(a) > 0.55, len = front ? 0.03 : 0.07 + ((i * 5) % 4) * 0.045;
        b.add(new THREE.CapsuleGeometry(0.07, len, 3, 9), p.main, V(Math.sin(a) * 0.405, front ? 0.575 : 0.52 - len / 2, -0.045 + Math.cos(a) * 0.39));
      }
      const cols = [0xff9fb3, 0xffe27a, 0x9be8d0, 0xffffff];
      for (let i = 0; i < 16; i++) {
        const y = 0.8 - (i / 16) * 0.62, th = i * 2.39996 + 0.9, r = Math.sqrt(1 - y * y);
        b.dot(new THREE.CapsuleGeometry(0.015, 0.045, 1, 5), cols[i % 4], V(Math.sin(th) * r * 0.452, 0.61 + y * 0.3, -0.045 + Math.cos(th) * r * 0.44), V(1.1, th, i));
      }
      // cupcake paper
      const paper = [[0.27, 0.0], [0.33, 0.02], [0.44, 0.13], [0.485, 0.24], [0.44, 0.25]].map(([x, y]) => new THREE.Vector2(x, y));
      b.add(new THREE.LatheGeometry(paper, 28), 0xff9fb3, V(0, 0, 0));
      for (let i = 0; i < 20; i++) {
        const a = (i / 20) * Math.PI * 2;
        b.dot(new THREE.CapsuleGeometry(0.012, 0.13, 1, 5), 0xffd0da, V(Math.sin(a) * 0.45, 0.16, Math.cos(a) * 0.45), V(0.42, a, 0));
      }
      if (hat) return;
      b.add(sph(0.2, 22, 14), p.extra, V(0, 0.91, -0.04), V(0, 0, 0), V(1.15, 0.55, 1.15));
      b.add(sph(0.13, 20, 12), p.extra, V(0, 1.0, -0.04), V(0, 0, 0), V(1.1, 0.6, 1.1));
      b.add(sph(0.095, 18, 14), 0xf2556b, V(0, 1.1, -0.03));
      b.dot(sph(0.022, 8, 6), 0xffffff, V(-0.03, 1.14, 0.05));
      b.add(new THREE.CapsuleGeometry(0.012, 0.12, 1, 5), p.leaf, V(0.04, 1.22, -0.03), V(0, 0, -0.45));
    },
  },
];

/** Oversized cutlery: every family swings something different, so stage 3 has its own outline. */
function utensil(b: Builder, fam: number, p: Pal, grade: number) {
  const metal = grade === 4 ? 0xff9fdc : grade === 3 ? 0xffd040 : 0xf1f4fb, wood = grade >= 3 ? 0xfff6e0 : 0xe9b988;
  const x = 0.56, z = 0.2, tilt = V(0, 0, -0.16);
  const at = (y: number, dx = 0) => V(x + y * 0.16 + dx, y, z);
  b.add(new THREE.CapsuleGeometry(0.032, 0.62, 2, 8), wood, at(0.4), tilt);
  if (fam === 0) {
    b.add(new RoundedBoxGeometry(0.28, 0.11, 0.07, 3, 0.03), metal, at(0.82), tilt); // fork
    for (const k of [-1, 0, 1]) b.add(new THREE.CapsuleGeometry(0.03, 0.2, 2, 8), metal, at(0.98, 0.1 * k), tilt);
  } else if (fam === 1) {
    b.add(new THREE.CylinderGeometry(0.21, 0.21, 0.09, 32), p.main, at(0.95), V(Math.PI / 2, 0, 0)); // lemon-slice lollipop
    b.dot(new THREE.CylinderGeometry(0.175, 0.175, 0.1, 32), p.rim, at(0.95), V(Math.PI / 2, 0, 0));
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2, c = at(0.95);
      b.dot(sph(0.045, 10, 8), p.main, V(c.x + Math.sin(a) * 0.095, c.y + Math.cos(a) * 0.095, c.z + 0.05), V(0, 0, -a), V(0.85, 1.4, 0.3));
    }
  } else if (fam === 2) {
    b.add(new RoundedBoxGeometry(0.25, 0.42, 0.14, 5, 0.1), grade >= 3 ? metal : 0x9fd8ff, at(0.95), tilt); // ice pop
    for (const k of [-1, 1]) b.dot(new THREE.CapsuleGeometry(0.018, 0.2, 1, 5), 0xffffff, V(at(0.96, 0.055 * k).x, 0.96, z + 0.068), tilt);
  } else {
    b.add(sph(0.05, 12, 8), metal, at(0.76)); // whisk
    for (let i = 0; i < 4; i++) b.add(new THREE.TorusGeometry(0.13, 0.016, 5, 18), metal, at(0.95), V(0, (i / 4) * Math.PI, -0.16), V(1, 1.45, 1));
  }
}
function capeGeo() {
  const g = new THREE.CylinderGeometry(0.34, 0.66, 0.6, 30, 5, true, Math.PI * 0.56, Math.PI * 0.88);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i), a = Math.atan2(p.getX(i), p.getZ(i)), k = (0.3 - y) / 0.6, f = 1 + Math.sin(a * 9) * 0.06 * k;
    p.setXYZ(i, p.getX(i) * f, y, p.getZ(i) * f);
  }
  g.computeVertexNormals();
  return g;
}
const cape = capeGeo();
function starShape(R: number, r: number, depth: number) {
  const sh = new THREE.Shape();
  for (let k = 0; k < 10; k++) {
    const a = Math.PI / 2 + (k * Math.PI) / 5, q = k % 2 ? r : R;
    if (k) sh.lineTo(Math.cos(a) * q, Math.sin(a) * q);
    else sh.moveTo(Math.cos(a) * q, Math.sin(a) * q);
  }
  return new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: true, bevelSize: 0.018, bevelThickness: 0.015, bevelSegments: 2 }).center();
}
const CLOTH = [0, 0x7cc4ff, 0xb48cff, 0xff6b6b, 0xff8fd8];

function build(fam: number, grade: number, skin: string | null, hat: boolean) {
  const b = new Builder();
  const p: Pal = { ...PALS[fam], ...(skin && SKINS[skin]?.[0] === fam ? SKINS[skin][1] : {}) };
  b.add(bodyGeo, p.base, V(0, 0, 0));
  face(b, fam);
  limbs(b, p.base, grade >= 2);
  // a gold star brooch on the side of the head marks the premium skins at every grade
  if (p.gold) b.add(starShape(0.13, 0.065, 0.05), 0xffc93a, V(-0.36, grade ? 0.74 : 0.66, grade ? 0.24 : 0.2), V(-0.35, -0.75, 0.2));
  if (grade === 0) {
    if (!hat) LOOKS[fam].baby(b, p);
    return b.build();
  }
  LOOKS[fam].outfit(b, p, hat);
  const c = CLOTH[grade];
  if (grade === 1) {
    b.add(sph(0.085, 16, 12), c, V(0, 0.225, 0.455), V(0, 0, 0), V(1, 0.9, 0.6)); // a round bib button
  } else {
    for (const s of [-1, 1]) b.add(sph(0.1, 16, 12), c, V(0.105 * s, 0.205, 0.47), V(0, 0, 0.35 * s), V(1.15, 0.78, 0.5)); // bow tie
    b.add(sph(0.045, 12, 10), grade >= 3 ? 0xffd040 : 0xffffff, V(0, 0.205, 0.5));
    b.add(cape, c, V(0, 0.33, -0.05));
    utensil(b, fam, p, grade);
  }
  return b.build();
}

const cache = new Map<string, THREE.BufferGeometry>();
export function fairyGeo(fam: number, grade: number, skin: string | null, hat: boolean) {
  const k = `${fam}|${grade}|${skin ?? ''}|${hat ? 1 : 0}`;
  let g = cache.get(k);
  if (!g) cache.set(k, (g = build(fam, grade, skin, hat)));
  return g;
}
/** Where a hat or crown sits (y). */
export const headTop = (fam: number, grade: number, hat: boolean) => (grade === 0 ? 0.8 : hat ? [0.93, 0.91, 0.94, 0.88][fam] : [0.95, 1.0, 1.12, 1.12][fam]);

export const crownGeo = (gold: number, gem: number) => {
  const b = new Builder();
  b.add(new THREE.CylinderGeometry(0.17, 0.155, 0.1, 26), gold, V(0, 0.02, 0));
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    b.add(new THREE.ConeGeometry(0.062, 0.15, 12), gold, V(Math.sin(a) * 0.135, 0.12, Math.cos(a) * 0.135));
    b.add(sph(0.036, 10, 8), gem, V(Math.sin(a) * 0.135, 0.2, Math.cos(a) * 0.135));
  }
  return b.build();
};
/** Three soft feathers. Origin at the shoulder, spreading to +x. */
export const wingGeo = (c: number, tip: number) => {
  const b = new Builder();
  b.add(sph(0.2, 18, 12), c, V(0.24, 0.14, 0), V(0, 0, 0.62), V(1.35, 0.62, 0.28));
  b.add(sph(0.17, 18, 12), c, V(0.24, -0.01, 0.01), V(0, 0, 0.08), V(1.3, 0.6, 0.28));
  b.add(sph(0.13, 18, 12), tip, V(0.18, -0.13, 0.02), V(0, 0, -0.45), V(1.2, 0.62, 0.28));
  return b.build();
};
export const cloudGeo = (() => {
  const b = new Builder();
  for (const [x, y, z, r] of [[0, 0, 0, 0.34], [-0.36, 0.0, 0.05, 0.24], [0.36, 0.0, 0.05, 0.24], [-0.18, -0.02, 0.24, 0.25], [0.2, -0.03, 0.24, 0.26], [0, 0, -0.24, 0.28], [-0.56, -0.05, 0.04, 0.13], [0.55, -0.05, 0.05, 0.14]] as const)
    b.add(sph(r, 20, 14), 0xffffff, V(x, y, z), V(0, 0, 0), V(1, 0.72, 1));
  return b.build();
})();
export const starGeo = starShape(0.1, 0.05, 0.035);
