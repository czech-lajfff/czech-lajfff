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

/** Výřez minimapy: kruh o poloměru `reach` kolem hráče. Natočení kamery výřez nemění. */
export function miniView(x: number, z: number, reach: number): MapRect {
  return { minX: x - reach, minZ: z - reach, maxX: x + reach, maxZ: z + reach };
}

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

/** Značka je ve výřezu, jen když její střed leží uvnitř skutečné šířky a výšky. */
export const markerInView = (x: number, y: number, viewW: number, viewH: number): boolean =>
  x >= 0 && y >= 0 && x <= viewW && y <= viewH;

/** Střed značky leží pod panelem nebo tlačítkem. */
export const markerCovered = (x: number, y: number, cover: readonly LabelBox[]): boolean =>
  cover.some(b => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1);

/** Řádky popisku, které se vejdou do šířky; dlouhé slovo zůstane celé. */
export function wrapLabel(text: string, maxW: number, measure: (text: string) => number): string[] {
  if (maxW <= 0 || measure(text) <= maxW) return [text];
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (!line || measure(next) <= maxW) line = next;
    else { lines.push(line); line = word; }
  }
  if (line) lines.push(line);
  return lines;
}

const markBox = (x: number, y: number): LabelBox => ({ x0: x - 8, y0: y - 8, x1: x + 8, y1: y + 8 });

/** Popisek vedle značky; u kraje se překlopí, a když se nevejde ani na jednu stranu, sedne nad nebo pod ni. */
export function fitLabel(x: number, y: number, textW: number, viewW: number, viewH: number,
  gap = 8, pad = 3, boxH = 16, avoid: readonly LabelBox[] = []): { tx: number; ty: number; box: LabelBox } | null {
  const w = Math.min(textW + 7, Math.max(0, viewW - 2 * pad));
  if (w <= 0) return null;
  const mark = markBox(x, y);
  const place = (x0: number, y0: number) => {
    const box = { x0, y0, x1: x0 + w, y1: y0 + boxH };
    if (box.x0 < pad || box.y0 < pad || box.x1 > viewW - pad || box.y1 > viewH - pad) return null;
    if (overlaps([mark], box) || overlaps(avoid, box)) return null;
    return { tx: x0 + 3, ty: y0 + boxH / 2, box };
  };
  const midY = y - boxH / 2;
  const midX = Math.min(Math.max(pad, x - w / 2), Math.max(pad, viewW - pad - w));
  return place(x + gap, midY) ?? place(x - gap - w, midY)
    ?? place(midX, y + gap) ?? place(midX, y - gap - boxH);
}

/** Vlastní rezervace cíle se při hledání místa vynechá; výsledek zůstane ve výřezu. */
export function placeTargetLabel(x: number, y: number, textW: number, viewW: number, viewH: number,
  boxH: number, taken: readonly LabelBox[], cover: readonly LabelBox[] = [], own?: LabelBox): { tx: number; ty: number; box: LabelBox } | null {
  const avoid = [...cover, ...taken.filter(b => b !== own)];
  const w = Math.min(textW + 7, Math.max(0, viewW - 6));
  const view = { w: viewW, h: viewH, pad: 3 };
  quietSpotChecks = 0;
  const at = fitLabel(x, y, textW, viewW, viewH, 8, 3, boxH, avoid);
  if (at) return at;
  const base = fitLabel(x, y, textW, viewW, viewH, 8, 3, boxH, cover)
    ?? { tx: x + 11, ty: y, box: { x0: x + 8, y0: y - boxH / 2, x1: x + 8 + w, y1: y + boxH / 2 } };
  const found = quietSpot(base.box, avoid, [], 1, Infinity, view);
  const box = found ?? (() => {
    const width = base.box.x1 - base.box.x0, height = base.box.y1 - base.box.y0;
    const x0 = Math.min(Math.max(3, base.box.x0), Math.max(3, viewW - 3 - width));
    const y0 = Math.min(Math.max(3, base.box.y0), Math.max(3, viewH - 3 - height));
    return { x0, y0, x1: x0 + width, y1: y0 + height };
  })();
  return { tx: box.x0 + 3, ty: box.y0 + boxH / 2, box };
}

