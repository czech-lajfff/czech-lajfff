import type { PersonLook } from '../../../src/people/generator';
export function sportySwimmer(parts: {
  generatePerson: typeof import('../../../src/people/generator').generatePerson;
  personFeatures: typeof import('../../../src/people/features').personFeatures;
  BODIES: typeof import('../../../src/people/archetypes').BODIES;
  PART: typeof import('../../../src/people/rig').PART;
}, color?: number): PersonLook;
export function castSwimmer(g: unknown, id: number, at?: number, high?: number): Promise<void>;
export function pickSwimmer(g: unknown, view?: { side?: number; ahead?: number; time?: number }): Promise<{ x: number; z: number; heading: number; id: number } | undefined>;
