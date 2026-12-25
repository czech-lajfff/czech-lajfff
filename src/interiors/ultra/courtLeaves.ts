// Listí a květy stromu v rajském dvoře Anežského kláštera v Ultra: karty s obrysem v textuře místo holých čtverců.
// Atlas se kreslí při prvním vstupu do kláštera (bez stahování): tři větévky s listy, tři shluky pětilistých květů,
// opadaný okvětní lístek a spadlý list. Kreslení je čistá logika bez DOM.
import * as THREE from 'three';
import { mulberry, type UltraBuilder } from '../../city/ultra/ultraBuilder';
import { roomObjectMaterial, type RoomLight, type RoomZone } from './roomMaterial';

export const CELL = 256, COLS = 4, ROWS = 2;
export type LeafCell = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
/** strana karty (m): na větévce jsou listy dlouhé 6 až 9 cm, květy mají v průměru asi 4 cm */
export const SPRAY = 0.19, BLOOM = 0.115;
/** délka listu a poloměr květu v podílu karty */
export const LEAF_SPAN = [0.33, 0.45] as const, FLOWER = 0.185;
export const PETAL_CELL = 6, LITTER_CELL = 7;

type RGB = readonly [number, number, number];

/** pole jednoho obrázku: barva jako násobek barvy vrcholu, krytí v A */
class Field {
  readonly d = new Float32Array(CELL * CELL * 4);
  constructor(rgb: RGB) { for (let i = 0; i < this.d.length; i += 4) { this.d[i] = rgb[0]; this.d[i + 1] = rgb[1]; this.d[i + 2] = rgb[2]; } }
  put(x: number, y: number, a: number, c: RGB): void {
    // okraj pole zůstane prázdný, ať se zmenšeniny neslévají se sousedem
    if (a <= 0 || x < 3 || y < 3 || x >= CELL - 3 || y >= CELL - 3) return;
    const i = (y * CELL + x) * 4, k = Math.min(1, a), d = this.d;
    for (let j = 0; j < 3; j++) d[i + j] += (c[j] - d[i + j]) * k;
    d[i + 3] = Math.max(d[i + 3], k);
  }
}

function stalk(f: Field, x0: number, y0: number, x1: number, y1: number, r: number, c: RGB): void {
  const dx = x1 - x0, dy = y1 - y0, q = dx * dx + dy * dy || 1;
  for (let y = Math.floor(Math.min(y0, y1) - r - 1); y <= Math.max(y0, y1) + r + 1; y++) for (let x = Math.floor(Math.min(x0, x1) - r - 1); x <= Math.max(x0, x1) + r + 1; x++) {
    const t = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / q));
    f.put(x, y, r + 0.5 - Math.hypot(x - x0 - dx * t, y - y0 - dy * t), c);
  }
}

/** poloviční šířka oválného špičatého listu v podílu délky; `u` 0 u řapíku, 1 na špičce */
export const leafHalf = (u: number): number => u <= 0 || u >= 1 ? 0 : 0.29 * Math.sin(Math.PI * u ** 0.82) ** 0.8 * (1 - 0.25 * u);

function blade(f: Field, x: number, y: number, a: number, len: number, tone: number, narrow: number): void {
  const c = Math.cos(a), s = Math.sin(a), R = Math.ceil(len);
  for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {
    const u = (i * c + j * s) / len, v = (-i * s + j * c) / len / narrow, w = leafHalf(u) + 0.006 * Math.sin(u * 95), e = (w - Math.abs(v)) * len;
    if (u <= 0 || u >= 1 || e < -0.5) continue;
    // hlavní žebro a zpeřené žilky světlejší, polovina listu odvrácená od světla tmavší, okraj ztmavlý
    const rib = Math.max(0, 1 - Math.abs(v) * len / 1.6), vein = Math.max(0, Math.cos((u * 1.1 - Math.abs(v) * 0.9) * 52)) ** 6 * 0.13, k = tone * ((v > 0 ? 1.07 : 0.9) + 0.32 * rib + vein - 0.16 * Math.max(0, 1 - e / 4));
    f.put(Math.round(x) + i, Math.round(y) + j, e + 0.5, [k * (1 + 0.12 * rib), k, k * (0.92 + 0.1 * rib)]);
  }
}

