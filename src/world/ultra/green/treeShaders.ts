// Shadery stromů Ultra: kůra podle druhu, větvičky a listy s prosvítáním Slunce, vítr, sníh, jinovatka a světlo lamp.
// Oba materiály vycházejí z MeshStandardMaterial, takže mají kaskádové stíny, opar i odlesky jako zbytek města.
import * as THREE from 'three';
import { TREE_KINDS, type TreeKind } from '../../treeKinds';
import { SCREEN_DOOR } from '../../lodDither';
import { applySeeThrough } from '../../seeThrough';
import { lampUniforms, lampVertexGlsl } from '../../lampLight';
import { hex } from '../../seasons';
import { surfaceUniforms } from '../../surfaceWeather';
import { TREE_SHAPE } from '../../treeShapes';
import { LOD_BAND } from '../../viewLod';
import { HEDGE_GLSL, LEAF_KINDS } from './treeGrow';
import { TWIG_CELL, TWIG_COLS, TWIG_ROWS } from './twigAtlas';

const N = LEAF_KINDS.length;
/** pásmo prolnutí dvou úrovní (m) */
export const BAND = 8;

/**
 * Kůra: vrstva `kura.webp`, opakování na metr (záporné = kresba napříč kmenem, vodorovné proužky třešně), tón, barva tenkých
 * větví. Bez posledního čísla tón násobí fotografii. S ním je to výsledná průměrná barva kmene a číslo říká, kolik barevných
 * skvrn z fotografie zůstane: násobek rezavé fotografie a hnědého tónu dělal kmeny oranžové.
 */
const BARK: Record<string, [layer: number, repeat: number, tint: string, young: string, stain?: number]> = {
  lipa: [0, 1.1, '#c2b5a6', '#6b5e50'], jirovec: [4, 0.8, '#6e665d', '#6a5e51', 0.3], platan: [2, 0.6, '#f2ecd8', '#8d8468'], javor: [7, 1, '#776e64', '#6e6256', 0.5],
  dub: [1, 0.9, '#6b635a', '#6a6054', 0.5], topol: [0, 0.8, '#d0c6b6', '#81786a'], briza: [5, 0.9, '#ffffff', '#5d463b'], vrba: [1, 0.7, '#756b5c', '#a08a4c', 0.5],
  ovocny: [4, 1.6, '#665c54', '#594c45', 0.3], tresen: [7, -1.5, '#5e534d', '#5a4a43', 0.3], akat: [1, 0.65, '#6e6456', '#665b4f', 0.5], jinan: [7, 0.8, '#7b7164', '#7d7160', 0.5],
  smrk: [6, 1.1, '#74695e', '#6c5a48', 0.35], borovice: [3, 0.7, '#75695e', '#8d6a4c', 0.25], tis: [6, 1.4, '#6f5546', '#5d4a36', 0.5], modrin: [3, 0.9, '#7b6a5e', '#8d7250', 0.4], ker: [7, 2, '#6b6156', '#6a5b4c', 0.5],
  kulovity: [7, 1.4, '#776e64', '#6e6256', 0.4],
  plot: [7, 2, '#6b6156', '#6e5f4e', 0.5], plot_zeleny: [7, 2, '#6b6156', '#66614c', 0.5],
};
const color = (h: string): THREE.Vector3 => new THREE.Vector3(...hex(h));

