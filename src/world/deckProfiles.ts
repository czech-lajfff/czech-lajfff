import { Polyline } from '../core/util';

// Osa pokračuje po navazující cestě, pokud DMR v místě konce OSM ještě
// sleduje spodní vozovku. Souřadnice jsou v pořadí osy bez společného bodu.
export type DeckProfile = {
  before?: readonly number[];
  after?: readonly number[];
  // Na každý vrchol celé osy jedna kóta. null = terén, undefined = obecný profil.
  heights: readonly (number | null | undefined)[];
};

const profiles = new Map<number, DeckProfile>([
  // Strakonická pod Barrandovským mostem
  // DTM Praha DI 500143, 1000414301421 a 1000414291346. Rozplet má
  // společnou kótu. Po osách 910866524, 26226913 a 911301594 zpět na násep.
  [4087937, { after: [-1060.7, 5209.5, -1058.6, 5194.8, -1053.5, 5174.2, -1046.25, 5154.3],
    heights: [15.8, 15.6, 15.4, 14.7, 13.9, 13.1, null] }],
  [26167731, { after: [-1071.7, 5222.7, -1073, 5206.4, -1073.9, 5183.7],
    heights: [15.8, 15.7, 15.6, 14.9, 14.5, null] }],
  [983827589, { heights: [14.2, 14.95, 15.8] }],
  [73227632, { heights: [undefined, undefined, undefined, 11.5, 12.7, 14.2] }],
  // Souběžná lávka se vrací na chodník 26226914.
  [26226905, { after: [-1051.6, 5190.9, -1048.4, 5177.5, -1045.6, 5168.1, -1044.2, 5164.4, -1041.6, 5157.75, -1039, 5151.1, -1030.2, 5131.2],
    heights: [undefined, 11.6, 11.52, 11.38, 11.1, 10.76, 12.2, 14.4, 15.8, 15.7,
      15.6, 15.4, 15.2, 14.2, 13.5, 13, 12.94, 12.58, 12.15, null] }],
  // Protější pás 1000414299897 nad západním okrajem spodní silnice.
  [26226911, { before: [-1086.1, 5208.6, -1084.8, 5222.3], heights: [null, 15.5, 15.9, 15.7, 14.3, 12.6, 9.1] }],

  // Jižní spojka
  // DTM Praha DI 500119, 1000414289938 a 1000414292089.
  [1327889510, { before: [3439.6, 5237.15], heights: [null, 69.35, 69.62, 69.65] }],
  [4916752, { after: [3528, 5270.16], heights: [69.65, 69.7, null] }],
  [363547069, { after: [3520.3, 5277.2, 3525.3, 5280.5], heights: [69.65, 69.7, 69.9, null] }],
  // Protisměr 1000414292190 na stejném křížení.
  [32863450, { before: [3532, 5259.9], after: [3441.2, 5225.6],
    heights: [null, 69.6, 69.7, 69.67, 69.58, 69.15, null] }],

  // Dobříšská leží v zářezu. DMR na vozovce 4,0–5,2 m, předmostí
  // pokračují po 1060260285 a 27792989. Odhad pro desku tlustou 1,4 m.
  [27792986, {
    before: [-811.1, 4306],
    after: [-841.4, 4373.2, -841, 4380.8, -838.9, 4408.1],
    heights: [null, 11.6, 11.8, 11.8, 11.5, 11, 10.5, 10, 9.6, null],
  }],

  // Lávka Spořilov–Roztyly. Nad 5. května (DMR 72,2–72,4 m)
  // odhadujeme 4,8 m pod deskou. Na jihu dál klesá po spirále
  // 23687977 a navazující cyklostezce 491566180.
  [23022970, { before: [3745.3, 5272.8], heights: [null, 78.9, 78.6] }],
  [23687977, {
    after: [3741.9, 5328.8, 3739.4, 5328.6, 3737, 5328.7, 3734.6, 5329.5,
      3732.5, 5330.8, 3730.6, 5332.6, 3729.3, 5334.6, 3728.4, 5336.9,
      3727.9, 5339.3, 3727.2, 5346.6, 3726.8, 5352.4],
    heights: [78.6, 78.36, 78.14, 77.93, 77.73, 77.51, 77.31, 77.1, 76.91,
      76.71, 76.51, 76.25, 76.01, 75.75, 75.5, 75.25, 74.94, 74.7, 74.45,
      74.2, 73.95, 73.69, 73.42, 73.17, 72.91, 72.66, 71.9, null],
  }],
]);

export function profiledAxis(id: number, axis: ArrayLike<number>) {
  const profile = profiles.get(id);
  if (!profile) return;
  const { before = [], after = [], heights } = profile;
  if (before.length + axis.length + after.length !== 2 * heights.length) return;
  return [...before, ...Array.from(axis), ...after];
}

export function applyDeckProfile(id: number, heights: number[], ground: number[]) {
  const profile = profiles.get(id);
  if (!profile || profile.heights.length !== heights.length) return;
  profile.heights.forEach((y, i) => {
    if (y !== undefined) heights[i] = y ?? ground[i];
  });
}

// Pokračování lávky 26226905 je v OSM samostatná cyklostezka 26226914
// široká 2,5 m. Na jejím začátku leží terén o šest metrů níž.
const cycleApproach = new Polyline([-1054, 5207.9, ...profiles.get(26226905)!.after!]);
export function onStrakonickaCycleApproach(x: number, z: number, halfWidth = 1.25) {
  return x > -1056 && x < -1028 && z > 5129 && z < 5210 && cycleApproach.project(x, z).d <= halfWidth;
}

// OSM 491566180 pokračuje ve spirále 23687977 pod horním ramenem
// lávky. V místě křížení je třeba vybrat nižší desku, nikoli zem pod ní.
const sporilov = profiles.get(23687977)!;
const spiralExit = new Polyline([3744.1, 5329.3, ...sporilov.after!]);
const spiralTop = sporilov.heights[sporilov.heights.length - 1 - sporilov.after!.length / 2]!;
export function sporilovExitHint(x: number, z: number) {
  if (x > 3725 && x < 3746 && z > 5327 && z < 5354 && spiralExit.project(x, z).d <= 1.25) return spiralTop;
}
