import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeTerrain } from '../../src/data/worldCodec.mjs';
import { buildClipmapGeometry } from '../../src/world/Terrain';
import { AHEAD_MARGIN, Ahead, nextCentre } from '../../src/world/clipmapAhead';
import { stefanikClipmap, stefanikClipmapSteps, stefanikTerrainJoin } from '../../src/world/stefanikTerrainJoin';

describe('chystání sítě terénu dopředu', () => {
  it('chystá jen krok, ke kterému se kamera blíží', () => {
    const edge = 80 - AHEAD_MARGIN;
    expect(nextCentre(edge - 1, 0, 1, 0, 0, 0, 160)).toBeNull();
    expect(nextCentre(edge + 1, 0, 1, 0, 0, 0, 160)).toEqual({ x: 160, z: 0 });
    expect(nextCentre(edge + 1, 0, -1, 0, 0, 0, 160)).toBeNull(); // vrací se
    expect(nextCentre(edge + 1, 0, 0, 0, 0, 0, 160)).toBeNull(); // stojí
    expect(nextCentre(-edge - 1, edge + 1, -1, 1, 0, 0, 160)).toEqual({ x: -160, z: 160 });
  });

  it('po kouscích dá stejnou síť jako stavba naráz', () => {
    const dmr = decodeTerrain(readFileSync('public/data/terrain.bin'));
    const base = buildClipmapGeometry(10, 8), join = stefanikTerrainJoin(dmr);
    const ahead = new Ahead<ReturnType<typeof stefanikClipmap>>();
    let started = 0, steps = 0;
    const start = () => { started++; return stefanikClipmapSteps(base, join, 320, -800, 1); };
    const counted = stefanikClipmapSteps(base, join, 320, -800, 1);
    while (!counted.next().done) steps++;
    expect(steps).toBeGreaterThan(5);
    for (let i = 0; i < 3; i++) ahead.step('a', start);
    const got = ahead.take('a')!, want = stefanikClipmap(base, join, 320, -800, 1);
    expect(started).toBe(1);
    for (const name of ['position', 'normal', 'aMorph'])
      expect(got.getAttribute(name).array).toEqual(want.getAttribute(name).array);
    expect(got.index!.array).toEqual(want.index!.array);
    expect(got.userData.levelEnd).toEqual(want.userData.levelEnd);
    expect(ahead.take('a')).toBeUndefined();
  });

  it('jiný klíč i clear rozdělanou práci zahodí', () => {
    const ahead = new Ahead<number>();
    function* job(n: number) { yield; return n; }
    ahead.step('a', () => job(1));
    expect(ahead.take('b')).toBeUndefined();
    ahead.step('b', () => job(2));
    expect(ahead.take('a')).toBeUndefined();
    expect(ahead.take('b')).toBe(2);
    ahead.step('c', () => job(3));
    ahead.clear();
    expect(ahead.take('c')).toBeUndefined();
  });

  it('hotový výsledek uvolní, když ho jiný klíč nebo clear zahodí, a take ho předá volajícímu', () => {
    const released: number[] = [];
    const ahead = new Ahead<number>((n) => released.push(n));
    function* job(n: number) { yield; return n; }
    ahead.step('a', () => job(1));
    ahead.step('a', () => job(1));
    expect(ahead.take('a')).toBe(1);
    expect(released).toEqual([]);
    ahead.step('b', () => job(2));
    ahead.step('b', () => job(2));
    ahead.step('c', () => job(3));
    expect(released).toEqual([2]);
    ahead.step('c', () => job(3));
    ahead.clear();
    expect(released).toEqual([2, 3]);
    ahead.step('d', () => job(4));
    ahead.clear();
    expect(released).toEqual([2, 3]);
  });
});
