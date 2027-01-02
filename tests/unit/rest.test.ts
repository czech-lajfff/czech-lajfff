import { Vector3 } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GameCtx } from '../../src/core/ctx';
import { DETOX_PRICE, Rest, type RestDeps } from '../../src/player/Rest';

// `Private & Rest` by byl `never` (soukromé nap a detox), proto jen veřejná část a zkoušené metody
interface Tested extends Pick<Rest, 'wake' | 'napping'> {
  detox(): Promise<void>;
  nap(bench: unknown, text: 'nap.text'): void;
}

function setup({ ready = true, spot = { x: 500, z: -700 } as { x: number; z: number } | null, spawnFails = false } = {}) {
  const pos = new Vector3(10, 2, 20);
  const player = {
    pos, heading: 1, bore: null, mode: 'foot', vel: new Vector3(), speed: 3,
    spawn: vi.fn((x: number, z: number, _heading?: number, y = 0) => {
      if (spawnFails && x === spot?.x) throw Error('spawn');
      pos.set(x, y, z);
    }),
    avatar: { animate: vi.fn() }, sync: vi.fn(),
  };
  const ctx = {
    player,
    outdoors: true,
    world: { pinFocus: () => () => {}, travelReady: () => ready, travelFailed: () => !ready, update: () => {} },
    collision: { freeSpot: vi.fn(() => spot) },
    fade: async (run: () => unknown) => { await run(); },
    rig: { target: new Vector3(), snap: vi.fn() },
    economy: { spend: vi.fn() },
    hud: { notify: vi.fn(), dialog: vi.fn() },
  };
  const deps = {
    alcohol: () => ({ at: Date.now(), level: 3, doses: [] }),
    setDetox: vi.fn(), settle: vi.fn(), save: vi.fn(),
  };
  const rest = new Rest(ctx as unknown as GameCtx, deps as unknown as RestDeps);
  return { rest: rest as unknown as Tested, ctx, player, deps };
}

afterEach(() => vi.restoreAllMocks());

describe('záchytka', () => {
  it('po přesunu na stanici strhne účet i do mínusu a uloží', async () => {
    const { rest, ctx, player, deps } = setup();
    await rest.detox();
    expect([player.pos.x, player.pos.z]).toEqual([500, -700]);
    expect(ctx.economy.spend).toHaveBeenCalledWith(DETOX_PRICE, expect.any(String), true);
    expect(ctx.hud.dialog).toHaveBeenCalledOnce();
    expect(deps.save).toHaveBeenCalledOnce();
  });

  it.each([
    ['bez volného místa', { spot: null }],
    ['s nenačteným cílem', { ready: false }],
  ])('%s hráče nepřesune ani mu nic nestrhne', async (_name, options) => {
    const { rest, ctx, player, deps } = setup(options);
    await rest.detox();
    expect(player.spawn).not.toHaveBeenCalled();
    expect(ctx.economy.spend).not.toHaveBeenCalled();
    expect(ctx.hud.notify).toHaveBeenCalledWith(expect.any(String), 'bad');
    // záměr: stanice za tohle pití platí i bez přesunu, jinak by se pokus opakoval každý snímek
    expect(deps.setDetox).toHaveBeenCalledOnce();
  });

  it('po selhání přesunu vrátí hráče zpět a účet nevystaví', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { rest, ctx, player, deps } = setup({ spawnFails: true });
    await rest.detox();
    expect(player.spawn).toHaveBeenLastCalledWith(10, 20, 1, 2, null);
    expect([player.pos.x, player.pos.y, player.pos.z]).toEqual([10, 2, 20]);
    expect(ctx.economy.spend).not.toHaveBeenCalled();
    expect(deps.save).not.toHaveBeenCalled();
  });
});

describe('zdřímnutí na lavičce', () => {
  const bench = { x: 11, z: 21, y: 2, top: 0.45, heading: 0, d: 1, key: 1 };

  it('posadí hráče do cutscény a probuzení ho postaví tam, kde stál', () => {
    const { rest, player, deps } = setup();
    rest.nap(bench, 'nap.text');
    expect(rest.napping).toBe(true);
    expect(player.mode).toBe('cutscene');
    expect([player.pos.x, player.pos.z]).toEqual([11, 21]);
    rest.wake();
    expect(rest.napping).toBe(false);
    expect(player.mode).toBe('foot');
    expect([player.pos.x, player.pos.y, player.pos.z]).toEqual([10, 2, 20]);
    expect(deps.save).toHaveBeenCalledTimes(2);
  });

  it('mimo chůzi nezačne a probuzení bez spánku nic neudělá', () => {
    const { rest, player, deps } = setup();
    player.mode = 'vehicle';
    rest.nap(bench, 'nap.text');
    rest.wake();
    expect(rest.napping).toBe(false);
    expect(player.mode).toBe('vehicle');
    expect(deps.save).not.toHaveBeenCalled();
  });
});
