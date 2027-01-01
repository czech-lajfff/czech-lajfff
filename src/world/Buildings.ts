import { withHeadlights } from '../vehicles/headlights';
import { behindTrzisteEast } from './iprTrzisteStrips';
import type { OpeningDay } from '../activities/openingHours';
import { stripCuller } from './buildingStrips';
import { SHOP_ENTRANCE, SHOP_MAX_BAYS, SHOP_PACK_FULL_FLAG, SHOP_PACK_MIN, SHOP_PACK_RESIDENTIAL_FLAG, SHOP_PACK_TAG, SHOP_HOME, SHOP_WINDOW } from './shopFrontPlan';
import { openRooms, shopNow } from './shopHours';
import { LAZANSKY, palaceLights } from './lazanskyPalace';
import { DINING_PANE, MODEL_PANE, NIGHT_MODEL_PANE, SOFT_PANE, diningRoomGLSL, openRoomFronts, roomFragment, roomLit, roomOpenGlsl, roomVertex } from './shopRooms';
import { hiddenCapEnd } from './roofCapRange';
import { FlatRoofBatch } from './FlatRoofBatch';
import { releaseUploadedAttribute } from '../render/releaseBatch';
import { FLAT_COVER, type FlatBox } from './flatRoofs';
import type { PassagePlan } from './passageShape';
import { roofFragment } from './roofShade';
import { COVER, type RoofDetail } from './roofDetails';
import { RoofBatch } from './RoofBatch';
import { applyLampLight } from './lampLight';
import { GLASS_DOME_FACADE, TERMINAL_FACADE } from './terminalFacade';
import { opukaCommonGLSL, opukaGLSL, opukaTest } from './opukaWall';
import { CHURCH_SOLID_WALL_FLAG, TOWER_FLAG, TOWER_PITCH } from './landmarkRules';
import { STATION_VENT_FACADE } from './stationVentsFacade';
import { PROFILE_FLAG, PROFILE_STYLE_FLAG, profileFacadeGLSL } from './modernFacadeProfile';
import { NOVA_SCENA_FACADE } from './novaScenaFacade';
import { GLASS_DAY_GLSL, GLASS_GLSL, GLASS_VARIES, STREET_MIRROR_GLSL } from './windowGlass';
import { CASTLE_DATUM, CASTLE_STREET_SCALE, CASTLE_FACADE, CASTLE_FAR, CASTLE_FAR_SURFACE } from './castle/castleFacade';
import { nightOnly, withNightVariant } from './nightVariant';
import { cascades } from '../render/nearShadow';
import { FarSlotIndex, NearFacadeIndex } from './nearFacadeIndex';
import * as THREE from 'three';
import type { BuildingRec, PoiRec, WorldManifest } from '../data/types';
import type { ShopFront } from './lampLight';
import type { ShopInfo } from './ultra/shopKinds';
import type { GeoArrays } from './buildingGeometry';
import { addDoor, paintDoor, withDoor } from './lodDither';
import { LOD_BAND, lodSteps, blockLevel, buildingBlockDistances, coarseBlockDistance } from './viewLod';
import { applyFloodlight } from './floodlight';
import { shopShutterUniforms } from './shopShutters';
import { passageDayGLSL } from './passageDay';
import { INDOOR_FLOOR, passageFloorGLSL } from './passageFloor';
import { applySnow } from './surfaceWeather';
import type { ArcadeSpan } from './arcades';
import { HALL_STYLE, hallFacadeGLSL, MARKET_HALL_PROFILE_CODE, marketHallProfileGLSL, OFFICE_STYLE, officeParterGLSL, PANEL_STYLE, BAY_W, BAY_ROUND, FLOOR_H, GABLE_STYLE, MIN_WINDOW_WALL, WINDOW, STREET_FLAG, STYLE_FLAG, PARTER_H, parterAxisGLSL, shopOpeningsGLSL, residentialOpeningsGLSL, type FacadeFirePlan } from './facade';
import { PASSAGE_FIXTURE, PASSAGE_PLASTER, passageGLSL, passageOpeningGLSL, PORTAL_SIDE, portalStoneGLSL, SURVEYED_WALL } from './passageShape';
import { attachPassageCuts, passageCutTable } from './passageCutTable';
import { windowReliefGLSL } from './windowRelief';
import { LOD_EAVE_BIAS, LOD_PALACE, LOD_PANE_HALF, LOD_ROW_HEIGHT, LOD_ROW_OFFSET } from './iprEavesWindows';
import type { FacadeKit } from './ultra/ultraFacades';
import { ultraMode } from '../render/ultraMode';
import { watchGroundErrors } from './ultra/groundPatch';
import { prepareUltra, ultraRenderer } from './ultra/prepare';
import { loadLate } from '../core/loadLate';
import { uPaneRough } from '../render/displaySpace';
import type { IprUpdate, LodReserve } from './workerProtocol';
import { surfaceAtlasGlsl, surfaceAtlasTexture, SURFACE_MEAN_LINEAR } from './surfaceAtlas';

// Kóta nad okapem je v délce stávající normály. Před standardním
// osvětlením ji opět zkrátíme na jednotkovou délku.
const roofSnowVertex = `
vRoofRise = -1.0;
if (objectNormal.y < -1.1) {
  float roofNormalLength = length(objectNormal);
  vRoofRise = max(0.0, roofNormalLength - 4.0);
  objectNormal = vec3(objectNormal.x, -objectNormal.y, objectNormal.z) / roofNormalLength;
}
`;

const f1 = (n: number) => n.toFixed(1);

export interface BuildingInfo {
  flatTop?: boolean;
  ledges?: { y: number; p: Float32Array }[];
  rec: BuildingRec;
  base: number;
  top: number;
  /** Horní mez stěn kolize u střechy IPR, která je vyšší než OSM (vrchol krytiny). Kresba ani `top` se nemění. */
  collisionTop?: number;
  /** Sloupky střechy bez stěn (world/openCanopy.ts, z workeru); `null` = místo ní stojí přístřešek z mobiliáře. */
  canopyPosts?: number[][] | null;
  /** podloubí v přízemí (z workeru, world/arcades.ts): kolize pod fasádou propustí */
  arcades?: ArcadeSpan[];
  /** výška ulice pro zvednuté podloubí; Ultra klenba ji bere stejně jako kresba */
  streetHeight?: (x: number, z: number) => number;
  passage?: PassagePlan;
}

/** Shader: procedurální okna (u = metry podél stěny, v = metry nad zemí), noční osvětlení. */
const modernFacadeGLSL = `
    float seam = max(step(bay * 0.5 - 0.035, cx), step(cy, 0.045)) * broad;
    float pane;
    if (style > ${f1(OFFICE_STYLE - 0.5)}) {
      // Teplý obklad z OSM (na Rohanském nábřeží terakota) má širší pilíř a parapet.
      float clad = smoothstep(0.03, 0.12, diffuseColor.r - diffuseColor.b);
      float sill = 0.52 + 0.55 * clad, halfW = 0.5 * bay - 0.19 * clad;
      pane = step(sill, cy) * step(cy, 3.08 - 0.32 * clad) * step(cx, halfW) * wall;
      if (passageCutsWindow(vPassageFacade, passageAxis, halfW, upperLevel + sill * upperScale, 0.0)) pane = 0.0;
      float mullion = max(step(bay * 0.5 - 0.055, cx), step(cx, 0.03)) * broad;
      glass = pane * (1.0 - mullion);
      diffuseColor.rgb = mix(diffuseColor.rgb * (0.72 - 0.24 * pane), vec3(0.09, 0.15, 0.19), glass);
      diffuseColor.rgb *= 1.0 - 0.35 * seam;
    } else {
      float loggia = (1.0 - step(1.0, mod(bi, 4.0))) * step(15.0, len);
      float sill = mix(0.93, 1.12, loggia), halfW = mix(0.91, bay * 0.45, loggia);
      pane = step(cx, halfW) * step(sill, cy) * step(cy, 2.85) * wall;
      if (passageCutsWindow(vPassageFacade, passageAxis, halfW, upperLevel + sill * upperScale, 0.0)) pane = 0.0;
      float sash = max(step(cx, 0.04), step(2.78, cy)) * fine;
      glass = pane * (1.0 - sash);
      diffuseColor.rgb *= 1.0 - 0.28 * seam;
      diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.10, 0.125, 0.14), vec3(0.065, 0.083, 0.09), loggia), glass);
      // Světlá hrana parapetu a stín pod překladem ve výklenku lodžie.
      diffuseColor.rgb *= 1.0 + loggia * (0.32 * step(abs(cy - 1.08), 0.055) - 0.30 * step(2.54, cy) * pane);
    }
    isWin = pane;
    gPane = vec3(bi, fl, len);
    ${nightOnly('lit = glass * step(1.0 - uLit.x, bh(vec3(bi, fl, len))) * 0.54;')}
`;

interface FireFacadeUniforms {
  windows: { value: THREE.Vector4[] };
  normal: { value: THREE.Vector2 };
  bounds: { value: THREE.Vector4 };
  active: { value: number };
  soot: { value: number };
}

const fireFacadeFragment = `
float sootMask = 0.0, charred = 0.0;
fireGlow = 0.0; fireSpill = 0.0;
// skutečná výška bodu: vFac.y začíná v podkroví a ustupujícím patře znovu od nuly
float fireV = uFireWindows[0].y, fireY = cameraPosition.y - dot(viewMatrix[1].xyz, vViewPosition);
if (uFireActive + uFireSoot > 0.001 &&
    vFireWorldXZ.x >= uFireBounds.x && vFireWorldXZ.x <= uFireBounds.z &&
    vFireWorldXZ.y >= uFireBounds.y && vFireWorldXZ.y <= uFireBounds.w &&
    vFac.y > 0.0 && fireY >= fireV - 1.5 && fireY <= fireV + 5.3) {
  vec3 fireNormalView = normalize((viewMatrix * vec4(uFireNormal.x, 0.0, uFireNormal.y, 0.0)).xyz);
  vec2 fireTangent = vec2(-uFireNormal.y, uFireNormal.x);
  for (int i = 0; i < 4; i++) {
    vec4 fireWindow = uFireWindows[i];
    if (fireWindow.w > 0.5) {
      vec2 delta = vFireWorldXZ - fireWindow.xz;
      float dy = fireY - fireWindow.y;
      float plane = 1.0 - smoothstep(0.08, 0.28, abs(dot(delta, uFireNormal)));
      float front = step(0.55, dot(normalize(vNormal), fireNormalView));
      float along = dot(delta, fireTangent);
      float pane = plane * front * (1.0 - smoothstep(0.47, 0.62, abs(along)))
        * (1.0 - smoothstep(0.82, 1.0, abs(dy))) * isWin;
      // okno je začouzené a černé, žár prosvítá jen u parapetu
      fireGlow = max(fireGlow, pane * uFireActive * (1.0 - smoothstep(-0.75, 0.05, dy - 0.16 * sin(along * 7.0 + fireWindow.x))));
      charred = max(charred, pane * mix(uFireSoot, 0.97, uFireActive));
      // odlesk na omítce jen v okolí okna, nahoru dosáhne dál než dolů
      vec2 away = vec2(along / 1.15, (dy - 0.7) / (dy > 0.7 ? 1.9 : 1.35));
      fireSpill += plane * front * exp(-dot(away, away)) * uFireActive;
      float drift = 0.17 * sin(dy * 1.7 + fireWindow.x * 0.23) + 0.07 * sin(dy * 4.1 + fireWindow.z * 0.7);
      float width = 1.0 - smoothstep(0.55, 1.85, abs(along - drift));
      float height = smoothstep(-1.4, -0.2, dy) * (1.0 - smoothstep(3.0, 5.2, dy));
      float grain = 0.86 + 0.14 * bh(vec3(floor(vFac.x * 2.0), floor(vFac.y * 1.5), fireWindow.x));
      sootMask = max(sootMask, plane * front * width * height * grain * (1.0 - isWin));
    }
  }
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.11, 0.082, 0.062), sootMask * uFireSoot * 0.9);
  fireSpill *= 1.0 - 0.6 * sootMask * uFireSoot; // saze žár neodrážejí
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.18, 0.018), fireGlow * 0.88);
  // po uhašení zůstane v okně černá díra bez skla a světla
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012, 0.011, 0.01), charred * 0.96);
  lit *= 1.0 - charred; glass *= 1.0 - 0.94 * charred;
  // u okna, které hoří nebo vyhořelo, nesmí prosvítat rozsvícená místnost
  lit = max(lit, fireGlow * 0.9);
  litCol = mix(litCol, vec3(1.0, 0.22, 0.025), max(fireGlow, charred)); // ani lustr v hořícím pokoji
}
`;

/** začátek větve obyčejných domů; Ultra před ni vkládá svou */
const paneLighting = `      float r2 = fract(r * 7.31), r3 = fract(r * 13.7);
      if (shopFront > 0.5) {
        ${roomLit}
      } else lit = step(1.0 - uLit.x, r) * isWin * (1.0 - frame) * (0.45 + 0.5 * r2);
      litCol = mix(vec3(1.0, 0.74, 0.4), vec3(0.95, 0.88, 0.74), step(0.7, r3));`;
const ORDINARY_WALLS = '} else if (vFac.y > 0.0) {';
const PITCHED_ROOF = `} else if (vFac.y < 0.0 && vFac.z > ${f1(COVER.tile - 0.5)}) {\n`;

/** stahovaná roleta výloh; sdílí ji i fasády Ultra */
const shutterGLSL = nightOnly(`
      if (shopFront > 0.5 && isWin > 0.5 && door < 0.5 && uShopShutterOn > 0.5) {
        vec2 a = uShopShutterLine.xy, d = uShopShutterLine.zw - a;
        float along = clamp(dot(vHackWorld.xz - a, d) / max(dot(d, d), 0.01), 0.0, 1.0);
        float nearFront = 1.0 - smoothstep(0.18, 0.36, length(vHackWorld.xz - (a + along * d)));
        float lowerEdge = mix(3.2, 0.0, uShopShutterDrop);
        float closeMask = nearFront * step(lowerEdge, v) * step(0.001, uShopShutterDrop) * uShopShutterOn;
        float slat = step(0.78, fract(v * 5.2));
        vec3 metal = vec3(0.12, 0.145, 0.16) * (1.0 - 0.24 * slat);
        diffuseColor.rgb = mix(diffuseColor.rgb, metal, closeMask);
        lit *= 1.0 - closeMask;
        glass *= 1.0 - closeMask;
      }
      `);

