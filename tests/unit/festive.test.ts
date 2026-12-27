import { describe, expect, it } from 'vitest';
import { BODIES, CUT, cutParts } from '../../src/people/archetypes';
import { groupSize } from '../../src/city/pedGroupLogic';
import { toLocal } from '../../src/geo/proj';
import { GOLD, HORN, SOOT, COSTUME_LOOKS, atBonfire, festiveParty, fits, type Costume } from '../../src/people/festive';
import { bodyOf, distinguishNeighbours, generatePerson } from '../../src/people/generator';
import { PART } from '../../src/people/rig';
import { SCHOOL_VEST, tradeGear } from '../../src/people/workwear';

const who = (seed: number) => { const b = BODIES[bodyOf(seed)]; return { seed, kind: b.kind, female: b.female }; };
const people = Array.from({ length: 3000 }, (_, i) => who(i * 131 + 7)), adults = people.filter((p) => p.kind !== 'child');
const parties = Array.from({ length: 900 }, (_, i) => adults.slice(i * 2, i * 2 + 3));
const EVE = { month: 12, day: 5, hour: 18 };

describe('sváteční masky', () => {
  it('mikulášská parta jen 5. prosince navečer, každá postava jednou a nikdo sám', () => {
    let masked = 0;
    for (const party of parties) {
      const out = festiveParty(party, EVE), worn = out.filter((c): c is Costume => c !== null);
      expect(new Set(worn).size).toBe(worn.length);
      expect([0, 3]).toContain(worn.length);
      out.forEach((c, i) => { if (c) expect(fits(c, party[i].kind, party[i].female)).toBe(true); });
      expect(festiveParty(party, EVE)).toEqual(out);
      if (worn.length) masked++;
      for (const other of [{ ...EVE, day: 6 }, { ...EVE, month: 11 }, { ...EVE, hour: 12 }]) expect(festiveParty(party, other).every((c) => c === null)).toBe(true);
    }
    expect(masked).toBeGreaterThan(0);
    // podíl mezi všemi skupinkami dospělých tak, jak ve městě vznikají; děti poblíž zhruba polovině
    const groups = Array.from({ length: 6000 }, (_, i) => { const n = groupSize(((i * 7919) % 6000) / 6000, 0.55); return n < 2 ? null : Array.from({ length: n }, (_, k) => adults[(i * 5 + k) % adults.length]); }).filter((g) => g !== null);
    const share = (market: boolean) => groups.filter((g, i) => festiveParty(g, { ...EVE, market, children: i % 2 === 0 }).some(Boolean)).length / groups.length;
    expect(share(false)).toBeGreaterThan(0.03); expect(share(false)).toBeLessThan(0.07);
    expect(share(true)).toBeGreaterThan(0.1); expect(share(true)).toBeLessThan(0.2);
    expect(festiveParty([adults[0]], EVE)).toEqual([null]);
    const child = people.find((p) => p.kind === 'child')!;
    expect(festiveParty([...parties[0], child], EVE).every((c) => c === null)).toBe(true);
  });
  it('čarodějnice 30. dubna jsou ženy a děti, v parku častěji', () => {
    const share = (bonfire: boolean) => people.filter((p) => { const [c] = festiveParty([p], { month: 4, day: 30, hour: 18, bonfire }); if (c) { expect(c).toBe('witch'); expect(p.female || p.kind === 'child').toBe(true); } return c; }).length / people.length;
    expect(share(false)).toBeGreaterThan(0.004); expect(share(false)).toBeLessThan(0.03);
    expect(share(true)).toBeGreaterThan(share(false) * 3);
    expect(atBonfire(...toLocal(50.0838, 14.4077))).toBe(true); expect(atBonfire(0, 0)).toBe(false);
    expect(festiveParty([people[0]], { month: 5, day: 1, hour: 18, bonfire: true })).toEqual([null]);
  });
  it.each([0, 100, 200, 300])('maska má svou barvu a pokrývku v každém počasí, tvář a tělo zůstávají, od osoby %i', start => {
    for (const p of people.slice(start, start + 100)) for (const c of ['mikulas', 'angel', 'devil', 'witch'] as const) for (const temp of [-8, 3, 16, 27]) {
      const w = { temp, month: temp < 0 ? 12 : temp > 20 ? 7 : 4 }, look = generatePerson(p.seed, w, undefined, 'local', c), plain = generatePerson(p.seed, w);
      expect(look.body).toBe(plain.body);
      expect(look.palette[PART.SKIN]).toBe(plain.palette[PART.SKIN]);
      if (!fits(c, p.kind, p.female)) { expect(look).toEqual({ ...plain }); continue; }
      const own = COSTUME_LOOKS[c];
      expect(look.wear).toMatchObject({ costume: c, head: own.head, occasion: c });
      expect(own.top).toContain(look.palette[PART.TOP]);
      expect(look.palette[PART.SLEEVE]).toBe(look.palette[PART.TOP]);
      expect(look.palette[PART.ACCENT]).toBe(own.cap);
      if (c === 'devil') { expect(look.palette[PART.SPARE]).toBe(HORN); expect(look.palette[PART.DETAIL]).toBe(SOOT); }
      if (c === 'mikulas') expect(look.palette[PART.SPARE]).toBe(GOLD);
      if (c === 'mikulas') expect(look.cut).toBe(CUT.COAT_MITRE);
      if (c === 'witch' && p.female) expect(cutParts(look.cut).tall).toBe('witch');
      expect(distinguishNeighbours(look, 0, 0, [{ x: 1, z: 0, look }])).toBe(look);
    }
  });
  it('na školním výletě mají vestu jen děti a rukávy zůstávají jejich', () => {
    for (const p of people.slice(0, 600)) {
      const look = generatePerson(p.seed, { temp: 9, month: 5 }, undefined, 'local', 'school');
      if (p.kind !== 'child') { expect(look.wear?.vest).toBeUndefined(); continue; }
      expect(look.palette[PART.TOP]).toBe(SCHOOL_VEST);
      expect(look.palette[PART.SLEEVE]).not.toBe(SCHOOL_VEST);
      expect(tradeGear(look.wear)).toEqual({ hivis: 'vest' });
    }
  });
});
