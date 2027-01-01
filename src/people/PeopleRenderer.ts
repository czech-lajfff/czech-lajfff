// Produkční vykreslovač postav (C1b #63) podle rozhodnutí C0 (#61): jeden BatchedMesh se všemi archetypy
// (tělo × střih, C1a #62) na LOD0–2, data instance v DataTexture podle id instance, animace ve vertex shaderu
// (chůze, běh, stání, čekání, sezení, tleskání; dvouúrovňové klouby, natočení paží, otáčení normál, prolnutí
// stavů), vlastní depth materiál se shodnou pózou (`people-depth`, ne sdílený shadowDepth.batched). Culling po
// instancích dělá three (perObjectFrustumCulled) v hlavním i stínovém průchodu, dohled a LOD podle 3D vzdálenosti
// ke kameře s hysterezí `PeopleSlots`.
//
// Stín: vrhá jen `maxShadow` nejbližších postav do `shadowDist`, zblízka geometrií LOD1, od `shadowDetailDist`
// LOD2 (v Ultra vždy LOD1; v onBeforeShadow se ostatní
// instance dočasně skryjí a vrhačům se přepne geometrie, po průchodu se vše vrátí).
//
// API pro chodce (C2a) a diváky: `add(vzhled, x, y, z, natočení, stav)` → id, `setTransform`, `setGait` (fáze
// podle ujeté dráhy a amplituda), `setState` (s prolnutím), `setHold` (pravá ruka drží deštník; úchop `handPoint`),
// `setLook`, `remove`, jednou za snímek `update(dt, kamera)`. Geometrie, materiály a textury jsou označené `userData.shared = true`: obecný úklid (disposeObject,
// Interiors.exit) je nesmí uvolnit, uvolní je jen `dispose()` vlastníka.
import { compactFallbackInstances } from '../core/multiDrawFallback';
import { APPEAR_S, Fades } from './appear';
import { BIB_HALF, BIB_Y, withBareShoulders, withBib } from './bib';
import { carries, CLOTH, clothKind, CLOTH_GLSL, EXTRA, EXTRA_GLSL, extraTexel, hasBag, headKind, PAINT_TEXELS, SHOULDER_AT, SHOULDER_K, SWIM_GLSL, TRUNKS_CODE, withExtras } from './carried';
import { seatLean } from './seatBack';
import { CABIN_GLSL } from './cabinGlsl';
import { applyLampLight } from '../world/lampLight';
import * as THREE from 'three';
import { groundShadow } from '../render/groundedShadow';
import { BLADE, gaitDip, HOLD_FLAG, JOINT, JOINT_STRIDE, LINK, PART, PALETTE_SIZE, POSE_GLSL, STATE, STATE_STRIDE, UNPACK_GLSL, PIVOTS_PER_ARCH, POSE_PARAMS, poseParams, poseVertexAngles, poseVertexState, stancePoint, stancePose, stanceVariant, type PersonState, LIP_TINT } from './rig';
import { GeometryPool, compactGeometry, geometryKey, RIG_SCALE } from './peopleGeometry';
import { ARCHETYPES, BODIES, cutParts, proportions, CARRY_HAND, HOLD_HAND, PIVOTS, REST_HAND, reducedArchetype, shoulderHeight, type HairStyle } from './archetypes';
import { buildFigure, type Lod } from './figure';
import { EDGE_FRAGMENT, EDGE_GLSL, EDGE_VARYINGS, edgeVertex } from './edges';
import { onPeopleShade, peopleShade, SHADE_FRAGMENT, SHADE_VARYINGS, SHADE_VERTEX } from './shade';
import { roundFigure } from './limbJoints';
import { onUltraPeople, ultraPeople } from './ultra/ultraFlag';
import type { UltraCrowd } from './ultra/UltraCrowd';
import type { UltraGear } from './ultra/ultraGearLook';
import type { GroundProbe } from './ultra/ultraMotion';
import { personFeatures, simplePalette } from './features';
import { linear } from './okLab';
import { streetPalette } from './streetColors';
import { KNIT, type HeadWear, type Wear } from './wear';
import type { RiderPole } from './ultra/ultraRiders';
import { avatarDims, BONE, type AvatarDims } from '../player/avatarPose';
import { bodyBalls, lensSolid, NearView, NEAR_REACH, nearSolid, nearStep, type BodyBall } from './nearFade';
import { PeopleSlots, STATE_FADE, type PeopleLodConfig } from './peopleSlots';

/** vzhled postavy (`PersonLook` z generátoru) */
export interface PersonAppearance {
  /** index v ARCHETYPES */
  arch: number;
  /** rovnoměrné měřítko instance (výška těla) */
  scale: number;
  /** sRGB 0xRRGGBB podle PART (12 barev) */
  palette: readonly number[];
  /** osobní styl; projeví se jen v podrobné podobě Ultra */
  wear?: Wear;
}

export interface PeopleRendererOpts {
  /** počáteční kapacita (roste sama) */
  capacity?: number;
  /** jméno meshe (měřicí skripty počítají draw cally objektů `people*`) */
  name?: string;
  /** přijímá stíny (výchozí ne, jako chodci PedRender: stín LOD1 na LOD0 by dělal artefakty) */
  receiveShadow?: boolean;
  lod?: Partial<PeopleLodConfig>;
  /**
   * méně různých geometrií v LOD1 a LOD2 (archetypes.ts `reducedArchetype`): bez WEBGL_multi_draw je každá různá
   * geometrie v dávce vlastní draw call (Firefox, core/multiDrawFallback.ts)
   */
  fewerGeometries?: boolean;
  /** menší dav podrobných postav v Ultra, než je výchozí `ULTRA_CROWD` (každá postava je několik draw callů) */
  ultra?: { max: number; enter: number; leave: number };
}

/** šířka datových textur v instancích (dynamická data 1 texel, paleta 3 texely na instanci) */
const DYN_W = 64;
const PIVOT_COUNT = PIVOTS.length / 4;
/** klíče programů (předkompilace v shaderWarmup a kontrola v tests/dev/people-proto.mjs) */
export const PEOPLE_PROGRAM = 'people';
export const PEOPLE_DEPTH_PROGRAM = 'people-depth';
/** varianta s maskou pro lidi těsně u kamery; běžný program `discard` nemá, aby dávka nepřišla o časný zápis hloubky */
export const PEOPLE_NEAR_PROGRAM = 'people-near';
/** stín s maskou, jen dokud se někdo objevuje nebo mizí */
export const PEOPLE_FADE_PROGRAM = 'people-depth-fade';

/** jemnost světla kabiny v datové textuře (`dyn.w`) */
const CABIN_STEPS = 64;
/** jemnost rozplynutí u kamery tamtéž, nad světlem kabiny; 0 = celá postava */
const NEAR_STEPS = 32;
/** tečkovaná maska: kolik bodů obrazu z postavy zbývá */
const thin = (v: string) => `#include <clipping_planes_fragment>
  if (${v} < 1.0 && fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715)))) >= ${v}) discard;`;

type Shader = THREE.WebGLProgramParametersWithUniforms;
type Uniforms = { uPeoplePivots: THREE.IUniform<Float32Array>; uPeopleDyn: THREE.IUniform<THREE.DataTexture>; uPeoplePal: THREE.IUniform<THREE.DataTexture> };

/** injekce: póza (pozice i normála) a barva podle dílu palety; data instance z textur podle id instance */
// Jednoduchá čepice používá stejnou síť pro všechny tvary. Záporné x odlišuje
// rozměry od barev tašky a pokrývky v Ultra. Spodní okraj i šev LOD2 zůstávají na místě.
const CAP_GLSL = /* glsl */ `
void shapeCap(inout vec3 p, inout vec3 n, vec2 cap) {
  if (cap.x >= 0.0) return;
  float h = max(0.0, p.y + cap.x);
  if (h == 0.0) return;
  if (cap.y > 0.0) {
    // Volná špička úpletu se nad temenem sklání dozadu.
    // Poslední prstenec zvedneme téměř jako vrchol, aby nevznikl špičatý kužel.
    float slope = cap.y * (1.8 - 19.0 * h);
    p.y += cap.y * h * (1.8 - 9.5 * h);
    p.z -= 0.46 * h;
    n.y = (n.y + 0.46 * n.z) / (1.0 + slope);
  } else {
    // Baret se od lemu rozšiřuje a přepadá k jednomu uchu.
    float r = -cap.y, spread = 0.62 * h / r, shear = 0.52 + 0.62 * p.x / r;
    p.x += shear * h;
    n.x /= 1.0 + spread;
    n.y -= shear * n.x;
  }
  n = normalize(n);
}
`;

/** pod tímto kódem amplitudy je výška prahu: `CABIN_FLOOR − floor` */
export const CABIN_FLOOR = -10;
const FLOOR_GLSL = (p: string): string => `if (dyn.y < ${(CABIN_FLOOR / 2).toFixed(1)}) ${p}.y = max(${p}.y, ${CABIN_FLOOR.toFixed(1)} - dyn.y);`;

