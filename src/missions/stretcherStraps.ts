import * as THREE from 'three';
import { BONE } from '../player/avatarPose';
import type { Avatar } from '../player/Avatar';

/** Kde pás vychází z rámu nosítek vedle podložky (m). */
const EDGE = 0.312, BASE = 0.545;
/** Horní hrana podložky, přes kterou se pás ohýbá. */
const PAD = { x: 0.304, y: 0.654 } as const;
/** Šířka a tloušťka popruhu a mezera nad oděvem (m). */
const WIDTH = 0.05, THICK = 0.004, GAP = 0.008;
/** Nejvíc vrcholů postavy, ze kterých se bere tvar těla pod pásem. */
const SAMPLES = 6000;

export type Profile = [number, number][];

/** Napnutý pás přes body průřezu [x, y]: horní konvexní obal od jednoho okraje podložky ke druhému. */
export function strapProfile(points: Iterable<readonly [number, number]>): Profile {
  const sorted: Profile = [[-EDGE, BASE], [-PAD.x, PAD.y], [PAD.x, PAD.y], [EDGE, BASE]];
  for (const [x, y] of points) if (Math.abs(x) < PAD.x - 0.005 && y > PAD.y - GAP) sorted.push([x, y + GAP]);
  sorted.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const hull: Profile = [];
  for (const p of sorted) {
    while (hull.length > 1) {
      const a = hull[hull.length - 2], b = hull[hull.length - 1];
      if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) < 0) break;
      hull.pop();
    }
    hull.push(p);
  }
  return hull;
}

/** Popruh podél profilu ve vzdálenosti `z` od středu nosítek a přezka nad ním. */
function addStrap(profile: Profile, z: number, position: number[], color: number[]): void {
  const quad = (c: THREE.Color, ...v: [number, number, number][]) => {
    for (const i of [0, 1, 2, 0, 2, 3]) { position.push(...v[i]); color.push(c.r, c.g, c.b); }
  };
  const band = (a: [number, number], b: [number, number], half: number, thick: number, c: THREE.Color) => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / l * thick, ny = (b[0] - a[0]) / l * thick;
    const at = (p: [number, number], up: number, side: number): [number, number, number] => [p[0] + nx * up, p[1] + ny * up, z + side * half];
    quad(c, at(a, 1, -1), at(a, 1, 1), at(b, 1, 1), at(b, 1, -1));
    for (const s of [-1, 1]) quad(c, ...(s > 0 ? [at(a, 0, s), at(b, 0, s), at(b, 1, s), at(a, 1, s)] : [at(b, 0, s), at(a, 0, s), at(a, 1, s), at(b, 1, s)]) as [number, number, number][]);
  };
  for (let i = 1; i < profile.length; i++) band(profile[i - 1], profile[i], WIDTH / 2, THICK, WEBBING);
  // Přezka leží na nejdelším rovném úseku u středu těla.
  let top = 1;
  const score = (i: number) => Math.hypot(profile[i][0] - profile[i - 1][0], profile[i][1] - profile[i - 1][1]) - Math.abs(profile[i][0] + profile[i - 1][0]);
  for (let i = 2; i < profile.length; i++) if (score(i) > score(top)) top = i;
  const [a, b] = [profile[top - 1], profile[top]], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const d = [(b[0] - a[0]) / l * 0.032, (b[1] - a[1]) / l * 0.032];
  band([m[0] - d[0], m[1] - d[1]], [m[0] + d[0], m[1] + d[1]], WIDTH / 2 + 0.006, 0.014, BUCKLE);
}
const WEBBING = new THREE.Color(0xb8431c), BUCKLE = new THREE.Color(0x2a2e31);

/** Pásy přes hrudník a stehna podle skutečného tvaru ležícího pacienta i s oděvem, v souřadnicích nosítek. */
export function strapGeometry(patient: Avatar, stretcher: THREE.Object3D): THREE.BufferGeometry {
  // `updateWorldMatrix` by u SkinnedMesh neobnovilo bindMatrixInverse.
  patient.root.updateWorldMatrix(true, false);
  patient.root.updateMatrixWorld(true);
  stretcher.updateWorldMatrix(true, false);
  const toBed = stretcher.matrixWorld.clone().invert(), v = new THREE.Vector3(), bones = patient.bones;
  const z = (bone: number) => v.setFromMatrixPosition(bones[bone].matrixWorld).applyMatrix4(toBed).z;
  // Přes prsa a paže pod rameny, ne u krku.
  const chest = THREE.MathUtils.lerp(z(BONE.HEAD), z(BONE.PELVIS), 0.36), legs = THREE.MathUtils.lerp(z(BONE.L_THIGH), z(BONE.L_SHIN), 0.7);
  const meshes: THREE.SkinnedMesh[] = [];
  let total = 0;
  patient.root.traverseVisible(o => {
    const mesh = o as THREE.SkinnedMesh;
    if (mesh.isSkinnedMesh && mesh.layers.mask) { meshes.push(mesh); total += mesh.geometry.attributes.position.count; }
  });
  const near: [Profile, Profile] = [[], []], step = Math.max(1, Math.ceil(total / SAMPLES));
  const cuts = [chest, legs];
  for (const mesh of meshes) {
    const n = mesh.geometry.attributes.position.count, at = (i: number) => mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld).applyMatrix4(toBed);
    // Podrobná postava má vrcholy hustě a stačí jejich výběr; u řídké se průřez bere z hran, které pás kříží.
    if (step > 1) {
      for (let i = 0; i < n; i += step) { at(i); cuts.forEach((z0, k) => { if (Math.abs(v.z - z0) < WIDTH / 2 + 0.01) near[k].push([v.x, v.y]); }); }
      continue;
    }
    const p = new Float32Array(n * 3), index = mesh.geometry.index;
    for (let i = 0; i < n; i++) at(i).toArray(p, i * 3);
    for (let t = 0, m = index?.count ?? n; t < m; t++) {
      const a = (index ? index.getX(t) : t) * 3, next = t % 3 === 2 ? t - 2 : t + 1, b = (index ? index.getX(next) : next) * 3;
      cuts.forEach((z0, k) => {
        for (const z1 of [z0 - WIDTH / 2, z0 + WIDTH / 2]) {
          if ((p[a + 2] - z1) * (p[b + 2] - z1) >= 0) continue;
          const f = (z1 - p[a + 2]) / (p[b + 2] - p[a + 2]);
          near[k].push([p[a] + (p[b] - p[a]) * f, p[a + 1] + (p[b + 1] - p[a + 1]) * f]);
        }
      });
    }
  }
  const position: number[] = [], color: number[] = [];
  addStrap(strapProfile(near[0]), chest, position, color);
  addStrap(strapProfile(near[1]), legs, position, color);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  g.computeVertexNormals();
  return g;
}
