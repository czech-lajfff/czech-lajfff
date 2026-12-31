// Osobní auto a dodávka Ultra z tabulky CarSpec: hladká karoserie jako průnik zaoblených profilů (bok, půdorys, čelo),
// na síť se promítne z osy auta a pak se rozřeže na skla, světla, spáry, mřížku a podběhy. Obecné tvary bez znaků
// a masek značek. Rozměry, kola a kotvy světel zůstávají z carSpecs.ts. Čistá logika bez DOM.
import * as THREE from 'three';
import type { CarBody, CarSpec } from '../carSpecs';
import { rearBeacon } from '../beacons';
import { convex, roundRect, smax, smin, Surface, type Field2, type Field3, type Patch } from './meshCutter';
import { carInterior } from './interior';
import { fireShell } from './fireShell';
import { MAT, Parts, wheelParts, type MatId, type WheelStyle } from './parts';

export interface ShellDetail {
  /** dělení půlobvodu, délky a zaoblených konců */
  around: number; along: number; cap: number;
  /** drobné díly: spáry, stěrače, kliky, vnitřek světel */
  fine: boolean;
  /** na dálku: tmavá skla bez interiéru a drobných dílů */ bare?: boolean;
  wheel: number;
}
export const DETAIL: Readonly<Record<'near' | 'mid' | 'far', ShellDetail>> = {
  near: { around: 60, along: 60, cap: 30, fine: true, wheel: 56 },
  mid: { around: 24, along: 26, cap: 9, fine: false, wheel: 14 },
  far: { around: 14, along: 14, cap: 5, fine: false, bare: true, wheel: 8 },
};

type BackField = readonly [x0: number, x1: number, y0: number, y1: number, mat: MatId];
type Lamps = 'slim' | 'round' | 'tall';
interface Style {
  lamps: Lamps;
  /** zadní svítilny: šířka od kotvy ke středu a výška */
  tailIn: number; tailUp: number; tailDown: number;
  /** mřížka mezi světly: polovina šířky u spodní a horní hrany */
  grille: readonly [number, number];
  wheel: WheelStyle;
  rails?: boolean; cladding?: boolean; chrome?: boolean; lightBar?: boolean;
  /** zvednutí víka kufru nad linii oken */ deck?: number;
  /** pruhy IZS na boku: pole v rovině (z, y), záporné uvnitř; pozdější leží navrch */ stripes?: readonly (readonly [Field2, MatId])[];
  /** pole na zádi pro jednu půlku: x od, x do, y od, y do */ back?: readonly BackField[];
  /** modré majáky v horních rozích zádi: x a výška */ backBeacon?: readonly [number, number];
}
const ALLOY5: WheelStyle = { spokes: 5, width: 0.022, twin: 0.2 };
const ALLOY10: WheelStyle = { spokes: 10, width: 0.016, twin: 0 };
const ALLOY5W: WheelStyle = { spokes: 5, width: 0.042, twin: 0 };
const COVER: WheelStyle = { spokes: 0, width: 0, twin: 0, cover: true };
const band = (y0: number, y1: number, z0: number, z1: number): Field2 => roundRect((z0 + z1) / 2, (y0 + y1) / 2, (z1 - z0) / 2, (y1 - y0) / 2, 0.004);
const slant = (z: number, w: number, y0: number, y1: number): Field2 => convex([[z, y0], [z + w, y0], [z + w + (y1 - y0) * 0.55, y1], [z + (y1 - y0) * 0.55, y1]], 0.003);
/** žlutozelené reflexní klíny v dolní půlce modrého policejního pruhu od výšky `y` */
const lime = (at: readonly number[], y: number): (readonly [Field2, MatId])[] => at.map((z) => [slant(z, 0.2, y, y + 0.105), MAT.SIGNAL_LIME]);
const BACK_CELL = 0.17;
/** reflexní šachovnice na zádi: dvě řady polí od spáry dveří ke kraji, pole v horní řadě jsou posunutá */
const chequer = (y: number, columns: number): BackField[] => Array.from({ length: columns * 2 }, (_, i) => {
  const c = i >> 1, r = i & 1;
  return [c * BACK_CELL, (c + 1) * BACK_CELL, y + r * BACK_CELL, y + (r + 1) * BACK_CELL, (c + r) % 2 ? MAT.SIGNAL_LIME : MAT.SIGNAL_RED];
});
/** dodávkový tvar: jeden bok i záď odshora dolů */
const VANS: readonly CarBody[] = ['van', 'responseVan', 'ambulance'];
const STYLES: Readonly<Partial<Record<CarBody, Style>>> = {
  hatchback: { lamps: 'round', tailIn: 0.17, tailUp: 0.13, tailDown: 0.1, grille: [0.34, 0.4], wheel: ALLOY5W },
  estate: { lamps: 'slim', tailIn: 0.24, tailUp: 0.075, tailDown: 0.075, grille: [0.4, 0.44], wheel: ALLOY5, rails: true, chrome: true },
  suv: { lamps: 'slim', tailIn: 0.26, tailUp: 0.06, tailDown: 0.07, grille: [0.42, 0.46], wheel: ALLOY5, rails: true, cladding: true, lightBar: true },
  mpv: { lamps: 'tall', tailIn: 0.1, tailUp: 0.16, tailDown: 0.12, grille: [0.36, 0.42], wheel: ALLOY10, rails: true },
  liftback: { lamps: 'slim', tailIn: 0.28, tailUp: 0.05, tailDown: 0.07, grille: [0.42, 0.46], wheel: ALLOY10, chrome: true, lightBar: true },
  coupe: { lamps: 'slim', tailIn: 0.22, tailUp: 0.05, tailDown: 0.06, grille: [0.4, 0.34], wheel: ALLOY5, deck: 0.03 },
  sedan: { lamps: 'slim', tailIn: 0.24, tailUp: 0.06, tailDown: 0.075, grille: [0.4, 0.44], wheel: ALLOY10, chrome: true, deck: 0.06 },
  taxi: { lamps: 'slim', tailIn: 0.24, tailUp: 0.06, tailDown: 0.075, grille: [0.4, 0.44], wheel: ALLOY10, chrome: true, deck: 0.06 },
  van: { lamps: 'tall', tailIn: 0.07, tailUp: 0.2, tailDown: 0.14, grille: [0.38, 0.46], wheel: COVER, cladding: true },
  responseVan: { lamps: 'tall', tailIn: 0.07, tailUp: 0.2, tailDown: 0.14, grille: [0.38, 0.46], wheel: COVER, cladding: true,
    stripes: [[band(0.98, 1.19, -2.6, 2.2), MAT.LAK_BLUE], ...lime([-2.35, -1.85, -1.35, -0.85, -0.35, 0.15, 0.65, 1.15, 1.65], 0.98)],
    back: [[0.12, 0.32, 0.98, 1.085, MAT.SIGNAL_LIME], [0.47, 0.67, 0.98, 1.085, MAT.SIGNAL_LIME], [0, 2, 0.98, 1.19, MAT.LAK_BLUE]], backBeacon: [0.62, 1.99] },
  police: {
    lamps: 'slim', tailIn: 0.24, tailUp: 0.075, tailDown: 0.075, grille: [0.4, 0.44], wheel: COVER,
    stripes: [[band(0.6, 0.81, -2.2, 1.98), MAT.LAK_BLUE], ...lime([-1.95, -1.45, -0.95, -0.45, 0.05, 0.55, 1.05, 1.55], 0.6)],
  },
  ambulance: {
    lamps: 'tall', tailIn: 0.07, tailUp: 0.2, tailDown: 0.14, grille: [0.38, 0.46], wheel: COVER, cladding: true,
    stripes: [[band(0.8, 1.04, -1.35, 2.5), MAT.SIGNAL_RED], [convex([[-1.35, 0.8], [-1.35, 1.04], [-2.05, 1.72], [-2.05, 1.48]], 0.004), MAT.SIGNAL_RED], [band(1.48, 1.72, -2.86, -2.05), MAT.SIGNAL_RED],
      [band(1.075, 1.11, -1.42, 2.4), MAT.LAK_BLUE], [band(2.42, 2.47, -2.8, 0.9), MAT.SIGNAL_RED]],
    back: [...chequer(0.84, 4), [0, 2, 1.92, 2.08, MAT.SIGNAL_RED], [0, 2, 2.115, 2.15, MAT.LAK_BLUE], [0, 2, 2.42, 2.47, MAT.SIGNAL_RED]],
  },
};
/** karoserie, které mají podobu Ultra */
export const SHELL_BODIES = [...Object.keys(STYLES), 'fire'] as CarBody[];
export const hasShell = (body: CarBody): boolean => SHELL_BODIES.includes(body);

