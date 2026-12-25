import { describe, expect, it } from 'vitest';
import { generatePerson, type PersonLook } from '../../src/people/generator';
import { PART } from '../../src/people/rig';
import {
  canContactSearchPerson, chooseSearchPerson, POLICE_SEARCH_CONTACT_RANGE, type SearchablePerson,
} from '../../src/missions/policeSearchLogic';

function look(body: number, topColour: number): PersonLook {
  const result = generatePerson(body + 11, { temp: 18 }, 'adult');
  result.body = body;
  result.palette[PART.HAIR] = 0x3b2f2a;
  result.palette[PART.TOP] = topColour;
  result.palette[PART.BOTTOM] = 0x242424;
  result.outfit = { top: 'jacket', bottom: 'trousers', winter: false };
  return result;
}

const person = (x: number, z: number, body: number, topColour: number): SearchablePerson => ({
  x, z, look: look(body, topColour),
});
const blue = (x: number, z = 0) => person(x, z, 0, 0x2f6fb0);
const redWoman = (x: number, z = 0) => person(x, z, 2, 0xc8352e);

describe('policeSearchLogic dosah a výběr', () => {
  it('kontaktní dosah je 5 m: nula projde, přesně 5 m a neplatné vzdálenosti ne', () => {
    expect(POLICE_SEARCH_CONTACT_RANGE).toBe(5);
    expect(canContactSearchPerson(0)).toBe(true);
    expect(canContactSearchPerson(-0)).toBe(true);
    expect(canContactSearchPerson(4.999999)).toBe(true);
    expect(canContactSearchPerson(5)).toBe(false);
    expect(canContactSearchPerson(Number.POSITIVE_INFINITY)).toBe(false);
    expect(canContactSearchPerson(Number.NEGATIVE_INFINITY)).toBe(false);
  });

  it('osoba přesně na vnitřní hranici 12 m je způsobilá, těsně uvnitř ní ne', () => {
    const atBoundary = blue(12);
    expect(chooseSearchPerson([atBoundary], { x: 0, z: 0 }, 3)).toBe(atBoundary);
    expect(chooseSearchPerson([blue(11.999)], { x: 0, z: 0 }, 3)).toBeNull();
    const diagonal = blue(0, -12);
    expect(chooseSearchPerson([diagonal], { x: 0, z: 0 }, 3)).toBe(diagonal);
  });

  it('osoba přesně na vnější hranici 150 m je způsobilá, těsně za ní ne', () => {
    const atBoundary = blue(150);
    expect(chooseSearchPerson([atBoundary], { x: 0, z: 0 }, 3)).toBe(atBoundary);
    expect(chooseSearchPerson([blue(150.001)], { x: 0, z: 0 }, 3)).toBeNull();
    const diagonal = blue(0, -150);
    expect(chooseSearchPerson([diagonal], { x: 0, z: 0 }, 3)).toBe(diagonal);
  });

  it('semínko rozhoduje mezi dvěma jednoznačnými popisy opakovatelně', () => {
    const first = blue(30);
    const second = redWoman(40);
    const people = [first, second];
    // LCG ze semínka: 0 -> lichý součet (druhý), 1 -> sudý součet (první) při dvou kandidátech.
    expect(chooseSearchPerson(people, { x: 0, z: 0 }, 0)).toBe(second);
    expect(chooseSearchPerson(people, { x: 0, z: 0 }, 1)).toBe(first);
    expect(chooseSearchPerson(people, { x: 0, z: 0 }, 0)).toBe(second);
  });

  it('duplicitní popis na hranicích dosahu se dál přeskakuje a zbývá jediná jednoznačná osoba', () => {
    const nearDuplicate = blue(12);
    const farDuplicate = blue(150);
    const distinct = redWoman(60);
    for (const seed of [0, 1, 2, 42, 999]) {
      expect(chooseSearchPerson([nearDuplicate, farDuplicate, distinct], { x: 0, z: 0 }, seed)).toBe(distinct);
    }
    expect(chooseSearchPerson([nearDuplicate, farDuplicate], { x: 0, z: 0 }, 0)).toBeNull();
  });
});
