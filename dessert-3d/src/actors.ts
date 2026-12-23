// Everything that moves on the board: fairies, enemies, projectiles, meteors, plus toy portraits for the menus.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { Battle, Enemy } from './battle';
import { type EnemyKind, ENEMIES, FAMS, type Fam, GRADES, SLOTS } from './data';
import { save } from './meta';
import * as M from './models';
import { camera, canvasTex, scene, setPlate, slotW, toW } from './stage';
import { burst, elastic, shock, trail } from './vfx';

// ----------------------------------------------------------------------------- fairies
export interface Look { skin: string | null; hat: string | null }
export const lookOf = (fam: number): Look => ({ skin: save.skin[fam], hat: save.hat[fam] });
export interface Fairy { g: THREE.Group; wings: THREE.Mesh[]; crown: THREE.Mesh | null; orbit: THREE.Group | null }
export interface UnitView extends Fairy {
  fam: Fam;
  grade: number;
  phase: number;
  pop: number; // 0..1 spawn animation progress
  drop: number; // height offset for summon drop
  kick: number;
  yaw: number;
  lifted: boolean;
  hint: number; // wiggle to point out a possible merge
}
export const units: (UnitView | null)[] = new Array(SLOTS).fill(null);
const GRADE_SCALE = [1, 1.08, 1.17, 1.28, 1.4];

function starTex(n: number) {
  return canvasTex(64 * n + 16, 80, (g) => {
    for (let i = 0; i < n; i++) {
      const cx = 40 + i * 64;
      g.beginPath();
      for (let k = 0; k < 10; k++) {
        const a = -Math.PI / 2 + (k * Math.PI) / 5, r = k % 2 ? 12 : 28;
        g.lineTo(cx + Math.cos(a) * r, 40 + Math.sin(a) * r);
      }
      g.closePath();
      g.lineJoin = 'round';
      g.lineWidth = 10;
      g.strokeStyle = '#4a2433';
      g.stroke();
      g.fillStyle = n === 4 ? `hsl(${(i * 70 + 300) % 360} 95% 70%)` : GRADES[n].css;
      g.fill();
      g.fillStyle = 'rgba(255,255,255,0.55)';
      g.beginPath();
      g.ellipse(cx - 6, 31, 7, 4, -0.5, 0, Math.PI * 2);
      g.fill();
    }
  });
}
const starMats = [1, 2, 3, 4].map((n) => new THREE.SpriteMaterial({ map: starTex(n), depthTest: false, transparent: true }));
const pillarTex = canvasTex(8, 128, (g) => {
  const gr = g.createLinearGradient(0, 0, 0, 128);
  gr.addColorStop(0, 'rgba(255,255,255,0)');
  gr.addColorStop(1, 'rgba(255,255,255,0.9)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 8, 128);
});
const pillarGeo = new THREE.CylinderGeometry(0.4, 0.48, 2.4, 28, 1, true);
const pillarMats = [3, 4].map((gr) => new THREE.MeshBasicMaterial({
  map: pillarTex, color: new THREE.Color(GRADES[gr].color).multiplyScalar(gr === 4 ? 1.3 : 0.8), transparent: true,
  blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, opacity: gr === 4 ? 0.34 : 0.28,
}));
const bodyMats = GRADES.map((gd, i) => {
  if (!i) return M.toyMat;
  const m = M.toyMat.clone();
  m.emissive = new THREE.Color(gd.color);
  m.emissiveIntensity = [0, 0.06, 0.09, 0.1, 0.07][i];
  if (i === 4) {
    m.iridescence = 0.45;
    m.iridescenceIOR = 1.8;
  }
  return m;
});
/** Gold skins get a metallic coat so they read as premium at a glance. */
const goldMats = bodyMats.map((b) => {
  const c = b.clone();
  c.metalness = 0.5;
  c.roughness = 0.28;
  c.clearcoat = 1;
  c.sheen = 0;
  return c;
});
const wingMats = GRADES.map((gd, i) => {
  const m = M.wingMat.clone();
  if (i) {
    m.color.lerp(new THREE.Color(gd.color), 0.55);
    m.emissive = new THREE.Color(gd.color);
    m.emissiveIntensity = [0, 0.15, 0.25, 0.35, 0.45][i];
  }
  return m;
});
const capeMats = [0xd8324f, 0x8a3fe0].map((c) => new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.55, sheen: 1, sheenRoughness: 0.4, side: THREE.DoubleSide }));
const mythicCrown = new THREE.MeshPhysicalMaterial({ color: 0xff7ad9, metalness: 0.9, roughness: 0.2, clearcoat: 1, iridescence: 1 });
const orbGeo = new THREE.OctahedronGeometry(0.075);
const orbMats = [0xff8fe0, 0x8fd8ff, 0xffe27a].map((c) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(2.4), toneMapped: false }));
const hatGeos = new Map<string, THREE.BufferGeometry>();
const hatGeo = (id: string) => hatGeos.get(id) ?? (hatGeos.set(id, M.hatGeo(id)), hatGeos.get(id)!);

