import { describe, expect, it, vi } from 'vitest';
import { URNA_BRIEFING_AREAS } from '../../src/missions/urnaBriefing';
import { UrnaExerciseJob } from '../../src/missions/UrnaExerciseJob';
import type { GameCtx } from '../../src/core/ctx';
import type { Interiors } from '../../src/interiors/Interiors';

vi.mock('../../src/missions/urnaTrainingInterior', () => ({
  urnaTrainingInterior: (actions: { onFigure: (f: unknown) => void }) => {
    actions.onFigure({
      root: { position: { x: 0, y: 0, z: 0, set() {} }, rotation: { y: 0 } },
      animate: vi.fn(),
      dispose: vi.fn(),
    });
    return { scene: {}, collision: {}, spots: [], spawn: { x: 0, z: 0 } };
  },
}));

function startJob(job: UrnaExerciseJob): void {
  for (const area of URNA_BRIEFING_AREAS) job.app.act('urna:area', area);
  expect(job.app.act('urna:confirm')).toBeTruthy();
}

function makeJob(exitImpl: () => Promise<void>) {
  const custom = new Map<string, (name: string, exit: () => Promise<void>) => unknown>();
  const interiors = {
    busy: false,
    current: null as { type: string; name: string } | null,
    custom,
    enter: (type: string) => {
      interiors.current = { type, name: type };
      const builder = custom.get(type)!;
      builder(type, exitImpl);
    },
  } as unknown as Interiors;
  const ctx = {
    gameMode: 'sports',
    canTravel: true,
    outdoors: true,
    player: { mode: 'foot', pos: { x: 0, y: 0, z: 0 }, heading: 0, swimming: false, skating: false, godMode: false },
    rig: { yaw: 0 },
    collision: {
      groundAt: () => ({ y: 0, water: false }),
      resolve: (x: number, z: number) => ({ x, z }),
    },
    scene: { add: vi.fn() },
    hud: { notify: vi.fn(), dialog: vi.fn() },
  } as unknown as GameCtx;
  const job = new UrnaExerciseJob(ctx, interiors, { busy: () => false, closePhone: vi.fn() });
  return { job, interiors, ctx };
}

describe('UrnaExerciseJob při zablokovaných dveřích ven', () => {
  it('cancel() nezahodí figuranta ani možnost odchodu, když exit() zůstane uvnitř', async () => {
    let blocked = true;
    const { job, interiors } = makeJob(async () => {
      if (!blocked) interiors.current = null;
    });
    startJob(job);
    const fig = (job as unknown as { figure: { dispose: ReturnType<typeof vi.fn> } }).figure;
    job.cancel();
    await Promise.resolve();
    await Promise.resolve();
    expect(job.state.phase).toBe('inside');
    expect(job.active).toBe(true);
    expect(fig.dispose).not.toHaveBeenCalled();

    blocked = false;
    job.cancel();
    await Promise.resolve();
    await Promise.resolve();
    expect(job.state.phase).toBe('idle');
    expect(fig.dispose).toHaveBeenCalledTimes(1);
  });

  it('returnWithVolunteer() dovolí odchod zopakovat, jakmile se dveře uvolní', async () => {
    let blocked = true;
    const { job, interiors } = makeJob(async () => {
      if (!blocked) interiors.current = null;
    });
    startJob(job);
    const fig = (job as unknown as { figure: { dispose: ReturnType<typeof vi.fn> } }).figure;
    const priv = job as unknown as {
      inspect: (r: 'roomA' | 'roomB') => void;
      returnWithVolunteer: (ready: boolean) => void;
    };
    priv.inspect('roomA');
    priv.inspect('roomB');
    priv.returnWithVolunteer(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(job.state.phase).toBe('inside');
    expect(fig.dispose).not.toHaveBeenCalled();

    blocked = false;
    priv.returnWithVolunteer(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(job.state.phase).toBe('handover');
    expect(fig.dispose).not.toHaveBeenCalled();
  });

  it('zrušení během vstupu při zablokovaných dveřích nespustí v update() smyčku odchodu', async () => {
    let blocked = true;
    let exits = 0;
    const custom = new Map<string, (name: string, exit: () => Promise<void>) => unknown>();
    let pendingEnter: (() => void) | null = null;
    const interiors = {
      busy: false,
      current: null as { type: string; name: string } | null,
      custom,
      enter: (type: string) => {
        const builder = custom.get(type)!;
        pendingEnter = () => {
          interiors.current = { type, name: type };
          builder(type, async () => {
            exits++;
            if (!blocked) interiors.current = null;
          });
        };
      },
    } as unknown as Interiors;
    const ctx = {
      gameMode: 'sports',
      canTravel: true,
      outdoors: true,
      player: { mode: 'foot', pos: { x: 0, y: 0, z: 0 }, heading: 0, swimming: false, skating: false, godMode: false },
      rig: { yaw: 0 },
      collision: {
        groundAt: () => ({ y: 0, water: false }),
        resolve: (x: number, z: number) => ({ x, z }),
      },
      scene: { add: vi.fn() },
      hud: { notify: vi.fn(), dialog: vi.fn() },
    } as unknown as GameCtx;
    const job = new UrnaExerciseJob(ctx, interiors, { busy: () => false, closePhone: vi.fn() });
    startJob(job);
    // Zrušit ještě před dokončením vstupu.
    job.cancel();
    expect(job.state.phase).toBe('idle');
    // Vstup se dokončí, dveře ven jsou ale zablokované.
    pendingEnter!();
    job.update(0.016);
    await Promise.resolve();
    await Promise.resolve();
    job.update(0.016);
    await Promise.resolve();
    await Promise.resolve();
    expect(exits).toBe(1);
    expect(interiors.current?.type).toBe('urna-training');

    // Po uvolnění dveří musí jít odejít dalším pokusem.
    blocked = false;
    job.cancel();
    await Promise.resolve();
    await Promise.resolve();
    expect(exits).toBe(2);
    expect(interiors.current).toBeNull();
  });
});
