import { preparedTest } from '../lib/preparedTest';
import { describe, expect, it } from 'vitest';
import { TREE_KINDS } from '../../src/world/treeKinds';
import { TREE_SHAPE } from '../../src/world/treeShapes';
import { crownRadius, growTree, ULTRA_KINDS } from '../../src/world/ultra/green/treeGrow';
import { buildKind, LEVELS, VARIANTS } from '../../src/world/ultra/green/treeMesh';
import { drawTwigAtlas, TWIG_CELL, TWIG_COLS, TWIG_ROWS, twigCell } from '../../src/world/ultra/green/twigAtlas';

describe('stromy Ultra', () => {
  it('kreslí všechny druhy kromě živých plotů', () => {
    expect(TREE_KINDS.filter((k) => !ULTRA_KINDS.includes(k)).every((k) => /plot/.test(k))).toBe(true);
    expect(TWIG_COLS * TWIG_ROWS).toBeGreaterThanOrEqual(ULTRA_KINDS.length);
  });

  it.each(ULTRA_KINDS)('%s drží rozměry stromu z ostatních úrovní', (kind) => {
    const s = TREE_SHAPE[kind], { branches, twigs } = growTree(kind);
    let top = 0, wide = 0;
    for (const b of branches) for (let i = 0; i < b.p.length; i += 4) {
      expect(Number.isFinite(b.p[i] + b.p[i + 1] + b.p[i + 2] + b.p[i + 3])).toBe(true);
      top = Math.max(top, b.p[i + 1]); wide = Math.max(wide, Math.hypot(b.p[i], b.p[i + 2]));
    }
    expect(top).toBeGreaterThan(s.height * 0.8);
    expect(top).toBeLessThan(s.height * 1.12);
    expect(wide).toBeGreaterThan(s.radius * 0.7);
    expect(wide).toBeLessThan(s.radius * 1.35);
    expect(twigs.length).toBeGreaterThan(100);
    // kmen u země má předepsanou tloušťku, větve se ke špičkám zužují
    if (kind !== 'ker') expect(branches[0].p[3]).toBeCloseTo(s.trunk, 1);
    expect(crownRadius(kind, s.height + 1)).toBe(0);
  });

  it('stejný druh roste pokaždé stejně, varianty se liší', () => {
    expect(growTree('lipa', 0)).toEqual(growTree('lipa', 0));
    expect(growTree('lipa', 0).twigs[5]).not.toEqual(growTree('lipa', 1).twigs[5]);
  });

  it('úrovně modelu jsou čím dál hrubší a mají platné indexy', () => {
    const m = buildKind('javor');
    expect(m.wood).toHaveLength(VARIANTS);
    for (const part of [m.wood, m.twig]) for (const v of part) {
      expect(v).toHaveLength(LEVELS);
      for (let l = 0; l < LEVELS; l++) {
        const n = v[l].position.length / 3;
        expect(v[l].normal).toHaveLength(n * 3);
        expect(v[l].uv).toHaveLength(n * 2);
        expect(v[l].tree).toHaveLength(n * 4);
        expect(v[l].index.reduce((a, b) => Math.max(a, b), 0)).toBeLessThan(n);
        if (l) expect(v[l].index.length).toBeLessThan(v[l - 1].index.length / 2);
      }
    }
  });

  // materiál dřeva kreslí jen líc: s opačným pořadím by byla vidět zadní stěna kmene zevnitř a osvětlená z druhé strany
  it.each(TREE_KINDS)('%s má kůru lícem ven ve všech úrovních', (kind) => {
    for (const levels of buildKind(kind).wood) levels.forEach(({ position: p, normal: n, tree, index }, level) => {
      let area = 0, inward = 0, thickest = 0;
      for (let i = 0; i < index.length; i += 3) {
        const [a, b, c] = [index[i] * 3, index[i + 1] * 3, index[i + 2] * 3];
        const [ex, ey, ez, fx, fy, fz] = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2], p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]];
        const x = ey * fz - ez * fy, y = ez * fx - ex * fz, z = ex * fy - ey * fx, size = Math.hypot(x, y, z);
        area += size;
        if (x * (n[a] + n[b] + n[c]) + y * (n[a + 1] + n[b + 1] + n[c + 1]) + z * (n[a + 2] + n[b + 2] + n[c + 2]) > 0) continue;
        inward += size; thickest = Math.max(thickest, tree[(index[i]) * 4 + 2]);
      }
      expect(area, `úroveň ${level}`).toBeGreaterThan(0);
      // ohyb tenké větve se na vnitřní straně smí přeložit, kmen ani silná větev ne
      expect(inward / area, `úroveň ${level}`).toBeLessThan(0.003);
      expect(thickest, `úroveň ${level}`).toBeLessThan(0.05);
    });
  });

  it('atlas má v poli druhu větvičku i listy a okraje pole prázdné', () => {
    const a = drawTwigAtlas(['briza']), [cx, cy] = twigCell('briza');
    const cover = (d: Uint8Array) => { let n = 0, edge = 0; for (let y = 0; y < TWIG_CELL; y++) for (let x = 0; x < TWIG_CELL; x++) { const v = d[((cy * TWIG_CELL + y) * a.width + cx * TWIG_CELL + x) * 4 + 3]; n += v; if (x < 2 || x >= TWIG_CELL - 2) edge += v; } return { n: n / 255 / TWIG_CELL ** 2, edge }; };
    const wood = cover(a.wood[0]), leaf = cover(a.leaf[0]);
    expect(wood.n).toBeGreaterThan(0.01);
    expect(leaf.n).toBeGreaterThan(0.1);
    expect(wood.edge + leaf.edge).toBe(0);
    expect(a.wood[1].length).toBe(a.wood[0].length / 4);
  });

  it('mezi kartáčky jehlic zůstávají mezery i ve zmenšenině, kterou je smrk vidět z pěti metrů', () => {
    const kinds = ['smrk', 'borovice', 'tis'] as const, a = drawTwigAtlas(kinds), n = TWIG_CELL >> 3, most = { smrk: 0.72, borovice: 0.9, tis: 0.72 };
    for (const kind of kinds) {
      const [cx, cy] = twigCell(kind), solid = (x: number, y: number) => a.leaf[3][((cy * n + y) * (a.width >> 3) + cx * n + x) * 4 + 3] > 115;
      // podíl krytí uvnitř obrysu větvičky, tedy mezi krajními krytými body řádku
      let full = 0, all = 0;
      for (let y = 0; y < n; y++) {
        const row = Array.from({ length: n }, (_, x) => solid(x, y)), from = row.indexOf(true), to = row.lastIndexOf(true);
        if (from >= 0) { all += to - from + 1; full += row.filter(Boolean).length; }
      }
      expect(full / all, kind).toBeLessThan(most[kind]);
      expect(full / all, kind).toBeGreaterThan(0.3);
    }
  });

  preparedTest('listnatá větvička nevyplní celé pole, jinak by karta z deseti metrů vypadala jako jeden obří list', 2, function* () {
    const n = TWIG_CELL >> 3;
    // každý druh má v atlasu vlastní pole, dvě trojice proto dají stejný obraz jako všech šest najednou
    for (const kinds of [['lipa', 'jirovec', 'platan'], ['javor', 'dub', 'akat']] as const) {
      const a = drawTwigAtlas(kinds);
      yield;
      for (const kind of kinds) {
        const [cx, cy] = twigCell(kind);
        let full = 0;
        for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (a.leaf[3][((cy * n + y) * (a.width >> 3) + cx * n + x) * 4 + 3] > 84) full++;
        expect(full / n / n, kind).toBeLessThan(0.4);
        expect(full / n / n, kind).toBeGreaterThan(0.2);
      }
    }
  });

  it('opakované použití pracovní paměti nenechá zbytky mezi druhy ani mezi voláními', () => {
    const cellBytes = (levels: Uint8Array[], width: number, kind: (typeof ULTRA_KINDS)[number]) => {
      const [cx, cy] = twigCell(kind);
      return levels.map((data, li) => {
        const n = TWIG_CELL >> li, W = width >> li, out = new Uint8Array(n * n * 4);
        for (let y = 0; y < n; y++) {
          const from = ((cy * n + y) * W + cx * n) * 4;
          out.set(data.subarray(from, from + n * 4), y * n * 4);
        }
        return out;
      });
    };
    const alone = drawTwigAtlas(['lipa']);
    const after = drawTwigAtlas(['smrk', 'lipa']);
    const aloneWood = cellBytes(alone.wood, alone.width, 'lipa'), afterWood = cellBytes(after.wood, after.width, 'lipa');
    const aloneLeaf = cellBytes(alone.leaf, alone.width, 'lipa'), afterLeaf = cellBytes(after.leaf, after.width, 'lipa');
    for (let l = 0; l < alone.wood.length; l++) {
      expect(Buffer.compare(afterWood[l], aloneWood[l]), `wood úroveň ${l}`).toBe(0);
      expect(Buffer.compare(afterLeaf[l], aloneLeaf[l]), `leaf úroveň ${l}`).toBe(0);
    }
    const repeat = drawTwigAtlas(['smrk', 'lipa']);
    for (let l = 0; l < after.wood.length; l++) {
      expect(Buffer.compare(repeat.wood[l], after.wood[l]), `repeat wood úroveň ${l}`).toBe(0);
      expect(Buffer.compare(repeat.leaf[l], after.leaf[l]), `repeat leaf úroveň ${l}`).toBe(0);
    }
  });

  it('prázdný seznam druhů vrátí nulové úrovně atlasu', () => {
    const empty = drawTwigAtlas([]);
    expect(empty.wood.length).toBeGreaterThan(0);
    expect(empty.wood.every((l) => l.every((v) => v === 0))).toBe(true);
    expect(empty.leaf.every((l) => l.every((v) => v === 0))).toBe(true);
  });

  it('převis větviček smrku nezdvojnásobí trojúhelníky (mez dělení karet v treeMesh.ts)', () => {
    for (const levels of buildKind('smrk').twig) {
      expect(levels[0].index.length / 3).toBeLessThan(18000);
      expect(levels[1].index.length / 3).toBeLessThan(2400);
    }
  });

  it('krátké kartáče na hřbetu větví smrku jsou jen v podrobné úrovni', () => {
    const { twigs } = growTree('smrk'), long = twigs.filter((t) => !t.near).length, levels = buildKind('smrk').twig[0];
    expect(twigs.length).toBeGreaterThan(long);
    // karta má 4 body na úsek bez převisu, v hrubších úrovních jediný
    expect(levels[1].position.length / 12).toBe(Math.ceil(long / 2));
    expect(levels[2].position.length / 12).toBe(Math.ceil(long / 10));
  });

  it.each(['smrk', 'borovice'] as const)('%s v žádné úrovni nepovyroste ani se nerozšíří', (kind) => {
    const s = TREE_SHAPE[kind];
    for (const levels of buildKind(kind).twig) for (const { position: p } of levels) {
      let top = 0, wide = 0;
      for (let i = 0; i < p.length; i += 3) { top = Math.max(top, p[i + 1]); wide = Math.max(wide, Math.hypot(p[i], p[i + 2])); }
      expect(top).toBeLessThan(s.height + (kind === 'smrk' ? 0.75 : 1.6));
      expect(top).toBeGreaterThan(s.height - 0.6);
      expect(wide).toBeLessThan(6);
    }
  });
});
