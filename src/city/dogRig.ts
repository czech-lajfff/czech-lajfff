// Typy psů a kostra podrobného psa. Společné pro hru i nástroj `tools/dogs/build-dogs.ts`, který z ní počítá síť.
import forms from '../data/dogForm.json';

export const DOG_TYPES = ['terrier', 'dachshund', 'mutt', 'retriever', 'shepherd'] as const;
export type DogType = (typeof DOG_TYPES)[number];
/** nohy: f/h = přední/zadní, l/r = −x/+x; každá má horní a dolní kost, nárt a tlapku */
export const DOG_BONES = [
  'chest', 'pelvis', 'neck', 'head', 'tailA', 'tailB',
  'flUpper', 'flLower', 'flMeta', 'flPaw', 'frUpper', 'frLower', 'frMeta', 'frPaw',
  'hlUpper', 'hlLower', 'hlMeta', 'hlPaw', 'hrUpper', 'hrLower', 'hrMeta', 'hrPaw',
] as const;
type V3 = readonly [number, number, number];
/** klidové klouby a rozměry typu (`src/data/dogForm.json`, počítá `tools/dogs/build-dogs.ts`) */
export interface DogForm {
  bones: readonly V3[]; eye: { at: V3; r: number }; nose: { at: V3; r: V3 }; collar: { at: V3; dir: V3; r: V3 };
  size: { deep: number; wide: number; belly: number; head: number; snout: number; neck: number; leg: number; ear: number; drop: boolean; tailR: number; tail: V3 };
}
export const dogForm = (type: DogType): DogForm => (forms as unknown as Record<DogType, DogForm>)[type];
