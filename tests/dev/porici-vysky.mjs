// Na Poříčí, Část #550. Postup a meze: docs/IPR-PORICI-VYSKY.md.
// Zkušební B je přesně pokus #617, nikoli nová dávka. Vše jen v paměti místního serveru.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'vite';
import { candidates } from '../../tools/ipr-3d/candidates/p1-sever-2.mjs';
import { checkIprBuildingBatch } from './lib/ipr-building-batch.mjs';

const arg = key => process.argv.find(s => s.startsWith('--' + key + '='))?.slice(key.length + 3);
const file = 't_2_-1.bin';
async function serve(port, probe) {
  const sha = bytes => createHash('sha256').update(bytes).digest('hex');
  assert.ok(probe, 'Chybí --probe=… s výstupem offline zkoušky.');
  const bytes = readFileSync(probe);
  assert.equal(sha(bytes), '12e35cfa03e46f3d28b9ae21afa9fe6083234a35b0e9d181dcf9100030e5aefd');
  const source = 'world/' + file;
  const digest = sha(readFileSync('public/data/' + source));
  assert.equal(digest, '00c4a7424bf3f506105c9f15fa326b05d9259291482a21ab8ad59fc301459aa3');
  const json = name => JSON.parse(readFileSync(name));
  const manifest = json('public/data/ipr-3d/manifest.json'), links = json('public/data/ipr-3d/osm-links.json');
  const selection = candidates.map(({ id }, i) => ({ slot: 101 + i, id }));
  const slots = selection.map(o => o.slot);
  assert.ok(!manifest.tiles.some(t => t.file === file || t.slots.some(s => slots.includes(s))));
  assert.ok(!links.buildings.some(b => slots.includes(b.slot) || selection.some(o => o.id === b.id)));
  links.sources[source] = digest;
  links.buildings.push(...selection);
  manifest.tiles.push({ file, slots, bytes: bytes.length, sha256: sha(bytes) });
  const responses = new Map([[file, bytes], ['manifest.json', JSON.stringify(manifest)], ['osm-links.json', JSON.stringify(links)]]);
  const server = await createServer({
    server: { host: '127.0.0.1', port: Number(port), strictPort: true },
    plugins: [{
      name: 'porici-617', enforce: 'pre',
      load(id) {
        const path = id.split('?')[0];
        if (!path.endsWith('/src/data/iprBuildingTiles.json')) return;
        const registry = json(path);
        assert.ok(!registry[file]);
        return JSON.stringify({ ...registry, [file]: selection });
      },
      configureServer(server) {
        server.middlewares.use('/data/ipr-3d', (req, res, next) => {
          const key = req.url.slice(1);
          if (!responses.has(key)) return next();
          res.setHeader('Content-Type', key === file ? 'application/octet-stream' : 'application/json');
          res.end(responses.get(key));
        });
      },
    }],
  });
  await server.listen();
  server.printUrls();
}

