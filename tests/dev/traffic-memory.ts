// Paměť provozu (#1214): bez prohlížeče, stejný pevný krok a nastavení jako tests/dev/traffic-sim.ts.
// Nechá provoz běžet 60 simulovaných minut na třech hustých místech a každých 5 minut změří velikosti
// všech polí, map a zásobníků v Traffic (auta, rezervace, resPool, stepPool, indexy pruhů, křižovatky,
// přechody, deviceAlerts, statistiky nehod) a paměť haldy po globálním úklidu (GC).
// Po zahřátí 10 minut žádná kolekce ani halda nesmí trvale růst.
// Použití: npx vite-node tests/dev/traffic-memory.ts [--minutes=60] [--every=5] [--seed=7] [--spot=...]
//          [--cars=34] [--strict] [--json] [--traffic-only] [--leak-test]
import * as THREE from 'three';
import v8 from 'node:v8';
import vm from 'node:vm';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { Traffic } from '../../src/roads/Traffic';
import { toLocal } from '../../src/geo/proj';
import { Vehicle, type VehicleKind } from '../../src/vehicles/Vehicles';
import { CAR_BODIES, type CarBody } from '../../src/vehicles/carSpecs';
import { MAINTENANCE_KINDS, type MaintenanceKind } from '../../src/activities/maintenanceLogic';
import type { GameCtx } from '../../src/core/ctx';
import type { VehicleManager } from '../../src/vehicles/Vehicles';
import { evaluateMemorySpot, memoryExitCode } from './lib/trafficMemory';
import { readRoads } from '../../tools/lib/road-files.mjs';

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1] ?? d;
const MINUTES = Number(arg('minutes', '60'));
const EVERY = Number(arg('every', '5'));
const SEED = Number(arg('seed', '7'));
const CARS = Number(arg('cars', '34'));
const STRICT = process.argv.includes('--strict');
const JSON_OUT = process.argv.includes('--json');
const TRAFFIC_ONLY = process.argv.includes('--traffic-only');
/** diagnostika detektoru: řízený únik pole leakTest (mimo produkční kód i běžné měření) */
const LEAK_TEST = process.argv.includes('--leak-test');
const ONLY = arg('spot', '');
const WARMUP = 10;

const SPOTS: (readonly [string, number, number])[] = [
  ['Masarykovo nábřeží', 50.07800, 14.41380],
  ['Magistrála (Muzeum)', 50.07930, 14.43200],
  ['Karlovo nám.', 50.07550, 14.41850],
] as const;
const RUN_SPOTS = ONLY ? SPOTS.filter(([name]) => name === ONLY) : SPOTS;
if (ONLY && RUN_SPOTS.length === 0) throw new Error(`Neznámé místo: ${ONLY}`);
if (!(MINUTES > WARMUP) || !(EVERY > 0) || !Number.isInteger(EVERY * 60) || !Number.isFinite(MINUTES)) throw new Error('Neplatné --minutes/--every');

const g = new RoadGraph(readRoads());
const mulberry = (seed: number) => () => { seed |= 0; seed = seed + 0x6d2b79f5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

function setup(px: number, pz: number, seed: number) {
  // stejné nastavení jako traffic-sim, jen s dlaždicemi v okolí místa (3 × 3), aby index přechodů
  // nebyl prázdný a provoz prošel i kontrolou přechodů; chodci, MHD a skutečná kolize s hráčem nejsou
  const tx = Math.floor(px / 500), tz = Math.floor(pz / 500);
  const tiles = new Map<string, unknown>();
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) tiles.set(`${tx + dx},${tz + dz}`, {});
  const ctx = {
    scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(),
    world: { onTileLoaded: [], onTileUnloaded: [], tiles },
    time: { hour: 8, minute: 0 },
    collision: { groundAt: () => ({ y: 0 }), standAt: () => 0, streetAbove: () => 0, topAt: () => 0 },
    terrain: { isPortalCut: () => false, heightAt: () => 0 },
    player: { pos: new THREE.Vector3(px, 0, pz), mode: 'none' },
    audio: { context: null, muted: false, volumes: { effects: 1 }, siren: () => {}, stopSiren: () => {} },
    hud: { notify: () => {} },
  } as unknown as GameCtx;
  ctx.camera.position.set(px, 2, pz);
  const tr = new Traffic(ctx, { current: null, vehicles: [] } as unknown as VehicleManager, () => [], () => 'clear', () => 0, () => []);
  tr.maxCars = CARS;
  tr.emergencyAt = Infinity;
  tr.setGraph(g);
  (tr as unknown as { rnd: () => number }).rnd = mulberry(seed);
  return { tr, ctx };
}

