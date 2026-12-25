// Diagnostika v paměti, nikoli nová dávka. Viz docs/IPR-VOJTESSKA-LOD.md.
// Datový podklad © IPR Praha (CC BY 4.0), © přispěvatelé OpenStreetMap (ODbL).
import assert from 'node:assert/strict';
import { Ray, Vector3 } from 'three';
import polygon from 'polygon-clipping';
import { asPolygon, multiArea, cross } from '../../tools/ipr-3d/geometry.mjs';
import { areas, splitSurface } from '../../tools/ipr-3d/fragment-seams.mjs';
import { partyWalls } from '../../tools/ipr-3d/party-walls.mjs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bindIprBuildingTile, decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeLod, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { sampleHeight } from '../../src/world/heightfield';
import { buildLodGeometry, buildTileGeometry } from '../../src/world/buildingGeometry';
import { fitIprRoof } from '../../src/world/iprRoof';
import { batch } from '../../tools/ipr-3d/candidates/p1-jih-zapad.mjs';
import { acceptedObjects, matchBuildings, prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { fileDigest, rawDirectory, SOURCES } from '../../tools/ipr-3d/sources.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';

const opt = key => process.argv.find(s => s.startsWith('--' + key + '='))?.slice(key.length + 3);
const read = file => readFileSync(new URL('../../public/data/' + file, import.meta.url));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const source = SOURCES.buildings, zip = join(rawDirectory(opt('raw')), source.file);
assert.deepEqual(await fileDigest(zip), { bytes: source.bytes, sha256: source.sha256 });
const terrain = decodeTerrain(read('terrain.bin')), datum = terrain.waterLevelAsl;
const north = tileFile(-1, 1), south = tileFile(-1, 2);
const { buildings } = decodeTile(read('world/' + south));
const links = [
  { id: 28787688, iprId: 95100, slot: 101 },
  { id: 28787690, iprId: 95427, slot: 102 },
  { id: 28787686, iprId: 94720, slot: 103 },
];
const owner = links[2];
const shapes = prepareObjects(readShapeArchive(zip, 'BD3_Prah71', krovakBounds(batch.bounds)), datum);
const objects = acceptedObjects(matchBuildings(buildings, shapes, links), shapes);
assert.deepEqual(objects.map(o => o.id), links.map(l => l.iprId));
const files = encodeTiles(objects);
assert.deepEqual(files, encodeTiles(objects.slice().reverse()));
assert.deepEqual(files.map(f => [f.file, sha(f.bytes)]), [
  [north, 'e2f04e4526a89204c2512c191f90f5deac94f24dc1ce30af2c00d97706bf01cb'],
  [south, 'c374984e32749f32b2bb5146e9980544fc6ca877559ab7028f6d4b19e8eeba63'],
]);

// Pouze místní Vite. Nic nezapisovat do src ani public. Dočasný katalog
// doplní oba soubory pro skutečný loader; o obě části žádá jen jižní vlastník.
async function serve(port) {
  const { createServer } = await import('vite');
  const manifest = JSON.parse(read('ipr-3d/manifest.json'));
  const bindings = JSON.parse(read('ipr-3d/osm-links.json'));
  const responses = new Map();
  for (const { bytes, ...tile } of files) {
    assert.ok(!manifest.tiles.some(t => t.file === tile.file));
    manifest.tiles.push({ ...tile, bytes: bytes.length, sha256: sha(bytes) });
    bindings.sources['world/' + tile.file] = sha(read('world/' + tile.file));
    responses.set('/data/ipr-3d/' + tile.file, bytes);
  }
  bindings.buildings.push(...links.map(({ id, slot }) => ({ id, slot })));
  responses.set('/data/ipr-3d/manifest.json', JSON.stringify(manifest));
  responses.set('/data/ipr-3d/osm-links.json', JSON.stringify(bindings));
  const dir = mkdtempSync(join(tmpdir(), 'vojtesska-')), path = join(dir, 'probe.js');
  let probe;
  try {
    writeFileSync(path, '');
    execFileSync(process.execPath, ['tests/dev/ipr-cache.mjs', '--install-probe=' + path]);
    probe = readFileSync(path, 'utf8');
  } finally { rmSync(dir, { recursive: true }); }
  const server = await createServer({
    server: { host: '127.0.0.1', port, strictPort: true },
    cacheDir: 'node_modules/.vite-vojtesska-' + port,
    plugins: [{
      name: 'vojtesska', enforce: 'pre',
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          const body = responses.get(req.url);
          if (!body) return next();
          res.setHeader('Content-Type', typeof body === 'string' ? 'application/json' : 'application/octet-stream');
          res.end(body);
        });
      },
      transform(code, id) {
        if (id.endsWith('/src/data/ipr3d.ts')) {
          const marker = ' = buildingTiles;';
          assert.ok(code.includes(marker) && code.includes('selection = buildingSelection[file]'));
          return code.replace(marker, ' = { ...buildingTiles, "t_-1_2.bin": ' + JSON.stringify(links) + ' };')
            .replace('selection = buildingSelection[file]', 'selection = file === "t_-1_1.bin" ? [' +
              JSON.stringify(owner) + '] : buildingSelection[file]');
        }
        if (id.split('?')[0].endsWith('/src/world/worldWorker.ts') && code.includes('function setupIpr(')) {
          const marker = 'if (!selected) return null;';
          assert.ok(code.includes(marker));
          return code.replace(marker, marker + `
            if (tx === -1 && tz === 2) {
              const n = await load(-1, 1, async () => iprDigest(await fetchBuf(dataUrl + 'world/t_-1_1.bin')));
              if (!n) return null;
              selected.set(28787686, [...n.get(28787686)!, ...selected.get(28787686)!]);
            }`) + probe;
        }
      },
    }],
  });
  await server.listen();
  server.printUrls();
}

