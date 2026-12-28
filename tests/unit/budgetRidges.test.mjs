// Kontrola střech IPR v rozpočtu nad skutečnými dlaždicemi centra, jak je postaví worker.
import { webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { BufferAttribute, BufferGeometry } from 'three';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { iprDigest } from '../../src/data/ipr3d';
import { decodeTerrain, tileFile, unpackTerrainSync } from '../../src/data/worldCodec.mjs';
import { packLodPositions } from '../../src/world/Buildings';
import { isCastle } from '../../src/world/castle/castleMesh';
import { makeHasRidge, RIDGE_TOLERANCE } from '../dev/lib/ipr-ridge.mjs';
import { inspectIpr } from '../lib/budgetTiles.mjs';
import { batchRidges, castleRoofs, centreRidges } from '../lib/ipr-ridges.mjs';
import { roofFile } from '../lib/ipr-catalog.mjs';
import { publishedHeights } from '../lib/roof-heights';
import { importWorldWorker } from '../offline/import-world-worker.mjs';
import { workerMessageSignal } from '../offline/worker-message-signal.mjs';

vi.mock('../lib/browser.mjs', () => ({ T: 1 }));

const read = file => Uint8Array.from(readFileSync('public/data/' + file)).buffer;
const keys = Object.keys(centreRidges);
const slivers = ['-1,1', '-2,8']; // průnik sousední plochy s obrysem pod 1 cm²
const near = new Map(), osm = new Map();

beforeAll(async () => {
  Object.values(centreRidges);
  vi.stubGlobal('crypto', webcrypto);
  const bytes = unpackTerrainSync(read('terrain.bin')), terrain = decodeTerrain(bytes), terrainSha = await iprDigest(bytes);
  const manifest = JSON.parse(readFileSync('public/data/world/index.json', 'utf8')), roofHeights = publishedHeights();
  for (const [target, withRoofs] of [[near, true], [osm, false]]) {
    const signal = workerMessageSignal(), messages = [];
    const worker = { postMessage: m => { messages.push(m); signal.notify(); } };
    vi.stubGlobal('self', worker);
    vi.stubGlobal('fetch', async path => path === 'roads.bin' || !withRoofs && keys.some(k => path === 'ipr-3d/' + roofFile(tileFile(...k.split(',').map(Number))))
      ? new Response(null, { status: 404 }) : new Response(read(path)));
    await importWorldWorker();
    worker.onmessage({ data: { t: 'init', dataUrl: '', manifest, terrain, terrainSha, base: read('world/base.bin'), roofHeights } });
    for (const key of withRoofs ? [...keys, ...slivers] : keys) {
      const [tx, tz] = key.split(',').map(Number);
      worker.onmessage({ data: { t: 'tile', tx, tz } });
      const tile = await signal.waitFor(() => messages.find(m => (m.t === 'tile' || /error$/i.test(m.t)) && m.tx === tx && m.tz === tz), 10_000, key);
      expect(tile.t, tile.message).toBe('tile');
      target.set(key, tile.geo.filter(Boolean));
    }
  }
}, 60_000);
afterEach(() => vi.unstubAllGlobals());

/** Výsledek kontroly podrobné vrstvy, když se dlaždice kreslí z `geos`. */
function check(key, geos) {
  const meshes = geos.map(({ position, index }) => {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(position, 3));
    geometry.setIndex(new BufferAttribute(index, 1));
    return { geometry };
  });
  vi.stubGlobal('window', { iprHasRidge: makeHasRidge(RIDGE_TOLERANCE), game: { buildings: { lod: [], lodTiles: [], tiles: new Map([[key, { meshes }]]) } } });
  return inspectIpr({ [key]: centreRidges[key] }).roofs[key].near;
}

it('vynechává právě domy z registru, které kreslí hmota Hradu', () => {
  const registry = JSON.parse(readFileSync('src/data/iprBuildingTiles.json', 'utf8'));
  expect(Object.values(registry).flat().map(e => e.id).filter(isCastle).sort()).toEqual([...castleRoofs].sort());
});

/** Totéž pro blok LOD: stejná geometrie s pozicemi zabalenými do Int16, jak ji drží dávka. */
function checkLod(key, geos) {
  const position = [], index = [];
  for (const g of geos) {
    const base = position.length / 3;
    for (const v of g.position) position.push(v);
    for (const i of g.index) index.push(base + i);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(Float32Array.from(position), 3));
  geometry.setIndex(new BufferAttribute(Uint32Array.from(index), 1));
  packLodPositions(geometry);
  const range = { vertexStart: 0, vertexCount: position.length / 3, indexStart: 0, indexCount: index.length };
  const mesh = { geometry, getGeometryIdAt: () => 0, getGeometryRangeAt: () => range };
  vi.stubGlobal('window', { iprHasRidge: makeHasRidge(RIDGE_TOLERANCE), game: { buildings: { lod: [mesh], lodTiles: [{ key, ids: [0] }], tiles: new Map() } } });
  return inspectIpr({ [key]: centreRidges[key] }).roofs[key].lod;
}

describe.each(keys)('hřebeny IPR v podrobné dlaždici %s', key => {
  it('najde i v bloku LOD s pozicemi Int16, v OSM ne', () => {
    expect(checkLod(key, near.get(key))).toBe(true);
    expect(checkLod(key, osm.get(key))).toBe(false);
  });
  it('najde na nakreslené střeše', () => expect(check(key, near.get(key))).toBe(true));
  it('nenajde na střechách z OSM', () => expect(check(key, osm.get(key))).toBe(false));
  it('nenajde po posunu střech o 20 cm dolů ani bez krytiny u jednoho hřebene', () => {
    const lower = near.get(key).map(g => ({ ...g, position: g.position.map((v, i) => i % 3 === 1 ? v - .2 : v) }));
    expect(check(key, lower)).toBe(false);
    // Bez trojúhelníků do metru od prvního hřebene.
    const [x, y, z] = centreRidges[key][0], probe = makeHasRidge(1);
    const holed = near.get(key).map(g => {
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new BufferAttribute(g.position, 3));
      geometry.setIndex(new BufferAttribute(g.index, 1));
      const index = [];
      for (let i = 0; i < g.index.length; i += 3) if (!probe(geometry, { indexStart: i, indexCount: 3 }, [x, y, z])) index.push(...g.index.subarray(i, i + 3));
      return { position: g.position.slice(), index: Uint32Array.from(index) };
    });
    // Vrcholy zůstávají v bufferu i bez trojúhelníků, proto se odsunou jen ty u hřebene.
    for (const g of holed) for (let i = 0; i < g.position.length; i += 3) if (Math.hypot(g.position[i] - x, g.position[i + 1] - y, g.position[i + 2] - z) < 1) g.position[i + 1] = -99;
    expect(check(key, holed)).toBe(false);
  });
});

it.each(slivers)('dlaždice %s: sonda najde hřeben každého domu, bod se nebere z nepatrného průniku sousedovy plochy', key => {
  const geometries = near.get(key).map(({ position, index }) => {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(position, 3));
    geometry.setIndex(new BufferAttribute(index, 1));
    return geometry;
  });
  const probe = makeHasRidge(RIDGE_TOLERANCE);
  expect(batchRidges[key].filter(point => !geometries.some(g => probe(g, null, point)))).toEqual([]);
});
