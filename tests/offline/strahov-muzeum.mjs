// npx vite-node tests/offline/strahov-muzeum.mjs — budovy a DMR, bez mobiliáře.
// Úplnou kolizi včetně sousedních dlaždic ověřuje stejnojmenný test v tests/dev.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { Collision } from '../../src/world/Collision';
import { RiverMask } from '../../src/world/river';
import { sampleHeight } from '../../src/world/heightfield';
import { TowerKit } from '../../src/world/towerModels';
import { addStrahovCollision, strahovMonastery } from '../../src/world/strahovMonastery';
import { isChurchBuilding, isHiddenBuilding, TOWERS } from '../../src/world/landmarkRules';
import { isCityWall } from '../../src/world/cityWalls';
import { markArcades } from '../../src/world/buildingGeometry';
import { isBuildingPassage } from '../../src/world/passageRoad';
import { passagePlanner } from '../../src/world/passagePlan';
import { worldPipelineHash } from '../../tools/lib/pipelineHash.mjs';
import { distance, nearest, probe, survey } from '../../tools/ipr-3d/strahov-muzeum.mjs';
import { readRiver } from '../../tools/lib/river-files.mjs';

const read = file => readFileSync(new URL('../../public/data/' + file, import.meta.url));
const sha = file => createHash('sha256').update(read(file)).digest('hex');
const pipeline = JSON.parse(read('world/pipeline.json'));
assert.deepEqual(worldPipelineHash(), pipeline);
console.log('#509', pipeline.pipelineHash, 'IPR', sha('ipr-3d/manifest.json'), 'OSM', sha('world/t_-5_0.bin'));
const manifest = JSON.parse(read('ipr-3d/manifest.json'));
assert.equal(sha('terrain.bin'), manifest.terrainSha256);
console.log('Doplňky IPR', manifest.tiles.map(t => t.file));

const tile = decodeTile(read('world/t_-5_0.bin'));
const terrain = decodeTerrain(read('terrain.bin'));
const { bbox } = JSON.parse(read('world/index.json'));
const { passages, water } = decodeBase(read('world/base.bin'));
const mask = new RiverMask(water, readRiver(), bbox);
const heightAt = (x, z) => sampleHeight(terrain, x, z);
const site = TOWERS.find(t => t.key === 'strahovMonastery');
const s = survey(tile);
const plan = passagePlanner(passages.filter(isBuildingPassage), heightAt);

function check(model) {
  const collision = new Collision({ bbox, heightAt, water: mask },
    { walls: [], deckAt: () => null }, passages.filter(r => !r.arc).map(r => r.p));

  // Stejný výběr průchodů jako worldWorker.placeBuildings.
  const infos = tile.buildings.map(rec => {
    // Historická kontrola #723. Jen v této kopii obejít skrytí devíti původních
    // těles podle ID, geometrii i plán průchodů ponechat.
    if (!model && site.ids.includes(rec.id)) rec = { ...rec, id: -rec.id };
    const h = [];
    for (let i = 0; i < rec.p.length; i += 2) h.push(heightAt(rec.p[i], rec.p[i + 1]));
    return { rec, base: Math.fround(Math.min(...h)), top: Math.fround(Math.max(...h) + rec.h) };
  });
  markArcades(infos, tile.roads);
  for (const b of infos) {
    const r = b.rec;
    if (!isCityWall(r) && !b.arcades && !r.minH && r.h >= 4.2 && !isChurchBuilding(r) && !isHiddenBuilding(r))
      b.passage = plan([r.p, ...(r.holes ?? [])]);
  }
  collision.addTile('-5,0', infos, tile.roads);

  if (model) {
    const base = Math.min(...infos.filter(b => site.ids.includes(b.rec.id) && !(b.rec.minH > 2.5)).map(b => b.base));
    const origin = Math.max(base, heightAt(...site.c) - 1.5);
    const kit = new TowerKit();
    kit.under = 3 + origin - Math.min(base, origin);
    strahovMonastery(kit);
    addStrahovCollision(collision, site, kit, origin);
  }
  for (const key of ['origin', 'marker', 'east', 'west', 'approach']) {
    const [x, z] = s[key];
    console.log(key, x, z, 'y', heightAt(x, z), 'volno', !!collision.freeSpot(x, z, .35, 0));
  }
  const scan = probe(s.marker, collision);
  console.log(model ? 'Model kláštera' : 'Původní OSM', scan);
  assert.deepEqual(scan, model ? { inside: 2944, hit: 456, closer: 0, free: 0, usable: 0 } : { inside: 2924, hit: 477, closer: 0, free: 0, usable: 0 });
  const closest = nearest(s.marker, collision);
  console.log('Nejbližší k POI', nearest(s.origin, collision), 'ke značce', closest);
  assert.ok(Math.abs(closest.distance - distance(s.marker, s.north) - .35) < .001);
  assert.ok(collision.freeSpot(...s.approach, .45, 0));

  for (const path of [s.street, s.court, s.common, [s.court.at(-1), [closest.x, closest.z]]]) {
    let length = 0, step = 0, count = 0, last = heightAt(...path[0]);
    for (let i = 1; i < path.length; i++) {
      const [a, b] = path[i - 1], [u, v] = path[i];
      const d = distance(path[i - 1], path[i]), n = Math.ceil(d / .05);
      for (let j = 0; j <= n; j++) {
        const x = a + (u - a) * j / n, z = b + (v - b) * j / n;
        assert.ok(collision.freeSpot(x, z, .35, 0), 'Překážka u ' + [x, z]);
        const y = heightAt(x, z);
        step = Math.max(step, Math.abs(y - last));
        last = y;
        count++;
      }
      length += d;
    }
    assert.ok(step < .65);
    console.log('Úsek', { length, count, step });
  }
}

check(false);
check(true);