const after = !process.argv.includes('--pred');
const ids = [owner.id, links[0].id, links[1].id];
const bound = files.map(({ tx, tz, bytes, slots }) => {
  const decoded = decodeIprTile(Uint8Array.from(bytes).buffer, tx, tz);
  const approved = new Map(links.filter(l => slots.includes(l.slot)).map(l => [l.slot, l.id]));
  assert.equal(bindIprBuildingTile(decoded, approved, links.slice(0, 2)), null);
  assert.equal(bindIprBuildingTile(decoded, approved, [...links, owner]), null);
  return bindIprBuildingTile(decoded, approved, links);
});
const parts = bound.map(b => b.get(owner.id));
assert.deepEqual(parts.map(p => p.length), [48, 45]);

// Nestačí množina vrcholů. Každá dvojice musí nést tentýž úsek
// krytiny XYZ, se stejnou třídou a třetími vrcholy na opačných stranách.
function chain(faces, sign) {
  const edges = [];
  for (const { points, kind } of faces) {
    const on = points.filter(p => p[2] === 1000).sort((a, b) => a[0] - b[0]);
    if (on.length < 2) continue;
    assert.equal(kind, 1);
    assert.ok(points.some(p => (p[2] - 1000) * sign > 0));
    assert.ok(on[0][0] < on[1][0]);
    edges.push(on);
  }
  edges.sort(([a], [b]) => a[0] - b[0]);
  for (let i = 1; i < edges.length; i++) assert.deepEqual(edges[i - 1][1], edges[i][0]);
  return edges;
}
const edges = chain(parts[0], -1);
assert.equal(edges.length, 14);
assert.deepEqual(edges, chain(parts[1], 1));
assert.throws(() => chain(parts[1], -1), assert.AssertionError);
const lost = parts[0].filter(f => !edges[1].every(p => f.points.includes(p)));
assert.equal(lost.length, 47);
assert.throws(() => chain(lost, -1), assert.AssertionError);

const lod = decodeLod(read('world/lod.bin')).tiles.find(t => t.tx === -1 && t.tz === 2);
const pairs = p => Array.from({ length: p.length / 2 }, (_, i) => [p[2*i], p[2*i+1]]);
const height = (x, z) => sampleHeight(terrain, x, z);
function place(id) {
  const rec = buildings.find(b => b.id === id);
  const levels = pairs(rec.p).map(([x, z]) => height(x, z));
  return { rec, base: Math.min(...levels), top: Math.max(...levels) + rec.h, streetHeight: height };
}
const { rec, base } = place(owner.id);
for (const part of parts) assert.equal(fitIprRoof(rec, part, base), null);
const combined = new Map(bound[1]);
combined.set(owner.id, parts.flat());

