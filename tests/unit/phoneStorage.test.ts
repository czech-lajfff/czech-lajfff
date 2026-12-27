import { expect, it, vi } from 'vitest';
import { Phone } from '../../src/ui/Phone';

it('telefon se při startu vytvoří i při zakázaném přístupu k localStorage', () => {
  vi.stubGlobal('document', { getElementById: () => ({}) });
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('localStorage', undefined);
  try {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() { throw new DOMException('Úložiště je zakázané', 'SecurityError'); },
    });
    expect(() => Reflect.construct(Phone, [])).not.toThrow();
  } finally {
    vi.unstubAllGlobals();
  }
});
