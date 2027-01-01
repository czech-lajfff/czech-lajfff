/**
 * Pěšiny, které vedou pod deskou, kde na ni ze země schází jen kolem 1,2 m, takže by chodce vynesla nahoru.
 * Kdo na pěšinu přijde po zemi, zůstane na zemi (`Player`); auta a chodci přicházející po desce se nemění.
 */
const vltavska = [1172.7, -1149, 1174.2, -1144.7, 1173.3, -1129.2];
// Dolní chodníky u Bubenské. 28160878 začíná u paty schodů 28160879,
// pod lávkou 28160828. Trasa 633360699 → 637630676 → 633360700
// vede pod oběma pásy vozovky a pokračuje za východní mostovku.
const bubenskaLink = [1143.5, -1331.3, 1149.2, -1332.9];
const bubenskaWalk = [
  1143, -1303.1, 1144.9, -1297.7, 1146.3, -1297.1, 1147.1, -1291.9,
  1152.4, -1288.8, 1159.2, -1288, 1172.4, -1286.5, 1175.4, -1286.0,
];
// Nájezdy z terénu na dolní pěší trasu. Na Štvanici splývá terén
// u východního vstupu s deskou; pěšina dál klesá pod ni.
const stvanice = [1098.8, -829.8, 1106.7, -827.6, 1137.5, -832.3, 1140, -836];
// Cyklostezka 651713502 pokračuje pod vozovku tunelem 651713501.
const exit = [1112.4, -726.4, 1116.3, -727.1, 1118.8, -727.4, 1124, -728];
export function onStvaniceExit(x: number, z: number) {
  return x > 1110 && x < 1126 && z > -731 && z < -724 && nearPath(exit, x, z);
}
export function onStvanicePath(x: number, z: number) {
  return x > 1096 && x < 1143 && z > -839 && z < -825 && nearPath(stvanice, x, z);
}
const PATHS: readonly (readonly number[])[] = [
  // Cyklostezka 25401429 nad hranou předmostí.
  [-390.5, -703.9, -402, -700.4],
  // Spodní chodník u severního portálu Mrázovky pod mostem 4700780 (way 148597347).
  // Začátek je 2,2 m od uzlu, aby zaoblený konec nezasáhl příčný chodník 1425089757.
  [-1620.91, 1753.56, -1623.2, 1765.7, -1629.5, 1809.9, -1649.3, 1805.5],
  // Záběhlice pod Jižní spojkou (way 171552908) a pěšina pod K Barrandovu (way 1499123225).
  [4125.4, 3489.5, 4167.7, 3470.5, 4176.1, 3456.2],
  [-1838.8, 5777.3, -1834.6, 5770.8, -1830.3, 5750.6, -1825.2, 5728.7, -1818.4, 5717],
  vltavska, // podchod 233309743
  // pěšina pod smíchovským koncem Jiráskova mostu (way 983836364)
  [-885.5, 1321, -865.6, 1384.5],
  // Pěšina pod železničními mosty 244404090 a 308188910 (way 445727759): z východu by chodec
  // vystoupil po desce a spadl 2,3 m.
  [1305.7, 62.5, 1328.4, 52.9, 1354.8, 43.3, 1408.6, 32.7],
  // Folimanka (way 80169464) pod nízkými železničními mosty 115925360 a 25922387, spadnout šlo 1,9 m.
  [943.7, 2457.1, 930.3, 2454.2, 908.7, 2438.4],
  // Cyklostezka 168239371 pod mosty Jižní spojky: desky jsou 1,3–2,5 m nad zemí, chodec na ně
  // vyskočil a na konci spadl.
  [3602.2, 4731.4, 3563.5, 4697.5, 3524.8, 4663.5],
  // Pěšina 30983761 pod rampou 1240416819 Jižní spojky: chodec u ní uvázl a z desky spadl 2,5 m.
  [2580.2, 5502.5, 2569.1, 5519.1, 2557.9, 5535.7, 2548.7, 5553.4],
  // Cyklostezka 1494436438 pod mosty u Barrandovského mostu: chodec na desku vyskočil a na konci spadl.
  [-962.8, 5792.2, -958.6, 5788.6, -943.5, 5775.5, -930.6, 5760.2, -923.1, 5751],
  // pěšina pod sjezdem z Barrandovského mostu (way 1256320418)
  [-1096.7, 5297.3, -1054.3, 5218.9, -1049.4, 5208.4],
  // Tři cesty pod jižní rampou mostu Barikádníků.
  [1877.6, -3154.3, 1846, -3200.5], // 23018139
  [1813.3, -3173.8, 1842, -3162.7, 1877.6, -3154.3], // 23018205
  [1885.6, -3143.2, 1839, -3154.8, 1805.1, -3167.1], // 23018115
  // Pěšina pod trojským nájezdem má vlastní spodní povrch (way 305916013).
  [1157, -2538.4, 1131.7, -2580.5, 1130.7, -2584.4],
  // Chodníky po kraji nízké desky: ze země ji chodec nepřekročí (0,7–1,2 m), a tak o ni uvázl.
  [914.3, 521.8, 905.3, 517.4], // 431095424 u Hlavního nádraží
  [1161, -310.1, 1163.9, -310.4, 1169.2, -310.9], // 324755522, podchod u Florence
  [1159.8, -337.6, 1165.1, -341.7, 1174, -345.1, 1184.6, -340, 1188.1, -335.2], // 475504225 podél rampy magistrály
  [1184, -312.4, 1194, -312.6], // tři souběžná schodiště do podchodu (398499616, 488241407, 488241409)
  [1154.2, -410.9, 1171.1, -409, 1184.3, -404.2], // 246111869 podél rampy magistrály
  [648.2, 2772.1, 648.1, 2779.1], // cyklostezka 115927386 pod lávkou u 5. května
  [1902.8, -2757.8, 1889.5, -2762], // 1423398582 pod železničním mostem
];
const HALF_WIDTH = 2;
// Chodecká u Diskařské (way 106402089, široká 8 m) pod mostem 31063351: ze severu by chodec na desku
// vystoupil a na jejím jižním kraji spadl 2,4 m.
const chodecka = [-2704.5, 265.9, -2704.5, 267.8, -2701.7, 284.5, -2705.1, 291.2];

