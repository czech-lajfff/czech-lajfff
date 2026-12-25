import { describe, expect, it, vi } from 'vitest';
import { Jobs } from '../activities/jobs/Jobs';
import type { GameCtx } from '../core/ctx';
import { BusDriver } from '../transit/driverJob';
import { TramDriver } from '../transit/TramDriver';
import type { Transit } from '../transit/Transit';
import type { Phone } from '../ui/Phone';

describe('jiná práce během služby nebo mise', () => {
  const ctx = { canTravel: true, player: { mode: 'foot', pos: { x: 0, y: 0, z: 0 } }, hud: { notify: vi.fn(), dialog: vi.fn() },
    time: { abs: 0, seconds: 10 * 3600, today: { wd: 2 } }, input: { bindings: {} } } as unknown as GameCtx;

  it('směna z telefonu nezačne', () => {
    const refuse = vi.fn(() => true), phone = { extraApps: [], toggle: vi.fn() } as unknown as Phone;
    const jobs = new Jobs(ctx, phone, { waypoint: null }, refuse);
    const job = /data-a="jobs-start" data-v="(\w+)" >/.exec(jobs.open()[1])![1];
    jobs.act('jobs-start', job);
    expect(refuse).toHaveBeenCalledOnce();
    expect(jobs.shift).toBeNull();
    refuse.mockReturnValue(false);
    jobs.act('jobs-start', job);
    expect(jobs.shift).not.toBeNull();
  });

  it('autobus nevyjede', () => {
    const refuse = vi.fn(() => true), startRoadVehicle = vi.fn();
    const bus = new BusDriver(ctx, { lines: [], riding: null, startRoadVehicle } as unknown as Transit, {} as never, refuse);
    const run = { x: 0, z: 0 } as never;
    bus.runs.push(run);
    bus.start(run, false);
    expect(refuse).toHaveBeenCalledOnce();
    expect(startRoadVehicle).not.toHaveBeenCalled();
    expect(bus.shift).toBeNull();
  });

  it('tramvaj nenabídne výběr linky', () => {
    const refuse = vi.fn(() => true);
    const tram = new TramDriver(ctx, { lines: [] } as unknown as Transit, () => ({}) as never, refuse);
    tram.openMenu();
    expect(refuse).toHaveBeenCalledOnce();
    expect(ctx.hud.dialog).not.toHaveBeenCalled();
    refuse.mockReturnValue(false);
    tram.openMenu();
    expect(ctx.hud.dialog).toHaveBeenCalledOnce();
  });
});
