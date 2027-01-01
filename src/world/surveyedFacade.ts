import { Color } from 'three';
import { triangulateBuildingShape } from './buildingTriangulation';
import { portalParts, type P, type PortalMesh } from './portalParts';
import type { IprRoof } from './iprRoof';
import { addPalaceDeco, PALACE_CREAM as palaceCream, type Crown, type PalaceDeco } from './lichtensteinFacade';
import { addThunDetail } from './thunFacade';
import { SURVEYED_WALL } from './passageShape';

type Point = readonly [number, number];
type Opening = { axis: number; width: number; kind: 'window' | 'portal' | 'niche'; shape?: 'arch' | 'framedArch' };
/** `follow`: řada jde po svahu, parapet a výška v metrech nad chodníkem pod oknem. */
type Row = { sill: number; head: number; openings: readonly Opening[]; follow?: { sill: number; height: number } };
type Cornice = { height: number; depth: number; thickness: number; span?: readonly [number, number]; band?: boolean };
type Front = {
  from: Point; to: Point; colour: Color; trim: Color;
  rows: readonly Row[]; cornices: readonly Cornice[];
  simple?: 'side' | 'trim';
  /** Bez prázdných polí nad přízemními okny. */
  noField?: boolean;
  plate?: number;
  plateHeight?: number;
  datumAt?: Point;
  returnFrom?: Point;
  returnTo?: Point;
  quoins?: 'start' | 'both';
  waveBands?: true;
  portalHoods?: true;
  relief?: number;
  /** Pruhy stěny v jiné barvě (rizality), v osách hrany. */
  zones?: readonly (readonly [number, number, Color])[];
  deco?: PalaceDeco;
  door?: Color;
  windowFrame?: Color;
  nicheWindows?: true;
  arcSteps?: number;
  thun?: true;
  gutterFace?: Color;
  ultraPlinth?: true;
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
  colour: blackEagle.colour, trim: blackEagle.trim, cornices: blackEagle.cornices, simple: 'side',
  rows: [
    { sill: 0.10, head: 0.22, openings: sideWindows(0.050) },
    ...blackEagle.rows.slice(1).map(row => ({ ...row, openings: sideWindows(0.056) })),
  ],
};

export const LICHTENSTEIN_PALACE = 86175;
export const LICHTENSTEIN_ARCADE = 480356996;
const palaceCentre: Point = [-1372.4, -77.3];
const palaceSouth: Point = [-1369.1, -42.2];
const palaceNorth: Point = [-1374, -113.6];
const palaceColour = new Color('#aec3da'); // křídla i strana do Nerudovy mají tutéž bledě modrou
const palaceTrim = new Color('#f3f1eb');
const palaceDoor = new Color('#66767f');
const palaceCornices: readonly Cornice[] = [
  { height: 0.37, depth: 0.14, thickness: 0.18, band: true },
  { height: 1, depth: 0.26, thickness: 0.24 },
];
// Přízemní okna jsou nízká (asi 1 : 1,4), nad nimi je prázdné pole ve stejném rámu.
const palaceRows = (axes: readonly number[], length: number, groundAxes = axes): Row[] => [
  { sill: 0.09, head: 0.22, openings: groundAxes.map(axis => ({ axis, width: 1.24 / length, kind: 'window' })) },
  { sill: 0.48, head: 0.70, openings: axes.map(axis => ({ axis, width: 1.53 / length, kind: 'window' })) },
  { sill: 0.78, head: 0.93, openings: axes.map(axis => ({ axis, width: 1.38 / length, kind: 'window' })) },
];
const palaceFront = {
  colour: palaceColour, trim: palaceTrim, cornices: palaceCornices, simple: 'trim', ultraPlinth: true,
} as const;
const creamFront = { ...palaceFront, colour: palaceCream } as const;
// Na fotografii je pod atikou šedohnědý líc okapu a tmavší horní hrana.
const atticGutterFace = new Color('#857a6b');
const crowns = (axes: readonly number[], kind: (i: number) => Crown) =>
  axes.map((axis, i) => [axis, kind(i)] as const);
