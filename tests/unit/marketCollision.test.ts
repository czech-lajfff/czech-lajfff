import { describe, expect, it } from 'vitest';
import type { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { MarketCollision } from '../../src/world/marketCollision';
import type { Terrain } from '../../src/world/Terrain';

const terrain = { bbox: { minX: -200, minZ: -200, maxX: 200, maxZ: 200 }, heightAt: () => 5, waterAt: () => false, waterLevelAt: () => -10 } as unknown as Terrain;
const bridges = { walls: [], surfaceAt: () => null, deckAt: () => null, at: () => null } as unknown as Bridges;
/** stejné rozmístění jako ve hře: elipsa kolem stromu, pult ke stromu */
const stalls = Array.from({ length: 18 }, (_, i) => {
  const a = i / 18 * Math.PI * 2, r = 26 + i % 2 * 6, x = Math.cos(a) * r, z = Math.sin(a) * r * 0.8;
  return { x, y: 5, z, heading: Math.atan2(-x, -z), length: 2.5, width: 3.6, bottom: 5, top: 8.3 };
});
const setup = (shown = true) => {
  const site = { stalls, tree: { x: 0, y: 5, z: 0 }, visible: shown, shown() { return this.visible; } };
  const collision = new Collision(terrain, bridges);
  return { site, collision, market: new MarketCollision(collision, site) };
};
/** bod v souřadnicích stánku: vpravo a před pult */
const at = (s: typeof stalls[number], u: number, v: number) => ({ x: s.x + Math.cos(s.heading) * u + Math.sin(s.heading) * v, z: s.z - Math.sin(s.heading) * u + Math.cos(s.heading) * v });

describe('kolize vánočního trhu', () => {
  it('platí jen když trh stojí a po skrytí v režimu God zmizí', () => {
    const { site, collision, market } = setup(false), wall = at(stalls[3], 0, 1.2), hit = () => collision.resolve(wall.x, wall.z, 0.35, 5).hit;
    market.update(99, 99, 5);
    expect(hit()).toBe(false);
    site.visible = true;
    market.update(99, 99, 5);
    expect(hit()).toBe(true);
    expect(collision.resolve(0.3, 0, 0.35, 5).hit).toBe(true);
    const count = collision.segmentCount;
    market.update(99, 99, 5);
    expect(collision.segmentCount).toBe(count);
    site.visible = false;
    market.update(99, 99, 5);
    expect(hit()).toBe(false);
    expect(collision.segmentCount).toBe(0);
  });
  it('hráč dojde až k pultu a stánkem neprojde', () => {
    const { collision, market } = setup();
    market.update(99, 99, 5);
    for (const s of stalls) {
      // krok po 5 cm od 4 m před pultem směrem dovnitř
      let p = at(s, 0.2, 4);
      for (let k = 0; k < 160; k++) { const r = collision.resolve(p.x - Math.sin(s.heading) * 0.05, p.z - Math.cos(s.heading) * 0.05, 0.35, 5); p = { x: r.x, z: r.z }; }
      const front = Math.sin(s.heading) * (p.x - s.x) + Math.cos(s.heading) * (p.z - s.z);
      expect(front).toBeGreaterThan(1.4);
      expect(front).toBeLessThan(1.55);
    }
  });
  it('řada CityQueues u východního stánku stojí mimo stěny', () => {
    const { collision, market } = setup();
    market.update(99, 99, 5);
    for (let i = 0; i < 5; i++) expect(collision.resolve(24 - i, 0, 0.35, 5).hit).toBe(false);
  });
  it('koho kolize zastihne uvnitř stánku nebo kmene, ten stojí venku a volně', () => {
    const { collision, market } = setup();
    for (const s of stalls) for (const [u, v] of [[0, 0], [-1.5, -1], [1.5, 1]]) {
      const p = at(s, u, v), out = market.update(p.x, p.z, 5)!;
      expect(out).not.toBeNull();
      expect(collision.resolve(out.x, out.z, 0.35, 5).hit).toBe(false);
      expect(market.update(out.x, out.z, 5)).toBeNull();
    }
    for (const x of [0, 0.2]) { const out = market.update(x, 0, 5)!; expect(collision.resolve(out.x, out.z, 0.35, 5).hit).toBe(false); }
  });
  it('stěny nestíní světlu lamp ve výšce 3,2 m', () => {
    const { collision, market } = setup(), s = stalls[0];
    market.update(99, 99, 5);
    expect(collision.rayDistance(s.x - 6, s.z, s.x + 6, s.z, 8.2)).toBe(12);
    expect(collision.rayDistance(s.x - 6, s.z, s.x + 6, s.z, 6.5)).toBeLessThan(6);
  });
});
