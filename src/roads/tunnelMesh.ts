import { letnaGuard } from './letnaGuard';
import * as THREE from 'three';
import { RING_PORTALS, RING_RAMP_CUTS } from './ringPortals';
import { flareWidth, LETNA_COVER, type Bore, type BorePoint } from './tunnels';
import { applyLampLight } from '../world/lampLight';
import { withNightVariant } from '../world/nightVariant';
import { patchGround } from '../world/ultra/groundPatch';
import { carriageLift } from './surfaceLevels';
import { applySnow } from '../world/surfaceWeather';
import { WET_SURFACE_FACTOR } from '../city/surfaceWater';

const ROOF_HEIGHT = 5;
const COVER_MARGIN = 0.35;
const OPEN_APPROACH_MAX = 48;

/** Smooth bends without changing portal coordinates or the interpolated road grade. */
export function smoothTunnelAxis(axis: readonly BorePoint[]): BorePoint[] {
  const points = axis.filter((point, index) => !index || Math.hypot(point.x - axis[index - 1].x, point.z - axis[index - 1].z) > 0.02);
  if (points.length < 3) return points.map((point) => ({ ...point }));
  const curve = new THREE.CatmullRomCurve3(points.map((point) => new THREE.Vector3(point.x, 0, point.z)), false, 'centripetal');
  const subdivisions = (points.length - 1) * 4;
  const result: BorePoint[] = [];
  for (let index = 0; index <= subdivisions; index++) {
    const t = index / subdivisions;
    const segment = Math.min(points.length - 2, Math.floor(t * (points.length - 1)));
    const local = Math.min(1, t * (points.length - 1) - segment);
    const a = points[segment], b = points[segment + 1], p = curve.getPoint(t);
    result.push({ x: p.x, z: p.z, y: a.y + (b.y - a.y) * local });
  }
  result[0] = { ...points[0] };
  result[result.length - 1] = { ...points.at(-1)! };
  return result;
}

function roofClearance(point: { x: number; z: number; y: number }, dx: number, dz: number, halfWidth: number,
  height: (x: number, z: number) => number): number {
  const length = Math.hypot(dx, dz) || 1, nx = dz / length, nz = -dx / length;
  let lowest = Infinity;
  for (const fraction of [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1]) {
    const offset = halfWidth * fraction;
    lowest = Math.min(lowest, height(point.x + nx * offset, point.z + nz * offset) - point.y - ROOF_HEIGHT);
  }
  return lowest;
}

function axisWithStations(axis: readonly BorePoint[], requested: readonly number[]): BorePoint[] {
  const targets = [...new Set(requested.filter((station) => station > 0.02))].sort((a, b) => a - b);
  const result = [{ ...axis[0] }];
  let station = 0, target = 0;
  for (let index = 1; index < axis.length; index++) {
    const a = axis[index - 1], b = axis[index], length = Math.hypot(b.x - a.x, b.z - a.z);
    while (target < targets.length && targets[target] < station + length - 0.02) {
      const offset = targets[target] - station;
      const t = offset / length;
      if (offset > 0.02) result.push({
        x: a.x + (b.x - a.x) * t,
        z: a.z + (b.z - a.z) * t,
        y: a.y + (b.y - a.y) * t,
      });
      target++;
    }
    result.push({ ...b });
    station += length;
  }
  return result;
}

// Souřadnice profilu: podlaha, nouzová římsa, stěna a podklenutý strop.
// Jeden index i materiál; barvy určují dlaždice, vodicí pruh a svítidla bez PointLight.
export interface TunnelMeshBore extends Pick<Bore, 'id' | 'halfWidth' | 'axis'> {
  portalInsets?: readonly [number, number];
  /** délka zářezu před ústím, o kterou je osa na každém konci delší */
  leads?: readonly [number, number];
  trims?: readonly [number, number];
  flares?: Bore['flares'];
  /** příčný sklon podlahy na začátku zářezu, viz `Bore.lift` */
  lift?: (along: number, side: number) => number;
}

/** Kolik metrů trouby je mezi kamerou a ústím, na které hledí (`Bore.ahead`); nastavuje Game, venku 0. */
export const tunnelAhead: THREE.IUniform<number> = { value: 0 };

/** barva vozovky, stejná jako na mostech a hlavních silnicích */
const ROAD = '#48484a';
/**
 * Strany nájezdu bez opěrné zdi: vedle leží souběžný pás nebo se tam připojuje rampa. Zeď začne až `after` metrů za
 * ústím (záporné = před ním). Strana 1 je vlevo od osy ve směru X, tedy (dz, −dx) ke směru dovnitř.
 */
const OPEN_SIDES: readonly { tube: number; end: 0 | 1; side: 1 | -1; after: number }[] = [
  // Na Malovance se vnitřní křídla potkávají mezi těsně souběžnými pásy.
  { tube: 4700781, end: 0, side: 1, after: 3 }, { tube: 8111350, end: 1, side: -1, after: 3 },
  // sjezd vedle severního ústí Mrázovky
  { tube: 792303863, end: 0, side: -1, after: -1 },
];

export interface TunnelMeshOptions {
  onGuards?: (guards: ReturnType<typeof letnaGuard>) => void;
  /** Omit road-style portal walls when the mesh is used as an interior tunnel shell. */
  openEnds?: boolean;
  /** A restrained panel grid for a segment-lined metro tube; `road` remains the default. */
  appearance?: 'road' | 'metro';
  /** mokro venku (`applyGroundWeather`): zářez pod širým nebem moká jako silnice, uvnitř vozovka na prvních metrech osychá */
  wet?: (m: THREE.MeshStandardMaterial) => void;
}
/** Ulice se kreslí o tenhle zdvih nad terénem. Podlaha zářezu na ni proto naváže výš a klesne až za spojem. */
const JOINT_LIFT = carriageLift('trunk'), JOINT_LENGTH = 8;
/** kam až (m za ústím) auta a vítr zanesou vodu */
const WET_REACH = 14;

