import { lowerStreetLookup, underpassPaths } from './shortUnderpasses';
// Výška ulic na nábřežích (data tools/build-street-levels.ts z DMR 5G). Mřížka terénu po 10 m neudrží vedle sebe rovnou ulici,
// svah a zeď, proto má ulice vlastní uzly: kreslí se a jezdí se po nich. Mřížka země se nemění; kde by nad ulici vyčnívala, se pod
// vozovkou a chodníkem nekreslí a platí výška `ground` (streetCut.ts).
import type { RoadRec, TerrainData } from '../data/types';
import { surfaceHeight } from './heightfield';
import { CUT_BLOCK, type CutMask, joinCuts, unpackCut, streetZone } from './streetCut';
import data from '../data/streetLevels.json';

export interface StreetNode { /** index v mřížce terénu */ i: number; /** výška pod ulicí */ y: number; /** výška země */ ground: number; /** zemi i zvednout, jinak jen zaříznout */ raise: boolean }
export interface StreetLevels {
  upper: readonly StreetNode[]; /** druhá, nižší vozovka vedle první, mezi nimi je zeď */ lower: readonly StreetNode[];
  /** cesty a koleje ve vrstvě `lower` a cesty pod úrovní ulice, které zůstávají na zemi (OSM id) */
  under: ReadonlySet<number>; low: ReadonlySet<number>;
  joins?: readonly StreetJoin[];
  /** cesty s vlastní výškou podél osy (mezi ulicí a náplavkou): čáry [x, z, výška, podíl země …]; s podílem 1 leží na zemi */
  paths?: ReadonlyMap<number, readonly (readonly number[])[]>;
  /** z `paths` ty, které ulice opouštějí zářezem ve svahu: po stranách mají zídku; a uzly země pod nimi [index, výška …] */
  dig?: ReadonlySet<number>; dug?: readonly number[];
  /** kde země vyčnívá nad vozovku a chodník */
  cut?: CutMask | null;
  /** mezery mezi ulicí, schody a zídkou, které nezakryje žádný pás: čtverce po půl metru [2x, 2z, výška v cm, 1 = kámen, 0 = asfalt …] */
  patches?: readonly number[];
}
/** Navázání ulice na konec mostu: bod na ose, směr od mostu, výška mostovky (m), délka náběhu a poloviční šířka. */
export type StreetJoin = readonly number[];
type Grid = Pick<TerrainData, 'x0' | 'z0' | 'cell' | 'nx' | 'nz' | 'heights'>;

/** uzly podle indexu, po dvou bajtech: rozdíl indexů, výška ulice v centimetrech, výška země v centimetrech × 2 + zvednout */
export function packLevels(nodes: readonly StreetNode[]): string {
  const bytes: number[] = [], put = (v: number) => bytes.push(v & 255, v >> 8 & 255);
  let last = 0;
  for (const { i, y, ground, raise } of nodes) {
    for (; i - last >= 65535; last += 65534) { put(65535); put(0); put(0); }
    put(i - last); put(Math.round(y * 100)); put(Math.floor(ground * 100) * 2 + (raise ? 1 : 0)); last = i;
  }
  return btoa(String.fromCharCode(...bytes));
}
export function unpackLevels(text: string): StreetNode[] {
  const raw = atob(text), out: StreetNode[] = [], i16 = (k: number) => (raw.charCodeAt(k) | raw.charCodeAt(k + 1) << 8) << 16 >> 16;
  for (let k = 0, i = 0; k < raw.length; k += 6) {
    const step = i16(k) & 65535, g = i16(k + 4);
    if (step === 65535) { i += 65534; continue; }
    i += step; out.push({ i, y: i16(k + 2) / 100, ground: (g >> 1) / 100, raise: !!(g & 1) });
  }
  return out;
}

