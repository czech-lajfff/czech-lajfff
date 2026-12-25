import * as THREE from 'three';
import { SkyColors } from '../world/skyLight';

const glassPattern = `vec3 glassColor(vec2 glass) {
      vec2 uv = glass * vec2(2.6,1.7);
      vec2 tile = vec2(uv.x+uv.y,uv.x-uv.y);
      vec2 edge = min(fract(tile),1.-fract(tile));
      float lead = smoothstep(.015,.045+min(.09,fwidth(tile.x)),min(edge.x,edge.y));
      float idx = mod(floor(tile.x)+2.*floor(tile.y),4.);
      vec3 enamel = idx < 1. ? vec3(.12,.38,.78) : idx < 2. ? vec3(.78,.12,.17) : idx < 3. ? vec3(.98,.63,.17) : vec3(.13,.60,.46);
      float medallion = length(vec2(glass.x,mod(glass.y+.8,1.6)-.8));
      enamel = mix(enamel,vec3(.98,.78,.34),1.-smoothstep(.04,.09,abs(medallion-.43)));
      return mix(vec3(.05),enamel,lead);
}
`;

// Sdílené programy, pouze jedna aktivní kapesní scéna. Rozměry jsou v metrech.
export const roomLight = { value: new THREE.Vector4() }; // poloviční šířka, délka, sin(výšky Slunce), propustnost
export const roomMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .86 });
roomMaterial.userData.shared = true;
roomMaterial.onBeforeCompile = shader => {
  shader.uniforms.roomLight = roomLight;
  shader.vertexShader = 'attribute float surface; varying float kind; varying vec3 p;\n' + shader.vertexShader
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nkind = surface; p = position;');
  shader.fragmentShader = 'uniform vec4 roomLight; varying float kind; varying vec3 p;\n' + glassPattern + shader.fragmentShader
    .replace('#include <color_fragment>', `#include <color_fragment>
      if (kind > 1.5) {
        bool wood = kind < 2.5;
        vec2 uv = p.xz / (wood ? vec2(.32,2.4) : vec2(.85));
        if (wood) uv.y += mod(floor(uv.x),2.)*.5;
        vec2 cell = floor(uv), edge = min(fract(uv),1.-fract(uv));
        vec2 seam = smoothstep(vec2(0.),min(fwidth(uv),vec2(.07))+.009,edge);
        float grain = wood ? sin(p.x*115.+3.*sin(p.z*2.+cell.x)) : sin(p.x*12.+2.*sin(p.z*7.));
        grain *= 1.-smoothstep(.025,.12,fwidth(p.x));
        diffuseColor.rgb *= (.89+.07*mod(cell.x+cell.y,2.)+.045*grain) * mix(.65,1.,seam.x*seam.y);
        if (kind > 3.5 && roomLight.z > 0.) {
          // Průmět bočních oken (rozteč 7 m); nízké slunce posune stopu hlouběji do lodi.
          float x = p.x + roomLight.x;
          float y = x * roomLight.z / max(.18,sqrt(max(0.,1.-roomLight.z*roomLight.z)));
          float z = mod(p.z+roomLight.y*.5-3.+3.5,7.)-3.5;
          float patchLight = smoothstep(2.8,3.3,y)*(1.-smoothstep(8.,9.,y))*(1.-smoothstep(.94,1.3,abs(z)));
          diffuseColor.rgb += patchLight * roomLight.z * roomLight.w * glassColor(vec2(z,y-6.));
        }
      } else if (kind > .5) {
        diffuseColor.rgb *= .97 + .026*sin(dot(p,vec3(19.,33.,21.))+2.*sin(dot(p,vec3(7.,11.,17.))));
      }`);
};

export const stainedGlass = new THREE.MeshBasicMaterial({ vertexColors: true });
stainedGlass.userData.shared = true;
stainedGlass.onBeforeCompile = shader => {
  shader.vertexShader = 'attribute vec2 glassCoord; varying vec2 glass;\n' + shader.vertexShader
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nglass = glassCoord;');
  shader.fragmentShader = 'varying vec2 glass;\n' + glassPattern + shader.fragmentShader
    .replace('#include <color_fragment>', `#include <color_fragment>
      diffuseColor.rgb *= glassColor(glass);`);
};

// Jedna virtuální uliční fronta v prostoru místnosti: sousední tabulky ukazují navazující pohled.
const sky = new SkyColors().at(45);
const horizon = { value: new THREE.Color().copy(sky.horizon) };
const zenith = { value: new THREE.Color().copy(sky.top) };
export function updateWindowSky(elevation: number, cloud: number) {
  sky.at(THREE.MathUtils.radToDeg(elevation));
  const grey = sky.horizon.r * .21 + sky.horizon.g * .72 + sky.horizon.b * .07;
  sky.sky.setScalar(grey * .7);
  horizon.value.copy(sky.horizon).lerp(sky.sky, cloud);
  zenith.value.copy(sky.top).lerp(sky.sky, cloud);
}

/** barva světla za okny (Ultra jí svítí do místnosti) */
export const windowTint = horizon.value;

export const windowMaterial = new THREE.MeshBasicMaterial();
windowMaterial.userData.shared = true;
windowMaterial.onBeforeCompile = shader => {
  shader.uniforms.streetHorizon = horizon;
  shader.uniforms.streetZenith = zenith;
  shader.vertexShader = 'varying vec3 pane;\n' + shader.vertexShader.replace('#include <begin_vertex>',
    '#include <begin_vertex>\npane = position;');
  shader.fragmentShader = 'uniform vec3 streetHorizon, streetZenith; varying vec3 pane;\n' + shader.fragmentShader
    .replace('#include <color_fragment>', `#include <color_fragment>
      vec3 ray = pane - cameraPosition;
      vec2 street = pane.zy + 12. * ray.zy / max(.3, abs(ray.x));
      float house = floor(street.x / 12.);
      float eaves = 5.2 + mod(house, 3.) * 1.4;
      float roof = eaves + 1.5 - .65 * abs(fract(street.x / 12.) * 2. - 1.);
      vec2 bay = abs(fract(street / vec2(2.4,2.7)) - .5);
      vec2 aa = clamp(fwidth(street),vec2(.02),vec2(.35));
      vec2 sash = 1. - smoothstep(vec2(.19,.27),vec2(.19,.27)+aa*.35,bay);
      vec3 plaster = mix(vec3(.71,.55,.39),vec3(.76,.71,.61),mod(house,2.));
      float mullion = smoothstep(.015,.035+aa.x*.2,bay.x);
      float fanlight = smoothstep(.012,.035+aa.y*.2,abs(bay.y-.12));
      vec3 facade = mix(plaster,vec3(.15,.20,.22),sash.x*sash.y*mullion*fanlight);
      facade *= .87 + .13*smoothstep(.02,.07+aa.y*.2,abs(fract(street.y/2.7)-.18));
      facade = mix(facade,vec3(.38,.19,.12),smoothstep(eaves,eaves+aa.y,street.y));
      facade = mix(vec3(.34,.32,.30),facade,smoothstep(0.,aa.y,street.y));
      vec3 skyColour = mix(streetHorizon,streetZenith,smoothstep(0.,.85,normalize(ray).y));
      diffuseColor.rgb = mix(facade * streetHorizon,skyColour,smoothstep(roof,roof+aa.y,street.y));`);
};
