import { describe, expect, it, vi } from 'vitest';
import { Lodging } from '../../src/activities/Lodging';
import { calendarDay, extension, MAX_NIGHTS, quote, outlook, readStay, roomFloor, type LodgingKind, type Property, type Stay } from '../../src/activities/lodgingLogic';
import type { Door, Places } from '../../src/activities/Places';
import type { GameCtx } from '../../src/core/ctx';
import { t } from '../../src/i18n';
import { buildHotelRoom } from '../../src/interiors/hotelRoom';
import type { Interiors } from '../../src/interiors/Interiors';
import { buildLodgingRoom, ROOM_KINDS } from '../../src/interiors/lodgingRooms';

const no = () => {};

/** první ID, které má volné přesně zadané noci */
function vacantId(kind: LodgingKind, day: number, nights: number, thenFull = false) {
  for (let id = 1; ; id++) {
    const p = { kind, id, stars: 3 } as const;
    const free = Array.from({ length: nights }, (_, i) => quote(p, day + i, 1).available).every(Boolean);
    if (free && (!thenFull || !quote(p, day + nights, 1).available)) return id;
  }
}

function setup(p: Property, y = 2026, m = 12, d = 10) {
  const door: Door = { x: 15, z: 20, type: 'hotel', lodging: p, name: null, seed: 1, tile: '0,0' };
  const time = { onHour: [] as ((h: number) => void)[], today: { y, m, d }, seconds: 16 * 3600 };
  const ctx = { time, player: { pos: { x: 15, y: 0, z: 20 }, heading: 0 }, canTravel: true, cityPos: door, terrain: { heightAt: () => 0 },
    collision: { rayDistance: vi.fn(() => 60), buildingSurfaceNear: vi.fn((): number | undefined => undefined) },
    hud: { notify: vi.fn(), dialog: vi.fn() }, economy: { spend: vi.fn(() => true) } };
  const rooms = { enter: vi.fn(), custom: new Map(), current: undefined }, places = { doors: [door], onDoorMoved: [] as ((from: Door, to: Door) => void)[] };
  const app = new Lodging(ctx as unknown as GameCtx, places as unknown as Places, rooms as unknown as Interiors, vi.fn(), vi.fn());
  return { app, door, time, ctx, rooms, places };
}

