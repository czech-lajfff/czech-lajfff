import { afterEach, expect, it } from 'vitest';
import { Attractions } from '../../src/attractions/Attractions';
import { ensureLanguage, getLanguage, setLanguage } from '../../src/i18n';

const original = getLanguage();
afterEach(() => setLanguage(original));

it.each([
  ['cs', 12, 24, 15, 'Hlavní vstup', '14:00', 'V areálu do', '16:00'],
  ['en', 7, 15, 20, 'Main entrance', '19:00', 'Stay until', '21:00'],
  ['cs', 12, 10, 15.75, 'Hlavní vstup', '15:30', 'V areálu do', '16:00'],
] as const)('telefon rozlišuje poslední vstup do zoo a uzavření areálu (%s, %i/%i)', async (lang, m, d, hour, gate, entry, grounds, close) => {
  await ensureLanguage(lang);
  setLanguage(lang);
  const a = Object.assign(Object.create(Attractions.prototype), {
    ctx: { time: { today: { y: 2026, m, d }, date: new Date(2026, m - 1, d), hours: hour, seconds: hour * 3600 } },
    rinks: [], zoo: { passProgress: () => ({ done: 0, total: 1 }) }, race: {}, slalom: { best: null },
  });
  const html = a.phonePage()[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  expect(html).toContain(`${gate} 09:00–${entry}`);
  expect(html).toContain(`${grounds} ${close}`);
});
