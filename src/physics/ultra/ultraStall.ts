// Trhové stánky v Ultra zblízka: pult a bedýnky z prken, zboží sypané na hromádku, kytice z jednotlivých květů a listů
// a hračky se zaoblenými hranami. Rozměry, sloupky a markýza odpovídají běžnému modelu (propModels.ts).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { at, UltraBuilder, type Surface } from '../../city/ultra/ultraBuilder';
import { objectMaterial } from '../../city/ultra/ultraMaterials';
import { ultraTexture } from '../../city/ultra/ultraTextures';
import { COUNTER_TOP, type StallGoods } from '../marketStalls';
import { AWNING_Y, STALL_LOOKS, type StallLook } from '../propModels';

type V3 = [number, number, number];
const OAK = '#a97b4c', FRAME = '#8a6038', POST = '#5a3d22', CRATE = '#c09a66', STRAW = '#8d7443';
const rgb = (hex: string, k: number) => '#' + new THREE.Color(hex).multiplyScalar(k).getHexString();

/** kus zboží v bedýnce: poloměr, poměr výšky k šířce a stavba v místních souřadnicích se středem v počátku */
interface Fruit { r: number; make: (b: UltraBuilder, m: THREE.Matrix4, r: number) => void }

/** soustružený plod; profil [poloměr, výška] v násobcích poloměru */
const turned = (b: UltraBuilder, m: THREE.Matrix4, r: number, profile: [number, number][], s: Surface, seg = 14) =>
  b.lathe(m, profile.map(([x, y]) => [x * r, y * r] as [number, number]), s, seg);
const APPLE: [number, number][] = [[0, -0.7], [0.28, -0.84], [0.62, -0.74], [0.93, -0.32], [1, 0.08], [0.9, 0.5], [0.62, 0.8], [0.32, 0.84], [0.12, 0.68], [0, 0.56]];
const PEAR: [number, number][] = [[0, -0.86], [0.5, -0.86], [0.88, -0.5], [0.95, -0.1], [0.78, 0.36], [0.5, 0.78], [0.36, 1.12], [0.16, 1.28], [0, 1.26]];

function apple(b: UltraBuilder, m: THREE.Matrix4, r: number, colors: string[]): void {
  turned(b, m, r, APPLE, { color: rgb(colors[Math.floor(b.rnd() * colors.length)], 0.85 + b.rnd() * 0.3), rough: 0.32 });
  b.add(new THREE.CylinderGeometry(r * 0.035, r * 0.05, r * 0.5, 5), m.clone().multiply(at(r * 0.05, r * 0.82, 0, 0, 0, -0.2)), { color: '#4a3020', rough: 0.9 });
}
function orange(b: UltraBuilder, m: THREE.Matrix4, r: number): void {
  b.add(new THREE.SphereGeometry(r, 16, 11).scale(1, 0.95, 1), m, { color: rgb('#e58a1f', 0.9 + b.rnd() * 0.18), rough: 0.52 });
  b.add(new THREE.CylinderGeometry(r * 0.08, r * 0.1, r * 0.06, 6), m.clone().multiply(at(0, r * 0.95, 0)), { color: '#6d7a35', rough: 0.9 });
}
function pear(b: UltraBuilder, m: THREE.Matrix4, r: number): void {
  turned(b, m, r, PEAR, { color: rgb(b.rnd() < 0.5 ? '#c9b23f' : '#b3ad45', 0.9 + b.rnd() * 0.2), rough: 0.5 });
  b.add(new THREE.CylinderGeometry(r * 0.035, r * 0.05, r * 0.45, 5), m.clone().multiply(at(0, r * 1.42, 0, 0, 0, 0.25)), { color: '#4a3020', rough: 0.9 });
}
function plum(b: UltraBuilder, m: THREE.Matrix4, r: number): void {
  b.add(new THREE.SphereGeometry(r, 13, 9).scale(0.92, 1.2, 0.92), m, { color: rgb('#5d2f55', 0.8 + b.rnd() * 0.4), rough: 0.42 });
}

/** Prohnutá ploška viditelná z obou stran: osa podél +y, střed líce míří k +z; `half` vrací polovinu šířky, `bend` posun do hloubky. */
function blade(b: UltraBuilder, m: THREE.Matrix4, len: number, half: (t: number) => number, bend: (t: number, u: number) => number, s: Surface, rows = 3, cols = 2, vein = 0): void {
  const pos: number[] = [], idx: number[] = [], w = cols + 1;
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) { const t = j / rows, u = i / cols * 2 - 1; pos.push(half(t) * u, len * t, bend(t, u)); }
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) { const a = j * w + i; idx.push(a, a + 1, a + w + 1, a, a + w + 1, a + w); }
  const shade = vein ? (p: THREE.Vector3) => 1 + vein * (1 - Math.min(1, Math.abs(p.x) / (len * 0.12))) : undefined;
  for (const back of [false, true]) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(back ? idx.flatMap((_, i) => (i % 3 ? [] : [idx[i], idx[i + 2], idx[i + 1]])) : idx);
    g.computeVertexNormals();
    b.add(g, m, s, shade);
  }
}

