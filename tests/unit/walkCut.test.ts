import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';

const got = vi.hoisted(() => [] as import('../../src/roads/bankWall').BankPiece[]);
const recording = vi.hoisted(() => ({ on: false }));
vi.mock('../../src/roads/bankWall', async (load) => {
  const real = await load<typeof import('../../src/roads/bankWall')>();
  return { ...real, bankPieces: (...a: Parameters<typeof real.bankPieces>) => { const out = real.bankPieces(...a); if (recording.on) got.push(...out.filter((q) => q.walk)); return out; } };
});

import { bankPieces, type StreetStrip } from '../../src/roads/bankWall';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import type { RailRec, TerrainData, WorldManifest } from '../../src/data/types';
import { RoadIndex } from '../../src/roads/workerRoads';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { cityWalkNodes, cityWalkPieces } from '../../tools/lib/walk-cut';
import type { FromWorker, ToWorker } from '../../src/world/workerProtocol';

// vozovka po ose z = 0 (kraj z = 2), pěšina po z = 6 (bližší okraj z = 5,5), terén vedle 20 cm nad ulicí
const flat = () => 0;
const road: StreetStrip = { id: 1, p: [0, 0, 40, 0], left: 2, right: 2, h: flat };
const path = [{ p: [0, 6, 40, 6], w: 1, h: flat, walk: flat }];
const paved = (z?: number, own = false) => {
  const rail = z === undefined ? undefined : { id: 2, t: 'tram', p: [0, z, 40, z] } as unknown as RailRec;
  const strips = own && rail ? [road, { id: 2, p: rail.p, left: 1.9, right: 1.9, h: flat, drawn: 1.4 }] : [road];
  return bankPieces(strips, path, { minX: 0, minZ: -10, maxX: 40, maxZ: 20 }, () => 0.2, rail && !own ? [rail] : []).filter((q) => q.walk && q.way === 1).length;
};

it('dlažba k pěšině nevznikne, kde by zasáhla do průjezdu tramvaje', () => {
  expect(paved()).toBeGreaterThan(5);
  // kolej u pěšiny, pod přesahem i uvnitř plochy; vlastní i ze sousední dlaždice
  for (const z of [3.7, 5.6, 7.4]) for (const own of [false, true]) expect(paved(z, own), `${z} ${own}`).toBe(0);
  // kresba zajede 5 cm pod vozovku (od z = 1,95): kolej 1,875 m odtud do ní zasahuje, i když od kraje z = 2 ne
  for (const own of [false, true]) expect(paved(0.075, own)).toBe(0);
  // kolej uprostřed vozovky k ploše nedosáhne
  expect(paved(0)).toBe(paved());
});

it('generátor výšek ulic dostane na nábřeží E. Beneše stejné díly jako hra', async () => {
  const read = (file: string) => readFileSync('public/data/' + file);
  const manifest: WorldManifest = JSON.parse(read('world/index.json').toString());
  const bytes = read('world/base.bin'), base = decodeBase(bytes), grid = decodeTerrain(read('terrain.bin')) as TerrainData;
  fitStartTerrain(grid, base);
  levelStreetGround(grid);
  const tiles: [number, number][] = [[-2, -2], [-2, -1]];
  const index = new RoadIndex(readRoads()), generated = cityWalkPieces(tiles, grid, index);
  // uložená maska už pod všemi díly vyřízla: další průchod nic nepřidá
  expect(cityWalkNodes(tiles, grid, index)).toEqual([]);

  let receive!: () => void;
  const local = { onmessage: undefined as unknown as (e: { data: ToWorker }) => void, postMessage(m: FromWorker) { if (m.t === 'tileError') throw Error(JSON.stringify(m)); if (m.t === 'tile') receive(); } };
  vi.stubGlobal('self', local);
  vi.stubGlobal('fetch', async (url: string) => { try { return new Response(new Uint8Array(read(new URL(url).pathname.slice(1)))); } catch { return new Response(null, { status: 404 }); } });
  vi.stubGlobal('window', { addEventListener() {}, setInterval: () => 0 });
  vi.stubGlobal('location', { href: 'http://localhost/' });
  await import('../../src/world/worldWorker');
  vi.stubGlobal('Worker', class { postMessage(data: ToWorker) { local.onmessage({ data }); } });
  const { WorldStream } = await import('../../src/world/WorldStream');
  const transit = JSON.parse(read('transit.json').toString()) as import('../../src/data/types').TransitData;
  const trams = transit.routes.filter((r) => r.mode === 'tram').flatMap((r) => r.variants.map((v) => v.shape));
  new WorldStream(manifest, base, new Uint8Array(bytes).buffer, grid, 'http://localhost/', null, readRiver(), undefined, undefined, trams);
  recording.on = true;
  for (const [tx, tz] of tiles) await new Promise<void>((resolve) => { receive = resolve; local.onmessage({ data: { t: 'tile', tx, tz } }); });
  vi.unstubAllGlobals();

  const list = (pieces: typeof generated) => [...new Set(pieces.filter((q) => q.walk).map((q) => [q.way, q.ax, q.az, q.bx, q.bz, q.walk!.ax, q.walk!.az, q.walk!.bx, q.walk!.bz].map((v) => v.toFixed(2)).join(' ')))].sort();
  expect(list(got).length).toBeGreaterThan(20);
  expect(list(generated)).toEqual(list(got));
}, 120_000);
