// Plošný výpočet nad dlaždicemi města. Spouštět z kořene přes vite-node tests/dev/door-geometry.mjs.
// Kontroluje statické překážky a ulice. Vstup, otevírací dobu a dodatečný mobiliář ověřuje doors-return.mjs.
import { checkRegression, regressionTiles } from './lib/doorRegression.mjs';
import { doorExits } from '../../src/interiors/doorExit';
import { nearestQuarter } from './lib/doorQuarters.mjs';
import { Attractions, DOORS } from '../../src/attractions/Attractions';
import { toLocal } from '../../src/geo/proj';
import { FANTA_HALL } from '../../src/interiors/fantaPlan';
import { MALL_ENTRANCE } from '../../src/interiors/mallLayout';
import { Scene, Vector3 } from 'three';
import fs from 'node:fs';
import { CellSet, walksOut } from '../../src/activities/placesDoor';
import { Places } from '../../src/activities/Places';
import { WorldStream } from '../../src/world/WorldStream';
import { Buildings } from '../../src/world/Buildings';
import { decodeBase, decodeTerrain, tileKey } from '../../src/data/worldCodec.mjs';
import { Terrain } from '../../src/world/Terrain';
import { Collision } from '../../src/world/Collision';
import { Bridges } from '../../src/world/Bridges';
import { RiverMask } from '../../src/world/river';
import { fitStartTerrain } from '../../src/world/startTerrain';
import { levelStreetGround } from '../../src/world/streetLevels';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { raisedOf, banksOf } from '../../src/world/raisedRoads';
import { footingOf } from '../../src/world/footing';
import { isArcade } from '../../src/world/passageRoad';
import { isRingTube } from '../../src/roads/ringPortals';
import { outsideRoad } from '../../src/city/rainCover';
import { interiorExitSpot, streetExitSpot } from '../../src/interiors/interiorExit';
const read = f => fs.readFileSync('public/data/' + f);
const manifest = JSON.parse(read('world/index.json'));
const bytes = read('world/base.bin'), base = decodeBase(bytes), grid = decodeTerrain(read('terrain.bin'));
fitStartTerrain(grid, base);
levelStreetGround(grid);
const river = readRiver();
// Worker běží v témže procesu. Čte pouze místní soubory, každá dlaždice projde i WorldStream.apply.
let worker, resolve;
globalThis.fetch = async (url) => {
  try {
    return new Response(read(new URL(url).pathname.slice(1)));
  } catch {
    return new Response(null, { status: 404 });
  }
};
globalThis.self = { postMessage(m) {
    if (m.t === 'tileError')
      throw Error(JSON.stringify(m));
    if (m.t === 'tile')
      resolve(m);
  } };
await import('../../src/world/worldWorker');
globalThis.window = { addEventListener() { }, setInterval() { return 0; } };
globalThis.location = { href: 'http://localhost/' };
globalThis.Worker = class {
  constructor() { worker = this; }
  postMessage(data) { self.onmessage({ data }); }
};
const world = new WorldStream(manifest, base, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), grid, 'http://localhost/', null, river);
const terrain = new Terrain(grid, base.bbox, new RiverMask(base.water, river, base.bbox), 1);
if (world.canal)
  terrain.setCanal(world.canal);
const passages = base.passages.filter(r => !isArcade(r) && !isRingTube(r.id));
const collision = new Collision(terrain, new Bridges(base, terrain), passages.map(r => r.p), passages.map(r => r.w));
const pos = new Vector3(), ctx = { world, collision, scene: new Scene(), player: { pos, mode: 'foot' } };
const buildings = { manifest, tiles: world.tiles, infosNear: Buildings.prototype.infosNear };
world.onRequiredTileLoaded(t => {
  collision.addTile(t.key, t.infos, t.data.roads, t.roofFaces, t.roofIndex);
  collision.setRaisedRoads(t.key, raisedOf(t.render?.roads), t.rect);
  collision.setFooting(t.key, footingOf(t.render?.roads));
  collision.setBanks(t.key, banksOf(t.render?.roads));
});
let n = 0;
const regression = process.argv.includes('--regression');
const tilesToLoad = regression ? manifest.list.filter(([x,z]) => regressionTiles.has(tileKey(x,z))) : manifest.list;
for (const [tx, tz] of process.argv.includes('--reverse') ? [...tilesToLoad].reverse() : tilesToLoad) {
  const m = await new Promise(r => { resolve = r; worker.postMessage({ t: 'tile', tx, tz }); });
  world.apply(m);
  while (world.applying.length)
    world.applyStep(world.applying[0]);
  if (!world.tiles.has(tileKey(tx, tz))) throw Error(`Chybějí kolize dlaždice ${tx},${tz}`);
  if (++n % 25 === 0)
    console.log('Dlaždice', n);
}
console.log('Načteno dlaždic', n);
const places = new Places(ctx, { custom: new Map() }, buildings, world);
places.checkRadius = Infinity; // ověřuje se celá dlaždice, i mimo dosah od jejího středu

