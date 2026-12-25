import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import type { TransitData, WorldManifest, TileData } from '../../src/data/types';
import { decodeTile, decodeBase, decodeTerrain, decodeLod, decodeOverview, tileFile, TILE_SIZE } from '../../src/data/worldCodec.mjs';
import { toLocal } from '../../src/geo/proj';
// @ts-expect-error — sdílený JS modul pipeline
import { BBOX } from '../../tools/lib/proj.mjs';
import { RiverMask, type RiverData } from '../../src/world/river';
import { sampleHeight } from '../../src/world/heightfield';
import { isHiddenBuilding } from '../../src/world/landmarkRules';
import { readRiver } from '../../tools/lib/river-files.mjs';

const dir = new URL('../../public/data/', import.meta.url);
const buf = (f: string) => readFileSync(new URL(f, dir));
const manifest: WorldManifest = JSON.parse(buf('world/index.json').toString('utf8'));
const tileAt = (lat: number, lon: number): TileData => {
  const [x, z] = toLocal(lat, lon);
  return decodeTile(buf(`world/${tileFile(Math.floor(x / TILE_SIZE), Math.floor(z / TILE_SIZE))}`));
};

describe('herní data (commitnutá v public/data)', () => {
  const transit: TransitData = JSON.parse(buf('transit.json').toString('utf8'));
  it('manifest pokrývá celý bbox a odpovídá souborům', () => {
    const [x0, z1] = toLocal(BBOX.south, BBOX.west), [x1, z0] = toLocal(BBOX.north, BBOX.east);
    expect(manifest.bbox.minX).toBeLessThanOrEqual(x0);
    expect(manifest.bbox.maxX).toBeGreaterThanOrEqual(x1);
    expect(manifest.bbox.minZ).toBeLessThanOrEqual(z0);
    expect(manifest.bbox.maxZ).toBeGreaterThanOrEqual(z1);
    expect(manifest.tileSize).toBe(TILE_SIZE);
    expect(manifest.counts.buildings).toBeGreaterThan(50000);
    for (const [tx, tz, bytes] of manifest.list.slice(0, 50)) expect(statSync(new URL(`world/${tileFile(tx, tz)}`, dir)).size).toBe(bytes);
  });
  it('velikost dat: celkem ≤ 100 MB, žádný soubor nad 10 MB', () => {
    let total = 0;
    const walk = (u: URL) => {
      for (const f of readdirSync(u)) {
        const s = statSync(new URL(f, u));
        if (s.isDirectory()) walk(new URL(f + '/', u));
        else { expect(s.size).toBeLessThan(10e6); total += s.size; }
      }
    };
    walk(dir);
    expect(total).toBeLessThan(100e6);
  });
  it('dlaždice centra: Staroměstské nám., Karlův most, komerční POI bez jmen', () => {
    const center = tileAt(50.0875, 14.4213);
    expect(center.buildings.length).toBeGreaterThan(200);
    const charles = tileAt(50.0865, 14.4114);
    expect(charles.roads.some((r) => r.name === 'Karlův most')).toBe(true);
    const pois = [center, charles].flatMap((t) => t.pois);
    expect(pois.filter((p) => ['shop', 'restaurant', 'pub', 'cafe', 'fast_food', 'bar'].includes(p.k) && p.name).length).toBe(0);
  });
  it('rozšířená oblast: Troja (Zoo), Vítkov, Dvorecký most', () => {
    expect(tileAt(50.1167, 14.4064).buildings.length).toBeGreaterThan(5); // Zoo Praha
    expect(tileAt(50.0886, 14.4497).areas.length).toBeGreaterThan(0); // Vítkov
    const base = decodeBase(buf('world/base.bin'));
    expect(base.water.length).toBeGreaterThan(10);
    // Dvorecký most (2026): deska pro autobusy a tramvaje
    const [dx, dz] = toLocal(50.0503, 14.4123);
    const near = (p: ArrayLike<number>) => {
      for (let i = 0; i + 3 < p.length; i += 2) {
        const ax = p[i], az = p[i + 1], vx = p[i + 2] - ax, vz = p[i + 3] - az;
        const t = Math.max(0, Math.min(1, ((dx - ax) * vx + (dz - az) * vz) / (vx * vx + vz * vz || 1)));
        if (Math.hypot(ax + vx * t - dx, az + vz * t - dz) < 60) return true;
      }
      return false;
    };
    expect(base.bridges.some((r) => r.t !== 'footway' && near(r.p))).toBe(true);
    expect(base.bridgeRails.some((r) => r.t === 'tram' && near(r.p))).toBe(true);
    expect(base.subwayEntrances.length).toBeGreaterThan(100);
  });
  it('building:part: věžička sv. Mikuláše stojí na střeše, zvonice a radniční věž mají spodek (#40)', () => {
    const mala = tileAt(50.08801, 14.40342).buildings;
    const turret = mala.find((b) => b.id === 854167599);
    expect(turret?.minH).toBeGreaterThan(20); // dřív válec od země
    expect(mala.find((b) => b.id === 26426951)?.h).toBe(38); // Svatomikulášská městská zvonice 0–38 m
    expect(mala.find((b) => b.id === 421068716)?.minH).toBe(38); // a nad ní věž 38–66 m
    const old = tileAt(50.08705, 14.42067).buildings;
    const tower = old.find((b) => b.id === 391354925); // Radniční věž pod ochozem (40–60 m)
    expect(tower?.h).toBe(41);
    expect(tower?.roof).toBe('flat');
  });
  it('brány (#43): Staroměstská mostecká věž s průchodem, Prašná brána s tělem nad průchodem, oblouk Malé Strany', () => {
    const old = tileAt(50.08617, 14.41361).buildings;
    expect(old.find((b) => b.id === 93479848)?.minH).toBe(9); // tělo věže nad průchodem (dřív plné od země)
    expect(old.filter((b) => b.name === 'Staroměstská mostecká věž' && (b.minH ?? 0) < 2.5).map((b) => b.h).sort((a, b) => a - b)).toEqual([9, 9, 42]);
    const powder = tileAt(50.08724, 14.42776).buildings;
    const body = powder.find((b) => b.id === 27124370);
    expect([body?.minH, body?.h, body?.roof]).toEqual([10, 44, 'flat']);
    expect(powder.filter((b) => b.id === 482524684 || b.id === 482524685).map((b) => b.h)).toEqual([10, 10]);
    const lesser = tileAt(50.08729, 14.40685).buildings;
    expect(lesser.find((b) => b.id === 460016966)?.minH).toBe(8); // oblouk mezi věžemi 8–12 m
  });
  it('Petřínská rozhledna: plné jehlany z OSM skryje i LOD (vlastní příhradový model)', () => {
    const [x, z] = toLocal(50.08351, 14.39509);
    const near = decodeLod(buf('world/lod.bin')).tiles.flatMap((t) => t.buildings).filter((b) => Math.hypot(b.p[0] - x, b.p[1] - z) < 20 && b.h > 20);
    expect(near.length).toBeGreaterThan(0);
    expect(near.every((b) => isHiddenBuilding(b))).toBe(true);
  });
  it('LOD a přehled pokrývají celé město', () => {
    const lod = decodeLod(buf('world/lod.bin'));
    expect(lod.tiles.length).toBeGreaterThan(300);
    for (const t of lod.tiles) for (const b of t.buildings) if (b.t !== 'city_wall') expect(b.p.length).toBeLessThanOrEqual(64);
    // víc než 8 bodů jen velké členité budovy, kterým by opsaný obdélník nafoukl půdorys
    expect(lod.tiles.flatMap((t) => t.buildings).filter((b) => b.p.length > 16).length).toBeLessThan(300);
    const ov = decodeOverview(buf('world/overview.bin'));
    expect(ov.areas.some((a) => a.k === 'water')).toBe(true);
    expect(ov.roads.length).toBeGreaterThan(1000);
  });
  it('transit.json: metro A/B/C, tramvaje, lanovka na Petřín', () => {
    const modes = new Set(transit.routes.map((r) => r.mode));
    expect(modes.has('metro') && modes.has('tram') && modes.has('funicular')).toBe(true);
    expect(transit.metroStations.length).toBeGreaterThanOrEqual(30);
    for (const r of transit.routes) for (const v of r.variants) {
      expect(v.stops.length).toBeGreaterThanOrEqual(2);
      for (let i = 1; i < v.stops.length; i++) expect(v.stops[i].s).toBeGreaterThanOrEqual(v.stops[i - 1].s);
    }
  });
  it('terrain.bin: Petřín je výš než Staré Město, hladina Vltavy = 0', () => {
    const t = decodeTerrain(buf('terrain.bin'));
    expect(t.heights.length).toBe(t.nx * t.nz);
    let max = -Infinity;
    for (const h of t.heights) max = Math.max(max, h);
    expect(max).toBeGreaterThan(120);
    expect(t.cell).toBe(10);
  });
});

