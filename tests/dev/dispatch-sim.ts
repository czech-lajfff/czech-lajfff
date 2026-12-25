// Vozidla řízená misí (#189) na skutečném grafu bez prohlížeče: v hustém provozu vyšle sanitku se sirénou a hlídku bez
// ní mezi náhodnými body středu města (300–1500 m) a měří příjezdy, rychlost, čekání a dobu hledání trasy.
// Použití: npx vite-node tests/dev/dispatch-sim.ts [--runs=12] [--limit=700] [--seed=7]; kód 1, když vůz nedojede.
import * as THREE from 'three';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { mulberry32 } from '../../src/core/util';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { Traffic } from '../../src/roads/Traffic';
import type { GameCtx } from '../../src/core/ctx';
import type { VehicleManager } from '../../src/vehicles/Vehicles';

const arg = (k: string, d: number) => Number(process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1] ?? d);
const RUNS = arg('runs', 12), LIMIT = arg('limit', 700), rnd = mulberry32(arg('seed', 7));
const g = new RoadGraph(readRoads('public/data/roads.bin'));
const tiles = { has: () => true, keys: () => [][Symbol.iterator](), get: () => ({}) };
const player = { pos: new THREE.Vector3(), mode: 'none' };
let failed = 0;
for (let run = 0; run < RUNS; run++) {
  const ctx = {
    scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), world: { onTileLoaded: [], onTileUnloaded: [], tiles },
    time: { hour: 8, minute: 0 }, collision: { groundAt: () => ({ y: 0 }), standAt: () => 0, streetAbove: () => 0, topAt: () => 0 }, player,
    audio: { context: null, muted: true, volumes: { effects: 0 }, siren: () => {}, stopSiren: () => {} }, hud: { notify: () => {} },
  } as unknown as GameCtx;
  const tr = new Traffic(ctx, { current: null, vehicles: [] } as unknown as VehicleManager, () => [], () => 'clear');
  tr.maxCars = 44;
  tr.emergencyAt = Infinity;
  tr.setGraph(g);
  const siren = run % 2 === 0;
  let from = { x: 0, z: 0 }, to = from, d = null, ms = 0;
  for (let tries = 0; tries < 20 && !d; tries++) {
    from = { x: (rnd() - 0.5) * 3000, z: (rnd() - 0.5) * 3000 };
    const a = rnd() * 2 * Math.PI, r = 300 + rnd() * 1200;
    to = { x: from.x + Math.cos(a) * r, z: from.z + Math.sin(a) * r };
    const t0 = performance.now();
    d = tr.dispatch({ owner: 'sim', body: siren ? 'ambulance' : 'police', from, to, lights: siren ? 'siren' : 'off' });
    ms = performance.now() - t0;
  }
  if (!d) { failed++; console.log(run, 'vůz se nepodařilo vyslat'); continue; }
  const length = d.left;
  let t = 0, maxWait = 0, at = '';
  for (; t < LIMIT && d.state !== 'arrived' && d.state !== 'unreachable'; t += 1 / 60) {
    player.pos.set(d.car.x + 20, 0, d.car.z + 20); // provoz jede kolem vozu
    ctx.camera.position.copy(player.pos);
    tr.update(1 / 60);
    if (d.car.wait > maxWait) { maxWait = d.car.wait; at = `hrana ${d.car.edge}, HOLD ${d.car.hold}`; }
  }
  const ok = d.state === 'arrived';
  if (!ok) failed++;
  console.log(`${run} ${siren ? 'siréna' : 'bez   '} ${d.state.padEnd(11)} ${length.toFixed(0)} m za ${t.toFixed(0)} s (${(length / t * 3.6).toFixed(0)} km/h)  zbývá ${d.left.toFixed(1)} m  čekání max ${maxWait.toFixed(0)} s (${at})  trasa ${ms.toFixed(1)} ms`);
}
console.log(failed ? `NEDOJELO ${failed} z ${RUNS}` : `v pořádku: dojelo ${RUNS} z ${RUNS}`);
process.exitCode = failed ? 1 : 0;
