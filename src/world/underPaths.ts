/**
 * Pěšiny, které vedou pod deskou, kde na ni ze země schází jen kolem 1,2 m, takže by chodce vynesla nahoru.
 * Kdo na pěšinu přijde po zemi, zůstane na zemi (`Player`); auta a chodci přicházející po desce se nemění.
 */
const vltavska = [1172.7, -1149, 1174.2, -1144.7, 1173.3, -1129.2];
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
  // pěšina pod sjezdem z Barrandovského mostu (way 1256320418)
  [-1096.7, 5297.3, -1054.3, 5218.9, -1049.4, 5208.4],
];
const HALF_WIDTH = 2;

export function onUnderPath(x: number, z: number): boolean {
  if (onStvanicePath(x, z) || onStvaniceExit(x, z)) return true;
  return PATHS.some(p => nearPath(p, x, z));
}

export function onVltavskaUnderpass(x: number, z: number) {
  return x > 1170 && x < 1177 && z > -1152 && z < -1127 && nearPath(vltavska, x, z);
}

function nearPath(p: readonly number[], x: number, z: number) {
  for (let i = 2; i < p.length; i += 2) {
    const ax = p[i - 2], az = p[i - 1], dx = p[i] - ax, dz = p[i + 1] - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    if (Math.hypot(x - ax - dx * t, z - az - dz * t) <= HALF_WIDTH) return true;
  }
  return false;
}
