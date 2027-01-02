// npx vite-node tests/dev/bridge-walk.ts [--compare | --falls] [--way=OSM_ID]
// --falls měří pokles od poslední opory po dopad, startuje na streetAt. Počítá každý pád; kam se z vozovky ani
// z mostu chůzí nepodařilo dojít do 12 m, jen poznamená (souhrn notFound), nedosažitelnost tím doložená není.
// Bez přepínače vypíše všechny vadné směry. --compare selže při nové nebo horší události i při chybějícím známém úseku.
// bridge-walk-known.json obsahuje [OSM ID, směr, začátek v metrech, konec v metrech, události] z 7fc1dc4607.
// 985447025 (schody z Jižní spojky) přidáno 2. 1. 2027: události vyrábí klička OSM nad volným prostorem a start sondy pod schody;
// průchodnost nakreslené trasy hlídá tests/unit/jizniSchody.test.ts.
// 31. 12. 2026 vyřazeno 29 opravených směrů a jedna opravená událost z dalšího.
// Dále vyřazeno 21 směrů a dvě události z dalších dvou (start na mostovce, DECK_STARTS), s čistou postavou přibyl skok u 904269254.
// Deset směrů začíná schválně na zemi (GROUND_STARTS), jinak by padaly jen kvůli začátku zkoušky na desce.
import { readFileSync } from 'node:fs';
import { Polyline } from '../../src/core/util';
import { decodeBase, decodeTerrain, decodeTile, tileKey } from '../../src/data/worldCodec.mjs';
import type { WorldManifest } from '../../src/data/types';
import { WorldStream, type LoadedTile } from '../../src/world/WorldStream';
import type { FromWorker, ToWorker } from '../../src/world/workerProtocol';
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
import { palackehoPedestrianPaths } from '../../src/world/palackehoWalks';
import { charlesPedestrianPaths } from '../../src/world/charlesTerracePaths';
import { compareEvents, type KnownWalk } from '../lib/bridgeWalkEvents';
import { walker, walk, deckStartProblems, groundStartProblems, type WalkPath } from '../lib/bridgeWalk';
import { reachable } from '../lib/reachable';

import { Scene } from 'three';
import { GameTime } from '../../src/core/GameTime';
import type { StreetLamps } from '../../src/city/StreetLamps';
import { cutQuays, Embankments } from '../../src/world/embankment';

const falls = process.argv.includes('--falls');
const wayArg = process.argv.find(arg => arg.startsWith('--way='));
const way = wayArg === undefined ? undefined : Number(wayArg.slice('--way='.length));
if (way !== undefined && (!Number.isSafeInteger(way) || way <= 0)) throw Error('Neplatné OSM ID v --way');
const read = (file: string) => readFileSync('public/data/' + file);
const manifest: WorldManifest = JSON.parse(read('world/index.json').toString());
const bytes = read('world/base.bin'), base = decodeBase(bytes), grid = decodeTerrain(read('terrain.bin'));
const quays = fitStartTerrain(grid, base);
levelStreetGround(grid);
const river = readRiver();

