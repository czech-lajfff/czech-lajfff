// Ústí Strahovského tunelu a Mrázovky. Uzel, kde v OSM začíná tunel, leží na hraně svahu: mřížka 10 m v terrain.bin
// z kolmé zdi dělá svah a silnice před ústím po něm stoupala až o 9 m (Malovanka 85,4 → 94,2 m na 20 m). Vozovka proto
// vede v zářezu už od místa, kde je ještě ve skutečné výšce; tam převezme i příčný sklon silnice a do ústí se srovná. Terén mimo zářez, ulice a cesty nad tunelem se nemění.
import { onMalovankaPlate } from './malovankaPlates';
import { setPortalLead, type BoreFlare } from './tunnels';
import type { RoadGraph } from './RoadGraph';
import type { TerrainData } from '../data/types';

export interface RingPortal {
  tube: number;
  /** 0 = začátek trouby ve směru OSM, 1 = konec */
  end: 0 | 1;
  /** uzel ústí a směr dovnitř */
  x: number; z: number; dx: number; dz: number;
  /** délka zářezu před ústím (m), výška vozovky na jeho začátku a v ústí */
  lead: number; from: number; y: number;
  /** nadloží nad skutečným tvarem klenby, když nad ústím těsně vede cesta (m) */
  cover?: number;
  /** o kolik je zářez užší vlevo (kladné) nebo vpravo (záporné) při pohledu dovnitř, aby se vedle vešla rampa (m) */
  trim?: number;
  /** rozšíření ústí na straně, kde se do trouby vlévá sjezd */
  flare?: BoreFlare;
}

export const RING_PORTALS: readonly RingPortal[] = [
  // Malovanka
  { tube: 4700781, end: 0, x: -2889.4, z: 99, dx: 0.05, dz: 1, lead: 26, from: 85.75, y: 85.7 },
  { tube: 8111350, end: 1, x: -2876.3, z: 96.3, dx: 0.07, dz: 1, lead: 26, from: 85.15, y: 85.3 },
  // Smíchov
  { tube: 4700781, end: 1, x: -1674, z: 1621, dx: -0.52, dz: -0.85, lead: 12, from: 25.7, y: 25.5 },
  { tube: 8111350, end: 0, x: -1655.4, z: 1620, dx: -0.52, dz: -0.86, lead: 12, from: 25.8, y: 25.6 },
  // Mrázovka, severní ústí: silnice sem vede po mostě, konec mostovky viz `ringDeckY`
  { tube: 792303863, end: 0, x: -1661.2, z: 1818.8, dx: -0.23, dz: 0.97, lead: 12, from: 18.64, y: 17.68, cover: 0.12,
    // sjezd 51209632 (vlastní krátký tunel OSM 792303864, v grafu chybí) se do trouby vlévá zprava asi 6 m vedle osy
    flare: { side: -1, width: 3.5, length: 19 } },
  { tube: 863265332, end: 1, x: -1640.2, z: 1822.4, dx: -0.14, dz: 0.99, lead: 12, from: 16.06, y: 15.1, cover: 0.12 },
  // Radlická
  { tube: 792303863, end: 1, x: -1096.1, z: 2864.8, dx: -0.16, dz: -0.99, lead: 36, from: 15.86, y: 13.05, trim: 0.8 },
  { tube: 863265332, end: 0, x: -1086.9, z: 2854.6, dx: -0.16, dz: -0.99, lead: 40, from: 15.2, y: 12 },
];

/** Mosty k severnímu ústí Mrázovky (oba směry a sjezd): id cesty OSM a trouba, do které vedou. */
const DECK_TUBES = new Map([[1331094278, 792303863], [51209632, 792303863], [4700780, 863265332]]);
export const isMrazovkaDeck = (way: number): boolean => DECK_TUBES.has(way);
/** Tloušťka jejich desky (m) z modelu Mosty 3D IPR Praha, viz docs/visuals/podjezdy-mrazovka.md. */
export const ringDeckSlab = (way: number): number | undefined => DECK_TUBES.has(way) ? (way === 4700780 ? 1 : 0.5) : MALOVANKA_DECKS.has(way) ? MALOVANKA_THICKNESS : undefined;
/** Úsek mostu u ústí (m), kde se hledá přechod do klesání. */
export const RING_DECK_RANGE = 42;
/**
 * Mostovka vedoucí do tunelu: `y` je výška, kterou by měla jinak. DMR má u jejího konce svah nad ústím, končila by tedy
 * v úrovni pěší cesty, která tunel přechází. V posledních asi 25 m proto plynule přejde do klesání zářezu; dál od ústí
 * zůstává vysoko nad ulicí a chodníkem, které mosty podcházejí.
 */
