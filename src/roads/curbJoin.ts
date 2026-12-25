export const KOMUNARDU_CURB_WAY = 1187434914;

interface Section { x: number; z: number; s: number; rx: number; rz: number; m: number }
export interface CurbJoinVertex { x: number; z: number; s: number; u: number; rise: number }

// Vnější okraj oblouku mezi uzlem chodníku 1374533500 a nájezdem Komunardů.
// Pěší pásy 1101048544 a 553332193 ve stoupání překrývají vozovku.
const joins = [-1264.8, -1267.2, -1273.1, -1275.8] as const;
const inner = 1.12, shoulder = 1.56, raise = .065;

/** Překrytí navazuje v jedné dávce na povrch vozovky a drží její skutečný vnější okraj.
 * Vlevo od `inner` zůstává volný profil tramvajových pásů. */
export function curbJoinOverlay(sections: readonly Section[], halfWidth: number): CurbJoinVertex[][] {
  if (halfWidth <= shoulder) return [];
  const [start, fullStart, fullEnd, end] = joins;
  const gain = (z: number) => raise * Math.max(0, Math.min(1, (start - z) / (start - fullStart), (z - end) / (fullEnd - end)));
  const faces: CurbJoinVertex[][] = [];
  for (let i = 1; i < sections.length; i++) {
    const a = sections[i - 1], b = sections[i];
    if (b.z >= a.z || a.z <= end || b.z >= start) continue;
    const stops = [Math.min(a.z, start), ...joins.filter(z => z < Math.min(a.z, start) && z > Math.max(b.z, end)), Math.max(b.z, end)];
    const between = (z: number, u: number): CurbJoinVertex => {
      const t = (z - a.z) / (b.z - a.z), mix = (x: number, y: number) => x + (y - x) * t;
      // Interpolace už odsazených vrcholů drží půdorys i v mitru lomené osy.
      return {
        x: mix(a.x + a.rx * a.m * u, b.x + b.rx * b.m * u),
        z: mix(a.z + a.rz * a.m * u, b.z + b.rz * b.m * u),
        s: mix(a.s, b.s), u, rise: u === inner ? 0 : gain(z),
      };
    };
    for (let j = 1; j < stops.length; j++) for (const [left, right] of [[inner, shoulder], [shoulder, halfWidth]]) {
      const s = stops[j - 1], t = stops[j];
      faces.push([between(s, left), between(s, right), between(t, right), between(t, left)]);
    }
  }
  return faces;
}
