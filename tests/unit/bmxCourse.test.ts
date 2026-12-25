import { describe, expect, it } from 'vitest';
import { bmxClosure, bmxLapRoute, bmxSiteContains, PUMP_TRACK, pumpTrackHeight, U_RAMP, uRampHeight } from '../../src/world/bmxCourse';
import { anchor, park } from '../../src/world/skatepark';

const dryNoon = { hour: 12, rain: 0, snow: 0, fog: 0, wet: 0, snowCover: 0 };

describe('pražské BMX sportoviště', () => {
  it('použije jen doložený veřejný venkovní polygon z již dodaných OSM dat', () => {
    expect(park?.osm).toBe('way/98836453');
    expect(park?.access).toBe('yes');
    expect(anchor).not.toBeNull();
    expect(bmxSiteContains(anchor![0], anchor![1])).toBe(true);
    expect(bmxSiteContains(anchor![0] + 60, anchor![1] + 60)).toBe(false);
  });

  it('pumptrack je uzavřený, s nízkými vlnami; U-rampa má rovné dno a plynulý přechod', () => {
    expect(pumpTrackHeight(PUMP_TRACK.x + PUMP_TRACK.rx, PUMP_TRACK.z)).toBeCloseTo(0.055, 3);
    expect(pumpTrackHeight(PUMP_TRACK.x, PUMP_TRACK.z)).toBeUndefined();
    expect(uRampHeight(U_RAMP.x, U_RAMP.z)).toBeCloseTo(0.06, 3);
    expect(uRampHeight(U_RAMP.x + U_RAMP.flatHalf + U_RAMP.transition, U_RAMP.z)).toBeCloseTo(2.46, 2);
    expect(uRampHeight(U_RAMP.x + U_RAMP.flatHalf + U_RAMP.transition + U_RAMP.deck + 0.1, U_RAMP.z)).toBeUndefined();
  });

  it('dodrží otevírací dobu a uzavření za mokra, sněhu, náledí a špatné viditelnosti', () => {
    expect(bmxClosure({ ...dryNoon, hour: 7.99 })).toBe('hours');
    expect(bmxClosure({ ...dryNoon, hour: 8 })).toBeNull();
    expect(bmxClosure({ ...dryNoon, hour: 21.99 })).toBeNull();
    expect(bmxClosure({ ...dryNoon, hour: 22 })).toBe('hours');
    expect(bmxClosure({ ...dryNoon, rain: 0.5 })).toBe('wet');
    expect(bmxClosure({ ...dryNoon, wet: 0.1 })).toBe('wet');
    expect(bmxClosure({ ...dryNoon, snow: 0.2 })).toBe('snow');
    expect(bmxClosure({ ...dryNoon, snowCover: 0.02 })).toBe('snow');
    expect(bmxClosure({ ...dryNoon, fog: 0.8 })).toBe('visibility');
  });

  it('měřený okruh má stabilní identifikátor, čtyři směrové brány a výšku povrchu', () => {
    const route = bmxLapRoute(100, 200, () => 4.2);
    expect(route).toMatchObject({ id: 'bmx-prazacka', discipline: 'bmx', maxStep: 2.5 });
    expect(route.gates).toHaveLength(5);
    expect(route.gates.every(g => g.minY === 3.95 && g.maxY === 6.4)).toBe(true);
    expect(route.gates[0].a.z).toBe(200 + PUMP_TRACK.z);
    expect(route.gates[1].b.x).toBe(100 + PUMP_TRACK.x);
    expect(route.gates[4]).toEqual(route.gates[0]);
  });
});