function makeMaterial(nightUniform: { value: number }, litUniform: { value: THREE.Vector2 }, fire: FireFacadeUniforms, rooms: { value: number }, dining: { value: number }, ultra?: { kit: FacadeKit; wet: { value: number }; shopNow: { value: THREE.Vector2 } }): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.0 });
  Object.assign(mat, { defaultAttributeValues: { aPassageFacade: [0, 0] } });
  const atlas = surfaceAtlasTexture();
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = nightUniform;
    sh.uniforms.uPaneRough = uPaneRough;
    sh.uniforms.uLit = litUniform;
    sh.uniforms.uRoomsOpen = rooms;
    sh.uniforms.uDiningOpen = dining;
    sh.uniforms.uSurfaceAtlas = { value: atlas };
    sh.uniforms.uPassageCuts = { value: passageCutTable };
    Object.assign(sh.uniforms, shopShutterUniforms);
    sh.uniforms.uFireWindows = fire.windows;
    sh.uniforms.uFireNormal = fire.normal;
    sh.uniforms.uFireBounds = fire.bounds;
    sh.uniforms.uFireActive = fire.active;
    sh.uniforms.uFireSoot = fire.soot;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aFac; attribute vec2 aPassageFacade; flat out vec2 vPassageFacade; varying vec4 vFac; varying vec4 vWal; varying vec2 vFireWorldXZ; varying float vRoofRise; flat out highp uint vShopPlan;' + nightOnly('varying vec3 vHackWorld; varying float vLampHeight;'))
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n' + roofSnowVertex)
      // osy oken na délku průčelí a patra na výšku po okap (world/facade.ts): celá okna na nároží i pod střechou.
      // Na stěně jsou konstantní, proto se počítají ve vrcholech. vWal = (rozteč os, výška patra, okap, styl).
      // Bez aFac.w (okolí města, atribut se 3 složkami) je w = 1: patra po FLOOR_H bez štuku
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vFireWorldXZ = (modelMatrix * vec4(transformed, 1.0)).xz;
vPassageFacade = aPassageFacade;
float streetCode = 0.0, facadeCode = aFac.w;
bool surveyedWall = aFac.xy == vec2(${f1(PASSAGE_PLASTER[0])}, ${f1(PASSAGE_PLASTER[1])}) && aFac.z == 0.0
  && facadeCode >= ${f1(SURVEYED_WALL.plinth - SURVEYED_WALL.below)} && facadeCode <= ${f1(SURVEYED_WALL.plaster)};
