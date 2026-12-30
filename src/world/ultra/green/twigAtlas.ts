// Větvičky a listy Ultra kreslené při prvním zapnutí (bez souborů): pro každý druh jedno pole 512 × 512 bodů, zhruba
// metr větvičky. Atlas dřeva nese normálu válce (R, G), odstín (B) a krytí (A), atlas listí normálu listu, odstín
// a krytí. Listy mají tvar svého druhu a každý jediný odstín: podle něj shader vybírá, které už opadaly nebo zežloutly.
// Čistá logika bez DOM, běží ve workeru.
import type { TreeKind } from '../../treeKinds';
import { mulberry32 } from '../../../core/util';
import { LEAF_KINDS } from './treeGrow';

export const TWIG_CELL = 512, TWIG_COLS = 4, TWIG_ROWS = Math.ceil(LEAF_KINDS.length / 4);
export const twigCell = (kind: TreeKind): [number, number] => { const i = LEAF_KINDS.indexOf(kind); return [i % TWIG_COLS, Math.floor(i / TWIG_COLS)]; };

export interface TwigAtlas { width: number; height: number; wood: Uint8Array[]; leaf: Uint8Array[] }

/** kreslicí pole jednoho druhu: RGBA s krytím v A */
class Layer {
  readonly d = new Float32Array(TWIG_CELL * TWIG_CELL * 4);
  clear(): void {
    const d = this.d;
    for (let i = 0; i < d.length; i += 4) { d[i] = d[i + 1] = 0.5; d[i + 2] = 0.45; d[i + 3] = 0; }
  }
  put(x: number, y: number, a: number, nx: number, ny: number, tone: number): void {
    if (a <= 0 || x < 2 || y < 0 || x >= TWIG_CELL - 2 || y >= TWIG_CELL - 2) return;
    const i = (y * TWIG_CELL + x) * 4, d = this.d;
    a = Math.min(1, a);
    d[i] += (nx * 0.5 + 0.5 - d[i]) * a; d[i + 1] += (ny * 0.5 + 0.5 - d[i + 1]) * a; d[i + 2] += (tone - d[i + 2]) * a;
    d[i + 3] = Math.max(d[i + 3], a);
  }
  cut(x: number, y: number, a: number): void {
    if (x >= 0 && y >= 0 && x < TWIG_CELL && y < TWIG_CELL) this.d[(y * TWIG_CELL + x) * 4 + 3] *= 1 - Math.min(1, a);
  }
}

/** mezera kolem listu, podíl jeho délky */
const GAP = 0.09;

/** úsek větvičky jako válec: normála napříč, odstín s jemnou kresbou */
function stick(l: Layer, x0: number, y0: number, x1: number, y1: number, r0: number, r1: number, tone: number): void {
  const dx = x1 - x0, dy = y1 - y0, l2 = dx * dx + dy * dy || 1, len = Math.sqrt(l2), m = Math.max(r0, r1) + 1.5;
  for (let y = Math.floor(Math.min(y0, y1) - m); y <= Math.max(y0, y1) + m; y++) for (let x = Math.floor(Math.min(x0, x1) - m); x <= Math.max(x0, x1) + m; x++) {
    const t = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / l2)), ex = x - x0 - dx * t, ey = y - y0 - dy * t, d = Math.hypot(ex, ey), r = r0 + (r1 - r0) * t;
    if (d > r + 0.7) continue;
    const s = Math.max(-1, Math.min(1, (ex * dy - ey * dx) / len / Math.max(r, 0.7))) * 0.85;
    l.put(x, y, r + 0.6 - d, (s * dy) / len, (-s * dx) / len, tone);
  }
}

