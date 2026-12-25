import { bareCrown } from '../people/features';
import type { PersonLook } from '../people/generator';
import { BODIES } from '../people/archetypes';
import { PART } from '../people/rig';

export type ClothingColour = 'black' | 'white' | 'grey' | 'red' | 'orange' | 'yellow' | 'green' | 'blue' | 'purple' | 'pink' | 'brown' | 'beige';
export type PersonAge = 'child' | 'adult' | 'senior';
export type PersonGender = 'man' | 'woman';

/** Viditelný popis je odvozený ze stejného vzhledu, který už vykresluje dav. */
export interface PolicePersonDescription {
  age: PersonAge;
  gender: PersonGender;
  hair: string;
  hairColour: ClothingColour | null;
  top: PersonLook['outfit']['top'] | null;
  topColour: ClothingColour | null;
  bottom: PersonLook['outfit']['bottom'];
  bottomColour: ClothingColour;
}

/** Minimální průřez chodcem potřebný k výběru osoby; žádné závislosti na Three.js ani DOM. */
export interface SearchablePerson {
  x: number;
  z: number;
  look: PersonLook;
  dog?: unknown;
  xing?: unknown;
  talkLeft?: number;
  favourStep?: unknown;
}

const MIN_DISTANCE = 12;
const MAX_DISTANCE = 150;
/** Stejný dosah platí pro nabídku i samotné oslovení, aby dialog nezmizel po zrušení. */
export const POLICE_SEARCH_CONTACT_RANGE = 5;

export function canContactSearchPerson(distance: number): boolean {
  return Number.isFinite(distance) && distance >= 0 && distance < POLICE_SEARCH_CONTACT_RANGE;
}

/** Jméno barvy určené z palety postavy, nikoli z náhodného textového štítku. */
export function clothingColour(rgb: number): ClothingColour {
  const r = ((rgb >>> 16) & 255) / 255;
  const g = ((rgb >>> 8) & 255) / 255;
  const b = (rgb & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), delta = max - min;
  const light = (max + min) / 2;
  const saturation = delta === 0 ? 0 : delta / (1 - Math.abs(2 * light - 1));
  if (saturation < 0.17) return light < 0.22 ? 'black' : light > 0.88 ? 'white' : 'grey';

  let hue: number;
  if (max === r) hue = 60 * (((g - b) / delta) % 6);
  else if (max === g) hue = 60 * ((b - r) / delta + 2);
  else hue = 60 * ((r - g) / delta + 4);
  if (hue < 0) hue += 360;

  if (hue < 15 || hue >= 345) return 'red';
  if (hue < 38) return light < 0.53 ? 'brown' : 'orange';
  if (hue < 65) return light < 0.48 ? 'brown' : saturation < 0.48 && light > 0.58 ? 'beige' : 'yellow';
  if (hue < 175) return 'green';
  if (hue < 255) return 'blue';
  if (hue < 300) return 'purple';
  return 'pink';
}

export function describePerson(look: PersonLook): PolicePersonDescription {
  const body = BODIES[look.body];
  const bald = bareCrown(look.arch, look.scale, look.palette);
  const onePiece = look.outfit.bottom === 'dress';
  return {
    age: body.kind,
    gender: body.female ? 'woman' : 'man',
    hair: bald ? 'bald' : body.hair,
    hairColour: bald ? null : clothingColour(look.palette[PART.HAIR]),
    top: onePiece ? null : look.outfit.top,
    topColour: onePiece ? null : clothingColour(look.palette[PART.TOP]),
    bottom: look.outfit.bottom,
    bottomColour: clothingColour(look.palette[PART.BOTTOM]),
  };
}

export function matchesDescription(description: PolicePersonDescription, look: PersonLook): boolean {
  const other = describePerson(look);
  return description.age === other.age && description.gender === other.gender && description.hair === other.hair &&
    description.hairColour === other.hairColour && description.top === other.top && description.topColour === other.topColour &&
    description.bottom === other.bottom && description.bottomColour === other.bottomColour;
}

function descriptionKey(description: PolicePersonDescription): string {
  return [description.age, description.gender, description.hair, description.hairColour, description.top, description.topColour,
    description.bottom, description.bottomColour].join('|');
}

/** Vybere pouze osobu s jednoznačným popisem v okolním davu; dítě ani zvíře se jako hledaná osoba nevybere. */
export function chooseSearchPerson<T extends SearchablePerson>(
  people: readonly T[], origin: { x: number; z: number }, seed: number,
): T | null {
  const eligible = people.filter(person => {
    const body = BODIES[person.look.body];
    const d = Math.hypot(person.x - origin.x, person.z - origin.z);
    return !!body && body.kind !== 'child' && !person.dog && !person.xing && !person.favourStep &&
      !(person.talkLeft && person.talkLeft > 0) && d >= MIN_DISTANCE && d <= MAX_DISTANCE;
  });
  if (!eligible.length) return null;

  const counts = new Map<string, number>();
  for (const person of eligible) {
    const key = descriptionKey(describePerson(person.look));
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const unique = eligible.filter(person => counts.get(descriptionKey(describePerson(person.look))) === 1);
  if (!unique.length) return null;
  const random = (Math.imul(seed >>> 0, 1664525) + 1013904223) >>> 0;
  return unique[random % unique.length];
}
