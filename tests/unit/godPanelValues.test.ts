import { expect, it, vi } from 'vitest';
import { GodMode } from '../../src/modes/godMode';

vi.mock('../../src/modes/godMap', () => ({ travelMap() {} }));

it('obnovení panelu přenese hodnoty polí mimo HTML i při vložení značky', () => {
  const rate = '1"><b>rychlost</b>', date = '"><i>datum</i>';
  const fields = new Map([['#god-rate', { value: rate }], ['#god-date', { value: date }]]);
  const panel = {
    close() {}, showModal() {},
    querySelector: (id: string) => fields.get(id) ?? { add() {} },
    set innerHTML(html: string) {
      expect(html).not.toContain('<b>rychlost</b>');
      expect(html).not.toContain('<i>datum</i>');
      for (const field of fields.values()) field.value = '';
    },
  };
  vi.stubGlobal('document', { activeElement: null });
  vi.stubGlobal('Option', class {});
  try {
    const g = { city: { weather: {} }, settings: { quality: 'low' }, roads: { traffic: { maxCars: 10 } }, peds: { densityLimit: 10 } };
    const mode = Object.assign(Object.create(GodMode.prototype), { g, panel, characters: {} });
    mode.open(true);
    expect(fields.get('#god-rate')!.value).toBe(rate);
    expect(fields.get('#god-date')!.value).toBe(date);
  } finally { vi.unstubAllGlobals(); }
});
