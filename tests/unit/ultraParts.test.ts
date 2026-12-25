import { afterEach, describe, expect, it, vi } from 'vitest';
import { UltraMode } from '../../src/render/ultraMode';
import { PART_GROUPS, PART_IDS, partName, partNote, partsOf, switchPart } from '../../src/settings/graphicsParts';
import { partsHtml, plain } from '../../src/ui/graphicsParts';
import { defaultSettings } from '../../src/settings/Settings';
import { setLanguage, t } from '../../src/i18n';

afterEach(() => setLanguage('cs'));

describe('prvky Ultra', () => {
  it('každý prvek je právě v jedné skupině a má název i vysvětlení v obou jazycích', () => {
    expect(PART_GROUPS.flatMap(partsOf).sort()).toEqual([...PART_IDS].sort());
    for (const lang of ['cs', 'en'] as const) {
      setLanguage(lang);
      const names = PART_IDS.map((id) => t(partName(id)));
      expect(new Set(names).size).toBe(PART_IDS.length);
      for (const id of PART_IDS) expect(t(partNote(id)).length).toBeGreaterThan(8);
    }
  });
  it('přepnutí drží stálé pořadí a neopakuje se', () => {
    expect(switchPart(['water'], 'ao', false)).toEqual(['ao', 'water']);
    expect(switchPart(['ao', 'water'], 'ao', false)).toEqual(['ao', 'water']);
    expect(switchPart(['ao', 'water'], 'ao', true)).toEqual(['water']);
  });
  it('vypnutý prvek se nestahuje, za běhu se odebere i vrátí a ostatních se nedotkne', async () => {
    const mode = new UltraMode(), log: string[] = [], load = vi.fn(async () => 1);
    mode.register({ name: 'tráva', part: 'grass', load, apply: () => log.push('+tráva'), remove: () => log.push('-tráva') });
    mode.register({ name: 'auta', part: 'cars', load: async () => 1, apply: () => log.push('+auta'), remove: () => log.push('-auta') });
    mode.set(true, ['grass']);
    await mode.settled();
    expect(load).not.toHaveBeenCalled();
    expect([mode.active, mode.has('grass'), mode.has('cars')]).toEqual([true, false, true]);
    mode.set(true, []);
    await mode.settled();
    mode.set(true, ['cars']);
    mode.set(true, ['cars']);
    mode.set(false);
    expect(log).toEqual(['+auta', '+tráva', '-auta', '-tráva']);
    expect(mode.has('grass')).toBe(false);
  });
  it('vypnutí během stahování prvek nenasadí', async () => {
    const mode = new UltraMode(), apply = vi.fn();
    mode.register({ name: 'tráva', part: 'grass', load: async () => 1, apply });
    mode.set(true);
    mode.set(true, ['grass']);
    await mode.settled();
    expect(apply).not.toHaveBeenCalled();
  });
  it('seznam ukazuje vypnuté prvky a hledá bez diakritiky', () => {
    const html = partsHtml({ ...defaultSettings('ultra'), ultraOff: ['ao'] });
    expect(html).toMatch(/data-part="ao" >/);
    expect(html).toMatch(/data-part="bloom" checked>/);
    expect(plain('Zastínění KOUTŮ')).toBe('zastineni koutu');
    expect(partsHtml(defaultSettings('medium'))).toMatch(/id="set-parts" hidden/);
  });
});
