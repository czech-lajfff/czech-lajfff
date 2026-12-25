/** krok po trati a délka volného úseku, od kterého je jisté, že trať není na mostě ani pod ním (m) */
const STEP = 4, CLEAR = 12;

/**
 * Výška vozu, který se na trati právě objevil a nemá předchozí polohu. Na mostě nebo pod ním ji jediný bod neurčí,
 * proto se dohledá od nejbližšího volného místa trati před ním (jinak za ním) a sleduje se až k vozu.
 * Hodnota undefined: trať je celá na mostě nebo pod ním, případně v dohledaném úseku začíná tunel.
 */
export function arrivalHeight(
  track: { length: number; sample(s: number): [number, number, number] }, s: number,
  deckAt: (x: number, z: number) => number | null, floorAt: (x: number, z: number, near: number) => number,
  tunnel: (s: number) => boolean = () => false,
): number | undefined {
  const at = (q: number) => { const [x, z] = track.sample(q); return [x, z] as const; };
  if (deckAt(...at(s)) === null) return tunnel(s) ? undefined : floorAt(...at(s), Infinity);
  for (const way of [-1, 1]) {
    let clear = 0, q = s;
    while (clear < CLEAR) {
      q += way * STEP;
      if (q < 0 || q > track.length || tunnel(q)) break;
      clear = deckAt(...at(q)) === null ? clear + STEP : 0;
    }
    if (clear < CLEAR) continue;
    let y = floorAt(...at(q), Infinity);
    for (; way * (q - s) >= 0; q -= way * STEP) y = floorAt(...at(q), y + 3);
    return y;
  }
  return undefined;
}
