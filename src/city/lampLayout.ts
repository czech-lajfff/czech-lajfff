// Rozmístění pouličních lamp podél silnic, pěších cest a náměstí (čistá logika, testovatelná).
// Polohy lamp se generují po celém městě; z OSM (`highway=street_lamp`) jsou jen lucerny na Karlově mostě. Cesty
// s `lit=no` lampy nemají, viz unlitPaths.ts.
import type { RoadRec, AreaRec } from '../data/types';
import { toLocal } from '../geo/proj';
import { onMalovankaPlate } from '../roads/malovankaPlates';
import { BRIDGE_LAMP, bridgeWalk, bridgeWalker, handrailLitWalks, vytonWalks } from '../world/bridgeWalk';
import { hasPalackehoLamps } from '../world/palackehoLayout';
import { hasManesBridgeLamps } from '../world/manesBridgeLayout';
import { hasHistoricBridgeLamps } from '../world/historicBridgeLayout';
import { parkingIntersectsCircle, PARKING_HALF_LENGTH, PARKING_HALF_WIDTH, type ParkingIndex } from '../vehicles/parkingObstacles';
import { inHistoricCore } from './historicCore';
export { inHistoricCore } from './historicCore';
import { foreignRoadway, prepareLanes, roadwaysAt } from './foreignRoadway';
import { lowerWays, onUpperRoad, strakonickaLampArea, upperWays } from '../world/strakonicka';

export const LampStyle = { Historic: 0, Modern: 1 } as const;
export type LampStyle = (typeof LampStyle)[keyof typeof LampStyle];

export interface LampRec {
  x: number;
  z: number;
  style: LampStyle;
  /** směr ramene (rad, atan2(dx, dz)) – míří nad vozovku */
  yaw: number;
  /** lampa stojí na mostě (výška podle mostovky) */
  bridge?: boolean;
}

/** Inputs are in world coordinates; `outward` points from the road towards its sidewalk.
 * `valid` must check sidewalk boundaries, buildings and spacing to the other lamps.
 * The index must contain parking from every tile within reach, including neighbours. */
export interface LampParkingOptions {
  parking: Pick<ParkingIndex, 'conflicts'> & Partial<Pick<ParkingIndex, 'nearby' | 'hasConflict'>>;
  tangent: readonly [number, number];
  outward: readonly [number, number];
  valid: (x: number, z: number) => boolean;
  poleRadius?: number;
}

/** Resolve one generated lamp without mutating its inputs. Unresolved slots are returned
 * for exclusion by the caller; the lamp itself is always retained. Fixed and bridge lamps
 * must not be passed here (bridge lamps are also guarded explicitly). */
export function relocateLampForParking(lamp: LampRec, opts: LampParkingOptions): { lamp: LampRec; excluded: string[] } {
  const radius = opts.poleRadius ?? 0.21;
  if (lamp.bridge) return { lamp, excluded: [] };
  const nearby = opts.parking.nearby?.(lamp.x, lamp.z, Math.max(8, 4.15 + Math.hypot(PARKING_HALF_LENGTH, PARKING_HALF_WIDTH) + radius));
  const hasConflict = (x: number, z: number) => nearby
    ? nearby.some(s => parkingIntersectsCircle(s.x, s.z, s.h, x, z, radius, s.sin, s.cos))
    : opts.parking.hasConflict?.(x, z, radius) ?? opts.parking.conflicts(x, z, radius).length > 0;
  if (!hasConflict(lamp.x, lamp.z)) return { lamp, excluded: [] };
  const tangentLength = Math.hypot(...opts.tangent), outwardLength = Math.hypot(...opts.outward);
  const candidate = (dx: number, dz: number, maxDistance = Infinity): LampRec | null => {
    // Positions are rendered on a decimetre grid, so validate the rounded position.
    const x = Math.round((lamp.x + dx) * 10) / 10, z = Math.round((lamp.z + dz) * 10) / 10;
    return Math.hypot(x - lamp.x, z - lamp.z) <= maxDistance + 1e-9 && !hasConflict(x, z) && opts.valid(x, z) ? { ...lamp, x, z } : null;
  };
  if (tangentLength) for (let step = 1; step <= 40; step++) for (const sign of [1, -1]) {
    const distance = sign * step / 10;
    const moved = candidate(opts.tangent[0] / tangentLength * distance, opts.tangent[1] / tangentLength * distance, 4);
    if (moved) return { lamp: moved, excluded: [] };
  }
  if (outwardLength) for (let step = 1; step <= 40; step++) {
    const distance = step / 10;
    const moved = candidate(opts.outward[0] / outwardLength * distance, opts.outward[1] / outwardLength * distance);
    if (moved) return { lamp: moved, excluded: [] };
  }
  return { lamp, excluded: opts.parking.conflicts(lamp.x, lamp.z, radius).sort() };
}