function inject(sh: Shader, depth: boolean, near = false, shade = false): void {
  sh.vertexShader = sh.vertexShader
    .replace('#include <batching_pars_vertex>', `#include <batching_pars_vertex>
attribute vec3 aRig;
#define RIG (aRig / vec3(${RIG_SCALE.map((v) => v.toFixed(1)).join(', ')}))
uniform vec4 uPeoplePivots[${PIVOT_COUNT}];
uniform highp sampler2D uPeopleDyn;
uniform highp sampler2D uPeoplePal;
${shade ? `${SHADE_VARYINGS}\n${EDGE_VARYINGS}` : ''}
${depth ? (near ? 'flat varying float vShow;' : '') : 'varying vec3 vPeopleColor;\nvarying vec3 vBib;\nvarying float vCloth;\nflat varying vec4 vMark;\nflat varying float vCabin;' + (near ? '\nflat varying float vNear;' : '')}
${POSE_GLSL}
${UNPACK_GLSL}${EXTRA_GLSL}${CAP_GLSL}${shade ? EDGE_GLSL : ''}`);
  // dyn = (fáze, amplituda, předchozí × STATE_STRIDE + aktuální stav + HOLD_FLAG × (drží + 3 × LINK), prolnutí + 2 × světlo kabiny v CABIN_STEPS dílech + 2 × (CABIN_STEPS + 1) × (rozplynutí v NEAR_STEPS dílech + (NEAR_STEPS + 1) × díly, které chybí i stínu))
  // texel `n` palety postavy; čtvrtý drží tašku, pokrývku hlavy a vzor (carried.ts)
  const paint = (n: string) => `texelFetch(uPeoplePal, ivec2((pid * ${PAINT_TEXELS} + ${n}) % ${DYN_W * PAINT_TEXELS}, pid / ${DYN_W}), 0)`;
  // Zlomek celočíselného kódu stavů nese polovinu sklonu rampy (±0,325).
  // Podrážka sleduje rovinu pod ní, k bokům se posun plynule vytratí.
  const incline = (point: string, normal: string) => `
    if (grade != 0.0) {
      float hip = uPeoplePivots[int(RIG.x) / ${JOINT_STRIDE} * ${PIVOTS_PER_ARCH} + 2].x;
      float tilt = grade * (1.0 - smoothstep(0.15 * hip, hip, position.y));
      ${point}.y += tilt * ${point}.z;
      ${normal}.z -= tilt * ${normal}.y;
    }`;
  const prelude = `
    int pid = int(getIndirectIndex(gl_DrawID));
    vec4 dyn = texelFetch(uPeopleDyn, ivec2(pid % ${DYN_W}, pid / ${DYN_W}), 0);
    float stateCode = floor(dyn.z + 0.5);
    float grade = 2.0 * (dyn.z - stateCode);
    dyn.z = stateCode;
    float cabin = floor(dyn.w * 0.5); dyn.w -= 2.0 * cabin;`;
  if (depth) {
    sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
  { ${prelude}
    vec3 nn = vec3(0.0, 1.0, 0.0);
    vec4 stance = ${paint('4')};
    peopleSetStance(stance.x, stance.y, stance.z, stance.w);
    if (RIG.y == ${PART.ACCENT}.0) shapeCap(transformed, nn, ${paint('3')}.xy);
    peoplePose(RIG.x, dyn.z, dyn.w, dyn.x, dyn.y, transformed, nn);
    ${FLOOR_GLSL('transformed')}${incline('transformed', 'nn')}
    if (RIG.y > ${PALETTE_SIZE - 0.5} && !extraShown(int(RIG.y + 0.5), int(${paint('3')}.w + 0.5))) transformed = vec3(0.0);${near ? `
    vShow = 1.0 - floor((cabin + 0.5) / ${(CABIN_STEPS + 1) * (NEAR_STEPS + 1)}.0) / ${NEAR_STEPS}.0;` : ''} }`);
    if (near) sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nflat varying float vShow;').replace('#include <clipping_planes_fragment>', thin('vShow'));
    return;
  }
  sh.vertexShader = sh.vertexShader
    .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
  vec3 peopleP = position;
  { ${prelude}
    if (RIG.y == ${PART.ACCENT}.0) shapeCap(peopleP, objectNormal, ${paint('3')}.xy);
    vec4 stance = ${paint('4')};
    peopleSetStance(stance.x, stance.y, stance.z, stance.w);
    peoplePose(RIG.x, dyn.z, dyn.w, dyn.x, dyn.y, peopleP, objectNormal);
    ${FLOOR_GLSL('peopleP')}${incline('peopleP', 'objectNormal')}
    int part = int(RIG.y + 0.5);
    bool more = part >= ${PALETTE_SIZE}, sleeve = part == ${PART.SLEEVE};
    vec4 pal = ${paint('min(part / 4, 3)')};
    int k = more ? (part < ${EXTRA.CAP} ? 0 : 1) : part - (part / 4) * 4;
    vMark = vec4(0.0); vCloth = 0.0;
    float suit = 0.0, tall = 1.0;
    if (more) { if (!extraShown(part, int(pal.w + 0.5))) peopleP = vec3(0.0); }
    else if (sleeve || part == ${PART.TOP} || part == ${PART.BOTTOM} || part == ${PART.DETAIL}) {
      vec4 ext = ${paint('3')};
      int cloth = int(ext.w + 0.5) >= ${TRUNKS_CODE} ? ${CLOTH.TRUNKS} : int(ext.w + 0.5) % 8;
      float shoulder = uPeoplePivots[int(RIG.x) / ${JOINT_STRIDE} * ${PIVOTS_PER_ARCH}].x;
      vCloth = (shoulder - position.y) / (shoulder * ${SHOULDER_K.toFixed(5)});
      if (part == ${PART.DETAIL} && cloth >= ${CLOTH.FITTED}) peopleP = vec3(0.0); // plavky nemají opasek
      if (part != ${PART.BOTTOM} && part != ${PART.DETAIL} && cloth > 0 && cloth < ${CLOTH.FITTED} && (!sleeve || cloth >= ${CLOTH.KNIT_STRIPE})) vMark = vec4(peopleUnpack(ext.z), float(cloth));
      suit = !sleeve && part != ${PART.DETAIL} && cloth >= ${CLOTH.FITTED} ? float(cloth) : 0.0;
      tall = shoulder / ${SHOULDER_AT};
    }
    float gone = floor((cabin + 0.5) / ${CABIN_STEPS + 1}.0);
    vCabin = (cabin - gone * ${CABIN_STEPS + 1}.0) / ${CABIN_STEPS}.0;
    ${near ? `gone -= ${NEAR_STEPS + 1}.0 * floor((gone + 0.5) / ${NEAR_STEPS + 1}.0); vNear = 1.0 - gone / ${NEAR_STEPS}.0;` : ''}
    float tone = k == 0 ? pal.x : k == 1 ? pal.y : k == 2 ? pal.z : pal.w;
    // záporná barva kůže = tílko: rameno a nadloktí jsou holé, i když v síti patří ke svršku
    float joint = floor(mod(RIG.x + 0.01, ${JOINT_STRIDE}.0));
    if (part == ${PART.TOP} && pal.x < 0.0 && (joint == ${JOINT.L_UPPER_ARM}.0 || joint == ${JOINT.R_UPPER_ARM}.0)) { tone = -pal.x - 1.0; vMark = vec4(0.0); }
    if (part == ${PART.SKIN} && tone < 0.0) tone = -tone - 1.0;${shade ? `
    int pivot = int(RIG.x) / ${JOINT_STRIDE} * ${PIVOTS_PER_ARCH};${SHADE_VERTEX}` : ''}
    // záporná barva svršku = startovní číslo (bib.ts); ostatním vyjde souřadnice mimo jeho plochu
    vBib = tone < 0.0 ? vec3(position.x / ${BIB_HALF[0].toFixed(3)}, (position.y - ${BIB_Y.toFixed(3)}) / ${BIB_HALF[1].toFixed(3)}, position.z) : vec3(9.0);
    // plavky: svršek i spodek má barvu kůže a látku podle střihu na něm kreslí swimMark; paže a rameno jsou holé
    if (suit > 0.0) {
      if (joint != ${JOINT.L_UPPER_ARM}.0 && joint != ${JOINT.R_UPPER_ARM}.0) vMark = vec4(peopleUnpack(tone), suit);
      tone = ${paint('0')}.x;
      vCloth = position.y / tall; vBib = vec3(position.x / tall, 9.0, position.z / tall);
    }
    vPeopleColor = peopleUnpack(tone < 0.0 ? -tone - 1.0 : tone) * (1.0 - ${shade ? 'max(RIG.z, 0.0)' : 'RIG.z'});
    // zlomek dílu: dlaně (\`HANDS\`) mají v mrazu barvu rukavic ze čtvrtého texelu (\`extraTexel\`), ústa tón rtů z kůže
    if (fract(RIG.y) > 0.1) {
      if (part == ${PART.SKIN}) { vec4 ext = ${paint('3')}; if (ext.z > 0.5 && glovesDrawn(int(ext.w + 0.5))) vPeopleColor = peopleUnpack(ext.z) * (1.0 - RIG.z); }
      else { float skin = ${paint('0')}.x; vPeopleColor = peopleUnpack(skin < 0.0 ? -skin - 1.0 : skin) * vec3(${LIP_TINT.join(', ')}); }
    }${shade ? edgeVertex(paint('0'), paint('3')) : ''} }`)
    .replace('#include <begin_vertex>', '#include <begin_vertex>\n  transformed = peopleP;');
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vPeopleColor;\nvarying vec3 vBib;\nvarying float vCloth;\nflat varying vec4 vMark;\nflat varying float vCabin;' + (shade ? `\n${SHADE_VARYINGS}\n${EDGE_VARYINGS}` : '') + CLOTH_GLSL + SWIM_GLSL)
    .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + CABIN_GLSL('vCabin', 'step(0.001, vCabin)'))
    .replace('#include <color_fragment>', `#include <color_fragment>
  float clothPx = fwidth(vCloth), sidePx = fwidth(vBib.x); // derivace nesmí být pod podmínkou
  vec3 peopleTone = vMark.w > 0.5 ? mix(vPeopleColor, vMark.rgb, vMark.w > ${CLOTH.FITTED - 0.5} ? swimMark(vMark.w, abs(vBib.x), vCloth, vBib.z, max(0.0005, sidePx * 0.5), max(0.0005, clothPx * 0.5)) : clothMark(vMark.w, vCloth, clothPx)) : vPeopleColor;
${shade ? EDGE_FRAGMENT : ''}  diffuseColor.rgb *= max(abs(vBib.x), abs(vBib.y)) < 1.0 && vBib.z > 0.0 ? vec3(0.8) : peopleTone;${shade ? SHADE_FRAGMENT : ''}`);
  if (near) sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', '#include <common>\nflat varying float vNear;')
    .replace('#include <clipping_planes_fragment>', thin('vNear'));
}

function dataTexture(width: number, height: number): THREE.DataTexture {
  const t = new THREE.DataTexture(new Float32Array(width * height * 4), width, height, THREE.RGBAFormat, THREE.FloatType);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.userData.shared = true;
  t.needsUpdate = true;
  return t;
}

const figureCache: THREE.BufferGeometry[][] = [];
/**
 * Zdrojové geometrie archetypu [LOD] (sdílené všemi vykreslovači, např. venku a v interiéru; BatchedMesh si data
 * zkopíruje). Stavba všech trvá stovky ms, proto jednou za běh a masky až při prvním použití.
 */
