import { Color } from 'three';
import { triangulateBuildingShape } from './buildingTriangulation';
import { portalParts, type P, type PortalMesh } from './portalParts';
import type { IprRoof } from './iprRoof';

type Point = readonly [number, number];
type Opening = { axis: number; width: number; kind: 'window' | 'portal'; shape?: 'arch' | 'framedArch' };
type Row = { sill: number; head: number; openings: readonly Opening[] };
type Cornice = { height: number; depth: number; thickness: number };
type Front = {
  from: Point; to: Point; colour: Color; trim: Color;
  rows: readonly Row[]; cornices: readonly Cornice[];
  simple?: boolean;
  plate?: number;
  datumAt?: Point;
  returnFrom?: Point;
  returnTo?: Point;
  quoins?: 'start' | 'both';
  waveBands?: true;
  portalHoods?: true;
  relief?: number;
};

export const BLACK_EAGLE = 6370818;
export const BLACK_EAGLE_COLOUR = '#ded5c7';
const windowRow = (width: number): Opening[] => [0.20, 0.49, 0.78].map(axis => ({ axis, width, kind: 'window' }));

// Nerudova 205/2, foto Michal Kmínek, Commons. Podlaží se měří od
// chodníku k okapu. Výška prahu se bere zvlášť pod každým portálem.
const blackEagle: Front = {
  from: [-1389.2, -130.2], to: [-1377.8, -130.7],
  returnTo: [-1381.4, -152.1], plate: 0.37, quoins: 'both', waveBands: true, portalHoods: true, relief: 0.49,
  colour: new Color(BLACK_EAGLE_COLOUR), trim: new Color('#e5dacf'),
  rows: [
    { sill: 0, head: 0.24, openings: [
      { axis: 0.20, width: 0.19, kind: 'portal', shape: 'arch' },
      { axis: 0.78, width: 0.22, kind: 'portal', shape: 'framedArch' },
    ] },
    { sill: 0.35, head: 0.51, openings: windowRow(0.10) },
    { sill: 0.60, head: 0.74, openings: windowRow(0.103) },
    { sill: 0.82, head: 0.92, openings: windowRow(0.10) },
  ],
  cornices: [{ height: 1, depth: 0.30, thickness: 0.24 }],
};
const sideWindows = (width: number): Opening[] => [0.12, 0.30, 0.48, 0.66].map(axis => ({ axis, width, kind: 'window' }));
const blackEagleSide: Front = {
  from: blackEagle.to, to: blackEagle.returnTo!, returnFrom: blackEagle.from,
  datumAt: [-1383.5, -130.45],
  quoins: 'start',
  colour: blackEagle.colour, trim: blackEagle.trim, cornices: blackEagle.cornices, simple: true,
  rows: [
    { sill: 0.10, head: 0.22, openings: sideWindows(0.050) },
    ...blackEagle.rows.slice(1).map(row => ({ ...row, openings: sideWindows(0.056) })),
  ],
};

const fronts = new Map<number, readonly Front[]>([[BLACK_EAGLE, [blackEagle, blackEagleSide]]]);
const matches = (a: Point, x: number, z: number) => Math.hypot(a[0] - x, a[1] - z) < 0.13;

/** Popis platí jen pro zaměřenou hranu, v obou směrech pořadí vrcholů. */
export function surveyedFacade(id: number, ax: number, az: number, bx: number, bz: number): Front | undefined {
  return fronts.get(id)?.find(({ from, to }) =>
    matches(from, ax, az) && matches(to, bx, bz) || matches(to, ax, az) && matches(from, bx, bz));
}

export function surveyedAxis(front: Front, axis: number, ax: number, az: number): number {
  return matches(front.from, ax, az) ? axis : 1 - axis;
}

export function surveyedDoorAxes(front: Front, ax: number, az: number): number[] {
  return front.rows.flatMap(row => row.openings.filter(o => o.kind === 'portal').map(o => surveyedAxis(front, o.axis, ax, az)));
}

const glass = new Color('#526169'), timber = new Color('#886449'), joint = new Color('#63462e');
const stone = new Color('#b5a387'), hood = new Color('#a4513c'), gutter = new Color('#403934');
const plasterShade = new Color('#cbbfb0');
const sideFrame = new Color('#eee5d9'), sideGlass = new Color('#60717e');

type OpeningShape = { at: number; row: number; portal: boolean; shape: Opening['shape']; ring: Point[] };

