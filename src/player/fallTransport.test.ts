import { describe, expect, it, vi } from 'vitest';
import type { GameCtx } from '../core/ctx';
import { FallTransport } from './fallTransport';

function setup() {
  const pos = { x: 180, y: 10, z: -600 };
  const release = vi.fn(), notify = vi.fn(), spawn = vi.fn((x: number, z: number) => { pos.x = x; pos.z = z; });
  const ctx = {
    canTravel: true, outdoors: true,
    player: { pos, mode: 'foot', heading: 0, heroTrial: false, spawn },
    world: { pinFocus: vi.fn(() => release), travelReady: vi.fn(() => true), update: vi.fn() },
    collision: { freeSpot: vi.fn(() => ({ x: 186, z: -597 })) },
    rig: { target: { copy: vi.fn() }, snap: vi.fn() }, hud: { notify },
    economy: { money: 1250, spend: vi.fn() },
    fade: vi.fn(async (fn: () => Promise<void>) => fn()),
  };
  const busy = vi.fn(() => false);
  return { ctx, busy, release, spawn, rescue: new FallTransport(ctx as unknown as GameCtx, busy) };
}

describe('převoz po pádu', () => {
  it('po prodlevě načte nemocnici, přesune hráče a nepoužije účet', async () => {
    const { ctx, rescue, release, spawn } = setup();
    rescue.request(); rescue.update(1); expect(ctx.fade).not.toHaveBeenCalled();
    rescue.update(2); await vi.waitFor(() => expect(spawn).toHaveBeenCalledOnce());
    expect(ctx.world.pinFocus).toHaveBeenCalledWith(186, -597);
    expect(release).toHaveBeenCalledOnce();
    expect(ctx.rig.snap).toHaveBeenCalledOnce();
    expect(ctx.economy.money).toBe(1250);
    expect(ctx.economy.spend).not.toHaveBeenCalled();
  });
  it('aktivní mise nebo změna režimu převoz nespustí', () => {
    const { ctx, rescue, busy } = setup();
    busy.mockReturnValue(true); rescue.request(); rescue.update(3); expect(ctx.fade).not.toHaveBeenCalled();
    busy.mockReturnValue(false); rescue.request(); ctx.canTravel = false; rescue.update(3);
    expect(ctx.fade).not.toHaveBeenCalled();
  });
  it('Pérák sanitku nespustí', () => {
    const { ctx, rescue } = setup();
    ctx.player.heroTrial = true; rescue.request(); rescue.update(4);
    expect(ctx.fade).not.toHaveBeenCalled();
  });
  it('při neúspěšném umístění vrátí hráče na původní místo', async () => {
    const { ctx, rescue, spawn, release } = setup();
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      spawn.mockImplementationOnce(() => { throw new Error('spawn failed'); });
      rescue.request(); rescue.update(3);
      await vi.waitFor(() => expect(spawn).toHaveBeenCalledTimes(2));
      await vi.waitFor(() => expect(log).toHaveBeenCalledOnce());
      expect(spawn).toHaveBeenLastCalledWith(180, -600, 0, 10, undefined);
      expect(release).toHaveBeenCalledOnce();
      expect(ctx.economy.spend).not.toHaveBeenCalled();
    } finally { log.mockRestore(); }
  });
  it('bez bezpečného místa hráče nepřesune', async () => {
    const { ctx, rescue, spawn } = setup();
    ctx.collision.freeSpot.mockReturnValue(null as never);
    rescue.request(); rescue.update(3);
    await vi.waitFor(() => expect(ctx.collision.freeSpot).toHaveBeenCalled());
    expect(spawn).not.toHaveBeenCalled();
  });
});
