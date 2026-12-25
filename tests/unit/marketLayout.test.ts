import { describe, expect, it } from 'vitest';
import { marketLayout, TURNED } from '../../src/city/ultra/marketLayout';
import { marketPeople } from '../../src/city/ultra/marketPeople';
import { MARKET_QUEUE } from '../../src/city/queues';
import { toLocal } from '../../src/geo/proj';
import type { CameraBox } from '../../src/player/cameraObstruction';
import { marketExit, MarketCollision, marketSegments } from '../../src/world/marketCollision';
import { inHusMonument } from '../../src/world/landmarkRules';

const [cx, cz] = toLocal(50.08752, 14.42112), tree = { x: cx, y: 0, z: cz };
// stánky běžného trhu jako ve world/Landmarks.ts
const base: CameraBox[] = Array.from({ length: 18 }, (_, i) => i).map((i) => {
  const a = i / 18 * Math.PI * 2, r = 26 + (i % 2) * 6, x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r * 0.8;
  return { x, y: 0, z, heading: Math.atan2(cx - x, cz - z), length: 2.5, width: 3.6, bottom: 0, top: 3.3 };
}).filter((s) => !inHusMonument(s.x, s.z, 3));
const stalls = marketLayout(tree, base, () => 0);
type P = { x: number; z: number };
const at = (s: CameraBox, u: number, v: number): P => ({ x: s.x + Math.cos(s.heading) * u + Math.sin(s.heading) * v, z: s.z - Math.sin(s.heading) * u + Math.cos(s.heading) * v });
const inside = (s: CameraBox, p: P, w: number, d: number) => {
  const dx = p.x - s.x, dz = p.z - s.z;
  return Math.abs(Math.cos(s.heading) * dx - Math.sin(s.heading) * dz) < w && Math.abs(Math.sin(s.heading) * dx + Math.cos(s.heading) * dz) < d;
};

describe('uličky vánočního trhu Ultra', () => {
  it('stánky běžného trhu zůstávají na místě, některé míří pultem k příchozím', () => {
    expect(base).toHaveLength(15);
    base.forEach((s, i) => {
      expect(stalls[i]).toMatchObject({ x: s.x, z: s.z });
      expect(Math.cos(stalls[i].heading - s.heading)).toBeCloseTo(TURNED.includes(i) ? -1 : 1);
    });
    // stánek s řadou z CityQueues se neotáčí
    expect(TURNED).not.toContain(base.findIndex((s) => Math.hypot(s.x - MARKET_QUEUE.x, s.z - MARKET_QUEUE.z) < 4));
    expect(stalls.length).toBeGreaterThan(60);
  });
  it('stánky se nepřekrývají, nestojí v Husově pomníku ani ve stromu a před každým pultem je místo', () => {
    for (const [i, s] of stalls.entries()) for (let u = -1.8; u <= 1.81; u += 0.3) {
      for (let v = -1.27; v <= 1.6; v += 0.2) {
        const p = at(s, u, v);
        expect(inHusMonument(p.x, p.z)).toBe(false);
        expect(Math.hypot(p.x - cx, p.z - cz)).toBeGreaterThan(6);
        expect(stalls.some((o, j) => j !== i && inside(o, p, 1.8, 1.27))).toBe(false);
      }
      for (let v = 1.6; v <= 3.4; v += 0.2) expect(stalls.some((o, j) => j !== i && inside(o, at(s, u, v), 1.8, 1.27))).toBe(false);
    }
  });
  it('řada před východním stánkem a lidé u pultů nestojí v žádném stánku', () => {
    for (let k = 0; k < 5; k++) expect(stalls.some((s) => inside(s, { x: MARKET_QUEUE.x - k, z: MARKET_QUEUE.z }, 1.9, 1.7))).toBe(false);
    const people = marketPeople(stalls, 3, 1, MARKET_QUEUE), customers = people.filter((p) => !p.seller);
    expect(people.filter((p) => p.seller)).toHaveLength(stalls.length);
    expect(new Set(people.map((p) => p.key)).size).toBe(people.length);
    expect(customers.length).toBeGreaterThan(stalls.length * 3);
    for (const p of customers) expect(stalls.some((s) => inside(s, p, 1.7, 1.2))).toBe(false);
  });
  it('kolize uliček platí jen v Ultra a z každého stánku se dá ven', () => {
    const calls: number[] = [], market = { tree, stalls: base, ultra: null as readonly CameraBox[] | null, shown: () => true };
    let on = 0;
    const c = new MarketCollision({ addSegs: (_, segs) => { on = segs.length; calls.push(on); }, removeTile: () => { on = 0; } }, market);
    const step = () => c.update(cx + 200, cz, 0);
    step(); step();
    expect(on).toBe(marketSegments(market).length);
    market.ultra = stalls; step(); step();
    expect(on).toBe(stalls.length * 4 + 8);
    market.ultra = null; step();
    expect(on).toBe(base.length * 4 + 8);
    expect(calls).toHaveLength(3);
    for (const s of stalls) {
      const out = marketExit({ stalls, tree }, s.x + 0.1, s.z)!;
      expect(marketExit({ stalls, tree }, out.x, out.z)).toBeNull();
    }
  });
});
