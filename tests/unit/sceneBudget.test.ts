import { describe, it, expect } from 'vitest';
import { SCENE_CAPS, CAP_OVERRIDES, capsFor, checkScene, formatCheck } from '../e2e/sceneBudget.mjs';

const m = (calls: number, tris: number, shadowCalls = 0, shadowTris = 0) => ({ calls, tris, shadowCalls, shadowTris });

describe('stropy scény (budget.mjs)', () => {
  it('odpovídají tabulce Společné stropy v PLAN-F5', () => {
    expect(SCENE_CAPS.center).toEqual({ calls: 105, tris: 380_000, shadowCalls: 50, shadowTris: 100_000 });
    expect(SCENE_CAPS.flight).toEqual({ calls: 120, tris: 390_000, shadowCalls: 50, shadowTris: 100_000 });
    expect(SCENE_CAPS.night).toEqual({ calls: 108, tris: 380_000, shadowCalls: 50 });
    expect(SCENE_CAPS.rain).toEqual({ calls: 108, tris: 385_000, shadowCalls: 50 });
    expect(SCENE_CAPS.newYear).toEqual({ calls: 115, tris: 380_000, shadowCalls: 50 });
    // žádný strop nesmí být volnější než CLAUDE.md (≤ 150 draw callů, ≤ 400k trojúhelníků)
    for (const c of Object.values(SCENE_CAPS)) {
      expect(c.calls ?? 0).toBeLessThanOrEqual(150);
      expect(c.tris ?? 0).toBeLessThanOrEqual(400_000);
    }
  });

  it('dočasné výjimky mají důvod a nepřekračují CLAUDE.md', () => {
    for (const [id, o] of Object.entries(CAP_OVERRIDES)) {
      expect(o.note.length, id).toBeGreaterThan(10);
      expect(o.calls ?? 0, id).toBeLessThanOrEqual(150);
      expect(o.tris ?? 0, id).toBeLessThanOrEqual(400_000);
    }
  });

  it('výjimka přepíše jen uvedené stropy', () => {
    const o = { 'newYear:bridge': { calls: 130, note: 'dav z kvádrů, sníží C2b' } };
    expect(capsFor('newYear', 'newYear:bridge', o)).toEqual({ calls: 130, tris: 380_000, shadowCalls: 50 });
    expect(capsFor('newYear', 'newYear:square', o)).toEqual(SCENE_CAPS.newYear);
    // výsledek je kopie, ne sdílený objekt
    expect(capsFor('center', 'x', {})).not.toBe(SCENE_CAPS.center);
    expect(() => capsFor('nope' as never, 'x')).toThrow();
  });

  it('kontrola: rovnost projde, překročení kterékoli veličiny selže', () => {
    const caps = SCENE_CAPS.center;
    expect(checkScene(m(105, 380_000, 50, 100_000), caps).ok).toBe(true);
    expect(checkScene(m(106, 1, 0, 0), caps).ok).toBe(false);
    expect(checkScene(m(1, 380_001, 0, 0), caps).ok).toBe(false);
    expect(checkScene(m(1, 1, 51, 0), caps).ok).toBe(false);
    expect(checkScene(m(1, 1, 0, 100_001), caps).ok).toBe(false);
    // veličina bez stropu (stínové trojúhelníky v noci) se jen vypíše
    const night = checkScene(m(90, 300_000, 40, 999_999), SCENE_CAPS.night);
    expect(night.ok).toBe(true);
    expect(night.items.find((i) => i.key === 'shadowTris')?.cap).toBeUndefined();
  });

  it('výpis označí překročení', () => {
    const s = formatCheck(checkScene(m(110, 320_400, 38, 70_000), SCENE_CAPS.night));
    expect(s).toBe('draw 110 (≤ 108) ✗, tris 320k (≤ 380k), stín draw 38 (≤ 50), stín tris 70k');
  });
});