function build(id, active, faces = combined.get(id)) {
  const info = place(id);
  if (active) {
    info.iprRoof = fitIprRoof(info.rec, faces, info.base);
    assert.ok(info.iprRoof);
  }
  const b = lod.buildings.find(b => b.id === id);
  const levels = pairs(b.p).map(([x, z]) => height(x, z));
  const coarse = { ...b, h: b.h + Math.max(...levels) - Math.min(...levels) };
  const near = buildTileGeometry([info], () => false);
  const far = buildLodGeometry([{ b: coarse, base: Math.min(...levels), tx: -1, tz: 2 }],
    height, true, active ? new Map([[id, info]]) : undefined);
  return [near, far].map(({ position, index }, level) => {
    const mesh = { position, index };
    const tris = Array.from({ length: index.length / 3 }, (_, i) =>
      [0, 1, 2].map(j => Array.from(position.subarray(3*index[3*i+j], 3*index[3*i+j]+3))));
    const roof = info.iprRoof;
    const end = tris.length - (!level && roof ? roof.details.length : 0);
    const surface = roof ? tris.slice(end - (level ? roof.far : roof.near).length, end) : [];
    assert.ok(surface.every(t => cross(t)[1] > 0));
    return { rec: info.rec, lod0: mesh, tris, surface, hash: createHash('sha256').update(position).update(index).digest('hex') };
  });
}
const row = ids.map(id => build(id, true)), fallback = ids.map(id => build(id, false));
const next = build(28787691, false);
const levels = [0, 1];
const combinations = levels.flatMap(a => levels.map(b => [a, b]));
const vectors = tris => tris.map(t => t.map(p => new Vector3(...p)));
function hits(tris, origin, delta, front = true) {
  const d = new Vector3(...delta), length = d.length();
  const ray = new Ray(new Vector3(...origin), d.normalize());
  return tris.filter(t => {
    const p = ray.intersectTriangle(...t, front, new Vector3());
    return p && ray.origin.distanceTo(p) <= length;
  });
}

// Řez ve společné ose po osazení, včetně trojúhelníků přes osu.
// Oříznuté strany dostanou protilehlé pomocné obrysy. partyWalls
// rozliší chybějící profil, schod s výplní a skutečné otevření.
const halves = row[0].map(g => splitSurface(g.tris, 1000));
function profile(n, s) {
  const sides = [n, s].map((tris, id) => {
    const z = id ? 1001 : 999, position = tris.flat(2);
    return { rec: { id, p: [-480,1000,-460,1000,-460,z,-480,z] },
      lod0: { position, index: Array.from({ length: position.length / 3 }, (_, i) => i) } };
  });
  const [cut] = partyWalls(sides, datum);
  const paired = cut.lod0.filter(p => p.state !== 'neznámý');
  const length = list => list.reduce((s, p) => s + p.length, 0);
  const open = paired.filter(p => p.state === 'otevřený');
  // Shodný posun na obou stranách neotevře spáru, ale poruší vstupní
  // profil. Vyhodnotit společné dělení obou sítí i původních 14 hran.
  const drift = [0,0];
  for (const { from, to } of paired) {
    const l = from.xz[0], r = to.xz[0];
    for (const [[x,y],[u,v]] of edges) {
      if (x >= r || u <= l) continue;
      for (const a of [Math.max(x,l),Math.min(u,r)]) {
        const ref = datum + y + (v-y)*(a-x)/(u-x);
        for (const k of levels) {
          const h = from.y[k] + (to.y[k]-from.y[k])*(a-l)/(r-l);
          drift[k] = Math.max(drift[k], Math.abs(h-ref));
        }
      }
    }
  }
  return {
    drift, paired: length(paired), open: length(open),
    max: Math.max(0, ...paired.flatMap(p => [p.from.open, p.to.open])),
    area: open.reduce((s, p) => s + p.length*(p.from.open+p.to.open)/2, 0),
    states: [...new Set(paired.map(p => p.state))],
  };
}

