// Přepínání podrobné země: materiál silnic a terénu zůstává týž (počasí, lampy a kontaktní stíny ho už upravily),
// v Ultra se do jeho shaderu přidá kód z `ultraGround.ts` a program se přeloží předem.
import * as THREE from 'three';
import { ultraMode } from '../../render/ultraMode';
import { loadLate } from '../../core/loadLate';
import { prepareUltraStatus, type LinkStatus } from './prepare';
import { TERRAIN_SNOW } from '../groundTread';
import { BED_REACH, bedEdgeGlsl } from './green/bedPlan';
import { GROUND_MATERIAL } from '../groundMaterialMask';
import { RIVER_BED } from './water/riverBed';
import type { GroundKit } from './ultraGround';

type Shader = THREE.WebGLProgramParametersWithUniforms;
interface Target { mat: THREE.MeshStandardMaterial; geometry: () => THREE.BufferGeometry | undefined; scene: () => THREE.Object3D | null; probe?: THREE.MeshStandardMaterial }

const targets: Target[] = [];
let kit: GroundKit | null = null;
let live = false, probing = false;
/** podle něj se pozná program podrobné země */
const ULTRA_MARK = '#define ULTRA_GROUND';

/** Přechod má jen celé pruhy a na obou koncích stejnou mezeru. Bez toho pruhy začínají u kraje vozovky a poslední
 *  zůstane uříznutý (délka je v aCurb.x, u obrubníku zůstává 17 cm volných). */
export const ZEBRA_FIT = `if (vCurb.x > 0.0) {
      float zn = max(1.0, floor(vCurb.x + 0.16));
      gZebra = 0.5 * (vCurb.x - zn + 0.5); v -= gZebra;
      if (v < 0.0 || v > zn - 0.5 + fv) discard;
    }`;

const replace = (sh: Shader, from: string, to: string): void => {
  if (!sh.fragmentShader.includes(from)) throw new Error(`Země Ultra: v shaderu chybí ${from.slice(0, 60)}`);
  sh.fragmentShader = sh.fragmentShader.replace(from, () => to);
};

/** volat na konci onBeforeCompile silnic a terénu, před úpravami počasí; mimo Ultra shader nemění */
export function patchGround(sh: Shader, which: 'road' | 'terrain' | 'cut'): void {
  if (!kit || !(live || probing)) return;
  const g = kit.glsl;
  Object.assign(sh.uniforms, kit.uniforms);
  sh.fragmentShader = `${ULTRA_MARK}\n${sh.fragmentShader}`;
  if (which === 'cut') {
    // vozovka v zářezu před tunelem (tunnelMesh.ts): týž asfalt jako ulice, na kterou navazuje
    replace(sh, '/* povrch zářezu */', g.cut);
    replace(sh, '/* drsnost zářezu */', g.cutRough);
    replace(sh, 'void main() {', `${g.common}\nvoid main() {`);
    return;
  }
  if (which === 'road') {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aCurb; varying vec2 vCurb;').replace('vec3 objectNormal = vec3(0.0, 1.0, 0.0);', 'vCurb = aCurb;\nvec3 objectNormal = vec3(0.0, 1.0, 0.0);');
    replace(sh, 'diffuseColor.rgb *= pow(vColor.rgb, vec3(2.2));', 'diffuseColor.rgb *= pow(vColor.rgb, vec3(2.2)); vec3 roadBase = diffuseColor.rgb; vec2 gLidP = vec2(9.0); float gLidK = 0.0, gZebra = 0.0;');
    replace(sh, 'float st = 1.0 - smoothstep(0.5 - fv', `${ZEBRA_FIT}\n    float st = 1.0 - smoothstep(0.5 - fv`);
    replace(sh, 'vec2 ribs = abs(', 'gLidP = lid; gLidK = vMask * (1.0 - smoothstep(0.12, 0.38, aa));\n      vec2 ribs = abs(');
    replace(sh, 'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.8, 0.79, 0.75), clamp(paint', `${g.road}\n  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.8, 0.79, 0.75), clamp(paint`);
    replace(sh, '#define GROUND_SNOW roadSnow', '');
  } else {
    // zblízka v záhonech rostou květiny (green/flowerBeds.ts), pod nimi je jen kyprá zem; skvrny květů až za jejich dosahem
    replace(sh, 'flower, smoothstep(0.45, 0.6, nFine.b))', `flower, smoothstep(0.45, 0.6, nFine.b)) * bedFar + vec3(0.075, 0.052, 0.036) * (0.75 + 0.5 * nFine.r) * (1.0 - bedFar)`);
    replace(sh, 'vec3 gc = gcol.rgb;', g.pitchGround + 'vec2 bedPixel = fwidth(duv);\nfloat bedRim = dw > 0.0 ? bedEdge(gcol.rgb) * dw : 0.0;\nvec3 bedFree = bedLawn(gcol.rgb);\nif (dw > 0.0 && (bedRim > 0.0 || distance(bedFree, gcol.rgb) > 0.004)) {\n  if (bedNear(duv, bedPixel)) gcol.rgb = mix(gcol.rgb, bedFree, dw); else bedRim = 0.0;\n}\nvec3 gc = gcol.rgb;');
    replace(sh, 'int materialId = dw > 0.0 ? groundMaterialAt(duv) : 0;', `int materialId = dw > 0.0 ? groundMaterialAt(duv) : 0;\nif (materialId == ${GROUND_MATERIAL.bed}) materialId = ${GROUND_MATERIAL.none};\nif (pitchMaterial >= 0) materialId = pitchMaterial;`);
    replace(sh, 'if (bed > 0.0) {', 'bed = max(bed, bedRim);\nif (bed > 0.0) {');
    replace(sh, 'void main() {', `${bedEdgeGlsl('uBed')}\nvoid main() {`);
    replace(sh, 'vec3 flower =', `float bedFar = smoothstep(${(BED_REACH - 18).toFixed(1)}, ${(BED_REACH - 4).toFixed(1)}, distance(vWPos, cameraPosition));\n  vec3 flower =`);
    replace(sh, '#include <alphamap_fragment>', `${RIVER_BED}${g.terrain}${g.pitchLinesOver}\n#include <alphamap_fragment>`);
    replace(sh, TERRAIN_SNOW, g.terrainSnow);
    replace(sh, 'void main() {', `${g.pitchCommon}\nvoid main() {`);
  }
  replace(sh, 'void main() {', `${which === 'road' ? 'varying vec2 vCurb;\n' : ''}${g.common}${g.snowCommon}${which === 'road' ? g.roadSnow : ''}${g.mud}\nvoid main() {`);
  // Noční terén se třemi stínovými mapami je na hranici 16 textur. Zrno dodává uGnd, atlas běžných povrchů proto odpadne.
  replace(sh, 'texture2D(uSurfaceAtlas, surfaceAtlasUv(slot, world, tileSize)).rgb', 'meanColor');
  // makro jen přes vlastní chunk: počasí si potom drsnost upraví samo
  replace(sh, '#include <roughnessmap_fragment>', `#define roughness (gRough >= 0.0 ? gRough : roughness)\n#include <roughnessmap_fragment>\n#undef roughness\n${g.rough}`);
  replace(sh, '#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n#ifdef USE_ENVMAP\nmetalnessFactor = max(metalnessFactor, gMetal);\n#endif');
  replace(sh, '#include <normal_fragment_maps>', `${g.normal}\n#include <normal_fragment_maps>`);
  replace(sh, '#include <lights_fragment_end>', `#include <lights_fragment_end>\n${g.light}`);
}

