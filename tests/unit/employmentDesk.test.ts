import { describe, expect, it, vi } from 'vitest';
import { EmploymentDesk } from '../../src/activities/EmploymentDesk';
import { EMPLOYED_KINDS } from '../../src/activities/workPlan';
import type { GameCtx } from '../../src/core/ctx';

const [kind, other] = EMPLOYED_KINDS;

function desk(completed = 1) {
  const save = vi.fn();
  const ctx = { cityPos: { x: 10, z: 20 }, time: { abs: 5000 } } as unknown as GameCtx;
  const deps = {
    ratings: () => Object.fromEntries(EMPLOYED_KINDS.map((k) => [k, { completed }])),
    nearestStop: (x: number, z: number) => ({ name: 'Zastávka', x: x + 1, z: z + 1 }),
    save,
  };
  return { job: new EmploymentDesk(ctx, deps as unknown as ConstructorParameters<typeof EmploymentDesk>[1]), save };
}

describe('stálý úvazek', () => {
  it('bez dokončené směny nejde podepsat', () => {
    const { job, save } = desk(0);
    expect(job.sign(kind)).toBe(false);
    expect(job.current).toBeNull();
    expect(job.saveJob()).toEqual({});
    expect(save).not.toHaveBeenCalled();
  });

  it('po podpisu uloží místo u zastávky a druhý podpis ho nepřepíše', () => {
    const { job, save } = desk();
    job.act(kind);
    const signed = { kind, since: 5_000_000, place: { x: 11, z: 21 } };
    expect(job.current).toEqual(signed);
    expect(job.sign(other)).toBe(false);
    expect(job.current).toEqual(signed);
    expect(save).toHaveBeenCalledOnce();

    const restored = desk().job;
    restored.loadJob(job.saveJob() as Parameters<typeof restored.loadJob>[0]);
    expect(restored.current).toEqual(signed);
  });

  it('výpověď úvazek zruší a uloží; neznámá akce nic nedělá', () => {
    const { job, save } = desk();
    job.act('nic');
    expect(save).not.toHaveBeenCalled();
    job.act(kind);
    job.act('quit');
    expect(job.current).toBeNull();
    expect(job.saveJob()).toEqual({});
    expect(save).toHaveBeenCalledTimes(2);
  });
});