/**
 * Místa s plynovými lampami: uzly OSM `lamp_type=gaslight` (110 k 8. 12. 2026) a doložené ulice (docs/VISUALS.md:
 * Mostecká a Malostranské náměstí, první polovina Nerudovy, Hradčanské náměstí, Loretánská). [lat, lon, …] = lomená čára
 * nebo bod, r = dosah (m).
 */
const GAS: { p: [number, number][]; r: number }[] = ([
  { p: [50.0862, 14.4138, 50.0866, 14.4104, 50.0871, 14.4077], r: 22 }, // Křižovnické náměstí a Karlův most
  { p: [50.0872, 14.4071, 50.08723, 14.4068, 50.08745, 14.40545, 50.0876, 14.40465], r: 12 }, // Mostecká
  { p: [50.0882, 14.4034], r: 100 }, // Malostranské náměstí
  { p: [50.0885, 14.4024, 50.0887, 14.3995], r: 20 }, // Nerudova po polovinu
  { p: [50.0893, 14.3965], r: 85 }, // Hradčanské náměstí
  { p: [50.0892, 14.3957, 50.0885, 14.3925], r: 20 }, // Loretánská
  { p: [50.0884, 14.3920, 50.0896, 14.3912], r: 45 }, // Loretánské náměstí
  { p: [50.0865, 14.3885], r: 45 }, // Pohořelec
  { p: [50.0860, 14.4083], r: 40 }, // Na Kampě
  { p: [50.0859, 14.4228, 50.0867, 14.4248, 50.0871, 14.4254], r: 25 }, // Ovocný trh a Celetná
  { p: [50.0879, 14.4146], r: 45 }, // náměstí Jana Palacha
] as { p: number[]; r: number }[]).map(({ p, r }) => ({ r, p: Array.from({ length: p.length / 2 }, (_, i) => toLocal(p[i * 2], p[i * 2 + 1]) as [number, number]) }));

export function gasLit(x: number, z: number): boolean {
  return GAS.some(({ p, r }) => p.some(([ax, az], i) => {
    const [bx, bz] = p[i + 1] ?? p[i], dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    return Math.hypot(x - ax - dx * t, z - az - dz * t) < r;
  }));
}

interface Rule { spacing: number; both: boolean; offset: (w: number) => number; minDist: number }

const ROAD_RULES: Record<string, Rule> = {
  trunk: { spacing: 34, both: true, offset: (w) => w / 2 + 0.7, minDist: 8 },
  primary: { spacing: 32, both: true, offset: (w) => w / 2 + 0.7, minDist: 8 },
  secondary: { spacing: 32, both: true, offset: (w) => w / 2 + 0.7, minDist: 8 },
  tertiary: { spacing: 32, both: false, offset: (w) => w / 2 + 0.7, minDist: 9 },
  unclassified: { spacing: 34, both: false, offset: (w) => w / 2 + 0.6, minDist: 9 },
  residential: { spacing: 32, both: false, offset: (w) => w / 2 + 0.6, minDist: 9 },
  living_street: { spacing: 24, both: false, offset: (w) => w / 2 - 0.3, minDist: 9 },
  pedestrian: { spacing: 22, both: false, offset: (w) => w / 2 - 0.3, minDist: 9 },
  trunk_link: { spacing: 34, both: false, offset: (w) => w / 2 + 0.6, minDist: 10 },
  primary_link: { spacing: 34, both: false, offset: (w) => w / 2 + 0.6, minDist: 10 },
  secondary_link: { spacing: 34, both: false, offset: (w) => w / 2 + 0.6, minDist: 10 },
  tertiary_link: { spacing: 34, both: false, offset: (w) => w / 2 + 0.6, minDist: 10 },
  service: { spacing: 42, both: false, offset: (w) => w / 2 + 0.5, minDist: 12 },
  // pěší cesty (parky, nábřeží): jen tam, kde v okolí ještě žádná lampa není
  footway: { spacing: 34, both: false, offset: () => 1.4, minDist: 17 },
  path: { spacing: 38, both: false, offset: () => 1.3, minDist: 17 },
  cycleway: { spacing: 38, both: false, offset: () => 1.4, minDist: 17 },
};
/** ulice, ve kterých po zahozené lampě nesmí zůstat tma: hledá se náhradní místo poblíž */
const STREETS = new Set(['tertiary', 'unclassified', 'residential', 'living_street', 'pedestrian']);
/** místo bez lampy do této vzdálenosti (m) dostane náhradní: o kolik se smí posunout podél ulice a jak daleko za její kraj */
const DARK = 20, ALONG = 20, BEYOND = 8;
/**
 * Lampy, které zůstávají u kraje cizí vozovky nebo přechodu (x, z zaokrouhlené na decimetry): u zdi nebo mezi pásy pro ně
 * jiné místo není a bez nich by v ulici zbylo přes 60 m tmy. K Návrší a Viktorinova.
 */
