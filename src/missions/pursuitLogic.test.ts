import { describe, expect, it } from 'vitest';
import { advancePursuit, newPursuitState, PURSUIT, pursuitDirection, pursuitWasSafe, safePursuitGap } from './pursuitLogic';

describe('bezpečné ukončení policejního výjezdu', () => {
  it('počítá odstup jako časovou rezervu, nikoli pevnou vzdálenost', () => {
    expect(safePursuitGap(0)).toBe(10);
    expect(safePursuitGap(20)).toBe(40);
    expect(safePursuitGap(-5)).toBe(10);
    expect(safePursuitGap(Infinity)).toBe(10);
  });

  it('ztrátu dohledu ukončí až po souvislé prodlevě a po obnovení výhledu počítá znovu', () => {
    let s = newPursuitState();
    s = advancePursuit(s, { dt: PURSUIT.lostSeconds - 1, visible: false, safelyFollowing: false, unsafe: false, targetStopped: false });
    expect(s.end).toBeNull();
    s = advancePursuit(s, { dt: 1, visible: true, safelyFollowing: true, unsafe: false, targetStopped: false });
    expect(s.end).toBeNull();
    s = advancePursuit(s, { dt: PURSUIT.lostSeconds, visible: false, safelyFollowing: false, unsafe: false, targetStopped: false });
    expect(s.end).toBe('lost');
  });

  it('zastavení vozu je platným koncem a blízké sledování skončí pro riziko', () => {
    const stopped = advancePursuit(newPursuitState(), { dt: 1, visible: true, safelyFollowing: false, unsafe: false, targetStopped: true });
    expect(stopped.end).toBe('stopped');
    let risky = newPursuitState();
    risky = advancePursuit(risky, { dt: 2, visible: true, safelyFollowing: false, unsafe: true, targetStopped: false });
    expect(risky.end).toBeNull();
    risky = advancePursuit(risky, { dt: 1, visible: true, safelyFollowing: false, unsafe: true, targetStopped: false });
    expect(risky.end).toBe('risk');
    expect(pursuitWasSafe(risky)).toBe(false);
  });

  it('náraz výjezd ukončí hned a do bezpečného hodnocení nepustí', () => {
    const hit = advancePursuit(newPursuitState(), { dt: 0.1, visible: true, safelyFollowing: true, unsafe: false, targetStopped: false, impact: true });
    expect(hit.end).toBe('risk');
    expect(pursuitWasSafe(hit)).toBe(false);
    const safe = advancePursuit(newPursuitState(), { dt: 1000, visible: true, safelyFollowing: true, unsafe: false, targetStopped: true });
    expect(pursuitWasSafe(safe)).toBe(true); // rychlost ani celkový čas výjezd neznámkují
  });

  it('hlásí světovou stranu podle os mapy: +x je východ, +z jih', () => {
    const toward = (x: number, z: number) => pursuitDirection(Math.atan2(x, z));
    expect([toward(0, -1), toward(1, -1), toward(1, 0), toward(1, 1), toward(0, 1), toward(-1, 1), toward(-1, 0), toward(-1, -1)])
      .toEqual(['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw']);
    expect(pursuitDirection(-9 * Math.PI)).toBe('n');
  });
});
