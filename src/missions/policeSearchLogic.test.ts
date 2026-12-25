import { describe, expect, it } from 'vitest';
import { generatePerson, type PersonLook } from '../people/generator';
import { PART } from '../people/rig';
import {
  canContactSearchPerson, chooseSearchPerson, clothingColour, describePerson, matchesDescription, type SearchablePerson,
} from './policeSearchLogic';

function look(body: number, top: number, bottom = 0x242424): PersonLook {
  const result = generatePerson(body + 11, { temp: 18 }, 'adult');
  result.body = body;
  result.palette[PART.HAIR] = 0x3b2f2a;
  result.palette[PART.TOP] = top;
  result.palette[PART.BOTTOM] = bottom;
  result.outfit = { top: 'jacket', bottom: 'trousers', winter: false };
  return result;
}

const person = (x: number, seed: number, body = 0, top = 0x2f6fb0): SearchablePerson & { seed: number } => ({
  x, z: 0, seed, look: look(body, top),
});

describe('popis osoby pro policejní pátrání', () => {
  it('nabídka i rozhovor zůstávají dostupné ve stejném dosahu', () => {
    expect(canContactSearchPerson(4.99)).toBe(true);
    expect(canContactSearchPerson(5)).toBe(false);
    expect(canContactSearchPerson(-1)).toBe(false);
    expect(canContactSearchPerson(Number.NaN)).toBe(false);
  });

  it('přiřadí běžné barvy z palety oděvu do čitelných skupin', () => {
    expect(clothingColour(0x161616)).toBe('black');
    expect(clothingColour(0xf2f2f0)).toBe('white');
    expect(clothingColour(0x7f858a)).toBe('grey');
    expect(clothingColour(0xc8352e)).toBe('red');
    expect(clothingColour(0xe07a3a)).toBe('orange');
    expect(clothingColour(0xe8c547)).toBe('yellow');
    expect(clothingColour(0x3a8a4a)).toBe('green');
    expect(clothingColour(0x2f6fb0)).toBe('blue');
    expect(clothingColour(0x7a4a8c)).toBe('purple');
    expect(clothingColour(0xe89ab0)).toBe('pink');
    expect(clothingColour(0x6a4632)).toBe('brown');
    expect(clothingColour(0xd6c49a)).toBe('beige');
  });

  it('popis odpovídá stejnému archetypu, účesu a barvám vykresleným modelem', () => {
    const actual = look(2, 0x2f6fb0);
    const description = describePerson(actual);
    expect(description).toMatchObject({ age: 'adult', gender: 'woman', top: 'jacket', topColour: 'blue', bottom: 'trousers' });
    expect(matchesDescription(description, actual)).toBe(true);
    expect(matchesDescription(description, look(0, 0xc8352e))).toBe(false);
  });

  it('popíše šaty jako jeden kus a pleš nezamění za barvu vlasů', () => {
    const dress = look(2, 0xc8352e);
    dress.outfit = { top: 'shirt', bottom: 'dress', winter: false };
    dress.palette[PART.BOTTOM] = 0xc8352e;
    expect(describePerson(dress)).toMatchObject({ top: null, topColour: null, bottom: 'dress', bottomColour: 'red' });
    const bald = look(6, 0x2f6fb0);
    bald.palette[PART.SKIN] = bald.palette[PART.HAIR];
    expect(describePerson(bald)).toMatchObject({ age: 'senior', gender: 'man', hair: 'bald', hairColour: null });
  });

  it('nabídne jen osobu s jednoznačným popisem v dosahu a výsledek volby je opakovatelný', () => {
    const duplicate = person(40, 1, 0, 0x2f6fb0);
    const sameDescription = person(45, 2, 0, 0x2f6fb0);
    const distinct = person(55, 3, 2, 0xc8352e);
    const people = [duplicate, sameDescription, distinct];
    expect(chooseSearchPerson(people, { x: 0, z: 0 }, 17)).toBe(distinct);
    expect(chooseSearchPerson(people, { x: 0, z: 0 }, 17)).toBe(distinct);
    expect(chooseSearchPerson([duplicate, sameDescription], { x: 0, z: 0 }, 17)).toBeNull();
  });

  it('odmítne dítě, osobu se psem, na přechodu, v hovoru nebo mimo poslední známou oblast', () => {
    const candidates = [
      { ...person(35, 1, 4), dog: {} },
      { ...person(42, 2, 5), xing: {} },
      { ...person(49, 3, 0), talkLeft: 2 },
      { ...person(56, 4, 0), favourStep: () => {} },
      person(65, 7, 4),
      person(5, 5),
      person(170, 6),
    ];
    expect(chooseSearchPerson(candidates, { x: 0, z: 0 }, 1)).toBeNull();
  });
});