/** hlávka zelí: jádro a tři patra listů, které se kolem ní ovíjejí, se světlou žilnatinou */
function cabbage(b: UltraBuilder, m: THREE.Matrix4, r: number): void {
  b.add(new THREE.SphereGeometry(r * 0.93, 18, 12).scale(1, 0.92, 1), m, { color: rgb('#93b35c', 0.92 + b.rnd() * 0.14), rough: 0.55 });
  const turn = b.rnd() * 6.3, n = 9;
  for (let k = 0; k < n; k++) {
    // list obepíná kouli: šířka i výška jdou po jejím povrchu, okraj se zvedá a vlní
    const ring = Math.floor(k / 3), a = turn + k * 2.094 + ring * 0.9, top = [1.45, 1.1, 0.75][ring], span = [0.95, 1.1, 1.2][ring], lift = 1 + ring * 0.018, rows = 5, cols = 6, w = cols + 1;
    const pos: number[] = [], idx: number[] = [], tone: number[] = [];
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
      const t = j / rows, u = i / cols * 2 - 1, el = -1.1 + (top + 1.1) * t * (1 - 0.14 * u * u), az = a + u * span * Math.sin(Math.PI * (0.18 + 0.66 * t)), edge = Math.max(Math.abs(u), t) ** 6, R = r * (lift + edge * (0.05 + 0.035 * Math.sin(u * 9 + k + t * 5)));
      pos.push(Math.cos(el) * Math.sin(az) * R, Math.sin(el) * R * 0.92, Math.cos(el) * Math.cos(az) * R);
      tone.push(1 + 0.3 * Math.max(0, 1 - Math.abs(u) * 5) * (1 - 0.6 * t) + 0.12 * Math.max(0, 1 - Math.abs(Math.abs(u) - t * 0.7) * 7) - 0.1 * edge);
    }
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) { const q = j * w + i; idx.push(q, q + 1, q + w + 1, q, q + w + 1, q + w); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    let i = 0;
    b.add(g, m, { color: rgb(['#5f8f3a', '#739f45', '#86ad52'][2 - ring], 0.94 + b.rnd() * 0.14), rough: 0.6 }, () => tone[i++]);
  }
}

/**
 * Nasypání bedýnky: každý kus si z několika náhodných míst vybere to nejnižší a dosedne na dno nebo na sousedy, takže
 * neleží v řadách. Vrací středy a poloměry.
 */
export function heap(rnd: () => number, n: number, r: number, hw: number, hd: number, vary = 0.1): { x: number; y: number; z: number; r: number }[] {
  const out: { x: number; y: number; z: number; r: number }[] = [];
  for (let k = 0; k < n; k++) {
    const q = r * (1 - vary + rnd() * 2 * vary);
    let best = { x: 0, y: Infinity, z: 0, r: q };
    for (let i = 0; i < 60; i++) {
      const x = (rnd() * 2 - 1) * (hw - q), z = (rnd() * 2 - 1) * (hd - q);
      let y = q;
      for (const o of out) { const d2 = (o.x - x) ** 2 + (o.z - z) ** 2, s = (o.r + q) * 0.97; if (d2 < s * s) y = Math.max(y, o.y + Math.sqrt(s * s - d2)); }
      // hromádka je vyšší uprostřed
      const cost = y + 0.25 * Math.hypot(x / hw, z / hd) * r;
      if (cost < best.y + 0.25 * Math.hypot(best.x / hw, best.z / hd) * r) best = { x, y, z, r: q };
    }
    out.push(best);
  }
  return out;
}

