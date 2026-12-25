// Noční závod bez prohlížeče (#1144): soupeři na trasách z generátoru ve skutečné dopravní AI (Traffic.ts), pevný krok
// a semínka. Provoz jede kolem prvního soupeře stejně jako kolem hráče. Měří dojezdy, časy, ťuknutí a havárie.
// Bez chodců, MHD a hráče; po dojetí jede soupeř dál, takže ťuknutí se počítají i po cíli. Použití: npx vite-node tests/dev/race-sim.ts [--sites=6] [--seeds=1] [--cars=20]
// [--kind=sprint|circuit|drag] [--first=0] [--debug]; kód 1, když nedojede víc než třetina soupeřů nebo je závod bez vítěze.
import * as THREE from 'three';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { mulberry32 } from '../../src/core/util';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { Traffic } from '../../src/roads/Traffic';
import type { GameCtx } from '../../src/core/ctx';
import type { VehicleManager } from '../../src/vehicles/Vehicles';
import { BODY_SPECS } from '../../src/vehicles/carSpecs';
import { MEET_SITES } from '../../src/racing/raceMeet';
import { RACE_KINDS, generateRoute } from '../../src/racing/raceRoutes';
import { RaceTrack } from '../../src/racing/raceTrack';
import { advanceRace, newRace } from '../../src/racing/raceLogic';
import { driveRival, newRival, type DriveEvent, type Persona } from '../../src/racing/raceDriver';
import { obstaclesFor, type Body } from '../../src/racing/raceObstacles';