// Stejná šikmá úsečka i po opravě, ne test podmíněný nalezením schodu.
// Ve výšce středu původního otvoru v z=1000; kontrolní posun ±5 cm.
function diagonal(tris) {
  return [-.05, 0, .05].map(dy => hits(tris, [-467, 221.3978282-datum+.2+dy, 999.9], [0,-.4,.2]).length);
}
function measure(n, s) {
  const result = profile(n, s);
  const sides = [vectors(n), vectors(s)], tris = sides.flat();
  let open = 0, centre;
  for (let i = 0; i < 65; i++) {
    const x = -478 + .25*i;
    const y = sides.map((side, j) => {
      const plates = hits(side, [x,100,1000+(j ? .001 : -.001)], [0,-100,0]);
      assert.ok(plates.length);
      return Math.max(...plates.map(([a,b,c]) => {
        const normal = b.clone().sub(a).cross(c.clone().sub(a));
        return a.y - ((x-a.x)*normal.x + (1000-a.z)*normal.z)/normal.y;
      }));
    });
    const delta = Math.abs(y[1]-y[0]);
    const clear = delta > .001 && [-1,1].every(sign =>
      !hits(tris, [x,(y[0]+y[1])/2,1000+.001*sign], [0,0,-.002*sign], false).length);
    if (clear) open++;
    if (x === -467) centre = { bpv: y.map(v => v + datum), delta, clear };
  }
  return { ...result, openSamples: open, centre, diagonal: diagonal(tris) };
}

const footprint = asPolygon(pairs(rec.p));
const roofs = row[0].map(g => splitSurface(g.surface, 1000));
const cuts = {};
for (const a of [0,1,null]) for (const b of [0,1,null]) {
  const n = halves[a]?.[0] ?? [], s = halves[b]?.[1] ?? [];
  const key = String(a ?? '–') + (b ?? '–');
  if (!n.length || !s.length) {
    assert.equal(profile(n, s).paired, 0);
    const remaining = [...(roofs[a]?.[0] ?? []), ...(roofs[b]?.[1] ?? [])];
    const { missing } = areas(remaining, footprint);
    assert.ok(Math.abs(missing - (!n.length && !s.length ? 358.951 : n.length ? 228.869 : 130.082)) < .001);
    cuts[key] = { paired: 0, missing };
    continue;
  }
  const p = cuts[key] = measure(n, s);
  const gap = !after && b === 1;
  assert.ok(Math.abs(p.paired - 17.435) < .001, JSON.stringify(p));
  assert.ok(p.drift[0] < .000015 && Math.abs(p.drift[1] - (gap ? .060323 : 0)) < .000015);
  assert.equal(p.openSamples, gap ? 42 : 0);
  assert.equal(p.centre.clear, gap);
  assert.ok(Math.abs(p.centre.delta - (gap ? .058819724 : 0)) < 1e-6);
  assert.deepEqual(p.diagonal, [1, gap ? 0 : 1, 1]);
  if (gap) {
    assert.ok(Math.abs(p.open - 10.450) < .001 && Math.abs(p.max-.06033) < .00001, JSON.stringify(p));
  } else assert.deepEqual(p.states, ['shoda']);
}
// Kontrolovaná porucha na LOD0: zvednutí celé jižní poloviny o 2 mm.
const shifted = halves[0][1].map(t => t.map(([x,y,z]) => [x,y+.002,z]));
assert.ok(profile(halves[0][0], shifted).open > 17);

// Obrácené pořadí při osazení není totéž co opačné pořadí doručení.
const reverse = build(owner.id, true, [...parts[1], ...parts[0]]).map(g => splitSurface(g.tris, 1000));
const reversed = combinations.map(([a,b]) => measure(reverse[a][0], reverse[b][1]));
assert.deepEqual(reversed.map(p => p.openSamples), after ? [0,0,0,0] : [0,24,16,8]);
assert.deepEqual(reversed.map(p => p.diagonal[1]), after ? [1,1,1,1] : [1,0,2,1]);
for (const [i,p] of reversed.entries()) {
  assert.ok(p.drift.every((v,k) => Math.abs(v - (!after && combinations[i][k] ? .060323 : 0)) < .000015));
  assert.ok(Math.abs(p.paired - 17.435) < .001);
  if (after) assert.deepEqual(p.states, ['shoda']);
  else assert.ok(Math.abs(p.open - [0,6,4.2,1.8][i]) < .001);
}

