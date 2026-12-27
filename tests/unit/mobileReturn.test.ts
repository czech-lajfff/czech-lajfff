import { describe, expect, it } from 'vitest';
import { markMobileReturn, peekMobileReturn, takeMobileReturn } from '../../src/core/mobileReturn';

const slot = { raw: 'postup', courier: null };
function memory() {
  const values = new Map<string, string>();
  return { setItem: (k: string, v: string) => values.set(k, v), getItem: (k: string) => values.get(k) ?? null, removeItem: (k: string) => values.delete(k) };
}

describe('Návrat k simulaci na mobilu', () => {
  it('před načtením rozliší běžnou nabídku a návrat, při neúspěchu zachová značku', () => {
    const store = memory();
    expect(peekMobileReturn(slot, 'god', false, store)).toBe(false);
    markMobileReturn(slot, 'god', true, store);
    expect(peekMobileReturn(slot, 'god', false, store)).toBe(true);
    expect(peekMobileReturn(slot, 'god', false, store)).toBe(true);
    expect(takeMobileReturn(slot, 'god', false, store)).toBe(true);
    expect(peekMobileReturn(slot, 'god', false, store)).toBe(false);
  });
  it('po ztrátě grafiky dovolí návrat právě jednou', () => {
    const store = memory();
    expect(markMobileReturn(slot, 'god', true, store)).toBe(true);
    expect(takeMobileReturn(slot, 'god', false, store)).toBe(true);
    expect(takeMobileReturn(slot, 'god', false, store)).toBe(false);
  });
  it('po pouhém skrytí musí prohlížeč potvrdit uvolnění karty', () => {
    const store = memory();
    for (const discarded of [false, true]) {
      markMobileReturn(slot, 'sports', false, store);
      expect(takeMobileReturn(slot, 'sports', discarded, store)).toBe(discarded);
    }
  });
  it('po uvolnění karty platí jen poslední zápis, i když se změnil pouze čas', () => {
    const store = memory();
    const first = { ...slot, raw: '{"savedAt":"2026-12-26T00:00:00Z"}' };
    const last = { ...slot, raw: '{"savedAt":"2026-12-26T00:00:01Z"}' };
    markMobileReturn(first, 'sports', false, store);
    expect(takeMobileReturn(last, 'sports', true, store)).toBe(false);
    for (const current of [first, last]) {
      markMobileReturn(first, 'sports', false, store);
      markMobileReturn(last, 'sports', false, store);
      expect(takeMobileReturn(current, 'sports', true, store)).toBe(current === last);
    }
  });
  it('jiný režim, změna v jiné kartě, poškozený a prázdný slot návrat vyloučí', () => {
    const store = memory();
    for (const patch of [{ raw: 'cizí' }, { courier: 'změna' }, { problem: 'changed' as const }, { raw: null }]) {
      markMobileReturn(slot, 'god', true, store);
      expect(takeMobileReturn({ ...slot, ...patch }, 'god', true, store)).toBe(false);
    }
    markMobileReturn(slot, 'god', true, store);
    expect(takeMobileReturn(slot, 'sports', true, store)).toBe(false);
    expect(markMobileReturn({ ...slot, problem: 'damaged' }, 'god', true, store)).toBe(false);
    expect(markMobileReturn(slot, 'god', true, { ...store, setItem() { throw Error(); } })).toBe(false);
  });
});
