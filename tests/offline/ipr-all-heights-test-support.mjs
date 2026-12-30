// Mez 2 000 trojúhelníků na pohled se všemi vydanými kótami střech, jak je dostane hráč (#1419).
// Pevné počty trojúhelníků hlídá ipr-published-parts-test-support.mjs jen s 15 ručně ověřenými kótami.
import { webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, afterEach, expect, it, vi } from 'vitest';
import { Frustum, Matrix4, PerspectiveCamera } from 'three';
import { iprDigest } from '../../src/data/ipr3d';
import { decodeLod, decodeTerrain, encodeLod, encodeOverview, unpackTerrainSync } from '../../src/data/worldCodec.mjs';
import { Buildings } from '../../src/world/Buildings';
import { publishedHeights } from '../lib/roof-heights';
import { importWorldWorker } from './import-world-worker.mjs';
import { stripViews, stripViewTiles } from './ipr-strip-views.mjs';
import { workerMessageSignal } from './worker-message-signal.mjs';

// Všech 18 dlaždic (65 pohledů) trvá místně 21 s, proto se běžně staví jen sedm s nejmenší rezervou a Tržiště (−3/0).
// Největší rozdíly 24. 12. 2026: 1 886 (−2/0), 1 806 (−1/−1), 1 750 (−3/−1), 1 639 (1/−2), 1 638 (−3/1), 1 630 (−5/0),
// 1 587 (1/0), Tržiště 1 321, ostatní nejvýš 1 494 (1/1). Po změně kót nebo střech spusť všechny: IPR_VSECHNY_POHLEDY=1.
const tightTiles = ['-2,0', '-1,-1', '-3,-1', '-3,1', '1,-2', '-5,0', '1,0', '-3,0'];
const tiles = process.env.IPR_VSECHNY_POHLEDY ? stripViewTiles : tightTiles;

const read = file => Uint8Array.from(readFileSync('public/data/' + file)).buffer;

export function registerIprAllHeights() {
  const manifest = JSON.parse(readFileSync('public/data/world/index.json'));
  const overviewBytes = encodeOverview({ bbox: manifest.bbox, areas: [], roads: [], rails: [] });
  const overview = decodeLod(read('world/lod.bin')).tiles;
  const terrainBytes = unpackTerrainSync(read('terrain.bin'));
  const terrain = decodeTerrain(terrainBytes);
  const roofHeights = publishedHeights();
  let applied = 0;

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  // V dlaždici může chybět (−2/1), v celém výběru ne.
  afterAll(() => {
    if (process.env.IPR_VSECHNY_POHLEDY) console.log('DOMY S KÓTOU', applied);
    expect(applied).toBeGreaterThan(20);
  });

  it.each(tiles)('dlaždice %s se všemi kótami drží mez trojúhelníků', async key => {
    expect(roofHeights.size).toBeGreaterThan(13_000);
    const [tx, tz] = key.split(',').map(Number);
    const lod = encodeLod({ tiles: overview.filter(t => t.tx === tx && t.tz === tz) });
    const messages = [], signal = workerMessageSignal();
    const worker = { postMessage(message) { messages.push(message); signal.notify(); } };
    vi.stubGlobal('crypto', webcrypto);
    vi.stubGlobal('self', worker);
    vi.stubGlobal('fetch', async file => file === 'roads.bin' ? new Response(null, { status: 404 })
      : new Response(file === 'world/overview.bin' ? overviewBytes : file === 'world/lod.bin' ? lod : read(file)));
    await importWorldWorker();
    const send = data => worker.onmessage({ data });
    const next = async type => {
      const message = await signal.waitFor(() => {
        const i = messages.findIndex(m => m.t === type || /error$/i.test(m.t));
        return i < 0 ? undefined : messages.splice(i, 1)[0];
      }, 10_000, type);
      expect(message.t, message.message).toBe(type);
      return message;
    };
    const geometry = await import('../../src/world/buildingGeometry');
    const capture = vi.spyOn(geometry, 'buildTileQuadrants');
    send({ t: 'init', dataUrl: '', manifest, terrain, terrainSha: await iprDigest(terrainBytes), base: read('world/base.bin'), roofHeights });
    send({ t: 'far', overviewPx: 16 });
    await next('farDone');
    send({ t: 'tile', tx, tz });
    await next('iprUpgrade');
    send({ t: 'iprApplied', key, ok: true });
    const { geo } = await next('tile');
    const [list, ...geometryInputs] = capture.mock.lastCall;
    capture.mockRestore();
    expect(list.some(b => b.iprRoof)).toBe(true);
    // Worker kóty opravdu použil, nejen přijal: každý z domů s kótou má výšku z ní, ne z OSM (v dlaždicích se střechami IPR jich je málo).
    const surveyed = list.filter(b => roofHeights.has(b.rec.id));
    applied += surveyed.length;
    expect(surveyed.filter(b => !b.rec.fixedTop).map(b => b.rec.id)).toEqual([]);
    // V obou stavech použijeme stejný terén, aby se ploty odvozované
    // z terénu nezapočítaly jako přírůstek způsobený střechami IPR.
    const plain = geometry.buildTileQuadrants(list.map(b => ({ ...b, iprRoof: undefined })), ...geometryInputs);

    const camera = new PerspectiveCamera(62, 16 / 9, .3, 5000);
    const scenes = [geo, plain].map(quads => {
      const scene = new Buildings(manifest);
      scene.addTile(key, tx, tz, [], quads);
      return scene;
    });
    const count = (scene, frustum) => {
      scene.updateLod(camera.position);
      let triangles = 0;
      for (const mesh of scene.tiles.get(key).meshes) {
        if (frustum && !frustum.intersectsObject(mesh)) continue;
        mesh.onBeforeRender({ capabilities: { precision: 'highp' } }, null, camera, mesh.geometry, mesh.material);
        triangles += mesh.geometry.drawRange.count / 3;
        mesh.onAfterRender();
      }
      return triangles;
    };
    for (const [px, py, pz, target, baseline] of stripViews(key, terrain)) {
      camera.position.set(px, py, pz);
      camera.lookAt(...target);
      camera.updateMatrixWorld();
      const frustum = baseline && new Frustum().setFromProjectionMatrix(
        new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      const [on, off] = scenes.map(scene => count(scene, frustum));
      if (process.env.IPR_VSECHNY_POHLEDY) console.log('POHLED', key, px, pz, on, off, on - off);
      expect(off).toBeGreaterThan(0);
      expect.soft(on - off, `${key} z [${px},${py},${pz}]`).toBeLessThanOrEqual(2000);
    }
  }, 40_000);
}
