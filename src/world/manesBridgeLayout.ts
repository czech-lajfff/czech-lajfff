// Osa silnice z OSM way/4820233 (© přispěvatelé OpenStreetMap, ODbL). Šířka i rozpětí: viz docs/visuals/manesuv-most.md.
import { manesSupports } from './iprManesProfile';
import { deckFrame } from './bridgeEdges';

export const MANES = 'Mánesův most';
export const MANES_PIER_HALF = manesSupports.pierHalf;
export const MANES_DECK_DEPTH = 0.62;
export const MANES_PARAPET = { offset: 7.77, width: 0.46, height: 1.08 };
const ax = -704.2, az = -253.3, bx = -517, bz = -198.6, hw = 8;
const frame = deckFrame(ax, az, bx, bz);

const at = (s: number, o = 0) => ({ x: ax + s * frame.ux + o * frame.uz, z: az + s * frame.uz - o * frame.ux });
const { pierStations, abutments } = manesSupports;

export const MANES_FRAME = { ax, az, bx, bz, hw, ...frame, at, pierStations, abutments };

/** Spojitá lomená čára mezi skutečnými konci tras z OSM. DMR u řeky měří svah pod opěrou, ne mostovku. */
export function manesDeckProfile(length: number, water: number, bank: (s: number) => number) {
  const breaks = [0, 0.24 * length, 0.53 * length, 0.76 * length, length];
  const heights = [bank(0), water + 8.32, water + 8.48, water + 8.27, bank(length)];
  const height = (s: number) => {
    const j = breaks.findIndex((b, i) => i > 0 && s < b);
    if (j === -1) return heights[4];
    const t = Math.max(0, (s - breaks[j - 1]) / (breaks[j] - breaks[j - 1]));
    return heights[j - 1] + t * (heights[j] - heights[j - 1]);
  };
  return { breaks, height };
}

export function manesSpans(height: (s: number) => number) {
  const [west, east] = abutments, [a, b, c] = pierStations, h = MANES_PIER_HALF;
  return ([[west, a - h], [a + h, b - h], [b + h, c - h], [c + h, east]] as const).map(([a, b], i) => {
    // Dolní líc vůči společné desce: zachovat konstrukční odstup a vzepětí #497,
    // DI/ZPS nedokládají samostatné kóty podhledu. Stejná pole pro síť i lodě.
    const crown = height((a + b) / 2) - MANES_DECK_DEPTH - 0.65;
    const rise = [3.7, 4.1, 4.1, 3.6][i];
    return { a, b, crown, rise };
  });
}

// +o je proti vodě (k jihu). Na pilířích jsou vlysy na zhlaví, nikoli volné sochy na chodníku.
export function manesOrnaments() {
  const reliefs = pierStations.flatMap((s, i) => ([-1, 1] as const).map(side => ({
    s, side, o: side * 9.77, motif: i === 1 ? 'bilek' : side < 0 ? 'plavci' : i === 0 ? 'krasno' : 'umeni',
  } as const)));
  const entries = [
    { s: 2, o: -8.04, side: -1, motif: 'znak' },
    { s: 2, o: 8.04, side: 1, motif: 'znak' },
    // Středy mís z obrysů OSM 985100059 a 985100060 v Alšově nábřeží, mimo vozovku.
    { s: 205.74, o: -15.95, side: -1, motif: 'fontana' },
    { s: 205.12, o: 14.75, side: 1, motif: 'fontana' },
  ] as const;
  const lamps = [1.7, ...pierStations, frame.length - 1.5].flatMap(s =>
    ([-1, 1] as const).map(side => ({ s, o: side * 7.77 })));
  return { reliefs, entries, lamps };
}

const BRIDGE_WAYS = new Set([4820233, 195740884, 195740885]);
export const hasManesBridgeLamps = (id: number) => BRIDGE_WAYS.has(id);
