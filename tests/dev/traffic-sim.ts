// Provoz bez prohlížeče na skutečném silničním grafu (public/data/roads.bin): dopravní AI (src/roads/Traffic.ts) kolem
// míst z traffic-lanes.mjs a dalších křižovatek v centru, pevný krok 1/60 s, náhodnost ze semínka. Měří překrytí aut
// (kapsle, stejná detekce jako traffic-lanes.mjs, jedna událost na dvojici za 3 s, po 10 s náběhu), auta s čekáním
// přes 20 s mimo přechod, červenou a stání u okraje (důvod = HOLD, kterým vůz skutečně strávil přes 20 s stání;
// krátká změna při rozjezdu dlouhé čekání nepřepíše; --hold-now = aktuální HOLD každý krok; „čisté stání“ = součet doby stání z jiných důvodů přes 20 s), rychlost a dobu
// Traffic.update a hustotu u hráče (auta do 150 m, podíl na hlavních třídách). U čekajících cyklů (inWaitCycle) navíc
// eviduje dobu blokace, řidiče uvolněného z cyklu (kdy, id, hrana, čekání) a překrytí během blokace i 5 s po uvolnění.
// Bez chodců, MHD a přechodů; výsledek nezávisí na GPU ani FPS, proto se hodí pro A/B proti main
// na sdíleném stroji (soubor zkopírovat do checkoutu main). Na 7 místech × 120 s × 3 semínka běží ~2 min.
// Použití: npx vite-node tests/dev/traffic-sim.ts [--seconds=120] [--seeds=7,11,23] [--cars=34] [--max-wait=S] [--debug] [--waits] [--hold-now] [--spot=...] [--only-regressions|--density-only]
// Pro náhled: --graph=cesta.bin --portals (přidá Malovanku, Troju, Smíchov a Radlickou, výšky povrchu bere z DMR a střechy tubusu jako Collision.groundAt).
// --dmr-only zopakuje původní diagnostiku z revize bez střech, tedy i zdánlivé kolize přes strop.
// --expect-blanka ověří limity revize na kandidátu s Blankou (výchozí délka, semínka a hustota).
// --spot=Masarykovo nábřeží zúží hustý běh na jedno místo.
// Paměť po úklidu a otisk průběhu jízdy: node --expose-gc node_modules/vite-node/vite-node.mjs tests/dev/traffic-sim.ts --memory --density-only --seeds=13
import { createHash } from 'node:crypto';
import * as THREE from 'three';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeTerrain } from '../../src/data/worldCodec.mjs';
import { sampleHeight } from '../../src/world/heightfield';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { Bore, portalRoofAt } from '../../src/roads/tunnels';
import { Traffic } from '../../src/roads/Traffic';
import { inWaitCycle, waitReasonStep, newWaitReasonTime, type WaitReasonTime } from '../../src/roads/trafficWait';
import { toLocal } from '../../src/geo/proj';
import { waitSnapshot } from './lib/trafficWaitSnapshot';
import { routeAfterStreaming } from './lib/trafficRig';
import type { GameCtx } from '../../src/core/ctx';
import type { VehicleManager } from '../../src/vehicles/Vehicles';
import { denseCycle, emptyRoute, lateCycle, movingExit, sharedExit } from './lib/trafficCycleRig';
import { readRoads } from '../../tools/lib/road-files.mjs';

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1] ?? d;
const SECONDS = Number(arg('seconds', '120'));
const maxWaitArg = process.argv.find(a => a.startsWith('--max-wait='));
const MAX_WAIT = maxWaitArg === undefined ? undefined : Number(maxWaitArg.slice('--max-wait='.length));
if (MAX_WAIT !== undefined) assert(maxWaitArg !== '--max-wait=' && Number.isFinite(MAX_WAIT) && MAX_WAIT >= 0, '--max-wait musí být nezáporný konečný počet sekund');
const SEEDS = arg('seeds', '7,11,23').split(',').map(Number);
/** Strop aut (pro kvalitu high spustit s --cars=44). */
const CARS = Number(arg('cars', '34'));
const DEBUG = process.argv.includes('--debug');
const WAITS = process.argv.includes('--waits');
const ONLY_SPOT = arg('spot', '');
/** důvod čekání jako traffic-lanes.mjs: HOLD v okamžiku překročení 20 s (bez paměti posledního důvodu) */
const HOLD_NOW = process.argv.includes('--hold-now');

