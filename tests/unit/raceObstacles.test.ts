import { describe, expect, it } from 'vitest';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { BODY_SPECS } from '../../src/vehicles/carSpecs';
import { MEET_SITES } from '../../src/racing/raceMeet';
import { generateRoute } from '../../src/racing/raceRoutes';
import { RaceTrack } from '../../src/racing/raceTrack';
import { driveRival, newRival, type Persona } from '../../src/racing/raceDriver';
import { obstaclesFor, type Body } from '../../src/racing/raceObstacles';

const g = new RoadGraph(readRoads('public/data/roads.bin')), dry = { wet: 0, snow: 0 }, DT = 1 / 30;
const drag = new RaceTrack(g, generateRoute(g, { kind: 'drag', x: MEET_SITES[2].x, z: MEET_SITES[2].z, seed: 1 })!);
/** auto na dráze: poloha, příčná odchylka, směr vůči dráze a rychlost */
const car = (s: number, lat: number, turn: number, v: number, length = 4.4): Body => {
  const p = drag.at(s, lat);
  return { x: p.x, z: p.z, h: p.h + turn, v, length, width: 1.8 };
};
const see = (s: number, ...b: Body[]) => { const p = drag.at(s, 0); return obstaclesFor(drag, s, p.x, p.z, b); };

describe('co soupeř vidí', () => {
  it('auto ve stejném směru, protijedoucí a křižující mají správné znaménko rychlosti', () => {
    const [same] = see(100, car(140, 2, 0, 10)), [against] = see(100, car(140, -2, Math.PI, 10)), [cross] = see(100, car(140, 0, -Math.PI / 2, 10));
    expect(same.along).toBeCloseTo(40, 0); expect(same.lat).toBeCloseTo(2, 0); expect(same.v).toBeCloseTo(10, 0);
    expect(against.v).toBeCloseTo(-10, 0);
    // o čtvrt kruhu doprava: jede ke kladné straně dráhy
    const next = drag.at(140, 0), h = next.h - Math.PI / 2, later = drag.project(next.x + Math.sin(h), next.z + Math.cos(h), 140);
    expect(Math.sign(cross.latV)).toBe(Math.sign(later.lat));
    expect(cross.half).toBeCloseTo(0.9, 0); expect(cross.halfW).toBeCloseTo(2.2, 0);
  });

  it('tramvaj se rozdělí na díly a vzdálené věci se vynechají', () => {
    expect(see(100, car(140, 0, 0, 5, 30)).length).toBe(4);
    expect(see(100, car(300, 0, 0, 5), car(60, 0, 0, 5))).toEqual([]);
  });

  it('z boční ulice hlásí jen auto, které k dráze jede', () => {
    const p = drag.at(140, 30), to = Math.atan2(drag.at(140, 0).x - p.x, drag.at(140, 0).z - p.z);
    const side = (h: number, v: number): Body => ({ x: p.x, z: p.z, h, v, length: 4.4, width: 1.8 });
    expect(see(100, side(to, 12)).length).toBe(1);
    expect(see(100, side(to + Math.PI, 12)).length).toBe(0);
    expect(see(100, side(to, 0)).length).toBe(0);
  });

  it('křižujícímu autu se soupeř vyhne při různém načasování', () => {
    for (const persona of ['careful', 'steady', 'risky'] as Persona[]) for (let at = -45; at <= -20; at += 2.5) {
      const r = Object.assign(newRival(drag, BODY_SPECS.sedan, persona, 0.85, 0, 60, dry), { v: 20 });
      const cross = drag.at(130, 0), h = cross.h + Math.PI / 2;
      for (let t = 0; t < 8; t += DT) {
        const u = at + 12 * t, b: Body = { x: cross.x + Math.sin(h) * u, z: cross.z + Math.cos(h) * u, h, v: 12, length: 4.4, width: 1.8 };
        const p = drag.at(r.s, r.lat);
        expect(driveRival(r, drag, { dt: DT, obstacles: obstaclesFor(drag, r.s, p.x, p.z, [b]), surface: dry, redAhead: Infinity, rnd: () => 1 }), `${persona} ${at}`).toBeNull();
      }
      expect(r.s, `${persona} ${at} se rozjede dál`).toBeGreaterThan(135);
    }
  });
});
