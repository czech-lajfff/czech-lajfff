// Vlakové pásy u železničních mostů: terén nesmí překrýt štěrk ani kolejnici, ani na náspu daleko za nájezdy.
// Rozsah: pásy z `Transit.railGeometry` (linky PID, koleje v kolejištích a mostní koleje bez linky) do 100 m
// od desek z `RAIL_DECK_IDS`; koleje malované dlaždicemi silnic sem nepatří.
import { describe, expect, it } from 'vitest';
import { RAIL_DECK_IDS, highDeck } from '../../src/world/highDecks';
import { railStrips } from '../lib/rail-strips';
import { builtSolidParapets } from '../lib/solid-parapets';

describe('vlakové pásy u železničních mostů', () => {
  it('terén je nikde nepřekrývá a pás leží na každé desce', async () => {
    const world = await builtSolidParapets(), { terrain } = world;
    const { base, stripAt, samples } = railStrips(world);
    const decks = RAIL_DECK_IDS.map((id) => {
      const item = [...base.bridgeRails, ...base.bridges].find((r: any) => r.id === id);
      expect(item, `deska ${id}`).toBeDefined();
      const p: number[] = Array.from(item.p);
      const pieces = highDeck(id, p, 2, terrain)?.approaches.flat() ?? [];
      const xs = [...pieces.flatMap((q) => [q.ax, q.bx]), ...p.filter((_, i) => i % 2 === 0)];
      const zs = [...pieces.flatMap((q) => [q.az, q.bz]), ...p.filter((_, i) => i % 2 === 1)];
      return { id, p, minX: Math.min(...xs) - 100, maxX: Math.max(...xs) + 100, minZ: Math.min(...zs) - 100, maxZ: Math.max(...zs) + 100 };
    });

    const missing = decks.filter(({ p }) => {
      for (let i = 2; i < p.length; i += 2) for (let k = 0; k <= 4; k++)
        if (stripAt(p[i - 2] + (p[i] - p[i - 2]) * k / 4, p[i - 1] + (p[i + 1] - p[i - 1]) * k / 4) > -Infinity) return false;
      return true;
    }).map((d) => d.id);

    let checked = 0, worst = 0, at = '';
    const over: string[] = [];
    for (const [x, z] of samples()) {
      if (!decks.some((a) => x > a.minX && x < a.maxX && z > a.minZ && z < a.maxZ)) continue;
      checked++;
      const d = terrain.drawnHeightAt(x, z) - stripAt(x, z);
      if (d < .015) continue;
      over.push(`${x.toFixed(0)},${z.toFixed(0)}`);
      if (d > worst) { worst = d; at = `${x.toFixed(1)}, ${z.toFixed(1)}`; }
    }
    console.log('MISSING', missing.join(' '), 'CHECKED', checked, 'OVER', over.length, worst.toFixed(3), at, [...new Set(over.map((s) => s.split(',').map((v) => Math.round(Number(v) / 25) * 25).join(',')))].join(' '));
    expect(checked).toBeGreaterThan(10_000);
    expect(missing).toEqual([]);
    expect(worst, at).toBe(0);
  }, 120_000);
});
