import { expect, it } from 'vitest';
import { shouldPlayHourlyBell } from '../../src/audio/titleAmbienceLogic';
import { TitleIdle, titleClock, titleMotion } from '../../src/ui/titleIdle';

it('oběh dobrzdí a nehybný obraz překreslí jen jednou po příchodu dat', () => {
  const idle = new TitleIdle();
  expect([0, 29000, 29500, 30000, 60000].map(titleMotion)).toEqual([1, 1, .5, 0, 0]);
  expect(idle.step(30000, 1)).toEqual({ speed: 0, reuse: false });
  expect(idle.step(30100, 1)).toBeNull();
  expect(idle.step(31000, 2)).toEqual({ speed: 0, reuse: false });
  expect(idle.step(31100, 2)).toBeNull();
  expect(idle.step(0, 2)?.speed).toBe(1);
});

it('odraz má tříkrokový cyklus, po návratu nebo změně velikosti začne novým obrazem', () => {
  const idle = new TitleIdle();
  expect(Array.from({ length: 5 }, (_, i) => idle.step(i * 32, 1)?.reuse)).toEqual([false, true, true, false, true]);
  idle.reset();
  expect(idle.step(0, 1)?.reuse).toBe(false);
});

it('v klidu zazvoní v celou a po probuzení zvon neopakuje', () => {
  const idle = new TitleIdle();
  const clock = { abs: 3599, update(dt: number) { expect(dt).toBe(0); this.abs++; } };
  const last = titleClock(clock, !!idle.step(30000, 1));
  const hour = titleClock(clock, !!idle.step(31000, 1));
  expect(shouldPlayHourlyBell(last, hour)).toBe(true);
  clock.abs = 3660;
  const awake = titleClock(clock, !!idle.step(0, 1));
  expect(awake).toBe(3660);
  expect(shouldPlayHourlyBell(hour, awake)).toBe(false);
});
