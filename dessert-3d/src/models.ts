// Enemies, board pieces, scenery and hats, all drawn in the storybook style of toon.ts.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { EnemyKind } from './data';
import { Builder, INK, V, sph } from './toon';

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
  return curve.getPoints(16);
}

// enemies ---------------------------------------------------------------------------
// Every enemy faces +z and stands about 0.9 tall. `legs` waggle while walking; bees get flapping wings instead.
export interface EnemyModel { body: THREE.BufferGeometry; legs?: THREE.BufferGeometry; wings?: number; hover?: number; scale: number; bar: number; jelly?: boolean }

/** Dot eyes, rosy cheeks, a tiny mouth. `brow` tilts the brows: positive looks cross. */
function enemyFace(b: Builder, y: number, z: number, s = 1, brow = 0, cheek = 0xff9fae, flat = false) {
  for (const k of [-1, 1]) {
    b.dot(sph(0.056 * s, 16, 12), INK, V(0.125 * s * k, y, z + 0.012), V(0, 0.3 * k, 0), V(0.92, 1.2, 0.45));
    b.dot(sph(0.019 * s, 8, 6), 0xffffff, V(0.125 * s * k + 0.014 * s, y + 0.026 * s, z + 0.036 * s));
    b.dot(sph(0.058 * s, 12, 8), cheek, V(0.215 * s * k, y - 0.085 * s, z - 0.035 * s), V(0, 0.6 * k, 0), V(1, 0.62, 0.3));
    if (brow) b.dot(new THREE.CapsuleGeometry(0.014 * s, 0.075 * s, 3, 6), INK, V(0.125 * s * k, y + 0.11 * s, z + 0.012 * s), V(0, 0.2 * k, Math.PI / 2 + brow * k));
  }
  b.dot(new THREE.TorusGeometry(0.03 * s, 0.011 * s, 6, 12, Math.PI), INK, V(0, y - 0.065 * s, z + (flat ? 0.05 : 0.026) * s), V(0, 0, brow > 0 ? 0 : Math.PI));
}
function antennae(b: Builder, y: number, z: number, tip: number, s = 1) {
  for (const k of [-1, 1]) {
    const c = new THREE.CatmullRomCurve3([V(0.08 * k * s, y, z), V(0.16 * k * s, y + 0.18 * s, z + 0.06 * s), V(0.24 * k * s, y + 0.24 * s, z + 0.2 * s)]);
    b.dot(new THREE.TubeGeometry(c, 8, 0.02 * s, 8), 0x5d4668, V(0, 0, 0));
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
  const P = 0xb9a0ee, PD = 0xa287de;
  b.add(sph(0.3, 24, 16), PD, V(0, 0.33, -0.4), V(-0.3, 0, 0), V(1, 0.88, 1.2));
  b.add(sph(0.15, 16, 10), P, V(0, 0.3, -0.06));
  b.add(sph(0.3, 28, 20), P, V(0, 0.44, 0.27));
  b.add(new THREE.CylinderGeometry(0.306, 0.306, 0.13, 28, 1, true), 0x5d4668, V(0, 0.48, 0.27)); // burglar mask
  enemyFace(b, 0.48, 0.53);
  antennae(b, 0.68, 0.3, 0xff8fc8);
  b.add(new RoundedBoxGeometry(0.3, 0.3, 0.3, 3, 0.05), 0xffffff, V(0, 0.72, -0.36), V(0.3, 0.5, 0.1)); // stolen sugar
  b.add(new RoundedBoxGeometry(0.31, 0.06, 0.31, 2, 0.02), 0xffd6e2, V(0, 0.86, -0.38), V(0.3, 0.5, 0.1));
  return b.build();
}
/** Versus only: a golden ant with a lucky star on its back. */
function lucky() {
  const b = new Builder();
  const P = 0xffd65c, PD = 0xf4b93a;
  b.add(sph(0.3, 24, 16), PD, V(0, 0.33, -0.4), V(-0.3, 0, 0), V(1, 0.88, 1.2));
  b.add(sph(0.15, 16, 10), P, V(0, 0.3, -0.06));
  b.add(sph(0.3, 28, 20), P, V(0, 0.44, 0.27));
  enemyFace(b, 0.48, 0.53);
  antennae(b, 0.68, 0.3, 0xffffff);
  const star = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2, r = i % 2 ? 0.13 : 0.26;
    i ? star.lineTo(Math.cos(a) * r, Math.sin(a) * r) : star.moveTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  star.closePath();
  b.add(new THREE.ExtrudeGeometry(star, { depth: 0.08, bevelEnabled: true, bevelSize: 0.035, bevelThickness: 0.035, bevelSegments: 3 }), 0xfff3b0, V(0, 0.86, -0.36), V(-0.25, 0, 0));
  return b.build();
}
function runner() {
  const b = new Builder();
  const P = 0xffb07a, PD = 0xf79560;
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
  const P = 0xffc4da, PD = 0xffa9c8;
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
  snailParts(b, 0xbfeadb, 0xffffff, 0x5fb89c);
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
  beeParts(b, 0xffe07a, 0x8a6250);
  b.add(new RoundedBoxGeometry(0.3, 0.15, 0.13, 3, 0.04), 0xffffff, V(0, 0.79, 0.1), V(-0.25, 0, 0)); // nurse cap
  for (const k of [-1, 1]) b.add(sph(0.032, 10, 8), 0xff5c8a, V(0.022 * k, 0.81, 0.165));
  b.add(new THREE.ConeGeometry(0.044, 0.06, 10), 0xff5c8a, V(0, 0.775, 0.165), V(Math.PI, 0, 0));
  return b.build();
}
function jellyParts(b: Builder, main: number, light: number, s = 1) {
  const prof = smoothProfile([[0.001, 0.02], [0.4, 0.03], [0.45, 0.14], [0.4, 0.38], [0.27, 0.58], [0.001, 0.66]]);
  b.add(new THREE.LatheGeometry(prof, 32), main, V(0, 0, 0), V(0, 0, 0), V(s, s, s));
  b.dot(sph(0.1, 14, 10), light, V(-0.18 * s, 0.5 * s, 0.14 * s), V(0, 0, 0.5), V(0.8 * s, 1.2 * s, 0.5 * s));
  const r = latheR(prof);
  const z = Math.sqrt(Math.max(0, r(0.3) ** 2 - 0.012));
  enemyFace(b, 0.31 * s, (z + 0.004) * s, 1.05 * s, 0, 0xff9fae, true);
}
function jelly() {
  const b = new Builder();
  jellyParts(b, 0xaeeb9f, 0xe4ffd9);
  b.add(sph(0.075, 14, 10), 0xe8203a, V(0, 0.71, 0));
  b.add(new THREE.CylinderGeometry(0.01, 0.012, 0.12, 6), 0x3aa857, V(0.03, 0.8, 0), V(0, 0, -0.4));
  return b.build();
}
function jellet() {
  const b = new Builder();
  jellyParts(b, 0xcff5b0, 0xf2ffe4);
  return b.build();
}
// bosses
function king() {
  const b = new Builder();
  const P = 0xa98cea, PD = 0x8f70d8;
  b.add(sph(0.3, 24, 16), PD, V(0, 0.33, -0.4), V(-0.3, 0, 0), V(1, 0.88, 1.2));
  capeOn(b, 0xff7f94, 0xfff4e6, 0.42, -0.24, 0.9);
  b.add(sph(0.32, 28, 20), P, V(0, 0.48, 0.27));
  enemyFace(b, 0.5, 0.55, 1.05, 0.4);
  for (const k of [-1, 1]) b.add(sph(0.075, 14, 8), 0x6b4a5e, V(0.075 * k, 0.4, 0.6), V(0, 0.2 * k, 0.35 * k), V(1.35, 0.5, 0.5)); // moustache
  crownOn(b, 0.83, 0.24, 1.15);
  return b.build();
}
function shell() {
  const b = new Builder();
  snailParts(b, 0xc9bcf7, 0xffe9b8, 0x7d63d8);
  b.add(new RoundedBoxGeometry(0.58, 0.1, 0.58, 2, 0.03), 0xffc23a, V(0, 0.5, -0.16), V(0, 0.4, 0));
  b.add(new RoundedBoxGeometry(0.42, 0.09, 0.42, 2, 0.03), 0xffc23a, V(0.02, 0.86, -0.17), V(0, 0.9, 0));
  b.add(new RoundedBoxGeometry(0.24, 0.2, 0.24, 3, 0.05), 0xffe9b8, V(0, 1.1, -0.18), V(0, 0.2, 0));
  b.add(new THREE.SphereGeometry(0.245, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2.3), 0xc9d3e6, V(0, 0.4, 0.42)); // helmet
  b.add(sph(0.075, 12, 10), 0xff5c8a, V(0, 0.68, 0.4), V(0, 0, 0), V(0.8, 1.7, 1.3));
  return b.build();
}
function hive() {
  const b = new Builder();
  beeParts(b, 0xffd062, 0x8a5c40);
  b.add(new THREE.TorusGeometry(0.25, 0.085, 10, 26), 0xfff4e6, V(0, 0.36, 0.13), V(-0.15, 0, 0));
  crownOn(b, 0.79, 0.05, 1.05, 0x7fd8ff);
  return b.build();
}
function blob() {
  const b = new Builder();
  jellyParts(b, 0xffa8d4, 0xffe4f3);
  crownOn(b, 0.68, 0, 1.05, 0xaeeb9f);
  const c = [0xffe27a, 0x7fd8ff, 0xc8a2ff, 0x9be15d];
  for (let i = 0; i < 9; i++) {
    const a = 0.9 + (i / 9) * (Math.PI * 2 - 1.8);
    b.dot(sph(0.05, 10, 8), c[i % 4], V(Math.sin(a) * 0.43, 0.13 + (i % 3) * 0.09, Math.cos(a) * 0.43));
  }
  return b.build();
}
function knight() {
  const b = new Builder();
  b.add(new THREE.SphereGeometry(0.42, 30, 16, 0, Math.PI * 2, 0, Math.PI / 2), 0xff7a88, V(0, 0.16, -0.12), V(0, 0, 0), V(1, 1.02, 1.1));
  b.add(new THREE.CylinderGeometry(0.42, 0.38, 0.1, 30), 0x5d4450, V(0, 0.12, -0.12), V(0, 0, 0), V(1, 1, 1.1));
  b.add(new THREE.TorusGeometry(0.425, 0.014, 6, 30, Math.PI), 0x5d4450, V(0, 0.16, -0.12), V(0, Math.PI / 2, 0), V(1.1, 1.02, 1));
  for (const [a, y] of [[0.8, 0.34], [2.3, 0.34], [1.55, 0.44], [-0.8, 0.34], [-2.3, 0.34], [-1.55, 0.44]] as const) {
    const r = 0.42 * Math.sqrt(1 - ((y - 0.16) / 0.43) ** 2);
    b.dot(sph(0.075, 12, 8), 0x5d4450, V(Math.sin(a) * r, y, -0.12 + Math.cos(a) * r * 1.1), V(0, a, 0), V(1, 1, 0.35));
  }
  b.add(sph(0.25, 24, 16), 0xf3d9c4, V(0, 0.36, 0.36));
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
  const P = 0xe88fc6, PD = 0xc970ae;
  b.add(sph(0.4, 28, 18), PD, V(0, 0.42, -0.5), V(-0.35, 0, 0), V(1, 0.95, 1.25));
  for (let i = 0; i < 3; i++) b.add(new THREE.TorusGeometry(0.385 - i * 0.05, 0.022, 6, 30), 0xffc23a, V(0, 0.44 + i * 0.03, -0.46 - i * 0.16), V(-0.35, 0, 0));
  b.add(sph(0.17, 16, 12), P, V(0, 0.36, -0.05));
  b.add(new THREE.TorusGeometry(0.27, 0.1, 12, 28), 0xfff4e6, V(0, 0.42, 0.08), V(-0.2, 0, 0));
  b.add(sph(0.32, 28, 20), P, V(0, 0.56, 0.27));
  enemyFace(b, 0.57, 0.55, 1.08, -0.3, 0xffb3d8);
  for (const k of [-1, 1]) b.add(new THREE.CapsuleGeometry(0.012, 0.06, 3, 6), INK, V(0.215 * k, 0.65, 0.52), V(0, 0, -0.9 * k)); // lashes
  crownOn(b, 0.92, 0.22, 1.35, 0x7fd8ff);
  b.add(sph(0.06, 12, 10), 0xff5c8a, V(0, 0.96, 0.45), V(0, 0, 0), V(1, 1.3, 0.6));
  return b.build();
}

export const ENEMY_MODELS: Record<EnemyKind, EnemyModel> = {
  ant: { body: ant(), legs: legsGeo(0x8a72c0), scale: 0.85, bar: 1.2 },
  runner: { body: runner(), legs: legsGeo(0xc9764a), scale: 0.78, bar: 1.05 },
  swarm: { body: swarm(), legs: legsGeo(0xe08fb0, 0.14, 0.8), scale: 0.56, bar: 0.8 },
  snail: { body: snail(), scale: 0.92, bar: 1.35 },
  bee: { body: bee(), wings: 1.1, hover: 0.34, scale: 0.82, bar: 1.5 },
  jelly: { body: jelly(), scale: 0.9, bar: 1.15, jelly: true },
  jellet: { body: jellet(), scale: 0.52, bar: 0.75, jelly: true },
  lucky: { body: lucky(), legs: legsGeo(0xd99a2b), scale: 0.95, bar: 1.4 },
  king: { body: king(), legs: legsGeo(0x7a62b8), scale: 1.65, bar: 2.2 },
  shell: { body: shell(), scale: 1.6, bar: 2.35 },
  hive: { body: hive(), wings: 1.35, hover: 0.4, scale: 1.65, bar: 2.5 },
  blob: { body: blob(), scale: 1.8, bar: 2.1, jelly: true },
  knight: { body: knight(), legs: legsGeo(0x5d4450, 0.3), scale: 1.7, bar: 1.9 },
  queen: { body: queen(), legs: legsGeo(0xa85a92), scale: 1.75, bar: 2.6 },
};

// board pieces -----------------------------------------------------------------------
export const plateGeo = (() => {
  const prof = smoothProfile([[0.001, 0], [0.42, 0.0], [0.52, 0.03], [0.6, 0.085], [0.57, 0.095], [0.46, 0.05], [0.001, 0.045]]);
  return new THREE.LatheGeometry(prof, 36);
})();

/** Scalloped lace edge of the picnic cloth. */
export function laceGeo(w: number, d: number) {
  const sh = new THREE.Shape(), r = 0.17, nx = Math.round(w / (r * 2)), nz = Math.round(d / (r * 2)), sx = w / nx, sz = d / nz;
  sh.moveTo(-w / 2, -d / 2);
  for (let i = 0; i < nx; i++) sh.absarc(-w / 2 + sx * (i + 0.5), -d / 2, sx / 2, Math.PI, 0, false);
  for (let i = 0; i < nz; i++) sh.absarc(w / 2, -d / 2 + sz * (i + 0.5), sz / 2, -Math.PI / 2, Math.PI / 2, false);
  for (let i = 0; i < nx; i++) sh.absarc(w / 2 - sx * (i + 0.5), d / 2, sx / 2, 0, Math.PI, false);
  for (let i = 0; i < nz; i++) sh.absarc(-w / 2, d / 2 - sz * (i + 0.5), sz / 2, Math.PI / 2, Math.PI * 1.5, false);
  return new THREE.ExtrudeGeometry(sh, { depth: 0.05, bevelEnabled: false, curveSegments: 8 }).rotateX(-Math.PI / 2);
}

export function cookieTilesGeo(points: THREE.Vector3[]) {
  const b = new Builder();
  points.forEach((p, i) => {
    const rot = ((i * 47) % 10) / 10 - 0.5, h = (i % 3) * 0.012; // neighbours overlap a little, so no two tops share a height
    b.add(new RoundedBoxGeometry(0.74, 0.16, 0.74, 2, 0.07), 0xf0c98f, V(p.x, 0.06 + h, p.z), V(0, rot * 0.25, 0));
    b.add(new RoundedBoxGeometry(0.66, 0.04, 0.66, 1, 0.02), 0xfbdcaa, V(p.x, 0.14 + h, p.z), V(0, rot * 0.25, 0));
    for (let k = 0; k < 3; k++) {
      const a = i * 1.7 + k * 2.1;
      b.dot(sph(0.05, 10, 8), 0x8a5a42, V(p.x + Math.cos(a) * 0.2, 0.16 + h, p.z + Math.sin(a) * 0.2), V(0, 0, 0), V(1, 0.55, 1));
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
    b.dot(new THREE.CapsuleGeometry(0.018, 0.05, 2, 6), cols[i % 4], V(Math.sin(a) * rr, y, Math.cos(a) * rr), V(1, a, 0.5));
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
// scenery ------------------------------------------------------------------------------
export function hillGeo(color: number) {
  return new Builder().add(sph(1, 40, 20), color, V(0, 0, 0), V(0, 0, 0), V(1, 0.42, 0.6)).build();
}
/** Cotton-candy tree. */
export function treeGeo(color: number, light: number) {
  const b = new Builder();
  b.add(new THREE.CylinderGeometry(0.09, 0.14, 0.7, 14), 0xe6bd94, V(0, 0.35, 0));
  for (const [x, y, z, r] of [[0, 1.12, 0, 0.5], [-0.38, 0.92, 0.05, 0.34], [0.38, 0.94, 0.05, 0.33], [0.05, 0.86, 0.28, 0.34]] as const) b.add(sph(r, 24, 16), color, V(x, y, z));
  b.dot(sph(0.12, 14, 10), light, V(-0.2, 1.4, 0.36), V(0, 0, 0.5), V(1.4, 0.8, 0.4));
  return b.build();
}
/** A cupcake somebody lives in. */
export function houseGeo(top: number, wrap: number, stripe: number) {
  const b = new Builder();
  b.add(new THREE.CylinderGeometry(0.62, 0.48, 0.68, 36), wrap, V(0, 0.34, 0));
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * Math.PI * 2;
    b.dot(new THREE.CapsuleGeometry(0.017, 0.52, 2, 6), stripe, V(Math.sin(a) * 0.56, 0.34, Math.cos(a) * 0.56), V(0.2, a, 0));
  }
  b.add(sph(0.7, 36, 20), top, V(0, 0.78, 0), V(0, 0, 0), V(1, 0.46, 1));
  b.add(sph(0.5, 32, 18), top, V(0, 1.04, 0), V(0, 0, 0), V(1, 0.5, 1));
  b.add(sph(0.28, 26, 16), top, V(0, 1.27, 0), V(0, 0, 0), V(1, 0.6, 1));
  b.add(sph(0.12, 18, 14), 0xff7f8f, V(0, 1.47, 0));
  b.add(new RoundedBoxGeometry(0.3, 0.42, 0.1, 4, 0.05), 0xc99572, V(0, 0.22, 0.53), V(0.1, 0, 0));
  b.dot(sph(0.026, 8, 6), 0xffe27a, V(0.08, 0.22, 0.6));
  b.add(new THREE.CylinderGeometry(0.1, 0.1, 0.06, 20), 0xfff3b8, V(0.33, 0.45, 0.47), V(Math.PI / 2 + 0.1, 0.6, 0));
  const cols = [0xff9fb3, 0xffe27a, 0x9be8d0, 0xffffff];
  for (let i = 0; i < 26; i++) {
    const a = i * 2.39996, t = i / 26, r = 0.66 - t * 0.42;
    b.dot(new THREE.CapsuleGeometry(0.02, 0.06, 3, 6), cols[i % 4], V(Math.sin(a) * r, 0.92 + t * 0.4, Math.cos(a) * r), V(1, a, i));
  }
  return b.build();
}
export function toadstoolGeo(cap: number) {
  const b = new Builder();
  b.add(new THREE.CapsuleGeometry(0.13, 0.2, 6, 16), 0xfff8ea, V(0, 0.18, 0));
  b.add(new THREE.SphereGeometry(0.34, 28, 14, 0, Math.PI * 2, 0, Math.PI / 1.9), cap, V(0, 0.32, 0), V(0, 0, 0), V(1, 0.85, 1));
  for (const [a, y] of [[0.3, 0.75], [2.2, 0.7], [4.2, 0.72], [1.2, 0.3], [5.4, 0.35]] as const) {
    const r = Math.sqrt(1 - y * y);
    b.dot(sph(0.06, 12, 8), 0xffffff, V(Math.sin(a) * r * 0.335, 0.32 + y * 0.285, Math.cos(a) * r * 0.335), V(0, 0, 0), V(1, 0.7, 1));
  }
  return b.build();
}
export function cloudPuffGeo() {
  const b = new Builder();
  for (const [x, y, r] of [[0, 0, 0.6], [-0.7, -0.12, 0.42], [0.72, -0.1, 0.45], [-0.32, 0.22, 0.42], [0.36, 0.24, 0.4]] as const) b.dot(sph(r, 22, 14), 0xffffff, V(x, y, 0), V(0, 0, 0), V(1, 0.8, 0.6));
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
  b.add(sph(0.75, 32, 20), 0xe9b988, V(0, 0, 0), V(0, 0, 0), V(1, 0.55, 1));
  b.add(sph(0.3, 24, 16), 0x7a5548, V(0.18, 0.18, 0.4), V(0, 0.4, 0), V(1, 0.8, 0.4));
  for (let i = 0; i < 9; i++) {
    const a = i * 0.7;
    b.add(sph(0.08, 8, 6), 0xd9a070, V(Math.cos(a) * 0.6, 0.12, Math.sin(a) * 0.6));
  }
  return b.build();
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