/** obrubníky z geometrie silnic (curbs.ts); null mimo Ultra */
export const groundCurbs = (): GroundKit['curbs'] | null => (live && kit ? kit.curbs : null);

/** přihlásí materiál, který volá patchGround */
export function ultraGround(mat: THREE.MeshStandardMaterial, geometry: Target['geometry'], scene: Target['scene']): void {
  const key = mat.customProgramCacheKey;
  mat.customProgramCacheKey = () => key.call(mat) + (live ? '|ultra-zeme' : '');
  targets.push({ mat, geometry, scene });
  if (targets.length > 1) return;
  ultraMode.register({
    name: 'země', part: 'ground',
    load: () => loadLate(() => import('./ultraGround')).then((m) => m.loadGroundKit()),
    apply: (k, current) => {
      if (tooMuch) { k.release(); return; }
      kit = k;
      return warm(current).then(status => {
        if (!current()) return;
        if (status === 'failed') giveUpGround();
        else if (status === 'linked') toggle(true);
      });
    },
    remove: () => toggle(false),
    unload: (k) => { kit = null; k.release(); },
  });
}

let tooMuch = false;

/** Karta podrobnou zem neunese: do konce běhu zůstane běžná, město se nesmí kreslit na černé ploše. */
export function giveUpGround(): void {
  if (tooMuch) return;
  tooMuch = true;
  console.warn('Ultra: podrobnou zem grafická karta neunese, zůstává běžná.');
  toggle(false);
  const current = kit;
  kit = null;
  current?.release();
}

/** Program sestavený až za běhu (jiný počet stínů nebo odrazy) může selhat, i když ty připravené prošly. */
export function watchGroundErrors(r: THREE.WebGLRenderer): void {
  r.debug.onShaderError = (gl, program, vertex, fragment) => {
    const log = [gl.getProgramInfoLog(program), gl.getShaderInfoLog(vertex), gl.getShaderInfoLog(fragment)].filter(Boolean).join('\n').trim();
    if (gl.getShaderSource(fragment)?.includes(ULTRA_MARK)) { console.warn(log); giveUpGround(); }
    else console.error(`THREE.WebGLProgram: Shader Error\n${log}`);
  };
}

function toggle(on: boolean): void {
  if (tooMuch) on = false;
  if (live === on) return;
  live = on;
  for (const t of targets) t.mat.needsUpdate = true;
}

/** Program se hledá podle klíče, přeloží ho proto dvojník materiálu; herní materiál mezitím kreslí dál beze změny. */
async function warm(current: () => boolean): Promise<LinkStatus> {
  const jobs = targets.map((t) => {
    if (!t.probe) {
      const { mat } = t, p = t.probe = mat.clone();
      p.onBeforeCompile = mat.onBeforeCompile;
      const key = mat.customProgramCacheKey;
      p.customProgramCacheKey = () => key.call(mat) + (live ? '' : '|ultra-zeme');
      (p as unknown as { defines: object }).defines = { ...(mat as unknown as { defines: object }).defines };
    }
    probing = true;
    try { return prepareUltraStatus(t.geometry(), [t.probe], t.scene(), undefined, current); } finally { probing = false; }
  });
  const statuses = await Promise.all(jobs);
  return statuses.includes('failed') ? 'failed' : statuses.includes('pending') ? 'pending' : 'linked';
}
