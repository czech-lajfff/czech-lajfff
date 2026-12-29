// © přispěvatelé OpenStreetMap, ODbL 1.0; výběr cest z mapového API 10. 12. 2026.
// Čela a paty přístupů z OSM (x,z v metrech, pořadí od dolní podesty nahoru).
// Staničení promítáme na pobřeží: zjednodušený polygon vody není totožný s dnešní mapou.
export const ways = [
  [-518, 1880, -515, 1769, 0], // 27764053, dlážděný sjezd incline=down
  [-461, 2236, -462, 2227, 23],
  [-478, 2150, -480, 2142, 22], // 974052773, 335569158
  [-726, 1926, -756, 1854, 0],
  [-713, 2061, -711, 2069, 26], // 548011372, 270463981
  [-233, -545, -250, -536, 44],
  [-26, -611, -16, -612, 23],
  [149, -639, 140, -639, 21], // 30123515, 31695997, 141509485
  [-598, 553, -592, 537, 33], // 34056146
];
// OSM: opěrné zdi 458503554 a 1046842479 (Kampa), 745626068 (Slovanský),
// 520034887 (Štvanice). Schodiště 905550980 a 905550982 na Střeleckém ostrově
// vedou napříč břehem. Kreslí je síť cest, podél břehu tady zeď není.
export const revetments = [
  [-893, 383, -893, 334, -872, 248],
  [-942, 622, -946, 609, -940, 556, -933, 548, -921, 493, -906, 437],
  [-632, 792, -636, 790, -640, 794],
  [1266, -840, 1264, -852, 1383, -867, 1392, -867, 1421, -864],
];

