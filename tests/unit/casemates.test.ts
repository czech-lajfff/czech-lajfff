import { describe, expect, it, vi } from 'vitest';
import { casematesHours, casematesTour, CASEMATES_PRICE } from '../../src/attractions/casematesSchedule';
import { openCasemates } from '../../src/attractions/casematesVisit';
import { t } from '../../src/i18n';
import type { Attractions } from '../../src/attractions/Attractions';
import type { Day } from '../../src/attractions/calendar';

const day = (y: number, m: number, d: number): Day => ({ y, m, d });

it('poslední prohlídka podle sezóny, po zavření žádná', () => {
  for (const m of [1, 3, 4, 10, 11, 12]) {
    const last = m >= 4 && m <= 10 ? 17 : 16;
    const date = day(2026, m, 15);
    expect(casematesHours(date)).toEqual({ open: 9.5, close: last + 1 });
    expect(casematesTour(date, last)).toEqual({ boarding: true, start: last });
    expect(casematesTour(date, last + 1)).toEqual({ boarding: false, start: null });
  }
});
it('nástup není možný před časem, po pěti minutách ani o polední přestávce', () => {
  const summer = day(2026, 6, 15);
  expect(casematesTour(summer, 9.99)).toEqual({ boarding: false, start: 10 });
  expect(casematesTour(summer, 10 + 299 / 3600).boarding).toBe(true);
  expect(casematesTour(summer, 10 + 300 / 3600)).toEqual({ boarding: false, start: 11 });
  expect(casematesTour(summer, 12)).toEqual({ boarding: false, start: 13 });
});

describe('koupení prohlídky celou cestou z dialogu', () => {
  const purchase = async (date: Day, hour: number) => {
    const x = 100, z = 200;
    const dialog = vi.fn(), spend = vi.fn(() => true), enter = vi.fn((...args: unknown[]) => (args[6] as { afterEnter(): void }).afterEnter()), notify = vi.fn(), coin = vi.fn();
    const ctx = {
      canTravel: true,
      player: { pos: { x, z } },
      hud: { dialog, notify },
      economy: { spend, canSpend: () => true },
      audio: { coin },
      deps: { interiors: { enter } },
    };
    const a = {
      ctx,
      day: date,
      hour,
      get today() { return date.y * 10000 + date.m * 100 + date.d; },
      deps: ctx.deps,
    } as unknown as Attractions;
    openCasemates(a, x, z);
    expect(dialog).toHaveBeenCalledTimes(1);
    const options = dialog.mock.calls[0][2] as Array<{ label: string; action: () => Promise<void> }>;
    expect(options).toHaveLength(1);
    await options[0].action();
    expect(spend).toHaveBeenCalledWith(CASEMATES_PRICE, t('cas.name'), true);
    expect(enter).toHaveBeenCalledWith('casemates', t('cas.name'), x, z, 1, undefined, expect.anything());
    expect(notify).not.toHaveBeenCalled();
    expect(coin).toHaveBeenCalledTimes(1);
  };
  it('v červenci v 17:00 (letní zavírání v 18:00)', async () => {
    expect(casematesTour(day(2026, 7, 15), 17)).toEqual({ boarding: true, start: 17 });
    await purchase(day(2026, 7, 15), 17);
  });
  it('1. 1. 2027 v 17:00 (Novoroční kasematy do 18:00)', async () => {
    expect(casematesTour(day(2027, 1, 1), 17)).toEqual({ boarding: true, start: 17 });
    await purchase(day(2027, 1, 1), 17);
  });
});
