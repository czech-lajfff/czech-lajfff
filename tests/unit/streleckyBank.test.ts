import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeBase, decodeTile } from '../../src/data/worldCodec.mjs';
import { quayTiles } from '../../src/world/embankment';

const data = (file: string) => readFileSync('public/data/world/' + file);
const river = decodeBase(data('base.bin')).water.find(a => a.id === 19221)!;
const walls = [...quayTiles(river).values()].flat().filter(s => s.island);
const paths = decodeTile(data('t_-2_1.bin')).roads;

it.each([905550980, 905550982])('Střelecký ostrov, OSM %i má schody k vodě bez podélné zdi', id => {
  const stairs = paths.find(r => r.id === id)!;
  expect(stairs.t).toBe('steps');
  const [x, z] = stairs.p.slice(-2);
  expect(walls.some(({ a, b }) => Math.hypot((a.x + b.x) / 2 - x, (a.z + b.z) / 2 - z) < 10)).toBe(false);
});
