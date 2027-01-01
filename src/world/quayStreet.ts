// Kde za nábřežní zdí končí koruna a začíná ulice. Koruna má pevnou šířku, vozovka a koleje ale vedou ke zdi pokaždé
// jinak blízko; bez toho by dlažba překryla jízdní pruh nebo se zařízla do kolejí.
import type { TileData } from '../data/types';
import type { Vertex } from './promenades';

/** kudy se jezdí: úsečky [ax, az, bx, bz, polovina šířky] */
export type StreetLines = Float32Array;

const WALKED = new Set(['footway', 'path', 'steps', 'cycleway', 'pedestrian', 'corridor', 'bridleway', 'platform']);
/** polovina pásu jedné koleje (m) */
const TRACK = 1.4;
/** nejdál, kam koruna k ulici sahá, a nejmenší šířka za lícem, aby se vešlo zábradlí (m) */
const REACH = 11, LEAST = 0.6;
/** nejširší vozovka ještě dosáhne ke koruně z této vzdálenosti od líce (m) */
const NEAR = 30;

export function streetLines({ roads = [], rails = [] }: Partial<Pick<TileData, 'roads' | 'rails'>>): StreetLines {
  const out: number[] = [];
  const add = (p: ArrayLike<number>, half: number) => { for (let i = 0; i + 3 < p.length; i += 2) out.push(p[i], p[i + 1], p[i + 2], p[i + 3], half); };
  for (const r of roads) if (!r.bridge && !r.tunnel && !WALKED.has(r.t)) add(r.p, r.w / 2);
  for (const r of rails) if (!r.bridge && !r.tunnel && (r.t === 'tram' || r.t === 'rail')) add(r.p, TRACK);
  return Float32Array.from(out);
}

/** Jen úsečky, které mohou zasáhnout korunu mezi `a` a `b`; `front` = vzdálenost líce od břehu (šířka náplavky). */
export function linesNear(lines: Iterable<StreetLines>, a: Vertex, b: Vertex, front = 0): number[] {
  // normála je v ohybu delší než metr
  const reach = NEAR + front * 1.25;
  const x0 = (a.x < b.x ? a.x : b.x) - reach, x1 = (a.x > b.x ? a.x : b.x) + reach;
  const z0 = (a.z < b.z ? a.z : b.z) - reach, z1 = (a.z > b.z ? a.z : b.z) + reach;
  const out: number[] = [];
  for (const l of lines) for (let i = 0; i < l.length; i += 5) {
    const ax = l[i], az = l[i + 1], bx = l[i + 2], bz = l[i + 3];
    if ((ax > bx ? ax : bx) < x0 || (ax < bx ? ax : bx) > x1 || (az > bz ? az : bz) < z0 || (az < bz ? az : bz) > z1) continue;
    out.push(ax, az, bx, bz, l[i + 4]);
  }
  return out;
}

/** Rychlý test bez alokace, zda alespoň jedna úsečka zasahuje okolí koruny mezi `a` a `b`. */
export function hasLinesNear(lines: Iterable<StreetLines>, a: Vertex, b: Vertex, front = 0): boolean {
  const reach = NEAR + front * 1.25;
  const x0 = (a.x < b.x ? a.x : b.x) - reach, x1 = (a.x > b.x ? a.x : b.x) + reach;
  const z0 = (a.z < b.z ? a.z : b.z) - reach, z1 = (a.z > b.z ? a.z : b.z) + reach;
  for (const l of lines) for (let i = 0; i < l.length; i += 5) {
    const ax = l[i], az = l[i + 1], bx = l[i + 2], bz = l[i + 3];
    if ((ax > bx ? ax : bx) >= x0 && (ax < bx ? ax : bx) <= x1 && (az > bz ? az : bz) >= z0 && (az < bz ? az : bz) <= z1) return true;
  }
  return false;
}

