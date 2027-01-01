import { describe, expect, it } from 'vitest';
import { coneFit, heldCone } from '../../src/transit/transitLamps';
import { MAX_BEAMS, VehicleBeams, type BeamSource } from '../../src/vehicles/beams';

/** dlouhá tramvaj na vydutém profilu: před čelem (16 m od středu) vozovka prudce stoupá */
const road = (_x: number, z: number) => (z < 12 ? 0.02 * z : 0.24 + 0.1 * (z - 12));
const beam = (): BeamSource => ({ x: 0, y: 0, z: 0, h: 0, length: 31.5, half: 0.8, headY: 1, tailY: 1.2, slope: 0.02, brake: false });

describe('kužel světlometu tramvaje', () => {
  it('začíná na vozovce u čela, neprochází pod ní a vůz nemění', () => {
    const b = beam(), [y, slope] = coneFit(b, road), half = 31.5 / 2, cone = (s: number) => y + 0.12 + slope * (half + s);
    for (const s of [0, 6, 10, 14]) expect(cone(s)).toBeGreaterThanOrEqual(road(0, half + s) + 0.1);
    expect(cone(0)).toBeCloseTo(road(0, half) + 0.12);
    expect([b.y, b.slope, b.headY, b.tailY]).toEqual([0, 0.02, 1, 1.2]);
  });

  it('kužel dostane vlastní výšku a sklon, záře a mokrý odraz zůstanou podle vozu', () => {
    const beams = new VehicleBeams(), g = beams.mesh.geometry, read = (name: string, n: number) => Array.from(g.attributes[name].array.slice(0, n));
    beams.begin(1);
    beams.add({ ...beam(), cone: () => [-1, 0.1] });
    expect(read('iCone', 2)).toEqual([-1, expect.closeTo(0.1)]);
    expect(read('iPos', 2)).toEqual([0, 0]);
    expect(read('iDim', 4)).toEqual([31.5, expect.closeTo(0.8), 1, expect.closeTo(1.2)]);
    expect(g.attributes.iTail.array[1]).toBeCloseTo(0.02);
    beams.begin(1);
    beams.add(beam());
    expect(read('iCone', 2)).toEqual([0, expect.closeTo(0.02)]);
  });

  it('plný počet světel kužel ani nepočítá', () => {
    const beams = new VehicleBeams();
    let calls = 0;
    beams.begin(1);
    for (let i = 0; i <= MAX_BEAMS; i++) beams.add({ ...beam(), cone: () => { calls++; return [0, 0]; } });
    expect(calls).toBe(MAX_BEAMS);
  });

  it('stojící vůz a posun pod půl metru výšku vozovky znovu neměří', () => {
    const cones = heldCone(), car = {};
    let asked = 0;
    const height = (x: number, z: number) => { asked++; return road(x, z); };
    cones(car, beam(), height);
    const once = asked;
    cones(car, beam(), height);
    cones(car, { ...beam(), z: 0.4 }, height);
    expect(asked).toBe(once);
    cones(car, { ...beam(), z: 0.6 }, height);
    expect(asked).toBe(once * 2);
  });
});
