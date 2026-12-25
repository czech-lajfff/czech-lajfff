// Torzo křídla Staroměstské radnice: nezakrývá orloj a jeho kolize (24 m) neuvězní dron ani kameru.
import { Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { Collision } from '../../src/world/Collision';
import { landmarkFloors } from '../../src/world/landmarkFloors';
import { TOWERS } from '../../src/world/landmarkRules';
import { ORLOJ } from '../../src/world/orlojModel';
import { TORSO, townHall } from '../../src/world/townHall';
import { TowerKit } from '../../src/world/towerModels';
import { Mason, unpack } from '../../src/world/ultra/landmarks/mason';
import { townHallTorso } from '../../src/world/ultra/landmarks/townHallTorso';
import { moveDroneSphere } from '../../src/vehicles/droneSpace';
import type { DroneVector } from '../../src/vehicles/droneModel';
import { droneWorld } from '../../src/vehicles/droneWorld';

const terrain = { bbox: { minX: -500, minZ: -500, maxX: 500, maxZ: 500 }, heightAt: () => 0, isWater: () => false, water: { pool: () => 0, levels: [0] } };
const hall = TOWERS.find((t) => t.key === 'townHall')!, clock = TOWERS.find((t) => t.key === 'orloj')!;
const toWorld = (t: typeof hall, u: number, v: number) => ({ x: t.c[0] + u * Math.cos(t.a) - v * Math.sin(t.a), z: t.c[1] + u * Math.sin(t.a) + v * Math.cos(t.a) });

function place() {
  const kit = new TowerKit(), collision = new Collision(terrain as never, { walls: [], deckAt: () => null } as never);
  townHall(kit);
  for (const { p, top } of kit.walls) for (let i = 0; i < p.length; i += 2) {
    const j = (i + 2) % p.length, a = toWorld(hall, p[i], p[i + 1]), b = toWorld(hall, p[j], p[j + 1]);
    collision.addSeg({ ax: a.x, az: a.z, bx: b.x, bz: b.z, base: -1, top, id: -1 });
  }
  collision.sportSurfaces.push(landmarkFloors(kit.floors, hall, 0));
  return { kit, collision };
}

describe('torzo křídla Staroměstské radnice', () => {
  it('celé leží za jižní stěnou věže, takže z místa, odkud je vidět ciferník, orloj nezakryje', () => {
    const dial = toWorld(clock, 0, ORLOJ.face), out = { x: -Math.sin(clock.a), z: Math.cos(clock.a) };
    for (let i = 0; i < TORSO.plan.length; i += 2) {
      const p = toWorld(hall, TORSO.plan[i], TORSO.plan[i + 1]);
      expect((p.x - dial.x) * out.x + (p.z - dial.z) * out.z).toBeLessThan(-10);
    }
  });

  it('dron na střechu dosedne, nepropadne do obrysu a zase odletí', () => {
    const { collision } = place(), world = droneWorld(collision, terrain as never);
    for (let u = -4.5; u <= 8.5; u += 0.5) for (let v = -11.2; v <= -5.8; v += 0.4) {
      if (u < -5.5 + (TORSO.z0 - v) * 0.25 + 0.3) continue;
      let p = { ...toWorld(hall, u, v), y: 28 };
      for (let i = 0; i < 80; i++) p = moveDroneSphere(p, { x: 0, y: -0.2, z: 0 }, world);
      expect(p.y, `${u} ${v}`).toBeGreaterThan(TORSO.north);
      for (let i = 0; i < 60; i++) p = moveDroneSphere(p, { x: 0, y: 0.2, z: 0 }, world);
      expect(p.y, `${u} ${v}`).toBeGreaterThan(26);
      const from = { ...p };
      for (let i = 0; i < 60; i++) p = moveDroneSphere(p, { x: Math.sin(hall.a) * 0.4, y: 0, z: -Math.cos(hall.a) * 0.4 }, world);
      expect(Math.hypot(p.x - from.x, p.z - from.z), `${u} ${v}`).toBeGreaterThan(20);
    }
  });

  it('dron i kamera se zastaví před stěnou a nad 24 m projdou', () => {
    const { collision } = place(), world = droneWorld(collision, terrain as never);
    for (const [y, blocked] of [[2, true], [20, true], [23.5, true], [25, false]] as const) {
      const a = toWorld(hall, 3, -25), b = toWorld(hall, 3, -8);
      expect(collision.rayDistance3d(a.x, y, a.z, b.x, y, b.z) !== null, `paprsek ${y}`).toBe(blocked);
      let p: DroneVector = { ...a, y };
      for (let i = 0; i < 50; i++) p = moveDroneSphere(p, { x: (b.x - a.x) / 50, y: 0, z: (b.z - a.z) / 50 }, world);
      expect(Math.hypot(p.x - b.x, p.z - b.z) > 2, `dron ${y}`).toBe(blocked);
      // od stěny jde vždy couvnout
      for (let i = 0; i < 50; i++) p = moveDroneSphere(p, { x: (a.x - b.x) / 50, y: 0, z: (a.z - b.z) / 50 }, world);
      expect(Math.hypot(p.x - b.x, p.z - b.z), `zpět ${y}`).toBeGreaterThan(12);
    }
  });

  it('chodník kolem torza zůstává na úrovni terénu', () => {
    const { collision } = place();
    for (let u = -9; u <= 13; u += 0.5) for (const v of [-13.4, -14, -16]) { const p = toWorld(hall, u, v); expect(collision.groundAt(p.x, p.z).y).toBe(0); }
    for (let v = -13; v <= -5; v += 0.5) { const p = toWorld(hall, 9.6, v); expect(collision.groundAt(p.x, p.z).y).toBe(0); }
  });

  it('v Ultra je zvenku uzavřené: výstupek, sever i západní bok mají líc ven', () => {
    const m = new Mason(3);
    townHallTorso(m);
    const body = new Mesh(unpack(m.pack().base!), new MeshBasicMaterial()), ray = new Raycaster();
    // body na stěnách (u, v) a směr ven; západní bok je vidět nad střechou dvorního křídla (19,2 m)
    for (const [u, v, nu, nv] of [[-1, -12, 0.78, -0.62], [-2.6, -12.55, 0, -1], [2, -11.5, 0, -1], [6, -11.5, 0, -1], [-4.2, -11, -0.97, -0.25], [-5.1, -7.5, -0.97, -0.25]]) for (const y of [1, 10, 20]) {
      ray.set(new Vector3(u + nu * 5, y, v + nv * 5), new Vector3(-nu, 0, -nv).normalize());
      const hit = ray.intersectObject(body)[0];
      expect(hit?.distance, `${u} ${v} ${y}`).toBeLessThan(5.7);
    }
  });
});
