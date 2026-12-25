import { afterEach, expect, it } from 'vitest';
import { droneHudText } from '../../src/vehicles/droneHud';
import { fmtDist, setLanguage } from '../../src/i18n';

afterEach(() => setLanguage('cs'));
it('formats altitude, distance, battery, signal and wind in both languages', () => {
  const p = { x: 3, y: 14, z: 4 }, home = { x: 0, y: 14, z: 0 };
  setLanguage('cs');
  expect(droneHudText(p, home, 4, .42, .9, 3.2)).toBe(`Výška: ${fmtDist(10)} · Vzdálenost: ${fmtDist(5)} · Baterie: 42\u00a0% · Signál: 90\u00a0% · Vítr: 3\u00a0m/s`);
  setLanguage('en');
  expect(droneHudText(p, home, 4, .42, .9, 3.2)).toBe(`Altitude: ${fmtDist(10)} · Distance: ${fmtDist(5)} · Battery: 42% · Signal: 90% · Wind: 3\u00a0m/s`);
});
