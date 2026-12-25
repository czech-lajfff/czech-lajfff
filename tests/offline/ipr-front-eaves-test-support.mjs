// Holé zdi: pás bez oken mezi okapem zdi a střechou. Střecha IPR má jediný (nejnižší) okap na dům,
// jedno nízké křídlo tak dřív připravilo o okna celý dům. Měří se vydaná data celé mapy.
import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { buildingIprLoader, iprDigest } from '../../src/data/ipr3d';
import { decodeTerrain, decodeTile, unpackTerrainSync, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import { ownEaves } from '../../src/world/buildingGeometry';
import { sampleHeight } from '../../src/world/heightfield';
import { frontLevels, joinOnEdge } from '../../src/world/iprFacadeLevels';
import { fitIprRoof, fitRidgeRoofs } from '../../src/world/iprRoof';
import { isHiddenBuilding } from '../../src/world/landmarkRules';
import { partitionRoundRobin } from './test-shards.mjs';
import { publishedHeights, raise } from '../lib/roof-heights';

const read = file => Uint8Array.from(readFileSync('public/data/' + file)).buffer;
const tiles = JSON.parse(readFileSync('src/data/iprBuildingTiles.json', 'utf8')), files = Object.keys(tiles).sort();
const fileOf = id => files.find(file => tiles[file].some(b => b.id === id));
const BLANK = 2.5;

export function registerIprFrontEavesShard(shard, shardCount) {
const tested = partitionRoundRobin(files, shardCount)[shard];
const before = new Map(), after = new Map(), houses = new Map();
let sum = [0, 0], failed = 0;

/** Délka střešního okraje aspoň 2,5 m nad okapem zdi. */
const blank = (joins, eaveOf) => joins.reduce((s, j) =>
  s + (Math.min(j.a[1], j.b[1]) - eaveOf(j) >= BLANK ? Math.hypot(j.a[0] - j.b[0], j.a[2] - j.b[2]) : 0), 0);
const walls = ({ rec }, eaves) => [rec.p, ...(rec.holes ?? [])].flatMap((p, ri) => (eaves?.[ri] ?? []).flatMap((top, i) => {
  if (top === undefined) return [];
  const k = (i + 1) % (p.length / 2);
  return [{ a: [p[2 * i], p[2 * i + 1]], b: [p[2 * k], p[2 * k + 1]], top }];
}));

beforeAll(async () => {
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal('fetch', async path => new Response(read(path.slice(1))));
  const terrainBytes = unpackTerrainSync(read('terrain.bin')), terrain = decodeTerrain(terrainBytes);
  const sha = await iprDigest(terrainBytes), heights = publishedHeights();
  const load = buildingIprLoader('/', terrain.waterLevelAsl, sha);
  for (const file of tested) {
    const [tx, tz] = file.match(/-?\d+/g).map(Number), bytes = read('world/' + file);
    const bound = await load(tx, tz, async () => iprDigest(unpackWorldSync(new Uint8Array(bytes))));
    if (!bound) { failed++; continue; }
    const records = raise(decodeTile(bytes).buildings, terrain, heights);
    const ground = r => Array.from({ length: r.p.length / 2 }, (_, i) => sampleHeight(terrain, r.p[2 * i], r.p[2 * i + 1]));
    const ridges = fitRidgeRoofs(records, bound, r => Math.min(...ground(r)));
    for (const rec of records) {
      const faces = bound.get(rec.id);
      if (!faces || isHiddenBuilding(rec)) continue;
      const ys = ground(rec), base = Math.min(...ys), roof = ridges?.get(rec.id) ?? fitIprRoof(rec, faces, base);
      if (!roof) continue;
      const info = { rec, base, top: Math.max(...ys) + rec.h, iprRoof: roof };
      const eaves = ownEaves(info, (tx + 0.5) * 500, (tz + 0.5) * 500), raised = walls(info, eaves);
      const levels = eaves && frontLevels(roof.joins, raised, roof.eave);
      const was = blank(roof.joins, () => roof.eave), now = blank(roof.joins, j => levels?.get(j) ?? roof.eave);
      sum = [sum[0] + was, sum[1] + now];
      before.set(rec.id, was); after.set(rec.id, now);
      if (eaves) houses.set(rec.id, { roof, raised });
    }
  }
  vi.unstubAllGlobals();
}, 90_000);

describe(`okap podle průčelí, oddíl ${shard + 1}/${shardCount}`, () => {
  it('ubude aspoň 60 % délky holých zdí, žádný dům se nezhorší', () => {
    if (process.env.IPR_FRONT_EAVES_LOG) console.log('holé zdi m', ...sum.map(Math.round), 'domů', before.size, 'zvednutých', houses.size);
    expect(failed).toBe(0);
    expect(sum[0]).toBeGreaterThan(0);
    expect(sum[1]).toBeLessThan(sum[0] * 0.4);
    expect([...before].filter(([id, was]) => after.get(id) > was + 1e-6).map(([id]) => id)).toEqual([]);
  });

  it.each([[32061133, 200, 25], [50060631, 350, 10]].filter(([id]) => tested.includes(fileOf(id))))('dům %i ztratí holé zdi', (id, was, now) => {
    expect(before.get(id)).toBeGreaterThan(was);
    expect(after.get(id)).toBeLessThan(now);
  });

  it('zvednutá zeď nikde nepřesáhne střechu v detailu ani v dálce', () => {
    const over = [];
    for (const [id, { roof, raised }] of houses) for (const { a, b, top } of raised) for (const joins of [roof.joins, roof.farJoins])
      for (const j of joins) if (joinOnEdge(j, ...a, ...b) && Math.min(j.a[1], j.b[1]) < top - 1e-6) over.push(id);
    expect([...new Set(over)]).toEqual([]);
  });
});
}