export function ringDeckY(way: number, x: number, z: number, y: number): number {
  const p = RING_PORTALS.find((q) => q.tube === DECK_TUBES.get(way) && q.cover !== undefined);
  if (!p) return y;
  const s = ((x - p.x) * p.dx + (z - p.z) * p.dz) / Math.hypot(p.dx, p.dz);
  const line = p.y + (p.y - p.from) * s / p.lead, round = Math.max(0, 0.4 - Math.abs(y - line));
  return Math.min(y, line) - round * round / 1.6;
}
/** Konec mostu v ústí tunelu (0 = začátek linie, 1 = konec). */
export const ringDeckEnd = (way: number): 0 | 1 | undefined => DECK_TUBES.has(way) ? (way === 4700780 ? 0 : 1) : undefined;

/** Svah DMR nad posledními metry sjezdu vedle ústí: výřez [ax, az, bx, bz, r, přesahy, výška vozovky a, b]. */
export const RING_RAMP_CUTS: readonly number[][] = [[-1667, 1806, -1667, 1817, 3.6, 0, 0, 18.65, 17.72]];
/** Vjezd 386304552 z ulice pod mosty k technickému zázemí tunelu: v mřížce 10 m by vedl po svahu mezi rampami, končí proto u paty zdi. */
const RING_DRIVEWAY = { id: 386304552, tx: -4, tz: 3, length: 3 };
interface RingRoad { id: number; p: ArrayLike<number>; bridge?: 1; plate?: 1 }
export function fitRingTile(tile: { tx: number; tz: number; roads: RingRoad[]; buildings?: { id: number; h: number }[] }): void {
  if (tile.tx === -6 && tile.tz === 0) tile.buildings?.forEach(fitMalovankaBuilding);
  if (tile.tx === -6 && (tile.tz === 0 || tile.tz === -1)) tile.roads = tile.roads.flatMap(splitAtMalovankaSlab);
  if (tile.tx !== RING_DRIVEWAY.tx || tile.tz !== RING_DRIVEWAY.tz) return;
  for (const r of tile.roads) {
    const { id, p } = r;
    if (id !== RING_DRIVEWAY.id || p.length !== 4) continue;
    const l = Math.hypot(p[2] - p[0], p[3] - p[1]), k = RING_DRIVEWAY.length / l;
    if (k < 1) r.p = Float32Array.of(p[0], p[1], p[0] + (p[2] - p[0]) * k, p[1] + (p[3] - p[1]) * k);
  }
}

/**
 * Středisko Malovanka (OSM 166374983) nad ústím Strahovského tunelu: tři podlaží jsou zapuštěná do svahu a nad horní
 * terén vystupuje jediné. OSM má výšku 1 m, náhradní odhad z dat 21,6 m se počítal od nejvyššího místa pod domem.
 */
export const MALOVANKA_BUILDING = 166374983;
export function fitMalovankaBuilding<T extends { id: number; h: number }>(b: T): T {
  if (b.id === MALOVANKA_BUILDING) b.h = 4.5;
  return b;
}

/** Trouby okruhu; druhá trouba začíná na Malovance samostatným úsekem OSM. */
export const isRingTube = (id: number): boolean => id === 366668408 || RING_PORTALS.some((p) => p.tube === id);

/** obdélník kolem všech sjezdů; mimo něj se `rampFloorAt` nemusí ptát na výšku terénu */
const RAMP_BOX = RING_RAMP_CUTS.reduce((b, [ax, az, bx, bz, r]) => [
  Math.min(b[0], ax - r, bx - r), Math.min(b[1], az - r, bz - r), Math.max(b[2], ax + r, bx + r), Math.max(b[3], az + r, bz + r),
], [Infinity, Infinity, -Infinity, -Infinity]);
export const inRampArea = (x: number, z: number) => x >= RAMP_BOX[0] && z >= RAMP_BOX[1] && x <= RAMP_BOX[2] && z <= RAMP_BOX[3];

/** Podlaha zářezu rampy, kde by jinak kolize vedly po odříznutém svahu (`ground` = výška terénu). */
export function rampFloorAt(x: number, z: number, ground: number): number | undefined {
  for (const [ax, az, bx, bz, r, , , ya, yb] of RING_RAMP_CUTS) {
    const len = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / len, uz = (bz - az) / len, s = (x - ax) * ux + (z - az) * uz;
    if (s < 0 || s > len || Math.abs((x - ax) * uz - (z - az) * ux) > r) continue;
    const y = ya + (yb - ya) * s / len;
    if (y < ground) return y;
  }
}

