// Odlesk displejů řízeného vozu na tom, co je v kabině a nekreslí to dávka vozidel (ruce a rukávy řidiče).
import * as THREE from 'three';

/** těžiště displejů ve světě; `w` = síla, 0 = displeje v noci nesvítí nebo hráč neřídí */
export const screenWorld = { value: new THREE.Vector4() };
/** síla odlesku; do 1,2 není na desce vidět, od 7 přesvítí lesklé knoflíky */
export const SCREEN_GLOW = 3;
/** těžiště displejů napříč vozem (m, řidič sedí na +x); výšku a délku má každý vůz v textuře údajů */
export const SCREEN_X = 0.16;
/** barva odlesku, stejná jako na desce (carMaterials.ts) */
export const SCREEN_TINT = 'vec3(0.5, 0.72, 1.0)';
/** úbytek se vzdáleností (m) */
export const screenFalloff = (far: string): string => `(1.0 + 14.0 * ${far} * ${far})`;

/** Za `emissivemap_fragment` materiálu, který má `normal` a `vViewPosition`; `sh.uniforms.uScreenWorld = screenWorld`. */
export const SCREEN_GLOW_UNIFORM = 'uniform vec4 uScreenWorld;';
export const SCREEN_GLOW_GLSL = `if (uScreenWorld.w > 0.0) {
  vec3 toward = (viewMatrix * vec4(uScreenWorld.xyz, 1.0)).xyz + vViewPosition; float far = length(toward) + 1e-3;
  totalEmissiveRadiance += diffuseColor.rgb * ${SCREEN_TINT} * uScreenWorld.w * max(dot(normal, toward / far) * 0.7 + 0.3, 0.0) / ${screenFalloff('far')};
}`;
