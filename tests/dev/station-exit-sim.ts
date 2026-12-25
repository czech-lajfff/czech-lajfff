// Výjezd hasičů ze stanice do provozu bez prohlížeče: skutečný silniční graf i dopravní AI (src/roads/Traffic.ts), pevný krok 1/60 s.
// Cisterna 2 s po zapnutí majáků a sirény vyjede před vraty stanic 2 a 4 a v ulici zastaví. Řidič zastaví jen před stojícím autem
// a počká, až mu uvolní cestu. Jedoucí auta mu mají dát přednost samy: chyba je každý dotyk a výjezd, který do `limit` sekund neskončí.
// Použití: npx vite-node tests/dev/station-exit-sim.ts [--lights=siren|beacons|off] [--exits=10] [--station=2|4] [--limit=100] [--debug]; s majáky skončí při dotyku, nedokončeném výjezdu nebo stojícím autu po odjezdu vozu kódem 1.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import type { GameCtx } from '../../src/core/ctx';
import { mulberry32 } from '../../src/core/util';
import { decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { Traffic } from '../../src/roads/Traffic';
import { HOLD } from '../../src/roads/trafficLogic';
import { BODY_SPECS } from '../../src/vehicles/carSpecs';
import { withoutStationGates } from '../../src/vehicles/stationGates';
import type { VehicleManager } from '../../src/vehicles/Vehicles';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { exitPath, gap, turnRadius } from './lib/station-path.mjs';

const arg = (name: string, value: string) => process.argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1] ?? value;
const lights = arg('lights', 'siren'), exits = Number(arg('exits', '10')), only = arg('station', ''), limit = Number(arg('limit', '100')), debug = process.argv.includes('--debug');
assert(['siren', 'beacons', 'off'].includes(lights) && exits > 0);
const DT = 1 / 60, SPEED = 2.2, spec = BODY_SPECS.fire, g = new RoadGraph(readRoads('public/data/roads.bin'));
/** kde vůz po nástupu stojí, jak ho postaví stationSpot (naměřeno skriptem station-exit.mjs) */
const STATIONS = [['stanice 2', 1972.114, 5135.319, -2.8524], ['stanice 4', -3456.537, 3159.723, 0.2108]] as const;

function surroundings(x: number, z: number) {
  const cars: { x: number; z: number; h: number; length: number; width: number }[] = [], walls: number[][] = [], roads: number[][] = [];
  const near = (a: number, b: number, r: number) => Math.hypot(a - x, b - z) < r;
  for (const i of [-1, 0, 1]) for (const k of [-1, 0, 1]) {
    const tile = decodeTile(readFileSync(`public/data/world/${tileFile(Math.floor(x / 500) + i, Math.floor(z / 500) + k)}`));
    const c = withoutStationGates(tile.cars ?? new Float32Array());
    for (let n = 0; n < c.length; n += 3) if (near(c[n], c[n + 1], 60)) cars.push({ x: c[n], z: c[n + 1], h: c[n + 2], length: 5, width: 1.92 });
    for (const { p } of tile.buildings) for (let n = 0; n < p.length; n += 2) { const m = (n + 2) % p.length; if (near(p[n], p[n + 1], 90)) walls.push([p[n], p[n + 1], p[m], p[m + 1]]); }
    for (const { t, p, w } of tile.roads) if (/^(residential|living_street|unclassified|tertiary|secondary|primary)$/.test(t))
      for (let n = 2; n < p.length; n += 2) if (near(p[n], p[n + 1], 200)) roads.push([p[n - 2], p[n - 1], p[n], p[n + 1], w]);
  }
  return { cars, walls, roads };
}

