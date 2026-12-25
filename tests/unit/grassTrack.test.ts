import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { decodeTile, tileFile, TILE_SIZE } from '../../src/data/worldCodec.mjs';
import { toLocal } from '../../src/geo/proj';
import { grassTrackMask } from '../../src/roads/grassTrack';
import { TRACK, trackStates } from '../../src/roads/roadGeometry';

describe('travnatá trať na Vinohradské', () => {
  function grass(lat: number, lon: number) {
    const [x, z] = toLocal(lat, lon);
    const file = tileFile(Math.floor(x / TILE_SIZE), Math.floor(z / TILE_SIZE));
    const tile = decodeTile(readFileSync(new URL('../../public/data/world/' + file, import.meta.url)));
    return grassTrackMask(tile.areas)?.(x, z) ?? false;
  }
  it('respektuje obrys skutečného pásu, vedlejší vozovku a přerušení u smyčky', () => {
    expect(grass(50.07824, 14.46915)).toBe(true);
    expect(grass(50.07832, 14.46915)).toBe(false);
    expect(grass(50.07816, 14.46800)).toBe(false);
    expect(grass(50.07702, 14.4455)).toBe(false);
  });
  it('neprodlouží trávu přes krátký zpevněný přejezd', () => {
    const tr = trackStates([0, 0, 28, 0], x => x >= 10 && x <= 14 ? TRACK.road : TRACK.grass);
    expect(tr.breaks).toEqual([9, 15]);
    expect(tr.at(12)).toBe(TRACK.road);
  });
});
