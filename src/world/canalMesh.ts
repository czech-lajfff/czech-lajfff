// Kamenné zdi, krycí desky a dno Čertovky na Kampě (canal.ts). Barvy a měřítko textury jsou stejné jako u zdí propustí
// (weirWallMesh.ts), kvádry a spáry dokreslí shader bez textury. Celé koryto je jeden draw call.
import * as THREE from 'three';
import { applyLampLight } from './lampLight';
import { applySnow } from './surfaceWeather';
import { CANAL_BOX, CANAL_DEPTH, canalInset, type Canal } from './canal';

const FACE = new THREE.Color(0x918675), CAP = new THREE.Color(0xab9f8c), ALGAE = new THREE.Color(0x565943), BED = new THREE.Color(0x4a4636);
/** deska: šířka na břeh, výška nad dlažbou u vody (k břehu se svažuje pod dlažbu), tloušťka (m); zakrývá okraj řezu v terénu */
const CAP_WIDE = 0.55, CAP_RISE = 0.07, SLAB = 0.26;
/** mokrý pruh nad hladinou: plně tmavý, a kde končí */
const WET = 0.14, DAMP = 0.42;
/** líc ustupuje za obrys, aby stěna domu stojícího přímo ve vodě zůstala před ním (m) */
const BACK = 0.05;
/** nejdelší díl zdi, díl tam, kde břeh neklesá rovnoměrně o víc než BEND, a buňka dna (m) */
const STEP = 5, FINE = 1.5, BEND = 0.1, CELL = 5;