let gcFn: (() => void) | undefined = (globalThis as unknown as { gc?: () => void }).gc;
if (!gcFn) {
  v8.setFlagsFromString('--expose_gc');
  gcFn = vm.runInNewContext('gc') as () => void;
}
function collectGarbage(): void {
  for (let i = 0; i < 3; i++) gcFn!();
}
function memoryMB(): { heap: number; rss: number; external: number } {
  collectGarbage();
  const m = process.memoryUsage();
  return { heap: +(m.heapUsed / 1048576).toFixed(2), rss: +(m.rss / 1048576).toFixed(2), external: +(m.external / 1048576).toFixed(2) };
}

const collSize = (v: unknown): number | null => Array.isArray(v) || ArrayBuffer.isView(v)
  ? (v as { length: number }).length : v instanceof Map || v instanceof Set ? v.size : null;
function mapArrayItems(m: unknown): number {
  if (!m || typeof (m as { values?: unknown }).values !== 'function') return 0;
  let n = 0;
  for (const v of (m as { values(): Iterable<unknown> }).values()) if (Array.isArray(v)) n += v.length;
  return n;
}
function collectionsOf(obj: object, prefix: string, out: Record<string, number>): void {
  for (const [k, v] of Object.entries(obj)) {
    const n = collSize(v);
    if (n !== null) out[prefix + k] = n;
    if (v instanceof Map) {
      const items = mapArrayItems(v);
      if (items) out[`${prefix}${k}.items`] = items;
    }
  }
}

/** velikosti všech kolekcí v Traffic, jeho stavu křižovatek a vykreslení + halda po GC */
function snapshot(tr: Traffic, minute: number) {
  const T = tr as unknown as Record<string, any>;
  const collections: Record<string, number> = {};
  collectionsOf(T, '', collections);
  if (T.crossings) collectionsOf(T.crossings, 'crossings.', collections);
  if (T.view) {
    collectionsOf(T.view, 'view.', collections);
    if (T.view.cars) collectionsOf(T.view.cars, 'view.cars.', collections);
  }
  if (T.store) collectionsOf(T.store, 'store.', collections);
  // součty prvků v mapách polí (pruhy, křižovatky, přechody)
  const byLaneItems = mapArrayItems(T.byLane);
  const inJunctionItems = mapArrayItems(T.inJunction);
  const boxesItems = mapArrayItems(T.boxes);
  const boxNearItems = mapArrayItems(T.boxNear);
  const crossByEdgeItems = mapArrayItems(T.crossings?.byEdge);
  const crossGridItems = mapArrayItems(T.crossings?.grid);
  const crossStopGridItems = mapArrayItems(T.crossings?.stopGrid);
  const crossStopsByNodeItems = mapArrayItems(T.crossings?.stopsByNode);
  const crossPeds = (() => {
    let n = 0;
    const seen = new Set<unknown>();
    const add = (list: any[] | undefined) => { for (const c of list ?? []) if (!seen.has(c)) { seen.add(c); n += c.peds?.length ?? 0; } };
    if (T.crossings?.cache instanceof Map) for (const c of T.crossings.cache.values()) if (c) add([c]);
    if (T.crossings?.active instanceof Map) for (const list of T.crossings.active.values()) add(list);
    return n;
  })();
  const reservations = (T.cars as any[]).reduce((n, c) => n + c.res.length, 0);
  const routeSteps = (T.cars as any[]).reduce((n, c) => n + c.route.length, 0);
  const mem = memoryMB();
  return {
    minute,
    t: +tr.t.toFixed(1),
    cars: T.cars.length,
    reservations,
    routeSteps,
    resPool: T.resPool.length,
    stepPool: T.stepPool.length,
    byLaneItems,
    inJunctionItems,
    boxesItems,
    boxNearItems,
    crossByEdgeItems,
    crossGridItems,
    crossStopGridItems,
    crossStopsByNodeItems,
    crossPeds,
    deviceAlerts: T.deviceAlerts.length,
    crashes: T.stats.crashes,
    spawned: T.stats.spawned,
    despawned: T.stats.despawned,
    heap: mem.heap,
    rss: mem.rss,
    external: mem.external,
    collections,
  };
}

