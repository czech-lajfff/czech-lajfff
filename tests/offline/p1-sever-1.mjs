// Jen čtení: viz docs/IPR-p1-sever-1.md. Sloty čteme z pokusu mimo registr hry.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import polygon from 'polygon-clipping';
import { Ray, Triangle, Vector3 } from 'three';
import { bindIprBuildingTile, decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeLod, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileGeometry } from '../../src/world/buildingGeometry';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof } from '../../src/world/iprRoof';
import { isChurchBuilding, isHiddenBuilding } from '../../src/world/landmarkRules';
import { batch, candidates, excluded, pending, probes, sheet } from '../../tools/ipr-3d/candidates/p1-sever-1.mjs';
import { asPolygon, inRing, multiArea } from '../../tools/ipr-3d/geometry.mjs';
import { partyWalls } from '../../tools/ipr-3d/party-walls.mjs';
import { acceptedObjects, matchBuildings, prepareObjects } from '../../tools/ipr-3d/pilot.mjs';
import { krovakBounds } from '../../tools/ipr-3d/projection.mjs';
import { readShapeArchive } from '../../tools/ipr-3d/shapefile.mjs';
import { fileDigest, rawDirectory } from '../../tools/ipr-3d/sources.mjs';
import { encodeTiles } from '../../tools/ipr-3d/tiles.mjs';
import { toLocal } from '../../tools/lib/proj.mjs';

const arg = key => process.argv.find(s => s.startsWith('--' + key + '='))?.slice(key.length + 3);
const dir = rawDirectory(arg('raw'));
const audit = arg('audit');
assert.ok(audit, 'Zadejte --audit=… s výstupem pokusného převodu.');
const sha = data => createHash('sha256').update(data).digest('hex');
const boundary = readFileSync(join(dir, 'praha1.geojson'));
assert.equal(sha(boundary), '15addb8074322b0e5b14493d67268755800311fca230d755d3fc29497348a3bc');
const { geometry } = JSON.parse(boundary).features.find(f => f.properties.kod_mc === 500054);
assert.equal(geometry.type, 'Polygon');
const [outer, ...holes] = geometry.coordinates.map(r => r.map(([lon, lat]) => toLocal(lat, lon)));
const inside = c => inRing(c, outer) && !holes.some(r => inRing(c, r));
const { sheets } = JSON.parse(readFileSync(new URL('../../tools/ipr-3d/inventory-snapshot.json', import.meta.url)));
const { name, bytes, sha256 } = sheets.find(s => s.sheet === sheet);
const archive = join(dir, name + '.zip');
assert.deepEqual(await fileDigest(archive), { bytes, sha256 });

const data = new URL('../../public/data/', import.meta.url);
const read = file => readFileSync(new URL(file, data));
const terrain = decodeTerrain(read('terrain.bin')), datum = terrain.waterLevelAsl;
const [tx, tz] = batch.tile, target = tileFile(tx, tz);
const objects = prepareObjects(readShapeArchive(archive, 'BD3_Prah61', krovakBounds([275, -1225, 1225, -275])), datum);

// Map v matchBuildings klíčuje podle ID. Každý díl dostane vlastní pořadí,
// jinak např. druhá část ministerstva vytlačí první.
const local = [], counts = new Map();
for (const file of readdirSync(new URL('world/', data)).filter(f => /^t_-?\d+_-?\d+\.bin$/.test(f)).sort()) {
  for (const [index, rec] of decodeTile(read('world/' + file)).buildings.entries()) {
    counts.set(rec.id, (counts.get(rec.id) ?? 0) + 1);
    const x = rec.p.filter((_, i) => !(i % 2)), z = rec.p.filter((_, i) => i % 2);
    if (Math.max(...x) < 400 || Math.min(...x) > 1100 || Math.max(...z) < -1100 || Math.min(...z) > -400) continue;
    const c = [(Math.min(...x) + Math.max(...x)) / 2, (Math.min(...z) + Math.max(...z)) / 2];
    local.push({ file, index, rec, inside: inside(c) });
  }
}
const input = local.map(({ rec }, id) => ({ ...rec, id }));
const matches = matchBuildings(input, objects, input).filter(r => {
  const b = local[r.osmIds[0]];
  return b.file === target && b.inside;
});
const accepted = acceptedObjects(matches, objects);
// Opačný pohled: střed obálky průmětu střechy v dlaždici i v MČ.
const present = objects.filter(o => {
  const ring = o.footprint.flat(2);
  if (!ring.length) return false;
  const [x, z] = [0, 1].map(axis => {
    const values = ring.map(p => p[axis]);
    return (Math.min(...values) + Math.max(...values)) / 2;
  });
  return x >= 500 && x < 1000 && z >= -1000 && z < -500 && inside([x, z]);
});
const unpaired = present.filter(o => !accepted.some(a => a.id === o.id)).map(o => o.id);
const inventory = matches.map(({ osmIds, status, reason, candidates: scores }) => {
  const { index, rec } = local[osmIds[0]], id = rec.id;
  const decision = probes.find(c => c.id === id) ?? excluded.find(c => c.id === id);
  const protectedModel = isHiddenBuilding(rec) || isChurchBuilding(rec);
  if (decision) {
    assert.equal(counts.get(id), 1);
    assert.equal(status, 'accepted');
    assert.equal(scores[0].id, decision.iprId);
    assert.ok(!protectedModel);
  }
  return { index, id, protectedModel, status, reason, scores, review: decision ? decision.exclude ?? 'pouze zkouška styku a výšky' : 'mimo výběr' };
});
assert.deepEqual([inventory.length, accepted.length, present.length, unpaired.length], [63, 26, 42, 16]);
assert.equal(inventory.filter(row => row.protectedModel).length, 0);
assert.equal(inventory.filter(row => row.review !== 'mimo výběr').length, probes.length + excluded.length);

