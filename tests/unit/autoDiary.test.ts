import { afterEach, describe, expect, it } from 'vitest';
import { ensureLanguage, setLanguage } from '../../src/i18n';
import { autoDiaryHtml, autoDiaryPhoneHtml } from '../../src/auto/autoDiary';
import type { AutoEntry } from '../../src/auto/autoDay';
import type { AutoDiaryEntry } from '../../src/auto/autoSave';

const from = Date.UTC(2026, 11, 17, 20), HOUR = 3_600_000;
const all: Pick<AutoEntry, 'what' | 'place' | 'dish' | 'lines' | 'stops' | 'moneyCents'>[] = [
  { what: 'sleep', place: 'home' }, { what: 'nap', place: 'home' }, { what: 'breakfast', place: 'home' }, { what: 'work', place: 'work', moneyCents: 120_050 },
  { what: 'meal', place: 'food:pub', dish: 'item.svickova', moneyCents: -22_000 }, { what: 'trip', place: 'home', lines: ['22'], stops: ['Národní divadlo', 'Újezd'] },
  { what: 'trip', place: 'home' }, { what: 'run', place: 'home' }, { what: 'lodging', place: 'home', moneyCents: -145_000 }, { what: 'rest', place: 'home' },
];
const events = all.map((e, i): AutoEntry => ({ ...e, fromMs: from + i * HOUR, toMs: from + (i + 1) * HOUR, complete: i < all.length - 1, interrupted: i === all.length - 1 }));
const entry: AutoDiaryEntry = { id: 'a', fromMs: from, toMs: from + 12 * HOUR, simulatedUntilMs: from + 10 * HOUR, energyBefore: 60, energyAfter: 96.8, sleepMs: 8.5 * HOUR,
  workMs: HOUR, earnedCents: 120_050, spentCents: 167_000, meters: 2300, rides: 1, missedShift: true, events };

describe('souhrn samostatného života', () => {
  afterEach(async () => { await ensureLanguage('cs'); setLanguage('cs'); });

  it.each([['cs', '8,5 h', 'Během tvé nepřítomnosti'], ['en', '8.5 h', 'While you were away']] as const)('se složí se všemi činnostmi (%s)', async (lang, sleep, title) => {
    await ensureLanguage(lang);
    setLanguage(lang);
    const html = autoDiaryHtml(entry);
    expect(html).toContain(sleep);
    expect(html).toContain(title);
    expect(html).toContain('Národní divadlo');
    // nepřeložený klíč nebo chybějící hodnota
    expect(html).not.toMatch(/auto\.[a-z]|undefined|NaN|\{[a-z]+\}/);
    expect(autoDiaryPhoneHtml([entry])).toContain(sleep);
  });

  it('klidná noc bez jediné události', () => {
    expect(autoDiaryHtml({ ...entry, events: [events[9]], sleepMs: 0 })).toContain('Postava jen odpočívala.');
  });
});
