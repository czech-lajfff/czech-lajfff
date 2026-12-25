import { expect, it } from 'vitest';
import { serviceRoute } from '../../src/interiors/interiorPeople';
import { roomPlan } from '../../src/interiors/roomPlan';

it('obsluha obejde pult mimo frontu a stoly ve všech šířkách místnosti', () => {
  for (let seed = 0; seed < 100; seed++) {
    const {W,D,tables} = roomPlan('pub',seed);
    const home = {x:.12*W,z:-D/2+.6};
    const route = serviceRoute(home, tables);
    const [turn, stop] = route;
    expect(turn.z).toBe(home.z);
    expect(turn.x).toBeGreaterThan(W*.25+.4);
    expect(turn.x).toBeLessThan(W/2-.35);
    expect(stop.x).toBe(turn.x);
    expect(stop.z).toBe(tables[1].z);
    expect(route.slice(1,-2).map(p => p.z)).toEqual(tables.filter(t => t.x > 0).map(t => t.z));
    expect(route.at(-2)).toEqual(turn);
    expect(route.at(-1)).toEqual(home);
  }
});
