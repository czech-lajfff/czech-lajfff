import { describe, expect, it } from 'vitest';
import { addPromenade, type Span } from '../../src/world/promenades';
import { crownY } from '../../src/world/embankment';
import type { Collision } from '../../src/world/Collision';

const shore: Span = {
  a: { x: 0, z: 0, nx: 0, nz: 1, s: 100 },
  b: { x: 10, z: 0, nx: 0, nz: 1, s: 110 },
  width: 10,
};
function floor(span: Span, pool: number) {
  const triangles: Parameters<typeof crownY>[0][] = [];
  const col = { terrain: { waterLevelAt: () => pool, heightAt: () => pool - 1 } } as unknown as Collision;
  addPromenade(
    span,
    col,
    pool + 5,
    pool + 5,
    () => {},
    (t) => triangles.push(t), []
  );
  return (x: number, z: number) => triangles.map((t) => crownY(t, x, z)).find((y) => y !== undefined);
}
describe('spodní nábřeží', () => {
  it.each([-4.4, 2.45])('má podlahu nad místní hladinou %s, nikoli nad nulou', (pool) => {
    const height = floor(shore, pool);
    expect(height(5, 2)).toBeCloseTo(pool + 0.9 + (0.1 * 3) / 11);
    expect(height(5, -2)).toBeUndefined();
  });
  it.each([0, 24])('přístup (%s stupňů) stoupá k podestě, vedle zůstává dolní chodník', (steps) => {
    const height = floor({ ...shore, access: { toe: 110, head: 100, steps } }, 2);
    let last = 0;
    for (let i = 0; i < 100; i++) {
      const x = 9.99 - i * 0.1,
        y = height(x, 9)!;
      expect(y).toBeGreaterThanOrEqual(last - 1e-6);
      if (i > 0) expect(y - last).toBeLessThan(0.25);
      last = y;
      expect(height(x, 3)).toBeLessThan(3.1);
    }
    expect(last).toBeGreaterThan(6.7);
  });
  it('pachole stojí na dlažbě, i když koruna od líce prudce stoupá', () => {
    // terén stoupá o 0,4 m na metr od líce
    const col = { terrain: { waterLevelAt: () => 0, heightAt: (_x: number, z: number) => 2 + z * 0.4 } } as unknown as Collision;
    const triangles: Parameters<typeof crownY>[0][] = [], iron: number[][] = [];
    // vázací prvky jsou po 24 m staničení, úsek 100–130 má jeden na 120
    addPromenade({ ...shore, b: { x: 30, z: 0, nx: 0, nz: 1, s: 130 } }, col, 7, 7, (q, _c, _uv, near) => { if (near) iron.push(...q.filter((v) => v[2] > -0.5 && Math.abs(v[0] - 20) < 0.3)); }, (t) => triangles.push(t), []);
    const deck = triangles.map((t) => crownY(t, 20, -0.22)).find((y) => y !== undefined)!, ys = iron.map((v) => v[1]);
    expect(Math.min(...ys)).toBeCloseTo(deck, 2);
    expect(Math.max(...ys)).toBeCloseTo(deck + 0.44, 2);
  });
});