export function tunnelMesh(
  bores: TunnelMeshBore | readonly TunnelMeshBore[],
  terrainHeight?: (x: number, z: number) => number,
  daylight: THREE.IUniform<number> = { value: 1 },
  options: TunnelMeshOptions = {}
): THREE.Mesh {
  const metroLining = options.appearance === 'metro', wet = metroLining ? undefined : options.wet;
  const pos: number[] = [],
    col: number[] = [],
    idx: number[] = [],
    surface: number[] = [];
  const boreList: readonly TunnelMeshBore[] = Array.isArray(bores) ? bores : [bores as TunnelMeshBore];
  for (const bore of boreList) {
    const h = bore.halfWidth,
      totalLength = bore.axis.slice(1).reduce((sum, point, index) =>
        sum + Math.hypot(point.x - bore.axis[index].x, point.z - bore.axis[index].z), 0),
      faceStartStation = Math.min(bore.portalInsets?.[0] ?? 0, totalLength / 2),
      faceEndStation = Math.max(faceStartStation, totalLength - (bore.portalInsets?.[1] ?? 0)),
      // příčně sklopená podlaha zářezu potřebuje jemnější dělení
      leads = bore.leads ?? [0, 0],
      twist = [0, 1].flatMap((end) => Array.from({ length: Math.floor(leads[end] / 4) }, (_, i) => end ? totalLength - 4 * i - 4 : 4 * i + 4)),
      flared = [0, 1].flatMap((end) => {
        const f = bore.flares?.[end];
        return f ? [-1, 0, f.length].map((s) => end ? totalLength - leads[1] - s : leads[0] + s) : [];
      }),
      a = axisWithStations(bore.axis, [faceStartStation, faceEndStation, ...twist, ...flared]);
    // o kolik se v rozšíření posune bod řezu ve staničení `along`, `w` metrů od osy (jen stěna, římsa a ramena klenby)
    const widen = (along: number, w: number) => Math.abs(w) < h - 1.7 ? 0 : Math.sign(w) * (
      flareWidth(bore.flares?.[0], along - leads[0], w) + flareWidth(bore.flares?.[1], totalLength - along - leads[1], -w));
    const jointAt = (along: number) => metroLining || !terrainHeight ? 0 : JOINT_LIFT * [along, totalLength - along]
      .reduce((most, d, end) => leads[end] ? Math.max(most, 1 - d / Math.min(JOINT_LENGTH, leads[end])) : most, 0);
    const lift = (along: number, side: number) => (bore.lift?.(along, side) ?? 0) + jointAt(along);
    const station = [0];
    for (let i = 1; i < a.length; i++)
      station.push(station[i - 1] + Math.hypot(a[i].x - a[i - 1].x, a[i].z - a[i - 1].z));
    const faceStart = Math.max(0, station.findIndex((s) => s >= faceStartStation - 0.02));
    const faceEnd = Math.max(faceStart, station.findIndex((s) => s >= faceEndStation - 0.02));
    const strip = (
      l: number,
      y: number,
      r: number,
      v: number,
      color: string,
      kind = 0,
      start = 0,
      end = a.length - 1,
      axis: readonly BorePoint[] = a,
      pathStation: number[] = station
    ) => {
      const base = pos.length / 3,
        c = new THREE.Color(color);
      for (let i = start; i <= end; i++) {
        const p = axis[i],
          left = axis[Math.max(0, i - 1)],
          right = axis[Math.min(axis.length - 1, i + 1)];
        const dx = right.x - left.x,
          dz = right.z - left.z,
          len = Math.hypot(dx, dz);
        for (const [base, dy] of [
          [l, y],
          [r, v],
        ]) {
          const w = base + widen(pathStation[i], base);
          pos.push(p.x + (w * dz) / len, p.y + dy + lift(pathStation[i], w), p.z - (w * dx) / len);
          col.push(c.r, c.g, c.b);
          // čtvrtá složka: hloubka za čelem portálu, řídí denní světlo u ústí a mlhu
          surface.push(pathStation[i], dy, kind, Math.max(0, Math.min(pathStation[i] - faceStartStation, faceEndStation - pathStation[i])));
        }
        if (i !== start) {
          const k = base + 2 * (i - start);
          idx.push(k - 2, k - 1, k, k, k - 1, k + 1);
        }
      }
    };
    const inner = [0, 1].map((end) => leads[end] ? Math.max(0, station.findIndex((s) => s >= (end ? totalLength - leads[1] : leads[0]) - 0.02)) : end ? a.length - 1 : 0);
    // Před ústím (zářez pod širým nebem) svítí na vozovku i obrubu Slunce jako na silnici, uvnitř jen svítidla.
    const outdoor = !metroLining && terrainHeight ? 5 : 0;
    const road = (l: number, y: number, r: number, v: number, color: string, from: number, to: number) => {
      for (const [k, i, j] of [[outdoor, from, Math.min(to, faceStart)], [0, Math.max(from, faceStart), Math.min(to, faceEnd)], [outdoor, Math.max(from, faceEnd), to]])
        if (j > i) strip(l, y, r, v, color, k, i, j);
    };
    road(-h, 0, h, 0, ROAD, inner[0], inner[1]);
    for (const [from, to] of [[0, inner[0]], [inner[1], a.length - 1]]) if (to > from)
      for (let i = 0, n = Math.round(2 * h); i < n; i++) road(-h + 2 * h * i / n, 0, -h + 2 * h * (i + 1) / n, 0, ROAD, from, to);
    // Pruh pod okrajem ulice: spoj dvou sítí by jinak v dešti a v noci prosvítal jako tmavá čára.
    if (terrainHeight && !metroLining) for (const end of [0, 1]) if (leads[end]) {
      const p = a[end ? a.length - 1 : 0], q = a[end ? a.length - 2 : 1], len = Math.hypot(p.x - q.x, p.z - q.z), ux = (p.x - q.x) / len, uz = (p.z - q.z) / len;
      const c = new THREE.Color(ROAD), base = pos.length / 3, n = Math.round(2 * h), side = end ? 1 : -1;
      for (let i = 0; i <= n; i++) {
        const w = -h + 2 * h * i / n, y = p.y + lift(end ? totalLength : 0, w);
        for (const [out, down] of [[0, 0], [0.4, 0.03]]) {
          pos.push(p.x + ux * out + w * uz * side, y - down, p.z + uz * out - w * ux * side);
          col.push(c.r, c.g, c.b); surface.push(end ? totalLength : 0, 0, outdoor, 0);
        }
        if (i) { const k = base + 2 * i; idx.push(k - 2, k - 1, k, k, k - 1, k + 1); }
      }
    }
    if (metroLining) {
      strip(-0.09, 0.018, 0.09, 0.018, '#cdc7ab');
    } else {
      // Čára 3 m s mezerou 6 m jako na ulici (`paintDash` v RoadMeshes.ts). Konce čárek jsou vlastní body osy.
      const smooth = smoothTunnelAxis(bore.axis);
      const length = smooth.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - smooth[i].x, p.z - smooth[i].z), 0);
      const dashes = Array.from({ length: Math.ceil(length / 9) }, (_, i) => [i * 9, Math.min(length, i * 9 + 3)] as const);
      const markingAxis = axisWithStations(smooth, dashes.flat()), markingStation = [0];
      for (let i = 1; i < markingAxis.length; i++)
        markingStation.push(markingStation[i - 1] + Math.hypot(markingAxis[i].x - markingAxis[i - 1].x, markingAxis[i].z - markingAxis[i - 1].z));
      let start = 0;
      for (const [from, to] of dashes) {
        while (start < markingStation.length - 1 && markingStation[start] < from - 0.03) start++;
        let end = start;
        while (end < markingStation.length - 1 && markingStation[end] < to - 0.03) end++;
        const middle = (from + to) / 2;
        if (end > start) strip(-0.09, 0.018, 0.09, 0.018, '#cdc7ab', middle < faceStartStation || middle > faceEndStation ? outdoor : 0, start, end, markingAxis, markingStation);
      }
    }
    for (const s of [-1, 1]) {
      road(s * (h - 0.55), 0, s * (h - 0.55), 0.18, '#8e8882', 0, a.length - 1);
      road(s * (h - 0.55), 0.18, s * h, 0.18, '#99918a', 0, a.length - 1);
      strip(s * h, 0, s * h, 1.1, '#787269', 0, faceStart, faceEnd);
      strip(s * h, 1.1, s * h, 3.3, '#ada799', 1, faceStart, faceEnd);
      strip(s * h, 3.3, s * (h - 0.55), 4.05, '#989184', 0, faceStart, faceEnd);
      strip(s * (h - 0.55), 4.05, s * (h - 0.69), 4.12, '#fff2b0', 2, faceStart, faceEnd);
      strip(s * (h - 0.69), 4.12, s * (h - 1.6), 4.7, '#78736e', 0, faceStart, faceEnd);
      strip(s * (h - 1.6), 4.7, 0, 5, '#615f5d', 0, faceStart, faceEnd);
    }
    // The DMR cut before a buried face is an open, retaining-walled approach.
    if (terrainHeight) for (const end of [0, 1]) {
      const boundary = end ? faceEnd : faceStart;
      if ((!end && boundary < 2) || (end && boundary > a.length - 3)) continue;
      const approach = end ? [...a.slice(boundary)].reverse() : a.slice(0, boundary + 1);
      const dense: BorePoint[] = [approach[0]];
      for (let i = 1; i < approach.length; i++) {
        const p = approach[i - 1], q = approach[i];
        const length = Math.hypot(q.x - p.x, q.z - p.z), steps = Math.max(1, Math.ceil(length / 2));
        for (let j = 1; j <= steps; j++) {
          const t = j / steps;
          dense.push({ x: p.x + (q.x - p.x) * t, z: p.z + (q.z - p.z) * t, y: p.y + (q.y - p.y) * t });
        }
      }
      const guards: BorePoint[][] = [];
      const letna = bore.id === LETNA_COVER.id && !end && leads[0] > 0;
      for (const side of [-1, 1]) {
        const rail: BorePoint[] = [];
        const base = pos.length / 3;
        // Korunu u volného konce stáhneme k vozovce, aby nevystupovala jejím spojem.
        const open = OPEN_SIDES.find((o) => o.tube === bore.id && o.end === end && o.side === side);
        const trim = bore.trims?.[end] ?? 0, base0 = h - 0.25 - (trim * side > 0 ? Math.abs(trim) : 0);
        // před uzlem drží zeď plné rozšíření, jinak by stála přes sjezd
        const flare = bore.flares?.[end], inner = end ? -side : side;
        const wallAt = (distance: number) => base0 + flareWidth(flare, Math.max(0, distance - (bore.leads?.[end] ?? 0)), inner);
        const wallFrom = open ? (bore.leads?.[end] ?? 0) + open.after : 0;
        let distance = 0, previousTaper = 0;
        for (let i = 0; i < dense.length; i++) {
          const p = dense[i], prev = dense[Math.max(0, i - 1)], next = dense[Math.min(dense.length - 1, i + 1)];
          if (i) distance += Math.hypot(p.x - prev.x, p.z - prev.z);
          const taper = open ? Math.max(0, Math.min(1, (distance - wallFrom) / 4)) : 1;
          const dx = next.x - prev.x, dz = next.z - prev.z, len = Math.hypot(dx, dz) || 1;
          const nx = dz * side / len, nz = -dx * side / len;
          const wall = wallAt(distance), x = p.x + nx * wall, z = p.z + nz * wall;
          const bottom = p.y + lift(end ? totalLength - distance : distance, (end ? -side : side) * wall) + 0.025, minTop = bottom + 0.15 * taper;
          const top = minTop + Math.max(0, terrainHeight(x, z) - 0.035 - minTop) * taper;
          // Překryj styk opěrné zdi s DMR i na vnější hraně zlomu výřezu.
          // Kde je zem pod vozovkou (most před ústím), klesne zeď svisle až do země jako opěra a má jen úzkou korunu.
          const drop = Math.max(0, Math.min(1, (top - terrainHeight(x + nx * 1.15 * taper, z + nz * 1.15 * taper) - 0.5) * 2));
          const rim = (1.15 - 0.85 * drop) * taper, rimX = x + nx * rim, rimZ = z + nz * rim;
          if (letna) {
            // Nadpraží leží na nevyříznuté straně čela, i po zaokrouhlení souřadnic.
            const back = i === dense.length - 1 ? 0.3 : 0;
            const gx = x + nx * 0.48 + dx * back / len, gz = z + nz * 0.48 + dz * back / len;
            rail.push({ x: gx, z: gz, y: terrainHeight(gx, gz) });
          }
          const rimY = top + (terrainHeight(rimX, rimZ) - 0.035 - top) * taper * (1 - drop);
          const foot = taper < 1 ? bottom : Math.min(bottom, terrainHeight(x, z) - 0.4);
          for (const [px, y, pz] of [[x, foot, z], [x, top, z], [rimX, rimY, rimZ]]) {
            pos.push(px, y, pz);
            if (letna) {
              // Pás zdiva sleduje spád vozovky. Bez staničení by se každá
              // druhá řada vykreslila jako jediná dlouhá svislá spára.
              col.push(0.42, 0.42, 0.405);
              surface.push(distance, y - bottom, 3.75, 0);
            } else {
              col.push(0.44, 0.41, 0.37);
              surface.push(0, y - p.y, 3, 0);
            }
          }
          if (i && (taper || previousTaper)) {
            const k = base + 3 * i;
            idx.push(k - 3, k, k - 2, k, k + 1, k - 2);
            idx.push(k - 2, k + 1, k - 1, k + 1, k + 2, k - 1);
          }
          previousTaper = taper;
        }
        if (rail.length) guards.push(rail);
      }
      if (guards.length === 2) {
        const segments = letnaGuard(guards, pos, col, idx, surface);
        options.onGuards?.(segments);
      }
    }
    // Mosty před ústím končí na opěře: příčná zeď mezi oběma bočními od mostovky až do země, u rampy až k její vnější zdi.
    if (terrainHeight) for (const portal of RING_PORTALS) {
      if (portal.tube !== bore.id || portal.cover === undefined) continue;
      const p = bore.axis.at(portal.end ? -1 : 0)!, q = bore.axis.at(portal.end ? -2 : 1)!, w = h - 0.25;
      // stejná tečna osy jako u bočních zdí, jinak by v rohu zůstala štěrbina
      const l = Math.hypot(p.x - q.x, p.z - q.z) * Math.sign((p.x - q.x) * portal.dx + (p.z - q.z) * portal.dz), dx = (p.x - q.x) / l, dz = (p.z - q.z) / l;
      const line = Array.from({ length: 9 }, (_, i) => [p.x + dz * w * (1 - i / 4), p.z - dx * w * (1 - i / 4), p.y]);
      for (const [ax, az, , , r, , , ya] of RING_RAMP_CUTS) if (Math.hypot(ax - p.x, az - p.z) < 15)
        for (const s of [0, -r]) line.push([ax + s, az, ya]);
      const base = pos.length / 3;
      let along = 0;
      line.forEach(([x, z, y], i) => {
        if (i) along += Math.hypot(x - line[i - 1][0], z - line[i - 1][1]);
        // horní hrana je schovaná v desce mostu
        const top = y - 0.12, foot = Math.min(top, terrainHeight(x, z) - 0.4);
        for (const v of [foot, top]) { pos.push(x, v, z); col.push(0.44, 0.41, 0.37); surface.push(along, v - y, 3, 0); }
        if (i) idx.push(base + 2 * i - 2, base + 2 * i, base + 2 * i - 1, base + 2 * i, base + 2 * i + 1, base + 2 * i - 1);
      });
    }
    // Zářez rampy vedle ústí: zeď na konci a po vnější straně, jinak by pod okrajem terénu bylo vidět skrz.
    const mouth = bore.axis[0];
    if (terrainHeight && bore.leads?.[0]) for (const [ax, az, bx, bz, r, , , ya, yb] of RING_RAMP_CUTS) {
      if (Math.hypot(bx - mouth.x, bz - mouth.z) > 20) continue;
      const len = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / len, uz = (bz - az) / len;
      const out = (mouth.x - ax) * uz - (mouth.z - az) * ux > 0 ? -1 : 1;
      const corner = (s: number, w: number): [number, number, number] => [ax + ux * s + uz * w, az + uz * s - ux * w, ya + (yb - ya) * s / len];
      // Koncová zeď sahá jen k boku trouby, dál by stála v jejím krajním pruhu.
      const toAxis = (x: number, z: number) => Math.min(...bore.axis.slice(1).map((q, i) => {
        const o = bore.axis[i], dx = q.x - o.x, dz = q.z - o.z;
        const t = Math.max(0, Math.min(1, ((x - o.x) * dx + (z - o.z) * dz) / (dx * dx + dz * dz || 1)));
        return Math.hypot(x - o.x - dx * t, z - o.z - dz * t);
      }));
      let inner = r;
      while (inner > -r) { const [x, z] = corner(len, out * (inner - 0.05)); if (toAxis(x, z) < h - 0.25 + (bore.flares?.[0]?.width ?? 0)) break; inner -= 0.05; }
      const line = [...Array.from({ length: 7 }, (_, i) => corner(len * i / 6, out * r)), ...Array.from({ length: 6 }, (_, i) => corner(len, out * (r - (r - inner) * (i + 1) / 6)))];
      const base = pos.length / 3;
      line.forEach(([x, z, y], i) => {
        const top = Math.max(y, terrainHeight(x, z) + 0.05);
        for (const v of [Math.min(y - 0.5, terrainHeight(x, z) - 0.4), top]) { pos.push(x, v, z); col.push(0.44, 0.41, 0.37); surface.push(i * 1.8, v - y, 3, 0); }
        if (i) idx.push(base + 2 * i - 2, base + 2 * i, base + 2 * i - 1, base + 2 * i, base + 2 * i + 1, base + 2 * i - 1);
      });
    }
    // Čelo: obezdívka kolem otvoru (ne deska přes vozovku).
    if (!options.openEnds) for (const end of [0, 1]) {
      const i = end ? faceEnd : faceStart, p = a[i];
      const previous = a[Math.max(0, i - 1)], next = a[Math.min(a.length - 1, i + 1)];
      // Vnitřní obklad používá stejnou sečnu osy v posledním řezu.
      const inward = end ? -1 : 1;
      const dx = inward * (next.x - previous.x), dz = inward * (next.z - previous.z);
      const len = Math.hypot(dx, dz);
      const face = (w: number, y: number, r: number, v: number, yRight = y, offset = 0, tone = 0.57) => {
        const k = pos.length / 3;
        for (const [u, t] of [
          [w, y],
          [r, yRight],
          [r, v],
          [w, v],
        ]) {
          pos.push(p.x + (u * dz - offset * dx) / len, p.y + t, p.z - (u * dx + offset * dz) / len);
          col.push(tone, tone * 0.94, tone * 0.87);
          surface.push(u, t, 3, 0);
        }
        idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
      };
      const front = end && bore.id === 28273612 ? 2 * h : h + 0.65;
      // rozšíření v rovině čela, vlevo (záporné u) a vpravo
      const station0 = end ? totalLength - faceEndStation : faceStartStation;
      const wide = [-1, 1].map((u) => flareWidth(bore.flares?.[end], station0 - leads[end], u));
      const cover = terrainHeight ? roofClearance(p, dx, dz, h, terrainHeight) : Infinity;
      const buriedFace = terrainHeight && (bore.portalInsets?.[end] ?? 0) > 0;
      const full = end ? 6.5 : 5.8;
      const crown = buriedFace && Number.isFinite(cover) ? Math.min(full, Math.max(5.12, 5 + cover - 0.15)) : full;
      // Úzká vystouplá koruna: vodorovná plocha s normálou nahoru pro sněhovou pokrývku.
      const cap = pos.length / 3;
      for (const [u, out] of [[-front - wide[0], 0], [front + wide[1], 0], [front + wide[1], 0.23], [-front - wide[0], 0.23]]) {
        pos.push(p.x + (u * dz - out * dx) / len, p.y + crown, p.z - (u * dx + out * dz) / len);
        col.push(0.47, 0.44, 0.40);
        surface.push(u, crown + out, 3, 0);
      }
      idx.push(cap, cap + 1, cap + 2, cap, cap + 2, cap + 3);
      // užší zářez končí u širšího otvoru trouby
      const trim = bore.trims?.[end] ?? 0;
      if (trim) face(trim > 0 ? h - 0.25 - trim : -h, -0.5, trim > 0 ? h : 0.25 - h - trim, 5);
      face(-front - wide[0], -0.5, -h - wide[0], crown);
      face(h + wide[1], -0.5, front + wide[1], crown);
      // Nad římsou uzavři řez až k DMR v rovině čela. Výška nadloží
      // se může mezi levou a pravou stranou výrazně lišit.
      if (buriedFace) {
        const span = 2 * front + wide[0] + wide[1], panels = Math.ceil(span / 2);
        const base = pos.length / 3;
        for (let j = 0; j <= panels; j++) {
          const u = -front - wide[0] + span * j / panels;
          const x = p.x + u * dz / len, z = p.z - u * dx / len;
          const top = Math.max(p.y + crown, terrainHeight(x, z) + 0.05);
          for (const y of [p.y + crown, top]) {
            pos.push(x, y, z);
            col.push(0.52, 0.49, 0.45);
            surface.push(u, y - p.y, 3, 0);
          }
          if (j > 0) {
            const k = base + 2 * j;
            idx.push(k - 2, k, k - 1, k, k + 1, k - 1);
          }
        }
      }
      // Vystouplá římsa zůstane jen tam, kde ji DMR dovolí zahloubit.
      if (end && crown >= 6.35) {
        face(-front, 6.18, front, 6.35, 6.18, 0.07, 0.23);
        face(-front - 0.16, 6.35, front + 0.16, 6.58, 6.35, 0.13, 0.68);
      }
      for (const side of [-1, 1]) {
        // U zahloubeného čela tvoří křídla podélné zdi nájezdu. Rozevřené
        // křídlo by u sousedních tubusů mohlo zasahovat do druhého pruhu.
        if (!buriedFace) {
          const k = pos.length / 3, w = side * (front - 0.1);
          for (const [u, out, high] of [[w, 0, 0], [w + side * 2, 5, 0], [w + side * 2, 5, 1], [w, 0, 1]]) {
            const x = p.x + (u * dz - out * dx) / len, z = p.z - (u * dx + out * dz) / len;
            const y = out === 0 ? p.y : (terrainHeight?.(x, z) ?? p.y);
            const dy = high ? (out === 0 ? crown - 1 : 0.9) : -1;
            pos.push(x, y + dy, z);
            col.push(0.24, 0.22, 0.19);
            surface.push(out, y + dy - p.y, 3, 0);
          }
          idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
        }
        // Vějíř čela používá stejné body řezu jako obklad včetně hrany svítidel.
        const lintel = pos.length / 3, e = h + wide[side < 0 ? 0 : 1];
        for (const [u, y] of [[side * e, crown], [side * e, 3.3], [side * (e - 0.55), 4.05],
          [side * (e - 0.69), 4.12], [side * (e - 1.6), 4.7], [0, 5], [0, crown]]) {
          pos.push(p.x + u * dz / len, p.y + y, p.z - u * dx / len);
          col.push(0.57, 0.57 * 0.94, 0.57 * 0.87);
          surface.push(u, y, 3, 0);
        }
        for (let j = 1; j < 6; j++) idx.push(lintel, lintel + j, lintel + j + 1);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.setAttribute('section', new THREE.Float32BufferAttribute(surface, 4));
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.95 });
  if (!metroLining) withNightVariant(mat);
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader =
      `attribute vec4 section; varying vec4 vSection;${wet ? ' varying vec3 vBW;' : ''}\n` +
      shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\nvSection=section;${wet ? ' vBW=position;' : ''}`);
    shader.uniforms.uTunnelDay = daylight;
    shader.uniforms.uTunnelAhead = tunnelAhead;
    const surfacePattern = metroLining
      ? `if(k>0.5 && k<1.5) {
          // Prague's bored tube examples use prefabricated rings; keep the seams subtle and generic.
          float along = fract(s / 1.5);
          float ring = min(along, 1.0 - along);
          float around = fract(vSection.y * 1.2);
          float joint = max(
            1.0 - smoothstep(0.0, max(fwidth(s / 1.5), 0.025), ring),
            1.0 - smoothstep(0.0, max(fwidth(vSection.y * 1.2), 0.035), min(around, 1.0 - around))
          );
          diffuseColor.rgb *= 1.0 - 0.18 * joint;
        }`
      : `if((k>0.5 && k<1.5) || (k>2.5 && k<3.5)) {
          vec2 uv=vec2(s,vSection.y)*(k>2.5?vec2(1.0,2.0):vec2(2.0,4.0));
          uv.x+=0.5*mod(floor(uv.y),2.0);
          vec2 d=abs(fract(uv+0.5)-0.5);
          vec2 line=smoothstep(vec2(0.0),max(fwidth(uv),vec2(0.02)),d);
          diffuseColor.rgb*=0.80+0.20*min(line.x,line.y);
        } else if (k > 3.5 && k < 3.875) {
          // Nad Štolou: tři řady hrubého kamene pod hladkým betonem.
          vec2 uv = vec2(s / 0.72, vSection.y / 0.35);
          vec2 aa = max(fwidth(uv), vec2(0.01));
          uv.x += 0.5 * mod(floor(uv.y), 2.0);
          vec2 d = abs(fract(uv + 0.5) - 0.5);
          vec2 joint = smoothstep(vec2(0.008, 0.017), vec2(0.008, 0.017) + aa, d);
          float block = fract(sin(dot(floor(uv), vec2(17.37, 41.53))) * 453.7);
          float detail = 1.0 - smoothstep(0.16, 0.5, max(aa.x, aa.y));
          float tone = 0.79 + detail * (0.18 * (block - 0.5) - 0.22 * (1.0 - min(joint.x, joint.y)));
          diffuseColor.rgb *= mix(vec3(1.0, 0.95, 0.89) * tone, vec3(1.0), smoothstep(2.98, 3.02, uv.y));
        }`;
    shader.fragmentShader =
      `uniform float uTunnelDay, uTunnelAhead; varying vec4 vSection;${wet ? '\n#define BRIDGE_SURFACE_WET\nvarying vec3 vBW;' : ''}\n` +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>\nfloat s=vSection.x, k=vSection.z;\n${surfacePattern}\n${wet ? `/* povrch zářezu */\nbridgeWetClass = k > 4.5 ? ${WET_SURFACE_FACTOR.asphalt.toFixed(2)} : 0.0;\n` : ''}vec3 roadColor=diffuseColor.rgb;`
      )
      // Vozovka v zářezu má místo celého sněhu rozježděnou břečku jako silnice (průměr z applyRoadwaySnow). `roadColor` je z doby před mokrem, ztmavení se proto opakuje.
      .replace('#include <lights_physical_fragment>', `${metroLining ? '' : `if (k > 4.5) diffuseColor.rgb = mix(mix(roadColor, vec3(0.14, 0.115, 0.09), uSnowTop * 0.3), vec3(0.84, 0.865, 0.91), uSnowTop * 0.1)${wet ? ' * (1.0 - wetMask * 0.36 - puddleWet * 0.16)' : ''};`}
/* drsnost zářezu */
#include <lights_physical_fragment>`)
      // V tunelu se neuplatní venkovní Slunce, mapy lamp ani sníh; za dne pouze zesílí světlo u ústí.
      .replace('#include <roughnessmap_fragment>', `
        vec3 outgoingLight;
        if (k < 2.5) {
          float day = uTunnelDay * (1.0 - smoothstep(0.0, 28.0, vSection.w));
          float pool = 1.0 - abs(fract(s / 9.0) * 2.0 - 1.0);
${metroLining ? 'outgoingLight = diffuseColor.rgb * (0.30 + 0.20 * pool + 0.50 * day);' : `
          // Svítidla jsou teplá a za čelem ve dne silnější (řidiči se přizpůsobuje zrak); světlo oblohy sem nedosáhne.
          // Vozovka má tmavý asfalt, ale svítidla míří na ni: vychází asi na polovinu jasu obkladu.
          bool road = k < 0.5 && vSection.y < 0.05;
          outgoingLight = diffuseColor.rgb * vec3(1.06, 1.0, 0.86) * (road ? 0.65 + 0.75 * pool + 0.50 * day : 0.30 + 0.20 * pool + 0.50 * day);${wet ? `
          float damp = road ? uWet * ${WET_SURFACE_FACTOR.asphalt.toFixed(2)} * (1.0 - smoothstep(0.0, ${WET_REACH.toFixed(1)}, vSection.w)) : 0.0;
          if (damp > 0.001) {
            // stejný film a tytéž kaluže jako před ústím, jen slábnou s hloubkou
            float pooled = wetPuddleCoverage(vBW.xz) * smoothstep(0.04, 0.34, damp);
            outgoingLight *= 1.0 - damp * 0.36 - pooled * damp * 0.16;
            float grazing = 1.0 - clamp(abs(dot(normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz), normalize(vViewPosition))), 0.0, 1.0);
            outgoingLight += uWetSky * (0.02 + 0.98 * pow(grazing, 5.0)) * pooled * damp * 0.64 * uTunnelDay;
          }` : ''}`}
          if (k > 1.5) outgoingLight *= mix(0.15, 3.4, smoothstep(0.68, 0.72, pool));
        } else {
        #include <roughnessmap_fragment>`)
      .replace('vec3 outgoingLight = totalDiffuse + totalSpecular + totalEmissiveRadiance;',
        'outgoingLight = totalDiffuse + totalSpecular + totalEmissiveRadiance; }');
    // V silničním tunelu není venkovní mlha: zvenku se počítá jen po ústí, zevnitř na troubě vůbec. Scéna metra mlhu nemá a vFogDepth tam není.
    if (!metroLining) shader.fragmentShader = shader.fragmentShader.replace('#include <fog_fragment>', `#ifdef USE_FOG
float tunnelFog = vSection.z > 2.5 ? vFogDepth : uTunnelAhead > 0.0 ? 0.0 : max(0.0, vFogDepth - vSection.w);
#define vFogDepth tunnelFog
#include <fog_fragment>
#undef vFogDepth
#endif`)
      // Alfa nad 64 řekne průchodu oparu v Ultra, kolik metrů paprsku vede tunelem (UltraPipeline.ts); jinde se ořízne na 1.
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\nif (vSection.z < 2.5) gl_FragColor.a = 64.0 + vSection.w;');
  };
  if (wet) {
    const compile = mat.onBeforeCompile;
    mat.onBeforeCompile = function (shader, renderer) { compile.call(this, shader, renderer); patchGround(shader, 'cut'); };
  }
  if (!metroLining) {
    applySnow(mat);
    applyLampLight(mat, 'deck');
    if (wet) {
      wet(mat);
      const key = mat.customProgramCacheKey();
      mat.customProgramCacheKey = () => `${key}|wet`;
    }
  }
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'Silniční tunel';
  mesh.visible = false;
  return mesh;
}