export function makeFairy(fam: Fam, grade: number, look = lookOf(fam), badge = true): Fairy {
  const g = new THREE.Group();
  const body = new THREE.Mesh(M.famGeo(fam, look.skin), (look.skin?.startsWith('gold') ? goldMats : bodyMats)[grade]);
  body.castShadow = true;
  g.add(body);
  const wings: THREE.Mesh[] = [];
  const wy = [0.6, 0.6, 0.72, 0.55][fam], ws = 1.35 + grade * 0.13;
  for (const s of [-1, 1]) {
    const w = new THREE.Mesh(M.wingGeo, wingMats[grade]);
    w.position.set(0.1 * s, wy, -0.28);
    w.scale.set(s * ws, ws, 1);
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
  let crown: THREE.Mesh | null = null, orbit: THREE.Group | null = null;
  if (grade >= 3) {
    crown = new THREE.Mesh(M.crownGeo, grade === 4 ? mythicCrown : M.goldMat);
    crown.position.set(look.hat ? 0.26 : -0.1, top + (look.hat ? 0.05 : 0.09), 0.02);
    crown.scale.setScalar(look.hat ? 0.95 : 1.35);
    crown.rotation.z = look.hat ? -0.5 : 0.22;
    crown.castShadow = true;
    const cape = new THREE.Mesh(M.capeGeo, capeMats[grade - 3]);
    cape.position.set(0, 0.33, 0);
    cape.castShadow = true;
    g.add(crown, cape);
  }
  if (grade === 4) {
    orbit = new THREE.Group();
    orbMats.forEach((m, i) => {
      const o = new THREE.Mesh(orbGeo, m), a = (i / 3) * Math.PI * 2;
      o.position.set(Math.cos(a) * 0.72, 0.42 + i * 0.12, Math.sin(a) * 0.72);
      orbit!.add(o);
    });
    g.add(orbit);
  }
  if (badge && grade >= 1) {
    const sp = new THREE.Sprite(starMats[grade - 1]);
    sp.scale.set(0.24 * grade + 0.06, 0.3, 1);
    sp.position.set(0, top + (look.hat ? 0.62 : 0.42), 0);
    sp.renderOrder = 10;
    g.add(sp);
  }
  if (badge && grade >= 3) {
    const pillar = new THREE.Mesh(pillarGeo, pillarMats[grade - 3]);
    pillar.position.y = 1.2;
    g.add(pillar);
  }
  return { g, wings, crown, orbit };
}

export function spawnUnit(slot: number, fam: Fam, grade: number, mode: 'summon' | 'merge') {
  removeUnit(slot);
  const f = makeFairy(fam, grade);
  const p = slotW(slot);
  f.g.position.set(p.x, 0.12, p.z);
  f.g.rotation.x = -0.22;
  scene.add(f.g);
  const v: UnitView = { ...f, fam, grade, phase: Math.random() * 6, pop: 0, drop: mode === 'summon' ? 3.2 : 0, kick: 0, yaw: 0, lifted: false, hint: 0 };
  units[slot] = v;
  setPlate(slot, grade);
  return v;
}
export function removeUnit(slot: number) {
  const v = units[slot];
  if (!v) return;
  scene.remove(v.g);
  units[slot] = null;
  setPlate(slot, -1);
}
const flapWings = (f: Fairy, t: number, phase: number) => {
  const flap = Math.sin(t * 16 + phase) * 0.35;
  f.wings[0].rotation.y = 0.5 + flap;
  f.wings[1].rotation.y = -0.5 - flap;
  if (f.orbit) f.orbit.rotation.y = t * 1.6 + phase;
};
const _tp = new THREE.Vector3();
function updateUnits(dt: number, t: number, party: boolean) {
  for (let i = 0; i < SLOTS; i++) {
    const v = units[i];
    if (!v) continue;
    v.pop = Math.min(1, v.pop + dt * 1.6);
    if (v.drop > 0) {
      v.drop = Math.max(0, v.drop - dt * 14);
      if (v.drop === 0) {
        const at = slotW(i);
        shock(at, v.grade ? GRADES[v.grade].color : FAMS[v.fam].color, 1.3, 0.4);
        burst(at.setY(0.3), 14, [FAMS[v.fam].color, 0xffffff], 2.5, 0.06, 9, 0.5, 2);
        v.pop = 0.35;
      }
    }
    const sc = 1.08 * GRADE_SCALE[v.grade] * (v.drop > 0 ? 1 : elastic(Math.min(1, v.pop * 1.3)));
    const bob = Math.sin(t * (party ? 11 : 3.2) + v.phase);
    v.kick = Math.max(0, v.kick - dt * 6);
    v.hint = Math.max(0, v.hint - dt);
    const squash = 1 + bob * (party ? 0.07 : 0.03) - v.kick * 0.12;
    v.g.scale.set(sc * (2 - squash), sc * squash, sc * (2 - squash));
    if (v.lifted) v.g.position.y += (0.75 - v.g.position.y) * Math.min(1, dt * 14);
    else v.g.position.y = 0.12 + v.drop + v.kick * 0.12 + (party ? Math.abs(bob) * 0.12 : 0);
    v.yaw *= Math.pow(0.2, dt);
    v.g.rotation.y += (v.yaw - v.g.rotation.y) * Math.min(1, dt * 10);
    v.g.rotation.z = v.hint > 0 ? Math.sin(t * 22) * 0.14 * Math.min(1, v.hint * 2) : 0;
    flapWings(v, t, v.phase);
    if (v.grade >= 3 && Math.random() < dt * 7) {
      const p = v.g.position;
      trail(_tp.set(p.x + (Math.random() - 0.5) * 0.8, 0.3 + Math.random() * 0.9, p.z + (Math.random() - 0.5) * 0.6), GRADES[v.grade].color, 0.045);
    }
  }
}

// ----------------------------------------------------------------------------- lobby heroes
const heroes: Fairy[] = [];
const HERO_POS = [[-1.55, 0.62, 1.05], [-0.62, 1.24, -0.45], [0.66, 1.24, -0.5], [1.5, 0.62, 1.1]] as const;
const HERO_ORDER = [0, 1, 2, 3];
export function buildHeroes(parent: THREE.Group) {
  for (const h of heroes) parent.remove(h.g);
  heroes.length = 0;
  HERO_ORDER.forEach((f, i) => {
    const h = makeFairy(f as Fam, 0, lookOf(f), false);
    const [x, y, z] = HERO_POS[i];
    h.g.position.set(x, y, z);
    h.g.scale.setScalar(1.28);
    h.g.rotation.y = -x * 0.12;
    parent.add(h.g);
    heroes.push(h);
  });
}
function updateHeroes(t: number) {
  heroes.forEach((h, i) => {
    const k = (t * 0.62 + i * 0.27) % 1;
    const hop = k < 0.32 ? Math.sin((k / 0.32) * Math.PI) : 0;
    const land = k > 0.32 && k < 0.44 ? Math.sin(((k - 0.32) / 0.12) * Math.PI) : 0;
    const sq = 1 + hop * 0.06 - land * 0.1;
    h.g.position.y = HERO_POS[i][1] + hop * 0.34;
    h.g.scale.set(1.28 * (2 - sq), 1.28 * sq, 1.28 * (2 - sq));
    flapWings(h, t, i);
  });
}

// ----------------------------------------------------------------------------- enemies
export interface EnemyView {
  g: THREE.Group;
  model: THREE.Group; // hovers and squashes inside g
  body: THREE.Mesh;
  legs: THREE.Mesh | null;
  wings: THREE.Mesh[];
  mat: THREE.MeshPhysicalMaterial;
  bar: THREE.Group;
  fill: THREE.Mesh;
  bubble: THREE.Mesh | null;
  flash: number;
  last: THREE.Vector3;
  base: number;
  hover: number;
  jelly: boolean;
  barY: number;
  dying: number;
  phase: number;
}
export const enemies = new Map<number, EnemyView>();
const barBgGeo = new THREE.PlaneGeometry(0.8, 0.13);
const barFillGeo = new THREE.PlaneGeometry(0.74, 0.08).translate(0.37, 0, 0);
const barBgMat = new THREE.MeshBasicMaterial({ color: 0x3a1d2c, transparent: true, opacity: 0.85, depthWrite: false });
const barFillMat = new THREE.MeshBasicMaterial({ color: 0xff5c7a, toneMapped: false });
const barBossMat = new THREE.MeshBasicMaterial({ color: 0xffc23a, toneMapped: false });
const bubbleGeo = new THREE.SphereGeometry(0.85, 28, 20);
const bubbleMat = new THREE.MeshPhysicalMaterial({ color: 0x9be8ff, transparent: true, opacity: 0.28, roughness: 0.05, clearcoat: 1, iridescence: 1, depthWrite: false });

/** The toy itself (no health bar), shared with the portraits in the collection. */
function enemyToy(kind: EnemyKind, mat: THREE.Material) {
  const md = M.ENEMY_MODELS[kind];
  const model = new THREE.Group();
  const body = new THREE.Mesh(md.body, mat);
  body.castShadow = true;
  model.add(body);
  const legs = md.legs ? new THREE.Mesh(md.legs, mat) : null;
  if (legs) model.add(legs);
  const wings: THREE.Mesh[] = [];
  if (md.wings) for (const s of [-1, 1]) {
    const w = new THREE.Mesh(M.wingGeo, M.wingMat);
    w.position.set(0.08 * s, 0.66, -0.1);
    w.scale.set(s * md.wings, md.wings, 1);
    w.rotation.set(-0.5, 0, 0.3 * s);
    model.add(w);
    wings.push(w);
  }
  return { model, body, legs, wings };
}
function makeEnemy(e: Enemy) {
  const md = M.ENEMY_MODELS[e.kind];
  const mat = (md.jelly ? M.jellyMat : M.toyMat).clone();
  mat.emissive = new THREE.Color(0xffffff);
  mat.emissiveIntensity = 0;
  const toy = enemyToy(e.kind, mat);
  const g = new THREE.Group();
  g.add(toy.model);
  g.scale.setScalar(md.scale);
  const bar = new THREE.Group();
  const fill = new THREE.Mesh(barFillGeo, e.boss ? barBossMat : barFillMat);
  fill.position.set(-0.37, 0, 0.002);
  bar.add(new THREE.Mesh(barBgGeo, barBgMat), fill);
  bar.scale.setScalar(e.boss ? 1.6 : ENEMIES[e.kind].weight < 1 ? 0.75 : 1);
  bar.visible = false;
  g.position.copy(toW(e.x, e.y, 0.13));
  scene.add(g, bar);
  const v: EnemyView = {
    g, ...toy, mat, bar, fill, bubble: null, flash: 0, last: g.position.clone(), base: md.scale, hover: md.hover ?? 0, jelly: !!md.jelly, barY: md.bar, dying: 0, phase: Math.random() * 6,
  };
  enemies.set(e.id, v);
  return v;
}
function disposeEnemy(id: number) {
  const v = enemies.get(id);
  if (!v) return;
  scene.remove(v.g, v.bar);
  v.mat.dispose();
  enemies.delete(id);
}
const _p = new THREE.Vector3();
const seen = new Set<number>();
function updateEnemies(b: Battle, dt: number, t: number) {
  seen.clear();
  for (const e of b.enemies) {
    if (!e.alive) continue;
    seen.add(e.id);
    const v = enemies.get(e.id) ?? makeEnemy(e);
    _p.copy(toW(e.x, e.y, 0.13));
    const dx = _p.x - v.last.x, dz = _p.z - v.last.z;
    if (dx * dx + dz * dz > 1e-6) {
      const dy = Math.atan2(dx, dz) - v.g.rotation.y;
      v.g.rotation.y += Math.atan2(Math.sin(dy), Math.cos(dy)) * Math.min(1, dt * 12);
    }
    v.last.copy(_p);
    const frozen = e.stunT > 0, pace = e.dashT > 0 ? 24 : e.slowT > 0 ? 7 : 13;
    const hop = frozen ? 0 : Math.abs(Math.sin(t * pace + v.phase));
    v.g.position.set(_p.x, 0.13 + (v.hover ? v.hover + Math.sin(t * 5 + v.phase) * 0.07 : hop * 0.07), _p.z);
    if (v.jelly && !frozen) v.model.scale.set(1.08 - hop * 0.14, 0.9 + hop * 0.2, 1.08 - hop * 0.14);
    if (v.legs && !frozen) v.legs.rotation.x = Math.sin(t * pace * 2 + v.phase) * 0.3;
    v.wings.forEach((w, i) => (w.rotation.y = (i ? -1 : 1) * (0.2 + Math.sin(t * 46) * 0.55)));
    if (e.dashT > 0) trail(_p.setY(0.4), 0xff8f6a, 0.1);
    v.flash = Math.max(0, v.flash - dt * 7);
    v.mat.emissiveIntensity = v.flash * 0.3;
    if (frozen) v.mat.color.setRGB(0.55, 0.85, 1.25);
    else if (e.sent) v.mat.color.setRGB(1.35, 0.62, 0.66);
    else if (e.slowT > 0) v.mat.color.setRGB(0.75, 1, 0.92);
    else v.mat.color.setRGB(1, 1, 1);
    v.g.scale.setScalar(v.g.scale.x + (v.base - v.g.scale.x) * Math.min(1, dt * 12));
    if (e.shield > 0 && !v.bubble) {
      v.bubble = new THREE.Mesh(bubbleGeo, bubbleMat);
      v.bubble.position.y = 0.5;
      v.g.add(v.bubble);
    } else if (e.shield <= 0 && v.bubble) {
      v.g.remove(v.bubble);
      v.bubble = null;
      burst(_p.setY(0.7), 24, [0x9be8ff, 0xffffff], 4, 0.07, 6, 0.6, 3);
    }
    if (v.bubble) v.bubble.scale.setScalar(1 + Math.sin(t * 6) * 0.03);
    v.bar.visible = e.hp < e.maxHp;
    if (v.bar.visible) {
      v.bar.position.set(v.last.x, v.barY, v.last.z);
      v.bar.quaternion.copy(camera.quaternion);
      v.fill.scale.x = Math.max(0.001, e.hp / e.maxHp);
    }
  }
  for (const [id, v] of enemies) {
    if (seen.has(id)) continue;
    v.dying += dt;
    v.bar.visible = false;
    const k = v.dying / 0.16;
    v.g.scale.setScalar(v.base * (k < 0.4 ? 1 + k : Math.max(0, 1.4 * (1 - (k - 0.4) / 0.6))));
    v.mat.emissiveIntensity = 1;
    if (k >= 1) disposeEnemy(id);
  }
}

// ----------------------------------------------------------------------------- shots; paid FX themes reshape and recolour them
const shotGeo = new THREE.SphereGeometry(1, 14, 10);
const shotMats = FAMS.map((f) => new THREE.MeshBasicMaterial({ color: new THREE.Color(f.color).multiplyScalar(3.4), toneMapped: false }));
const shotSize = [0.13, 0.08, 0.12, 0.17];
const shots = new Map<number, THREE.Mesh>();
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
    if (k) sh.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    else sh.moveTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  return new THREE.ShapeGeometry(sh);
})();
let tNow = 0;
export function fxColor(fam: number, k = 0): number {
  if (save.fx === 'heart') return k % 2 ? 0xffb3c9 : 0xff5c8a;
  if (save.fx === 'star') return k % 2 ? 0xffffff : 0xffd34a;
  if (save.fx === 'rainbow') return new THREE.Color().setHSL((tNow * 0.35 + k * 0.17 + fam * 0.09) % 1, 0.9, 0.62).getHex();
  return k % 2 ? 0xffffff : FAMS[fam].color;
}
function makeShot(fam: number) {
  if (!save.fx) return new THREE.Mesh(shotGeo, shotMats[fam]);
  const geo = save.fx === 'heart' ? heartGeo : save.fx === 'star' ? starGeo : shotGeo;
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: new THREE.Color(fxColor(fam)).multiplyScalar(3), toneMapped: false, side: THREE.DoubleSide }));
  m.userData.own = true;
  return m;
}
function dropShot(id: number) {
  const m = shots.get(id)!;
  scene.remove(m);
  if (m.userData.own) (m.material as THREE.Material).dispose();
  shots.delete(id);
}
function updateShots(b: Battle) {
  seen.clear();
  for (const s of b.shots) {
    seen.add(s.id);
    let m = shots.get(s.id);
    if (!m) {
      m = makeShot(s.fam);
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
  for (const id of shots.keys()) if (!seen.has(id)) dropShot(id);
}

const meteorGeo = new THREE.IcosahedronGeometry(0.42, 2);
const meteorMat = new THREE.MeshPhysicalMaterial({ color: 0x6b3a2a, roughness: 0.35, clearcoat: 1, emissive: 0xff7a1a, emissiveIntensity: 0.35 });
const meteors = new Map<number, { m: THREE.Mesh; t: number; from: THREE.Vector3; to: THREE.Vector3 }>();
export function dropMeteor(id: number, x: number, y: number) {
  const to = toW(x, y, 0.3), from = to.clone().add(new THREE.Vector3(-1.2, 7, -1.5));
  const m = new THREE.Mesh(meteorGeo, meteorMat);
  m.position.copy(from);
  m.castShadow = true;
  scene.add(m);
  meteors.set(id, { m, t: 0, from, to });
}
export function endMeteor(id: number) {
  const m = meteors.get(id);
  if (!m) return;
  scene.remove(m.m);
  meteors.delete(id);
}

export function clearActors() {
  for (let i = 0; i < SLOTS; i++) removeUnit(i);
  for (const id of [...enemies.keys()]) disposeEnemy(id);
  for (const id of [...shots.keys()]) dropShot(id);
  for (const id of [...meteors.keys()]) endMeteor(id);
}
/** `rate` is how fast battle time runs right now (0 while paused). */
export function updateActors(b: Battle | null, dt: number, t: number, rate: number, inLobby: boolean) {
  tNow = t;
  if (inLobby) updateHeroes(t);
  updateUnits(dt, t, !!b && b.partyT > 0);
  if (!b) return;
  if (rate > 0) updateEnemies(b, dt, t);
  updateShots(b);
  for (const mm of meteors.values()) {
    mm.t = Math.min(1, mm.t + (dt * rate) / 0.55);
    mm.m.position.lerpVectors(mm.from, mm.to, mm.t * mm.t);
    mm.m.rotation.x += dt * 8;
    if (rate > 0) trail(mm.m.position, 0xff9a3c, 0.16);
  }
}

// ----------------------------------------------------------------------------- portraits: render the toys to images for the DOM UI
let studio: { r: THREE.WebGLRenderer; sc: THREE.Scene; cam: THREE.PerspectiveCamera } | null = null;
const cache = new Map<string, string>();
function openStudio() {
  if (studio) return studio;
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  r.setSize(256, 256);
  r.toneMapping = THREE.ACESFilmicToneMapping;
  r.toneMappingExposure = 0.92;
  const sc = new THREE.Scene();
  sc.environment = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture;
  sc.environmentIntensity = 0.45;
  const d = new THREE.DirectionalLight(0xffffff, 2);
  d.position.set(-2, 4, 5);
  sc.add(new THREE.HemisphereLight(0xfff0f6, 0xffc9a8, 0.5), d);
  return (studio = { r, sc, cam: new THREE.PerspectiveCamera(26, 1, 0.1, 20) });
}
function shoot(key: string, make: () => { obj: THREE.Object3D; y: number; dist: number }) {
  const hit = cache.get(key);
  if (hit) return hit;
  const { r, sc, cam } = openStudio();
  const { obj, y, dist } = make();
  sc.add(obj);
  cam.position.set(0.6, y + 0.35, dist);
  cam.lookAt(0, y, 0);
  r.render(sc, cam);
  const url = r.domElement.toDataURL('image/png');
  sc.remove(obj);
  cache.set(key, url);
  return url;
}
export const portrait = (fam: number, lk: Look = { skin: null, hat: null }, grade = 0) =>
  shoot(`f${fam}|${lk.skin ?? ''}|${lk.hat ?? ''}|${grade}`, () => {
    const m = makeFairy(fam as Fam, grade, lk, false);
    m.g.rotation.y = 0.12;
    const tall = !!lk.hat || grade >= 3;
    return { obj: m.g, y: tall ? 0.62 : 0.5, dist: grade === 4 ? 3.9 : tall ? 3.5 : 3.1 };
  });
export const enemyPortrait = (kind: EnemyKind) =>
  shoot(`e${kind}`, () => {
    const { model } = enemyToy(kind, M.ENEMY_MODELS[kind].jelly ? M.jellyMat : M.toyMat);
    model.rotation.y = 0.5;
    const boss = !!ENEMIES[kind].boss;
    return { obj: model, y: boss ? 0.52 : kind === 'snail' ? 0.5 : 0.44, dist: boss ? 3.3 : 2.8 };
  });
