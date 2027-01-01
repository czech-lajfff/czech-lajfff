import { expect, it, vi } from 'vitest';
import { Economy } from '../../src/activities/Economy';
import { Trip } from '../../src/activities/Trip';
import { GameTime } from '../../src/core/GameTime';

it('Výlet uzná jen platnou jízdenku na lanovku a odmění ji právě jednou', () => {
  const hud = { notify: vi.fn() }, time = new GameTime(), economy = new Economy(hud, time);
  const trip = new Trip({
    economy, hud, player: { pos: { x: 0, y: 0, z: 0 }, godMode: false, swimming: false },
    photo: { taken: new Set() }, canTravel: () => true, getWaypoint: () => null, setWaypoint: () => {},
  });
  trip.load({ done: ['orloj'] });
  economy.tickets.push({ kind: '24h', until: time.abs });
  for (const kind of ['30', '90'] as const) {
    expect(economy.buyTicket(kind)).toBe(true);
    const paid = economy.money;
    trip.update(1);
    expect(trip.next?.id).toBe('ticket');
    expect(economy.money).toBe(paid);
  }
  expect(economy.buyTicket('24h')).toBe(true);
  const paid = economy.money;
  trip.update(1);
  expect(trip.next?.id).toBe('bridge');
  trip.load(trip.serialize());
  trip.update(1);
  expect(economy.money).toBe(paid + 50);
});

it('během průvodce prvním spuštěním neradí Výlet další krok, po jeho skončení ano', () => {
  let guide = true;
  const hud = { notify: vi.fn() }, economy = new Economy(hud, new GameTime());
  const trip = new Trip({
    economy, hud, player: { pos: { x: 0, y: 0, z: 0 }, godMode: false, swimming: false },
    photo: { taken: new Set(['orloj']) }, canTravel: () => true, getWaypoint: () => null, setWaypoint: () => {},
    guideShown: () => guide,
  });
  trip.complete('ticket');
  expect(hud.notify.mock.calls.filter(([text]) => String(text).startsWith('🧭'))).toEqual([]);
  guide = false;
  trip.complete('orloj');
  expect(hud.notify.mock.calls.filter(([text]) => String(text).startsWith('🧭'))).toHaveLength(1);
});