export const STREET_LEVELS: StreetLevels = { upper: [...unpackLevels(data.upper), ...unpackLevels(data.vysehrad.upper)], lower: unpackLevels(data.lower), under: new Set(data.under), low: new Set(data.low), joins: (data as { joins?: StreetJoin[] }).joins, cut: joinCuts(unpackCut(data.cut as Parameters<typeof unpackCut>[0]), unpackCut(data.vysehrad.cut as Parameters<typeof unpackCut>[0])),
  dig: new Set((data as { dig?: number[] }).dig), dug: (data as { dug?: number[] }).dug, patches: [...data.patches, ...(data.vysehrad.patches ?? [])],
  paths: underpassPaths(data.paths as [number, ...number[][]][]) };

export const lowerStreetHint = lowerStreetLookup(STREET_LEVELS.paths!);

/** Výška ulice za korunou nábřežní zdi: šířka náplavky, staničení břehu a výška, po trojicích. */
export const STREET_WALLS: readonly number[] = (data as { walls?: number[] }).walls ?? [];
/** Výška ulice v koncích mostů [x, z, y …]: v mřížce po 10 m je u nábřežní zdi rozmazaná i o několik metrů. */
export const LANDINGS: readonly number[] = (data as { landings?: number[] }).landings ?? [];
/** Výška ulice u konce mostu, nejvýš `reach` metrů daleko; undefined = most tu na srovnanou ulici nenavazuje. */
export function landingAt(x: number, z: number, reach = 0.4, landings = LANDINGS): number | undefined {
  let y: number | undefined, best = reach;
  for (let i = 0; i + 2 < landings.length; i += 3) { const d = Math.hypot(landings[i] - x, landings[i + 1] - z); if (d <= best) { best = d; y = landings[i + 2]; } }
  return y;
}
/** Výška ulice na začátku a konci mostů, které na ni navazují vlastní deskou. */
export const DECK_ENDS = (data as { decks?: { palackeho: number[] } }).decks ?? { palackeho: [0, 0] };

/** Za mostem ulice z výšky mostovky plynule klesne na svou. */
function joined(h: (x: number, z: number) => number, joins: readonly StreetJoin[]): (x: number, z: number) => number {
  return joins.length ? (x, z) => {
    let y = h(x, z);
    for (const [jx, jz, ux, uz, top, length, half] of joins) {
      const s = (x - jx) * ux + (z - jz) * uz, o = (z - jz) * ux - (x - jx) * uz;
      if (s < -12 || s > length || Math.abs(o) > half) continue;
      if (s < 0) { y = top; continue; } // pod přesahem mostovky
      const t = s / length;
      y += (top - h(jx - uz * o, jz + ux * o)) * (1 - t * t * (3 - 2 * t));
    }
    return y;
  } : h;
}

/** Výška cesty v nejbližším bodě její osy; u ulice leží napříč rovně, dál přejde na zem. Dotaz nic nealokuje. */
function pathHeight(t: Grid & Pick<TerrainData, 'cut'>, lines: readonly (readonly number[])[], x: number, z: number): number {
  let best = Infinity, y = 0, part = 0;
  for (let n = 0; n < lines.length; n++) {
    const p = lines[n];
    for (let k = 0; k + 7 < p.length; k += 4) {
      const dx = p[k + 4] - p[k], dz = p[k + 5] - p[k + 1], u = Math.max(0, Math.min(1, ((x - p[k]) * dx + (z - p[k + 1]) * dz) / (dx * dx + dz * dz || 1)));
      const ex = p[k] + dx * u - x, ez = p[k + 1] + dz * u - z, d = ex * ex + ez * ez;
      if (d < best) { best = d; y = p[k + 2] + (p[k + 6] - p[k + 2]) * u; part = p[k + 3] + (p[k + 7] - p[k + 3]) * u; }
    }
  }
  return part ? y + (surfaceHeight(t, x, z) - y) * part : y;
}
/** Má cesta vlastní výšku, nezávislou na vozovce vedle ní? Mezera mezi nimi se nevyplňuje a stromy u ní stojí na zemi. */
export const ownHeight = (id: number, { paths } = STREET_LEVELS): boolean => !!paths?.has(id);
/** Vede cesta z ulice zářezem ve svahu? */
export const digPath = (id: number): boolean => !!STREET_LEVELS.dig?.has(id);

