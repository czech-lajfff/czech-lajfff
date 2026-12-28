import { Group, Scene, Vector3 } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Places } from '../../src/activities/Places';
import type { GameCtx, Interaction } from '../../src/core/ctx';
import { Interiors } from '../../src/interiors/Interiors';
import { MUNICIPAL_DOOR, MUNICIPAL_INTERIOR, MunicipalVisit } from '../../src/interiors/municipalVisit';

function setup() {
  const collision = { resolve: (x: number, z: number) => ({ x, z }), groundAt: () => ({ y: 0 }) };
  const player = { collision, pos: new Vector3(), heading: 0, mode: 'foot', avatar: { root: new Group(), snapPose() {} }, sync() {}, spawn() {} };
  let transition = Promise.resolve();
  let action = () => {};
  const economy = { money: 1500, canSpend(n: number) { return this.money >= n; },
    spend(n: number) { if (this.money < n) return false; this.money -= n; return true; } };
  const ctx = {
    scene: new Scene(), collision, player, economy, canTravel: true, outdoors: true,
    time: { today: { y: 2026, m: 6, d: 15 }, hours: 11, seconds: 11 * 3600, abs: 1000, update() {} },
    input: { uiOpen: false, pressed: () => false }, audio: { coin: vi.fn() },
    rig: { target: new Vector3(), snap() {}, setMode() {} },
    hud: { notify: vi.fn(), closeDialog() {} },
    offerInteraction(i: Interaction) { action = i.action; },
    fade(cb: () => void, ready?: Promise<unknown>) { return transition = Promise.resolve(ready).catch(() => {}).then(cb); },
  };
  const rooms = new Interiors(ctx as unknown as GameCtx);
  const done = async () => { await transition; await Promise.resolve(); };
  return { ctx, player, economy, rooms, done, act: () => action() };
}

const broken = () => { throw new Error('příprava interiéru'); };
const room = () => ({ scene: new Scene(), collision: { resolve: (x: number, z: number) => ({ x, z }) }, spots: [], spawn: new Vector3() });

describe('placený vstup do interiéru', () => {
  beforeEach(() => { vi.stubGlobal('document', { hidden: false }); vi.spyOn(console, 'error').mockImplementation(() => {}); });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  for (const fails of [true, false]) {
    it(`Klementinum ${fails ? 'po nezdařené přípravě nic nestrhne' : 'strhne vstupné po vstupu'}`, async () => {
      const { ctx, economy, rooms, player, done, act } = setup();
      rooms.custom.set('klementinum-library', fails ? broken as never : room as never);
      const places = Object.create(Places.prototype) as { ctx: unknown; interiors: Interiors; offerKlementinum(d: number, door: unknown): void };
      places.ctx = ctx; places.interiors = rooms;
      places.offerKlementinum(1, { x: player.pos.x, z: player.pos.z, seed: 1 });
      act();
      expect(economy.money).toBe(1500);
      await done();
      expect(rooms.current !== null).toBe(!fails);
      expect(economy.money).toBe(fails ? 1500 : 1120);
    });
  }

  it('prohlídka Obecního domu je zahájená až po vstupu a po chybě se dá zkusit znovu', async () => {
    const { ctx, player, rooms, done } = setup();
    let fails = true;
    rooms.custom.set(MUNICIPAL_INTERIOR, (() => { if (fails) broken(); return room(); }) as never);
    const visit = new MunicipalVisit(ctx as unknown as GameCtx, rooms);
    const ticket = { start: ctx.time.abs, minute: 660, language: 'cs', admitted: false };
    (visit as unknown as { ticket: typeof ticket }).ticket = ticket;
    const enter = vi.spyOn(rooms, 'enter');
    player.pos.set(MUNICIPAL_DOOR.x, 0, MUNICIPAL_DOOR.z);
    visit.update(false);
    await done();
    visit.update(false);
    expect(ticket.admitted).toBe(false);
    expect(enter).toHaveBeenCalledOnce();
    // odejít od pokladny a vrátit se
    fails = false;
    player.pos.x += 10; visit.update(false);
    player.pos.x -= 10; visit.update(false);
    await done();
    expect(ticket.admitted).toBe(true);
    expect(rooms.current?.type).toBe(MUNICIPAL_INTERIOR);
  });
});
