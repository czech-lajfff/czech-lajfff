// Barva střechy z bodů ortofota (#1419, docs/BARVY-STRECH.md).
import { ROOF_TONES } from '../../src/data/roofColoursFile.mjs';
import { SHADE } from './orthoGreen.mjs';

/** nejmenší počet bodů uvnitř střechy (0,64 m² na bod), podíl osvětlených a podíl bodů stejného odstínu, jaký má medián */
export const MIN_PIXELS = 12, MIN_LIT = 0.4, MIN_SAME = 0.6;
/** o kolik se smějí body lišit odstínem (a, b v CIELAB); jas se na osvětleném a stinném svahu liší vždy */
const SAME_HUE = 9;

const linear = (v) => ((v /= 255) > 0.04045 ? ((v + 0.055) / 1.055) ** 2.4 : v / 12.92);
const curve = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
/** sRGB 0–255 → CIELAB (D65) */
export function lab([r, g, b]) {
  const [R, G, B] = [linear(r), linear(g), linear(b)], x = curve((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.9505), y = curve(0.2126 * R + 0.7152 * G + 0.0722 * B), z = curve((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.089);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
const TONES = Object.entries(ROOF_TONES).map(([code, t]) => ({ code, kind: t.kind, lab: lab(t.seen) }));

/** `px`: [r, g, b, …] uvnitř střechy; `kind` = druh krytiny ověřený dřív. Vrací znak palety, nebo null (stín, směs barev, koruny stromů). */
export function roofTone(px, kind) {
  const lit = [];
  for (let i = 0; i < px.length; i += 3) if ((px[i] + px[i + 1] + px[i + 2]) / 3 >= SHADE) lit.push([px[i], px[i + 1], px[i + 2]]);
  const count = px.length / 3;
  if (!lit.length || !kind && (count < MIN_PIXELS || lit.length < count * MIN_LIT)) return null;
  const middle = lab([0, 1, 2].map((k) => lit.map((c) => c[k]).sort((a, b) => a - b)[lit.length >> 1]));
  if (!kind) {
    // nad domem je koruna stromu; měděnku potvrzuje jen prohlídka okem
    if (middle[1] < -4 && middle[2] > 1) return null;
    if (lit.filter((c) => { const l = lab(c); return Math.hypot(l[1] - middle[1], l[2] - middle[2]) < SAME_HUE; }).length < lit.length * MIN_SAME) return null;
  }
  const far = (t) => (t.lab[0] - middle[0]) ** 2 + (t.lab[1] - middle[1]) ** 2 + (t.lab[2] - middle[2]) ** 2;
  return TONES.filter((t) => (kind ? t.kind === kind : t.kind !== 'green')).reduce((a, b) => (far(b) < far(a) ? b : a)).code;
}
