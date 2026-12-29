import { describe, expect, it, vi } from 'vitest';
import type { GameCtx } from '../core/ctx';
import type { Interiors } from '../interiors/Interiors';
import { UrnaExerciseJob } from './UrnaExerciseJob';
import {
  acceptUrnaExercise,
  advanceUrnaExercise,
  arriveAtUrnaHandover,
  cancelUrnaExercise,
  canReturnWithUrnaVolunteer,
  checkUrnaExerciseRoom,
  completeUrnaHandover,
  newUrnaExerciseState,
  returnWithUrnaVolunteer,
} from './urnaExercise';

describe('fiktivní cvičení URNA', () => {
  it('přijme pouze jednu hru a jen ve Sportech', () => {
    const idle = newUrnaExerciseState();
    for (const mode of ['real-life', 'multiplayer', 'mmo', 'god', 'simulation', 'hero', 'tour', 'flood'] as const) {
      expect(acceptUrnaExercise(idle, mode), mode).toBe(idle);
    }
    const active = acceptUrnaExercise(idle, 'sports');
    expect(active.phase).toBe('inside');
    expect(acceptUrnaExercise(active, 'sports')).toBe(active);
  });

  it('vyžaduje dvě jedinečně potvrzené místnosti a dobrovolníka u návratu', () => {
    let state = acceptUrnaExercise(newUrnaExerciseState(), 'sports');
    expect(returnWithUrnaVolunteer(state, true)).toBe(state);
    state = checkUrnaExerciseRoom(state, 'roomA');
    expect(checkUrnaExerciseRoom(state, 'roomA')).toBe(state);
    expect(checkUrnaExerciseRoom(state, 'secret')).toBe(state);
    expect(canReturnWithUrnaVolunteer(state, true)).toBe(false);
    state = checkUrnaExerciseRoom(state, 'roomB');
    expect(canReturnWithUrnaVolunteer(state, false)).toBe(false);
    expect(canReturnWithUrnaVolunteer(state, true)).toBe(true);
    expect(returnWithUrnaVolunteer(state, true).phase).toBe('returning');
  });

  it('měří jen dobu cvičení; nemění ji mimo interiér a odmítá neplatný krok', () => {
    const idle = newUrnaExerciseState();
    expect(advanceUrnaExercise(idle, 3)).toBe(idle);
    let active = acceptUrnaExercise(idle, 'sports');
    active = advanceUrnaExercise(active, 1.25);
    expect(active.elapsedSeconds).toBe(1.25);
    expect(advanceUrnaExercise(active, 0)).toBe(active);
    expect(() => advanceUrnaExercise(active, -1)).toThrow(RangeError);
    expect(() => advanceUrnaExercise(active, Infinity)).toThrow(RangeError);
  });

  it('úspěch uzavře až po návratu ven a bezpečném předání; předání je jednorázové', () => {
    let state = acceptUrnaExercise(newUrnaExerciseState(), 'sports');
    state = checkUrnaExerciseRoom(checkUrnaExerciseRoom(state, 'roomA'), 'roomB');
    state = returnWithUrnaVolunteer(state, true);
    expect(completeUrnaHandover(state, true)).toBe(state);
    state = arriveAtUrnaHandover(state);
    expect(completeUrnaHandover(state, false)).toBe(state);
    const done = completeUrnaHandover(state, true);
    expect(done.phase).toBe('done');
    expect(completeUrnaHandover(done, true)).toBe(done);
    expect(done.elapsedSeconds).toBe(0);
  });

  it('umožní bez postihu cvičení opustit, ale hotový výsledek nezruší', () => {
    const active = acceptUrnaExercise(newUrnaExerciseState(), 'sports');
    expect(cancelUrnaExercise(active).phase).toBe('cancelled');
    const done = completeUrnaHandover(arriveAtUrnaHandover(returnWithUrnaVolunteer(
      checkUrnaExerciseRoom(checkUrnaExerciseRoom(active, 'roomA'), 'roomB'), true,
    )), true);
    expect(cancelUrnaExercise(done)).toBe(done);
  });

  it('odmítne start při obsazeném interiéru, zotaví se z neúspěšného vstupu a opustí zrušený vstup', () => {
    const enter = vi.fn();
    const exit = vi.fn(() => Promise.resolve());
    const interiors = {
      busy: true,
      current: null as { type: string } | null,
      custom: new Map<string, unknown>(),
      enter,
    };
    const ctx = {
      gameMode: 'sports',
      canTravel: true,
      outdoors: true,
      player: { pos: { x: 0, z: 0 }, heading: 0, mode: 'foot', swimming: false, skating: false, godMode: false },
      hud: { notify: vi.fn(), dialog: vi.fn() },
    } as unknown as GameCtx;
    const job = new UrnaExerciseJob(ctx, interiors as unknown as Interiors, { busy: () => false, closePhone: vi.fn() });
    const internals = job as unknown as { accept(): boolean; exitInterior: (() => Promise<void>) | null };

    expect(internals.accept()).toBe(false);
    expect(enter).not.toHaveBeenCalled();
    expect(job.active).toBe(false);

    interiors.busy = false;
    expect(internals.accept()).toBe(true);
    expect(job.state.phase).toBe('inside');
    expect(interiors.custom.has('urna-training')).toBe(true);
    job.update(1);
    expect(job.state.phase).toBe('idle');
    expect(interiors.custom.has('urna-training')).toBe(false);

    interiors.busy = false;
    expect(internals.accept()).toBe(true);
    interiors.busy = true;
    internals.exitInterior = exit;
    job.cancel();
    expect(job.state.phase).toBe('idle');
    interiors.current = { type: 'urna-training' };
    job.update(0.1);
    expect(exit).toHaveBeenCalledOnce();
  });
});
