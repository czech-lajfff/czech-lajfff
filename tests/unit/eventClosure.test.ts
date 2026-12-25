import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Polyline } from '../../src/core/util';
import { marathonRoadClosedAtMinute } from '../../src/attractions/marathonLogic';
import { closedAt, closureStop, EventClosure } from '../../src/transit/eventClosure';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { drive, stopsAlong } from '../../src/transit/transitMotion';
import { tramTrack } from '../../src/transit/tramTrack';

const line = new Polyline([0, 0, 0, 2000]), stopS = [50, 400, 800, 1200, 1900];
const course = (open = false) => ({ key: open ? 'o' : 'z', closed: () => !open, points: [[-300, 1000, 0], [0, 1000, 0.3], [2, 1040, 0.34], [2, 1100, 0.4], [300, 1100, 0.7]].flatMap(([x, z, km], i, all) => {
  if (!i) return [{ x, z, km }];
  const [a, b, c] = all[i - 1], n = Math.ceil(Math.hypot(x - a, z - b) / 20);
  return Array.from({ length: n }, (_, k) => ({ x: a + (x - a) * (k + 1) / n, z: b + (z - b) * (k + 1) / n, km: c + (km - c) * (k + 1) / n }));
}) });
const ready = (track: Polyline, c: Parameters<EventClosure['set']>[0]) => { const e = new EventClosure(); e.set(c); e.prepare(track); return e; };

describe('výluka MHD při závodu', () => {
  it('úsek na trati je zavřený, jen dokud ji pořadatel drží', () => {
    const [from, to, ...rest] = ready(line, course()).ranges(line);
    expect(rest).toEqual([]);
    expect(from).toBeGreaterThan(985); expect(from).toBeLessThan(1000);
    expect(to).toBeGreaterThan(1095); expect(to).toBeLessThan(1110);
    expect(ready(line, course(true)).ranges(line)).toEqual([]);
    const e = ready(line, course());
    e.set(null);
    expect(e.ranges(line)).toEqual([]);
  });

  it('vůz skončí na poslední zastávce před tratí a po závodě jede dál', () => {
    const e = ready(line, course()), car = { line: { track: line, stopS }, kind: 'tram' as const, s: 60, speed: 0, dwell: 0, next: 1, stoppedAt: -1, length: 30 };
    let ended = 0;
    for (let t = 0; t < 400; t += 0.1) {
      if (car.dwell > 0) { car.dwell -= 0.1; continue; }
      const end = closureStop(e.ranges(line), stopS, car);
      if (end.ended) ended ||= t;
      drive(car, 0.1, end.hold);
    }
    expect(ended).toBeGreaterThan(0);
    expect(car.s).toBeCloseTo(800, 0);
    e.set(course(true));
    for (let t = 0; t < 120; t += 0.1) if (car.dwell > 0) car.dwell -= 0.1; else drive(car, 0.1, closureStop(e.ranges(line), stopS, car).hold);
    expect(car.s).toBeGreaterThan(1100);
  });

  it('vůz zastižený uvnitř úseku ho dojede, mezi zastávkou a tratí zastaví před ní', () => {
    const r = [1000, 1100];
    expect(closureStop(r, stopS, { s: 1050, next: 3, dwell: 0, speed: 5 })).toEqual({ hold: Infinity, ended: false });
    expect(closureStop(r, stopS, { s: 900, next: 3, dwell: 0, speed: 5 }).hold).toBe(994);
    expect(closureStop(r, stopS, { s: 994, next: 3, dwell: 0, speed: 0 }).ended).toBe(true);
    expect(closedAt(r, 1050)).toBe(true);
    expect(closedAt(r, 1150)).toBe(false);
  });

  it('skutečná trať maratonu zavře tramvaje na nábřeží, v noci po závodě žádnou', () => {
    const graph = new RoadGraph(readRoads()), points: { x: number; z: number; km: number }[] = [];
    for (const [edge, dm] of (JSON.parse(readFileSync('src/data/marathonRoute.json', 'utf8')) as { samples: [number, number][] }).samples) {
      const { x, z } = graph.pointAt(edge, dm / 10), last = points.at(-1);
      points.push({ x, z, km: last ? last.km + Math.hypot(x - last.x, z - last.z) / 1000 : 0 });
    }
    const { routes } = JSON.parse(readFileSync('public/data/transit.json', 'utf8'));
    let minute = 10 * 60;
    const e = new EventClosure(), at = (m: number) => { minute = m; e.set({ points, closed: (km) => marathonRoadClosedAtMinute(minute, km), key: `${m}` }); };
    at(10 * 60);
    let shut = 0, free = 0;
    const names = new Set<string>();
    for (const r of routes) if (r.mode === 'tram') for (const v of r.variants) {
      const t = new Polyline(tramTrack(r, v));
      e.prepare(t);
      if (e.ranges(t).length) { shut++; names.add(r.short); expect(stopsAlong(t, v.stops).length).toBeGreaterThan(1); } else free++;
    }
    expect(shut).toBeGreaterThan(5);
    expect(free).toBeGreaterThan(0);
    expect(names).toContain('17'); // Dvořákovo a Smetanovo nábřeží
  });
});