async function inspect(page, { key }) {
  const levels = await page.evaluate(key => {
    const { buildings: b, collision: c, terrain, camera } = window.game;
    const tile = b.tiles.get(key), lodId = b.lodTiles.find(l => l.key === key).ids[0];
    const info = id => tile.infos.find(o => o.rec.id === id);
    const datum = terrain.waterLevelAsl;
    const round = v => +v.toFixed(3);
    const measure = () => {
      const rows = [];
      // Směr zvnějšku dovnitř a zpět. Kóty Bpv, nikoli výška očí nad hráčem.
      function section(name, point, heights, shared = false) {
        for (const [asl, expected] of heights) {
          const y = asl - datum;
          const directions = [1, -1].map(sign => {
            const from = { ...point(.4 * sign), y }, to = { ...point(-.4 * sign), y };
            const p = point(.1 * sign);
            const push = c.resolve(p.x, p.z, .2, y);
            const ray = c.rayDistance(from.x, from.z, to.x, to.z, y);
            return { exit: c.blocksExit(from, to), hit: push.hit, ray: round(ray),
              inside: c.inside(from.x, from.z, y), push: round((push.x - p.x) * (from.x - to.x) + (push.z - p.z) * (from.z - to.z)) };
          });
          rows.push({ name, asl: round(asl), expected, shared, directions });
        }
      }
      // Orientace obou vnějších obrysů je kladná. Zkoušky držíme mimo rohy a výškové zlomy.
      for (const [name, id, edge, t, high, clear, shared] of [
        ['1061 ulice', 433226393, 1, .5, 206.5, 208],
        ['1061 dvůr', 433226393, 5, .5, 206.5, 209],
        ['1062 ulice', 176619072, 1, .5, 206, 208],
        ['1062 dvůr', 176619072, 8, .5, 206, 208],
        ['1062 nízké křídlo', 176619072, 4, .5, 197, 199],
        ['1062 / 1061', 176619072, 0, .5, 210, 213, true],
        ['1062 / 1063 jih', 176619072, 2, .25, 205, 213, true],
        ['1062 / 1063 sever', 176619072, 2, .85, 201, 213, true],
      ]) {
        const { rec: { p }, passage, arcades } = info(id);
        if (passage || arcades?.length) throw Error('Změna otvorů: ' + name);
        const x = p[2 * edge], z = p[2 * edge + 1], dx = p[2 * edge + 2] - x, dz = p[2 * edge + 3] - z;
        const len = Math.hypot(dx, dz);
        const point = d => ({ x: x + t * dx + d * dz / len, z: z + t * dz - d * dx / len });
        section(name, point, [[191.5, true], [194, true], [195.5, true], [high, true], [clear, false]], !!shared);
      }
      // U Hájků (239456202): skutečný průchod, ne jen příznak bp u tunelu na severu.
      if (!info(36737322).passage) throw Error('Chybí průchod U Hájků.');
      for (const [name, x, z, nx, nz] of [
        ['U Hájků sever', 1054.188, -296.324, -.455, -.890],
        ['U Hájků jih', 1062.493, -280.114, .450, .893],
      ]) {
        const ground = terrain.heightAt(x, z) + datum;
        section(name, d => ({ x: x + nx * d, z: z + nz * d }), [[ground, false], [ground + 3.9, true]]);
      }
      section('dvůr 1063', d => ({ x: 1008 + d, z: -320 }), [[191, false], [196, false]]);
      return rows;
    };
    // Nepřemísťovat hráče ani neodpojit dlaždici. Měnit jen výběr kreslené geometrie.
    const end = b.doorEnd;
    try {
      return [1048, 1000 - end - 20].map(x => {
        b.updateLod(camera.position.clone().set(x, 20, -304), 1800, end);
        return { near: tile.meshes.some(m => m.visible), far: b.lod[0].getVisibleAt(lodId), rows: measure() };
      });
    } finally { b.updateLod(camera.position, 1800, end); }
  }, key);
  assert.deepEqual(levels.map(l => [l.near, l.far]), [[true, false], [false, true]]);
  assert.deepEqual(levels[0].rows, levels[1].rows);
  const rows = levels[0].rows;
  assert.equal(rows.length, 46);
  const misses = [];
  for (const { name, asl, expected, directions, shared } of rows) {
    for (const [i, d] of directions.entries()) {
      const ok = d.exit === expected && d.hit === expected && (expected ? d.push > 0 : d.push === 0)
        && Math.abs(d.ray - (expected ? .4 : .8)) < .002;
      // Ani diagnostický režim nepřipustí nové průchody v přízemí, zavření
      // průchodu, zablokování dvora nebo neviditelnou překážku nad střechou.
      if (!expected || asl <= 194 || name.startsWith('U Hájků')) assert.ok(ok, [name, asl, i].join(' / '));
      if (!ok) misses.push([name, asl, i, 'stěna']);
      // Za společným štítem může stát jiný dům.
      if (!(shared && i === 0) && d.inside !== (i === 1 && expected)) misses.push([name, asl, i, 'objem']);
    }
  }
  const walls = misses.filter(m => m[3] === 'stěna').length;
  console.log('Neshody na jednu úroveň (stěna / objem):', walls, '/', misses.length - walls);
  return { collision: rows, misses };
}

if (arg('serve')) {
  await serve(arg('serve'), arg('probe'));
} else {
  // tests/select.mjs spouští změněný skript i bez parametrů proti běžné hře.
  // Sdílený ovladač jinak předpokládá přítomnost nové dávky.
  if (arg('mode') === undefined) process.argv.push('--mode=main');
  assert.ok(['main', 'davka', 'chybi'].includes(arg('mode')), 'Zadejte --mode=main|davka|chybi.');
  if (arg('mode') !== 'main') assert.ok(arg('srovnat'), 'Chybí --srovnat=…/main.json.');
  let observation;
  await checkIprBuildingBatch({
    label: 'porici-vysky', tile: [2, -1], previous: [{ tile: [1, -1], ridge: [1008.3, 2.007, -332.8] }],
    views: [
      ['ulice', [1048, null, -304], [1036, 18, -325]],
      ['zapad', [986, 35, -304], [1038, 21, -324]],
      ['dvur', [1020, 40, -361], [1033, 18, -326]],
    ],
    ridges: [[1052.69, 27.2, -336.52], [1032.15, 27.169, -324.817]],
    route: [[994, -295], [1006, -299], [1027, -310], [1049, -322], [1067, -331]],
    entrances: [{ osm: 354692390, type: 'shop' }],
    inspect: async (...args) => observation = await inspect(...args),
  });
  if (process.argv.includes('--strict')) assert.equal(observation.misses.length, 0, 'Kolize neodpovídají profilu. Viz observation.misses.');
}
