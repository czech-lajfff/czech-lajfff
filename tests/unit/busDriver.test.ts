import { describe, expect, it, vi } from 'vitest';
import { BusDriver } from '../../src/transit/driverJob';
import { busTimes, busPay, busDelay, isReverseRun, roadDriverKind, steerBus } from '../../src/transit/driverJobLogic';

describe('směna řidiče autobusu', () => {
  it('používá časy spoje včetně stejné minuty a přechodu půlnoci', () => {
    expect(busTimes([{ t: 86340 }, { t: 86460 }, { t: 86460 }])).toEqual([0, 120, 120]);
    expect(busTimes([{ t: 0 }, {}])).toBeNull();
    expect(busTimes([{ t: 60 }, { t: 0 }])).toBeNull();
  });
  it('měří náskok a zpoždění mezi zastávkami i přesně u označníku', () => {
    expect(busDelay(40, 120, 0, 50, 100)).toBe(-20);
    expect(busDelay(140, 120, 0, 0, 100)).toBe(20);
    expect(busDelay(7, 0, 0, 0, 0)).toBe(7);
  });
  it('řízení nepřekročí okraje pruhu ani neposune stojící vůz', () => {
    expect(steerBus(0, 1, 100)).toBe(.9);
    expect(steerBus(0, -1, 100)).toBe(-1.5);
    expect(steerBus(.5, -1, 0)).toBe(.5);
  });
  it('nabízí silniční linky PID podle druhu vozidla a vyřadí neúplný protisměr', () => {
    expect(roadDriverKind('bus', '112')).toBe('bus');
    expect(roadDriverKind('bus', '22')).toBeNull();
    expect(roadDriverKind('trolleybus', '53')).toBe('trolleybus');
    expect(roadDriverKind('trolleybus', '58')).toBe('trolleybus');
    expect(roadDriverKind('tram', '51')).toBeNull();
    expect(isReverseRun(
      { routeId: '51', from: 'Bořislavka', to: 'Hradčanská' },
      { routeId: '51', from: 'Hradčanská', to: 'Bořislavka' },
    )).toBe(true);
    expect(isReverseRun(
      { routeId: '58', from: 'Palmovka', to: 'Letňanská' },
      { routeId: '58', from: 'Nový Prosek', to: 'Palmovka' },
    )).toBe(false);
  });
  it('neplatí za samotný nástup, přeskočené úseky ani přesčas', () => {
    expect(busPay(300, 0)).toBe(0);
    expect(busPay(1, 3600)).toBe(0);
    expect(busPay(7200, 3600)).toBe(270);
    expect(busPay(36000, 36000)).toBe(2156);
  });
});

