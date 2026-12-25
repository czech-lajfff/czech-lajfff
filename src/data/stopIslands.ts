// Nástupní ostrůvky tramvají, které v OSM chybějí nebo nejsou u ulice zakreslené a dokládá je ortofoto ČÚZK (vlastní odečet
// 24. 12. 2026, 107 ze 109 prohlédnutých nástupišť). Jinde se ostrůvek nedomýšlí: na Albertově je podle snímku nástup
// z vozovky s vyznačeným pruhem, u Vltavské snímek nerozhodl. Zdroj a licence v public/data/LICENSE-DATA.md.

/** [x, z, směr jízdy] čela zastávky na ose trasy (m, rad) */
export const PHOTO_ISLANDS: readonly number[] = [
  5334, -1693, 1.40, // Arena Libeň jih
  -2066, 1701, -1.43, // Bertramka
  -4144, -1224, -1.45, // Bořislavka
  -167, 1826, 0.43, // Botanická zahrada
  -4491, 483, -1.38, -4458, 477, 1.76, // Břevnovský klášter
  3355, -3181, 0.62, // Bulovka
  -4937, -1033, -1.30, // Červený Vrch
  -2134, -1432, 1.65, -2196, -1427, -1.49, // Dejvická
  469, -338, -2.99, // Dlouhá třída
  -3631, 395, 1.50, // Drinopol
  5766, 2451, -1.86, 5835, 2472, 1.22, // Dubečská
  -499, 4421, 2.80, -522, 4487, -0.34, // Dvorce
  -3262, -1337, -1.41, // Hadovka
  -5341, 2162, 1.62, // Hotel Golf
  -867, -829, 0.38, -877, -855, -2.76, // Chotkovy sady
  -3611, 1939, -1.57, // Kavalírka
  -3017, 1886, -1.37, // Klamovka
  2522, -4158, 2.59, // Kobylisy
  -4178, 1992, 1.62, -4243, 1994, -1.53, // Kotlářka
  1103, 3677, -2.54, // Kotorská
  4603, 1147, 1.42, // Krematorium Strašnice
  4028, 1893, -2.81, // Kubánské náměstí
  3050, -4301, 1.62, 3019, -4300, -1.52, // Kyselova
  3556, -4342, 1.76, 3496, -4332, -1.43, // Ládví
  -1667, 2928, 1.79, // Laurová
  6056, 1098, 1.67, // Limuzská
  -2777, 208, 1.81, -2837, 223, -1.33, // Malovanka
  2347, 3607, 1.88, // Michelská
  -180, 1500, -0.13, // Moráň
  4822, 1894, -2.39, 4867, 1941, 0.75, // Na Hroudě
  -1023, 2225, 0.38, // Na Knížecí
  -3694, -1278, 1.71, // Na Pískách
  716, -976, -1.18, // Nábřeží Kapitána Jaroše
  1156, -2497, -2.90, 1338, -2296, -1.61, 1164, -2463, 0.24, // Nádraží Holešovice
  5757, -1618, -1.75, // Nádraží Libeň
  -1947, -2633, 0.08, -1952, -2698, -3.06, // Nádraží Podbaba
  -5245, -947, 1.84, // Nádraží Veleslavín
  3472, 364, 1.84, 3398, 383, -1.32, // Nákladové nádraží Žižkov
  -5707, 1023, 1.95, // Obora Hvězda
  4761, -1788, -1.74, // Ocelářská
  2823, -3573, 1.36, 2763, -3586, -1.78, // Okrouhlická
  3155, 443, 1.81, 3095, 458, -1.33, // Olšanská
  2607, 558, 1.75, 2588, 560, -1.45, // Olšanské náměstí
  2694, 1332, 1.65, // Orionka
  -2989, -597, 1.56, -3024, -598, -1.58, // Ořechovka
  1114, 2938, -0.52, // Palouček
  1372, 4090, 0.52, // Pankrác
  -5437, -90, 1.95, -5497, -66, -1.20, // Petřiny
  816, 2106, 0.34, // Pod Karlovem
  -141, 3072, -3.02, // Podolská vodárna
  2575, 1099, -1.49, // Radhošťská
  5410, 2320, 1.13, 5355, 2294, -2.01, // Radošovická
  -2692, -594, -1.58, -2655, -594, 1.56, // Sibeliova
  -4445, -1170, 1.84, // Sídliště Červený Vrch
  5191, 1184, -1.47, // Solidarita
  -369, -1271, -1.34, -194, -1312, 1.80, // Sparta
  5124, 2143, -2.32, 5114, 2134, 0.82, // Staré Strašnice
  -416, -109, 2.88, // Staroměstská
  4273, -526, 1.74, // Strážní
  2712, -4261, 1.82, // Střelničná
  -2007, 3112, 2.15, -2034, 3130, -0.99, // Škola Radlice
  145, 1320, 1.54, // Štěpánská
  4033, -4509, 1.98, 4007, -4498, -1.17, // Štěpničná
  1124, -893, 3.11, 1123, -864, -0.03, // Štvanice
  3797, 3838, -2.26, // Teplárna Michle
  -2452, -1407, 1.65, -2534, -1400, -1.49, // Thákurova
  -4148, 426, 1.74, -4181, 432, -1.41, // U Kaštanu
  -1203, 648, 0.01, // Újezd
  -5059, -238, -1.20, -5018, -254, 1.95, // Větrník
  -1843, -1330, 0.08, -1846, -1379, -3.06, // Vítězné náměstí
  -4366, -475, 1.65, -4400, -473, -1.49, // Vojenská nemocnice
  3100, -3511, 1.27, // Vychovatelna
  -457, 2158, -2.98, -449, 2205, 0.17, // Výtoň
  -1916, -2257, -3.06, // Zelená
  3669, 867, -2.89, // Želivského
];
/** o kolik se smí zastávka v jízdním řádu posunout, aby odečet platil (m) */
const NEAR = 8;

/** je u zastávky [x, z, směr] na ortofotu nástupní ostrůvek? */
export function islandOnPhoto(x: number, z: number, h: number): boolean {
  for (let i = 0; i < PHOTO_ISLANDS.length; i += 3) {
    if (Math.hypot(PHOTO_ISLANDS[i] - x, PHOTO_ISLANDS[i + 1] - z) < NEAR && Math.cos(PHOTO_ISLANDS[i + 2] - h) > 0.8) return true;
  }
  return false;
}