/** výška kabiny sanitky; za ní střecha stoupá na výšku ze CarSpec */
const AMBULANCE_CAB = 2.2;

/** tvar pro Ultra: spodní hrana karoserie sahá níž než u jednoduchých modelů, zbytek rozměrů je stejný */
function shapeOf(spec: CarSpec): CarSpec['shape'] {
  const { sill } = spec.shape;
  return { ...spec.shape, ...(spec.body === 'ambulance' ? { roof: AMBULANCE_CAB } : {}), sill: sill > 0.35 ? sill - 0.11 : sill - 0.08 };
}

/** plynulý skok 0 → 1 kolem nuly */
const step = (v: number, w: number) => 0.5 + 0.5 * Math.tanh(v / w);
/** půdorysné zaoblení zádi */
const stern = (x: number) => 0.02 * x * x + 0.08 * x ** 3 + 0.12 * x ** 7;
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const sq = (v: number) => v * v;

/** po částech hladká křivka přes body seřazené podle první souřadnice (monotónní kubika) */
function curve(points: readonly (readonly [number, number])[]): (t: number) => number {
  const n = points.length, d: number[] = [], m: number[] = [];
  for (let i = 0; i < n - 1; i++) d.push((points[i + 1][1] - points[i][1]) / (points[i + 1][0] - points[i][0]));
  for (let i = 0; i < n; i++) m.push(i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : 2 * d[i - 1] * d[i] / (d[i - 1] + d[i]));
  return (t) => {
    if (t <= points[0][0]) return points[0][1];
    if (t >= points[n - 1][0]) return points[n - 1][1];
    let i = 0;
    while (t > points[i + 1][0]) i++;
    const h = points[i + 1][0] - points[i][0], u = (t - points[i][0]) / h, u2 = u * u, u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * points[i][1] + (u3 - 2 * u2 + u) * h * m[i] + (3 * u2 - 2 * u3) * points[i + 1][1] + (u3 - u2) * h * m[i + 1];
  };
}

export interface CarShellModel { body: THREE.BufferGeometry; glass: THREE.BufferGeometry; wheel: THREE.BufferGeometry; /** volant (jen podrobný model) */ steering?: THREE.BufferGeometry }

interface Lines {
  half: number; hw: number; van: boolean; zW: number; zT: number; zRb: number; zRt: number; belt: number; roof: number;
  /** poloviční šířka kabiny ve výšce y */ cab: (y: number) => number;
  field: Field3;
}

function lines(spec: CarSpec, style: Style): Lines {
  const s = shapeOf(spec), half = spec.length / 2, hw = spec.width / 2, van = VANS.includes(spec.body), R = spec.wheelRadius, lift = spec.shape.roof - s.roof;
  const zW = half - s.hood, zT = zW - s.screen, zRb = -half + s.rearBase, zRt = -half + s.rearTop, { belt, roof, sill } = s;
  const deck = style.deck ?? 0;
  const top = curve([
    [-half, s.tail + deck * 0.6], [-half + 0.2, belt + deck], [zRb + 0.02, belt + deck], [Math.max(zRb + 0.5, -spec.axleZ + 0.5), belt], [zW, belt],
    [(zW + half - 0.2) / 2, (belt + s.hoodFront) / 2 + 0.03], [half - 0.2, s.hoodFront], [half, s.nose - 0.03],
  ]);
  const cab = (y: number) => {
    const t = clamp((y - belt) / (roof - belt), -0.2, 1.1);
    return hw - (van ? 0.025 : 0.055) - (s.taper + (van ? 0.03 : 0.05)) * t + 0.022 * Math.sin(Math.PI * clamp(t));
  };
  // čelní a zadní sklo jako roviny prohnuté napříč
  const plane = (z0: number, z1: number, front: boolean) => {
    const dz = z1 - z0, dy = roof - belt, l = Math.hypot(dz, dy), nz = (front ? 1 : -1) * dy / l, ny = Math.abs(dz) / l;
    return (x: number, y: number, z: number) => {
      const t = clamp((y - belt) / dy);
      return (z - z0) * nz + (y - belt) * ny + (front ? 0.17 * x * x : s.rearBase > 0.15 ? 0.1 * x * x : stern(x)) - (van && !front ? 0 : 0.03) * Math.sin(Math.PI * t);
    };
  };
  const screen = plane(zW, zT, true), rear = plane(zRb, zRt, false);
  const mid = (zT + zRt) / 2, span = Math.max(0.4, (zT - zRt) / 2);
  const flare = style.cladding ? 0.028 : 0.018;
  const bumper = sill + 0.27;
  const field: Field3 = (x0, y, z) => {
    const x = Math.abs(x0);
    // --- spodek ---
    const end = clamp((Math.abs(z) - spec.axleZ) / (half - spec.axleZ));
    const lowY = 0.6 * (sill / 0.3) ** 0.5;
    let w = hw - 0.004 - (z > 0 ? 0.055 : 0.04) * end * end;
    w -= y < lowY ? 0.05 * sq((lowY - y) / 0.4) : (van ? 0.012 : 0.034) * sq((y - lowY) / (belt - lowY));
    // ramenní hrana, pod ní plocha mírně ustoupí; prolis nad prahem
    const crease = belt - 0.115 + 0.02 * (z / half);
    w += 0.004 * Math.tanh((y - crease) / 0.06) * (1 - 0.6 * end);
    w -= 0.014 * Math.exp(-sq((y - sill - 0.2) / 0.07)) * (1 - end) * (van ? 0.5 : 1);
    for (const az of [spec.axleZ, -spec.axleZ]) {
      const d = Math.hypot(z - az, y - R);
      w += flare * clamp((R + 0.2 - d) / 0.14) ** 2 * (3 - 2 * clamp((R + 0.2 - d) / 0.14));
    }
    const side = x - w;
    const hood = z > zW - 0.1 ? 0.012 * Math.tanh((x - hw * 0.62) / 0.08) * clamp((z - zW + 0.1) / 0.4) : 0;
    const up = (y - top(z) + 0.05 * sq(x / hw) - hood) * (z > zW ? 0.97 : 1);
    const rise = y - bumper;
    const nose = z - half + 0.03 * x * x + 0.1 * x ** 3 + 0.16 * x ** 7 + (rise > 0 ? 0.3 * rise * rise : 0.22 * rise * rise) + 0.012 * step(rise - 0.055, 0.05);
    const tail = -z - half + stern(x) + (van ? 0.01 : 0.03 * step(rise - 0.1, 0.075) + 0.4 * Math.min(0, rise) ** 2);
    const low = smax(smax(smax(side, up, van ? 0.1 : 0.085), smax(nose, tail, 0.05), van ? 0.15 : 0.09), sill - y + 0.02 * end, 0.07);
    // --- kabina ---
    const rise0 = clamp((zT - 0.05 - z) / 0.75), roofY = roof + lift * rise0 * rise0 * (3 - 2 * rise0) + (van ? 0.01 : 0.03) - 0.035 * sq((z - mid) / span) * (van ? 0.3 : 1) - 0.055 * sq(x / hw);
    // dodávka má jeden společný bok i záď odshora dolů, jen předek tvoří šikmé čelní sklo
    const cabin = van ? smax(smax(side, y - roofY, 0.14), smax(screen(x, y, z), tail, 0.05), 0.17)
      : smax(smax(smax(x - cab(y), y - roofY, 0.13), smax(screen(x, y, z), rear(x, y, z), 0.05), 0.2), tail, 0.05);
    // u kombi a hatchbacků přechází záď do kabiny plynule, sedan má víko kufru
    const k = van ? 0.03 + 0.13 * clamp((z - zW + 0.45) / 0.4) : 0.08;
    // pod linií oken se kabina zužuje, ať ze sjednocení nezůstane na boku hrana
    const drop = belt - 0.02 - y, waist = 0.3 * (drop + Math.sqrt(drop * drop + 0.0016));
    return smin(low, Math.max(cabin + waist, belt - 0.4 - y), s.rearBase < 0.15 ? k + 0.09 * clamp((zRt + 0.35 - z) / 0.4) : k);
  };
  return { half, hw, van, zW, zT, zRb, zRt, belt, roof, cab, field };
}

