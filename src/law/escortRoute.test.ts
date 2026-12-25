import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { marathonDate, marathonRoadClosed } from '../attractions/calendar';
import marathon from '../data/marathonRoute.json';
import type { ServicesData } from '../data/services';
import { RoadGraph } from '../roads/RoadGraph';
import { nearestPoliceSite } from './custodyLogic';
import { escortRoute } from './escortRoute';

const graph = new RoadGraph(readRoads());
const { sites } = JSON.parse(readFileSync('public/data/services.json', 'utf8')) as ServicesData;
const police = sites.filter((s): s is (typeof sites)[number] & { kind: 'police' } => s.kind === 'police');
const samples = marathon.samples, km = (i: number) => i / samples.length * 42.195;
const { day } = marathonDate(2027), hour = 9;
const closed = new Set(samples.filter((_, i) => marathonRoadClosed(day, hour, km(i))).map(s => s[0] | 0));
const crossed = (route: { steps: { edge: number }[] }) => route.steps.filter(s => closed.has(s.edge)).length;

describe('odvoz zadrženého při maratonu', () => {
  it('se vyhne uzavřené trati i při zadržení přímo na ní', () => {
    let before = 0, clear = 0, all = 0;
    for (let i = 0; i < samples.length; i += 200) {
      if (!closed.has(samples[i][0] | 0)) continue;
      const start = graph.pointAt(samples[i][0] | 0, samples[i][1] / 10), site = nearestPoliceSite(police, start)!;
      const old = escortRoute(graph, start, site.drive, () => false), now = escortRoute(graph, start, site.drive, e => closed.has(e));
      expect(now === null).toBe(old === null);
      if (!old || !now) continue;
      all++;
      if (crossed(old)) before++;
      if (!crossed(now)) clear++;
    }
    expect(before).toBeGreaterThan(all / 2);
    // zbytek jsou místa sevřená tratí, odkud volný výjezd nevede
    expect(clear).toBeGreaterThan(all / 2);
  });

  it('když jiná cesta není, projede i uzavřenou ulicí', () => {
    const start = graph.pointAt(samples[1000][0] | 0, samples[1000][1] / 10), site = nearestPoliceSite(police, start)!;
    const free = escortRoute(graph, start, site.drive, () => false);
    expect(free).not.toBeNull();
    expect(escortRoute(graph, start, site.drive, () => true)).toEqual(free);
  });
});