// Násobný průmět ≠ shodná rovina ≠ křížení. Na vrcholech průniku
// vyhodnotíme extrémy lineárního rozdílu kót obou trojúhelníků.
function cover({ rec, surface, hash }) {
  const summary = areas(surface, asPolygon(pairs(rec.p)));
  assert.ok(summary.missing < .01 && summary.outside < .01);
  const patches = surface.map(t => {
    const [x,y,z] = t[0], [u,v,w] = cross(t);
    return { shape: asPolygon(t.map(([x,,z]) => [x,z])), at: ([a,b]) => y-((a-x)*u+(b-z)*w)/v };
  });
  const overlaps = [];
  for (const [i,p] of patches.entries()) for (let j = 0; j < i; j++) {
    const q = patches[j], common = polygon.intersection(p.shape, q.shape);
    const area = multiArea(common);
    if (!area) continue;
    const dy = common.flat(2).map(pt => p.at(pt)-q.at(pt));
    const min = Math.min(...dy), max = Math.max(...dy);
    assert.ok(!(min < 0 && max > 0));
    overlaps.push({ i, j, area, min, max });
  }
  return { hash, count: surface.length, ...summary, overlaps };
}
const covers = row.map(house => house.map(cover));
assert.deepEqual(covers.map(h => h.map(c => c.count)), [[144, after ? 139 : 136], [15,15], [42,40]]);
assert.deepEqual(covers.map(h => h.map(c => Math.round(c.overlap*1000))), [[130,130],[0,0],[500,250]]);
assert.deepEqual(covers.map(h => h.map(c => c.overlaps.filter(p => p.min === 0 && p.max === 0).length)),
  [[0,0],[0,0],[1,0]]);
assert.ok(covers[2][0].overlaps.some(p => p.min === 0 && p.max === 0 && p.area > .2499));

function joint(left, right, i) {
  const [cut] = partyWalls([left, right], datum);
  const { exact, length, offset, lod0 } = cut;
  assert.ok(Math.abs(lod0.reduce((s,p) => s+p.length,0)-length) < 1e-6);
  const states = [...new Set(lod0.map(p => p.state))];
  const steps = lod0.flatMap(p => [p.from,p.to]).map(({ y }) => {
    assert.ok(y.every(Number.isFinite));
    return Math.abs(y[0]-y[1]);
  });
  if (i === 0) {
    assert.ok(exact && states.every(s => s === 'shoda' || s === 'krytý'));
  } else {
    assert.ok(!exact);
    assert.deepEqual(states, ['neznámý']);
    const w = (offset[0]+offset[1])/2;
    const [x,z] = cut.from.map((v,k) => (v+cut.to[k]+cut.towardB[k]*w)/2);
    const ray = [left,right].map(g => hits(vectors(g.tris), [x,100,z], [0,-100,0]).length);
    if (i === 1) {
      assert.ok(w > 0);
      assert.deepEqual(ray, [0,0]);
    } else assert.ok(w < 0 && ray.every(Boolean));
  }
  return { length, offset, states, step: [Math.min(...steps),Math.max(...steps)] };
}

// Oba díly jsou nutné pro celou řadu. Při ztrátě jediného se vrací
// všechny tři OSM, ne jen 240; prověřit i smíšené řezy se sousedy.
function assemble(arrived) {
  if (!arrived.has(0) || !arrived.has(1)) return fallback;
  const faces = [0,1].flatMap(k => arrived.get(k).get(owner.id));
  assert.deepEqual(faces, combined.get(owner.id));
  return row;
}
const joints = {};
for (const order of [[0,1],[1,0]]) {
  const received = new Map();
  for (const k of order) received.set(k,bound[k]);
  assert.equal(assemble(received), row);
  received.delete(order[0]);
  assert.equal(assemble(received), fallback);
}
for (const mask of [0,1,2,3]) {
  const arrived = new Map([...bound.entries()].filter(([k]) => mask & (1 << k)));
  const houses = [...assemble(arrived), next];
  joints[mask] = ids.map((_,i) => combinations.map(([a,b]) => joint(houses[i][a], houses[i+1][b], i)));
}
assert.deepEqual(joints[0], joints[1]);
assert.deepEqual(joints[0], joints[2]);
assert.notDeepEqual(joints[0], joints[3]);

const report = { files: files.map(f => [f.file,f.bytes.length,sha(f.bytes)]), edges, cuts, reversed, covers, joints };
console.log(JSON.stringify(report, null, 2));
if (process.argv.includes('--strict')) {
  assert.ok(!Object.values(cuts).some(p => p?.open), 'Neuzavřený řez 240.');
  assert.ok(covers.flat().every(c => c.overlap < 1e-6), 'Násobná krytina.');
  assert.ok(joints[3].flat().every(j => !j.states.includes('neznámý')), 'Nedoložený styk.');
}
if (opt('port')) await serve(Number(opt('port')));
