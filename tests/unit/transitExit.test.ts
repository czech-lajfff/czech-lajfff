import { describe, expect, it, vi } from 'vitest';
import { Transit } from '../../src/transit/Transit';
import { transitBoreAt, transitShoreExit, transitVehicleExit, transitWalkExit } from '../../src/transit/transitExit';

const dry = { y: 7, bridge: false, water: false, level: 7 };
const wet = { y: 4, bridge: false, water: true, level: 7 };
const clear = { x: 0, z: 0, hit: false, nx: 0, nz: 0 };
const empty = {
  groundAt: () => dry,
  inside: () => false,
  resolve: () => clear,
  blocksExit: () => false,
  freeSpot: () => null,
};

describe('výstup z MHD', () => {
  it('preferuje pravou stranu vozu a přesune se na opačnou, když je pravá zablokovaná', () => {
    const right = transitVehicleExit(empty, { x: 0, y: 7, z: 0 }, 0);
    expect(right).not.toBeNull();
    expect(right!.x).toBeCloseTo(-2.8);
    expect(right!.z).toBeCloseTo(0);
    expect(right!.yHint).toBe(7);
    expect(right!.swim).toBe(false);
    const rightBlocked = { ...empty, resolve: (x: number) => ({ ...clear, hit: x < 0 }) };
    expect(transitVehicleExit(rightBlocked, { x: 0, y: 7, z: 0 }, 0)?.x).toBeCloseTo(2.8);
  });

  it('z tramvaje a autobusu vystoupí na chodník, ne do jízdního pruhu', () => {
    // vůz jede na jih, vpravo je západ; vozovka končí 6 m od osy vozu
    const road = (x: number, _z: number, margin: number) => x > -6 - margin;
    const spot = transitWalkExit(empty, { x: 0, y: 7, z: 0 }, 0, road)!;
    expect(spot.x).toBeLessThanOrEqual(-6.45);
    expect(spot.x).toBeGreaterThan(-7);
    expect(spot.yHint).toBe(7);
    // zeď nebo voda u obrubníku: popojde podél vozu, nebo místo nenajde
    const pole = { ...empty, resolve: (_x: number, z: number) => ({ ...clear, hit: Math.abs(z) < 1 }) };
    expect(Math.abs(transitWalkExit(pole, { x: 0, y: 7, z: 0 }, 0, road)!.z)).toBeCloseTo(1.5);
    expect(transitWalkExit({ ...empty, groundAt: () => wet }, { x: 0, y: 7, z: 0 }, 0, road)).toBeNull();
    expect(transitWalkExit(empty, { x: 0, y: 7, z: 0 }, 0, () => true)).toBeNull();
  });

  it('v tunelu použije tubus a zachová podzemní vrstvu bez dotazu na povrch', () => {
    const groundAt = vi.fn(() => ({ ...dry, y: 44 }));
    const bore = { id: 1, name: 'Tunel', contact: (x: number, z: number) => ({ x, z, y: 7, hit: x > 1 }) };
    const collision = { ...empty, groundAt };
    const spot = transitVehicleExit(collision, { x: 0, y: 7, z: 0 }, 0, bore as never);
    expect(spot).not.toBeNull();
    expect(spot!.x).toBeCloseTo(-2.8);
    expect(spot!.z).toBeCloseTo(0);
    expect(spot!.yHint).toBe(7);
    expect(spot!.swim).toBe(false);
    expect(groundAt).not.toHaveBeenCalled();
  });

  it('najde tubus jen pro bod uvnitř trouby', () => {
    const wide = { id: 1, name: 'A', contact: () => ({ x: 0, z: 0, y: 7, hit: false }) };
    const narrow = { id: 2, name: 'B', contact: () => ({ x: 0, z: 0, y: 7, hit: true }) };
    expect(transitBoreAt([narrow, wide] as never, 0, 0)).toBe(wide);
    expect(transitBoreAt([narrow] as never, 0, 0)).toBeUndefined();
    expect(transitBoreAt(undefined, 0, 0)).toBeUndefined();
  });

  it('u přívozu nepustí hráče na mokrou buňku a jinde použije záložní okruh', () => {
    const freeSpot = vi.fn()
      .mockReturnValueOnce(null)
      .mockReturnValueOnce({ x: 5, z: 6 });
    const collision = { ...empty, freeSpot, groundAt: () => dry };
    expect(transitShoreExit(collision, 0, 0)).toEqual({ x: 5, z: 6, yHint: 7, swim: false });
    expect(freeSpot).toHaveBeenCalledTimes(2);
    expect(transitShoreExit({ ...empty, freeSpot: () => ({ x: 0, z: 0 }), groundAt: () => wet }, 0, 0)).toBeNull();
  });

  it('ruční výstup a znovunastoupení zruší naplánovaný automatický výstup a smaže exitAt', () => {
    vi.useFakeTimers();
    try {
      const car = {
        kind: 'tram', stoppedAt: 1, exitAt: 1,
        mesh: { position: { x: 0, y: 7, z: 0 }, rotation: { y: 0 } },
        line: { variant: { stops: [{ name: 'A', x: 0, z: 0 }, { name: 'B', x: 10, z: 0 }] } },
      };
      const pos = { copy() {} };
      const ctx = {
        player: { mode: 'transit', pos, setVisible() {}, spawn() {} },
        rig: { setMode() {}, firstPersonSeat: false, followPitch: 0, firstPerson: false, target: pos, yaw: 0, pitch: 0, snap() {} },
        collision: empty,
        world: { tiles: new Map() },
        vehicles: { bores: [] },
        hud: { notify() {} },
        audio: { announce() {} },
      };
      const proto = Transit.prototype as unknown as {
        announce(c: typeof car): void;
        exit(c: typeof car): void;
        clearExitTimer(): void;
      };
      const self = {
        ctx, riding: car as typeof car | null, attending: null, inside: true, seatNode: null,
        footView: false, underground: false, early: { car: null }, onRide: [],
        rideTunnel: { hide() {} },
        exitTimer: null as ReturnType<typeof setTimeout> | null,
        clearExitTimer: proto.clearExitTimer,
        exit: proto.exit,
        exitSpot: Transit.prototype.exitSpot,
      };
      // 1) Příjezd na exitAt -> ruční výstup za 500 ms -> znovunastoupení -> starý časovač nesmí vyhodit.
      proto.announce.call(self, car);
      vi.advanceTimersByTime(500);
      self.exit.call(self, car);
      expect(self.riding).toBeNull();
      expect(car.exitAt).toBeUndefined();
      self.riding = car;
      vi.advanceTimersByTime(2000);
      expect(self.riding).toBe(car);

      // 2) Bez ručního výstupu automatický výstup po 1500 ms proběhne a smaže exitAt.
      car.exitAt = 1;
      proto.announce.call(self, car);
      vi.advanceTimersByTime(1500);
      expect(self.riding).toBeNull();
      expect(car.exitAt).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it('odložený dialog cílové stanice vlaku se neotevře ani nenastoupí po opuštění pěšího režimu venku', () => {
    vi.useFakeTimers();
    try {
      const dialog = vi.fn();
      const rideTrain = vi.fn();
      const ctx = { outdoors: true, player: { mode: 'foot' }, hud: { dialog } };
      const self = { enabled: true, riding: null as unknown, ctx, rideTrain };
      const choose = (Transit.prototype as unknown as { chooseDestination(st: unknown, dep: number, line: unknown, from: number): void }).chooseDestination;
      const line = { route: { short: 'S1' }, variant: { headsign: 'B', stops: [{ name: 'A', t: 0 }, { name: 'B', t: 60 }] } };

      // 1) Hráč mezitím vejde do interiéru / přestane být venku -> dialog se vůbec neotevře.
      choose.call(self, { name: 'A' }, 0, line, 0);
      ctx.outdoors = false;
      vi.runAllTimers();
      expect(dialog).not.toHaveBeenCalled();

      // 2) Dialog se otevře venku, ale hráč poté vstoupí do auta -> klik na cíl vlak nespustí.
      ctx.outdoors = true;
      choose.call(self, { name: 'A' }, 0, line, 0);
      vi.runAllTimers();
      expect(dialog).toHaveBeenCalledTimes(1);
      ctx.player.mode = 'vehicle';
      (dialog.mock.calls[0][2] as { action(): void }[])[0].action();
      expect(rideTrain).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
