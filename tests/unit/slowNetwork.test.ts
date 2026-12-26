import { describe, expect, it } from 'vitest';
import { cellularData, deferUltra, measuredMbps } from '../../src/core/slowNetwork';

const file = (from: number, to: number, bytes: number, transferSize = bytes + 300) => ({ responseStart: from, responseEnd: to, encodedBodySize: bytes, transferSize });

describe('rychlost připojení', () => {
  it('souběžná stahování se počítají jednou, mezery vůbec', () => {
    // 1 MB za 1 s = 8 Mb/s
    expect(measuredMbps([file(100, 1100, 1e6)])).toBeCloseTo(8);
    expect(measuredMbps([file(600, 1100, 5e5), file(100, 1100, 5e5)])).toBeCloseTo(8);
    expect(measuredMbps([file(100, 600, 5e5), file(5000, 5500, 5e5)])).toBeCloseTo(8);
  });
  it('mezipaměť, 304 a malý vzorek neříkají nic', () => {
    expect(measuredMbps([file(0.1, 5, 5e6, 0), file(1, 9, 5e6, 300), file(1, 900, 1e5)])).toBeNull();
    expect(measuredMbps([])).toBeNull();
  });
  it('odkládá jen pomalá linka nebo spořič dat', () => {
    const slow = [file(1, 1601, 1e6)], fast = [file(1, 81, 1e6)];
    expect(deferUltra('', slow, {})).toBe(true);
    expect(deferUltra('', fast, {})).toBe(false);
    // hranice 10 Mb/s: 8 Mb/s ano, 20 Mb/s ne
    expect(deferUltra('', [file(1, 1001, 1e6)], {})).toBe(true);
    expect(deferUltra('', [file(1, 401, 1e6)], {})).toBe(false);
    expect(deferUltra('', fast, { effectiveType: '3g' })).toBe(false);
    expect(deferUltra('', fast, { saveData: true })).toBe(true);
    expect(deferUltra('', [], {})).toBe(false);
    // vracející se návštěvník: všechno z mezipaměti
    expect(deferUltra('', [file(0.1, 5, 5e6, 0)], { saveData: true })).toBe(false);
    expect(deferUltra('?defer=0', slow, {})).toBe(false);
    expect(deferUltra('?defer=1', fast, {})).toBe(true);
  });
});

it('mobilní data ohlásí jen při výslovném rozpoznání sítě', () => {
  expect(cellularData({ type: 'cellular', effectiveType: '4g' })).toBe(true);
  for (const type of [undefined, 'unknown', 'wifi', 'ethernet', 'none']) {
    expect(cellularData({ type, saveData: true, effectiveType: '3g' })).toBe(false);
  }
});