function corniceStations(a: Point, b: Point, ground: number, top: number, roof: IprRoof | undefined, limitReturn: boolean): Point[] {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]), half = len / 2;
  const ux = (b[0] - a[0]) / len, uz = (b[1] - a[1]) / len;
  const points = new Map<number, number>();
  for (const join of roof?.joins ?? []) for (const [x, y, z] of [join.a, join.b]) {
    const dx = x - a[0], dz = z - a[1], u = dx * ux + dz * uz;
    if (u < -0.02 || u > len + 0.02 || Math.abs(dz * ux - dx * uz) > 0.02) continue;
    const s = u < 0.02 ? -half : u > len - 0.02 ? half : Math.round((u - half) * 100) / 100;
    points.set(s, Math.min(points.get(s) ?? Infinity, y - ground));
  }
  const corner = points.get(-half);
  if (corner === undefined || !points.has(half)) return [[-half, top], [half, top]];
  const stations: Point[] = [];
  for (const [s, y] of [...points].sort(([u], [v]) => u - v)) {
    const level = limitReturn ? Math.min(y, corner + 0.27) : y;
    const last = stations[stations.length - 1], before = stations[stations.length - 2];
    if (last && before && Math.abs(last[1] - (before[1] + (level - before[1]) * (last[0] - before[0]) / (s - before[0]))) < 0.07) stations.pop();
    stations.push([s, level]);
  }
  return stations;
}

/** Průčelí používá stejnou dávku jako uliční stěna. Společný plán určuje
 * hloubku otvorů, rozvrh oken po patrech a úrovně říms. */