/** Pod ulicí v zářezu sníží zem, mřížka terénu zůstane. Volá se před vytvořením workeru, takže stejnou výšku dostane povrch i kolize. */
export function levelStreetGround(t: Pick<TerrainData, 'x0' | 'z0' | 'cell' | 'nx' | 'nz' | 'heights' | 'cut'>, { upper, lower, cut, dug = [] } = STREET_LEVELS): void {
  if (!cut) return;
  const grid = streetGrid(t, { minX: cut.x0, minZ: cut.z0, maxX: cut.x0 + cut.bx * CUT_BLOCK, maxZ: cut.z0 + cut.bz * CUT_BLOCK }, [], 10, true)!;
  const a = Math.round((grid.x0 - t.x0) / t.cell), b = Math.round((grid.z0 - t.z0) / t.cell);
  const press = (i: number, ground: number, raise=false) => {
    const ix = i % t.nx - a, iz = Math.floor(i / t.nx) - b;
    if (ix >= 0 && iz >= 0 && ix < grid.nx && iz < grid.nz) grid.heights[iz * grid.nx + ix] = raise ? ground : Math.min(grid.heights[iz * grid.nx + ix], ground);
  };
  for (const nodes of [upper, lower]) for (const { i, ground, raise, y } of nodes) press(i, raise ? y : ground, raise);
  for (let k = 0; k + 1 < dug.length; k += 2) press(dug[k], dug[k + 1]);
  t.cut = { ...cut, grid, near: streetZone(t, [...upper, ...lower]) };
}

/** Výřez mřížky s uzly ulic kolem dlaždice, null = žádné tu nejsou. */
export function streetGrid(t: Grid, rect: { minX: number; minZ: number; maxX: number; maxZ: number }, nodes: readonly StreetNode[], margin = 60, always = false): Grid | null {
  const a = Math.max(0, Math.floor((rect.minX - margin - t.x0) / t.cell)), b = Math.max(0, Math.floor((rect.minZ - margin - t.z0) / t.cell));
  const nx = Math.min(t.nx, Math.ceil((rect.maxX + margin - t.x0) / t.cell) + 1) - a, nz = Math.min(t.nz, Math.ceil((rect.maxZ + margin - t.z0) / t.cell) + 1) - b;
  let heights: Float32Array | null = null;
  const copy = () => { const h = new Float32Array(nx * nz); for (let j = 0; j < nz; j++) h.set(t.heights.subarray((b + j) * t.nx + a, (b + j) * t.nx + a + nx), j * nx); return h; };
  if (always) heights = copy();
  for (const { i, y } of nodes) {
    const ix = i % t.nx - a, iz = Math.floor(i / t.nx) - b;
    if (ix < 0 || iz < 0 || ix >= nx || iz >= nz) continue;
    heights ??= copy();
    heights[iz * nx + ix] = y;
  }
  return heights && { x0: t.x0 + a * t.cell, z0: t.z0 + b * t.cell, cell: t.cell, nx, nz, heights };
}

/**
 * Chodník 856871032 před severním koncem Štefánikova mostu sdílí spodní uzly ulice s dolní silnicí, a končil proto
 * metr pod deskou. Od `from` plynule stoupá (necelých 8 %) k desce (IPR, docs/IPR-STEFANIK-PROFIL.md).
 */
