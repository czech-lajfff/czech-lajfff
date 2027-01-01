// Líc mostu Legií: střídavé klenáky, pískovcové poprsní zdi, žulové pilíře s růžovými polosloupy,
// arkýře nad pilíři a kuželkové zábradlí. Předlohy a meze: docs/visuals/mosty-cechuv-legii.md.
import * as THREE from 'three';
import { archAt } from './charlesLayout';
import type { DeckSeg } from './bridgeEdges';
import { BRIDGE_PATTERN, PALACKEHO_STONE } from './palackehoModel';

type Row = [number, number, number];
type Strip = (a: Row[], b: Row[], normals: Row[]) => THREE.BufferGeometry;
type Deck = { ax: number; az: number; ux: number; uz: number; hw: number; breaks: number[]; height(s: number): number };
/** `keep` zůstává i pod podrobným tělesem v Ultra (arkýře) */
export type FacingPiece = { geo: THREE.BufferGeometry; color: string; far: boolean; keep?: true };

const CORNICE = '#6d665b';
/** Výška věnce klenáků, konzolové římsy a zábradlí v metrech; záporné hodnoty jsou pod mostovkou. */
export const RING = 1, SPANDREL = -0.62, CONSOLE = -0.3, NOSE = 1.4;
const STEPS = 4;
export const LEGII_PARAPET = 1.1;
/** Kuželky sahají dovnitř krycí desky (od 0,9 m), jejíž spodek se nekreslí; hlavice zůstávají na souřadnici 1. */
const UNDER_CAP = LEGII_PARAPET - 0.02;

/** Vrcholová barva se vzorem pro bridgeMaterial; `coord` je modrá složka dvojice vrcholů. */
function pattern(geo: THREE.BufferGeometry, green: (row: number) => number, coord: (row: number, upper: boolean) => number) {
  const n = geo.attributes.position.count, color = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) color.set([BRIDGE_PATTERN.red, green(i >> 1), coord(i >> 1, i % 2 === 1)], i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(color, 3));
  geo.userData.ownColor = true;
  return geo;
}
const upward = (_: number, upper: boolean) => upper ? 1 : 0;

/** Klenba mezi `a` a `b` ve staničení `s` (podíl `t`): plochý eliptický výsek, na ostrově kruhový segment. Normála míří do otvoru. */
export function legiiArch(a: number, b: number, crown: number, rise: number, flat: boolean, s: number, t = (s - a) / (b - a)) {
  if (!flat) return { s, ...archAt(a, b, crown, rise, s) };
  const e = (2 * t - 1) * 0.8, q = Math.sqrt(1 - e * e), n = Math.hypot(rise * 4 * e / (b - a), q);
  return { s, y: crown - rise * (1 - q) / 0.4, ns: -rise * 4 * e / ((b - a) * n), ny: -q / n };
}

/** Oblé zhlaví pilíře [podél, napříč], před lícem mostu o NOSE. */
export function legiiPierOutline(half: number, hw: number): [number, number][] {
  return [-1, 1].flatMap(side => Array.from({ length: STEPS + 1 }, (_, k): [number, number] => {
    const a = k * Math.PI / STEPS;
    return [side * half * Math.cos(a), side * (hw + NOSE * Math.sin(a))];
  }));
}