const text = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1];
const num = (k: string, d: number) => Number(text(k) ?? d);
const DEBUG = process.argv.includes('--debug');
const g = new RoadGraph(readRoads('public/data/roads.bin'));
const CAST: { persona: Persona; body: 'coupe' | 'hatchback' | 'sedan' }[] = [
  { persona: 'risky', body: 'coupe' }, { persona: 'steady', body: 'sedan' }, { persona: 'careful', body: 'hatchback' },
];
const DT = 1 / 30;
let runs = 0, racers = 0, home = 0, crashes = 0, hits = 0, empty = 0, pops = 0;
const first = num('first', 0);
for (const site of MEET_SITES.slice(first, first + num('sites', 6))) for (const kind of RACE_KINDS) for (let seed = 1; seed <= num('seeds', 1); seed++) {
  if (text('kind') && text('kind') !== kind) continue;
  const route = generateRoute(g, { kind, x: site.x, z: site.z, seed });
  if (!route) { console.log(`${site.street} ${kind} ${seed}: bez trasy`); continue; }
  const tr = new RaceTrack(g, route), rnd = mulberry32(seed * 977);
  const player = { pos: new THREE.Vector3(), mode: 'none' };
  const fleet = CAST.map((c) => ({ pos: new THREE.Vector3(), heading: 0, speed: 0, wasDriven: true, occupied: false, carSpec: BODY_SPECS[c.body], spec: { water: false, wheelbase: 2.7, radius: 1 } }));
  const ctx = {
    scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(),
    world: { onTileLoaded: [], onTileUnloaded: [], tiles: { has: () => true, keys: () => [][Symbol.iterator](), get: () => ({}) } },
    time: { hour: 23, minute: 0 }, collision: { groundAt: () => ({ y: 0 }), standAt: () => 0, streetAbove: () => 0, topAt: () => 0 }, player,
    audio: { context: null, muted: true, volumes: { effects: 0 }, siren: () => {}, stopSiren: () => {} }, hud: { notify: () => {} },
  } as unknown as GameCtx;
  const traffic = new Traffic(ctx, { current: null, vehicles: fleet } as unknown as VehicleManager, () => [], () => 'clear');
  traffic.maxCars = num('cars', 20);
  traffic.emergencyAt = Infinity;
  traffic.setGraph(g);
  const slot = (i: number) => tr.left[0] + ((tr.right[0] - tr.left[0]) * (i % 2)) / 1;
  const rivals = CAST.map((c, i) => newRival(tr, BODY_SPECS[c.body], c.persona, 0.87, slot(i), Math.max(0, 8 - 8 * Math.floor(i / 2)), { wet: 0, snow: 0 }));
  const st = newRace(CAST.map((c) => c.persona)), log: string[] = [], trail: string[][] = CAST.map(() => []), known = new Set<number>(), popped = new Set<number>();
  let t = 0;
  for (; t < 900 && st.phase !== 'over'; t += DT) {
    const lead = rivals.find((r) => r.state !== 'crashed') ?? rivals[0], at = tr.at(lead.s, lead.lat);
    player.pos.set(at.x, 0, at.z);
    ctx.camera.position.copy(player.pos);
    ctx.camera.rotation.y = at.h + Math.PI;
    traffic.update(DT);
    // provoz přidává auta s odstupem jen od hráče; co se objeví těsně před jiným soupeřem, se do jeho jízdy nepočítá
    for (const c of traffic.cars) {
      const near = Math.min(...rivals.map((r) => { const q = tr.at(r.s, r.lat); return Math.hypot(q.x - c.x, q.z - c.z); }));
      if (!known.has(c.id)) { known.add(c.id); if (near < 110 && t > 1) { popped.add(c.id); pops++; } } else if (near > 110) popped.delete(c.id);
    }
    const bodies: Body[] = traffic.cars.filter((c) => !popped.has(c.id)).map((c) => ({ x: c.x, z: c.z, h: c.h, v: c.v, length: c.len, width: c.spec.width }));
    rivals.forEach((r, i) => {
      const p = tr.at(r.s, r.lat);
      if (st.phase !== 'countdown') {
        const others = rivals.flatMap((q, k) => {
          if (k === i) return [];
          const w = tr.at(q.s, q.lat);
          return [{ x: w.x, z: w.z, h: w.h, v: q.v, length: q.spec.length, width: q.spec.width }];
        });
        const near = [...bodies, ...others];
        const obs = obstaclesFor(tr, r.s, p.x, p.z, near);
        if (DEBUG && Math.round(t / DT) % 9 === 0) {
          const close = obs.filter((q) => q.along > -6 && q.along < 45 && Math.abs(q.lat) < 25).sort((a, b) => a.along - b.along).slice(0, 4);
          trail[i].push(`v ${r.v.toFixed(1)} lat ${r.lat.toFixed(1)} | ${close.map((q) => [q.along, q.lat, q.v, q.latV].map((n) => n.toFixed(1)).join(' ')).join(' | ')}`);
          if (trail[i].length > 9) trail[i].shift();
        }
        const ev: DriveEvent = driveRival(r, tr, { dt: DT, obstacles: obs, surface: { wet: 0, snow: 0 }, redAhead: Infinity, rnd });
        if (ev === 'crash') crashes++;
        if (ev === 'hit') hits++;
        if (ev && DEBUG) {
          // stopa posledních 3 s: rychlost a poloha soupeře, pak překážky (podél, napříč, rychlost podél, napříč)
          console.log(`   ${ev} ${CAST[i].persona} t ${st.t.toFixed(1)} s ${r.s.toFixed(0)} pruhy ${[tr.far, tr.left, tr.right].map((q) => q[tr.index(r.s)].toFixed(1)).join('/')} zatáčka ${tr.bend[tr.index(r.s)].toFixed(3)}\n      ${trail[i].join('\n      ')}`);
        }
      }
      const w = tr.at(r.s, r.lat), f = fleet[i];
      f.pos.set(w.x, 0, w.z); f.heading = w.h; f.speed = r.v;
    });
    for (const e of advanceRace(st, tr, DT, (id) => { const i = CAST.findIndex((c) => c.persona === id), r = rivals[i]; return r.state === 'crashed' ? null : tr.at(r.s, r.lat); })) {
      if (e.type === 'finish') log.push(`${e.id} ${st.racers.find((r) => r.id === e.id)!.done!.toFixed(0)} s`);
      if (e.type === 'out') log.push(`${e.id} nedojel v ${st.racers.find((r) => r.id === e.id)!.s.toFixed(0)} m`);
    }
  }
  const done = st.racers.filter((r) => r.done !== null).length;
  runs++; racers += CAST.length; home += done;
  if (!done) empty++;
  console.log(`${site.street} ${kind} ${seed}: ${tr.total.toFixed(0)} m, ${log.join(', ')}`);
}
console.log(`závodů ${runs}, dojelo ${home} z ${racers}, havárií ${crashes}, ťuknutí ${hits}, bez vítěze ${empty}`);
console.log(`aut přidaných blíž než 110 m od soupeře: ${pops}`);
process.exitCode = !runs || home < racers * 2 / 3 || empty ? 1 : 0;
