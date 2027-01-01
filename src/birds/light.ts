// Noční světlo ptáka (#1806): lampy jako na ostatní předměty, jen nízko nad zemí, a slabé světlo oblohy,
// aby byl i tmavý pták za letu rozeznat (hřbet víc než boky).
import type * as THREE from 'three';
import { applyLampLight } from '../world/lampLight';

export interface BirdLight {
  /** podíl světla lamp (1 nízko nad ulicí, 0 vysoko) */ lamp: { value: number };
  /** síla světla oblohy (0 ve dne) */ sky: { value: number };
}

/** o kolik výš nad povrchem světlo lamp výrazně slábne (m) */
const LAMP_REACH = 14;

export const lampShare = (above: number): number => Math.exp(-((Math.max(0, above) / LAMP_REACH) ** 2));

export function lightBird(material: THREE.MeshLambertMaterial): BirdLight {
  const light: BirdLight = { lamp: { value: 1 }, sky: { value: 0 } };
  applyLampLight(material, 'object');
  const prev = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.onBeforeCompile = (sh, r) => {
    prev.call(material, sh, r);
    sh.uniforms.uBirdLamp = light.lamp;
    sh.uniforms.uBirdSky = light.sky;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uBirdLamp; uniform float uBirdSky;')
      .replace('totalEmissiveRadiance += diffuseColor.rgb * vLampL;', 'totalEmissiveRadiance += diffuseColor.rgb * vLampL * uBirdLamp;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{
  float up = dot(normalize(normal), normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz));
  totalEmissiveRadiance += uBirdSky * (diffuseColor.rgb + 0.02) * vec3(0.75, 0.85, 1.0) * (0.45 + 0.55 * clamp(up, 0.0, 1.0));
}`);
  };
  material.customProgramCacheKey = () => `${key}|bird`;
  return light;
}
