import { preparedTest } from '../lib/preparedTest';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { crowdOrigin } from '../../src/city/crowdPlaces';
import { BODIES } from '../../src/people/archetypes';
import { generateDriver, generatePerson, generateWorker, HAIR_WEIGHTS, HAIR_YOUNG, SKIN_WEIGHTS, type CrowdOrigin } from '../../src/people/generator';
import { PART } from '../../src/people/rig';
import { professionalDriver } from '../../src/people/VehiclePeople';
import { CAR_BODIES } from '../../src/vehicles/carSpecs';

const N = 20_000, SKIN = [0xf3d2b8, 0xeac0a0, 0xd9a47c, 0xc08a62, 0x9a6845, 0x6e4a32];
const HAIR = HAIR_YOUNG;
const people = (origin: CrowdOrigin, seed = (i: number) => i) => Array.from({ length: N }, (_, i) => generatePerson(seed(i), { temp: 14 }, undefined, origin));
const tone = (l: { palette: number[] }) => SKIN.indexOf(l.palette[PART.SKIN]);
const share = <T>(a: readonly T[], f: (v: T) => boolean) => a.filter(f).length / a.length * 100;

describe('složení postav', () => {
  // různé řady semínek, jaké hra používá: po jedné, po kroku davu, vozů a kabin MHD
  it.each([['po jedné', (i: number) => i], ['dav', (i: number) => 5_000_000 + i * 7919], ['kabina', (i: number) => i * 8191], ['vozy', (i: number) => Math.imul(i, 0x9e3779b9) >>> 0]] as const)(
    'odstíny pleti odpovídají vahám: %s', (_, seed) => {
      for (const origin of ['local', 'centre'] as const) {
        const all = people(origin, seed);
        SKIN_WEIGHTS[origin].forEach((w, t) => expect(Math.abs(share(all, (l) => tone(l) === t) - w), `${origin} ${t}`).toBeLessThan(1.3));
        const darkest = share(all, (l) => tone(l) > 3), fourth = share(all, (l) => tone(l) === 3);
        if (origin === 'local') { expect(darkest).toBeGreaterThan(0.8); expect(darkest).toBeLessThan(1.7); expect(Math.abs(fourth - 4)).toBeLessThan(0.8); }
        else { expect(darkest).toBeGreaterThan(2.8); expect(darkest).toBeLessThan(4.2); expect(Math.abs(fourth - 8)).toBeLessThan(1); }
      }
    });
  it('váhy dávají 100 %, každý odstín se vyskytne', () => {
    for (const w of [...Object.values(SKIN_WEIGHTS), ...HAIR_WEIGHTS]) expect(w.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 9);
    expect(new Set(people('local').map(tone)).size).toBe(6);
  });
  it('vlasy: převažují hnědé a tmavě blond, zrzavé jsou vzácné, u tmavší pleti jsou tmavé', () => {
    const young = people('local').filter((l) => BODIES[l.body].kind !== 'senior'), hair = (l: { palette: number[] }) => HAIR.indexOf(l.palette[PART.HAIR]);
    expect(share(young, (l) => [2, 3, 4].includes(hair(l)))).toBeGreaterThan(60);
    const red = share(young, (l) => hair(l) === 7);
    expect(red).toBeGreaterThan(0.8); expect(red).toBeLessThan(3);
    for (const l of young) if (tone(l) > 2) { expect(hair(l)).toBeLessThan(3); expect(l.palette[PART.FACE]).not.toBe(0x26373a); }
  });
  it('pohlaví a věk odpovídají obyvatelům Prahy (ČSÚ: asi 51 % žen, 15 % dětí, 18 % nad 65 let)', () => {
    const all = people('local');
    expect(Math.abs(share(all, (l) => BODIES[l.body].female) - 51)).toBeLessThan(2);
    expect(Math.abs(share(all, (l) => BODIES[l.body].kind === 'child') - 15)).toBeLessThan(3);
    expect(Math.abs(share(all, (l) => BODIES[l.body].kind === 'senior') - 18)).toBeLessThan(4.5);
  });
  it.each([1, 31, 67, 701, 7919, 8191])('blízká semínka nedávají nápadně stejné skupiny, krok %i', step => {
    let same = 0, uniform = 0;
    const groups = 2000;
    for (let g = 0; g < groups; g++) {
      const group = Array.from({ length: 8 }, (_, i) => generatePerson(203 + g * 104_729 + i * step, { temp: 14 }));
      const looks = group.map((l) => `${l.palette[PART.SKIN]}:${l.palette[PART.HAIR]}`);
      if (new Set(looks).size < 4) uniform++;
      for (let i = 1; i < 8; i++) if (tone(group[i]) === tone(group[i - 1])) same++;
    }
    // nezávislé losy: shoda sousedů = součet čtverců vah
    const expected = SKIN_WEIGHTS.local.reduce((a, w) => a + (w / 100) ** 2, 0);
    expect(Math.abs(same / (groups * 7) - expected), `krok ${step}`).toBeLessThan(0.03);
    expect(uniform / groups, `krok ${step}`).toBeLessThan(0.02);
  });
  preparedTest('místo ani váhy nemění tělo, výšku, střih a barvy oblečení; při práci jsou jen dospělí', 4, function* () {
    const face = new Set<number>([PART.SKIN, PART.HAIR, PART.FACE]);
    for (let i = 0; i < 4000; i++) {
      if (i % 1000 === 0) yield;
      const a = generatePerson(i, { temp: i % 35 - 5 }), b = generatePerson(i, { temp: i % 35 - 5 }, undefined, 'centre');
      expect([b.arch, b.scale, b.outfit]).toEqual([a.arch, a.scale, a.outfit]);
      // bez čepice má jednoduchá postava na jejím místě vlasy
      a.palette.forEach((c, p) => { if (!face.has(p) && !(p === PART.ACCENT && c === a.palette[PART.HAIR]) && c !== a.palette[PART.SKIN]) expect(b.palette[p]).toBe(c); });
      const w = generateWorker(i, { temp: 14 }), base = generatePerson(i, { temp: 14 });
      expect(BODIES[w.body].kind).toBe('adult');
      if (BODIES[base.body].kind === 'adult') expect(w).toEqual(base);
    }
  });
  it('soukromá auta řídí dospělí i senioři, nikdy děti; služební vozy, taxi a dodávky jen dospělí v produktivním věku', () => {
    let seniors = 0;
    for (let i = 0; i < 4000; i++) {
      const d = generateDriver(i, { temp: 14 }), base = generatePerson(i, { temp: 14 });
      if (BODIES[base.body].kind === 'child') expect(BODIES[d.body].kind).toBe('adult');
      else expect(d).toEqual(base);
      if (BODIES[d.body].kind === 'senior') seniors++;
    }
    expect(seniors / 40).toBeGreaterThan(14); expect(seniors / 40).toBeLessThan(25);
    expect(CAR_BODIES.filter(professionalDriver).sort()).toEqual(['ambulance', 'fire', 'police', 'responseVan', 'taxi', 'van', 'wasteTruck']);
  });
  it('tělo a výška jsou u stejného semínka tytéž jako před osobním stylem', () => {
    // otisk z verze bez osobního stylu (adf00c226)
    const h = createHash('sha256');
    for (let i = 0; i < 5000; i++) {
      const l = generatePerson(i, { temp: i % 35 - 5 });
      h.update([l.body, l.scale.toFixed(9)].join());
    }
    expect(h.digest('hex').slice(0, 16)).toBe('7801f04038686dae');
  });
  it('hosté města převažují jen na Královské cestě v historickém jádru', () => {
    expect(crowdOrigin('Karlův most', true)).toBe('centre');
    expect(crowdOrigin('Staroměstské náměstí', true)).toBe('centre');
    expect(crowdOrigin('Karlova', false)).toBe('local');
    expect(crowdOrigin('Vinohradská', true)).toBe('local');
    expect(crowdOrigin(undefined, true)).toBe('local');
  });
});
