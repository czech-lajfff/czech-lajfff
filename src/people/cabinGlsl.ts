import { nightOnly } from '../world/nightVariant';

/**
 * Lidé uvnitř vozu. Vůz MHD má rozsvíceno: stejná barva a síla jako na jeho stěnách a sedadlech (vehicles/ultra/carMaterials.ts),
 * od stropu shora. Pouliční lampa svítí dovnitř jen okny, stejně jako na palubní desku. `light` = síla světla vozu 0–1,
 * `inside` = 1 ve voze; obojí GLSL výraz, 0 nic nemění. Za `emissivemap_fragment`.
 */
export const CABIN_GLSL = (light: string, inside: string): string => `if (${inside} > 0.0) {
  totalEmissiveRadiance += diffuseColor.rgb * vec3(0.95, 0.84, 0.68) * ${light} * (0.72 + 0.28 * inverseTransformDirection(normal, viewMatrix).y);
  ${nightOnly(`totalEmissiveRadiance -= diffuseColor.rgb * vLampL * 0.72 * ${inside};`)}
}`;
