import { readFileSync } from 'node:fs';
import { Scene } from 'three';
import { describe, expect, it } from 'vitest';
import { GameTime } from '../../src/core/GameTime';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import type { Collision } from '../../src/world/Collision';
import { Embankments, fitQuays } from '../../src/world/embankment';
import { sampleHeight } from '../../src/world/heightfield';
import { fitSmichovQuayTerrain } from '../../src/world/smichovQuayProfile';
import type { LoadedTile, TileListener, WorldStream } from '../../src/world/WorldStream';
import type { StreetLamps } from '../../src/city/StreetLamps';

describe('Novotného lávka – souvislá koruna bez trávy a děr', () => {
  it('dlažba leží po celé ploše (krok 0,5 m) aspoň 3 cm nad terénem a nemá mezeru mezi oběma břehy', () => {
    const base = decodeBase(readFileSync('public/data/world/base.bin'));
    const data = decodeTerrain(readFileSync('public/data/terrain.bin'));
    fitSmichovQuayTerrain(data);
    const quays = fitQuays(data, base.water, base.bridges);
    const world = { onTileLoaded: [] as TileListener[], onTileUnloaded: [] as TileListener[] };
    const col = {
      terrain: { heightAt: (x: number, z: number) => sampleHeight(data, x, z), drawnHeightAt: (x: number, z: number) => sampleHeight(data, x, z), waterLevelAt: () => 0 },
      bridges: { deckAt: () => null },
      groundAt: (x: number, z: number) => ({ y: sampleHeight(data, x, z) }),
      raisedRoadAt: () => -Infinity,
      onRaisedRoads: [] as ((key: string) => void)[],
      addSegs: () => {},
      removeTile: () => {},
      newCrowns: new Set<string>(),
      crownAt: undefined as Collision['crownAt'],
    };
    new Embankments(
      world as unknown as WorldStream,
      new Scene(),
      col as unknown as Collision,
      { addFixed: () => {}, removeChunk: () => {} } as unknown as StreetLamps,
      new GameTime(),
      quays,
    );
    world.onTileLoaded[0]({ key: '-2,0' } as LoadedTile);

    let checked = 0;
    for (let z = 146; z <= 198.5; z += 0.5) {
      let started = false;
      let sawGap = false;
      let prev: number | undefined;
      for (let x = -614; x <= -594; x += 0.5) {
        const y = col.crownAt?.(x, z, 10);
        if (y === undefined) {
          if (started) {
            sawGap = true;
            prev = undefined;
          }
          continue;
        }
        expect(sawGap, `mezera v koruně na (${x}, ${z})`).toBe(false);
        const th = sampleHeight(data, x, z);
        expect(y - th, `dlažba vs terén na (${x}, ${z})`).toBeGreaterThanOrEqual(0.03);
        if (prev !== undefined) {
          expect(Math.abs(y - prev), `schod v koruně na (${x}, ${z})`).toBeLessThanOrEqual(0.07);
        }
        prev = y;
        started = true;
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(1500);
  });
});