type Snap = ReturnType<typeof snapshot>;
const all: { spot: string; snaps: Snap[] }[] = [];
const started = Date.now();

for (const [name, lat, lon] of RUN_SPOTS) {
  const [x0, z0] = toLocal(lat, lon);
  let px = x0, pz = z0;
  outer: for (let rr = 0; rr <= 60; rr += 4) for (let a = 0; a < 16; a++) {
    const x = x0 + Math.cos(a / 16 * Math.PI * 2) * rr, z = z0 + Math.sin(a / 16 * Math.PI * 2) * rr;
    const n = g.nearest(x, z, 'car', 40);
    if (!n || n.dist > 12) { px = x; pz = z; break outer; }
  }
  const { tr } = setup(px, pz, SEED);
  const leak: unknown[] | null = LEAK_TEST ? ((tr as unknown as { leakTest: unknown[] }).leakTest = []) : null;
  const snaps: Snap[] = [];
  const steps = MINUTES * 60 * 60;
  const everySteps = EVERY * 60 * 60;
  console.log(`=== ${name} (semínko ${SEED}, max ${CARS} aut, ${MINUTES} min) ===`);
  for (let i = 1; i <= steps; i++) {
    if (i % 1800 === 0) tr.alertAt(px, pz, 8); // zařízení hráče občas vydá poplach; pole deviceAlerts je omezené
    if (leak && i % 60 === 0) leak.push({ minute: i / 3600, payload: new Array(64).fill(i) });
    tr.update(1 / 60);
    if (i % everySteps === 0) {
      const s = snapshot(tr, i / 3600);
      snaps.push(s);
      if (JSON_OUT) console.log('SNAP ' + JSON.stringify(s));
      else {
        console.log(`t=${String(s.minute).padStart(2)} min  cars=${s.cars}  res=${s.reservations}  resPool=${s.resPool}  stepPool=${s.stepPool}  boxes=${s.boxesItems}  byLane=${s.byLaneItems}  inJunction=${s.inJunctionItems}  crossings=${s.crossGridItems}  alerts=${s.deviceAlerts}  crashes=${s.crashes}  heap=${s.heap} MB  rss=${s.rss} MB`);
        console.log('  sbirky ' + JSON.stringify(s.collections));
      }
    }
  }
  all.push({ spot: name, snaps });
}

// kontrola: po zahřátí (WARMUP min) musí být aspoň tři vzorky, aby bylo možné trvalý růst posoudit;
// méně než tři vzorky po zahřátí je neúplné měření s kódem 1. Kolekce ani halda nesmí trvale růst.
// Za trvalý růst se považuje růst, který pokračuje v celém posledním okně (aspoň tři vzorky, všechny přírůstky kladné)
// a výsledkem je aspoň o 2 položky / 10 % víc než po zahřátí; jednorázové naplnění zásobníku či mezipaměti
// (např. near jako high-water pole nebo boxNear pro další navštívený uzel) se vypíše, ale není trvalý růst.
let failed = 0, invalid = 0;
for (const { spot, snaps } of all) {
  // Základní vzorek je první vzorek v minutě >= WARMUP (např. --every=3 má 9 a 12, bere se 12).
  const verdict = evaluateMemorySpot(spot, snaps, WARMUP);
  if (verdict.error) {
    console.error(verdict.error);
    invalid += verdict.invalid;
    continue;
  }
  const base = verdict.base!, last = verdict.last!;
  console.log(`--- ${spot}: růst ${base.minute}→${last.minute} min (halda ${base.heap} → ${last.heap} MB, ${((verdict.heapRatio! - 1) * 100).toFixed(1)} %) ---`);
  for (const ch of verdict.changes) console.log(`  ${ch.sustained ? 'ROST' : 'změna'} ${ch.key}: ${ch.from} -> ${ch.to} (${ch.values.join(',')})`);
  if (verdict.heapGrowth) console.log(`ROST halda: ${base.heap} -> ${last.heap} MB (${((verdict.heapRatio! - 1) * 100).toFixed(1)} %)`);
  failed += verdict.failed;
  for (const k of ['cars', 'reservations', 'routeSteps', 'resPool', 'stepPool', 'byLaneItems', 'inJunctionItems', 'boxesItems', 'crossByEdgeItems', 'crossGridItems', 'crossPeds', 'deviceAlerts', 'crashes'] as const) {
    console.log(`  ${k}: ${base[k]} -> ${last[k]}`);
  }
}
console.log(`HOTOVO za ${((Date.now() - started) / 1000).toFixed(1)} s, růst po zahřátí: ${failed}${failed && STRICT ? ' (CHYBA)' : ''}${invalid ? `, neúplné měření: ${invalid}` : ''}`);
process.exitCode = memoryExitCode({ failed, invalid }, STRICT);

