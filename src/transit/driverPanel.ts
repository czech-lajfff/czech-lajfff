/** Text, který se uvnitř nezalomí: „50/50 km/h“ nebo „skóre 100“ zůstane pohromadě. */
export const whole = (s: string): string => s.replace(/ /g, '\u00a0');

/**
 * Panel jízdy řidiče MHD v pevných řádcích: linka a směr, rychlost a omezení, příští zastávka. Prázdný řádek se vynechá.
 * Dlouhý řádek se zalomí nejdřív mezi údaji, tečka zůstane u předchozího; nové řádky kreslí `#hud-mission` (`pre-line`).
 */
export const panelRows = (...rows: string[][]): string => rows.filter(r => r.length).map(r => r.join('\u00a0· ')).join('\n');

/** Pokuty na jednom řádku: součet a v závorce důvody, u více důvodů i s částkami. `amount` = zápis částky. */
export function finesLine(total: number, fines: Iterable<[string, number]>, amount: (n: number) => string): string {
  const why = [...fines].filter(([, n]) => n >= 0.5)
    .map(([text, n]) => [text.charAt(0).toLowerCase() + text.slice(1).replace(/[.!]$/, ''), amount(Math.round(n))]);
  if (!why.length) return amount(total);
  return `${amount(total)} (${why.length === 1 ? why[0][0] : why.map(w => w.join('\u00a0')).join(', ')})`;
}
