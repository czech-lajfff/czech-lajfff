import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { squareFurniture } from '../../src/city/squareFurniture';

function tile(tx: number, tz: number) {
  return decodeTile(readFileSync(new URL('../../public/data/world/' + tileFile(tx, tz), import.meta.url)));
}
it('na Míru přidá dvojice proti sobě mimo pěší osu a neopakuje mapované kusy', () => {
  const t = tile(2, 2), start = t.furn!.length;
  t.furn = squareFurniture(t)!;
  expect(t.furn.length - start).toBe(12 * 4);
  for (let i = start; i < t.furn.length; i += 4) {
    const [x, z, , h] = t.furn.subarray(i, i + 4);
    const offset = ((x - 1028) * 9 + (z - 1363) * 42) / Math.hypot(9, 42);
    expect(Math.abs(offset)).toBeCloseTo(3);
    expect(offset * Math.cos(h)).toBeLessThan(0);
  }
  expect(squareFurniture(t)).toBe(t.furn);
});
it('na Strossmayerově náměstí respektuje osy kolejí i po jejich posunu', () => {
  const t = tile(1, -3), start = t.furn!.length;
  const extra = squareFurniture(t)!.slice(start);
  expect(extra.length).toBe(5 * 4);
  const [x, z] = extra;
  t.rails.push({ id: -1, t: 'tram', p: Float32Array.of(x - 2, z, x + 2, z) });
  expect(squareFurniture(t)!.slice(start)).not.toContain(x);
  t.rails.pop();
  t.roads.push({ id: -2, t: 'footway', w: 2.5, p: Float32Array.of(x - 2, z, x + 2, z) });
  expect(squareFurniture(t)!.slice(start)).not.toContain(x);
});
it('na Staroměstském náměstí ani na Karlově mostě nic nepřidá', () => {
  for (const tx of [0, -1, -2]) {
    const t = tile(tx, 0);
    expect(squareFurniture(t)).toBe(t.furn);
  }
});
