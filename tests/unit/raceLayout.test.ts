import { describe, expect, it } from 'vitest';
import { MEET_SITES } from '../../src/racing/raceMeet';
import { layoutMeet, MAX_PEOPLE } from '../../src/racing/raceLayout';
import { sanitizeSave } from '../../src/save/Save';
import { emptyRaceBook } from '../../src/racing/raceBook';

describe('rozmístění srazu', () => {
  it('auta se nepřekrývají, lidé nestojí v autech a vše je do 16 m', () => {
    for (const site of MEET_SITES) for (let seed = 1; seed < 40; seed++) {
      const l = layoutMeet({ site, from: 0, to: 4, cars: 6 + (seed % 5), seed: seed * 7919 });
      expect(l.people.length).toBeLessThanOrEqual(MAX_PEOPLE);
      l.cars.forEach((a, i) => l.cars.slice(i + 1).forEach((b) => expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(2.7)));
      for (const p of [...l.people, l.organiser]) {
        expect(Math.hypot(p.x - site.x, p.z - site.z)).toBeLessThan(16);
        for (const c of l.cars) {
          const dx = p.x - c.x, dz = p.z - c.z, along = Math.abs(dx * Math.sin(c.h) + dz * Math.cos(c.h)), side = Math.abs(dx * Math.cos(c.h) - dz * Math.sin(c.h));
          expect(along > 2.4 || side > 1).toBe(true);
        }
      }
      // čela do uličky
      for (const c of l.cars) expect((site.x - c.x) * Math.sin(c.h) + (site.z - c.z) * Math.cos(c.h)).toBeGreaterThan(4);
    }
  });
});

describe('uložení nočních závodů', () => {
  const def = { pos: [0, 0] as [number, number], heading: 0, money: 1500 }, base = { v: 9, pos: [1, 2], money: 100 };
  it('starý save zůstane bez závodů a člunový rekord se neztratí', () => {
    const old = sanitizeSave({ ...base, attractions: { raceBest: 88 } }, def)!;
    expect(old.streetRace).toBeUndefined();
    expect(old.attractions).toEqual({ raceBest: 88 });
  });
  it('pověst se načte, poškozená data se srovnají a rozjetý závod propadne', () => {
    const book = { ...emptyRaceBook(), rep: 40, starts: 5, wins: 3, known: true };
    expect(sanitizeSave({ ...base, streetRace: book }, def)!.streetRace).toEqual(book);
    expect(sanitizeSave({ ...base, streetRace: { ...book, open: { stake: 500 } } }, def)!.streetRace).toMatchObject({ rep: 35, open: null });
    expect(sanitizeSave({ ...base, streetRace: 'x' }, def)!.streetRace).toEqual(emptyRaceBook());
  });
});
