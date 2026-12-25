import { FRAME } from './castle/castlePlan';
import { nightOnly } from './nightVariant';
import { PASSAGE_DEPTH, PASSAGE_PLASTER, passageGLSL } from './passageShape';

/** vodorovná plocha uvnitř průchodu Hradem: vWal.z = výška nad dlažbou + 1 mají jen chodby Hradu (castleMesh.ts); kámen portálů a průjezdy domů mají od PASSAGE_DEPTH / 2 výš */
export const INDOOR_FLOOR = `(${passageGLSL(PASSAGE_PLASTER)} && vWal.z > 0.5 && vWal.z < ${PASSAGE_DEPTH / 2}.0 && dot(normalize(vNormal), viewMatrix[1].xyz) > 0.7)`;
/** Dlažba prostory za Matyášovou branou: žulové desky 1,1 × 0,65 m na vazbu, rovnoběžně s průčelím; z dálky splynou v průměr. */
export const passageFloorGLSL = `
if ${INDOOR_FLOOR} {
  vec2 q = mat2(${Math.cos(FRAME.a).toFixed(4)}, ${(-Math.sin(FRAME.a)).toFixed(4)}, ${Math.sin(FRAME.a).toFixed(4)}, ${Math.cos(FRAME.a).toFixed(4)}) * vFireWorldXZ / vec2(0.65, 1.1);
  float px = max(length(dFdx(q)), length(dFdy(q)));
  q.y += 0.5 * mod(floor(q.x), 2.0);
  vec2 cell = floor(q), e = min(fract(q), 1.0 - fract(q)) * vec2(0.65, 1.1);
  float seam = 1.0 - smoothstep(0.003, 0.007 + px * 0.4, min(e.x, e.y)), tone = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453);
  diffuseColor.rgb *= (0.93 + 0.14 * mix(tone, 0.5, smoothstep(0.3, 1.0, px))) * (1.0 - 0.32 * seam * (1.0 - smoothstep(0.1, 0.5, px)));
  // applyLampLight počítá stěny, vodorovná dlažba dostane od svítidla nad sebou víc
  ${nightOnly('diffuseColor.rgb *= 1.0 + 0.7 * uNight;')}
}
`;
