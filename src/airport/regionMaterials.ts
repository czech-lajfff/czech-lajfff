import * as THREE from 'three';
import { beaconInFogGLSL } from '../world/fogLight';
import { applySnow } from '../world/surfaceWeather';

/** LOD1/LOD2: kvádry bez oken, v noci slabě svítí stěny (dojem rozsvícených oken na dálku); flat shading bez normál */
export function regionFarMaterial(night: { value: number }): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, flatShading: true });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = night;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNight;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
float rbWall = 1.0 - step(0.5, abs(dot(normal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz))));
totalEmissiveRadiance += vec3(1.0, 0.78, 0.45) * rbWall * uNight * 0.1;`);
  };
  mat.customProgramCacheKey = () => 'region-far-buildings';
  applySnow(mat);
  return mat;
}

/** nejmenší bod (px); menší by v pohybu blikal */
const MIN_PX = 2.2;
/**
 * Jas bodu zvětšeného na nejmenší velikost: poměr ploch, takže světla dráhy, která z dálky splynou do pár pixelů,
 * nesvítí víc než zblízka. Dolní mez drží dráhu čitelnou na přiblížení, PAPI i s barvou.
 */
export const farDim = (px: number, papi: boolean): number => Math.max(papi ? 0.05 : 0.02, Math.min(1, (px / MIN_PX) ** 2));

export function lightMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uNight: { value: 0 }, uScale: { value: 400 }, ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog) },
    fog: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `attribute vec3 color; attribute float aSize; attribute float aPapi; uniform float uNight; uniform float uScale; uniform float fogFar;
      varying vec3 vCol; varying float vA; varying float vDim;
      void main(){
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vec3 d = cameraPosition - wp.xyz;
        float dist = length(d);
        vCol = color;
        float on = uNight;
        if (aPapi > 0.0) {
          float ang = atan(d.y, length(d.xz));
          vCol = ang > aPapi ? vec3(1.0, 0.97, 0.9) : vec3(1.0, 0.12, 0.08);
          on = 1.0;
        }
        // aPapi < 0 = pojezdová dráha, svítí jako lampy; dráha a přiblížení jsou silnější
        vA = on * ${beaconInFogGLSL('dist', 'aPapi < 0.0 ? 2.0 : 3.0')};
        vec4 mv = viewMatrix * wp;
        gl_Position = projectionMatrix * mv;
        float px = aSize * uScale / dist, k = min(px / ${MIN_PX}, 1.0);
        vDim = max(k * k, aPapi > 0.0 ? 0.05 : 0.02); // farDim
        gl_PointSize = vA > 0.01 ? clamp(px, ${MIN_PX}, 16.0) : 0.0;
      }`,
    fragmentShader: `varying vec3 vCol; varying float vA; varying float vDim;
      void main(){
        vec2 c = gl_PointCoord - 0.5;
        float r = dot(c, c);
        if (r > 0.25 || vA < 0.01) discard;
        gl_FragColor = vec4(vCol * vA * (1.0 - r * 2.5) * 2.2, 1.0);
        #include <display_color>
        #ifndef TONE_MAPPING
          gl_FragColor.rgb *= vDim; // jen v Ultra: tam se jas bodů sčítá bez stropu a záře z něj udělá kouli
        #endif
      }`,
  });
}
