import { preparedTest } from '../lib/preparedTest';
import { readFileSync, readdirSync } from 'node:fs';
import { expect } from 'vitest';
import { pointInRing } from '../../src/core/util';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import type { RoadRec } from '../../src/data/types';
import { packArcades, unpackArcades } from '../../src/world/arcades';
import { markArcades, type PlacedBuilding } from '../../src/world/buildingGeometry';
import { isArcade } from '../../src/world/passageRoad';
import { Collision } from '../../src/world/Collision';

const WORLD = 'public/data/world/';
/** poloměr postavy (Player.ts) */
const BODY = 0.35;
/** Osa cesty v OSM vede místy těsně u pilíře; postava ho smí obejít nejvýš o tolik metrů. */
const ASIDE = 1.5;
/** „dům cesta“, kde průchod nevede: důvod u každé položky. Seznam se smí jen zkracovat. */
const KNOWN = new Set([
  // cesta pokračuje do souseda, který podloubí nemá (U Tří kominíčků, tři domy s výškou 4,3 m, Šternberský palác)
  '27859040 1214756460', '173673103 132068442', '173673132 132068442', '30927935 484954258', '74163 136122213',
  // cesta v OSM končí uvnitř domu za zadní stěnou
  '30323556 1170982751',
  // osa v OSM končí 0,2 m za lícem zadní stěny
  '4444474 34114704',
]);

/** Kam nejdál po cestě `line` postava dojde (index bodu), když smí uhnout do strany. */
function walk(line: [number, number][], free: (x: number, z: number) => boolean): number {
  const G = 0.15;
  const near = (x: number, z: number) => {
    let best = -1, d = ASIDE;
    for (let k = 0; k < line.length; k++) {
      const dx = line[k][0] - x, dz = line[k][1] - z;
      if (Math.abs(dx) > d || Math.abs(dz) > d) continue;
      const l = Math.hypot(dx, dz);
      if (l <= d) { d = l; best = k; }
    }
    return best;
  };
  const seen = new Set<number>(), qi: number[] = [], qj: number[] = [];
  let far = -1;
  const visit = (i: number, j: number, first = false) => {
    const id = (i + 131072) * 262144 + (j + 131072);
    if (seen.has(id)) return;
    const k = near(i * G, j * G);
    // začátek: kdekoli v průřezu na začátku cesty
    if (first && k > 3) return;
    seen.add(id);
    if (k < 0 || !free(i * G, j * G)) return;
    qi.push(i); qj.push(j); far = Math.max(far, k);
  };
  const i0 = Math.round(line[0][0] / G), j0 = Math.round(line[0][1] / G), r = Math.ceil(ASIDE / G);
  for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) visit(i0 + i, j0 + j, true);
  for (let q = 0; q < qi.length; q++) { const i = qi[q], j = qj[q]; visit(i + 1, j); visit(i - 1, j); visit(i, j + 1); visit(i, j - 1); }
  return far;
}

preparedTest('žádná cesta podloubím není přehrazená stěnou ani pilířem (skutečné dlaždice)', 7, function* () {
  const houses = new Set<number>(), ways = new Set<number>();
  const blocked: string[] = [], known: string[] = [];
  const files = readdirSync(WORLD).filter((f) => /^t_/.test(f));
  const terrain = { bbox: { minX: -6000, minZ: -6000, maxX: 6000, maxZ: 6000 }, heightAt: () => 0, water: { pool: () => 0, levels: [0] } };
  const batch = Math.ceil(files.length / 8);
  for (const [i, file] of files.entries()) {
    if (i > 0 && i % batch === 0) yield;
    const tile = decodeTile(readFileSync(WORLD + file));
    const roads = (tile.roads ?? []) as RoadRec[], arcs = roads.filter(isArcade);
    if (!arcs.length) continue;
    const placed = tile.buildings.map((rec) => ({ rec, base: 0, top: rec.h })) as PlacedBuilding[];
    markArcades(placed, roads);
    // stejná cesta dat jako ve hře: worker spočítá podloubí, hlavní vlákno z jeho zprávy staví kolize
    const message = structuredClone(packArcades(placed));
    const infos = placed.map(({ rec, base, top }) => ({ rec, base, top })) as PlacedBuilding[];
    unpackArcades(infos, message);
    const c = new Collision(terrain as never, { walls: [], deckAt: () => null } as never, roads.filter((r) => r.bp && !isArcade(r)).map((r) => r.p));
    c.addTile('t', infos as never, roads);
    for (const { rec, arcades } of infos) {
      if (!arcades?.length) continue;
      houses.add(rec.id);
      for (const { id, p } of arcs) {
        // souvislé části cesty uvnitř domu, body po 0,1 m
        const parts: [number, number][][] = [[]];
        for (let k = 0; k + 3 < p.length; k += 2) {
          const len = Math.hypot(p[k + 2] - p[k], p[k + 3] - p[k + 1]);
          for (let u = 0; u <= len; u += 0.1) {
            const x = p[k] + (p[k + 2] - p[k]) * u / len, z = p[k + 1] + (p[k + 3] - p[k + 1]) * u / len;
            if (pointInRing(x, z, rec.p)) parts[parts.length - 1].push([x, z]);
            else if (parts[parts.length - 1].length) parts.push([]);
          }
        }
        for (const line of parts) {
          if (line.length < 5) continue;
          ways.add(id);
          const reach = walk(line, (x, z) => !c.resolve(x, z, BODY, 0).hit && !c.inside(x, z, 0));
          if (reach >= line.length - 1) continue;
          known.push(`${rec.id} ${id}`);
          if (!KNOWN.has(`${rec.id} ${id}`)) blocked.push(`dům ${rec.id} cesta ${id}: dojde ${(reach / 10).toFixed(1)} z ${(line.length / 10).toFixed(1)} m, stojí u ${line[Math.max(0, reach)].map((v) => v.toFixed(1))}`);
        }
      }
    }
  }
  console.log(`podloubí: ${houses.size} domů, ${ways.size} cest, známých překážek ${known.length}`);
  expect(blocked).toEqual([]);
  expect([...KNOWN].filter((k) => !known.includes(k)), 'místo už je průchozí, smaž ho ze seznamu').toEqual([]);
  // test nesmí projít naprázdno
  expect(houses.size).toBeGreaterThanOrEqual(44);
  expect(ways.size).toBeGreaterThanOrEqual(26);
});
