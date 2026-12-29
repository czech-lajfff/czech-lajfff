import type { RoadRec } from '../data/types';
import { PALACKEHO_APRON, PALACKEHO_FRAME as frame } from './palackehoLayout';

const bridgeWalks = new Set([397818112, 397819197]);
const crossing = new Set([476017596, 927666102, 927666103]);
const links = new Map([
  [996102488, { side: -1, near: -0.08, far: -5.68 }],
  [996102487, { side: 1, near: 0.21, far: -4.01 }],
]);
const shore = new Map([
  [133330965, -1],
  [152460914, 1],
]);
const modeledLanes = new Set([28311614, 476017586, 996102489, 996102486]);
const walk = 6.1;
const landing = PALACKEHO_APRON.far[0] - 0.65;
const landingOffset = 12.3;
const clamp = (t: number) => Math.min(1, Math.max(0, t));

/** Vozovky v OSM mají širší pruh než vykreslený most. Pěší pásy níže vedou po jeho skutečném chodníku. */
export function isPalackehoSidewalk(id: number, carriageway: number): boolean {
  return (bridgeWalks.has(id) || links.has(id)) && modeledLanes.has(carriageway);
}

/** OSM vede osy chodníků na vnější líc parapetu. Pěší trasa zůstává mezi vozovkou
 * a parapetem až za čelo předmostí, kde se napojí na chodník nábřeží. */
export function palackehoWalkPath(id: number, points: number[]): number[];
export function palackehoWalkPath(id: number, points: Float32Array): Float32Array;
export function palackehoWalkPath(id: number, points: number[] | Float32Array) {
  const isBridge = bridgeWalks.has(id),
    isCrossing = crossing.has(id);
  const link = links.get(id),
    side = shore.get(id);
  if (!isBridge && !isCrossing && !link && !side) return points;

  const output = points.slice();
  for (let i = 0; i < points.length; i += 2) {
    const x = points[i],
      z = points[i + 1],
      s = frame.station(x, z),
      o = frame.offset(x, z);
    let station = s,
      offset = o;
    if (link) {
      const t = clamp((s - link.near) / (link.far - link.near));
      const along = t < 0.01 ? 0 : t > 0.99 ? 1 : t;
      station = along * landing;
      offset = link.side * (walk + along * (landingOffset - walk));
    } else if (side) {
      if (s > -6 && Math.abs(o) > 11.5 && Math.abs(o) < 11.8) {
        station = landing;
        offset = side * landingOffset;
      } else if (Math.abs(o) < 17 && s > landing) {
        station = s + (landing - s) * clamp((17 - Math.abs(o)) / 1.5);
      }
    } else {
      if (Math.abs(s) < 0.3) station = 0;
      offset = Math.sign(o) * (isBridge ? walk : Math.min(walk, Math.abs(o)));
    }
    if (station === s && offset === o) continue;
    const p = frame.at(station, offset);
    output[i] = p.x;
    output[i + 1] = p.z;
  }
  return output;
}

export function palackehoPedestrianPaths(key: string, roads: RoadRec[]): RoadRec[] {
  if (key !== '-2,3') return roads;
  return roads.map((r) => {
    const p = palackehoWalkPath(r.id, r.p);
    return p === r.p ? r : { ...r, p };
  });
}