/** Vzdálenost okraje nejbližší vozovky nebo koleje od břehu (podél normály); co vede před lícem nebo ke zdi kolmo, se nepočítá. */
export function streetEdge(v: Vertex, front: number, lines: ArrayLike<number>, reach = front + REACH + 4): number {
  let edge = Infinity;
  const vx = v.x, vz = v.z, nx = v.nx, nz = v.nz;
  const nLen = Math.max(1, Math.sqrt(nx * nx + nz * nz));
  for (let i = 0; i < lines.length; i += 5) {
    const ax = lines[i], az = lines[i + 1], dx = lines[i + 2] - ax, dz = lines[i + 3] - az;
    const invL2 = 1 / (dx * dx + dz * dz || 1), half = lines[i + 4];
    // nejbližší bod osy k bodu na normále na vzdálenosti `front`
    let x = vx + nx * front, z = vz + nz * front;
    let t = ((x - ax) * dx + (z - az) * dz) * invL2;
    if (t < 0) t = 0; else if (t > 1) t = 1;
    let qx = ax + dx * t, qz = az + dz * t;
    let ex = x - qx, ez = z - qz;
    const off = Math.sqrt(ex * ex + ez * ez);
    if (off < half) {
      if ((qx - vx) * nx + (qz - vz) * nz > front + 0.5 && front < edge) edge = front;
      continue;
    }
    // vzdálenost se po metru normály změní nejvýš o metr, krok proto okraj nepřeskočí
    const limit = edge < reach ? edge : reach;
    for (let d = front; d < limit;) {
      x = vx + nx * d; z = vz + nz * d;
      t = ((x - ax) * dx + (z - az) * dz) * invL2;
      if (t < 0) t = 0; else if (t > 1) t = 1;
      ex = x - (ax + dx * t); ez = z - (az + dz * t);
      const gap = Math.sqrt(ex * ex + ez * ez) - half;
      if (gap < 0.02) { edge = d; break; }
      const step = gap / nLen;
      d += step > 0.02 ? step : 0.02;
    }
  }
  return edge;
}

/**
 * Zadní hrana koruny: k okraji ulice, nikdy přes něj. Je-li ulice dál než obvyklá šířka `back`, koruna se k ní protáhne
 * jen tam, kde smí (`extend`), a kde se vozovka vzdaluje, vrátí se na obvyklou šířku pozvolna.
 */
export function streetBack(front: number, back: number, edge: number, extend: boolean): number {
  const far = front + REACH;
  if (edge < back || !extend) return Math.max(front + LEAST, Math.min(back, edge));
  return edge <= far ? edge : Math.max(back, far - (edge - far));
}


// Říční obrubník mezi Mánesem a nájezdem. Body [z, x] vycházejí ze západní
// hrany OSM 203160833 a 518100744. V rozšíření u zastávky se hrana zalamuje.
const MASARYK_KERB = [[1148, -505.42], [1157.1, -506.93], [1232.7, -519.65],
  [1236, -521.50], [1276.7, -528.46], [1286, -530.3]] as const;

/** Vzdálenost obrubníku podél normály břehu a váha přechodu na stávající konce. */
export function masarykSidewalk(v: Vertex): { kerb: number; blend: number } | null {
  const blend = Math.min(1, (v.z - 1149) / 6, (1283 - v.z) / 12);
  if (blend <= 0 || v.x < -558 || v.x > -515 || v.nx < 0.75) return null;
  for (let i = 1; i < MASARYK_KERB.length; i++) {
    const [az, ax] = MASARYK_KERB[i - 1], [bz, bx] = MASARYK_KERB[i];
    const slope = (bx - ax) / (bz - az);
    const kerb = (ax + slope * (v.z - az) - v.x) / (v.nx - slope * v.nz);
    const z = v.z + v.nz * kerb;
    if (z >= az && z <= bz) return { kerb, blend };
  }
  return null;
}

/** Ústí náplavky pod severním předmostím Jiráskova mostu. */
export const masarykBridgeWall = ({ x, z }: Pick<Vertex, 'x' | 'z'>) =>
  x > -555 && x < -541 && z >= 1264 && z <= 1288;

/**
 * Kontejnery z OSM (uzel 5390244770) na Masarykově nábřeží: zábradlí koruny tu vede asi 0,9 m blíž k ulici než ve skutečnosti,
 * takže by stály za ním. Řada se posune těsně před zábradlí, mimo trasu chodců u obrubníku. Upravuje jen načtená data.
 */
export function placeQuayRecycling(furn: Float32Array): void {
  for (let i = 0; i < furn.length; i += 4) {
    if (Math.hypot(furn[i] + 525.4, furn[i + 1] - 1235.8) < 0.1) furn[i] = -523.9;
    if (Math.hypot(furn[i] + 516.7, furn[i + 1] - 1190.7) < 0.1) furn[i] = -514.8;
  }
}

/**
 * Chodník (way 555781236) u Mánesova mostu přetíná v datech zalomené zábradlí koruny, chodci jím procházeli.
 * Dva body navíc ho drží na uliční straně. Upravuje jen načtená data.
 */
export function placeQuayPath(roads: { id?: number; p: ArrayLike<number> }[]): void {
  const road = roads.find((r) => r.id === 555781236);
  if (!road) return;
  const p = Array.from(road.p);
  for (let i = 0; i + 3 < p.length; i += 2) {
    if (Math.hypot(p[i] + 507.7, p[i + 1] - 1156.7) > 0.2 || Math.hypot(p[i + 2] + 505.8, p[i + 3] - 1142.6) > 0.2) continue;
    p.splice(i + 2, 0, -506.0, 1151.2, -505.7, 1148);
    road.p = Float32Array.from(p);
    return;
  }
}
