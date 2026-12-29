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