export const treeUniforms = {
  uBark: { value: null as THREE.Texture | null }, uBarkN: { value: null as THREE.Texture | null },
  uTwigWood: { value: null as THREE.Texture | null }, uTwigLeaf: { value: null as THREE.Texture | null },
  uSeason: { value: null as THREE.Texture | null },
  uBarkA: { value: LEAF_KINDS.map((k) => new THREE.Vector3(BARK[k][0], BARK[k][1], BARK[k][4] ?? -1)) },
  uBarkTint: { value: LEAF_KINDS.map((k) => color(BARK[k][2])) }, uYoung: { value: LEAF_KINDS.map((k) => color(BARK[k][3])) },
  uCrown: { value: LEAF_KINDS.map((k) => new THREE.Vector3(TREE_SHAPE[k].base, TREE_SHAPE[k].height, TREE_SHAPE[k].radius)) },
  /** kamera hráče: stíny a zrcadlo v řece vybírají stejnou úroveň jako hlavní pohled */
  uEye: { value: new THREE.Vector3() },
  /** konec úrovně 0 a 1 (m) */
  uLod: { value: new THREE.Vector2(40, 120) },
  /** totéž pro díly živých plotů: jsou malé a je jich mnoho */
  uLodHedge: { value: new THREE.Vector2(18, 80) },
  uRing: { value: new THREE.Vector4() },
  /** jinovatka 0–1 */
  uFrost: { value: 0 },
  uSnowTop: surfaceUniforms.uSnowTop, uWindVec: surfaceUniforms.uWindVec, uWindTime: surfaceUniforms.uWindTime,
};

/** instance: barva = [druh, varianta období, úroveň, semínko] */
const PARS = `
attribute vec4 aTree;
uniform vec3 uEye; uniform vec2 uLod; uniform vec2 uLodHedge; uniform vec4 uRing; uniform vec2 uWindVec; uniform float uWindTime;
flat varying float vLodDoor;`;
const KILL = '{ gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }';
const instance = (depth: boolean) => `
vec4 tInfo = getBatchingColor(getIndirectIndex(gl_DrawID));
int tk = int(tInfo.x + 0.5);
vec3 tO = batchingMatrix[3].xyz;
float tD = distance(uEye, tO);
vLodDoor = 0.0;
{
  // jemnější úroveň po bodech mizí, hrubší je na jejich místě; na konci dosahu totéž s dlaždicí (trees.ts)
  vec2 lod = ${HEDGE_GLSL} ? uLodHedge : uLod;
  float far = tInfo.z < 0.5 ? lod.x : tInfo.z < 1.5 ? lod.y : uRing.w - 6.0, band = tInfo.z < 1.5 ? ${BAND}.0 : ${LOD_BAND.trees}.0;
  float gone = floor(0.5 + 16.0 * clamp(1.0 + (tD - far) / band, 0.0, 1.0));
  float came = tInfo.z < 0.5 ? 16.0 : floor(0.5 + 16.0 * clamp(1.0 + (tD - (tInfo.z < 1.5 ? lod.x : lod.y)) / ${BAND}.0, 0.0, 1.0));
  ${depth ? `if (gone > 8.0 || came <= 8.0) ${KILL}` : `if (gone > 15.5 || came < 0.5) ${KILL}
  vLodDoor = gone > 0.5 ? gone : came < 15.5 ? -came : 0.0;`}
}`;
const wind = (twig: boolean) => `
vec3 transformed = position;
{
  float k = aTree.x * (1.0 - smoothstep(200.0, 300.0, tD)), wv = length(uWindVec), ph = dot(tO.xz, vec2(0.37, 0.53)), b = aTree.y * 6.2832;
  vec2 across = vec2(-uWindVec.y, uWindVec.x);
  // celý strom, větev a větvička mají vlastní rytmus
  vec2 w = uWindVec * (0.005 * wv + 0.026 * sin(uWindTime * 1.9 + ph)) + (uWindVec * sin(uWindTime * 3.1 + b + ph) + across * sin(uWindTime * 2.7 + b * 2.7 + ph * 1.7)) * 0.016;
  ${twig ? 'w += (uWindVec * 0.012 + across * 0.007) * sin(uWindTime * 6.3 + b * 7.0 + position.y * 3.0);' : ''}
  w *= k;
  mat3 bm = mat3(batchingMatrix);
  transformed += (vec3(w.x, -0.12 * dot(w, w), w.y) * bm) / dot(bm[1], bm[1]);
}`;

/** normála z textury bez uložených tečen: rám z derivací polohy a uv */
export const FRAME = `
vec3 treeBump(vec3 n, vec2 uv, vec2 b) {
  vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition);
  vec2 ux = dFdx(uv), uy = dFdy(uv);
  vec3 p = cross(py, n), q = cross(n, px), t = p * ux.x + q * uy.x, s = p * ux.y + q * uy.y;
  float d = max(dot(t, t), dot(s, s));
  return d == 0.0 ? n : normalize(n + (t * b.x + s * b.y) * inversesqrt(d));
}`;

