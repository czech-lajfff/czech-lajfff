import { readFileSync } from 'node:fs';
import { Scene } from 'three';
import { expect, it } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { Terrain } from '../../src/world/Terrain';
import { RiverMask } from '../../src/world/river';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { cutQuays, Embankments } from '../../src/world/embankment';
import { RASIN_WIDTH, promenadeTiles, quayProfile, type Span } from '../../src/world/promenades';
import { GameTime } from '../../src/core/GameTime';
import { readRiver } from '../../tools/lib/river-files.mjs';

it('říční zeď Rašínova nábřeží neprostupuje předmostím Palackého mostu a první klenba zůstává v plné výšce', () => {
  const read = (f: string) => readFileSync('public/data/' + f);
  const base = decodeBase(read('world/base.bin'));
  const grid = decodeTerrain(read('terrain.bin'));
  const quays = fitStartTerrain(grid, base);
  levelStreetGround(grid);
  const terrain = new Terrain(grid, base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
  const bridges = new Bridges(base, terrain);
  cutQuays(quays, terrain, bridges);
  const col = new Collision(terrain, bridges);
  const world = { onTileLoaded: [] as ((t: unknown) => void)[], onTileUnloaded: [] };
  const emb = new Embankments(world as never, new Scene(), col, { addFixed() {}, removeChunk() {} } as never, new GameTime(), quays);
  for (const k of ['-2,3', '-2,2', '-2,4', '-1,4']) {
    const [tx, tz] = k.split(',').map(Number);
    const td = decodeTile(read(`world/t_${tx}_${tz}.bin`));
    for (const fn of world.onTileLoaded) fn({ key: k, data: td });
  }
  while (emb.refresh()) { /* přestavba */ }

  // Žádný vrchol zdi, lemu ani koruny nesmí v otvoru předmostí Palackého mostu
  // (z = 1604..1624,5; včetně trasy way/200172057) vyčnívat nad úroveň mostovky (12,47 m).
  const pokes: string[] = [];
  emb.group.traverse(obj => {
    const pos = (obj as { geometry?: { attributes?: { position?: { count: number; getX(i: number): number; getY(i: number): number; getZ(i: number): number } } } }).geometry?.attributes?.position;
    if (!pos) return;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      if (x > -538 && x < -525 && z > 1604 && z < 1624.5 && y > 12.49) {
        pokes.push(`(${x.toFixed(2)}, ${y.toFixed(2)}, ${z.toFixed(2)})`);
      }
    }
  });
  expect(pokes).toEqual([]);

  // První klenba (střed z = 1635,96; ostění od z = 1633,16) drží plný profil (front = 12, rise = 1,8).
  const p = quayProfile({ x: -547.5, z: 1633.16, nx: 1, nz: 0, s: 0 }, RASIN_WIDTH);
  expect(p.front).toBeCloseTo(12, 6);
  expect(p.rise).toBeCloseTo(1.8, 6);
}, 30_000);

it('úsek ležící celý mezi head a end přístupu bez vnitřního řezu dostane opening: true', () => {
  // Využívá reálný záznam z promenadeSurvey.ts: [-461, 2236, -462, 2227, 23] (toe z=2236, head z=2227, end z=2224).
  const spanToe: Span = {
    a: { x: -461, z: 2236, nx: 1, nz: 0, s: 0 },
    b: { x: -461.5, z: 2231, nx: 1, nz: 0, s: 5 },
  };
  const spanLanding: Span = {
    a: { x: -462, z: 2226.5, nx: 1, nz: 0, s: 9.5 },
    b: { x: -462, z: 2225, nx: 1, nz: 0, s: 11 },
  };
  const tiles = promenadeTiles({ p: [] }, () => new Map([['t', [spanToe, spanLanding]]]), () => true);
  const out = tiles.get('t')!;
  const landing = out.find(s => Math.abs(s.a.z - 2226.5) < 0.01 && Math.abs(s.b.z - 2225) < 0.01);
  expect(landing).toBeDefined();
  expect(landing!.opening).toBe(true);
});
