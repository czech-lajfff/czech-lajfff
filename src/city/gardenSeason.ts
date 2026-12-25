/** Sezóna venkovního posezení v parcích a před kavárnami: duben až říjen. */
export const gardenSeason = (d: Date): boolean => d.getMonth() >= 3 && d.getMonth() <= 9;
