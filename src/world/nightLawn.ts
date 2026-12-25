import { nightOnly } from './nightVariant';

/**
 * Pod teplým světlem lamp a ve tmě oko sytou zeleň nevidí: trávník je v noci tlumený, našedlý a znatelně tmavší než
 * dlažba. Stejné pravidlo pro malovaný trávník i stébla Ultra; `color` = výraz vec3, shader musí mít `uLampK`.
 * Práh je nízko, aby se stejně ztlumil i okraj smíšený s cestou; jinak kolem cest zůstane světlý zelený lem.
 */
export const nightLawn = (color: string): string => nightOnly(`{
  float lawn = min(uLampK.x, 1.0) * smoothstep(0.02, 0.14, (${color}.g - max(${color}.r, ${color}.b)) / max(${color}.g, 0.001));
  vec3 dusk = dot(${color}, vec3(0.2126, 0.7152, 0.0722)) * vec3(0.66, 0.68, 0.52);
  ${color} = mix(${color}, dusk, 0.6 * lawn) * (1.0 - mix(0.28, 0.4, uLampK.z) * lawn);
}`);