// Cyklostezka 812628280 vede na zemi pod větvemi nájezdu k Barrandovskému mostu.
const barrandovCycle = [-924.2, 5528.5, -946.4, 5577, -968.6, 5625.4];
export function onBarrandovCycleUnderpass(x: number, z: number) {
  return x > -971 && x < -922 && z > 5526 && z < 5628 && nearPath(barrandovCycle, x, z);
}

export function onUnderPath(x: number, z: number): boolean {
  if (onStvanicePath(x, z) || onStvaniceExit(x, z) || onBubenskaUnderpass(x, z) || onBarrandovCycleUnderpass(x, z)) return true;
  return PATHS.some(p => nearPath(p, x, z)) || nearPath(chodecka, x, z, 4);
}

export function onVltavskaUnderpass(x: number, z: number) {
  return onBubenskaUnderpass(x, z) || (x > 1170 && x < 1177 && z > -1152 && z < -1127 && nearPath(vltavska, x, z));
}

function onBubenskaUnderpass(x: number, z: number) {
  return x > 1141.5 && x < 1177 && z > -1335 && z < -1284 &&
    (nearPath(bubenskaLink, x, z, 1.2) || nearPath(bubenskaWalk, x, z, 1.2));
}

function nearPath(p: readonly number[], x: number, z: number, halfWidth = HALF_WIDTH) {
  for (let i = 2; i < p.length; i += 2) {
    const ax = p[i - 2], az = p[i - 1], dx = p[i] - ax, dz = p[i + 1] - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    if (Math.hypot(x - ax - dx * t, z - az - dz * t) <= halfWidth) return true;
  }
  return false;
}