function figureRow(arch: number): THREE.BufferGeometry[] {
  return figureCache[arch] ??= ([0, 1, 2] as Lod[]).map((l) => {
    const g = compactGeometry(l ? buildFigure(arch, l, undefined, false, l === 1) : roundFigure(arch));
    g.userData.shared = true;
    return g;
  });
}
/** všechny archetypy [archetyp][LOD] */
export const figureGeometries = (): THREE.BufferGeometry[][] => ARCHETYPES.map((_, a) => figureRow(a));
/** maska (Mikuláš, anděl, čert, čarodějnice): většinu roku ji nikdo nemá */
const costume = (arch: number): boolean => !!cutParts(ARCHETYPES[arch].cut).tall;

let roundCache: THREE.BufferGeometry[][] | null = null;
/** jen Ultra: tvarované ruce, u lidí v čepici i zaoblená čepice a tlumená barva [archetyp][LOD] */
function roundCapGeometries(): THREE.BufferGeometry[][] {
  return roundCache ??= ARCHETYPES.map((a, i) => ((cutParts(a.cut).cap ? [0, 1, 2] : [0, 1]) as Lod[]).map((l) => {
    const g = compactGeometry(buildFigure(i, l, undefined, true));
    g.userData.shared = true;
    return g;
  }));
}

/** zaoblená síť, na jejíž trup se přikládají tašky */
export const roundShape = (arch: number): THREE.BufferGeometry => roundCapGeometries()[arch][0];
/** archetyp s jiným účesem [LOD]; LOD2 vlasy nemá, zůstává společný (zaoblená čepice ho má vlastní) */
function styledFigure(arch: number, hair: HairStyle, round: boolean): THREE.BufferGeometry[] {
  if (!round) return [roundFigure(arch, hair), buildFigure(arch, 1, hair, false, true)].map(compactGeometry);
  return ((cutParts(ARCHETYPES[arch].cut).cap ? [0, 1, 2] : [0, 1]) as Lod[]).map((l) => compactGeometry(buildFigure(arch, l, hair, true)));
}
/** o kolik vrcholů se dávka zvětší, když se varianta účesu nevejde (asi 0,75 MB, kolem dvaceti variant) */
const STYLE_ROOM = 18000;
/** jen Ultra: archetyp (s účesem `hair`, má-li jiný než tělo) i s taškami a pokrývkami hlavy, které shader ukáže jen tomu, kdo je má */
export function dressedFigure(arch: number, lod: Lod, hair?: HairStyle): THREE.BufferGeometry {
  // nejhrubší úroveň má vlasy jen pod zimní čepicí, viz `styledFigure`
  const own = hair && (lod < 2 || cutParts(ARCHETYPES[arch].cut).cap) ? buildFigure(arch, lod, hair, true) : null;
  const g = withExtras(arch, own ?? roundCapGeometries()[arch][lod] ?? figureRow(arch)[lod], roundShape(arch), lod === 2);
  own?.dispose();
  return compactGeometry(g);
}

/** barva pletené čepice a šály jednoduché postavy v Ultra: jako u podrobné bez křiklavého tónu */
export function mutedKnit(color: number): number {
  if (KNIT.includes(color)) return color; // z šatníku už tlumená je
  const c = [(color >>> 16) & 255, (color >>> 8) & 255, color & 255], y = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
  return c.map((v) => Math.round((v + (y - v) * 0.35) * 0.78)).reduce((n, v) => (n << 8) | v, 0);
}

/** střední jas úpletu podrobné postavy vůči čisté barvě (lineárně, žebra) a kolik plochy zabere vzor úpletu a bavlny (`WEAR_COLOR` v ultraMaterials.ts) */
const KNIT_TONE = 0.82, PATTERN_SHARE: Partial<Record<Wear['fabric'], Record<Wear['pattern'], number>>> = { knit: { plain: 0, stripe: 0.5, check: 0.25 }, cotton: { plain: 0, stripe: 0.4, check: 0.25 } };
/** kůže podrobné postavy má stíny kolem očí, nosu a brady */
const SKIN_TONE = 0.67;
/** světlé vlasy mají tmavší kořínky a mezery mezi prameny, tmavé se naopak lesknou: násobek podle jasu barvy */
const hairTone = (l: number): number => 1.7 - 0.86 * Math.min(1, Math.max(0, (l - 0.1) / 0.2));
/** barva po úpravě lineárních složek */
const relit = (color: number, f: (v: number) => number): number => [16, 8, 0].reduce((n, s) => { const v = Math.min(1, f(linear((color >> s & 255) / 255))); return n | Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)) << s; }, 0);
const toned = (color: number, k: number): number => relit(color, (v) => v * k);
const luma = (c: number): number => 0.3 * linear((c >> 16 & 255) / 255) + 0.59 * linear((c >> 8 & 255) / 255) + 0.11 * linear((c & 255) / 255);
/** průměr svršku se vzorem: na tmavé látce jsou pruhy světlé, na ostatních tmavší (`wearTone` v ultraMaterials.ts); bundy a kabáty vzor nemají */
function clothMean(color: number, wear: Wear, drawn = false): number {
  const k = wear.fabric === 'knit' ? KNIT_TONE : 1, share = drawn ? 0 : PATTERN_SHARE[wear.fabric]?.[wear.pattern] ?? 0, dark = luma(color) < 0.06;
  return k === 1 && !share ? color : relit(color, (v) => k * (v + share * (dark ? 0.31 : -0.6 * v)));
}
/** druhá barva vzoru, který kreslí shader; průměr obou podle `PATTERN_SHARE` je `clothMean` */
function clothMarkColor(color: number, wear: Wear): number {
  const k = wear.fabric === 'knit' ? KNIT_TONE : 1, dark = luma(color) < 0.06;
  return relit(color, (v) => k * (dark ? v + 0.31 : 0.4 * v));
}

/**
 * Paleta jednoduché postavy, jak ji kreslí vykreslovač i statický dav. `ultra` = zaoblená podoba (`buildFigure` s `round`),
 * `uniform` = stejnokroj, který barvy nemění, `wear` = látka a vzor svršku pro stejný jas jako u podrobné postavy,
 * `drawn` = vzor nakreslí shader, paleta drží jen základní barvu.
 */
export function shownPalette(arch: number, scale: number, palette: readonly number[], ultra: boolean, uniform = false, wear?: Wear, drawn = false): number[] {
  const out = (ultra && !uniform ? streetPalette(palette) : palette).slice(0, PALETTE_SIZE);
  out[PART.HAIR] = simplePalette(arch, scale, palette)[PART.HAIR];
  if (ultra) {
    const skin = palette[PART.SKIN], hair = out[PART.HAIR];
    if (hair !== skin) out[PART.HAIR] = toned(hair, hairTone(luma(hair)));
    for (let p = 0; p < PALETTE_SIZE; p++) if (palette[p] === skin || p === PART.HAIR && hair === skin) out[p] = toned(skin, SKIN_TONE);
  }
  if (ultra && wear && !uniform) for (const p of [PART.TOP, PART.SLEEVE]) if (palette[p] !== palette[PART.SKIN]) out[p] = clothMean(out[p], wear, drawn && clothKind(palette, wear) > 0);
  const cap = palette[PART.ACCENT], scarf = palette[PART.SPARE] || cap;
  // místo čepice vlasy, místo šály límec, kapuce z látky bundy: musí mít přesně jejich barvu
  const knit = (c: number) => (c === palette[PART.HAIR] ? out[PART.HAIR] : c === palette[PART.TOP] ? out[PART.TOP] : ultra ? mutedKnit(c) : c);
  const a = knit(cap), b = knit(scarf);
  out[PART.ACCENT] = ultra ? b : a; out[PART.SPARE] = ultra ? a : b;
  return out.map((c) => c & 0xffffff);
}

const _m = new THREE.Matrix4(), _ball = new THREE.Vector3(), _pose = new Float64Array(POSE_PARAMS), _p = [0, 0, 0], _n = [0, 1, 0], _stance = [0, 0, 0, 0, 0, 3, 0], _own = [0, 0, 0, 0];

/** kloub jednoduché postavy pro kost podrobné (trup a hlava se samy neohýbají) */
const JOINT_OF: Partial<Record<number, number>> = {
  [BONE.L_UPPER_ARM]: JOINT.L_UPPER_ARM, [BONE.L_FOREARM]: JOINT.L_FOREARM, [BONE.R_UPPER_ARM]: JOINT.R_UPPER_ARM, [BONE.R_FOREARM]: JOINT.R_FOREARM,
  [BONE.L_THIGH]: JOINT.L_THIGH, [BONE.L_SHIN]: JOINT.L_SHIN, [BONE.L_FOOT]: JOINT.L_SHIN, [BONE.R_THIGH]: JOINT.R_THIGH, [BONE.R_SHIN]: JOINT.R_SHIN, [BONE.R_FOOT]: JOINT.R_SHIN,
};
const SEATED: ReadonlySet<number> = new Set([STATE.SIT, STATE.DRIVE]);
const FLAT: ReadonlySet<number> = new Set([STATE.DOWN, STATE.FALL, STATE.GETUP, STATE.LIE, STATE.SWIM, STATE.SAVE]);
const dimsCache = new Map<number, AvatarDims>(), ballCache = new Map<number, BodyBall[]>();
function ballsOf(arch: number, pack: boolean): BodyBall[] {
  const key = arch * 2 + (pack ? 1 : 0), { body, cut } = ARCHETYPES[arch];
  let balls = ballCache.get(key);
  if (balls) return balls;
  let dims = dimsCache.get(body);
  if (!dims) dimsCache.set(body, dims = avatarDims(proportions(BODIES[body])));
  const wears = cutParts(cut);
  ballCache.set(key, balls = bodyBalls(dims, wears.skirt || wears.coat, pack, !!BODIES[body].hat && wears.cap));
  return balls;
}

/** Deštník a telefon člověka ze skupiny. `pose` = jak čeká, null = jde nebo dělá něco jiného. */
export interface HandProp { readonly seed: number; height: number; umbrella: boolean; phone: boolean; pose: PersonState | null }

