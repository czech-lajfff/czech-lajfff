import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { unpackTerrainSync, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import {
  cameraTile, compileFallback, cornice, layers, readFallback, requireMatch,
} from '../../tools/ipr-3d/anezsky-fallback.mjs';

const data = file => readFileSync('public/data/' + file);
const inputs = { tile: unpackWorldSync(data('world/t_0_-2.bin')), terrain: unpackTerrainSync(data('terrain.bin')), lod: unpackWorldSync(data('world/lod.bin')) };

describe('Viditelná náhrada Anežského kláštera', () => {
  it('neoznačí neznámou oblast za volnou; může přežít samostatný blok', () => {
    const t = cameraTile();
    expect(() => t.frame(0)).toThrow(/Neznámý/);
    t.mount({ ...inputs, tile: null });
    expect(t.frame(0)).toEqual(['far']);
    expect(() => t.request()).toThrow(/obrys/);
    t.mount({ ...inputs, lod: null });
    expect(t.frame(16)).toEqual(['core']);
    t.mount();
    expect(() => t.frame(16)).toThrow(/Neznámý/);
  });

  it('nevěří změněnému obrysu ani terénu', () => {
    const t = cameraTile();
    const tile = Buffer.from(inputs.tile);
    tile[tile.length - 1] ^= 1;
    t.mount({ ...inputs, tile });
    expect(t.frame(8, true)).toEqual(['far']);
    t.mount({ ...inputs, terrain: inputs.terrain.subarray(1) });
    expect(() => t.frame(8)).toThrow(/Neznámý/);
  });

  it('čekání, 404 ani jiný obsah nesmějí zapnout nízký profil', () => {
    const t = cameraTile();
    t.mount(inputs);
    const first = t.request(), second = t.request();
    expect(t.frame(0, true)).toEqual(['full']);
    expect(t.reply(first, null)).toBe('stale');
    expect(t.reply(second, null)).toBe('404');
    expect(t.reply(second, inputs.tile)).toBe('stale');
    expect(t.frame(16)).toEqual(['far']);
    expect(t.reply(t.request(), inputs.tile)).toBe('hash');
    expect(t.frame(1)).toEqual(['core', 'far']);
  });

  it('nepřijme odpověď z minulého pobytu ani z jiné dlaždice', () => {
    const t = cameraTile(), other = cameraTile();
    t.mount(inputs);
    other.mount(inputs);
    const old = t.request();
    t.mount();
    expect(t.reply(old, null)).toBe('stale');
    t.mount(inputs);
    const current = t.request();
    expect(t.reply(old, null)).toBe('stale');
    expect(t.reply(other.request(), null)).toBe('stale');
    expect(t.reply(current, null)).toBe('404');
  });

  it('stačí jediný ze šestnácti pixelů, při nule nesmí zůstat duch', () => {
    for (const n of [1, 4, 8, 12, 15]) expect(layers('ipr0', 'far', n)).toEqual(['ipr0', 'far']);
    expect(layers('ipr0', 'far', 0)).toEqual(['ipr0']);
    expect(layers('ipr0', 'far', 16)).toEqual(['far']);
    for (const n of [-1, 17, .5, NaN]) expect(() => layers('ipr0', 'far', n)).toThrow(/váha/);
  });

  it('odmítne nedoložený plášť i změněný záznam', () => {
    expect(() => compileFallback([], [])).toThrow(/LOD0/);
    expect(() => readFallback('{"core":[],"detail":[],"far":[]}')).toThrow(/profil/);
  });

  it('rozdělí i nepatrně zkroucenou římsu podle obou úhlopříček', () => {
    const a = [0, 4, 0], b = [2, 4, 0], c = [2, 4.2, 1], d = [0, 4.21, 1];
    const e = [0, 5, 0], f = [2, 5, 0], g = [2, 4.91, 1], h = [0, 4.9, 1];
    const lower = [[a, b, c], [a, c, d]], upper = [[h, g, f], [h, f, e]];
    const pieces = cornice(lower, upper);
    expect(pieces).toHaveLength(4);
    const middle = p => p.y + (1 - p.x) * p.dx + (.5 - p.z) * p.dz;
    for (const { p, bottom, top } of pieces) {
      expect(p).toHaveLength(6);
      expect(middle(bottom)).toBeCloseTo(4.1, 10);
      expect(middle(top)).toBeCloseTo(4.95, 10);
    }
    expect(() => cornice(upper, lower)).toThrow(/pořadí/);
    expect(() => cornice(lower.slice(1), upper)).toThrow();
  });

  it('přísná kontrola odmítne i jedinou chybu a záměnu při shodě čísel', () => {
    const ok = {
      visible: ['ipr0', 'far'], profiles: ['ipr0', 'far'], rays: 1362,
      tooShort: 0, missed: 0, displaced: 0, through: 0, maxError: .000063,
    };
    requireMatch(ok);
    for (const change of [
      { through: 460 }, { through: 506 }, { through: 1 }, { tooShort: 1 }, { missed: 1 }, { displaced: 1 },
      { maxError: .001 }, { maxError: NaN }, { rays: 1361 }, { profiles: ['far', 'ipr0'] },
      { profiles: ['far'] }, { profiles: [], visible: [] },
    ]) expect(() => requireMatch({ ...ok, ...change })).toThrow();
  });
});
