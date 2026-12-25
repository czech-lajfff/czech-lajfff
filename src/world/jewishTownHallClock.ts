/** Jewish clock hand angles: zero is twelve o'clock; positive angles rotate counter-clockwise. */
export interface JewishClockAngles { hour: number; minute: number }

export function jewishClockAngles(hours: number): JewishClockAngles {
  const h = ((hours % 12) + 12) % 12;
  const fraction = ((hours % 1) + 1) % 1;
  return {
    // `h` already includes the fractional hour (e.g. 3.5 for 3:30).
    hour: h * Math.PI / 6,
    minute: fraction * Math.PI * 2,
  };
}

/** Local centre of each numeral, with 12 at the top; Hebrew digits progress counter-clockwise. */
export function jewishClockNumeralPositions(radius: number, hebrew: boolean): readonly [number, number][] {
  return Array.from({ length: 12 }, (_, i) => {
    const a = (hebrew ? -1 : 1) * i * Math.PI * 2 / 12;
    return [Math.sin(a) * radius * 0.71, Math.cos(a) * radius * 0.71] as [number, number];
  });
}

type HebrewStroke = readonly [number, number, number, number];
/** písmena jako tahy [x0, y0, x1, y1] v metrech pro ciferník poloměru 0,9 m */
export const HEBREW_STROKES: Record<string, readonly HebrewStroke[]> = {
  aleph: [[-0.09, 0.12, 0.09, -0.12], [0.01, 0.02, 0.08, 0.12], [-0.08, -0.12, -0.03, 0.04]],
  bet: [[-0.08, 0.11, 0.07, 0.11], [0.07, 0.11, 0.07, -0.11], [-0.09, -0.11, 0.1, -0.11]],
  gimel: [[-0.03, 0.11, 0.05, 0.11], [0.05, 0.11, 0.06, -0.12], [0.05, -0.04, -0.06, -0.12]],
  dalet: [[-0.09, 0.11, 0.09, 0.11], [0.06, 0.11, 0.06, -0.12]],
  he: [[-0.09, 0.11, 0.08, 0.11], [0.08, 0.11, 0.08, -0.12], [-0.07, 0.03, -0.07, -0.12]],
  vav: [[-0.02, 0.11, 0.04, 0.11], [0.04, 0.12, 0.04, -0.12]],
  zayin: [[-0.05, 0.11, 0.06, 0.11], [0.01, 0.11, 0.0, -0.12]],
  chet: [[-0.07, 0.11, -0.07, -0.12], [0.08, 0.11, 0.08, -0.12], [-0.09, 0.11, 0.09, 0.11]],
  tet: [[-0.08, 0.12, -0.08, -0.11], [-0.08, -0.11, 0.08, -0.11], [0.08, -0.11, 0.08, 0.1], [0.08, 0.1, -0.01, 0.07]],
  yod: [[-0.03, 0.11, 0.04, 0.11], [0.04, 0.12, 0.03, 0.01]],
};
/** Hodiny 12, 1, 2 … 11 proti směru hodinových ručiček: vlevo od dvanáctky je alef (1), vpravo jod-alef (11), jako na fotografiích. */
export const HEBREW_CLOCK_NUMERALS: readonly (readonly string[])[] = [
  ['yod', 'bet'], ['aleph'], ['bet'], ['gimel'], ['dalet'], ['he'],
  ['vav'], ['zayin'], ['chet'], ['tet'], ['yod'], ['yod', 'aleph'],
];
