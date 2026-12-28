import { Group, Scene, Vector3 } from 'three';
import { expect, it, vi } from 'vitest';
import { Lodging } from '../../src/activities/Lodging';
import { calendarDay, quote, type LodgingKind } from '../../src/activities/lodgingLogic';
import type { Door, Places } from '../../src/activities/Places';
import type { GameCtx } from '../../src/core/ctx';
import { Interiors } from '../../src/interiors/Interiors';

const id = 3393811968, day = calendarDay(2026, 12, 10);
const marker = { x: -2275.353, z: 40.120 };
const paid = { v: 2, id, kind: 'hotel', entrance: marker, day, nights: 1, paid: true, hotelStars: 5, inside: true } as const;

function setup(kind: LodgingKind = 'hotel') {
  const door: Door = { ...marker, lodging: { id, kind }, name: null, type: 'hotel', tile: '-5,0', seed: 42 };
  const places = { doors: [door] };
  const collision = {
    groundAt: vi.fn(() => ({ y: 101.68 })),
    resolve: vi.fn((x: number, z: number) => ({ x, z })),
    rayDistance: vi.fn(() => 60),
    buildingSurfaceNear: vi.fn((): number | undefined => undefined),
  };
  const player = {
    pos: new Vector3(-2276.468, 101.68, 40.788), heading: 2.1, mode: 'foot', avatar: { root: new Group(), snapPose() {} },
    collision, sync() {}, spawn: vi.fn(),
  };
  const spend = vi.fn(() => true), dialog = vi.fn(), navigate = vi.fn();
  let transition = Promise.resolve();
  const ctx = {
    time: { onHour: [] as ((h: number) => void)[], today: { y: 2026, m: 12, d: 10 }, seconds: 16 * 3600 },
    player, collision, canTravel: true, cityPos: player.pos, scene: new Scene(),
    rig: { target: new Vector3(), snap() {}, setMode() {} },
    hud: { notify: vi.fn(), dialog }, economy: { spend },
    fade(cb: () => void, ready: Promise<unknown>) { return transition = Promise.resolve(ready).then(cb); },
  } as unknown as GameCtx;
  const rooms = new Interiors(ctx);
  const lodging = new Lodging(ctx, places as unknown as Places, rooms, navigate, vi.fn());
  return { door, places, collision, player, spend, dialog, navigate, rooms, lodging, entered: () => transition };
}

it('Strahov: potvrzení platby určí výstup i po odnačtení, rezervace a mapa dál míří ke značce', async () => {
  const { lodging, door, dialog, player, rooms, entered, spend, navigate, places, collision } = setup();
  lodging.act('lodging-book', String(id));
  expect(lodging.serialize()).toMatchObject({ paid: false, entrance: marker });
  player.pos.x -= .2;
  lodging.receive(door);
  player.pos.x = -2276.468;
  dialog.mock.lastCall![2][0].action();
  player.pos.set(0, 0, 0);
  player.heading = 0;
  await entered();
  places.doors.length = 0;
  expect(spend).toHaveBeenCalledWith(quote(door.lodging!, day, 1).total, expect.any(String));
  expect(lodging.serialize()).toEqual(paid);
  lodging.act('lodging-map', String(id));
  expect(navigate).toHaveBeenCalledTimes(2);
  for (const [target] of navigate.mock.calls) expect(target).toMatchObject(marker);
  await rooms.exit();
  expect(player.collision).toBe(collision);
  expect(collision.resolve).toHaveBeenCalledWith(-2276.468, 40.788, .35, 101.68);
  expect(player.spawn).toHaveBeenCalledWith(-2276.468, 40.788, 2.1 + Math.PI, 101.68);

  places.doors.push(door);
  player.pos.set(-2276.8, 101.7, 41);
  player.heading = 1;
  lodging.receive(door);
  await entered();
  await rooms.exit();
  expect(player.spawn).toHaveBeenLastCalledWith(-2276.8, 41, 1 + Math.PI, 101.7);
  expect(spend).toHaveBeenCalledOnce();
});

it.each(['hotel', 'hostel', 'guest_house', 'botel', 'apartment'] as const)(
  '%s: obnovení pokoje bez načtených dveří použije venkovní polohu hráče a neúčtuje další noc', async kind => {
    const { lodging, places, rooms, player, spend, entered } = setup(kind);
    places.doors.length = 0;
    const save = { ...paid, kind, ...(kind === 'hotel' ? {} : { hotelStars: undefined }) };
    lodging.load(save);
    lodging.restoreRoom(save);
    await entered();
    expect(rooms.current?.type).toBe(kind === 'hotel' ? 'lodging:hotel:5' : 'lodging:' + kind);
    expect(lodging.serialize()).toEqual(save);
    await rooms.exit();
    expect(player.spawn).toHaveBeenCalledWith(-2276.468, 40.788, 2.1 + Math.PI, 101.68);
    expect(spend).not.toHaveBeenCalled();
  });

it('původní pobyt bez druhu a značky obnoví pokoj podle načtených dveří, nikoli výstup na značku', async () => {
  const { lodging, rooms, player, entered } = setup();
  const legacy = { id, day, nights: 1, paid: true, inside: true };
  lodging.load(legacy);
  lodging.restoreRoom(legacy);
  await entered();
  expect(lodging.serialize()).toEqual(paid);
  await rooms.exit();
  expect(player.spawn).toHaveBeenCalledWith(-2276.468, 40.788, 2.1 + Math.PI, 101.68);
});
