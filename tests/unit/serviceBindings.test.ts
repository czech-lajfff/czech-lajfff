import { expect, it } from 'vitest';
import { bind, keyboardCode, logical, physical, readBindings } from '../../src/settings/bindings';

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

it('přidá božský panel bez přepsání dříve nastaveného T', () => {
  const b = readBindings({ KeyE: 'KeyT' });
  expect(logical({}, 'KeyT')).toBe('KeyT');
  expect(logical(b, 'KeyT')).toBe('KeyE');
  expect(logical(b, physical(b, 'KeyT'))).toBe('KeyT');
  expect(logical(b, 'F2')).toBe('F2');
});

it('při obsazených písmenech zachová původní zkratky pohybu', () => {
  const b = readBindings({ ShiftLeft: 'KeyT', Space: 'KeyY' });
  expect(logical(b, 'KeyT')).toBe('ShiftLeft');
  expect(logical(b, 'KeyY')).toBe('Space');
  expect(logical(b, physical(b, 'KeyT'))).toBe('KeyT');
  expect(physical(b, 'KeyT')).not.toMatch(/^Key/);
});

it('překládá numerické plus a minus i při přemapování panelu', () => {
  expect(logical(bind({}, 'KeyT', 'Equal'), keyboardCode('NumpadAdd'))).toBe('KeyT');
  expect(logical(bind({}, 'KeyT', 'Minus'), keyboardCode('NumpadSubtract'))).toBe('KeyT');
});