const CRATE_W = 0.4, CRATE_D = 0.5, CRATE_H = 0.115;
/** bedýnka z latěk se zbožím; `fill` = výška podestýlky nade dnem */
function crate(b: UltraBuilder, x: number, z: number, turn: number, fruit: Fruit, n: number, fill: number, tilt: number): void {
  const m = at(x, COUNTER_TOP, z, 0, turn), put = (q: THREE.Matrix4) => m.clone().multiply(q), hw = CRATE_W / 2, hd = CRATE_D / 2, slat = 0.046;
  for (const y of [0.032, 0.088]) {
    for (const s of [-1, 1]) {
      b.board(put(at(0, y, s * (hd - 0.005))), CRATE_W, slat, 0.009, { color: CRATE }, 0.14);
      b.board(put(at(s * (hw - 0.005), y, 0, 0, Math.PI / 2)), CRATE_D - 0.02, slat, 0.009, { color: CRATE }, 0.14);
    }
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.board(put(at(sx * (hw - 0.021), CRATE_H / 2 + 0.004, sz * (hd - 0.021), 0, 0, Math.PI / 2)), CRATE_H + 0.012, 0.022, 0.022, { color: rgb(CRATE, 0.8) });
  b.box(put(at(0, fill / 2 + 0.004, 0)), CRATE_W - 0.024, fill, CRATE_D - 0.024, { color: STRAW, rough: 0.95 });
  for (const f of heap(b.rnd, n, fruit.r, hw - 0.014, hd - 0.014)) {
    const spin = at(f.x, fill + f.y, f.z, (b.rnd() - 0.5) * tilt, b.rnd() * 6.3, (b.rnd() - 0.5) * tilt);
    fruit.make(b, put(spin), f.r);
  }
}

function produce(b: UltraBuilder): void {
  crate(b, -0.97, 0.44, 0.05, { r: 0.043, make: (q, m, r) => apple(q, m, r, ['#a8241d', '#b8372a', '#8f1f1c', '#b5532f']) }, 24, 0.03, 1.5);
  crate(b, -0.51, 0.46, -0.04, { r: 0.043, make: orange }, 24, 0.03, 2.4);
  crate(b, 0.43, 0.45, 0.03, { r: 0.09, make: cabbage }, 7, 0.02, 0.7);
  let k = 0;
  // hrušky a švestky v jedné bedýnce oddělené latí
  crate(b, 0.9, 0.44, -0.06, { r: 0.037, make: (q, m, r) => (k++ % 3 ? plum(q, m, r * 0.72) : pear(q, m, r)) }, 34, 0.035, 2.2);
}

/** kopretina: žlutý střed a dvě řady okvětních lístků; tulipán: šest lístků do pohárku; růže: stočené vrstvy */
type Bloom = 'daisy' | 'tulip' | 'rose';
function bloom(b: UltraBuilder, m: THREE.Matrix4, kind: Bloom, r: number, color: string): void {
  const s: Surface = { color, rough: 0.7 }, petal = (n: number, len: number, wide: number, open: number, lift: number, from: number, turn: number, tone: number) => {
    for (let i = 0; i < n; i++) blade(b, m.clone().multiply(at(0, lift, 0, 0, turn + i / n * Math.PI * 2, 0)).multiply(at(0, 0, from, open, 0, 0)), len, (t) => wide * Math.sin(Math.PI * (0.12 + 0.76 * t)) ** 0.7, (t, u) => (kind === 'daisy' ? -0.12 * len * t * t : -0.35 * len * Math.sin(Math.PI * t) + 0.25 * wide * u * u), { ...s, color: rgb(color, tone * (0.92 + b.rnd() * 0.16)) }, 2, 2);
  };
  if (kind === 'daisy') {
    petal(11, r, r * 0.21, Math.PI / 2 - 0.12, 0, r * 0.12, b.rnd(), 1); petal(9, r * 0.8, r * 0.2, Math.PI / 2 - 0.45, r * 0.05, r * 0.1, b.rnd() + 0.3, 0.94);
    b.add(new THREE.SphereGeometry(r * 0.27, 9, 6).scale(1, 0.6, 1), m.clone().multiply(at(0, r * 0.1, 0)), { color: '#c99a2a', rough: 0.9 });
  } else if (kind === 'tulip') {
    petal(3, r * 1.75, r * 0.72, 0.1, 0, r * 0.42, 0, 1); petal(3, r * 1.65, r * 0.7, 0.03, 0, r * 0.34, Math.PI / 3, 0.88);
    b.add(new THREE.SphereGeometry(r * 0.44, 9, 6), m.clone().multiply(at(0, r * 0.16, 0)), { ...s, color: rgb(color, 0.8) });
  } else {
    petal(5, r * 1.05, r * 0.72, 0.85, 0, r * 0.2, 0, 1); petal(5, r, r * 0.62, 0.5, r * 0.08, r * 0.2, 0.6, 0.95); petal(4, r * 0.95, r * 0.5, 0.18, r * 0.1, r * 0.2, 0.2, 0.86);
    b.add(new THREE.SphereGeometry(r * 0.3, 8, 6).scale(1, 1.5, 1), m.clone().multiply(at(0, r * 0.55, 0)), { ...s, color: rgb(color, 0.7) });
  }
}

/** kbelík s kyticí: stonky vycházejí z hrdla do vějíře, mezi květy a pod nimi jsou jednotlivé listy */
function bucket(b: UltraBuilder, x: number, z: number, zinc: boolean, kind: Bloom, colors: string[]): void {
  const y = COUNTER_TOP, tin: Surface = zinc ? { color: '#a7adb0', metal: 0.85, rough: 0.42 } : { color: '#3f4f49', rough: 0.5 }, r = b.rnd;
  b.lathe(at(x, y, z), [[0, 0.004], [0.078, 0.004], [0.079, 0.012], [0.084, 0.06], [0.0865, 0.064], [0.0865, 0.07], [0.086, 0.074], [0.097, 0.178], [0.102, 0.182], [0.102, 0.19], [0.096, 0.191], [0.092, 0.17]], tin, 26);
  b.lathe(at(x, y, z), [[0.093, 0.172], [0, 0.173]], { color: '#1d2a1c', rough: 0.9 }, 18);
  for (const s of [-1, 1]) b.add(new THREE.TorusGeometry(0.016, 0.0028, 5, 10), at(x + s * 0.099, y + 0.15, z, 0, 0, 0), tin);
  const stem = (tx: number, ty: number, tz: number, width: number, color: string): THREE.Matrix4 => {
    const from = new THREE.Vector3(x + tx * 0.42, y + 0.17, z + tz * 0.42), to = new THREE.Vector3(x + tx, y + ty, z + tz), d = to.clone().sub(from), len = d.length(), q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    b.add(new THREE.CylinderGeometry(width, width, len, 5, 1, true), new THREE.Matrix4().compose(from.clone().add(to).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1)), { color, rough: 0.8 });
    return new THREE.Matrix4().compose(to, q, new THREE.Vector3(1, 1, 1));
  };
  const size = kind === 'daisy' ? 0.027 : kind === 'tulip' ? 0.017 : 0.022, n = kind === 'rose' ? 15 : 17;
  for (let k = 0; k < n; k++) {
    // sluneční spirála: květy se nekryjí a nejsou v kruzích
    const f = Math.sqrt((k + 0.5) / n), a = k * 2.39996 + r() * 0.4, d = f * 0.118;
    const top = stem(Math.sin(a) * d, 0.375 - 0.085 * f * f + (r() - 0.5) * 0.03, Math.cos(a) * d, 0.0021, '#53783a');
    bloom(b, top.multiply(at(0, 0, 0, (r() - 0.5) * 0.4, r() * 6.3, (r() - 0.5) * 0.4)), kind, size * (0.88 + r() * 0.24), colors[Math.floor(r() * colors.length)]);
  }
  const long = kind === 'tulip', leaves = long ? 20 : 30;
  for (let k = 0; k < leaves; k++) {
    const a = k * 2.39996 + 0.8, inner = k % 3 === 0, d = inner ? 0.03 : 0.066, len = (long ? 0.15 : 0.085) * (0.85 + r() * 0.35);
    // list vyrůstá z hrdla nebo ze stonku a vyklání se ven
    const m = at(x + Math.sin(a) * d, y + 0.172 + (long ? 0 : (k % 4) * 0.028), z + Math.cos(a) * d, 0, a).multiply(at(0, 0, 0, inner ? 0.22 : 0.62 + r() * 0.35, (r() - 0.5) * 0.7));
    blade(b, m, len, (t) => len * (long ? 0.1 : 0.24) * Math.sin(Math.PI * (0.06 + 0.93 * t)) ** 0.8, (t, u) => len * (0.28 * t * t + 0.09 * u * u), { color: rgb(['#46702f', '#56813a', '#3b6230'][k % 3], 0.9 + r() * 0.2), rough: 0.62 }, 4, 2, 0.28);
  }
}
function flowers(b: UltraBuilder): void {
  const beds: [number, number, Bloom, string[]][] = [
    [-1.08, 0.34, 'tulip', ['#c22a45', '#b3233d', '#d6455a']], [-0.76, 0.62, 'daisy', ['#f0ece2', '#f4f1ea']], [-0.44, 0.34, 'rose', ['#d9647f', '#e28a9c', '#c94f6e']],
    [0.34, 0.62, 'daisy', ['#8a5fb0', '#9d76bd', '#7a4fa3']], [0.66, 0.34, 'tulip', ['#e2b52c', '#e8c550', '#dc8a2a']], [0.98, 0.62, 'rose', ['#b8302c', '#a3252b', '#c4483a']],
  ];
  beds.forEach(([x, z, kind, colors], i) => bucket(b, x, z, i % 2 === 0, kind, colors));
}