/** Posuny názvu čtvrti od jejího středu, od nejbližšího. */
const SHIFTS = [0, -18, 18, -32, 32, -46, 46].flatMap(dy => [0, -28, 28, -56, 56].map(dx => [dx, dy] as const))
  .sort((a, b) => Math.hypot(...a) - Math.hypot(...b));

const overlapArea = (a: LabelBox, b: LabelBox): number => {
  const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  return w > 0 && h > 0 ? w * h : 0;
};

/** Počet kandidátů naposledy prověřených při hledání ve výřezu. */
export let quietSpotChecks = 0;
const QUIET_LIMIT = 200;

const shiftBox = (b: LabelBox, dx: number, dy: number): LabelBox =>
  ({ x0: b.x0 + dx, y0: b.y0 + dy, x1: b.x1 + dx, y1: b.y1 + dy });

/** Kandidáti u hran překážek a výřezu a výchozí polohy u cíle, nejvýš `QUIET_LIMIT`. */
function viewCandidates(b: LabelBox, taken: readonly LabelBox[], view: { w: number; h: number; pad?: number }): LabelBox[] {
  const pad = view.pad ?? 3, width = b.x1 - b.x0, height = b.y1 - b.y0;
  const raw: LabelBox[] = SHIFTS.map(([dx, dy]) => shiftBox(b, dx, dy));
  const put = (x0: number, y0: number) => raw.push({ x0, y0, x1: x0 + width, y1: y0 + height });
  for (const box of taken) {
    put(box.x0 - width, b.y0); put(box.x1, b.y0);
    put(b.x0, box.y0 - height); put(b.x0, box.y1);
    put(box.x0 - width, box.y0); put(box.x1, box.y0);
    put(box.x0, box.y0 - height); put(box.x0, box.y1);
  }
  put(pad, b.y0); put(view.w - pad - width, b.y0);
  put(b.x0, pad); put(b.x0, view.h - pad - height);
  const seen = new Set<string>();
  return raw
    .filter(box => box.x0 >= pad && box.y0 >= pad && box.x1 <= view.w - pad && box.y1 <= view.h - pad)
    .filter(box => { const key = `${box.x0},${box.y0}`; if (seen.has(key)) return false; seen.add(key); return true; })
    .sort((a, c) => Math.hypot(a.x0 - b.x0, a.y0 - b.y0) - Math.hypot(c.x0 - b.x0, c.y0 - b.y0))
    .slice(0, QUIET_LIMIT);
}

/** Nejbližší místo mimo `taken`, které zakryje co nejméně `places`; null, když je všude obsazeno. `reach` = nejdelší posun v pixelech. S `view` jen kandidáti u hran, nejvýš 200; není-li volno, vrátí nejmenší překryv. */
export function quietSpot(b: LabelBox, taken: readonly LabelBox[], places: readonly LabelBox[], size = 1, reach = Infinity,
  view?: { w: number; h: number; pad?: number }): LabelBox | null {
  if (view) {
    quietSpotChecks = 0;
    let crowded: LabelBox | null = null, leastOverlap = Infinity;
    for (const at of viewCandidates(b, taken, view)) {
      quietSpotChecks++;
      if (!overlaps(taken, at)) return at;
      const area = taken.reduce((sum, box) => sum + overlapArea(box, at), 0);
      if (area < leastOverlap) { crowded = at; leastOverlap = area; }
    }
    return crowded;
  }
  let best: LabelBox | null = null, least = Infinity;
  for (const [dx, dy] of SHIFTS) {
    if (Math.hypot(dx, dy) * size > reach) break;
    const at = shiftBox(b, dx * size, dy * size);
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
