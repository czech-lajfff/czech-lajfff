// Síť zdí propustí v jezech: kvádry s krycími deskami, u hladiny tmavý mokrý pruh s řasou, proti proudu svodidlo z klád.
// Souřadnice textury mají měřítka nábřeží (embankment.ts), kámen tedy kreslí jeho materiál včetně Ultra.
import * as THREE from 'three';
import { mulberry32, pointInRing } from '../core/util';
import type { WeirWall } from './weirWalls';

const FACE = new THREE.Color(0x918675), CAP = new THREE.Color(0xab9f8c), ALGAE = new THREE.Color(0x5c5e4a), WOOD = new THREE.Color(0x6f6252);
/** líc a krycí desky podle zdiva */
const TONES = { rubble: [new THREE.Color(0x7f7d74), new THREE.Color(0x98958a)], concrete: [new THREE.Color(0x8e8e88), new THREE.Color(0xa3a39c)] };
/** výška krycích desek; mokrý pruh nad hladinou: plně tmavý, a kde končí; po kolika metrech se na betonu mění jeho výška */
const SLAB = 0.26, WET = 0.05, DAMP = 0.62, RIPPLE = 2.4;
/** jak vysoko v místě voda smáčí zeď (0–1): podle polohy, sousední stěny tak v rohu navazují */
const splash = (x: number, z: number): number => 0.5 + 0.3 * Math.sin(x * 1.7 + z * 0.9) + 0.2 * Math.sin(z * 2.9 - x * 1.1 + 1.3);