// Měříme jen práci generátoru, bez čekání na další snímek.
// Při porovnávání poloh dokončíme rozpracované hledání bez přerušení časovým
// limitem. Jinak mohou dvě provozovny podle zatížení stroje obsadit dveře v opačném pořadí.
// Časový rozpočet měříme při samostatném běhu bez DOOR_STABLE.
const stable = process.env.DOOR_STABLE === '1';
const times = [], steps = [], frames = [], slices = [];
const sidewalk = places.sidewalk;
if (!stable && sidewalk) places.sidewalk = function* (...args) {
  const job = sidewalk.apply(this, args);
  let cost = 0;
  for (;;) {
    const start = performance.now(), result = job.next();
    const ms = performance.now() - start;
    cost += ms;
    steps.push(ms);
    if (result.done) { times.push(cost); return result.value; }
    yield;
  }
};
if (stable) Object.defineProperty(performance, 'now', { value: () => 0, configurable: true });
for (const tile of world.tiles.values()) {
  pos.set(tile.tx * 500 + 250, 0, tile.tz * 500 + 250);
  places.addTile(tile);
  let count = 0;
  while (places.pendingDoorChecks) {
    const start = performance.now();
    places.processChecks();
    slices.push(performance.now() - start);
    count++;
  }
  if (count) frames.push(count);
}
function stats(values) {
  values.sort((a, b) => a - b);
  const n = values.length;
  return { n, mean: values.reduce((a, b) => a + b, 0) / n, p95: values[Math.ceil(.95 * n) - 1], max: values.at(-1) };
}
if (stable) delete performance.now;
else console.log('Časy', JSON.stringify({ sidewalkMs: stats(times), stepMs: stats(steps), checkMs: stats(slices), framesPerTile: stats(frames) }));
if (regression) {
  const [x,z] = toLocal(...MALL_ENTRANCE);
  checkRegression(places, collision, world, { x,z });
  process.exit(0);
}
const extra = [];
const attractions = Object.assign(Object.create(Attractions.prototype), { ctx, deps: { buildings }, ready: (x, z, r) => world.isAreaLoaded(x, z, r) });
for (const entry of DOORS) {
  if (!entry.interior && entry.venue !== 'casemates')
    continue;
  const [x, z] = toLocal(entry.lat, entry.lon);
  pos.set(x, 0, z);
  const door = { ...entry, x, z };
  attractions.doors = [door];
  attractions.resolveDoors();
  if (!door.resolved)
    throw Error(entry.venue);
  extra.push({ ...door, type: entry.venue });
}
const [mx, mz] = toLocal(...MALL_ENTRANCE);
const mall = { x: mx, z: mz, type: 'mall' };
extra.push(mall);
console.log('Dveře provozoven a zvláštní vstupy', places.doors.length, extra.length);
const doors = [...places.doors, ...extra].filter(d => d.lodging?.kind !== 'camp_site' &&
  !(d.type === 'museum' && !d.venue && d.landmark?.id !== 'nm' && !d.gallery));
