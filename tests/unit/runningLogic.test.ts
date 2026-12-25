import { describe, expect, it } from 'vitest';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { sampleSportRun, startSportRun } from '../../src/missions/sportRun';
import { buildRunningCourse, pointOnRunningPath, RUNNING_ROUTES, runningHeights, runningProgress } from '../../src/sports/runningLogic';
import { readRoads } from '../../tools/lib/road-files.mjs';

const graph = new RoadGraph(readRoads());

describe('běžecké okruhy z pěšího grafu', () => {
  it.each(RUNNING_ROUTES)('$id: souvislá pěší trasa blízká ověřené délce, start se rovná cíli', definition => {
    const course = buildRunningCourse(graph, definition);
    expect(course).not.toBeNull();
    expect(course!.distanceMeters).toBeGreaterThan(definition.expectedMeters * 0.65);
    expect(course!.distanceMeters).toBeLessThan(definition.expectedMeters * 1.35);
    expect(course!.path.length).toBeGreaterThan(100);
    expect(Math.hypot(course!.path[0] - course!.path.at(-2)!, course!.path[1] - course!.path.at(-1)!)).toBeLessThan(0.1);
    expect(course!.sportRoute.gates.length).toBeGreaterThan(50);
    expect(course!.sportRoute.gates.at(-1)!.splitMeters).toBeUndefined();
    expect(course!.sportRoute.distanceMeters).toBe(course!.distanceMeters);
    expect(course!.sportRoute.splitMeters).toEqual(Array.from({ length: Math.floor((course!.distanceMeters - 1) / 1000) }, (_, i) => (i + 1) * 1000));
  });

  it.each(RUNNING_ROUTES)('$id: správné pořadí bran dokončí celý okruh a všechny mezičasy', definition => {
    const course = buildRunningCourse(graph, definition)!;
    let run = startSportRun(course.sportRoute, { ...course.start, y: 0 });
    for (let distance = 2; distance < course.distanceMeters && run.state === 'active'; distance += 2) {
      const point = pointOnRunningPath(course.path, course.cumulative, distance);
      run = sampleSportRun(run, { ...point, y: 0 }, 0.4);
    }
    if (run.state === 'active') {
      const point = pointOnRunningPath(course.path, course.cumulative, course.distanceMeters);
      run = sampleSportRun(run, { ...point, y: 0 }, 0.4);
    }
    expect(run.state).toBe('done');
    if (run.state === 'done') expect(run.result.splits).toHaveLength(course.sportRoute.splitMeters?.length ?? 0);
  });

  it('Náplavka měří 2,5 až 3,5 km a používá chodníky dvou mostů', () => {
    const definition = RUNNING_ROUTES.find(route => route.id === 'naplavka')!;
    const course = buildRunningCourse(graph, definition)!;

    expect(course.distanceMeters).toBeGreaterThanOrEqual(2500);
    expect(course.distanceMeters).toBeLessThanOrEqual(3500);
    expect([...new Set(course.bridgeSpans.map(span => span.name))]).toEqual(['Jiráskův most', 'most Legií']);
    for (const name of ['Jiráskův most', 'most Legií']) {
      const spanMeters = course.bridgeSpans.filter(span => span.name === name)
        .reduce((meters, span) => meters + span.to - span.from, 0);
      expect(spanMeters).toBeGreaterThan(200);
    }
  });

  it('výška trasy zůstane pod mostem, když pod ním běžec probíhá, a na mostě, když na něj vyběhne', () => {
    const path = [0, 0, 100, 0], cumulative = [0, 100];
    // mostovka ve výšce 8 m nad dráhou mezi 40 a 60 m; dotaz bez nápovědy by vrátil ji (jako Collision.groundAt)
    const under = (x: number, _z: number, hint: number) => x > 40 && x < 60 && 8 <= hint + 1.2 ? 8 : 0;
    const below = runningHeights(path, cumulative, under);
    for (const s of [0, 39, 50, 59, 100]) expect(below(s)).toBe(0);
    // nájezd stoupající na mostovku
    const ramp = (x: number, _z: number, hint: number) => x >= 40 ? (8 <= hint + 1.2 ? 8 : 0) : x * 0.2;
    const over = runningHeights(path, cumulative, ramp);
    expect(over(20)).toBeCloseTo(4);
    expect(over(60)).toBe(8);
  });

  it('progres se drží pořadí trasy i v místě, kde se okruh vrací poblíž startu', () => {
    const course = { path: [0, 0, 10, 0, 10, 10, 0, 0], cumulative: [0, 10, 20, 34.14], distanceMeters: 34.14 };
    expect(runningProgress(course, 8, 0, 0)).toBeCloseTo(8);
    expect(runningProgress(course, 1, 0, 8)).toBeGreaterThanOrEqual(8);
    expect(runningProgress(course, 8, 9, 15)).toBeGreaterThan(18);
  });
});