/** tvar listu: > 0 uvnitř (podíl délky); u podél žebra 0–1 od řapíku, v napříč (na polovinu šířky délky) */
type Shape = (u: number, v: number) => number;
const oval = (w: number, belly = 0.45, tip = 1): Shape => (u, v) => {
  if (u < 0 || u > 1) return -1;
  const q = u < belly ? Math.sin((u / belly) * Math.PI / 2) ** 0.75 : Math.cos(((u - belly) / (1 - belly)) * Math.PI / 2) ** tip;
  return w * q - Math.abs(v);
};
/** srdce: u řapíku dva laloky, na konci špička */
const heart: Shape = (u, v) => {
  const a = Math.abs(v), body = u < 0.32 ? 0.44 * Math.sqrt(Math.max(0, 1 - ((0.32 - u) / 0.48) ** 2)) : 0.44 * (1 - ((u - 0.32) / 0.68) ** 1.5) + 0.026 * Math.sin(u * 90);
  return u > 1 || u < -0.16 ? -1 : Math.min(body - a, u + 0.14 - Math.max(0, 0.16 - a) * 1.5);
};
/** dlanitý list: cípy z paty, `n` lichý počet, `deep` hloubka zářezů */
const palm = (n: number, deep: number, sharp: number): Shape => (u, v) => {
  const x = u - 0.16, r = Math.hypot(x, v), th = Math.atan2(v, x), spread = 1.05 * Math.PI * 0.5;
  if (Math.abs(th) > spread * 1.35) return 0.12 - r;
  const c = Math.cos((th / spread) * Math.PI * ((n - 1) / 2)), lobe = Math.pow(c * 0.5 + 0.5, sharp), far = 0.84 * (1 - 0.32 * (th / spread) ** 2);
  return (far * (1 - deep + deep * lobe) + 0.025 * Math.sin(th * 26) - r) * 0.8;
};
/** laločnatý list dubu */
const oak: Shape = (u, v) => u < 0 || u > 1 ? -1 : 0.3 * Math.sin(Math.min(1, u * 1.15 + 0.08) * Math.PI * 0.93) ** 0.6 * (0.76 + 0.24 * Math.cos(u * 31)) - Math.abs(v);
/** vějíř jinanu */
const fan: Shape = (u, v) => { const r = Math.hypot(u, v), th = Math.atan2(v, u); return Math.min(0.86 - 0.1 * Math.exp(-((th / 0.09) ** 2)) - r + 0.012 * Math.sin(th * 40), (0.95 - Math.abs(th)) * r); };

