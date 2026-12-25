import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { decodeLod, decodeTile } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry } from '../../src/world/buildingGeometry';
import { collectIprLodNeighbours } from '../../src/world/iprLodSeams';
import { partyWalls } from '../../tools/ipr-3d/party-walls.mjs';
import { modes, sections, stripGap, surface, variants } from '../../tools/ipr-3d/zlata-dvanact.mjs';

const rec = (id, p) => ({ id, p: Float32Array.from(p), h: 5 });
const mesh = b => buildLodGeometry([{ b, base: 0, tx: 0, tz: 0 }]);
const row = (rec, block = rec) => ({ rec, lod: [surface(rec, mesh(rec)), block && surface(rec, mesh(block))] });
const a = rec(1, [0, 0, 4, 0, 4, 3, 0, 3]);
const right = x => rec(2, [x, 0, 8, 0, 8, 3, x, 3]);

describe('Zlatá ulička č. 12 – obrys není krytina', () => {
  it('přesný styk má délku i profil, pouhá blízkost nikoli', () => {
    const b = right(4);
    expect(collectIprLodNeighbours([b, a], [a]).has(2)).toBe(true);
    const exact = sections(row(a), row(b));
    for (const m of modes) expect(exact[m]).toMatchObject({
      states: ['shoda'], length: 3, intersection: 0, gap: 0, outside: 0, middle: [],
    });
    for (const x of [3.95, 4.05]) {
      const near = right(x);
      expect(collectIprLodNeighbours([a, near], [a]).size).toBe(0);
      const cut = sections(row(a), row(near))['00'];
      expect(cut.states).toEqual([]);
      expect(cut.open).toBeNull();
      expect(cut.middle[0]).toBeCloseTo(x - 4, 6);
      expect(cut.intersection).toBeCloseTo(Math.max(0, 3 * (4 - x)), 6);
    }
  });

  it('neodečítá mezeru od překryvu ani při nezměněném počtu indexů', () => {
    const damaged = mesh(a);
    damaged.index.copyWithin(-3, -6, -3);
    const { stats } = surface(a, damaged);
    expect(stats).toMatchObject({ triangles: 10, gap: 6, outside: 0, overlap: 6 });
    damaged.index[0] = damaged.position.length / 3;
    expect(() => surface(a, damaged)).toThrow(/Index/);
    expect(() => surface(a, { ...damaged, index: damaged.index.slice(1) })).toThrow(/Neúplná/);
  });

  it('chybějící blok není nulová vzdálenost, a to ani v opačném pořadí', () => {
    const b = row(right(4.05), null);
    expect(sections(row(a), b)).toMatchObject({ '01': null, '11': null });
    expect(sections(b, row(a))).toMatchObject({ '10': null, '11': null });
    expect(variants(null, a)).toEqual([]);
    expect(variants(a, null)).toEqual([]);
  });

  it('nevrací body jiného obrysu, dvora, zdvojeného vrcholu ani přeskočené kotvy', () => {
    const full = rec(1, [0, 0, 4, 0, 5, 1, 4, 3, 0, 3]);
    const options = variants(full, a);
    expect(options.map(o => o.added)).toEqual([[], [2]]);
    expect(options[1].p).toEqual(full.p);
    options[1].p[0] = 100;
    expect(full.p[0]).toBe(0);
    for (const bad of [{ ...full, id: 2 }, { ...full, holes: [a.p] },
      rec(1, [...full.p, 0, 0]), rec(1, [0, 0, 4, 3, 4, 0, 0, 3]), rec(1, [0, 0, 4.01, 0, 4, 3, 0, 3])]) {
      expect(variants(bad, a)).toEqual([]);
    }
  });

  it('na skutečných obrysech vrátí první zlom i původní překryv, nikoli společnou hranu', () => {
    const read = file => readFileSync(new URL('../../public/data/world/' + file, import.meta.url));
    const { buildings } = decodeTile(read('t_-3_-2.bin'));
    const house = buildings[3], full = buildings[84];
    expect([house.id, full.id]).toEqual([26426910, 1568419071]);
    const block = decodeLod(read('lod.bin')).tiles.find(t => t.tx === -3 && t.tz === -2)
      .buildings.find(b => b.id === full.id);
    const options = variants(full, block);
    expect(options).toHaveLength(64);
    expect(options.at(-1).p).toEqual(full.p);
    const [wall] = partyWalls([{ rec: house }, { rec: full }]);
    expect(wall.exact).toBe(false);
    const left = row(house);
    for (const choice of options.filter(o => o.added.length <= 1)) {
      const other = row(full, { ...block, p: choice.p });
      const cut = sections(left, other)['11'];
      const strip = stripGap(wall, left.lod[1], other.lod[1]);
      if (choice.added[0] === 1) {
        expect(cut.middle[0]).toBeCloseTo(-0.05230249, 7);
        expect(cut.intersection).toBeCloseTo(0.34630569, 7);
        expect(strip).toBeLessThan(1e-8);
        expect(other.lod[1].stats).toMatchObject({ vertices: 40, triangles: 22, bytes: 1852 });
      } else {
        expect(cut.middle[0]).toBeGreaterThan(0.53);
        expect(cut.intersection).toBeLessThan(1e-8);
        expect(strip).toBeGreaterThan(3.52);
      }
    }
  });
});