const BEECH: Surface = { color: '#c79a5e', wood: 0.55, rough: 0.55 }, RED: Surface = { color: '#ab3427', wood: 0.18, rough: 0.35 }, BLUE: Surface = { color: '#33658c', wood: 0.18, rough: 0.35 }, GREEN: Surface = { color: '#53803b', wood: 0.18, rough: 0.35 };
/** díl hračky se zaoblenými hranami a kresbou dřeva */
function block(b: UltraBuilder, m: THREE.Matrix4, w: number, h: number, d: number, s: Surface, round = 0.008): void {
  const off = b.rnd(), row = b.rnd();
  b.add(new RoundedBoxGeometry(w, h, d, 3, Math.min(round, w / 2.1, h / 2.1, d / 2.1)), m, s, undefined, (_, p) => [off + p.x / 1.9, row + (p.y + p.z) / 1.9]);
}
const wheel = (b: UltraBuilder, x: number, y: number, z: number, r: number, w: number, s: Surface, axis = Math.PI / 2, ry = 0) => {
  const m = at(x, y, z, 0, ry).multiply(at(0, 0, 0, 0, 0, axis));
  b.lathe(m, [[0, -w / 2], [r * 0.86, -w / 2], [r, -w * 0.3], [r, w * 0.3], [r * 0.86, w / 2], [0, w / 2]], s, 20);
  b.add(new THREE.CylinderGeometry(r * 0.26, r * 0.26, w * 1.25, 10), m, BEECH);
};
function toys(b: UltraBuilder): void {
  const y = COUNTER_TOP;
  // vláček: lokomotiva a dva vagony na kolečkách, spojené háčky
  for (const [i, c] of [RED, BLUE, GREEN].entries()) {
    const x = -1.1 + i * 0.26, z = 0.62;
    block(b, at(x, y + 0.045, z), 0.22, 0.03, 0.1, BEECH);
    for (const dx of [-0.068, 0.068]) for (const dz of [-0.058, 0.058]) wheel(b, x + dx, y + 0.028, z + dz, 0.028, 0.014, { color: '#2f2a26', rough: 0.45 }, Math.PI / 2, Math.PI / 2);
    if (i < 2) b.add(new THREE.CylinderGeometry(0.004, 0.004, 0.05, 6), at(x + 0.13, y + 0.045, z, 0, 0, Math.PI / 2), { color: '#8d9091', metal: 0.8, rough: 0.35 });
    if (i) { block(b, at(x, y + 0.1, z), 0.19, 0.08, 0.092, c); for (const dx of [-0.05, 0, 0.05]) wheel(b, x + dx, y + 0.16, z, 0.024, 0.07, i === 1 ? BEECH : RED, Math.PI / 2, Math.PI / 2); continue; }
    b.lathe(at(x - 0.035, y + 0.105, z, 0, 0, Math.PI / 2), [[0, -0.068], [0.034, -0.068], [0.042, -0.06], [0.042, 0.06], [0.034, 0.068], [0, 0.068]], c, 22);
    block(b, at(x + 0.06, y + 0.125, z), 0.07, 0.13, 0.094, c); block(b, at(x + 0.06, y + 0.197, z), 0.092, 0.016, 0.112, BEECH);
    b.lathe(at(x - 0.07, y + 0.14, z), [[0.012, 0], [0.012, 0.03], [0.02, 0.05], [0.02, 0.058], [0, 0.058]], BEECH, 14);
  }
  // houpací koník: tělo, krk, hlava s ušima, hříva, ocas a dvě kolébky
  const hx = -0.74, hz = 0.27, h = (m: THREE.Matrix4) => at(hx, y, hz, 0, 0.35).multiply(m);
  for (const s of [-1, 1]) {
    const arc = Array.from({ length: 7 }, (_, i) => { const a = (i / 6 - 0.5) * 1.5; return new THREE.Vector3(Math.sin(a) * 0.2, 0.2 - Math.cos(a) * 0.19, s * 0.045).applyMatrix4(h(new THREE.Matrix4())); });
    b.tube(arc, 0.0085, RED, 8, 20);
    for (const dx of [-1, 1]) block(b, h(at(dx * 0.077, 0.1, s * 0.04, s * -0.08, 0, dx * 0.2)), 0.026, 0.15, 0.024, BEECH, 0.01);
    b.add(new THREE.SphereGeometry(0.0055, 8, 6), h(at(0.158, 0.313, s * 0.021)), { color: '#1d1712', rough: 0.25 });
    block(b, h(at(0.128, 0.348, s * 0.013, 0, 0, 0.2)), 0.014, 0.034, 0.01, BEECH, 0.004);
  }
  block(b, h(at(0, 0.2, 0)), 0.22, 0.09, 0.076, BEECH, 0.034); block(b, h(at(0.098, 0.262, 0, 0, 0, -0.5)), 0.066, 0.15, 0.046, BEECH, 0.02); block(b, h(at(0.15, 0.302, 0, 0, 0, -0.35)), 0.108, 0.052, 0.042, BEECH, 0.02);
  block(b, h(at(0, 0.249, 0)), 0.095, 0.014, 0.084, RED, 0.006);
  for (let i = 0; i < 6; i++) block(b, h(at(0.105 - i * 0.012, 0.338 - i * 0.021, 0, 0, 0, 0.5)), 0.034, 0.018, 0.014, { color: '#5b3a22', rough: 0.9 }, 0.006);
  b.tube([[-0.105, 0.225, 0], [-0.14, 0.215, 0], [-0.152, 0.17, 0.006], [-0.147, 0.12, 0]].map((p) => new THREE.Vector3(...(p as V3)).applyMatrix4(h(new THREE.Matrix4()))), 0.009, { color: '#5b3a22', rough: 0.9 }, 7);
  // kostky, každá trochu jinak natočená
  const cubes: [number, number, number, Surface, number][] = [[0.34, 0.05, 0.6, RED, 0.12], [0.475, 0.05, 0.63, BLUE, -0.3], [0.41, 0.15, 0.61, GREEN, 0.5], [0.52, 0.04, 0.44, BEECH, 0.7]];
  for (const [x, dy, z, c, a] of cubes) {
    const size = c === BEECH ? 0.08 : 0.1, m = at(x, y + dy, z, 0, a);
    block(b, m, size, size, size, c, 0.01);
    for (let k = 0; k < 4; k++) b.add(new THREE.CircleGeometry(size * 0.24, 16), m.clone().multiply(at(0, 0, 0, 0, k * Math.PI / 2)).multiply(at(0, 0, size / 2 + 0.0012)), { color: c === BEECH ? '#a5472f' : '#e2cfa3', rough: 0.55 });
  }
  // skládací věž z kroužků na kolíku
  const ring = (r: number, dy: number, s: Surface) => b.add(new THREE.TorusGeometry(r - 0.017, 0.017, 10, 26).rotateX(Math.PI / 2), at(0.84, y + dy, 0.42), s);
  b.lathe(at(0.84, y, 0.42), [[0, 0], [0.088, 0], [0.092, 0.006], [0.092, 0.014], [0.086, 0.02], [0.012, 0.02], [0.012, 0.215], [0, 0.216]], BEECH, 28);
  [RED, { ...RED, color: '#cf7a2c' }, { ...RED, color: '#d9b13c' }, GREEN, BLUE].forEach((s, i) => ring(0.082 - i * 0.01, 0.037 + i * 0.033, s));
  b.ball(0.84, y + 0.222, 0.42, 0.024, RED, 16);
  // autíčka k zákazníkovi
  for (const [x, z, a, c] of [[1.06, 0.6, 0.25, BLUE], [1.1, 0.36, -0.3, RED]] as const) {
    const m = at(x, y, z, 0, a), q = (n: THREE.Matrix4) => m.clone().multiply(n);
    block(b, q(at(0, 0.036, 0)), 0.062, 0.03, 0.145, c, 0.011); block(b, q(at(0, 0.066, -0.012)), 0.054, 0.036, 0.075, BEECH, 0.014);
    for (const dx of [-0.036, 0.036]) for (const dz of [-0.044, 0.044]) { const p = new THREE.Vector3(dx, 0.02, dz).applyMatrix4(m); wheel(b, p.x, p.y, p.z, 0.02, 0.012, { color: '#2f2a26', rough: 0.45 }, Math.PI / 2, a); }
  }
}