/** průsečík paprsku s karoserií: zvenku dovnitř k prvnímu bodu uvnitř, pak půlení */
export function trace(f: Field3, o: readonly [number, number, number], d: readonly [number, number, number], far: number): number {
  let t = far, step = 0.07;
  while (t > 0 && f(o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t) > 0) t -= step;
  let a = Math.max(0, t), b = Math.min(far, t + step);
  for (let i = 0; i < 13; i++) {
    step = (a + b) / 2;
    if (f(o[0] + d[0] * step, o[1] + d[1] * step, o[2] + d[2] * step) > 0) b = step; else a = step;
  }
  return (a + b) / 2;
}

/** pravá polovina karoserie (x ≥ 0) jako hladká síť */
export function skin(L: Pick<Lines, 'van' | 'field' | 'half'>, detail: ShellDetail): { surface: Surface; patch: Patch } {
  const S = new Surface(), patch: Patch = [], { around, along, cap } = detail, { field: f, half } = L;
  const axis = L.van ? 1.05 : 0.66, inner = half - 0.6;
  const normal = (x: number, y: number, z: number): [number, number, number] => {
    const e = 0.004, nx = f(x + e, y, z) - f(x - e, y, z), ny = f(x, y + e, z) - f(x, y - e, z), nz = f(x, y, z + e) - f(x, y, z - e);
    const l = Math.hypot(nx, ny, nz) || 1;
    return [nx / l, ny / l, nz / l];
  };
  const rows: number[][] = [];
  for (let i = -cap; i <= along + cap; i++) {
    const phi = i < 0 ? i / cap * Math.PI / 2 : i > along ? (i - along) / cap * Math.PI / 2 : 0;
    const z0 = -inner + 2 * inner * clamp(i / along), c = Math.cos(phi), s = Math.sin(phi), row: number[] = [];
    for (let k = 0; k <= around; k++) {
      if (Math.abs(phi) > Math.PI / 2 - 1e-6 && k) { row.push(row[0]); continue; }
      const th = (k / around - 0.5) * Math.PI, dx = k === 0 || k === around ? 0 : Math.cos(th) * c;
      const d = [Math.abs(phi) > Math.PI / 2 - 1e-6 ? 0 : dx, Math.sin(th) * c, s] as const, o = [0, axis, z0] as const;
      const t = trace(f, o, d, 2.4), x = d[0] * t, y = axis + d[1] * t, z = z0 + d[2] * t;
      const n = normal(x, y, z);
      if (d[0] === 0) { n[0] = 0; const l = Math.hypot(n[1], n[2]) || 1; n[1] /= l; n[2] /= l; }
      row.push(S.vertex(x, y, z, ...n));
    }
    rows.push(row);
  }
  for (let i = 1; i < rows.length; i++) for (let k = 0; k < around; k++) {
    const a = rows[i - 1][k], b = rows[i - 1][k + 1], c = rows[i][k + 1], d = rows[i][k];
    // úhlopříčka po kratší straně, ať hrany neskáčou
    const D = (p: number, q: number) => Math.hypot(S.pos[p * 3] - S.pos[q * 3], S.pos[p * 3 + 1] - S.pos[q * 3 + 1], S.pos[p * 3 + 2] - S.pos[q * 3 + 2]);
    const tris = D(a, c) < D(b, d) ? [a, b, c, a, c, d] : [a, b, d, b, c, d];
    for (let t = 0; t < 6; t += 3) if (tris[t] !== tris[t + 1] && tris[t + 1] !== tris[t + 2] && tris[t] !== tris[t + 2]) patch.push(tris[t], tris[t + 1], tris[t + 2]);
  }
  // v hrubé síti by zaoblená hrana víka nad světly a spodek zadního okna běžely zubatě mezi řádky vrcholů
  return { surface: S, patch: detail.fine ? S.sharpen(patch, f, 0.982, 0.028, 2) : S.sharpen(patch, f, 0.95, detail.bare ? 0.12 : 0.055, detail.bare ? 1 : 2, -half + 0.3) };
}

const max = Math.max;

