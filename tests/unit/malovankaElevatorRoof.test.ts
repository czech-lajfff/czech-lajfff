import { readFileSync } from 'node:fs';
import { Ray, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { decodeTile, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import { FLAT_COVER } from '../../src/world/flatRoofs';
import { buildingStyle, buildTileGeometry, buildWalkableRoofSupport } from '../../src/world/buildingGeometry';

it.each([
  { id: 12261847, tile: 't_-6_0.bin', x: -2913.3, z: 27 },
  { id: 12261848, tile: 't_-6_-1.bin', x: -2860.9, z: -3.7 },
])('pochozí střecha zakrývá místnost výtahu $id', ({ id, tile, x, z }) => {
  const packed = Uint8Array.from(readFileSync(new URL(`../../public/data/world/${tile}`, import.meta.url))).buffer;
  const rec = decodeTile(unpackWorldSync(packed)).buildings.find(b => b.id === id);
  if (!rec) throw new Error(`Chybí výtah ${id}`);
  const holes = rec.holes?.map(r => [...r]);
  expect(holes).toHaveLength(1);
  const info = { rec, base: 20, top: 20 + rec.h };
  const geometry = buildTileGeometry([info], () => false);
  const support = buildWalkableRoofSupport(info);
  if (!geometry || !support) throw new Error(`Chybí střecha výtahu ${id}`);

  const ray = new Ray(new Vector3(x, info.top + 10, z), new Vector3(0, -1, 0));
  const highest = (position: Float32Array, count: number, indexAt: (i: number) => number) => {
    const a = new Vector3(), b = new Vector3(), c = new Vector3(), hit = new Vector3();
    let y = -Infinity;
    for (let i = 0; i < count; i += 3) {
      a.fromArray(position, indexAt(i) * 3);
      b.fromArray(position, indexAt(i + 1) * 3);
      c.fromArray(position, indexAt(i + 2) * 3);
      if (ray.intersectTriangle(a, b, c, true, hit)) y = Math.max(y, hit.y);
    }
    return y;
  };
  const rendered = highest(geometry.position, geometry.index.length, i => geometry.index[i]);
  const walkable = highest(support, support.length / 3, i => i);
  expect(rendered).toBeCloseTo(info.top, 5);
  expect(buildingStyle(rec)).toMatchObject({ roofShape: 'flat', surface: 'membrane', roof: '#737674' });
  const roofMarks = new Set<number>();
  for (let i = 0; i < geometry.position.length / 3; i++) {
    if (geometry.normal[3 * i + 1] < 0.999) continue;
    expect(geometry.position[3 * i + 1]).toBeCloseTo(info.top, 5);
    roofMarks.add(geometry.extra[4 * i + 2]);
  }
  expect(roofMarks).toEqual(new Set([FLAT_COVER.membrane]));
  expect(walkable).toBeCloseTo(rendered, 5);
  expect(rec.holes?.map(r => [...r])).toEqual(holes);
});