const key = d => [d.tile, d.type, d.poi ?? d.landmark?.id ?? d.venue ?? d.seed].join(':');
const positions = new Map(doors.map(d => [key(d), [d.x, d.z]]));
if (positions.size !== doors.length) throw Error('Nejednoznačné klíče vstupů');
if (process.env.DOOR_SNAPSHOT) {
  fs.writeFileSync(process.env.DOOR_SNAPSHOT, JSON.stringify([...positions]));
  console.log('Uloženo vstupů', positions.size);
  process.exit(0);
}
if (process.env.DOOR_REFERENCE) {
  const reference = new Map(JSON.parse(fs.readFileSync(process.env.DOOR_REFERENCE, 'utf8')));
  const counts = { unchanged: 0, upTo3: 0, upTo12: 0, over12: 0, added: 0 };
  for (const d of doors) {
    const id = key(d), before = reference.get(id);
    if (!before) { counts.added++; continue; }
    reference.delete(id);
    const distance = Math.hypot(d.x - before[0], d.z - before[1]);
    if (distance >= 1e-6) console.log('Posun', JSON.stringify({ id, type: d.type, quarter: nearestQuarter(...before), before, distance, x: d.x, z: d.z }));
    if (distance < 1e-6) counts.unchanged++;
    else if (distance <= 3) counts.upTo3++;
    else if (distance <= 12) counts.upTo12++;
    else counts.over12++;
  }
  console.log('Posuny', JSON.stringify({ ...counts, removed: reference.size }));
}
// Výsledek výběru vstupu nepřebíráme. Po návratu může postava stát za zdí na jiné straně domu.
function canWalkAway(at, y, courts, streets) {
  const search = walksOut(places.stand, at.x, at.z, y, courts, streets);
  for (;;) {
    const step = search.next();
    if (step.done) return step.value;
  }
}
if (!doors.length || !places.doors.length) throw Error('Chybí dveře provozoven');
for (const baseline of [true, false]) {
  const courts = new CellSet(), streets = new CellSet();
  let underBridge = 0, trapped = 0, known = 0;
  let total = 0, bad = 0, inRoad = 0, blocked = 0, distant = 0, wet = 0;
  for (const d of doors) {
    const { x, z } = d;
    const tiles = [...world.tiles.values()].filter(({ rect: r }) => x > r.minX - 20 && x < r.maxX + 20 && z > r.minZ - 20 && z < r.maxZ + 20);
    const roads = places.roadsNear(tiles, d, 4);
    // MallVisit předává vlastní cíl. Kasematy, Klementinum, Obecní dům a Fanta vracejí ke značce.
    const fixed = d.type === FANTA_HALL || d.venue === 'casemates' || ['obecni', 'klementinum'].includes(d.landmark?.id);
    const from = collision.freeSpot(x, z, .35, 0) ?? [...places.approaches(x, z)].find(Boolean);
    const target = fixed || !from ? { x, z } : { ...from, heightHint: collision.groundAt(from.x, from.z).y };
    const entrance = d === mall && collision.freeSpot(x, z, .45, 3.6);
    if (d === mall && !entrance) throw Error('Chybí průchozí vstup do obchodního centra');
    let at = entrance ? collision.freeSpot(entrance.x, entrance.z, .45, 6) ?? entrance
      : !baseline ? streetExitSpot(collision, target, world, { x, z })
      : target.heightHint === undefined ? target : interiorExitSpot(collision, target);
    let byWall = false;
    if (!baseline && !fixed && !entrance && from) {
      const job = doorExits(collision, world, d, target);
      let step;
      do { step = job.next(); } while (!step.done);
      if (!step.value.length) {
        console.log('Bez průchodného výstupu', d.tile, d.type, d.seed);
        bad++; total++; trapped++;
        continue;
      }
      at = step.value[0];
      byWall = Number.isFinite(at.heading);
    }
    const onRoad = roads.filter(r => !outsideRoad(at, r.p, r.w / 2));
    const ground = collision.groundAt(at.x, at.z, at.heightHint);
    const wall = collision.inside(at.x, at.z, ground.y + .4) || collision.resolve(at.x, at.z, .35, ground.y).hit;
    const far = Math.hypot(at.x - x, at.z - z) > 3;
    const soffit = collision.soffitAt(at.x, at.z, ground.y);
    const stuck = !wall && !ground.water && !canWalkAway(at, ground.y, new CellSet(), streets);
    total++;
    const unsafe = wall || far || ground.water || soffit !== undefined || stuck;
    if (onRoad.length || unsafe) {
      const expected = !unsafe && byWall;
      if (expected) known++;
      if (soffit !== undefined) underBridge++;
      if (stuck) trapped++;
      bad++;
      if (onRoad.length) inRoad++;
      if (wall) blocked++;
      if (far) distant++;
      if (ground.water) wet++;
      console.log(expected ? 'known' : 'bad', JSON.stringify({
        baseline, tile: d.tile, seed: d.seed, type: d.type, x, z, at, roads: onRoad.map(r => r.id),
        wall, far, water: ground.water, soffit, stuck, front: d.tile ? places.drawnDoor(d) : undefined,
      }));
    }
  }
  console.log(JSON.stringify({ baseline, total, bad, known, unexpected: bad - known, inRoad, blocked, distant, wet, underBridge, trapped }));
  if (!baseline) process.exitCode = bad > known ? 1 : 0;
}
