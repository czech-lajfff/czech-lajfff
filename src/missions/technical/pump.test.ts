import { expect, it } from 'vitest';
import { flooded, job } from './pump.job';
import type { WeatherSample } from '../../city/realWeather';

it('pro skutečné počasí počítá jen silný déšť v uplynulých třech hodinách', () => {
  const obs = (t: number, rain: number) => ({ t, rain } as WeatherSample);
  const recent = (t: number, rain: number) => flooded({ sample: obs(15000,0), real: { fetchedAt: 15000, samples: [obs(t,rain)] }, wet: 1, snowCover: 0 });
  expect([recent(10000, 6), recent(0, 6), recent(16000, 6), recent(10000, 1)]).toEqual([true,false,false,false]);
  expect(flooded({ sample: null, real: null, wet: 0.9, snowCover: 0 })).toBe(true);
  expect(flooded({ sample: null, real: null, wet: 0.9, snowCover: 1 })).toBe(false);
  for (const step of [0,1]) expect(job.geometry(step, 8).attributes.position.count / 3).toBeLessThan(500);
});

it('až po připojení hadice může při čerpání klesat hladina, ne samotný stroj', () => {
  expect(job.geometry(0, 8).morphAttributes.position).toBeUndefined();
  const g = job.geometry(1, 8), before = g.attributes.position, dry = g.morphAttributes.position![0];
  expect(before.getY(0) - dry.getY(0)).toBeCloseTo(0.12);
  expect(before.getY(before.count - 1)).toBe(dry.getY(before.count - 1));
});
