// npx vite-node tests/offline/kostecna-navrat.mjs – jen vydané OSM, bez sítě a IPR.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { decodeLod, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { buildingGrid, buildLodGeometry, buildTileGeometry, markArcades, markFreeEdges,
  markGableEdges, markShopEdges } from '../../src/world/buildingGeometry';
import { sampleHeight } from '../../src/world/heightfield';
import { isHiddenBuilding } from '../../src/world/landmarkRules';
import { partyWalls } from '../../tools/ipr-3d/party-walls.mjs';
import { cast, gableSection, triangles } from '../../tools/ipr-3d/kostecna-navrat.mjs';

const hashes = {};
function read(name) {
  const bytes = readFileSync('public/data/' + name);
  hashes[name] = createHash('sha256').update(bytes).digest('hex');
  return bytes;
}
const terrain = decodeTerrain(read('terrain.bin')), datum = terrain.waterLevelAsl;
const world = decodeTile(read('world/t_-1_-1.bin'));
const coarse = decodeLod(read('world/lod.bin')).tiles.find(t => t.tx === -1 && t.tz === -1);
const height = (x,z) => sampleHeight(terrain,x,z);
function place(rec) {
  const ys = Array.from({ length: rec.p.length/2 }, (_,i) => height(rec.p[2*i],rec.p[2*i+1]));
  return { rec, base: Math.min(...ys), top: Math.max(...ys)+rec.h, streetHeight: height };
}
const all = world.buildings.map(place);
markShopEdges(all,world.pois);
const boxes = buildingGrid(all);
markGableEdges(all,world.roads,boxes);
markFreeEdges(all,boxes);
markArcades(all,world.roads);

function build(id) {
  const info = all.find(h => h.rec.id === id);
  const rec = coarse.buildings.find(b => b.id === id);
  const { base, top } = place(rec);
  const b = { ...rec, h: top-base };
  return { rec: info.rec, lod0: buildTileGeometry([info],isHiddenBuilding),
    lod1: buildLodGeometry([{ b, base, tx: -1, tz: -1 }], height, true) };
}

const pair = [37086981,37086982].map(build);
const walls = partyWalls(pair,datum);
assert.equal(walls.length,1);
const [wall] = walls;
assert.ok(wall.exact && Math.abs(wall.length-15.074806) < .000001);
const mesh = pair[0].lod1;
const before = structuredClone(mesh);
const { projected, gable, peak, offset, eave } = gableSection(mesh,wall);
const corrected = [{ ...pair[0], lod1: projected },pair[1]];
const sections = {};
function cut(rows,level) {
  const walls = partyWalls(rows.map((h,i) => ({ rec: h.rec, lod0: h['lod'+level[i]] })),datum);
  assert.equal(walls.length,1);
  const cuts = walls[0].lod0;
  assert.ok(cuts.every(c => c.state !== 'neznámý'));
  assert.ok(Math.abs(cuts.reduce((s,c) => s+c.length,0)-wall.length) < 1e-7);
  return cuts;
}
for (const level of ['00','01','10','11']) {
  const raw = cut(pair,level), fixed = cut(corrected,level);
  const ends = cuts => cuts.flatMap(c => [c.from,c.to]);
  const worst = ends(raw).sort((a,b) => b.open-a.open)[0];
  assert.equal(worst.open, ({ '10': 3.945941925048828, '11': .06492996215820312 })[level] ?? 0);
  assert.ok(ends(fixed).every(p => p.open === 0 && p.back === 0));
  const open = raw.filter(c => c.state === 'otevřený');
  sections[level] = { worst, interval: open.length ? [open[0].from.s,open.at(-1).to.s] : null, raw, fixed };
}

// Výška mezi vyšším profilem a nejvyšší uznanou stěnou. Paprsky proti
// původním indexům; druhý dům nedokáže zakrýt chybějící či obrácený líc.
const rays = {};
for (const level of ['10','11']) {
  const { interval, worst } = sections[level];
  const faces = triangles(mesh), neighbour = triangles(pair[1]['lod'+level[1]]);
  const bottom = Math.max(...worst.y)-datum-worst.open;
  const [lo,hi] = interval;
  let count = 0, maxOffset = 0;
  for (let i = 0; i <= 1000; i++) {
    const t = (lo+(hi-lo)*i/1000)/wall.length;
    const top = eave+(peak.y-eave)*2*Math.min(t,1-t);
    for (const fraction of [.1,.5,.9]) {
      const y = bottom+(top-bottom)*fraction;
      const hits = cast(faces,wall,t,y);
      assert.deepEqual(hits.map(h => h.face), [gable.face]);
      assert.deepEqual(cast(neighbour,wall,t,y), []);
      maxOffset = Math.max(maxOffset,Math.abs(hits[0].offset));
      count++;
    }
  }
  assert.ok(maxOffset < .000004);
  rays[level] = { bottom, count, maxOffset };
}
// Negativní kontrola téhož řezu i paprsků: po odebrání právě tohoto
// trojúhelníku hlásí původní řez stále totéž, ale líc opravdu chybí.
const missing = { ...mesh, index: mesh.index.filter((_,k) => Math.floor(k/3) !== gable.face) };
assert.equal(gableSection(missing,wall),null);
for (const level of ['10','11']) {
  assert.deepEqual(cut([{ ...pair[0], lod1: missing },pair[1]],level),sections[level].raw);
  const y = (rays[level].bottom+peak.y)/2;
  assert.deepEqual(cast(triangles(missing),wall,.5,y),[]);
}
assert.deepEqual(mesh,before);
assert.equal(gableSection(pair[1].lod1,wall),null);
assert.equal(gableSection(pair[0].lod0,wall),null);

// Kontroly na protějších koncích: projekce vrcholu zde nesmí změnit
// jediný interval, ani pokud má druhý konec vlastní štít.
const controls = [];
for (const [i,id] of [[0,37086980],[1,640315990]]) {
  const other = build(id);
  const old = partyWalls([pair[i],other],datum);
  assert.ok(old.length && old.every(w => !w.exact));
  for (const w of old) assert.equal(gableSection(pair[i].lod1,w),null);
  assert.deepEqual(partyWalls([corrected[i],other],datum),old);
  controls.push({ id, contacts: old.length });
}
console.log(JSON.stringify({ hashes, datum, wall: { exact: wall.exact, from: wall.from, to: wall.to, towardB: wall.towardB },
  gable, offset, eave, peak, sections, rays, controls },null,2));
