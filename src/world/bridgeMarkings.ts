import groups from '../data/bridgeLanes.json';
import type { DeckSeg } from './bridgeEdges';

// OSM, stejně jako vozovky na zemi. Graf v okamžiku stavby mostů ještě není k dispozici.
export const bridgeLanes = new Map(Object.entries(groups).flatMap(([n, ids]) => ids.map(id => [id, Number(n)] as const)));

/** Pás kolejí promítnutý do souřadnic vozovky. Krátká kolej uvnitř dlouhého úseku
 * se nesmí ztratit ani tehdy, když oba konce vozovky leží daleko od ní. */
export function tramBands(s: DeckSeg, tracks: DeckSeg[]) {
  const dx = s.bx - s.ax, dz = s.bz - s.az, length = Math.hypot(dx, dz) || 1;
  const ux = dx / length, uz = dz / length;
  const bands: [number, number][] = [];
  for (const t of tracks) {
    const a = (t.ax - s.ax) * ux + (t.az - s.az) * uz;
    const b = (t.bx - s.ax) * ux + (t.bz - s.az) * uz;
    if (Math.max(a, b) < 0 || Math.min(a, b) > length) continue;
    const u = (t.ax - s.ax) * uz - (t.az - s.az) * ux;
    const v = (t.bx - s.ax) * uz - (t.bz - s.az) * ux;
    bands.push([Math.min(u, v) - t.hw, Math.max(u, v) + t.hw]);
  }
  return bands;
}

/** Koleje, které mohou do úseku `s` zasáhnout pásem: `tramBands` pak neprochází všechny koleje všech mostů. */
export function nearbyTracks(tracks: DeckSeg[]) {
  // Pás se počítá z celé koleje, i když do pruhu úseku zasahuje jen částí: dosah proto roste s délkou koleje.
  const items = tracks.map((t) => ({ t, x: (t.ax + t.bx) / 2, z: (t.az + t.bz) / 2, r: 1.5 * Math.hypot(t.bx - t.ax, t.bz - t.az) + t.hw + 1 }))
    .sort((a, b) => a.x - b.x);
  const widest = items.reduce((m, i) => Math.max(m, i.r), 0);
  return (s: DeckSeg): DeckSeg[] => {
    const x = (s.ax + s.bx) / 2, z = (s.az + s.bz) / 2, own = Math.hypot((s.bx - s.ax) / 2, (s.bz - s.az) / 2) + s.hw;
    let lo = 0, hi = items.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (items[m].x < x - own - widest) lo = m + 1; else hi = m; }
    const out: DeckSeg[] = [];
    for (let i = lo; i < items.length && items[i].x <= x + own + widest; i++) {
      const it = items[i], reach = own + it.r;
      if (Math.abs(it.x - x) <= reach && Math.abs(it.z - z) <= reach) out.push(it.t);
    }
    return out;
  };
}

/** Staničení od začátku cesty zachová rytmus 3 + 6 m i přes zlomy výšky asfaltu. */
export function bridgeMarkings(hw: number, lanes: number, start: number, length: number, bands: [number, number][],
  paint: (offset: number, width: number, from: number, to: number) => void) {
  if (hw < 3 || length <= 0) return;
  const clear = (o: number, w: number) => !bands.some(([a, b]) => o + w / 2 >= a && o - w / 2 <= b);
  // Koleje nebývají přesně souměrné. Bez dokladu o jednostranném značení
  // kreslíme krajní čáry jen v páru (Mánesův most má rozdíl os asi 10 cm).
  const edge = hw - 0.35;
  if (clear(-edge, 0.2) && clear(edge, 0.2)) {
    paint(-edge, 0.2, 0, length);
    paint(edge, 0.2, 0, length);
  }
  for (let i = 1; i < lanes; i++) {
    const o = hw * (2 * i / lanes - 1);
    if (!clear(o, 0.13)) continue;
    for (let d = -(start % 9); d < length; d += 9) {
      if (d + 3 > 0) paint(o, 0.13, Math.max(0, d), Math.min(length, d + 3));
    }
  }
}
