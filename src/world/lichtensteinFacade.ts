// Ozdoby průčelí Lichtenštejnského paláce (Malostranské náměstí 258/13). Vše jsou plochy v barvách vrcholů,
// stejná dávka jako stěna, žádná textura. Osy se zadávají stejně jako otvory: 0 až 1 ve směru hrany.
import { Color } from 'three';
import type { P, portalParts, PortalMesh } from './portalParts';

export type Crown = 'flat' | 'tri' | 'seg';
export const PALACE_CREAM = new Color('#e2e0d8');

export type PalaceDeco = {
  /** Vodorovná bosáž (spáry) v rozsahu os, od přízemí po korunní římsu. */
  banded?: readonly (readonly [number, number])[];
  /** Svislé světlé pásy mezi okny křídel. */
  strips?: readonly number[];
  /** Zástěrky pod parapety oken prvního patra. */
  aprons?: boolean;
  /** Frontony nad okny prvního patra. */
  crowns?: readonly (readonly [number, Crown])[];
  /** Nízká atika nad korunní římsou a volská oka v ní. */
  attic?: boolean;
  dormers?: readonly number[];
  /** Segmentový štít nad středním rizalitem: osa a šířka oblouku v metrech. */
  gable?: { axis: number; width: number; base: readonly [number, number] };
  /** Balkon se zábradlím na horní hraně nízkého dílu. */
  railing?: boolean;
  /** Spáry mezi oblouky arkády. */
  piers?: boolean;
  /** Místo profilovaných říms jen dva ploché pásy (krátké stěny). */
  flatBands?: boolean;
};

export type DecoContext = {
  gb: PortalMesh;
  bay: ReturnType<typeof portalParts>;
  height: number;
  wallTop: number;
  wall: Color;
  trim: Color;
  /** Levý a pravý okraj každého otvoru, spodní a horní hrana (metry od středu hrany a od paty). */
  openings: readonly { row: number; left: number; right: number; lo: number; hi: number }[];
};

const joint = new Color('#d0cdc3'), shade = new Color('#c2beb3'), iron = new Color('#3d3f40'),
  dark = new Color('#3f4a52'), stone = new Color('#c4bfb2');