const between = (axes: readonly number[]) => axes.slice(1).map((axis, i) => (axis + axes[i]) / 2);
const southAxes = [0.041, 0.123, 0.206, 0.288, 0.370, 0.452, 0.535, 0.617];
const centreAxes = [0.701, 0.769, 0.836, 0.903, 0.972];
const northWingAxes = [0.04, 0.12, 0.20, 0.28, 0.36, 0.44, 0.52, 0.60];
const northRisalitAxes = [0.685, 0.775, 0.865, 0.955];
const pavilionAxes = [0.125, 0.375, 0.625, 0.875];
// Strana do Nerudovy (ŠJů, „Nerudova, od Zámecké“): v modré části je vidět 8 os a západní rizalit
// se dvěma, východní konec je mimo záběr. Počet 12 + 2 osy je dopočtený, ne spočítaný: rozteč
// asi 3,2 m (hlavní křídla 2,9 m). Ulice stoupá o 2,8 m: patra jsou v rovině od terénu
// u horního konce, přízemní okna jdou po chodníku.
const nerudovaBlue = Array.from({ length: 12 }, (_, i) => (i + 0.5) / 12 * 0.84);
const nerudovaPavilion = [0.88, 0.96];
// Okna jsou na výšku (asi 1 : 2 v hlavním patře). Přízemí sleduje chodník, parapet metr nad ním.
const nerudovaRows = (axes: readonly number[], length: number): Row[] => [
  { sill: 0.09, head: 0.22, follow: { sill: 1.0, height: 1.6 },
    openings: axes.map(axis => ({ axis, width: 1.05 / length, kind: 'window' })) },
  { sill: 0.48, head: 0.70, openings: axes.map(axis => ({ axis, width: 1.15 / length, kind: 'window' })) },
  { sill: 0.76, head: 0.93, openings: axes.map(axis => ({ axis, width: 1.05 / length, kind: 'window' })) },
];
// Krátké stěny jižního rizalitu a oblého severního nároží nemají okna, jen omítku a římsy.
// Výšky pásů se berou ze sousedního velkého průčelí, aby na sebe navazovaly.
const pavilionDatum: Point = [-1368.4, -34.95];
const palaceStub = (from: Point, to: Point, datumAt: Point = pavilionDatum): Front =>
  ({ ...creamFront, from, to, datumAt, rows: [], cornices: [], deco: { flatBands: true, attic: true } });
