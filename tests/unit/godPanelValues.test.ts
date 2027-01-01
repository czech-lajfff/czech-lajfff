import { expect, it, vi } from 'vitest';
import { GodMode } from '../../src/modes/godMode';

vi.mock('../../src/modes/godMap', () => ({ travelMap() {} }));

it.each([false, true])('obnovení panelu přenese hodnoty polí mimo HTML (dotyk: %s)', touch => {
  const rate = '1"><b>rychlost</b>', date = '"><i>datum</i>', time = '"><u>čas</u>';
  const fields = new Map([['#god-rate', { value: rate }], ['#god-date', { value: date }]]);
  if (touch) fields.set('#god-time', { value: time });
  const panel = {
    close() {}, showModal() {},
    querySelector: (id: string) => fields.get(id) ?? { add() {} },
    set innerHTML(html: string) {
      expect(html).not.toContain('<b>rychlost</b>');
      expect(html).not.toContain('<i>datum</i>');
      expect(html).not.toContain('<u>čas</u>');
      for (const field of fields.values()) field.value = '';
    },
  };
  vi.stubGlobal('document', { activeElement: null });
  vi.stubGlobal('Option', class {});
  try {
    const g = { input: { touchMode: touch }, city: { weather: {} }, settings: { quality: 'low' }, roads: { traffic: { maxCars: 10 } }, peds: { densityLimit: 10 } };
    const mode = Object.assign(Object.create(GodMode.prototype), { g, panel, characters: {} });
    mode.open(true);
    expect(fields.get('#god-rate')!.value).toBe(rate);
    expect(fields.get('#god-date')!.value).toBe(date);
    if (touch) expect(fields.get('#god-time')!.value).toBe(time);
  } finally { vi.unstubAllGlobals(); }
});
