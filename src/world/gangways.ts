import type { DeckSeg } from './bridgeEdges';
import { floatingDeckHeight } from './bridgeEdges';
import { JANACKOVO_BRIDGE_BACK } from './janackovoStairs';

/**
 * Přístavní můstky: krátké lávky z OSM, které vedou z břehu na plovoucí plošinu nebo k botelu. Druhý břeh nemají,
 * proto se nikdy neprodlužují přes řeku. Končí v délce z OSM, na volném konci leží jednoduchý ponton.
 */
export interface GangwayRoute {
  id: number; p: ArrayLike<number>; name?: string; rail: boolean; road?: number; steps?: boolean;
}

export interface GangwaySite {
  /** leží bod na souši nad hladinou nejbližší zdrže? */
  bank: (x: number, z: number) => boolean;
  ground: (x: number, z: number) => number;
  /** hladina v okolí bodu, undefined daleko od vody */
  level: (x: number, z: number) => number | undefined;
  /** hrana zpevněného nábřeží na úsečce od vody k břehu a výška jeho pochozí plochy */
  quay?: (ax: number, az: number, bx: number, bz: number) => { t: number; y: number; wall?: boolean; cross?: number } | null;
  /** plavební koridor, kam ponton nesmí */
  fairway: (x: number, z: number) => boolean;
}

export interface Gangway {
  /** osa od břehu k volnému konci */
  p: number[];
  heights: number[];
  /** plošina na volném konci; null u botelu a tam, kde by zasahovala do plavební dráhy */
  pontoon: DeckSeg | null;
  /** začíná přesně na hraně nábřeží, deska za ni nepřesahuje */
  atQuay: boolean;
  /** hrana je zeď se zábradlím: potřebuje průchod; sinus úhlu mezi můstkem a zdí, jinak 0 */
  atWall: number;
}

/** Nejdelší můstek podle OSM a nejdelší navázání na břeh (m). */
export const GANGWAY_LENGTH = 25, BANK_REACH = 4.9;
/** Delší cesta, která také končí na plovoucí plošině (OSM 33773108). */
const LONG_GANGWAYS = new Set([141493836]);
/** Skutečné přechody a přístupy s vlastním napojením na oba břehy. */
const OWN_APPROACH = new Set([27629454, 28702005, 28702063, 38104801, 38254384, 48056114, 102252345, 250682927, 475918302, 904269245, 916606235]);
/** Volný konec doléhá na trup botelu (Marina, Racek, Vodník) nebo na dům u vody (485987442), obojí se kreslí jako budova. */
const AT_SHIP = new Set([475918303, 475918304, 548174908, 548174909, 1449323978, 485987442]);
/** Krátká lávka z břehu na břeh, plošina na konci není. */
const BANK_TO_BANK = new Set([485075832]);

/** Nejvyšší sklon můstku od nábřeží k pontonu. */
const GANGWAY_SLOPE = 0.4;
/** O kolik smí ponton u vysoké zdi ležet dál než v OSM (m). */
const LONGER = 2;
/** Nejkratší kus můstku mezi hranou nábřeží a pontonem (m). */
const SHORTEST = 1.5;
const PONTOON_LENGTH = 3, PONTOON_MARGIN = 1.2;

export const routeLength = (p: ArrayLike<number>): number => {
  let length = 0;
  for (let i = 2; i < p.length; i += 2) length += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]);
  return length;
};

export function mayBeGangway(it: GangwayRoute): boolean {
  return !it.name && !it.rail && !it.steps && it.road === undefined && !OWN_APPROACH.has(it.id) &&
    (LONG_GANGWAYS.has(it.id) || routeLength(it.p) <= GANGWAY_LENGTH);
}

/** Nejbližší bod břehu od konce můstku, přednostně v jeho ose. */
function shore(x: number, z: number, ux: number, uz: number, site: GangwaySite): { x: number; z: number; d: number } | null {
  if (site.bank(x, z)) return { x, z, d: 0 };
  for (const turn of [0, 0.35, -0.35, 0.7, -0.7, 1.05, -1.05]) {
    const c = Math.cos(turn), s = Math.sin(turn), vx = ux * c - uz * s, vz = uz * c + ux * s;
    for (let d = 0.5; d <= BANK_REACH; d += 0.4) {
      const bx = x + vx * d, bz = z + vz * d;
      if (site.bank(bx, bz)) return { x: bx, z: bz, d };
    }
  }
  return null;
}

