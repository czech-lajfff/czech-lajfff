// Vnitřek vozu pro cestujícího v nízké až vysoké kvalitě a dutý spodek vozů MHD.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { RIDER_EYE, RIDER_LEAN, rideGeometry, rideSeat, rideSeats, rideSpec, type RideKind } from '../../src/transit/rideCabin';
import { busGeometry, BUS_COLORS, HIGH_FLOOR, LOW_FLOOR, tramGeometry, TRAM_TYPES, type TramKind } from '../../src/transit/models';
import { triCount } from '../../src/vehicles/colorGeo';

const KINDS: RideKind[] = ['articulated', 'short', 'kt8', '15t', '52t', 'bus', 'busLong', 'trolley', 'historic', 'train', 'single'];
const hit = (g: THREE.BufferGeometry, from: number[], dir: number[]): number => {
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  return new THREE.Raycaster(new THREE.Vector3(...from), new THREE.Vector3(...dir).normalize()).intersectObject(mesh)[0]?.distance ?? Infinity;
};

describe('sedadlo cestujícího', () => {
  it.each(KINDS)('%s: z očí je vidět ven oknem i dopředu vozem a nad hlavou je strop', (kind) => {
    const s = rideSpec(kind), g = rideGeometry(kind), { x, z } = rideSeat(s), eye = [x, s.floor + RIDER_EYE, z + RIDER_LEAN];
    expect(eye[1]).toBeGreaterThan(s.belt + 0.05);
    expect(eye[1]).toBeLessThan(s.top - 0.1);
    // pravým oknem ven aspoň v polovině směrů, sloupky mohou krýt jen část
    const out = Array.from({ length: 21 }, (_, i) => hit(g, eye, [-1, 0, (i - 10) * 0.09]));
    expect(out.filter((d) => d === Infinity).length).toBeGreaterThan(12);
    expect(hit(g, eye, [0.12, 0, 1])).toBeGreaterThan(1.2);
    expect(hit(g, eye, [0, 1, 0])).toBeLessThan(1.4);
    // nic blíž, než kde kamera ořezává
    for (let a = 0; a < 24; a++) expect(hit(g, eye, [Math.sin(a * Math.PI / 12), 0, Math.cos(a * Math.PI / 12)])).toBeGreaterThan(0.3);
    expect(triCount(g)).toBeLessThan(6500);
    // barvy nesou značku vnitřku (+2) nebo stropního světla (+4)
    expect(Math.min(...g.attributes.color.array)).toBeGreaterThanOrEqual(2);
  });

  it('sedadla nestojí ve dveřích a vejdou se do vozu', () => {
    for (const kind of KINDS) {
      const s = rideSpec(kind), seats = rideSeats(s);
      expect(seats.length).toBeGreaterThan(6);
      for (const p of seats) expect(s.sections.some((c) => p.z > c.z0 && p.z < c.z1 && !c.doors.some((d) => (!d.side || d.side === Math.sign(p.x)) && Math.abs(d.z - p.z) < d.w / 2 + 0.3))).toBe(true);
    }
  });
});

describe('spodek vozů MHD', () => {
  it('kabina řidiče i místa cestujících jsou nad podlahou volné', () => {
    const cases: [THREE.BufferGeometry, number, number][] = (Object.keys(TRAM_TYPES) as TramKind[])
      .map((k) => [tramGeometry(k), TRAM_TYPES[k].carLength / 2, k === 'short' ? HIGH_FLOOR : LOW_FLOOR]);
    cases.push([busGeometry(BUS_COLORS[0]), 6, LOW_FLOOR]);
    for (const [g, front, floor] of cases) {
      // shora z výšky očí: první plocha pod řidičem je podlaha, ne vršek plného spodku
      expect(hit(g, [0.1, floor + 1.15, front - 1.25], [0, -1, 0])).toBeCloseTo(1.15, 1);
      // ruce před tělem mají volno až k pultu
      expect(hit(g, [0.25, floor + 0.6, front - 1.25], [0, 0, 1])).toBeGreaterThan(0.45);
      expect(hit(g, [0.75, floor + 1.15, front - 3.6], [0, -1, 0])).toBeCloseTo(1.15, 1);
    }
  });
});
