import { describe, expect, it } from 'vitest';
import { batch, candidates, excluded, section } from '../../tools/ipr-3d/candidates/strahov-zapad-tri.mjs';

// Vstup jako u partyWalls: orientace od prvního obrysu ke druhému.
const wall = { from: [0, 0], to: [0, 4], towardB: [1, 0] };
function strip(x, end, y) {
  const a = [x, y, 0], b = [x, y + 4, 4], c = [end, y + 4, 4], d = [end, y, 0];
  return [[a, b, d], [b, c, d]];
}

describe('Strahov – řezy přes obrysy západního dvora', () => {
  it('nepředává žádnou ze tří geometrických shod do výběru', () => {
    expect(batch.sheets).toEqual(['57-1', '58-1']);
    expect(candidates).toEqual([]);
    expect(excluded.map(r => [r.id, r.iprId])).toEqual([[34686721, 78238], [34686722, 78408], [34686723, 78465]]);
    for (const row of excluded) {
      expect(row.exclude).toBeTruthy();
      expect(row).not.toHaveProperty('slot');
    }
  });

  it('rozezná shodnou hranu, mezeru a přesah i při různém členění rovin', () => {
    const a = [...strip(-2, -.5, 5), ...strip(-.5, 0, 5)];
    for (const gap of [0, .125, -.125]) {
      const b = strip(gap, 3, 8);
      const cut = section(a, b, wall, .25);
      expect(cut.gap).toBeCloseTo(gap, 8);
      expect(cut.step).toBeCloseTo(3, 8);
      expect(section(b, a, { ...wall, towardB: [-1, 0] }, .25).step).toBeCloseTo(-3, 8);
    }
  });

  it('nepřeskočí přes dvůr ani nenahradí chybějící profil nulou', () => {
    const b = strip(0, 2, 5);
    const across = strip(3, 4, 20);
    const left = strip(-2, 0, 4);
    expect(section([...across, ...left], b, wall, .5).step).toBe(1);
    expect(section(across, b, wall, .5)).toBeNull();
    expect(section(left, [], wall, .5)).toBeNull();
  });
});
