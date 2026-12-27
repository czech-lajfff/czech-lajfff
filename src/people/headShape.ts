// Tvar hlavy jednoduché postavy. Bez importů: rozměry postavy (avatarPose.ts) z něj berou polohu úst.

/** prstence hlavy (LOD0) v násobcích poloměru hlavy: výška od středu, poloviční šířka, hloubka, posun dopředu */
export const HEAD_RINGS: readonly (readonly [number, number, number, number])[] = [
  [-1.0, 0, 0, 0.4], // brada
  [-0.8, 0.54, 0.6, 0.17], // čelist
  [-0.42, 0.75, 0.82, 0.09], // tváře a ústa
  [0.05, 0.87, 0.93, 0.02], // oči
  [0.7, 0.74, 0.8, -0.03], // čelo
  [1.07, 0, 0, -0.05],
];
export const HEAD_SEG = 10;

/** hloubka přední stěny hlavy v bodě (x, y): po hranách stejných prstenců, z kterých je hlava složená */
export function headFront(p: { headY: number; headR: number; headZ: number }, x: number, y: number): number {
  const t = (y - p.headY) / p.headR;
  let i = 0;
  while (i + 2 < HEAD_RINGS.length && t > HEAD_RINGS[i + 1][0]) i++;
  const [y0, rx0, rz0, z0] = HEAD_RINGS[i], [y1, rx1, rz1, z1] = HEAD_RINGS[i + 1];
  const u = Math.max(0, Math.min(1, (t - y0) / (y1 - y0)));
  const rx = (rx0 + (rx1 - rx0) * u) * p.headR, rz = (rz0 + (rz1 - rz0) * u) * p.headR, z = (z0 + (z1 - z0) * u) * p.headR;
  const s = rx > 0 ? Math.min(1, Math.abs(x) / rx) : 0, step = Math.PI * 2 / HEAD_SEG;
  let k = 0;
  while (k + 1 < HEAD_SEG / 4 && s > Math.sin((k + 1) * step)) k++;
  const a = k * step, b = a + step, f = Math.max(0, Math.min(1, (s - Math.sin(a)) / (Math.sin(b) - Math.sin(a))));
  return p.headZ + z + rz * (Math.cos(a) + (Math.cos(b) - Math.cos(a)) * f);
}
