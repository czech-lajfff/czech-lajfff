import { describe, expect, it } from 'vitest';
// @ts-expect-error testovací pomůcka bez deklarací
import { FrameEncoder, summarize } from '../dev/lib/frame-encoder.mjs';

describe('frame-encoder: summarize', () => {
  it('prázdný vstup vrací nulové statistiky', () => {
    expect(summarize([])).toEqual({ count: 0, mean: 0, median: 0, p95: 0, max: 0 });
  });

  it('jedna hodnota je průměr, medián, p95 i maximum zároveň', () => {
    expect(summarize([5])).toEqual({ count: 1, mean: 5, median: 5, p95: 5, max: 5 });
  });

  it('počítá průměr, medián, p95 a maximum', () => {
    expect(summarize([1, 2, 3, 4])).toEqual({ count: 4, mean: 2.5, median: 2, p95: 4, max: 4 });
  });

  it('medián sudého počtu je dolní prostřední hodnota', () => {
    expect(summarize([10, 20]).median).toBe(10);
    expect(summarize([1, 2, 3]).median).toBe(2);
  });

  it('p95 se bere z horního konce setříděných hodnot', () => {
    const values = Array.from({ length: 20 }, (_, i) => i + 1);
    expect(summarize(values).p95).toBe(19);
    expect(summarize(values).max).toBe(20);
  });

  it('výsledky zaokrouhluje na dvě desetinná místa', () => {
    expect(summarize([1.11, 2.22, 3.33])).toEqual({ count: 3, mean: 2.22, median: 2.22, p95: 3.33, max: 3.33 });
  });

  it('nemění pořadí vstupního pole', () => {
    const values = [3, 1, 2];
    summarize(values);
    expect(values).toEqual([3, 1, 2]);
  });

  it('záporné a nulové hodnoty zpracuje bez předpokladu nezápornosti', () => {
    expect(summarize([-5, 0, 5])).toEqual({ count: 3, mean: 0, median: 0, p95: 5, max: 5 });
  });
});

describe('frame-encoder: FrameEncoder', () => {
  it('odmítne neznámý vstupní formát ještě před spuštěním FFmpegu', () => {
    expect(() => new FrameEncoder('out.mp4', { inputFormat: 'gif' })).toThrow(/Neznámý formát snímků: gif/);
  });
});