if (surveyedWall) facadeCode = 0.0;
if (facadeCode < 0.0) {
  streetCode = floor(-facadeCode / ${f1(STREET_FLAG)});
  facadeCode = (-facadeCode - streetCode * ${f1(STREET_FLAG)}) * 0.05;
}
float len = aFac.z;
vShopPlan = 0u;
float wallU = aFac.x, wallV = aFac.y;
if (len >= ${f1(SHOP_PACK_MIN)}) {
  uint data = floatBitsToUint(len) - ${SHOP_PACK_TAG}u;
  uint fullFrontage = data & ${SHOP_PACK_FULL_FLAG}u;
  len = float(data & 0xfffu) * 0.05;
  vShopPlan = ((data >> 12u) & 0xffffu) | 0x10000u | (fullFrontage != 0u ? 0x20000u : 0u)
    | ((data & ${SHOP_PACK_RESIDENTIAL_FLAG}u) != 0u ? 0x40000u : 0u);
  ${roomVertex}
  if (aFac.y <= ${f1(MODEL_PANE)}) {
    wallU = ${f1(MODEL_PANE)} - aFac.y;
    wallV = -1.0;
    len = ${f1(MODEL_PANE)};
  }
}
float profile = max(0.0, floor(len / ${f1(PROFILE_FLAG)}));
len -= profile * ${f1(PROFILE_FLAG)};
float castleStreet = profile == ${f1(CASTLE_FACADE.code)} ? fract(facadeCode) : 0.0;
facadeCode -= castleStreet;
vFac = vec4(wallU, wallV, len, streetCode * 0.25);
{
  float style = floor(facadeCode / ${f1(STYLE_FLAG)}), H = facadeCode - style * ${f1(STYLE_FLAG)};
  float bay = len > 0.6 ? len / max(1.0, floor(len / ${f1(BAY_W)} + ${BAY_ROUND})) : ${f1(BAY_W)};
  float fh = H > 1.5 ? (H - ${f1(FLOOR_H)}) / max(1.0, floor((H - ${f1(FLOOR_H)}) / ${f1(FLOOR_H)} + ${BAY_ROUND})) : ${f1(FLOOR_H)};
  vWal = vec4(bay, fh, H, style + profile * ${f1(PROFILE_STYLE_FLAG)});
  ${ultra ? 'if (surveyedWall) vWal.w = aFac.w;' : ''}
}` + nightOnly(`
vLampHeight = castleStreet > 0.0 ? aFac.y + ${f1(CASTLE_DATUM)} - castleStreet * ${f1(CASTLE_STREET_SCALE)} : aFac.y;
vec4 hackWorld = vec4(transformed, 1.0);
#ifdef USE_BATCHING
hackWorld = batchingMatrix * hackWorld;
#endif
#ifdef USE_INSTANCING
hackWorld = instanceMatrix * hackWorld;
#endif
vHackWorld = (modelMatrix * hackWorld).xyz;`));
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform highp int uRoomsOpen, uDiningOpen; uniform vec4 uShopShutterLine; uniform float uShopShutterOn; uniform float uShopShutterDrop; uniform float uNight; uniform float uPaneRough; uniform vec2 uLit; uniform vec4 uFireWindows[4]; uniform vec2 uFireNormal; uniform vec4 uFireBounds; uniform float uFireActive; uniform float uFireSoot; varying vec4 vFac; varying vec4 vWal; varying vec2 vFireWorldXZ; varying float vRoofRise; flat in highp uint vShopPlan; flat in vec2 vPassageFacade;
${passageOpeningGLSL}
${nightOnly('varying vec3 vHackWorld; varying float vLampHeight;')}
${surfaceAtlasGlsl}
float bh(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,37.719)))*43758.5453); }
${opukaCommonGLSL}${roomOpenGlsl}${diningRoomGLSL}${GLASS_GLSL}${STREET_MIRROR_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
float gRoom = 0.0; // za sklem je nakreslená 1 = místnost, 2 = výloha se zbožím, ta v noci nečerná
vec3 gPane = vec3(0.0); // okno a tabulka skla, podle nich se skla liší náklonem
float isWin = 0.0; float glass = 0.0; float lit = 0.0; float wash = 0.0; float officeFront = 0.0; float fireGlow = 0.0; float fireSpill = 0.0; vec3 litCol = vec3(1.0, 0.78, 0.45);
if (vFac.y < 0.0 && vFac.z >= ${f1(FLAT_COVER.gravel - 0.5)}) {
  vec2 uv = vFac.xy;
  if (vFac.z < ${f1(FLAT_COVER.membrane - 0.5)}) {
    vec2 g = uv * 8.0;
    float fine = 1.0 - smoothstep(0.25, 1.0, max(fwidth(g.x), fwidth(g.y)));
    vec3 n = fract(floor(g).xyx * vec3(0.1031,0.11369,0.13787));
    n += dot(n, n.yzx + 19.19);
    diffuseColor.rgb *= 1.0 + fine * 0.32 * (fract((n.x+n.y)*n.z)-0.5);
  } else {
    float seam = 1.0 - smoothstep(0.005, 0.045, abs(fract(uv.x)-0.5));
    diffuseColor.rgb *= 1.0 - 0.18 * seam * (1.0-smoothstep(0.08,0.5,fwidth(uv.x)));
  }
${PITCHED_ROOF}${roofFragment}
} else if (vFac.y > 0.0 && vFac.z < 0.0) {
  // kostel (aFac.z = −výška okapu H): lomená okna po 6 m, 1,8 m široká se středním sloupkem, od 4 m nad terénem
  // do 3 m pod okap, bez pater a říms
  float u = vFac.x, v = vFac.y, H = -vFac.z;
  float tower = step(${f1(TOWER_FLAG)}, H);
  H -= ${f1(TOWER_FLAG)} * tower;
  float solidWall = step(${f1(CHURCH_SOLID_WALL_FLAG)}, H);
  H -= ${f1(CHURCH_SOLID_WALL_FLAG)} * solidWall;
  float baroque = step(1000.0, H); // aFac.z = −(okap + 1000): barokní kostel (BAROQUE_FLAG)
  H -= 1000.0 * baroque;
  // výška z interpolace kolísá o ULP a hash by v každém pixelu vyšel jinak (šum v otvorech věží)
  float seedH = floor(H * 2.0 + 0.37);
  float cx = abs(fract(u / 6.0) - 0.5) * 6.0;
  float y0 = min(4.0, H * 0.25), y1 = H - max(3.0, H * 0.12);
  if (tower > 0.5) {
    // věž: jeden otvor v ose stěny na každých 5 m, některé chybí; pod okapem větší zvukové okno
    float k = floor((H - 1.2 - v) / 5.0), belfry = step(k, 0.5) * step(14.0, H), hw = mix(0.32, 0.62, belfry), tall = mix(1.25, 2.6, belfry);
    float d = H - 1.2 - v - k * 5.0, dy = max(hw - d, 0.0);
    cx = abs(fract(u / ${f1(TOWER_PITCH)}) - 0.5) * ${f1(TOWER_PITCH)};
    isWin = step(cx, sqrt(max(hw * hw - dy * dy, 0.0))) * step(d, tall) * step(0.0, d) * step(4.0, v) * step(0.0, H - 1.2 - v) * max(belfry, step(0.3, bh(vec3(k, seedH, 3.0))));
  } else if (baroque > 0.5) {
    // baroko: okna 1,8 × 7 m s půlkruhovým záklenkem po patrech 10 m, jen celá pod okapem
    float k = floor((v - y0) / 10.0), top = y0 + k * 10.0 + 7.0;
    float dy = max(v - (top - 0.9), 0.0);
    float hw = sqrt(max(0.81 - dy * dy, 0.0));
    isWin = step(cx, hw) * step(0.07, cx) * step(y0, v) * step(v, top) * step(top, y1) * step(top - 7.0, v);
  } else {
    float spring = y1 - 1.56; // rovnostranný oblouk: poloměr 1,8 m, vrchol 1,56 m nad patkou
    float dy = max(v - spring, 0.0);
    float hw = sqrt(max(3.24 - dy * dy, 0.0)) - 0.9;
    isWin = step(cx, hw) * step(0.07, cx) * step(y0, v) * step(v, y1) * step(4.0, y1 - y0);
  }
  isWin *= 1.0 - solidWall;
  lit = isWin * 0.45;
  glass = isWin;
  wash = 1.0 - smoothstep(3.0, 12.0, v);
  // Pod okny zůstává kamenný sokl. Výšková fáze spár je společná i pro oddělené části kostela.
  float plinth = min(0.94, y0 * 0.38);
  float worldY = cameraPosition.y - dot(viewMatrix[1].xyz, vViewPosition);
  float row = floor(worldY / 0.52);
  vec2 ashlar = vec2(u / 1.16 + 0.5 * mod(row, 2.0), worldY / 0.52);
  vec2 edge = min(fract(ashlar), 1.0 - fract(ashlar)) * vec2(1.16, 0.52);
  float visible = 1.0 - smoothstep(0.018, 0.067, max(fwidth(u), fwidth(v)));
  float mortar = 1.0 - smoothstep(0.009, 0.023, min(edge.x, edge.y));
  float course = 1.0 + 0.14 * (bh(vec3(floor(ashlar), seedH)) - 0.5) - 0.2 * mortar;
  float cap = mix(0.79, 1.13, smoothstep(plinth - 0.17, plinth - 0.09, v));
  float base = mix(cap, 1.0, smoothstep(plinth - 0.025, plinth + 0.025, v));
  float below = max(tower, 1.0 - smoothstep(y0 + 0.55, y0 + 2.1, v));
  diffuseColor.rgb *= mix(1.0, course, visible * below) * base;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.08, 0.09, 0.13) + 0.05 * bh(vec3(floor(u / 6.0), floor(v / 1.2), seedH)), isWin * 0.85);
  gPane = vec3(floor(u / 6.0), floor(v / 1.2), seedH);
} else if (vFac.y > 0.0 && vWal.w > ${f1(PROFILE_STYLE_FLAG - 0.5)}) {
  // Průčelí bez štuku má w přesně na hranici kódu; interpolace může ubrat zlomek ULP.
  float profile = floor((vWal.w + 0.25) / ${f1(PROFILE_STYLE_FLAG)});
  if (profile == ${f1(MARKET_HALL_PROFILE_CODE)}) {
    ${marketHallProfileGLSL}
  } else if (profile == ${f1(TERMINAL_FACADE.code)}) {
    ${TERMINAL_FACADE.surface}
  } else if (profile == ${f1(GLASS_DOME_FACADE.code)}) {
    ${GLASS_DOME_FACADE.surface}
  } else if (profile == ${f1(STATION_VENT_FACADE.code)}) {
    ${STATION_VENT_FACADE.surface}
  } else if (profile == ${f1(NOVA_SCENA_FACADE.code)}) {
    ${NOVA_SCENA_FACADE.surface}
  } else if (profile == ${f1(CASTLE_FACADE.code)}) {
    ${CASTLE_FACADE.surface}
  } else {
    ${profileFacadeGLSL}
  }
} else if ${opukaTest} {
${opukaGLSL}
${ORDINARY_WALLS}
  float u = vFac.x, v = vFac.y;
  // Add fine plaster only to ordinary facades; existing windows, surrounds and special sgraffito remain unchanged.
  float plasterStyle = floor(vWal.w + 0.5);
  if (plasterStyle < 3.5) diffuseColor.rgb *= surfaceGrain(0.0, vec2(u, v), 2.0, ${SURFACE_MEAN_LINEAR.plaster}, 0.18);
  // Práh a výloha sledují chodník ve svahu, patra nad nimi zůstávají vodorovná.
  float ground = step(v, vFac.w + ${f1(PARTER_H)});
  v -= ground * vFac.w;
  float shop = 0.0, shopFull = 0.0, len = floor(vFac.z * 20.0 + 0.5) / 20.0;
  bool planned = ground > 0.5 && vShopPlan != 0u;
  bool residentialPlan = planned && (vShopPlan & 0x40000u) != 0u;
  float bay = vWal.x, H = vWal.z;
  float gable = step(${f1(GABLE_STYLE)} - 0.5, vWal.w), style = vWal.w - ${f1(GABLE_STYLE)} * gable;
  float edge = step(0.6, len); // příliš krátké stěny bez oken
  float wall = edge * (1.0 - gable) * max(ground, step(${f1(MIN_WINDOW_WALL)}, len));
  // pod okapem zbývá méně než 1,4 m (přízemní dům): jen přízemí, od 1,4 m nízká okna polopatra
  float upper = step(1.4, vWal.y), fh = max(vWal.y, 1.4);
  float fl = v < ${f1(FLOOR_H)} ? 0.0 : 1.0 + floor((v - ${f1(FLOOR_H)}) / fh);
  float ub = u / bay, bi = floor(ub);
  // vzdálenost v metrech od osy okna (cx) a od podlahy patra (cy, výška okna se přizpůsobí patru)
  float cellX = ub - bi;
  float cx = abs(cellX - 0.5) * bay;
  float cy = fl < 0.5 ? v : (v - ${f1(FLOOR_H)} - (fl - 1.0) * fh) * ${f1(FLOOR_H)} / min(fh, 3.9);
  // Nad parterem zvednutým podle chodníku se první okno zespodu zkrátí jako v Ultra; vynechá se, když by zbylo méně než 75 cm.
  // Rozhoduje výška parteru v ose okna, aby ho hranice nepřeřízla v půlce. Okna, kterým parter nevadí, se nemění.
  vec2 du = vec2(dFdx(u), dFdy(u)), dv = vec2(dFdx(vFac.y), dFdy(vFac.y));
  float duv = du.x * dv.y - du.y * dv.x;
  float slope = abs(duv) > 1e-12 ? clamp((dFdx(vFac.w) * dv.y - dFdy(vFac.w) * dv.x) / duv, -0.3, 0.3) : 0.0;
  float room = (vFac.w + slope * (0.5 - cellX) * bay + ${f1(PARTER_H - FLOOR_H)} - (fl - 1.0) * fh) * ${f1(FLOOR_H)} / min(fh, 3.9);
  float lift = ground > 0.5 ? 0.0 : max(0.0, room - 0.70);
  upper *= step(0.75 * ${f1(FLOOR_H)} / min(fh, 3.9), 1.9 - lift);
  // jemné příčle a šambrány z dálky mizí (jinak moaré)
  float px = fwidth(u), fine = 1.0 - smoothstep(0.03, 0.09, px);
  float broad = 1.0 - smoothstep(0.08, 0.25, px); // větší štukové prvky mizí až dál
  float uSign = sign(dFdx(u) * dFdy(vFac.y) - dFdy(u) * dFdx(vFac.y));
  float frame = 0.0, surround = 0.0, door = 0.0, stucco = 0.0, joint = 0.0;
  float shopMezz = 0.0, shopMezzFrame = 0.0;
  // Osa dveří podle celého wallRun: nemění se ani na přechodu obytné a obchodní hrany.
  float isDoor = 0.0;
  uint section = 0u;
  if (planned) {
    float count = min(${f1(SHOP_MAX_BAYS)}, floor(len / bay + 0.5));
    bay = len / count;
    ub = u / bay;
    bi = clamp(floor(ub), 0.0, count - 1.0);
    cellX = ub - bi;
    cx = abs(cellX - 0.5) * bay;
    section = (vShopPlan >> (2u * uint(bi))) & 3u;
    shopFull = (vShopPlan & 0x20000u) != 0u ? 1.0 : 0.0;
    shop = !residentialPlan && (section == ${SHOP_WINDOW}u || section == ${SHOP_ENTRANCE}u) ? 1.0 : 0.0;
    isDoor = (section == ${SHOP_ENTRANCE}u || ((residentialPlan || shopFull > 0.5) && section == ${SHOP_HOME}u)) ? 1.0 : 0.0;
  } else {
    ${parterAxisGLSL}
  }
  float passageAxis = (bi + 0.5) * bay;
  float groundLevel = vFac.w + slope * (passageAxis - u);
  float upperLevel = ${f1(FLOOR_H)} + (fl - 1.0) * fh;
  float upperScale = min(fh, 3.9) / ${f1(FLOOR_H)};
  bool clippedDoor = ground > 0.5 && isDoor > 0.5 &&
    passageCutsOpening(vPassageFacade, passageAxis, bay * 0.5, max(0.0, vFac.w));
  bool clippedUpperWindow = ground < 0.5 && passageCutsWindow(vPassageFacade, passageAxis, 0.74,
    upperLevel + (0.70 + lift) * upperScale, 0.0);
  if (style > ${f1(HALL_STYLE - 0.5)} && !planned && gable < 0.5) {
    ${hallFacadeGLSL}
    ${nightOnly('lit = glass * step(1.0 - uLit.x, bh(vec3(bi, 0.0, len))) * 0.48;')}
  } else if (style > ${f1(PANEL_STYLE - 0.5)} && ground < 0.5 && gable < 0.5) {
    ${modernFacadeGLSL}
  } else {
    if (style > ${f1(OFFICE_STYLE - 0.5)} && style < ${f1(HALL_STYLE - 0.5)} && ground > 0.5 && !planned && gable < 0.5) {
      ${officeParterGLSL}
      // Vyhnout se navazujícímu štuku a obytnému soklu; společná větev oken dál obarví příčky a sklo.
      style = 0.0;
    } else {
      style = style > ${f1(PANEL_STYLE - 0.5)} ? 0.0 : style;
      if (residentialPlan || (planned && shopFull > 0.5 && section == ${SHOP_HOME}u)) {
        if (!clippedDoor && (isDoor > 0.5 || !passageCutsWindow(vPassageFacade, passageAxis,
          ${f1(WINDOW.trimHalf)}, groundLevel + ${f1(WINDOW.trimSill)}, slope))) {
          ${residentialOpeningsGLSL}
        }
      } else if (planned && shop > 0.5) {
        if (!clippedDoor) {
          ${shopOpeningsGLSL}
        }
      } else if (planned) {
        // Zakryté pole je vyhrazené průchodu nebo podloubí: žádný portál ani výloha.
      } else if (ground > 0.5) {
        if (!clippedDoor && (isDoor > 0.5 || !passageCutsWindow(vPassageFacade, passageAxis,
          ${f1(WINDOW.trimHalf)}, groundLevel + ${f1(WINDOW.trimSill)}, slope))) {
          ${residentialOpeningsGLSL}
        }
      } else {
        // patra: okno 1,18 × 1,9 m (kastlové okno: bílý rám, střední sloupek, příčník a příčle dolních křídel),
        // kolem světlá šambrána a parapet (fotografie Mostecké a Na Kampě, Wikimedia Commons)
        float low = cy - lift; // výška od posunuté spodní hrany okna
        isWin = step(cx, 0.59) * step(0.85, low) * step(cy, 2.75) * wall * upper;
        frame = max(max(step(0.52, cx), 1.0 - step(0.035, cx)),
          max(max(1.0 - step(0.92, low), step(2.68, cy)), 1.0 - step(0.035, abs(cy - 2.15))));
        frame = max(frame, fine * (1.0 - step(0.022, abs(cy - 1.5))));
        float band = step(cx, 0.74) * step(0.7, low) * step(cy, 2.9);
        float sill = step(cx, 0.8) * step(0.62, low) * step(low, 0.72);
        if (style < 3.5 && wall * upper > 0.5) {
          // Vysazený parapet: užší stín pod spodní hranou, nezávislý na barvě omítky.
          float ledge = step(cx, min(0.88, 0.45 * bay));
          sill = ledge * step(0.60, low) * step(low, 0.77);
          joint = ledge * step(0.48, low) * step(low, 0.60);
        }
        if (clippedUpperWindow) {
          isWin = 0.0; band = 0.0; sill = 0.0; joint = 0.0;
        }
        surround = max(band, sill) * (1.0 - isWin) * wall * upper * mix(0.35, 1.0, fine);
      }
      if (gable > 0.5 && edge > 0.5) {
        // štít: jedno okno podkroví v ose, 0,96 × 1,25 m
        float gx = abs(u - len * 0.5), gy = v - H - 0.55;
        isWin = step(gx, 0.48) * step(0.0, gy) * step(gy, 1.25);
        frame = max(max(step(0.42, gx), 1.0 - step(0.03, gx)), max(max(1.0 - step(0.06, gy), step(1.19, gy)), 1.0 - step(0.03, abs(gy - 0.8))));
        surround = step(gx, 0.62) * step(-0.12, gy) * step(gy, 1.4) * (1.0 - isWin) * mix(0.35, 1.0, fine);
        stucco = step(0.5, style) * step(v, H + 0.18);
        ground = 0.0;
      }
    }
    wash = 1.0 - smoothstep(3.0, 12.0, v);
    // bod je buď v okně či dveřích, nebo na zdi: každá větev počítá jen své (zeď je většina obrazu ulice)
    if (isWin + door > 0.5) {
      float r = bh(vec3(bi, fl, len));
      // patra: podíl rozsvícených podle hodiny (uLit.x), jas a odstín okno od okna; výlohy podle otevírací doby podniku
      float shopFront = ground * shop;
      ${paneLighting}
      diffuseColor.rgb = mix(diffuseColor.rgb, ${GLASS_DAY_GLSL} + ${GLASS_VARIES.toFixed(3)} * r, isWin * 0.92 * (1.0 - frame));
      if (officeFront < 0.5) gPane = vec3(bi + 0.5 * step(0.5, cellX), fl + 0.5 * step(2.15, cy), len);
      // rám: okna bílý nátěr, výlohy tmavší dřevo
      vec3 frameCol = shopFront > 0.5 ? diffuseColor.rgb * 0.65 : officeFront > 0.5 ? vec3(0.18, 0.22, 0.24) : vec3(0.9, 0.89, 0.85);
      if (shopFront > 0.5 && frame < 0.5) {
        // Zadní rovina 48 cm za sklem. Orientace u na obrazovce závisí na vinutí obrysu.
        vec3 up = viewMatrix[1].xyz, n = normalize(vNormal);
        vec2 ray = vec2(dot(vViewPosition, cross(up, n)) * uSign, dot(vViewPosition, up));
        vec2 back = vec2((cellX - 0.5) * bay, v) - 0.48 * clamp(ray / max(dot(vViewPosition, n), 0.1), -2.0, 2.0);
        ${roomFragment}
        diffuseColor.rgb = room + vec3(0.035, 0.05, 0.065);
        gRoom = 2.0;
        litCol *= room * 2.6;
      }
      diffuseColor.rgb = mix(diffuseColor.rgb, frameCol, isWin * frame);
      glass = isWin * (1.0 - frame);
      // dveře: tmavé dřevo se svislou spárou křídel a vodorovnou příčkou nadsvětlíku
      float leaf = max(1.0 - step(0.025, cx), 1.0 - step(0.03, abs(v - 2.25))) * fine;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.3, 0.2, 0.13) * (1.0 - 0.35 * leaf) + 0.05 * r, door);
      ${shutterGLSL}
    } else {
      if (!clippedUpperWindow && style > 0.5 && style < 3.5 && broad > 0.0 && ground < 0.5 && wall * upper > 0.5) {
        ${windowReliefGLSL}
        // lizény mezi osami
        if (style > 2.5) stucco = max(stucco, step(bay * 0.5 - 0.17, cx) * 0.8);
      }
      if (style > 0.5 && broad > 0.0 && gable < 0.5 && len >= 0.6) {
        // bosáž: nároží (styl 1, pás 0,55/0,8 m), nebo celé přízemí (styl 2) se spárami po 0,42 m
        float e = min(u, len - u), row = floor(v / 0.42);
        float quoin = step(style, 1.5) * step(e, 0.55 + 0.25 * mod(row, 2.0));
        float rust = max(quoin, step(1.5, style) * step(style, 2.5) * ground) * step(surround, 0.01);
        stucco = max(stucco, quoin * step(stucco, 0.01) * 0.8);
        joint = max(joint, rust * (1.0 - step(0.035, fract(v / 0.42) * 0.42)) * fine);
        // kordonová římsa nad přízemím a korunní římsa pod okapem, pod každou stín
        float cord = step(3.3, v) * step(v, 3.55), crown = step(H - 0.45, v);
        stucco = max(stucco, max(cord, crown));
        joint = max(joint, max(step(3.2, v) * step(v, 3.3), step(H - 0.62, v) * step(v, H - 0.45)));
      }
      if (style > 3.5) {
        // sgrafita a malby doložených domů (FACADE_HOUSES): obecný vzor mimo okna a šambrány, z dálky splyne v průměr
        float free = (1.0 - step(0.01, surround)) * (1.0 - stucco) * (1.0 - joint);
        vec3 ink = vec3(0.1, 0.085, 0.08);
        float a = 0.0;
        if (style < 4.5) {
          // psaníčka: kvádr 0,9 × 0,45 m s úhlopříčkami, spodní a pravý trojúhelník tmavý
          float row = floor(v / 0.45);
          vec2 q = vec2(fract(u / 0.9 + 0.5 * mod(row, 2.0)), fract(v / 0.45)) - 0.5;
          float dark = max(step(q.y, -abs(q.x)), step(abs(q.y), q.x)) * step(max(abs(q.x) * 0.9, abs(q.y) * 0.45 + 0.225), 0.425);
          a = mix(0.42, dark * 0.85, fine);
        } else if (style < 5.5) {
          // vlys mezi patry a pole s obloukem mezi okny: tmavý podklad, světlá kresba
          float side = bay * 0.5 - cx;
          float top = 2.35 + sqrt(max(0.1225 - side * side, 0.0));
          float panel = step(side, 0.35) * step(0.9, cy) * step(cy, top);
          float frieze = max(step(cy, 0.55), step(3.0, cy));
          float zone = (1.0 - ground) * (gable > 0.5 ? 1.0 : max(panel, frieze));
          // řada postav: hlava, trup a nakročené nohy po 0,62 m (ve vlysu nízké, v poli jedna vysoká), mezi nimi úponek
          float tall = step(0.5, panel), hgt = tall > 0.5 ? 1.55 : 0.8;
          float fx = tall > 0.5 ? bay * 0.5 - cx : (fract(u / 0.62) - 0.5) * 0.62;
          float yb = tall > 0.5 ? cy - 0.95 : (cy > 1.5 ? cy - 3.02 : cy + 0.28);
          float fy = yb / hgt, sw = 0.05 * sin(floor(u / 0.62) * 2.7);
          float head = step(length(vec2(fx - sw, (fy - 0.88) * hgt)), 0.075 * mix(1.0, 1.3, tall));
          float body = step(0.42, fy) * step(fy, 0.8) * step(abs(fx - sw * fy), 0.075 + 0.07 * smoothstep(0.42, 0.8, fy));
          float legs = step(0.04, fy) * step(fy, 0.42) * step(abs(abs(fx) - 0.12 * (1.0 - fy / 0.42)), 0.04);
          float arm = step(abs(fy - 0.66 - 0.9 * abs(fx) * sign(sw + 0.01)), 0.035) * step(abs(fx), 0.24);
          float vine = step(abs(abs(fx) - 0.28 - 0.03 * sin(v * 18.0)), 0.014) * (1.0 - tall);
          float draw = max(max(max(head, body), max(legs, arm)), vine);
          a = zone * mix(0.6, 0.85 * (1.0 - draw * 0.85), fine);
        } else {
          // malba: úponky s listy, hustší u krajů průčelí a nad přízemím
          float e = min(u, len - u);
          float dens = (1.0 - ground) * max(1.0 - smoothstep(0.8, 2.2, e), 1.0 - smoothstep(4.2, 5.6, v));
          float vine = abs(sin(u * 2.6 + 1.3 * sin(v * 2.1)) - sin(v * 2.4 + 0.8 * sin(u * 1.7)));
          float leaf = smoothstep(0.5, 0.75, sin(u * 13.0 + 2.0 * sin(v * 4.0)) * sin(v * 12.0 + 2.0 * sin(u * 5.0))) * step(vine, 0.5);
          ink = mix(vec3(0.3, 0.16, 0.07), vec3(0.16, 0.22, 0.09), leaf);
          a = dens * mix(0.25, 0.8 * max(1.0 - smoothstep(0.08, 0.14, vine), leaf), broad);
        }
        diffuseColor.rgb = mix(diffuseColor.rgb, ink, a * free);
      }
      // hladká fasáda: nevýrazná římsa mezi patry
      float cornice = step(style, 0.5) * (1.0 - ground) * (1.0 - gable) * smoothstep(0.0, 0.16, cy) * (1.0 - smoothstep(0.16, 0.33, cy));
      diffuseColor.rgb *= 1.0 - cornice * 0.18;
      diffuseColor.rgb *= 1.0 - 0.3 * joint * broad;
      surround = max(surround, stucco * broad * (1.0 - joint));
      diffuseColor.rgb = mix(diffuseColor.rgb, mix(diffuseColor.rgb, vec3(0.95, 0.93, 0.88), 0.5), surround);
      // kamenný sokl přízemí do 0,45 m
      diffuseColor.rgb *= 1.0 - 0.16 * (1.0 - step(0.45, v)) * wall;
    }
    if (shopMezz > 0.5) {
      float mezzWindow = shopMezz * (1.0 - shopMezzFrame);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.09, 0.12, 0.135), mezzWindow);
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.64, shopMezzFrame);
      glass = max(glass, mezzWindow);
      if (mezzWindow > 0.5) gPane = vec3(bi + 11.0, fl, len);
      lit = max(lit, roomOpen(bi, len) ? mezzWindow * 0.36 : 0.0);
      litCol = mix(litCol, vec3(1.0, 0.68, 0.36), mezzWindow);
    }
    // pod úrovní chodníku je kámen, u domů ve vodě sokl nad hladinou (floodWalls.ts); kvádry a barva jako zeď koryta v canalMesh.ts
    if (ground > 0.5 && gable < 0.5 && v < -0.005) {
      vec2 block = vec2(u / 1.1, vFac.y / 0.5);
      block.x += 0.5 * mod(floor(block.y), 2.0);
      vec2 rim = abs(fract(block) - 0.5);
      float seam = max(step(0.487, rim.x), step(0.47, rim.y)) * fine;
      diffuseColor.rgb = vec3(0.283, 0.238, 0.178) * (0.9 + 0.2 * mix(0.5, bh(vec3(floor(block), 3.0)), fine)) * (1.0 - 0.35 * seam);
      glass = 0.0; lit = 0.0; isWin = 0.0;
    }
  }
}
bool modelPane = vFac.y < 0.0 && abs(vFac.z - (${f1(MODEL_PANE)})) < 0.1;
bool nightModelPane = false;
${nightOnly(`
nightModelPane = vFac.y < 0.0 && abs(vFac.z - (${f1(NIGHT_MODEL_PANE)})) < 0.1;
modelPane = modelPane || nightModelPane;`)}
if (modelPane) {
  // Obnovit krok snapFacade i u výkladců. Nepatrná chyba interpolace mění hash uvnitř tabule.
  float bi = floor(vFac.x + 0.5), fl = floor(-vFac.y - 0.5), len = floor(vWal.z * 20.0 + 0.5) * 0.05;
  gPane = vec3(bi, fl, len);
  float r = bh(gPane);
  glass = 1.0;
  isWin = 1.0;
  if (!nightModelPane) {
    diffuseColor.rgb = ${GLASS_DAY_GLSL} + ${GLASS_VARIES.toFixed(3)} * r;
    if (fl <= 4.0) diffuseColor.rgb += vec3(0.035, 0.05, 0.065);
  }
  ${nightOnly(`float shopFront = step(fl, 0.5), frame = 0.0;
  ${paneLighting}
  // kasárna: rozsvícená nejvýš asi třetina, teple a tlumeně, ať je vidět rám i příčky; výklady v přízemí ještě slaběji.
  // gRoom = 2 nechá sklu denní tmavou barvu, takže svítí jen záře.
  if (nightModelPane && bi > ${f1(SOFT_PANE - 0.5)}) {
    lit = step(1.0 - min(uLit.x, 0.3), r) * (fl < 1.5 ? 0.12 : 0.28 + 0.1 * r2);
    litCol = fl < 1.5 ? vec3(1.0, 0.55, 0.22) : vec3(1.0, 0.62, 0.27);
    if (lit > 0.0) gRoom = 2.0;
  }`)}
}
if (vFac.y < 0.0 && abs(vFac.z - (${f1(DINING_PANE)})) < 0.1) {
  vec3 room = diningRoom(vec2(vFac.x, -1.0 - vFac.y), 1.0, 0.0);
  diffuseColor.rgb += room * 0.035;
  lit = ((uDiningOpen >> int(vWal.z + 0.5)) & 1) == 1 ? 0.45 : 0.0;
  litCol = vec3(1.0, 0.74, 0.4) * room * 2.6;
}
${fireFacadeFragment}`)
      // Odraz se míchá až po osvětlení: sklo na zastíněném domě stále vidí světlý obzor.
      .replace('#include <opaque_fragment>', `#ifdef USE_FOG
if (glass > 0.0 && (vFac.y > 0.0 || modelPane)) {
  // geometryViewDir i normal jsou jednotkové ve stejném (kamerovém) prostoru.
  float night = 0.0;
  ${nightOnly('night = uNight;')}
  vec3 up = viewMatrix[1].xyz, side = cross(up, normal);
  vec2 tilt = paneTilt(gPane);
  vec3 paneN = normalize(normal + side * tilt.x + up * tilt.y);
  float reflection = glass * glassMirror(night, 1.0 - saturate(abs(dot(paneN, geometryViewDir))));
  if (modelPane && gRoom > 1.5) reflection *= 0.3; // tlumené okno kasáren: odraz oblohy by záři vybělil
#ifdef USE_ENVMAP
  // Ultra: v okně je vidět obloha a protější domy
  outgoingLight = mix(outgoingLight, getIBLRadiance(geometryViewDir, paneN, max(0.04, uPaneRough)), reflection);
#else
  outgoingLight = mix(outgoingLight, streetMirror(reflect(-geometryViewDir, paneN), up, side, fogColor, modelPane ? 1.5 + 2.0 * gPane.y : vFac.y, night, gPane.x * 0.21), reflection);
#endif
}
#endif
#include <opaque_fragment>`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\nif ${opukaTest} normal = opukaNormal(normal, -vViewPosition, gOpuka);`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1.0, 0.14, 0.01) * fireGlow * 0.72 + diffuseColor.rgb * vec3(1.0, 0.3, 0.05) * min(fireSpill, 1.0) * 0.55;' + nightOnly(`totalEmissiveRadiance += litCol * lit * uNight * 0.9;
if ${passageGLSL(PASSAGE_FIXTURE)} totalEmissiveRadiance += vec3(1.0, 0.73, 0.42) * uNight * 1.5;
// odraz pouličních lamp na spodních patrech (v noci stěny ulic nejsou černé)
${ultra ? '' : `// portál: odraz jako na stěně kolem, čela silněji a boky sloupů a pilířů tmavší (bez zastínění koutů by v noci splynuly); kov, sochy a sklo beze změny
if ${portalStoneGLSL} { float side = vFac.z / ${PORTAL_SIDE.toFixed(1)}; wash = 2.0 - 1.8 * side; diffuseColor.rgb *= 1.0 - 0.4 * side * uNight; }
`}totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.82, 0.6) * wash * (1.0 - isWin) * uNight * 0.02;`));
    sh.fragmentShader = sh.fragmentShader.replace('#include <roughnessmap_fragment>', nightOnly('diffuseColor.rgb = glassNight(diffuseColor.rgb, glass * step(0.5, glass) * uNight * step(gRoom, 1.5) * (1.0 - fireGlow), lit * step(fireGlow * 0.9 + 0.0001, lit), gRoom); // plech střech má glass 0,46 jen kvůli lesku') + passageFloorGLSL + (ultra ? '' : passageDayGLSL) + '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.25, glass);');
    if (ultra) addUltraFacade(sh, ultra.kit, ultra.wet, ultra.shopNow);
  };
  if (ultra) mat.customProgramCacheKey = () => 'ultra-fasady';
  return mat;
}

/** Ultra: vlastní větev pro domy a holé zdi, povrch ostatních stěn a stíny štuku (world/ultra/facadeShader.ts). */
function addUltraFacade(sh: THREE.WebGLProgramParametersWithUniforms, kit: FacadeKit, wet: { value: number }, shopNow: { value: THREE.Vector2 }): void {
  Object.assign(sh.uniforms, kit.uniforms, { uWallWet: wet, uShopNow: shopNow });
  const g = kit.glsl;
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aGab; attribute vec3 aGabEnds; flat varying highp uvec4 vShops; varying vec2 vGab; flat varying vec2 vGabK; varying vec3 vGabEnds;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGab = aGab.xy; vGabK = aGab.zw; vGabEnds = aGabEnds;')
    .replace('#include <project_vertex>', () => `${kit.shopVertex}\n#include <project_vertex>`);
  const put = (from: string, to: string): void => {
    if (!sh.fragmentShader.includes(from)) throw new Error(`Fasády Ultra: v shaderu chybí ${from.slice(0, 60)}`);
    sh.fragmentShader = sh.fragmentShader.replace(from, () => to);
  };
  put(ORDINARY_WALLS, `} else if (uOwnFacade()) {\n${g.branch.replace(kit.shutterSlot, () => shutterGLSL)}\n${ORDINARY_WALLS}`);
  put(PITCHED_ROOF + roofFragment, PITCHED_ROOF + g.roof);
  // okna domu kreslí větev Ultra sama a isWin v ní platí pro celý otvor i s rámem; plamen proto dostane vlastní masku s příčlemi
  put('(1.0 - smoothstep(0.82, 1.0, abs(dy))) * isWin;', '(uOwn ? (1.0 - smoothstep(0.62, 0.72, abs(dy))) * (1.0 - 0.8 * max(step(abs(along), 0.03), step(abs(dy - 0.22), 0.03))) : (1.0 - smoothstep(0.82, 1.0, abs(dy))) * isWin);');
  // Vyhořelý otvor je v Ultra černý celý i s rámem: hloubka okna posouvá příčle, plochá maska by nechala štěrbiny do pokoje.
  put('  // po uhašení zůstane v okně', `  if (uOwn && isWin > 0.5 && fireHole > 0.5) {
    lit = 0.0;
    float burnt = mix(uFireSoot, 0.97, uFireActive);
    charred = max(charred, burnt); glass *= 1.0 - burnt; uRough = mix(uRough, 0.95, burnt);
  }
  // po uhašení zůstane v okně`);
  put('charred = max(charred, pane * mix(uFireSoot, 0.97, uFireActive));', `charred = max(charred, pane * mix(uFireSoot, 0.97, uFireActive));
      fireHole = max(fireHole, step(0.5, plane * front) * step(abs(along), 1.0) * step(abs(dy), 1.4));`);
  put('float sootMask = 0.0, charred = 0.0;', 'float sootMask = 0.0, charred = 0.0, fireHole = 0.0;');
  put('#include <color_fragment>', `#include <color_fragment>\n${g.setup}`);
  put('void main() {', `flat varying highp uvec4 vShops; varying vec2 vGab; flat varying vec2 vGabK; varying vec3 vGabEnds;
${g.common}\nvoid main() {`);
  put('#include <roughnessmap_fragment>', `${g.overlay}\n#include <roughnessmap_fragment>`);
  put('#include <normal_fragment_maps>', `if (uRough >= 0.0) roughnessFactor = uRough;\n${g.normal}\n#include <normal_fragment_maps>`);
  put('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${g.light}`);
  // lampy a nasvícení berou výšku nad terénem z vFac.y; štít ji má jen v aGabEnds, bez ní by světlo končilo rovně u okapu
  put('#include <emissivemap_fragment>', `vec4 uFacLit = vFac; if (vFac.y < 0.0 && vGabK.y > 1.05 && vGabEnds.z > 0.0) uFacLit.y = vGabEnds.z + vGab.y;
#define vFac uFacLit
#include <emissivemap_fragment>`);
  put('#include <lights_physical_fragment>', '#undef vFac\n#include <lights_physical_fragment>');
  const start = sh.fragmentShader.indexOf('#ifdef USE_FOG\nif (glass > 0.0'), end = sh.fragmentShader.indexOf('#include <opaque_fragment>');
  if (start < 0 || end < start) throw new Error('Fasády Ultra: chybí odraz skla');
  sh.fragmentShader = sh.fragmentShader.slice(0, start) + g.reflection + sh.fragmentShader.slice(end);
}