export function legiiFacing(d: Deck, strip: Strip) {
  const out: FacingPiece[] = [];
  const at = (s: number, o: number, y: number): Row => [d.ax + s * d.ux + o * d.uz, y, d.az + s * d.uz - o * d.ux];
  const face = (side: number): Row => [side * d.uz, 0, -side * d.ux];
  const add = (geo: THREE.BufferGeometry, color: string, far = true) => out.push({ geo, color, far });
  return {
    pieces: out,
    /** Zeď a věnec jedné klenby; `rows` jsou body líce klenby s normálou do otvoru. */
    vault(rows: { s: number; y: number; ns: number; ny: number }[]) {
      const a = rows[0].s, b = rows[rows.length - 1].s;
      for (const side of [-1, 1]) {
        const n = rows.map(() => face(side)), wall = side * (d.hw + 0.05), ring = side * (d.hw + 0.12);
        add(strip(rows.map(q => at(q.s, wall, q.y)), rows.map(q => at(q.s, wall, d.height(q.s) + SPANDREL)), n), PALACKEHO_STONE.sandstone);
        const upper = rows.map(q => {
          const s = Math.max(a, Math.min(b, q.s - q.ns * RING));
          return at(s, ring, Math.min(q.y - q.ny * RING, d.height(s) + SPANDREL));
        });
        add(pattern(strip(rows.map(q => at(q.s, ring, q.y)), upper, n), () => BRIDGE_PATTERN.banded, row => row / (rows.length - 1)), CORNICE);
      }
    },
    /** Pás konzol a římsa po celé délce mostu v lomech mostovky. */
    cornice(from: number, to: number) {
      const all = [from, ...d.breaks.filter(s => s > from && s < to), to];
      // Každý úsek zvlášť: jediný díl přes celý most by svou oblast kreslil i se zády otočenou kamerou.
      for (let i = 1; i < all.length; i++) for (const side of [-1, 1]) {
        const stops = [all[i - 1], all[i]];
        const n = stops.map(() => face(side)), line = (o: number, dy: number) => stops.map(s => at(s, side * (d.hw + o), d.height(s) + dy));
        add(pattern(strip(line(0.09, SPANDREL), line(0.22, CONSOLE), n), () => BRIDGE_PATTERN.console, upward), CORNICE);
        // Na východním nájezdu se severní chodník rozšíří přes původní kraj desky.
        // Konec římsy dosedne pod novou dlažbu a nevystoupí z ní jako pruh.
        const end = side === 1 && i === all.length - 1 ? -0.075 : 0.04;
        const lip = (o: number) => [at(stops[0], side * (d.hw + o), d.height(stops[0]) + 0.04),
          at(stops[1], side * (d.hw + o), d.height(stops[1]) + end)];
        add(strip(line(0.24, CONSOLE), lip(0.24), n), CORNICE);
        add(strip(lip(0.24), lip(-0.02), stops.map((): Row => [0, 1, 0])), CORNICE, false);
      }
    },
    /** Arkýř nad říčním pilířem na vnější straně parapetu. Parapet za ním zůstává, vstoupit se do něj nedá. */
    bay(s: number, half: number) {
      const y = d.height(s), from = out.length;
      for (const side of [-1, 1]) {
        const ring = (grow: number, dy: number) => Array.from({ length: STEPS + 1 }, (_, k) => {
          const a = k * Math.PI / STEPS;
          return at(s + (half + grow) * Math.cos(a), side * (d.hw + (NOSE + grow) * Math.sin(a)), y + dy);
        });
        const n = ring(0, 0).map((_, k): Row => {
          const a = k * Math.PI / STEPS, c = Math.cos(a), o = side * Math.sin(a);
          return [c * d.ux + o * d.uz, 0, c * d.uz - o * d.ux];
        });
        const up = n.map((): Row => [0, 1, 0]);
        add(strip(ring(0.24, CONSOLE - 0.15), ring(0.24, 0.04), n), CORNICE);
        const floor = ring(0.24, 0.04), middle = STEPS / 2;
        add(strip(floor.slice(0, middle + 1), floor.slice(middle).reverse(), up.slice(0, middle + 1)), CORNICE);
        add(pattern(strip(ring(0.02, 0.04), ring(0.02, UNDER_CAP), n),
          row => BRIDGE_PATTERN.bay + BRIDGE_PATTERN.bayWidth * row / STEPS, (_, upper) => upper ? (UNDER_CAP - 0.04) / 0.86 : 0), CORNICE);
        add(strip(ring(0.1, 0.9), ring(0.1, LEGII_PARAPET), n), CORNICE);
        add(strip(ring(-0.3, LEGII_PARAPET), ring(0.1, LEGII_PARAPET), up), CORNICE, false);
      }
      for (const piece of out.slice(from)) piece.keep = true;
    },
  };
}

/** Kuželkové zábradlí mostu Legií mezi `s.a` a `s.b`; `off` je osa parapetu od osy úseku. */
export function legiiParapet(s: DeckSeg, off: number, strip: Strip, atQuay = false): THREE.BufferGeometry[] {
  const l = Math.hypot(s.bx - s.ax, s.bz - s.az) || 1, ux = (s.bx - s.ax) / l, uz = (s.bz - s.az) / l;
  const ends = (o: number, y: number): Row[] => [[s.ax + o * uz, s.ha + y, s.az - o * ux], [s.bx + o * uz, s.hb + y, s.bz - o * ux]];
  const capEnds = (side: number, y: number): Row[] => {
    const rows = ends(off + side * 0.25, y);
    if (!atQuay) return rows;
    const d = 0.35;
    const last: Row = [s.bx + (off + side * 0.11) * uz, s.hb + y, s.bz - (off + side * 0.11) * ux];
    const end = rows[1];
    // Krycí deska se u koncového sloupku stáhne na šířku navazující zídky.
    return [rows[0], [end[0] - d * ux, end[1] - (s.hb - s.ha) * d / l, end[2] - d * uz], last];
  };
  const flat = (a: Row[], b: Row[], n: Row) => {
    const geo = strip(a, b, a.map(() => n));
    const c = new THREE.Color(CORNICE), count = geo.getAttribute('position').count;
    const color = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) color.set([c.r, c.g, c.b], i * 3);
    geo.setAttribute('color', new THREE.BufferAttribute(color, 3));
    geo.userData.ownColor = true;
    return geo;
  };
  const out = [flat(capEnds(-1, LEGII_PARAPET), capEnds(1, LEGII_PARAPET), [0, 1, 0])];
  for (const side of [-1, 1]) {
    const n: Row = [side * uz, 0, -side * ux];
    out.push(flat(capEnds(side, 0.9), capEnds(side, LEGII_PARAPET), n));
    out.push(pattern(strip(ends(off + side * 0.16, 0), ends(off + side * 0.16, UNDER_CAP), [n, n]), () => BRIDGE_PATTERN.baluster, (_, upper) => upper ? UNDER_CAP / 0.9 : 0));
  }
  return out;
}
