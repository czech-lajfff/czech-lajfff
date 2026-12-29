/**
 * Krátké sjezdy, které v uzlu OSM navazují na mostovku, ale obecný výškový profil je tam posadil na zem
 * (schod 2 až 5 m). Jejich konec se zvedne na desku, která v uzlu už stojí. Stavějí se proto až po ostatních
 * úsecích. Hodnota: uzel, volitelně dosah v metrech od něj, kde začíná cesta pod sjezdem, a volitelně
 * délka plošiny v úrovni mostovky, než nájezd začne klesat. Dál se profil nemění, jinak by ji deska zahradila.
 */
export const DECK_JOINS = new Map<number, Join>([
  // Barrandovský most: Modřanská a pěšina pod sjezdy
  [26226904, [-964, 5478, 34]],
  // bez dosahu: prvních 35 m překrývá širší pruh 25925537 a kratší dorovnání pod ním nechávalo schod 1,5 m
  [4087937, [-1062, 5272]],
  [26226911, [-1061, 5315]],
  // Dienzenhoferovy sady: za 10 m už pod sjezdem kříží cestu 23093595.
  [172909891, [-864.2, 1345.7, 10]],
  // most Barikádníků: pod sjezdem a cyklostezkou vede cesta (a dál Povltavská)
  [209267110, [1723, -2968, 34]],
  [4595182, [1732, -2956]],
  [144072824, [1714, -2996, 11]],
  // noční průchod mapy (#1620): úseky, jejichž vlastní deska v uzlu ležela o 0,6 až 5,7 m níž než sousední
  [948515091, [1722.9, -2968.4, 34]],
  [33757189, [1732.4, -2955.6, 45]],
  [142378699, [-963.9, 5478.2, 45]],
  [26167731, [-1062.2, 5272.3]],
  // Jiráskův most, západní pěší sjezd: uzel leží na mostovce 9,10 m, obecný profil ho posadil na 3,96 m.
  // Prvních 11,2 m ještě kryje hlavní deska; nájezd proto klesá až za její hranou.
  [171671982, [-844.6, 1356.6, 26, 11.2]],
  // Smíchovský nájezd Jiráskova mostu k centru: OSM ho vede jako mostovku k uzlu v 9,10 m,
  // obecný profil ho ale posadil na terén a konec zůstal 3,5 m pod deskou.
  // Plošina drží výšku mostu přes krytou Nábřežní; kratší sjezd by překročil 12 %.
  [1112129284, [-857.3, 1354.9, 40, 12]],
  // Protisměrný nájezd z mostu k Dienzenhoferovým sadům: uzel drží 9,10 m, obecný profil spadl na 5,97 m.
  // Plošina 10 m ještě kryje Nábřežní. Kratší sjezd by ulici zahradil; zbylých asi 8 m proto klesá kolem 19 %.
  // Konec u ulice bere výšku obou rohů z vozovky pod nimi; čelo kratší než půl šířky se ořízne.
  [172909891, [-864.2, 1345.7, 40, 10]],
]);

/** uzel, dosah nájezdu a plošina v úrovni mostovky; bez plošiny klesá nájezd hned od uzlu */
export type Join = readonly [x: number, z: number, reach?: number, hold?: number];

/** konec lomené čáry `p` u uzlu spoje: 0 první, 1 poslední vrchol, jinak undefined */
function joinEnd(p: ArrayLike<number>, [x, z]: Join): 0 | 1 | undefined {
  const n = p.length / 2, a = Math.hypot(p[0] - x, p[1] - z), b = Math.hypot(p[2 * n - 2] - x, p[2 * n - 1] - z);
  return Math.min(a, b) > 2 ? undefined : a <= b ? 0 : 1;
}

/** vzdálenosti od začátku čáry, ve kterých musí mít profil vrchol: konec plošiny a dosah zvednutí */
export function joinBreak(p: ArrayLike<number>, length: number, join: Join): number[] {
  const end = joinEnd(p, join);
  if (end === undefined) return [];
  const at = (d: number) => end ? length - d : d;
  return [join[3], join[2]].filter((d): d is number => d !== undefined && d > 0 && d < length).map(at);
}

/** upraví výšky vrcholů `p` tak, aby konec u uzlu navázal na desku v tomto místě; `cum` = vzdálenosti po ose */
export function joinDeck(p: ArrayLike<number>, cum: number[], heights: number[], join: Join,
  deckAt: (x: number, z: number) => number | null): void {
  const n = heights.length, end = joinEnd(p, join), length = cum[n - 1];
  if (end === undefined || !length) return;
  const at = end ? n - 1 : 0, target = deckAt(p[2 * at], p[2 * at + 1]);
  if (target === null) return;
  const reach = Math.min(join[2] ?? length, length), hold = Math.min(join[3] ?? 0, reach);
  const from = cum.map((s) => Math.abs(s - cum[at]));
  // výška, na kterou zvednutí plynule dosedne
  let anchor = heights[n - 1 - at];
  for (let i = 1; i < n; i++) if ((from[i - 1] - reach) * (from[i] - reach) <= 0 && from[i] !== from[i - 1])
    anchor = heights[i - 1] + (heights[i] - heights[i - 1]) * (reach - from[i - 1]) / (from[i] - from[i - 1]);
  const span = Math.max(1e-6, reach - hold);
  for (let i = 0; i < n; i++) if (from[i] <= reach + 1e-6) {
    const t = from[i] <= hold ? 0 : (from[i] - hold) / span;
    heights[i] = Math.max(heights[i], target + (anchor - target) * t);
  }
}