describe('prodloužení pobytu', () => {
  const day = calendarDay(2026, 12, 10);

  it('stojí cenu navazující noci s poplatkem a posune odjezd; kód a zbytek pobytu zůstávají', () => {
    const p: Property = { kind: 'apartment', id: vacantId('apartment', day, 3) };
    const { app, ctx } = setup(p);
    app.act('lodging-book', String(p.id));
    const before = app.serialize()!, until = app.checkoutMs!;
    ctx.economy.spend.mockClear();
    expect(app.open()[1]).toContain('data-lodging-extend="offer"');
    app.act('lodging-extend', String(p.id));
    expect(ctx.economy.spend).toHaveBeenLastCalledWith(quote(p, day + 1, 1).total, expect.any(String));
    expect(ctx.economy.spend).toHaveBeenCalledOnce();
    expect(app.serialize()).toEqual({ ...before, nights: 2 });
    expect(app.checkoutMs).toBe(until + 86400_000);
    expect(readStay(app.serialize())).toMatchObject({ id: p.id, nights: 2, paid: true });
  });

  it('pobyt ze staré uložené hry přejde na posunutý vchod, před načtením dveří i po něm', () => {
    const p: Property = { kind: 'hotel', id: vacantId('hotel', day, 2), stars: 4 };
    const { app, door, places } = setup(p);
    const saved = { v: 2, id: p.id, kind: 'hotel', hotelStars: 4, day, nights: 1, paid: true, entrance: { x: 11, z: 20 } };
    app.load(saved);
    expect(app.serialize()?.entrance).toEqual({ x: 15, z: 20 });
    places.doors.length = 0;
    app.load(saved);
    expect(app.serialize()?.entrance).toEqual({ x: 11, z: 20 });
    for (const moved of places.onDoorMoved) moved({ ...door, x: 11 }, door);
    expect(app.serialize()).toMatchObject({ paid: true, entrance: { x: 15, z: 20 } });
  });

  it('platba uloží vchod, na který se dveře posunuly za otevřeného dialogu', () => {
    const p: Property = { kind: 'hotel', id: vacantId('hotel', day, 2), stars: 4 };
    const { app, door, ctx, places } = setup(p);
    app.receive(door);
    const pay = ctx.hud.dialog.mock.calls[0][2][0].action as () => void;
    places.doors[0] = { ...door, x: 16 };
    pay();
    expect(app.serialize()).toMatchObject({ paid: true, entrance: { x: 16, z: 20 } });
  });

  it('jde i bez načtených dveří, bez peněz se nic nezmění', () => {
    const p: Property = { kind: 'hotel', id: vacantId('hotel', day, 2), stars: 4 };
    const { app, ctx, places } = setup(p);
    app.load({ v: 2, id: p.id, kind: 'hotel', hotelStars: 4, day, nights: 1, paid: true, entrance: { x: 15, z: 20 } });
    places.doors.length = 0;
    ctx.economy.spend.mockReturnValueOnce(false);
    app.act('lodging-extend', String(p.id));
    expect(app.serialize()?.nights).toBe(1);
    app.act('lodging-extend', String(p.id));
    expect(app.serialize()?.nights).toBe(2);
    expect(ctx.economy.spend).toHaveBeenLastCalledWith(quote(p, day + 1, 1).total, expect.any(String));
  });

  it('nenabízí obsazenou noc, konec sezóny, osmou noc, nezaplacenou ani skončenou rezervaci', () => {
    const p: Property = { kind: 'hostel', id: vacantId('hostel', day, 1, true) };
    const stay: Stay = { id: p.id, kind: 'hostel', day, nights: 1, paid: true };
    expect(extension(p, stay, day, 16 * 3600)).toEqual({ state: 'full' });
    expect(extension(p, { ...stay, nights: MAX_NIGHTS }, day, 16 * 3600)).toEqual({ state: 'limit' });
    expect(extension(p, { ...stay, paid: false }, day, 16 * 3600)).toBeUndefined();
    expect(extension(p, stay, day + 1, 14 * 3600)).toBeUndefined();
    expect(extension(p, stay, day + 2, 10 * 3600)).toBeUndefined();
    expect(extension({ ...p, id: p.id + 1 }, stay, day, 16 * 3600)).toBeUndefined();
    const last = calendarDay(2026, 9, 30), camp: Property = { kind: 'camp_site', id: vacantId('camp_site', last, 1) };
    expect(extension(camp, { id: camp.id, kind: 'camp_site', day: last, nights: 1, paid: true }, last, 16 * 3600)?.state).not.toBe('offer');
  });
});

