import { expect, it } from 'vitest';
import { job } from './oil.job';

it('posyp zachová obrys úniku, přidá granulát a nepřekročí rozpočet jedné dávky', () => {
  const a = job.geometry(0, 8), b = job.geometry(1, 8);
  expect(job.blocksRoad).toBe(true);
  expect(job.steps.map(s => s.label)).toEqual(['tech.spread','tech.collect']);
  expect(b.attributes.position.array.slice(0,126)).toEqual(a.attributes.position.array.slice(0,126));
  expect(b.attributes.color.getX(0)).toBeGreaterThan(a.attributes.color.getX(0));
  expect([a.attributes.position.count / 3, b.attributes.position.count / 3]).toEqual([80,290]);
  expect(b.groups).toHaveLength(0);
});