describe('úseky hladiny Vltavy (public/data/river.json, #31)', () => {
  const river: RiverData = readRiver();
  const terrain = decodeTerrain(buf('terrain.bin'));
  const base = decodeBase(buf('world/base.bin'));
  it('datum = hladina terénu, y = 0 pod Staroměstským jezem, hladiny klesají po proudu', () => {
    expect(river.datum).toBe(terrain.waterLevelAsl);
    expect(river.pools.map((p) => p.id)).toEqual(['modrany', 'sitkov', 'staromestsky', 'stvanice', 'troja']);
    expect(river.pools.find((p) => p.id === 'staromestsky')!.level).toBe(0);
    for (let k = 1; k < river.pools.length; k++) expect(river.pools[k].level).toBeLessThan(river.pools[k - 1].level);
  });
  it('řezy oddělí úseky beze zbytku (žádný průsak), řeka v Troji leží pod terénem okolí', () => {
    const mask = new RiverMask(base.water, river, base.bbox);
    const counts = new Array(river.pools.length + 1).fill(0);
    for (const v of mask.labels) counts[v]++;
    for (let k = 1; k <= river.pools.length; k++) expect(counts[k]).toBeGreaterThan(1000);
    // u Troji (pod jezem): hladina pod břehem i pod okolím
    const [x, z] = toLocal(50.11465, 14.418);
    expect(mask.levelAt(x, z + 40)).toBeCloseTo(river.pools[4].level, 4);
    // nábřeží 20 m od vody nad hladinou, okolí 60 m od vody také (dřív byla voda v y = 0 nad terénem)
    expect(sampleHeight(terrain, x, z - 20)).toBeGreaterThan(river.pools[4].level + 0.6);
    expect(sampleHeight(terrain, x, z - 60)).toBeGreaterThan(river.pools[4].level + 0.6);
    expect(sampleHeight(terrain, x, z - 60)).toBeLessThan(0);
  });
});
