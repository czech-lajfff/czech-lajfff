// Dočasná kombinace jen v paměti Vite. Bez zápisu do dat, registru nebo workeru.
// Postup a otisky: docs/IPR-SAMCOVA-HREBEN.md.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';
import { probes } from '../../tools/ipr-3d/candidates/p1-sever-1.mjs';
import { waitForSim } from '../lib/sim-wait.mjs';

const arg = k => process.argv.find(s => s.startsWith('--' + k + '='))?.slice(k.length + 3);

async function serve(variant) {
  assert.ok(['pred', 'po'].includes(variant));
  const { createServer } = await import('vite');
  const file = 't_1_-2.bin', root = 'public/data/ipr-3d/';
  const tile = readFileSync(arg('tile'));
  const sha = bytes => createHash('sha256').update(bytes).digest('hex');
  assert.equal(sha(tile), '9895b99468db0fa0a43de9e431dec6076f63d5bdbb6f345169e2f879d21ef491');
  const records = probes.map((p, i) => ({ slot: 101 + i, ...p }));
  const manifest = JSON.parse(readFileSync(root + 'manifest.json'));
  const links = JSON.parse(readFileSync(root + 'osm-links.json'));
  const registry = JSON.parse(readFileSync('src/data/iprBuildingTiles.json'));
  assert.ok(!registry[file] && !manifest.tiles.some(t => t.file === file));
  registry[file] = records;
  manifest.tiles.push({ file, slots: records.map(p => p.slot), bytes: tile.length, sha256: sha(tile) });
  links.sources['world/' + file] = sha(readFileSync('public/data/world/' + file));
  assert.equal(links.sources['world/' + file], '6ad3da811a415e0469bf345cb5f1d0cef22f00c950771ba918555f77e89dc227');
  links.buildings.push(...records);
  const overlay = new Map([[file, tile], ['manifest.json', JSON.stringify(manifest)], ['osm-links.json', JSON.stringify(links)]]);
  const server = await createServer({
    cacheDir: 'node_modules/.vite-samcova-' + variant,
    optimizeDeps: { include: ['three/src/extras/Earcut.js'] },
    server: { host: '127.0.0.1', port: Number(arg('port')), strictPort: true },
    plugins: [{
      name: 'samcova-pokus', enforce: 'pre',
      load(id) {
        if (id.endsWith('/src/data/iprBuildingTiles.json')) return JSON.stringify(registry);
      },
      transform(code, id) {
        if (!id.split('?')[0].endsWith('/src/world/worldWorker.ts') || variant !== 'po') return;
        const marker = 'return result.size ? result : null;';
        assert.equal(code.split(marker).length, 2);
        return "import { proposeRidge } from '/tools/ipr-3d/samcova-ridge.mjs';\n" + code.replace(marker, `
          const entries = Array.from(result.values(), b => ({ ...b, faces: selected.get(b.rec.id) }));
          const patch = proposeRidge(entries, fitIprRoof);
          if (patch) result.get(patch.rec.id).iprRoof = patch.iprRoof;
          ${marker}`);
      },
      configureServer(s) {
        s.middlewares.use('/data/ipr-3d', (req, res, next) => {
          const value = overlay.get(req.url.slice(1));
          if (!value) return next();
          res.setHeader('Content-Type', typeof value === 'string' ? 'application/json' : 'application/octet-stream');
          res.end(value);
        });
      },
    }],
  });
  await server.listen();
  server.printUrls();
}

