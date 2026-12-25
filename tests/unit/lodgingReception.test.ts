import { expect, it, vi } from 'vitest';
import { Lodging } from '../../src/activities/Lodging';
import { calendarDay, quote } from '../../src/activities/lodgingLogic';
import type { GameCtx } from '../../src/core/ctx';
import type { Places, Door } from '../../src/activities/Places';
import type { Interiors } from '../../src/interiors/Interiors';

function reception() {
  const day = calendarDay(2026, 12, 10);
  let id = 1;
  while (![day, day + 1].every(d => quote({ kind: 'hostel', id }, d, 1).available)) id++;
  const door: Door = { x: 15, z: 20, type: 'hotel', lodging: { kind: 'hostel', id }, name: null, seed: 1, tile: '0,0' };
  const time = { onHour: [] as ((h: number) => void)[], today: { y: 2026, m: 12, d: 10 }, seconds: 16 * 3600, get hours() { return this.seconds / 3600; } };
  const ctx = { time, player: { pos: { x: 15, z: 20 } }, canTravel: true, cityPos: door, collision: { rayDistance: () => 60 },
    hud: { notify: vi.fn(), dialog: vi.fn() }, economy: { spend: vi.fn(() => true) } };
  const rooms = { enter: vi.fn(), custom: new Map() }, places = { doors: [door] };
  const app = new Lodging(ctx as unknown as GameCtx, places as unknown as Places, rooms as unknown as Interiors, vi.fn(), vi.fn());
  const confirm = () => ctx.hud.dialog.mock.lastCall![2][0].action();
  return { app, day, id, door, time, ctx, rooms, confirm };
}

it('po 23. hodině lze rezervovat až další den; zavřená recepce ani neúspěšná platba nevydají klíč', () => {
  const { app, day, id, door, time, ctx, rooms, confirm } = reception();
  time.seconds = 23 * 3600;
  app.act('lodging-book', String(id));
  expect(app.serialize()).toMatchObject({ day: day + 1, paid: false, id });
  app.receive(door);
  expect(ctx.hud.dialog).not.toHaveBeenCalled();
  time.today.d++;
  time.seconds = 14 * 3600;
  ctx.economy.spend.mockReturnValue(false);
  app.receive(door); confirm();
  expect(ctx.economy.spend).toHaveBeenCalledOnce();
  expect(app.hasKey).toBe(false);
  expect(rooms.enter).not.toHaveBeenCalled();
});

it('před úhradou znovu ověří pozici; s klíčem je noční návrat bez další platby', () => {
  const { app, door, time, ctx, rooms, confirm } = reception();
  app.receive(door);
  ctx.player.pos.x += 5; confirm();
  expect(ctx.economy.spend).not.toHaveBeenCalled();
  ctx.player.pos.x = door.x;
  app.receive(door); confirm();
  expect(app.hasKey).toBe(true);
  time.today.d++;
  time.seconds = 3600;
  app.receive(door);
  expect(ctx.economy.spend).toHaveBeenCalledOnce();
  expect(rooms.enter).toHaveBeenCalledTimes(2);
  time.seconds = 10 * 3600;
  expect(app.serialize()).toBeUndefined();
});