const output = file => readFileSync(join(audit, file));
const manifest = JSON.parse(output('manifest.json')), links = JSON.parse(output('osm-links.json'));
assert.equal(manifest.inputs.buildings61.sha256, sha256);
assert.equal(manifest.terrainSha256, sha(read('terrain.bin')));
assert.equal(manifest.waterLevelAsl, datum);
assert.equal(links.sources['world/' + target], sha(read('world/' + target)));
const tile = output(target);
assert.equal(manifest.tiles.find(t => t.file === target).sha256, sha(tile));
const approved = new Map();
const selected = probes.map(({ id, iprId }) => {
  const { slot } = links.buildings.find(b => b.id === id);
  assert.equal(manifest.objects.find(o => o.slot === slot).id, iprId);
  approved.set(slot, id);
  const source = accepted.find(o => o.id === iprId);
  assert.equal(source.invalid.length, 0);
  return { ...source, slot };
});
// I širší výřez se všemi konkurenty musí dát stejné bajty jako zúžený převod.
const files = encodeTiles(selected);
assert.deepEqual(files.map(f => f.file), [target]);
assert.deepEqual(files[0].bytes, tile);
const bound = bindIprBuildingTile(decodeIprTile(Uint8Array.from(tile).buffer, tx, tz), approved, links.buildings);
assert.equal(bound?.size, probes.length);
assert.equal(bound.size, 2);
assert.deepEqual(candidates, []);

// Paprsky do skutečně indexovaných trojúhelníků výplní nad okapem.
// V této dvojici nejsou vnitřní stupně: líc má směřovat ven z obrysu.
function gables({ position, normal, index }, eave, ring) {
  let checked = 0;
  for (let i = 0; i < index.length; i += 3) {
    const n = new Vector3().fromArray(normal, 3 * index[i]);
    if (Math.abs(n.y) > 1e-4) continue;
    const point = j => new Vector3().fromArray(position, 3 * index[i + j]);
    const tri = new Triangle(point(0), point(1), point(2));
    if (Math.max(tri.a.y, tri.b.y, tri.c.y) <= eave + 1e-4) continue;
    const center = tri.getMidpoint(new Vector3());
    for (const side of [1, -1]) {
      const origin = center.clone().addScaledVector(n, side * .01);
      assert.equal(inRing([origin.x, origin.z], ring), side === -1);
      const ray = new Ray(origin, n.clone().multiplyScalar(-side));
      assert.equal(!!ray.intersectTriangle(tri.a, tri.b, tri.c, true, new Vector3()), side === 1);
    }
    checked++;
  }
  assert.ok(checked > 0);
  return checked;
}

const lod = decodeLod(read('world/lod.bin')).tiles;
const height = (x, z) => sampleHeight(terrain, x, z);
const points = p => Array.from({ length: p.length / 2 }, (_, i) => [p[2 * i], p[2 * i + 1]]);
// Výška celého páru, ne jedné adresy: společná hrana v IPR a OSM je jinde.
function profile(tris, [nx, nz]) {
  return [-1, -.5, .5, 1].map(offset => {
    const x = 839.412819 + offset * nx, z = -527.032283 + offset * nz;
    const ray = new Ray(new Vector3(x, 60, z), new Vector3(0, -1, 0));
    const hits = tris.map(t => ray.intersectTriangle(...t.map(p => new Vector3(...p)), false, new Vector3()));
    const heights = hits.filter(Boolean).map(p => p.y + datum);
    assert.ok(heights.length, `Chybí krytina v řezu při odsazení ${offset} m.`);
    return Math.max(...heights);
  });
}