export class PeopleRenderer {
  readonly mesh: THREE.BatchedMesh;
  readonly material: THREE.MeshStandardMaterial;
  /** týž materiál s maskou; dávka ho má jen ve snímcích, kdy je někdo těsně u kamery */
  readonly nearMaterial: THREE.MeshStandardMaterial;
  readonly depthMaterial: THREE.MeshDepthMaterial;
  /** stín s maskou; dávka ho má jen ve snímcích, kdy se někdo objevuje nebo mizí */
  readonly fadeDepth: THREE.MeshDepthMaterial;
  readonly slots: PeopleSlots;
  private readonly spare: THREE.BatchedMesh;
  /** id geometrie v BatchedMesh [archetyp][LOD] */
  private geo: number[][] = [];
  /** tytéž tabulky pro běžnou a zaoblenou čepici; druhá vznikne až v Ultra */
  private readonly pool: GeometryPool;
  private plainGeo: number[][] = [];
  private roundGeo: number[][] | null = null;
  /** jen Ultra: táž podoba podle řádku s taškami a pokrývkami hlavy (`carried.ts`) */
  private readonly dressed = new Map<number, number[]>();
  private readonly dressedIds = new Map<string, number>();
  /** řádky, pro které se podoba s taškou teprve postaví: nejvýš jeden za snímek, do té doby se kreslí bez ní */
  private readonly undressed = new Set<number>();
  /** kdo má v Ultra něco z nich: 1 pokrývka hlavy, 2 taška; bit 4 = taška je teď vidět */
  private readonly extras = new Map<number, number>();
  private readonly fewer: boolean;
  /** řádek tabulky geometrií podle id: archetyp, nebo jeho varianta s jiným účesem */
  private row = new Uint16Array(0);
  /** varianty archetypů s jiným účesem, než má tělo; vznikají až s prvním člověkem, který ho má */
  private readonly styled = new Map<string, number>();
  private readonly styles: { arch: number; hair: HairStyle }[] = [];
  private uniforms: Uniforms;
  private dyn: THREE.DataTexture;
  private pal: THREE.DataTexture;
  /** použitá úroveň a viditelnost podle id (zápis do BatchedMesh jen při změně) */
  private shownLod = new Uint8Array(0);
  private shownVis = new Uint8Array(0);
  // seznamy pro stínový průchod (id instancí)
  private hideIds: number[] = [];
  private swapIds: number[] = [];
  private swapLod: number[] = [];
  private swapTo: number[] = [];
  /** kdo je vidět v podobě Ultra, ale stín za něj vrhá jednoduchá postava */
  private ghostIds: number[] = [];
  private readonly fades = new Fades(() => this.slots.show, (id) => this.remove(id));
  /** ms práce uvnitř onBeforeRender/onBeforeShadow za poslední snímek (měření) */
  internalMs = 0;
  /**
   * geometrie a datové textury ještě nejsou na GPU: mesh zůstane viditelný (bez instancí) do prvního vykreslení,
   * aby se ~2,4 MB nahrálo v prvním snímku hry, ne až s první postavou
   */
  private pendingUpload = true;
  /** nejbližší lidé v podobě Ultra; mimo Ultra se modul ani data nestahují */
  private crowd: UltraCrowd | null = null;
  private crowdWait = 0;
  /** zvláštní výstroj podrobných postav; jednoduchých se netýká */
  private gear = new Map<number, UltraGear>();
  /** komu někdo něco dal do dlaně: paže mu zůstanou viset i po přepisu palety (vzhled, kvalita) */
  private taken = new Set<number>();
  /** koho naposledy schoval `lensSolid` (hystereze mezi jeho dvěma mezemi; průběžná plnost to neřekne) */
  private screened = new Set<number>();
  /** co mají v ruce postavy ze skupin (`PeopleGroup.carry`); kreslí to `PedRender` do dávek chodců */
  readonly props = new Map<number, HandProp>();
  /** vzhled zadaný hrou; v Ultra se z něj počítá tlumená paleta */
  private source = new Map<number, readonly number[]>();
  private wear = new Map<number, Wear>();
  private disposed = false;
  private offUltra: () => void;
  private offShade: () => void;
  /** výška povrchu pro chodidla podrobných chodců (nepovinné) */
  ground: GroundProbe | null = null;

  /** překlad shaderů podrobné postavy předem (jen venkovní scéna hry) */
  prepare: UltraCrowd['prepare'] = null;
  private readonly ultraLimit: PeopleRendererOpts['ultra'];

  constructor(opts: PeopleRendererOpts = {}) {
    this.ultraLimit = opts.ultra;
    const cap = Math.max(DYN_W, Math.ceil((opts.capacity ?? 256) / DYN_W) * DYN_W);
    this.slots = new PeopleSlots(cap, opts.lod);
    this.dyn = dataTexture(DYN_W, cap / DYN_W);
    this.pal = dataTexture(DYN_W * PAINT_TEXELS, cap / DYN_W);
    this.uniforms = { uPeoplePivots: { value: PIVOTS }, uPeopleDyn: { value: this.dyn }, uPeoplePal: { value: this.pal } };
    const [main, close] = [PEOPLE_PROGRAM, PEOPLE_NEAR_PROGRAM].map((name, i) => {
      const m = new THREE.MeshStandardMaterial({ roughness: 0.85 });
      m.name = name;
      m.onBeforeCompile = (sh) => { Object.assign(sh.uniforms, this.uniforms); inject(sh, false, i === 1, peopleShade()); };
      m.customProgramCacheKey = () => name;
      applyLampLight(m, 'object');
      // až po lampách: ty si klíč zapamatují, zastínění se mění s úrovní grafiky
      const lamp = m.customProgramCacheKey.bind(m);
      m.customProgramCacheKey = () => `${lamp()}${peopleShade() ? '|shade' : ''}`;
      m.userData.shared = true;
      return m;
    });
    const [depth, fading] = [PEOPLE_DEPTH_PROGRAM, PEOPLE_FADE_PROGRAM].map((name, i) => {
      const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
      m.name = name;
      m.onBeforeCompile = (sh) => { Object.assign(sh.uniforms, this.uniforms); inject(sh, true, i === 1); };
      m.customProgramCacheKey = () => name;
      m.userData.shared = true;
      return m;
    });
    this.fadeDepth = fading; this.material = main; this.nearMaterial = close; this.depthMaterial = depth;

    const geos = ARCHETYPES.map((_, a) => (costume(a) ? [] : figureRow(a)));
    let v = 0, idx = 0;
    const unique = new Map(geos.flat().map((g) => [geometryKey(g), g]));
    for (const g of unique.values()) { v += g.attributes.position.count; idx += g.index!.count; }
    const mesh = (this.mesh = new THREE.BatchedMesh(cap, v, idx, main));
    mesh.name = opts.name ?? 'people';
    mesh.sortObjects = false;
    mesh.perObjectFrustumCulled = true;
    mesh.frustumCulled = false;
    mesh.castShadow = true;
    mesh.receiveShadow = opts.receiveShadow ?? false;
    mesh.matrixAutoUpdate = false;
    mesh.customDepthMaterial = depth;
    mesh.geometry.userData.shared = true;
    // Data po postavách (animace, paleta) zachová zhuštěný index přes mapu vrcholu na instanci.
    compactFallbackInstances(mesh);
    mesh.userData.shared = true;
    // nikdy se nekreslí: předkompilace scény prochází i skryté objekty, takže varianta u kamery nezdrží první snímek
    const spare = this.spare = new THREE.BatchedMesh(1, geos[0][2].attributes.position.count, geos[0][2].index!.count, close);
    spare.addInstance(new GeometryPool(spare).add(geos[0][2]));
    spare.name = 'people-near-warmup';
    spare.visible = spare.frustumCulled = spare.matrixAutoUpdate = false;
    spare.receiveShadow = mesh.receiveShadow;
    spare.castShadow = true; spare.customDepthMaterial = fading;
    spare.userData.shared = spare.geometry.userData.shared = true;
    mesh.add(spare);
    // obalová koule geometrie (zvětšená o BOUNDS_PAD v buildFigure) se při addGeometry zkopíruje
    this.pool = new GeometryPool(mesh);
    for (const row of geos) this.geo.push(row.map((g) => this.pool.add(g)));
    if (opts.fewerGeometries) this.geo = this.geo.map((row, a) => row.map((_, l) => this.geo[reducedArchetype(a, l)][l]));
    this.plainGeo = this.geo;
    this.fewer = !!opts.fewerGeometries;
    this.grow(cap);
    this.offShade = onPeopleShade(() => { main.needsUpdate = close.needsUpdate = true; });
    this.offUltra = onUltraPeople(() => { if (!ultraPeople()) { this.dropCrowd(); this.setRoundCaps(false); } });

    const before = mesh.onBeforeRender.bind(mesh), beforeShadow = mesh.onBeforeShadow.bind(mesh);
    mesh.onBeforeRender = (...a) => { const t0 = performance.now(); before(...a); this.pendingUpload = false; this.internalMs += performance.now() - t0; };
    mesh.onBeforeShadow = (...a) => {
      const t0 = performance.now();
      groundShadow(mesh, a[3]);
      const hide = this.hideIds, sw = this.swapIds, ghost = this.ghostIds;
      for (let k = 0; k < ghost.length; k++) mesh.setVisibleAt(ghost[k], true);
      for (let k = 0; k < hide.length; k++) mesh.setVisibleAt(hide[k], false);
      for (let k = 0; k < sw.length; k++) mesh.setGeometryIdAt(sw[k], this.shape(sw[k], this.swapTo[k]));
      beforeShadow(...a);
      for (let k = 0; k < ghost.length; k++) mesh.setVisibleAt(ghost[k], false);
      for (let k = 0; k < hide.length; k++) mesh.setVisibleAt(hide[k], true);
      for (let k = 0; k < sw.length; k++) mesh.setGeometryIdAt(sw[k], this.shape(sw[k], this.swapLod[k]));
      this.internalMs += performance.now() - t0;
    };
  }

  /** geometrie postavy na úrovni `lod` */
  private shape(id: number, lod: number): number {
    const row = this.row[id];
    return ((this.extras.has(id) && this.dressed.get(row)) || this.geo[row])[lod];
  }

  /** počet postav */
  get count(): number { return this.slots.n; }

  /** přidá do `out` všechny postavy do `r` metrů od bodu */
  peopleWithin(x: number, z: number, r: number, out: { x: number; y: number; z: number }[]): void {
    const s = this.slots;
    for (let id = 0; id < s.active.length; id++)
      if (s.active[id] && Math.hypot(s.x[id] - x, s.z[id] - z) < r) out.push({ x: s.x[id], y: s.y[id], z: s.z[id] });
  }