/**
 * Terén pod mosty k Mrázovce podle DMR 5G ČÚZK s krokem 5 m [x, z, výška]. Vyhlazená mřížka 10 m tam zvedla ulici
 * a chodník pod mosty až o 1,5 m k patě svahu. Uzel −1650, 1810 je ještě o 1 m níž, aby na podmínky DMR vyšel chodník
 * mezi uzly. Zdroj a výšky mostovek: docs/visuals/podjezdy-mrazovka.md.
 */
export const RING_UNDERPASS: readonly (readonly [number, number, number])[] = [
  [-1680, 1800, 12.1], [-1670, 1800, 13.1], [-1660, 1800, 13.2], [-1650, 1800, 11.7], [-1640, 1800, 11.6], [-1630, 1800, 12.1],
  [-1680, 1810, 13.9], [-1650, 1810, 14.2], [-1640, 1810, 12], [-1630, 1810, 11.8],
];

/**
 * Okruh a sjezdy pod mosty na Malovance [x, z, výška] podle DMR 5G ČÚZK s krokem 5 m. Mřížka 10 m tam spojila zářez
 * s plochou nad ním: vozovka stoupala z 86 až na 94 m, těsně pod mostovky. Krajní uzly u konců mostů jsou naopak výš.
 * Zdroj a měření: docs/visuals/podjezdy-malovanka.md.
 */
export const MALOVANKA_UNDERPASS: readonly (readonly [number, number, number])[] = [
  // řádky po 10 m od z = −60 do 80, sloupce od x = −2900 do −2840
  [-2860, -60, 84.2],
  [-2860, -50, 84], [-2850, -50, 88.4],
  [-2880, -40, 83.3], [-2870, -40, 83.5], [-2860, -40, 83.6], [-2850, -40, 88.4], [-2840, -40, 88.3],
  [-2900, -30, 85.6], [-2890, -30, 84.3], [-2880, -30, 84.1], [-2870, -30, 84], [-2860, -30, 87.8], [-2850, -30, 88.9],
  [-2900, -20, 86], [-2890, -20, 84.4], [-2880, -20, 84.2], [-2870, -20, 84.6], [-2860, -20, 89.5], [-2850, -20, 89.2],
  [-2900, -10, 86], [-2890, -10, 84.4], [-2880, -10, 84.2], [-2870, -10, 84.8], [-2860, -10, 89.8], [-2850, -10, 87.6], [-2840, -10, 87.1], [-2830, -10, 88.6],
  [-2900, 0, 86], [-2890, 0, 84.4], [-2880, 0, 84.2], [-2870, 0, 85], [-2860, 0, 87.2], [-2850, 0, 86], [-2840, 0, 87.6],
  [-2900, 10, 86.2], [-2890, 10, 84.6], [-2880, 10, 84.4], [-2870, 10, 85], [-2860, 10, 87], [-2850, 10, 87.2], [-2840, 10, 92],
  [-2900, 20, 86.4], [-2890, 20, 84.8], [-2880, 20, 84.6], [-2870, 20, 85], [-2860, 20, 87], [-2850, 20, 88],
  [-2900, 30, 86.4], [-2890, 30, 85], [-2880, 30, 84.8], [-2870, 30, 85.4], [-2860, 30, 86.6], [-2850, 30, 94],
  [-2900, 40, 86], [-2890, 40, 85.2], [-2880, 40, 84.9], [-2870, 40, 85.4], [-2860, 40, 87.2], [-2850, 40, 97.4],
  // vozovky před ústími: v mřížce ležely na úpatí obou svahů a stoupaly ke krajům až o 4,7 m, dál navazují zářezy z RING_PORTALS
  [-2900, 50, 85.8], [-2890, 50, 85.4], [-2880, 50, 85], [-2870, 50, 85.3], [-2860, 50, 88],
  [-2900, 60, 85.8], [-2890, 60, 85.5], [-2880, 60, 85.05], [-2870, 60, 85.3], [-2860, 60, 90],
  [-2900, 70, 85.8], [-2890, 70, 85.65], [-2880, 70, 85.1], [-2870, 70, 85.3],
  [-2900, 80, 85.8], [-2890, 80, 85.7], [-2880, 80, 85.1], [-2870, 80, 85.3],
];
/**
 * Mosty nad okruhem na Malovance: o kolik se na začátku a na konci protáhnou, aby končily až na rostlém terénu, a vzepětí (m).
 * Oba konce navazují na zem nebo na uvedenou výšku, mezi nimi je mostovka plynulá.
 */
