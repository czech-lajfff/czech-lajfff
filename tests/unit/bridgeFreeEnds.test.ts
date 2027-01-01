// Za volným koncem mostu nesmí půlkruhový přesah desky držet postavu ani auto pod terénem (skok po jeho konci).
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { Polyline } from '../../src/core/util';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { RiverMask } from '../../src/world/river';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { Terrain } from '../../src/world/Terrain';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { nextTurn } from '../lib/nextTurn';

const read = (file: string) => readFileSync('public/data/' + file);

// [most, x, z volného konce, navazující cesta]
const ENDS: [number, number, number, number][] = [
  // Jižní spojka u Spořilovské: všechny čtyři vzdálené konce
  [1240416828, 4089, 4069.2, 353476944], [1240416828, 4046.1, 4127.6, 4916758],
  [1320073815, 4054.5, 4140.9, 592151036], [892766996, 4098, 4083.2, 353476945],
  // další konce různých tříd
  [8103310, 4333.1, -1842, 24558448], [74585294, -1821, -957.3, 239399134],
  [1104611538, -1207.2, 5334.3, 4890670], [22823896, 4082.9, 2886.4, 33576413],
  [863800708, 2915.6, -1771.4, 863800709], [13487135, 1091.9, -2115.5, 242546583],
  [25923937, 2714.1, 5536.7, 25923939], [33235606, 5947.7, 2921, 23040992],
  [22737083, 3128, 2533.6, 22737082], [24731712, 3894, -912.9, 1530947410],
];

let terrain: Terrain, bridges: Bridges, collision: Collision;
let base: ReturnType<typeof decodeBase>, grid: ReturnType<typeof decodeTerrain>;
beforeAll(async () => {
  await nextTurn();
  base = decodeBase(read('world/base.bin'));
  grid = decodeTerrain(read('terrain.bin'));
  fitStartTerrain(grid, base);
  levelStreetGround(grid);
  terrain = new Terrain(grid, base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
});
beforeAll(async () => {
  await nextTurn();
  bridges = new Bridges(base, terrain);
  collision = new Collision(terrain, bridges);
});

/** Most 8 m před koncem a navazující cesta 30 m za ním. */
function path(bridgeId: number, x: number, z: number, roadId: number) {
  const bridge = base.bridges.find((b) => b.id === bridgeId)!, n = bridge.p.length;
  const first = Math.hypot(bridge.p[0] - x, bridge.p[1] - z) < Math.hypot(bridge.p[n - 2] - x, bridge.p[n - 1] - z);
  const [nx, nz] = first ? [bridge.p[2], bridge.p[3]] : [bridge.p[n - 4], bridge.p[n - 3]];
  const length = Math.hypot(nx - x, nz - z), back = Math.min(8, length);
  const key = `${Math.floor(x / 500)}_${Math.floor(z / 500)}`;
  const around = [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dz) => {
    const [tx, tz] = key.split('_').map(Number);
    try { return decodeTile(read(`world/t_${tx + dx}_${tz + dz}.bin`)); } catch { return null; }
  }));
  const road = around.flatMap((t) => t?.roads ?? []).find((r) => r.id === roadId)!;
  const m = road.p.length;
  const points = Array.from(road.p);
  if (Math.hypot(road.p[0] - x, road.p[1] - z) > Math.hypot(road.p[m - 2] - x, road.p[m - 1] - z)) {
    points.length = 0;
    for (let k = m - 2; k >= 0; k -= 2) points.push(road.p[k], road.p[k + 1]);
  }
  const line = new Polyline([x + (nx - x) / length * back, z + (nz - z) / length * back, ...points]);
  return { line, length: Math.min(line.length, back + 30) };
}

describe('volné konce mostů', () => {
  it.each(ENDS)('%i u %d, %d: provoz i chodec projedou na navazující cestu %i bez skoku', (bridge, x, z, road) => {
    const { line, length } = path(bridge, x, z, road);
    // Doprava předává vodítko nad koly (`c.y + 1.5`), chodec o krok.
    for (const lift of [1.5, 0.5]) for (const dir of [1, -1]) {
      let y: number | undefined, worst = 0, where = '';
      for (let s = 0; s <= length; s += 0.25) {
        const [px, pz] = line.sample(dir > 0 ? s : length - s);
        const g = collision.groundAt(px, pz, y === undefined ? (dir > 0 ? Infinity : terrain.heightAt(px, pz) + 0.5) : y + lift);
        if (y !== undefined && Math.abs(g.y - y) > worst) { worst = Math.abs(g.y - y); where = `${px.toFixed(1)}, ${pz.toFixed(1)}`; }
        y = g.y;
      }
      expect(worst, `směr ${dir}, vodítko ${lift}, ${where}`).toBeLessThan(0.5);
    }
  });

  it('navazující díly téže desky drží výšku i nad terénem přes společný uzel', () => {
    // Styky dílů Jižní spojky, kde desku drží jen přesah: nejsou to volné konce, ani když je opora nad deskou.
    for (const [x, z] of [[4170, 4054.5], [4173.5, 4060], [4166.6, 4035.4]]) {
      const y = bridges.deckAt(x, z);
      expect(y, `${x}, ${z}`).not.toBeNull();
      expect(bridges.deckAt(x, z, undefined, undefined, undefined, undefined, y! + 1), `${x}, ${z}`).toBe(y);
    }
  });

  it('za volným koncem nad terénem zůstává přesah jako dřív', () => {
    // Konec desky leží nad terénem: přesah dál přemostí mezeru.
    const x = 4089.5, z = 4068.4, y = bridges.deckAt(x, z)!;
    expect(y).toBeGreaterThan(41.9);
    expect(bridges.deckAt(x, z, undefined, undefined, undefined, undefined, y - 1)).toBe(y);
    expect(bridges.deckAt(x, z, undefined, undefined, undefined, undefined, y + 1)).toBeNull();
  });

  it('vyřazený přesah nezakryje vyšší přesah jiné desky a neodhalí nižší', () => {
    // Bez desky v ose: volný konec v 4 m a přesah navazující desky, terén v 6 m.
    const free = { ax: -10, az: 0, bx: 0, bz: 0, ha: 4, hb: 4, hw: 5, id: 1, freeEnds: [[0, 0, 1, 0]] };
    const joined = (h: number) => ({ ax: 10, az: 0, bx: 4, bz: 0, ha: h, hb: h, hw: 5, id: 2 });
    const at = (segments: object[]) => {
      const sample = Object.create(Bridges.prototype) as Bridges;
      Object.assign(sample, { segsAt: () => segments, stefanikDeckAt: () => null });
      return sample.deckAt(2, 0, undefined, undefined, undefined, undefined, 6);
    };
    for (const order of [(s: object[]) => s, (s: object[]) => [...s].reverse()]) {
      expect(at(order([free, joined(5)]))).toBe(5);
      expect(at(order([free, joined(4)]))).toBe(4);
      expect(at(order([free, joined(3)]))).toBeNull();
      expect(at(order([free]))).toBeNull();
    }
  });
});
