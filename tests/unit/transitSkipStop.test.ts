import { describe, expect, it, vi } from 'vitest';
import { Transit } from '../../src/transit/Transit';

const proto = Transit.prototype as unknown as Record<string, unknown>;

/** Stiskne Tab za jízdy a vrátí přeskok čekající na zatmění. */
function pressTab() {
  const line = { stopS: [0, 500, 900] };
  const car = { kind: 'tram', line, historic: true, s: 100, next: 1, speed: 8, dwell: 0, stoppedAt: 0 };
  let dark: () => void = () => {};
  const self = {
    riding: car as unknown, inspected: true, spacing: { remove: vi.fn() },
    canGetOff: () => false, guideTram: () => false,
    ctx: { input: { pressed: (k: string) => k === 'Tab', uiOpen: false }, hud: {}, economy: {}, fade: (cb: () => void) => { dark = cb; } },
  };
  Object.defineProperty(self, 'canSkipStop', Object.getOwnPropertyDescriptor(proto, 'canSkipStop')!);
  (proto.updateRide as (this: typeof self, dt: number) => void).call(self, 0.016);
  return { car, self, dark: () => dark() };
}

describe('přeskočení zastávky', () => {
  it('po zatmění posune vůz před příští zastávku', () => {
    const t = pressTab();
    t.dark();
    expect(t.car.s).toBe(499.5);
  });

  it('neposune vůz, který mezitím v zastávce zastavil', () => {
    const t = pressTab();
    Object.assign(t.car, { s: 500, next: 2, speed: 0, dwell: 14, stoppedAt: 1 });
    t.dark();
    expect(t.car).toMatchObject({ s: 500, speed: 0 });
  });

  it('nevrátí vůz, který zastávku mezitím minul', () => {
    const t = pressTab();
    Object.assign(t.car, { s: 520, next: 2, stoppedAt: 1 });
    t.dark();
    expect(t.car.s).toBe(520);
  });

  it('neodjede s prázdným vozem, když cestující vystoupil', () => {
    const t = pressTab();
    t.self.riding = null;
    t.dark();
    expect(t.car.s).toBe(100);
    expect(t.self.spacing.remove).not.toHaveBeenCalled();
  });
});
