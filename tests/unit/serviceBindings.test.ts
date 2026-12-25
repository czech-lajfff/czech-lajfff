import { expect, it } from 'vitest';
import { bind, logical, physical, readBindings } from '../../src/settings/bindings';

it('přemapuje maják a sirénu stejně jako ostatní herní akce', () => {
  const b = bind({}, 'KeyJ', 'KeyK');
  expect(logical(b, 'KeyJ')).toBe('KeyK');
  expect(logical(b, 'KeyK')).toBe('KeyJ');
  expect(readBindings(b)).toEqual(b);
});

it('zachová starší nastavení i při obsazených klávesách J a K', () => {
  const b = readBindings({ KeyE: 'KeyJ', KeyF: 'KeyK' });
  expect(logical(b, 'KeyJ')).toBe('KeyE');
  expect(logical(b, 'KeyK')).toBe('KeyF');
  expect(logical(b, physical(b, 'KeyJ'))).toBe('KeyJ');
  expect(logical(b, physical(b, 'KeyK'))).toBe('KeyK');
});
