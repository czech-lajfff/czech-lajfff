// Místa stánků vánočního trhu na Staroměstském náměstí, stejná ve všech úrovních. Rozložení uliček vychází z plánku organizátora z roku
// 2023 (docs/ULTRA.md): dlouhé řady za Mariánským sloupem, řada u severozápadní hrany, řada mezi radnicí a stromem.
// Kolem stromu zůstávají stánky z `marketStallPlaces` (world/landmarkRules.ts), v popisech „běžné“.
import type { CameraBox } from '../../player/cameraObstruction';

/** rozteč stánků v řadě a vzdálenost středů dvou řad zády k sobě (m); střechy se nedotýkají */
const PITCH = 3.75, BACK = 2.75;
/** stánky běžného trhu otočené pultem k příchozím; otočení o půl kruhu nemění půdorys ani kolizi */
export const TURNED: readonly number[] = [1, 5, 6, 7, 9, 11, 14];
/** stánky běžného trhu, které mají v Ultra za zády druhý stánek pultem k příchozím */
const BACKED: readonly number[] = [0, 8, 10];

interface Row {
  /** střed prvního stánku vůči stromu [východ, jih] a směr řady (stupně, 0 = východ, 90 = jih) */
  from: readonly [number, number]; dir: number; n: number;
  /** pulty vpravo od směru řady; `both` přidá druhou řadu zády k první */
  both?: boolean;
  /** vynechaná místa (průchody, lampy, sloup), v zadní řadě od 100 */
  skip?: readonly number[];
}
const ROWS: readonly Row[] = [
  // podél jižní strany náměstí, pulty k sobě přes uličku širokou sedm metrů
  { from: [39.6, 23.6], dir: 155.8, n: 11, skip: [5] },
  { from: [-2.4, 34.6], dir: -24.2, n: 11, both: true, skip: [5, 105, 106, 107] },
  // severozápadní hrana, pulty k Husovu pomníku i k Pařížské ulici
  { from: [-13.2, -36.2], dir: 152, n: 8, both: true, skip: [3, 103] },
  // mezi radnicí a stromem
  { from: [-15.1, -12.5], dir: 90, n: 4, both: true },
  // mezi stromem a frontou u východního stánku
  { from: [13.2, 4.5], dir: -90, n: 3, both: true },
  // východní strana za Husovým pomníkem
  { from: [16.2, -48.5], dir: 72, n: 4 },
];

/** barvy střech: druh zboží (stejné pořadí jako `HUT_GOODS`) a dvě podoby; úroveň Ultra má tytéž (marketGeometry.ts) */
export const HUT_ROOFS: readonly (readonly [string, string])[] = [['#6b2a22', '#5a4a38'], ['#4a3527', '#3f4a3c'], ['#5b5a56', '#6a4a30'], ['#56402e', '#59302a']];
/** druh zboží a podoba stánku `i`; sousedé v řadě se liší obojím */
export const hutVariant = (i: number): [kind: number, look: number] => [i % HUT_ROOFS.length, (Math.floor(i / HUT_ROOFS.length) + (i >> 4)) % 2];

export const SQUARE_KINDS = ['podium', 'obcerstveni', 'betlem'] as const;
export type SquareKind = (typeof SQUARE_KINDS)[number];
/** střed vůči stromu [východ, jih], natočení čela (0 = jih) a půdorys s kolizí (šířka, hloubka; u občerstvení poloměr) */
export const SQUARE: Record<SquareKind, { at: readonly [number, number]; heading: number; w: number; d: number; h: number }> = {
  podium: { at: [3, -47], heading: 0, w: 9, d: 6, h: 6.2 },
  obcerstveni: { at: [-4, 12.8], heading: 0, w: 4, d: 4, h: 5 },
  betlem: { at: [7.6, 10.4], heading: -Math.PI / 2, w: 4, d: 2.6, h: 3 },
};

export function marketLayout(tree: { x: number; z: number }, stalls: readonly CameraBox[], ground: (x: number, z: number) => number): CameraBox[] {
  const out: CameraBox[] = stalls.map((s, i) => (TURNED.includes(i) ? { ...s, heading: s.heading + Math.PI } : s));
  const put = (x: number, z: number, heading: number) => {
    const y = ground(x, z);
    out.push({ x, y, z, heading, length: 2.5, width: 3.6, bottom: y, top: y + 3.3 });
  };
  for (const r of ROWS) {
    const a = r.dir * Math.PI / 180, dx = Math.cos(a), dz = Math.sin(a), nx = -dz, nz = dx;
    for (const side of r.both ? [0, 1] : [0]) for (let i = 0; i < r.n; i++) {
      if (r.skip?.includes(side * 100 + i)) continue;
      put(tree.x + r.from[0] + dx * PITCH * i - nx * BACK * side, tree.z + r.from[1] + dz * PITCH * i - nz * BACK * side, Math.atan2(nx, nz) + side * Math.PI);
    }
  }
  for (const i of BACKED) {
    const s = stalls[i];
    if (s) put(s.x - Math.sin(s.heading) * BACK, s.z - Math.cos(s.heading) * BACK, s.heading + Math.PI);
  }
  return out;
}
