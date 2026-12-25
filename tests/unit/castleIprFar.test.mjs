// Lobkowiczký palác a východní brána Hradu jsou v registru střech IPR, kreslí je ale hmota z castle/ (#1411).
// Zdálky dřív přednost dostala střecha IPR a místo loggií a brány stál obyčejný dům.
import { webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { iprDigest } from '../../src/data/ipr3d';
import { decodeLod, decodeTerrain, encodeLod, encodeOverview, unpackTerrainSync } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry } from '../../src/world/buildingGeometry';
import { sampleHeight } from '../../src/world/heightfield';
import { castleRoofs } from '../lib/ipr-ridges.mjs';
import { importWorldWorker } from '../offline/import-world-worker.mjs';
import { workerMessageSignal } from '../offline/worker-message-signal.mjs';
import { publishedHeights, raise } from '../lib/roof-heights';

const read = file => Uint8Array.from(readFileSync('public/data/' + file)).buffer;
afterEach(() => vi.unstubAllGlobals());

const vertices = g => {
  const set = new Set();
  for (let i = 0; i < g.position.length; i += 3) set.add(g.position.slice(i, i + 3).join());
  return set;
};

it('dálková podoba paláce a brány je hmota Hradu i se střechami IPR', async () => {
  const [tx, tz] = [-3, -1], bytes = unpackTerrainSync(read('terrain.bin')), terrain = decodeTerrain(bytes);
  const manifest = JSON.parse(readFileSync('public/data/world/index.json', 'utf8')), roofHeights = publishedHeights();
  const pick = () => decodeLod(read('world/lod.bin')).tiles.filter(t => t.tx === tx && t.tz === tz);
  const lod = encodeLod({ tiles: pick() }), overview = encodeOverview({ bbox: manifest.bbox, areas: [], roads: [], rails: [] });
  const messages = [], signal = workerMessageSignal();
  let send;
  // Další práci worker pustí až po potvrzené výměně.
  const worker = { postMessage: m => {
    messages.push(m);
    signal.notify();
    if (m.t === 'iprUpgrade') queueMicrotask(() => send({ t: 'iprApplied', key: `${m.tx},${m.tz}`, ok: true }));
  } };
  vi.stubGlobal('self', worker);
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal('fetch', async path => path === 'world/overview.bin' ? new Response(overview) : path === 'world/lod.bin' ? new Response(lod.slice())
    : path === 'roads.bin' ? new Response(null, { status: 404 }) : new Response(read(path)));
  await importWorldWorker();
  send = data => worker.onmessage({ data });
  send({ t: 'init', dataUrl: '', manifest, terrain, terrainSha: await iprDigest(bytes), base: read('world/base.bin'), roofHeights });
  send({ t: 'far', overviewPx: 16 });
  await signal.waitFor(() => messages.find(m => m.t === 'farDone'), 20_000, 'farDone');
  send({ t: 'tile', tx, tz });
  await signal.waitFor(() => messages.find(m => m.t === 'tile'), 20_000, 'tile');
  const first = messages.find(m => m.t === 'lodTiles').list[0];
  // Odložený oddíl IPR přijde až po dlaždici jako pozdní výměna.
  const drawn = first.reserveIpr
    ? (await signal.waitFor(() => messages.find(m => m.t === 'iprUpgrade' && m.lod), 5000, 'iprUpgrade')).lod
    : first.geo;

  const height = (x, z) => sampleHeight(terrain, x, z), [tile] = pick();
  raise(tile.buildings, terrain, roofHeights);
  const list = castleRoofs.map(id => {
    const b = tile.buildings.find(b => b.id === id), ground = [];
    for (let i = 0; i < b.p.length; i += 2) ground.push(height(b.p[i], b.p[i + 1]));
    const base = Math.min(...ground);
    return { b: { ...b, h: b.h + Math.max(...ground) - base }, base, tx, tz };
  });
  const all = vertices(drawn);
  for (const item of list) {
    const own = [...vertices(buildLodGeometry([item], height, true))];
    expect(own.length, String(item.b.id)).toBeGreaterThan(8);
    expect(own.filter(v => !all.has(v)), String(item.b.id)).toEqual([]);
  }
}, 60_000);
