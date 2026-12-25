import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile, tileFile, tileOf } from '../../src/data/worldCodec.mjs';
import type { TileData } from '../../src/data/types';
import { TREE_KINDS } from '../../src/world/treeKinds';
import { TREE_SHAPE } from '../../src/world/treeShapes';
import { Terrain } from '../../src/world/Terrain';
import { RiverMask } from '../../src/world/river';
import { joinRiver } from '../../src/world/riverPools.mjs';
import { plantTile } from '../../src/world/planting';
import { layoutLamps } from '../../src/city/lampLayout';
import { inFootprint, temporaryFootprints, temporarySiteAt, type Footprint } from '../../src/world/temporarySites';
import * as beach from '../../src/attractions/riverBeachLogic';
import { FAIR_CENTER, FAIR_COASTER_RADIUS_X } from '../../src/attractions/fairLogic';
import { BEER_GARDENS } from '../../src/city/beerGardenPlaces';
import { fitnessEquipmentForSite } from '../../src/city/outdoorFitnessLayout';
import { pointInRing } from '../../src/core/util';

// Skutečné dlaždice: co dosadí worker zeleně a kam vyjdou lampy, nesmí prorůst žádnou venkovní atrakcí.
const read = (f: string) => readFileSync(new URL(`../../public/data/${f}`, import.meta.url)), json = (f: string) => JSON.parse(read(f).toString());
const site = (name: string, p: { x: number; z: number; h: number }, hw: number, hl: number): Footprint => ({ kind: 'fair', name, x: p.x, z: p.z, heading: p.h, hw, hl });
const temporary = temporaryFootprints();
const sites: Footprint[] = [
  ...temporary,
  ...beach.COURTS.map((p, i) => site(`lázně: kurt ${i}`, p, 6, 7)), ...beach.KIOSKS.map((p, i) => site(`lázně: kiosek ${i}`, p, 2.6, 1.3)),
  ...beach.TABLES.map((p, i) => site(`lázně: stůl ${i}`, p, 1.2, 1.2)), ...beach.TABLE_TENNIS.map((p, i) => site(`lázně: stolní tenis ${i}`, p, 1, 2)),
  ...beach.LOUNGERS.map((p, i) => site(`lázně: lehátko ${i}`, p, 0.5, 1)), site('lázně: kabiny', beach.CABINS, 3.3, 1), site('lázně: pokladna', beach.BOOTH, 1.5, 1.1),
  ...beach.POOLS.map((p, i) => site(`lázně: brouzdaliště ${i}`, { ...beach.beachPoint(p.u, p.v), h: beach.ALONG }, p.hu, p.hv)),
  site('lázně: věž', beach.PLAY.tower, 1.8, 2.5), site('lázně: houpačka', beach.PLAY.swing, 2.2, 2), site('lázně: pískoviště', beach.PLAY.sandpit, 1.8, 1.8),
  ...BEER_GARDENS.flatMap((g) => [site(`zahrádka ${g.id}: výčep`, g.stall, 1.65, 1.03), ...g.tables.map((p, i) => site(`zahrádka ${g.id}: stůl ${i}`, p, 1.1, 0.8))]),
  ...json('outdoor-fitness.json').places.flatMap((s: Parameters<typeof fitnessEquipmentForSite>[0]) => fitnessEquipmentForSite(s))
    .map((e: { id: string; modelX: number; modelZ: number; heading: number }) => site(`posilovna: ${e.id}`, { x: e.modelX, z: e.modelZ, h: e.heading }, 1, 1)),
];
const tiles = new Map<string, TileData>();
for (const f of sites) for (const a of [-20, 20]) for (const b of [-20, 20]) {
  const file = tileFile(...tileOf(f.x + a, f.z + b));
  if (!tiles.has(file) && existsSync(new URL(`../../public/data/world/${file}`, import.meta.url))) tiles.set(file, decodeTile(read(`world/${file}`)));
}
interface Plant { x: number; z: number; crown: number; low: boolean; planted: boolean; hedge: boolean }
const base = decodeBase(read('world/base.bin'));
const terrain = new Terrain(decodeTerrain(read('terrain.bin')), base.bbox, new RiverMask(base.water, joinRiver(json('river.json'), json('river-levels.json')), base.bbox), 1);
const plants = [...tiles.values()].map((t): Plant[] => {
  const p = plantTile(t, 500, (x, z) => terrain.heightAt(x, z), (x, z) => terrain.isWater(x, z));
  return Array.from({ length: p?.count ?? 0 }, (_, i) => {
    const kind = TREE_KINDS[p!.infos[i * 3]], shape = TREE_SHAPE[kind], s = p!.infos[i * 3 + 2] / shape.height;
    return { x: p!.matrices[i * 16 + 12], z: p!.matrices[i * 16 + 14], crown: shape.radius * s, low: shape.base * s < 1.5, planted: i >= p!.fixed, hedge: kind.startsWith('plot') };
  });
});
const lamps = [...tiles.values()].flatMap((t) => layoutLamps(t.roads, t.areas, { blocked: (x, z) => !!temporarySiteAt(x, z, 0.4) }).filter((l) => !l.bridge));
const hits = <T extends { x: number; z: number }>(list: T[], gap: (f: Footprint, p: T) => number) => list.flatMap((p) => sites.filter((f) => inFootprint(f, p.x, p.z, gap(f, p))).map((f) => `${f.name} @${p.x.toFixed(1)},${p.z.toFixed(1)}`));

