import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { finesLine, panelRows, whole } from '../../src/transit/driverPanel';

const kc = (n: number) => `${n} Kč`;

describe('panel řidiče MHD', () => {
  it('drží údaje pohromadě a každou skupinu na vlastním řádku', () => {
    const text = panelRows(['9 → Sídliště Řepy', whole('skóre 100')], [whole('0/50 km/h'), whole('oblouk 20 km/h za 40 m')], []);
    expect(text.split('\n')).toEqual(['9 → Sídliště Řepy\u00a0· skóre\u00a0100', '0/50\u00a0km/h\u00a0· oblouk\u00a020\u00a0km/h\u00a0za\u00a040\u00a0m']);
  });
  it('nové řádky v panelu nezaniknou ve stylu', () => {
    expect(readFileSync('src/ui/hud.css', 'utf8')).toMatch(/#hud-mission \{[^}]*white-space: pre-line/);
  });
  it('pokutu píše jednou, i s důvodem', () => {
    expect(finesLine(0, [], kc)).toBe('0 Kč');
    expect(finesLine(3, [['Překročená rychlost', 3]], kc)).toBe('3 Kč (překročená rychlost)');
    expect(finesLine(103, [['Překročená rychlost', 3.2], ['Jízda na červenou!', 100], ['Nic', 0.2]], kc))
      .toBe('103 Kč (překročená rychlost\u00a03 Kč, jízda na červenou\u00a0100 Kč)');
  });
});
