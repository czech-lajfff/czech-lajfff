// Násobky dosavadního teplého nasvícení, ne barvy kamene ani nové zdroje světla.
export const THEATRE_NIGHT_GAIN = {
  stone: 0.54,
  attic: 0.95,
  cornice: 1.55,
  crown: 2.05,
  triga: 1.65,
} as const;

export type TheatreNightPart = keyof typeof THEATRE_NIGHT_GAIN;

/**
 * Značka celého dílu v existujícím RGB dávky: R < 0 tlumí kámen, B < 0 značí římsu,
 * obě znaménka značí korunu. Záporné G rozlišuje atiku (současně R < 0) a trigy.
 * Nepřidává atribut ani materiál. Kódují se jen kladné
 * kanály palety divadla; shader vrátí jejich absolutní hodnotu ještě před interpolací.
 */
export function packTheatreNight(
  { r, g, b }: { r: number; g: number; b: number },
  part?: TheatreNightPart,
): [number, number, number] {
  return [
    part === 'stone' || part === 'crown' || part === 'attic' ? -r : r,
    part === 'attic' || part === 'triga' ? -g : g,
    part === 'cornice' || part === 'crown' ? -b : b,
  ];
}

const { stone, cornice, crown, attic, triga } = THEATRE_NIGHT_GAIN;
/** Běžná (neznačená) památka zachová vFlood beze změny. */
export const THEATRE_NIGHT_GLSL = `
  // Záporná intenzita vyhrazuje chladnější akcent pro bronz na pylonech.
  if (color.g < 0.0) vFlood *= color.r < 0.0 ? ${attic.toFixed(2)} : -${triga.toFixed(2)};
  else if (color.b < 0.0) vFlood *= color.r < 0.0 ? ${crown.toFixed(2)} : ${cornice.toFixed(2)};
  else if (color.r < 0.0) vFlood *= ${stone.toFixed(2)};
`;