const PORTALS = process.argv.includes('--portals');
const DMR_ONLY = process.argv.includes('--dmr-only');
const EXPECT_BLANKA = process.argv.includes('--expect-blanka');
if (EXPECT_BLANKA) assert(PORTALS && !DMR_ONLY && SECONDS === 120 && CARS === 34 && SEEDS.join() === '7,11,23',
  '--expect-blanka vyžaduje --portals a výchozí parametry');
const terrain = PORTALS ? decodeTerrain(readFileSync('public/data/terrain.bin')) : null;
const measure = process.argv.includes('--memory');
function memory(stage: string) {
  if (!measure) return;
  assert(global.gc, 'Pro --memory spusť Node s --expose-gc');
  global.gc(); global.gc();
  const { heapUsed, arrayBuffers } = process.memoryUsage();
  console.log('paměť B', stage, { heapUsed, arrayBuffers, total: heapUsed + arrayBuffers });
}
const data = readRoads(arg('graph', 'public/data/roads.bin'));
memory('data');
const g = new RoadGraph(data);
memory('graf');
if (EXPECT_BLANKA) assert([...g.d.tunnels?.values() ?? []].some(p => p.tube === 179857263), 'Chybí graf s Blankou');
const roofAt = PORTALS && !DMR_ONLY
  ? portalRoofAt([...new Set([...g.d.tunnels?.values() ?? []].map(p => p.tube))].map(id => new Bore(id, g)))
  : () => undefined;
const SPOTS: (readonly [string, number, number])[] = [
  ['Magistrála (Hlavní nádraží)', 50.08300, 14.43420], ['Magistrála (Muzeum)', 50.07930, 14.43200], ['Masarykovo nábřeží', 50.07800, 14.41380],
  ['Rašínovo nábřeží', 50.07150, 14.41420], ['Národní třída', 50.08155, 14.41850], ['Staroměstské nám.', 50.0875, 14.4213], ['Karlovo nám.', 50.0755, 14.4185],
] as const;
if (PORTALS) SPOTS.push(['Malovanka', 50.08884, 14.38204], ['Troja', 50.11387, 14.43562]);
if (PORTALS && !EXPECT_BLANKA) SPOTS.push(['Smíchov', 50.07200, 14.39820], ['Radlická', 50.06180, 14.40605]);
// mosty s posunutými pruhy (src/roads/roadwayShifts.json), jen s --bridges
if (process.argv.includes('--bridges')) SPOTS.splice(0, SPOTS.length, ['Čechův most', 50.09300, 14.41705], ['Jiráskův most', 50.07560, 14.41170], ['Palackého most', 50.07250, 14.41220], ['most 121243376', 50.08707, 14.43778]);
const RUN_SPOTS = ONLY_SPOT ? SPOTS.filter(([name]) => name === ONLY_SPOT) : SPOTS;
if (ONLY_SPOT) assert(RUN_SPOTS.length === 1, `Neznámé místo: ${ONLY_SPOT}`);