/** Vzdálenost nejbližšího břehu od bodu do 16 m; rozhoduje, který konec je břežní. */
function bankDistance(x: number, z: number, site: GangwaySite): number {
  for (let r = 0; r <= 16; r += 0.5) for (let k = 0; k < 24; k++) {
    if (site.bank(x + r * Math.cos(k * Math.PI / 12), z + r * Math.sin(k * Math.PI / 12))) return r;
  }
  return Infinity;
}

/** Zkrátí osu (od břehu k vodě) na hranu zpevněného nábřeží; hledá i kousek za jejím břežním koncem. */
function cutAtQuay(p: number[], site: GangwaySite): { y: number; wall?: boolean; cross?: number } | null {
  if (!site.quay) return null;
  for (let last = p.length - 2, i = last; i >= 2; i -= 2) {
    const l = Math.hypot(p[i - 2] - p[i], p[i - 1] - p[i + 1]) || 1, ux = (p[i - 2] - p[i]) / l, uz = (p[i - 1] - p[i + 1]) / l;
    // Volný konec v OSM může ležet těsně u zdi nebo už pod dlažbou náplavky, proto se začíná hledat před ním.
    const before = i === last ? 3 : 0, after = i === 2 ? BANK_REACH : 0, reach = before + l + after;
    const ax = p[i] - ux * before, az = p[i + 1] - uz * before;
    const hit = site.quay(ax, az, ax + ux * reach, az + uz * reach);
    if (!hit) continue;
    const x = ax + ux * hit.t * reach, z = az + uz * hit.t * reach;
    if (i === last && hit.t * reach - before < SHORTEST) p.splice(last, 2, x - ux * SHORTEST, z - uz * SHORTEST);
    p.splice(0, i, x, z);
    return hit;
  }
  return null;
}

/** Sestaví můstek, nebo vrátí null, když cesta k pontonu nevede (oba konce na souši, voda daleko). */
export function planGangway(it: GangwayRoute, halfWidth: number, site: GangwaySite): Gangway | null {
  let p = Array.from(it.p);
  const last = p.length - 2;
  if (last < 2) return null;
  const dry = [site.bank(p[0], p[1]), site.bank(p[last], p[last + 1])];
  if (dry[0] && dry[1]) return null;
  const level = site.level(p[0], p[1]) ?? site.level(p[last], p[last + 1]);
  if (level === undefined) return null;
  const from = bankDistance(p[0], p[1], site) <= bankDistance(p[last], p[last + 1], site) ? 0 : 1;
  if (from === 1) p = Array.from({ length: p.length / 2 }, (_, i) => [p[last - 2 * i], p[last - 2 * i + 1]]).flat();
  const join = (x: number, z: number, ix: number, iz: number) => {
    const l = Math.hypot(x - ix, z - iz) || 1, ux = (x - ix) / l, uz = (z - iz) / l;
    // Mělký břeh bez zřetelné hrany: můstek dojde do nejdelšího navázání a skončí nízko nad vodou.
    return shore(x, z, ux, uz, site) ?? { x: x + ux * BANK_REACH, z: z + uz * BANK_REACH, d: BANK_REACH };
  };
  const landHeight = (x: number, z: number) => Math.max(site.ground(x, z), level + 0.1) + 0.15;
  const across = BANK_TO_BANK.has(it.id);
  // Lávka mezi dvěma břehy začíná na břehu, hrana nábřeží na druhém konci ji nesmí uříznout.
  const quay = across ? null : cutAtQuay(p, site);
  if (!quay) {
    const start = join(p[0], p[1], p[2], p[3]);
    if (start.d > 0) p.unshift(start.x, start.z);
  }
  let endWall = false;
  if (across) {
    const n = p.length, l = Math.hypot(p[n - 2] - p[n - 4], p[n - 1] - p[n - 3]) || 1;
    const ux = (p[n - 2] - p[n - 4]) / l, uz = (p[n - 1] - p[n - 3]) / l;
    const wall = site.quay?.(p[n - 4], p[n - 3], p[n - 2] + ux * BANK_REACH, p[n - 1] + uz * BANK_REACH);
    if (wall?.wall) {
      // Lávka pod korunou zdi nesmí projít skrz kamenné nábřeží; končí v okraji spodní kamenné podesty na líci zdi.
      const back = JANACKOVO_BRIDGE_BACK / Math.max(0.5, wall.cross ?? 1);
      const d = wall.t * (l + BANK_REACH) - back;
      p.splice(n - 2, 2, p[n - 4] + ux * d, p[n - 3] + uz * d);
      endWall = true;
    } else {
      const end = shore(p[n - 2], p[n - 1], ux, uz, site);
      if (end && end.d > 0) p.push(end.x, end.z);
    }
  }
  const n = p.length;
  const exit = across && !endWall ? landHeight(p[n - 2], p[n - 1]) : floatingDeckHeight(level);
  if (quay && !AT_SHIP.has(it.id)) {
    // Ke koruně vysoké zdi by krátký můstek stoupal příliš prudce: ponton leží o kousek dál od ní.
    const more = Math.min(LONGER, (quay.y - exit) / GANGWAY_SLOPE - routeLength(p));
    const l = Math.hypot(p[n - 2] - p[n - 4], p[n - 1] - p[n - 3]) || 1;
    if (more > 0) { p[n - 2] += (p[n - 2] - p[n - 4]) / l * more; p[n - 1] += (p[n - 1] - p[n - 3]) / l * more; }
  }
  const x = p[n - 2], z = p[n - 1], total = routeLength(p);
  const entrance = quay ? Math.min(quay.y, exit + GANGWAY_SLOPE * total) : landHeight(p[0], p[1]);
  const heights = [entrance];
  for (let i = 2, s = 0; i < n; i += 2) {
    s += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]);
    heights.push(entrance + (exit - entrance) * s / total);
  }
  let pontoon: DeckSeg | null = null;
  if (!across && !AT_SHIP.has(it.id)) {
    const l = Math.hypot(x - p[n - 4], z - p[n - 3]) || 1, ux = (x - p[n - 4]) / l, uz = (z - p[n - 3]) / l;
    const hw = halfWidth + PONTOON_MARGIN;
    const clear = [-hw, 0, hw].every(o => [0, PONTOON_LENGTH].every(d =>
      !site.fairway(x + ux * d + uz * o, z + uz * d - ux * o)));
    if (clear) pontoon = { ax: x, az: z, bx: x + ux * PONTOON_LENGTH, bz: z + uz * PONTOON_LENGTH, ha: exit, hb: exit, hw };
  }
  return { p, heights, pontoon, atQuay: !!quay, atWall: quay?.wall ? quay.cross ?? 1 : 0 };
}

