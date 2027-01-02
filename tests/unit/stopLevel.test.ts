// Zastávky u mostů stojí na ploše, po které jejich linka jede, ne na nejvyšší desce nad ní (Záběhlice pod Jižní spojkou).
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { Polyline } from '../../src/core/util';
import { roadTrack } from '../../src/transit/laneShift';
import { stopLevel } from '../../src/transit/stopLevel';
import { STOP_SIDE, rightOf } from '../../src/transit/trackGeom';
import { stopsAlong } from '../../src/transit/transitMotion';
import { tramTrack } from '../../src/transit/tramTrack';
import { Collision } from '../../src/world/Collision';
import { builtSolidParapets } from '../lib/solid-parapets';

const transit = JSON.parse(readFileSync('public/data/transit.json', 'utf8'));

describe('výška zastávek u mostů', () => {
  let collision: Collision;
  beforeAll(async () => {
    const world = await builtSolidParapets();
    collision = new Collision(world.terrain, world.bridges, [], [], []);
  }, 120_000);

  it('žádný označník nestojí na desce nad linkou', () => {
    const wrongBefore: string[] = [], wrong: string[] = [], seen = new Set<string>();
    for (const route of transit.routes) {
      if (route.mode !== 'tram' && route.mode !== 'bus' && route.mode !== 'trolleybus') continue;
      for (const v of route.variants) {
        if (v.shape.length < 4) continue;
        const track = new Polyline(route.mode === 'tram' ? tramTrack(route, v) : roadTrack(route, v));
        stopsAlong(track, v.stops).forEach((s: number, i: number) => {
          const [x, z, h] = track.sample(s), [rx, rz] = rightOf(h), sx = x + rx * STOP_SIDE, sz = z + rz * STOP_SIDE;
          const key = `${v.stops[i].name} ${Math.round(sx / 20)},${Math.round(sz / 20)}`;
          const level = stopLevel(track, s, sx, sz, (px, pz) => collision.bridges.deckAt(px, pz), (px, pz, near) => collision.groundAt(px, pz, near).y);
          if (level === undefined) return;
          const before = collision.groundAt(sx, sz).y, after = collision.groundAt(sx, sz, level + 2).y;
          if (seen.has(key)) return;
          seen.add(key);
          if (Math.abs(before - level) > 2) wrongBefore.push(`${key} ${route.short}: ${before.toFixed(1)} / linka ${level.toFixed(1)}`);
          if (Math.abs(after - level) > 2) wrong.push(`${key} ${route.short}: ${after.toFixed(1)} / linka ${level.toFixed(1)}`);
        });
      }
    }
    console.log('zastávek u desek', seen.size, 'špatně dřív', wrongBefore.length, 'teď', wrong.length, '\n' + wrongBefore.join('\n'), '\n--\n' + wrong.join('\n'));
    expect(wrongBefore.some((q) => q.startsWith('Záběhlice'))).toBe(true);
    expect(wrong).toEqual([]);
  }, 110_000);
});