type Car = Traffic['cars'][number];
const MAIN = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary']);
const mulberry = (seed: number) => () => { seed |= 0; seed = seed + 0x6d2b79f5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const caps = (c: Car, k: number) => [c.x + Math.sin(c.h) * k * c.spec.capsuleHalf, c.z + Math.cos(c.h) * k * c.spec.capsuleHalf];

function setup(px: number, pz: number, seed: number) {
  // všechny dlaždice „načtené“, bez přechodů (index přechodů se plní z načtených dlaždic)
  const tiles = { has: () => true, keys: () => [][Symbol.iterator](), get: () => ({}) };
  const topAt = (x: number, z: number) => terrain ? Math.max(sampleHeight(terrain, x, z), roofAt(x, z) ?? -Infinity) : 0;
  const ctx = {
    scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(),
    world: { onTileLoaded: [], onTileUnloaded: [], tiles },
    terrain: { isPortalCut: () => false }, time: { hour: 8, minute: 0 }, collision: { groundAt: (x: number, z: number) => ({ y: topAt(x, z) }), standAt: topAt, streetAbove: () => 0, topAt, streetAt: (x: number, z: number) => ({ y: topAt(x, z) }), bridges: { roadDeckAt: () => null, deckAt: () => null } },
    player: { pos: new THREE.Vector3(px, 0, pz), mode: 'none' },
    audio: { context: null, muted: false, volumes: { effects: 1 }, siren: () => {}, stopSiren: () => {} },
    hud: { notify: () => {} },
  } as unknown as GameCtx;
  ctx.camera.position.set(px, 2, pz);
  const vehicles = { current: null, vehicles: [] } as unknown as VehicleManager;
  const tr = new Traffic(ctx, vehicles, () => [], () => 'clear', () => 0, () => []);
  tr.maxCars = CARS;
  tr.emergencyAt = Infinity;
  tr.setGraph(g);
  (tr as unknown as { rnd: () => number }).rnd = mulberry(seed);
  return { ctx, tr, vehicles };
}

/** jedno místo: hráč mimo vozovku (nejbližší bod ≥ 12 m od silnice pro auta), 8:00, jasno, nejvýš CARS aut */
function runSpot(lat: number, lon: number, seed: number) {
  const [x0, z0] = toLocal(lat, lon);
  let px = x0, pz = z0;
  outer: for (let rr = 0; rr <= 60; rr += 4) for (let a = 0; a < 16; a++) {
    const x = x0 + Math.cos(a / 16 * Math.PI * 2) * rr, z = z0 + Math.sin(a / 16 * Math.PI * 2) * rr;
    const n = g.nearest(x, z, 'car', 40);
    if (!n || n.dist > 12) { px = x; pz = z; break outer; }
  }
  const { tr } = setup(px, pz, seed);
  memory('provoz');
  const digest = measure ? createHash('sha256') : null;
  const state = new Float64Array(10);
  const bytes = new Uint8Array(state.buffer);
  const pairCd = new Map<string, number>(), waited = new Set<number>(), waited60 = new Set<number>(), why: Record<number, number> = {}, waitReasons = new Map<number, WaitReasonTime>();
  // čistá doba stání mimo přechod, červenou a stání u okraje (bez ohledu na pořadí důvodů)
  const free = new Map<number, number>(), freeWaited = new Set<number>();
  const info: string[] = [], cycleEvents: { t: number; id: number; edge: number; wait: number; block: number; overlaps: number; members: number[] }[] = [];
  const pairEdges: Record<number, number> = {};
  let tunnelPairs = 0, overlaps = 0, vS = 0, vN = 0, ms = 0, near = 0, nearMain = 0, samples = 0, maxWait = 0;
  let waitChain: number[][] = [];
  let maxWaitLocation: { id: number; edge: number; hold: number; boxBy: number } | null = null;
  // Každý cyklus je evidovaný podle množiny svých členů; uvolnění jednoho nesmí zastavit časování jiného.
  const activeCycles = new Map<string, { members: number[]; since: number }>();
  const releasedCycles = new Set<string>();
  let prevCycles = new Map<string, number[]>(), prevCycleOfCar = new Map<number, string>();
  let lastReleaseAt = -Infinity;
  let cycleBlocked = 0, cycleMax = 0, cycleUnreleased = 0, cycleOverlaps = 0;
  const desc = (c: Car) => [c.id, c.edge, c.forward, +c.s.toFixed(1), +c.v.toFixed(1), c.hold, c.lane, +g.d.edges.len[c.edge].toFixed(1), c.route[0]?.edge, ...((c as any).res ?? []).map((r: any) => (r.on ? 'on' : '-') + r.node + ':' + ((c as any).odo - r.nodeOdo).toFixed(1) + '/' + r.half)];
  for (let i = 0; i < SECONDS * 60; i++) {
    const now = i / 60;
    const cyclesBefore = tr.stats.boxCycles;
    const t0 = performance.now();
    tr.update(1 / 60);
    ms += performance.now() - t0;
    const cars = tr.cars;
    if (digest) for (const c of cars) {
      state[0] = i; state[1] = c.id; state[2] = c.edge; state[3] = +c.forward;
      state[4] = c.x; state[5] = c.z; state[6] = c.h; state[7] = c.v; state[8] = c.wait; state[9] = c.hold;
      digest.update(bytes);
    }
    const byId = (tr as unknown as { byId: Map<number, Car> }).byId;
    const current = new Map<string, number[]>(), cycleOfCar = new Map<number, string>();
    for (const c of cars) {
      if (!inWaitCycle(c, byId, 3)) continue;
      const ids: number[] = [];
      let x: Car | undefined = c;
      for (let k = 0; k <= cars.length && x; k++) {
        ids.push(x.id);
        const next = byId.get(x.boxBy);
        if (!next || next === c) break;
        x = next;
      }
      const members = [...new Set(ids)].sort((a, b) => a - b);
      const key = members.join(',');
      current.set(key, members);
      for (const id of members) cycleOfCar.set(id, key);
    }
    if (tr.stats.boxCycles > cyclesBefore) {
      const rel = tr.stats.boxCycleRelease ?? { id: 0, edge: 0, wait: 0 };
      const key = prevCycleOfCar.get(rel.id) ?? cycleOfCar.get(rel.id);
      const ep = key ? activeCycles.get(key) : undefined;
      const block = ep ? now - ep.since : 0;
      const members = (key ? prevCycles.get(key) : undefined) ?? (key ? current.get(key) : undefined) ?? ep?.members ?? [];
      cycleEvents.push({ t: +now.toFixed(1), id: rel.id, edge: rel.edge, wait: +rel.wait.toFixed(1), block: +block.toFixed(1), overlaps, members });
      if (ep) {
        cycleBlocked += block; cycleMax = Math.max(cycleMax, block);
        activeCycles.delete(key!);
      }
      if (key) releasedCycles.add(key);
      lastReleaseAt = now;
    }
    for (const key of [...releasedCycles]) if (!current.has(key)) releasedCycles.delete(key);
    for (const [key, members] of current) {
      if (releasedCycles.has(key)) continue;
      if (!activeCycles.has(key)) activeCycles.set(key, { members, since: now });
    }
    for (const [key, ep] of [...activeCycles]) {
      if (current.has(key)) continue;
      const block = now - ep.since;
      cycleUnreleased++;
      cycleBlocked += block; cycleMax = Math.max(cycleMax, block);
      activeCycles.delete(key);
    }
    prevCycles = current; prevCycleOfCar = cycleOfCar;
    for (const c of cars) {
      vS += c.v; vN++;
      if (c.wait > maxWait) {
        maxWait = c.wait;
        maxWaitLocation = { id: c.id, edge: c.edge, hold: c.hold, boxBy: c.boxBy };
        if (DEBUG) waitChain = waitSnapshot(c, byId);
      }
      if (c.wait > 60) waited60.add(c.id);
      if (c.wait === 0) free.delete(c.id);
      if (c.wait > 0 && c.hold !== 1 && c.hold !== 2 && c.hold !== 8) { const f = (free.get(c.id) ?? 0) + 1 / 60; free.set(c.id, f); if (f > 20) freeWaited.add(c.id); }
      let r: number | null = null;
      if (HOLD_NOW) {
        if (c.wait > 20 && c.hold !== 1 && c.hold !== 2 && c.hold !== 8 && !waited.has(c.id)) r = c.hold;
      } else {
        let wr = waitReasons.get(c.id);
        if (!wr) { wr = newWaitReasonTime(); waitReasons.set(c.id, wr); }
        const at = waitReasonStep(wr, c.wait > 0, c.hold, 1 / 60, 20);
        if (at !== null && !waited.has(c.id)) r = at;
      }
      if (r !== null) {
        waited.add(c.id); why[r] = (why[r] ?? 0) + 1;
        if (WAITS) {
          const ch: unknown[] = [];
          let x: Car | undefined = c;
          for (let k = 0; k < 5 && x; k++) { ch.push([...desc(x), +x.wait.toFixed(1), (x as unknown as { boxBy: number }).boxBy]); const by: number = (x as unknown as { boxBy: number }).boxBy; x = by ? cars.find((o) => o.id === by) : undefined; }
          info.push('čekání ' + JSON.stringify({ t: +now.toFixed(1), r, ch }));
        }
      }
    }
    if (now < 10) continue;
    // hustota u hráče: auta do 150 m a z nich na hlavních třídách (primary až tertiary), vzorek každou sekundu
    if (i % 60 === 0) {
      samples++;
      for (const c of cars) {
        if (Math.hypot(c.x - px, c.z - pz) > 150) continue;
        near++;
        if (MAIN.has(g.className(c.edge).replace('_link', ''))) nearMain++;
      }
    }
    for (let a = 0; a < cars.length; a++) for (let b = a + 1; b < cars.length; b++) {
      const p = cars[a], q = cars[b];
      if ((p.x - q.x) ** 2 + (p.z - q.z) ** 2 > 64) continue;
      if (PORTALS && Math.abs(p.y - q.y) > 2.5) continue; // vozy nad sebou se nepřekrývají
      let best = Infinity;
      for (const ta of [-1, -0.5, 0, 0.5, 1]) for (const tb of [-1, -0.5, 0, 0.5, 1]) { const [ax, az] = caps(p, ta), [bx, bz] = caps(q, tb); best = Math.min(best, Math.hypot(ax - bx, az - bz)); }
      if (best >= p.spec.capsuleRadius + q.spec.capsuleRadius - 0.3) continue;
      const key = `${Math.min(p.id, q.id)}:${Math.max(p.id, q.id)}`;
      if ((pairCd.get(key) ?? 0) > now) continue;
      if (!pairCd.has(key)) {
        if (g.d.tunnels?.has(p.edge) || g.d.tunnels?.has(q.edge)) tunnelPairs++;
        for (const e of new Set([p.edge, q.edge])) pairEdges[e] = (pairEdges[e] ?? 0) + 1;
      }
      pairCd.set(key, now + 3);
      overlaps++;
      if (activeCycles.size > 0 || now - lastReleaseAt <= 5) cycleOverlaps++;
      if (info.length < 8) info.push(JSON.stringify({ t: +now.toFixed(1), d: +best.toFixed(2), a: desc(p), b: desc(q) }));
    }
  }
  for (const ep of activeCycles.values()) {
    const block = SECONDS - ep.since;
    cycleUnreleased++;
    cycleBlocked += block; cycleMax = Math.max(cycleMax, block);
  }
  if (digest) {
    console.log('otisk', lat, lon, seed, digest.digest('hex'));
    memory('po jízdě');
    assert(g.routeXZ(0, 0, -200, 600, 'car'));
    memory('po navigaci');
  }
  const mergeWaiters = tr.cars.filter(c => c.hold === 7).map(c => [c.id, c.edge, +c.s.toFixed(1), +c.wait.toFixed(1), (c as any).boxBy]);
  return { overlaps, pairs: pairCd.size, tunnelPairs, pairEdges, wait20: waited.size, wait60: waited60.size, free20: freeWaited.size, why, vS, vN, ms, steps: SECONDS * 60, info, near, nearMain, samples, maxWait, maxWaitLocation, waitChain, mergeWaiters, boxCycles: tr.stats.boxCycles, cycleEvents, cycleBlocked, cycleMax, cycleUnreleased, cycleOverlaps };
}

// Oddělené od A/B hustoty: stejné auto na rovné hraně, mění se pouze překážka.
function obstacles() {
  const e = g.d.edges.len.findIndex((len, i) => len > 180 && g.allowed(i, true, 'car') &&
    g.d.edges.shapeStart[i] === g.d.edges.shapeStart[i + 1]);
  assert(e >= 0);
  const mid = g.pointAt(e, 75);
  for (const kind of ['loď', 'protisměr', 'odstavené auto'] as const) {
    const { ctx, tr, vehicles } = setup(mid.x, mid.z, 7);
    tr.maxCars = 0;
    const c = tr.spawnAt(e, true, 20, 10)!;
    const pos = new THREE.Vector3(c.x + Math.sin(c.h) * 55, kind === 'loď' ? -7 : 0, c.z + Math.cos(c.h) * 55);
    const v = { wasDriven: true, occupied: kind !== 'odstavené auto', pos, heading: c.h + Math.PI,
      speed: kind === 'protisměr' ? 12 : 0, spec: { water: kind === 'loď', wheelbase: 2.5, radius: 1.1 } } as VehicleManager['vehicles'][number];
    vehicles.vehicles.push(v);
    if (v.occupied) { vehicles.current = v; ctx.player.mode = 'vehicle'; ctx.player.pos.copy(pos); }
    for (let i = 0; i < 12 * 60; i++) tr.update(1 / 60);
    assert(kind === 'loď' ? c.edge !== e || c.s > 90 : c.s < 72 && c.v < 0.3, kind + ': ' + c.s);
    console.log(kind + ': v pořádku');
  }
}
if (!process.argv.includes('--density-only')) console.log(routeAfterStreaming(g));
if (!PORTALS) obstacles();
if (!process.argv.includes('--density-only')) {
  for (const test of [emptyRoute, denseCycle, lateCycle, () => denseCycle(true), movingExit, sharedExit]) console.log(test());
}
if (process.argv.includes('--only-regressions')) process.exit(0);

const all = { overlaps: 0, wait20: 0, wait60: 0, free20: 0, vS: 0, vN: 0, ms: 0, steps: 0, near: 0, nearMain: 0, samples: 0, maxWait: 0, boxCycles: 0, cycleBlocked: 0, cycleMax: 0, cycleUnreleased: 0, cycleOverlaps: 0 };
const whyAll: Record<number, number> = {};
const overlapBySpot = new Map<string, number>();
let pairsAll = 0, tunnelPairsAll = 0;
const pairEdgesAll: Record<number, number> = {};
for (const seed of SEEDS) {
  const tot = { overlaps: 0, wait20: 0, wait60: 0, free20: 0, vS: 0, vN: 0, ms: 0, steps: 0, near: 0, nearMain: 0, samples: 0, maxWait: 0, boxCycles: 0, cycleBlocked: 0, cycleMax: 0, cycleUnreleased: 0, cycleOverlaps: 0 };
  for (const [name, lat, lon] of RUN_SPOTS) {
    const r = runSpot(lat, lon, seed);
    if (MAX_WAIT !== undefined && r.maxWait > MAX_WAIT) {
      console.error(`Limit čekání ${MAX_WAIT} s překročen: ${name}, semínko ${seed}, hrana ${r.maxWaitLocation!.edge}, vůz ${r.maxWaitLocation!.id}, čekání ${r.maxWait.toFixed(2)} s`);
      process.exitCode = 1;
    }
    pairsAll += r.pairs; tunnelPairsAll += r.tunnelPairs;
    for (const [e, n] of Object.entries(r.pairEdges)) pairEdgesAll[+e] = (pairEdgesAll[+e] ?? 0) + n;
    console.log(`dvojice\t${name}\t${seed}\t${r.pairs}\t${r.tunnelPairs}\t${r.wait20}\t${r.wait60}`);
    overlapBySpot.set(name, (overlapBySpot.get(name) ?? 0) + r.overlaps);
    if (DEBUG) {
      const max = r.maxWaitLocation;
      console.log(`  ${name.padEnd(28)} překrytí ${r.overlaps}  wait>20 s ${r.wait20} ${JSON.stringify(r.why)}  nejdelší čekání ${r.maxWait.toFixed(1)} s (${max?.id ?? 0}, edge ${max?.edge ?? -1}, HOLD ${max?.hold ?? 0}, boxBy ${max?.boxBy ?? 0})  uvolněné cykly ${r.boxCycles}  blokace cyklu max ${r.cycleMax.toFixed(1)} s (celkem ${r.cycleBlocked.toFixed(1)} s)  cykly bez přesměrování ${r.cycleUnreleased}  kolize u cyklu ${r.cycleOverlaps}  do 150 m ${(r.near / r.samples).toFixed(1)} aut (hlavní ${(r.nearMain / Math.max(1, r.near) * 100).toFixed(0)} %)  v̄ ${(r.vS / r.vN * 3.6).toFixed(1)} km/h  update ⌀ ${(r.ms / r.steps).toFixed(3)} ms`);
      console.log('    řetěz nejdelšího čekání', JSON.stringify(r.waitChain));
      console.log('    zúžení HOLD.merge na konci', JSON.stringify(r.mergeWaiters));
      for (const e of r.cycleEvents) console.log('    cyklus uvolněn', JSON.stringify(e));
      for (const s of r.info) console.log('   ', s.startsWith('čekání') ? s : 'překrytí ' + s);
    }
    for (const k of ['overlaps', 'wait20', 'wait60', 'free20', 'vS', 'vN', 'ms', 'steps', 'near', 'nearMain', 'samples', 'boxCycles', 'cycleBlocked', 'cycleUnreleased', 'cycleOverlaps'] as const) { tot[k] += r[k]; all[k] += r[k]; }
    tot.maxWait = Math.max(tot.maxWait, r.maxWait); all.maxWait = Math.max(all.maxWait, r.maxWait);
    tot.cycleMax = Math.max(tot.cycleMax, r.cycleMax); all.cycleMax = Math.max(all.cycleMax, r.cycleMax);
    for (const [k, v] of Object.entries(r.why)) whyAll[+k] = (whyAll[+k] ?? 0) + v;
  }
  console.log(`semínko ${seed}: překrytí ${tot.overlaps}  wait>20 s ${tot.wait20} (čisté stání ${tot.free20})  nejdelší čekání ${tot.maxWait.toFixed(1)} s  uvolněné cykly ${tot.boxCycles}  blokace cyklu max ${tot.cycleMax.toFixed(1)} s (celkem ${tot.cycleBlocked.toFixed(1)} s)  bez přesměrování ${tot.cycleUnreleased}  kolize u cyklu ${tot.cycleOverlaps}  v̄ ${(tot.vS / tot.vN * 3.6).toFixed(2)} km/h  update ⌀ ${(tot.ms / tot.steps).toFixed(3)} ms`);
}
console.log(`CELKEM (${RUN_SPOTS.length} míst × ${SECONDS} s × ${SEEDS.length} semínka): překrytí ${all.overlaps}  wait>20 s ${all.wait20} ${JSON.stringify(whyAll)} (čisté stání mimo přechod, červenou a okraj ${all.free20})  wait>60 s ${all.wait60}  nejdelší čekání ${all.maxWait.toFixed(1)} s  uvolněné cykly ${all.boxCycles}  blokace cyklu max ${all.cycleMax.toFixed(1)} s (celkem ${all.cycleBlocked.toFixed(1)} s)  cykly bez přesměrování ${all.cycleUnreleased}  kolize u cyklu ${all.cycleOverlaps}  v̄ ${(all.vS / all.vN * 3.6).toFixed(2)} km/h  update ⌀ ${(all.ms / all.steps).toFixed(3)} ms  do 150 m ⌀ ${(all.near / all.samples).toFixed(1)} aut (hlavní ${(all.nearMain / Math.max(1, all.near) * 100).toFixed(0)} %)`);
console.log(`Různé dvojice aut v překrytí: ${pairsAll}, z toho v tunelu ${tunnelPairsAll}; hrany ${JSON.stringify(Object.entries(pairEdgesAll).sort((a, b) => b[1] - a[1]).slice(0, 12))}`);
if (process.argv.includes('--bridges')) {
  for (const id of [1328077842, 136122214, 121243376]) {
    const n = Object.entries(pairEdgesAll).reduce((sum, [e, count]) => sum + (g.d.ways.id[g.d.edges.way[+e]] === id ? count : 0), 0);
    console.log(`překrytí na silnici ${id}: ${n}`);
  }
}

if (EXPECT_BLANKA) {
  const mal = overlapBySpot.get('Malovanka')!, troja = overlapBySpot.get('Troja')!;
  assert.equal(all.overlaps - mal - troja, 11, 'Sedm původních bodů');
  assert(mal <= 46, `Malovanka: ${mal} > 46`);
  assert(troja <= 3, `Troja: ${troja} > 3`);
}