  /** přidá postavu; vrací id (stálé po celý život postavy, po `remove` se může použít znovu) */
  add(look: PersonAppearance, x: number, y: number, z: number, heading = 0, state: PersonState = STATE.STAND): number {
    const mesh = this.mesh;
    if (mesh.instanceCount >= mesh.maxInstanceCount) this.grow(mesh.maxInstanceCount * 2);
    // nová postava začíná v LOD2 (nejlevnější); správnou úroveň dostane v nejbližším update
    const row = this.rowFor(look), id = mesh.addInstance(this.geo[row][2]);
    this.row[id] = row;
    this.slots.add(id, look.arch, look.scale, state);
    this.shownLod[id] = 2;
    this.shownVis[id] = 0;
    mesh.setVisibleAt(id, false);
    this.setWear(id, look.wear);
    this.writePalette(id, look.palette);
    if (this.extras.has(id)) mesh.setGeometryIdAt(id, this.shape(id, 2));
    this.setTransform(id, x, y, z, heading);
    return id;
  }

  remove(id: number): void {
    if (!this.slots.active[id]) return;
    this.crowd?.drop(id);
    this.gear.delete(id);
    this.taken.delete(id);
    this.screened.delete(id);
    this.props.delete(id);
    this.source.delete(id);
    this.wear.delete(id); this.extras.delete(id); this.leaving.delete(id); this.fades.drop(id);
    this.slots.remove(id);
    this.mesh.deleteInstance(id);
  }

  /** Postava se plynule objeví i se stínem, ve všech úrovních; volá se hned po `add`. */
  appear(id: number, seconds = APPEAR_S): void { if (this.slots.active[id]) this.fades.appear(id, seconds); }
  /**
   * Postava plynule zmizí i se stínem, teprve pak se sama uvolní (`remove`) a zavolá se `done`. Do té doby se s ní smí
   * hýbat; po `done` už její id neplatí. `remove` mezitím ji odebere hned a `appear` mizení obrátí, v obou případech se `done`
   * nezavolá. Přechod běží jen v `update`: dokud venkovní dav stojí (interiér, metro), čeká i `done`.
   */
  vanish(id: number, done?: () => void, seconds = APPEAR_S): void { if (this.slots.active[id]) this.fades.vanish(id, seconds, done); }
  /** v každé vzdálenosti jen nejhrubší model, bez stínu a bez podoby Ultra (dav v dálce) */
  setDistant(id: number, on: boolean): void { if (!this.slots.active[id]) return; if (on) this.slots.distant.add(id); else this.slots.distant.delete(id); }

  /** výstroj podrobné podoby v Ultra (stejnokroj); dnešní podobu ani draw cally nemění */
  setUltraGear(id: number, gear: UltraGear): void {
    this.gear.set(id, gear);
    this.crowd?.drop(id);
    if (this.source.has(id)) this.writePalette(id, this.source.get(id)!);
  }

  // Při pevném sedu ve voze je kanál amplitudy kroku volný. Záporně v něm předáme záklon, pod −1 sklon stehen (`SIT_LEGS`).
  private poseAmp(id: number): number {
    const s = this.slots;
    if (s.blend[id] < 1 && s.stopAmp[id]) return s.stopAmp[id];
    return s.state[id] === STATE.SIT && s.blend[id] === 1 && (s.aboard[id] || this.riders)
      ? -seatLean(ARCHETYPES[s.arch[id]].body, s.scale[id], !!this.riders) : s.state[id] === STATE.SIT && s.legs[id] || s.amp[id];
  }

  /** poloha (na zemi pod postavou; při sezení pod pánví) a natočení (0 = obličej na +z) */
  setTransform(id: number, x: number, y: number, z: number, heading: number): void {
    const s = this.slots;
    s.x[id] = x; s.y[id] = y; s.z[id] = z; s.heading[id] = heading;
    const sc = s.scale[id], c = Math.cos(heading) * sc, sn = Math.sin(heading) * sc, e = _m.elements;
    e[0] = c; e[1] = 0; e[2] = -sn; e[3] = 0;
    e[4] = 0; e[5] = sc; e[6] = 0; e[7] = 0;
    e[8] = sn; e[9] = 0; e[10] = c; e[11] = 0;
    // vedle podrobných postav stojí bruslař ve stejné výšce jako ony, aby při přechodu neposkočil
    e[12] = x; e[13] = this.crowd && s.state[id] === STATE.SKATE ? y + BLADE * sc : y; e[14] = z; e[15] = 1;
    // bez podrobných postav jede dvojice za ruce rovně: jednoduché paže k sobě natáhnout neumí a v náklonu by se rozpojily.
    // V Ultra je jednoduchá jen zdálky a při přechodu by narovnaná hlava uskočila do strany
    const bank = s.banks.size && (this.crowd || !s.link[id]) ? s.banks.get(id) : undefined;
    if (bank) {
      // náklon kolem brusle: osa vzhůru se sklopí doleva, chodidla zůstanou na místě
      const u = Math.sin(bank), v = Math.cos(bank);
      e[0] = c * v; e[1] = -sc * u; e[2] = -sn * v;
      e[4] = c * u; e[5] = sc * v; e[6] = -sn * u;
    } else if (s.aboard[id]) {
      const pitch = s.seatPitch.get(id);
      if (pitch) {
        const u = Math.sin(pitch), v = Math.cos(pitch);
        e[4] = sn * u; e[5] = sc * v; e[6] = c * u;
        e[8] = sn * v; e[9] = -sc * u; e[10] = c * v;
      }
    }
    this.mesh.setMatrixAt(id, _m);
  }

  /** od této vzdálenosti stačí stínu nejhrubší postava (m), `Infinity` = běžná hranice */
  set shadowDetail(dist: number) { this.slots.shadowDetail = dist; }
  /** postava bez stínu, dokud se nevrátí (`off` = false) nebo neodebere */
  setShadowless(id: number, off = true): void { if (!off) this.slots.shadowless.delete(id); else if (this.slots.active[id]) this.slots.shadowless.add(id); }
  /** pult, u kterého postava obsluhuje; projeví se jen v podrobné podobě Ultra */
  setCounter(id: number, spot: import('./ultra/ultraCounter').CounterSpot): void { if (this.slots.active[id]) this.slots.counters.set(id, spot); }
  /** náklon celého těla do zatáčky (rad, kladně doleva); platí od dalšího `setTransform` */
  setBank(id: number, bank: number): void { if (this.slots.active[id]) this.slots.banks.set(id, bank); }
  /** co dělá sedící s rukama: čte, jí, telefonuje…, `null` = nic zvláštního; může se měnit za běhu. Jen podrobná podoba v Ultra, jinde nic nepřidá. */
  setHabit(id: number, habit: import('./ultra/ultraRiders').RiderHabit | null): void { if (!this.slots.active[id]) return; if (habit) this.slots.habits.set(id, habit); else this.slots.habits.delete(id); }
  /**
   * jak sedící sedí: `back` opřený o opěradlo za sebou, `crossed` noha přes nohu (před kolena musí být volno, ne ke stolku), `null` = rovně.
   * Děti a lidé v sukni nebo kabátu nohy nepřekříží. Jen podrobná podoba v Ultra, jinde nic nepřidá.
   */
  setSit(id: number, style: import('./ultra/ultraPedPose').SitStyle | null): void { if (!this.slots.active[id]) return; if (style) this.slots.sits.set(id, style); else this.slots.sits.delete(id); }
  /** místo ve vozidle; projeví se jen v podrobné podobě Ultra */
  setCrewSeat(id: number, seat: import('./ultra/ultraCrew').CrewSeat): void { if (this.slots.active[id]) this.slots.crews.set(id, seat); }

  /** fáze kroku podle ujeté dráhy (`advancePhase`) a amplituda 0–1 pro chůzi a běh */
  setGait(id: number, phase: number, amp: number): void {
    this.slots.phase[id] = phase;
    this.slots.amp[id] = amp;
  }

  /** sklon stehen sedícího ve voze (`seatLegs`), 0 = obyčejný sed; krok ho nepřepíše a platí, dokud sedí */
  setSeatLegs(id: number, amp: number): void { this.slots.legs[id] = amp; }
  /**
   * Posádka auta: vrcholy pod výškou `floor` (soustava postavy) se přitisknou na ni, nohy neprojdou prahem.
   * Kód jde amplitudou kroku pod −5 (`CABIN_FLOOR`), kterou sezení a řízení jinak nepoužívá.
   */
  setCabinFloor(id: number, floor: number): void { this.slots.amp[id] = this.slots.legs[id] = CABIN_FLOOR - Math.min(2, Math.max(-2, floor)); }

  /** stav (chůze, běh, stání, čekání, sezení, tleskání) s prolnutím za `fade` s */
  setState(id: number, state: PersonState, fade = STATE_FADE): void {
    this.slots.setState(id, state, fade);
  }

  /** pravá ruka drží předmět (deštník): pevná póza paže v každém stavu, úchop vrací `handPoint`; `lower` = jak daleko ho už spustila (`PeopleSlots.lower`) */
  setHold(id: number, hold: boolean, lower = 0): void {
    this.slots.hold[id] = hold ? 1 : 0;
    this.slots.lower[id] = lower;
  }

  /**
   * Táhne kufr: jedna paže visí u těla a nekývá se (póza držení za ruku). Kdo se s někým drží za ruce, táhne tou
   * druhou. Vrací, ve které ruce kufr je.
   */
  setDrag(id: number, drag: boolean): 'left' | 'right' {
    const s = this.slots;
    if (s.partner.has(id)) return s.link[id] > 2 ? 'left' : 'right';
    s.link[id] = drag ? LINK.L_LOW : LINK.NONE;
    return 'left';
  }

  /** `hold` pro jednoduchou postavu, která paži neumí spouštět plynule */
  private holdOf(id: number): number {
    const s = this.slots;
    return s.hold[id] === 1 && Math.abs(s.lower[id]) > 0.5 ? 0 : s.hold[id];
  }

  /**
   * Držení za ruku: `a` drží `side` rukou ruku `b`, který stojí nebo jde po té straně. Místo druhého, aby se dlaně
   * potkaly, vrací `handHoldOffset` z archetypes.ts. Dítě ruku samo zvedne. Platí ve všech stavech do `letGo`.
   */
  holdHands(a: number, b: number, side: 'left' | 'right'): void {
    const s = this.slots;
    if (a !== b && s.active[a] && s.active[b]) s.join(a, b, side, (id) => shoulderHeight(s.arch[id], s.scale[id]));
  }

