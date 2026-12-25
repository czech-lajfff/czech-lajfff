// Umělý trávník mimo Ultra (Terrain.ts); v Ultra ho kreslí ugPitch v ultra/groundShader.ts.
import { GROUND_MATERIAL } from './groundMaterialMask';
import { TURF_LINEAR } from './groundPaint';
import { nightOnly } from './nightVariant';

/**
 * Násobek barvy z textury země. Textura zůstává tlumená, protože podle ní `seasonTurf` umělý trávník pozná a sytější zelenou by
 * hra brala za živou trávu. Odstín odpovídá trávníku v Ultra.
 */
export const TURF_TINT = [1.42, 1.72, 1.04] as const;
/** v noci navíc: tmavý povrch by proti okolní trávě zčernal */
export const TURF_NIGHT = 0.6;
/** pokrývka, od které čáry mizí, a při které už nejsou vidět vůbec */
export const LINES_SNOW = [0.03, 0.35] as const;

const f = (v: number) => v.toFixed(4), [, , blue] = TURF_LINEAR;
/** modrá složka bílé čáry a živé trávy v textuře země */
const LINE_BLUE = 0.8, GRASS_BLUE = 0.084;
/**
 * Bod mapy na kraji čáry nebo hřiště je směs dvou barev; podle modré složky (čára ji má vyšší, tráva nižší) dostane jen svůj díl,
 * aby kolem čáry nevznikl tmavý lem a kolem hřiště světlý. Pod sněhem přejdou čáry do barvy trávníku: leží na nich pak stejně sněhu
 * jako vedle.
 */
export const TURF_BASE = /* glsl */ `
float turfTint = seasonTurf;
if (materialId == ${GROUND_MATERIAL.turf}) {
  float turfBlue = diffuseColor.b - ${f(blue)};
  float turfLine = smoothstep(0.0, 0.03, turfBlue) * smoothstep(${f(LINES_SNOW[0])}, ${f(LINES_SNOW[1])}, snowHere) * dw;
  turfTint = mix(seasonTurf, 1.0 - clamp(max(turfBlue / ${f(LINE_BLUE - blue)}, -turfBlue / ${f(blue - GRASS_BLUE)}), 0.0, 1.0), dw);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(${TURF_LINEAR.map(f).join(', ')}), turfLine);
  turfTint = max(turfTint, turfLine); seasonTurf = max(seasonTurf, turfLine);
}
diffuseColor.rgb *= mix(vec3(1.0), vec3(${TURF_TINT.map(f).join(', ')}), turfTint);
${nightOnly(`diffuseColor.rgb *= 1.0 + ${f(TURF_NIGHT)} * uNight * turfTint;`)}`;
