// Zeleň v datové pipeline (#208): druh z tagů, stromořadí, sady a živé ploty (tools/lib/green.mjs).
import { describe, it, expect } from 'vitest';
// @ts-expect-error pipeline je čisté JS bez typů
import { Blocked, PointGrid, alongLine, hedgeProps, orchardTrees, rowKind } from '../../tools/lib/green.mjs';
import { BROAD, KIND, NEEDLE, TREE_KINDS, UNKNOWN, treeKind } from '../../src/data/treeKinds.mjs';
import { KIND as GAME_KIND, TREE_KINDS as GAME_KINDS } from '../../src/world/treeKinds';

describe('druh stromu z tagů OSM', () => {
  it('latinský i český název, pak typ listu', () => {
    expect(treeKind({ species: 'Tilia cordata', leaf_type: 'broadleaved' })).toBe(KIND.lipa);
    expect(treeKind({ 'species:cs': 'dub letní' })).toBe(KIND.dub);
    expect(treeKind({ genus: 'Prunus' })).toBe(KIND.tresen);
    expect(treeKind({ taxon: 'Platanus × acerifolia' })).toBe(KIND.platan);
    expect(treeKind({ species: 'Neznámus testus', leaf_type: 'broadleaved' })).toBe(BROAD);
    expect(treeKind({ leaf_type: 'needleleaved', leaf_cycle: 'evergreen' })).toBe(NEEDLE);
    expect(treeKind({ leaf_type: 'needleleaved', leaf_cycle: 'deciduous' })).toBe(KIND.modrin);
    expect(treeKind({})).toBe(UNKNOWN);
  });
  it('čísla druhů v uložených dlaždicích se nesmí posunout', () => {
    expect(TREE_KINDS.slice(0, 19).join()).toBe('lipa,jirovec,platan,javor,dub,topol,briza,vrba,ovocny,tresen,akat,jinan,smrk,borovice,tis,modrin,ker,plot,plot_zeleny');
    // herní druhy leží až za katalogem pipeline a čísla z dlaždic nemění
    expect(GAME_KINDS.slice(0, TREE_KINDS.length)).toEqual(TREE_KINDS);
    expect(GAME_KINDS.map((k) => GAME_KIND[k])).toEqual(GAME_KINDS.map((_, i) => i));
    expect(GAME_KIND.kulovity).toBe(19);
  });
});

describe('stromořadí, sady a ploty', () => {
  it('body podél lomené čáry mají rovnoměrnou rozteč a oba konce', () => {
    const p = alongLine([0, 0, 30, 0, 30, 10], 8);
    expect(p.length / 2).toBe(6);
    expect(p.slice(0, 2)).toEqual([0, 0]);
    expect(p.slice(-2)).toEqual([30, 10]);
    expect(p.slice(6, 8)).toEqual([24, 0]);
  });
  it('celá řada má jeden druh, známý druh se nemění', () => {
    expect(rowKind(KIND.topol, 1)).toBe(KIND.topol);
    expect(rowKind(BROAD, 123)).toBe(rowKind(UNKNOWN, 123));
    expect(new Set(Array.from({ length: 300 }, (_, i) => rowKind(BROAD, i))).size).toBeGreaterThan(3);
  });
  it('sad: stromy uvnitř obrysu, mimo díru a překážky, druh podle plodiny', () => {
    const ring = [0, 0, 70, 0, 70, 70, 0, 70], hole = [20, 20, 40, 20, 40, 40, 20, 40], blocked = new Blocked();
    blocked.addLine([0, 60, 70, 60], 2);
    const t = orchardTrees(ring, [hole], { trees: 'cherry_trees' }, 9, (x: number, z: number) => !blocked.hit(x, z));
    expect(t.length / 3).toBeGreaterThan(50);
    expect(t.length / 3).toBeLessThan(100);
    for (let i = 0; i < t.length; i += 3) {
      expect(t[i] > 20 && t[i] < 40 && t[i + 1] > 20 && t[i + 1] < 40).toBe(false);
      expect(Math.abs(t[i + 1] - 60)).toBeGreaterThan(2);
      expect(t[i + 2]).toBe(KIND.tresen);
    }
    expect(orchardTrees(ring, undefined, {}, 9, () => true)).toEqual(orchardTrees(ring, undefined, {}, 9, () => true));
  });
  it('blízký strom a překážka po buňkách', () => {
    const g = new PointGrid(), b = new Blocked();
    g.add(7.9, 0);
    expect([g.near(8.2, 0, 1), g.near(12, 0, 4.5), g.near(13, 0, 4.5)]).toEqual([true, true, false]);
    b.addPoly([0, 0, 50, 0, 50, 50, 0, 50]);
    expect([b.hit(25, 25), b.hit(55, 25)]).toEqual([true, false]);
  });
  it('živý plot: výška v mezích, stálezelený jen podle druhu', () => {
    expect(hedgeProps({}, UNKNOWN, 0)).toEqual({ h: 1.2, kind: KIND.plot });
    expect(hedgeProps({ leaf_cycle: 'evergreen' }, BROAD, 6)).toEqual({ h: 4, kind: KIND.plot_zeleny });
    expect(hedgeProps({}, KIND.tis, 0.25).h).toBe(0.3);
  });
});
