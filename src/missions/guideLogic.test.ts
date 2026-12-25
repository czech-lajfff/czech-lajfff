import { describe, expect, it } from 'vitest';
import { sanitizeSave, SAVE_VERSION } from '../save/Save';
import { BODIES } from '../people/archetypes';
import { generatePerson } from '../people/generator';
import { PART } from '../people/rig';
import { MissionRunner, type Point } from './MissionRunner';
import {
  guideFacing, showsStop, GROUP_SIZE, GUIDE_BASE, GUIDE_STOPS, MEET_RADIUS, STOP_RADIUS, STOP_SECONDS, TOUR_LIMIT,
  offerTour, paceSample, pruneTrail, recordTrail, resumeTour, sanitizeGuide, touristSeeds,
} from './guideLogic';

const foot = { kind: 'foot' } as const;
const from = GUIDE_STOPS[0], to = GUIDE_STOPS[1];
const active = () => MissionRunner.accept(offerTour(), foot);
const escort = (p: Point) => Array.from({ length: GROUP_SIZE }, () => p);
const sample = (position: Point, dt: number, escorts = escort(position)) => ({ mode: foot, position, dt, escorts });

describe('Průvodce – mise a odměna', () => {
  it('hráč při výkladu stojí čelem ke skupině a jen chvíli ukazuje směrem k památce', () => {
    const guide = { x: 0, z: 0 }, people = [{ x: -1, z: -2 }, { x: 1, z: -2 }], look = { x: 0.1, z: 20 };
    expect(Math.cos(guideFacing(guide, people, look, false) - Math.PI)).toBeCloseTo(1);
    const h = guideFacing(guide, people, look, true);
    expect(Math.cos(h - Math.PI)).toBeCloseTo(Math.cos(0.8));
    expect(Math.sin(h)).toBeGreaterThan(0.5);
    expect([0.1, 3.9, 4.5, 6.3, 6.5, 8].map(showsStop)).toEqual([false, false, true, true, false, false]);
  });

  it('nepřeskočí pořadí ani neuzná výklad bez celé skupiny; odchod přeruší výklad', () => {
    const m = active();
    expect(MissionRunner.advance(m, sample(to, STOP_SECONDS)).step).toBe(0);
    expect(MissionRunner.advance(m, sample(from, STOP_SECONDS, [])).step).toBe(0);
    expect(MissionRunner.advance(m, sample(from, STOP_SECONDS, [from, from, from])).step).toBe(0);
    expect(MissionRunner.advance(m, sample(from, STOP_SECONDS, [from, from, from, to])).step).toBe(0);
    const partial = MissionRunner.advance(m, sample(from, STOP_SECONDS / 2));
    expect(partial.progress).toBe(STOP_SECONDS / 2);
    const away = MissionRunner.advance(partial, sample(to, 1));
    expect(away.progress).toBe(0);
    expect(MissionRunner.advance(away, sample(from, STOP_SECONDS / 2)).step).toBe(0);
    expect(MissionRunner.advance(away, sample(from, STOP_SECONDS)).step).toBe(1);
  });

  it('na okraji zastávky stačí, aby turisté došli na doslech', () => {
    const p = { x: from.x + STOP_RADIUS - 0.1, z: from.z };
    const nearby = escort({ x: p.x + 3, z: p.z });
    expect(MissionRunner.advance(active(), sample(p, STOP_SECONDS, nearby)).step).toBe(1);
  });

  it('hodnotí čas i zaostávání a vyplatí jen na hraně dokončení', () => {
    const m = active();
    let before = MissionRunner.advance(m, sample(from, STOP_SECONDS));
    before = MissionRunner.advance(before, sample(to, STOP_SECONDS));
    const last = GUIDE_STOPS[2];
    const fast = MissionRunner.advance(before, sample(last, STOP_SECONDS));
    expect(fast.rating).toEqual({ stars: 5, pay: GUIDE_BASE, tip: 15 });
    expect(MissionRunner.payout(before, fast)).toBe(GUIDE_BASE + 15);
    expect(MissionRunner.payout(fast, fast)).toBe(0);
    const slow = MissionRunner.advance(before, { ...sample(last, TOUR_LIMIT - 2 * STOP_SECONDS), roughEvents: 1 });
    expect(slow.rating).toEqual({ stars: 3, pay: GUIDE_BASE, tip: 0 });
  });

  it('odmítne start ve vozidle a nedá peníze po změně režimu nebo vypršení času', () => {
    const vehicle = { kind: 'vehicle', id: 'cab' } as const;
    expect(MissionRunner.accept(offerTour(), vehicle).state).toBe('offered');
    const m = active();
    const wrongMode = MissionRunner.advance(m, { ...sample(from, 1), mode: vehicle });
    const timedOut = MissionRunner.advance(m, sample(from, TOUR_LIMIT + 1));
    expect(wrongMode.failure).toBe('mode');
    expect(timedOut.failure).toBe('timeout');
    expect(MissionRunner.payout(m, timedOut)).toBe(0);
  });
});