/** světlo lamp svítí dolů: nad svítidlem rychle slábne a teplá barva ubere listí zelenou (stejně jako u stromů v trees.ts) */
const lamp = (twig: boolean) => `
vTreeLamp = vec3(0.0);
if (uLampK.x + uLampK.y > 0.001) {
  vec3 lp = (batchingMatrix * vec4(transformed, 1.0)).xyz, c = lampAt(lp.xz);
  float l = dot(c, vec3(0.4)), gx = dot(lampAt(lp.xz + vec2(1.5, 0.0)), vec3(0.4)) - l, gz = dot(lampAt(lp.xz + vec2(0.0, 1.5)), vec3(0.4)) - l, up = max(lp.y - tO.y - 3.0, 0.0) / 3.6;
  vec2 g = vec2(gx, gz) / max(l, 0.02) * 2.0;
  vec3 wn = normalize(mat3(batchingMatrix) * objectNormal);
  vTreeLamp = c * clamp(0.6 + LEAFY * abs(dot(wn.xz, g / max(1.0, length(g)))) + (0.5 - LEAFY) * dot(wn.xz, g / max(1.0, length(g))), 0.12, 1.2) * (0.05 + 0.95 * exp(-up * up))${twig ? ' * vec3(0.62, 0.5, 0.36)' : ''};
}`;

function patch(m: THREE.MeshStandardMaterial, twig: boolean, more: (sh: THREE.WebGLProgramParametersWithUniforms) => void): void {
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, treeUniforms, lampUniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${PARS}\n${lampVertexGlsl()}\n#define LEAFY ${twig ? '0.4' : '0.0'}\nvarying vec3 vTreeLamp;`)
      .replace('#include <batching_vertex>', `#include <batching_vertex>\n${instance(false)}`)
      .replace('#include <begin_vertex>', wind(twig))
      .replace('#include <fog_vertex>', `#include <fog_vertex>\n${lamp(twig)}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nflat varying float vLodDoor;\nvarying vec3 vTreeLamp;\nuniform float uSnowTop; uniform float uFrost;`)
      .replace('#include <normal_pars_fragment>', `#include <normal_pars_fragment>\n${FRAME}`)
      .replace('#include <color_fragment>', '')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vTreeLamp;');
    more(sh);
  };
  m.customProgramCacheKey = () => `ultra-tree-${twig ? 'twig' : 'wood'}`;
  applySeeThrough(m, 'tO', HEDGE_GLSL);
}

/** Od jakého krytí vrhá větvička stín. Tenké jehlice smrku a borovice kryjí bod stínové mapy jen zčásti, se společným prahem by měl stín koruny díry. */
const SHADOW_CUT: Partial<Record<(typeof LEAF_KINDS)[number], number>> = { smrk: 0.12, borovice: 0.2 };
const shadowCut = `vCut = ${Object.entries(SHADOW_CUT).map(([k, v]) => `tk == ${LEAF_KINDS.indexOf(k as (typeof LEAF_KINDS)[number])} ? ${v} : `).join('')}0.33;`;

const depthMaterial = (twig: boolean): THREE.MeshDepthMaterial => {
  const d = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: twig ? THREE.DoubleSide : THREE.FrontSide });
  d.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, treeUniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${PARS}${twig ? `${TWIG_VERTEX}\nflat varying float vCut;` : ''}`)
      .replace('#include <batching_vertex>', `#include <batching_vertex>\n${instance(true)}${twig ? `${TWIG_SEASON}\n${shadowCut}` : ''}`)
      .replace('#include <begin_vertex>', wind(twig));
    if (twig) sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${TWIG_FRAGMENT}\nflat varying float vCut;`)
      .replace('#include <map_fragment>', 'vec4 tWood, tLeaf; float leafA;\nif (twigCover(tWood, tLeaf, leafA) < vCut) discard;');
  };
  d.customProgramCacheKey = () => `ultra-tree-depth-${twig}`;
  return d;
};

export function woodMaterial(): { mat: THREE.MeshStandardMaterial; depth: THREE.MeshDepthMaterial } {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.94, metalness: 0 });
  patch(mat, false, (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aUv;\nvarying vec2 vBarkUv; varying vec4 vWood; flat varying int vKind;')
      .replace('vec3 transformed = position;', `vec3 transformed = position;\nvBarkUv = aUv; vKind = tk; vWood = vec4(aTree.z * length(batchingMatrix[1].xyz), position.y * length(batchingMatrix[1].xyz), tInfo.w, aTree.w);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform highp sampler2DArray uBark; uniform highp sampler2DArray uBarkN;
