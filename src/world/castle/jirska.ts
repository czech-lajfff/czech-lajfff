// Jiřská od západu. Členění mříží a výška zdi jsou odhady podle snímku
// https://commons.wikimedia.org/wiki/File:Praha%2C_Ji%C5%99sk%C3%A1_-_panoramio_%2816%29.jpg
import type { Block, P2, Plate } from './castlePlan';

// Rohy OSM 1568419041 a 26426933 v rámci Hradu. Dlažba klesá od 67,23 k 66,71 m.
const a: P2 = [233.36, -2.557], b: P2 = [245.76, -6.545];
const angle = Math.atan2(b[1]-a[1], b[0]-a[0]);
const width = Math.hypot(b[1]-a[1], b[0]-a[0]) + .12;
const center: P2 = [(a[0]+b[0])/2 + .24*Math.sin(angle), (a[1]+b[1])/2 - .24*Math.cos(angle)];
const wall = { c: center, w: width, a: angle };
export const gardenWall: Block[] = [
  { ...wall, d: .48, y0: 65, y1: 68.88, color: '#736856' },
  { ...wall, d: .64, y0: 68.88, y1: 69.05, color: '#c0ae94' },
];
/** Nízké kovové zábradlí nad korunou zdi (bez vlivu na kolizi `gardenWall`). */
export const gardenRailing: Block[] = [
  { ...wall, d: .04, y0: 69.24, y1: 69.28, color: '#2d2c2b' },
  { ...wall, d: .06, y0: 69.44, y1: 69.50, color: '#2d2c2b' },
  ...[-0.45, -0.225, 0, 0.225, 0.45].map((t): Block => ({
    c: [center[0] + t * width * Math.cos(angle), center[1] + t * width * Math.sin(angle)],
    w: .06, d: .06, a: angle, y0: 69.05, y1: 69.44, color: '#2d2c2b',
  })),
];
/** Tis za západní částí kamenné zdi v rámci světa (u = 235,71, v = −5,89, 2,45 m od spojnice rohů), bez nového modelu. */
export const JIRSKA_YEW = [-1281.47, -443.54] as const;
/** Rezerva pro `room` v `planting.ts`: poloměr koruny je nejvýš `room - 0,15 = 1,65 m` (< 1,89 m k zahradnímu líci koruny zdi). */
export const JIRSKA_YEW_ROOM = 1.8;
/** Úseky Jiřské, na nichž jsou mříže `windowGrilles()`. */
export const STREET_GRILLED = new Set([3, 4]);

// Kvádry na uličním líci, pod nimi prosvítá ve spárách samotná zeď.
export function stoneCourses(): Plate[] {
  const stones: Plate[] = [], colors = ['#96856e', '#a3937c', '#9c8b73', '#938573', '#a59983'];
  for (let row=0; row<6; row++) {
    const top = 68.87 - row*.42, low = top-.404;
    for (let i=0; i<12+row%2; i++) {
      const x = (i-row%2*.5)*width/12;
      const l = Math.max(0,x)-width/2+.009, r = Math.min(width,x+width/12)-width/2-.009;
      stones.push({ c: center, a: angle, z1: .26, color: colors[(i*3+row*2)%colors.length],
        pts: [[l,low],[r,low],[r,top],[l,top]] });
    }
  }
  return stones;
}

// Východ → západ, stejně jako stěna Ústavu. Rozteč je shodná s osami v castleMesh.
export const street: P2[] = [[301.4, 1.8], [289, .7], [261, 1.5], [251, 2.4], [222, 9.3], [195, 17.3], [154, 20.7], [147.5, 22.5]];
export const streetAxes = [4, 8, 3, 9, 9, 12, 2];

export function windowGrilles(): Plate[] {
  const plates: Plate[] = [];
  for (const i of STREET_GRILLED) {
    const [x,z] = street[i], dx = street[i+1][0]-x, dz = street[i+1][1]-z;
    const a = Math.atan2(dz,dx), n = streetAxes[i];
    for (let j=0; j<n; j++) {
      const t = (j+.5)/n, c: P2 = [x+t*dx,z+t*dz];
      const strip = (l: number, r: number, y: number, top: number, z1: number) =>
        plates.push({ c, a, z1, color: '#282727', pts: [[l,y],[r,y],[r,top],[l,top]] });
      for (let k=-3; k<=3; k++) strip(k*.19-.021,k*.19+.021,70.43,72.97,.085);
      for (const y of [70.5,71.25,72.15,72.9]) strip(-.66,.66,y-.03,y+.03,.105);
    }
  }
  return plates;
}