export const STEFANIK_WALK = { id: 856871032, from: 262, low: 8, to: 299.3, deck: 10.93, end: 301, tail: 8 } as const;
export function stefanikWalkRamp(x: number): number {
  const { from, low, to, deck, end, tail } = STEFANIK_WALK;
  if (x < from || x > end + tail) return -Infinity;
  // Za koncem (už pod mostovkou) klesá zpátky k ulici, jinak by tu výška ulice skočila o metr.
  return x > end ? deck - (x - end) / 4 : low + (deck - low) * Math.min(1, (x - from) / (to - from));
}

/** Výška vozovky, chodníku a kolejí v dlaždici podle OSM id cesty; undefined = cesta leží na zemi. */
export function streetHeights(t: Grid, rect: { minX: number; minZ: number; maxX: number; maxZ: number }, levels = STREET_LEVELS): ((id: number) => ((x: number, z: number) => number) | undefined) | undefined {
  const joins = (levels.joins ?? []).filter(([x, z]) => x > rect.minX - 60 && x < rect.maxX + 60 && z > rect.minZ - 60 && z < rect.maxZ + 60);
  const [upper, lower] = [levels.upper, levels.lower].map((nodes) => { const g = streetGrid(t, rect, nodes); return g ? joined((x: number, z: number) => surfaceHeight(g, x, z), joins) : undefined; });
  return upper || lower ? (id) => {
    const path = levels.paths?.get(id);
    if (path) return (x, z) => pathHeight(t, path, x, z);
    const own = levels.low.has(id) ? undefined : levels.under.has(id) ? lower : upper;
    return id === STEFANIK_WALK.id && own ? (x, z) => Math.max(own(x, z), stefanikWalkRamp(x)) : own;
  } : undefined;
}

type Joined = { y: ReadonlyMap<number, number>; joins: readonly StreetJoin[] };
/** Výška ulice pod cestou `id` v jednom bodě; undefined = cesta tu leží na zemi. Dotaz nic nealokuje, uzly se složí jednou. */
export function streetTops(t: Grid, levels = STREET_LEVELS): (id: number, x: number, z: number) => number | undefined {
  const [upper, lower] = [levels.upper, levels.lower].map((nodes): Joined => ({ y: new Map(nodes.map(({ i, y }) => [i, y])), joins: levels.joins ?? [] }));
  return (id, x, z) => {
    const path = levels.paths?.get(id);
    if (path) return pathHeight(t, path, x, z);
    if (levels.low.has(id)) return undefined;
    const { y, joins } = levels.under.has(id) ? lower : upper, fx = (x - t.x0) / t.cell, fz = (z - t.z0) / t.cell, ix = Math.floor(fx), iz = Math.floor(fz);
    if (ix < 0 || iz < 0 || ix + 1 >= t.nx || iz + 1 >= t.nz) return undefined;
    const i = iz * t.nx + ix, u = fx - ix, v = fz - iz, side = v > u ? i + t.nx : i + 1;
    const a = y.get(i), b = y.get(side), c = y.get(i + t.nx + 1);
    if (a === undefined && b === undefined && c === undefined) return undefined;
    const ya = a ?? t.heights[i], yb = b ?? t.heights[side], yc = c ?? t.heights[i + t.nx + 1];
    let h = v > u ? ya + (yc - yb) * u + (yb - ya) * v : ya + (yb - ya) * u + (yc - yb) * v;
    // náběh na most: stačí nejvyšší možná výška, přesnou dá plocha silnice
    for (const [jx, jz, ux, uz, top, length, half] of joins) {
      const s = (x - jx) * ux + (z - jz) * uz;
      if (s >= -12 && s <= length && Math.abs((z - jz) * ux - (x - jx) * uz) <= half) h = Math.max(h, top);
    }
    return id === STEFANIK_WALK.id ? Math.max(h, stefanikWalkRamp(x)) : h;
  };
}

