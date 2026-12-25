import { COVER } from './roofDetails';

type Cover = keyof typeof COVER;
const materials = new Map<string, Cover>([
  ['roof_tiles', 'tile'], ['tiles', 'tile'], ['clay', 'tile'], ['pantile', 'tile'],
  ['slate', 'slate'], ['metal', 'metal'], ['metal_sheet', 'metal'],
  ['metal_sheets', 'metal'], ['tin', 'metal'], ['zinc', 'metal'], ['steel', 'metal'], ['copper', 'copper'],
]);

/** Barva neurčuje technologii jednoznačně; použij ji jen bez známého materiálu. */
export function roofCover(b: { rm?: string; rc?: string; built?: string; t?: string }, shape: string, modern: boolean): Cover {
  const material = materials.get(b.rm?.trim().toLowerCase() ?? '');
  if (material) return material;
  const colour = b.rc?.trim().toLowerCase().replace(/[- ]/g, '_');
  if (colour && /^(copper|green|patina|mint)$/.test(colour)) return 'copper';
  if (colour && /^(terracotta|red|brick|firebrick|maroon|orange|orangered|red_brown)$/.test(colour)) return 'tile';
  if (colour && /^(silver|zinc|aluminium|light_?gr[ae]y)$/.test(colour)) return 'metal';
  if (shape === 'dome' || shape === 'onion' || shape === 'spire') return 'copper';
  if (shape === 'flat') return 'metal';
  if (shape === 'mansard' || b.t === 'church' || colour && /^(anthracite|dark_?gr[ae]y|black)$/.test(colour)) return 'slate';
  const year = Number(b.built?.match(/^\d{4}/)?.[0]);
  if (modern && !(year < 1918)) return 'metal';
  return shape === 'skillion' && year >= 1945 ? 'metal' : 'tile';
}

// Jedna perioda = šířka tašky a viditelná část řady. Bobrovka má oblý spodní lem,
// břidlice rovný přesah, stojatá drážka plechu nemá vodorovnou spáru po každé řadě.
export const roofFragment = `
  float sheet = step(${COVER.metal - 0.5}, vFac.z);
  float tile = 1.0 - step(${COVER.slate - 0.5}, vFac.z);
  vec2 grid = vec2(vFac.x / mix(0.20, 0.55, sheet), -vFac.y / mix(0.24, 0.17, tile));
  vec2 px = fwidth(grid);
  float fine = 1.0 - smoothstep(0.12, 0.48, max(px.x, px.y * (1.0 - sheet)));
  glass = sheet * 0.46;
  if (fine > 0.0) {
    grid.x += (1.0 - sheet) * mod(floor(grid.y), 2.0) * 0.5;
    vec2 f = fract(grid);
    float side = abs(2.0 * f.x - 1.0);
    float lip = f.y + tile * 0.25 * side * side;
    float joint = max(smoothstep(0.81, 1.0, side), (1.0 - sheet) * smoothstep(0.84, 0.99, lip));
    diffuseColor.rgb *= 1.0 + fine * (0.055 - 0.31 * joint + tile * (0.045 - 0.09 * f.y));
  }`;
