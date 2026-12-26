// Dolní ústí Letenského tunelu. Nábřeží před ním je podle ČÚZK DMR 5G (5 m) rovné, kolem 12 m nad hladinou, a za průčelím
// začíná strmá stráň. Vyhlazení a mřížka 10 m v terrain.bin z nich dělají souvislý svah: podlaha ústí v roads.bin vyšla
// na 17,2 m a vozovka k ní stoupala až o 50 %. Opravuje se při načtení, vydaná data zůstávají beze změny.
import type { TerrainData } from '../data/types';
import type { RoadGraphData } from '../data/roadCodec.mjs';

export const LETNA_TUBE = 28273612;
/** Začátek zářezu na Letné. Při kratším příjezdu vyčnívá vrchol klenby nad chodník před příčnou ulicí. */
export const LETNA_LEAD = { length: 56, from: 41.8, grade: -0.085 } as const;
/** podlaha ústí nad herním nulovým bodem (m); DMR 5G má 4–8 m před průčelím 12,2 až 12,3 */
export const LETNA_PORTAL_Y = 12.2;

/**
 * Uzly výškové mřížky před průčelím a těsně za ním: rovné jsou všechny buňky pod vozovkou až k portálu. Uzel vlevo od nich
 * klesá jen zčásti; bez něj trojúhelníky sousední buňky tvořily ve svahu žlab hluboký až 5 m.
 */
const FLAT = [
  { z: -900, x0: 370, x1: 400, y: LETNA_PORTAL_Y },
  { z: -910, x0: 370, x1: 390, y: LETNA_PORTAL_Y },
  { z: -910, x0: 360, x1: 360, y: 21 },
] as const;

/** Volá se před vytvořením workeru, výšku tak dostane povrch, kolize i silnice. */
export function fitLetnaPortalTerrain({ x0, z0, cell, nx, heights }: TerrainData): void {
  for (const row of FLAT) for (let x = row.x0; x <= row.x1; x += cell) {
    const i = Math.round((row.z - z0) / cell) * nx + Math.round((x - x0) / cell);
    heights[i] = Math.min(heights[i], row.y);
  }
}

/** Niveleta trouby končí na stejné výšce a vodorovně navazuje na nábřeží. */
export function fitLetnaTunnel(graph: RoadGraphData): void {
  const spans = [...graph.tunnels?.values() ?? []].filter((s) => s.tube === LETNA_TUBE).sort((a, b) => a.s0 - b.s0);
  const last = spans.at(-1);
  if (!last) return;
  spans[0].y0 = LETNA_LEAD.from + LETNA_LEAD.length * LETNA_LEAD.grade; spans[0].g0 = LETNA_LEAD.grade;
  last.y1 = LETNA_PORTAL_Y; last.g1 = 0;
}

/**
 * Cyklostezka nad průčelím (OSM 1025620292) vede 10 m za ním. Snížené uzly mřížky by ji stáhly o 6 m a posun jen dotčených
 * bodů do svahu udělal hrb a prohlubeň. Sedm bodů [x, z, nové x, nové z] proto sleduje svah tak, jak ho terén opravdu
 * kreslí (po trojúhelnících), se zlomy do 25°. Od původní trasy leží nejvýš 5 m.
 */
const PATH = [
  [341.9, -902.2, 346.9, -903.9], [347.9, -904.2, 352.6, -907.1], [355.9, -907.7, 356.9, -912.8], [362.5, -911.3, 363.5, -916.7],
  [371.6, -914, 369.7, -918], [381.9, -916, 380.2, -919], [397.8, -917.5, 397.2, -920],
] as const;

/** Souřadnice [x, z, …] linie z dlaždice nebo tvary hran grafu, na místě. Opakované volání nic nezmění. */
export function shiftLetnaPath(p: { length: number; [i: number]: number }): void {
  for (let i = 0; i + 1 < p.length; i += 2) {
    if (p[i] < 341 || p[i] > 398.3 || p[i + 1] > -902 || p[i + 1] < -918) continue;
    const to = PATH.find(([x, z]) => Math.abs(p[i] - x) < 0.06 && Math.abs(p[i + 1] - z) < 0.06);
    if (to) { p[i] = to[2]; p[i + 1] = to[3]; }
  }
}

/** Totéž v grafu chodců i s délkami dotčených hran, které dekodér spočítal z původních tvarů. */
export function fitLetnaPathGraph({ nodes, edges, shape }: RoadGraphData): void {
  const before = shape.slice();
  shiftLetnaPath(shape);
  for (let e = 0; e < edges.a.length; e++) {
    const k0 = edges.shapeStart[e], k1 = edges.shapeStart[e + 1];
    let moved = false;
    for (let k = k0; k < k1; k++) moved ||= shape[k * 2] !== before[k * 2] || shape[k * 2 + 1] !== before[k * 2 + 1];
    if (!moved) continue;
    let x = nodes.x[edges.a[e]], z = nodes.z[edges.a[e]], len = 0;
    for (let k = k0; k <= k1; k++) {
      const nx = k < k1 ? shape[k * 2] : nodes.x[edges.b[e]], nz = k < k1 ? shape[k * 2 + 1] : nodes.z[edges.b[e]];
      len += Math.hypot(nx - x, nz - z); x = nx; z = nz;
    }
    edges.len[e] = len;
  }
}

export function fitLetnaTile(tile: { tx: number; tz: number; roads: readonly { id: number; p: { length: number; [i: number]: number } }[] }): void {
  if (tile.tx === 0 && tile.tz === -2) for (const r of tile.roads) if (r.id === 1025620292) shiftLetnaPath(r.p);
}

/**
 * Půdorys, kam za průčelí nesmí zasáhnout malovaná vozovka: zakulacený konec silnice s krajnicí by přesáhl 7 m do trávy
 * na zásypu. [x, z, …], přední hrana leží v průčelí.
 */
export const LETNA_GRASS = [375.5, -904.6, 373.9, -913.4, 388.7, -916.1, 390.3, -907.3] as const;