interface Spec {
  /** odbočky vstřícné (javor, jírovec) nebo střídavé */
  opposite?: boolean;
  /** úhel odboček (rad) a jejich délka k ose */
  angle: number; side: number;
  /** odboček na větvičku, pokřivení, délka osy v poli */
  count: number; wave: number;
  /** poloměr větvičky u paty (body), pupeny */
  thick: number; bud: number;
  leaf?: Shape;
  /** délka listu v bodech, listů na odbočku */
  size?: number; leaves?: number;
  /** složený list: lístky na řapíku ('dlan' jírovec, 'zpeř' akát) */
  compound?: 'dlan' | 'zper';
  /** zkrácení druhých odboček: mezi kartáčky jehlic smrku zůstanou mezery i ve zmenšenině */
  sub?: number;
  /** jehlice: délka, hustota na bod, 'svazek' na zkrácených větvičkách */
  needle?: number; dense?: number; tufts?: boolean;
  /** jehlice jen na konci výhonu v ježaté štětce, starší dřevo je holé (borovice) */
  brush?: boolean;
  /** poloměr jehlice u paty (body); tenčí se z pár metrů slijí do plné plochy */
  spine?: number;
  /** větvičky visí (bříza, vrba) */
  hang?: boolean;
}
const SPEC: Partial<Record<TreeKind, Spec>> = {
  lipa: { angle: 0.8, side: 0.5, count: 9, wave: 0.16, thick: 4, bud: 2.6, leaf: heart, size: 50, leaves: 4 },
  jirovec: { opposite: true, angle: 0.9, side: 0.5, count: 3, wave: 0.1, thick: 6, bud: 5.4, leaf: oval(0.145, 0.68, 0.8), size: 34, leaves: 1, compound: 'dlan' },
  platan: { angle: 0.85, side: 0.46, count: 7, wave: 0.2, thick: 4.6, bud: 3, leaf: palm(5, 0.46, 1.1), size: 64, leaves: 2 },
  javor: { opposite: true, angle: 0.85, side: 0.6, count: 3, wave: 0.07, thick: 4, bud: 2.8, leaf: palm(5, 0.52, 1.3), size: 36, leaves: 1 },
  dub: { angle: 0.9, side: 0.48, count: 10, wave: 0.3, thick: 4.4, bud: 3, leaf: oak, size: 50, leaves: 3 },
  topol: { angle: 0.5, side: 0.5, count: 9, wave: 0.08, thick: 4, bud: 2.6, leaf: oval(0.4, 0.26, 1), size: 40, leaves: 3 },
  briza: { angle: 0.55, side: 0.6, count: 10, wave: 0.1, thick: 2.6, bud: 1.7, leaf: oval(0.34, 0.3, 1), size: 34, leaves: 4, hang: true },
  vrba: { angle: 0.42, side: 0.5, count: 9, wave: 0.05, thick: 2.8, bud: 1.6, leaf: oval(0.09, 0.42, 1), size: 72, leaves: 5, hang: true },
  ovocny: { angle: 0.95, side: 0.4, count: 10, wave: 0.28, thick: 5, bud: 3.8, leaf: oval(0.3, 0.45, 1), size: 52, leaves: 3 },
  tresen: { angle: 0.72, side: 0.44, count: 9, wave: 0.12, thick: 5, bud: 4, leaf: oval(0.24, 0.52, 1), size: 40, leaves: 4 },
  akat: { angle: 0.85, side: 0.44, count: 6, wave: 0.34, thick: 4, bud: 1.6, leaf: oval(0.24, 0.5, 0.7), size: 22, leaves: 1, compound: 'zper' },
  jinan: { angle: 0.95, side: 0.3, count: 9, wave: 0.06, thick: 5, bud: 4.6, leaf: fan, size: 42, leaves: 5 },
  smrk: { angle: 0.9, side: 0.56, count: 17, wave: 0.14, thick: 2.6, bud: 0, sub: 0, needle: 15, dense: 1.25, spine: 0.85 },
  borovice: { angle: 0.85, side: 0.42, count: 11, wave: 0.14, thick: 5, bud: 0, sub: 0.6, needle: 58, dense: 0.8, brush: true },
  tis: { angle: 0.85, side: 0.5, count: 10, wave: 0.08, thick: 4, bud: 0, needle: 23, dense: 0.62 },
  modrin: { angle: 0.8, side: 0.42, count: 9, wave: 0.12, thick: 3.6, bud: 2.6, needle: 24, dense: 0.5, tufts: true },
  ker: { angle: 0.7, side: 0.5, count: 11, wave: 0.2, thick: 5, bud: 3.6, leaf: oval(0.3, 0.45, 1), size: 54, leaves: 3 },
  kulovity: { opposite: true, angle: 0.85, side: 0.56, count: 4, wave: 0.08, thick: 4.4, bud: 3, leaf: palm(5, 0.5, 1.25), size: 50, leaves: 1 },
  // habr a ptačí zob; větvička živého plotu je na dílu třikrát menší než na stromě
  plot: { angle: 0.75, side: 0.5, count: 9, wave: 0.14, thick: 6, bud: 4, leaf: oval(0.38, 0.34, 1), size: 76, leaves: 3 },
  plot_zeleny: { opposite: true, angle: 0.7, side: 0.46, count: 9, wave: 0.08, thick: 6, bud: 3, leaf: oval(0.4, 0.3, 1), size: 62, leaves: 3 },
};

