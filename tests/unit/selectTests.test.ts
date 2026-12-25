import { describe, it, expect } from 'vitest';
import { selectTests, ALWAYS, RULES } from '../select.mjs';
import { existsSync } from 'node:fs';

describe('výběr prohlížečových kontrol podle změny', () => {
  it('smoke vždy, bez duplicit', () => {
    expect(selectTests([])).toEqual(ALWAYS);
    const t = selectTests(['src/roads/Traffic.ts', 'src/roads/trafficLogic.ts']);
    expect(new Set(t).size).toBe(t.length);
  });
  it('oblast zdrojů → skripty', () => {
    const t = selectTests(['src/roads/StreetSigns.ts']);
    expect(t).toContain('tests/dev/signs.mjs');
    expect(t).toContain('tests/e2e/budget.mjs');
    expect(selectTests(['docs/VISUALS.md'])).toEqual(ALWAYS);
    expect(selectTests(['src/i18n/strings/hud.ts'])).toContain('tests/dev/i18n.mjs');
  });
  it('police controls select the intersection browser scenario', () => {
    for (const file of ['src/missions/PoliceIntersection.ts', 'src/roads/Traffic.ts', 'src/player/avatarPose.ts', 'index.html'])
      expect(selectTests([file])).toContain('tests/dev/police-intersection.mjs');
  });
  it('změněný skript se spustí sám, měření výkonu ne', () => {
    expect(selectTests(['tests/dev/orloj.mjs'])).toContain('tests/dev/orloj.mjs');
    expect(selectTests(['tests/dev/perf.mjs'])).not.toContain('tests/dev/perf.mjs');
  });
  it('vybrané skripty existují', () => {
    const missing = RULES.flatMap(([, t]) => t).filter((t) => !existsSync(t));
    expect(missing).toEqual([]);
  });
});
