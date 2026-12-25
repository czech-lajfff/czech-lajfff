import { describe, expect, it } from 'vitest';
import { ARCHETYPES, BODIES, CUT, archetypeIndex, reducedArchetype } from '../../src/people/archetypes';

describe('méně geometrií postav bez multi_draw', () => {
  it('LOD0 beze změny', () => {
    for (let i = 0; i < ARCHETYPES.length; i++) expect(reducedArchetype(i, 0)).toBe(i);
  });
  it('LOD1: stejné tělo, střih podle třídy; nejvýš 3 geometrie na tělo', () => {
    for (let i = 0; i < ARCHETYPES.length; i++) {
      const r = reducedArchetype(i, 1);
      expect(ARCHETYPES[r].body).toBe(ARCHETYPES[i].body);
    }
    expect(new Set(ARCHETYPES.map((_, i) => reducedArchetype(i, 1))).size).toBeLessThanOrEqual(BODIES.length * 3);
    const woman = BODIES.findIndex((b) => b.id === 'woman');
    expect(reducedArchetype(archetypeIndex(woman, CUT.COAT_WINTER), 1)).toBe(archetypeIndex(woman, CUT.JACKET_WINTER));
    expect(reducedArchetype(archetypeIndex(woman, CUT.SKIRT), 1)).toBe(archetypeIndex(woman, CUT.CASUAL));
  });
  it('LOD2: muž, žena nebo dítě; zimní oblečení zůstane zimní', () => {
    const set = new Set(ARCHETYPES.map((_, i) => reducedArchetype(i, 2)));
    expect(set.size).toBeLessThanOrEqual(9);
    const senior = BODIES.findIndex((b) => b.id === 'senior-woman'), woman = BODIES.findIndex((b) => b.id === 'woman');
    expect(reducedArchetype(archetypeIndex(senior, CUT.COAT_WINTER), 2)).toBe(archetypeIndex(woman, CUT.JACKET_WINTER));
    const girl = BODIES.findIndex((b) => b.id === 'girl');
    expect(BODIES[ARCHETYPES[reducedArchetype(archetypeIndex(girl, CUT.SKIRT), 2)].body].kind).toBe('child');
  });
  it('klobouk zůstává jen zblízka, dál je z něj čepice téhož těla', () => {
    const senior = BODIES.findIndex((b) => b.hat);
    for (const cut of [CUT.JACKET_WINTER, CUT.COAT_WINTER, CUT.JACKET_CAP, CUT.COAT_CAP]) expect(reducedArchetype(archetypeIndex(senior, cut), 1)).toBe(archetypeIndex(senior, CUT.JACKET_CAP));
  });
});