export const KEPT_LAMPS: ReadonlySet<string> = new Set(['-4879,4826.6', '803.4,3162']);
const dm = (v: number) => Math.round(v * 10) / 10;
/** odstup náhradní lampy od ostatních (m) */
const SPARE_DIST = 18;
/** na mostě smí být nejbližší lampa od osy vozovky nejvýš takhle daleko (m) */
const BRIDGE_DARK = 25;
/**
 * Plochy OSM, na kterých ve skutečnosti žádná lampa nestojí: I. nádvoří Pražského hradu (fotografie Wikimedia Commons
 * „Praha, 1. nádvoří hradu“ a večerní „Hradčany večer vstup do Hradu-2“); v noci ho osvětlují nasvícená průčelí.
 */
const NO_LAMPS: ReadonlySet<number> = new Set([1568419063]);
/** bod (x, z) v mnohoúhelníku [x, z, …] */
function inRing(p: ArrayLike<number>, x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if ((p[i + 1] > z) !== (p[j + 1] > z) && x < ((p[j] - p[i]) * (z - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) inside = !inside;
  return inside;
}
/** odstup odraženého světla od průčelí a mezi sebou, výška, ve které se průčelí rozzáří (m), jeho jas a barva světlé omítky */
const BOUNCE = { off: 5, step: 14, h: 9, power: 0.13, color: [1, 0.85, 0.66] as [number, number, number] };
/**
 * Odraz nasvícených průčelí na dlažbu ploch bez lamp: jen světlo do mapy osvětlení (`StreetLamps.addMapLights`), žádné
 * svítidlo. Medián jasu na zemi je u I. nádvoří podobný jako dřív s lampami, jen rovnoměrnější a bez světlých kruhů.
 */
export function facadeBounce(areas: readonly AreaRec[]): { x: number; z: number; h: number; power: number; color: [number, number, number] }[] {
  const { off, step, h, power, color } = BOUNCE;
  return areas.filter((a) => NO_LAMPS.has(a.id)).flatMap(({ p }) => {
    const n = p.length / 2, cum = [0];
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; cum.push(cum[i] + Math.hypot(p[j * 2] - p[i * 2], p[j * 2 + 1] - p[i * 2 + 1])); }
    const len = cum[n], count = Math.max(1, Math.round(len / step));
    const at = (s: number): [number, number] => {
      const d = ((s % len) + len) % len;
      let i = 0;
      while (i < n - 1 && cum[i + 1] < d) i++;
      const j = (i + 1) % n, f = (d - cum[i]) / (cum[i + 1] - cum[i] || 1);
      return [p[i * 2] + (p[j * 2] - p[i * 2]) * f, p[i * 2 + 1] + (p[j * 2 + 1] - p[i * 2 + 1]) * f];
    };
    return Array.from({ length: count }, (_, k) => {
      // drobné zuby obrysu nesmí směr dovnitř vychýlit: bere se z osmimetrové tětivy
      const s = ((k + 0.5) / count) * len, [x, z] = at(s), [ax, az] = at(s - 4), [bx, bz] = at(s + 4), d = Math.hypot(bx - ax, bz - az) || 1;
      const nx = (az - bz) / d, nz = (bx - ax) / d, side = inRing(p, x + nx * off, z + nz * off) ? 1 : -1;
      return { x: x + nx * off * side, z: z + nz * off * side, h, power, color };
    }).filter((l) => inRing(p, l.x, l.z));
  });
}
/** pořadí zpracování: hlavní silnice mají přednost, pěší cesty doplňují mezery */
const ORDER = ['trunk', 'primary', 'secondary', 'tertiary', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link', 'unclassified', 'residential', 'living_street', 'pedestrian', 'service', 'footway', 'cycleway', 'path'];
const MAJOR = new Set(['trunk', 'primary', 'trunk_link', 'primary_link']);

export interface LayoutOptions {
  /** true, pokud bod (x, z) koliduje s budovou nebo je ve vodě; (cx, cz) je bod na ose silnice, `bridge` = stojí na mostovce */
  /** `pastRamp`: paprsek smí projít opěrou zvednutého nájezdu, ostatní překážky platí dál */
  blocked?: (x: number, z: number, cx: number, cz: number, bridge?: boolean, pastRamp?: boolean) => boolean;
  /** leží bod na mostovce? */
  deck?: (x: number, z: number) => boolean;
  /** Průnik stožáru do vozovky v jiném patře nebo v napojení mostu. */
  hitsRoad?: (lamp: LampRec, x: number, z: number, groundLane: boolean) => boolean;
  /** místo mimo průjezdný profil tramvají, (ox, oz) = směr od silnice; null = není kam */
  fit?: (x: number, z: number, ox: number, oz: number, bridge: boolean) => { x: number; z: number } | null;
  /** id cest bez veřejného osvětlení: nedostanou žádnou lampu */
  unlit?: ReadonlySet<number>;
  /** již existující lampy (sousední dlaždice) kvůli rozestupům */
  existing?: LampRec[];
  /** silnice sousedních dlaždic (pole za každou), ať lampa nestojí ani v jejich vozovce */
  around?: readonly (readonly RoadRec[])[];
}

/** Silnice jsou v podkladech ořezané na dlaždici. Odsazení a odstupy lamp
 * zasáhnou nejvýš do bezprostředního okolí, včetně rohů. */
export function lampNeighbourKeys(key: string): string[] {
  if (!/^-?\d+,-?\d+$/.test(key)) return [];
  const [tx, tz] = key.split(',').map(Number);
  const keys: string[] = [];
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    if (dx || dz) keys.push(`${tx + dx},${tz + dz}`);
  }
  return keys;
}

/** vygeneruje lampy pro silnice a náměstí jedné dlaždice */
export function layoutLamps(roads: RoadRec[], areas: AreaRec[], opts: LayoutOptions = {}): LampRec[] {
  const gen = layoutLampsSteps(roads, areas, opts);
  for (;;) { const r = gen.next(); if (r.done) return r.value; }
}

/** cesty, po kterých jezdí auta; lávky mají lampu na svém okraji */
const DRIVEN = /^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service)(_link)?$/;
/** nejmenší odstup lampy od osy pěší cesty: tělo chodce, sloupek a kousek místa (m) */
const WALK_CLEAR = 0.5;
/** vzdálenost bodu od lomené čáry */
function toAxis(p: ArrayLike<number>, x: number, z: number): number {
  let best = Infinity;
  for (let i = 2; i < p.length; i += 2) {
    const dx = p[i] - p[i - 2], dz = p[i + 1] - p[i - 1], t = Math.max(0, Math.min(1, ((x - p[i - 2]) * dx + (z - p[i - 1]) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(x - p[i - 2] - dx * t, z - p[i - 1] - dz * t));
  }
  return best;
}

/**
 * Totéž po krocích (krok = jedna silnice nebo náměstí): StreetLamps rozkládá rozmístění dlaždice do více snímků,
 * protože test kolize kandidátů (`blocked`) stál ve Firefoxu až 9 ms na dlaždici v jednom kuse (#139). Výsledek je
 * stejný jako `layoutLamps`.
 */
export function* layoutLampsSteps(roads: RoadRec[], areas: AreaRec[], opts: LayoutOptions = {}): Generator<void, LampRec[]> {
  const blocked = opts.blocked ?? (() => false), fit = opts.fit ?? ((x, z) => ({ x, z }));
  const out: LampRec[] = [];
  const CELL = 20;
  const grid = new Map<number, LampRec[]>();
  const gk = (ix: number, iz: number) => (ix + 32768) * 65536 + (iz + 32768);
  const near = (x: number, z: number, r: number) => {
    const ix = Math.floor(x / CELL), iz = Math.floor(z / CELL), reach = Math.ceil(r / CELL);
    for (let dz = -reach; dz <= reach; dz++) for (let dx = -reach; dx <= reach; dx++) {
      for (const l of grid.get(gk(ix + dx, iz + dz)) ?? []) if ((l.x - x) ** 2 + (l.z - z) ** 2 < r * r) return true;
    }
    return false;
  };
  const put = (l: LampRec, track = true) => {
    const k = gk(Math.floor(l.x / CELL), Math.floor(l.z / CELL));
    (grid.get(k) ?? grid.set(k, []).get(k)!).push(l);
    if (track) out.push(l);
  };
  for (const l of opts.existing ?? []) put(l, false);
  const dark = areas.filter((a) => NO_LAMPS.has(a.id));
  // mřížka vozovek se staví po dlaždicích, každá ve vlastním kroku
  const around = opts.around ?? [];
  for (const tile of around) { prepareLanes(tile); yield; }
  const tiles = [roads, ...around], carriageways = roadwaysAt(tiles), foreign = foreignRoadway(tiles, carriageways);
  /** cizí vozovka nebo přechod, v zatáčce i vlastní vozovka hlouběji než u kraje */
  const inLane = (own: RoadRec | null, x: number, z: number): boolean => {
    x = dm(x); z = dm(z);
    return (foreign(own, x, z) || (!own?.bridge && !own?.tunnel && carriageways(x, z, 0.5).length > 0)) && !KEPT_LAMPS.has(`${x},${z}`);
  };
  const localRoads = tiles.some(tile => tile.some(r => lowerWays.has(r.id) || r.id === 26226907))
    ? tiles.flatMap(tile => tile.filter(r => DRIVEN.test(r.t)
      && r.p.some((x, i) => i % 2 === 0 && strakonickaLampArea(x, r.p[i + 1]))))
    : [];
  const hitsRoad = (lamp: LampRec, x: number, z: number) =>
    opts.hitsRoad?.(lamp, x, z, !!lamp.bridge && carriageways(x, z, 0.5).some(id => id > 0));
  // Stožár spodní silnice může projít skrz lávku. Posouváme ho po
  // obrubě spodní silnice až za parapet, nikoliv do chodníku nahoře.
  const walks = tiles.flatMap(tile => tile.filter(r => r.bridge && r.w < 6 && /^(cycleway|footway|path)$/.test(r.t)));
  const belowWalk = (x: number, z: number) => walks.some(r => toAxis(r.p, x, z) < r.w / 2 + bridgeWalk(r.w) + .25);
  const placeRoadLamp = (lamp: LampRec, source: RoadRec): boolean => {
    // Na pokračování mostovky K Barrandovu jsou stojany nad svahem.
    if ((source.id === 1276552595 || source.id === 962420209 || source.id === 59450704 ||
         source.id === 753289524 || source.id === 926289766 || source.id === 926293978) &&
        opts.deck?.(lamp.x, lamp.z)) lamp.bridge = true;
    const { x, z } = lamp;
    if (strakonickaLampArea(x, z)) {
      const elevated = upperWays.has(source.id) && onUpperRoad(x, z);
      if (elevated) lamp.bridge = true;
      if (localRoads.some(r => {
        const sameLevel = elevated ? upperWays.has(r.id)
          : lamp.bridge ? r.id === source.id || (r.bridge && !upperWays.has(r.id) && r.layer === source.layer)
          : !r.bridge && !(upperWays.has(r.id) && onUpperRoad(x, z));
        return sameLevel && toAxis(r.p, x, z) < r.w / 2 + 0.13;
      })) return false;
    }
    if (!hitsRoad(lamp, x, z)) {
      put(lamp);
      return true;
    }
    // Po obrubě ven z podjezdu. Na mostě vyzkoušíme i prostor k zábradlí.
    const nx = -Math.sin(lamp.yaw), nz = -Math.cos(lamp.yaw);
    for (let d = 0; d <= ALONG; d += 2) for (const shift of d ? [d, -d] : [0]) {
      for (const out of lamp.bridge ? [0, 0.8, 1.5] : [0]) {
        const px = dm(x + nz * shift + nx * out), pz = dm(z - nx * shift + nz * out);
        if (near(px, pz, ROAD_RULES[source.t].minDist) || hitsRoad(lamp, px, pz) || inLane(source, px, pz)) continue;
        if (opts.deck && !!lamp.bridge !== opts.deck(px, pz)) continue;
        const spot = fit(px, pz, nx, nz, !!lamp.bridge);
        if (!spot || Math.hypot(spot.x - px, spot.z - pz) > 0.05) continue;
        const offset = toAxis(source.p, px, pz);
        if (offset > source.w / 2 + 2 || (DRIVEN.test(source.t) && offset < source.w / 2 - 0.1)) continue;
        if (dark.some(a => inRing(a.p, px, pz)) || blocked(px, pz, px - nx * offset, pz - nz * offset, lamp.bridge)) continue;
        put({ ...lamp, x: px, z: pz });
        return true;
      }
    }
    return false;
  };

  /** místa u silnic (délka od začátku osy), kam se lampa nevešla */
  const failed: { r: RoadRec; s: number; side: number }[] = [];
  const byType = new Map<string, RoadRec[]>();
  for (const r of roads) {
    if (r.tunnel || r.bp || (r.bridge && (vytonWalks.has(r.id) || handrailLitWalks.has(r.id) || hasHistoricBridgeLamps(r.id) || hasManesBridgeLamps(r.id) || hasPalackehoLamps(r.id))) || r.p.length < 4 || !ROAD_RULES[r.t] || opts.unlit?.has(r.id)) continue;
    (byType.get(r.t) ?? byType.set(r.t, []).get(r.t)!).push(r);
  }
  /** mosty se místa bez lampy dočkají až po všech ulicích, kdy je vidět i světlo ze sousedního pásu */
  const gaps: (() => void)[] = [];
  for (const t of ORDER) {
    const rule = ROAD_RULES[t];
    for (const r of byType.get(t)?.sort((a, b) => a.id - b.id) ?? []) {
      const pts = r.p;
      const cum = [0];
      for (let i = 2; i < pts.length; i += 2) cum.push(cum[cum.length - 1] + Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]));
      const len = cum[cum.length - 1];
      if (len < 10) continue;
      const spacing = r.bridge ? Math.min(rule.spacing, 26) : rule.spacing;
      const n = Math.max(1, Math.round(len / spacing));
      const both = rule.both || !!r.bridge;
      // Karlův most má nad řekou svoje lucerny (StreetLamps.addFixed), další nedostane
      const deck = !!r.bridge && r.name !== 'Karlův most';
      for (let k = 0; k < n; k++) {
        const s = ((k + 0.5) / n) * len;
        const vltavska = r.id === 40706224 && deck && k === n - 1;
        let i = 1;
        while (i < cum.length - 1 && cum[i] < s) i++;
        const t0 = (s - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1);
        const ax = pts[(i - 1) * 2], az = pts[(i - 1) * 2 + 1], bx = pts[i * 2], bz = pts[i * 2 + 1];
        const dl = Math.hypot(bx - ax, bz - az) || 1;
        const ux = (bx - ax) / dl, uz = (bz - az) / dl;
        // normála doprava (x = východ, z = jih): (-uz, ux)
        const nx = -uz, nz = ux;
        const cx = ax + (bx - ax) * t0, cz = az + (bz - az) * t0;
        const sides = both ? [1, -1] : [((k + r.id) & 1) ? 1 : -1];
        /** místo padlo do vozovky jiné silnice: náhradní se hledá i u hlavních silnic */
        let crossed = false;
        /** vyzkouší odstupy na jedné straně osy; true = lampa stojí nebo už je jiná dost blízko */
        const place = (cx: number, cz: number, side: number, minDist: number, strict = false): boolean => {
          const w = r.w;
          // ulice na souvislé ploše u Malovanky má chodníky vedle vozovky jako na zemi. Na mostě stojí lampa u zábradlí na chodníku
          // mostovky, ne v jízdním pruhu; ten zbývá jen tam, kde vlastní model mostu chodník vedle osy nemá.
          const plate = onMalovankaPlate(cx, cz), over = !!r.bridge && !plate, driven = deck && over && DRIVEN.test(r.t), side0 = bridgeWalk(w);
          const offs = vltavska ? [w / 2 - 0.08] : driven ? [w / 2 + (side0 > 1 ? BRIDGE_LAMP : 0.15), w / 2 + 0.3, w / 2 - 0.4] : strict ? [Math.max(rule.offset(w), w / 2 + 0.3)] : over ? [w / 2 - 0.4] : [rule.offset(w), Math.max(0.6, w / 2 - 0.4)];
          let beside = false;
          for (const o of offs) {
            // vedlejší jízdní pás směrově dělené silnice osvětlí lampa na vnější straně
            if (o < w / 2 && beside) break;
            const spot = fit(cx + nx * o * side, cz + nz * o * side, nx * side, nz * side, deck);
            if (!spot) continue;
            const { x, z } = spot;
            if (near(x, z, minDist) || dark.some((a) => inRing(a.p, x, z))) return true;
            if (driven && o > w / 2) {
              if (roads.some((q) => q !== r && q.bridge && !q.tunnel && DRIVEN.test(q.t) && toAxis(q.p, x, z) < q.w / 2 + 0.1)) { beside = true; continue; }
              if (opts.deck && !opts.deck(x, z)) continue;
              // samostatně vedený chodník nebo cyklostezka mostu: lampa by stála lidem v ose, místo má u obruby
              // totéž platí pro trasu chodců podél sousední vozovky (rampa vedle mostu)
              if (roads.some((q) => {
                if (!q.bridge || q === r) return false;
                const d = toAxis(q.p, x, z);
                return Math.abs(DRIVEN.test(q.t) ? d - bridgeWalker(q.w).walk : d) < WALK_CLEAR;
              })) continue;
            }
            // Stožár smí stát vně opěry zvednutého nájezdu, i když ji paprsek od osy protne.
            if (blocked(x, z, cx, cz, deck) && (over || blocked(x, z, cx, cz, deck, true))) continue;
            if (inLane(r, x, z)) { crossed = true; break; } // blíž k ose by stála ve vlastní vozovce
            if (strict && carriageways(dm(x), dm(z)).length) continue;
            const historic = inHistoricCore(x, z) && !MAJOR.has(r.t);
            const l: LampRec = { x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10, style: historic ? LampStyle.Historic : LampStyle.Modern, yaw: Math.atan2(-nx * side, -nz * side) };
            if (r.bridge) l.bridge = true;
            if (!over && DRIVEN.test(r.t) && belowWalk(l.x, l.z)) {
              for (const step of [2, -2, 3, -3, 4, -4]) {
                const along = (cx - ax) * ux + (cz - az) * uz + step;
                if (along < 0 || along > dl) continue;
                const px = dm(l.x + ux * step), pz = dm(l.z + uz * step);
                if (belowWalk(px, pz) || ((strict || plate) && carriageways(px, pz).length) || inLane(r, px, pz) || near(px, pz, minDist)
                  || dark.some(a => inRing(a.p, px, pz)) || blocked(px, pz, cx + ux * step, cz + uz * step, false)) continue;
                const moved = fit(px, pz, nx * side, nz * side, false);
                if (moved && Math.hypot(moved.x - px, moved.z - pz) < .05 && placeRoadLamp({ ...l, x: px, z: pz }, r)) return true;
              }
              if (!plate) continue;
            }
            if (placeRoadLamp(l, r)) return true;
          }
          return false;
        };
        /** Magistrála a rampy mají zábradlí hned u krajního pruhu: stožár stojí v jeho linii, ne ve vozovce. */
        const edge = (cx: number, cz: number, side: number): boolean => {
          if (!opts.deck) return false;
          for (let o = r.w / 2 + 0.4; o > r.w / 2 - 0.9; o -= 0.1) {
            const x = Math.round((cx + nx * o * side) * 10) / 10, z = Math.round((cz + nz * o * side) * 10) / 10;
            if (!opts.deck(x, z)) continue;
            const spot = fit(x, z, nx * side, nz * side, true);
            if (opts.deck(x + nx * 0.4 * side, z + nz * 0.4 * side) || !spot || Math.hypot(spot.x - x, spot.z - z) > 0.05 || near(x, z, SPARE_DIST)
              || roads.some((q) => q !== r && q.bridge && !q.tunnel && DRIVEN.test(q.t) && toAxis(q.p, x, z) < q.w / 2)) return false;
            if (placeRoadLamp({ x, z, style: LampStyle.Modern, yaw: Math.atan2(-nx * side, -nz * side), bridge: true }, r)) return true;
          }
          return false;
        };
        if (deck && DRIVEN.test(t)) for (let at = (k / n) * len + 2; at < ((k + 1) / n) * len; at += 4) {
          let j = 1;
          while (j < cum.length - 1 && cum[j] < at) j++;
          const u = (at - cum[j - 1]) / ((cum[j] - cum[j - 1]) || 1), x = pts[j * 2 - 2] + (pts[j * 2] - pts[j * 2 - 2]) * u, z = pts[j * 2 - 1] + (pts[j * 2 + 1] - pts[j * 2 - 1]) * u;
          gaps.push(() => { if (!near(x, z, BRIDGE_DARK) && !place(x, z, 1, SPARE_DIST) && !place(x, z, -1, SPARE_DIST) && !edge(x, z, 1)) edge(x, z, -1); });
        }
        for (const side of sides) {
          crossed = false;
          // U Vltavské je vedle sjezdu místo chodníku schodiště 144074224.
          // Levý stožár poslední dvojice posuň po hraně desky před schody,
          // aby od protější lampy zůstal odstup alespoň 10 m.
          if (vltavska && side === -1) {
            place(cx - ux * 7.7, cz - uz * 7.7, side, rule.minDist);
            continue;
          }
          if (place(cx, cz, side, rule.minDist) || r.bridge) continue;
          if (!(STREETS.has(t) || crossed)) { failed.push({ r, s, side }); continue; }
          // stěna, voda nebo cizí vozovka na vybraném místě: v úzké ulici zkusit druhou stranu a pár metrů podél osy
          let found = false;
          const strict = crossed;
          search: for (const shift of [0, 4, -4, 8, -8]) for (const other of [-side, side]) {
            const at = (t0 * dl) + shift;
            if (at < 0 || at > dl) continue;
            if (place(ax + ux * at, az + uz * at, other, SPARE_DIST, strict)) { found = true; break search; }
          }
          if (!found) failed.push({ r, s, side });
        }
      }
      yield;
    }
  }

  // Kde lampa vypadla a okolí zůstalo tmavé, najde se místo o kus dál podél ulice nebo až za sousedním pásem.
  const lit = (x: number, z: number) => {
    const ix = Math.floor(x / CELL), iz = Math.floor(z / CELL);
    for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) if (grid.get(gk(ix + dx, iz + dz))?.some((l) => Math.hypot(l.x - x, l.z - z) < DARK)) return true;
    return false;
  };
  for (const { r, s, side } of failed) {
    const pts = r.p, foot = Math.max(ROAD_RULES[r.t].offset(r.w), r.t === 'pedestrian' ? 0 : r.w / 2 + 0.3);
    /** bod osy a směr doprava od ní */
    const axis = (d: number) => {
      let i = 2, L = 0;
      for (; i < pts.length; i += 2) { L = Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]) || 1e-9; if (d <= L) break; if (i + 2 < pts.length) d -= L; else return null; }
      const ux = (pts[i] - pts[i - 2]) / L, uz = (pts[i + 1] - pts[i - 1]) / L;
      return d < 0 ? null : { cx: pts[i - 2] + ux * d, cz: pts[i - 1] + uz * d, nx: -uz, nz: ux };
    };
    const here = axis(s);
    if (!here || lit(here.cx, here.cz)) continue;
    /** postaví lampu; 'lane' = vadí jen cizí vozovka, za ní ještě místo být může */
    const stand = (a: typeof here, o: number, k: number): 'ok' | 'lane' | 'no' => {
      const spot = fit(a.cx + a.nx * o * k, a.cz + a.nz * o * k, a.nx * k, a.nz * k, false);
      if (!spot || near(spot.x, spot.z, SPARE_DIST)) return 'no';
      const { x, z } = spot;
      if (dark.some((q) => inRing(q.p, x, z)) || blocked(x, z, a.cx, a.cz)) return 'no';
      if (!onMalovankaPlate(a.cx, a.cz) && DRIVEN.test(r.t) && belowWalk(dm(x), dm(z))) return 'no';
      if (carriageways(dm(x), dm(z)).length) return 'lane';
      return placeRoadLamp({ x: dm(x), z: dm(z), style: inHistoricCore(x, z) && !MAJOR.has(r.t) ? LampStyle.Historic : LampStyle.Modern, yaw: Math.atan2(-a.nx * k, -a.nz * k) }, r) ? 'ok' : 'lane';
    };
    const search = () => {
      for (let d = 0; d <= ALONG; d += 4) for (const g of d ? [d, -d] : [0]) {
        const a = axis(s + g);
        if (a) for (const k of [side, -side]) for (let o = foot; o <= foot + BEYOND; o++) { const got = stand(a, o, k); if (got === 'ok') return; if (got === 'no') break; }
      }
    };
    search();
    yield;
  }

  for (const fill of gaps) fill();
  if (gaps.length) yield;

  // náměstí: lampy po obvodu, odsazené dovnitř
  for (const a of areas.filter((a) => a.k === 'square' && !NO_LAMPS.has(a.id)).sort((a, b) => a.id - b.id)) {
    const p = a.p;
    let area2 = 0;
    for (let i = 0; i < p.length; i += 2) { const j = (i + 2) % p.length; area2 += p[i] * p[j + 1] - p[j] * p[i + 1]; }
    const inward = area2 > 0 ? 1 : -1; // kladná plocha v (x, z): dovnitř míří (-dz, dx)
    for (let i = 0; i < p.length; i += 2) {
      const j = (i + 2) % p.length;
      const ax = p[i], az = p[i + 1], bx = p[j], bz = p[j + 1];
      const dl = Math.hypot(bx - ax, bz - az);
      if (dl < 8) continue;
      const nx = ((az - bz) / dl) * inward, nz = ((bx - ax) / dl) * inward;
      const n = Math.max(1, Math.round(dl / 24));
      for (let k = 0; k < n; k++) {
        const t0 = (k + 0.5) / n;
        const x = ax + (bx - ax) * t0 + nx * 3, z = az + (bz - az) * t0 + nz * 3;
        if (near(x, z, 12) || blocked(x, z, x + nx * 6, z + nz * 6) || inLane(null, x, z)) continue;
        const lamp = { x: dm(x), z: dm(z), style: inHistoricCore(x, z) ? LampStyle.Historic : LampStyle.Modern, yaw: Math.atan2(nx, nz) };
        if (!hitsRoad(lamp, lamp.x, lamp.z)) put(lamp);
      }
    }
    yield;
  }
  return out;
}