// Jeden objekt po druhém v paměti, vždy s dočasným klíčem pokusu.
// Nejde o nové vazby ani o plnou kontrolu ostatních střech.
const trialSlot = selected[0].slot;
for (const row of inventory.filter(r => r.status === 'accepted')) {
  const source = accepted.find(o => o.id === row.scores[0].id);
  const fragments = encodeTiles([{ ...source, slot: trialSlot }]);
  row.tiles = fragments.map(f => f.file);
  if (fragments.length !== 1 || row.tiles[0] !== target) continue;
  const rec = local.find(b => b.file === target && b.index === row.index).rec;
  const levels = points(rec.p).map(p => height(...p));
  const decoded = decodeIprTile(Uint8Array.from(fragments[0].bytes).buffer, tx, tz);
  const roof = fitIprRoof(rec, decoded.get(trialSlot), Math.min(...levels));
  row.eaveOffset = roof ? roof.eave - (Math.max(...levels) + rec.h) : null;
}
assert.deepEqual(inventory.find(r => r.id === excluded[0].id).tiles, [tileFile(tx, tz + 1), target]);
const tips = inventory.filter(r => Number.isFinite(r.eaveOffset) && Math.abs(r.eaveOffset) <= 2);
assert.deepEqual(tips.map(r => ({ id: r.id, iprId: r.scores[0].id })), pending);

const checked = [], roofs = [];
function placed(id, tileZ, iprId) {
  const tile = tileFile(tx, tileZ);
  const { rec } = local.find(b => b.file === tile && b.rec.id === id);
  const far = lod.find(t => t.tx === tx && t.tz === tileZ).buildings.filter(b => b.id === id);
  assert.equal(far.length, 1);
  const ring = points(rec.p), ground = ring.map(p => height(...p));
  const base = Math.min(...ground), top = Math.max(...ground) + rec.h;
  const iprRoof = iprId && fitIprRoof(rec, bound.get(id), base);
  const info = { rec, base, top, iprRoof };
  const lod0 = buildTileGeometry([info], isHiddenBuilding);
  // Soused bez IPR má v lod.bin jiný obrys. Nepodstrkovat mu přesný z LOD0.
  const levels = points(far[0].p).map(p => height(...p)), min = Math.min(...levels);
  const b = { ...far[0], h: far[0].h + (Math.max(...levels) - min) };
  const lod1 = buildLodGeometry([{ b, base: min, tx, tz: tileZ }], height, true, iprRoof ? new Map([[id, info]]) : undefined);
  assert.ok(lod0 && lod1);
  if (iprId) {
    assert.ok(iprRoof && iprRoof.seamWidth < .76 && !rec.holes?.length);
    roofs.push(iprRoof);
    const footprint = asPolygon(ring);
    const peaks = [iprRoof.near, iprRoof.far].map(tris => {
      const cover = polygon.union(...tris.map(t => asPolygon(t.map(([x, , z]) => [x, z]))));
      assert.ok(multiArea(polygon.xor(footprint, cover)) < .001);
      return Math.max(...tris.flat().map(p => p[1])) + datum;
    });
    assert.ok(Math.abs(peaks[0] - peaks[1]) < .04);
    checked.push({ id, iprId, area: multiArea(footprint), ground: [base + datum, Math.max(...ground) + datum],
      eave: iprRoof.eave + datum, peaks, seam: iprRoof.seamWidth, faces: [iprRoof.near.length, iprRoof.far.length],
      vertical: [lod0, lod1].map(mesh => gables(mesh, iprRoof.eave, ring)) });
  }
  return { rec, tile, iprId, lod0, lod1 };
}
const walls = partyWalls([...probes.map(c => placed(c.id, tz, c.iprId)),
  placed(179173601, tz), placed(179173606, tz + 1)], datum);
const exact = walls.filter(w => w.exact);
assert.equal(exact.length, 4);
const shared = exact.find(w => w.pair.every(b => b.iprId));
assert.ok(shared && Math.abs(shared.length - 8.37438) < .001);
const section = {
  source: profile(selected.flatMap(o => o.faces.filter(f => f.kind === 1).map(f => f.points)), shared.towardB),
  lod0: profile(roofs.flatMap(r => r.near), shared.towardB),
  lod1: profile(roofs.flatMap(r => r.far), shared.towardB),
};
console.log(JSON.stringify({ checked, inventory, iprCenters: present.length, unpaired, walls, section }, null, 2));
// Regresní strop pro doložený schod, nikoli souhlas s jeho vydáním.
for (const k of ['lod0', 'lod1']) {
  assert.ok(shared[k].every(s => Math.max(s.from.step, s.to.step) < 2.944));
  assert.ok(section[k].every((y, i) => Math.abs(y - section.source[i]) < 1.17));
}
assert.equal(exact.filter(w => w.pair[0].tile !== w.pair[1].tile).length, 2);
for (const w of exact) {
  for (const k of ['lod0', 'lod1']) {
    assert.ok(w[k].length);
    // U sousedů s náhradním obrysem není řez v LOD1 průkazný.
    const allowed = k === 'lod1' && w !== shared ? ['neznámý'] : ['krytý', 'shoda'];
    assert.ok(w[k].every(s => allowed.includes(s.state)), JSON.stringify(w.pair) + ' ' + k);
  }
}
