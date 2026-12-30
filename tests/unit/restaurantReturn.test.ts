import { Group, Scene, Vector3 } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { canUseOpenInterior, offerOpeningDoor, updateOpeningVisit } from '../../src/activities/openingDoors';
import type { Door } from '../../src/activities/Places';
import type { GameCtx, Interaction } from '../../src/core/ctx';
import { loadGroceries } from '../../src/data/groceries';
import { preloadShopOpenings, shopOpenings } from '../../src/data/shopOpenings';
import { GameTime } from '../../src/core/GameTime';
import { Interiors } from '../../src/interiors/Interiors';
import { Collision } from '../../src/world/Collision';
import type { Terrain } from '../../src/world/Terrain';
import type { Bridges } from '../../src/world/Bridges';

function setup() {
  const door: Door = { type: 'restaurant', x: 10, z: 20, seed: 42, name: null, tile: '0,0' };
  const time = new GameTime(13 * 3600);
  time.setDate(2026, 6, 15);
  // Ulice pod mostem: chybějící výšková nápověda by vybrala mostovku.
  const collision = new Collision(
    { bbox: { minX: 0, minZ: 0, maxX: 500 }, heightAt: () => 4, water: { pool: () => 0 } } as unknown as Terrain,
    { walls: [], deckAt: () => 10 } as unknown as Bridges);
  const spawn = vi.fn(), player = {
    collision, pos: new Vector3(9, 4, 20), heading: .5, mode: 'foot', avatar: { root: new Group(), snapPose() {} }, sync() {}, spawn,
  };
  let action: () => void, transition = Promise.resolve();
  const ctx = {
    scene: new Scene(), time, collision, player, canTravel: true,
    input: { uiOpen: false, pressed: () => false },
    rig: { target: new Vector3(), snap() {}, setMode() {} },
    hud: { notify() {}, closeDialog() {} },
    offerInteraction(i: Interaction) { action = i.action; },
    fade(cb: () => void, ready?: Promise<unknown>) { return transition = Promise.resolve(ready).then(cb); },
  };
  const game = ctx as unknown as GameCtx, rooms = new Interiors(game);
  function offer() {
    offerOpeningDoor(game, rooms, door, 'Test', 1);
    return action;
  }
  return { ctx, game, rooms, door, player, spawn, offer, done: () => transition };
}