describe('ukončení směny řidiče autobusu', () => {
  const setup = (collision: Record<string, unknown>) => {
    const spawn = vi.fn();
    const ctx = {
      player: { mode: 'transit', speed: 0, setVisible: vi.fn(), spawn },
      rig: { setMode: vi.fn() },
      hud: { notify: vi.fn(), dialog: vi.fn(), setMission: vi.fn() },
      economy: { earn: vi.fn() },
      collision,
    };
    const transit = { releaseRoadVehicle: vi.fn(), wallAhead: () => ({ at: Infinity, pace: 0 }), closure: { ranges: () => [] } };
    const driver = Object.create(BusDriver.prototype) as BusDriver;
    Object.assign(driver, {
      ctx, transit,
      shift: {
        car: { mesh: { position: { x: 0, y: 5, z: 0 }, rotation: { y: 0 } } },
        run: { kind: 'bus', line: { route: { short: '112' } } },
        elapsed: 0, credited: 0, served: 0, points: 0, full: false,
      },
    });
    return { driver, spawn, transit, dialog: ctx.hud.dialog };
  };
  const dry = { y: 5, water: false, bridge: false, level: 5 };
  const clear = { x: 0, z: 0, hit: false, nx: 0, nz: 0 };

  it('při zablokované pravé straně vystoupí na volnou levou stranu', () => {
    const collision = {
      groundAt: () => dry, inside: () => false, blocksExit: () => false,
      resolve: (x: number, z: number) => ({ ...clear, x, z, hit: x < 0 }),
    };
    const { driver, spawn, transit } = setup(collision);
    driver.end(false);
    expect(spawn).toHaveBeenCalledOnce();
    const call = spawn.mock.calls[0];
    expect(call[0]).toBeCloseTo(2.8);
    expect(call[1]).toBeCloseTo(0);
    expect(call[2]).toBe(0);
    expect(call[3]).toBe(5);
    expect(transit.releaseRoadVehicle).toHaveBeenCalledOnce();
  });

  it('bez dokončené jízdy souhrn neukazuje body, po dojezdu do další zastávky ano', () => {
    const free = { groundAt: () => dry, inside: () => false, blocksExit: () => false, resolve: (x: number, z: number) => ({ ...clear, x, z }) };
    for (const [credited, served, rated] of [[0, 1, false], [90, 2, true]] as const) {
      const { driver, dialog } = setup(free);
      Object.assign((driver as unknown as { shift: object }).shift, { credited, served, missed: 0, elapsed: 100, points: 80 * served });
      driver.end(false);
      expect(/\/\s?100/.test(dialog.mock.calls[0][1])).toBe(rated);
    }
  });

  it('bez bezpečného místa směnu neukončí a hráče nepřemístí', () => {
    const collision = {
      groundAt: () => dry, inside: () => false, blocksExit: () => false,
      resolve: (x: number, z: number) => ({ ...clear, x, z, hit: true }),
    };
    const { driver, spawn, transit } = setup(collision);
    driver.end(false);
    expect(spawn).not.toHaveBeenCalled();
    expect(transit.releaseRoadVehicle).not.toHaveBeenCalled();
    expect((driver as unknown as { shift: unknown }).shift).toBeTruthy();
    expect((driver as unknown as { ctx: { hud: { notify: ReturnType<typeof vi.fn> } } }).ctx.hud.notify).toHaveBeenCalled();
  });

  it('na konečné bez místa k výstupu nechá dveře otevřené a po uvolnění směnu dokončí', () => {
    let blocked = true;
    const { driver, spawn } = setup({
      groundAt: () => dry, inside: () => false, blocksExit: () => false,
      resolve: (x: number, z: number) => ({ ...clear, x, z, hit: blocked }),
    });
    type Offer = { key: string; action: () => void };
    const offers: Offer[] = [];
    const inner = driver as unknown as {
      ctx: Record<string, unknown>; people: unknown; follow: () => void;
      shift: { car: Record<string, unknown>; run: Record<string, unknown>; served: number } | null;
    };
    Object.assign(inner.ctx, { input: { isDown: () => false }, offerInteraction: (o: Offer) => { offers.push(o); } });
    Object.assign(inner, { people: { waitingFor: () => 0 }, follow: () => {} });
    const shift = inner.shift!;
    Object.assign(shift, { doorTime: 6, previous: 0, arrivalScore: 100, legStart: 0, legClock: 0, request: true });
    Object.assign(shift.car, { next: 1, dwell: 6, stoppedAt: 1, s: 100, speed: 0, lateral: 0 });
    Object.assign(shift.run, {
      times: [0, 60],
      line: { route: { short: '112' }, stopS: [0, 100], variant: { stops: [{ name: 'A' }, { name: 'B' }] } },
    });
    const close = () => { offers.length = 0; driver.update(0.016); offers.find(o => o.key === 'KeyE')!.action(); };
    close();
    expect(shift.car).toMatchObject({ next: 1, dwell: 6 });
    expect(shift.served).toBe(0);
    expect(spawn).not.toHaveBeenCalled();
    blocked = false;
    close();
    expect(spawn).toHaveBeenCalledOnce();
    expect(inner.shift).toBeNull();
    expect(shift.served).toBe(1);
  });
});
