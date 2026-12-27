import { pointInRing } from '../core/util';

// Říční hranice zahrady podle Ortofota ČR (ČÚZK, odečet 26. 12. 2026).
// Brána zůstává volná v ose OSM 1408122121. Dělení v z = −500 je šev dlaždic.
export const strakaFenceHeight = 2.05;
export function strakaFence(north: boolean, height: (x: number, z: number) => number) {
  const x = (z: number) => -605.5 - .64 * (z + 451.5) + Math.max(0, -500-z) * .014;
  const runs = north ? [[-544, -500]] : [[-500, -453.6], [-449.4, -364]];
  return runs.flatMap(([a,b]) => {
    const n = Math.round(Math.hypot(b-a,x(b)-x(a)) / 5.2);
    return Array.from({length:n}, (_,i) => {
      const az = a+(b-a)*i/n, bz = a+(b-a)*(i+1)/n;
      const ax = x(az), bx = x(bz);
      return {ax, az, bx, bz, ay:height(ax,az), by:height(bx,bz), last:i===n-1 && b!==-500};
    });
  });
}

// Nepravidelné skupiny u vody, mezi nimi průhledy na průčelí.
// [z, odstup od osy ulice, výška, druh]. Druhy jsou odhad podle korun.
export const strakaBankTrees = ([
  [-493, 8.7, 6.5, 'vrba'], [-485, 7, 1.6, 'ker'], [-482, 7.8, 2.3, 'ker'],
  [-471, 7.3, 1.8, 'ker'], [-469, 8, 1.3, 'ker'],
  [-462, 8.8, 10, 'javor'], [-456, 9.2, 12, 'lipa'],
  [-432, 9, 11, 'lipa'], [-427, 8.5, 9, 'javor'],
  [-404, 9.1, 15, 'dub'], [-397, 9.3, 17, 'lipa'], [-391, 8, 18, 'topol'],
  [-385, 9.2, 14, 'dub'], [-376, 9, 16, 'lipa'], [-369, 9.3, 15, 'dub'],
  // Koruny u mýtnice po obou stranách kamenné plochy.
  [-361, 8.6, 10, 'javor'], [-346, 8.5, 12, 'lipa'], [-342, 9.1, 10, 'javor'],
  [-329, 7.6, 10, 'lipa'], [-309, 11, 9, 'javor'],
] as const).map(([z,d,h,kind]) => ({
  x: -597.6 - .64 * (z + 445.8) + Math.hypot(1,.64) * d, z, h, kind,
  // Rezerva na okraj vozovky, pěší a lampy na nábřeží.
  room: d - 5,
}));

// Dvě řady po stranách brány. OSM a Ortofoto ČR (26. 12. 2026).
// Klíče v decimetrech odpovídají přesnosti dlaždic. Pět starších bodů
// leží v mezerách mezi korunami, kde už podle obou podkladů strom není.
const clippedRows = [
  [-575.5,-500.6], [-581.2,-492], [-586.8,-483.4], [-592.8,-474.4], [-599.7,-465.2], [-604.7,-457.4],
  [-611.7,-448.5], [-617,-440.5], [-623,-431.4], [-628.8,-422.6], [-634.5,-414], [-640.3,-405.2],
  [-584.6,-502.3], [-590.2,-493.9], [-596.4,-484.6], [-602.4,-475.6], [-608,-467.3],
  [-619.4,-449.5], [-625,-441.4], [-630.9,-432.8], [-637.2,-423.6], [-642.4,-416],
];
const gaps = [[-578.2,-496.4], [-587.2,-498.3], [-599.7,-479.7], [-595.8,-470.4], [-633.6,-428.8]];
const key = (x: number, z: number) => Math.round(x * 10) * 10000 + Math.round(z * 10);
const rowTrees = new Map(clippedRows.map(([x,z], i) => [key(x,z), 7.5 + (i * 7 % 11) * .1]));
for (const [x,z] of gaps) rowTrees.set(key(x,z), 0);

export function strakaRowHeight(x: number, z: number) {
  if (x >= -643 && x <= -575 && z >= -503 && z <= -405) return rowTrees.get(key(x,z));
}

// Ortofoto ČR (ČÚZK, 26. 12. 2026): obrys trávníků, záhonů a cest mezi
// křídly a dvojřadím. Vynechat pouze náhodnou výplň parku po zamíchání.
const parterre = [
  -706,-446.5, -622,-546, -599,-531, -576,-515,
  -592,-495, -648,-408.5, -685,-427,
];
export function inStrakaParterre(x: number, z: number): boolean {
  return x >= -706 && x <= -576 && z >= -546 && z <= -408.5 && pointInRing(x,z,parterre);
}

// Výška je odhad podle ortofota. Polohy i druhy z dlaždic zůstávají.
// Solitéry OSM 13078235873 a 13078236062, dále 13078235875, 13078236063 a 13078236086.
const lowTrees = new Set([
  key(-627.9,-520.5), key(-678.3,-460.4), key(-635.3,-501.9),
  key(-644.5,-494.6), key(-661.2,-471.4),
]);
export function strakaTreeHeight(x: number, z: number, height: number): number {
  return x >= -679 && x <= -627 && z >= -521 && z <= -460 && lowTrees.has(key(x,z))
    ? Math.min(height, 5) : height;
}
