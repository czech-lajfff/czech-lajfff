import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeBase, decodeTile } from '../../src/data/worldCodec.mjs';
import { curveBridgeRail, curveTracks } from '../../src/roads/trackCurve';

const BRIDGES: [name: string, tile: string, ids: number[], least: number][] = [
  ['Palackého', 't_-2_3', [476017594, 476073795, 938201416, 996102484, 996102485], 3],
  ['Čechova', 't_-1_-2', [475364605, 475364616, 475364617, 476507514], 4],
];
const data = (n: string) => readFileSync('public/data/' + n);
const turns = (p: ArrayLike<number>) => Array.from({ length: p.length / 2 - 2 }, (_, i) => {
  const a = Math.atan2(p[2 * i + 3] - p[2 * i + 1], p[2 * i + 2] - p[2 * i]), b = Math.atan2(p[2 * i + 5] - p[2 * i + 3], p[2 * i + 4] - p[2 * i + 2]);
  return Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a))) * 180 / Math.PI;
});
const heading = (p: ArrayLike<number>, at: number) => Math.atan2(p[at + 3] - p[at + 1], p[at + 2] - p[at]);

it.each(BRIDGES)('koleje na předmostí %s mostu nemají zlomy, konce drží směr a mostovka kreslí stejnou osu jako trať', (_, file, IDS, least) => {
  const base = decodeBase(data('world/base.bin')), tile = decodeTile(data(`world/${file}.bin`));
  const drawn = curveTracks(tile.rails);
  let checked = 0;
  for (const id of IDS) {
    const raw = base.bridgeRails.find((r) => r.id === id);
    if (!raw) continue;
    checked++;
    const out = curveBridgeRail(raw);
    expect(Math.max(0, ...turns(out.p)), `${id}`).toBeLessThan(5.1);
    // osa drží v koncích tečnu; první a poslední dílek lomené čáry se od ní liší nejvýš o 0,9°
    expect(Math.abs(heading(out.p, 0) - heading(raw.p, 0))).toBeLessThan(0.015);
    expect(Math.abs(heading(out.p, out.p.length - 4) - heading(raw.p, raw.p.length - 4))).toBeLessThan(0.015);
    // koncové body se nehnou
    expect([out.p[0], out.p[1], out.p.at(-2), out.p.at(-1)]).toEqual([raw.p[0], raw.p[1], raw.p.at(-2), raw.p.at(-1)]);
    const inTile = drawn.find((r) => r.id === id);
    if (inTile) expect(Array.from(inTile.p)).toEqual(Array.from(out.p));
  }
  expect(checked).toBeGreaterThanOrEqual(least);
});
