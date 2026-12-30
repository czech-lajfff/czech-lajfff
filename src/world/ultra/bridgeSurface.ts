// Povrch mostů v Ultra: na vozovkách a chodnících stejný asfalt a dlažba jako v ulicích (groundShader.ts), v zimě udusaný
// a rozježděný sníh místo čerstvé bílé, která pod lampami přepálila celou mostovku. Vkládá se do hotového materiálu mostů
// (Bridges.ts), který už má sníh i lampy. Síť mostů, počet kreslení ani ostatní kvality se nemění.
import * as THREE from 'three';
import { TROJA_CONCRETE, TROJA_PAVING } from '../trojaFootbridges';
import { bridgeLanes } from '../bridgeSnow';
import { COVER_ASPHALT } from '../stefanikRoadSurface';
import { GROUND_SURFACES, groundGlsl, tramRailGlsl } from './groundShader';
import { kampaSnowGlsl } from './kampaSnow';
import { RAIL_ALPHA_SCALE, RAIL_CENTRE } from './railUltra';
import { snowTame } from './snowTame';
import { acquireGroundStack, groundUniform } from './ultraGround';

type Shader = THREE.WebGLProgramParametersWithUniforms;

/** barvy ploch v dávce mostů: vozovka, chodník Palackého mostu, obrubník, chodníky a mostovky, dlažba, kolejnice, beton a dlažba zdi v Troji */
export const BRIDGE_FLOORS = ['#48484a', '#6f6e6a', '#98938a', '#8a8378', '#a39b90', '#77767a', TROJA_CONCRETE, TROJA_PAVING];

/** asfalt krytu v textuře (stefanikRoadSurface.ts) */
const ASPHALT = new THREE.Color(COVER_ASPHALT);
const STONE = `${GROUND_SURFACES.indexOf('stone')}.0`;

