import type { BuildingClass } from './buildingClass';
import { hash01 } from '../core/util';
import { CORNER_CODE, KARLIN_DRUM, SEIFERTOVA_FRONT } from './surveyedCornerFronts';

/** aFac.z mimo rozsah skutečných délek fasád (+2000 u výloh). */
export const COVER = { tile: 5000, slate: 5001, metal: 5002, copper: 5003 } as const;

export interface RoofDetail {
  x: number; y: number; z: number;
  /** Místní +Z míří dolů po spádu. */
  yaw: number; pitch: number;
  kind: 'dormer' | 'chimney' | 'window';
}

/** Pouze platné vnější lichoběžníky skutečně postavené střechy. Střed leží
 * na spojnici středů rovnoběžných hran, sklon tedy nezávisí na zkosení nároží. */
export function roofDetails(p: ArrayLike<number>, inset: number[], eave: number, top: number, seed: number, style: BuildingClass, shape: string): RoofDetail[] {
  const out: RoofDetail[] = [];
  if (shape !== 'hipped' && shape !== 'gabled' && shape !== 'mansard') return out;
  // Na obytné mansardě převažují vikýře, na meziválečné vile zapuštěná okna.
  // Plechové haly a panelové či kancelářské bloky nedostávají obytné podkroví.
  if (style !== 'historic' && style !== 'interwar') return out;
  const windowThreshold = shape === 'mansard' ? 0.45 : style === 'interwar' ? 0.90 : 0.65;
  for (let i = 0; i < p.length; i += 2) {
    const j = (i + 2) % p.length;
    const ex = p[j] - p[i], ez = p[j + 1] - p[i + 1], len = Math.hypot(ex, ez);
    if (len < 9 || Math.hypot(inset[j] - inset[i], inset[j + 1] - inset[i + 1]) < 3) continue;
    const mx = (p[i] + p[j]) / 2, mz = (p[i + 1] + p[j + 1]) / 2;
    const dx = (inset[i] + inset[j]) / 2 - mx, dz = (inset[i + 1] + inset[j + 1]) / 2 - mz;
    const depth = (ex * dz - ez * dx) / len;
    if (Math.abs(depth) < 2.8 || top - eave < 1.8) continue;
    const r = hash01(seed + i * 19);
    const kind = r < 0.35 ? 'chimney' : r < windowThreshold ? 'window' : 'dormer';
    const t = kind === 'chimney' ? 0.65 : 0.45;
    out.push({ x: mx + dx * t, y: eave + (top - eave) * t, z: mz + dz * t,
      pitch: Math.atan2(top - eave, Math.abs(depth)), yaw: Math.atan2(ez * Math.sign(depth), -ex * Math.sign(depth)), kind });
  }
  return out;
}

type V3 = readonly [number, number, number];
type Surface = 'stone' | 'cornice' | 'copper' | 'iron';
type CornerFace = (points: readonly V3[], surface: Surface, code?: number, width?: number, height?: number) => void;

/** Ukončení tvoří běžné neprůhledné plochy ve stejné dávce jako dům.
 * Far: šestiboký buben + plášť, u druhého domu zkosený nástavec s nízkým štítem. */
