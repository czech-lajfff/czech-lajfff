import { ringArea } from '../core/util';
import type { HouseNumberRec } from '../data/types';
import { modernFacadeProfile } from './modernFacadeProfile';
import { districtBandProfile } from './districtFacadeProfiles';
import { surveyedCornerCode } from './surveyedCornerFronts';
import { SHOP_PACK_MIN, shopFrontsForRing, shopFrontOpenings } from './shopFrontPlan';
import { isCornerProfile, buildingStyle, facadeRoofHeight, type PlacedBuilding } from './buildingGeometry';
import { isChurchBuilding, isHiddenBuilding } from './landmarkRules';
import { MARTINICKY, MARTINICKY_GATE } from './martinickyPalace';
import { WIEHL, wiehlGroundOpenings } from './wiehl';
import { isOpenCanopy } from './openCanopy';
import { arcadeOpenings } from './arcades';
import { cladStyle, HALL_STYLE, lowFacadeShell, MIN_PORTAL_WALL, MIN_STUCCO_WALL, parterOpenings, PARTER_H, streetRise, wallRuns, type WallRect } from './facade';
import { AWNING_TOP, AWNING_VALANCE, SIGN_FACE, type ShopSign } from './shopSignLayout';
import { surveyedAxis, surveyedFacade } from './surveyedFacade';
import { roofWingFronts, roofWingHouseNumber } from './roofWingFronts';
import { hasSplitWings } from './roofWings';

export interface HouseNumberPlate {
  x: number; y: number; z: number; nx: number; nz: number;
  blue: boolean; text: string;
}

export const PLATE_RANGE = 35;
export const plateSize = (blue: boolean): [number, number] => blue ? [0.25, 0.20] : [0.32, 0.25];
export const glyphs = '0123456789abcdefghijklmnopqrstuvwxyz';

export function layoutDigits(text: string, width: number, height: number) {
  const count = text.length;
  if (!count || count > 5 || [...text].some(c => !glyphs.includes(c))) return [];
  const w = Math.min(height * 0.38, width * 0.78 / (count + (count - 1) * 0.13));
  const step = w * 1.13;
  return [...text].map((c, i) => ({ glyph: glyphs.indexOf(c), x: (i - (count - 1) / 2) * step, w, h: w * 1.52 }));
}

const CLEARANCE = 0.02, BLUE_DROP = 0.27;
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

interface PlateSpace {
  width: number; below: number; above: number;
}

/** Rozhraní pro uliční tabule: obálka na hraně v metrech od prvního vrcholu, y ve světových souřadnicích. */
export interface HouseNumberObstacles {
  signs?: readonly ShopSign[];
  reserved?: (building: number, edge: number) => readonly WallRect[];
  occupied?: (x: number, z: number, building: number) => boolean;
}

/** Odečte zakázané intervaly pro střed celé sestavy a vrátí nejbližší bod ke kotvě. */
function freePosition(lo: number, hi: number, anchor: number, forbidden: readonly [number, number][]): number | undefined {
  if (lo > hi) return;
  let best: number | undefined;
  const consider = (a: number, b: number) => {
    if (a > b) return;
    const u = clamp(anchor, a, b);
    if (best === undefined || Math.abs(u - anchor) < Math.abs(best - anchor)) best = u;
  };
  for (const [a, b] of forbidden) {
    if (b <= lo) continue;
    if (a >= hi) break;
    consider(lo, a);
    lo = Math.max(lo, b);
  }
  consider(lo, hi);
  return best;
}

