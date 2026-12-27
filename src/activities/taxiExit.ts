import { nearestOnDeck, type DeckLine } from '../world/charlesLayout';
import { bboxOf } from '../city/spatial';
import { pointInRing } from '../core/util';
import type { TileData } from '../data/types';
import { SIDEWALK_MIN_W, SIDEWALK_W } from '../roads/walkGauge';
import { onRoad } from '../transit/tramClearance';

type Point = { x: number; z: number };
export const TAXI_EXIT_REACH = 80;

// Pěší osa 26937454 na Křižovnickém náměstí u příjezdu od Smetanova
// nábřeží. Od chodníku je vidět průjezd věže, branka na severu je zavřená.
export const TOWER_EXIT = { x: -506.8, z: 157.36 };
export const TOWER_HEADING = Math.atan2(-550.56 - TOWER_EXIT.x, 147.88 - TOWER_EXIT.z);

/** U nahrazených památek mají kolize jen stěny. I tam vyloučíme celý původní půdorys. */
export function taxiExit(x: number, z: number, tiles: readonly Pick<TileData, 'buildings' | 'roads'>[],
  free: (x: number, z: number) => boolean): Point | null {
  const close = ([a, b, c, d]: number[]) => a <= x + 100 && c >= x - 100 && b <= z + 100 && d >= z - 100;
  const buildings = tiles.flatMap(t => t.buildings.map(({ p }) => ({ p, box: bboxOf(p) }))).filter(b => close(b.box));
  const roads = tiles.flatMap(t => t.roads.filter(r => !r.tunnel && close(bboxOf(r.p))));
  const safe = ({ x, z }: Point) => !buildings.some(({ p, box: [a, b, c, d] }) =>
    x >= a && x <= c && z >= b && z <= d && pointInRing(x, z, p)) && !onRoad(roads, x, z, .4) && free(x, z);
  const candidates: Point[] = [];
  for (const { p, t, w, bridge } of roads) {
    if (bridge) continue;
    const foot = ['footway', 'pedestrian', 'path'].includes(t);
    if (!foot && !['primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'living_street'].includes(t)) continue;
    const offset = (w + (SIDEWALK_W[t] ?? SIDEWALK_MIN_W)) / 2;
    for (let i = 2; i < p.length; i += 2) {
      const ax = p[i - 2], az = p[i - 1], dx = p[i] - ax, dz = p[i + 1] - az;
      const len = Math.hypot(dx, dz);
      if (!len) continue;
      // Pěšina může končit hranou mola. Neumisťovat hráče až za poslední dlaždici.
      const inset = foot ? Math.min(.5, 2 / len) : 0;
      const u = Math.max(i === 2 ? inset : 0, Math.min(i === p.length - 2 ? 1 - inset : 1, ((x - ax) * dx + (z - az) * dz) / (len * len)));
      for (const side of foot ? [0] : [-offset, offset]) {
        const px = ax + u * dx - side * dz / len, pz = az + u * dz + side * dx / len;
        if (Math.hypot(px - x, pz - z) <= TAXI_EXIT_REACH) candidates.push({ x: px, z: pz });
      }
    }
  }
  const dist = (p: Point) => Math.hypot(p.x - x, p.z - z);
  const walk = candidates.sort((a, b) => dist(a) - dist(b)).find(safe);
  if (walk) return walk;
  // Náměstí a parky bez zakreslených pěšin. Ani tady nepovolíme vozovku nebo vnitřek domu.
  for (let r = 0; r <= TAXI_EXIT_REACH; r += 2) for (let i = 0; i < (r ? 32 : 1); i++) {
    const p = { x: x + r * Math.cos(i * Math.PI / 16), z: z + r * Math.sin(i * Math.PI / 16) };
    if (safe(p)) return p;
  }
  return null;
}

/** Půdorys mostovky zasahuje za zábradlí až k podstavcům soch. Vystupujeme u osy. */
export function charlesTaxiExit(lines: DeckLine[], x: number, z: number, free: (x: number, z: number) => boolean): Point | null {
  const hit = nearestOnDeck(lines, x, z);
  if (!hit || hit.dist > TAXI_EXIT_REACH) return null;
  for (const step of [0, 1, -1, 2, -2, 3, -3]) {
    const px = hit.px + step * hit.ax, pz = hit.pz + step * hit.az;
    if (Math.hypot(px - x, pz - z) <= TAXI_EXIT_REACH && free(px, pz)) return { x: px, z: pz };
  }
  return null;
}
