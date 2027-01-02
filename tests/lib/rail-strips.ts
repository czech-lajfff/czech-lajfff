// Vlakové pásy (štěrk a kolejnice) tak, jak je kreslí `Transit`: linky PID, koleje mostů v kolejištích
// a mostní koleje bez linky (`bareBridgeTracks`).
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { Polyline } from '../../src/core/util';
import { decodeBase, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import { inRailYard } from '../../src/roads/railYards';
import { bareBridgeTracks } from '../../src/transit/bridgeTracks';
import { trainTrack } from '../../src/transit/railPaths';
import { Transit } from '../../src/transit/Transit';
import { Collision } from '../../src/world/Collision';
import type { builtSolidParapets } from './solid-parapets';

export function railStrips({ bridges, terrain }: Awaited<ReturnType<typeof builtSolidParapets>>) {
  const base = decodeBase(unpackWorldSync(readFileSync('public/data/world/base.bin'))) as any;
  const collision = new Collision(terrain, bridges, [], [], []);
  const railBuckets = new Map<string, { pos: number[]; col: number[] }>(), drawnRail: any[] = [];
  const transit = Object.assign(Object.create(Transit.prototype), { ctx: { collision, terrain }, railBuckets, drawnRail, railSeen: [new Map(), new Map(), new Map()] });
  for (const route of JSON.parse(readFileSync('public/data/transit.json', 'utf8')).routes.filter((r: any) => r.mode === 'rail'))
    for (const v of route.variants) { const train = trainTrack(route, v); transit.railGeometry(new Polyline(train.p), .75, 6, train.tunnels, true); }
  for (const r of base.bridgeRails) if (r.t === 'rail' && r.bridge && !r.tunnel && inRailYard(r.p[0], r.p[1])) transit.railGeometry(new Polyline(Array.from(r.p as ArrayLike<number>)), .75, 6, undefined, true);
  for (const { id, track, drawn } of bareBridgeTracks(base.bridgeRails, drawnRail, (x, z, deck) => bridges.deckAt(x, z, undefined, deck))) for (const [a, b] of drawn) {
    const p: number[] = [];
    for (let s = a; ; s = Math.min(s + 3, b)) { const [x, z] = track.sample(s); p.push(x, z); if (s >= b) break; }
    transit.railGeometry(new Polyline(p), .75, 6, undefined, true, id);
  }

  const colors = ['#77706a', '#2b2b2b'].map((c) => new THREE.Color(c).r);
  const cells = new Map<string, number[][]>(), triangles: number[][] = [];
  for (const { pos, col } of railBuckets.values()) for (let i = 0; i < pos.length; i += 9) {
    if (!colors.some((r) => Math.abs(col[i] - r) < 1e-3)) continue;
    const t = pos.slice(i, i + 9), xs = [t[0], t[3], t[6]], zs = [t[2], t[5], t[8]];
    triangles.push(t);
    for (let x = Math.floor(Math.min(...xs) / 8); x <= Math.floor(Math.max(...xs) / 8); x++)
      for (let z = Math.floor(Math.min(...zs) / 8); z <= Math.floor(Math.max(...zs) / 8); z++) cells.set(`${x},${z}`, [...cells.get(`${x},${z}`) ?? [], t]);
  }
  /** Nejvyšší pás nad bodem, -Infinity tam, kde žádný není. */
  const stripAt = (x: number, z: number) => {
    let best = -Infinity;
    for (const t of cells.get(`${Math.floor(x / 8)},${Math.floor(z / 8)}`) ?? []) {
      const den = (t[5] - t[8]) * (t[0] - t[6]) + (t[6] - t[3]) * (t[2] - t[8]);
      const u = ((t[5] - t[8]) * (x - t[6]) + (t[6] - t[3]) * (z - t[8])) / den, v = ((t[8] - t[2]) * (x - t[6]) + (t[0] - t[6]) * (z - t[8])) / den;
      if (u >= -1e-6 && v >= -1e-6 && u + v <= 1 + 1e-6) best = Math.max(best, u * t[1] + v * t[4] + (1 - u - v) * t[7]);
    }
    return best;
  };
  /** Body trojúhelníků pásů v mřížce po čtvrtinách stran. */
  function* samples() {
    for (const t of triangles) for (let i = 0; i <= 4; i++) for (let j = 0; i + j <= 4; j++) {
      const u = i / 4, v = j / 4, w = 1 - u - v;
      yield [u * t[0] + v * t[3] + w * t[6], u * t[2] + v * t[5] + w * t[8]] as const;
    }
  }
  return { base, stripAt, samples };
}
