import { describe, expect, it, vi } from 'vitest';
import { Transit } from '../../src/transit/Transit';
import { line41TripAt } from '../../src/transit/historicTramSchedule';

type Kind = 'train' | 'tram' | 'bus' | 'ferry' | 'funicular';
const proto = Transit.prototype as unknown as Record<string, (...a: never[]) => unknown>;

/** Vůz na konci trasy s cestujícím; `spot` = našlo se místo k výstupu. */
function arrived(kind: Kind, spot: boolean) {
  const route = { mode: kind };
  const line = { route, variant: { dir: 0, stops: [{ name: 'A' }, { name: 'B' }] }, stopS: [0, 500], track: { length: 500 } };
  const back = { ...line, variant: { dir: 1, stops: [{ name: 'B' }, { name: 'A' }] } };
  const car = { kind, line, s: 500, next: 2, speed: 0, stoppedAt: 1, mesh: { rotation: { y: 0 } } };
  const seen: { s: number; stop: string }[] = [];
  const self = {
    riding: car as unknown, lines: [line, back], attending: null, inside: true, seatNode: null, footView: false,
    underground: false, early: { car: null }, onRide: [], rideTunnel: { hide() {} }, spacing: { remove: vi.fn() },
    ctx: {
      hud: { notify() {} },
      player: { mode: 'transit', pos: {}, setVisible() {}, spawn() {} },
      rig: { setMode() {}, target: { copy() {} }, snap() {} },
    },
    turnAround: proto.turnAround, terminusExit: proto.terminusExit, forceExit: proto.forceExit, exit: proto.exit, clearExitTimer() {},
    exitSpot(c: typeof car) {
      seen.push({ s: c.s, stop: c.line.variant.stops[c.stoppedAt]!.name });
      return spot ? { spot: { x: 0, z: 0, yHint: 0 } } : null;
    },
  };
  const run = () => (proto.runOut as unknown as (this: typeof self, c: typeof car) => void).call(self, car);
  return { car, line, self, seen, run };
}

describe('konec trasy s cestujícím', () => {
  for (const kind of ['train', 'tram', 'bus', 'ferry', 'funicular'] as const) {
    it(`${kind}: vysadí na konečné, ne na začátku`, () => {
      const t = arrived(kind, true);
      t.run();
      expect(t.seen).toEqual([{ s: 500, stop: 'B' }]);
      expect(t.self.riding).toBeNull();
      expect(t.car.s).toBe(0);
    });

    it(`${kind}: bez místa k výstupu zůstane i s cestujícím na konci`, () => {
      const t = arrived(kind, false);
      t.run();
      expect(t.self.riding).toBe(t.car);
      expect(t.car.s).toBe(500);
      expect(t.car.line).toBe(t.line);
    });
  }
});

describe('historická linka po skončení jízdy', () => {
  for (const spot of [true, false]) {
    it(spot ? 'vysadí a vůz stáhne' : 'bez místa k výstupu vůz i s cestujícím nestáhne', () => {
      const car = { line: { stopS: [0, 500] }, s: 300, historic: true, historicRunStart: undefined as number | undefined };
      const withdraw = vi.fn();
      const self = {
        riding: car as unknown, withdraw, shown: () => false,
        ctx: { time: { today: { y: 2027, m: 1, d: 2, wd: 6 }, seconds: 3 * 3600 }, gameMode: 'real-life', hud: { notify() {} } },
        forceExit: proto.forceExit, terminusExit: proto.terminusExit,
        exit(this: { riding: unknown }) { if (spot) this.riding = null; },
      };
      (proto.updateHistoricCar as unknown as (this: typeof self, c: typeof car, dt: number, p: object) => void)
        .call(self, car, 0.016, { x: 0, z: 0 });
      expect(self.riding).toBe(spot ? null : car);
      expect(withdraw).toHaveBeenCalledTimes(spot ? 1 : 0);
    });
  }
});

describe('přívoz po skončení pobytu na poslední zastávce', () => {
  it('vysadí na břehu, u kterého stojí, ne u první zastávky', () => {
    const t = arrived('ferry', true);
    const spawn = vi.fn();
    t.line.variant.stops = [{ name: 'A', x: 0, z: 0 }, { name: 'B', x: 500, z: 0 }] as never;
    t.car.stoppedAt = -1;
    Object.assign(t.self.ctx, { collision: { freeSpot: (x: number, z: number) => ({ x, z }), groundAt: () => ({ y: 1, water: false }), inside: () => false, resolve: (x: number, z: number) => ({ x, z, hit: false }), blocksExit: () => false } });
    t.self.ctx.player.spawn = spawn;
    t.self.exitSpot = proto.exitSpot as never;
    t.run();
    expect(spawn).toHaveBeenCalled();
    expect(spawn.mock.calls[0]![0]).toBe(500);
  });
});

describe('historická linka: čekání na výstup přes začátek dalšího spoje', () => {
  it('vůz s cestujícím se nepřesune na začátek nového spoje', () => {
    const today = { y: 2027, m: 5, d: 15, wd: 6 };
    let next = 4 * 3600;
    while (next < 86400 && !line41TripAt(today, next, true)) next += 60;
    expect(next).toBeLessThan(86400);
    const car = { line: { stopS: [0, 500] }, s: 300, historic: true, historicRunStart: undefined as number | undefined };
    const time = { today, seconds: 3 * 3600 };
    const self = {
      riding: car as unknown, withdraw: vi.fn(), shown: () => false,
      ctx: { time, gameMode: 'real-life', hud: { notify() {} } },
      forceExit: proto.forceExit, terminusExit: proto.terminusExit, exit() {},
    };
    const step = () => (proto.updateHistoricCar as unknown as (this: typeof self, c: typeof car, dt: number, p: object) => void)
      .call(self, car, 0.016, { x: 0, z: 0 });
    step();
    const s = car.s;
    time.seconds = next;
    step();
    expect(car.s).toBe(s);
    expect(car.historicRunStart).toBeUndefined();
    expect(self.riding).toBe(car);
  });
});
