// Spouštět přes vite-node v dočasné kopii s převodem 119 a oběma importy
// sondy (docs/IPR-PARIZSKA-LOM.md). Bez změn world/ a bez nových střech sousedů.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { bindIprBuildingTile, decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeLod, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { buildingGrid, buildLodGeometry, buildTileGeometry, markArcades, markFreeEdges,
  markGableEdges, markShopEdges, SHOP_FLAG } from '../../src/world/buildingGeometry';
import { bayCount, floorCount, MIN_WINDOW_WALL } from '../../src/world/facade';
import { sampleHeight } from '../../src/world/heightfield';
import { fitIprRoof } from '../../src/world/iprRoof';
import { restoreIprLodSeams } from '../../src/world/iprLodSeams';
import { isHiddenBuilding } from '../../src/world/landmarkRules';
import { COVER } from '../../src/world/roofDetails';
import { asPolygon, cross } from '../../tools/ipr-3d/geometry.mjs';
import { collectLom, restoreLom } from '../../tools/ipr-3d/parizska-lom.mjs';
import { partyWalls } from '../../tools/ipr-3d/party-walls.mjs';
import { coverage, LIMIT } from '../../tools/ipr-3d/roof-overlap.mjs';
import { worldPipelineHash } from '../../tools/lib/pipelineHash.mjs';

const pipeline = worldPipelineHash().pipelineHash;
assert.equal(pipeline, 'dc460229a36ee65b46fc3e7ae8d0c373a521d73107caa3d7997d08b1ddf60612');
function read(name, sha) {
  const bytes = readFileSync('public/data/' + name);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), sha, name);
  return bytes;
}
const file = 't_-1_-1.bin', house = 37086978, block = 37086980, edge = 640315981;
const links = JSON.parse(read('ipr-3d/osm-links.json', '5c4c7bbe1086b9297bb458b68893bc2965360fca877de836b6eaed6fb8386351'));
const data = read('ipr-3d/' + file, 'bcc561315f9fdb1a2cccb749175d05efc156408efbcdefde77a148891b709d1a');
const decoded = decodeIprTile(Uint8Array.from(data).buffer, -1, -1);
assert.equal(bindIprBuildingTile(decoded, new Map([[30, block]]), links.buildings), null);
const faces = bindIprBuildingTile(decoded, new Map([[30, house]]), links.buildings);
assert.deepEqual([...faces.keys()], [house]);
const world = decodeTile(read('world/' + file, links.sources['world/' + file]));
const lod = decodeLod(read('world/lod.bin', 'd55242708a80500b0c6c4c313c7e17dbe069d5db2599a24699eca559155b6c07'));
const terrain = decodeTerrain(read('terrain.bin', '28cd4e79eb3b1e2b94d27489acc3e5be5d102af0cf97a1253a3314e2a1694f02'));
const datum = terrain.waterLevelAsl, height = (x,z) => sampleHeight(terrain,x,z);
const points = p => Array.from({ length: p.length/2 }, (_,i) => [p[i*2],p[i*2+1]]);
function levels(rec) {
  const y = points(rec.p).map(([x,z]) => height(x,z));
  return { base: Math.min(...y), max: Math.max(...y) };
}
const all = world.buildings.map(rec => {
  const { base,max } = levels(rec);
  return { rec, base, top: max + rec.h, streetHeight: height };
});
markShopEdges(all, world.pois);
const grid = buildingGrid(all);
markGableEdges(all, world.roads, grid);
markFreeEdges(all, grid);
markArcades(all, world.roads);
const info = id => all.find(b => b.rec.id === id);
const owner = info(house);
const roof = fitIprRoof(owner.rec, faces.get(house), owner.base);
assert.ok(roof && roof.seamWidth < 1);
const active = new Map([[house, { ...owner, iprRoof: roof }]]);
const list = lod.tiles.find(t => t.tx === -1 && t.tz === -1).buildings.filter(b => !isHiddenBuilding(b)).map(b => {
  const { base, max } = levels(b);
  return { b: { ...b, h: b.h + (max - base) }, base, tx: -1, tz: -1 };
});
const coarse = list.map(row => row.b), selected = new Map([[house,owner.rec]]);
const neighbours = collectLom(world.buildings, [owner.rec]);
assert.equal(restoreIprLodSeams(coarse, neighbours, selected).size, 0);
const fixed = restoreLom(coarse, neighbours, selected);
assert.deepEqual([...fixed.keys()], [block]);
const far = (rows, roofs, map) => buildLodGeometry(rows, height, true, roofs, map);
assert.deepEqual(far(list, new Map(), neighbours), far(list)); // bez vazby musí vyjít main