describe('zmeškaný odjezd', () => {
  const day = calendarDay(2026, 12, 10);
  const late = () => {
    const p: Property = { kind: 'hostel', id: vacantId('hostel', day, 2) }, s = setup(p, 2026, 12, 11);
    s.time.seconds = 10 * 3600;
    s.app.load({ v: 2, id: p.id, kind: 'hostel', day, nights: 1, paid: true, inside: true, entrance: { x: 15, z: 20 } });
    return { ...s, p };
  };

  it('do začátku příjmu jde další noc doplatit a klíč znovu platí', () => {
    const { app, p, ctx, time } = late();
    expect(app.hasKey).toBe(false);
    time.seconds = 14 * 3600 - 1;
    expect(app.open()[1]).toContain('data-lodging-extend="late"');
    ctx.economy.spend.mockReturnValueOnce(false);
    app.act('lodging-extend', String(p.id));
    expect(app.hasKey).toBe(false);
    app.act('lodging-extend', String(p.id));
    expect(ctx.economy.spend).toHaveBeenLastCalledWith(quote(p, day + 1, 1).total, expect.any(String));
    expect(app.hasKey).toBe(true);
    expect(app.serialize()).toMatchObject({ day, nights: 2 });
  });

  it('od začátku příjmu už ne; bez doplacení se pobyt neukládá', () => {
    const { app, p, ctx, time } = late();
    expect(app.serialize()).toBeUndefined();
    time.seconds = 14 * 3600;
    expect(app.open()[1]).not.toContain('data-lodging-extend');
    app.act('lodging-extend', String(p.id));
    expect(ctx.economy.spend).not.toHaveBeenCalled();
  });

  it('připomene se jednou, hodinu předem a jen v den odjezdu', () => {
    const { ctx, time } = late(), ring = (h: number) => time.onHour.forEach(f => f(h));
    ring(8); ring(10);
    expect(ctx.hud.notify).not.toHaveBeenCalled();
    ring(9);
    expect(ctx.hud.notify).toHaveBeenCalledOnce();
    time.today.d--;
    ring(9);
    expect(ctx.hud.notify).toHaveBeenCalledOnce();
  });

  it('připomínka radí prodloužení, jen když další noc jde koupit', () => {
    const remind = (id: number, nights: number) => {
      const { app, ctx, time } = setup({ kind: 'hostel', id }, 2026, 12, 10 + nights);
      time.seconds = 9 * 3600;
      app.load({ v: 2, id, kind: 'hostel', day, nights, paid: true });
      time.onHour.forEach(f => f(9));
      expect(ctx.hud.notify).toHaveBeenCalledOnce();
      return ctx.hud.notify.mock.lastCall![0];
    };
    const plain = t('lodging.checkoutToday', { hour: 10 });
    expect(remind(vacantId('hostel', day, 2), 1)).toBe(t('lodging.checkoutSoon', { hour: 10 }));
    expect(remind(vacantId('hostel', day, 1, true), 1)).toBe(plain);
    expect(remind(vacantId('hostel', day, MAX_NIGHTS + 1), MAX_NIGHTS)).toBe(plain);
  });
});

describe('okraje pobytu', () => {
  it('rezervace nese třídu hotelu hned, ne až od recepce', () => {
    const day = calendarDay(2026, 12, 10), p: Property = { kind: 'hotel', id: vacantId('hotel', day, 1), stars: 5 };
    const { app } = setup(p);
    app.act('lodging-book', String(p.id));
    expect(app.serialize()).toMatchObject({ paid: false, hotelStars: 5 });
  });

  it('příjezd těsně před půlnocí: apartmán pustí ve 23:59 i po půlnoci, recepce po 23. hodině ne', () => {
    const day = calendarDay(2026, 12, 10), flat: Property = { kind: 'apartment', id: vacantId('apartment', day, 1) };
    const { app, time } = setup(flat);
    time.seconds = 86399;
    app.act('lodging-book', String(flat.id));
    expect(app.serialize()).toMatchObject({ day, paid: true });
    expect(app.hasKey).toBe(true);
    time.today.d++; time.seconds = 1;
    expect(app.hasKey).toBe(true);
    time.seconds = 11 * 3600;
    expect(app.hasKey).toBe(false);

    const hostel = setup({ kind: 'hostel', id: vacantId('hostel', day, 1) });
    hostel.app.act('lodging-book', String(hostel.door.lodging!.id));
    hostel.time.seconds = 86399;
    hostel.app.receive(hostel.door);
    expect(hostel.ctx.hud.dialog).not.toHaveBeenCalled();
    expect(hostel.app.hasKey).toBe(false);
  });

  it.each([
    ['podzimní noc má 25 hodin', 2026, 10, 24, '2026-10-25T09:00:00Z'],
    ['jarní noc má 23 hodin', 2027, 3, 27, '2027-03-28T08:00:00Z'],
    ['běžná zimní noc', 2026, 12, 10, '2026-12-11T09:00:00Z'],
  ])('odjezd v 10:00 pražského času, %s', (_name, y, m, d, utc) => {
    const { app } = setup({ kind: 'hostel', id: 7 }, y, m, d);
    app.load({ v: 2, id: 7, kind: 'hostel', day: calendarDay(y, m, d), nights: 1, paid: true });
    expect(new Date(app.checkoutMs!).toISOString()).toBe(new Date(utc).toISOString());
  });

  it('návrat po odjezdu: pokoj se neobnoví, klíč neplatí a recepce nabídne nový pobyt', () => {
    const day = calendarDay(2026, 12, 10), p: Property = { kind: 'hostel', id: vacantId('hostel', day + 1, 1) };
    const { app, time, rooms, door, ctx } = setup(p);
    const save = { v: 2, id: p.id, kind: 'hostel', day, nights: 1, paid: true, inside: true, entrance: { x: 15, z: 20 } };
    time.today.d++; time.seconds = 10 * 3600 - 1;
    app.load(save); app.restoreRoom(save);
    expect(rooms.enter).toHaveBeenCalledOnce();
    time.seconds = 16 * 3600;
    app.load(save); app.restoreRoom(save);
    expect(rooms.enter).toHaveBeenCalledOnce();
    expect(app.hasKey).toBe(false);
    expect(app.serialize()).toBeUndefined();
    app.receive(door);
    expect(ctx.hud.dialog).toHaveBeenCalledOnce();
    expect(rooms.enter).toHaveBeenCalledOnce();
  });

  it('neplatný záznam klíče se zahodí a nic neotevře', () => {
    const { app, rooms } = setup({ kind: 'hostel', id: 7 });
    for (const raw of [null, 'x', { id: 7 }, { v: 2, id: 7, kind: 'hostel', day: 20797, nights: 40, paid: true, inside: true }]) {
      app.load(raw); app.restoreRoom(raw);
      expect(app.hasKey).toBe(false);
    }
    expect(rooms.enter).not.toHaveBeenCalled();
  });
});

