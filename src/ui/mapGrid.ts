/** Dlaždice kreslené mapy: měřítka po mocninách dvou, čistá logika bez DOM (#1348). */
export const TILE_PX = 512;
/** metrů na pixel = 2 ** úroveň; −1 = 0,5 m (domy v ulici), 4 = 16 m (celé město) */
export const MIN_LEVEL = -1;
export const MAX_LEVEL = 4;

export interface MapRect { minX: number; minZ: number; maxX: number; maxZ: number }
export interface TileId { level: number; i: number; j: number }

/** Úroveň pro měřítko v pixelech zařízení na metr; mapa se spíš zmenšuje, než aby se rozmazala. */
export function levelFor(pxPerMetre: number): number {
  return Math.max(MIN_LEVEL, Math.min(MAX_LEVEL, Math.floor(-Math.log2(pxPerMetre) + .35)));
}
export const tileMetres = (level: number): number => TILE_PX * 2 ** level;

export function tilesIn(view: MapRect, level: number, world: MapRect): TileId[] {
  const m = tileMetres(level), out: TileId[] = [];
  const x0 = Math.floor(Math.max(view.minX, world.minX) / m), x1 = Math.floor(Math.min(view.maxX, world.maxX - .01) / m);
  const z0 = Math.floor(Math.max(view.minZ, world.minZ) / m), z1 = Math.floor(Math.min(view.maxZ, world.maxZ - .01) / m);
  for (let j = z0; j <= z1; j++) for (let i = x0; i <= x1; i++) out.push({ level, i, j });
  // střed výřezu nejdřív: tam se hráč dívá
  const cx = (view.minX + view.maxX) / 2 / m - .5, cz = (view.minZ + view.maxZ) / 2 / m - .5;
  return out.sort((a, b) => Math.hypot(a.i - cx, a.j - cz) - Math.hypot(b.i - cx, b.j - cz));
}
export const tileKey = (theme: string, t: TileId): string => `${theme}/${t.level}/${t.i}/${t.j}`;
export const parentTile = (t: TileId): TileId => ({ level: t.level + 1, i: Math.floor(t.i / 2), j: Math.floor(t.j / 2) });

export interface MapView { x: number; z: number; zoom: number }
/** Bod světa `at`, který má zůstat pod kurzorem posunutým o `off` pixelů od středu. */
export interface MapAnchor { atX: number; atZ: number; offX: number; offY: number }

/** Krok plynulého přiblížení: měřítko se mění po násobcích, bod pod kurzorem drží na místě. */
export function easeView(v: MapView, to: MapView, anchor: MapAnchor | null, scaleAt: (zoom: number) => number, dt: number): boolean {
  const k = 1 - Math.exp(-Math.min(dt, .1) * 13);
  const near = Math.abs(Math.log(to.zoom / v.zoom)) < .004 && Math.hypot(to.x - v.x, to.z - v.z) * scaleAt(v.zoom) < .5;
  if (near) { Object.assign(v, to); return false; }
  v.zoom *= (to.zoom / v.zoom) ** k;
  if (anchor) {
    const s = scaleAt(v.zoom);
    v.x = anchor.atX - anchor.offX / s; v.z = anchor.atZ - anchor.offY / s;
  } else { v.x += (to.x - v.x) * k; v.z += (to.z - v.z) * k; }
  return true;
}

export interface LabelBox { x0: number; y0: number; x1: number; y1: number }
export const overlaps = (taken: readonly LabelBox[], b: LabelBox): boolean =>
  taken.some(t => b.x0 < t.x1 && b.x1 > t.x0 && b.y0 < t.y1 && b.y1 > t.y0);

/** Obsadí místo popisku; při překryvu s jiným vrátí false. */
export function placeLabel(taken: LabelBox[], b: LabelBox): boolean {
  if (overlaps(taken, b)) return false;
  taken.push(b);
  return true;
}

/** Posuny názvu čtvrti od jejího středu, od nejbližšího. */
const SHIFTS = [0, -18, 18, -32, 32, -46, 46].flatMap(dy => [0, -28, 28, -56, 56].map(dx => [dx, dy] as const))
  .sort((a, b) => Math.hypot(...a) - Math.hypot(...b));

/** Nejbližší místo mimo `taken`, které zakryje co nejméně `places`; null, když je všude obsazeno. `reach` = nejdelší posun v pixelech. */
export function quietSpot(b: LabelBox, taken: readonly LabelBox[], places: readonly LabelBox[], size = 1, reach = Infinity): LabelBox | null {
  let best: LabelBox | null = null, least = Infinity;
  for (const [dx, dy] of SHIFTS) {
    if (Math.hypot(dx, dy) * size > reach) break;
    const at = { x0: b.x0 + dx * size, x1: b.x1 + dx * size, y0: b.y0 + dy * size, y1: b.y1 + dy * size };
    if (overlaps(taken, at)) continue;
    const hits = places.filter(p => overlaps([p], at)).length;
    if (hits < least) { best = at; least = hits; }
    if (!hits) break;
  }
  return best;
}

/** Nejrovnější místo pro název délky `need` metrů podél lomené čáry; null, když se nevejde nebo by se lámal. */
export function labelSpot(p: ArrayLike<number>, need: number): { x: number; z: number; angle: number } | null {
  const n = p.length / 2, cum = [0];
  for (let i = 1; i < n; i++) cum.push(cum[i - 1] + Math.hypot(p[2 * i] - p[2 * i - 2], p[2 * i + 1] - p[2 * i - 1]));
  const len = cum[n - 1];
  if (len < need) return null;
  const at = (s: number): [number, number] => {
    let i = 1;
    while (i < n - 1 && cum[i] < s) i++;
    const f = (s - cum[i - 1]) / Math.max(1e-6, cum[i] - cum[i - 1]);
    return [p[2 * i - 2] + (p[2 * i] - p[2 * i - 2]) * f, p[2 * i - 1] + (p[2 * i + 1] - p[2 * i - 1]) * f];
  };
  let best: { x: number; z: number; angle: number } | null = null, score = .965;
  for (const f of [.5, .3, .7, .1, .9]) {
    const s0 = (len - need) * f, a = at(s0), b = at(s0 + need), chord = Math.hypot(b[0] - a[0], b[1] - a[1]) / need;
    if (chord <= score) continue;
    score = chord + .01;
    const mid = at(s0 + need / 2);
    let angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
    if (angle > Math.PI / 2) angle -= Math.PI; else if (angle <= -Math.PI / 2) angle += Math.PI;
    best = { x: (mid[0] * 2 + a[0] + b[0]) / 4, z: (mid[1] * 2 + a[1] + b[1]) / 4, angle };
  }
  return best;
}
