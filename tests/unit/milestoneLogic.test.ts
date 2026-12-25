import { describe, expect, it } from 'vitest';
import {
  CAREERS, SEASONS, WALKING_JOBS, challengeProgress, createDailyBoard, emptyMilestones,
  recordCareer, recordSport, recordVisit, type Career,
} from '../../src/activities/milestoneLogic';

const boardInput = {
  date: '2026-12-18', weekday: 5, seconds: 12 * 3600, month: 12, weather: 'clear',
  photos: [], photoTargets: ['orloj', 'hrad', 'letna'], weatherSafePhotos: ['orloj', 'hrad'],
  visitTargets: ['orloj', 'hrad', 'letna', 'stromovka'], winterSafeVisits: ['orloj', 'hrad', 'stromovka'],
};

describe('milestoneLogic záznamy', () => {
  it('recordCareer přidá kariéru jen jednou a podruhé vrátí týž stav', () => {
    const empty = emptyMilestones();
    const once = recordCareer(empty, 'taxi');
    expect(once.careers).toEqual(['taxi']);
    expect(empty.careers).toEqual([]);
    expect(recordCareer(once, 'taxi')).toBe(once);
    expect(recordCareer(once, 'bus').careers).toEqual(['taxi', 'bus']);
  });

  it('recordSport bere jen platná id a duplicity nechává beze změny', () => {
    const empty = emptyMilestones();
    const once = recordSport(empty, 'race');
    expect(once.sports).toEqual(['race']);
    expect(recordSport(once, 'race')).toBe(once);
    for (const bad of ['', 'Bad', 'a b', '-race', 'race!', 'a'.repeat(65)]) {
      expect(recordSport(once, bad)).toBe(once);
    }
    expect(recordSport(once, 'a'.repeat(64)).sports).toContain('a'.repeat(64));
    expect(recordSport(once, 'swim_2').sports).toEqual(['race', 'swim_2']);
  });

  it('recordVisit splní jen odpovídající nedokončenou denní výzvu, jinak vrátí týž stav', () => {
    const state = { ...emptyMilestones(), daily: createDailyBoard(boardInput) };
    const visit = state.daily.challenges.find(c => c.kind === 'visit')!;
    const done = recordVisit(state, visit.target);
    expect(done).not.toBe(state);
    expect(done.daily!.challenges.find(c => c.id === visit.id)?.done).toBe(true);
    expect(recordVisit(done, visit.target)).toBe(done);
    expect(recordVisit(state, 'not-the-target')).toBe(state);
    expect(recordVisit(emptyMilestones(), visit.target)).toEqual(emptyMilestones());
  });

  it('challengeProgress počítá hotové úkoly a bez desky předpokládá tři úkoly', () => {
    expect(challengeProgress(null)).toEqual({ done: 0, total: 3 });
    const state = { ...emptyMilestones(), daily: createDailyBoard(boardInput) };
    expect(challengeProgress(state.daily)).toEqual({ done: 0, total: 3 });
    const visit = state.daily.challenges.find(c => c.kind === 'visit')!;
    const done = recordVisit(state, visit.target);
    expect(challengeProgress(done.daily)).toEqual({ done: 1, total: 3 });
    const allDone = {
      ...state.daily,
      challenges: state.daily.challenges.map(c => ({ ...c, done: true })),
    };
    expect(challengeProgress(allDone)).toEqual({ done: 3, total: 3 });
    expect(challengeProgress({ ...state.daily, challenges: [] })).toEqual({ done: 0, total: 0 });
  });

  it('katalogy kariér, sezón a pěších prací drží očekávaná id', () => {
    expect(CAREERS).toEqual(['taxi', 'courier', 'tram', 'bus', 'trolleybus', 'ferry', 'maintenance', 'waste', 'inspector']);
    expect(SEASONS).toEqual(['winter', 'spring', 'summer', 'autumn']);
    expect(WALKING_JOBS).toEqual(['stall', 'windows', 'leaflets', 'upkeep']);
    const careers: Career[] = [...CAREERS];
    expect(careers).toHaveLength(9);
  });
});