/** `open` platí jen pro cisternu u zásahu */
export function carShell(spec: CarSpec, detail: ShellDetail = DETAIL.near, open = false): CarShellModel {
  if (spec.body === 'fire') return fireShell(spec, detail, open);
  const style = STYLES[spec.body];
  if (!style) throw new Error(`Karoserie ${spec.body} nemá podobu Ultra`);
  const L = lines(spec, style), { half, hw, van, zW, zT, zRb, zRt, belt, roof, cab, field } = L;
  const { surface: S, patch } = skin(L, detail), P = new Parts(), s = shapeOf(spec), R = spec.wheelRadius, ax = spec.axleZ, fine = detail.fine;
  const hitX = (y: number, z: number) => trace(field, [0, y, z], [1, 0, 0], 1.4);
  const hitZ = (x: number, y: number, dir: 1 | -1, from = 0) => from + dir * trace(field, [x, y, from], [0, 0, dir], half + 0.4 + Math.abs(from));
  const hitY = (x: number, z: number) => 0.7 + trace(field, [x, 0.7, z], [0, 1, 0], 2.4);
  const [, hy] = spec.lights.head[1], hx = Math.abs(spec.lights.head[1][0]), [, ty] = spec.lights.tail[1], tx = Math.abs(spec.lights.tail[1][0]);
  const sedan = s.rearBase > 0.3;

  /** zjemní síť kolem obrysu výřezu */
  const near = (p: Patch, f: Field3, size = 0.026) => (fine ? S.refine(p, f, size) : p);

  // ---------- podběhy ----------
  let paint = patch;
  const Ra = R + 0.062;
  for (const az of [ax, -ax]) {
    const [well, rest] = S.cut(paint, (x, y, z) => max(Math.hypot(z - az, y - R) - Ra, hw - 0.4 - x));
    paint = rest;
    const lip = S.inset(well, 0.03, [-1, 0, 0]);
    P.patch(S, lip.walls, style.cladding ? MAT.PLASTIC : MAT.PAINT);
    const deep = S.inset(lip.floor, 0.37, [-1, 0, 0]);
    P.patch(S, deep.walls, MAT.UNDER); P.patch(S, deep.floor, MAT.UNDER);
  }
  const under = S.cut(paint, (_x, y, z) => y - s.sill - 0.02 * clamp((Math.abs(z) - ax) / (half - ax)) - 0.04);
  P.patch(S, under[0], MAT.UNDER); paint = under[1];

  // ---------- boční okna ----------
  const y0 = belt + 0.05, y1 = roof - (van ? 0.2 : 0.095);
  const at = (z0: number, z1: number, y: number) => z0 + (z1 - z0) * (y - belt) / (roof - belt);
  const pillar = van ? 0.24 : 0.19; // u dodávky sklo ovine roh, užší sloupek nezakryje řidiči křižovatku
  const zf = (y: number) => at(zW, zT, y) - pillar;
  const zr = (y: number) => at(zRb, zRt, y) + (sedan ? 0.2 : 0.15);
  const zB = spec.cockpit.seatZ - (spec.body === 'coupe' ? 0.52 : 0.3);
  // okno a dveře dodávky sahají za posádku; dřív končily 10 cm před sedadly a z boku nebyl nikdo vidět
  const zCab = zB - 0.06;
  const zDoor = ax - Ra - 0.09;
  const wide = van ? roof - 0.38 : Infinity, yTop = Math.min(y1, wide);
  const opening = van
    ? convex([[zCab, y0], [zf(y0), y0], [zf(yTop), yTop], [zCab, yTop]], 0.06)
    : convex([[zr(y0), y0], [zf(y0), y0], [zf(y1), y1], [zr(y1), y1]], 0.06);
  const [sideAll, centre] = S.cut(paint, (x) => hw - 0.36 - x);
  let [dlo, side] = S.cut(near(sideAll, (_x, y, z) => opening(z, y), 0.05), (_x, y, z) => opening(z, y));
  paint = centre;
  let [panes, frame] = S.cut(dlo, (_x, y, z) => opening(z, y) + 0.02);
  if (!van) {
    const lean = 0.06, pillars: [number, number][] = [[zB, 0.042]];
    const zQ = -ax + 0.2;
    if (spec.body !== 'coupe' && zr(y0) < zQ - 0.3) pillars.push([zQ, 0.02]);
    for (const [z0, w] of pillars) {
      const [post, rest] = S.band(panes, (_x, y, z) => z - z0 + lean * (y - y0), w);
      frame = frame.concat(post); panes = rest;
    }
    // před dveřmi: u MPV pevné okénko za sloupkem, jinak černý trojúhelník u zrcátka
    const zS = zDoor + 0.05;
    if (zf(y0) > zS + 0.24) { const [post, rest] = S.band(panes, (_x, _y, z) => z - zS, 0.028); frame = frame.concat(post); panes = rest; }
    else if (zf(y0) > zS) { const [sail, rest] = S.cut(panes, (_x, _y, z) => zS - z); frame = frame.concat(sail); panes = rest; }
  }
  if (style.chrome && fine) {
    const [strip, rest] = S.cut(frame, (_x, y, z) => max(y - y0 - 0.006, -opening(z, y) - 0.012));
    P.patch(S, strip, MAT.CHROME); frame = rest;
  }
  P.patch(S, frame, MAT.GLOSS);
  const privacy = style.cladding || style.rails;
  const recess = (p: Patch, kind: 'front' | 'rear' | 'side', dark: boolean) => {
    const g = fine ? S.inset(p, 0.005) : { floor: p, walls: [] };
    P.patch(S, g.walls, MAT.GLOSS);
    P.patch(S, g.floor, dark || detail.bare ? MAT.GLASS_DARK : MAT.GLASS, { window: kind }, true);
  };
  const [frontPane, rearPane] = van ? [panes, []] : S.cut(panes, (_x, _y, z) => zB - z);
  recess(frontPane, 'side', false); recess(rearPane, 'side', !!privacy);

  // ---------- čelní a zadní sklo ----------
  const split = (f: Field3, size = 0): Patch => {
    // okno i světlo přechází z čela na bok: vyřízne se z obou částí najednou
    if (size) { paint = near(paint, f, size); side = near(side, f, size); }
    const [a, r1] = S.cut(paint, f), [b, r2] = S.cut(side, f);
    paint = r1; side = r2;
    return a.concat(b);
  };
  {
    // Sklo se ohýbá přes roh kabiny až ke sloupku širokému asi 5 cm (u dodávek 6), který ho dělí od předního bočního okna.
    const post = van ? 0.055 : 0.045, round = van ? 0.03 : 0.02;
    const edge: Field3 = (x, y, z) => smax(smax(max(x - cab(y) + 0.012, zf(y) + post - z), belt + 0.02 - y, round), van ? max(y - roof + 0.33, 0.5 - z) : zT - z, 0.05);
    const win = split(edge, van ? 0.03 : 0.06), inner: Field3 = (x, y, z) => edge(x, y, z) + (van ? 0.018 : 0.016);
    // ploché čelo dodávky má velké trojúhelníky, okraj skla by na nich byl zubatý
    const [pane, frit] = S.cut(van ? near(win, inner, 0.03) : win, inner);
    P.patch(S, frit, MAT.FRIT); recess(pane, 'front', false);
  }
  {
    const low = belt + (sedan ? 0.05 + (style.deck ?? 0) : 0.07);
    const edge: Field3 = van
      ? (x, y, z) => max(roundRect(hw * 0.47, 1.52, hw * 0.36, 0.26, 0.05)(x, y), z + half - 0.4)
      : (x, y, z) => smax(smax(max(x - cab(y) + 0.04, z - zr(y) + 0.1), low - y, 0.07), z - zRt + 0.03, 0.08);
    const zone: Field3 = van ? edge : (x, y, z) => max(edge(x, y, z), z - (zRb + zRt) / 2 - 0.9);
    // velké trojúhelníky hrubšího modelu by daly spodní hraně okna zuby
    if (!fine) { const size = detail.bare ? 0.16 : 0.08; paint = S.refine(paint, zone, size); side = S.refine(side, zone, size); }
    const win = split(zone, 0.06);
    const [pane, frit] = S.cut(win, (x, y, z) => edge(x, y, z) + 0.028);
    P.patch(S, frit, MAT.FRIT); recess(pane, 'rear', !!privacy);
  }

  // ---------- světlomety ----------
  const halfPlane = 9, slim = style.lamps === 'slim', tall = style.lamps === 'tall';
  const lampShape = convex(slim
    ? [[hx - 0.2, hy + 0.012], [hx - 0.17, hy + 0.05], [halfPlane, hy + 0.05 + (halfPlane - hx) * 0.12], [halfPlane, hy - 0.05 + (halfPlane - hx) * 0.09], [hx - 0.1, hy - 0.052]]
    : tall
      ? [[hx - 0.12, hy - 0.06], [hx - 0.15, hy + 0.05], [halfPlane, hy + 0.09 + (halfPlane - hx) * 0.22], [halfPlane, hy - 0.08 + (halfPlane - hx) * 0.1], [hx - 0.06, hy - 0.085]]
      : [[hx - 0.18, hy - 0.03], [hx - 0.15, hy + 0.055], [halfPlane, hy + 0.07 + (halfPlane - hx) * 0.16], [halfPlane, hy - 0.06 + (halfPlane - hx) * 0.06], [hx - 0.1, hy - 0.07]], 0.035);
  const lampEnd = half - (slim ? 0.42 : tall ? 0.38 : 0.36);
  const front = (z: number) => half - 0.75 - z;
  const lampField: Field3 = (x, y, z) => smax(lampShape(x, y), lampEnd - z + (y - hy) * 0.5, 0.05);
  {
    const lamp = split((x, y, z) => max(lampField(x, y, z), front(z)), 0.026);
    if (fine) {
      P.patch(S, lamp, MAT.COVER, { lamp: 'head' }, true);
      const dir = [-0.3, 0, -0.954] as const, box = S.inset(lamp, 0.045, dir);
      P.patch(S, box.walls, MAT.GLOSS);
      const shift = (f: Field3): Field3 => (x, y, z) => f(x - dir[0] * 0.045, y, z - dir[2] * 0.045);
      const inner = shift(lampField);
      // svítící linka denních světel podél spodní a vnitřní hrany
      const [low, high] = S.cut(box.floor, (x, y) => y - hy + (slim ? 0.0 : 0.005) - (x - hx) * 0.1);
      const [core, edge] = S.cut(low, (x, y, z) => inner(x, y, z) + 0.02);
      const [drl, rim] = S.cut(edge, (x, y, z) => inner(x, y, z) + 0.006);
      const rest = high.concat(core, rim);
      P.patch(S, drl, MAT.DRL, { lamp: 'head' });
      const [blink, dark] = S.cut(rest, (_x, _y, z) => z - lampEnd - 0.03);
      P.patch(S, blink, MAT.BLINK, { lamp: 'head' });
      P.patch(S, dark, MAT.HOUSING, { uv: (x, y) => [x, y] });
      // dva čočkové moduly za krytem
      for (const [o, r] of slim ? [[-0.055, 0.03], [0.04, 0.03]] as const : [[-0.05, 0.036], [0.05, 0.042]] as const) {
        const x = hx + o, y = hy + o * 0.1 + (tall ? 0.01 : 0), z = hitZ(x + r, y, 1) - 0.034;
        const lens = new THREE.SphereGeometry(r, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2);
        lens.rotateX(Math.PI / 2); lens.scale(1, 1, 0.45); lens.translate(x, y, z);
        P.add(lens, MAT.HEAD, { lamp: 'head' }, true);
        const ring = new THREE.TorusGeometry(r + 0.004, 0.005, 6, 20); ring.translate(x, y, z + 0.004);
        P.add(ring, MAT.CHROME, {}, true);
      }
    } else P.patch(S, lamp, MAT.HEAD, { lamp: 'head' });
  }
  // ---------- zadní svítilny ----------
  {
    const inX = tx - style.tailIn, shape = convex([[inX, ty - style.tailDown * 0.55], [inX + 0.02, ty + style.tailUp], [halfPlane, ty + style.tailUp + (style.tailIn > 0.15 ? 0.1 : 0)], [halfPlane, ty - style.tailDown], [inX + 0.1, ty - style.tailDown]], 0.035);
    const tailField: Field3 = (x, y, z) => max(smax(shape(x, y), van ? z + half - 0.24 : z + half - 0.3 + (y - ty) * 0.6, 0.04), z + half - 0.7);
    const lamp = split(tailField, 0.026);
    const box = fine ? S.inset(lamp, 0.006) : { floor: lamp, walls: [] };
    P.patch(S, box.walls, MAT.GLOSS);
    const tags = { lamp: 'tail' as const, uv: (x: number, y: number) => [x, y] as const };
    const [bottom, upper] = S.cut(box.floor, (_x, y) => y - ty + style.tailDown * 0.35);
    const [white, amber] = S.cut(bottom, (x) => x - tx + 0.03);
    P.patch(S, white, MAT.REVERSE, tags); P.patch(S, amber, MAT.BLINK, tags);
    const [brake, tail] = S.cut(upper, (x, y, z) => tailField(x, y, z) + 0.026);
    P.patch(S, brake, MAT.BRAKE, tags); P.patch(S, tail, MAT.TAIL, tags);
    if (style.lightBar) {
      const [zone, off] = S.cut(paint, (_x, _y, z) => z + half - 0.6);
      const [bar, rest] = S.band(zone, (_x, y) => y - ty - style.tailUp * 0.25, 0.016);
      paint = rest.concat(off); P.patch(S, bar, MAT.TAIL, tags);
    }
  }

  // ---------- čelo: mřížka, sání, spodní lem ----------
  const xy = { uv: (x: number, y: number) => [x, y] as const };
  const plateF = s.sill + 0.235;
  const cutFront = (shape: (x: number, y: number) => number, mat: 'grille' | 'gloss' | 'plastic', depth: number) => {
    const f: Field3 = (x, y, z) => max(shape(x, y), front(z));
    const [p, rest] = S.cut(near(paint, f), f); paint = rest;
    if (!p.length) return;
    const rim = fine && mat === 'grille' && style.chrome ? S.cut(p, (x, y) => shape(x, y) + 0.009) : [p, []] as [Patch, Patch];
    P.patch(S, rim[1], MAT.CHROME);
    const box = fine ? S.inset(rim[0], depth, [0, 0, -1]) : { floor: rim[0], walls: [] };
    P.patch(S, box.walls, MAT.GLOSS);
    P.patch(S, box.floor, mat === 'gloss' ? MAT.GLOSS : mat === 'plastic' ? MAT.PLASTIC : MAT.GRILLE, xy);
  };
  const gx = Math.min(hx - 0.21, style.grille[1]), gy0 = hy - (tall ? 0.09 : 0.045), gy1 = hy + (tall ? 0.05 : 0.04);
  cutFront(convex([[-1, gy0], [gx * style.grille[0] / style.grille[1], gy0], [gx, (gy0 + gy1) / 2 + 0.01], [gx, gy1], [-1, gy1]], 0.03), 'grille', 0.022);
  // spodní sání za tabulkou a svislé průduchy v rozích nárazníku
  const iy0 = s.sill + (style.cladding ? 0.185 : 0.09), iy1 = Math.min(gy0 - 0.05, plateF + 0.045);
  cutFront(convex([[-1, iy0], [hw * 0.64, iy0], [hw * 0.55, iy1], [-1, iy1]], 0.03), 'grille', 0.035);
  if (!van) cutFront(convex([[hw - 0.27, iy0 + 0.01], [hw - 0.17, iy0], [hw - 0.12, iy1 + 0.02], [hw - 0.17, iy1 + 0.05]], 0.03), 'gloss', 0.02);

  // ---------- spodní lemy a plastové oplechování ----------
  const lower = (f: Field3, mat: typeof MAT.PLASTIC) => { P.patch(S, split(f), mat); };
  const rough = s.sill + (style.cladding ? 0.17 : 0.05);
  lower((_x, y) => y - rough, MAT.PLASTIC);
  lower((x, y, z) => max(convex([[-1, s.sill - 0.1], [hw - 0.2, s.sill - 0.1], [hw - 0.3, s.sill + 0.13], [-1, s.sill + 0.13]], 0.04)(x, y), z + half - 0.6), MAT.PLASTIC);
  if (style.cladding) lower((x, y, z) => max(Math.min(Math.hypot(z - ax, y - R), Math.hypot(z + ax, y - R)) - Ra - 0.05, hw - 0.36 - x), MAT.PLASTIC);
  // odrazky v zadním nárazníku
  P.patch(S, split((x, y, z) => max(roundRect(hw - 0.17, s.sill + 0.2, 0.07, 0.014, 0.01)(x, y), z + half - 0.6), 0.012), MAT.REFLECTOR);

  // ---------- zadní tabulka ----------
  const plateR = van ? s.sill + 0.36 : max(s.sill + 0.3, ty - style.tailDown - 0.13);
  let plateZ: number | undefined;
  if (!fine) {
    // víko je tu z velkých trojúhelníků a vyboulilo by se před značku; rovná prohlubeň sahá za jeho nejhlubší místo
    // řez po rovinách je i ve velkých trojúhelnících přesný, společné pole by ustřihlo rohy
    let p = paint; paint = [];
    for (const f of [(_x, _y, z) => z + half - 0.7, (x) => x - 0.285, (_x, y) => y - plateR - 0.074, (_x, y) => plateR - 0.074 - y] as Field3[]) {
      const [inside, outside] = S.cut(p, f); p = inside; paint = paint.concat(outside);
    }
    let deep = -Infinity;
    for (const i of p) deep = max(deep, S.pos[i * 3 + 2]);
    plateZ = deep + 0.002;
    const box = S.inset(p, 0, undefined, plateZ + 0.012);
    P.patch(S, box.walls, MAT.PAINT); P.patch(S, box.floor, MAT.PAINT);
  } else {
    const [p, rest] = S.cut(paint, (x, y, z) => max(roundRect(0, plateR, 0.29, 0.078, 0.03)(x, y), z + half - 0.7)); paint = rest;
    const box = S.inset(p, 0.018, [0, 0, 1]);
    P.patch(S, box.walls, MAT.PAINT); P.patch(S, box.floor, MAT.PAINT);
  }

  // ---------- spáry ----------
  const line = (f: Field3, which: 'side' | 'centre', w = 0.0034, zone?: Field3) => {
    const all = which === 'side' ? side : paint;
    const [within, off] = zone ? S.cut(all, zone) : [all, [] as Patch];
    const [gap, beside] = S.band(within, f, w), rest = beside.concat(off);
    if (which === 'side') side = rest; else paint = rest;
    // pod spárou je lak, nebo pruh IZS; do jeho barvy spára z dálky přejde (číslo materiálu v uv.x)
    let bare = gap;
    const over = (part: Patch, mat: MatId) => P.patch(S, part, MAT.SEAM, { uv: () => [mat, 0] });
    for (const [x0, x1, by0, by1, mat] of style.back ?? []) {
      const [part, off] = S.cut(bare, (x, y, z) => max(x0 > 0 ? x0 - x : -1, x1 < hw ? x - x1 : -1, by0 - y, y - by1, z + half - 0.09)); bare = off;
      over(part, mat);
    }
    if (which === 'side') for (const [stripe, mat] of [...(style.stripes ?? [])].reverse()) {
      const [part, off] = S.cut(bare, (_x, y, z) => stripe(z, y)); bare = off;
      over(part, mat);
    }
    over(bare, MAT.PAINT);
  };
  if (fine) {
    const low = rough + (style.cladding ? 0.012 : 0.045);
    const frontDoor = convex([[zB, low], [zDoor, low], [zDoor + 0.04, belt], ...(zf(y0) < zDoor + 0.03 ? [[zf(y0) + 0.03, y0 + 0.02], [zf(y1), y1 + 0.02]] as const : [[zDoor + 0.05, y1 + 0.02]] as const), [zB, y1 + 0.02]], 0.05), doorTop = van ? yTop + 0.07 : Infinity;
    line((_x, y, z) => smax(frontDoor(z, y), y - doorTop, 0.05), 'side');
    if (van) {
      const zE = Math.max(zB - 1.22, -ax + Ra + 0.05), slide = convex([[zB - 0.035, low], [zE, low], [zE, roof - 0.22], [zB - 0.035, roof - 0.22]], 0.08);
      line((_x, y, z) => slide(z, y), 'side');
      // vodicí lišta posuvných dveří a svislé lemy plechu
      line((_x, y) => y - belt - 0.02, 'side', 0.006, (_x, _y, z) => max(z - zE, -half + 0.25 - z));
    } else if (spec.body !== 'coupe') {
      const box = convex([[zB, low], [-ax + 0.1, low], [-ax + 0.06, belt], [-ax + 0.03, y1 + 0.02], [zB, y1 + 0.02]], 0.05);
      const rearDoor = (z: number, y: number) => smax(box(z, y), Ra + 0.075 - Math.hypot(z + ax, y - R), 0.04);
      line((_x, y, z) => rearDoor(z, y), 'side');
    }
    // předek a zadek nárazníku
    line((_x, _y, z) => z - lampEnd - 0.07, 'side', 0.003, (_x, y) => y - hy);
    const seam = ty - style.tailDown - 0.02;
    if (!van) for (const w of ['side', 'centre'] as const) line((_x, y) => y - seam, w, 0.003, (_x, _y, z) => z + ax + 0.2);
    // kapota
    // zadní hrana jde podél skla a u krajů se stáčí dozadu; do `convex` nepatří, obrys by nebyl vypouklý a uprostřed by se zlomil
    const front = convex([[-2, zW - 0.4], [hw - 0.13, zW - 0.4], [hw - 0.17, half - 0.4], [hw * 0.5, half - 0.17], [-2, half - 0.13]], 0.12);
    const bonnet = (x: number, z: number) => smax(front(x, z), zW + 0.05 - 0.15 * (x / hw) ** 4 - z, 0.08);
    line((x, _y, z) => bonnet(x, z), 'centre', 0.003, (_x, y, z) => max(s.nose - 0.1 - y, y - belt - 0.06, zW - 0.12 - z));
    line((x, _y, z) => bonnet(x, z), 'side', 0.003, (_x, y, z) => max(s.nose - 0.1 - y, y - belt - 0.06, zW - 0.12 - z));
    // víko kufru nebo páté dveře
    const xl = (y: number) => (y < belt ? hw - 0.15 : Math.min(hw - 0.15, cab(y) - 0.055));
    const lid: Field3 = van
      ? (x, y, z) => max(smax(smax(x - hw + 0.09, s.sill + 0.16 - y, 0.05), y - spec.shape.roof + 0.12, 0.06), z + half - 0.4)
      : (x, y, z) => smax(smax(x - xl(y), plateR - 0.12 - y, 0.06), z - (sedan ? zRb + 0.1 : zRt + 0.05), 0.05);
    for (const w of ['centre', 'side'] as const) line(lid, w, 0.003, (_x, _y, z) => z - (sedan ? zRb + 0.1 : zRt + 0.08));
    if (van) line((x) => x - 0.005, 'centre', 0.004, (_x, y, z) => max(z + half - 0.4, s.sill + 0.16 - y, y - spec.shape.roof + 0.12));
  }
  if (style.back) {
    // řezy rovinami jsou přesné i na velkých trojúhelnících vzdálených úrovní
    let zone = split((_x, _y, z) => z + half - 0.09);
    for (const [x0, x1, by0, by1, mat] of style.back) {
      let part = zone; zone = [];
      for (const f of [(_x, y) => by0 - y, (_x, y) => y - by1, ...(x0 > 0 ? [(x: number) => x0 - x] : []), ...(x1 < hw ? [(x: number) => x - x1] : [])] as Field3[]) {
        const [keep, off] = S.cut(part, f);
        part = keep; zone = zone.concat(off);
      }
      P.patch(S, part, mat);
    }
    paint = paint.concat(zone);
  }
  for (const [f, mat] of [...(style.stripes ?? [])].reverse()) {
    const [strip, rest] = S.cut(near(side, (_x, y, z) => f(z, y), 0.05), (_x, y, z) => f(z, y)); side = rest;
    P.patch(S, strip, mat);
  }
  P.patch(S, side, MAT.PAINT); P.patch(S, paint, MAT.PAINT);

  details(P, spec, style, L, detail, { hitX, hitZ, hitY, zf, y0, zB, plateF, plateR, plateZ });
  const wheel = new Parts();
  wheelParts(wheel, R, spec.wheelWidth, style.wheel, detail.wheel);
  return { body: P.solid.build(), glass: P.glass.build(), wheel: wheel.solid.build(), steering: fine ? P.steer.solid.build() : undefined };
}