  /** pustí ruku (oběma) */
  letGo(id: number): void { this.slots.unlink(id); }

  /**
   * Postava se dívá na `other`: oči hned, hlava za nimi, za chůze méně; tělo natáčí volající. `null` pohled zruší, zruší ho
   * i `remove` kteréhokoli z nich. Projeví se jen v podrobné podobě Ultra, opakované volání nic nestojí.
   */
  lookAt(id: number, other: number | null): void {
    const s = this.slots;
    if (other === null || other === id || !s.active[id] || !s.active[other]) s.gaze.delete(id);
    else if (s.gaze.get(id) !== other) s.gaze.set(id, other);
  }

  /** Postava se dívá na bod světa (zásah, požár); má přednost před `lookAt`, `null` pohled zruší. Jen podrobná podoba Ultra. */
  lookAtPoint(id: number, at: { x: number; y: number; z: number } | null): void {
    if (at && this.slots.active[id]) this.slots.gazeAt.set(id, at); else this.slots.gazeAt.delete(id);
  }

  /** Obě ruce vepředu ve výšce pasu na madle (dětská hrazdička na ledě); platí ve všech stavech do `letGo`. */
  setPush(id: number): void { this.slots.hold[id] = 2; this.slots.link[id] = LINK.L_HIGH; }
  /** Ultra: tyč nebo madlo, kterého se stojící ve voze drží, v jeho soustavě */
  setGrip(id: number, grip: import('../vehicles/ultra/standGrip').StandGrip | null): void { if (grip) this.slots.grips.set(id, grip); else this.slots.grips.delete(id); }

  /** Ultra: postava jede uvnitř vozu se světlem kabiny 0–1 (`CABIN_GLSL`); `withPlayer` = jede v něm i hráč, podrobné postavy pak mají přednost před chodci venku */
  setCabin(id: number, light: number, withPlayer = false, pitch = 0): void {
    this.slots.cabin[id] = Math.min(1, Math.max(0, light)); this.slots.aboard[id] = withPlayer ? 2 : 1;
    if (pitch) this.slots.seatPitch.set(id, pitch); else this.slots.seatPitch.delete(id);
  }

  /** co nese v ruce podél těla (taška, pomlázka); jednoduchou podobu nemění */
  setCarried(id: number, hand: 'left' | 'right' | null): void { this.slots.grip[id] = hand === 'left' ? 1 : hand ? 2 : 0; }

  /** Natažená paže pro předávání zásilky. */
  setCarry(id: number, carry: boolean): void { this.slots.hold[id] = carry ? 2 : 0; }

  carryHandPoint(id: number, out: THREE.Vector3): THREE.Vector3 {
    return this.gripPoint(id, CARRY_HAND, out);
  }

  /** úchop z klidové tabulky `hands` (po tělech) s poklesem kroku a postojem jako u vrcholů dlaně */
  private gripPoint(id: number, hands: ArrayLike<number>, out: THREE.Vector3): THREE.Vector3 {
    this.handsTaken(id);
    const s = this.slots, body = ARCHETYPES[s.arch[id]].body, b = body * 3;
    _p[0] = hands[b]; _p[1] = hands[b + 1] + this.stepDip(id); _p[2] = hands[b + 2];
    const [shift, turn, head, roll] = stancePose(this.stanceOf(id, _own), s.prev[id], s.state[id], s.blend[id], _stance);
    stancePoint(PIVOTS, body, shift, turn, head, roll, _p);
    return this.toWorld(id, _p[0], _p[1], _p[2], out);
  }

  /** pravá (nebo levá) dlaň v aktuální póze, i u sedícího člověka (`handPoint` a `carryHandPoint` počítají se stojícím) */
  posedHandPoint(id: number, out: THREE.Vector3, left = false, reach?: number): THREE.Vector3 {
    this.handsTaken(id);
    const b = ARCHETYPES[this.slots.arch[id]].body * 3;
    this.posePoint(id, left ? JOINT.L_FOREARM : JOINT.R_FOREARM, [left ? -REST_HAND[b] : REST_HAND[b], REST_HAND[b + 1], REST_HAND[b + 2]], out);
    this.crowd?.toGrip(id, left, out, reach);
    return out;
  }

  /** pokles těla při chůzi a běhu (m při měřítku 1), aby předmět zůstal v ruce */
  private stepDip(id: number): number {
    const s = this.slots, t = s.blend[id], amp = this.poseAmp(id), dip = (state: number) => gaitDip(state, s.phase[id], amp);
    return ((1 - t) * dip(s.prev[id]) + t * dip(s.state[id])) * PIVOTS[(ARCHETYPES[s.arch[id]].body * PIVOTS_PER_ARCH + 2) * 4];
  }

  /** úchop pravé ruky v póze „drží“ ve světových souřadnicích (pro deštník) do `out` */
  handPoint(id: number, out: THREE.Vector3): THREE.Vector3 {
    this.gripPoint(id, HOLD_HAND, out);
    this.crowd?.toGrip(id, false, out);
    return out;
  }

  /**
   * Bod postavy v aktuální póze (CPU póza shodná se shaderem) ve světových souřadnicích: `joint` z `JOINT`,
   * `local` = bod v klidové póze při měřítku 1. Pro měření (klouzání chodidel, tests/dev/people.mjs).
   */
  posePoint(id: number, joint: number, local: readonly number[], out: THREE.Vector3): THREE.Vector3 {
    const s = this.slots, body = ARCHETYPES[s.arch[id]].body;
    const p = [local[0], local[1], local[2]], n = [0, 1, 0];
    poseVertexState(PIVOTS, body * JOINT_STRIDE + joint, s.prev[id], s.state[id], s.blend[id], s.phase[id], this.poseAmp(id), p, n, this.holdOf(id) === 1, s.hold[id] === 2, s.link[id], this.stanceOf(id, _own));
    return this.toWorld(id, p[0], p[1], p[2], out);
  }

  private toWorld(id: number, lx: number, ly: number, lz: number, out: THREE.Vector3): THREE.Vector3 {
    const s = this.slots, sc = s.scale[id], h = s.heading[id], c = Math.cos(h), sn = Math.sin(h);
    return out.set(s.x[id] + (c * lx + sn * lz) * sc, s.y[id] + ly * sc, s.z[id] + (-sn * lx + c * lz) * sc);
  }

  /** kreslí se právě podrobná postava Ultra? Změna vzhledu by ji na chvíli vyměnila za jednoduchou. */
  detailed(id: number): boolean { return this.crowd?.covers(id) ?? false; }

  /** změna vzhledu (archetyp, měřítko, paleta) */
  setLook(id: number, look: PersonAppearance): void {
    const s = this.slots;
    this.crowd?.drop(id);
    s.arch[id] = look.arch;
    s.scale[id] = look.scale;
    this.setWear(id, look.wear);
    this.row[id] = this.rowFor(look);
    this.writePalette(id, look.palette);
    this.mesh.setGeometryIdAt(id, this.shape(id, this.shownLod[id]));
    this.setTransform(id, s.x[id], s.y[id], s.z[id], s.heading[id]);
  }

  /** kamera posledního snímku (převlékání mimo záběr) */
  view: THREE.Camera | null = null;
  /** jednou za snímek po zápisu poloh: LOD, viditelnost, vrhače stínu, fáze klidových stavů a data pro shader */
  update(dt: number, camera: THREE.Camera): void {
    this.internalMs = 0;
    this.view = camera;
    this.fades.step(dt);
    const s = this.slots, mesh = this.mesh, n = s.n;
    if (!n) { this.dropCrowd(); mesh.visible = this.pendingUpload; return; }
    const cp = camera.getWorldPosition(_cam);
    s.step(dt, cp.x, cp.y, cp.z);
    if (ultraPeople()) { this.setRoundCaps(true); for (const row of this.undressed) { this.dressRow(row); break; } this.updateCrowd(dt, camera); }
    this.fadeNear(dt, camera);
    const d = this.dyn.image.data as Float32Array;
    this.hideIds.length = 0; this.swapIds.length = 0; this.swapLod.length = 0; this.swapTo.length = 0; this.ghostIds.length = 0;
    const fullShadow = ultraPeople();
    let shown = 0, close = false, fading = false;
    for (let i = 0; i < n; i++) {
      const id = s.ids[i], show = s.show[id], covered = this.crowd?.covers(id), vis = covered ? 0 : s.visible[i], ghost = covered && (show < 1 || this.crowd!.farShade(id)) && s.visible[i] && s.caster[i];
      if (vis !== this.shownVis[id]) { mesh.setVisibleAt(id, vis === 1); this.shownVis[id] = vis; }
      if (!vis && !ghost) continue;
      shown++;
      if (ghost) this.ghostIds.push(id);
      const solid = s.near[id] * show;
      close ||= solid < 1; fading ||= show < 1;
      const lod = s.lod[i];
      if (lod !== this.shownLod[id]) { mesh.setGeometryIdAt(id, this.shape(id, lod)); this.shownLod[id] = lod; }
      const extra = this.extras.get(id);
      if (extra && extra & 2 && this.bagOut(id) !== extra > 3) this.writeExtras(id);
      // stín: ostatní se ve stínovém průchodu skryjí, vrhače mají svou úroveň
      if (!s.caster[i]) this.hideIds.push(id);
      else {
        const to = fullShadow ? 1 : s.shadowLod(i);
        if (lod !== to) { this.swapIds.push(id); this.swapLod.push(lod); this.swapTo.push(to); }
      }
      const o = id * 4;
      d[o] = s.phase[id]; d[o + 1] = this.poseAmp(id); d[o + 2] = s.prev[id] * STATE_STRIDE + s.state[id] + HOLD_FLAG * (this.holdOf(id) + 3 * s.link[id]) + 0.5 * s.slope[id]; d[o + 3] = s.blend[id] + 2 * (Math.round(s.cabin[id] * CABIN_STEPS) + (CABIN_STEPS + 1) * (Math.ceil((1 - solid) * NEAR_STEPS) + (NEAR_STEPS + 1) * Math.ceil((1 - show) * NEAR_STEPS)));
    }
    this.dyn.needsUpdate = true;
    mesh.material = close ? this.nearMaterial : this.material;
    mesh.customDepthMaterial = fading ? this.fadeDepth : this.depthMaterial;
    // bez postav v dohledu ani prázdný draw call
    mesh.visible = shown > 0;
  }