/** Výška, od které výřez nad Letenským ústím terén nechává: svah ze zásypu vystupuje sám, bez hrany na konci výřezu. */
export const letnaKeep = (bore: TunnelMeshBore): number => bore.axis.at(-1)!.y + LETNA_COVER.front - 0.1;

// Úzké úseky s nedostatečným nadložím souvisle od ústí, nikoli celý půdorys tunelu.
// Souřadnice jsou světové (nezávislé na středu a úrovni clipmapy).
export function portalCuts(bore: Bore, height: (x: number, z: number) => number, bridgeMask = false): number[][] {
  const cuts: number[][] = [];
  const append = (a: BorePoint, b: BorePoint, width: number) => {
    if (Math.hypot(b.x - a.x, b.z - a.z) < 0.01) return;
    const last = cuts.at(-1);
    if (last && last[2] === a.x && last[3] === a.z && Math.abs(last[4] - width) < 0.001) {
      const ax = last[2] - last[0], az = last[3] - last[1], bx = b.x - a.x, bz = b.z - a.z;
      const length = Math.hypot(ax, az), nextLength = Math.hypot(bx, bz);
      const grade = (last[8] - last[7]) / length, nextGrade = (b.y - a.y) / nextLength;
      if (Math.abs(ax * bz - az * bx) < 0.0001 * length * nextLength && Math.abs(grade - nextGrade) < 0.004) {
        last[2] = b.x;
        last[3] = b.z;
        last[8] = b.y;
        return;
      }
    }
    cuts.push([a.x, a.z, b.x, b.z, width, 0, 0, a.y, b.y]);
  };
  const overlapJoints = (start: number) => {
    const original = cuts.slice(start).map(cut => [...cut]);
    for (let i = 1; i < original.length; i++) {
      const [ax, az, bx, bz, r] = original[i - 1];
      const [cx, cz, dx, dz, nextR] = original[i];
      const length = Math.hypot(bx - ax, bz - az), nextLength = Math.hypot(dx - cx, dz - cz);
      const ux = (bx - ax) / length, uz = (bz - az) / length;
      const vx = (dx - cx) / nextLength, vz = (dz - cz) / nextLength;
      // Obdélníkové řezy se v oblouku musí uvnitř nájezdu překrýt.
      // První a poslední hrana výřezu zůstává na původním staničení.
      const overlap = 0.02 + Math.max(r, nextR) * Math.abs(ux * vz - uz * vx);
      const left = cuts[start + i - 1], right = cuts[start + i];
      // Mostní maska dál skládá původní osy podle shodných koncových souřadnic.
      left[6] = Math.min(overlap, nextLength / 2);
      right[5] = Math.min(overlap, length / 2);
    }
  };
  for (const end of [0, 1]) {
    if (end && bore.id === LETNA_COVER.id && bore.leads?.[0]) continue;
    const points = end ? [...bore.axis].reverse() : bore.axis;
    const portalWidth = !bridgeMask ? bore.halfWidth - 0.25
      : end && bore.id === 28273612 ? 2 * bore.halfWidth : bore.halfWidth + 0.65;
    const faceDistance = bore.portalInsets?.[end] ?? 0, leadLength = bore.leads?.[end] ?? 0, trim = bridgeMask ? 0 : bore.trims?.[end] ?? 0;
    const total = points.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - points[i].x, p.z - points[i].z), 0);
    // rozšíření pro sjezd: samostatné pruhy vedle výřezu od uzlu k čelu, mosty se neořezávají
    const flare = bridgeMask ? undefined : bore.flares?.[end];
    // od metru před uzlem: silnice ležící na svahu nad sjezdem by jinak visela v otvoru
    if (flare) for (let from = -1, to = faceDistance - leadLength - 0.4; from < to; from += 1) {
      const a = pointOn(points, leadLength + from), b = pointOn(points, leadLength + Math.min(to, from + 1));
      const wide = flareWidth(flare, from, flare.side);
      // `points` vedou od ústí dovnitř, strana rozšíření tak platí i pro druhý konec
      cuts.push([a.x, a.z, b.x, b.z, wide / 2 + 0.1, 0.02, 0.02, a.y, b.y, undefined!, 0, flare.side * (bore.halfWidth - 0.35 + wide / 2)]);
    }
    const before = cuts.length;
    // Rovina výřezu je v příčném sklonu tak nízko jako nejnižší okraj podlahy, jinak by povrch zůstal nad vozovkou.
    const dip = (travelled: number) => bridgeMask || travelled >= leadLength ? 0
      : Math.min(...Array.from({ length: 2 * Math.round(bore.halfWidth) + 1 }, (_, i) => bore.lift(end ? total - travelled : travelled, i - Math.round(bore.halfWidth))), 0);
    if (faceDistance > 0) {
      // Ponech souvislý práh napojení i štítek svahu těsně za nadpražím.
      const firstOffset = bridgeMask ? 0 : 0.35;
      const cutEnd = Math.max(firstOffset, faceDistance - (bridgeMask ? 0 : 0.40));
      let distance = 0;
      for (let i = 1; i < points.length && distance < cutEnd; i++) {
        const source = points[i - 1], target = points[i];
        const length = Math.hypot(target.x - source.x, target.z - source.z);
        const start = Math.max(0, firstOffset - distance), end = Math.min(length, cutEnd - distance);
        const point = (travelled: number): BorePoint => {
          const t = travelled / (length || 1);
          return {
            x: source.x + (target.x - source.x) * t, z: source.z + (target.z - source.z) * t,
            y: source.y + (target.y - source.y) * t + dip(distance + travelled),
          };
        };
        if (end > start) {
          const width = distance + (start + end) / 2 < 1 ? portalWidth : bore.halfWidth - 0.25;
          append(point(start), point(end), width);
          // maska mostů potřebuje vědět, že zářez začíná už před ústím
          if (bridgeMask && cuts.length === before + 1) cuts[before][10] = leadLength;
        }
        distance += length;
      }
      overlapJoints(before);
      if (trim) for (const cut of cuts.slice(before)) {
        cut[4] -= Math.abs(trim) / 2;
        cut[11] = -trim / 2;
      }
      continue;
    }
    let station = 0;
    let previous = points[0];
    outer: for (let i = 1; i < points.length; i++) {
      const source = points[i - 1], target = points[i];
      const dx = target.x - source.x, dz = target.z - source.z, length = Math.hypot(dx, dz);
      const subdivisions = Math.max(1, Math.ceil(length / (station < 1 ? 0.25 : station < 4 ? 1 : 4)));
      for (let part = 1; part <= subdivisions; part++) {
        const t = part / subdivisions;
        const current: BorePoint = {
          x: source.x + dx * t,
          z: source.z + dz * t,
          y: source.y + (target.y - source.y) * t,
        };
        const step = length / subdivisions;
        station += step;
        const cover = roofClearance(current, dx, dz, bore.halfWidth, height);
        if (cover >= COVER_MARGIN) {
          const previousCover = roofClearance(previous, dx, dz, bore.halfWidth, height);
          const blend = Math.max(0, Math.min(1, (COVER_MARGIN - previousCover) / Math.max(0.001, cover - previousCover)));
          const stop: BorePoint = {
            x: previous.x + (current.x - previous.x) * blend,
            z: previous.z + (current.z - previous.z) * blend,
            y: previous.y + (current.y - previous.y) * blend,
          };
          append(previous, stop, station - step / 2 < 1 ? portalWidth : bore.halfWidth - 0.25);
          break outer;
        }
        if (station > OPEN_APPROACH_MAX) {
          const tMax = Math.max(0, Math.min(1, (OPEN_APPROACH_MAX - (station - step)) / step));
          const stop: BorePoint = {
            x: previous.x + (current.x - previous.x) * tMax,
            z: previous.z + (current.z - previous.z) * tMax,
            y: previous.y + (current.y - previous.y) * tMax,
          };
          append(previous, stop, station - step / 2 < 1 ? portalWidth : bore.halfWidth - 0.25);
          break outer;
        }
        append(previous, current, station - step / 2 < 1 ? portalWidth : bore.halfWidth - 0.25);
        previous = current;
      }
    }
    if (cuts.length === before && points.length > 1) {
      const a = points[0], b = points[1], length = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      const t = Math.min(1, 0.5 / length);
      append(a, { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, y: a.y + (b.y - a.y) * t }, portalWidth);
    }
  }
  return cuts;
}