describe('zeleň a lampy u venkovních atrakcí', () => {
  const trees = plants.flat().filter((p) => !p.hedge);
  it('žádný strom, keř ani živý plot nestojí v atrakci', () => {
    expect(trees.length).toBeGreaterThan(3000);
    expect(hits(trees, () => 0.3)).toEqual([]);
    expect(hits(plants.flat().filter((p) => p.hedge), () => 0)).toEqual([]);
  });

  it('koruna nezasahuje do kola, kolotočů ani dráhy a mezi lidmi na pouti nejsou keře', () => {
    const rides = temporary.filter((f) => f.kind === 'fair' && !f.name.startsWith('fair-stall'));
    expect(rides).toHaveLength(4);
    expect(trees.filter((p) => rides.some((f) => inFootprint(f, p.x, p.z, Math.max(1.5, p.planted ? p.crown : 0))))).toEqual([]);
    expect(trees.filter((p) => p.planted && p.low && ((p.x - FAIR_CENTER.x) / 42) ** 2 + ((p.z - FAIR_CENTER.z) / 30) ** 2 < 1)).toEqual([]);
    // okolí pouti nezůstane holé
    expect(trees.filter((p) => Math.hypot(p.x - FAIR_CENTER.x, p.z - FAIR_CENTER.z) < 110).length).toBeGreaterThan(40);
  });

  it('od středu pouti se dá dojít ke každé atrakci bez kmene v cestě', () => {
    const rides = temporary.filter((f) => f.kind === 'fair' && !f.name.startsWith('fair-stall'));
    // k dráze se jde na její východní konec, blíž ke středu pouti
    for (const f of rides) for (let u = 0, tx = f.name === 'fair-coaster' ? f.x + FAIR_COASTER_RADIUS_X : f.x; u <= 1; u += 0.02) {
      const x = FAIR_CENTER.x + (tx - FAIR_CENTER.x) * u, z = FAIR_CENTER.z + (f.z - FAIR_CENTER.z) * u;
      if (inFootprint(f, x, z)) break;
      expect(trees.filter((p) => p.planted && Math.hypot(p.x - x, p.z - z) < 2.4), f.name).toEqual([]);
    }
  });

  it('dosázené stromy nejsou na hřištích', () => {
    const found: string[] = []; let areas = 0;
    [...tiles.values()].forEach((t, i) => {
      for (const a of t.areas) if (a.k.startsWith('pitch') || a.k === 'playground') {
        areas++;
        for (const p of plants[i]) if (p.planted && pointInRing(p.x, p.z, a.p) && !a.holes?.some((h) => pointInRing(p.x, p.z, h))) found.push(`strom ${a.k} @${p.x},${p.z}`);
      }
    });
    expect(areas).toBeGreaterThan(20);
    expect(found).toEqual([]);
  });

  it('lampa nestojí v atrakci', () => { expect(hits(lamps, () => 0.2)).toEqual([]); });

  it('lavičky, koše a další mobiliář nestojí ve stálé atrakci (dočasné plochy ho po dobu sezóny skryjí)', () => {
    const furn = [...tiles.values()].flatMap((t) => Array.from({ length: (t.furn?.length ?? 0) / 4 }, (_, i) => ({ x: t.furn![i * 4], z: t.furn![i * 4 + 1] })));
    expect(furn.length).toBeGreaterThan(100);
    expect(hits(furn, () => 0).filter((s) => !temporary.some((f) => s.startsWith(`${f.name} @`)))).toEqual([]);
  });
});