describe('Dveře restaurace', () => {
  beforeEach(() => { vi.stubGlobal('document', { hidden: false }); });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('po zablokovaném odchodu při zavření neopakuje zatmění každý snímek', async () => {
    const { ctx, game, rooms, offer, done } = setup();
    offer()();
    await done();
    ctx.time.seconds = 23 * 3600;
    ctx.canTravel = false;
    const exit = vi.spyOn(rooms, 'exit').mockResolvedValue(undefined);
    const save = vi.fn();
    updateOpeningVisit(game, rooms, save);
    await Promise.resolve();
    updateOpeningVisit(game, rooms, save);
    expect(exit).toHaveBeenCalledTimes(1);
    expect(save).not.toHaveBeenCalled();
  });

  it('převoz opustí interiér, i když čekající běžný odchod nemá volné dveře', async () => {
    const { ctx, rooms, player, spawn, offer, done } = setup();
    offer()();
    await done();
    const scene = rooms.scene;
    expect(scene).not.toBeNull();
    let finish!: (points: []) => void;
    const outside = new Promise<[]>(resolve => { finish = resolve; });
    Object.assign(rooms, { outside });
    Object.assign(ctx, { world: { tilesNear: () => [] } });
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(cb, 0));
    const normal = rooms.exit();
    const transfer = rooms.exitForTransfer();
    finish([]);
    await normal;
    expect(rooms.scene).toBe(scene);
    await transfer;
    expect(rooms.scene).toBeNull();
    expect(player.collision).toBe(ctx.collision);
    expect(spawn).toHaveBeenCalledOnce();
  });

  for (const closing of [false, true]) {
    it((closing ? 'Zavření' : 'Odchod') + ' vrátí hráče na místo při E, ne při nabídce ani po zatmění', async () => {
      const { ctx, game, rooms, player, spawn, offer, done } = setup();
      const enter = offer();
      player.pos.set(11, 4.1, 21);
      player.heading = 1;
      enter();
      player.pos.set(12, 10, 20);
      player.heading = 2;
      await done();
      expect(rooms.current?.type).toBe('restaurant');
      if (closing) {
        ctx.time.seconds = 23 * 3600;
        const save = vi.fn();
        updateOpeningVisit(game, rooms, save);
        await vi.waitFor(() => expect(save).toHaveBeenCalledOnce());
      } else {
        // Použijeme interakci u východu, nikoli přímé volání exit s cílem.
        const leave = vi.spyOn(ctx, 'offerInteraction');
        rooms.update();
        leave.mock.calls[0][0].action();
        await done();
      }
      expect(player.collision).toBe(ctx.collision);
      expect(spawn).toHaveBeenCalledWith(11, 21, 1 + Math.PI, 4.1);
    });
  }

  it('novou překážku řeší na úrovni chodce, bez dotazu na paritu', async () => {
    const { ctx, rooms, spawn, offer, done } = setup();
    const inside = vi.spyOn(ctx.collision, 'inside');
    offer()();
    await done();
    ctx.collision.addSegs('garden:test', [{ ax: 9.1, az: 19, bx: 9.1, bz: 21, base: 4, top: 5, id: -1 }]);
    await rooms.exit();
    expect(spawn).toHaveBeenCalledWith(8.75, 20, .5 + Math.PI, 4);
    expect(inside).not.toHaveBeenCalled();
  });

  it('výslovný cíl má přednost a stará nabídka nesmí ukončit další scénu', async () => {
    const { ctx, game, rooms, player, spawn, offer, done } = setup();
    offer()();
    await done();
    const first = rooms.scene!;
    const leave = vi.spyOn(ctx, 'offerInteraction');
    rooms.update();
    await rooms.exit({ x: 5, z: 6, heading: 0 });
    expect(spawn).toHaveBeenCalledWith(5, 6, 0, undefined);
    player.heading = 1;
    rooms.enter('restaurant', 'Jiný vstup', 7, 8, 24);
    await done();
    expect(canUseOpenInterior(game, rooms, first)).toBe(false);
    ctx.time.seconds = 23 * 3600;
    updateOpeningVisit(game, rooms, vi.fn());
    leave.mock.calls[0][0].action();
    await done();
    expect(rooms.current?.name).toBe('Jiný vstup');
    await rooms.exit();
    expect(spawn).toHaveBeenLastCalledWith(7, 8, 1 + Math.PI, undefined);
  });

  it('obchod při běžném odchodu vrátí hráče do ulice pod mostem na místo potvrzení E', async () => {
    const { door, rooms, player, spawn, offer, done } = setup();
    door.type = 'shop';
    const confirm = offer();
    player.pos.set(11, 4, 21);
    player.heading = 1;
    confirm();
    player.pos.set(12, 10, 20);
    player.heading = 2;
    await done();
    expect(rooms.current?.type).toBe('shop');
    await rooms.exit();
    expect(spawn).toHaveBeenLastCalledWith(11, 21, 1 + Math.PI, 4);
  });

  it('obchod otevřený bez návštěvy z Places zachová cíl u značky', async () => {
    const { rooms, spawn, done } = setup();
    rooms.enter('shop', 'Obchod', 10, 20, 42);
    await done();
    expect(rooms.current?.type).toBe('shop');
    await rooms.exit();
    expect(spawn).toHaveBeenLastCalledWith(10, 20, .5 + Math.PI, undefined);
  });

  it('obchod upozorní 10 minut předem, 5 minut po zavření nechá zaplatit a potom hráče vyvede', async () => {
    const { ctx, game, rooms, door, offer, done } = setup();
    door.type = 'shop';
    offer()();
    await done();
    const inside = rooms.scene!, notify = vi.spyOn(ctx.hud as { notify(text: string): void }, 'notify');
    const at = (minutes: number) => { ctx.time.seconds = 22 * 3600 + minutes * 60; updateOpeningVisit(game, rooms, vi.fn()); };
    at(-11);
    expect(notify).not.toHaveBeenCalled();
    at(-10); at(-5);
    expect(notify.mock.calls.map(c => c[0])).toEqual([expect.stringContaining('zbývá 10\u00a0min')]);
    at(0); at(4);
    expect(notify).toHaveBeenCalledTimes(2);
    expect(canUseOpenInterior(game, rooms, inside)).toBe(true);
    const leave = vi.spyOn(ctx, 'offerInteraction');
    rooms.update();
    expect(leave).toHaveBeenCalled(); // vchod není zamčený
    ctx.time.seconds = 22 * 3600 + 5 * 60;
    expect(canUseOpenInterior(game, rooms, inside)).toBe(false);
    at(5);
    await done();
    expect(rooms.scene).toBeNull();
  });

  it('hodiny stažené až uvnitř běžící návštěvu nezkrátí', async () => {
    const { ctx, game, rooms, door, offer, done } = setup();
    Object.assign(door, { type: 'shop', poi: 1 });
    offer()();
    await done();
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ version: 2, snapshot: '', hours: ['Mo-Su 08:00-12:00'], shops: [[1, 10, 20, 0, 0]] }), { status: 200 }));
    await loadGroceries();
    ctx.time.seconds = 14 * 3600;
    expect(offerOpeningDoor(game, rooms, door, 'Test', 1)).toContain('zavřeno');
    updateOpeningVisit(game, rooms, vi.fn());
    await done();
    expect(rooms.current?.type).toBe('shop');
    expect(canUseOpenInterior(game, rooms, rooms.scene!)).toBe(true);
  });

  it('obchod mimo potraviny se řídí hodinami z OSM, bez údaje odhadem', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ version: 1, snapshot: '', hours: ['Mo-Fr 09:00-18:00'], ids: [500], at: [0], ban: [] }), { status: 200 }));
    preloadShopOpenings(1e9);
    await vi.waitFor(() => expect(shopOpenings()).not.toBeNull());
    const { ctx, game, rooms, door } = setup(), offer = (poi: number) => offerOpeningDoor(game, rooms, { ...door, type: 'shop', poi }, 'Knihy', 1);
    ctx.time.seconds = 19 * 3600;
    expect(offer(500)).toBe('Knihy: zavřeno, otevírá zítra v 9:00');
    expect(offer(501)).toBeNull();
  });

  it('zavřené dveře nic nenabídnou, vrátí jen text', () => {
    const { ctx, game, rooms, door } = setup(), offered = vi.spyOn(ctx, 'offerInteraction');
    ctx.time.seconds = 3 * 3600;
    expect(offerOpeningDoor(game, rooms, door, 'Test', 1)).toBe('Test: zavřeno, obvykle otevírá v 11:00');
    expect(offered).not.toHaveBeenCalled();
    ctx.time.seconds = 13 * 3600;
    expect(offerOpeningDoor(game, rooms, door, 'Test', 1)).toBeNull();
    expect(offered).toHaveBeenCalledOnce();
  });

  it('po změně stavu, mimo dosah, po zavření ani s neplatným bodem nevstoupí', () => {
    const { ctx, rooms, player, offer, door } = setup();
    const enter = vi.spyOn(rooms, 'enter');
    const confirm = offer();
    ctx.canTravel = false;
    confirm();
    ctx.canTravel = true;
    player.pos.x = door.x - 2.2;
    confirm();
    player.pos.x = NaN;
    confirm();
    player.pos.set(9, Infinity, 20);
    confirm();
    player.pos.y = 4;
    player.heading = NaN;
    confirm();
    player.heading = 0;
    ctx.time.seconds = 23 * 3600;
    confirm();
    expect(enter).not.toHaveBeenCalled();
  });
});