/** Kvádry 1,1 × 0,5 m ve vazbě a krycí desky po 1,2 m; zdálky přejdou v průměrný tón. */
export function canalMaterial(): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
  mat.defines = { ...mat.defines, CANAL_STONE: '' };
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vStone;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvStone = vec3(uv, normal.y);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vStone;
float stoneHash(vec2 p) { p = fract(p * vec2(0.1031, 0.11369)); p += dot(p, p + 34.56); return fract(p.x * p.y); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  bool top = vStone.z > 0.5; // dno má stálé uv, spáry na něm nevzniknou
  vec2 size = top ? vec2(1.2, 40.0) : vec2(1.1, 0.5), p = top ? vec2(vStone.x * 4.0, vStone.y + 20.0) : vec2(vStone.x * 5.0, vStone.y);
  vec2 q = p / size;
  if (!top) q.x += 0.5 * mod(floor(q.y), 2.0);
  vec2 e = min(fract(q), 1.0 - fract(q)) * size;
  float px = max(fwidth(p.x), fwidth(p.y));
  float joint = (1.0 - smoothstep(0.012, 0.03, min(e.x, e.y))) * (1.0 - smoothstep(0.02, 0.06, px));
  diffuseColor.rgb *= mix(1.0, 0.8 + 0.4 * stoneHash(floor(q)), 1.0 - smoothstep(0.12, 0.4, px)) * (1.0 - 0.42 * joint);
}`);
  };
  applyLampLight(mat, 'deck');
  applySnow(mat);
  return mat;
}

export interface CanalLevels { /** výška břehu */ bank(x: number, z: number): number; /** hladina úseku */ level(x: number, z: number): number }

export function canalGeometry(canal: Canal, { bank, level }: CanalLevels): THREE.BufferGeometry {
  const pos: number[] = [], rgb: number[] = [], uv: number[] = [], normal: number[] = [];
  const quad = (v: number[][], c: THREE.Color[], t: number[][], n: number[]) => {
    for (const i of [0, 1, 2, 2, 1, 3]) { pos.push(...v[i]); rgb.push(c[i].r, c[i].g, c[i].b); uv.push(...t[i]); normal.push(...n); }
  };
  // společný směr desky v rohu, aby mezi hranami nezůstala mezera
  const corner = new Map<string, [number, number]>(), key = (x: number, z: number) => `${x.toFixed(2)},${z.toFixed(2)}`;
  for (const e of canal.edges) for (const k of [key(e.ax, e.az), key(e.bx, e.bz)]) {
    const c = corner.get(k) ?? [0, 0];
    corner.set(k, [c[0] + e.nx, c[1] + e.nz]);
  }
  const miter = (x: number, z: number, nx: number, nz: number): [number, number] => {
    const [sx, sz] = corner.get(key(x, z))!, l = Math.hypot(sx, sz) || 1, ux = sx / l, uz = sz / l, cos = ux * nx + uz * nz;
    return cos < 0.35 ? [nx, nz] : [ux / Math.max(0.6, cos), uz / Math.max(0.6, cos)];
  };
  let s = 0;
  /** Deska jde mezi body rovně; kde by se od břehu odchýlila, čněla by nad ni dlažba. */
  const bends = (e: Canal['edges'][number], n: number) => {
    const at = (t: number) => bank(e.ax + (e.bx - e.ax) * t + e.nx * CAP_WIDE, e.az + (e.bz - e.az) * t + e.nz * CAP_WIDE);
    for (let i = 0; i < n; i++) for (const q of [0.25, 0.5, 0.75]) {
      if (at((i + q) / n) - at(i / n) * (1 - q) - at((i + 1) / n) * q > BEND) return true;
    }
    return false;
  };
  for (const e of canal.edges) {
    const len = Math.hypot(e.bx - e.ax, e.bz - e.az), whole = Math.max(1, Math.ceil(len / STEP));
    const n = bends(e, whole) ? Math.ceil(len / FINE) : whole, ma = miter(e.ax, e.az, e.nx, e.nz), mb = miter(e.bx, e.bz, e.nx, e.nz);
    const at = (i: number) => {
      const t = i / n, x = e.ax + (e.bx - e.ax) * t, z = e.az + (e.bz - e.az) * t, w = level(x, z);
      const m = i === 0 ? ma : i === n ? mb : [e.nx, e.nz], ox = x + m[0] * CAP_WIDE, oz = z + m[1] * CAP_WIDE;
      const land = Math.max(w + 0.35, bank(ox, oz)), top = Math.max(land, bank(x, z)) + CAP_RISE;
      return { x: x + m[0] * BACK, z: z + m[1] * BACK, ox, oz, land: land - 0.04, u: (s + len * t) / 5, top, rows: [w - CANAL_DEPTH - 0.3, w + WET, Math.min(w + DAMP, top - SLAB), top] };
    };
    const face = [-e.nx, 0, -e.nz], flip = (e.bx - e.ax) * e.nz - (e.bz - e.az) * e.nx > 0;
    let a = at(0);
    for (let i = 1; i <= n; i++) {
      const b = at(i), [p, q] = flip ? [b, a] : [a, b];
      for (let r = 0; r < 3; r++) {
        const lo = r < 2 ? ALGAE : FACE, hi = r < 1 ? ALGAE : FACE;
        if (p.rows[r + 1] - p.rows[r] < 0.005 && q.rows[r + 1] - q.rows[r] < 0.005) continue;
        quad([[p.x, p.rows[r], p.z], [q.x, q.rows[r], q.z], [p.x, p.rows[r + 1], p.z], [q.x, q.rows[r + 1], q.z]], [lo, lo, hi, hi],
          [[p.u, p.rows[r]], [q.u, q.rows[r]], [p.u, p.rows[r + 1]], [q.u, q.rows[r + 1]]], face);
      }
      quad([[p.x, p.top, p.z], [q.x, q.top, q.z], [p.ox, p.land, p.oz], [q.ox, q.land, q.oz]], [CAP, CAP, CAP, CAP],
        [[p.u * 1.25, 0], [q.u * 1.25, 0], [p.u * 1.25, 0.46], [q.u * 1.25, 0.46]], [0, 1, 0]);
      a = b;
    }
    s += len;
  }
  const B = CANAL_BOX;
  const stone = [[0.1, 0.2], [0.1, 0.2], [0.1, 0.2], [0.1, 0.2]], bed = [BED, BED, BED, BED];
  /** výška dna v dlaždici se středem x, z; mimo koryto nic */
  const floor = (x: number, z: number) => (x < B.minX || x > B.maxX || z < B.minZ || z > B.maxZ || canalInset(canal, x, z) < -3.6 ? undefined : level(x, z) - CANAL_DEPTH);
  for (let z = B.minZ; z < B.maxZ; z += CELL) for (let x = B.minX; x < B.maxX; x += CELL) {
    const cx = x + CELL / 2, cz = z + CELL / 2, y = floor(cx, cz);
    if (y === undefined) continue;
    quad([[x, y, z + CELL], [x + CELL, y, z + CELL], [x, y, z], [x + CELL, y, z]], bed, stone, [0, 1, 0]);
    // pod jezem dno klesne o spád hladin; bez svislé stěny by skokem prosvítala obloha
    for (const [nx, nz] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
      const low = floor(cx + nx * CELL, cz + nz * CELL);
      if (low === undefined || low > y - 0.01) continue;
      const mx = cx + nx * CELL / 2, mz = cz + nz * CELL / 2, rx = nz * CELL / 2, rz = -nx * CELL / 2;
      quad([[mx - rx, low, mz - rz], [mx + rx, low, mz + rz], [mx - rx, y, mz - rz], [mx + rx, y, mz + rz]], bed, stone, [nx, 0, nz]);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(rgb, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return geo;
}