interface Hits {
  hitX: (y: number, z: number) => number; hitZ: (x: number, y: number, dir: 1 | -1, from?: number) => number; hitY: (x: number, z: number) => number;
  zf: (y: number) => number; y0: number; zB: number; plateF: number; plateR: number; /** poloha zadní tabulky v hrubších modelech */ plateZ?: number;
}

/** modrá rampa na střeše: dvě půlky, které blikají střídavě, a tmavý střed */
export function lightBar(P: Parts, [x, y, z]: readonly [number, number, number], seg: number): void {
  const w = x + 0.24;
  P.box([w * 2 - 0.06, 0.03, 0.24], [0, y - 0.05, z], MAT.PLASTIC, { r: 0.012, seg: Math.min(seg, 2) });
  if (seg) for (const s of [-1, 1]) P.box([0.05, 0.07, 0.16], [s * (w - 0.14), y - 0.085, z], MAT.PLASTIC, { r: 0.012, seg: 1 });
  P.box([0.2, 0.075, 0.23], [0, y, z], MAT.GLOSS, { r: 0.02, seg });
  for (const s of [-1, 1]) {
    P.box([w - 0.115, 0.095, 0.27], [s * (w / 2 + 0.05), y + 0.004, z], MAT.BEACON, { r: 0.04, seg });
    if (seg > 1) P.box([w - 0.2, 0.012, 0.275], [s * (w / 2 + 0.05), y - 0.03, z], MAT.PLASTIC, { r: 0.004, seg: 1 });
  }
}

