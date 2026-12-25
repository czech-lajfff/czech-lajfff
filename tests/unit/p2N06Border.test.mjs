import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { unpackWorldSync } from '../../src/data/worldCodec.mjs';
import { borderProofs } from '../../tools/ipr-3d/border-roofs.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const coords = file => file.match(/^t_(-?\d+)_(-?\d+)\.bin$/).slice(1).map(Number);

// Přesah střechy N06 (Praha 2, dlaždice −1/3) do sousední −1/4 schvaluje
// sdílený seznam border-roofs.mjs; build-ipr-3d ho ověří proti zdroji.
describe('N06: schválený přesah střechy do t_-1_4.bin', () => {
  const batch = JSON.parse(readFileSync('tools/ipr-3d/batches/t_-1_3.json', 'utf8'));
  const proofs = borderProofs.filter(p => p.owner === 't_-1_3.bin');

  it('je jediný, patří vybrané střeše a vede do ortogonálního souseda', () => {
    expect(proofs.map(({ slot, osm, ipr, neighbour, sheet }) => ({ slot, osm, ipr, neighbour, sheet }))).toEqual([
      { slot: 5640, osm: 388485509, ipr: 111881, neighbour: 't_-1_4.bin', sheet: '57-2' },
    ]);
    const [{ slot, osm, ipr, owner, neighbour }] = proofs;
    expect(batch.buildings).toContainEqual({ slot, id: osm, iprId: ipr });
    expect(batch.sheets).toContain('57-2');
    const [a, b] = [coords(owner), coords(neighbour)];
    expect(Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1])).toBe(1);
  });

  it('platí pro vydaný podklad OSM dlaždice', () => {
    expect(proofs[0].world).toBe(sha(unpackWorldSync(readFileSync('public/data/world/t_-1_3.bin'))));
  });
});
