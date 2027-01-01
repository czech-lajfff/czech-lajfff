// Křižovatka u severního konce Čechova mostu leží na profilu mostu: výplň mezer mezi pásy ve výšce ulice ji nesmí prorazit
// (zubatá dlažba a tmavé klíny, koleje vystupující a zanořené).
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile, unpackTerrainSync, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import { CECH_SETT, cutCechAsphalt } from '../../src/roads/cechSett';
import { KIND } from '../../src/roads/roadGeometry';
import { RoadIndex } from '../../src/roads/workerRoads';
import { Bridges } from '../../src/world/Bridges';
import { RiverMask } from '../../src/world/river';
import { joinRiver } from '../../src/world/riverPools.mjs';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { Terrain } from '../../src/world/Terrain';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { toLocal } from '../../src/geo/proj';
import { pointInRing } from '../../src/core/util';
import { deckFrame } from '../../src/world/bridgeEdges';
import { HISTORIC_DECKS } from '../../src/world/historicBridgeLayout';

const read = (file: string) => readFileSync(`public/data/${file}`);
const json = (file: string) => JSON.parse(read(file).toString());

describe('severní předmostí Čechova mostu', () => {
  let worst = 0, samples = 0, holes = 0, setts = 0, gaps = 0, covered = 0, walls = 0;
  let asphaltTop: number[];
  const asphalt: string[] = [];
  /** vzdálenost uvnitř obrysu dlažby od jeho nejbližší strany (venku záporná) */
  const inset = (x: number, z: number) => Math.min(...CECH_SETT.map(([ax, az], k) => {
    const [bx, bz] = CECH_SETT[(k + 1) % CECH_SETT.length];
    return ((bx - ax) * (z - az) - (bz - az) * (x - ax)) / Math.hypot(bx - ax, bz - az);
  }));
  beforeAll(() => {
    const base = decodeBase(unpackWorldSync(read('world/base.bin')));
    const grid = decodeTerrain(unpackTerrainSync(read('terrain.bin')));
    fitStartTerrain(grid, base);
    levelStreetGround(grid);
    const terrain = new Terrain(grid, base.bbox, new RiverMask(base.water, joinRiver(json('river.json'), json('river-levels.json')), base.bbox), 1);
    const cech = new Bridges(base, terrain).cech!;
    const geo = new RoadIndex(readRoads('public/data/roads.bin')).build(decodeTile(unpackWorldSync(read('world/t_-1_-2.bin'))), grid, cech.deckAt);
    const triangles: number[][] = [];
    for (const g of geo) if (g) for (let i = 0; i < g.index.length; i += 3) triangles.push([...[g.index[i], g.index[i + 1], g.index[i + 2]].flatMap((j) => [g.position[3 * j], g.position[3 * j + 1], g.position[3 * j + 2]]), Math.floor(g.road[4 * g.index[i] + 3])]);
    const flip = inset(-332, -712) < 0 ? -1 : 1;
    const flip2 = (x: number, z: number) => flip * inset(x, z) > -0.25;
    // zídka výplně pod mostovkou nesmí horní hranou vyčnívat z dlažby
    for (const g of geo) if (g) for (const i of g.index) {
      const x = g.position[3 * i], y = g.position[3 * i + 1], z = g.position[3 * i + 2], c = Math.floor(g.road[4 * i + 3]), deck = cech.deckAt(x, z);
      if (((c >> 8) & 15) === KIND.curb && c & 8 && g.road[4 * i] < -0.5 && flip2(x, z) && deck !== null && y > 9 && y > deck) walls++;
    }
    // asfalt mostu končí na obrysu dlažby: jeho nepravidelný okraj by přes ni dělal schody
    asphaltTop = cutCechAsphalt(cech.asphalt);
    for (let i = 0; i < asphaltTop.length; i += 9)
      if (flip * inset((asphaltTop[i] + asphaltTop[i + 3] + asphaltTop[i + 6]) / 3, (asphaltTop[i + 2] + asphaltTop[i + 5] + asphaltTop[i + 8]) / 3) > 0.01) covered++;
    for (let x = -364.99; x <= -322; x += 0.5) for (let z = -717.99; z <= -692; z += 0.5) {
      const deck = cech.deckAt(x, z);
      if (deck === null) continue;
      let top = -Infinity, code = 0;
      for (const [ax, ay, az, bx, by, bz, cx, cy, cz, c] of triangles) {
        if (Math.min(ax, bx, cx) > x || Math.max(ax, bx, cx) < x || Math.min(az, bz, cz) > z || Math.max(az, bz, cz) < z) continue;
        const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
        if (Math.abs(d) < 1e-9) continue;
        const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d, v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
        if (u < 0 || v < 0 || u + v > 1) continue;
        const y = u * ay + v * by + (1 - u - v) * cy;
        if (y > top) { top = y; code = c; }
      }
      // díra v povrchu u západního přechodu: skrz ni bylo vidět svislou stěnu výplně jako tenkou tyčku
      if (x > -351 && x < -348.5 && z > -702.5 && z < -700.5 && top < 11) holes++;
      // uvnitř obrysu je vozovka i pás trati v kostkách (štěrk, přechody a čáry mají svůj povrch)
      const kind = (code >> 8) & 15;
      if (top >= 9 && flip * inset(x, z) > 0.5 && (kind === KIND.carriage || kind === KIND.nonAsphalt || (kind === KIND.tram && !(code & 64)))) {
        if (code & 128) setts++; else asphalt.push(`${x.toFixed(1)},${z.toFixed(1)}`);
      }
      // ústí mostu: povrch tu po ořezu asfaltu mostu musí dát dlaždice (východněji je už chodník mostovky)
      if (flip * inset(x, z) > 0.3 && x < -326 && z > -712 && top < 9) gaps++;
      // pod mostovkou vede jen spodní vozovka
      if (top < 9) continue;
      samples++;
      worst = Math.max(worst, top - deck);
    }
  }, 120_000);

  it('nic neční nad profil mostu o víc než 15 cm', () => {
    expect(samples).toBeGreaterThan(2000);
    expect(worst).toBeLessThan(0.15);
  });

  it('obrys dlažby je konvexní: ořez po polorovinách jinak uvnitř nechá asfalt', () => {
    const turns = CECH_SETT.map(([ax, az], k) => {
      const [bx, bz] = CECH_SETT[(k + 1) % CECH_SETT.length], [cx, cz] = CECH_SETT[(k + 2) % CECH_SETT.length];
      return Math.sign((bx - ax) * (cz - bz) - (bz - az) * (cx - bx));
    });
    expect(new Set(turns).size).toBe(1);
  });

  it('v obrysu dlažby nejsou ostrůvky asfaltu a u přechodu není díra', () => {
    expect(setts).toBeGreaterThan(500);
    expect(asphalt).toEqual([]);
    expect(holes).toBe(0);
    expect(gaps).toBe(0);
    expect(covered).toBe(0);
    expect(walls).toBe(0);
  });

  it('asfalt nezabíhá zoubkem do jihovýchodního chodníku', () => {
    const { a, b } = HISTORIC_DECKS[0], [ax, az] = toLocal(...a);
    const { ux, uz } = deckFrame(ax, az, ...toLocal(...b));
    const asphaltAt = (s: number, u: number) => {
      const x = ax + s * ux + u * uz, z = az + s * uz - u * ux;
      for (let i = 0; i < asphaltTop.length; i += 9) {
        const [ax, , az, bx, , bz, cx, , cz] = asphaltTop.slice(i, i + 9);
        if (pointInRing(x, z, [ax, az, bx, bz, cx, cz])) return true;
      }
      return false;
    };
    expect(asphaltAt(176.05, -7.45)).toBe(false);
    expect(asphaltAt(176.05, -5)).toBe(true);
    expect(asphaltAt(180.2, -9.5)).toBe(true);
  });
});
