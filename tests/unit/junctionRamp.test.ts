// Křižovatka u severního předmostí Štefánikova mostu: mezi kolejemi a rampou nábřeží není díra (#1408).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile, unpackTerrainSync, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import { BANK_CROWN, KIND, RAIL_STEADY, TRAM_LIFT } from '../../src/roads/roadGeometry';
import { RoadIndex } from '../../src/roads/workerRoads';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround, streetHeights } from '../../src/world/streetLevels';
import { Bridges } from '../../src/world/Bridges';
import { RiverMask } from '../../src/world/river';
import { stefanikSurfaceIds } from '../../src/world/stefanikRoadSurface';
import { stefanikRoads } from '../../src/world/stefanikSurface';
import { Terrain } from '../../src/world/Terrain';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { WEDGE } from '../../src/roads/junctionCover';
import { sampleHeight } from '../../src/world/heightfield';
import { RaisedRoads, raisedOf } from '../../src/world/raisedRoads';
import { readRoads } from '../../tools/lib/road-files.mjs';

describe('rampa u kolejí pod Štefánikovým mostem', () => {
  const grid = decodeTerrain(unpackTerrainSync(readFileSync('public/data/terrain.bin')));
  fitStartTerrain(grid, decodeBase(unpackWorldSync(readFileSync('public/data/world/base.bin'))));
  levelStreetGround(grid);
  // Štefánikův most si z kvadrantů ponechá jen jejich základ (stefanikSurface.ts): kresbu bereme až po něm jako hra
  const read = (file: string) => readFileSync('public/data/' + file);
  const world = decodeBase(read('world/base.bin')), ids = stefanikSurfaceIds(world);
  const local = { ...world, bridges: world.bridges.filter((w) => ids.has(w.id)), bridgeRails: world.bridgeRails.filter((r) => ids.has(r.id)) };
  const bridges = new Bridges(local, new Terrain(grid, world.bbox, new RiverMask(world.water, readRiver(), world.bbox), 1));
  const tile = decodeTile(readFileSync('public/data/world/t_0_-2.bin'));
  const tris: number[][][] = [], stone: number[][][] = [];
  const index = new RoadIndex(readRoads('public/data/roads.bin')), built = index.build(tile, grid);
  // rampa začíná na dlaždici 0,-2, klín se zídkami pokračuje na 1,-2
  const east = index.build(decodeTile(readFileSync('public/data/world/t_1_-2.bin')), grid);
  const drawnWest = stefanikRoads(bridges.stefanik!, built)!.roads;
  for (const g of [...drawnWest, ...east]) {
    if (g) for (let t = 0; t < g.index.length; t += 3) {
      const corners = [0, 1, 2].map((k) => { const i = g.index[t + k]; return [g.position[3 * i], g.position[3 * i + 1], g.position[3 * i + 2]]; }), code = g.road[4 * g.index[t] + 3];
      if (g.index[t] === g.index[t + 1]) continue;
      tris.push(corners);
      if (code >> 8 === KIND.curb && code & 8 && (code & 7) === BANK_CROWN) stone.push(corners);
    }
  }
  // krycí plocha mostu (`stefanik-surface`) je samostatná síť a západní část křižovatky kreslí ona
  const deck = bridges.stefanik!.faces.position;
  for (let i = 0; i < deck.length; i += 9) tris.push([0, 3, 6].map((o) => [deck[i + o], deck[i + o + 1], deck[i + o + 2]]));
  /** nejvyšší nakreslený povrch nad bodem, bez svislých zídek */
  const height = (x: number, z: number) => {
    let best = -Infinity;
    for (const [a, b, c] of tris) {
      const d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
      if (Math.abs(d) < 0.01) continue;
      const u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / d, v = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / d;
      if (u >= -1e-4 && v >= -1e-4 && u + v <= 1.0001) best = Math.max(best, u * a[1] + v * b[1] + (1 - u - v) * c[1]);
    }
    return best;
  };

  it('plocha od kolejí k rampě nemá díru ani schod', () => {
    for (const [x, from] of [[473, -911.6], [477, -912.4], [482, -913.6], [486, -913.6], [490, -913.6], [494, -913.6], [498, -913.6]]) for (let z = from, last = height(x, z); z > from - 4.4; z -= 0.2) {
      const y = height(x, z - 0.2);
      expect(Math.abs(y - last), `${x};${(z - 0.2).toFixed(1)}`).toBeLessThan(0.3);
      last = y;
    }
  });

  it('v klínu pod rampou netrčí zídky kolejí', () => {
    // líc zídky: kamenný trojúhelník s výškou nad 0,2 m kolem středu dílu
    for (const [x, z] of [[489.1, -916.1], [499.4, -917.8], [500.3, -918.4], [501.4, -918.1]]) expect(stone.filter((t) => Math.hypot((t[0][0] + t[1][0] + t[2][0]) / 3 - x, (t[0][2] + t[1][2] + t[2][2]) / 3 - z) < 1.3 && Math.max(t[0][1], t[1][1], t[2][1]) - Math.min(t[0][1], t[1][1], t[2][1]) > 0.2).length, `${x};${z}`).toBe(0);
  });

  it('v klínu nezůstala neviditelná překážka ani koruna zídky ve výškách hry', () => {
    const roads = new RaisedRoads();
    let segments = 0;
    for (const [i, geo] of [built, east].entries()) {
      roads.add(String(i), raisedOf(geo)!);
      const banks = geo.find((g) => g?.banks)?.banks ?? new Float32Array();
      for (let k = 0; k < banks.length; k += 7) if ((banks[k] + banks[k + 2]) / 2 > WEDGE.minX && (banks[k] + banks[k + 2]) / 2 < WEDGE.maxX && (banks[k + 1] + banks[k + 3]) / 2 > WEDGE.minZ && (banks[k + 1] + banks[k + 3]) / 2 < WEDGE.maxZ) segments++;
    }
    expect(segments).toBe(0);
    // výška hry nesmí nikde v klínu přečnívat nakreslený povrch ani ležet hluboko pod ním
    for (let x = 486.5; x <= 502.5; x += 1) for (let z = -915.2; z >= -919.4; z -= 0.3) {
      const drawn = height(x, z), game = Math.max(sampleHeight(grid, x, z), roads.at(x, z));
      expect(Math.abs(drawn - game), `${x};${z.toFixed(1)}`).toBeLessThan(0.2);
    }
  });

  it('pásy připojené mostem drží v shaderu rovinu, ostatní ne', () => {
    let steady = 0;
    for (const [q, g] of drawnWest.entries()) for (let t = 0; t < g.index.length; t++) {
      const code = g.road[4 * g.index[t] + 3];
      if (code >> 8 !== KIND.tram) continue;
      const appended = t >= built[q]!.stefanik!.indices;
      expect(!!(code & RAIL_STEADY)).toBe(appended);
      if (appended) steady++;
    }
    expect(steady).toBeGreaterThan(0);
  });

  it('do tělesa kolejí nezasahuje', () => {
    const street = streetHeights(grid, { minX: 0, minZ: -1000, maxX: 500, maxZ: -500 });
    let seen = 0;
    for (const r of tile.rails) {
      const h = r.t === 'tram' ? street!(r.id) : undefined;
      if (!h) continue;
      for (let k = 0; k + 3 < r.p.length; k += 2) {
        const [ax, az, bx, bz] = [r.p[k], r.p[k + 1], r.p[k + 2], r.p[k + 3]], l = Math.hypot(bx - ax, bz - az);
        for (let s = 0; s <= l; s += 1) {
          const x = ax + (bx - ax) * s / l, z = az + (bz - az) * s / l;
          if (x < 481 || x > 497 || z < -920 || z > -908) continue;
          for (const d of [-1.2, 0, 1.2]) {
            const X = x - (bz - az) / l * d, Z = z + (bx - ax) / l * d;
            expect(height(X, Z) - (h(X, Z) + TRAM_LIFT), `${X.toFixed(1)};${Z.toFixed(1)}`).toBeLessThan(0.1);
          }
          seen++;
        }
      }
    }
    expect(seen).toBeGreaterThan(10);
  });
});