/**
 * LOD1: bloky ve dne bez oken. V noci mají mřížku oken: rozsvícená jako světelné body, ostatní jako tmavá skla.
 * Mřížka se s dálkou slučuje po dvojnásobcích, aby bod nebyl menší než pixel a nemihotal.
 */
function makeLodMaterial(nightUniform: { value: number }, litUniform: { value: THREE.Vector2 }): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 });
  const atlas = surfaceAtlasTexture();
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = nightUniform;
    sh.uniforms.uLit = litUniform;
    sh.uniforms.uSurfaceAtlas = { value: atlas };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aTile; attribute vec4 aNormal; varying vec3 vSurfacePos; varying vec3 vSurfaceNormal; varying float vRoofRise;' + nightOnly('varying vec3 vLodP; varying vec3 vLodN; varying float vLodEave;'))
      // Pozice v metrech z celých čísel (packLodPositions); dál ve shaderu už jen `lodPosition`.
      .replace('void main() {', `void main() {
float lodCode = aTile.w + 32768.0;
float lodCellX = floor(lodCode / 256.0);
vec3 lodOrigin = vec3(lodCellX - 128.0, 0.0, lodCode - lodCellX * 256.0 - 128.0) * ${f1(LOD_CELL)};
vec3 lodPosition = (lodOrigin * ${f1(LOD_STEPS)} + aTile.xyz) / ${f1(LOD_STEPS)};
#define position lodPosition`)
      // Značky čtvrté složky normály (packLodNormals): převýšení šikmé střechy pro sníh, kóta okapu spojeného
      // pásu fasády s výplní. Osvětlení, stíny a sníh dostanou obyčejnou normálu.
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
vRoofRise = -1.0;
float lodEave = 1e9;
float lodW = floor(aNormal.w * 127.0 + 0.5);
if (lodW > 0.0) vRoofRise = (lodW - 1.0) * ${LOD_RISE_STEP.toFixed(2)};
else if (lodW < 0.0) {
  lodEave = ((floor(objectNormal.y * 127.0 + 0.5) + 127.0) * 127.0 - lodW - 1.0) * ${LOD_EAVE_STEP.toFixed(3)} + ${f1(LOD_EAVE_FLOOR)};
  objectNormal.y = 0.0;
}
objectNormal = normalize(objectNormal);`)
      // geometrie bloků je ve světových souřadnicích
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurfacePos = position; vSurfaceNormal = objectNormal;' + nightOnly('vLodP = position; vLodN = objectNormal; vLodEave = lodEave;'));
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSurfacePos; varying vec3 vSurfaceNormal; varying float vRoofRise;\n' + surfaceAtlasGlsl + nightOnly('uniform float uNight; uniform vec2 uLit; varying vec3 vLodP; varying vec3 vLodN; varying float vLodEave;\nfloat lodWin = 0.0;'))
      // LOD1 má v alfa kanálu barvy povolení oken. Krytí dál určuje samostatný lodDoor.
      .replace('#include <color_fragment>', `
