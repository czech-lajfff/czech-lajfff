// Auta provozu v záběru stojící kamery na skutečném silničním grafu: kolik jich vznikne a zmizí do 250 m před kamerou.
// Bez domů (co by schoval dům, se tu počítá jako vidět), takže je počítání přísnější než v simulaci. Jedno místo má policejní kontrolu.
// Použití: npx vite-node tests/dev/in-view.ts [--seconds=60] [--seeds=7,11]
import * as THREE from 'three';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { Traffic } from '../../src/roads/Traffic';
import { toLocal } from '../../src/geo/proj';
import { readRoads } from '../../tools/lib/road-files.mjs';
import type { GameCtx } from '../../src/core/ctx';
import type { VehicleManager } from '../../src/vehicles/Vehicles';

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1] ?? d;
const SECONDS = Number(arg('seconds', '60')), SEEDS = arg('seeds', '7,11').split(',').map(Number);
const SPOTS: [string, number, number, boolean?][] = [
  ['Magistrála (Muzeum)', 50.0793, 14.432], ['Rašínovo nábřeží', 50.0715, 14.4142], ['Karlovo náměstí', 50.0755, 14.4185],
  ['Policejní kontrola (promo)', 50.0779, 14.4405, true], ['Policejní kontrola (Kyjevská)', 50.1005, 14.3975, true],
];
const mulberry = (seed: number) => () => { seed |= 0; seed = seed + 0x6d2b79f5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const g = new RoadGraph(readRoads());
let bad = 0;
for (const [name, lat, lon, check] of SPOTS) for (const seed of SEEDS) {
  const at = g.nearest(...(toLocal(lat, lon) as [number, number]), 'car', 120)!, p = g.pointAt(at.edge, at.s);
  const fx = Math.sin(p.h), fz = Math.cos(p.h), pt = (along: number, right: number) => new THREE.Vector3(p.x + fx * along - fz * right, 0, p.z + fz * along + fx * right);
  const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 3000);
  cam.position.copy(pt(-20, 6)).setY(2); cam.lookAt(pt(100, 0).setY(1)); cam.updateMatrixWorld(true);
  const car = (kind: string, along: number, right: number) => ({ kind, beacons: kind === 'police', siren: false, pos: pt(along, right), heading: p.h, speed: 0, wasDriven: true, occupied: true,
    spec: { radius: 1, wheelbase: 2.7 }, carSpec: { length: 4.6, width: 1.85, body: 'sedan' }, model: { root: { uuid: kind } } });
  const way = g.d.edges.way[at.edge], side = Math.max(1.8, g.d.ways.w[way] / 2 - 1.2), vehicles = check ? [car('police', -8.5, side - 0.5), car('car', 0, side)] : [];
  const ctx = {
    scene: new THREE.Scene(), camera: cam, world: { onTileLoaded: [], onTileUnloaded: [], tiles: { has: () => true, keys: () => [][Symbol.iterator](), get: () => ({}) } },
    time: { hour: 11, minute: 0 }, collision: { groundAt: () => ({ y: 0 }), standAt: () => 0, streetAbove: () => 0, topAt: () => 0 }, terrain: { isPortalCut: () => false }, player: { pos: pt(-20, 6), mode: 'none' },
    audio: { context: null, muted: true, volumes: { effects: 0 }, siren: () => {}, stopSiren: () => {} }, hud: { notify: () => {} },
  } as unknown as GameCtx;
  const tr = new Traffic(ctx, { current: vehicles[0] ?? null, vehicles } as unknown as VehicleManager, () => [], () => 'clear', () => 0, () => []);
  tr.maxCars = 34; tr.emergencyAt = Infinity; tr.setGraph(g); (tr as unknown as { rnd: () => number }).rnd = mulberry(seed);
  const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
  const seen = (q: THREE.Vector3) => frustum.containsPoint(q) && q.distanceTo(cam.position) < 250;
  let was: Map<number, THREE.Vector3> | null = null, born = 0, gone = 0, inShot = 0, hit = 0;
  const past = new Set<number>(), before = new Set<number>();
  // první 3 s se ulice plní (v simulaci za načítací obrazovkou)
  for (let i = 0; i < (SECONDS + 3) * 60; i++) {
    tr.update(1 / 60);
    if (i < 180) continue;
    const now = new Map(tr.cars.map((c) => [c.id, new THREE.Vector3(c.x, 1, c.z)]));
    if (was) {
      for (const [id, q] of now) { if (seen(q)) inShot++; if (!was.has(id) && seen(q)) born++; }
      for (const [id, q] of was) if (!now.has(id) && seen(q)) gone++;
    }
    was = now;
    if (check) for (const c of tr.cars) {
      const dx = c.x - p.x, dz = c.z - p.z, along = dx * fx + dz * fz, right = dz * fx - dx * fz;
      if (c.edge === at.edge && Math.cos(c.h - p.h) > 0.7) { if (along < -15) before.add(c.id); else if (along > 6 && before.has(c.id)) past.add(c.id); }
      if (along + c.len / 2 > -10.8 && along - c.len / 2 < 2.3 && Math.abs(right - side) < 1.6) hit++;
    }
  }
  bad += born + gone + hit;
  console.log(`${name} · semínko ${seed}: vzniklo ${born}, zmizelo ${gone}, v záběru ⌀ ${(inShot / SECONDS / 60).toFixed(1)} aut, celkem ${tr.cars.length}${check ? `, kontrolu objelo ${past.size} z ${before.size}, dotyků ${hit}, ulice ${g.className(at.edge)} š ${g.d.ways.w[way]} pruhů ${g.d.ways.lanes[way]}` : ''}`);
}
console.log(bad ? `CHYBA: ${bad}` : 'V pořádku');
process.exitCode = bad ? 1 : 0;