if (arg('server')) await serve(arg('server'));
else {
  const out = arg('out') ?? 'test-results/samcova';
  const after = process.argv.includes('--oprava');
  await checkIprBuildingBatch({
    label: 'samcova', tile: [1, -2],
    previous: [{ tile: [1, -1], ridge: [840.1, 6.84, -488.1] }],
    views: [
      ['klimentska', [846, null, -554], [840, 19, -524]],
      ['od-zapadu', [806, 32, -540], [842, 21, -524]],
      ['od-vychodu', [876, 31, -508], [839, 22, -522]],
      ['pres-hranu', [852, 44, -474], [840, 20, -525]],
    ],
    ridges: [[840.2, 24.4, -526.6], [839.41, 24, -527.03]],
    routes: [[[868, -494], [865, -507.2], [859.6, -538.6], [844.7, -541.8], [829, -537.7]]],
    async inspect(page, { key, active }) {
      const collision = await page.evaluate(() => {
        const c = window.game.collision;
        return [[865, -507], [845, -540], [853.173, -530.649], [830, -538]].map(([x, z]) =>
          [c.groundAt(x, z), c.freeSpot(x, z, .35, 2), c.rayDistance(x, z, 843, -527, 11)]);
      });
      if (!active) return { collision };
      const heights = await page.evaluate(async ({ key, after }) => {
        const g = window.game, b = g.buildings, lod = b.lod[0];
        const id = b.lodTiles.find(t => t.key === key).ids[0];
        const r = lod.getGeometryRangeAt(lod.getGeometryIdAt(id));
        const near = b.tiles.get(key).meshes.map(m => [m.geometry, 0, m.geometry.index.count]);
        const far = [[lod.geometry, r.indexStart, r.indexCount]];
        const { Ray, Vector3 } = await import(`/node_modules/.vite-samcova-${after ? 'po' : 'pred'}/deps/three.js`);
        const a = new Vector3(), v = new Vector3(), w = new Vector3(), hit = new Vector3();
        return [near, far].map(parts => [-.5, .5].map(d => {
          const ray = new Ray(new Vector3(839.412819 - .979178*d, 60, -527.032283 + .203002*d), new Vector3(0, -1, 0));
          let y = -Infinity;
          for (const [mesh, start, count] of parts) {
            const pos = window.iprLodView(mesh.attributes.position), idx = mesh.index.array;
            for (let i = start; i < start + count; i += 3) {
              a.fromBufferAttribute(pos, idx[i]);
              v.fromBufferAttribute(pos, idx[i+1]);
              w.fromBufferAttribute(pos, idx[i+2]);
              if (ray.intersectTriangle(a, v, w, true, hit)) y = Math.max(y, hit.y);
            }
          }
          return y + g.terrain.waterLevelAsl;
        }));
      }, { key, after });
      for (const [x, y] of heights) {
        assert.ok(Math.abs(x - (after ? 209.056 : 207.895)) < .06, JSON.stringify(heights));
        assert.ok(Math.abs(y - 209.089) < .002);
      }
      // Vynucené LOD pro detail, mimo měření. Před průchodem obnovit běžný výběr.
      for (const [name, eye, target] of [
        ['sever', [842, 29, -538], [839.5, 23, -527]],
        ['dvur', [840, 29, -517], [839.5, 23, -527]],
        ['okna', [816, 23, -520], [827, 18, -524]],
        ['jih', [831, 29, -482], [833, 14, -502]],
      ]) for (const level of [0, 1]) {
        await page.evaluate(([key, eye, target, level]) => {
          const g = window.game, b = g.buildings, update = Object.getPrototypeOf(b).updateLod;
          g.rig.update = () => { g.camera.position.set(...eye); g.camera.lookAt(...target); };
          g.rig.update();
          b.updateLod = () => update.call(b, g.camera.position, 1800, level ? -1 : 350);
          b.updateLod();
          const id = b.lodTiles.find(t => t.key === key).ids[0];
          if (b.tiles.get(key).meshes.some(m => m.visible) !== !level || b.lod[0].getVisibleAt(id) !== !!level)
            throw new Error('Nevynucený LOD');
        }, [key, eye, target, level]);
        await waitForSim(page, .2, Math.max(30_000, (.2) * 6000));
        await page.screenshot({ path: `${out}/${name}-lod${level}.jpg`, type: 'jpeg', quality: 94 });
      }
      await page.evaluate(() => {
        const g = window.game;
        delete g.buildings.updateLod;
        g.buildings.updateLod(g.camera.position);
      });
      return { collision, heights };
    },
  });
}
