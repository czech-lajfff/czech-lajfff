// Provoz kolem trati maratonu bez prohlížeče: minuta běžného provozu, uzavírka a dvě minuty po ní. Srovnává zavřenou jen
// vozovku trati s uzavírkou i druhého směru, spojek a ústí ulic (`marathonClosure.ts`).
// Použití: npx vite-node tests/dev/marathon-traffic.ts [--seeds=7,11]
import * as THREE from 'three';
import { closureCompanions } from '../../src/attractions/marathonClosure';
import { marathonRoadClosedAtMinute } from '../../src/attractions/marathonLogic';
import type { GameCtx } from '../../src/core/ctx';
import { mulberry32 } from '../../src/core/util';
import { Traffic } from '../../src/roads/Traffic';
import type { VehicleManager } from '../../src/vehicles/Vehicles';
import { scene } from '../unit/support/marathonScene';

const seeds = (process.argv.find((a) => a.startsWith('--seeds='))?.slice(8) ?? '7,11').split(',').map(Number);
const { m, graph } = await scene(), course = m['track']!.points, companions = closureCompanions(graph, course);
const DT = 1 / 30;
for (const [name, km, minute] of [['Podolí', 21.1, 623], ['nábřeží E. Beneše', 4.4, 505], ['Strakonická', 28, 660], ['Rohanské nábřeží', 9.8, 560]] as const) {
  const p = m.positionAtKm(km)!, near = course.filter((q) => Math.hypot(q.x - p.x, q.z - p.z) < 400 && marathonRoadClosedAtMinute(minute, q.km));
  for (const full of [false, true]) {
    const closed = new Set([...course, ...(full ? companions : [])].filter((q) => marathonRoadClosedAtMinute(minute, q.km)).map((q) => q.edge));
    const where = new Map<number, number>();
    let onClosed = 0, beside = 0, blocking = 0, longest = 0, cars = 0, left = 0;
    for (const seed of seeds) {
      const ctx = {
        scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(),
        world: { onTileLoaded: [], onTileUnloaded: [], tiles: { has: () => true, keys: () => [][Symbol.iterator](), get: () => ({}) } },
        terrain: { isPortalCut: () => false }, time: { hour: 10, minute: 0 }, collision: { groundAt: () => ({ y: 0 }), standAt: () => 0, streetAbove: () => 0, topAt: () => 0 }, player: { pos: new THREE.Vector3(p.x, 0, p.z), mode: 'none' },
        audio: { context: null, muted: false, volumes: { effects: 1 }, siren: () => {}, stopSiren: () => {} }, hud: { notify: () => {} },
      } as unknown as GameCtx;
      ctx.camera.position.set(p.x, 2, p.z);
      const tr = new Traffic(ctx, { current: null, vehicles: [] } as unknown as VehicleManager, () => [], () => 'clear', () => 0, () => []);
      tr.maxCars = 34; tr.emergencyAt = Infinity; tr.setGraph(graph);
      (tr as unknown as { rnd: () => number }).rnd = mulberry32(seed);
      for (let t = 0; t < 60; t += DT) tr.update(DT);
      tr.setEventClosures(closed);
      let last = 0;
      for (let t = 0; t < 120; t += DT) {
        tr.update(DT);
        const inside = tr.cars.filter((c) => closed.has(c.edge)).length;
        if (inside) last = t;
        if (t < 60) continue;
        onClosed = Math.max(onClosed, inside);
        let b = 0, k = 0;
        for (const c of tr.cars) {
          const d = near.reduce((v, q) => Math.min(v, Math.hypot(q.x - c.x, q.z - c.z)), Infinity);
          if (d < 20) b++;
          // stejná mez jako `trafficBlocked`: běžec by tu neměl místo
          if (d < 2.4 + Math.max(c.len, c.spec.width) * 0.5) { k++; where.set(c.edge, (where.get(c.edge) ?? 0) + DT); }
          longest = Math.max(longest, c.wait);
        }
        beside = Math.max(beside, b); blocking = Math.max(blocking, k);
      }
      cars = Math.max(cars, tr.cars.length); left = Math.max(left, last);
    }
    console.log(`${name} ${full ? 'celá uzavírka' : 'jen trať     '}: poslední auto na zavřené hraně ${left.toFixed(0)} s po uzavření; od 60. s nejvíc ${onClosed} na zavřených, ${beside} do 20 m od trati, ${blocking} v místě běžců, nejdelší čekání ${longest.toFixed(0)} s, aut ${cars}`);
    // hrany, ze kterých auta běžcům překážela nejdéle
    if (full) for (const [e, sec] of [...where].sort((a, b) => b[1] - a[1]).slice(0, 8)) console.log(`   ${graph.d.names[graph.d.ways.name[graph.d.edges.way[e]]] ?? '–'} ${e}: ${sec.toFixed(0)} s, délka ${graph.d.edges.len[e].toFixed(0)} m${closed.has(e) ? ', zavřená' : ''}`);
  }
}
process.exit(0);
