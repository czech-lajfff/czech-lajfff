import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { Bridges } from '../../src/world/Bridges';
import { RiverMask } from '../../src/world/river';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { Terrain } from '../../src/world/Terrain';
import { readRiver } from '../../tools/lib/river-files.mjs';

const read = (file: string) => readFileSync('public/data/' + file);

describe('západní konec Mánesova mostu', () => {
  it('mezi ulicí a mostovkou není jáma, ze které auto nevyjede', () => {
    const base = decodeBase(read('world/base.bin')), grid = decodeTerrain(read('terrain.bin'));
    fitStartTerrain(grid, base); levelStreetGround(grid);
    const terrain = new Terrain(grid, base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
    const bridges = new Bridges(base, terrain);
    // jako vozidlo v Collision.groundAt: deska má přednost před zemí, dokud na ni lze vyjet
    for (const dir of [1, -1]) for (const u of [-5, 0, 5]) {
      let y: number | undefined;
      for (let i = 0; i <= 104; i++) {
        const s = dir > 0 ? -28 + i / 2 : 24 - i / 2;
        const x = -704.2 + 0.96 * s - 0.28 * u, z = -253.3 + 0.28 * s + 0.96 * u;
        const deck = bridges.deckAt(x, z);
        const next: number = deck !== null && (y === undefined || deck <= y + 1.2) ? deck : terrain.heightAt(x, z);
        if (y !== undefined) expect(next - y, `u=${u} s=${s}`).toBeLessThan(0.6);
        y = next;
      }
    }
  });
});
