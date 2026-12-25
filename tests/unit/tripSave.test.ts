import { expect, it, vi } from 'vitest';
import { Economy } from '../../src/activities/Economy';
import { Trip } from '../../src/activities/Trip';
import { TRIP_BONUS, TRIP_STEPS, type TripState } from '../../src/activities/tripLogic';
import { GameTime } from '../../src/core/GameTime';

it('neúspěšný zápis nepřidá krok ani peníze; poslední krok s bonusem se uloží jediným zápisem', () => {
  const hud = { notify: vi.fn() }, economy = new Economy(hud, new GameTime());
  const trip = new Trip({
    economy, hud, player: { pos: { x: 0, y: 0, z: 0 }, godMode: false, swimming: false },
    photo: { taken: new Set() }, canTravel: () => true, getWaypoint: () => null, setWaypoint: () => {},
  });
  const done = TRIP_STEPS.filter(s => s.id !== 'save').map(s => s.id);
  trip.load({ done });
  const before = economy.money, after = before + TRIP_BONUS + 50;
  const fail = vi.fn(() => false);
  expect(trip.save(fail)).toBe(false);
  expect(fail).toHaveBeenCalledOnce();
  expect(fail).toHaveBeenCalledWith({ done: [...done, 'save'] }, after);
  expect(trip.serialize()).toEqual({ done });
  expect(economy.money).toBe(before);
  expect(economy.log).toHaveLength(0);

  const write = vi.fn((_state: TripState, _money: number) => true);
  expect(trip.save(write)).toBe(true);
  expect(write).toHaveBeenCalledOnce();
  expect(write).toHaveBeenCalledWith({ done: [...done, 'save'] }, after);
  expect(economy.money).toBe(after);

  // Po načtení téhož save se nepřidá odměna ani bonus znovu.
  trip.load(write.mock.calls[0][0]);
  expect(trip.save(write)).toBe(true);
  expect(economy.money).toBe(after);
  expect(economy.log).toHaveLength(1);
});