// B: jako v #699 bez opravy. C: jediná změna proti B je obrys bloku.
// Odděl jeho skutečný rozsah z celé dávky, porovnej i barvy a příznaky oken mimo něj.
const index = list.findIndex(({ b }) => b.id === block);
const prefix = far(list.slice(0,index), active);
const before = far(list, active), after = far(list, active, neighbours);
const old = far([list[index]]);
assert.equal(after.index.length - before.index.length, 18, 'Chybí pokusná obnova v kopii B?');
const part = {};
for (const [key, stride] of Object.entries({ position:3, normal:3, color:3, extra:4, index:0 })) {
  const lo = prefix[key].length, hi = lo + old[key].length, shift = stride ? 10*stride : 18;
  const slice = (mesh, i, j, offset) => Array.from(mesh[key].subarray(i,j), x => stride ? x : x-offset);
  assert.deepEqual(slice(before,0,lo,0), slice(after,0,lo,0));
  assert.deepEqual(slice(before,hi,undefined,0), slice(after,hi+shift,undefined,10));
  part[key] = slice(after,lo,hi+shift,prefix.position.length/3);
  assert.deepEqual(slice(before,lo,hi,prefix.position.length/3), [...old[key]]);
}
assert.ok(part.index.every(i => i >= 0 && i < part.position.length/3));
// Původní uliční stěny bloku (vše kromě první tětivy) včetně normál a barvy.
for (const [k,n] of Object.entries({ position:3, normal:3, color:3, extra:4 })) {
  assert.deepEqual(part[k].slice(12*n,36*n), [...old[k].slice(4*n,28*n)]);
}

function mesh(id, enabled) {
  const rec = info(id), placed = enabled ? active.get(id) ?? rec : rec;
  assert.ok(!rec.arcades && !rec.rec.holes?.length);
  return [buildTileGeometry([placed], isHiddenBuilding), far(list.filter(({ b }) => b.id === id), enabled ? active : undefined)];
}
const main = mesh(house, false), trial = mesh(house, true), other = mesh(block,false), border = mesh(edge,false);
function triangles(mesh) {
  return Array.from({ length: mesh.index.length/3 }, (_,i) => {
    const ids = [...mesh.index.slice(i*3,i*3+3)];
    const xyz = ids.map(j => [...mesh.position.slice(3*j,3*j+3)]);
    return { ids, xyz };
  });
}
const upper = mesh => triangles(mesh).map(t => t.xyz).filter(t => cross(t)[1] > 0);
const shops = mesh => triangles(mesh).filter(({ ids }) => ids.every(i => {
  const tag = mesh.extra[4*i+2];
  return tag >= SHOP_FLAG && tag < COVER.tile;
})).map(({ ids,xyz }) => [mesh.extra[4*ids[0]+2], ...xyz.map(([x,,z]) => [x,z])]);
assert.equal(shops(main[0]).length, 4);
assert.deepEqual(shops(main[0]), shops(trial[0]));
// Čtyři poslední stěny: od dvora přes krátký lom až na Pařížskou.
// Ověř v obou LOD0 tutéž polohu, počet os, příznak obchodu a vodorovné UV.
function facade(mesh) {
  const walls = [];
  for (const i of [6,7,8,9]) {
    const ids = [0,1,2,3].map(j => i*4+j);
    const xz = ids.map(j => [mesh.position[j*3],mesh.position[j*3+2]]);
    const a = points(owner.rec.p)[i], b = points(owner.rec.p)[(i+1)%10];
    assert.deepEqual(xz, [a,b,b,a]);
    const tag = mesh.extra[ids[0]*4+2], width = tag >= SHOP_FLAG ? tag-SHOP_FLAG : tag;
    walls.push({ i, tag, bays:width >= MIN_WINDOW_WALL ? bayCount(width) : 0,
      u:ids.map(j => mesh.extra[j*4]) });
  }
  return { walls, rows:floorCount(mesh.extra[(9*4+2)*4+1]) };
}
const windows = [main[0],trial[0]].map(facade);
assert.deepEqual(windows[0].walls, windows[1].walls);
assert.deepEqual(windows[1].walls.map(w => w.bays), [2,0,2,5]);
assert.deepEqual(windows.map(w => w.rows), [4,6]);
const blind = triangles(trial[1]).filter(({ ids,xyz }) => {
  const fill = ids.every(i => trial[1].normal[i*3+1] === 0) && xyz.some(p => p[1] > Math.fround(roof.eave));
  assert.equal(ids.every(i => trial[1].extra[4*i+2] === 1), fill);
  return fill;
});
assert.equal(blind.length, 82);
const surfaces = [trial[0],trial[1],part].map((mesh,i) => {
  const t = upper(mesh);
  const polygon = points(i === 2 ? fixed.get(block) : owner.rec.p);
  const { gap, outside, overlap } = coverage(t, asPolygon(polygon));
  assert.ok(Math.max(gap, outside, overlap) < LIMIT);
  assert.equal(t.length, i === 2 ? 7 : 90);
  return { count:t.length, gap, outside, overlap };
});

