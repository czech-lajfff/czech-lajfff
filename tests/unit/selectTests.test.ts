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
  it.each([
    ['transit/FunicularDuty.ts', 'funicular-duty'],
    ['transit/funicularDutyLogic.ts', 'funicular-duty'],
    ['transit/funicularTrack.ts', 'funicular-duty'],
    ['transit/TramDriver.ts', 'tram-driver'],
    ['transit/TramDriver.ts', 'tram-shift-rating'],
    ['transit/tramShifts.json', 'tram-bend'],
    ['transit/tramSeat.ts', 'tram-bend'],
    ['activities/TaxiDuty.ts', 'taxi-duty'],
    ['activities/groceryHours.ts', 'map-groceries'],
    ['activities/openingDoors.ts', 'opening-hours'],
    ['ui/Maps.ts', 'map-groceries'],
    ['ui/mapServices.ts', 'map-services'],
    ['ui/mapGrid.ts', 'map-services'],
    ['ui/map.css', 'map-groceries'],
    ['ui/LookMenu.ts', 'look'],
    ['ui/LookPreview.ts', 'look-editor'],
    ['player/playerLook.ts', 'look'],
  ])('%s vybere scénář %s i bez změny samotného testu', (file, scenario) => {
    expect(selectTests(['src/' + file])).toContain('tests/dev/' + scenario + '.mjs');
  });

  it('nespouští specializované scénáře pro nesouvisející soubory', () => {
    const tests = selectTests(['src/transit/Metro.ts', 'src/ui/mapGrid.test.ts', 'src/ui/LookMenu.test.ts', 'src/activities/TaxiJob.ts']);
    for (const name of ['tram-bend', 'tram-driver', 'funicular-duty', 'map-services', 'map-groceries', 'look-editor', 'taxi-duty'])
      expect(tests).not.toContain('tests/dev/' + name + '.mjs');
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