// Malostranské náměstí 258/13, dvoupatrové průčelí a samostatná jižní
// čtyřosá část podle fotografie a popisu v Atlasu české architektury.
// Počty os podle fotografií VitVit (Commons): jižní rizalit 4, jižní křídlo 8, střední rizalit 5,
// severní křídlo 8, severní rizalit 4. Mez je pro tento jediný dům 2 500 trojúhelníků místo 2 000
// (rozhodnutí Revizora 30. 12.): průčelí má 29 os a k tomu přijde boční strana do Nerudovy.
// Vzdálené úrovně podrobnosti tato data nepoužívají.
const palace: readonly Front[] = [
  palaceStub([-1372.5, -28.5], [-1367.9, -29.1]),
  { ...creamFront, from: [-1367.9, -29.1], to: [-1368.9, -40.8],
    gutterFace: atticGutterFace,
    rows: palaceRows(pavilionAxes, 11.74),
    deco: { banded: [[0, 1]], crowns: crowns(pavilionAxes, () => 'seg'), attic: true } },
  palaceStub([-1368.9, -40.8], [-1368.3, -40.9]),
  palaceStub([-1368.3, -40.9], [-1368.4, -42.2]),
  palaceStub([-1368.4, -42.2], [-1369.1, -42.2], palaceCentre),
  // Spodní římsa končí před půdorysem nízkého balkonu 480356996, korunní vede celá.
  { ...palaceFront, from: palaceSouth, to: palaceCentre, datumAt: palaceCentre,
    gutterFace: atticGutterFace,
    cornices: [{ ...palaceCornices[0], span: [0, 0.56] }, palaceCornices[1]],
    zones: [[0.658, 1, palaceCream]],
    // Posledních pět os tvoří střední rizalit nad arkádou, v pravidelném rozestupu.
    rows: palaceRows([...southAxes, ...centreAxes], 35.25, southAxes.slice(0, 7)),
    deco: { banded: [[0.658, 1]], strips: between(southAxes),
      crowns: [...crowns(southAxes, () => 'flat'), ...crowns(centreAxes, i => i % 2 ? 'seg' : 'tri')],
      attic: true, dormers: [0.18, 0.43],
      gable: { axis: 0.836, width: 8.6, base: [0.658, 0.999] } } },
  { ...palaceFront, from: palaceCentre, to: palaceNorth, datumAt: palaceCentre,
    gutterFace: atticGutterFace,
    zones: [[0.64, 1, palaceCream]],
    rows: palaceRows([...northWingAxes, ...northRisalitAxes], 36.34),
    deco: { banded: [[0.64, 1]], strips: between(northWingAxes),
      crowns: [...crowns(northWingAxes, () => 'flat'), ...crowns(northRisalitAxes, () => 'seg')],
      attic: true, dormers: [0.13, 0.34] } },
  palaceStub([-1374, -113.6], [-1374.4, -114.7], palaceCentre),
  palaceStub([-1374.4, -114.7], [-1375.4, -115.1], palaceCentre),
  { ...palaceFront, from: [-1375.4, -115.1], to: [-1420.5, -113.1], datumAt: [-1411.5, -114.0],
    colour: palaceColour, noField: true, cornices: [palaceCornices[1]], zones: [[0.84, 1, palaceCream]],
    rows: nerudovaRows([...nerudovaBlue, ...nerudovaPavilion], 45.14),
    deco: { banded: [[0.84, 1]], aprons: true,
      crowns: [...crowns(nerudovaBlue, () => 'flat'), ...crowns(nerudovaPavilion, () => 'seg')] } },
];

// Vydaný půdorys balkonu je samostatný nízký díl paláce. Tři pole
// slepé arkády patří do jeho vnějšího líce a žádné neotevírá průchod.
// Krátké boky mají stejnou omítku, jinak by na nich zůstala obecná fasáda.
const balconyCornice: readonly Cornice[] = [{ height: 1, depth: 0.34, thickness: 0.28, band: true }];
const arcadeSide = (from: Point, to: Point): Front => ({ from, to, colour: palaceCream, trim: palaceTrim,
  cornices: balconyCornice, rows: [], deco: { piers: true, railing: true } });
const palaceArcade: readonly Front[] = [arcadeSide([-1371, -62.8], [-1369.3, -63]),
  arcadeSide([-1369.3, -63], [-1369.6, -65.6]), arcadeSide([-1370.7, -77.5], [-1372.4, -77.3]), {
  from: [-1369.6, -65.6], to: [-1370.7, -77.5],
  colour: palaceCream, trim: palaceTrim, cornices: balconyCornice, door: palaceDoor,
  nicheWindows: true, arcSteps: 10, deco: { piers: true, railing: true },
  rows: [{ sill: 0, head: 0.84, openings: [
    { axis: 0.18, width: 0.252, kind: 'portal', shape: 'arch' },
    { axis: 0.50, width: 0.226, kind: 'niche', shape: 'arch' },
    { axis: 0.82, width: 0.226, kind: 'niche', shape: 'arch' },
  ] }],
}];

export const THUN_PALACE = 559166327;
const thunWidth = 52.28;
// Nerudova 214/20, fotografie VitVit (Commons). Od vyššího západního konce:
// pět os křídla, tři širší osy rizalitu a dalších pět os. Rozteč je přibližně 3,9–4,1 m.
const thunAxes = [0.049, 0.123, 0.198, 0.273, 0.348, 0.422, 0.5, 0.578, 0.653, 0.727, 0.802, 0.877, 0.951];
const thunWings = [...thunAxes.slice(0, 5), ...thunAxes.slice(8)];
const thunWindows = (axes: readonly number[], width: number, shape?: Opening['shape']): Opening[] =>
  axes.map(axis => ({ axis, width: width / thunWidth, kind: 'window', shape }));