uniform vec3 uBarkA[${N}]; uniform vec3 uBarkTint[${N}]; uniform vec3 uYoung[${N}];
varying vec2 vBarkUv; varying vec4 vWood; flat varying int vKind;`)
      .replace('#include <map_fragment>', `${SCREEN_DOOR}
vec3 ba = uBarkA[vKind];
vec2 bUv = ba.y < 0.0 ? vec2(vBarkUv.y * -ba.y, vBarkUv.x) : vec2(vBarkUv.x, vBarkUv.y * ba.y);
vec3 bCol = texture(uBark, vec3(bUv, ba.x)).rgb, bN = texture(uBarkN, vec3(bUv, ba.x)).rgb;
if (ba.z < 0.0) bCol *= uBarkTint[vKind];
else {
  // borovice je dole šedohnědá, nahoře se odlupuje do rezava
  float bRust = vKind == ${LEAF_KINDS.indexOf('borovice')} ? smoothstep(0.32, 0.62, vWood.w + (bN.b - 0.5) * 0.12) : 0.0;
  vec3 bMean = textureLod(uBark, vec3(0.5, 0.5, ba.x), 9.0).rgb, bRel = bCol / max(bMean, vec3(0.01));
  bCol = mix(vec3(dot(bRel, vec3(0.333))), bRel, max(ba.z, bRust * 0.8)) * mix(uBarkTint[vKind], vec3(0.36, 0.155, 0.065), bRust);
}
float bThin = 1.0 - smoothstep(0.018, 0.075, vWood.x), bLum = dot(bCol, vec3(0.33));
// mladé větve mají hladkou kůru vlastní barvy, praskliny a rýhy jsou tmavší
bCol = mix(bCol, uYoung[vKind] * (0.72 + 1.1 * min(bLum, 0.5)), bThin * 0.9);
bCol *= mix(0.62 + 0.5 * bN.b, 1.0, bThin);
// pata kmene je vlhká a zašpiněná
bCol *= mix(0.62, 1.0, smoothstep(-0.1, 1.1, vWood.y + bN.b * 0.4));
diffuseColor.rgb = bCol;`)
      .replace('#include <normal_fragment_maps>', `vec3 bPlain = normal;
