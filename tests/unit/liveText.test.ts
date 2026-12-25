import { afterEach, describe, expect, it } from 'vitest';
import { ensureLanguage, fmtMoney, liveText, loc, setLanguage, t } from '../../src/i18n';
import { NoticeLog } from '../../src/ui/phoneHome';

const NBSP = '\u00a0';
/** text v obou jazycích; `make` běží česky jako při oznámení ve hře */
async function both(make: () => string): Promise<[string, string]> {
  await ensureLanguage('en');
  setLanguage('cs');
  const live = liveText(make()), cs = live();
  setLanguage('en');
  return [cs, live()];
}

describe('oznámení po přepnutí jazyka', () => {
  afterEach(() => setLanguage('cs'));

  it('přeloží prostý klíč i vnořený překlad v parametru', async () => {
    const step = () => t('trip.next', { step: t('phone.app.tickets') });
    const [cs, en] = await both(step);
    expect(cs).toContain('Jízdenky');
    expect(en).toBe(step());
    expect(en).not.toBe(cs);
  });
  it('přeloží oznámení složené z částky a názvu', async () => {
    const [cs, en] = await both(() => `+${fmtMoney(50)} · ${t('phone.app.trip')}`);
    expect(cs).toBe(`+50${NBSP}Kč · Výlet`);
    expect(en).toBe(`+CZK${NBSP}50 · ${t('phone.app.trip')}`);
  });
  it('přeloží katalogový název i dvě věty za sebou', async () => {
    const [, en] = await both(() => `🏛️ ${loc('Zkušební síň', 'Test hall')}\n${t('phone.notices.none')}`);
    expect(en).toBe('🏛️ Test hall\nNo notifications yet.');
  });
  it('vlastní jméno nerozebere, i když obsahuje známé slovo', async () => {
    const [cs, en] = await both(() => { loc('Most', 'Bridge'); return 'Karlův Most – 3'; });
    expect(en).toBe(cs);
  });
  it('šablona s celým textem v parametru nezacyklí', async () => {
    const [, en] = await both(() => { const name = loc('Zkušební síň', 'Test hall'); return t('interior.inspect', { title: name }); });
    expect(en).toContain('Test hall');
  });
  it('historie oznámení se čte v aktuálním jazyce a opakování pozná i po přepnutí', async () => {
    await ensureLanguage('en');
    const log = new NoticeLog(), before = log.version;
    log.add(t('phone.notices.none'), 'info', '10:00');
    expect(log.version).toBeGreaterThan(before);
    setLanguage('en');
    expect(log.list[0].text).toBe('No notifications yet.');
    log.add(t('phone.notices.none'), 'info', '10:01');
    expect(log.list).toHaveLength(1);
    expect(log.list[0].time).toBe('10:01');
  });
});
