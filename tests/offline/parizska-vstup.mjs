// npx vite-node tests/offline/parizska-vstup.mjs (bez serveru i surových archivů)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { Scene } from 'three';
import { Places } from '../../src/activities/Places';
import { hash01 } from '../../src/core/util';
import { decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { bayCount } from '../../src/world/facade';
import { round1, toLocal } from '../../tools/lib/proj.mjs';
import { worldPipelineHash } from '../../tools/lib/pipelineHash.mjs';
import { analyse, project } from '../../tools/ipr-3d/parizska-vstup.mjs';

const read = name => readFileSync('public/data/' + name);
const pipeline = worldPipelineHash();
assert.deepEqual(pipeline, JSON.parse(read('world/pipeline.json')));
const bytes = read('world/t_-1_-1.bin'), data = decodeTile(bytes);
const tileHash = createHash('sha256').update(bytes).digest('hex');
const geometry = analyse(data);
const { shop, control, minimum, sidewalk, approach } = geometry;

// Uzel provozovny, ne bod typu entrance. Verze a odkazy u obou v dokumentaci.
const world = { onTileLoaded: [], onTileUnloaded: [] };
const buildings = { infosNear: () => data.buildings.map(rec => ({ rec })) };
const places = new Places({ scene: new Scene(), collision: { onAdded: [] } }, { custom: new Map() }, buildings, world);
const pois = data.pois.filter(p => p.id === shop.id || p.id === control.id);
world.onTileLoaded[0]({ key: '-1,-1', rect: { minX: -500, minZ: -500, maxX: 0, maxZ: 0 }, data: { ...data, pois } });
for (const [site, lat, lon] of [[shop,50.0892733,14.4197418],[control,50.0893576,14.4196378]]) {
  const { x,z } = pois.find(p => p.id === site.id);
  assert.deepEqual(toLocal(lat,lon).map(round1),[x,z]);
  const seed = 1 + Math.floor(hash01(site.id)*1e6);
  assert.deepEqual(data.pois.filter(p => 1 + Math.floor(hash01(p.id)*1e6) === seed).map(p => p.id),[site.id]);
  const doors = places.doors.filter(d => d.seed === seed);
  assert.equal(doors.length,1);
  const d = doors[0];
  assert.ok(d.type === 'shop' && d.name === null && Math.hypot(d.x-site.marker[0], d.z-site.marker[1]) < 1e-10);
}

const h = data.buildings.find(b => b.id === 37086978).p;
assert.equal(bayCount(Math.hypot(h[18]-h[0],h[19]-h[1])),5);
const path = data.roads.find(r => r.id === 518424653 && r.t === 'footway');
const offsets = [sidewalk, approach].map(p => project(p,path.p.slice(0,2),path.p.slice(2,4)).distance);
assert.ok(offsets.every(d => d < path.w/2));

// Extrémy všech buněk zasahujících čtverec kolem značky (bilineární DMR).
const { x0,z0,cell,nx,heights } = decodeTerrain(read('terrain.bin'));
const [x,z] = shop.marker, samples = [];
for (let i = Math.floor((x-minimum-x0)/cell); i <= Math.ceil((x+minimum-x0)/cell); i++) {
  for (let j = Math.floor((z-minimum-z0)/cell); j <= Math.ceil((z+minimum-z0)/cell); j++) samples.push(heights[j*nx+i]);
}
const terrain = [Math.min(...samples),Math.max(...samples)];
assert.ok(terrain[0] >= 3 && terrain[1] <= 6);
console.log(JSON.stringify({ pipeline,tileHash,terrain,offsets,geometry },null,2));
