import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { Terrain } from '../../src/world/Terrain';
import { RiverMask } from '../../src/world/river';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';

it('Jižní spojka nad Záběhlickou – oba pásy navazují na ulici i za přesahem desky', () => {
  const base = decodeBase(readFileSync('public/data/world/base.bin'));
  const grid = decodeTerrain(readFileSync('public/data/terrain.bin'));
  fitStartTerrain(grid, base);
  levelStreetGround(grid);
  const terrain = new Terrain(grid, base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
  const c = new Collision(terrain, new Bridges(base, terrain));
  for (const id of [12241788, 12241790]) {
    const { p } = base.bridges.find(r => r.id === id)!;
    for (const i of [0, p.length - 2]) {
      const j = i ? i - 2 : 2;
      const dx = p[i] - p[j], dz = p[i + 1] - p[j + 1], len = Math.hypot(dx, dz);
      for (const offset of [-6, -4, 0, 4, 6]) for (const dir of [-1, 1]) {
        let y = terrain.heightAt(p[i], p[i + 1]), worst = 0;
        for (let k = -120; k <= 120; k++) {
          const s = dir * k / 10;
          const x = p[i] + (s * dx + offset * dz) / len;
          const z = p[i + 1] + (s * dz - offset * dx) / len;
          const h = c.groundAt(x, z, y + 0.3).y;
          if (k > -120) worst = Math.max(worst, Math.abs(h - y));
          y = h;
        }
        expect.soft(worst, [id, i, offset, dir].join('/')).toBeLessThan(0.25);
      }
    }
  }
}, 20000);