// Skutečný worker ve stejném procesu, soubory čte z místní kopie světa.
type Tile = Extract<FromWorker, { t: 'tile' }>;
let receive: (tile: Tile) => void;
const local = {
  onmessage: undefined as unknown as (e: { data: ToWorker }) => void,
  postMessage(m: FromWorker) {
    if (m.t === 'tileError') throw Error(JSON.stringify(m));
    if (m.t === 'tile') receive(m);
  },
};
Object.assign(globalThis, {
  self: local,
  fetch: async (url: string) => {
    try { return new Response(new Uint8Array(read(new URL(url).pathname.slice(1)))); }
    catch { return new Response(null, { status: 404 }); }
  },
});
await import('../../src/world/worldWorker');
class LocalWorker {
  postMessage(data: ToWorker) { local.onmessage({ data }); }
}
Object.assign(globalThis, {
  window: { addEventListener() {}, setInterval: () => 0 },
  location: { href: 'http://localhost/' }, Worker: LocalWorker,
});
const world = new WorldStream(manifest, base, new Uint8Array(bytes).buffer, grid, 'http://localhost/', null, river);
const terrain = new Terrain(grid, base.bbox, new RiverMask(base.water, river, base.bbox), 1);
if (world.canal) terrain.setCanal(world.canal);
const passages = base.passages.filter(r => !isRingTube(r.id));
const collision = new Collision(terrain, new Bridges(base, terrain), passages.map(r => r.p), passages.map(r => r.w), passages.map(isArcade));
world.onRequiredTileLoaded(t => {
  collision.addTile(t.key, t.infos, t.data.roads, t.roofFaces, t.roofIndex);
  collision.setRaisedRoads(t.key, raisedOf(t.render?.roads), t.rect);
  collision.setFooting(t.key, footingOf(t.render?.roads));
  collision.setBanks(t.key, banksOf(t.render?.roads));
});

// Bez skutečných korun nábřeží sonda na konci můstku spadne do vody.
function loadBanks() {
  cutQuays(quays, terrain, collision.bridges);
  const lamps = { addFixed() {}, removeChunk() {} } as unknown as StreetLamps;
  return new Embankments(world, new Scene(), collision, lamps, new GameTime(), quays);
}
const banks = falls ? loadBanks() : undefined;

// Stejné okolí mostů jako v původní sondě. Vzorky každých 6 m, buňky 32 m.
const cells = new Map<number, Map<Polyline, number>>();
const cell = (x: number, z: number) => Math.floor(x / 32) + 10000 * Math.floor(z / 32);
for (const r of [...base.bridges, ...base.bridgeRails]) {
  const line = new Polyline(Array.from(r.p)), width = ('w' in r && typeof r.w === 'number' ? r.w || 5 : 5) / 2 + 2;
  for (let s = 0; s < line.length + 6; s += 6) {
    const [x, z] = line.sample(s);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const key = cell(x, z) + i + j * 10000;
      if (!cells.has(key)) cells.set(key, new Map());
      cells.get(key)!.set(line, width);
    }
  }
}
function near(x: number, z: number) {
  for (const [line, width] of cells.get(cell(x, z)) ?? []) if (line.project(x, z).d < width) return true;
  return false;
}

const paths: WalkPath[] = [], seen = new Set<string>(), tiles = new Set<string>();
// Přístavní můstek má spojení s břehem až po sestavení dlažby nábřeží, která leží nad terénem.
// Úsek měříme na konci s načtenou dlažbou, aby se neměnil podklad ostatních měřených tras.
// 904269251 a 904269258 jsou sousední můstky: bez koruny sonda sešla do řeky a na konci na můstek vyskočila.
const QUAY_WALKS = new Set([904269251, 904269254, 904269258]);
const quayPaths: WalkPath[] = [], quayTiles = new Set<string>(), quayData: LoadedTile[] = [];
/** Skutečná pěší trasa pro lávku 485075832: horní podesta → 1390729472 → 1390729473 → 485075832 → Dětský ostrov.
 *  Režim --compare nenačítá koruny nábřeží (Embankments), proto začíná na horní podestě; plný nástup z koruny ověřuje nabreziKoruna.test.ts. */
