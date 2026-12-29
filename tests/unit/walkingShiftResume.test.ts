import { expect, it } from 'vitest';
import { Jobs } from '../../src/activities/jobs/Jobs';
import { JOBS, resumeWalkingShift } from '../../src/activities/jobs/shift';
import { resumeUntil } from '../../src/core/GameTime';

it('stará pěší směna po načtení dostane zbývající čas místo okamžitého konce', () => {
  const saved = { day: 0, seconds: 50_000 };
  const shift = { job: 'stall' as const, done: 2, elapsed: 60, until: 52_000, work: null };
  const now = 1_767_000_000;
  const resumed = resumeWalkingShift(shift, saved, now);
  expect(resumed).toEqual({ ...shift, until: resumeUntil(shift.until, saved, now) });
  expect(resumed!.until).toBeGreaterThan(now);

  const [x, z] = JOBS.stall.route[2];
  const jobs = new Jobs({
    player: { pos: { x, y: 0, z } },
    time: { abs: now, today: { wd: 1 }, seconds: 12 * 3600 },
    hud: { notify() {}, setMission() {} },
    economy: { earn() {} },
    canTravel: true,
    offerInteraction() {},
  } as never, { extraApps: [], refresh() {} } as never, { waypoint: null }, () => false);
  jobs.load(resumed);
  jobs.update(0.1);
  expect(jobs.shift).toMatchObject({ job: 'stall', done: 2 });
  expect(jobs.shift!.until).toBeGreaterThan(now);
});

it('novější směna s koncem v time.abs se po načtení nemění', () => {
  const shift = { job: 'leaflets' as const, done: 1, elapsed: 30, until: 1_767_003_600, work: null };
  expect(resumeWalkingShift(shift, { day: 0, seconds: 50_000 }, 1_767_000_000)).toEqual(shift);
});