describe('vybavení pokojů', () => {
  it('výhled z hotelu je podle třídy výš, ale nikdy nad střechou domu', () => {
    expect(([2, 3, 4, 5] as const).map(s => roomFloor(s, 40))).toEqual([1, 2, 3, 4]);
    expect(roomFloor(5, 8)).toBe(1);
    expect([0, 3, 5].map(h => roomFloor(5, h))).toEqual([0, 0, 0]);
    const { app, rooms, ctx } = setup({ kind: 'hotel', id: 9, stars: 4 });
    ctx.collision.buildingSurfaceNear.mockReturnValue(20);
    const save = { v: 2, id: 9, kind: 'hotel', hotelStars: 4, day: calendarDay(2026, 12, 10), nights: 1, paid: true, inside: true, entrance: { x: 15, z: 20 } };
    app.load(save); app.restoreRoom(save);
    expect(rooms.enter.mock.lastCall![6].cityView.lift).toBeCloseTo(3 * 3.3);
  });

  it('okno míří do ulice, i když hráč stál ke dveřím bokem nebo zády', () => {
    const street = (h: number) => Math.cos(h) > 0.2 ? 10 + 40 * Math.cos(h) : 1; // dům na severu, ulice na jih
    for (const h of [0, 0.4, 1.6, Math.PI, 4.5]) expect(Math.cos(outlook(h, street))).toBeGreaterThan(0.8);
    expect(outlook(0.4, street)).toBe(0.4);
    expect(outlook(1, () => 2)).toBe(1);
  });

  it('ve všech pokojích jde spát, převléknout se a odejít; ke každému místu se dá dojít', () => {
    const built = [...([2, 3, 4, 5] as const).map(s => buildHotelRoom(s, no, no, no)), ...ROOM_KINDS.map(k => buildLodgingRoom(k, no, no, no, no))];
    for (const room of built) {
      expect(room.cityView).toBeDefined();
      expect(room.spots.length).toBeGreaterThanOrEqual(3);
      // průchod mřížkou 0,1 m od příchodu; postava má poloměr 0,3 m
      const free = (x: number, z: number) => { const r = room.collision.resolve(x, z, .3, 0); return Math.hypot(r.x - x, r.z - z) < .02; };
      const key = (i: number, j: number) => i + ',' + j, seen = new Set<string>(), queue: [number, number][] = [[Math.round(room.spawn.x * 10), Math.round(room.spawn.z * 10)]];
      while (queue.length) {
        const [i, j] = queue.pop()!;
        if (seen.has(key(i, j)) || !free(i / 10, j / 10)) continue;
        seen.add(key(i, j));
        queue.push([i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]);
      }
      const reached = [...seen].map(k => k.split(',').map(n => +n / 10));
      for (const spot of room.spots) expect(Math.min(...reached.map(([x, z]) => Math.hypot(x - spot.x, z - spot.z)))).toBeLessThan(.5);
      room.cityView!.dispose();
    }
  });
});