const janackovoPedestrianPaths = <T extends { id: number; p: number[] | Float32Array }>(key: string, roads: T[]): T[] => {
  if (key !== '-2,2') return roads;
  const ox = -879.600, oz = 1236.867, ux = 0.26201, uz = 0.96507, vx = uz, vz = -ux;
  const at = (u: number, v: number): [number, number] => [ox + ux * u + vx * v, oz + uz * u + vz * v];
  const p485 = [...at(8.83, 1.25), ...at(2.00, 1.25), ...at(-0.31, 1.25), ...at(-0.31, 2.50), -872.4, 1234.9];
  return roads.map((r) => (r.id === 485075832 ? { ...r, p: p485 } : r));
};
for (const [tx, tz] of manifest.list) {
  const key = tileKey(tx, tz), tile = decodeTile(read(`world/t_${tx}_${tz}.bin`));
  const roads = janackovoPedestrianPaths(key, charlesPedestrianPaths(key, tile.roads, collision.bridges.kampaStairs));
  for (const r of palackehoPedestrianPaths(key, roads)) {
    if (way !== undefined && r.id !== way) continue;
    // V cíleném režimu lze pěšky projet i ručně zvolenou mostní vozovku.
    if (!(way === r.id && r.bridge) && !['footway', 'steps', 'cycleway', 'pedestrian', 'path'].includes(r.t)) continue;
    const identity = r.id + ':' + r.p.join(',');
    if (seen.has(identity)) continue;
    seen.add(identity);
    const line = new Polyline(Array.from(r.p));
    let start = -1, end = -1;
    const emit = () => {
      if (start < 0) return;
      const lo = Math.max(0, start - 6), hi = Math.min(line.length, end + 6);
      start = -1;
      if (hi - lo < 0.1) return;
      const needsQuay = !falls && QUAY_WALKS.has(r.id);
      (needsQuay ? quayPaths : paths).push({ id: r.id, bridge: !!r.bridge, line, lo, hi });
      for (let s = lo; s < hi + 3; s += 3) {
        const [a, b] = line.sample(Math.min(s, hi));
        for (const x of [a - 12, a + 12]) for (const z of [b - 12, b + 12]) {
          const k = tileKey(Math.floor(x / 500), Math.floor(z / 500));
          tiles.add(k);
          if (needsQuay) quayTiles.add(k);
        }
      }
    };
    for (let s = 0; s < line.length + 0.5; s += 0.5) {
      const [x, z] = line.sample(s);
      if (r.bridge || near(x, z) || collision.bridges.deckAt(x, z) != null) {
        if (start < 0) start = s;
        end = s;
      } else if (start >= 0 && s - end > 12) emit();
    }
    emit();
  }
}
const allPaths = [...paths, ...quayPaths];
if (!allPaths.length) throw Error('Žádná trasa k ověření');
console.log('Směrů', allPaths.length * 2);
const stale = way === undefined ? [...deckStartProblems(allPaths, (x, z) => collision.bridges.deckAt(x, z)),
  ...groundStartProblems(allPaths, (x, z) => terrain.heightAt(x, z))] : [];
if (stale.length) throw Error('Ověřené starty neodpovídají trasám: ' + stale.join(', '));
for (const [tx, tz] of manifest.list) {
  const key = tileKey(tx, tz);
  if (!tiles.has(key)) continue;
  const message = await new Promise<Tile>(resolve => {
    receive = resolve;
    local.onmessage({ data: { t: 'tile', tx, tz } });
  });
  world['apply'](message);
  while (world['applying'].length) world['applyStep'](world['applying'][0]);
  if (quayTiles.has(key)) quayData.push(world.tiles.get(key)!);
  if (!world.tiles.delete(key)) throw Error('Chybějí kolize dlaždice ' + key);
}

while (banks?.refresh()) { /* po načtení sousedních ulic */ }
const compare = process.argv.includes('--compare');
if (falls && compare) throw Error('Spusť --falls odděleně od --compare');
let count = 0, notFound = 0;
// vozovky a mosty, ze kterých se hledá cesta k místu pádu
const carways: ArrayLike<number>[] = falls ? [...base.bridges.map(b => b.p), ...manifest.list.filter(([tx, tz]) => tiles.has(tileKey(tx, tz)))
  .flatMap(([tx, tz]) => decodeTile(read(`world/t_${tx}_${tz}.bin`)).roads.filter(r => !['footway', 'steps', 'cycleway', 'pedestrian', 'path'].includes(r.t)).map(r => r.p))] : [];
