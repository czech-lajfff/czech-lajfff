// #550 · vite-node --script tests/offline/certovka-pristup.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { Group } from 'three';
import { decodeBase, decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { sampleHeight } from '../../src/world/heightfield.ts';
import { RiverMask } from '../../src/world/river.ts';
import { lockSites } from '../../src/world/lockSites.ts';
import { VehicleManager } from '../../src/vehicles/Vehicles.ts';
import { BoatRace, RACE_FEE } from '../../src/attractions/BoatRace.ts';
import { worldPipelineHash } from '../../tools/lib/pipelineHash.mjs';
import { readRiver } from '../../tools/lib/river-files.mjs';

// Nadmnožina možných přechodů. Dovolíme libovolný skok v půdorysu,
// všechny fáze komor, bez ohledu na vrata, denní dobu, pilíře i šířku trupu.
// Mez 0,30 m včetně jako ve VehicleManager.drive.
export function bands(levels, locks) {
  const ranges = levels.map(y => [y, y]);
  for (const { low, high, approaches } of locks) {
    ranges.push([low, high]);
    for (const { level } of approaches) ranges.push([level, level]);
  }
  const result = [];
  for (const [low, high] of ranges.sort(([a], [b]) => a - b)) {
    const prev = result.at(-1);
    if (!prev || low - prev[1] > .3) result.push([low, high]);
    else prev[1] = Math.max(prev[1], high);
  }
  return result;
}

// Infimum k obdélníku buňky, nikoli vzdálenost k jejímu středu.
// Po r prstencích je každá neprohlédnutá buňka nejméně r * cell daleko.
export function nearest({ labels, nx, nz, bbox, cell }, x, z, accept) {
  const u = (x - bbox.minX) / cell, v = (z - bbox.minZ) / cell;
  const a = Math.floor(u), b = Math.floor(v);
  let min = Infinity;
  function visit(i, j) {
    if (i < 0 || j < 0 || i >= nx || j >= nz || !accept(labels[j * nx + i])) return;
    min = Math.min(min, Math.hypot(Math.max(i - u, u - i - 1, 0), Math.max(j - v, v - j - 1, 0)));
  }
  visit(a, b);
  for (let r = 1; min > r - 1 && r <= Math.max(nx, nz); r++) {
    for (let k = -r; k < r; k++) {
      visit(a + k, b - r);
      visit(a - k, b + r);
      visit(a + r, b + k);
      visit(a - r, b - k);
    }
  }
  return min * cell;
}

// Bilineární výška uvnitř dosahu F nemůže klesnout pod nejnižší
// uzel z buněk ohraničujícího čtverce. Jen pro člun mimo vodu.
function groundMin({ x0, z0, cell, nx, heights }, x, z, r) {
  let min = Infinity;
  for (let j = Math.floor((z - r - z0) / cell); j <= Math.ceil((z + r - z0) / cell); j++) {
    for (let i = Math.floor((x - r - x0) / cell); i <= Math.ceil((x + r - x0) / cell); i++) {
      min = Math.min(min, heights[j * nx + i]);
    }
  }
  return min;
}

export function survey() {
  const data = file => readFileSync('public/data/' + file);
  const pipeline = worldPipelineHash();
  assert.deepEqual(pipeline, JSON.parse(data('world/pipeline.json')));
  const base = decodeBase(data('world/base.bin'));
  const water = new RiverMask(base.water, readRiver(), base.bbox);
  const terrain = decodeTerrain(data('terrain.bin'));
  const { p } = base.bridges.find(r => r.id === 28702005);
  assert.equal(p.length, 4);
  const target = [(p[0] + p[2]) / 2, (p[1] + p[3]) / 2];
  const targetPool = water.pool(...target);
  assert.equal(targetPool, 3);
  const toBridge = (x, z) => Math.hypot(x - target[0], z - target[1]);
  const locks = lockSites(water);
  const levels = water.pools.map((_, i) => water.levels[i + 1]);
  const groups = bands(levels, locks);
  const [low, high] = groups.find(([a, b]) => a <= water.levelAt(...target) && b >= water.levelAt(...target));

  // Jen odečet spawnFixed včetně hledání vody do 40 m. Pro inicializaci
  // stačí podklad, bez scény města; polohy kontroluje i prohlížeč.
  const ctx = {
    terrain: { water, heightAt: (x, z) => sampleHeight(terrain, x, z) }, world: { onTileLoaded: [], onTileUnloaded: [], onParkingChanged: [] }, scene: new Group(),
    collision: { groundAt: (x, z) => ({
      water: water.isWater(x, z), level: water.levelAt(x, z), y: sampleHeight(terrain, x, z),
    }) },
  };
  // V Node chybí cíl událostí ovladače a adresa stránky pro volbu vozidla.
  // Půjčovny vytvoří skutečný konstruktor s výchozím prázdným dotazem.
  const addWindow = !('window' in globalThis);
  const addLocation = !('location' in globalThis);
  let vehicles;
  try {
    if (addWindow) globalThis.window = new EventTarget();
    if (addLocation) globalThis.location = { search: '' };
    vehicles = new VehicleManager(ctx);
  } finally {
    if (addLocation) delete globalThis.location;
    if (addWindow) delete globalThis.window;
  }
  function point(x, z) {
    const pool = water.pool(x, z);
    const level = pool ? water.levelAt(x, z) : null;
    return {
      x, z, pool, level, toBridge: toBridge(x, z),
      toBank: nearest(water, x, z, n => !n),
      toWater: nearest(water, x, z, n => n > 0),
      toPool: nearest(water, x, z, n => n === targetPool),
      sameBand: pool > 0 && level >= low && level <= high,
    };
  }
  const fixed = vehicles.vehicles.filter(v => v.spec.water).map(({ kind, pos, spec, heading }) => ({
    kind, heading, fee: spec.fee, range: spec.radius + 2.5, ...point(pos.x, pos.z),
    minGap: water.isWater(pos.x, pos.z) ? null : groundMin(terrain, pos.x, pos.z, spec.radius + 2.5) - pos.y,
  }));
  const race = new BoatRace({ ctx, deps: { vehicles } });
  assert.ok(race.buildCourse());
  const { x, z } = race.course[0];
  // BoatRace.start: posun od první bóje, nikoli poloha přihlášky na ostrově.
  const contest = { kiosk: race.kiosk, fee: RACE_FEE, ...point(x, z - 25) };
  const path = decodeTile(data('world/t_-2_0.bin')).roads.find(r => r.id === 963908577);
  assert.equal(path.t, 'footway');
  return {
    pipeline, target, targetPool, levels, groups, path: { id: path.id, name: path.name, p: [...path.p] },
    locks: locks.map(({ kind, low, high }) => ({ kind, low, high })), fixed, contest,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = survey();
  console.log(JSON.stringify(result, (_, v) => typeof v === 'number' ? +v.toFixed(5) : v, 2));
  const legacy = result.fixed.filter(p => p.kind === 'boat' || p.kind === 'paddle');
  assert.equal(legacy.length, 8);
  assert.equal(result.fixed.length, 10);
  // Člun u Čechova mostu leží v hladině pod Čertovkou; pod most ho nepustí vehicles/certovkaLimit.ts.
  assert.ok(result.fixed.every(p => p.pool > 0) && !result.contest.sameBand
    && legacy.filter(p => p.sameBand).length === 1 && legacy[1].sameBand,
    'Znovu prověřit nástupy a spojení s V019');
}
