// Kde mají podrobné karoserie Ultra svítilny: záře v beams.ts sedí na středu svítící plochy, ne na kotvách
// z carSpecs.ts, které patří k jednodušším modelům (rozdíl až 17 cm).
import type { CarBody } from '../carSpecs';
import { MAT } from './parts';
import type { PackedMesh } from './shellPack';

/** střed levé svítilny: vzdálenost od osy vozu, výška a o kolik leží před koncem karoserie (m) */
export type ShellLamp = [x: number, y: number, inset: number];

/** těžiště svítících ploch při pohledu podél osy vozu; `half` = polovina délky vozu */
export function shellLamp(m: PackedMesh, end: 'head' | 'tail', half: number): ShellLamp {
  const dir = end === 'head' ? 1 : -1, P = m.position, sum = [0, 0, 0];
  let area = 0;
  for (let i = 0; i < m.index.length; i += 3) {
    const [a, b, c] = [m.index[i] * 3, m.index[i + 1] * 3, m.index[i + 2] * 3], mat = m.aInfo[a / 3 * 4];
    // třetí brzdové světlo leží na ose, pravá strana je zrcadlová
    if ((end === 'head' ? mat !== MAT.HEAD : mat !== MAT.TAIL && mat !== MAT.BRAKE) || Math.min(P[a], P[b], P[c]) < 0.2 || P[a + 2] * dir < 0) continue;
    const s = dir * ((P[b] - P[a]) * (P[c + 1] - P[a + 1]) - (P[b + 1] - P[a + 1]) * (P[c] - P[a]));
    if (s <= 0) continue;
    area += s;
    for (let k = 0; k < 3; k++) sum[k] += s * (P[a + k] + P[b + k] + P[c + k]) / 3;
  }
  return [sum[0] / area, sum[1] / area, half - dir * sum[2] / area];
}

/** středy svítilen všech karoserií Ultra; test je porovnává s modelem */
export const SHELL_LAMPS: Partial<Record<CarBody, { head: ShellLamp; tail: ShellLamp }>> = {
  hatchback: { head: [0.67, 0.63, 0.1], tail: [0.7, 0.81, 0.08] },
  estate: { head: [0.68, 0.63, 0.1], tail: [0.69, 0.82, 0.08] },
  suv: { head: [0.71, 0.83, 0.12], tail: [0.63, 0.96, 0.07] },
  mpv: { head: [0.71, 0.67, 0.12], tail: [0.76, 0.85, 0.1] },
  liftback: { head: [0.68, 0.63, 0.1], tail: [0.61, 0.8, 0.07] },
  coupe: { head: [0.69, 0.55, 0.1], tail: [0.7, 0.7, 0.09] },
  sedan: { head: [0.68, 0.62, 0.1], tail: [0.69, 0.78, 0.09] },
  taxi: { head: [0.68, 0.62, 0.1], tail: [0.69, 0.78, 0.09] },
  van: { head: [0.75, 0.87, 0.16], tail: [0.8, 1.13, 0.11] },
  responseVan: { head: [0.75, 0.87, 0.16], tail: [0.8, 1.13, 0.11] },
  police: { head: [0.68, 0.63, 0.1], tail: [0.69, 0.82, 0.08] },
  ambulance: { head: [0.77, 0.89, 0.16], tail: [0.84, 1.13, 0.13] },
  fire: { head: [0.73, 0.96, 0.02], tail: [0.8, 1.01, -0.02] },
};