// Pro celé rozhraní ber obálku horních líců, ne terén, římsy ani kolize.
// Uvnitř pásu mezi vrcholy a průsečíky je šířka lineární. Vyhodnoť obě
// jednostranné meze (i na konci tětivy) a nesčítej mezeru s překryvem.
function envelope(left, right, reference) {
  const lo = owner.rec.p.at(-2), hi = owner.rec.p[12];
  const stops = new Set([lo,hi]);
  const sides = [left,right,...reference].map(mesh => {
    const lines = [];
    for (const tri of upper(mesh)) for (let i=0; i<3; i++) {
      let a = tri[i], b = tri[(i+1)%3];
      if (a[0] > b[0]) [a,b] = [b,a];
      const l = Math.max(a[0], lo), r = Math.min(b[0], hi);
      if (l >= r) continue;
      const at = x => a[2] + (b[2]-a[2])*(x-a[0])/(b[0]-a[0]);
      stops.add(l);
      stops.add(r);
      for (const s of lines) {
        const x = Math.max(l,s.l), y = Math.min(r,s.r);
        if (x >= y) continue;
        const u = at(x)-s.at(x), v = at(y)-s.at(y);
        if (u*v < 0) stops.add(x + (y-x)*u/(u-v));
      }
      lines.push({ l,r,at });
    }
    return lines;
  });
  const xs = [...stops].sort((a,b) => a-b), widths = [];
  let deviation = 0;
  function width(l,r,x) {
    const [south,north,fullSouth,fullNorth] = sides.map(lines => lines.filter(s => s.l <= l && s.r >= r).map(s => s.at(x)));
    assert.ok(north.length && south.length && fullNorth.length && fullSouth.length);
    deviation = Math.max(deviation, Math.abs(Math.max(...south)-Math.max(...fullSouth)),
      Math.abs(Math.min(...north)-Math.min(...fullNorth)));
    return Math.min(...north) - Math.max(...south);
  }
  for (let i=1; i<xs.length; i++) {
    const l = xs[i-1], r = xs[i];
    for (const x of [l,r]) widths.push({ x, dz:width(l,r,x) });
  }
  widths.sort((a,b) => a.dz-b.dz);
  return { samples:[-109.35,-108.8].map(x => width(x,x,x)), min:widths[0], max:widths.at(-1), deviation };
}

const results = {};
for (const [label,left,right] of [['A',main,other], ['B',trial,other], ['C',trial,[other[0],part]]]) {
  for (const a of [0,1]) for (const b of [0,1]) {
    const key = label+a+b;
    const pair = [{ rec:owner.rec, lod0:left[a] }, { rec:info(block).rec, lod0:right[b] }];
    const walls = partyWalls(pair, datum);
    assert.equal(walls.length, 3);
    const exact = walls.filter(w => w.exact);
    assert.equal(exact.length, 2);
    const spans = exact.flatMap(w => w.lod0);
    const step = Math.max(...spans.flatMap(s => [s.from.step,s.to.step]).filter(Number.isFinite));
    const profile = envelope(left[a],right[b], [trial[0],other[0]]);
    results[key] = { profile, step:Number.isFinite(step) ? step : null, walls };
    if (label !== 'C') continue;
    assert.ok(spans.length && spans.every(s => s.state === 'krytý' || s.state === 'shoda'));
    for (const w of exact) assert.ok(Math.abs(w.length - w.lod0.reduce((sum,s) => sum+s.length,0)) < 1e-6);
    assert.equal(profile.deviation, 0);
    assert.deepEqual(profile.samples, results.B00.profile.samples);
  }
}
const [gap, overlap] = results.B11.profile.samples;
assert.ok(Math.abs(gap-.408) < .001 && Math.abs(overlap+.481) < .001);
const side = trial.flatMap(lod0 => border.map(other =>
  partyWalls([{ rec:owner.rec,lod0 }, { rec:info(edge).rec,lod0:other }],datum)));
assert.ok(side.every(w => w.length === 1 && !w[0].exact));
console.log(JSON.stringify({ pipeline, surfaces, windows, blind:blind.length, shops:shops(trial[0]), results, side }, null, 2));
