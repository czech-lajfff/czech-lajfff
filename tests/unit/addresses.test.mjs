import { it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

it('adresy obrysů i relací mají stabilní polohu a pořadí nezávislé na vstupu', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'adresy-'));
  try {
    const input = 'tests/fixtures/pipeline/osm.json', output = path.join(dir, 'out.json');
    const run = file => {
      execFileSync(process.execPath, ['tools/build-addresses.mjs', file, output]);
      return readFileSync(output, 'utf8');
    };
    const first = run(input);
    const rows = JSON.parse(first);
    expect(rows.map(a => [a.id, a.street, a.number])).toEqual([
      ['relation/9001', 'Hlavní', '5'], ['way/1001', 'Testovací', '12/3a'],
    ]);
    expect(rows.every(a => Number.isFinite(a.x) && Number.isFinite(a.z))).toBe(true);
    const reverse = path.join(dir, 'reverse.json');
    writeFileSync(reverse, JSON.stringify({ elements: JSON.parse(readFileSync(input)).elements.reverse() }));
    expect(run(reverse)).toBe(first);
  } finally { rmSync(dir, { recursive: true }); }
});

it('distribuovaný katalog obsahuje doložené adresy, nejen prázdnou vrstvu', () => {
  const rows = JSON.parse(readFileSync('public/data/addresses.json', 'utf8'));
  expect(rows).toContainEqual(expect.objectContaining({ id: 'way/173673227', street: 'Celetná', number: '557/10' }));
  expect(new Set(rows.map(a => a.id)).size).toBe(rows.length);
});