/** Napojení na stejný obrys, osy parteru a výšku chodníku, z nichž worker staví fasádu. */
export function placeHouseNumbers(records: HouseNumberRec[], buildings: PlacedBuilding[], obstacles: HouseNumberObstacles = {}): HouseNumberPlate[] {
  const plates: HouseNumberPlate[] = [];
  const isSplit = (b?: PlacedBuilding) => !!b?.rec.whole && hasSplitWings(b.rec.id);
  if (buildings.some(isSplit)) {
    records = records.filter(a => !isSplit(buildings[a.building]));
    buildings.forEach(({ rec }, i) => {
      const plate = roofWingHouseNumber(rec, i);
      if (plate) records.push(plate);
    });
  }
  for (const a of records) {
    const b = buildings[a.building];
    if (!b || a.edge < 0 || a.edge * 2 >= b.rec.p.length || b.rec.minH || b.wall || isOpenCanopy(b.rec) || isHiddenBuilding(b.rec) || !(a.red || a.blue)) continue;
    const { rec, base, shopEdges } = b, p = rec.p, n = p.length / 2;
    const church = isChurchBuilding(rec), style = buildingStyle(rec);
    const eave = b.top - facadeRoofHeight(rec, style), side = ringArea(p) > 0 ? 1 : -1;
    const runs = wallRuns(p), arc = b.arcades?.length && !church ? arcadeOpenings(p, b.arcades) : null;
    const fronts = (roofWingFronts(rec, runs) ?? (!church && b.shopPoints
      ? shopFrontsForRing(p, runs, b.shopPoints, arc ? b.arcades! : [], b.coveredPassages ?? [], b.shopFullRuns, b.passage?.opens[0]) : undefined))?.walls;
    const profile = fronts && modernFacadeProfile(rec.id);
    const street = (x: number, z: number) => b.streetHeight?.(x, z) ?? base;
    const space: PlateSpace = {
      width: plateSize(!a.red)[0] * 0.5 + CLEARANCE,
      above: plateSize(!a.red)[1] * 0.5 + CLEARANCE,
      below: (a.blue ? plateSize(true)[1] * 0.5 + (a.red ? BLUE_DROP : 0) : plateSize(false)[1] * 0.5) + CLEARANCE,
    };
    const source = a.edge * 2, next = (source + 2) % p.length;
    const target = runs.start[a.edge] + a.u * Math.hypot(p[next] - p[source], p[next + 1] - p[source + 1]);
    const hall = cladStyle(rec, style.kind, style.roofShape, style.area) === HALL_STYLE;

    function onEdge(edge: number) {
      const i = edge * 2, j = (i + 2) % p.length, ax = p[i], az = p[i + 1], bx = p[j], bz = p[j + 1];
      const len = Math.hypot(bx - ax, bz - az), { width, below, above } = space;
      if (len < 2 * width) return;
      const ex = (bx - ax) / len, ez = (bz - az) / len, nx = side * ez, nz = -side * ex;
      const start = runs.start[edge], runLen = runs.len[edge];
      const historical = surveyedFacade(rec.id, ax, az, bx, bz);
      // Dvojice 67/8 patří vpravo od ostění. Zadní průčelí 67/2 zůstává na původním líci.
      const martinicky = rec.id === MARTINICKY && edge === 1;
      const anchor = historical?.plate !== undefined ? len * surveyedAxis(historical, historical.plate, ax, az)
        : martinicky ? len/2 - (MARTINICKY_GATE + 2.32) : target - start;
      const shop = shopEdges?.has(edge) ?? false;
      const hasParter = !church && !lowFacadeShell(rec) && runLen >= MIN_PORTAL_WALL;
      const rise0 = hasParter && !arc ? streetRise(street(ax, az) - base) : 0;
      const rise1 = hasParter && !arc ? streetRise(street(bx, bz) - base) : 0;
      const grade = (rise1 - rise0) / len, rise = (u: number) => rise0 + grade * u;
      // Tabulka zůstává vodorovná i ve svahu; kontrolujeme oba její kraje vůči šikmým otvorům.
      const slopePad = Math.abs(grade) * width, down = below + slopePad, up = above + slopePad;
      // Na zaměřených průčelích má kód profilu přednost stejně jako v buildingGeometry.
      const profiled = profile && (isCornerProfile(profile.code)
        ? surveyedCornerCode(profile.code, true, ax, az, bx, bz) : !(shop && districtBandProfile(rec.id)));
      const packed = profiled ? undefined : fronts?.get(edge);
      const wiehlOpenings = rec.id === WIEHL && (edge === 0 || edge === 2 || edge === 3)
        ? wiehlGroundOpenings(len, edge, b.passage?.opens[0][edge]) : undefined;
      const openings = wiehlOpenings ? wiehlOpenings : !hasParter ? [] : packed !== undefined && packed >= SHOP_PACK_MIN
        ? shopFrontOpenings(packed) : parterOpenings(runLen, shop && !b.shopPoints, hall && runLen >= MIN_STUCCO_WALL);
      const rects = martinicky ? [[MARTINICKY_GATE,1.79],[-7.3,.7],[3.18,.7],[6.19,.7]].map(([x,w]) => ({
        u0: len/2-x-w, u1: len/2-x+w, y0: 0, y1: 4.04,
      })) : historical ? historical.rows.flatMap(({ openings }, row) => openings.filter(o => row === 0 || o.kind !== 'window')).map(o => {
        const u = len * surveyedAxis(historical, o.axis, ax, az), half = len * o.width / 2 + 0.18;
        return { u0: u - half, u1: u + half, y0: -Infinity, y1: Infinity };
      }) : wiehlOpenings ? wiehlOpenings.map(r => ({ ...r })) : openings.map(r => ({ ...r, u0: r.u0 - start, u1: r.u1 - start }));
      for (const [u0, u1] of arc?.spans.get(edge) ?? []) rects.push({ u0, u1, y0: -Infinity, y1: Infinity });
      for (const [u0, u1] of b.passage?.opens[0][edge] ?? []) rects.push({ u0, u1, y0: -Infinity, y1: Infinity });

      const reserve = ({ u0, u1, y0, y1 }: WallRect) => {
        if (u0 >= len || u1 <= 0) return;
        // Převod absolutní výšky na souřadnice parteru (konzervativní obálka i ve svahu).
        const r0 = rise(clamp(u0, 0, len)), r1 = rise(clamp(u1, 0, len));
        rects.push({ u0, u1, y0: y0 - base - Math.max(r0, r1), y1: y1 - base - Math.min(r0, r1) });
      };
      for (const r of obstacles.reserved?.(a.building, edge) ?? []) reserve(r);
      for (const s of obstacles.signs ?? []) {
        const dx = s.x - ax, dz = s.z - az;
        if (s.nx * nx + s.nz * nz < 0.7 || Math.abs(dx * nx + dz * nz) > 1.5) continue;
        const u = dx * ex + dz * ez, w = Math.abs(s.nz * ex - s.nx * ez) * s.width * 0.5;
        const depth = s.nx * ex + s.nz * ez;
        for (const [lo, d0, hi, d1] of s.awning ? [SIGN_FACE, AWNING_TOP, AWNING_VALANCE] : [SIGN_FACE]) {
          reserve({ u0: u - w + Math.min(depth * d0, depth * d1), u1: u + w + Math.max(depth * d0, depth * d1),
            y0: s.y + lo, y1: s.y + hi });
        }
      }

      const at = clamp(anchor, width, len - width);
      const preferred = street(ax + ex * at, az + ez * at) - base - rise(at) + (historical?.plateHeight ?? a.y);
      // Nejprve instalační výška vedle portálu. Pokud se nevejde, zkus nejnižší plné místo nad nadpražím.
      const levels = [preferred];
      if (hasParter) for (const r of rects) {
        const y = r.y1 + down + 1e-5;
        if (y > preferred && r.u0 < len && r.u1 > 0) levels.push(y);
      }
      levels.sort((a, b) => a - b);
      for (const y of levels) {
        if (hasParter && y + up > PARTER_H) break;
        let lo = width, hi = len - width;
        const maxRise = eave - base - y - above;
        if (grade > 0) hi = Math.min(hi, (maxRise - rise0) / grade);
        else if (grade < 0) lo = Math.max(lo, (maxRise - rise0) / grade);
        else if (rise0 > maxRise) continue;
        const forbidden: [number, number][] = rects
          .filter(r => y + up > r.y0 && y - down < r.y1)
          .map(r => [r.u0 - width, r.u1 + width]);
        forbidden.sort((a, b) => a[0] - b[0]);
        const u = freePosition(lo, hi, anchor, forbidden);
        if (u === undefined) continue;
        const x = ax + u * ex, z = az + u * ez, worldY = base + rise(u) + y;
        if (worldY - below <= street(x, z) || obstacles.occupied?.(x + nx * 0.6, z + nz * 0.6, a.building)) continue;
        const depth = martinicky ? .28 : 0;
        return { x: x + nx*depth, y: worldY, z: z + nz*depth, nx, nz, distance: Math.abs(u - anchor) };
      }
    }

    let pos = onEdge(a.edge);
    if (!pos && !church) {
      // Pouze souvislé wallRun, ne stejně dlouhá protější fasáda ani další ulice za rohem.
      let first = a.edge;
      for (let k = 1; k < n && runs.start[first] > 0; k++) first = (first + n - 1) % n;
      for (let i = (first + 1) % n; i !== first && runs.start[i] > 0; i = (i + 1) % n) {
        if (i === a.edge) continue;
        const candidate = onEdge(i);
        if (candidate && (!pos || candidate.distance < pos.distance)) pos = candidate;
      }
      if (first !== a.edge) {
        const candidate = onEdge(first);
        if (candidate && (!pos || candidate.distance < pos.distance)) pos = candidate;
      }
    }
    if (!pos) continue;
    const { x, y, z, nx, nz } = pos;
    if (a.red) plates.push({ x, y, z, nx, nz, blue: false, text: a.red });
    if (a.blue) plates.push({ x, y: y - (a.red ? BLUE_DROP : 0), z, nx, nz, blue: true, text: a.blue });
  }
  return plates;
}