export function addPalaceDeco(deco: PalaceDeco, { gb, bay, height, wallTop, wall, trim, openings }: DecoContext): void {
  const length = bay.half * 2;
  const at = (axis: number) => length * (axis - 0.5);
  const paint = (colour: Color, left: number, right: number, lo: number, hi: number, depth: number) => {
    gb.setColor(colour);
    bay.flat(left, right, lo, hi, depth);
  };
  const tri = (colour: Color, a: [number, number], b: [number, number], c: [number, number], depth: number) => {
    gb.setColor(colour);
    const p = ([s, y]: [number, number]): P => [s, y, depth];
    bay.quad(p(a), p(b), p(c), p(c), [0, 0, 1]);
  };
  const band = (colour: Color, a: [number, number], b: [number, number], thick: number, depth: number) => {
    gb.setColor(colour);
    bay.quad([a[0], a[1], depth], [b[0], b[1], depth], [b[0], b[1] + thick, depth], [a[0], a[1] + thick, depth], [0, 0, 1]);
  };

  for (const [from, to] of deco.banded ?? []) {
    for (let y = 0.7; y < wallTop - 0.3; y += 0.92) paint(joint, at(from), at(to), y, y + 0.045, 0.006);
  }
  if (deco.flatBands) for (const y of [height * 0.37, wallTop - 0.1]) paint(trim, -bay.half, bay.half, y - 0.14, y + 0.07, 0.09);
  if (deco.strips) for (const axis of deco.strips) {
    paint(trim, at(axis) - 0.17, at(axis) + 0.17, height * 0.37 + 0.1, wallTop - 0.3, 0.008);
  }

  const first = openings.filter(o => o.row === 1);
  if (deco.aprons) for (const o of first) paint(trim, o.left - 0.14, o.right + 0.14, o.lo - 0.62, o.lo - 0.09, 0.01);
  for (const [axis, kind] of deco.crowns ?? []) {
    const o = first.find(o => Math.abs((o.left + o.right) / 2 - at(axis)) < 0.05);
    if (!o) continue;
    const l = o.left - 0.18, r = o.right + 0.18, mid = (l + r) / 2, y = o.hi + 0.2;
    paint(shade, l, r, y - 0.05, y, 0.05);
    paint(trim, l, r, y, y + 0.09, 0.07);
    if (kind === 'tri') {
      tri(PALACE_CREAM, [l, y + 0.09], [r, y + 0.09], [mid, y + 0.48], 0.045);
      band(trim, [l, y + 0.09], [mid, y + 0.48], 0.09, 0.07);
      band(trim, [mid, y + 0.48], [r, y + 0.09], 0.09, 0.07);
    } else if (kind === 'seg') {
      const arc = [0, 1, 2, 3, 4].map((k): [number, number] => {
        const u = k / 4;
        return [l + (r - l) * u, y + 0.09 + 0.32 * 4 * u * (1 - u)];
      });
      for (let k = 1; k < arc.length; k++) band(trim, arc[k - 1], arc[k], 0.09, 0.07);
    }
  }

  // Atika sedí na korunní římse, střecha za ní ustupuje.
  const top = wallTop + 0.075;
  if (deco.attic) {
    paint(wall, -bay.half, bay.half, top, top + 0.72, 0);
    paint(trim, -bay.half, bay.half, top + 0.72, top + 0.86, 0.06);
  }
  for (const axis of deco.dormers ?? []) {
    const x = at(axis), y = top + 0.52;
    const ring = (radius: number): [number, number][] => Array.from({ length: 9 }, (_, k) =>
      [x + radius * Math.cos(k * Math.PI / 4), y + radius * Math.sin(k * Math.PI / 4)]);
    const outer = ring(0.55), inner = ring(0.3);
    for (let k = 0; k < 8; k++) tri(trim, [x, y], outer[k], outer[k + 1], 0.02);
    for (let k = 0; k < 8; k++) tri(dark, [x, y], inner[k], inner[k + 1], 0.03);
  }

  if (deco.gable) {
    const { axis, width, base } = deco.gable;
    const x = at(axis), y = top + 0.86;
    paint(PALACE_CREAM, at(base[0]), at(base[1]), top, y, 0.03);
    paint(trim, at(base[0]), at(base[1]), y, y + 0.14, 0.09);
    const arc = Array.from({ length: 9 }, (_, k): [number, number] => {
      const u = k / 8 - 0.5;
      return [x + width * u, y + 0.14 + 2.3 * (1 - 4 * u * u)];
    });
    for (let k = 1; k < arc.length; k++) {
      tri(PALACE_CREAM, [x, y + 0.14], arc[k - 1], arc[k], 0.03);
      band(trim, arc[k - 1], arc[k], 0.2, 0.09);
    }
    // Štítové pole, vázy na koncích a ležící figury jen jako siluety.
    paint(trim, x - width * 0.22, x + width * 0.22, y + 0.5, y + 1.8, 0.045);
    paint(PALACE_CREAM, x - width * 0.19, x + width * 0.19, y + 0.6, y + 1.7, 0.05);
    // Lichoběžník souměrný kolem svislé osy: dolní a horní polovina šířky.
    const slab = (s: number, lo: number, hi: number, below: number, above: number) => {
      tri(stone, [s - below, lo], [s + below, lo], [s + above, hi], 0.1);
      tri(stone, [s - below, lo], [s + above, hi], [s - above, hi], 0.1);
    };
    // Váza: patka, břicho a hrdlo.
    for (const s of [at(base[0]) + 0.35, x - width / 2, x + width / 2, at(base[1]) - 0.35]) {
      slab(s, y + 0.14, y + 0.32, 0.15, 0.07);
      slab(s, y + 0.32, y + 0.62, 0.07, 0.23);
      slab(s, y + 0.62, y + 0.8, 0.23, 0.08);
      slab(s, y + 0.8, y + 1, 0.06, 0.12);
    }
    // Figury po stranách štítu: úzká svislá postava s hlavou.
    for (const side of [-1, 1]) {
      const s = x + side * width * 0.28;
      slab(s, y + 1.85, y + 2.65, 0.3, 0.13);
      slab(s, y + 2.65, y + 2.95, 0.09, 0.12);
    }
  }

  if (deco.piers) {
    const holes = openings.map(o => [o.left - 0.14, o.right + 0.14]).sort((a, b) => a[0] - b[0]);
    const piers: [number, number][] = [];
    let s = -bay.half;
    for (const [l, r] of holes) { if (l > s) piers.push([s, l]); s = r; }
    if (s < bay.half) piers.push([s, bay.half]);
    for (const [l, r] of piers) for (let y = 0.5; y < wallTop - 0.3; y += 0.62) paint(joint, l, r, y, y + 0.05, 0.006);
  }

  if (deco.railing) {
    const rail = top + 0.95, depth = 0.3;
    gb.setColor(iron);
    bay.flat(-bay.half, bay.half, rail - 0.07, rail, depth);
    bay.quad([-bay.half, rail, depth - 0.07], [bay.half, rail, depth - 0.07], [bay.half, rail, depth],
      [-bay.half, rail, depth], [0, 1, 0]);
    const count = Math.max(1, Math.round(length / 0.5));
    for (let i = 1; i < count; i++) {
      const s = -bay.half + i * length / count;
      bay.flat(s - 0.018, s + 0.018, top, rail - 0.07, depth - 0.01);
    }
    gb.setColor(trim);
    for (const s of [-bay.half + 0.14, bay.half - 0.14]) bay.flat(s - 0.14, s + 0.14, top, rail + 0.12, depth + 0.01);
  }
}
