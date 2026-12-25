// Sníh pod lampami v Ultra: čerstvá bílá vrací světlo lamp naplno a v noci by se přepálila. Tlumí se stejně jako na zemi
// (ugSnowTame v printGlsl.ts). Pro materiály se sněhem (surfaceWeather.ts) a lampami po bodech (lampLight.ts, vLampP).
import { nightOnly } from '../nightVariant';

/** `weight` = výraz s podílem sněhu 0–1; patří před `#include <emissivemap_fragment>` */
export const snowTame = (weight: string): string => nightOnly(`if (uSnowTop > 0.0 && uLampK.x + uLampK.y > 0.001) {
  float l = dot(lampAt(vLampP), vec3(0.3, 0.59, 0.11)) * (1.0 + 0.7 * uLampK.z);
  diffuseColor.rgb *= mix(1.0, 1.0 / (1.0 + 1.6 * max(0.0, l - 0.25)), ${weight});
}`);