/** Uvolnění vlastních prostředků vozidla: geometrie, světlomety a sdílené cache (kola, cockpit, zástupce). */
function auditVehicles(): number {
  const vehicles: Vehicle[] = [];
  const add = (kind: VehicleKind, body?: CarBody, maintenance?: MaintenanceKind) => vehicles.push(new Vehicle(kind, 0, 0, 0, '#ffffff', false, body, maintenance));
  for (const body of CAR_BODIES) add('car', body);
  for (const kind of ['ambulance', 'fire', 'police', 'responseVan'] as const) add(kind);
  for (const kind of ['taxi', 'ebike', 'cargoBike', 'escooter', 'boat', 'paddle', 'kayak', 'paddleboard', 'rowboat', 'plane'] as const) add(kind);
  vehicles.push(new Vehicle('kayak', 0, 0, 0, '#e3b63e', false, undefined, undefined, true));
  for (const m of MAINTENANCE_KINDS) add('van', undefined, m);
  const geoOwners = new Map<THREE.BufferGeometry, Set<Vehicle>>(), matOwners = new Map<THREE.Material, Set<Vehicle>>();
  const owned = new Map<Vehicle, THREE.BufferGeometry[]>(), lights = new Map<Vehicle, THREE.Material[]>();
  for (const v of vehicles) {
    const gs = new Set<THREE.BufferGeometry>(), ms = new Set<THREE.Material>();
    const proxyGeo = (v as unknown as { proxy?: THREE.Mesh | null }).proxy?.geometry;
    v.model.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      if (m.geometry !== proxyGeo) gs.add(m.geometry);
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) ms.add(mat);
    });
    const lightMats = (v.model.lights ?? []).flatMap((l) => Array.isArray(l.material) ? l.material : [l.material]);
    for (const g of gs) { if (!geoOwners.has(g)) geoOwners.set(g, new Set()); geoOwners.get(g)!.add(v); }
    for (const m of ms) { if (!matOwners.has(m)) matOwners.set(m, new Set()); matOwners.get(m)!.add(v); }
    owned.set(v, [...gs].filter((g) => !g.userData.shared && g !== proxyGeo && g !== v.cockpit?.geometry && !(v.carSpec && v.model.wheels.some((w) => (w as THREE.Mesh).geometry === g))));
    lights.set(v, lightMats);
  }
  const gDisposed = new Map<THREE.BufferGeometry, number>(), mDisposed = new Map<THREE.Material, number>();
  for (const g of geoOwners.keys()) { const orig = g.dispose.bind(g); g.dispose = () => { gDisposed.set(g, (gDisposed.get(g) ?? 0) + 1); orig(); }; }
  for (const m of matOwners.keys()) { const orig = m.dispose.bind(m); m.dispose = () => { mDisposed.set(m, (mDisposed.get(m) ?? 0) + 1); orig(); }; }
  let violations = 0, ownedGeos = 0, lightMats = 0, sharedKept = 0;
  for (const v of vehicles) {
    v.dispose();
    for (const g of owned.get(v) ?? []) { ownedGeos++; if (gDisposed.get(g) !== 1) violations++; }
    for (const m of lights.get(v) ?? []) { lightMats++; if (mDisposed.get(m) !== 1) violations++; }
  }
  for (const [g, owners] of geoOwners) if (owners.size > 1 && gDisposed.has(g)) violations++;
  for (const [m, owners] of matOwners) if (owners.size > 1 && mDisposed.has(m)) violations++;
  for (const [g, owners] of geoOwners) if (owners.size > 1 && !gDisposed.has(g)) sharedKept++;
  console.log(`Vozidla: ${vehicles.length} druhů/karoserií, zkontrolováno ${ownedGeos} vlastních geometrií a ${lightMats} materiálů světlometů, sdílených geometrií ponecháno ${sharedKept}, porušení ${violations}`);
  return violations;
}
if (!TRAFFIC_ONLY) {
  const vehicleProblems = auditVehicles();
  if (STRICT && vehicleProblems) process.exitCode = 1;
}