const thun: Front = {
  from: [-1523.3, -119.6], to: [-1471.1, -122.4], datumAt: [-1522.0, -119.7],
  colour: new Color('#cdbb98'), trim: new Color('#dfceb2'), door: new Color('#4b4236'), thun: true,
  windowFrame: new Color('#634a35'), plate: 0.382, plateHeight: 3.1,
  arcSteps: 6,
  rows: [
    { sill: 0.105, head: 0.315, openings: thunWindows(thunWings, 1.48) },
    { sill: 0.43, head: 0.71, openings: [
      ...thunWindows(thunAxes.filter(axis => axis !== 0.5), 1.48), ...thunWindows([0.5], 2.08, 'arch'),
    ] },
    { sill: 0.81, head: 0.93, openings: thunWindows(thunAxes, 1.46) },
    { sill: 0, head: 0.075, openings: [0.422, 0.578].map(axis => ({ axis, width: 1.36 / thunWidth, kind: 'portal', shape: 'arch' })) },
    { sill: 0, head: 0.295, openings: [{ axis: 0.5, width: 2.62 / thunWidth, kind: 'portal', shape: 'arch' }] },
  ],
  cornices: [
    { height: 0.395, depth: 0.22, thickness: 0.25, band: true },
    { height: 1, depth: 0.29, thickness: 0.26, span: [0, 0.383] },
    { height: 1, depth: 0.29, thickness: 0.26, span: [0.617, 1] },
  ],
};

const fronts = new Map<number, readonly Front[]>([
  [BLACK_EAGLE, [blackEagle, blackEagleSide]], [LICHTENSTEIN_PALACE, palace],
  [LICHTENSTEIN_ARCADE, palaceArcade], [THUN_PALACE, [thun]],
]);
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
const plasterShade = new Color('#cbbfb0'), iron = new Color('#3c4447');
const sideFrame = new Color('#eee5d9'), sideGlass = new Color('#60717e');
const thunDoorJoint = new Color('#25221e');

type OpeningShape = { at: number; row: number; kind: Opening['kind']; shape: Opening['shape']; ring: Point[] };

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

