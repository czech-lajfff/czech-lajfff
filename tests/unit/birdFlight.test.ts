// Holubi při vzletu, přeletu ani dosednutí neprolétnou lidmi.
import { expect, it } from 'vitest';
import * as THREE from 'three';
import { BODY_H, BODY_R, CLIMB, CRUISE, flightPoint, makeFlight, planFlight, type Point } from '../../src/city/birdFlight';
import { Pigeons } from '../../src/city/pigeons';
import { mulberry32 } from '../../src/core/util';

/** nejmenší vodorovný odstup od těla, dokud je pták ve výšce člověka */
const gap = (q: Point, people: readonly Point[]) => Math.min(Infinity, ...people.filter((p) => q.y < p.y + BODY_H && q.y > p.y - 0.5).map((p) => Math.hypot(p.x - q.x, p.z - q.z)));

it('200 vzletů mezi pěti lidmi: nikdy tělem a dosednutí s odstupem', () => {
  let nearest = Infinity, plain = 0;
  for (let seed = 1; seed <= 200; seed++) {
    const rnd = mulberry32(seed), spot = (r: number): Point => ({ x: (rnd() - 0.5) * r, y: 0, z: (rnd() - 0.5) * r });
    const a = spot(12), pads = [spot(12), spot(12)].filter((p) => Math.hypot(p.x - a.x, p.z - a.z) > 3);
    if (!pads.length) pads.push({ x: a.x + 5, y: 0, z: a.z });
    const people: Point[] = [];
    // lidé stojí mezi ptákem a místy, ne na ptákovi; aspoň jedno místo je volné
    while (people.length < 5) {
      const p = { x: a.x + (rnd() - 0.5) * 8, y: 0, z: a.z + (rnd() - 0.5) * 8 };
      if (Math.hypot(p.x - a.x, p.z - a.z) > BODY_R + 0.05 && Math.hypot(p.x - pads[0].x, p.z - pads[0].z) > 0.85) people.push(p);
    }
    const f = planFlight(a, pads, 2.3, 1.9, people), q = { x: 0, y: 0, z: 0 };
    if (!f.steep) plain++;
    for (let i = 0; i <= 400; i++) nearest = Math.min(nearest, gap(flightPoint(f, i / 400, q), people));
  }
  expect(nearest).toBeGreaterThan(BODY_R);
  expect(plain).toBeGreaterThan(20);
});

it('bez lidí letí jako dřív', () => {
  const f = planFlight({ x: 0, y: 0, z: 0 }, [{ x: 6, y: 0, z: 0 }], 2, 1.6, []), q = { x: 0, y: 0, z: 0 };
  expect(f.time).toBe(1.6);
  expect(flightPoint(f, 0.5, q)).toEqual({ x: 3, y: 2, z: 0 });
  expect(flightPoint(f, 1, q)).toMatchObject({ x: 6, y: 0 });
});

it('strmý let neposkočí: rychlost je omezená i při navázání ve vzduchu', () => {
  const q = { x: 0, y: 0, z: 0 };
  for (const steep of [0.4, 0.75, 1]) for (const bend of [0, 1.5, -2.5]) for (const dist of [0.5, 3, 6, 16]) for (const y of [0, 1.5, 3]) {
    const a = { x: 0, y, z: 0 }, f = makeFlight(a, { x: dist, y: 0, z: 0 }, 3.4, 1.6, steep, bend, y > 0);
    let last = { ...a };
    for (let t = 1 / 60; t < f.time + 1 / 60; t += 1 / 60) {
      flightPoint(f, Math.min(1, t / f.time), q);
      expect(Math.abs(q.y - last.y) * 60).toBeLessThan(CLIMB + 0.1);
      expect(Math.hypot(q.x - last.x, q.z - last.z) * 60).toBeLessThan(CRUISE + 0.1);
      expect(q.y).toBeLessThan(3.51);
      last = { ...q };
    }
    expect(last.x).toBeCloseTo(dist); expect(last.y).toBeCloseTo(0);
  }
});

it('celé hejno se zvedne před hráčem a ani při pohybu lidí jimi neprolétne', () => {
  const player = new THREE.Vector3(-17, 0, 40), camera = new THREE.PerspectiveCamera();
  camera.position.set(-17, 2, 20);
  const n = 5, people = { n, ids: [0, 1, 2, 3, 4], x: new Float32Array(n), y: new Float32Array(n), z: new Float32Array(n) };
  const ctx = {
    scene: new THREE.Scene(), camera, player: { pos: player }, world: { isAreaLoaded: () => true },
    collision: { groundAt: () => ({ y: 0, water: false, bridge: false }), feetAt: () => 0, inside: () => false, resolve: () => ({ hit: false }) },
  };
  const pigeons = new Pigeons(ctx as never, people), rnd = mulberry32(9), activity = { pigeon: 1, parkBirds: 0, corvidFeeding: 0 };
  const m = new THREE.Matrix4(), q = new THREE.Vector3();
  let hits = 0, deep = 0, frames = 0;
  for (let round = 0; round < 40; round++) {
    const v = Array.from({ length: n }, (_, i) => {
      people.x[i] = -17 + (rnd() - 0.5) * 14; people.z[i] = 8 + (rnd() - 0.5) * 14;
      const h = rnd() * Math.PI * 2; return [Math.sin(h) * 0.6, Math.cos(h) * 0.6];
    });
    player.set(-17 + (rnd() - 0.5) * 8, 0, 8 + (rnd() - 0.5) * 8);
    for (let k = 0; k < 240; k++) {
      if (k === 2) player.z = 40;
      for (let i = 0; i < n; i++) { people.x[i] += v[i][0] / 60; people.z[i] += v[i][1] / 60; }
      pigeons.update(1 / 60, activity, []);
      for (let b = 0; b < pigeons.mesh.count; b++) {
        pigeons.mesh.getMatrixAt(b, m); q.setFromMatrixPosition(m);
        if (q.y < 0.3) continue;
        frames++;
        for (let i = 0; i < n; i++) {
          const d = Math.hypot(people.x[i] - q.x, people.z[i] - q.z);
          if (q.y < BODY_H && d < BODY_R) hits++;
          if (q.y < BODY_H && d < BODY_R - 0.1) deep++;
        }
      }
    }
  }
  expect(frames).toBeGreaterThan(5000);
  // lidé za letu jdou dál: okraj válce se smí jen dotknout
  expect(deep).toBe(0);
  expect(hits / frames).toBeLessThan(0.002);
});