  /** připraví postavu mimo dohled (vystupující dokud je ve voze); po odkrytí je hned v plné podobě */
  setHidden(id: number, hidden: boolean): void { this.slots.hidden[id] = hidden ? 1 : 0; }

  private readonly nearView = new NearView();
  /** bod, na který míří kamera zvenku (hráč nebo jeho vůz); kdo jde těsně před objektivem, plynule se rozplyne */
  lens: THREE.Vector3 | null = null;
  /** plnost postavy u kamery 0–1; předměty v rukou kreslené zvlášť se podle ní mají schovat s ní */
  nearOf(id: number): number { return this.slots.near[id] * this.slots.show[id]; }
  /** `whole` = u kamery se nerozplývá (hráč s ní právě mluví) */
  setWhole(id: number, whole: boolean): void { 
    if (!this.slots.active[id]) return;
    if (whole) this.slots.whole.add(id); else if (this.slots.whole.delete(id)) this.leaving.add(id);
  }
  /** po rozhovoru zůstali u kamery: rozplynou se plynule, ne jedním skokem */
  private readonly leaving = new Set<number>();

  /** rozplynutí lidí, které by jinak řízla blízká rovina kamery; stín zůstává */
  private fadeNear(dt: number, camera: THREE.Camera): void {
    const s = this.slots, view = this.nearView;
    if (!view.set(camera as THREE.PerspectiveCamera)) return;
    const eye = camera.getWorldPosition(_cam), lens = this.lens;
    const lx = lens ? lens.x - eye.x : 0, lz = lens ? lens.z - eye.z : 0, focus = Math.hypot(lx, lz);
    for (let i = 0; i < s.n; i++) {
      const id = s.ids[i], flat = FLAT.has(s.state[id]) || FLAT.has(s.prev[id]) && s.blend[id] < 1;
      const close = s.dist[i] < 3 && !s.whole.has(id) && view.flat(s.x[id], s.z[id]) < (flat ? NEAR_REACH.lying : NEAR_REACH.up);
      const still = s.aboard[id] > 0 || SEATED.has(s.state[id]);
      let through = 1;
      if (focus > 0 && !still && !flat && !s.whole.has(id)) {
        const dx = s.x[id] - eye.x, dz = s.z[id] - eye.z;
        // shora nebo zdola se měří k nejbližšímu bodu postavy od chodidel po temeno
        const dy = Math.max(0, s.y[id] - eye.y, eye.y - s.y[id] - 1.8 * s.scale[id]);
        through = lensSolid((dx * lx + dz * lz) / focus, Math.hypot(dx, dy, dz), focus, this.screened.has(id));
        if (through < 1) this.screened.add(id); else this.screened.delete(id);
      } else this.screened.delete(id);
      if (!close && through === 1 && s.near[id] === 1) { this.leaving.delete(id); continue; }
      const cut = close ? nearSolid(this.nearGap(id), still) : 1, want = Math.min(cut, through);
      // před objektivem mizí postupně; co by řízla blízká rovina, zmizí hned
      const soft = this.leaving.has(id), near = nearStep(s.near[id], want, dt, soft || through < cut);
      if (soft && near === want) this.leaving.delete(id);
      if (near === s.near[id]) continue;
      s.near[id] = near;
      this.crowd?.setNear(id, near * s.show[id]);
    }
  }

  /** mezera mezi tělem v aktuální póze a jehlanem oko – blízký obdélník (záporná = rovina ho řeže) */
  private nearGap(id: number): number {
    const s = this.slots, balls = ballsOf(s.arch[id], this.wear.get(id)?.bag === 'backpack'), fine = this.crowd?.nearGap(id, this.nearView, balls);
    if (fine != null) return fine;
    const body = ARCHETYPES[s.arch[id]].body, hold = this.holdOf(id);
    poseParams(PIVOTS, body, { state: s.state[id], prev: s.prev[id], blend: s.blend[id], phase: s.phase[id], amp: this.poseAmp(id), hold: hold === 1, carry: hold === 2, link: s.link[id], stance: this.stanceOf(id, _own) }, _pose);
    let gap = Infinity;
    for (const b of balls) {
      _p[0] = b.x; _p[1] = b.y; _p[2] = b.z; _n[0] = _n[2] = 0; _n[1] = 1;
      poseVertexAngles(PIVOTS, body * JOINT_STRIDE + (JOINT_OF[b.bone] ?? JOINT.NONE), _pose, _p, _n);
      const p = this.toWorld(id, _p[0], _p[1], _p[2], _ball);
      gap = Math.min(gap, this.nearView.gap(p.x, p.y, p.z) - b.r * s.scale[id]);
    }
    return gap;
  }

  /**
   * Ultra za zatmavenou obrazovkou: podrobné postavy v dosahu kamery se připraví všechny najednou a scéna začne bez
   * přechodů úrovní. Čeká nejvýš `ms`; kdo se nestihne, objeví se běžným přechodem.
   */
  async settle(camera: THREE.Camera, ms: number): Promise<void> {
    if (!ultraPeople() || !this.slots.n) return;
    const until = performance.now() + ms;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const work = async () => {
      await this.loadCrowd();
      const cp = camera.getWorldPosition(_cam);
      this.slots.step(0, cp.x, cp.y, cp.z);
      if (this.crowd) { this.crowd.riders = this.riders; await this.crowd.settle(camera, until); }
    };
    await Promise.race([work(), new Promise<void>((r) => { timer = setTimeout(r, ms); })]);
    clearTimeout(timer);
  }

  /** cestující ve voze a jeho tyče (jen ruce podrobných postav v Ultra) */
  riders: readonly RiderPole[] | null = null;

  private updateCrowd(dt: number, camera: THREE.Camera): void {
    if (this.crowd) {
      this.crowd.riders = this.riders;
      const parent = this.mesh.parent;
      if (parent && this.crowd.group.parent !== parent) parent.add(this.crowd.group);
      this.crowd.ground = this.ground;
      this.crowd.update(dt, camera);
      return;
    }
    // po neúspěšném stažení zkusí modul znovu za deset sekund
    this.crowdWait -= dt;
    if (this.crowdWait > 0) return;
    this.crowdWait = 10;
    void this.loadCrowd();
  }

  private loadCrowd(): Promise<void> {
    if (this.crowd) return Promise.resolve();
    return import('./ultra/UltraCrowd').then((m) => {
      if (this.crowd || !ultraPeople() || this.disposed) return;
      this.crowd = new m.UltraCrowd(this.slots, (id) => { const own = this.source.get(id)!, p = this.geo === this.roundGeo && !this.gear.has(id) ? streetPalette(own) : own.slice(0, PALETTE_SIZE); return p.map((c) => c & 0xffffff); }, (id) => this.gear.get(id), this.ultraLimit, (id) => this.source.get(id)!, (id) => (this.gear.has(id) ? undefined : this.wear.get(id)), (id, out) => this.stanceOf(id, out));
      this.crowd.prepare = this.prepare;
    }).catch((error: unknown) => console.warn('Chodci Ultra se nenačetli', error));
  }

  /** Ultra má zaoblené čepice i u jednoduchých postav; ostatní úrovně drží původní geometrii */
  private setRoundCaps(on: boolean): void {
    if (on && !this.roundGeo) {
      // Ultra staví zaoblené sítě všech archetypů najednou, masky proto doplní i tady
      for (let a = 0; a < ARCHETYPES.length; a++) this.addCostume(a);
      const own = this.styles.map((q) => styledFigure(q.arch, q.hair, true)), sets = roundCapGeometries().concat(own);
      this.room(sets.flat(), 0);
      const added = sets.map((row) => row.map((q) => this.pool.add(q)));
      for (const g of own.flat()) g.dispose();
      this.roundGeo = this.plainGeo.map((row, a) => row.map((id, l) => added[this.fewer ? reducedArchetype(a, l) : a][l] ?? id));
    }
    const next = on ? this.roundGeo! : this.plainGeo;
    if (next === this.geo) return;
    this.geo = next;
    const s = this.slots;
    for (let i = 0; i < s.n; i++) {
      const id = s.ids[i];
      this.writePalette(id, this.source.get(id)!);
      this.mesh.setGeometryIdAt(id, this.shape(id, this.shownLod[id]));
    }
  }

  /** místo v dávce pro další geometrie; `spare` = kolik vrcholů přidat navíc, aby se celá dávka nenahrávala s každou zvlášť */
  private room(all: readonly THREE.BufferGeometry[], spare: number): void {
    const list = this.pool.missing(all), mesh = this.mesh, g = mesh.geometry;
    const v = list.reduce((n, q) => n + q.attributes.position.count, 0), i = list.reduce((n, q) => n + q.index!.count, 0);
    if (mesh.unusedVertexCount >= v && mesh.unusedIndexCount >= i) return;
    mesh.setGeometrySize(g.attributes.position.count + v + spare, g.index!.count + i + spare * 3); // zhuštěná postava má necelé 3 indexy na vrchol
    mesh.geometry.userData.shared = true;
  }

  /**
   * Postaví nejvýš jednu dosud chybějící masku s pokrývkou hlavy z `heads`; vrací, jestli stavěl. První maska každého druhu
   * trvá jednotky až desítky ms a celá parta přichází najednou, proto se v den masek chystají po jedné za snímek.
   */
  prepareCostume(heads: readonly HeadWear[]): boolean {
    if (!heads.length) return false;
    const next = ARCHETYPES.findIndex((a, i) => !this.plainGeo[i].length && heads.includes(cutParts(a.cut).tall!));
    if (next >= 0) this.addCostume(next);
    return next >= 0;
  }

  /** doplní do dávky masku, kterou konstruktor vynechal (řádek se plní na místě, aby platil i pro `geo`) */
  private addCostume(arch: number): void {
    const row = this.plainGeo[arch];
    if (row.length) return;
    const all = figureRow(arch), source = ([0, 1, 2] as Lod[]).map((l) => (this.fewer ? reducedArchetype(arch, l) : arch));
    this.room(all.filter((_, l) => source[l] === arch), STYLE_ROOM);
    row.push(...source.map((a, l) => (a === arch ? this.pool.add(all[l]) : this.plainGeo[a][l])));
  }