/** chodník a zelený pás vedle vozovky, které leží ještě na ulici (m) */
const VERGE = 2.5;
/** Výška, na které stojí strom: u ulice nad zemí její povrch, jinde zem. */
export function plantingHeight(t: Grid, roads: readonly Pick<RoadRec, 'id' | 'p' | 'w' | 'bridge' | 'tunnel'>[], rect: { minX: number; minZ: number; maxX: number; maxZ: number }, ground: (x: number, z: number) => number, levels = STREET_LEVELS): (x: number, z: number) => number {
  const street = streetHeights(t, rect, levels), near = street ? roads.flatMap(({ id, p, w, bridge, tunnel }) => { const h = !bridge && !tunnel && !ownHeight(id, levels) && street(id); return h ? [{ p, r: w / 2 + VERGE, h }] : []; }) : [];
  if (!near.length) return ground;
  // Volá se po desetitisících (sklon v parku = 4 dotazy na bod): úseky v mřížce, dotaz projde jen ty ve své buňce.
  const cells = new Map<number, number[]>(), cell = (v: number) => Math.floor(v / PLANT_CELL), key = (i: number, j: number) => i * 65536 + j;
  near.forEach(({ p, r }, road) => {
    const m = r + 1e-6;
    for (let k = 0; k + 3 < p.length; k += 2) {
      const i1 = cell(Math.max(p[k], p[k + 2]) + m), j1 = cell(Math.max(p[k + 1], p[k + 3]) + m);
      for (let i = cell(Math.min(p[k], p[k + 2]) - m); i <= i1; i++) for (let j = cell(Math.min(p[k + 1], p[k + 3]) - m); j <= j1; j++) {
        let list = cells.get(key(i, j));
        if (!list) cells.set(key(i, j), list = []);
        list.push(road, k);
      }
    }
  });
  return (x, z) => {
    let y = ground(x, z), hit = -1;
    const list = cells.get(key(cell(x), cell(z)));
    if (list) for (let n = 0; n < list.length; n += 2) {
      // z každé cesty stačí první zasažený úsek; úseky jedné cesty jdou v seznamu za sebou
      if (list[n] === hit) continue;
      const { p, r, h } = near[list[n]], k = list[n + 1];
      const dx = p[k + 2] - p[k], dz = p[k + 3] - p[k + 1], u = Math.max(0, Math.min(1, ((x - p[k]) * dx + (z - p[k + 1]) * dz) / (dx * dx + dz * dz || 1)));
      if (Math.hypot(p[k] + dx * u - x, p[k + 1] + dz * u - z) < r) { y = Math.max(y, h(x, z)); hit = list[n]; }
    }
    return y;
  };
}
/** buňka mřížky úseků pro `plantingHeight` (m) */
const PLANT_CELL = 16;

/** Výřez terénu, na jehož uzlech leží ulice: podle něj navazuje předmostí Štefánikova mostu, které je vlastní deskou. */
export function streetField(t: TerrainData, rect: { minX: number; minZ: number; maxX: number; maxZ: number }, nodes = STREET_LEVELS.upper): TerrainData {
  const grid = streetGrid(t, rect, nodes);
  return grid ? { ...t, ...grid, cut: undefined } : t;
}

/** Výřez pro trolej: kreslené trojúhelníky ulice převzorkované po polovině kroku, aby se od nich bilineární výška lišila jen o centimetry. */
export function wireField(t: TerrainData, rect: { minX: number; minZ: number; maxX: number; maxZ: number }): TerrainData {
  const g = streetField({ ...t, cut: undefined }, rect), cell = g.cell / 2, nx = Math.round((rect.maxX - rect.minX) / cell) + 1, nz = Math.round((rect.maxZ - rect.minZ) / cell) + 1;
  const heights = Float32Array.from({ length: nx * nz }, (_, i) => surfaceHeight(g, rect.minX + (i % nx) * cell, rect.minZ + Math.floor(i / nx) * cell));
  return { ...g, x0: rect.minX, z0: rect.minZ, cell, nx, nz, heights };
}
