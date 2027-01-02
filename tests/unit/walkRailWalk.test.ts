import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { Bridges } from '../../src/world/Bridges';
import { RiverMask } from '../../src/world/river';
import { Terrain } from '../../src/world/Terrain';
import { readRiver } from '../../tools/lib/river-files.mjs';

const read = (file: string) => readFileSync('public/data/' + file);
/** Na kterou stranu od přímky p→q leží bod r. */
const side = (px: number, pz: number, qx: number, qz: number, rx: number, rz: number) => Math.sign((qx - px) * (rz - pz) - (qz - pz) * (rx - px));

// Místa, kde celá chůze (tests/dev/bridge-walk.ts --compare) našla zábranu napříč osou:
// 25126741 svodidla od pádu 1 m přes chodník, 1163949012 koncový díl zábradlí na horní desce.
const PLACES = [
  ['2_7', 25126741, 1268.6, 3641.4],
  ['2_7', 25126741, 1247.3, 3659.4],
  ['3_-6', 1163949012, 1718, -2984],
] as const;

it('na osách cest 25126741 a 1163949012 neleží napříč žádná zábrana', () => {
  const base = decodeBase(read('world/base.bin'));
  const terrain = new Terrain(decodeTerrain(read('terrain.bin')), base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
  // Stačí mosty v okolí zkoušených míst: stavba všech by sama zabrala přes 2 s.
  const near = (r: { p: ArrayLike<number> }) => {
    for (let i = 0; i < r.p.length; i += 2) if (PLACES.some(([, , x, z]) => Math.hypot(r.p[i] - x, r.p[i + 1] - z) < 300)) return true;
    return false;
  };
  const guards = new Bridges({ ...base, bridges: base.bridges.filter(near), bridgeRails: base.bridgeRails.filter(near) }, terrain).deckGuards;
  for (const [tile, id, x, z] of PLACES) {
    const { p } = decodeTile(read(`world/t_${tile}.bin`)).roads.find((r) => r.id === id)!;
    const crossing: string[] = [];
    let checked = 0;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const [ax, az, bx, bz] = [p[i], p[i + 1], p[i + 2], p[i + 3]];
      for (const g of guards) {
        if (Math.hypot((g.ax + g.bx) / 2 - x, (g.az + g.bz) / 2 - z) > 6) continue;
        checked++;
        if (side(ax, az, bx, bz, g.ax, g.az) * side(ax, az, bx, bz, g.bx, g.bz) < 0
          && side(g.ax, g.az, g.bx, g.bz, ax, az) * side(g.ax, g.az, g.bx, g.bz, bx, bz) < 0) crossing.push(`${id}: ${g.ax.toFixed(2)}, ${g.az.toFixed(2)} → ${g.bx.toFixed(2)}, ${g.bz.toFixed(2)}`);
      }
    }
    expect.soft(crossing).toEqual([]);
    // V okolí zábrany jsou, jinak by zkouška nic neověřovala.
    expect(checked).toBeGreaterThan(0);
  }
});