function corniceSpan(stations: Point[], left: number, right: number): Point[] {
  const clipped: Point[] = [];
  for (let i = 1; i < stations.length; i++) {
    const [s0, y0] = stations[i - 1], [s1, y1] = stations[i];
    const a = Math.max(left, s0), b = Math.min(right, s1);
    if (b <= a) continue;
    const height = (s: number) => y0 + (y1 - y0) * (s - s0) / (s1 - s0);
    if (!clipped.length) clipped.push([a, height(a)]);
    clipped.push([b, height(b)]);
  }
  return clipped;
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
  const streetAt = (t: number) => street?.(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t) ?? ground;
  const plan: OpeningShape[] = [];
  for (const [rowIndex, row] of front.rows.entries()) for (const opening of row.openings) {
    const axis = opening.axis, x = edgeLength * (axis - 0.5), w = opening.width * bay.half;
    const portal = opening.kind !== 'window';
    // Portál je uzavřený dveřmi. Spodní uzávěr ostění patří pod nižší
    // kraj chodníku, aby se v šikmém svahu nezobrazila vodorovná výplň.
    const foot = portal ? Math.min(streetAt(axis - opening.width / 2), streetAt(axis + opening.width / 2)) - 0.12
      : row.follow ? streetAt(axis) + row.follow.sill : ground + row.sill * height;
    const lo = Math.max(lower + 0.015, foot - ground);
    const hi = Math.min(row.follow ? lo + row.follow.height : height * row.head, wallTop - 0.25);
    if (lo + 0.35 >= hi) continue;
    const ring: Point[] = [[x - w, lo], [x + w, lo]];
    if (opening.shape) {
      const arch = Math.min(w * 0.66, (hi - lo) * 0.44);
      const steps = front.arcSteps ?? 8;
      for (let k = 0; k <= steps; k++) {
        const angle = k * Math.PI / steps;
        ring.push([x + w * Math.cos(angle), hi - arch + arch * Math.sin(angle)]);
      }
    } else ring.push([x + w, hi], [x - w, hi]);
    plan.push({ at: axis, row: rowIndex, kind: opening.kind, shape: opening.shape, ring });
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
  if (front.ultraPlinth) {
    // Stejná výška pásu jako u běžných fasád, měřená od uličního profilu.
    // Mezi konci líce interpolujeme, aby sokl navazoval i přes hranice barevných polí.
    const left = streetAt(0) - ground, rise = streetAt(1) - ground - left;
    const { plinth, below, above } = SURVEYED_WALL;
    bay.surveyWall((s, y) => plinth + Math.min(above, Math.max(-below, y - left - rise * (s / edgeLength + 0.5) - 0.52)));
  } else if (front.thun) {
    bay.surveyWall(() => SURVEYED_WALL.plaster);
  }
  gb.setColor(front.colour);
  if (front.zones) {
    // Průčelí s barevnými rizality je jen s rovnou stěnou bez děr (simple).
    let from = 0;
    for (const [left, right, colour] of [...front.zones, [1, 1, front.colour] as const]) {
      gb.setColor(front.colour);
      if (left > from) bay.flat(edgeLength * (from - 0.5), edgeLength * (left - 0.5), lower, wallTop, 0);
      gb.setColor(colour);
      if (right > left) bay.flat(edgeLength * (left - 0.5), edgeLength * (right - 0.5), lower, wallTop, 0);
      from = right;
    }
  } else for (const [i, j, k] of triangulateBuildingShape(polygon(outer), holes.map(polygon))) {
    const c = point(vertices[k], 0);
    bay.quad(point(vertices[i], 0), point(vertices[j], 0), c, c, [0, 0, 1]);
  }
  bay.surveyWall();

  for (const { at, row, ring, kind, shape } of plan) {
    const portal = kind !== 'window';
    const inset = portal ? -0.22 : -0.16;
    const [left, lo] = ring[0], [right] = ring[1];
    const hi = Math.max(...ring.map(p => p[1]));
    const sx = (left + right) / 2, sy = (lo + hi) / 2;
    if (front.simple) {
      const framed = front.simple === 'trim';
      const frame = framed ? front.trim : sideFrame;
      // Přízemní okno paláce má nad sebou prázdné pole ve společném rámu.
      const field = framed && row === 0 && !front.noField ? hi + (hi - lo) * 0.52 : hi;
      gb.setColor(frame);
      bay.flat(left - (framed ? 0.15 : 0.095), right + (framed ? 0.15 : 0.095), lo - 0.075, field + 0.09, 0.012);
      if (field > hi) {
        gb.setColor(front.colour);
        bay.flat(left, right, hi + 0.2, field, 0.016);
      }
      gb.setColor(sideGlass);
      bay.pane(Math.round(at * 100), row + 4, edgeLength, () => bay.flat(left, right, lo, hi, 0.019));
      if (row > 0 || framed) {
        gb.setColor(frame);
        bay.flat(sx - 0.024, sx + 0.024, lo, hi, 0.026);
        // Okenní kříž, bez něj okno vypadá jako posuvné dveře.
        if (framed) bay.flat(left, right, lo + (hi - lo) * 0.64, lo + (hi - lo) * 0.64 + 0.048, 0.026);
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
      if (front.windowFrame && !portal) gb.setColor(front.windowFrame);
      bay.quad(point(p, rim), point(q, rim), point(q, inset), point(p, inset), inward);
      if ((!portal || i !== 0) && shape !== 'framedArch') {
        if (front.windowFrame && !portal) gb.setColor(front.trim);
        bay.quad(point(expand(p), rim), point(expand(q), rim), point(q, rim), point(p, rim), [0, 0, 1]);
      }
    }
    gb.setColor(kind === 'niche' ? plasterShade : portal ? front.door ?? timber : glass);
    if (portal) {
      face(ring, inset);
      if (kind === 'niche') {
        if (front.nicheWindows) {
          const l = left + 0.55, r = right - 0.55, sill = lo + 0.95, head = hi - 0.75;
          gb.setColor(front.trim);
          bay.flat(l - 0.1, r + 0.1, sill - 0.1, head + 0.1, inset + 0.012);
          gb.setColor(sideGlass);
          bay.pane(Math.round(at * 100), row + 4, edgeLength, () => bay.flat(l, r, sill, head, inset + 0.018));
          gb.setColor(front.trim);
          bay.flat((l + r) / 2 - 0.024, (l + r) / 2 + 0.024, sill, head, inset + 0.026);
          bay.flat(l, r, sill + (head - sill) * 0.64, sill + (head - sill) * 0.64 + 0.048, inset + 0.026);
        }
        continue;
      }
      gb.setColor(front.thun ? thunDoorJoint : front.door ? iron : joint);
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
      // Okna Thunu sídlí ve fasádě domu jako obytná patra, bez režimu výlohy.
      bay.pane(Math.round(at * 100), front.thun ? row + 4 : row, edgeLength, () => face(ring, inset));
      gb.setColor(front.windowFrame ?? front.trim);
      bay.flat(sx - 0.023, sx + 0.023, lo, hi, inset + 0.012);
      bay.flat(left, sx - 0.023, sy - 0.023, sy + 0.023, inset + 0.012);
      bay.flat(sx + 0.023, right, sy - 0.023, sy + 0.023, inset + 0.012);
      // Líc parapetu je blízko ostění. Čistý podhled je součástí malby vrcholů,
      // tenký výstupek už nevrhá rozpadlý stín do hrubé stínové mapy.
      gb.setColor(front.trim);
      bay.flat(left - 0.12, right + 0.12, lo - 0.075, lo, 0.012);
      gb.setColor(plasterShade);
      bay.flat(left - 0.12, right + 0.12, lo - 0.11, lo - 0.075, 0.009);
    }
  }

  if (front.deco || front.thun) {
    const openings = plan.map(({ row, ring }) => ({ row, left: ring[0][0], right: ring[1][0], lo: ring[0][1],
      hi: Math.max(...ring.map(p => p[1])) }));
    if (front.deco) addPalaceDeco(front.deco, { gb, bay, height, wallTop, wall: front.colour, trim: front.trim, openings });
    if (front.thun) addThunDetail({ gb, bay, height, wallTop, wall: front.colour, trim: front.trim, openings }, lower,
      (s) => streetAt(s / edgeLength + 0.5) - ground);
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
  for (const { height: t, depth, thickness, span, band } of front.cornices) {
    const full = corniceStations(a, b, ground, Math.min(t * height, wallTop), t === 1 ? roof : undefined, front.simple === 'side');
    const stations = span ? corniceSpan(full, edgeLength * (span[0] - 0.5), edgeLength * (span[1] - 0.5)) : full;
    const section: Point[] = band ? [[0, -thickness], [depth, -0.035], [depth, 0.075], [0, 0.075]]
      : [[0, -thickness], [depth * 0.48, -thickness * 0.60],
        [depth * 0.72, -thickness * 0.27], [depth, -0.035], [depth, 0.075], [0, 0.075]];
    const at = ([s, top]: Point, [d, y]: Point): P => [s + d * (s === -bay.half ? aJoin : s === bay.half ? bJoin : 0), top + y, d];
    for (let j = 1; j < stations.length; j++) for (let i = 1; i < section.length; i++) {
      const p = section[i - 1], q = section[i], left = stations[j - 1], right = stations[j];
      const metal = i === 4 ? front.gutterFace ?? gutter : gutter;
      gb.setColor(i >= 4 && !band ? metal : front.trim);
      bay.quad(at(left, p), at(right, p), at(right, q), at(left, q), [0, q[0] > p[0] ? -1 : 1, 1]);
    }
    // Čela končí přesně v krajní rovině hrany.
    const caps: [Point, number][] = [];
    if (!front.returnFrom || stations[0][0] > -bay.half) caps.push([stations[0], -1]);
    if (!front.returnTo || stations[stations.length - 1][0] < bay.half) caps.push([stations[stations.length - 1], 1]);
    for (const [station, direction] of caps) for (const [i, j, k] of triangulateBuildingShape(polygon(section), [])) {
      const c = at(station, section[k]);
      bay.quad(at(station, section[i]), at(station, section[j]), c, c, [direction, 0, 0]);
    }
  }
}
