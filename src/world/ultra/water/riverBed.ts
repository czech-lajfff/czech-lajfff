// Dno a čára hladiny v Ultra. Textura země má řeku namalovanou tyrkysově a po pixelech, její rozmazaný okraj proto
// přečnívá nad skutečnou hladinu a pod nábřežím svítil jako rovný pruh. Zblízka ho i se směsí s okolním kamenem nahradí
// mokrý kámen, na který naváže dlažba svahu; z dálky (mimo detailní texturu) a mimo Ultra zůstává malba beze změny.
import { GROUND_MATERIAL } from '../../groundMaterialMask';

/** poměry r/g a b/g (lineární barvy), mezi nimiž se země bez určeného povrchu bere jako namalovaná voda */
const RED = [0.93, 0.965] as const, BLUE = [0.885, 0.95] as const;
const BED = [0.17, 0.158, 0.132] as const;

const smooth = ([a, b]: readonly [number, number], x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** podíl namalované vody v barvě země 0–1; stejný výpočet jako v shaderu */
export const paintedWater = (r: number, g: number, b: number): number =>
  (1 - smooth(RED, r / Math.max(g, 1e-3))) * smooth(BLUE, b / Math.max(g, 1e-3));

const f = (x: number): string => x.toFixed(3);
/** v Terrain.ts po výběru materiálu, před povrchy Ultra (groundPatch.ts); `dw` = podíl detailní textury */
export const RIVER_BED = /* glsl */ `
if (materialId == ${GROUND_MATERIAL.none} && dw > 0.0) {
  vec2 painted = diffuseColor.rb / max(diffuseColor.g, 0.001);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(${BED.map(f).join(', ')}), dw * (1.0 - smoothstep(${RED.map(f).join(', ')}, painted.x)) * smoothstep(${BLUE.map(f).join(', ')}, painted.y));
}
`;
