import { describe, expect, it, vi } from 'vitest';
import { Transit } from '../../src/transit/Transit';
import { drive } from '../../src/transit/transitMotion';

/** Metody třídy bez světa a scény: jen to, na co opravdu sahají. */
const bare = <T extends object>(own: object) => Object.assign(Object.create(Transit.prototype) as T, own);

describe('konec jízdy před uzavírkou', () => {
  const setup = () => {
    const car = { kind: 'tram' }, notify = vi.fn(), announce = vi.fn(), exit = vi.fn();
    const transit = bare<{ endEarly(car: unknown, dt: number): boolean; riding: unknown; early: { car: unknown; wait: number } }>({
      ctx: { hud: { notify }, audio: { announce } }, riding: car, early: { car: null, wait: 0 }, exit,
    });
    return { car, notify, announce, exit, transit };
  };

  it('hlásí se jednou a výstup se bez místa zkouší tiše po vteřině', () => {
    const { car, notify, announce, exit, transit } = setup();
    for (let i = 0; i < 300; i++) expect(transit.endEarly(car, 1 / 60)).toBe(false);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenCalledTimes(1);
    expect(exit.mock.calls.length).toBeGreaterThanOrEqual(5);
    expect(exit.mock.calls.length).toBeLessThanOrEqual(6);
    expect(exit.mock.calls.every(([c, quiet]) => c === car && quiet === true)).toBe(true);
  });

  it('tichý pokus bez místa nic nepíše a hráč zůstane ve voze, pokus z klávesy to řekne', () => {
    const notify = vi.fn(), wall = { x: 0, z: 0, y: 0 };
    const car = { kind: 'ferry', stoppedAt: 0, line: { variant: { stops: [wall] } }, mesh: { rotation: { y: 0 } } };
    const transit = bare<{ exit(car: unknown, quiet?: boolean): void; riding: unknown }>({
      ctx: { player: {}, rig: {}, hud: { notify }, collision: { freeSpot: () => null } }, riding: car,
    });
    transit.exit(car, true);
    expect(notify).not.toHaveBeenCalled();
    transit.exit(car);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(transit.riding).toBe(car);
  });
});

describe('konec služby řidiče autobusu', () => {
  it('v podjezdu vrátí město nad zem a schová stěny tunelu', () => {
    const car = {}, hide = vi.fn(), removeCar = vi.fn();
    const transit = bare<{ releaseRoadVehicle(): void; underground: boolean; controlledRoadVehicle: unknown }>({
      controlledRoadVehicle: car, underground: true, rideTunnel: { hide }, removeCar,
    });
    transit.releaseRoadVehicle();
    expect(removeCar).toHaveBeenCalledWith(car);
    expect(hide).toHaveBeenCalledTimes(1);
    expect(transit.underground).toBe(false);
    expect(transit.controlledRoadVehicle).toBeNull();
  });

  it.each([['5 m za zastávkou necouvne', 105, 0, 2], ['s otevřenými dveřmi zastávku neobslouží podruhé', 99, 4, 2], ['před zastávkou v ní ještě zastaví', 80, 0, 1]])('%s', (_, s, dwell, next) => {
    const car = { kind: 'bus' as const, line: { stopS: [0, 100, 400], track: { length: 500 } }, s, dwell, next: 1, speed: 0, stoppedAt: -1, length: 12, temp: false, driven: true };
    const transit = bare<{ releaseRoadVehicle(leave: boolean): void }>({ controlledRoadVehicle: car, rideTunnel: { hide: vi.fn() }, removeCar: vi.fn() });
    transit.releaseRoadVehicle(true);
    expect(car).toMatchObject({ next, temp: true, driven: false });
    for (let i = 0, last = car.s; i < 60; i++, last = car.s) { drive(car as never, 1 / 60); expect(car.s).toBeGreaterThanOrEqual(last); }
  });
});