function seedsNear(goal: { x: number; z: number; y: number }) {
  const seeds: { x: number; z: number; y: number }[] = [];
  for (const p of carways) for (let i = 2; i < p.length; i += 2) {
    const dx = p[i] - p[i - 2], dz = p[i + 1] - p[i - 1], n = Math.ceil(Math.hypot(dx, dz));
    for (let k = 0; k <= n; k++) {
      const x = p[i - 2] + dx * k / (n || 1), z = p[i - 1] + dz * k / (n || 1);
      if (Math.hypot(x - goal.x, z - goal.z) > 10) continue;
      const y = collision.groundAt(x, z, goal.y).y;
      if (Math.abs(y - goal.y) < 1.5) seeds.push({ x, z, y });
    }
  }
  return seeds;
}
const seen3 = new Map<string, boolean>();
function canReach(goal: { x: number; z: number; y: number }) {
  const key = `${goal.x.toFixed(1)},${goal.z.toFixed(1)},${goal.y.toFixed(1)}`;
  let ok = seen3.get(key);
  if (ok === undefined) {
    const seeds = seedsNear(goal);
    // bez vozovky v okolí nelze rozhodnout, pád se počítá
    seen3.set(key, ok = !seeds.length || reachable(walker(collision), goal, seeds));
  }
  return ok;
}
const known = compare ? (JSON.parse(readFileSync('tests/dev/bridge-walk-known.json', 'utf8')) as KnownWalk[])
  .filter(([id]) => way === undefined || id === way) : [];
const remaining = new Map(known.map(([id, dir, lo, hi, events]) => [[id, dir, lo, hi].join(':'), events]));
if (remaining.size !== known.length) throw Error('Duplicitní směr v seznamu známých vad');
const checked = new Set<string>();
let bad = 0, added = 0, fixed = 0, steps = 0;
let quayLoaded = false;
for (const path of allPaths) for (const dir of [1, -1]) {
  if (!falls && QUAY_WALKS.has(path.id) && !quayLoaded) {
    const quay = loadBanks();
    const loadTile = world.onTileLoaded.at(-1)!;
    for (const tile of quayData) loadTile(tile);
    while (quay.refresh()) { /* po načtení sousedních ulic */ }
    quayLoaded = true;
  }
  const key = [path.id, dir, path.lo, path.hi].join(':');
  if (checked.has(key)) throw Error('Nejednoznačný úsek ' + key);
  checked.add(key);
  if (falls) {
    // Každý směr začíná s novou postavou: stav z předchozí trasy (únava, výdrž, schod) by výsledek měnil podle pořadí.
    steps += walk(walker(collision), path, dir, (fall, walked) => {
      // pád se počítá vždy; přístup se hledá jen v okolí, proto nenalezená cesta nedosažitelnost nedokazuje
      count++;
      const found = walked > 0.5 || canReach(fall);
      if (!found) notFound++;
      console.log('PÁD', key, JSON.stringify(fall), found ? '' : 'přístup v okolí 12 m nenalezen');
    }).steps;
    continue;
  }
  const result = walk(walker(collision), path, dir);
  steps += result.steps;
  const previous = remaining.get(key) ?? [];
  remaining.delete(key);
  if (result.events.length) bad++;
  const changes = compareEvents(previous, result.events);
  if (changes.added.length) {
    added++;
    console.log('VADA', key, JSON.stringify(changes.added));
  }
  if (previous.length && !result.events.length) fixed++;
  if (changes.removed.length && !changes.added.length) console.warn('OPRAVENO', key, JSON.stringify(changes.removed));
}
for (const key of remaining.keys()) console.error('Chybí známý úsek', key);
if (falls) console.log({ directions: checked.size, steps, falls: count, notFound });
else console.log({ directions: checked.size, steps, bad, added, fixed });
if (compare && (added || remaining.size || (way === undefined && checked.size < 5906))) process.exitCode = 1;
