// Zeleň podle data (#208): olistění, květ, podzim a barva země.
import { describe, it, expect } from 'vitest';
import { TREE_KINDS, type TreeKind } from '../../src/world/treeKinds';
import { VARIANTS, dayOfYear, doy, grassColor, groundSeason, leafState, seasonTable } from '../../src/world/seasons';

const EVER: TreeKind[] = ['smrk', 'borovice', 'tis', 'plot_zeleny'];
const deciduous = TREE_KINDS.filter((k) => !EVER.includes(k));
const all = (kinds: TreeKind[], day: number) => kinds.flatMap((k) => Array.from({ length: VARIANTS }, (_, v) => ({ k, v, s: leafState(k, day, v) })));

describe('olistění během roku', () => {
  it('od června do srpna jsou všechny listnáče plně olistěné a zelené, žádný hnědý', () => {
    for (const day of [doy(6, 1), doy(6, 15), doy(7, 20), doy(8, 25)]) for (const { k, v, s } of all(deciduous, day)) {
      expect(s.leaf, `${k}/${v} ${day}`).toBeGreaterThan(0.97);
      expect(s.color[1], `${k}/${v} ${day}`).toBeGreaterThan(s.color[0] * 1.25);
    }
  });
  it('od poloviny prosince do začátku března nemá listnáč ani modřín jediný list a nekvete', () => {
    for (const day of [doy(12, 12), doy(12, 31), doy(1, 15), doy(2, 20), doy(3, 5)]) for (const { k, v, s } of all(deciduous, day)) {
      expect(s.leaf, `${k}/${v} ${day}`).toBe(0);
      expect(s.bloom, `${k}/${v} ${day}`).toBe(0);
    }
  });
  it('jehličnany a stálezelené ploty jsou zelené celý rok', () => {
    for (let day = 0; day < 365; day += 7) for (const { s } of all(EVER, day)) { expect(s.leaf).toBe(1); expect(s.color[1]).toBeGreaterThan(s.color[0]); }
  });
  it('začátkem listopadu je většina listnáčů barevná, jírovec opadává dřív než platan', () => {
    const day = doy(11, 2), red = all(deciduous, day).filter(({ s }) => s.color[0] > s.color[1] * 0.95).length;
    expect(red / (deciduous.length * VARIANTS)).toBeGreaterThan(0.6);
    expect(leafState('jirovec', day).leaf).toBeLessThan(leafState('platan', day).leaf - 0.5);
  });
  it('třešně kvetou v dubnu před olistěním, jabloně koncem dubna, jírovec v květnu', () => {
    expect(leafState('tresen', doy(4, 18)).bloom).toBeGreaterThan(0.8);
    expect(leafState('tresen', doy(4, 18)).leaf).toBeLessThan(0.1);
    expect(leafState('ovocny', doy(4, 27)).bloom).toBeGreaterThan(0.7);
    expect(leafState('jirovec', doy(5, 10)).bloom).toBeGreaterThan(0.2);
    expect(leafState('tresen', doy(6, 1)).bloom).toBe(0);
  });
  it('tabulka pro shader: barva a olistění ve sloupci druhu, řádky po variantách', () => {
    const day = doy(10, 25), t = seasonTable(day), W = TREE_KINDS.length, k = TREE_KINDS.indexOf('briza'), v = 5, s = leafState('briza', day, v);
    expect(t.length).toBe(W * VARIANTS * 2 * 4);
    expect(t[(v * 2 * W + k) * 4 + 3]).toBeCloseTo(s.leaf, 5);
    expect(t[(v * 2 * W + k) * 4]).toBeCloseTo(s.color[0], 5);
  });
});

describe('země během roku', () => {
  it('tráva je přes Silvestra spojitá, v lednu méně zelená než v květnu', () => {
    const d = (a: number[], b: number[]) => Math.hypot(...a.map((v, i) => v - b[i]));
    for (let day = 0; day < 365; day++) expect(d(grassColor(day), grassColor((day + 1) % 365))).toBeLessThan(0.012);
    const green = (c: number[]) => c[1] / c[0];
    expect(green(grassColor(doy(1, 15)))).toBeLessThan(1.3);
    expect(green(grassColor(doy(5, 1)))).toBeGreaterThan(1.7);
  });
  it('listí leží na podzim, nejvíc začátkem listopadu; v létě žádné', () => {
    expect(groundSeason(doy(6, 15)).litter).toBe(0);
    expect(groundSeason(doy(9, 20)).litter).toBe(0);
    expect(groundSeason(doy(11, 6)).litter).toBeGreaterThan(0.95);
    expect(groundSeason(doy(1, 15)).litter).toBeLessThan(0.4);
    expect(groundSeason(doy(4, 24)).litter).toBe(0);
  });
  it('les z dálky: v červnu zelený, v lednu hnědošedý; záhony kvetou v létě', () => {
    const s = groundSeason(doy(6, 15)), w = groundSeason(doy(1, 15));
    expect(s.woodA[1]).toBeGreaterThan(s.woodA[0] * 1.4);
    expect(w.woodA[1]).toBeLessThan(w.woodA[0]);
    expect([s.beds, w.beds]).toEqual([1, 0]);
  });
  it('den v roce: 29. únor a Silvestr přestupného roku nevybočí', () => {
    expect(dayOfYear(new Date(2028, 1, 29))).toBe(59);
    expect(dayOfYear(new Date(2028, 11, 31))).toBe(364);
    expect(dayOfYear(new Date(2026, 0, 1))).toBe(0);
  });
});