function run(path: { x: number; z: number; h: number }[], seed: number) {
  const start = path[0], end = path[path.length - 1], pos = new THREE.Vector3(start.x, 0, start.z);
  const tiles = { has: () => true, keys: () => [][Symbol.iterator](), get: () => ({}) };
  const ctx = {
    scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(),
    world: { onTileLoaded: [], onTileUnloaded: [], tiles },
    terrain: { isPortalCut: () => false }, time: { hour: 8, minute: 0 }, collision: { groundAt: () => ({ y: 0 }), standAt: () => 0, streetAbove: () => 0, topAt: () => 0 },
    player: { pos: pos.clone(), mode: 'vehicle' },
    audio: { context: null, muted: false, volumes: { effects: 1 }, siren: () => {}, stopSiren: () => {}, crash: () => {} },
    hud: { notify: () => {} },
  } as unknown as GameCtx;
  ctx.camera.position.set(start.x, 2, start.z);
  const truck = { kind: 'fire', carSpec: spec, spec: { wheelbase: spec.wheelbase, radius: spec.radius }, pos, heading: start.h, speed: 0, siren: false, beacons: false, occupied: true, wasDriven: true };
  const vehicles = { current: truck, vehicles: [truck], physicalCar: null, impact: () => {}, damageTrafficCar: () => {} } as unknown as VehicleManager;
  const tr = new Traffic(ctx, vehicles, () => [], () => 'clear', () => 0, () => []), rnd = mulberry32(seed);
  tr.maxCars = 34; tr.emergencyAt = Infinity; tr.setGraph(g);
  (tr as unknown as { rnd: () => number }).rnd = rnd;
  for (let i = 0; i < 15 / DT; i++) tr.update(DT);
  // k tomu auto z každé strany, které by k vratům dojelo právě při výjezdu
  const at = g.nearest(end.x, end.z, 'car', 12)!, len = g.d.edges.len[at.edge], sent: number[] = [];
  for (const forward of [true, false]) {
    const s = (forward ? at.s : len - at.s) - 25 - rnd() * 35;
    if (!g.allowed(at.edge, forward, 'car')) continue;
    const c = tr.spawnAt(at.edge, forward, Math.max(3, s), 11);
    if (c) sent.push(c.id);
  }
  truck.beacons = lights !== 'off'; truck.siren = lights === 'siren';
  const pose = (at: number) => {
    const n = Math.min(path.length - 2, Math.floor(at * 2)), f = at * 2 - n, a = path[n], b = path[n + 1];
    return { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, h: a.h + (b.h - a.h) * f, length: spec.length, width: spec.width };
  };
  const total = (path.length - 1) / 2, box = (c: Traffic['cars'][number]) => ({ x: c.x, z: c.z, h: c.h, length: c.spec.length, width: c.spec.width });
  /** auta, kvůli kterým řidič zastavil; čeká na ně, i když se pomalu rozjedou, dokud cestu neuvolní */
  const awaited = new Set<number>();
  /** auto v cestě do 2,5 m, které stojí nebo na něj řidič už čeká */
  const inWay = (at: number) => tr.cars.filter(c => (c.v < 0.5 || awaited.has(c.id)) && Math.hypot(c.x - pos.x, c.z - pos.z) < 15 && [0.5, 1, 1.5, 2, 2.5].some(k => gap(pose(Math.min(total, at + k)), box(c)) < 0.4));
  const blocked = (at: number) => { const now = inWay(at).map(c => c.id); awaited.clear(); now.forEach(id => awaited.add(id)); return now.length > 0; };
  let done = -1, along = 0, least = Infinity, hit = '', passed = 0, halt = 0;
  const touching = new Set<number>(), side = new Map<number, number>();
  for (let i = 0; i < (limit + 2) / DT && !(done >= 0 && i * DT > done + 5); i++) {
    const t = i * DT;
    if (t > 2) {
      truck.speed = along >= total ? 0 : blocked(along) ? Math.max(0, truck.speed - 3 * DT) : Math.min(SPEED, truck.speed + DT);
      along = Math.min(total, along + truck.speed * DT);
      if (along >= total && done < 0) done = t;
      const p = pose(along);
      pos.set(p.x, 0, p.z); truck.heading = p.h;
    }
    ctx.player.pos.copy(pos);
    const x = pos.x, z = pos.z;
    tr.update(DT);
    pos.set(x, 0, z); // Traffic by vůz při dotyku odstrčil
    for (const c of tr.cars) {
      if (Math.hypot(c.x - x, c.z - z) > 15) continue;
      const d = gap({ x, z, h: truck.heading, length: spec.length, width: spec.width }, box(c));
      least = Math.min(least, d);
      if (d === 0 && !touching.has(c.id)) { touching.add(c.id); hit += ` ${t.toFixed(1)} s: auto ${c.id} ${(c.v * 3.6).toFixed(0)} km/h, vůz ujel ${along.toFixed(1)} m;`; }
      const p = (c.x - end.x) * Math.sin(c.h) + (c.z - end.z) * Math.cos(c.h);
      if (t > 2 && (side.get(c.id) ?? p) < 0 && p >= 0) passed++;
      side.set(c.id, p);
      if (c.v < 0.3) halt = Math.max(halt, c.wait);
    }
  }
  if (debug && done < 0) for (const c of inWay(along)) {
    // na co auto v cestě čeká
    const chain: string[] = [];
    for (let o: typeof c | undefined = c; o && chain.length < 6; o = o.boxBy ? tr.cars.find(q => q.id === o!.boxBy) : undefined) chain.push(`${o.id} hold ${o.hold} stojí ${o.wait.toFixed(0)} s hrana ${o.edge}`);
    console.log(`    v cestě: ${chain.join(' ← ')}`);
  }
  // vůz odjel: auta, která kvůli němu stála do 40 m od vrat, se mají do 20 s rozjet (červená a stání u okraje se nepočítají)
  const stood = tr.cars.filter(c => c.v < 0.3 && ![HOLD.crossing, HOLD.red, HOLD.parked].includes(c.hold as 1) && Math.hypot(c.x - end.x, c.z - end.z) < 40).map(c => ({ c, x: c.x, z: c.z }));
  vehicles.current = null; vehicles.vehicles.length = 0; ctx.player.mode = 'none' as GameCtx['player']['mode'];
  const moved = new Set<number>();
  for (let i = 0; i < 20 / DT; i++) { tr.update(DT); for (const q of stood) if (Math.hypot(q.c.x - q.x, q.c.z - q.z) > 3) moved.add(q.c.id); }
  const left = stood.filter(q => q.c.v < 0.3 && !moved.has(q.c.id) && tr.cars.includes(q.c));
  // fronta do křižovatky, kterou měří traffic-sim.ts: první auto řady jede, nebo v křižovatce čeká či dává přednost
  const waiting = left.filter(q => {
    let head = q.c;
    for (let k = 0; k < 10 && head.v < 0.3 && head.hold === HOLD.none; k++) { const next = tr.cars.find(c => c.id === head.boxBy); if (!next) break; head = next; }
    return head.v >= 0.3 || [HOLD.box, HOLD.yield, HOLD.red, HOLD.crossing].includes(head.hold as 9);
  }).length;
  return { done, stood: stood.length, stuck: left.length - waiting, box: waiting, contacts: touching.size, least, hit, passed, halt, sent: sent.length };
}

