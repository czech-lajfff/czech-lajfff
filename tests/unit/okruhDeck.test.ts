import { beforeAll, describe, expect, it } from 'vitest';
import { okruhMastTop } from '../../src/world/highDecks';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { builtSolidParapets } from '../lib/solid-parapets';

let world: Awaited<ReturnType<typeof builtSolidParapets>>;
beforeAll(async () => { world = await builtSolidParapets(); }, 60_000);

describe('most okruhu nad Plzeňskou', () => {
  it('nad tramvajovými kolejemi a ulicí zůstává aspoň 4,5 m i pod deskou 1,4 m', () => {
    const { bridges, terrain } = world;
    for (const [x, z] of [[-1649.5, 1727], [-1650, 1736], [-1643, 1727], [-1629.7, 1733.7], [-1626.6, 1734.6]]) {
      expect(bridges.deckAt(x, z)! - 1.4 - terrain.heightAt(x, z)).toBeGreaterThan(4.5);
    }
  });

  it('konce nájezdů dosedají na zem bez schodu', () => {
    const { bridges, terrain } = world;
    for (const [x, z] of [[-1654, 1660], [-1640.4, 1655.4], [-1700, 1779], [-1503.5, 1640.2]]) {
      expect(Math.abs(bridges.deckAt(x, z)! - terrain.heightAt(x, z)), `${x}, ${z}`).toBeLessThan(0.05);
    }
  });

  it('na severním nájezdu není mezi zemí a deskou schod', () => {
    const { bridges, terrain } = world;
    for (const x of [-1654, -1652]) {
      const floor = (z: number) => Math.max(terrain.heightAt(x, z), bridges.deckAt(x, z) ?? -1e9);
      for (let z = 1657; z < 1664; z += 0.5) expect(Math.abs(floor(z + 0.5) - floor(z)), `${x}, ${z}`).toBeLessThan(0.1);
    }
  });

  it('uzel mimo mřížku se nepřelije do sousedního řádku', () => {
    const grid = { x0: -1650, z0: 1650, cell: 10, nx: 3, nz: 3, heights: new Float32Array(9), waterLevelAsl: 185.1 };
    fitStartTerrain(grid, { water: [], bridges: [] }, []);
    expect(grid.heights[2]).toBe(0);
    expect(grid.heights[0]).toBeCloseTo(209.85 - 185.1, 3);
  });

  it('posunutá mřížka nepřevezme žádný uzel', () => {
    const grid = { x0: -1655, z0: 1655, cell: 10, nx: 3, nz: 3, heights: new Float32Array(9), waterLevelAsl: 185.1 };
    fitStartTerrain(grid, { water: [], bridges: [] }, []);
    expect([...grid.heights]).toEqual(Array(9).fill(0));
  });

  it('stožáry troleje pod mostem končí pod deskou', () => {
    const { bridges, terrain } = world;
    for (const [x, z] of [[-1624.6, 1750.9], [-1647.7, 1714.9]]) {
      const y = okruhMastTop((id) => bridges.deckAt(x, z, undefined, id), terrain.heightAt(x, z), terrain.heightAt(x, z) + 6.65);
      expect(y).toBeLessThanOrEqual(bridges.deckAt(x, z)! - 1.4 + 1e-6);
      expect(y - terrain.heightAt(x, z)).toBeGreaterThan(5);
    }
  });
});