function drawCell(kind: TreeKind, wood: Layer, leaf: Layer): void {
  wood.clear(); leaf.clear();
  const s = SPEC[kind]!, rnd = mulberry32(LEAF_KINDS.indexOf(kind) * 71 + 9), C = TWIG_CELL / 2;
  /** list: pata, úhel, délka; čepel mírně přeložená podél žebra a natočená */
  const blade = (x: number, y: number, a: number, size: number, shape: Shape, tone: number, drawn: boolean) => {
    const c = Math.cos(a), q = Math.sin(a), R = Math.ceil(size * 1.12), tx = (rnd() - 0.5) * 0.7, ty = (rnd() - 0.5) * 0.7, fore = 0.72 + rnd() * 0.28;
    if (!drawn) return;
    for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {
      const u = (i * c + j * q) / size, v = (-i * q + j * c) / (size * fore), k = shape(u, v);
      // kolem listu zůstane v listech pod ním mezera, jinak by sousední listy splynuly v jeden velký laločnatý
      if (k <= -0.02) { if (k > -GAP) leaf.cut(Math.round(x) + i, Math.round(y) + j, (k + GAP) * size * 0.5); continue; }
      // žilky zvlní normálu, přeložení ji naklání od žebra
      const fold = (v > 0 ? 0.3 : -0.3) + 0.22 * Math.cos((u * 1.4 - Math.abs(v)) * 42) * (v > 0 ? 1 : -1);
      leaf.put(Math.round(x) + i, Math.round(y) + j, k * size + 0.5, tx - q * fold, ty + c * fold, tone);
    }
  };
  /** náhoda jen pro mezery: větvičky musí zůstat stejné jako v zimě bez listí */
  const gap = mulberry32(LEAF_KINDS.indexOf(kind) * 53 + 5);
  /** podíl zakryté plochy v okolí bodu */
  const crowded = (x: number, y: number, R: number): number => {
    let sum = 0;
    for (let i = 0; i < 16; i++) { const px = Math.round(x + Math.cos(i * 2.4) * R * Math.sqrt((i + 0.5) / 16)), py = Math.round(y + Math.sin(i * 2.4) * R * Math.sqrt((i + 0.5) / 16)); if (px >= 0 && py >= 0 && px < TWIG_CELL && py < TWIG_CELL) sum += leaf.d[(py * TWIG_CELL + px) * 4 + 3]; }
    return sum / 16;
  };
  const leafAt = (x: number, y: number, a: number) => {
    const tone = 0.08 + rnd() * 0.86, size = s.size! * (0.72 + rnd() * 0.42), stem = size * 0.28, x1 = x + Math.cos(a) * stem, y1 = y + Math.sin(a) * stem;
    // Kde už listy jsou, další většinou vynechá. Souvisle zakrytá větvička by zdálky vypadala jako jediný obří list.
    const drawn = crowded(x1 + Math.cos(a) * size * 0.5, y1 + Math.sin(a) * size * 0.5, size * 0.6) < 0.28 + 0.5 * gap();
    if (s.compound === 'dlan') {
      if (drawn) stick(leaf, x, y, x1, y1, 1.1, 0.9, tone);
      for (const k of [-3, 3, -2, 2, -1, 1, 0]) blade(x1, y1, a + k * 0.5, size * (1 - Math.abs(k) * 0.12), s.leaf!, tone + (rnd() - 0.5) * 0.02, drawn);
    } else if (s.compound === 'zper') {
      const L = size * 4.2, n = 7, x2 = x + Math.cos(a) * L, y2 = y + Math.sin(a) * L;
      if (drawn) stick(leaf, x, y, x2, y2, 1, 0.7, tone);
      for (let i = 1; i <= n; i++) for (const w of [-1, 1]) blade(x + ((x2 - x) * i) / n, y + ((y2 - y) * i) / n, a + w * 1.25, size, s.leaf!, tone + (rnd() - 0.5) * 0.02, drawn);
      blade(x2, y2, a, size, s.leaf!, tone, drawn);
    } else { if (drawn) stick(leaf, x, y, x1, y1, 1, 0.8, tone); blade(x1, y1, a, size, s.leaf!, tone, drawn); }
  };
  const needles = (x0: number, y0: number, x1: number, y1: number, tip: boolean, shade: number) => {
    const a = Math.atan2(y1 - y0, x1 - x0), len = Math.hypot(x1 - x0, y1 - y0), n = Math.max(1, Math.round(len * s.dense!));
    if (s.tufts) { for (let i = 0; i < Math.max(1, len / 15); i++) { const t = rnd(), x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t, tone = 0.1 + rnd() * 0.8; for (let k = 0; k < 13; k++) { const b = rnd() * 6.28, l = s.needle! * (0.7 + rnd() * 0.4); stick(leaf, x, y, x + Math.cos(b) * l, y + Math.sin(b) * l, 1, 0.5, tone); } } return; }
    if (s.brush) {
      // svazek tenkých jehlic z konce výhonu, vějířem dopředu; delší uprostřed, mezi svazky prosvítá obloha
      const m = tip ? 17 : 7, turn = rnd() * 3.14, flat = 0.6 + rnd() * 0.4;
      for (let i = 0; i < m; i++) {
        const w = ((i + 0.5) / m) * 2 - 1, b = a + w * (tip ? 1.2 : 0.95) + (rnd() - 0.5) * 0.14, l = s.needle! * (0.8 + rnd() * 0.3), t = 1 - Math.abs(w) * rnd() * 1.1, x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t;
        // svazek je natočený v prostoru: jeden jeho směr je zkrácený
        const u = Math.cos(b - turn), v = Math.sin(b - turn) * flat;
        stick(leaf, x, y, x + (u * Math.cos(turn) - v * Math.sin(turn)) * l, y + (u * Math.sin(turn) + v * Math.cos(turn)) * l, 0.95, 0.5, shade + rnd() * 0.5);
      }
      return;
    }
    for (let i = 0; i < n; i++) {
      // jehlice smrku rostou dokola, část jich míří k pozorovateli a od něj
      // průmět do karty: úhel kolem větvičky dá vzdálenost do strany, kratší jsou ty, které míří k oku nebo od něj
      const t = i / n, round = s.spine ? Math.sin(rnd() * 6.283) : i % 2 ? 1 : -1, lean = tip && t > 0.85 ? 0.4 : 0.78 + (rnd() - 0.5) * 0.7;
      const b = a + (s.spine ? Math.atan2(Math.sin(lean) * round, Math.cos(lean)) : round * lean), l = s.needle! * (0.75 + rnd() * 0.4) * (s.spine ? Math.hypot(Math.sin(lean) * round, Math.cos(lean)) : 1), x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t;
      stick(leaf, x, y, x + Math.cos(b) * l, y + Math.sin(b) * l, s.spine ?? 1.15, s.spine ? 0.45 : 0.5, shade + rnd() * 0.5);
    }
  };
  /** větvička z krátkých úseků; vrací body k olistění */
  const grow = (x: number, y: number, a: number, len: number, r: number, depth: number) => {
    const n = Math.max(3, Math.round(len / 22)), tone = 0.34 + rnd() * 0.24, shade = 0.08 + rnd() * 0.46;
    const every = depth === 0 ? n / s.count : Math.max(1, n / 4);
    let next = depth === 0 ? n * 0.12 : every * 0.8, side = rnd() < 0.5 ? 1 : -1;
    for (let i = 0; i < n; i++) {
      const q = len / n, x1 = x + Math.cos(a) * q, y1 = y + Math.sin(a) * q, r1 = Math.max(0.75, r * (1 - 0.62 / n));
      stick(wood, x, y, x1, y1, r, r1, tone + (rnd() - 0.5) * 0.08);
      if (s.needle && (!s.brush || i >= n * (depth ? 0.62 : 0.84))) needles(x, y, x1, y1, i === n - 1, shade);
      x = x1; y = y1; r = r1;
      a += (rnd() - 0.5) * s.wave * 2 + (s.wave > 0.25 ? s.wave * 0.7 * (i % 2 ? 1 : -1) : 0);
      // osa drží střed pole, postranní větvičky se u okraje stáčejí nahoru
      if (depth === 0) a += (Math.PI / 2 - a) * 0.2 + (x - C) * 0.0035;
      else if (Math.abs(x - C) > C * 0.62) a += (Math.PI / 2 - a) * 0.3;
      while (i >= next) {
        next += every;
        const left = 1 - i / n;
        for (const w of s.opposite ? [1, -1] : [side = -side]) {
          const b = a + w * s.angle * (0.8 + rnd() * 0.4);
          if (Math.abs(x + Math.cos(b) * 40 - C) > C * 0.86) continue;
          if (depth < (s.sub === 0 ? 1 : 2)) grow(x, y, b, len * s.side * (depth ? s.sub ?? 1 : 1) * (0.45 + 0.65 * left) * (0.75 + rnd() * 0.5), Math.max(0.8, r * 0.62), depth + 1);
          if (depth > 0 && s.bud) stick(wood, x, y, x + Math.cos(b) * s.bud * 1.6, y + Math.sin(b) * s.bud * 1.6, s.bud * 0.62, s.bud * 0.3, 0.3);
          if (s.leaf && depth > 0) leafAt(x, y, b + (rnd() - 0.5) * 0.5);
        }
      }
    }
    // koncový pupen a listy na špičce
    if (s.bud) stick(wood, x, y, x + Math.cos(a) * s.bud * 2, y + Math.sin(a) * s.bud * 2, s.bud * 0.85, s.bud * 0.35, 0.28);
    if (s.leaf) for (let i = 0; i < s.leaves!; i++) leafAt(x, y, a + (i - (s.leaves! - 1) / 2) * 0.75 + (rnd() - 0.5) * 0.4);
    if (s.needle && s.tufts) needles(x - 4, y - 4, x, y, true, shade);
  };
  grow(C, 0, Math.PI / 2, TWIG_CELL * (s.leaf || kind === 'borovice' ? 0.74 : kind === 'smrk' ? 0.76 : 0.84), s.thick, 0);
}

