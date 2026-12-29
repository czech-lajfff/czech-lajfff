// Poloha na trase pro řízení zkoušky. Okno 80 m měříme od průmětu vozidla
// na aktuální úsek. Na Nuselském mostě je samotný úsek dlouhý přes 500 m.
export function routeProgress({ points, cum }, current, pos) {
  let off = Infinity, s = 0, index = current;
  let limit = cum[current] + 80;
  for (let i = Math.max(0, current - 2); i < cum.length - 1 && cum[i] < limit; i++) {
    const ax = points[2 * i], az = points[2 * i + 1];
    const dx = points[2 * i + 2] - ax, dz = points[2 * i + 3] - az;
    const lengthSq = dx * dx + dz * dz;
    const t = Math.max(0, Math.min(1, ((pos.x - ax) * dx + (pos.z - az) * dz) / (lengthSq || 1)));
    const along = cum[i] + Math.sqrt(lengthSq) * t;
    if (i === current) limit = along + 80;
    const d = Math.hypot(pos.x - ax - dx * t, pos.z - az - dz * t);
    if (d < off) { off = d; s = along; index = i; }
  }
  return { s, off, index };
}
