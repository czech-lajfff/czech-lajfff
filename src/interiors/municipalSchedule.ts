// Pražský místní čas v minutách od půlnoci. Zdroj a rozsah snímku: docs/visuals/obecni-dum-interier.md.
type Day = { y: number; m: number; d: number };
type TourLanguage = 'cs' | 'en' | 'fr';
type Tour = readonly [minute: number, language: TourLanguage];
export const MUNICIPAL_DESK = { open: 600, close: 1140 } as const;
export const MUNICIPAL_FARES = { adult: 320, reduced: 270, family: 660 } as const;

const december2026: Readonly<Record<number, readonly Tour[]>> = {
  10: [[660, 'en'], [795, 'en'], [840, 'cs']],
  11: [[780, 'en'], [840, 'en'], [900, 'cs'], [960, 'fr']],
  12: [[720, 'en'], [750, 'fr'], [780, 'en'], [810, 'en'], [840, 'cs']],
  13: [[660, 'en']],
  14: [[810, 'en'], [840, 'en'], [900, 'cs']],
  15: [],
  16: [[810, 'cs'], [840, 'en'], [900, 'en']],
  17: [[720, 'en'], [780, 'en'], [840, 'cs'], [900, 'fr']],
  18: [],
  19: [[720, 'en'], [780, 'en'], [840, 'cs'], [930, 'fr']],
  20: [[720, 'en'], [780, 'en'], [870, 'en'], [900, 'fr'], [960, 'cs']],
  21: [],
  22: [[660, 'en'], [690, 'fr'], [720, 'en']],
  23: [[840, 'en'], [900, 'en']],
};
// Mimo zveřejněný snímek termíny nejsou známé. Jen model pro volnou hru, ne údaje provozovatele.
const model: readonly Tour[] = [[720, 'en'], [840, 'cs']];
export function municipalStatus(day: Day, seconds: number, live: boolean) {
  const snapshot = day.y === 2026 && day.m === 12 ? december2026[day.d] : undefined;
  const minute = seconds / 60;
  const desk = minute >= MUNICIPAL_DESK.open && minute < MUNICIPAL_DESK.close;
  const next = (snapshot ?? (live ? [] : model)).find(([start]) => minute <= start);
  return {
    desk, next,
    source: snapshot !== undefined ? 'snapshot' : live ? 'unknown' : 'model',
  } as const;
}
