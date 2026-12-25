import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { clearSave, loadSave, sanitizeSave, SAVE_VERSION, writeSave, type SaveDefaults } from '../../src/save/Save';
import { checkSlot, deleteSlot } from '../../src/save/saveGuard';

const key = 'prague-life-save', courier = 'prague-life-courier';
const defaults: SaveDefaults = { pos: [0, 0], money: 1500, heading: 0 };
const normal = { ...defaults, v: SAVE_VERSION, money: 33900 };
const future = JSON.stringify({ ...normal, v: SAVE_VERSION + 1 });
const save = sanitizeSave({ ...defaults, v: SAVE_VERSION }, defaults)!;
const values = new Map<string, string>();
const getItem = (k: string) => values.get(k) ?? null;

beforeEach(() => {
  values.clear();
  vi.stubGlobal('localStorage', {
    getItem, setItem: (k: string, value: string) => values.set(k, value), removeItem: (k: string) => values.delete(k),
  });
});
afterEach(() => vi.unstubAllGlobals());

it.each([
  [future, 'newer'], ['', 'damaged'], ['{', 'damaged'], ['null', 'damaged'], ['[]', 'damaged'],
  ['{"v":0}', 'damaged'], ['{"v":"1"}', 'damaged'], ['{"v":1.5}', 'damaged'],
])('nečitelnou nebo novější pozici %s nelze přepsat ani smazat z telefonu', (raw, problem) => {
  values.set(key, raw);
  expect(writeSave(save)).toBe(false); // ani bez předchozího čtení
  expect(loadSave(defaults)).toBeNull();
  expect(checkSlot()).toMatchObject({ raw, problem });
  expect(writeSave(save)).toBe(false);
  expect(clearSave()).toBe(false);
  expect(values.get(key)).toBe(raw);
});

it('náhradní peníze opravené pozice nesmějí nahradit originál', () => {
  const raw = JSON.stringify({ ...normal, money: null });
  values.set(key, raw);
  expect(loadSave(defaults)?.money).toBe(1500);
  expect(writeSave(save)).toBe(false);
  expect(values.get(key)).toBe(raw);
});

it('prázdný slot lze opakovaně uložit a po vlastním výmazu znovu ručně uložit', () => {
  expect(loadSave(defaults)).toBeNull();
  expect(checkSlot().problem).toBeUndefined();
  expect(writeSave(save)).toBe(true);
  expect(writeSave({ ...save, money: -77 })).toBe(true);
  expect(loadSave(defaults)?.money).toBe(-77);
  expect(clearSave()).toBe(true);
  expect(values.size).toBe(0);
  expect(writeSave(save)).toBe(true);
});

it.each([key, courier])('chyba čtení %s při startu neudělí právo zápisu ani po návratu úložiště', k => {
  const raw = JSON.stringify({ ...normal, v: 1 });
  values.set(key, raw);
  values.set(courier, '{}');
  localStorage.getItem = name => { if (name === k) throw Error(); return getItem(name); };
  expect(loadSave(defaults)).toBeNull();
  expect(checkSlot().problem).toBe('unavailable');
  localStorage.getItem = getItem;
  expect(writeSave(save)).toBe(false);
  expect(deleteSlot(true)).toBe(false);
  expect(values.get(key)).toBe(raw);
  expect(values.get(courier)).toBe('{}');
});

it('po úspěšném načtení lze výpadek zápisu opakovat, ale jen nad stejným originálem', () => {
  const raw = JSON.stringify(normal);
  values.set(key, raw);
  expect(loadSave(defaults)?.money).toBe(33900);
  const set = localStorage.setItem;
  localStorage.setItem = () => { throw Error('plno'); };
  expect(writeSave(save)).toBe(false);
  expect(values.get(key)).toBe(raw);
  localStorage.setItem = set;
  expect(writeSave(save)).toBe(true);
  values.set(key, raw);
  expect(loadSave(defaults)?.money).toBe(33900); // náhled z běžící hry
  expect(checkSlot().problem).toBe('changed');
  expect(writeSave(save)).toBe(false);
  expect(clearSave()).toBe(false);
  expect(values.get(key)).toBe(raw);
});

it('cizí výmaz nevrátí stará karta zpět', () => {
  values.set(key, JSON.stringify(normal));
  loadSave(defaults);
  values.delete(key);
  expect(writeSave(save)).toBe(false);
  expect(values.size).toBe(0);
});

it('potvrzený výmaz novější hry se vztahuje pouze na nabídnutý obsah', () => {
  values.set(key, future);
  loadSave(defaults);
  values.set(key, future + ' ');
  expect(deleteSlot(true)).toBe(false);
  expect(values.get(key)).toBe(future + ' ');
});

it('potvrzený výmaz poškozené hry ověří oba klíče', () => {
  values.set(key, '{');
  values.set(courier, '{}');
  loadSave(defaults);
  expect(deleteSlot(true)).toBe(true);
  expect(values.size).toBe(0);
});

it.each([key, courier])('ani tiché selhání výmazu %s nehlásí úspěch', k => {
  values.set(key, JSON.stringify(normal));
  values.set(courier, '{}');
  loadSave(defaults);
  localStorage.removeItem = name => { if (name !== k) values.delete(name); };
  expect(clearSave()).toBe(false);
  expect(values.has(k)).toBe(true);
});

it('nečitelná statistika v1 nezahodí hru ani se nepřepíše prázdnou statistikou', () => {
  const raw = JSON.stringify({ ...normal, v: 1 });
  values.set(key, raw);
  values.set(courier, '{');
  expect(loadSave(defaults)?.money).toBe(33900);
  expect(checkSlot().problem).toBe('damaged');
  expect(writeSave(save)).toBe(false);
  expect(values.get(key)).toBe(raw);
  expect(values.get(courier)).toBe('{');
});
