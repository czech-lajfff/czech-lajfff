import { describe, expect, it } from 'vitest';
import { Transit, watchedStartReleased, watchedStartS } from '../../src/transit/Transit';
import { HISTORIC_41_STOPS } from '../../src/transit/historicTramSchedule';

describe('sledovaný nástup na výchozí zastávce', () => {
  it('běžná linka pustí vůz jen u začátku trasy', () => {
    expect(watchedStartS(0)).toBe(0);
    expect(watchedStartS(0.4)).toBe(0);
    expect(watchedStartReleased(0.2, 0, 31, true)).toBe(true);
    expect(watchedStartReleased(1.2, 0, 31, true)).toBe(false);
    expect(watchedStartReleased(0.2, 0, 10, true)).toBe(false);
    expect(watchedStartReleased(0.2, 0, 31, false)).toBe(false);
  });

  it('linka s výchozí zastávkou za nájezdem pustí vůz u stopS[0]', () => {
    expect(watchedStartS(22)).toBe(22);
    expect(watchedStartReleased(22, 22, 31, true)).toBe(true);
    expect(watchedStartReleased(0.2, 22, 31, true)).toBe(false);
    expect(watchedStartReleased(22, 22, 31, false)).toBe(false);
  });
});


it('linka 41 po čekání v záběru zůstane na zastávce i při zastavených hodinách', () => {
  const focus = { x: 22, z: 0 };
  const time = { today: { y: 2026, m: 9, d: 5, wd: 6 }, seconds: 37800 };
  const car = {
    line: { historic: true, stopS: HISTORIC_41_STOPS.map((_, i) => 22 + i * 500), track: { within: () => true } },
    mesh: { visible: false }, stoppedAt: -1,
  };
  const transit = Object.assign(Object.create(Transit.prototype), {
    ctx: { gameMode: 'sports', time }, focus, spacing: Object.assign(new Set(), {
      remove: () => {}, free: () => true, hold: () => Infinity,
    }),
    closure: { ranges: () => [] }, carSeen: () => true,
    place: () => { car.mesh.visible = true; },
  });
  const tick = () => transit.updateHistoricCar(car, 0.05, focus);
  for (let i = 0; i < 599; i++) tick();
  expect(car.mesh.visible).toBe(false);
  for (let i = 0; i < 21; i++) tick();
  expect(car.mesh.visible).toBe(true);
  expect(car.stoppedAt).toBe(0);
  time.seconds += 60;
  tick();
  expect(car.stoppedAt).toBe(-1);
});