/** větévka: listy střídavě po stranách a jeden na špičce */
function spray(seed: number): Field {
  const f = new Field([0.9, 0.95, 0.85]), rnd = mulberry(seed), stem: RGB = [0.75, 0.62, 0.5];
  let x = CELL / 2, y = 3, a = Math.PI / 2 + (rnd() - 0.5) * 0.3;
  const spots: [number, number, number][] = [];
  for (let i = 0; i < 6; i++) {
    const x1 = x + Math.cos(a) * 19, y1 = y + Math.sin(a) * 19;
    stalk(f, x, y, x1, y1, 1.9 - i * 0.18, stem); x = x1; y = y1;
    if (i < 5) spots.push([x, y, a + (i % 2 ? 1 : -1) * (0.75 + 0.35 * rnd())]);
    a += (rnd() - 0.5) * 0.3;
  }
  spots.push([x, y, a]);
  for (const [px, py, dir] of spots) {
    const len = CELL * (LEAF_SPAN[0] + (LEAF_SPAN[1] - LEAF_SPAN[0]) * rnd()), qx = px + Math.cos(dir) * 9, qy = py + Math.sin(dir) * 9;
    stalk(f, px, py, qx, qy, 1.2, stem); blade(f, qx, qy, dir, len, 0.78 + 0.42 * rnd(), 0.8 + 0.35 * rnd());
  }
  return f;
}

/** okraj květu v podílu poloměru: pět oblých plátků s úzkými mezerami až k očku */
export const flowerEdge = (a: number): number => { const q = Math.abs(((a / (Math.PI * 2) * 5) % 1 + 1) % 1 - 0.5) * 2; return 1 - 0.68 * q ** 3.2 - 0.05 * Math.max(0, 1 - q * 5); };

function flower(f: Field, x: number, y: number, R: number, turn: number, flat: number, tone: number): void {
  const n = Math.ceil(R);
  for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) {
    const p = i, q = j / flat, r = Math.hypot(p, q) / R, a = Math.atan2(q, p) + turn, e = (flowerEdge(a) - r) * R;
    if (e < -0.5) continue;
    const petal = Math.abs(((a / (Math.PI * 2) * 5) % 1 + 1) % 1 - 0.5) * 2,
      // žilky se od očka rozbíhají a k okraji slábnou, spáry mezi plátky a jejich lem jsou tmavší
      vein = r > 0.2 ? Math.max(0, Math.cos(petal * 15.7 + 0.8 * r)) ** 5 * 0.2 * Math.min(1, (r - 0.2) * 5) * Math.max(0, 1.15 - r) : 0,
      k = tone * (0.8 + 0.24 * Math.min(1, r * 1.5) - 0.24 * petal ** 3 - vein - 0.1 * Math.max(0, 1 - e / 3)), blush = 0.1 * Math.max(0, r - 0.55);
    // zelenožluté očko a věnec tyčinek
    const eye = Math.max(0, 1 - Math.max(0, r - 0.09) * 14), spoke = Math.cos(a * 15 + 2), ring = 0.36 + 0.07 * Math.sin(a * 7 + turn), knob = spoke > 0.45 && Math.abs(r - ring) < 0.045, dust = knob ? 1 : spoke > 0.8 && r > 0.1 && r < ring ? 0.45 : 0;
    const c: RGB = [k, k * (1 - blush), k * (1 - blush * 0.6)], m = Math.max(eye, dust), g: RGB = dust > eye ? [0.74, 0.44, 0.1] : [0.55, 0.62, 0.16];
    f.put(Math.round(x) + i, Math.round(y) + j, e + 0.5, [c[0] + (g[0] - c[0]) * m, c[1] + (g[1] - c[1]) * m, c[2] + (g[2] - c[2]) * m]);
  }
}

/** shluk pěti květů na stopkách z jednoho místa */
function cluster(seed: number): Field {
  const f = new Field([0.95, 0.93, 0.92]), rnd = mulberry(seed), R = CELL * FLOWER, start = rnd() * 6.283;
  const spots = Array.from({ length: 5 }, (_, i) => { const a = start + i / 5 * 6.283 + (rnd() - 0.5) * 0.5, r = i ? CELL * 0.265 : CELL * 0.05; return [CELL / 2 + Math.cos(a) * r, CELL * 0.53 + Math.sin(a) * r] as const; });
  for (const [x, y] of spots) stalk(f, CELL / 2, 4, x, y, 1.5, [0.42, 0.5, 0.22]);
  for (const [x, y] of [...spots.slice(1), spots[0]]) flower(f, x, y, R * (0.86 + 0.2 * rnd()), rnd() * 6.283, 0.78 + 0.22 * rnd(), 0.9 + 0.12 * rnd());
  return f;
}