/** pult z prken, hranoly a markýza z látky prověšené mezi krokvemi */
function frame(b: UltraBuilder, look: StallLook): void {
  // čelo a boky pultu ze svislých prken, soklová a horní lišta
  for (let i = 0; i < 17; i++) b.board(at(-1.216 + i * 0.152, 0.46, 0.885, 0, 0, Math.PI / 2), 0.86, 0.149, 0.022, { color: FRAME });
  for (const s of [-1, 1]) for (let i = 0; i < 6; i++) b.board(at(s * 1.289, 0.46, -0.015 + i * 0.163, 0, Math.PI / 2).multiply(at(0, 0, 0, 0, 0, Math.PI / 2)), 0.86, 0.16, 0.022, { color: FRAME });
  for (let i = 0; i < 6; i++) b.board(at(0, 0.09 + i * 0.146, -0.09), 2.56, 0.143, 0.02, { color: rgb(FRAME, 0.85) });
  for (const y of [0.1, 0.8]) b.board(at(0, y, 0.904), 2.6, 0.085, 0.018, { color: rgb(FRAME, 0.78) });
  // deska: pět fošen s mezerami, vršek přesně ve výšce COUNTER_TOP
  for (let i = 0; i < 5; i++) b.board(at(0, COUNTER_TOP - 0.02, -0.031 + i * 0.2165, Math.PI / 2), 2.66, 0.213, 0.04, { color: OAK, rough: 0.6 }, 0.12);
  for (const [x, z, h] of [[-1.3, 0.92, 2.27], [1.3, 0.92, 2.27], [-1.3, -0.85, 2.68], [1.3, -0.85, 2.68]]) b.board(at(x, h / 2, z, 0, 0, Math.PI / 2), h, 0.068, 0.068, { color: POST });
  const slope = Math.atan2(0.45, 2.17), roof = at(0, 2.5, 0.12, slope), on = (m: THREE.Matrix4) => roof.clone().multiply(m);
  for (const x of [-1.3, 0, 1.3]) b.board(on(at(x, -0.055, 0, 0, Math.PI / 2)), 2.2, 0.05, 0.04, { color: POST });
  for (const z of [-1.06, 1.06]) b.board(on(at(0, -0.055, z)), 2.8, 0.045, 0.04, { color: POST });
  // látka: pruhy bez spár, mezi krokvemi mírně prověšená, vpředu lambrekýn s obloučky
  const cloth = (g: THREE.BufferGeometry, m: THREE.Matrix4, color: string) => {
    g.computeVertexNormals();
    b.add(g, m, { color, rough: 0.92 });
    const back = g.clone(), i = back.getIndex()!;
    for (let k = 0; k < i.count; k += 3) { const t = i.getX(k + 1); i.setX(k + 1, i.getX(k + 2)); i.setX(k + 2, t); }
    back.computeVertexNormals();
    b.add(back, m.clone().multiply(at(0, -0.006, 0)), { color: rgb(color, 0.86), rough: 0.92 });
  };
  const w = 2.9 / 6, sag = (x: number, z: number) => -0.022 * Math.abs(Math.sin(Math.PI * x / 1.3)) * (1 - (z / 1.125) ** 2) - 0.006 * Math.sin(z * 9 + x * 3);
  for (let i = 0; i < 6; i++) {
    const color = i % 2 ? '#ece8dc' : '#a52d26', x0 = -1.45 + i * w;
    const g = new THREE.PlaneGeometry(w, 2.25, 4, 10).rotateX(-Math.PI / 2), p = g.getAttribute('position');
    for (let k = 0; k < p.count; k++) p.setY(k, 0.02 + sag(x0 + w / 2 + p.getX(k), p.getZ(k)));
    cloth(g, on(at(x0 + w / 2, 0, 0)), color);
    if (look !== 'closed') {
      const v = new THREE.PlaneGeometry(w, 0.22, 10, 4), q = v.getAttribute('position');
      // dolní okraj do oblouku, látka se lehce vlní
      for (let k = 0; k < q.count; k++) { const u = q.getX(k) / (w / 2), t = 0.5 - q.getY(k) / 0.22; q.setY(k, 0.11 - t * (0.15 + 0.07 * Math.sqrt(1 - u * u * 0.98))); q.setZ(k, 0.012 * t * Math.sin(u * 5 + i * 2)); }
      cloth(v, at(x0 + w / 2, 2.17, 1.205), color);
    }
  }
  if (look !== 'closed') return;
  // stažená plachta: větší vlny shora dolů sílí, mezi nimi jemné záhyby; dole lem s oky, krajní oka drží provázek u sloupku
  const CANVAS = '#8f8b7a', ROPE: Surface = { color: '#cbbd97', rough: 0.95 }, EYE: Surface = { color: '#a9a693', metal: 0.8, rough: 0.4 };
  const drape = (width: number, top: (x: number) => number, m: THREE.Matrix4, seed: number, posts: [side: number, x: number, z: number][]) => {
    const fold = (x: number, t: number) => (Math.sin(x * 19 + seed) * 0.6 + Math.sin(x * 31 + seed * 2 + t * 1.5) * 0.4) * (0.008 + 0.03 * t) + Math.sin(x * 57 + seed * 5 + t * 2.2) * 0.0035 + Math.sin(x * 88 - t * 3) * 0.0022 * (1 - t);
    const low = (x: number) => 0.5 + 0.02 * Math.sin(x * 7), HEM = 0.07;
    const sheet = (rows: number, y: (x: number, k: number) => number, off: number, color: string) => {
      const g = new THREE.PlaneGeometry(width, 1, Math.round(width * 40), rows), p = g.getAttribute('position');
      for (let k = 0; k < p.count; k++) { const x = p.getX(k), h = y(x, 0.5 - p.getY(k)), y1 = top(x); p.setXYZ(k, x, h, fold(x, (y1 - h) / (y1 - low(x))) + off); }
      cloth(g, m, color);
    };
    sheet(10, (x, t) => top(x) + t * (low(x) - top(x)), 0, CANVAS);
    // lem: přeložený, o něco tmavší pruh
    sheet(1, (x, t) => low(x) + HEM * (1 - t), 0.004, rgb(CANVAS, 0.84));
    const eye = (x: number): THREE.Matrix4 => {
      const y = low(x) + HEM / 2, t = (top(x) - y) / (top(x) - low(x)), slope = (fold(x + 0.005, t) - fold(x - 0.005, t)) / 0.01;
      return m.clone().multiply(at(x, y, fold(x, t) + 0.0065, 0, -Math.atan(slope)));
    };
    const n = Math.round(width / 0.26), edge = width / 2 - 0.05;
    for (let k = 0; k <= n; k++) {
      const e = eye(-edge + k / n * 2 * edge);
      b.add(new THREE.TorusGeometry(0.012, 0.0036, 5, 11), e, EYE);
      b.add(new THREE.CircleGeometry(0.0095, 10), e, { color: '#23211c', rough: 1 });
    }
    for (const [side, px, pz] of posts) {
      // provázek vychází z krajního oka, přetočí se pod lemem dovnitř a pod plachtou je uvázaný na sloupku
      const from = new THREE.Vector3(0, 0, 0.004).applyMatrix4(eye(side * edge)), h = 0.043, y = 0.4 + 0.02 * side, ox = Math.sign(px), oz = Math.sign(pz);
      const knot = new THREE.Vector3(px + ox * h, y, pz + oz * h), under = from.clone().lerp(knot, 0.12).setY(low(side * edge) - 0.012), mid = under.clone().lerp(knot, 0.55); mid.y -= 0.012;
      b.tube([from, under, mid, knot], 0.004, ROPE, 6, 14);
      // tři otočky kolem sloupku, uzel a volný konec
      const c = [[1, 1], [1, -1], [-1, -1], [-1, 1], [1, 1]];
      for (const dy of [-0.009, 0, 0.009]) for (let k = 0; k < 4; k++)
        b.tube([new THREE.Vector3(px + c[k][0] * 0.038, y + dy, pz + c[k][1] * 0.038), new THREE.Vector3(px + c[k + 1][0] * 0.038, y + dy, pz + c[k + 1][1] * 0.038)], 0.004, ROPE, 6, 2);
      b.ball(knot.x, knot.y, knot.z, 0.011, ROPE, 8);
      b.tube([knot, knot.clone().add(new THREE.Vector3(ox * 0.01, -0.06, oz * 0.004)), knot.clone().add(new THREE.Vector3(ox * 0.004, -0.13, oz * 0.012))], 0.0035, ROPE, 6, 6);
    }
  };
  drape(2.86, () => 2.26, at(0, 0, 1.2), 1, [[-1, -1.3, 0.92], [1, 1.3, 0.92]]);
  // boky: u předního sloupku drží plachtu provázek předního dílu, vzadu vlastní
  for (const s of [-1, 1]) drape(2.08, (x) => 2.47 + s * 0.2 * x, at(s * 1.42, 0, 0.16, 0, s * Math.PI / 2), 3 + s, [[s, s * 1.3, -0.85]]);
}