const surface = /* glsl */ `
{
  // most se známým směrem jízdy: q = napříč a podél v metrech; derivace patří mimo podmínku podle plochy
  ${bridgeLanes}
  vec2 dx = dFdx(vBW.xz), dy = dFdy(vBW.xz); float px = max(length(dx), length(dy)), up = normalize(vBN).y;
  bridgeLying = smoothstep(0.3, 0.62, up);
  gEye = vBW - cameraPosition; gDist = length(gEye);
  // vzdálenost od osy koleje z alfy rozšířených kolejnic (railUltra.ts); derivace patří mimo podmínky
  float railAlpha = 1.0;
#ifdef USE_COLOR_ALPHA
  railAlpha = vColor.a;
#endif
  float railU = ${RAIL_CENTRE} + (railAlpha - 0.5) / ${RAIL_ALPHA_SCALE}.0; vec2 railD = vec2(dFdx(railU), dFdy(railU));
  if (up > 0.7) {
    int floorKind = -1;
    for (int i = 0; i < ${BRIDGE_FLOORS.length}; i++) if (bridgeTone(vColor.rgb, uBridgeFloor[i])) floorKind = i;
    // chodníky mostu Legií mají mozaiku (OSM surface=sett), dlažba Karlova mostu a Čertovky větší kostky, jinde převažuje asfalt
    // mostek na Kampu má vlastní vozovku, obrubníky a mozaiku v jedné barvě dávky (kampaPaving.ts)
    bool kampa = bridgeTone(vColor.rgb, uKampa), paved = floorKind == 4 || floorKind == 3 && legii; vec3 tone = vColor.rgb, k = vec3(1.0);
    bool drive = floorKind == 0; int mode = floorKind == 4 ? 6 : 2; float grain = 0.5; vec3 joint = vec3(0.64, 0.60, 0.52); vec2 slab = vBW.xz;
    if (kampa) {
      k = kampaSpot(vBW.xz); q = k.xy; turn = kampaTurn; tone = kampaTone(k, px); paved = k.z < 0.0 || k.z > 0.2;
      if (k.z < 0.0) { drive = true; mode = 0; grain = 0.75; joint = vec3(0.62, 0.57, 0.48); }
      else if (paved) mode = k.z - 0.2 < kampaWalk(k) ? 2 : 6;
      else { floorKind = 2; slab = q; tone *= 1.0 - 0.6 * smoothstep(0.490, 0.496, abs(fract(q.y) - 0.5)) * (1.0 - smoothstep(0.02, 0.10, px)); }
      diffuseColor.rgb = tone;
    }
    if (floorKind == 5 && railAlpha < 0.9) {
      float u = railU, v = vBW.x + vBW.z, fu = max(abs(railD.x) + abs(railD.y), 1e-4);
      // směr od osy koleje ven je gradient u v rovině xz
      vec2 lat = vec2(dy.y * railD.x - dx.y * railD.y, dx.x * railD.y - dy.x * railD.x) * sign(dx.x * dy.y - dx.y * dy.x);
      lat = dot(lat, lat) > 0.0 ? normalize(lat) : vec2(1.0, 0.0);
      gToWorld = mat2(lat, vec2(-lat.y, lat.x)); gRough = 0.5; bridgeRail = 1.0;
${tramRailGlsl('true')}      diffuseColor.rgb *= mix(1.0, gCav, 0.35);
    } else if (paved) {
      gToWorld = turn; ugSetup(q, dx * turn, dy * turn);
      diffuseColor.rgb = tone * ugPave(q, mode, grain, joint) * mix(1.0, gCav, 0.35);
    } else if (floorKind == 0 || floorKind == 1 || floorKind == 3 || floorKind == 6) {
      ugSetup(vBW.xz, dx, dy);
      diffuseColor.rgb *= ugAsphalt(vBW.xz, 0.0);
    } else if (floorKind == 2 || floorKind == 7) {
      ugSetup(vBW.xz, dx, dy);
      diffuseColor.rgb *= mix(vec3(1.0), ugTint(${STONE}, slab, 1.3), 0.85) * (0.9 + 0.2 * ugNoise(vBW.xz * 1.7)); gRough = 0.8;
    }
    if (uSnowTop > 0.0 && (floorKind >= 0 || kampa)) {
      bridgeTrodden = 1.0;
      if (floorKind == 5) bridgeSnow = 0.04; // hlavu kolejnice kola čistí
      else if (drive && kampa) { // celá barva i se sněhem je hotová tady, applySnow ji už nezmění
        bridgeSnow = kampaSnow(diffuseColor.rgb, k, vBW.xz, px, uSnowTop, bridgeSlope) / uSnowTop;
        bridgeOwn = vec4(diffuseColor.rgb, 1.0);
      } else if (drive) {
        // stopy kol po směru jízdy; jinde materiál směr nezná a drží průměr stop
        float n = ugNoise(lanes ? vec2(q.x * 1.7, q.y * 0.12) : vBW.xz * 0.83), m = ugNoise(vec2(q.x * 5.0 + 9.0, q.y * 0.45));
        float wheel = abs(q.x) > 2.0 * lane + 0.1 ? 0.8 : legii && abs(q.x) > lane ? 0.6 : abs(abs(mod(q.x, lane) - lane * 0.5) - 0.76);
        float ridge = lanes ? mix(smoothstep(0.12, 0.52, wheel + 0.34 * (n - 0.5) + 0.16 * (m - 0.5)), 0.55, smoothstep(0.15, 0.6, px)) : 0.55;
        bridgeSnow = 0.02 + ridge * (0.08 + 0.26 * n);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.122, 0.118, 0.112), uSnowTop * (0.16 + 0.30 * ridge));
      }
    }
  }
}`;

// odrazivost udusaného sněhu je stejná jako na zemi
const snow = 'mix(mix(vec3(0.84, 0.865, 0.91), vec3(0.552, 0.568, 0.597) * (0.84 + 0.32 * ugNoise(vBW.xz * 0.55)), bridgeTrodden), bridgeOwn.rgb, bridgeOwn.w)';

type GroundRef = THREE.Texture | THREE.IUniform<THREE.Texture | null>;

