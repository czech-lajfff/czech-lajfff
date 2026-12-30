// Jednoduchá posádka aut: hlava pod střechou a nohy nad prahem, proti skutečné karoserii.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ARCHETYPES, PIVOTS } from '../../src/people/archetypes';
import { posedFigure } from '../../src/people/figure';
import { generateDriver, generatePerson, generateWorker } from '../../src/people/generator';
import { PART, seatHeight, STATE } from '../../src/people/rig';
import { crewUniform } from '../../src/people/crewUniform';
import { carCrewFit, SITTING_CROWN, vehicleSeats } from '../../src/people/vehiclePeopleLogic';
import { carBodyGeometry } from '../../src/vehicles/carGeometry';
import { BODY_SPECS } from '../../src/vehicles/carSpecs';

const figures = new Map<string, THREE.BufferGeometry>();
function figure(arch: number, state: number): THREE.BufferGeometry {
  let g = figures.get(`${arch}:${state}`);
  if (!g) figures.set(`${arch}:${state}`, g = posedFigure(arch, 0, { state }));
  return g;
}

describe('posádka v autě', () => {
  it('výška temene nad sedem odpovídá postavám', () => {
    expect(SITTING_CROWN).toHaveLength(ARCHETYPES.length);
    ARCHETYPES.forEach((a, i) => {
      const y = Math.max(...[STATE.DRIVE, STATE.SIT].map((state) => figure(i, state).boundingBox!.max.y)) - seatHeight(PIVOTS, a.body, 1);
      expect(SITTING_CROWN[i], `střih ${i}`).toBeGreaterThanOrEqual(y);
      expect(SITTING_CROWN[i], `střih ${i}`).toBeLessThan(y + 0.01);
    });
  });

  it('hlava neprochází střechou a nohy se zastaví nad prahem ve všech karoseriích', () => {
    const ray = new THREE.Raycaster(), down = new THREE.Vector3(0, -1, 0), dress = [{ temp: -4 }, { temp: 24 }];
    for (const [body, spec] of Object.entries(BODY_SPECS)) {
      const car = new THREE.Mesh(carBodyGeometry(spec, 0, '#888888', false), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
      const service = ['police', 'ambulance', 'fire', 'responseVan', 'wasteTruck'].includes(body);
      let over = -Infinity;
      for (let n = 0; n < 60; n++) for (const [i, seat] of vehicleSeats(spec, n).entries()) {
        const look = (service ? generateWorker : i ? generatePerson : generateDriver)(n * 31 + i + 1, dress[n % 2]);
        const g = figure(look.arch, seat.role === 'driver' ? STATE.DRIVE : STATE.SIT), p = g.attributes.position;
        const { y, floor } = carCrewFit(spec, look, seat), k = look.scale;
        expect(y + floor * k, body).toBeCloseTo(spec.shape!.sill + 0.02, 6);
        // jen temeno: nejvyšších 22 cm postavy
        for (let v = 0; v < p.count; v++) {
          if (p.getY(v) < g.boundingBox!.max.y - 0.22) continue;
          ray.set(new THREE.Vector3(seat.x + p.getX(v) * k, 8, seat.z + p.getZ(v) * k), down);
          const roof = ray.intersectObject(car)[0]?.point.y;
          if (roof !== undefined) over = Math.max(over, y + p.getY(v) * k - roof);
        }
      }
      expect(over, body).toBeLessThan(0);
    }
  }, 60_000);
});

it('posádky služebních vozů mají služební oděv i v jednodušší postavě, civilní vozy ne', () => {
  for (const body of ['police', 'ambulance', 'fire', 'responseVan', 'wasteTruck'] as const) {
    const palette = generateWorker(7, { temp: 18 }).palette.slice();
    expect(crewUniform(body, palette), body).toBeDefined();
    expect(palette[PART.SLEEVE], body).toBe(palette[PART.TOP]);
    expect(palette[PART.SHOES], body).toBe(0x17191d);
  }
  const civil = generateWorker(7, { temp: 18 }).palette, palette = civil.slice();
  expect(crewUniform('sedan', palette)).toBeUndefined();
  expect(palette).toEqual(civil);
});