#ifdef USE_COLOR_ALPHA
  diffuseColor.rgb *= vColor.rgb;
#else
  #include <color_fragment>
#endif
if (abs(vSurfaceNormal.y) < 0.3) {
  vec2 wallUv = abs(vSurfaceNormal.x) > abs(vSurfaceNormal.z) ? vec2(vSurfacePos.z, vSurfacePos.y) : vec2(vSurfacePos.x, vSurfacePos.y);
  diffuseColor.rgb *= surfaceGrain(0.0, wallUv, 2.0, ${SURFACE_MEAN_LINEAR.plaster}, 0.15);
#ifdef USE_COLOR_ALPHA
  // Stejná mřížka jako v noci. Širší parter, nad ním tři řady oken.
  if (floor(vColor.a * 255.0 + 0.5) == ${f1(LOD_PALACE)}) {
    vec2 grid = vec2((vSurfacePos.x * vSurfaceNormal.z - vSurfacePos.z * vSurfaceNormal.x) / 3.1,
                     (vSurfacePos.y - 6.0) / 5.25);
    vec2 aa = clamp(0.5 * fwidth(grid), vec2(0.001), vec2(0.2));
    vec2 d = abs(fract(grid) - 0.5);
    vec2 size = vec2(grid.y < 1.0 ? 0.38 : 0.2, ${LOD_PANE_HALF});
    vec2 pane = 1.0 - smoothstep(size - aa, size + aa, d);
    float opening = pane.x * pane.y * step(0.0, grid.y) * step(grid.y, 4.0);
    diffuseColor.rgb *= 1.0 - opening * (grid.y < 1.0 ? 0.94 : 0.68);
    float awning = pane.x * (1.0 - smoothstep(0.055 - aa.y, 0.055 + aa.y, abs(grid.y - 0.77)));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.24, 0.038, 0.025), awning);
  }
#endif
}${CASTLE_FAR_SURFACE}`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>' + nightOnly('totalEmissiveRadiance += lodLight;'))
      .replace('#include <map_fragment>', '#include <map_fragment>' + nightOnly(`vec3 lodLight = vec3(0.0);
