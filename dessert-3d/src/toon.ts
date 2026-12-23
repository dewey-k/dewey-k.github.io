// The storybook look: soft two-tone shading and a hand-drawn outline, shared by every model.
// Each toy is merged into one vertex-coloured geometry, plus an inflated "hull" whose back faces draw the line.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
/** Sphere with only as many facets as its size needs: these toys are 60 to 150 pixels tall on a phone. */
export const sph = (r: number, w = 26, h = 18) => {
  const cap = r < 0.03 ? 6 : r < 0.06 ? 10 : r < 0.13 ? 14 : r < 0.3 ? 18 : 28;
  const ww = Math.min(w, cap);
  return new THREE.SphereGeometry(r, ww, Math.min(h, Math.max(4, Math.round(ww * 0.68))));
};
export const INK = 0x4a3330;

const LINE = new THREE.Color(0x6b4438);
const SMOOTH = new Set(['SphereGeometry', 'TorusGeometry', 'CapsuleGeometry', 'LatheGeometry', 'TubeGeometry']);

/** Average normals that share a position, so hard edges do not tear the outline open. */
function weldNormals(g: THREE.BufferGeometry) {
  const p = g.attributes.position, n = g.attributes.normal as THREE.BufferAttribute;
  const sum = new Map<string, THREE.Vector3>();
  const key = (i: number) => `${Math.round(p.getX(i) * 2e3)},${Math.round(p.getY(i) * 2e3)},${Math.round(p.getZ(i) * 2e3)}`;
  for (let i = 0; i < p.count; i++) {
    const k = key(i), s = sum.get(k) ?? new THREE.Vector3();
    sum.set(k, s.add(V(n.getX(i), n.getY(i), n.getZ(i))));
  }
  for (const s of sum.values()) s.normalize();
  for (let i = 0; i < p.count; i++) {
    const s = sum.get(key(i))!;
    n.setXYZ(i, s.x, s.y, s.z);
  }
}
const paint = (g: THREE.BufferGeometry, c: THREE.Color) => {
  const arr = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < arr.length; i += 3) arr.set([c.r, c.g, c.b], i);
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
};

export class Builder {
  private parts: THREE.BufferGeometry[] = [];
  private hull: THREE.BufferGeometry[] = [];
  private put(geo: THREE.BufferGeometry, color: number, pos: THREE.Vector3, rot: THREE.Vector3, scale: THREE.Vector3, line: boolean) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.deleteAttribute('uv');
    g.applyMatrix4(new THREE.Matrix4().compose(pos, new THREE.Quaternion().setFromEuler(new THREE.Euler(rot.x, rot.y, rot.z, 'YXZ')), scale));
    const c = new THREE.Color(color);
    if (line) {
      const h = g.clone();
      if (!SMOOTH.has(geo.type)) weldNormals(h);
      paint(h, c.clone().lerp(LINE, 0.78).multiplyScalar(0.92));
      this.hull.push(h);
    }
    paint(g, c);
    this.parts.push(g);
    return this;
  }
  /** A part with an outline. */
  add(geo: THREE.BufferGeometry, color: number, pos: THREE.Vector3, rot = V(0, 0, 0), scale = V(1, 1, 1)) {
    return this.put(geo, color, pos, rot, scale, true);
  }
  /** Drawn-on detail (eyes, cheeks, seeds): no outline. */
  dot(geo: THREE.BufferGeometry, color: number, pos: THREE.Vector3, rot = V(0, 0, 0), scale = V(1, 1, 1)) {
    return this.put(geo, color, pos, rot, scale, false);
  }
  build() {
    const g = mergeGeometries(this.parts, false)!;
    g.computeBoundingSphere();
    if (this.hull.length) g.userData.hull = mergeGeometries(this.hull, false)!;
    return g;
  }
}

// ---- materials ----
const ramp = (() => {
  const n = 64, d = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const k = THREE.MathUtils.smoothstep(i / (n - 1), 0.46, 0.62);
    d[i] = Math.round(255 * (0.5 + 0.5 * k));
  }
  const t = new THREE.DataTexture(d, n, 1, THREE.RedFormat);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
})();
export const toonMat = (o: THREE.MeshToonMaterialParameters = {}) => new THREE.MeshToonMaterial({ gradientMap: ramp, ...o });
export const toyMat = toonMat({ vertexColors: true, side: THREE.DoubleSide });

const lineMat = (w: number) => {
  const m = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', `vec3 transformed = position + normalize(normal) * ${w.toFixed(4)};`);
  };
  m.customProgramCacheKey = () => `line${w}`;
  return m;
};
const lines = new Map<number, THREE.Material>();
/** A mesh with its outline attached. `line` is the outline width in model units. */
export function toy(geo: THREE.BufferGeometry, mat: THREE.Material = toyMat, line = 0.02) {
  const m = new THREE.Mesh(geo, mat);
  const hull = geo.userData.hull as THREE.BufferGeometry | undefined;
  if (hull) {
    if (!lines.has(line)) lines.set(line, lineMat(line));
    m.add(new THREE.Mesh(hull, lines.get(line)!));
  }
  return m;
}