/** zmenšeniny jednoho pole; průměr krytí se nemění, tenké větvičky jsou z dálky průsvitné, ne tlustší */
function mips(l: Layer, levels: { data: Uint8Array; width: number }[], cx: number, cy: number, scratch: Float32Array<ArrayBuffer>[]): void {
  let src = l.d, n = TWIG_CELL;
  for (let li = 0; li < levels.length; li++) {
    const level = levels[li];
    if (n < TWIG_CELL) {
      const dst = scratch[li - 1], m = n * 2;
      dst.fill(0);
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const o = (y * n + x) * 4;
        let w = 0;
        for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const p = ((y * 2 + j) * m + x * 2 + i) * 4, a = src[p + 3] + 0.002; w += a; for (let c = 0; c < 3; c++) dst[o + c] += src[p + c] * a; dst[o + 3] += src[p + 3] / 4; }
        for (let c = 0; c < 3; c++) dst[o + c] /= w;
      }
      src = dst;
    }
    const W = level.width;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const p = (y * n + x) * 4, o = ((cy * n + y) * W + cx * n + x) * 4;
      for (let c = 0; c < 3; c++) level.data[o + c] = Math.round(src[p + c] * 255);
      level.data[o + 3] = Math.round(src[p + 3] * 255);
    }
    n /= 2;
  }
}

/** úrovně 512 → 8 bodů na pole; menší už by se slily se sousedním polem */
export function drawTwigAtlas(kinds: readonly TreeKind[] = LEAF_KINDS): TwigAtlas {
  const width = TWIG_CELL * TWIG_COLS, height = TWIG_CELL * TWIG_ROWS, sizes: [number, number][] = [];
  for (let w = width, h = height; h >= 1 && w >= TWIG_COLS; w /= 2, h /= 2) sizes.push([w, h]);
  const make = () => sizes.map(([w, h]) => ({ data: new Uint8Array(w * h * 4), width: w }));
  const wood = make(), leaf = make();
  if (kinds.length) {
    const woodLayer = new Layer(), leafLayer = new Layer();
    const scratch = sizes.slice(1).map((_, i) => { const n = TWIG_CELL >> (i + 1); return new Float32Array(n * n * 4); });
    for (const kind of kinds) {
      drawCell(kind, woodLayer, leafLayer);
      const [x, y] = twigCell(kind);
      mips(woodLayer, wood, x, y, scratch);
      mips(leafLayer, leaf, x, y, scratch);
    }
  }
  return { width, height, wood: wood.map((l) => l.data), leaf: leaf.map((l) => l.data) };
}