  /**
   * Řádek geometrií člověka: jednoduchá postava má stejný účes jako podrobná (`personFeatures`), jinak by se při přiblížení
   * v Ultra změnil. Bez WEBGL_multi_draw (`fewerGeometries`) zůstává účes těla, každá další geometrie by byla draw call.
   */
  private rowFor(look: PersonAppearance): number {
    const arch = look.arch, own = BODIES[ARCHETYPES[arch].body].hair;
    this.addCostume(arch);
    if (this.fewer || look.palette[PART.HAIR] === look.palette[PART.SKIN]) return arch;
    const { hair } = personFeatures(arch, look.scale, look.palette, look.wear);
    if (hair === own) return arch;
    const key = `${arch}/${hair}`, known = this.styled.get(key);
    if (known !== undefined) return known;
    const plain = styledFigure(arch, hair, false), round = this.roundGeo ? styledFigure(arch, hair, true) : [];
    this.room([...plain, ...round], round.length ? STYLE_ROOM * 3 : STYLE_ROOM); // v Ultra se staví dvě sady
    const add = (list: THREE.BufferGeometry[], base: number[]) => base.map((id, l) => (list[l] ? this.pool.add(list[l]) : id));
    const row = this.plainGeo.length, ids = add(plain, this.plainGeo[arch]);
    this.plainGeo.push(ids);
    this.roundGeo?.push(add(round, ids));
    for (const g of [...plain, ...round]) g.dispose(); // dávka má vlastní kopii
    this.styled.set(key, row); this.styles.push({ arch, hair });
    return row;
  }

  /** Postaví podobu s taškami pro jeden řádek (asi 3 ms) a dá ji všem, kdo na ni čekají. */
  private dressRow(row: number): void {
    this.undressed.delete(row);
    if (this.dressed.has(row)) return;
    const base = this.plainGeo.length - this.styles.length, style = this.styles[row - base], arch = style?.arch ?? row, fresh: THREE.BufferGeometry[] = [], keys: string[] = [];
    const ids = ([0, 1, 2] as Lod[]).map((l) => {
      const a = this.fewer ? reducedArchetype(arch, l) : arch, key = `${a}/${style?.hair ?? ''}/${l}`;
      if (!this.dressedIds.has(key) && !keys.includes(key)) { keys.push(key); fresh.push(dressedFigure(a, l, style?.hair)); }
      return key;
    });
    this.room(fresh, STYLE_ROOM);
    fresh.forEach((g, i) => { this.dressedIds.set(keys[i], this.pool.add(g)); g.dispose(); });
    this.dressed.set(row, ids.map((key) => this.dressedIds.get(key)!));
    const s = this.slots;
    for (let i = 0; i < s.n; i++) { const id = s.ids[i]; if (this.row[id] === row && this.extras.has(id)) this.mesh.setGeometryIdAt(id, this.shape(id, this.shownLod[id])); }
  }

  /** Připraví účes člověka, který teprve přijde (nejvýš jedna varianta: běžně 1,5 ms, v Ultra 3 ms, při zvětšení dávky víc), aby se při doplnění ulice nestavěly všechny v jednom snímku. */
  prepareLook(look: PersonAppearance): void {
    const row = this.rowFor(look);
    if (this.geo === this.roundGeo && !this.dressed.has(row) && (hasBag(look.wear) || headKind(look.arch, look.wear))) this.undressed.add(row);
  }

  private dropCrowd(): void { this.crowd?.dispose(); this.crowd = null; this.crowdWait = 0; }

  private setWear(id: number, wear: Wear | undefined): void { if (wear) this.wear.set(id, wear); else this.wear.delete(id); }

  private writePalette(id: number, palette: readonly number[]): void {
    if (palette.length < PALETTE_SIZE) throw new Error(`paleta postavy má ${PALETTE_SIZE} barev`);
    const d = this.pal.image.data as Float32Array, o = id * PAINT_TEXELS * 4, ultra = this.geo === this.roundGeo;
    this.source.set(id, palette.slice(0, PALETTE_SIZE));
    d.set(shownPalette(this.slots.arch[id], this.slots.scale[id], palette, ultra, this.gear.has(id), this.wear.get(id), true), o);
    if (this.wear.get(id)?.tank && palette[PART.SLEEVE] === palette[PART.SKIN] && !this.gear.has(id)) d[o + PART.SKIN] = withBareShoulders(d[o + PART.SKIN]);
    if (this.wear.get(id)?.bib) d[o + PART.TOP] = withBib(d[o + PART.TOP]);
    // stráže a lidé ve stejnokroji stojí rovně
    const a = ARCHETYPES[this.slots.arch[id]], kind = BODIES[a.body].kind, cut = cutParts(a.cut);
    if (this.gear.has(id)) d.fill(0, o + PALETTE_SIZE + 4, o + PALETTE_SIZE + 8);
    else d.set(stanceVariant(palette[PART.SKIN], palette[PART.HAIR], this.slots.scale[id], kind === 'child' ? 0.55 : kind === 'senior' ? 0.7 : 1, cut.skirt || cut.coat ? 0.35 : 1), o + PALETTE_SIZE + 4);
    if (this.taken.has(id)) d[o + PALETTE_SIZE + 5] = 0;
    this.writeExtras(id);
  }

  /** postoj postavy (`Stance`); stejný ve všech podobách */
  stanceOf(id: number, out: number[] = [0, 0, 0, 0]): number[] {
    const d = this.pal.image.data as Float32Array, o = id * PAINT_TEXELS * 4 + PALETTE_SIZE + 4;
    for (let i = 0; i < 4; i++) out[i] = d[o + i];
    return out;
  }

  /** na dlaň se někdo ptá, aby do ní něco dal (kufr, telefon, vodítko): paže dál visí jako dřív, ať předmět neputuje */
  private handsTaken(id: number): void {
    this.taken.add(id);
    const d = this.pal.image.data as Float32Array, o = id * PAINT_TEXELS * 4 + PALETTE_SIZE + 5;
    if (!d[o]) return;
    d[o] = 0; this.pal.needsUpdate = true;
  }

  /** nese teď tašku? Ve voze ji podrobná postava také nemá. */
  private bagOut(id: number): boolean { return carries(this.slots.state[id]) && !this.riders && !this.slots.crews.has(id); }

  /** taška, pokrývka hlavy a vzor trička jen v Ultra, střih plavek a rukavice ve všech úrovních; ve stejnokroji je texel prázdný */
  private writeExtras(id: number): void {
    const d = this.pal.image.data as Float32Array, o = id * PAINT_TEXELS * 4 + PALETTE_SIZE, arch = this.slots.arch[id], source = this.source.get(id)!, own = this.wear.get(id);
    const wear = !this.gear.has(id) && (this.geo === this.roundGeo || own?.swim) ? own : undefined, bag = hasBag(wear), out = bag && this.bagOut(id), head = headKind(arch, wear) > 0;
    if (bag || head) {
      this.extras.set(id, (head ? 1 : 0) + (bag ? 2 : 0) + (out ? 4 : 0));
      if (!this.dressed.has(this.row[id])) this.undressed.add(this.row[id]);
    } else this.extras.delete(id);
    // rukavice se kreslí ve všech úrovních; jdou místo druhé barvy vzoru, kterou bunda ani kabát nemají
    const mark = wear && clothKind(source, wear) ? clothMarkColor(streetPalette(source)[PART.TOP], wear) : (!this.gear.has(id) && own?.gloves) || 0;
    const texel = extraTexel(arch, source, wear, mark, out);
    if (!wear && !this.gear.has(id) && this.geo !== this.roundGeo && own?.head) {
      const a = ARCHETYPES[arch], cut = cutParts(a.cut), body = BODIES[a.body];
      const loose = own.head === 'slouch' || own.head === 'pom';
      const beret = own.head === 'beret' && body.kind !== 'child';
      if ((loose || beret) && cut.cap && !cut.tall && (!body.hat || cut.noHat)) {
        const p = proportions(body);
        // Záporná výška začátku ohybu, potom sklon úpletu nebo záporný poloměr baretu.
        texel[0] = -(p.headY + 0.51 * p.headR);
        texel[1] = beret ? -p.headR : body.kind === 'child' ? 0.14 : 0.24;
      }
    }
    d.set(texel, o);
    this.pal.needsUpdate = true;
  }

  /** kapacita: BatchedMesh, stav postav a datové textury (data zůstanou) */
  private grow(cap: number): void {
    cap = Math.ceil(cap / DYN_W) * DYN_W;
    if (cap > this.mesh.maxInstanceCount) this.mesh.setInstanceCount(cap);
    this.slots.grow(cap);
    const lod = new Uint8Array(cap), vis = new Uint8Array(cap);
    lod.set(this.shownLod); vis.set(this.shownVis);
    this.shownLod = lod; this.shownVis = vis;
    const row = new Uint16Array(cap); row.set(this.row); this.row = row;
    const rows = cap / DYN_W;
    // uniformy drží tytéž objekty IUniform (onBeforeCompile), nová textura se nahraje při dalším vykreslení materiálu
    if (this.dyn.image.height < rows) {
      const regrow = (old: THREE.DataTexture, w: number) => {
        const t = dataTexture(w, rows);
        (t.image.data as Float32Array).set(old.image.data as Float32Array);
        old.dispose();
        return t;
      };
      this.dyn = this.uniforms.uPeopleDyn.value = regrow(this.dyn, DYN_W);
      this.pal = this.uniforms.uPeoplePal.value = regrow(this.pal, DYN_W * PAINT_TEXELS);
    }
  }

  /** odhad nahrání na GPU za snímek (matice, dynamická data, nepřímé indexy hlavního a stínového průchodu) */
  uploadBytes(): number {
    const priv = this.mesh as THREE.BatchedMesh & { _matricesTexture: THREE.DataTexture; _indirectTexture: THREE.DataTexture };
    const size = (t: THREE.DataTexture) => (t.image.data as ArrayLike<number>).length * 4;
    return size(priv._matricesTexture) + size(this.dyn) + 2 * size(priv._indirectTexture);
  }

  /** uvolní vše (jen vlastník; obecný úklid sdílené zdroje přeskočí) */
  dispose(): void {
    this.disposed = true;
    this.offUltra(); this.offShade(); this.dropCrowd();
    this.mesh.removeFromParent();
    this.mesh.dispose(); this.spare.dispose();
    this.material.dispose(); this.nearMaterial.dispose(); this.depthMaterial.dispose(); this.fadeDepth.dispose(); this.dyn.dispose(); this.pal.dispose();
  }
}
const _cam = new THREE.Vector3();