function single(kind: 'petal' | 'leaf'): Field {
  const f = new Field([0.95, 0.93, 0.9]);
  if (kind === 'leaf') { stalk(f, CELL / 2, 4, CELL / 2, 40, 2.4, [0.8, 0.7, 0.55]); blade(f, CELL / 2, 34, Math.PI / 2, CELL * 0.82, 1, 1.2); return f; }
  for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
    // obvejčitý plátek s mělkým zářezem na konci
    const v = (y - 10) / (CELL - 20), u = (x - CELL / 2) / CELL, w = v <= 0 || v >= 1 ? 0 : 0.44 * Math.sin(Math.PI * v ** 1.7) ** 0.6, notch = 0.93 + 0.3 * Math.abs(u) - v, k = 0.86 + 0.14 * v;
    f.put(x, y, Math.min(w - Math.abs(u), notch) * CELL + 0.5, [k, k * 0.98, k * 0.98]);
  }
  return f;
}

/** krytí nad prahem, který shader bere jako hranu */
const EDGE = 0.4;
const covered = (d: Float32Array, k: number): number => { let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] * k > EDGE) n++; return n / (d.length / 4); };

/** úrovně 256 → 4 body na pole; krytí se dorovná, aby koruna z dálky neprořídla */
export function drawLeafAtlas(): { data: Uint8Array; width: number; height: number }[] {
  const fields = [spray(11), spray(23), spray(37), cluster(5), cluster(17), cluster(29), single('petal'), single('leaf')], levels: { data: Uint8Array; width: number; height: number }[] = [];
  let cells = fields.map((f) => f.d);
  const full = cells.map((d) => covered(d, 1));
  for (let n = CELL; n >= 4; n /= 2) {
    if (n < CELL) cells = cells.map((src) => {
      const dst = new Float32Array(n * n * 4), m = n * 2;
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const o = (y * n + x) * 4; let w = 0;
        for (const p of [(y * 2 * m + x * 2) * 4, (y * 2 * m + x * 2 + 1) * 4, ((y * 2 + 1) * m + x * 2) * 4, ((y * 2 + 1) * m + x * 2 + 1) * 4]) { const a = src[p + 3] + 0.002; w += a; for (let c = 0; c < 3; c++) dst[o + c] += src[p + c] * a; dst[o + 3] += src[p + 3] / 4; }
        for (let c = 0; c < 3; c++) dst[o + c] /= w;
      }
      return dst;
    });
    const width = n * COLS, height = n * ROWS, data = new Uint8Array(width * height * 4);
    cells.forEach((src, i) => {
      let lo = 0.5, hi = 4; for (let q = 0; q < 12; q++) { const k = (lo + hi) / 2; if (covered(src, k) < full[i]) lo = k; else hi = k; }
      const gain = n === CELL ? 1 : hi, cx = i % COLS * n, cy = Math.floor(i / COLS) * n;
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const p = (y * n + x) * 4, o = ((cy + y) * width + cx + x) * 4; for (let c = 0; c < 3; c++) data[o + c] = Math.min(255, Math.round(src[p + c] * 170)); data[o + 3] = Math.min(255, Math.round(src[p + 3] * gain * 255)); }
    });
    levels.push({ data, width, height });
  }
  return levels;
}

