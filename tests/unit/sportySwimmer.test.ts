import { expect, it } from 'vitest';
import { BODIES } from '../../src/people/archetypes';
import { personFeatures } from '../../src/people/features';
import { generatePerson } from '../../src/people/generator';
import { PART } from '../../src/people/rig';
import { sportySwimmer } from '../dev/lib/swimmer.mjs';

it('plavkyně do záběru je dospělá, v jednodílných plavkách, se staženými vlasy a pokaždé tatáž', () => {
  const pick = () => sportySwimmer({ generatePerson, personFeatures, BODIES, PART }), p = pick(), { hair, face } = personFeatures(p.arch, p.scale, p.palette, p.wear);
  expect(BODIES[p.body]).toMatchObject({ kind: 'adult', female: true });
  expect(p.wear?.swim?.style).toBe('onepiece');
  expect(['bun', 'ponytail']).toContain(hair);
  expect(face.glasses).toBeNull();
  expect(pick()).toEqual(p);
});