/** `ends` dostane počet vrcholů po každé zdi, aby šlo kreslit jen blízké */
export function weirWallGeometry(walls: readonly WeirWall[], ends?: number[]): THREE.BufferGeometry {
  const pos: number[] = [], rgb: number[] = [], uv: number[] = [], crowns: number[] = [];
  const tri = (v: number[][], c: THREE.Color[], t?: number[][]) => {
    for (let i = 0; i < 3; i++) { pos.push(...v[i]); rgb.push(c[i].r, c[i].g, c[i].b); uv.push(...(t ? t[i] : [0.1, 0.2])); }
  };
  walls.forEach((w, k) => {
    if (w.kind === 'logs') logs(w, k, tri); else stone(w, tri, () => crowns.push(pos.length / 3 - 3));
    ends?.push(pos.length / 3);
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(rgb, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.computeVertexNormals();
  // korunu osvětluj jako celek, úzké trojúhelníky na jejím zlomu mají vlastní normálu skoro vodorovnou
  for (const i of crowns) for (let k = 0; k < 3; k++) geo.attributes.normal.setXYZ(i + k, 0, 1, 0);
  return geo;
}

/**
 * Trojúhelníky koruny. Rovnou stačí rozdělit libovolně, u klesající musí jít napříč zdí: trojúhelník mezi vzdálenými body obrysu
 * by vedl tětivou pod okrajem nebo nad ním a mezi korunou a lícem by zela díra.
 */
function crownFaces(ring: THREE.Vector2[], top: readonly number[], tx: number, tz: number): number[][] {
  if (Math.max(...top) - Math.min(...top) < 0.02) return THREE.ShapeUtils.triangulateShape(ring, []);
  const n = ring.length, s = ring.map((q) => q.x * tx + q.y * tz), from = s.indexOf(Math.min(...s)), to = s.indexOf(Math.max(...s)), flat = ring.flatMap((q) => [q.x, q.y]);
  // obě strany obrysu od začátku ke konci; mezi nimi sled příček s nejmenším součtem délek
  const side = (step: number) => { const q = [from]; for (let i = from; i !== to;) q.push((i = (i + step + n) % n)); return q; };
  const A = side(1), B = side(-1), w = B.length, cost = new Float64Array(A.length * w);
  /** délka příčky; dlouhá a ta, která jde vedle zubu v obrysu přes vodu, se vyplatí jen z nouze */
  const rung = (i: number, j: number) => {
    const a = ring[A[i]], b = ring[B[j]], d = a.distanceTo(b);
    return d < 30 && [0.2, 0.5, 0.8].every((t) => d < 0.01 || pointInRing(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, flat)) ? d : d + 1000;
  };
  const before = (i: number, j: number) => [i ? cost[(i - 1) * w + j] : Infinity, j ? cost[i * w + j - 1] : Infinity];
  for (let i = 0; i < A.length; i++) for (let j = 0; j < w; j++) cost[i * w + j] = i || j ? Math.min(...before(i, j)) + (i === 0 && j === 1 || i === 1 && j === 0 ? 0 : rung(i, j)) : 0;
  const out: number[][] = [];
  for (let i = A.length - 1, j = w - 1; i || j;) {
    const [a, b] = before(i, j);
    if (a <= b) { out.push([A[i - 1], A[i], B[j]]); i--; } else { out.push([A[i], B[j], B[j - 1]]); j--; }
  }
  return out.filter((f) => new Set(f).size === 3);
}

type Tri = (v: number[][], c: THREE.Color[], t?: number[][]) => void;

function stone({ tone, p, top, water, base, axis: [ox, oz, tx, tz] }: WeirWall, tri: Tri, crown: () => void): void {
  const [face, cap] = tone ? TONES[tone] : [FACE, CAP];
  const n = top.length;
  let s = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, ax = p[i * 2], az = p[i * 2 + 1], bx = p[j * 2], bz = p[j * 2 + 1], e = s + Math.hypot(bx - ax, bz - az);
    // u hladiny zeď vlhne nestejně vysoko; hladký beton dělicích zdí by jinak měl na okraji pruhu rovnou čáru
    const steps = tone === 'concrete' ? Math.max(1, Math.ceil((e - s) / RIPPLE)) : 1, mix = (a: number, b: number, t: number) => a + (b - a) * t;
    const column = (t: number) => {
      const x = mix(ax, bx, t), z = mix(az, bz, t), crown = mix(top[i], top[j], t), level = mix(water[i], water[j], t), h = splash(x, z);
      return { x, z, u: mix(s, e, t) / 5, rows: [base, Math.min(level + WET + 0.16 * h, crown - SLAB), Math.min(level + DAMP * (0.6 + 0.8 * h), crown - SLAB), crown - SLAB, crown] };
    };
    for (let k = 0, a = column(0); k < steps; k++) {
      const b = column((k + 1) / steps), A = a.rows, B = b.rows;
      for (let r = 0; r < 4; r++) {
        const lo = r === 3 ? cap : r < 2 ? ALGAE : face, hi = r === 3 ? cap : r < 1 ? ALGAE : face;
        if (A[r + 1] - A[r] < 0.005 && B[r + 1] - B[r] < 0.005) continue;
        const a0 = [a.x, A[r], a.z], a1 = [a.x, A[r + 1], a.z], b0 = [b.x, B[r], b.z], b1 = [b.x, B[r + 1], b.z];
        tri([a0, a1, b0], [lo, hi, lo], [[a.u, A[r]], [a.u, A[r + 1]], [b.u, B[r]]]);
        tri([b0, a1, b1], [lo, hi, hi], [[b.u, B[r]], [a.u, A[r + 1]], [b.u, B[r + 1]]]);
      }
      a = b;
    }
    s = e;
  }
  const ring = top.map((_, i) => new THREE.Vector2(p[i * 2], p[i * 2 + 1]));
  for (const f of crownFaces(ring, top, tx, tz)) {
    // tři body na jedné hraně dají trojúhelník bez plochy s nahodilou normálou
    if (THREE.ShapeUtils.area(f.map((i) => ring[i])) < 0.02) continue;
    const q = [f[0], f[2], f[1]];
    tri(q.map((i) => [p[i * 2], top[i], p[i * 2 + 1]]), [cap, cap, cap], q.map((i) => {
      const x = p[i * 2] - ox, z = p[i * 2 + 1] - oz;
      return [(x * tx + z * tz) / 4, (z * tx - x * tz) / 1.2];
    }));
    crown();
  }
}

/** klády od hlavy propusti šikmo k vodě: uprostřed nejvýš, ke krajům klesají, na špičce se sbíhají */
function logs({ p, top, water, axis: [ox, oz, tx, tz] }: WeirWall, seed: number, tri: Tri): void {
  const rnd = mulberry32(seed * 97 + 11), n = top.length, s = top.map((_, i) => (p[i * 2] - ox) * tx + (p[i * 2 + 1] - oz) * tz), d = top.map((_, i) => (p[i * 2 + 1] - oz) * tx - (p[i * 2] - ox) * tz);
  const end = Math.max(...s), high = Math.max(...top), low = water[0];
  /** krajní body obrysu ve vzdálenosti q od špičky */
  const span = (q: number): [number, number] => {
    let a = Infinity, b = -Infinity;
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; if ((s[i] <= q) !== (s[j] <= q)) { const v = d[i] + ((d[j] - d[i]) * (q - s[i])) / (s[j] - s[i]); a = Math.min(a, v); b = Math.max(b, v); } }
    return a < b ? [a, b] : [0, 0];
  };
  const COUNT = 9;
  for (let k = 0; k < COUNT; k++) {
    const t = k / (COUNT - 1), side = Math.abs(t * 2 - 1);
    const at = (q: number): THREE.Vector3 => {
      const [a, b] = span(Math.min(end - 0.05, Math.max(1.2, q))), v = a + 0.2 + (b - a - 0.4) * t, y = low + 0.05 + (high - low - 0.25) * (q / end) ** 0.8 - side ** 2 * (0.25 + 0.75 * (q / end));
      return new THREE.Vector3(ox + tx * q - tz * v, y, oz + tz * q + tx * v);
    };
    const tip = 0.3 + side * 1.4 + rnd() * 0.5, cut = end * (0.42 + rnd() * 0.2);
    for (const [from, to] of [[tip, cut], [cut + 0.06, end + 0.3]]) log(at(from), at(to), 0.2 + rnd() * 0.05, 0.22 + rnd() * 0.05, WOOD.clone().multiplyScalar(0.75 + rnd() * 0.45), tri);
  }
}

function log(a: THREE.Vector3, b: THREE.Vector3, ra: number, rb: number, c: THREE.Color, tri: Tri): void {
  const dir = b.clone().sub(a).normalize(), u = new THREE.Vector3(-dir.z, 0, dir.x).normalize(), v = dir.clone().cross(u), N = 8, cut = c.clone().multiplyScalar(1.35);
  const ring = (o: THREE.Vector3, r: number) => Array.from({ length: N }, (_, i) => { const w = (i / N) * Math.PI * 2; return o.clone().addScaledVector(u, Math.cos(w) * r).addScaledVector(v, Math.sin(w) * r).toArray(); });
  const A = ring(a, ra), B = ring(b, rb);
  for (let i = 0; i < N; i++) {
    const j = (i + 1) % N;
    tri([A[i], A[j], B[i]], [c, c, c]); tri([B[i], A[j], B[j]], [c, c, c]);
    if (i > 0 && j) { tri([A[0], A[j], A[i]], [cut, cut, cut]); tri([B[0], B[i], B[j]], [cut, cut, cut]); }
  }
}
