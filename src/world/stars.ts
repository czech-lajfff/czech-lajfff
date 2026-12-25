// Hvězdy na noční obloze, jeden výpočet pro všechny úrovně kvality (shader oblohy v Environment.ts).
// Každá buňka mřížky na krychli kolem kamery drží jednu hvězdu s náhodnou hvězdnou velikostí. Velikosti mají rozdělení
// jako na skutečné obloze: jasných je pár, s každou další velikostí jich přibude asi třikrát. Vidět jsou jen ty
// jasnější než mez, kterou nad centrem určuje světlo města; za městem je mez výš a hvězd víc.
import { MathUtils } from 'three';

/** buněk na polovinu hrany krychle */
const GRID = 48;
/** hvězd jasnějších než 3 mag na celé obloze (Yale Bright Star Catalogue: 175) */
const BRIGHTER_THAN_3 = 175;

/** mez viditelnosti (mag) v zenitu podle vzdálenosti od Staroměstského náměstí v metrech */
export function starLimit(distance: number): number {
  return 2.9 + 1.3 * MathUtils.smoothstep(distance, 3000, 9000) + 1.0 * MathUtils.smoothstep(distance, 9000, 25000);
}

/** kolik hvězd je na celé obloze jasnějších než `limit` mag; stejný vztah má shader */
export const starCount = (limit: number): number => BRIGHTER_THAN_3 * 10 ** (0.5 * (limit - 3));

/** GLSL `float starLight(vec3 d, float limit)`: jas hvězdy ve směru `d`, 0–1 v lineárních barvách obrazovky */
export const STARS_GLSL = /* glsl */ `
float starHash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 45.164))) * 43758.5453); }
float starLight(vec3 d, float limit) {
  // velikost bodu obrazu na kouli; derivace patří před větvení
  float px = max(sqrt(length(dFdx(d)) * length(dFdy(d))), 0.0005);
  vec3 a = abs(d);
  float face = a.x >= a.y && a.x >= a.z ? 0.0 : a.y >= a.z ? 1.0 : 2.0;
  vec3 q = face < 0.5 ? d.xyz : face < 1.5 ? d.yzx : d.zxy;
  vec2 cell = floor(q.yz / abs(q.x) * ${GRID}.0);
  vec3 id = vec3(cell, face * 2.0 + step(0.0, q.x));
  vec2 at = (cell + 0.2 + 0.6 * vec2(starHash(id + 17.0), starHash(id + 31.0))) / ${GRID}.0;
  float r2 = 1.0 + dot(at, at);
  // hvězdná velikost; buňky u rohů krychle zabírají menší kus oblohy, hvězd tam proto připadá méně
  float mag = 3.0 + 0.8685890 * log(max(starHash(id), 1e-6) * ${(4 * Math.PI * GRID * GRID / BRIGHTER_THAN_3).toFixed(4)} * r2 * sqrt(r2));
  float over = limit - mag;
  if (over <= 0.0) return 0.0;
  vec3 s = normalize(vec3(sign(q.x), at));
  // nejjasnější jsou o trochu větší než jeden bod
  float e = length(q - s) / (px * (0.85 + 0.3 * smoothstep(1.0, 4.0, over)));
  // v hrubé mapě odlesků by bod zabral kus oblohy, jeho jas se proto rozprostře
  return min(1.0, 0.07 * pow(2.2, over)) * smoothstep(0.0, 0.4, over) * exp(-1.3 * e * e) * min(1.0, 0.000012 / (px * px));
}`;
