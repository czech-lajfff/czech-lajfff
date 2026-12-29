import { PerspectiveCamera, type DataTexture } from 'three';
import { stairFloor } from '../../src/world/bridgeEdges';
import { vytonWalk } from '../../src/world/vytonProfile';
import { expect, it } from 'vitest';
import { PedRender, type PedPose } from '../../src/city/PedRender';
import { PeopleRenderer } from '../../src/people/PeopleRenderer';
import { generatePerson } from '../../src/people/generator';
import { STATE, type PersonState } from '../../src/people/rig';

function walk(stairs: boolean) {
  const people = new PeopleRenderer({ capacity: 8 }), render = new PedRender(people, 4);
  const camera = new PerspectiveCamera();
  const ped = { seed: 5, look: generatePerson(5, { month: 6, temp: 24 }), x: 0, y: 0, z: 0, h: 0,
    umbrella: false, umbrellaColor: 0, draw: null as PedPose['draw'], state: STATE.WALK as PersonState,
    path: { src: { road: { t: stairs ? 'steps' : 'footway' } } } };
  const frame = (dt: number) => {
    camera.position.set(ped.x, ped.y + 1.65, ped.z + 4);
    render.write([ped], false, dt, camera.position);
    people.update(dt, camera);
    const data = (people as unknown as { dyn: DataTexture }).dyn.image.data as Float32Array;
    const i = ped.draw!.id * 4;
    return { amp: data[i + 1], slope: 2 * (data[i + 2] - Math.round(data[i + 2])) };
  };
  return { ped, people, frame };
}

it('při zastavení se původní krok prolne do stoje bez okamžitého narovnání nohou', () => {
  for (const state of [STATE.STAND, STATE.WAIT]) {
    const { frame, ped, people } = walk(false);
    const moving = frame(0.1);
    expect(moving.amp).toBeGreaterThan(0.7);
    ped.state = state;
    expect(frame(0).amp).toBe(moving.amp);
    expect(frame(0.15).amp).toBe(moving.amp);
    expect(frame(0.2).amp).toBe(0);
    people.dispose();
  }
});

it('sklon schodů se přenese do pózy v obou směrech a po opuštění schodů zmizí', () => {
  const { frame, ped, people } = walk(true);
  expect(frame(0).slope).toBe(0);
  for (const slope of [0.32, -0.32]) {
    ped.z += 0.1;
    ped.y += 0.1 * slope;
    expect(frame(0.1).slope).toBeCloseTo(slope, 3);
  }
  // Delší posun po skutečné rampě se potvrdí druhým vzorkem.
  for (const expected of [0, 0.32]) {
    ped.z += 0.2;
    ped.y += 0.064;
    expect(frame(0.15).slope).toBeCloseTo(expected, 3);
  }
  ped.path.src.road.t = 'footway';
  ped.z += 0.1;
  expect(frame(0.1).slope).toBe(0);
  people.dispose();
});

it('hrana stupně nevychýlí botu při 30 ani 60 FPS a při delším posunu', () => {
  const { frame, ped, people } = walk(true);
  frame(0);
  for (const fps of [30, 60]) for (const step of [1.5 / fps, 0.2]) {
    for (const rise of [0.1, 0.10075251, 0.17, -0.1, -0.17]) {
      for (const dy of [0, rise, 0]) {
        ped.z += step;
        ped.y += dy;
        expect(frame(1 / fps).slope).toBe(0);
      }
    }
  }
  people.dispose();
});

it('schodiště výtoňského mostu v obou směrech drží vodorovný nášlap', () => {
  // Výška nástupu z terrain.heightAt(-453.2, 2250.1) bez přídavku 3,5 cm.
  const segments = vytonWalk(31729916, () => 6.554904017219583);
  const { frame, ped, people } = walk(true);
  for (const seg of [segments[0], segments[2]]) {
    const floor = stairFloor(seg), dx = seg.bx - seg.ax, dz = seg.bz - seg.az;
    for (const fps of [30, 60]) for (const dir of [-1, 1]) {
      const n = Math.ceil(Math.hypot(dx, dz) * fps / 1.5);
      for (let i = 0; i <= n; i++) {
        const t = dir > 0 ? i / n : 1 - i / n;
        ped.x = seg.ax + t * dx;
        ped.z = seg.az + t * dz;
        ped.y = floor(ped.x, ped.z)!;
        expect(frame(1 / fps).slope).toBe(0);
      }
    }
  }
  people.dispose();
});