const GOODS: Record<StallGoods, (b: UltraBuilder) => void> = { produce, flowers, toys };

/** geometrie jednoho druhu stánku; `aCover` = pod markýzou, tam nesněží */
export function ultraStall(look: StallLook): THREE.BufferGeometry {
  const b = new UltraBuilder(41 + STALL_LOOKS.indexOf(look));
  frame(b, look);
  if (look !== 'closed') GOODS[look](b);
  const g = b.build(), p = g.getAttribute('position'), cover = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) cover[i] = p.getY(i) < AWNING_Y ? 1 : 0;
  g.setAttribute('aCover', new THREE.BufferAttribute(cover, 1));
  return g;
}

export interface StallDetail { geometry: Record<StallLook, THREE.BufferGeometry>; material: THREE.MeshStandardMaterial }
export async function loadStallDetail(): Promise<StallDetail> {
  const [wood, normal] = await Promise.all([ultraTexture('prkna', true, true), ultraTexture('prkna-n', false, true)]);
  const geometry = {} as StallDetail['geometry'];
  // každá podoba ve vlastním snímku: všechny naráz by zapnutí Ultra zdržely o čtvrt sekundy
  for (const k of STALL_LOOKS) { geometry[k] = ultraStall(k); await new Promise((next) => setTimeout(next)); }
  return { geometry, material: objectMaterial(wood, normal) };
}