function pointOn(axis: readonly BorePoint[], distance: number): BorePoint {
  let station = 0;
  for (let i = 1; i < axis.length; i++) {
    const a = axis[i - 1], b = axis[i], length = Math.hypot(b.x - a.x, b.z - a.z);
    if (station + length >= distance || i === axis.length - 1) {
      const t = Math.max(0, Math.min(1, (distance - station) / (length || 1)));
      return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, y: a.y + (b.y - a.y) * t };
    }
    station += length;
  }
  return axis[0];
}

/**
 * Výřezy u Letenského tunelu: jeho ústí mají pevný tvar (`letnaPortal.ts`, zásyp `LETNA_COVER`), niveleta se neupravuje.
 * Poslední výřez nechává terén od výšky `letnaKeep`.
 */
export function letnaCuts(bore: Bore, height: (x: number, z: number) => number): number[][] {
  const cuts: number[][] = [];
  for (const end of [0, 1]) {
    if (!end && bore.leads[0]) continue;
    const a = end ? [...bore.axis].reverse() : bore.axis;
    outer: for (let i = 1; i < a.length; i++) {
      const p = a[i - 1],
        q = a[i],
        len = Math.hypot(q.x - p.x, q.z - p.z),
        n = Math.ceil(len / 2);
      let stop = n;
      for (let j = 1; j <= n; j++) {
        const t = j / n,
          x = p.x + (q.x - p.x) * t,
          z = p.z + (q.z - p.z) * t;
        if (height(x, z) > p.y + (q.y - p.y) * t + 6) {
          stop = j;
          break;
        }
      }
      const cut = [p.x, p.z, p.x + ((q.x - p.x) * stop) / n, p.z + ((q.z - p.z) * stop) / n, bore.halfWidth, 0.01, 0, NaN, NaN];
      const prev = cuts.at(-1);
      // Vzorky přechodnice mění jen výšku, nepřidávat kvůli nim větve shaderu.
      if (
        prev &&
        prev[2] === cut[0] &&
        prev[3] === cut[1] &&
        Math.abs((prev[2] - prev[0]) * (cut[3] - cut[1]) - (prev[3] - prev[1]) * (cut[2] - cut[0])) < 0.00001
      ) {
        prev[2] = cut[2];
        prev[3] = cut[3];
      } else cuts.push(cut);
      if (stop < n || height(q.x, q.z) > q.y + 6) break outer;
    }
  }
  cuts.at(-1)?.push(letnaKeep(bore));
  return cuts;
}
