/**
 * Pěšiny, které vedou pod deskou, kde na ni ze země schází jen kolem 1,2 m, takže by chodce vynesla nahoru.
 * Kdo na pěšinu přijde po zemi, zůstane na zemi (`Player`); auta a chodci přicházející po desce se nemění.
 */
const PATHS: readonly (readonly number[])[] = [
  // pěšina pod smíchovským koncem Jiráskova mostu (way 983836364)
  [-885.5, 1321, -865.6, 1384.5],
  // pěšina pod sjezdem z Barrandovského mostu (way 1256320418)
  [-1096.7, 5297.3, -1054.3, 5218.9, -1049.4, 5208.4],
];
const HALF_WIDTH = 2;

export function onUnderPath(x: number, z: number): boolean {
  return PATHS.some((p) => {
    for (let i = 2; i < p.length; i += 2) {
      const ax = p[i - 2], az = p[i - 1], dx = p[i] - ax, dz = p[i + 1] - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
      if (Math.hypot(x - ax - dx * t, z - az - dz * t) <= HALF_WIDTH) return true;
    }
    return false;
  });
}
