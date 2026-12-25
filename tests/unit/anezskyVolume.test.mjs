import { describe, expect, it } from 'vitest';
import {
  canonical, checkCover, compileProfile, inputs, readProfile, requireAgreement, sourceShell, volumeParts,
} from '../../tools/ipr-3d/anezsky-volume.mjs';

// Umělé L: půdorys bez díry, v zářezu je volno. Vnitřní T-spoj na z = 2.
const ring = [[0, 0], [4, 0], [4, 2], [2, 2], [2, 4], [0, 4]];
const point = ([x, z]) => [x, 7.9 + 1.1 * x, z];
const [a, b, c, d, e, f] = ring.map(point);
const g = point([0, 2]);
const caps = [[a, g, c], [a, c, b], [g, f, d], [d, f, e]];
const model = () => ({
  id: 142216485, ring, feet: Array(6).fill(2), evidence: { ...inputs },
  roof: { near: caps, far: structuredClone(caps), eave: 7.9, risers: [], farRisers: [], details: [] },
});

describe('Souvislý výškový profil obou křídel', () => {
  it('připustí T-spoj ve stejné výšce a zachová sklon každého sloupce', () => {
    checkCover(ring, caps);
    const parts = volumeParts({ bottom: -1, caps });
    expect(parts).toHaveLength(4);
    for (const { top, bottom } of parts) {
      expect(top.dx).toBeCloseTo(1.1);
      expect(top.dz).toBeCloseTo(0);
      expect(bottom).toBe(-1);
    }
    expect(parts[0].p).toEqual([0, 0, 0, 2, 4, 2]);
  });

  it('odmítne i stupeň jen uprostřed delší hrany', () => {
    const raised = caps.map(t => t.map(p => p === d ? [2, d[1] + .1, 2] : p));
    expect(() => checkCover(ring, raised)).toThrow(/stupeň/);
  });

  it('nevyplní dvůr ani nenechá otvor nebo překrytí', () => {
    expect(() => checkCover(ring, [...caps, [d, e, c]])).toThrow(/dvůr/);
    expect(() => checkCover(ring, caps.slice(1))).toThrow(/Mezera/);
    expect(() => checkCover(ring, [...caps, caps[0]])).toThrow(/Dvojí/);
  });

  it('nepřijme rub, svislici, NaN ani horní líc pod spodkem', () => {
    for (const bad of [[a, c, g], [a, a, g], [a, [3, NaN, 1], b]])
      expect(() => checkCover(ring, [bad])).toThrow();
    expect(() => volumeParts({ bottom: 8, caps })).toThrow(/horní líc/);
  });

  it('rozliší orientaci a různé sklony i při stejném maximu a půdorysu', () => {
    expect(canonical(caps)).toEqual(canonical(caps.map(([a, b, c]) => [b, c, a]).reverse()));
    expect(canonical(caps)).not.toEqual(canonical(caps.map(t => t.slice().reverse())));
    const m = model();
    m.roof.far = caps.map(t => t.map(([x, y, z]) => [x, z === 4 ? y + .02 : y, z]));
    expect(() => compileProfile(m)).toThrow(/Odlišné objemy/);
  });

  it.each(['risers', 'farRisers', 'details'])('nepřijme nepopsaný prvek %s', key => {
    const m = model();
    m.roof[key].push({});
    expect(() => compileProfile(m)).toThrow(/stupně/);
  });

  it('odmítne chybějící či podvržený doklad a nepustí ani dvě stejné cizí sítě', () => {
    for (const k of Object.keys(inputs)) {
      const m = model();
      delete m.evidence[k];
      expect(() => compileProfile(m)).toThrow(/Nedoložené/);
    }
    expect(() => compileProfile(model())).toThrow(/změněný profil/);
    expect(() => readProfile(JSON.stringify({ caps, bottom: -1 }))).toThrow(/změněný profil/);
  });
});

// Umělý plášť, nikoli výřez ze zdrojového souboru.
function shell() {
  const base = ring.map(([x, y]) => [x, y, 186.961]);
  const top = base.map(([x, y]) => [x, y, 193]);
  const [a, b, c, d, e, f] = top;
  const u = [1, 1, 197.448], v = [3, 1, 197.448], w = [1, 3, 197.448];
  const face = (type, r) => ({ id: 71038, date: '200908', sheet: 'Prah71', type, rings: [r] });
  return [
    face('Zakladova deska', base),
    ...base.map((p, i) => face('Stena', [p, top[i], top[(i + 1) % 6], base[(i + 1) % 6]])),
    ...[[a, b, v], [a, v, u], [b, c, v], [c, d, u, v], [d, e, w, u], [e, f, w], [f, a, u, w]]
      .map(t => face('Strecha', t)),
  ];
}

it('vyžaduje desku, stěny až po okap a oba hřebeny už před ořezem', () => {
  expect(sourceShell(shell()).ridge).toHaveLength(2);
  for (const i of [0, 1, 7]) expect(() => sourceShell(shell().filter((_, j) => i !== j))).toThrow();
  const gap = shell();
  gap[1].rings[0][1] = [1, 0, 193];
  expect(() => sourceShell(gap)).toThrow();
  const extra = shell();
  extra[8].rings[0][2] = [1, 1, 195];
  expect(() => sourceShell(extra)).toThrow();
});

it('shoda paprsků nenahradí kontrolu celého pláště ani výpadku', () => {
  const ok = {
    skin: 'ee33c9a49c8869faa7d821f0f62bf085cf3f3f2910943f34537ec6ccc03cb03d',
    result: 'a'.repeat(64), count: 52, rays: 1362, free: 1006, tooShort: 0, missed: 0, displaced: 0, through: 0, maxError: .0001,
  };
  requireAgreement([ok, ok, ok, ok]);
  expect(() => requireAgreement([ok, ok])).toThrow(/náhrada/);
  for (const change of [{ skin: 'jiný' }, { result: 'jiný' }, { missed: 1 }, { displaced: 1 }, { maxError: .001 }])
    expect(() => requireAgreement([ok, ok, ok, { ...ok, ...change }])).toThrow();
});