describe('Průvodce – stopa a uložení', () => {
  it('ve fallbacku vybírá čtyři různé seedy se stejnou geometrií i v zimě', () => {
    for (const w of [{ temp: 24 }, { temp: 8, rain: 1 }, { temp: -4, snow: 0.6 }]) {
      const seeds = touristSeeds(w, true);
      expect(new Set(seeds).size).toBe(GROUP_SIZE);
      expect(new Set(seeds.map(s => generatePerson(s, w).arch)).size).toBe(1);
    }
  });

  it('skupina je smíšená, sousedé se liší vlasy a každá prohlídka má jiné lidi', () => {
    const seen = new Set<number>();
    for (let tour = 0; tour < 200; tour++) {
      const seeds = touristSeeds({ temp: 24 }, false, tour);
      // uložená prohlídka se po načtení za jiného počasí obnoví se stejnými lidmi
      expect(touristSeeds({ temp: -4, snow: 0.6 }, false, tour)).toEqual(seeds);
      const people = seeds.map(s => generatePerson(s, { temp: 24 }, undefined, 'centre'));
      const bodies = people.map(p => BODIES[p.body]), colors = people.map(p => p.palette[PART.HAIR]);
      expect(bodies.some(b => b.kind === 'child')).toBe(false);
      expect(new Set(bodies.map(b => b.female)).size).toBe(2);
      expect(new Set(bodies.map((b, i) => `${b.hair}:${colors[i]}`)).size).toBe(GROUP_SIZE);
      colors.forEach((c, i) => { if (i) expect(c).not.toBe(colors[i - 1]); });
      seeds.forEach(s => seen.add(s));
    }
    expect(seen.size).toBe(200 * GROUP_SIZE);
    expect(touristSeeds({ temp: 24 }, false, Number.MAX_SAFE_INTEGER)).toHaveLength(GROUP_SIZE);
  });

  it('drží rozestupy, neukládá šum a omezuje velikost stopy', () => {
    const path = [{ x: 0, z: 0 }];
    expect(recordTrail(path, path[0], { x: 0.1, z: 0 })).toBe(true);
    expect(path).toHaveLength(1);
    expect(recordTrail(path, path[0], { x: 10, z: 0 })).toBe(false);
    for (let x = 1; x < 60; x++) expect(recordTrail(path, path.at(-1)!, { x, z: 0 })).toBe(true);
    expect(recordTrail(path, path.at(-1)!, { x: 60, z: 0 })).toBe(false);
    path.pop();
    const cursors = [59, 58, 57, 56];
    pruneTrail(path, cursors);
    expect(path.map(p => p.x)).toEqual([56, 57, 58, 59]);
    expect(cursors).toEqual([3, 2, 1, 0]);
  });

  it('zaostávání počítá až po překročení hranice a znovu teprve po dojití', () => {
    expect(paceSample(false, 11)).toEqual({ waiting: true, roughEvents: 1 });
    expect(paceSample(true, 9)).toEqual({ waiting: true, roughEvents: 0 });
    expect(paceSample(true, 6)).toEqual({ waiting: false, roughEvents: 0 });
  });

  const def = { pos: [0, 0] as [number, number], heading: 0, money: 1500 };
  const courier = { deliveries: 3, earned: 120, ratingSum: 13, last: { stars: 4, reward: 38 } };

  it('migrace v4 zachová pozici, peníze a celý účet kurýra', () => {
    const save = sanitizeSave({ v: 4, pos: [33, 55], money: 42, courier }, def)!;
    expect(save).toMatchObject({ v: SAVE_VERSION, pos: [33, 55], money: 42, jobs: { stats: { courier }, interrupted: null } });
    expect(save.jobs.guide).toBeUndefined();
  });

  it('původní save větve s v5 a vrchními poli obnoví prohlídku i účet kurýra', () => {
    const running = {
      step: 1, clock: 35, progress: 3, roughEvents: 1, waiting: true,
      trail: [{ x: to.x, z: to.z }], cursors: [1, 0, 0, 0], people: escort({ x: to.x, z: to.z }),
    };
    const guide = { completed: 2, best: 5, active: running };
    const migrated = sanitizeSave({ v: 5, courier, guide }, def)!;
    expect(migrated.jobs).toMatchObject({ stats: { courier }, guide });
    expect(sanitizeSave(JSON.parse(JSON.stringify(migrated)), def)).toEqual(migrated);
    const loaded = migrated.jobs.guide!;
    expect(resumeTour(loaded.active!)).toMatchObject({ state: 'active', step: 1, clock: 35, progress: 3, roughEvents: 1 });
    expect(sanitizeGuide({ ...loaded, active: { ...running, step: 9 } })).toEqual({ completed: 2, best: 5 });
    expect(sanitizeGuide({ active: { ...running, trail: [{ x: NaN, z: 1 }] } }).active).toBeUndefined();
    const meetEdge = { x: to.x + MEET_RADIUS, z: to.z };
    expect(sanitizeGuide({ active: { ...running, trail: [...running.trail, meetEdge] } }).active?.trail.at(-1)).toEqual(meetEdge);
  });
});
