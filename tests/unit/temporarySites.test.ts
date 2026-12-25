import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeTile, tileFile, tileKey, tileOf } from '../../src/data/worldCodec.mjs';
import type { TileData } from '../../src/data/types';
import { layoutLamps } from '../../src/city/lampLayout';
import { inFootprint, temporaryFootprints, temporarySiteAt } from '../../src/world/temporarySites';
import { RINK_SITES } from '../../src/attractions/rinkSites';

const cache = new Map<string, TileData>();
const tileAt = (x: number, z: number): TileData => {
  const [tx, tz] = tileOf(x, z), key = tileKey(tx, tz);
  if (!cache.has(key)) cache.set(key, decodeTile(readFileSync(new URL(`../../public/data/world/${tileFile(tx, tz)}`, import.meta.url))));
  return cache.get(key)!;
};
const sites = temporaryFootprints();
const tiles = () => { for (const f of sites) for (const dx of [-f.hw, f.hw]) for (const dz of [-f.hl, f.hl]) tileAt(f.x + dx, f.z + dz); return [...cache.values()]; };

describe('půdorysy dočasných ploch', () => {
  it('kluziště, pouť i vánoční trh mají všechny své části', () => {
    expect(sites.filter((f) => f.kind === 'rink')).toHaveLength(4);
    expect(sites.filter((f) => f.kind === 'fair')).toHaveLength(20);
    expect(sites.filter((f) => f.name.startsWith('market-stall')).length).toBeGreaterThan(60);
    for (const s of Object.values(RINK_SITES)) expect(temporarySiteAt(s.center.x, s.center.z)?.kind).toBe('rink');
    const { x, z } = RINK_SITES.letna.center;
    expect(temporarySiteAt(x, z, 0, (kind) => kind === 'fair')).toBeNull();
    expect(temporarySiteAt(x + 80, z)).toBeNull();
  });

  it('lampy se jim vyhnou, bez pravidla by v nich stály', () => {
    let before = 0, after = 0;
    for (const t of tiles()) {
      before += layoutLamps(t.roads, t.areas).filter((l) => !l.bridge && temporarySiteAt(l.x, l.z)).length;
      after += layoutLamps(t.roads, t.areas, { blocked: (x, z) => !!temporarySiteAt(x, z, 0.4) }).filter((l) => !l.bridge && temporarySiteAt(l.x, l.z)).length;
    }
    expect(before).toBeGreaterThan(3);
    expect(after).toBe(0);
  });

  it('v půdorysech nerostou stromy a na ledě není mobiliář', () => {
    const rinks = sites.filter((f) => f.kind === 'rink'), trees: string[] = [], furniture: string[] = [];
    for (const t of tiles()) {
      for (let i = 0; i < t.trees.length; i += 2) { const f = temporarySiteAt(t.trees[i], t.trees[i + 1]); if (f) trees.push(f.name); }
      const a = t.furn ?? [];
      for (let i = 0; i < a.length; i += 4) if (rinks.some((f) => inFootprint(f, a[i], a[i + 1]))) furniture.push(`${a[i]}, ${a[i + 1]}`);
    }
    expect(trees).toEqual([]);
    expect(furniture).toEqual([]);
  });
});