export function addSurveyedRoof(kind: 'dome' | 'pediment', eave: number, far: boolean, face: CornerFace): void {
  if (kind === 'dome') {
    const [x, z] = KARLIN_DRUM;
    const sides = far ? 6 : 12;
    const ring = (r: number, y: number): V3[] => Array.from({ length: sides }, (_, i) => {
      const t = (i - 0.5) * 2 * Math.PI / sides;
      return [x + r * Math.cos(t), eave + y, z + r * Math.sin(t)];
    });
    // Napojení pod okap, světlý buben, vyložená římsa a štíhlý plechový vrchlík.
    const bottom = ring(1.94, -0.22), drum = ring(1.94, 2.25);
    const lip = ring(2.12, 2.49);
    const tip: V3 = [x, eave + 5.42, z];
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      face([bottom[i], drum[i], drum[j], bottom[j]], 'stone', far || i % 2 !== 0 ? 0 : CORNER_CODE.drum,
        Math.hypot(bottom[i][0] - bottom[j][0], bottom[i][2] - bottom[j][2]), 2.47);
      if (far) {
        face([drum[i], tip, drum[j]], 'copper');
      } else {
        face([drum[i], lip[i], lip[j], drum[j]], 'cornice');
        face([lip[i], tip, lip[j]], 'copper');
      }
    }
    if (!far) {
      // Makovice čitelná jen z ulice; šest trojúhelníků na každou polovinu.
      const bead = ring(0.145, 5.53);
      for (let i = 0; i < 6; i++) {
        const a = i * 2, b = (a + 2) % sides;
        face([bead[a], [x, eave + 5.69, z], bead[b]], 'iron');
        face([bead[b], [x, eave + 5.36, z], bead[a]], 'iron');
      }
    }
    return;
  }
  // Body nástavce jdou po směru hrany obrysu; líc má opačné vinutí než tělo bubnu.
  const panel: CornerFace = ([a, ...rest], ...style) => face([a, ...rest.reverse()], ...style);
  const [[ax, az], [bx, bz]] = SEIFERTOVA_FRONT;
  const len = Math.hypot(bx - ax, bz - az);
  const ux = (bx - ax) / len, uz = (bz - az) / len;
  const pt = (u: number, y: number, d: number): V3 => [ax + u * ux + d * uz, eave + y, az + u * uz - d * ux];
  const front = 0.08, back = -2.35, base = -0.12, head = 3.08;
  const shell = (y0: number, y1: number, d0: number, d1: number, surface: Surface, code = 0, inset = 0) => {
    const a = inset, b = len - inset;
    panel([pt(a, y0, d0), pt(b, y0, d0), pt(b, y1, d0), pt(a, y1, d0)], surface, code, b - a, y1 - y0);
    panel([pt(b, y0, d0), pt(b, y0, d1), pt(b, y1, d1), pt(b, y1, d0)], surface);
    panel([pt(b, y0, d1), pt(a, y0, d1), pt(a, y1, d1), pt(b, y1, d1)], surface);
    panel([pt(a, y0, d1), pt(a, y0, d0), pt(a, y1, d0), pt(a, y1, d1)], surface);
  };
  const corniceBase = far ? head : head - 0.20;
  shell(base, corniceBase, front, back, 'stone', far ? 0 : CORNER_CODE.pediment);
  if (!far) {
    // Římsa navazuje na stěnu místo překryvu. Na bocích mají plochy společnou jen hranu.
    const d0 = front + 0.12, d1 = back - 0.10;
    shell(corniceBase, head, d0, d1, 'cornice');
    panel([pt(0, head, d0), pt(len, head, d0), pt(len, head, d1), pt(0, head, d1)], 'cornice');
    panel([pt(len, corniceBase, d0), pt(0, corniceBase, d0),
      pt(0, corniceBase, d1), pt(len, corniceBase, d1)], 'cornice');
  }
  // Lomený fronton v detailu, trojúhelníkový obrys z dálky.
  const crown: readonly (readonly [number, number])[] = far ?
    [[0, head], [0.5, 4.12], [1, head]] :
    [[0, head], [0.29, 4.06], [0.33, 3.66], [0.67, 3.66], [0.71, 4.06], [1, head]];
  const end = front + (far ? 0 : 0.10);
  for (let i = 1; i < crown.length; i++) {
    const [a, ya] = crown[i - 1], [b, yb] = crown[i];
    const f0 = pt(len * a, head, end), f1 = pt(len * b, head, end);
    const t0 = pt(len * a, ya, end), t1 = pt(len * b, yb, end);
    if (ya === head) panel([f0, f1, t1], 'stone');
    else if (yb === head) panel([f0, f1, t0], 'stone');
    else panel([f0, f1, t1, t0], 'stone');
    panel([t0, t1, pt(len * b, yb, back), pt(len * a, ya, back)], 'cornice');
    const r0 = pt(len * a, head, back), r1 = pt(len * b, head, back);
    const s0 = pt(len * a, ya, back), s1 = pt(len * b, yb, back);
    if (ya === head) panel([r1, r0, s1], 'stone');
    else if (yb === head) panel([r1, r0, s0], 'stone');
    else panel([r1, r0, s0, s1], 'stone');
  }
  if (!far) {
    shell(3.66, 4.17, front - 0.04, -0.55, 'cornice', 0, len * 0.451);
    panel([pt(len * 0.449, 4.17, front - 0.04), pt(len * 0.551, 4.17, front - 0.04),
      pt(len * 0.551, 4.17, -0.55), pt(len * 0.449, 4.17, -0.55)], 'cornice');
  }
}
