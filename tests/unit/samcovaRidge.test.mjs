import { describe, expect, it } from 'vitest';
import { fitIprRoof } from '../../src/world/iprRoof';
import { IPR_LOW_EAVE } from '../../src/world/facade';
import { proposeRidge } from '../../tools/ipr-3d/samcova-ridge.mjs';

function house(id, left, right, start, end, rise = 3) {
  const rec = { id, p: [left, 0, right, 0, right, 8, left, 8], h: 12 };
  const faces = [];
  for (const [z, y, h] of [[0, 10, 10 + rise], [4, 10 + rise, 10]]) {
    const a = [start, y, z], b = [end, y, z], c = [end, h, z + 4], d = [start, h, z + 4];
    faces.push({ kind: 1, points: [a, b, c] }, { kind: 1, points: [a, c, d] });
  }
  return { rec, faces, base: 0 };
}
const pair = () => [house(12, -6, 0, -6, .6), house(33, 0, 6, .6, 6)];
const attempt = items => proposeRidge(items, fitIprRoof);

describe('Doložený hřeben přes dosazený pás', () => {
  it('přenese obě roviny včetně lomu, ne jen výšku konců', () => {
    const items = pair(), original = structuredClone(items);
    const change = attempt(items);
    expect(change.rec).toBe(items[1].rec);
    expect(change.area).toBeCloseTo(4.8);
    expect(change.iprRoof.eave).toBe(10);
    for (const lod of ['near', 'far']) {
      const strip = change.iprRoof[lod].filter(t => t.every(([x]) => x <= .6));
      expect(strip.flat()).toContainEqual([0, 13, 4]);
      for (const [, y, z] of strip.flat()) expect(y).toBeCloseTo(13 - .75 * Math.abs(z - 4));
    }
    expect(attempt(items.reverse())).toEqual(change);
    expect(items.reverse()).toEqual(original);
  });

  it('nezávisí na ID ani směru obrysů; po odchodu souseda nic nedrží', () => {
    const items = pair();
    for (const [i, h] of items.entries()) {
      h.rec.id = 800 - i;
      const p = h.rec.p;
      h.rec.p = [6, 4, 2, 0].flatMap(k => p.slice(k, k + 2));
    }
    for (const first of items) {
      expect(attempt([first])).toBeNull();
      expect(attempt(items)?.rec).toBe(items[1].rec);
      expect(attempt([first])).toBeNull();
    }
  });

  it.each([
    ['chybějící svah', ([a]) => a.faces.pop()],
    ['dvojí krytí', ([a]) => a.faces.push(a.faces[0])],
    ['jiná výška hřebene', items => { items[0] = house(7, -6, 0, -6, .6, 4); }],
    ['neshodný okap na jednom svahu', ([a]) => {
      for (const p of new Set(a.faces.flatMap(f => f.points))) if (p[2] === 8) p[1] += .1;
    }],
    ['bez hřebene', items => { items[0] = house(7, -6, 0, -6, .6, 0); }],
    ['nedosahující deska', items => { items[0] = house(7, -6, 0, -6, .59); }],
    ['styk jen v rohu', ([a]) => { a.rec.p[3] = 8; a.rec.p[5] = 16; }],
    ['odsazení o milimetr', ([a]) => { a.rec.p[2] = a.rec.p[4] = -.001; }],
    ['otvor', ([a]) => { a.rec.holes = [[-3, 1, -2, 1, -2, 2, -3, 2]]; }],
    // Okap 10 m, pata těsně pod nejnižší mezí okapu IPR (D191).
    ['výška pod mezí', ([, b]) => { b.base = 10 - IPR_LOW_EAVE + .01; }],
    ['malé původní pokrytí', items => { items[1] = house(3, 0, 6, 1.6, 6); }],
    ['cizí detail', ([a]) => { a.faces[0].kind = 2; }],
    ['další nárok', items => items.push(items[0])],
  ])('nic nedosazuje: %s', (_, alter) => {
    const items = pair();
    alter(items);
    expect(attempt(items)).toBeNull();
  });

  it('nezakryje stupeň mezi plochami bez důkazu ve zdroji', () => {
    const items = pair();
    const [a] = items;
    // Projektované plochy jsou stejné, ale jedna deska je nad ostatními.
    a.faces[0] = { kind: 1, points: a.faces[0].points.map(([x, y, z]) => [x, y + .1, z]) };
    expect(attempt(items)).toBeNull();
  });

  it('odmítne i jediný odlišný profil LOD1', () => {
    expect(proposeRidge(pair(), (rec, faces, base) => {
      const roof = fitIprRoof(rec, faces, base);
      roof.farJoins = [];
      return roof;
    })).toBeNull();
  });

  it('nemění skutečný výškový stupeň na zaměřené hraně', () => {
    expect(attempt([house(7, -6, 0, -6, 0, 4), house(2, 0, 6, 0, 6)])).toBeNull();
  });
});