export function addSurveyedFacade(gb: PortalMesh, front: Front, a: Point, b: Point, bottom: number, eave: number, ground: number,
  street?: (x: number, z: number) => number, datum = eave, roof?: IprRoof): void {
  const bay = portalParts(gb, ground, a, b);
  const height = datum - ground;
  const wallTop = eave - ground;
  const edgeLength = bay.half * 2;
  const lower = bottom - ground;
  const plan: OpeningShape[] = [];
  for (const [rowIndex, row] of front.rows.entries()) for (const opening of row.openings) {
    const axis = opening.axis, x = edgeLength * (axis - 0.5), w = opening.width * bay.half;
    const portal = opening.kind === 'portal';
    const streetAt = (t: number) => street?.(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t) ?? ground;
    // Portál je uzavřený dveřmi. Spodní uzávěr ostění patří pod nižší
    // kraj chodníku, aby se v šikmém svahu nezobrazila vodorovná výplň.
    const foot = portal ? Math.min(streetAt(axis - opening.width / 2), streetAt(axis + opening.width / 2)) - 0.12
      : ground + row.sill * height;
    const lo = Math.max(lower + 0.015, foot - ground);
    const hi = Math.min(height * row.head, wallTop - 0.25);
    if (lo + 0.35 >= hi) continue;
    const ring: Point[] = [[x - w, lo], [x + w, lo]];
    if (opening.shape) {
      const arch = Math.min(w * 0.66, (hi - lo) * 0.44);
      for (let k = 0; k <= 8; k++) {
        const angle = k * Math.PI / 8;
        ring.push([x + w * Math.cos(angle), hi - arch + arch * Math.sin(angle)]);
      }
    } else ring.push([x + w, hi], [x - w, hi]);
    plan.push({ at: axis, row: rowIndex, portal, shape: opening.shape, ring });
  }

  const outer: Point[] = [[-bay.half, lower], [bay.half, lower], [bay.half, wallTop], [-bay.half, wallTop]];
  const holes = front.simple ? [] : plan.map(opening => opening.ring);
  const vertices = [...outer, ...holes.flat()];
  const polygon = (ring: Point[]) => ring.map(([x, y]) => ({ x, y }));
  const point = ([s, y]: Point, depth: number): P => [s, y, depth];
  const face = (ring: Point[], d: number) => {
    for (const [i, j, k] of triangulateBuildingShape(polygon(ring), [])) {
      const c = point(ring[k], d);
      bay.quad(point(ring[i], d), point(ring[j], d), c, c, [0, 0, 1]);
    }
  };
  gb.setColor(front.colour);
  for (const [i, j, k] of triangulateBuildingShape(polygon(outer), holes.map(polygon))) {
    const c = point(vertices[k], 0);
    bay.quad(point(vertices[i], 0), point(vertices[j], 0), c, c, [0, 0, 1]);
  }

  for (const { at, row, ring, portal, shape } of plan) {
    const inset = portal ? -0.22 : -0.16;
    const [left, lo] = ring[0], [right] = ring[1];
    const hi = Math.max(...ring.map(p => p[1]));
    const sx = (left + right) / 2, sy = (lo + hi) / 2;
    if (front.simple) {
      gb.setColor(sideFrame);
      bay.flat(left - 0.095, right + 0.095, lo - 0.075, hi + 0.09, 0.012);
      gb.setColor(sideGlass);
      bay.pane(Math.round(at * 100), row + 4, edgeLength, () => bay.flat(left, right, lo, hi, 0.019));
      if (row > 0) {
        gb.setColor(sideFrame);
        bay.flat(sx - 0.024, sx + 0.024, lo, hi, 0.026);
      }
      continue;
    }
    const trim = portal ? 0.13 : 0.09;
    const rim = portal ? 0.025 : 0.008;
    const expand = ([s, y]: Point): Point => [
      s + (s - sx) * trim / (right - sx),
      portal ? y + (y - lo) * trim / (hi - lo) : y + (y - sy) * trim / (hi - sy),
    ];
    gb.setColor(shape === 'framedArch' ? stone : front.trim);
    for (const [i, p] of ring.entries()) {
      const q = ring[(i + 1) % ring.length], inward: P = [p[1] - q[1], q[0] - p[0], 0];
      bay.quad(point(p, rim), point(q, rim), point(q, inset), point(p, inset), inward);
      if ((!portal || i !== 0) && shape !== 'framedArch') {
        bay.quad(point(expand(p), rim), point(expand(q), rim), point(q, rim), point(p, rim), [0, 0, 1]);
      }
    }
    gb.setColor(portal ? timber : glass);
    if (portal) {
      face(ring, inset);
      gb.setColor(joint);
      bay.flat(sx - 0.017, sx + 0.017, lo, hi - 0.007, inset + 0.008);
      bay.flat(left + 0.02, right - 0.02, lo + 0.86, lo + 0.90, inset + 0.008);
      if (shape === 'framedArch') {
        gb.setColor(stone);
        const outer: Point[] = [[left - 0.17, lo], [right + 0.17, lo], [right + 0.17, hi + 0.18], [left - 0.17, hi + 0.18]];
        // V bočních částech je rám obdélný, oblouk se čte uvnitř otvoru.
        // Pata otvoru leží na patě rámu, proto protáhneme vnější obrys o 1 cm.
        outer[0] = [left - 0.17, lo - 0.01];
        outer[1] = [right + 0.17, lo - 0.01];
        const vertices = [...outer, ...ring];
        for (const [i, j, k] of triangulateBuildingShape(polygon(outer), [polygon(ring)])) {
          const c = point(vertices[k], 0.025);
          bay.quad(point(vertices[i], 0.025), point(vertices[j], 0.025), c, c, [0, 0, 1]);
        }
      }
      if (front.portalHoods) {
        const l = left - 0.25, r = right + 0.25;
        gb.setColor(hood);
        bay.quad([l, hi + 0.32, 0], [r, hi + 0.32, 0], [r, hi + 0.21, 0.38], [l, hi + 0.21, 0.38], [0, 1, 0]);
        bay.flat(l, r, hi + 0.145, hi + 0.21, 0.38);
        gb.setColor(joint);
        bay.quad([l, hi + 0.145, 0.38], [r, hi + 0.145, 0.38], [r, hi + 0.18, 0], [l, hi + 0.18, 0], [0, -1, 0]);
        for (const s of [l, r]) bay.quad([s, hi + 0.18, 0], [s, hi + 0.145, 0.38],
          [s, hi + 0.21, 0.38], [s, hi + 0.32, 0], [s === l ? -1 : 1, 0, 0]);
      }
    }
    else {
      bay.pane(Math.round(at * 100), row, edgeLength, () => face(ring, inset));
      gb.setColor(front.trim);
      bay.flat(sx - 0.023, sx + 0.023, lo, hi, inset + 0.012);
      bay.flat(left, sx - 0.023, sy - 0.023, sy + 0.023, inset + 0.012);
      bay.flat(sx + 0.023, right, sy - 0.023, sy + 0.023, inset + 0.012);
      // Líc parapetu je blízko ostění. Čistý podhled je součástí malby vrcholů,
      // tenký výstupek už nevrhá rozpadlý stín do hrubé stínové mapy.
      bay.flat(left - 0.12, right + 0.12, lo - 0.075, lo, 0.012);
      gb.setColor(plasterShade);
      bay.flat(left - 0.12, right + 0.12, lo - 0.11, lo - 0.075, 0.009);
    }
  }

  gb.setColor(plasterShade);
  const pier = (s: number) => {
    const [left, right] = s < 0 ? [s + 0.035, s + 0.54] : [s - 0.54, s - 0.035];
    for (let y = 0.48; y < Math.min(wallTop, height) - 0.42; y += 0.71) bay.flat(left, right, y, y + 0.025, 0.023);
  };
  if (front.quoins) pier(-bay.half);
  if (front.quoins === 'both') pier(bay.half);

  if (front.waveBands) for (const row of front.rows.slice(2)) {
    const band = height * row.sill - 0.32;
    const y = Math.min(wallTop - 0.40, band);
    for (const s of [-1, 1]) {
      const end = s * (bay.half - 0.14), middle = s * bay.half * 0.65;
      bay.quad([end, y + 0.06, 0.031], [middle, y, 0.031], [middle, y + 0.04, 0.031],
        [end, y + 0.10, 0.031], [0, 0, 1]);
      bay.quad([middle, y, 0.031], [0, y + 0.06, 0.031], [0, y + 0.10, 0.031],
        [middle, y + 0.04, 0.031], [0, 0, 1]);
    }
  }

  if (front.relief !== undefined && wallTop > 0.62 * height) {
    const x = edgeLength * (front.relief - 0.5), y = height * 0.548;
    gb.setColor(front.colour);
    // Mělká kartuše s nepravidelnými okraji mezi řadami. Je součástí omítky.
    const crest: Point[] = [[x - 0.58, y + 0.04], [x - 0.48, y + 0.23], [x - 0.30, y + 0.19],
      [x - 0.16, y + 0.37], [x + 0.05, y + 0.31], [x + 0.26, y + 0.36], [x + 0.39, y + 0.19],
      [x + 0.58, y + 0.06], [x + 0.51, y - 0.18], [x + 0.29, y - 0.17], [x + 0.13, y - 0.35],
      [x - 0.06, y - 0.31], [x - 0.28, y - 0.36], [x - 0.37, y - 0.20], [x - 0.54, y - 0.15]];
    const tip: P = [x, y, 0.07];
    for (const [i, p] of crest.entries()) bay.quad(point(p, 0.014), point(crest[(i + 1) % crest.length], 0.014), tip, tip, [0, 0, 1]);
  }

  const mitre = (point: Point, other: Point | undefined, first: boolean) => {
    if (!other) return 0;
    const dx = (b[0] - a[0]) / edgeLength, dz = (b[1] - a[1]) / edgeLength;
    const ux = first ? point[0] - other[0] : other[0] - point[0];
    const uz = first ? point[1] - other[1] : other[1] - point[1];
    const length = Math.hypot(ux, uz);
    return (-dx * uz + dz * ux) / (length + dx * ux + dz * uz);
  };
  const aJoin = mitre(a, front.returnFrom, true), bJoin = mitre(b, front.returnTo, false);
  for (const { height: t, depth, thickness } of front.cornices) {
    const stations = corniceStations(a, b, ground, Math.min(t * height, wallTop), t === 1 ? roof : undefined, !!front.returnFrom);
    const section: Point[] = [[0, -thickness], [depth * 0.48, -thickness * 0.60],
      [depth * 0.72, -thickness * 0.27], [depth, -0.035], [depth, 0.075], [0, 0.075]];
    const at = ([s, top]: Point, [d, y]: Point): P => [s + d * (s === -bay.half ? aJoin : s === bay.half ? bJoin : 0), top + y, d];
    for (let j = 1; j < stations.length; j++) for (let i = 1; i < section.length; i++) {
      const p = section[i - 1], q = section[i], left = stations[j - 1], right = stations[j];
      gb.setColor(i >= 4 ? gutter : front.trim);
      bay.quad(at(left, p), at(right, p), at(right, q), at(left, q), [0, q[0] > p[0] ? -1 : 1, 1]);
    }
    // Čela končí přesně v krajní rovině hrany.
    const caps = [stations[0], stations[stations.length - 1]].filter(([s]) => s < 0 ? !front.returnFrom : !front.returnTo);
    for (const station of caps) for (const [i, j, k] of triangulateBuildingShape(polygon(section), [])) {
      const c = at(station, section[k]);
      bay.quad(at(station, section[i]), at(station, section[j]), c, c, [Math.sign(station[0]), 0, 0]);
    }
  }
}