const MALOVANKA_DECKS = new Map<number, readonly [start: number, end: number, crown: number, from?: number, to?: number]>([
  [52069165, [10, 0, 0.2, undefined, 94.6]], [30029792, [10, 3, 0.2, undefined, 96.05]], [913425026, [2, 8, 0.2, 96.72]], // Parléřova a chodníky vedle ní
  [60808017, [9, 7, 0.3]], [867873146, [-1.5, 9, 0.3, 90.08]], [179961758, [8, 5, 0.5, undefined, 88.95]], [39869547, [12, 8, 1, 88.7]], // Patočkova a rampy
  [135746862, [-3.2, 0, 0, 94.55, 90.08]], [902428618, [0, 3.2, 0, 94.5, 94.5]], [30029794, [0, 0, 0, undefined, 95]], // lávky
  [902428644, [0, 0, 0, 95, 95.1]], // deska na opěrné zdi, na východě jsou MALOVANKA_PLATES
]);
/** Lávka 135746862 končí schody (OSM 135746864) dolů na pás mezi okruhem a rampou, kreslí se jako jejich pokračování. */
const MALOVANKA_STEPS = { way: 135746862, p: [-2866.6, -0.5, -2867, -3.4, -2866.7, -5.4] };
/** Chodník 902428644 a 30029795 nad zářezem na západě: od rampy ho dělí jen zeď, v mřížce 10 m je tu svah. `like` = most, po kterém díl převezme šířku a povrch. */
export const MALOVANKA_SLABS = [
  { id: 902428644, like: 913425026, p: [-2907.3, 23, -2906.9, 27.7, -2907, 30.2, -2908.3, 32.7, -2910, 34] },
];
/** Chodník 867873149 leží celý na mostovce Parléřovy (z OSM 11,2 m, deska sahá do 13 m), vlastní desku proto nemá. */
export const MALOVANKA_MERGED = 867873149;
/** Cesty, které v OSM nejsou mostem, na Malovance ale celé nebo zčásti leží na desce. */
const MALOVANKA_ON_SLAB = new Set([8069390, 868041059, 913425027, 902428642, 902428644, 902678822, 30029793, 30029795, 867873144, 867873150, 867873157, 867873158, 867873162, 1435930068, 1489075865,
  132375789, 261084124, 902679299, 566457575, 902678824, 1359848309, 1359848311, 1359848312, 1359848313, 1416949441, 1416949442]);
