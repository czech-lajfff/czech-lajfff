import { describe, expect, it } from 'vitest';
import { PHASE } from '../../src/roads/signals';
import {
  advanceSignalOverride, overrideLamp, overridePedestrianTime, startSignalOverride, TERMINAL_SIGNAL_DURATION, TERMINAL_CLEAR_LIMIT, occupiesSignalJunction,
} from '../../src/roads/signalOverride';

describe('terminal signal override', () => {
  it('clears the junction on both sides of a directional green', () => {
    const start = startSignalOverride('direction', 1, 1, 0);
    expect([overrideLamp(start, 0, 0), overrideLamp(start, 1, 0)]).toEqual(['amber', 'red']);
    expect(overridePedestrianTime(start, 1, 0)).toBe(0);
    const clear = advanceSignalOverride(start, PHASE.amber, true)!;
    const time = PHASE.amber + PHASE.allRed + 10;
    expect(advanceSignalOverride(clear, time, false)).toBe(clear);
    const active = advanceSignalOverride(clear, time, true)!;
    expect([overrideLamp(active, 0, time), overrideLamp(active, 1, time)]).toEqual(['red', 'green']);
    expect(overridePedestrianTime(active, 0, time + 1)).toBe(TERMINAL_SIGNAL_DURATION - 1);
    expect(overridePedestrianTime(active, 1, time + 1)).toBe(0);
    const end = time + TERMINAL_SIGNAL_DURATION;
    const amber = advanceSignalOverride(active, end, true)!;
    expect(overrideLamp(amber, 1, end)).toBe('amber');
    const exit = advanceSignalOverride(amber, end + PHASE.amber, true)!;
    expect(overrideLamp(exit, 1, end + PHASE.amber)).toBe('red');
    const restore = end + PHASE.amber + PHASE.allRed;
    expect(advanceSignalOverride(exit, restore, false)).toBe(exit);
    expect(advanceSignalOverride(exit, restore, true)).toBeNull();
  });

  it('keeps walkers stopped during all red and restores priority during flashing amber', () => {
    for (const mode of ['all-red', 'flash'] as const) {
      const start = startSignalOverride(mode, 0, 0, 0);
      expect(advanceSignalOverride(start, PHASE.allRed - 0.1, true)).toBe(start);
      const active = advanceSignalOverride(start, PHASE.allRed, true)!;
      expect(overrideLamp(active, 1, PHASE.allRed)).toBe(mode === 'flash' ? 'amber' : 'red');
      expect(overrideLamp(active, 1, PHASE.allRed + 0.5)).toBe(mode === 'flash' ? 'off' : 'red');
      expect(overridePedestrianTime(active, 1, PHASE.allRed)).toBe(mode === 'flash' ? null : 0);
      const exit = advanceSignalOverride(active, PHASE.allRed + TERMINAL_SIGNAL_DURATION, true)!;
      expect(exit.phase).toBe('exit-clear');
    }
  });

  it('nejpozději za 15 s přepne i při nevyklizeném středu v obou směrech', () => {
    const entry = startSignalOverride('flash', 0, 0, 3);
    expect(advanceSignalOverride(entry, 3 + TERMINAL_CLEAR_LIMIT - 0.01, false)).toBe(entry);
    const active = advanceSignalOverride(entry, 3 + TERMINAL_CLEAR_LIMIT, false)!;
    expect(active.phase).toBe('active');
    const exit = advanceSignalOverride(active, active.since + TERMINAL_SIGNAL_DURATION, false)!;
    expect(exit.phase).toBe('exit-clear');
    expect(advanceSignalOverride(exit, exit.since + TERMINAL_CLEAR_LIMIT - 0.01, false)).toBe(exit);
    expect(advanceSignalOverride(exit, exit.since + TERMINAL_CLEAR_LIMIT, false)).toBeNull();
  });

  it('dlouhá souprava vedle křižovatky ji neobsazuje jen kvůli své délce', () => {
    const j = { x: 0, z: 0, radius: 5 };
    expect(occupiesSignalJunction(j, { x: 8, z: 0, h: 0, length: 30, width: 2.5 })).toBe(false);
    expect(occupiesSignalJunction(j, { x: 0, z: 0, h: 0, length: 30, width: 2.5 })).toBe(true);
    expect(occupiesSignalJunction(j, { x: 0, z: -22, h: 0, length: 30, width: 2.5 })).toBe(false);
  });

});