normal = treeBump(normal, bUv, (bN.rg * 2.0 - 1.0) * vec2(1.25) * (1.0 - bThin * 0.75));
vec3 bWorld = inverseTransformDirection(normal, viewMatrix), bAxis = inverseTransformDirection(bPlain, viewMatrix);
// řasy na severní straně kmene
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.085, 0.105, 0.045), 0.42 * smoothstep(0.25, 0.95, -bAxis.z) * (1.0 - bThin) * smoothstep(0.35, 0.8, bN.b) * smoothstep(7.0, 1.0, vWood.y));
if (uFrost > 0.0) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.8, 0.84, 0.9), uFrost * (0.18 + 0.5 * bThin) * (0.6 + 0.4 * smoothstep(-0.4, 0.8, bWorld.y)));
if (uSnowTop > 0.0) {
  float sOn = min(1.0, uSnowTop * 1.8);
  // sníh leží shora na větvích a v rozsochách, na návětrné straně kmene drží jen v rýhách
  float lie = smoothstep(0.12, 0.46, bAxis.y + (bN.b - 0.5) * 0.3), blown = 0.55 * smoothstep(0.55, 0.95, dot(bAxis.xz, vec2(-0.83, -0.55))) * smoothstep(0.42, 0.75, bN.b);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.84, 0.865, 0.91), sOn * max(lie, blown));
  normal = normalize(mix(normal, bPlain, sOn * lie * 0.8));
}`);
  });
  return { mat, depth: depthMaterial(false) };
}

const NEEDLES: readonly TreeKind[] = ['smrk', 'borovice', 'tis'];
const TWIG_VERTEX = `
attribute vec2 aUv; uniform sampler2D uSeason;
varying vec2 vTwigUv; flat varying vec4 vLeaf; flat varying vec4 vBloom; flat varying float vLeft;`;
const TWIG_SEASON = `
{
  int tv = int(tInfo.y * 8.0);
  vLeaf = texelFetch(uSeason, ivec2(tk, tv * 2), 0); vBloom = texelFetch(uSeason, ivec2(tk, tv * 2 + 1), 0);
  // kvetoucí větvička bez listů (třešeň) má plné květy; opadává po větvičkách, na každé po listech
  vLeft = clamp((max(vLeaf.a, vBloom.a) * 1.55 - fract(aTree.z + tInfo.w) * 0.55), 0.0, 1.0);
  vTwigUv = aUv;
}`;
const TWIG_FRAGMENT = `
uniform sampler2D uTwigWood; uniform sampler2D uTwigLeaf;
varying vec2 vTwigUv; flat varying vec4 vLeaf; flat varying vec4 vBloom; flat varying float vLeft;
/** shluk listů: mezera, odstín, natočení; hranice zvlněné, aby nebyla vidět mřížka */
vec3 leafCell(vec2 q, float card) {
  q += card * 37.0 + 0.35 * sin(q.yx * 2.7 + card * 9.0);
  vec3 h = fract(sin(vec3(dot(floor(q), vec2(127.1, 311.7)), dot(floor(q), vec2(269.5, 183.3)), dot(floor(q), vec2(419.2, 371.9)))) * 43758.5453);
  vec2 e = abs(fract(q) - 0.5);
  h.x = clamp(h.x + smoothstep(0.3, 0.62, length(e)) * 0.45, 0.0, 1.2);
  return h;
}
/** krytí větvičky; listy s odstínem nad podílem už opadaly */
float twigCover(out vec4 wood, out vec4 leaf, out float leafA) {
  wood = texture2D(uTwigWood, vTwigUv); leaf = vec4(0.5, 0.5, 0.5, 0.0); leafA = 0.0;
#ifndef BARE
  if (vLeft > 0.001) {
    leaf = texture2D(uTwigLeaf, vTwigUv);
    leafA = leaf.a * (vLeft > 0.99 ? 1.0 : smoothstep(-0.03, 0.03, vLeft - fract(leaf.b * 5.0)));
  }
#endif
  return max(wood.a, leafA);
}`;

/** list propouští světlo: přičte k odlesku podíl `leafThrough` ze stinné strany */
export const LEAF_LIGHT = `#include <lights_physical_pars_fragment>
vec3 leafThrough = vec3(0.0);
void RE_Direct_Leaf(const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight) {
  RE_Direct_Physical(directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
  float back = saturate(dot(-geometryNormal, directLight.direction) * 0.75 + 0.25), glow = pow(saturate(dot(-geometryViewDir, directLight.direction)), 5.0);
  reflectedLight.directDiffuse += directLight.color * leafThrough * (back + 0.7 * glow) * RECIPROCAL_PI;
}
#undef RE_Direct
#define RE_Direct RE_Direct_Leaf
#define SHADOW_BACK // světlo zezadu: stín i na odvrácené straně (core/cityLighting.ts)`;

/**
 * `bare` = holé větvičky bez listů. Kreslí se průhledně a bez hloubky: větvička tenčí než bod obrazu by jinak do hloubky zapsala
 * celý bod a zastínění koutů (UltraPipeline) by ztmavilo i oblohu nebo zeď za ní do tvaru listí.
 */
export function twigMaterial(bare = false): { mat: THREE.MeshStandardMaterial; depth: THREE.MeshDepthMaterial } {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0, side: THREE.DoubleSide });
  if (bare) {
    Object.assign(mat, { transparent: true, depthWrite: false, forceSinglePass: true });
    // alfa cíle nese podíl zrcadlení země, ten zůstane, jaký je
    Object.assign(mat, { blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
    mat.defines = { ...mat.defines, BARE: 1 };
  } else mat.alphaToCoverage = true;
  mat.shadowSide = THREE.DoubleSide;
  patch(mat, true, (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${TWIG_VERTEX}\nuniform vec3 uCrown[${N}]; uniform vec3 uYoung[${N}];\nvarying vec3 vCrownN; flat varying vec3 vYoung; varying vec4 vTwig;`)
      .replace('vec3 transformed = position;', `vec3 transformed = position;
${TWIG_SEASON}
vYoung = uYoung[tk];
// normála celé koruny: listí se osvětluje jako objem, ne jako jednotlivé karty
vCrownN = normalize((viewMatrix * vec4(mat3(batchingMatrix) * vec3(${HEDGE_GLSL} ? 0.0 : position.x, (position.y - mix(uCrown[tk].x, uCrown[tk].y, 0.42)) * 0.8, position.z), 0.0)).xyz + 1e-5);
// w = jehličnan
vTwig = vec4(aTree.w, clamp((position.y - uCrown[tk].x) / (uCrown[tk].y - uCrown[tk].x), 0.0, 1.0), fract(aTree.z * 17.0 + tInfo.w), ${NEEDLES.map((k) => `tk == ${LEAF_KINDS.indexOf(k)}`).join(' || ')} ? 1.0 : 0.0);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${TWIG_FRAGMENT}\nvarying vec3 vCrownN; flat varying vec3 vYoung; varying vec4 vTwig;`)
      // list propouští světlo: ze stinné strany svítí, proti Slunci nejvíc
      .replace('#include <lights_physical_pars_fragment>', `${LEAF_LIGHT}
float tFill = 0.0;`)
      .replace('#include <map_fragment>', `${SCREEN_DOOR}
vec4 tWood, tLeaf; float leafA;
float tCover = twigCover(tWood, tLeaf, leafA);
// větvička tenčí než bod obrazu by se proti obloze ztratila
tWood.a = min(1.0, tWood.a * (1.0 + 0.7 * smoothstep(0.9, 2.4, max(fwidth(vTwigUv.x) * ${TWIG_COLS * TWIG_CELL}.0, fwidth(vTwigUv.y) * ${TWIG_ROWS * TWIG_CELL}.0))));
tCover = max(tWood.a, leafA);
vec2 tSpan = fwidth(vTwigUv) * vec2(${TWIG_COLS * TWIG_CELL}.0, ${TWIG_ROWS * TWIG_CELL}.0);
// list má 30 až 60 bodů textury a kartáček jehlic asi 25: dokud zabírá aspoň tři body obrazu, kreslí se jeho vlastní obrys
// šikmou kartu čte anizotropní filtr (8×) ostřeji, než odpovídá její delší straně
float tPx = max(min(tSpan.x, tSpan.y), max(tSpan.x, tSpan.y) * 0.4), tFine = smoothstep(0.9, 2.4, tPx), tFar = smoothstep(9.0, 18.0, tPx);
// zdálky se listy v textuře slijí: jejich shluky, mezery a odstíny nahradí šum velký dva až pět bodů obrazu
vec3 tClump = vec3(0.5);
if (leafA > 0.01 && tFar > 0.0) {
  // jehličí má šum jemnější, protažený podél větvičky a s měkkým krajem: shluky velké jako listy by z borovice udělaly javor
  bool tNeedle = vTwig.w > 0.5;
  float tCell = tNeedle ? 8.0 : 30.0, l = max(0.0, log2(tPx * (tNeedle ? 1.5 : 2.4) / tCell)), f = floor(l), tSoft = tNeedle ? 0.3 : 0.1;
  vec2 q = vTwigUv * vec2(${TWIG_COLS * TWIG_CELL}.0, ${TWIG_ROWS * TWIG_CELL}.0) * vec2(1.0, tNeedle ? 0.45 : 1.0) / tCell;
  tClump = mix(leafCell(q / exp2(f), vTwig.z), leafCell(q / exp2(f + 1.0), vTwig.z), smoothstep(0.25, 0.75, l - f));
  // shluk je plný, nebo žádný: bod krytý jen zčásti by měl hloubku listu a zastínění (UltraPipeline) by v něm obarvilo i pozadí
  leafA = mix(leafA, smoothstep(-tSoft, tSoft, min(leafA * (1.5 + 0.7 * vTwig.w), 1.0) - tClump.x * 0.9) * step(0.02, leafA), tFar);
  tCover = max(tWood.a, leafA);
}
// sníh na jehličí: polštář přemostí mezery mezi jehlicemi, leží jen na lícní straně větvičky a uvnitř koruny ho je méně
float tPad = 0.0;
if (uSnowTop > 0.0 && vTwig.w > 0.5) {
  float up = inverseTransformDirection(normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0), viewMatrix).y;
  // strmá větvička na hřbetu větve nese sníh na horní polovině: směr napříč větvičkou (u atlasu) promítnutý do svislice
  vec3 across = dFdx(vViewPosition) * dFdy(vTwigUv.y) - dFdy(vViewPosition) * dFdx(vTwigUv.y);
  float turn = dFdx(vTwigUv.x) * dFdy(vTwigUv.y) - dFdy(vTwigUv.x) * dFdx(vTwigUv.y);
  float rise = -(vec4(across, 0.0) * viewMatrix).y / max(length(across), 1e-9) * sign(turn);
  float ridge = (fract(vTwigUv.x * ${TWIG_COLS}.0) - 0.5) * 2.0 * rise * (1.0 - abs(up));
  float lies = min(max(up + (vTwig.z - 0.5) * 0.25, 0.25 + ridge * 2.2), 1.0) * step(-0.75, up);
  // slabší pokrývka polštář zmenší, nezprůhlední: co mezi jehlicemi přidá, je vždycky bílé
  float bare = 1.0 - min(1.0, uSnowTop * 1.8);
  // hrubší stupeň textury = rozmazaný obrys větvičky; špičky jehlic z něj vyčnívají
  tPad = smoothstep(0.2, 0.5, lies - 0.9 * bare) * smoothstep(0.3, 0.8, vTwig.x) * smoothstep(0.24, 0.40, textureLod(uTwigLeaf, vTwigUv, max(4.0, log2(max(tPx, 1.0)))).a - 0.12 * bare);
  leafA = max(leafA, tPad);
  tCover = max(tCover, leafA);
}
// zblízka ostrý obrys; zdálky podíl zakryté plochy rozdělený do vzorků vyhlazování, každá větvička s jiným šumem
float tNoise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + vTwig.z);
float tSharp = clamp((leafA - 0.45) / max(fwidth(leafA), 0.03) + 0.5, 0.0, 1.0);
// jehlice tenčí než bod obrazu nemají vlastní obrys: práh by z jejich svazku udělal plnou skvrnu jako list, proto jen podíl krytí
tSharp = mix(tSharp, floor(min(leafA * 1.5, 1.0) * 4.0 + tNoise) * 0.25, vTwig.w * step(1.4, tPx));
float tA = mix(clamp((tCover - 0.4) / max(fwidth(tCover), 0.03) + 0.5, 0.0, 1.0), max(tSharp * step(0.02, leafA), floor(min(mix(tWood.a, tCover, step(0.5, tFar)), 1.0) * 4.0 + tNoise) * 0.25), step(0.5, tFine));
#ifdef BARE
// podíl zakryté plochy rovnou do průhlednosti: hladké větvičky bez zrna
tA = mix(clamp((tWood.a - 0.4) / max(fwidth(tWood.a), 0.03) + 0.5, 0.0, 1.0), min(1.0, tWood.a), tFine);
#endif
if (tA <= 0.02) discard;
diffuseColor.a = min(tA, 1.0);
float tIsLeaf = smoothstep(0.25, 0.5, leafA);
// každý list má svůj odstín; stín uvnitř koruny, mezi jehlicemi prosvětlený odrazem okolí
float tTone = mix(tLeaf.b, tClump.y, tFar), tAo = mix(mix(0.6, 1.0, vTwig.x), mix(mix(0.42, 0.66, vTwig.w), 1.0, vTwig.x) * mix(mix(0.72, 0.86, vTwig.w), 1.05, vTwig.y), vLeft);
vec3 tLeafC = vLeaf.rgb * (0.52 + 1.0 * tTone) * mix(vec3(1.08, 1.0, 0.85), vec3(0.92, 1.0, 1.06), fract(tTone * 13.0));
if (vBloom.a > 0.0) tLeafC = mix(tLeafC, vBloom.rgb * (0.8 + 0.3 * tTone), step(fract(tTone * 7.3), vLeaf.a < 0.02 ? 1.0 : vBloom.a));
diffuseColor.rgb = mix(vYoung * vec3(1.0, 0.96, 0.9) * (0.28 + 0.6 * tWood.b), tLeafC, tIsLeaf) * tAo;`)
      .replace('#include <normal_fragment_maps>', `vec2 tB = mix(tWood.rg, tLeaf.rg, tIsLeaf) * 2.0 - 1.0;
vec3 tPlane = normal;
normal = treeBump(normal, vTwigUv * vec2(4.0, 5.0), tB * vec2(1.0) * faceDirection);
normal = normalize(mix(normal, vCrownN, mix(0.5, 0.75, vTwig.w) * tIsLeaf) + (vec3(tClump.z, tClump.y, tClump.x) - 0.5) * 0.9 * tFar * tIsLeaf);
leafThrough = diffuseColor.rgb * vec3(1.0, 1.12, 0.55) * 0.85 * tIsLeaf;
// jehličí rozptyluje světlo i ve stínu koruny, bez toho by odvrácené trsy zčernaly
tFill = 0.7 * vTwig.w * tIsLeaf;
vec3 tWorld = inverseTransformDirection(normal, viewMatrix);
if (uFrost > 0.0) {
  float rime = uFrost * mix(0.72, 0.5 * smoothstep(-0.5, 0.7, tWorld.y) + 0.2 * tTone, tIsLeaf);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.82, 0.86, 0.92), rime);
  // bílé jehličí světlo nepotřebuje, jinak by ve stínu svítilo víc než sníh
  tFill *= 1.0 - rime;
}
if (uSnowTop > 0.0) {
  float sOn = min(1.0, uSnowTop * 1.8);
  // na jehličí leží sníh v chomáčích podle sklonu celé větvičky: na vodorovné ho je shora víc než polovina, zespodu zůstane tmavá
  float tUp = inverseTransformDirection(tPlane, viewMatrix).y;
  float lie = mix(smoothstep(0.3, 0.85, tWorld.y) * 0.8, smoothstep(0.42, 0.62, tUp * 0.5 + tWorld.y * 0.15 + (tTone - 0.5) * 0.6 + 0.22) * smoothstep(-0.2, 0.1, tUp), tIsLeaf);
  // jehlice mimo polštář jsou jen poprášené: odstín každé z nich by jinak sníh rozbil na tečky
  float cover = mix(sOn * lie, max(smoothstep(0.02, 0.2, tPad), 0.25 * sOn * lie), vTwig.w);
  // polštář svítí jako sníh ležící navrch, ne jako svislá karta pod ním
  normal = normalize(mix(normal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz), 0.65 * tPad));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.84, 0.865, 0.91), cover);
  leafThrough *= 1.0 - cover; tFill *= 1.0 - cover;
}`)
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\nreflectedLight.indirectDiffuse *= 1.0 + tFill;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(0.95, roughness, tIsLeaf);')
      .replace('#include <opaque_fragment>', '#include <opaque_fragment>\ngl_FragColor.a = diffuseColor.a;');
  });
  mat.customProgramCacheKey = () => `ultra-tree-twig${bare ? '-bare' : ''}`;
  return { mat, depth: depthMaterial(true) };
}

export const kindIndex = (kind: number): number => LEAF_KINDS.indexOf(TREE_KINDS[kind] as TreeKind);