/** přidané díly: zrcátka, kliky, stěrače, tabulky, lišty, sedadla */
function details(P: Parts, spec: CarSpec, style: Style, L: Lines, detail: ShellDetail, H: Hits): void {
  const { fine, bare } = detail;
  const { half, hw, van, zW, zT, zRt, belt, roof, cab } = L, ax = spec.axleZ, seg = fine ? 3 : bare ? 0 : 1;
  // zrcátka
  const mz = H.zf(H.y0) - 0.02, my = belt + (van ? 0.2 : 0.12), mx = H.hitX(belt + 0.06, mz) + 0.105, mh = van ? 0.24 : 0.135;
  P.box([0.2, mh, 0.1], [mx, my, mz + 0.01], MAT.PAINT, { r: 0.048, seg, both: true, rot: [0, 0.16, 0] });
  // strana k řidiči je z tmavého plastu a sklo v ní zapuštěné
  if (fine) P.box([0.204, mh + 0.004, 0.034], [mx - 0.004, my, mz - 0.024], MAT.PLASTIC, { r: 0.016, seg: 2, both: true, rot: [0, 0.16, 0] });
  if (!bare) P.box([0.198, mh * 0.35, 0.098], [mx, my - mh * 0.36, mz + 0.012], MAT.GLOSS, { r: 0.022, seg, both: true, rot: [0, 0.16, 0] });
  if (!bare) P.box([0.165, mh - 0.034, 0.012], [mx - 0.007, my, mz - (van ? 0.047 : 0.044)], MAT.MIRROR, { r: 0.006, seg: 1, both: true, rot: [van ? 0.06 : 0.1, 0.16, 0] });
  if (!bare) P.box([0.14, 0.032, 0.06], [mx - 0.1, my - mh * 0.4, mz + 0.01], MAT.GLOSS, { r: 0.012, seg: 1, both: true });
  // tabulky
  for (const [y, dir] of [[H.plateF, 1], [H.plateR, -1]] as const) {
    const z = dir < 0 && H.plateZ !== undefined ? H.plateZ : H.hitZ(0.2, y, dir) + dir * (dir > 0 ? 0.012 : -0.006);
    if (!bare) P.box([0.53, 0.118, 0.012], [0, y, z - dir * 0.004], MAT.PLASTIC, { r: 0.004, seg: 1 });
    const g = new THREE.PlaneGeometry(0.52, 0.11);
    if (dir < 0) g.rotateY(Math.PI);
    g.translate(0, y, z + dir * 0.0035);
    P.add(g, MAT.PLATE);
  }
  if (fine) {
    // kliky
    const doors = van ? [H.zB + 0.13] : spec.body === 'coupe' ? [H.zB + 0.16] : [H.zB + 0.14, -ax + 0.23];
    for (const z of doors) {
      const y = belt - 0.075, x = H.hitX(y, z);
      P.box([0.03, 0.026, 0.19], [x + 0.014, y, z], van ? MAT.PLASTIC : MAT.PAINT, { r: 0.012, both: true });
      P.box([0.006, 0.05, 0.13], [x + 0.0005, y - 0.002, z + 0.005], MAT.GAP, { r: 0.0028, seg: 1, both: true });
    }
    // stěrače
    const on = (x: number, t: number, lift: number): [number, number, number] => {
      const y = belt + 0.035 + t * (roof - belt), z = H.hitZ(x, y, 1, zT);
      return [x, y + lift * 0.7, z + lift];
    };
    for (const [a, b] of [[0.6, 0.02], [-0.02, -0.56]] as const) {
      P.tube([on(a, 0.02, 0.012), on((a + b) / 2, 0.045, 0.014), on(b, 0.07, 0.012)], 0.007, MAT.PLASTIC, { sides: 5 });
      P.tube([on(a + 0.02, -0.02, 0.02), on((a + b) / 2, 0.045, 0.026)], 0.009, MAT.PLASTIC, { sides: 5 });
    }
    if (!van && spec.shape.rearBase < 0.3) {
      const y = belt + 0.14, z = H.hitZ(0.05, y, -1);
      P.tube([[0.02, y - 0.02, z - 0.012], [0.2, y + 0.005, H.hitZ(0.2, y, -1) - 0.012], [0.38, y + 0.02, H.hitZ(0.38, y + 0.02, -1) - 0.01]], 0.008, MAT.PLASTIC, { sides: 5 });
    }
    // anténa
    const az = zRt + 0.2, fin = new THREE.ConeGeometry(0.05, 0.075, 12, 4);
    const p = fin.getAttribute('position');
    for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) * 0.42, p.getY(i), p.getZ(i) * 1.7 - (p.getY(i) + 0.037) * 0.75);
    fin.computeVertexNormals(); fin.translate(0, H.hitY(0, az) + 0.03, az);
    P.add(fin, MAT.GLOSS);
    // třetí brzdové světlo
    if (!van) {
      const y = roof - 0.075, z = H.hitZ(0, y, -1);
      P.box([0.3, 0.016, 0.02], [0, y, z], MAT.BRAKE, { r: 0.006, seg: 1, lamp: 'tail' });
    }
  }
  if (style.rails && !bare) {
    const x = cab(roof) - 0.045, a = zT - 0.12, b = zRt + 0.12, y = (z: number) => H.hitY(x, z);
    const pts = [0, 0.04, 0.3, 0.7, 0.96, 1].map((t) => { const z = a + (b - a) * t; return [x, y(z) + (t === 0 || t === 1 ? 0.0 : 0.034), z] as const; });
    P.tube(pts, 0.014, style.cladding ? MAT.GLOSS : MAT.CHROME, { both: true, sides: fine ? 8 : 4, steps: fine ? 36 : 10 });
  }
  if (spec.body === 'taxi') {
    const z = (zT + zRt) / 2 + 0.15, y = H.hitY(0, z);
    P.box([0.62, 0.15, 0.2], [0, y + 0.085, z], MAT.ROOF_SIGN, { r: 0.05, seg });
    P.box([0.5, 0.03, 0.16], [0, y + 0.01, z], MAT.PLASTIC, { r: 0.01, seg: 1 });
  }

  if (spec.beacon) {
    lightBar(P, [spec.beacon.x, H.hitY(0.3, spec.beacon.z) + 0.07, spec.beacon.z], seg);
    if (spec.body === 'ambulance') {
      // Zadní majáky v rozích pod střechou: rampu nad kabinou skříň zezadu zakrývá.
      const [bx, by] = rearBeacon(spec)!;
      P.box([0.2, 0.09, 0.06], [bx, by, H.hitZ(bx, by, -1) - 0.02], MAT.BEACON, { r: 0.02, seg: Math.min(seg, 2), both: true });
    }
    // výstražná světla v masce
    const [, hy] = spec.lights.head[1], y = hy - (van ? 0.13 : 0.02);
    for (const x of [-0.28, 0.28]) P.box([0.13, 0.04, 0.03], [x, y, H.hitZ(Math.abs(x), y, 1) + 0.004], MAT.BEACON, { r: 0.012, seg: Math.min(seg, 2) });
  }

  if (style.backBeacon) {
    const [x, y] = style.backBeacon, z = H.hitZ(x, y, -1);
    if (!bare) P.box([0.2, 0.1, 0.03], [x, y, z - 0.004], MAT.PLASTIC, { r: 0.012, seg: 1, both: true });
    for (const s of [-1, 1]) P.box([0.17, 0.075, 0.05], [s * x, y, z - 0.02], MAT.BEACON, { r: 0.02, seg: Math.min(seg, 2) });
  }

  // ---------- vnitřek viděný skrz skla ----------
  if (bare) return;
  const z0 = -half + (spec.shape.rearBase > 0.3 ? spec.shape.rearBase : 0.21);
  if (fine) {
    const s = shapeOf(spec);
    carInterior(P, spec, { hw, belt, roof, sill: s.sill, floor: s.sill + 0.08, rear: van ? spec.cockpit.seatZ - 0.55 : -half + 0.45, roofRear: zRt, van, cab });
    const z1 = Math.max(spec.cockpit.seatZ - 1.24, -half + 0.5);
    if (!van && z1 - z0 > 0.1) P.box([hw * 2 - 0.36, 0.02, z1 - z0], [0, belt - 0.05, (z0 + z1) / 2], MAT.TRIM_DARK, { r: 0.008, seg: 1 });
    return;
  }
  const c = spec.cockpit, sx = c.driverX * 1.12, sy = spec.seatY - (van ? 0 : 0.2), rs = fine ? 3 : 1;
  const floor = spec.shape.sill + 0.05, rear = van ? c.seatZ - 0.55 : -half + 0.45;
  P.box([hw * 2 - 0.3, 0.05, zW - rear - 0.1], [0, floor, (zW + rear) / 2], MAT.TRIM_DARK, { r: 0.01, seg: 1 });
  P.box([hw * 2 - 0.26, 0.24, 0.5], [0, belt - 0.13, zW - 0.3], MAT.TRIM_DARK, { r: 0.09, seg: rs });
  P.box([0.3, 0.3, 0.75], [0, belt - 0.42, zW - 0.62], MAT.TRIM_DARK, { r: 0.05, seg: 1 });
  const seat = (x: number, z: number, w: number) => {
    P.box([w, 0.16, 0.52], [x, sy, z + 0.05], MAT.SEAT, { r: 0.07, seg: rs });
    P.box([w, 0.62, 0.15], [x, sy + 0.34, z - 0.26], MAT.SEAT, { r: 0.07, seg: rs, rot: [-0.22, 0, 0] });
    for (const k of w > 0.7 ? [-0.36, 0.36] : [0]) P.box([0.26, 0.17, 0.1], [x + k, sy + 0.76, z - 0.345], MAT.SEAT, { r: 0.045, seg: rs, rot: [-0.18, 0, 0] });
  };
  seat(sx, c.seatZ, 0.5); seat(-sx, c.seatZ, 0.5);
  if (van) P.box([hw * 2 - 0.2, roof - floor - 0.12, 0.04], [0, (roof + floor) / 2, rear], MAT.TRIM_DARK, { r: 0.01, seg: 1 });
  else {
    seat(0, Math.max(c.seatZ - 0.84, zRt + 0.36), hw * 2 - 0.42);
    // plato nebo kryt kufru těsně pod okny
    const z1 = Math.max(c.seatZ - 1.2, -half + 0.5);
    if (z1 - z0 > 0.1) P.box([hw * 2 - 0.36, 0.02, z1 - z0], [0, belt - 0.05, (z0 + z1) / 2], MAT.TRIM_DARK, { r: 0.008, seg: 1 });
  }
  const wheel = new THREE.TorusGeometry(0.185, 0.017, fine ? 8 : 4, fine ? 28 : 10);
  wheel.rotateX(0.35); wheel.translate(c.wheel[0], c.wheel[1], c.wheel[2]);
  P.add(wheel, MAT.TRIM_DARK);
  P.box([0.34, 0.05, 0.03], [c.wheel[0], c.wheel[1], c.wheel[2] + 0.01], MAT.TRIM_DARK, { r: 0.014, seg: 1, rot: [0.35, 0, 0] });
  // vnitřní zrcátko
  const wy = roof - 0.13;
  P.box([0.24, 0.065, 0.025], [0, wy, H.hitZ(0, wy, 1, zRt) - 0.09], MAT.TRIM_DARK, { r: 0.012, seg: 1 });
}