describe('návrat mimo vozovku', () => {
  beforeEach(() => { vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(performance.now()), 0)); });
  beforeEach(() => { vi.stubGlobal('document', { hidden: false }); });
  afterEach(() => { vi.unstubAllGlobals(); });

  for (const entrance of ['návštěva', 'pevný vstup']) it(entrance + ' najde chodník i na sousední dlaždici', async () => {
    const { ctx, rooms, spawn, offer, done } = setup();
    const road = { id: 1, t: 'residential', w: 4, p: [7.5, 0, 7.5, 40] };
    Object.assign(ctx, { world: { tilesNear: () => [{ data: { roads: [] } }, { data: { roads: [road] } }] } });
    if (entrance === 'návštěva') offer()();
    else rooms.enter('restaurant', 'Test', 9, 20, 42);
    await done();
    await rooms.exit();
    const [x, z] = spawn.mock.calls[0];
    expect(x).toBeGreaterThanOrEqual(9.5);
    expect(Math.hypot(x - 9, z - 20)).toBeLessThanOrEqual(3);
  });

  it('tunel ani silnice na mostě neodsune chodce z místa pod mostem', async () => {
    const { ctx, rooms, spawn, offer, done } = setup();
    const road = { id: 1, t: 'primary', w: 6, p: [9, 0, 9, 40] };
    Object.assign(ctx, { world: { tilesNear: () => [{ data: { roads: [{ ...road, bridge: 1 }, { ...road, tunnel: 1 }] } }] } });
    offer()();
    await done();
    await rooms.exit();
    expect(spawn).toHaveBeenCalledWith(9, 20, .5 + Math.PI, 4);
  });
});
