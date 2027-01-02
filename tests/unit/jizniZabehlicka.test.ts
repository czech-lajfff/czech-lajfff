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
import { highDeck } from '../../src/world/highDecks';

it('Jižní spojka nad Záběhlickou – oba pásy navazují na ulici i za přesahem desky', () => {
  const base = decodeBase(readFileSync('public/data/world/base.bin'));
  const grid = decodeTerrain(readFileSync('public/data/terrain.bin'));
  fitStartTerrain(grid, base);
  levelStreetGround(grid);
  const terrain = new Terrain(grid, base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
  const bridges = new Bridges(base, terrain), c = new Collision(terrain, bridges);
  for (const id of [12241788, 12241790]) {
    const { p, w } = base.bridges.find(r => r.id === id)!;
    // Skutečné konce nájezdů po celé šířce jízdních pruhů: z desky na zem bez schodu.
    for (const pieces of highDeck(id, p, w / 2, terrain)!.approaches) {
      const end = pieces.at(-1)!, len = Math.hypot(end.bx - end.ax, end.bz - end.az);
      const ux = (end.bx - end.ax) / len, uz = (end.bz - end.az) / len;
      for (let offset = -6.4; offset <= 6.41; offset += .8) {
        let y = end.hb + .5, worst = 0;
        for (let k = -120; k <= 120; k++) {
          const h = c.groundAt(end.bx + ux * k / 10 + uz * offset, end.bz + uz * k / 10 - ux * offset, y + .3).y;
          if (k > -120) worst = Math.max(worst, Math.abs(h - y));
          y = h;
        }
        expect.soft(worst, `${id} konec ${end.bz.toFixed(0)}/${offset.toFixed(1)}`).toBeLessThan(.25);
      }
    }
    for (const i of [0, p.length - 2]) {
      const j = i ? i - 2 : 2;
      const dx = p[i] - p[j], dz = p[i + 1] - p[j + 1], len = Math.hypot(dx, dz);
      for (const offset of [-6, -4, 0, 4, 6]) for (const dir of [-1, 1]) {
        // Deska je tu nad zemí podle skutečné výšky: sonda začíná na tom, co je nahoře.
        let y = c.groundAt(p[i] + (-12 * dir * dx + offset * dz) / len, p[i + 1] + (-12 * dir * dz - offset * dx) / len, 99).y, worst = 0;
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
