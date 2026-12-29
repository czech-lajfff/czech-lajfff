import { expect, it, vi } from 'vitest';
import { receivedBytes, stallHint, startProgress, startWidth } from '../../src/core/startProgress';

it('počítá přijatá těla bez hlaviček, mezipaměti a opakovaného ověření', () => {
  expect(receivedBytes([0, 300, 1500].map(transferSize => ({ transferSize, encodedBodySize: 1200 })))).toBe(1200);
  expect(startWidth(0.02, 500_000)).toBeCloseTo(0.03);
  expect(startWidth(0.02, 50_000_000)).toBeLessThan(0.1);
  expect(startWidth(0.1, 0)).toBe(0.1);
});

it('při čekání hlásí jen změřené bajty a po chybě už hlášku nepřepíše', () => {
  vi.useFakeTimers();
  vi.spyOn(performance, 'now').mockImplementation(() => Date.now());
  try {
    vi.spyOn(performance, 'getEntriesByType').mockReturnValue([{ transferSize: 1500300, encodedBodySize: 1500000 } as PerformanceResourceTiming]);
    const draw = vi.fn();
    const update = startProgress(draw);
    update(0.02, () => 'Mapa');
    vi.advanceTimersByTime(3500);
    expect(draw.mock.lastCall?.[1]()).toMatch(/1[,.]5\sMB/);
    update(0.1, () => 'Město');
    expect(draw.mock.lastCall?.[0]).toBe(0.1);
    update(0, () => 'Chyba');
    expect(vi.getTimerCount()).toBe(0);
    expect(draw.mock.lastCall?.[0]).toBe(0);
  } finally { vi.restoreAllMocks(); vi.useRealTimers(); }
});

it('při omezeném pohybu počítá sekundy i bez přenosů a po dokončení skončí', () => {
  vi.useFakeTimers();
  vi.spyOn(performance, 'now').mockImplementation(() => Date.now());
  try {
    const draw = vi.fn();
    const update = startProgress(draw, () => true);
    update(0.91, () => 'Město');
    vi.advanceTimersByTime(2900);
    expect(draw.mock.lastCall?.[1]()).toBe('Město');
    vi.advanceTimersByTime(2100);
    expect(draw.mock.lastCall?.[1]()).toBe('Město · 5 s');
    update(0.97, () => 'Domy');
    expect(draw.mock.lastCall?.[1]()).toBe('Domy');
    update(1, () => 'Hotovo');
    expect(vi.getTimerCount()).toBe(0);
  } finally { vi.restoreAllMocks(); vi.useRealTimers(); }
});

it('nehybné stahování přizná a po dalším postupu hlášku zase skryje', () => {
  vi.useFakeTimers();
  vi.spyOn(performance, 'now').mockImplementation(() => Date.now());
  try {
    vi.spyOn(performance, 'getEntriesByType').mockReturnValue([]);
    const draw = vi.fn(), label = () => draw.mock.lastCall?.[1]() as string;
    const update = startProgress(draw);
    update(0.02, () => 'Mapa');
    vi.advanceTimersByTime(19_500);
    expect(label()).toBe('Mapa');
    vi.advanceTimersByTime(1000);
    expect(label()).toBe('Mapa · Trvá to déle než obvykle, zkontroluj připojení.');
    update(0.2, () => 'Dlaždice');
    expect(label()).toBe('Dlaždice');
    vi.stubGlobal('navigator', { onLine: false });
    vi.advanceTimersByTime(3000);
    expect(label()).toBe('Dlaždice · Zařízení je offline, zkontroluj připojení.');
    update(1, () => 'Hotovo');
    expect(label()).toBe('Hotovo');
  } finally { vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); }
});

it('o připojení nemluví, když se už jen počítá', () => {
  expect(stallHint(0.775, 60_000, true)).toBeNull();
  expect(stallHint(0.91, 60_000, false)).toBeNull();
  expect(stallHint(0, 60_000, false)).toBeNull();
  expect(stallHint(0.1, 2000, false)).toBeNull();
});

it('čas, kdy stálo hlavní vlákno, nepočítá jako čekání na síť', () => {
  vi.useFakeTimers();
  let blocked = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => Date.now() + blocked);
  try {
    vi.spyOn(performance, 'getEntriesByType').mockReturnValue([]);
    const draw = vi.fn(), label = () => draw.mock.lastCall?.[1]() as string;
    const update = startProgress(draw);
    update(0.1, () => 'Stavím');
    vi.advanceTimersByTime(1000);
    blocked = 25_000;
    vi.advanceTimersByTime(500);
    expect(label()).toBe('Stavím');
    vi.advanceTimersByTime(21_000);
    expect(label()).toContain('Trvá to déle');
  } finally { vi.restoreAllMocks(); vi.useRealTimers(); }
});