if (uNight > 0.02 && abs(vLodN.y) < 0.3) {
  vec2 wg = vec2(vLodP.x * vLodN.z - vLodP.z * vLodN.x, vLodP.y) / vec2(3.1, ${LOD_ROW_HEIGHT});
#ifdef USE_COLOR_ALPHA
  // Palác Lažanských: od chodníku (6 m) po okap (27 m) přízemí a tři patra.
  if (floor(vColor.a * 255.0 + 0.5) == ${f1(LOD_PALACE)}) wg.y = (vLodP.y - 6.0) / 5.25;
#endif
  vec2 fw = fwidth(wg);
  float lev = max(0.0, floor(log2(max(max(fw.x, fw.y), 1e-4) * 2.6)));
  vec2 g = wg / exp2(lev), id = floor(g), f = abs(fract(g) - 0.5);
  vec2 hp = fract((id + floor(vLodN.xz * 7.0)) * vec2(0.1031, 0.1097));
  hp += dot(hp, hp.yx + 33.33);
  float rnd = fract((hp.x + hp.y) * hp.x);
  // Tmavá skla patří i na obyčejný dům bez slavnostního nasvícení.
  // Půlpixelový přechod drží řady oken čitelné při pohybu kamery.
  vec2 aa = clamp(0.5 * fw / exp2(lev), vec2(0.001), vec2(0.2));
  vec2 pane = 1.0 - smoothstep(vec2(0.2, ${LOD_PANE_HALF}) - aa, vec2(0.2, ${LOD_PANE_HALF}) + aa, f);
  lodWin = pane.x * pane.y;
#ifdef USE_COLOR_ALPHA
  // Zákaz výplní platí i z dálky. Kód řady platí jen v původní mřížce.
  float code = floor(vColor.a * 255.0 + 0.5);
  if (code == 0.0 || (code < 255.0 && lev == 0.0 && id.y == code - ${f1(LOD_ROW_OFFSET)})) lodWin = 0.0;
#endif
  // řady oken Hradu kreslí až castleFacade.ts za barvou
#ifdef USE_COLOR_ALPHA
  if (code >= ${f1(CASTLE_FAR)} && code < ${f1(CASTLE_FAR + 15)}) lodWin = 0.0;
#endif
  // Nad okapem spojeného pásu je slepá výplň, na všech úrovních mřížky.
  if (vLodP.y > vLodEave) lodWin = 0.0;
  diffuseColor.rgb *= 1.0 - 0.88 * lodWin * uNight;
  // sloučená mřížka svítí jen z části oken, jinak by vzdálená čtvrť byla jednolitá plocha
  float on = step(rnd, uLit.x * mix(1.0, 0.55, min(lev, 1.0)));
  lodLight = mix(vec3(1.0, 0.74, 0.42), vec3(0.95, 0.88, 0.74), step(0.7, fract(rnd * 17.0))) * lodWin * on * uNight * 0.5;
  // odraz ulic na stěnách
  lodLight += diffuseColor.rgb * vec3(1.0, 0.8, 0.58) * uNight * 0.02;
}`));
  };
  return mat;
}

export function geometryFromArrays(g: GeoArrays, extraName: string | null = 'aFac'): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(g.position, 3));
  let normal: Float32Array | undefined;
  for (let i = 0, c = 0; i < g.extra.length; i += 4, c += 3) {
    if (g.normal[c + 1] > 0.3 && g.normal[c + 1] < 0.999 && g.extra[i + 3] <= -1) {
      normal ??= g.normal.slice();
      const scale = 3 - g.extra[i + 3];
      normal[c] *= scale;
      normal[c + 1] *= -scale;
      normal[c + 2] *= scale;
    }
  }
  geo.setAttribute('normal', new THREE.BufferAttribute(normal ?? g.normal, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(g.color, 3, true));
  if (extraName) geo.setAttribute(extraName, new THREE.BufferAttribute(g.extra, 4));
  if (g.passageFacade) attachPassageCuts(geo, g.passageFacade.ranges, g.passageFacade.cuts);
  if (g.houses) geo.userData.houses = g.houses;
  if (g.steps) geo.userData.steps = g.steps;
  geo.setIndex(new THREE.BufferAttribute(g.index, 1));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(g.sphere[0], g.sphere[1], g.sphere[2]), g.sphere[3]);
  addDoor(geo);
  geo.computeBoundingBox();
  return geo;
}

/** Pozice bloků LOD: celá čísla po 1/32 m, 8 místo 12 B na vrchol. Počítají se
 * od středu geometrie zaokrouhleného na 256 m; mřížka je tak společná celému
 * městu a týž bod vyjde v sousedních dlaždicích stejně (bez spár). Čtvrtá složka
 * nese kód toho středu (dosah ±32 km); shader ji čte jako `aTile`, druhé jméno
 * téhož atributu. Matice instancí se nemění, náhrada WEBGL_multi_draw tak dál
 * skládá jedno kreslení. */
// Dosah ±1 024 m od středu: nejširší blok v datech má 930 m (test lodPositions).
const LOD_STEPS = 32, LOD_CELL = 256;

export function packLodPositions(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const position = geo.getAttribute('position'), values = new Int16Array(position.count * 4);
  // Bloky z workeru mají obal už z `geometryFromArrays`; přímé čtení pole a zápis bez
  // pomocných objektů šetří polovinu času `addLodTile` (tisíce vrcholů na dlaždici).
  if (!geo.boundingBox) geo.computeBoundingBox();
  const { min, max } = geo.boundingBox!;
  const cx = Math.round((min.x + max.x) / 2 / LOD_CELL) || 0, cz = Math.round((min.z + max.z) / 2 / LOD_CELL) || 0;
  const ox = cx * LOD_CELL * LOD_STEPS, oz = cz * LOD_CELL * LOD_STEPS;
  const code = (cx + 128) * 256 + (cz + 128) - 32768;
  const source = position.array;
  for (let i = 0, p = 0, o = 0; i < position.count; i++, p += 3, o += 4) {
    const x = Math.round(source[p] * LOD_STEPS) - ox, y = Math.round(source[p + 1] * LOD_STEPS);
    const z = Math.round(source[p + 2] * LOD_STEPS) - oz;
    if (x > 32767 || x < -32767 || y > 32767 || y < -32767 || z > 32767 || z < -32767) throw new Error('Vrchol bloku LOD mimo rozsah Int16.');
    values[o] = x;
    values[o + 1] = y;
    values[o + 2] = z;
    values[o + 3] = code;
  }
  const packed = new THREE.BufferAttribute(values, 4);
  return geo.setAttribute('position', packed).setAttribute('aTile', packed);
}

/** Vloží blok do dávky (`replace`: na místo dřívější geometrie). Obaly musejí
 * být v metrech: dávka by je jinak počítala z celých čísel. */
function putLodBlock(m: THREE.BatchedMesh, geom: THREE.BufferGeometry, reserve?: LodReserve, replace?: number): number {
  let id = replace ?? -1;
  if (id >= 0) m.setGeometryAt(id, geom);
  else id = reserve ? m.addGeometry(geom, reserve.vertices, reserve.indices) : m.addGeometry(geom);
  // První bufferData odešle celé pole, ale three.js po něm nechá rozsahy všech dlaždic.
  // Při první výměně IPR by se proto znovu poslala celá Praha.
  if (id === 0 && replace === undefined) {
    for (const a of [...Object.values(m.geometry.attributes), m.geometry.index!]) {
      const attr = a as THREE.BufferAttribute;
      attr.onUpload(() => attr.clearUpdateRanges());
    }
  }
  // Dávka si při prvním bloku založila pro `aTile` vlastní pole; sdílí ho s pozicí.
  m.geometry.setAttribute('aTile', m.geometry.getAttribute('position'));
  m.geometry.setAttribute('aNormal', m.geometry.getAttribute('normal'));
  const info = (m as unknown as { _geometryInfo: { boundingBox: THREE.Box3 | null; boundingSphere: THREE.Sphere | null }[] })._geometryInfo[id];
  info.boundingBox = geom.boundingBox!.clone();
  info.boundingSphere = geom.boundingSphere!.clone();
  return id;
}

function lodGeometry(g: GeoArrays, lod1: boolean): THREE.BufferGeometry {
  const geo = geometryFromArrays(g, null);
  if (lod1) {
    const color = new Uint8Array(g.position.length / 3 * 4);
    let normal: Float32Array | undefined;
    for (let i = 0, c = 0; i < color.length; i += 4, c += 3) {
      color[i] = g.color[c];
      color[i + 1] = g.color[c + 1];
      color[i + 2] = g.color[c + 2];
      color[i + 3] = g.extra[i + 2] === 1 ? 0 : (Math.max(0, g.extra[i + 3]) || 255);
      // Spojený pás fasády s výplní: kóta okapu do svislé složky normály
      // svislé stěny (LOD_EAVE_BIAS), bez dalšího atributu v dávce.
      if (g.extra[i + 2] > 1 && g.normal[c + 1] === 0) (normal ??= (geo.getAttribute('normal').array as Float32Array).slice())[c + 1] = g.extra[i + 2];
    }
    geo.setAttribute('color', new THREE.BufferAttribute(color, 4, true));
    if (normal) geo.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  }
  return packLodNormals(geo);
}

/** Normály bloků LOD v Int8, 4 místo 12 B na vrchol (na kartě dřív 8 B, poloviční čísla). Kóty v metrech, které
 * `geometryFromArrays` a `lodGeometry` ukládají do délky a svislé složky normály, se do jedné normály v Int8
 * nevejdou, proto dostávají vlastní místo (shader je čte jako `aNormal`, druhé jméno téhož atributu):
 * - čtvrtá složka 0: obyčejná normála,
 * - kladná: šikmá střecha, 1 + převýšení nad okapem po `LOD_RISE_STEP`,
 * - záporná: stěna s kótou okapu (LOD_EAVE_BIAS), normála je vodorovná a její svislá složka nese horní část kóty.
 * Všechny bloky i jejich zástupce pro předpřípravu shaderů musejí mít stejný formát. */
export const LOD_RISE_STEP = 0.2, LOD_EAVE_STEP = 0.02;
/** kóty okapu jsou od hladiny u Staroměstského jezu a po proudu klesají pod nulu (Troja −9 m) */
export const LOD_EAVE_FLOOR = -40;

export function packLodNormals(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const normal = geo.getAttribute('normal'), values = new Int8Array(normal.count * 4), source = normal.array;
  for (let i = 0, p = 0, o = 0; i < normal.count; i++, p += 3, o += 4) {
    let x = source[p], y = source[p + 1], z = source[p + 2], w = 0;
    if (y < -1.1) {
      const length = Math.hypot(x, y, z);
      w = 1 + Math.min(126, Math.round(Math.max(0, length - 4) / LOD_RISE_STEP));
      x /= length; y /= -length; z /= length;
    }
    const eave = y > 2;
    if (eave) {
      const code = Math.min(255 * 127 - 1, Math.max(0, Math.round((y - LOD_EAVE_BIAS - LOD_EAVE_FLOOR) / LOD_EAVE_STEP)));
      y = Math.floor(code / 127) - 127;
      w = -1 - (code % 127);
    }
    values[o] = Math.round(x * 127);
    values[o + 1] = eave ? y : Math.round(y * 127);
    values[o + 2] = Math.round(z * 127);
    values[o + 3] = w;
  }
  const packed = new THREE.BufferAttribute(values, 4, true);
  return geo.setAttribute('normal', packed).setAttribute('aNormal', packed);
}

// Nesouhlasící počty by ve sdílených bufferech mohly přepsat začátek
// sousední dlaždice nebo na ni odkázat indexem.
function checkReplacement(g: GeoArrays): void {
  const count = g.position.length / 3;
  if (!Number.isInteger(count) || !g.index.length || g.index.length % 3 ||
    g.normal.length !== count * 3 || g.color.length !== count * 3 || g.extra.length !== count * 4 ||
    g.index.some(i => i >= count)) throw new Error('Neplatná geometrie náhrady IPR.');
}

interface LodTile {
  key: string; tx: number; tz: number;
  /** Instance LOD1 v dávce, LOD2 a LOD3 po kvadrantech. */
  ids: [number, number[], number[]];
  start: number; count: number;
  /** poslední úroveň (0 = LOD1), kvůli odstupu na prahu siluet */
  level: number;
}

interface TileBuildings {
  flat: { sphere: THREE.Sphere; items: FlatBox[] }[];
  roofs: { sphere: THREE.Sphere; items: RoofDetail[] }[];
  tx: number; tz: number;
  infos: BuildingInfo[];
  /** provozovny dlaždice, druh výkladu v Ultra */
  pois: readonly PoiRec[];
  meshes: THREE.Mesh[];
  /** Kvadranty s římsami, balkony a arkýři na konci indexu. */
  details: { mesh: THREE.Mesh; geo: THREE.BufferGeometry; box: THREE.Box3; start: number; near?: NearFacadeIndex; far?: FarSlotIndex }[];
  /** klenby a portály průjezdů, jen v Ultra */
  vaults?: THREE.Mesh;
  vaultLights?: boolean;
}

/** Jen kvadrant mýtnice. Druhá část stejného indexu obsahuje tělo s vloženými
 * vrhači. Zvolíme řez uvnitř ořezu světla, aby se přidalo přesně 320 trojúhelníků.
 * Dokud obě kaskády obsahují týž řez a index se nezměnil, GPU nic neposíláme. */
function shadowInsert(geo: THREE.BufferGeometry, body: number, near: NearFacadeIndex) {
  const size = near.fading.reduce((n,r) => n + (r.shadowCount ?? 0), 0);
  if (!size) return;
  const src = geo.index!.array, offset = src.length;
  const data = src instanceof Uint16Array ? new Uint16Array(offset+body+size) : new Uint32Array(offset+body+size);
  data.set(src);
  const index = new THREE.BufferAttribute(data, 1);
  geo.setIndex(index);
  let cut = -1, version = -1;
  return (range: { start: number; count: number }) => {
    const end = range.start + range.count, n = near.shadowCount;
    if (end < body) {
      if (version !== index.version || cut < range.start || cut > end) {
        cut = range.start + 3 * Math.floor(range.count / 6);
        data.copyWithin(offset, 0, cut);
        data.copyWithin(offset + cut, body, body + n);
        data.copyWithin(offset + cut + n, cut, body);
        index.addUpdateRange(offset, body + n);
        index.needsUpdate = true;
        version = index.version;
      }
      range.start += offset;
    }
    range.count += n;
  };
}

const shadowFrustum = new THREE.Frustum(), shadowMatrix = new THREE.Matrix4();
const fadingShadow = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
withDoor(fadingShadow);

/** meze úsporného dohledu (`Buildings.economy`); siluety končí dál až v mlze, jinak by shora chybělo město */
const ECONOMY = { detail: 300, blocks: 0.6 };

/**
 * Budovy po dlaždicích. LOD0 = plný detail (mesh na dlaždici, z workeru), LOD1 = zjednodušené bloky celého
 * města v jednom BatchedMesh (instance = dlaždice), až na pozdní náhrady větší než původní slot.
 */
export class Buildings {
  readonly group = new THREE.Group();
  private flatBatch = new FlatRoofBatch(this.group);
  private roofBatch = new RoofBatch(this.group);
  readonly lodGroup = new THREE.Group();
  /** materiál LOD0 a jeho verze s prolnutím; v Ultra je `useMaterials` vymění za podrobné */
  material: THREE.MeshStandardMaterial;
  fadingMaterial: THREE.MeshStandardMaterial;
  readonly lodMaterial: THREE.MeshStandardMaterial;
  readonly fadingLodMaterial: THREE.MeshStandardMaterial;
  readonly night = { value: 0 };
  /** podíl rozsvícených oken v patrech (x) a výloh v přízemí (y), podle hodiny (world/windowLights.ts) */
  readonly lit = { value: new THREE.Vector2(0.45, 0.55) };
  private readonly fireFacadeUniforms: FireFacadeUniforms = {
    windows: { value: Array.from({ length: 4 }, () => new THREE.Vector4()) },
    normal: { value: new THREE.Vector2() },
    bounds: { value: new THREE.Vector4() },
    active: { value: 0 },
    soot: { value: 0 },
  };
  private tiles = new Map<string, TileBuildings>();
  private readonly tileMeshes = new WeakSet<THREE.Object3D>();
  /**
   * LOD1, LOD2, LOD3: každá úroveň vlastní BatchedMesh, geometrie dlaždic v něm za sebou v pořadí dlaždic (po
   * řádcích). V Chromiu/Safari je to o 1–2 draw cally víc, bez WEBGL_multi_draw (Firefox) se ale sousední
   * viditelné dlaždice téže úrovně sloučí do jednoho kreslení (core/multiDrawFallback.ts); ve společném
   * BatchedMesh se geometrie úrovní střídaly a sousední dlaždice nikdy neležely za sebou.
   */
  private lod: THREE.BatchedMesh[] | null = null;
  private activeDoors: { key: string; id: number; steps: number; tile: LodTile }[] = [];
  private doorEnd = 0;
  private readonly coarseReady = new Set<string>();
  private lodTiles: LodTile[] = [];
  private lodExpected = 0;
  /** indexy vzdálených bloků smí pryč jen tam, kde je neskládá náhrada `WEBGL_multi_draw` (nastaví Game) */
  releaseLodIndex = false;
  /** násobek prahů LOD2/LOD3 (viewLod.lodScale podle dohledu) */
  lodScale = 1;
  private lodCounts = [0, 0, 0];
  private lodVisible = 0;
  /** vzdálenost (3D, od kamery k obdélníku dlaždice), do které se kreslí plný detail */
  static LOD0_DIST = 900;
  /** korunní římsy (vyložení 0,4 m) se kreslí do této vzdálenosti od kvadrantu, dál stačí pás v shaderu */
  static DETAIL_DIST = 60;
  /** komíny a vikýře v Ultra */
  static ULTRA_ROOF_DIST = 260;
  /** kam až jsou v Ultra vidět klenby a portály průjezdů (m) */
  static readonly VAULT_DIST = 160;
  /** lucerny v podloubí (jen Ultra): dlaždice a jejich světla, prázdný seznam = zhasnout */
  onVaultLights?: (key: string, lights: { x: number; z: number; y: number }[]) => void;

  constructor(private manifest: WorldManifest) {
    const finish = (mat: THREE.MeshStandardMaterial) => {
      applyFloodlight(mat, 'buildings');
      applySnow(mat, 1, false, 'vFireWorldXZ', false, undefined, INDOOR_FLOOR);
      applyLampLight(mat, 'wall');
      withNightVariant(mat);
      return mat;
    };
    this.material = finish(makeMaterial(this.night, this.lit, this.fireFacadeUniforms, this.roomsOpen, this.diningOpen));
    this.group.name = 'buildings';
    this.lodGroup.name = 'buildings-lod';
    this.lodMaterial = makeLodMaterial(this.night, this.lit);
    applyFloodlight(this.lodMaterial, 'blocks');
    applySnow(this.lodMaterial, 1, false, 'vSurfacePos.xz');
    withNightVariant(this.lodMaterial);
    // discard může na iGPU vypnout early-Z. Běžné blízké fasády i dávky
    // bez jediného přechodu proto ponecháme na původním shaderu.
    const fading = (base: THREE.MeshStandardMaterial) => {
      const mat = base.clone();
      mat.onBeforeCompile = base.onBeforeCompile;
      mat.customProgramCacheKey = base.customProgramCacheKey;
      Object.assign(mat, { defaultAttributeValues: { aPassageFacade: [0, 0] } });
      withNightVariant(mat);
      withHeadlights(mat);
      withDoor(mat);
      return mat;
    };
    this.fadingMaterial = fading(this.material);
    this.fadingLodMaterial = fading(this.lodMaterial);
    const plain = { material: this.material, fading: this.fadingMaterial };
    let ultra: typeof plain | undefined;
    ultraMode.register({
      name: 'fasády', part: 'facades',
      load: () => loadLate(() => import('./ultra/ultraFacades')).then((m) => m.loadFacadeKit()),
      apply: (kit) => {
        if (!ultra) {
          const material = finish(makeMaterial(this.night, this.lit, this.fireFacadeUniforms, this.roomsOpen, this.diningOpen, { kit, wet: this.wet, shopNow: this.shopNow }));
          ultra = { material, fading: fading(material) };
        }
        const set = ultra;
        // Nejdřív přeložit shadery (denní i noční), teprve pak vyměnit; Ultra mohla mezitím skončit.
        const mesh = [...this.tiles.values()].flatMap((t) => t.meshes)[0];
        void prepareUltra(mesh?.geometry, [set.material, set.fading], this.group.parent).then(() => {
          if (!ultraMode.has('facades')) return;
          this.useMaterials(set);
          this.dress(kit);
        });
      },
      remove: () => { this.useMaterials(plain); this.dress(null); },
      unload: (kit) => {
        (kit.uniforms.uSurfA.value as THREE.Texture).dispose();
        (kit.uniforms.uSurfB.value as THREE.Texture).dispose();
        if (!ultra) return;
        ultra.material.dispose(); ultra.fading.dispose(); ultra = undefined;
      },
    });
  }

  /** mokro na zdech 0–1 (jen Ultra); Game sem dá uniform počasí */
  wet: { value: number } = { value: 0 };
  /** otevřené výlohy bez Ultra (bity podle otevírací doby), viz shopHours.ts */
  private readonly roomsOpen = { value: 0 };
  private readonly diningOpen = { value: 0 };
  private diningLights?: ReturnType<typeof palaceLights>;
  /** hodina a druh dne pro výklady, viz shopHours.ts */
  readonly shopNow = { value: new THREE.Vector2(12, 0) };
  setShopTime(hour: number, today: OpeningDay): void { 
    const now = shopNow(hour, today);
    this.shopNow.value.set(...now);
    this.roomsOpen.value = openRooms(now);
    const previous = this.shopGlow;
    this.updateShopGlow();
    if (this.diningLights && this.shopGlow && previous !== this.shopGlow) this.diningOpen.value = this.diningLights(this.shopGlow.open);
  }

  /** průčelí s výlohami → provozovny dlaždice a druhy jeho polí, záře na chodníku */
  private readonly frontPois = new WeakMap<ShopFront, { pois: readonly PoiRec[]; shops?: ShopInfo[] }>();
  /** otevřené části průčelí; null = čas ještě není nastavený */
  shopGlow: { key: string; open: (front: ShopFront) => ShopFront[] } | null = null;
  /** V Ultra se otevírá i zavírá v násobcích šesti minut (shopOpen), jinde se změnou bitů openRooms; častěji se seznam nemění. */
  private updateShopGlow(): void {
    const kit = this.kit;
    if (!kit) {
      const mask = this.roomsOpen.value, key = `bity ${mask}`;
      if (this.shopGlow?.key !== key) this.shopGlow = { key, open: (front) => openRoomFronts(front, mask) };
      return;
    }
    const { x, y } = this.shopNow.value, slot = Math.floor(x * 10 + 1e-6), now = [(slot + 0.5) / 10, y] as const, key = `${slot}|${y}`;
    if (this.shopGlow?.key === key) return;
    this.shopGlow = { key, open: (front) => {
      const at = this.frontPois.get(front);
      return at ? kit.openFronts(front, at.shops ??= kit.frontShops(front, at.pois, kit.shops), now) : [front];
    } };
  }

  /** doplněk Ultra pro sítě domů: barvy omítek a souřadnice štítů; null = běžný vzhled */
  private kit: FacadeKit | null = null;

  private dress(kit: FacadeKit | null): void {
    const from = this.kit;
    if (from === kit) return;
    this.kit = kit;
    this.roofBatch.setProps(kit?.roofProps() ?? null);
    const paint = (geo: THREE.BufferGeometry): void => {
      const color = geo.attributes.color as THREE.BufferAttribute;
      if (!(kit ?? from)!.paintHouses(color.array as Uint8Array, color.itemSize, !kit)) return;
      color.clearUpdateRanges();
      color.needsUpdate = true;
    };
    for (const t of this.tiles.values()) for (const m of t.meshes) { paint(m.geometry); kit?.addGableFrames(m.geometry); kit?.addShopKinds(m.geometry, t.pois, kit.shops); }
    for (const t of this.tiles.values()) this.dressVaults(t);
    for (const m of this.lod ?? []) if (m.geometry.attributes.color) paint(m.geometry);
  }

  private dressVaults(t: TileBuildings): void {
    if (t.vaults) { this.group.remove(t.vaults); t.vaults.geometry.dispose(); t.vaults = undefined; }
    const built = this.kit?.vaults(t.infos);
    const key = `${t.tx},${t.tz}`;
    if (built?.lights.length || t.vaultLights) this.onVaultLights?.(key, built?.lights ?? []);
    t.vaultLights = !!built?.lights.length;
    if (!built) return;
    const { geo } = built;
    addDoor(geo);
    const mesh = t.vaults = new THREE.Mesh(geo, this.material);
    mesh.name = 'passage-vaults';
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.visible = false;
    this.group.add(mesh);
  }

  /** nová geometrie dostane vzhled zapnuté úrovně */
  private dressed(geo: THREE.BufferGeometry, pois: readonly PoiRec[] = []): THREE.BufferGeometry {
    if (this.kit) {
      this.kit.paintHouses(geo.attributes.color.array as Uint8Array, geo.attributes.color.itemSize);
      if (geo.attributes.aFac) { this.kit.addGableFrames(geo); this.kit.addShopKinds(geo, pois, this.kit.shops); }
    }
    return geo;
  }

  private useMaterials(set: { material: THREE.MeshStandardMaterial; fading: THREE.MeshStandardMaterial }): void {
    const old = this.fadingMaterial;
    this.material = set.material;
    this.fadingMaterial = set.fading;
    for (const t of this.tiles.values()) for (const m of t.meshes) m.material = m.material === old ? set.fading : set.material;
  }

  /** Při startu mimo město nemusí být načtený žádný kvadrant LOD0. */
  shadowWarmup() {
    const house = this.group.children.find((o): o is THREE.Mesh => o instanceof THREE.Mesh && this.tileMeshes.has(o));
    const geometry = house?.geometry ?? new THREE.BufferGeometry()
      .setAttribute('position', new THREE.Float32BufferAttribute([], 3))
      .setAttribute('normal', new THREE.Float32BufferAttribute([], 3))
      .setAttribute('color', new THREE.Uint8BufferAttribute([], 3, true))
      .setAttribute('aFac', new THREE.Float32BufferAttribute([], 4))
      .setAttribute('lodDoor', new THREE.Int8BufferAttribute([], 1));
    return { kind: 'mesh' as const, geometry, material: this.material, receiveShadow: true, depthMaterial: fadingShadow, defaultDepth: true };
  }

  /** Ořez dlaždice může vyprázdnit celý rozsah až v onBeforeRender nebo onBeforeShadow. */
  skipEmptyTileDraws(renderer: THREE.WebGLRenderer): void {
    ultraRenderer.current = renderer;
    watchGroundErrors(renderer);
    const renderBufferDirect = renderer.renderBufferDirect;
    const tileMeshes = this.tileMeshes;
    renderer.renderBufferDirect = function (camera, scene, geometry, material, object, group) {
      if (geometry.drawRange.count === 0 && tileMeshes.has(object)) return;
      renderBufferDirect.call(this, camera, scene, geometry, material, object, group);
    };
  }

  /** Mark burning windows and soot on one facade without adding geometry or draw calls. */
  setFacadeFire(plan: FacadeFirePlan | null, burning = false, soot = 0): void {
    const active = !!plan;
    this.fireFacadeUniforms.active.value = active && burning ? 1 : 0;
    this.fireFacadeUniforms.soot.value = active ? Math.max(0, Math.min(1, soot)) : 0;
    this.fireFacadeUniforms.normal.value.set(plan?.normal.x ?? 0, plan?.normal.z ?? 0);
    if (plan?.windows.length) {
      const xs = plan.windows.map(w => w.x), zs = plan.windows.map(w => w.z), pad = 2.3;
      this.fireFacadeUniforms.bounds.value.set(Math.min(...xs) - pad, Math.min(...zs) - pad,
        Math.max(...xs) + pad, Math.max(...zs) + pad);
    } else this.fireFacadeUniforms.bounds.value.set(0, 0, 0, 0);
    this.fireFacadeUniforms.windows.value.forEach((target, i) => {
      const window = plan?.windows[i];
      if (window && plan) target.set(window.x, window.y, window.z, 1);
      else target.set(0, 0, 0, 0);
    });
  }

  /** geo = LOD0 geometrie po kvadrantech dlaždice (mesh na kvadrant kvůli frustum cullingu, i stínovému) */
  addTile(key: string, tx: number, tz: number, infos: BuildingInfo[], geo: (GeoArrays | null)[] | null, pois: readonly PoiRec[] = [], fronts: readonly ShopFront[] = []): void {
    const kit = this.kit; // druhy se počítají po dlaždicích, ne naráz při kreslení mapy světla
    for (const front of fronts) this.frontPois.set(front, { pois, shops: kit?.frontShops(front, pois, kit.shops) });
    const palace = geo && infos.find(b => b.rec.id === LAZANSKY);
    if (palace) {
      const ring = palace.rec.p;
      this.diningLights = palaceLights(geo, fronts.filter(f => {
        for (let i = 0; i < ring.length; i += 2) if (ring[i] === f.ax && ring[i + 1] === f.az) return true;
        return false;
      }));
      this.diningOpen.value = this.shopGlow ? this.diningLights(this.shopGlow.open) : 0;
    }
    this.installTile(key, this.prepareTile(key, tx, tz, infos, geo, pois));
  }

  private prepareTile(key: string, tx: number, tz: number, infos: BuildingInfo[], geo: (GeoArrays | null)[] | null, pois: readonly PoiRec[] = this.tiles.get(key)?.pois ?? []): TileBuildings {
    const meshes: THREE.Mesh[] = [];
    const flat: TileBuildings['flat'] = [];
    const roofs: TileBuildings['roofs'] = [];
    const details: TileBuildings['details'] = [];
    for (const [q, g] of (geo ?? []).entries()) {
      if (!g) continue;
      const mesh = new THREE.Mesh(this.dressed(geometryFromArrays(g), pois), this.material);
      this.tileMeshes.add(mesh);
      if (g.flat) flat.push({ sphere: mesh.geometry.boundingSphere!, items: g.flat });
      if (g.roofs) roofs.push({ sphere: mesh.geometry.boundingSphere!, items: g.roofs });
      const { capLevels: levels, backFaceEnd, backFaceBox } = g;
      const ends = g.trimEnds ? { position: g.position, index: g.index } : undefined;
      const trim = g.strips && stripCuller(g.strips, backFaceEnd, g.backBands);
      // Jen pevná přípona. Stín a vzdálený pohled končí před prvním
      // detailem a musejí ořezávat oba konce samotného těla.
      const withDetails = g.strips && g.detailStrips
        ? stripCuller(g.strips.concat(g.detailStrips), backFaceEnd, g.backBands) : trim;
      const length = g.index.length;
      const detailEnd = g.detailStrips?.at(-1)?.end ?? length;
      if (levels || trim) {
        const range = mesh.geometry.drawRange;
        let count = 0;
        mesh.onBeforeRender = (renderer, _scene, camera, _geometry, material) => {
          count = range.count;
          range.start = levels && camera instanceof THREE.PerspectiveCamera ? hiddenCapEnd(levels, camera.matrixWorld.elements[13]) : 0;
          // Oba vlastní shadery mění při prolnutí jen pokrytí fragmentů, nikoli pozice.
          const fixed = (!!ends || !!backFaceEnd) && (material === this.material || material === this.fadingMaterial) &&
            material instanceof THREE.MeshStandardMaterial && material.side === THREE.FrontSide &&
            !material.wireframe && !material.displacementMap && (material.precision ?? renderer?.capabilities?.precision) === 'highp';
          const skip = fixed && !!backFaceEnd && behindTrzisteEast(camera, mesh.matrixWorld, backFaceBox);
          // Výběr fasádních detailů určuje konec rozsahu; přeskočení střech mění jen začátek.
          range.count = Math.min(count, length) - range.start;
          const cull = Math.min(count, length) === detailEnd ? withDetails : trim;
          cull?.(camera, mesh.matrixWorld, range, skip, fixed ? ends : undefined);
        };
        mesh.onAfterRender = () => { range.start = 0; range.count = count; };
      }
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.name = `btile:${key}:${q}`;
      mesh.matrixAutoUpdate = false;
      mesh.visible = false;
      meshes.push(mesh);
      const near = g.detail && g.near && new NearFacadeIndex(g.near, g.index, g.detail.start);
      const insert = near?.fading.length && g.detail ? shadowInsert(mesh.geometry, g.detail.start, near) : undefined;
      const shadowBox = insert ? new THREE.Box3() : null;
      if (shadowBox && near) {
        const point = new THREE.Vector3();
        for (const r of near.fading) for (let i = 0; i < (r.shadowCount ?? 0); i++) {
          shadowBox.expandByPoint(point.fromArray(g.position, 3 * g.index[r.start + i]));
        }
      }
      if (g.detail) {
        const { start, box: b } = g.detail, range = mesh.geometry.drawRange;
        details.push({ mesh, geo: mesh.geometry, start, near, far: g.far && new FarSlotIndex(g.far, g.index), box: new THREE.Box3(new THREE.Vector3(b[0], b[1], b[2]), new THREE.Vector3(b[3], b[4], b[5])) });
        range.count = start;
      }
      if (levels || g.detail || trim) {
        const range = mesh.geometry.drawRange;
        // Římsy jsou pod rozlišením stínové mapy. Při světle shora GPU navíc
        // zahodí vodorovné horní plochy, pokud kreslí jen odvrácené strany.
        const end = g.detail?.start ?? g.index.length;
        const caps = levels?.at(-1)?.end ?? 0;
        let shown = 0;
        mesh.onBeforeShadow = (_renderer, _scene, _camera, light, _geo, depth) => {
          shown = range.count;
          // Lokální +Z ortografické kamery míří ke zdroji světla.
          range.start = light instanceof THREE.OrthographicCamera && light.matrixWorld.elements[9] > 0
            && depth.side === THREE.BackSide ? caps : 0;
          range.count = end - range.start;
          trim?.(light, mesh.matrixWorld, range);
          // Poslední pás může ležet daleko od mýtnice. Rozhoduje její vlastní obálka.
          if (near?.cast && shadowBox && range.count > 0 && light !== cascades.far?.camera) {
            shadowMatrix.multiplyMatrices(light.projectionMatrix, light.matrixWorldInverse).multiply(mesh.matrixWorld);
            if (shadowFrustum.setFromProjectionMatrix(shadowMatrix).intersectsBox(shadowBox)) {
              insert!(range);
            }
          }
        };
        mesh.onAfterShadow = () => { range.start = 0; range.count = shown; };
      }
    }
    return { tx, tz, infos, pois, meshes, details, roofs, flat };
  }

  private installTile(key: string, tile: TileBuildings): void {
    this.removeTile(key);
    for (const mesh of tile.meshes) this.group.add(mesh);
    if (this.kit) this.dressVaults(tile);
    this.tiles.set(key, tile);
  }

  /** hladké oblouky podloubí kolem kamery (jen Ultra); `list` = podloubí v síti, porovnává se podle totožnosti */
  private trim: { mesh: THREE.Mesh; list: readonly { span: ArcadeSpan }[] } | null = null;

  private updateTrim(cam: THREE.Vector3): void {
    const kit = this.kit, houses = this.trimHouses;
    houses.length = 0;
    if (kit) for (const t of this.tiles.values()) if (this.tileDist(t.tx, t.tz, cam) < 40) for (const h of t.infos) if (h.arcades?.length) houses.push(h);
    const list = kit && houses.length ? kit.nearArcades(houses, cam.x, cam.z) : [], old = this.trim;
    if (old && list.length === old.list.length && list.every((a, i) => a.span === old.list[i].span)) { old.mesh.material = this.material; return; }
    if (old) { this.group.remove(old.mesh); old.mesh.geometry.dispose(); this.trim = null; }
    if (!kit || !list.length) return;
    const geo = kit.arcadeTrim(list);
    addDoor(geo);
    const mesh = new THREE.Mesh(this.dressed(geo), this.material);
    mesh.name = 'podloubi-ultra';
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    this.group.add(mesh);
    this.trim = { mesh, list };
  }
  private readonly trimHouses: BuildingInfo[] = [];

  removeTile(key: string): void {
    const t = this.tiles.get(key);
    if (!t) return;
    for (const m of t.meshes) { this.group.remove(m); m.geometry.dispose(); }
    if (t.vaults) { this.group.remove(t.vaults); t.vaults.geometry.dispose(); }
    if (t.vaultLights) this.onVaultLights?.(key, []);
    this.tiles.delete(key);
  }

  /** alokace LOD1–LOD3 (velikosti po úrovních spočítá worker) */
  initLod(tiles: number, levels: { vertices: number; indices: number }[]): void {
    if (this.lod) return;
    this.lodExpected = tiles;
    this.lod = levels.map((lv, l) => {
      const m = new THREE.BatchedMesh(tiles * (l === 0 ? 1 : 4), Math.max(1, lv.vertices), Math.max(1, lv.indices), this.lodMaterial);
      m.name = `lod-blocks:${l + 1}`;
      m.receiveShadow = true;
      m.sortObjects = false;
      // culling po instancích (perObjectFrustumCulled); obalová koule celku by se s přidáváním dlaždic nepřepočítala
      m.frustumCulled = false;
      // bez WEBGL_multi_draw: viditelné dlaždice jedním kreslením ze složených indexů (core/multiDrawFallback.ts)
      m.userData.fallbackCompact = true;
      this.lodGroup.add(m);
      return m;
    });
    this.lodTotal = tiles;
  }

  /** `reserveIpr`: místo pro pozdější výměnu LOD1 z IPR ve slotu dávky (worker, `iprLodReserve`). */
  addLodTile(tx: number, tz: number, geo: GeoArrays,
    far: (GeoArrays | null)[] | (GeoArrays | null)[][] = [], reserveIpr?: LodReserve): void {
    if (!this.lod) return;
    const farLevels = far.map(level => Array.isArray(level) ? level : [level]);
    const ids: LodTile['ids'] = [-1, [], []];
    for (const [l, parts] of [[geo], ...farLevels].entries()) {
      const m = this.lod[l];
      if (!m) continue;
      for (const g of parts) {
        if (!g) continue;
        const geom = this.dressed(lodGeometry(g, l === 0));
        const slot = putLodBlock(m, packLodPositions(geom), l === 0 && reserveIpr
          ? { vertices: g.position.length / 3 + reserveIpr.vertices, indices: g.index.length + reserveIpr.indices }
          : undefined);
        const id = m.addInstance(slot);
        m.setVisibleAt(id, false);
        if (l === 0) ids[0] = id;
        else if (l === 1) ids[1].push(id);
        else ids[2].push(id);
      }
    }
    const r = this.lod[0].getGeometryRangeAt(this.lod[0].getGeometryIdAt(ids[0]))!;
    this.coarseReady.add(`${tx},${tz}`);
    this.lodTiles.push({ key: `${tx},${tz}`, tx, tz, ids, start: r.vertexStart, count: r.vertexCount, level: 2 });
    if (this.lodTiles.length === this.lodExpected) this.releaseFarCopies();
  }

  /**
   * Do bloků LOD2 a LOD3 se po poslední dlaždici nezapisují vrcholy ani indexy (barvy a prolnutí vchodů ano), jejich
   * kopie v paměti stránky proto po nahrání na kartu zahodit. LOD1 zůstává: vyměňuje ho IPR.
   */
  private releaseFarCopies(): void {
    for (const m of this.lod!.slice(1)) {
      if (!m.geometry.index) continue;
      releaseUploadedAttribute(m.geometry.getAttribute('position') as THREE.BufferAttribute, `${m.name}.position`);
      releaseUploadedAttribute(m.geometry.getAttribute('normal') as THREE.BufferAttribute, `${m.name}.normal`);
      if (this.releaseLodIndex) releaseUploadedAttribute(m.geometry.index, `${m.name}.index`);
    }
  }

  /** Připravit oba modely před odebráním původních. Chybu hlásí WorldStream
   * workeru, aby ani při návratu nepoužil neúspěšnou náhradu. */
  upgradeIpr(key: string, near?: (GeoArrays | null)[], lod?: GeoArrays, mate?: IprUpdate): boolean {
    const first = this.prepareIpr(key, near, lod);
    if (!mate) return first();
    const other = `${mate.tx},${mate.tz}`;
    if (key === other || !lod || !mate.lod) throw new Error('Neúplná dvojice IPR.');
    const second = this.prepareIpr(other, mate.near, mate.lod);
    // Oba podklady včetně LOD1 musejí projít před prvním zásahem do scény.
    first();
    return second();
  }

  private prepareIpr(key: string, near?: (GeoArrays | null)[], lod?: GeoArrays): () => boolean {
    if (lod) checkReplacement(lod);
    const old = this.tiles.get(key);
    const steps = this.activeDoors.find(a => a.key === key)?.steps ?? 0;
    let next: TileBuildings | undefined;
    if (near && old) {
      for (const g of near) if (g) checkReplacement(g);
      next = this.prepareTile(key, old.tx, old.tz, old.infos, near);
      if (!next.meshes.length) throw new Error(`Prázdná LOD0 ${key}`);
      for (const mesh of next.meshes) {
        mesh.visible = old.meshes[0]?.visible ?? false;
        mesh.material = old.meshes[0]?.material ?? this.material;
        if (mesh.visible) paintDoor(mesh.geometry, 0, mesh.geometry.attributes.position.count, steps);
      }
    }
    if (!lod) return () => {
      if (next) this.installTile(key, next);
      return !!next;
    };
    const tile = this.lodTiles.find(t => t.key === key), mesh = this.lod?.[0];
    if (!tile || !mesh) throw new Error(`Chybí původní LOD1 ${key}`);
    const instance = tile.ids[0], id = mesh.getGeometryIdAt(instance), size = mesh.getGeometryRangeAt(id)!;
    const count = lod.position.length / 3;
    // Velikost ověřit před jakoukoli změnou scény: větší LOD1 by potřebovala
    // samostatné kreslení nebo přesun bufferů celého města. Odmítnutí vrátí
    // worker k původní geometrii obou úrovní (WorldStream → iprApplied ok: false).
    if (count > size.reservedVertexCount || lod.index.length > size.reservedIndexCount) {
      throw new Error(`LOD1 ${key} z IPR se nevejde do rezervy dávky ` +
        `(${count}/${size.reservedVertexCount} vrcholů, ${lod.index.length}/${size.reservedIndexCount} indexů).`);
    }
    const visible = mesh.getVisibleAt(instance);
    const geometry = packLodPositions(this.dressed(lodGeometry(lod, true)));
    return () => {
      putLodBlock(mesh, geometry, undefined, id);
      tile.start = size.vertexStart;
      tile.count = count;
      this.showBlock(tile, visible, steps);
      if (next) this.installTile(key, next);
      return true;
    };
  }

  private showBlock(tile: LodTile, visible: boolean, steps: number): void {
    const batch = this.lod![0];
    const door = steps < 16 ? -steps : 0;
    if (batch.getVisibleAt(tile.ids[0]) !== visible) batch.setVisibleAt(tile.ids[0], visible);
    if (visible) paintDoor(batch.geometry, tile.start, tile.count, door);
  }

  private tileDist(tx: number, tz: number, cam: THREE.Vector3): number {
    const T = this.manifest.tileSize;
    const dx = Math.max(tx * T - cam.x, 0, cam.x - (tx + 1) * T);
    const dz = Math.max(tz * T - cam.z, 0, cam.z - (tz + 1) * T);
    return Math.hypot(dx, dz, Math.max(0, cam.y - 30));
  }

  /** Mezi dvěma cullingy kontrolujeme jen dlaždice v pásmu (+ přelet za 0,2 s).
   * Rezerva pouze sleduje vzdálenost, nezvětšuje kreslený překryv. */
  updateDoors(cam: THREE.Vector3): void {
    let fading = false;
    for (const a of this.activeDoors) {
      const t = this.tiles.get(a.key);
      // Stream mohl dlaždici mezitím uvolnit.
      const n = t?.meshes.length ? lodSteps(this.tileDist(t.tx, t.tz, cam), this.doorEnd, LOD_BAND.buildings) : 16;
      fading ||= n > 0 && n < 16;
      if (n === a.steps) continue;
      a.steps = n;
      if (t) for (const q of t.meshes) {
        q.visible = n < 16;
        q.material = n && q.visible ? this.fadingMaterial : this.material;
        if (q.visible) paintDoor(q.geometry, 0, q.geometry.attributes.position.count, n);
      }
      this.showBlock(a.tile, n > 0, n);
    }
    if (this.lod) this.lod[0].material = fading ? this.fadingLodMaterial : this.lodMaterial;
  }

  /** Úsporný dohled domů pro slabý stroj (stupeň režimu Auto): podrobné domy do 300 m a hrubší bloky
   * blíž. Přepíná se za běhu, nic se nestahuje ani nepřekládá; projeví se od dalšího `updateLod`. */
  economy = false;
  /** kolik bloků má `initLod`; úsporný dohled platí až s nimi, jinak by za 300 m chyběly domy bez bloku */
  private lodTotal = 0;

  /** LOD0 do maxDist, za prolnutím pás LOD1 a dál siluety LOD2 a LOD3 až k mlze. */
  updateLod(cam: THREE.Vector3, farDist = 3500, maxDist = Buildings.LOD0_DIST, drawDistance?: number, spectatorShare = 0, aboveGround = 0, fov = 60): void {
    let blockScale = this.lodScale;
    if (this.economy && this.lodTotal && this.lodTiles.length >= this.lodTotal) {
      maxDist = Math.min(maxDist, ECONOMY.detail);
      blockScale *= ECONOMY.blocks;
    }
    this.activeDoors.length = 0;
    this.doorEnd = maxDist;
    const near = new Map<string, number>();
    const flat: FlatBox[] = [];
    const roofs: RoofDetail[] = [];
    // Úzký záběr z protějšího břehu promítne mýtnici stejně velkou jako
    // běžný pohled zblízka. Ostatním fasádám zůstává původní dosah.
    const zoomRadius = fov < 60 ? Math.min(240, 90 * Math.tan(Math.PI/6) / Math.tan(fov*Math.PI/360)) : 90;
    const roofDist = this.kit ? Buildings.ULTRA_ROOF_DIST : Buildings.DETAIL_DIST;
    for (const [key, t] of this.tiles) {
      const d = this.tileDist(t.tx, t.tz, cam);
      const steps = this.coarseReady.has(key) && d < farDist ? lodSteps(d, maxDist, LOD_BAND.buildings) : d < maxDist ? 0 : 16;
      const vis = steps < 16;
      for (const m of t.meshes) {
        m.visible = vis;
        m.material = vis && steps ? this.fadingMaterial : this.material;
        if (vis) paintDoor(m.geometry, 0, m.geometry.attributes.position.count, steps);
      }
      if (t.vaults) t.vaults.visible = vis && t.vaults.geometry.boundingBox!.distanceToPoint(cam) < Buildings.VAULT_DIST;
      for (const d of t.details) {
        const close = vis && d.box.distanceToPoint(cam) < Buildings.DETAIL_DIST;
        let details = close;
        if (d.near?.fading.length) {
          d.near.cast = false;
          d.mesh.customDepthMaterial = undefined;
          if (!vis) { d.geo.drawRange.count = d.start; continue; }
          for (const r of d.near.fading) {
            const distance = Math.hypot(cam.x-r.x, cam.y-r.y, cam.z-r.z);
            if (distance >= zoomRadius) continue;
            details = true;
            const fade = lodSteps(distance, zoomRadius, zoomRadius / 4);
            // Všechna křídla sdílejí střed. Do 30 m běžný materiál nečte
            // lodDoor, proto lze stejným atributem vytratit jen stín.
            const shadow = r.shadowCount ? lodSteps(distance, 30, 8) : 16;
            if (shadow < 16) {
              d.near.cast = true;
              if (shadow) d.mesh.customDepthMaterial = fadingShadow;
            }
            paintDoor(d.geo, r.fade![0], r.fade![1], shadow < 16 ? shadow : Math.max(steps, fade));
            if (fade) d.mesh.material = this.fadingMaterial;
          }
        }
        const idx = d.geo.index!, swapped = vis && !!d.far?.select(cam, Buildings.DETAIL_DIST, idx.array as Uint32Array | Uint16Array, close);
        const picked = details && !!d.near?.select(cam, Buildings.DETAIL_DIST, idx.array, !!this.kit, zoomRadius, close) && d.near.count > 0;
        if (swapped || picked) {
          // vždy celý proměnný obsah: dřívější změna se do GPU nemusela dostat, když dlaždice nebyla v záběru
          idx.clearUpdateRanges();
          if (d.near?.count) idx.addUpdateRange(d.near.start, d.near.count);
          for (const [start, count] of d.far?.runs ?? []) idx.addUpdateRange(start, count);
          idx.needsUpdate = true;
        }
        if (!details || !d.near) { d.geo.drawRange.count = close ? Infinity : d.start; continue; }
        d.geo.drawRange.count = d.near.start + d.near.count;
      }
      if (vis) for (const q of t.flat) {
        if (q.sphere.distanceToPoint(cam) >= Buildings.DETAIL_DIST) continue;
        for (const b of q.items) if (cam.y >= b.y - 5 &&
          (b.x-cam.x)**2 + (b.y-cam.y)**2 + (b.z-cam.z)**2 < Buildings.DETAIL_DIST**2) flat.push(b);
      }
      if (vis) for (const q of t.roofs) {
        if (q.sphere.distanceToPoint(cam) >= roofDist) continue;
        for (const r of q.items) if ((r.x-cam.x)**2 + (r.y-cam.y)**2 + (r.z-cam.z)**2 < roofDist**2) roofs.push(r);
      }
      if (vis && t.meshes.length) near.set(key, steps);
    }
    this.flatBatch.update(flat, cam);
    this.roofBatch.update(roofs);
    if (this.kit || this.trim) this.updateTrim(cam);
    if (!this.lod) return;
    let n = 0, fading = false;
    this.lodCounts.fill(0);
    const distances = buildingBlockDistances(blockScale, maxDist, drawDistance, spectatorShare);
    const coarseFrom = coarseBlockDistance(distances[1], drawDistance, !!this.kit, aboveGround);
    for (const l of this.lodTiles) {
      const d = this.tileDist(l.tx, l.tz, cam);
      // úroveň podle vzdálenosti (LOD1 → LOD2 → LOD3); prázdná hrubší úroveň = dlaždice se nekreslí
      // dlaždice jen s drobnými domy nemá siluety: domy si nechá do původní vzdálenosti, jinak by zmizely celé
      const level = l.level = blockLevel(d, distances, l.ids[2].length ? coarseFrom : distances[1], l.level);
      const lv = Math.min(level, this.lod.length - 1);
      const steps = near.get(l.key) ?? 16;
      if (lv === 0 && l.ids[0] >= 0 && d < farDist && d > maxDist - LOD_BAND.buildings - 16 && d < maxDist + 16 && this.tiles.get(l.key)?.meshes.length)
        this.activeDoors.push({ key: l.key, id: l.ids[0], steps, tile: l });
      const hasLevel = lv === 0 ? l.ids[0] >= 0 : lv === 1 ? l.ids[1].length > 0 : l.ids[2].length > 0;
      const show = steps > 0 && d < farDist && hasLevel;
      fading ||= show && steps < 16;
      if (show) { n++; this.lodCounts[level]++; }
      for (let k = 0; k < this.lod.length; k++) {
        const vis = show && k === lv, m = this.lod[k];
        if (k === 0) this.showBlock(l, vis, steps);
        else {
          const ids = k === 1 ? l.ids[1] : l.ids[2];
          for (const id of ids) if (m.getVisibleAt(id) !== vis) m.setVisibleAt(id, vis);
        }
      }
    }
    this.lod[0].material = fading ? this.fadingLodMaterial : this.lodMaterial;
    this.lodVisible = n;
  }

  /** infos budov z načtených dlaždic v okolí bodu (obdélník ± r); bez přístřešků zastávek, které jako dům nestojí */
  infosNear(x: number, z: number, r: number): BuildingInfo[] {
    const T = this.manifest.tileSize;
    const out: BuildingInfo[] = [];
    const tx0 = Math.floor((x - r - 300) / T), tx1 = Math.floor((x + r + 300) / T);
    const tz0 = Math.floor((z - r - 300) / T), tz1 = Math.floor((z + r + 300) / T);
    for (let tz = tz0; tz <= tz1; tz++) for (let tx = tx0; tx <= tx1; tx++) {
      const t = this.tiles.get(`${tx},${tz}`);
      if (!t) continue;
      for (const info of t.infos) {
        const p = info.rec.p;
        if (Math.abs(p[0] - x) > r + 300 || Math.abs(p[1] - z) > r + 300) continue;
        out.push(info);
      }
    }
    return out;
  }

  get tileCount(): number { return this.tiles.size; }
  /** počet LOD1 dlaždic: načtené / právě viditelné */
  get lodRegions(): string { return `${this.lodTiles.length}/${this.lodVisible} (${this.lodCounts.join('/')})`; }
}