export function patchBridge(sh: Shader, stack: GroundRef): void {
  const put = (from: string, to: string): void => {
    if (sh.fragmentShader.split(from).length !== 2) throw new Error(`Mosty Ultra: v shaderu není právě jednou ${from}`);
    sh.fragmentShader = sh.fragmentShader.replace(from, () => to);
  };
  sh.uniforms.uGnd = 'value' in stack ? stack : { value: stack };
  sh.uniforms.uBridgeFloor = { value: BRIDGE_FLOORS.map((c) => new THREE.Color(c)) };
  put('void main() {', `#define BRIDGE_ULTRA
uniform vec3 uBridgeFloor[${BRIDGE_FLOORS.length}]; float bridgeSnow = 0.8, bridgeTrodden = 0.0, bridgeLying = 0.0, bridgeRail = 0.0; vec2 bridgeSlope = vec2(0.0); vec4 bridgeOwn = vec4(0.0);\n${groundGlsl.common}\n${kampaSnowGlsl}\nvoid main() {`);
  put('#include <roughnessmap_fragment>', `${surface}
#include <roughnessmap_fragment>
if (gRough >= 0.0) roughnessFactor = min(roughnessFactor, mix(gRough, 0.92, uSnowTop * bridgeSnow)); // mokro z počasí se vloží před tento řádek, jeho lesk zůstává`);
  put('snowTop = uSnowTop * bridgeKeep;', 'snowTop = uSnowTop * bridgeSnow;');
  put('vec3(0.84, 0.865, 0.91)', snow);
  put('#include <normal_fragment_maps>', `if (gRough >= 0.0) normal = normalize(normal + (viewMatrix * vec4(gN - vec3(0.0, 1.0, 0.0), 0.0)).xyz * (1.0 - uSnowTop * bridgeSnow));
if (bridgeOwn.w > 0.0) normal = normalize(normal - (viewMatrix * vec4(bridgeSlope.x, 0.0, bridgeSlope.y, 0.0)).xyz * uSnowTop * bridgeSnow);
#include <normal_fragment_maps>`);
  // pojížděná hlava odráží prostředí jako v ulici (groundPatch.ts)
  put('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
#ifdef USE_ENVMAP
metalnessFactor = max(metalnessFactor, gMetal);
#endif`);
  // stín ve žlábku jako v ulici
  put('#include <lights_fragment_end>', `#include <lights_fragment_end>
if (bridgeRail > 0.0) { reflectedLight.directDiffuse *= gSun; reflectedLight.directSpecular *= gSun; reflectedLight.indirectDiffuse *= gCav; reflectedLight.indirectSpecular *= gCav; }`);
  // i koruny zábradlí a římsy: leží na nich čerstvý sníh, ale lampa ho nesmí přepálit
  put('#include <emissivemap_fragment>', `${snowTame('uSnowTop * bridgeSnow * bridgeLying')}\n#include <emissivemap_fragment>`);
}

/**
 * Kryt Štefánikova mostu a jeho předpolí (stefanikSurface.ts): kresba leží v textuře, asfalt i sjetý nátěr dostanou stejné
 * zrno, praskliny a lesk jako ulice vedle. Barva asfaltu v textuře už odpovídá průměru ulice.
 */
export function patchCover(sh: Shader, stack: GroundRef): void {
  const put = (from: string, to: string): void => {
    if (sh.fragmentShader.split(from).length !== 2) throw new Error(`Kryt mostu Ultra: v shaderu není právě jednou ${from}`);
    sh.fragmentShader = sh.fragmentShader.replace(from, () => to);
  };
  sh.uniforms.uGnd = 'value' in stack ? stack : { value: stack };
  put('void main() {', `${groundGlsl.common}\nvoid main() {`);
  put('#include <roughnessmap_fragment>', `{
  vec2 p = vSnowXZ; gEye = (vec4(-vViewPosition, 0.0) * viewMatrix).xyz; gDist = length(gEye);
  ugSetup(p, dFdx(p), dFdy(p));
  float paint = smoothstep(0.16, 0.45, dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11)));
  vec3 road = ugAsphalt(p, 0.0), ground = vec3(${ASPHALT.toArray().map((v) => v.toFixed(5)).join(', ')});
  // stejně sjetý nátěr jako na ulici (groundShader.ts)
  float rub = ugNoise(p * 7.0) * 0.45 + ugNoise(p * 31.0) * 0.35 + 0.2 * ugNoise(p * 1.1);
  float gone = smoothstep(0.50, 0.72, rub) * 0.85 * (1.0 - smoothstep(0.02, 0.12, gMajor));
  diffuseColor.rgb = mix(diffuseColor.rgb * mix(road, vec3(1.0), paint), ground * road, paint * gone);
  gRough = mix(gRough, 0.58, paint * (1.0 - gone) * 0.8); gN = normalize(mix(gN, vec3(0.0, 1.0, 0.0), paint * (1.0 - gone) * 0.45));
}
#include <roughnessmap_fragment>
roughnessFactor = min(roughnessFactor, mix(gRough, 0.92, uSnowTop)); // mokro z počasí se vloží před tento řádek, jeho lesk zůstává`);
  put('#include <normal_fragment_maps>', `normal = normalize(normal + (viewMatrix * vec4(gN - vec3(0.0, 1.0, 0.0), 0.0)).xyz * (1.0 - uSnowTop));
#include <normal_fragment_maps>`);
}

export interface BridgeSurfaceKit { patch: (sh: Shader) => void; release: () => void }

/** stáhne společné textury země a vrátí úpravu shaderu s funkcí pro uvolnění držení pole */
export async function loadBridgeSurface(): Promise<BridgeSurfaceKit> {
  const { release } = await acquireGroundStack();
  return { patch: (sh) => patchBridge(sh, groundUniform), release };
}
export async function loadCoverSurface(): Promise<BridgeSurfaceKit> {
  const { release } = await acquireGroundStack();
  return { patch: (sh) => patchCover(sh, groundUniform), release };
}
