import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';

// Značka vydání v package.json (hlášení chyb, vývoz do veřejného repozitáře) musí patřit k nejnovějším novinkám,
// jinak selže až přenos dávky (tools/public-export/batch.mjs, BATCH.md).
const root = new URL('../../', import.meta.url);
/** První vydání dne je RRRR-MM-DD.md, další RRRR-MM-DD-N.md; pořadí se porovnává číselně (-10 je po -9). */
const issue = (name) => {
  const m = /^(\d{4}-\d{2}-\d{2})(?:-([2-9]|[1-9]\d+))?\.md$/.exec(name);
  return m && { name: name.slice(0, -3), day: m[1], order: Number(m[2] ?? 1) };
};
const newest = (names) => names.map(issue).filter(Boolean)
  .sort((a, b) => a.day.localeCompare(b.day) || a.order - b.order).at(-1)?.name;

describe('značka vydání', () => {
  it('nejnovější novinky: den, pak pořadí jako číslo', () => {
    expect(newest(['2026-12-30.md', '2026-12-30-9.md', '2026-12-30-10.md', '2026-12-29-11.md'])).toBe('2026-12-30-10');
    expect(newest(['2026-12-29-5.md', '2026-12-30.md'])).toBe('2026-12-30');
  });

  it('pole release v package.json odpovídá nejnovějšímu souboru ve web/novinky', () => {
    const { release } = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'));
    const name = newest(readdirSync(new URL('web/novinky/', root)));
    const help = `Nejnovější novinky jsou web/novinky/${name}.md, pole release v package.json je ${JSON.stringify(release)}. `
      + `Nastav v package.json "release": "alpha-${name}" (nebo beta-${name}), případně doplň chybějící soubor novinek (tools/public-export/BATCH.md).`;
    expect([`alpha-${name}`, `beta-${name}`], help).toContain(release);
  });
});