/** Leží bod na desce u okruhu na Malovance? Výška tam patří desce, terén je o několik metrů níž. */
export function onMalovankaSlab(x: number, z: number): boolean {
  if (onMalovankaPlate(x, z)) return true;
  if (x < -2915 || x > -2900 || z < 20 || z > 36) return false;
  const inside = (p: readonly number[], hw: number) => {
    for (let i = 0; i + 3 < p.length; i += 2) {
      const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1], q = ((x - p[i]) * dx + (z - p[i + 1]) * dz) / (dx * dx + dz * dz);
      if ((q < 0 && i === 0) || (q > 1 && i + 4 >= p.length)) continue;
      const t = Math.max(0, Math.min(1, q));
      if (Math.hypot(x - p[i] - dx * t, z - p[i + 1] - dz * t) <= hw) return true;
    }
    return false;
  };
  return MALOVANKA_SLABS.some((s) => inside(s.p, 1.55));
}
/** Úsek cesty na desce se chová jako most: povrch kreslí deska a chodci po ní jdou nahoře, ne po terénu pod ní. */
function splitAtMalovankaSlab<R extends RingRoad>(r: R): R[] {
  if (r.bridge || !MALOVANKA_ON_SLAB.has(r.id)) return [r];
  const { p } = r, runs: { on: boolean; p: number[] }[] = [];
  for (let i = 0; i + 3 < p.length; i += 2) {
    const n = Math.max(1, Math.ceil(Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]) / 0.5));
    const at = (k: number): [number, number] => [p[i] + (p[i + 2] - p[i]) * k / n, p[i + 1] + (p[i + 3] - p[i + 1]) * k / n];
    for (let k = 0; k < n; k++) {
      const on = onMalovankaSlab(...at(k + 0.5)), last = runs[runs.length - 1];
      if (!last || last.on !== on) runs.push({ on, p: [...at(k), ...at(k + 1)] });
      // uvnitř přímého úseku stačí posunout konec
      else if (k) last.p.splice(-2, 2, ...at(k + 1));
      else last.p.push(...at(k + 1));
    }
  }
  return runs.map(({ on, p }) => {
    const part = { ...r, p: Float32Array.from(p) };
    if (on) part.bridge = 1;
    if (on && onMalovankaPlate((p[0] + p[2]) / 2, (p[1] + p[3]) / 2)) part.plate = 1;
    return part;
  });
}
/** Tloušťka desky mostů na Malovance (m), odhad podle běžných trámových mostů. */
const MALOVANKA_THICKNESS = 0.6;
/** Mosty a desky na Malovance: navazují jedna na druhou i na ulici, zábradlí proto patří jen k hraně nad volnou hloubkou. */
export const isMalovankaDeck = (way: number): boolean => MALOVANKA_DECKS.has(way);
/** Osa mostu na Malovance protažená na rostlý terén, u ostatních undefined. */
export function malovankaDeckAxis(way: number, p: ArrayLike<number>): number[] | undefined {
  const d = MALOVANKA_DECKS.get(way);
  if (!d) return;
  const out = Array.from(p), n = p.length;
  const grow = (i: number, j: number, by: number): [number, number] => {
    const l = Math.hypot(p[i] - p[j], p[i + 1] - p[j + 1]) || 1;
    return [p[i] + (p[i] - p[j]) / l * by, p[i + 1] + (p[i + 1] - p[j + 1]) / l * by];
  };
  if (way === MALOVANKA_STEPS.way) out.push(...MALOVANKA_STEPS.p);
  if (d[1]) out.push(...grow(n - 2, n - 4, d[1]));
  if (d[0] > 0) out.unshift(...grow(0, 2, d[0]));
  // záporné protažení: most začíná až na hraně plochy, body před ní odpadnou
  for (let rest = -d[0]; rest > 0;) {
    const l = Math.hypot(out[2] - out[0], out[3] - out[1]);
    if (l <= rest && out.length > 4) { out.splice(0, 2); rest -= l; continue; }
    out.splice(0, 2, out[0] + (out[2] - out[0]) * rest / l, out[1] + (out[3] - out[1]) * rest / l);
    break;
  }
  return out;
}
/** Výšky téže mostovky: mezi oběma konci rovně s mírným vzepětím. */
export function malovankaDeckHeights(way: number, cum: readonly number[], first: number, last: number): number[] | undefined {
  const d = MALOVANKA_DECKS.get(way), length = cum[cum.length - 1];
  if (d) { first = d[3] ?? first; last = d[4] ?? last; }
  if (way === MALOVANKA_STEPS.way) {
    const q = MALOVANKA_STEPS.p;
    let steps = 2.8; // od konce lávky k prvnímu bodu schodů
    for (let i = 2; i < q.length; i += 2) steps += Math.hypot(q[i] - q[i - 2], q[i + 1] - q[i - 1]);
    return cum.map((s) => first + (last - first) * Math.max(0, 1 - (length - s) / steps));
  }
  return d && cum.map((s) => first + (last - first) * s / length + d[2] * 4 * (s / length) * (1 - s / length));
}

/** Volá se před vytvořením workeru, výšku tak dostane povrch, kolize i silnice. Uzly u Mrázovky jen snižuje. */
export function fitRingUnderpass({ x0, z0, cell, nx, heights }: TerrainData): void {
  for (const [x, z, y] of RING_UNDERPASS) {
    const k = Math.round((z - z0) / cell) * nx + Math.round((x - x0) / cell);
    heights[k] = Math.min(heights[k], y);
  }
  for (const [x, z, y] of MALOVANKA_UNDERPASS) heights[Math.round((z - z0) / cell) * nx + Math.round((x - x0) / cell)] = y;
}

/** Výšky ústí v grafu a zářezy před nimi. Volá se na hlavním vlákně před stavbou trub, opakování nic nezmění. */
export function fitRingTunnels(graph: RoadGraph): void {
  for (const p of RING_PORTALS) {
    const spans = [...graph.d.tunnels?.values() ?? []].filter((s) => s.tube === p.tube).sort((a, b) => a.s0 - b.s0);
    const span = p.end ? spans.at(-1) : spans[0];
    if (!span) continue;
    const grade = (p.y - p.from) / p.lead;
    if (p.end) { span.y1 = p.y; span.g1 = -grade; } else { span.y0 = p.y; span.g0 = grade; }
    setPortalLead(graph, p.tube, p.end, p.lead, p.from, p);
  }
}