let contacts = 0, total = 0, stuck = 0, unfinished = 0;
for (const [name, x, z, h] of STATIONS) {
  if (only && !name.endsWith(only)) continue;
  const { cars, walls, roads } = surroundings(x, z), body = { x, z, h, length: spec.length, width: spec.width };
  const path = exitPath(body, cars, walls, roads, { radius: turnRadius(spec) * 1.04 });
  assert(path, `${name}: vůz jen dopředu na ulici nevyjede`);
  let bad = 0, least = Infinity, sent = 0, stood = 0, left = 0, box = 0, slowest = 0, stayed = 0;
  for (let seed = 1; seed <= exits; seed++) {
    const r = run(path, seed);
    total++; sent += r.sent; stood += r.stood; left += r.stuck; box += r.box; if (r.done < 0) stayed++; else slowest = Math.max(slowest, r.done - 2); if (r.contacts) { contacts++; bad++; } least = Math.min(least, r.least);
    if (debug) console.log(`  ${name} ${seed}: ${r.done < 0 ? 'nevyjela' : `vyjela za ${(r.done - 2).toFixed(1)} s`}, nejmenší mezera ${r.least.toFixed(2)} m, před vraty projelo ${r.passed}, stálo nejdéle ${r.halt.toFixed(1)} s${r.hit && `, dotyk${r.hit}`}`);
  }
  console.log(`${name}: ${bad} z ${exits} výjezdů s dotykem, nevyjela ${stayed}×, nejdéle ${slowest.toFixed(1)} s, nejmenší mezera ${least.toFixed(2)} m, poslaných aut ${sent}; po odjezdu vozu se z ${stood} stojících aut nerozjelo ${left}, na křižovatku čeká ${box}`);
  stuck += left; unfinished += stayed;
}
assert(total, 'Neznámá stanice');
console.log(`CELKEM (${lights}): ${contacts} z ${total} výjezdů s dotykem, nedokončeno ${unfinished}, nerozjelo se ${stuck} aut`);
if (lights !== 'off' && (contacts || stuck || unfinished)) process.exitCode = 1;