/**
 * Naplánuje všechny můstky; klíč je pořadí cesty. Dva navazující díly (břeh → lávka → lávka → plošina) spojí do jedné
 * osy a druhý díl vrátí ve `skip`. Můstek musí mít volné konce mimo ostatní mostovky.
 */
export function planGangways<T extends GangwayRoute & { w: number }>(items: readonly T[], endKey: (x: number, z: number) => string,
  endCount: ReadonlyMap<string, number>, touches: (it: T, x: number, z: number) => boolean, site: GangwaySite,
): { plans: Map<number, Gangway>; skip: Set<number> } {
  const plans = new Map<number, Gangway>(), skip = new Set<number>();
  const ends = (it: T): [number, number][] => [[it.p[0], it.p[1]], [it.p[it.p.length - 2], it.p[it.p.length - 1]]];
  const free = (it: T) => ends(it).map(([x, z]) => endCount.get(endKey(x, z)) === 1 && !touches(it, x, z));
  const points = (p: ArrayLike<number>, flip: boolean) => {
    const list = Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);
    return flip ? list.reverse() : list;
  };
  const candidates = items.map((it, way) => ({ it, way })).filter(({ it }) => mayBeGangway(it));
  for (const { it, way } of candidates) {
    if (skip.has(way)) continue;
    const open = free(it);
    if (!open[0] && !open[1]) continue;
    let route: T = it, joined = -1;
    if (!open[0] || !open[1]) {
      const side = open[0] ? 1 : 0, key = endKey(...ends(it)[side]);
      const next = endCount.get(key) === 2 ? candidates.find(c => c.way !== way && !plans.has(c.way) &&
        ends(c.it).some(end => endKey(...end) === key)) : undefined;
      if (!next || routeLength(it.p) + routeLength(next.it.p) > GANGWAY_LENGTH) continue;
      const at = endKey(...ends(next.it)[0]) === key ? 0 : 1;
      if (!free(next.it)[1 - at]) continue;
      route = { ...it, p: [...points(it.p, side === 0), ...points(next.it.p, at === 1).slice(1)].flat() };
      joined = next.way;
    }
    const plan = planGangway(route, it.w / 2, site);
    if (!plan) continue;
    plans.set(way, plan);
    if (joined >= 0) skip.add(joined);
  }
  return { plans, skip };
}
