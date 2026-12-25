// Tráva na korunách hradeb: terén tam žádný není (koruna je díl modelu), proto má plocha povrch `KIND.turf` v barvě
// a ročním období okolního trávníku (stone.ts) a trsy stébel, které se kreslí jen zblízka s ostatní drobnou výzdobou.
import * as THREE from 'three';
import { mulberry32 } from '../../../core/util';
import { KIND, type Mason, type Stone } from './mason';

/** letní barva trávníku z malované textury (groundPaint.ts) ztlumená stejně jako trávník Ultra (`TURF` v groundShader.ts) */
export const TURF_STONE: Stone = { color: '#607c41', kind: KIND.turf, rough: 1 };
/** `soot` 1 = stéblo: pata tmavá, špička světlá podle `ao` ve vrcholech */
const BLADE: Stone = { ...TURF_STONE, soot: 1 };
const UP = new THREE.Vector3(0, 1, 0), NORMALS: [THREE.Vector3, THREE.Vector3, THREE.Vector3] = [UP, UP, UP];

/** Trsy po třech stéblech na čtyřúhelnících trávy, `count` je počet trsů celkem; kde `density` vrátí 0, tráva neroste. */
export function tufts(m: Mason, quads: number[][], count: number, density: (x: number, z: number) => number, seed: number): void {
  const rnd = mulberry32(seed), p = quads.map((q) => [0, 3, 6, 9].map((i) => new THREE.Vector3(q[i], q[i + 1], q[i + 2])));
  const tris = p.flatMap(([a, b, c, d]) => [[a, b, c], [a, c, d]]), sum: number[] = [], e = new THREE.Vector3(), f = new THREE.Vector3();
  let total = 0;
  for (const [a, b, c] of tris) sum.push(total += e.subVectors(b, a).cross(f.subVectors(c, a)).length() / 2);
  m.fine(() => {
    for (let i = 0; i < count; i++) {
      const at = rnd() * total;
      let u = rnd(), v = rnd();
      const pick = rnd(), [a, b, c] = tris[Math.max(0, sum.findIndex((s) => s >= at))];
      if (u + v > 1) { u = 1 - u; v = 1 - v; }
      const x = a.x + (b.x - a.x) * u + (c.x - a.x) * v, y = a.y + (b.y - a.y) * u + (c.y - a.y) * v, z = a.z + (b.z - a.z) * u + (c.z - a.z) * v;
      if (pick >= density(x, z)) continue;
      const turn = rnd() * Math.PI * 2, tall = 0.09 + 0.13 * rnd() * rnd();
      for (let j = 0; j < 3; j++) {
        const w = turn + j * 2.1 + rnd(), h = tall * (0.75 + 0.5 * rnd()), lean = h * (0.25 + 0.5 * rnd()), half = 0.012 + 0.012 * rnd();
        const dx = Math.cos(w), dz = Math.sin(w), ox = x + dx * 0.03, oz = z + dz * 0.03;
        m.tri(new THREE.Vector3(ox + dz * half, y - 0.02, oz - dx * half), new THREE.Vector3(ox - dz * half, y - 0.02, oz + dx * half), new THREE.Vector3(ox + dx * lean, y + h, oz + dz * lean), BLADE, NORMALS, null, [0.3, 0.3, 1]);
      }
    }
  });
}