export function leafTexture(): THREE.DataTexture {
  const levels = drawLeafAtlas(), t = new THREE.DataTexture(levels[0].data, levels[0].width, levels[0].height);
  t.mipmaps = levels; t.generateMipmaps = false; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

/** podíl světla, který bílý plátek odrazí a který jím projde z rubu: na slunci se nepřepálí a ve stínu nezešedne */
export const PETAL_SUN = 0.58, PETAL_THROUGH = 0.36;
/** z dálky, kde kresba plátků splyne, odrazí květ plné světlo, aby strom zářil bíle: podíl a vzdálenosti přechodu (m) */
export const PETAL_FAR = 1.15, PETAL_FADE = [2, 6] as const;

/** povrch místnosti s obrysem z atlasu, vyhlazenou hranou a světlem, které listem prosvítá od slunce `sun` */
export function leafMaterial(atlas: THREE.Texture, normal: THREE.Texture, light: RoomLight, zone: RoomZone, sun: THREE.Vector3): THREE.MeshStandardMaterial {
  const m = roomObjectMaterial(atlas, normal, light, undefined, zone), base = m.onBeforeCompile;
  m.side = THREE.DoubleSide; m.alphaToCoverage = true;
  m.onBeforeCompile = (sh, renderer) => {
    base.call(m, sh, renderer);
    const swap = (a: string, b: string) => { if (!sh.fragmentShader.includes(a)) throw new Error(`listí dvora: v shaderu chybí ${a}`); sh.fragmentShader = sh.fragmentShader.replace(a, b); };
    swap('  float grain = max(', `  vec4 leafTexel = texture2D(map, vMapUv);
  float leafEdge = clamp((leafTexel.a - ${EDGE}) / max(fwidth(leafTexel.a), 0.03) + 0.5, 0.0, 1.0);
  if (leafEdge <= 0.02) discard;
  diffuseColor.a = leafEdge; diffuseColor.rgb *= leafTexel.rgb * 1.5;
  float grain = max(`);
    // světlo z rubu: list je proti slunci žlutozelený, bílý plátek jen zesvětlá a na přímém slunci se nepřepálí
    swap('    day += zoneDay(vPlace, wn);', `    float leafWhite = step(0.8, vColor.b / max(vColor.g, 0.001));
    // zisk platí jen za dne, za soumraku květy nesvítí víc než zblízka
    float leafFar = smoothstep(${PETAL_FADE[0].toFixed(1)}, ${PETAL_FADE[1].toFixed(1)}, length(vPlace - cameraPosition)) * smoothstep(2.0, 4.0, uDay.g);
    day += zoneDay(vPlace, wn) * mix(1.0, mix(${PETAL_SUN}, ${PETAL_FAR}, leafFar), leafWhite);
    float leafAgainst = pow(max(dot(normalize(vPlace - cameraPosition), vec3(${sun.toArray().map((v) => v.toFixed(5)).join(', ')})), 0.0), 3.0);
    day += zoneDay(vPlace, -wn) * mix(vec3(0.62, 0.72, 0.3) * (0.28 + 0.9 * leafAgainst), vec3(${PETAL_THROUGH}), leafWhite);`);
  };
  m.customProgramCacheKey = () => `ultra-room-${zone.key}-listi`;
  return m;
}

type P = readonly [number, number, number];
/**
 * Karta od `p` ve směru `d` (délka je v něm), široká `w`, lícem k `n`: podél středu přeložená a ke špičce prohnutá.
 * Má 4 trojúhelníky (`flat` = rovná se 2, na zem), kreslí se z obou stran.
 */
export function card(b: UltraBuilder, p: P, d: P, w: number, n: P, c: P, k: number, cell: number, kind: number, rough: number, flat = false): void {
  let sx = d[1] * n[2] - d[2] * n[1], sy = d[2] * n[0] - d[0] * n[2], sz = d[0] * n[1] - d[1] * n[0]; const l = Math.hypot(sx, sy, sz) || 1, len = Math.hypot(...d); sx /= l; sy /= l; sz /= l;
  // kolmice karty na stranu, kam míří `n`
  let ux = sy * d[2] - sz * d[1], uy = sz * d[0] - sx * d[2], uz = sx * d[1] - sy * d[0]; const q = Math.hypot(ux, uy, uz) || 1; ux /= q; uy /= q; uz /= q;
  const nl = Math.hypot(...n) || 1, base = b.pos.length / 3, col = cell % COLS, row = Math.floor(cell / COLS);
  for (const t of [0, 1]) for (const s of flat ? [-1, 1] : [-1, 0, 1]) {
    const lift = flat ? 0 : (s ? 0.11 * w : 0) - t * 0.13 * len, side = s * w / 2;
    b.pos.push(p[0] + d[0] * t + sx * side + ux * lift, p[1] + d[1] * t + sy * side + uy * lift, p[2] + d[2] * t + sz * side + uz * lift);
    const nx = n[0] / nl - sx * s * 0.35 + d[0] / len * (t - 0.4) * 0.35, ny = n[1] / nl - sy * s * 0.35 + d[1] / len * (t - 0.4) * 0.35, nz = n[2] / nl - sz * s * 0.35 + d[2] / len * (t - 0.4) * 0.35, m = Math.hypot(nx, ny, nz) || 1;
    b.nor.push(nx / m, ny / m, nz / m); b.uv.push((col + 0.5 + s * 0.5) / COLS, (row + t) / ROWS); b.col.push(c[0] * k, c[1] * k, c[2] * k); b.surf.push(kind, rough, 0, 0);
  }
  if (flat) b.idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  else b.idx.push(base, base + 1, base + 3, base + 1, base + 4, base + 3, base + 1, base + 2, base + 4, base + 2, base + 5, base + 4);
}
