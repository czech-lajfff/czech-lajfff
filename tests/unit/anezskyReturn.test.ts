import { Group, Scene, Vector3 } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { canUseOpenInterior, offerOpeningDoor, updateOpeningVisit } from '../../src/activities/openingDoors';
import * as hours from '../../src/activities/openingHours';
import type { Door } from '../../src/activities/Places';
import type { GameCtx, Interaction } from '../../src/core/ctx';
import { GameTime } from '../../src/core/GameTime';
import { InteriorCollision, Interiors } from '../../src/interiors/Interiors';

function setup(type: Door['type']) {
  const door: Door = { type, x: 10, z: 20, seed: 12, name: null, tile: '0,0', footprint: [12, 14] };
  const time = new GameTime(13 * 3600);
  time.setDate(2026, 6, 15);
  const collision = {
    groundAt: vi.fn(() => ({ y: 4 })),
    resolve: vi.fn((x: number, z: number) => ({ x, z })),
  };
  const player = {
    pos: new Vector3(9, 4, 20), heading: .5, mode: 'foot', avatar: { root: new Group(), snapPose() {} },
    collision, sync() {}, spawn: vi.fn(),
  };
  let action: () => void, transition = Promise.resolve();
  const hud = { notify: vi.fn(), closeDialog: vi.fn() };
  const ctx = {
    time, player, collision, hud, canTravel: true, scene: new Scene(),
    rig: { target: new Vector3(), snap() {}, setMode() {} },
    offerInteraction(i: Interaction) { action = i.action; },
    fade(cb: () => void, ready?: Promise<unknown>) { return transition = Promise.resolve(ready).then(cb); },
  } as unknown as GameCtx;
  const rooms = new Interiors(ctx);
  function offer() {
    offerOpeningDoor(ctx, rooms, door, 'Test', 1);
    return action;
  }
  return { ctx, time, player, collision, hud, rooms, offer, done: () => transition };
}

afterEach(() => vi.restoreAllMocks());

describe('Návrat běžnými dveřmi', () => {
  it.each(['museum', 'cafe', 'pharmacy'] as const)('%s: rozhoduje okamžik E, ne nabídka ani zatmění', async type => {
    const { rooms, offer, done, player, collision } = setup(type);
    const confirm = offer();
    player.pos.set(11, 4.2, 19);
    player.heading = 1;
    confirm();
    player.pos.set(12, 10, 20);
    player.heading = 2;
    await done();
    expect(rooms.current?.type).toBe(type);
    await rooms.exit();
    expect(player.collision).toBe(collision);
    expect(collision.groundAt).toHaveBeenCalledWith(11, 19, 4.2);
    expect(collision.resolve).toHaveBeenCalledWith(11, 19, .35, 4);
    expect(player.spawn).toHaveBeenCalledWith(11, 19, 1 + Math.PI, 4.2);
  });

  it('zavření ukončí nákup a zohlední stejnou novou překážku jako chůze', async () => {
    const { ctx, rooms, offer, done, player, collision, time, hud } = setup('cafe');
    offer()();
    await done();
    const save = vi.fn();
    time.seconds = 20 * 3600 - 60;
    updateOpeningVisit(ctx, rooms, save);
    updateOpeningVisit(ctx, rooms, save);
    expect(hud.notify).toHaveBeenCalledTimes(2); // vstup a jediné upozornění
    expect(canUseOpenInterior(ctx, rooms, rooms.scene!)).toBe(true);
    time.seconds = 20 * 3600;
    collision.resolve.mockReturnValue({ x: 8.8, z: 20 });
    expect(canUseOpenInterior(ctx, rooms, rooms.scene!)).toBe(false);
    const exit = vi.spyOn(rooms, 'exit');
    updateOpeningVisit(ctx, rooms, save);
    expect(save).not.toHaveBeenCalled();
    expect(exit).toHaveBeenCalledOnce();
    await exit.mock.results[0].value;
    expect(hud.closeDialog).toHaveBeenCalledOnce();
    expect(player.spawn).toHaveBeenCalledWith(8.8, 20, .5 + Math.PI, 4);
    expect(save).toHaveBeenCalledOnce();
  });

  it('i bez konce směny si pamatuje místo, nezavírá a nevaruje', async () => {
    vi.spyOn(hours, 'openingStatus').mockReturnValue({ open: true, closesAt: null });
    const { ctx, rooms, time, offer, done, player, hud } = setup('museum');
    offer()();
    await done();
    time.seconds = 23 * 3600;
    updateOpeningVisit(ctx, rooms, vi.fn());
    await done();
    expect(rooms.scene).not.toBeNull();
    expect(canUseOpenInterior(ctx, rooms, rooms.scene!)).toBe(true);
    expect(hud.notify).toHaveBeenCalledOnce();
    await rooms.exit();
    expect(player.spawn).toHaveBeenCalledWith(9, 20, .5 + Math.PI, 4);
  });

  it('výslovný cíl má přednost, následný vstup bez návštěvy nedědí místo ani rozpis', async () => {
    const { ctx, rooms, time, offer, done, player, collision } = setup('pharmacy');
    offer()();
    await done();
    const previous = rooms.scene!;
    await rooms.exit({ x: 6, z: 5, heading: 0 });
    expect(player.spawn).toHaveBeenCalledWith(6, 5, 0, undefined);
    rooms.enter('pharmacy', 'Jiný vstup', 7, 8, 42, undefined, { exitHeading: 1 });
    await done();
    time.seconds = 23 * 3600;
    updateOpeningVisit(ctx, rooms, vi.fn());
    await done();
    expect(canUseOpenInterior(ctx, rooms, previous)).toBe(false);
    expect(rooms.current?.name).toBe('Jiný vstup');
    await rooms.exit();
    expect(player.spawn).toHaveBeenLastCalledWith(7, 8, 1, undefined);
    expect(collision.resolve).not.toHaveBeenCalled();
  });

  it('vlastní interiér odchází ke svému vchodu i po konci běžné směny', async () => {
    const { ctx, rooms, time, offer, done, player } = setup('cafe');
    rooms.custom.set('cafe', () => ({
      scene: new Scene(), spawn: { x: 0, z: 0 }, spots: [],
      collision: new InteriorCollision({ x0: -2, x1: 2, z0: -2, z1: 2 }, []),
    }));
    offer()();
    await done();
    time.seconds = 23 * 3600;
    updateOpeningVisit(ctx, rooms, vi.fn());
    await done();
    expect(rooms.current?.type).toBe('cafe');
    await rooms.exit();
    expect(player.spawn).toHaveBeenCalledWith(10, 20, .5 + Math.PI, undefined);
  });
});
