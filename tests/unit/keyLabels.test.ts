import { describe, expect, it } from 'vitest';
import { t, tIn } from '../../src/i18n';
import { actions, type Bindings } from '../../src/settings/bindings';
import { helpKeys, keyLabel } from '../../src/ui/keyLabels';

describe('keyLabel', () => {
  it('mezerník se lokalizuje přes klíč set.space', () => {
    expect(keyLabel('Space')).toBe(t('set.space'));
    expect(keyLabel('Space')).not.toBe('Space');
  });

  it('šipky a shift mají pevné glyfy', () => {
    expect(keyLabel('ArrowUp')).toBe('↑');
    expect(keyLabel('ArrowDown')).toBe('↓');
    expect(keyLabel('ArrowLeft')).toBe('←');
    expect(keyLabel('ArrowRight')).toBe('→');
    expect(keyLabel('ShiftLeft')).toBe('⇧ L');
    expect(keyLabel('ShiftRight')).toBe('⇧ R');
  });

  it('běžné klávesy ztrácejí předponu Key a ostatní kódy zůstávají beze změny', () => {
    expect(keyLabel('KeyW')).toBe('W');
    expect(keyLabel('KeyE')).toBe('E');
    expect(keyLabel('KeyP')).toBe('P');
    expect(keyLabel('Tab')).toBe('Tab');
    expect(keyLabel('Digit1')).toBe('Digit1');
    expect(keyLabel('Escape')).toBe('Escape');
  });

  it('holé Key bez zbytku kódu dá prázdný popisek', () => {
    expect(keyLabel('Key')).toBe('');
  });
});

describe('helpKeys', () => {
  it.each(['cs', 'en'] as const)('telefon ukazuje u BMX dvakrát N a dosadí přemapované klávesy (%s)', lang => {
    const help = tIn(lang, 'phone.help.body', helpKeys({ KeyW: 'ArrowUp' }));
    const bmx = help.split('<br>').find(line => line.includes('BMX:'));
    expect(bmx?.match(/\bN\b/g)).toHaveLength(2);
    expect(bmx).toContain('↑');
    expect(help).not.toMatch(/\{\w+\}/);
  });

  it('s výchozím vazbami popíše každou akci jejím vlastním kódem', () => {
    const labels = helpKeys({});
    expect(Object.keys(labels)).toEqual([...actions]);
    expect(labels.KeyW).toBe('W');
    expect(labels.Space).toBe(t('set.space'));
    expect(labels.ShiftLeft).toBe('⇧ L');
    expect(labels.Tab).toBe('Tab');
  });

  it('přemapovaná akce ukazuje nový kód, ne původní', () => {
    const bindings: Bindings = { KeyW: 'ArrowUp', Space: 'KeyF', KeyE: 'ShiftRight' };
    const labels = helpKeys(bindings);
    expect(labels.KeyW).toBe('↑');
    expect(labels.Space).toBe('F');
    expect(labels.KeyE).toBe('⇧ R');
    expect(labels.KeyS).toBe('S');
  });
});
