import { gardenTerraces } from './castle/gardenDistance';
import { bankHeight, terraceHeight, bankPart, type BankPart } from './vysehradBank';
import { portalClipGlsl } from '../roads/portalClip';
import { stefanikClipmap, stefanikClipmapSteps, stefanikTerrainJoin } from './stefanikTerrainJoin';
import { Ahead, nextCentre } from './clipmapAhead';
import { tileKey } from '../data/worldCodec.mjs';
import { cutTexels, inStreetCut, STREET_CUT_GLSL } from './streetCut';
import { landingAt, plantingHeight, streetField, streetTops, wireField } from './streetLevels';
import { ClipmapView } from './clipmapView';
import { addGroundPatch } from './groundPatch';
import { husitskaCut } from './husitskaCut';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { applyContactShade, CAR_GRID, contactShade, WALL_ROW } from '../vehicles/contactShade';
import { applyLampLight } from './lampLight';
import { nightOnly, withNightVariant } from './nightVariant';
import { nightLawn } from './nightLawn';
import { patchGround, ultraGround } from './ultra/groundPatch';
import * as THREE from 'three';
import { TERRAIN_SNOW } from './groundTread';
import { ultraMode } from '../render/ultraMode';
import { loadLate } from '../core/loadLate';
import type { Grass } from './ultra/grass';
import type { TerrainData, AreaRec } from '../data/types';
import type { RiverMask } from './river';
import { pointInRing, mulberry32 } from '../core/util';
import { sampleHeight } from './heightfield';
import { CANAL_DEPTH, CANAL_GLSL, CANAL_SPAN, canalInset, inCanal, packCanal, type Canal } from './canal';
import { terrainSurface } from '../roads/roadGeometry';
import { blendedHeight, REGION_BLEND } from './regionHeight';
import { AREA_COLORS, TURF_FAR, TURF_LINEAR, TURF_NEAR, type Rect } from './groundPaint';
import { TURF_BASE } from './turfShade';
import { strossPavingMaskGlsl } from './strossPaving';
import { groundShadeGlsl } from './groundShade';
import { surfaceUniforms } from './surfaceWeather';
import { QUAY_FAR, QUAY_RANGE, QUAY_UNDER, quayAt, type QuayField } from './quayCut';
import { CHARLES_FOOT_MAX, CHARLES_WATER_CUT, charlesShoreFloor, footBox, footReachBox, footSegs, inCharlesFootCut, inCharlesWaterCut, nearCharlesFootWall, simplifyFootLine, type FootBox, type FootSeg } from './charlesFootCut';
import { inWallCut, wallBits, type WallCut } from './weirWalls';
import { inLockCut, lockCut, type LockSite } from './lockSites';
import type { GroundSeason } from './seasons';
import type { GreenGrid } from './greenCells';
import type { GroundTex } from './workerProtocol';
import { surfaceAtlasGlsl, surfaceAtlasTexture, SURFACE_MEAN_LINEAR } from './surfaceAtlas';
import { GROUND_MATERIAL, MATERIAL_EDGE_BIT, MATERIAL_GAP_SHIFT, MATERIAL_GAP_STEPS, MATERIAL_ID } from './groundMaterialMask';
import { WET_SURFACE_FACTOR } from '../city/surfaceWater';

/**
 * Terén: výšky z terrain.bin (CPU pro kolize) a GPU mesh typu „clipmap“: jedna statická síť soustředných
 * prstenců (10 m uprostřed, každý další prstenec 2× hrubší, do ~20 km), která se posouvá za kamerou po
 * 160 m. Výšky čte vertex shader z float textury, takže vrcholy vždy leží na uzlech 10m mřížky (žádné
 * „plavání“) a švy mezi prstenci se zacelují průměrem sousedů. Textura země = přehled celého města
 * (malovaný ve workeru) + detailní okno kolem hráče.
 */
/**
 * Kolik řádků textury px × px (RGBA) nahrát od řádku `row` s rozpočtem `budget` bajtů: nejméně 16 (aby nahrávání
 * postupovalo), nejvýš zbytek textury. Rozpočet podle rezervy snímku (#139) není násobek řádků, takže zbytek
 * může být pod 16 řádků a delší kus by přetekl data (WebKit: INVALID_OPERATION texSubImage2D).
 */
export function uploadRows(px: number, row: number, budget: number, bytesPerPixel = 4): number {
  return Math.min(px - row, Math.max(16, Math.floor(budget / (px * bytesPerPixel))));
}

/** výchozí rozpočet nahrávání textur terénu na snímek (bajty, 256 řádků textury 2048 px) */
export const TERRAIN_UPLOAD_BYTES = 2048 * 4 * 256;

/** Smíchov, Mánes a obě komory na Štvanici */
const LOCKS = 4;
/** úseky jižní paty Staroměstské mostecké věže a navazující zdi nájezdu */
const CHARLES_FOOT = CHARLES_FOOT_MAX;

export class Terrain {
  readonly mesh: THREE.Mesh;
  /** maska řeky s úseky hladiny mezi jezy (src/world/river.ts) */
  readonly water: RiverMask;
  private heightTex: THREE.DataTexture;
  private uniforms: Record<string, THREE.IUniform>;
  private roadTiles?: { size: number; ready: (key: string) => boolean; missing: (key: string) => boolean; raw: TerrainData };
  private portalCuts: number[][] = [];
  /** bitmapy pro mapy (přehled celého města a detailní okno) */
  overview: { bitmap: ImageBitmap; rect: Rect } | null = null;
  detail: { bitmap: ImageBitmap; rect: Rect; green?: GreenGrid } | null = null;
  /** spadané listí: množství 0–1, záhony, stáří listí 0–1 */
  get litter(): THREE.Vector3 { return this.uniforms.uLitter.value as THREE.Vector3; }
  static readonly WM_CELL = 4;
  static readonly SNAP = 160;

  constructor(readonly data: TerrainData, readonly bbox: Rect, river: RiverMask, maxAniso: number) {
    this.water = river;
    this.heightTex = new THREE.DataTexture(data.heights, data.nx, data.nz, THREE.RedFormat, THREE.FloatType);
    this.heightTex.minFilter = this.heightTex.magFilter = THREE.NearestFilter;
    this.heightTex.needsUpdate = true;
    const empty = this.empty;
    empty.colorSpace = THREE.SRGBColorSpace;
    empty.needsUpdate = true;
    this.uniforms = {
      uHeight: { value: this.heightTex },
      uGrid: { value: new THREE.Vector4(data.x0, data.z0, data.cell, 0) },
      uGridN: { value: new THREE.Vector2(data.nx, data.nz) },
      /** vzdálenost od líce nábřežní zdi a hladina (quayCut.ts); čte ho jen vertex shader */
      uQuay: { value: noQuay() },
      /** do jaké vzdálenosti od kamery řez platí (m) */
      uQuayFar: { value: QUAY_FAR },
      /** vnitřky plavebních komor (lockCut): střed a směr osy, půl délky, půl šířky a její růst po proudu */
      uLock: { value: Array.from({ length: LOCKS }, () => new THREE.Vector4()) },
      uLockHalf: { value: Array.from({ length: LOCKS }, () => new THREE.Vector3()) },
      /** Terén vynechaný u zdí v řece (wallCut): roh, krok a počty uzlů. Bity leží za mřížkou aut v uCarGrid, vlastní textura by v noci byla šestnáctá. */
      uWallAt: { value: new THREE.Vector3(0, 0, 1) },
      uWallN: { value: new THREE.Vector2() },
      // ulice v zářezu (streetCut.ts): bity leží za bity zdí
      uCutAt: { value: new THREE.Vector4() },
      uCutN: { value: new THREE.Vector2() },
      /** dál od kamery se silnice nekreslí a ulici zastupuje malovaný terén (m) */
      uCutFar: { value: 0 }, uRoadTiles: { value: new THREE.Vector4(0, 0, 1, 0) },
      uQuayRect: { value: new THREE.Vector4(0, 0, 1, 1) },
      /** jižní pata Staroměstské mostecké věže: úseky zdi, před nimiž se svah do Vltavy nekreslí */
      uFoot: { value: Array.from({ length: CHARLES_FOOT }, () => new THREE.Vector4()) },
      uFootN: { value: 0 },
      uFootBox: { value: new THREE.Vector4(0, 0, -1, -1) },
      uCenter: { value: new THREE.Vector2() },
      uScale: { value: 1 },
      uOverview: { value: empty },
      uOvRect: { value: new THREE.Vector4(bbox.minX, bbox.minZ, bbox.maxX - bbox.minX, bbox.maxZ - bbox.minZ) },
      uDetail: { value: empty },
      uMaterialMask: { value: empty },
      uDtRect: { value: new THREE.Vector4(0, 0, 1, 1) },
      uDetailOn: { value: 0 },
      // ---- okolí Prahy (low-detail, načte se líně při letu, viz Region.ts) ----
      uRegH: { value: this.empty },
      uRegGrid: { value: new THREE.Vector4(0, 0, 1, 0) },
      uRegN: { value: new THREE.Vector2(2, 2) },
      uRegionOn: { value: 0 },
      uRegTex: { value: this.empty },
      uRegRect: { value: new THREE.Vector4(0, 0, 1, 1) },
      uRegTexOn: { value: 0 },
      uNight: { value: 0 },
      // koryto Čertovky (canal.ts): uvnitř obrysu se terén nekreslí
      uCanalRect: { value: new THREE.Vector4(0, 0, 0, 0) },
      uSurfaceAtlas: { value: surfaceAtlasTexture() },
      uNoise: { value: noiseTexture() },
      uShadeK: surfaceUniforms.uShadeK,
      // období (seasons.ts): textura země je malovaná letní, barvu zeleně posouvá shader; mapy zůstávají letní
      uGrass: { value: new THREE.Vector3(1, 1, 1) },
      uWoodA: { value: new THREE.Vector3(0.08, 0.19, 0.04) },
      uWoodB: { value: new THREE.Vector3(0.08, 0.19, 0.04) },
      /** [spadané listí 0–1, záhony v květu 0–1, stáří listí 0–1] */
      uLitter: { value: new THREE.Vector3(0, 1, 0) },
      uBed: { value: new THREE.Color(AREA_COLORS.flowerbed) },
      /** spadané listí z dálky: průměrná barva, podíl na trávníku (v ostrůvku) a v lese */
      uLeaves: { value: new THREE.Vector3() },
      uLitterFar: { value: new THREE.Vector2() },
    };
    this.maxAniso = maxAniso;
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0, color: '#ffffff' });
    mat.defines = { ...mat.defines, PLAIN_DFG: '' }; // o texturu méně, jen v Ultra (cityLighting.ts)
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.uniforms);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>
uniform sampler2D uHeight; uniform vec4 uGrid; uniform vec2 uGridN; uniform vec2 uCenter; uniform float uScale;
attribute vec3 aMorph; varying vec3 vWPos; varying vec2 vNoisePos;
uniform sampler2D uQuay; uniform vec4 uQuayRect; varying vec2 vQuay;
uniform sampler2D uRegH; uniform vec4 uRegGrid; uniform vec2 uRegN; uniform float uRegionOn;
float rh(vec2 w){
  vec2 f = (w - uRegGrid.xy) / uRegGrid.z;
  vec2 i0 = clamp(floor(f), vec2(0.0), uRegN - 2.0);
  vec2 t = clamp(f - i0, 0.0, 1.0);
  ivec2 i = ivec2(i0);
  float a = texelFetch(uRegH, i, 0).r, b = texelFetch(uRegH, i + ivec2(1, 0), 0).r;
  float c = texelFetch(uRegH, i + ivec2(0, 1), 0).r, d = texelFetch(uRegH, i + ivec2(1, 1), 0).r;
  return mix(mix(a, b, t.x), mix(c, d, t.x), t.y);
}
float th(vec2 w){
  vec2 f = (w - uGrid.xy) / uGrid.z;
  ivec2 i = ivec2(clamp(floor(f + 0.5), vec2(0.0), uGridN - 1.0));
  float hc = texelFetch(uHeight, i, 0).r;
  if (uRegionOn < 0.5) return hc;
  vec2 e2 = min(f, uGridN - 1.0 - f) * uGrid.z;
  float wc = smoothstep(0.0, ${REGION_BLEND.toFixed(1)}, min(e2.x, e2.y));
  return wc >= 1.0 ? hc : mix(rh(w), hc, wc);
}`)
        .replace('#include <beginnormal_vertex>', `vec2 wxz = position.xz * uScale + uCenter;
float stp = aMorph.z * uScale;
float hL = th(wxz - vec2(stp, 0.0)), hR = th(wxz + vec2(stp, 0.0)), hD = th(wxz - vec2(0.0, stp)), hU = th(wxz + vec2(0.0, stp));
vec3 objectNormal = aMorph.z < 0.0 ? normal : normalize(vec3(hL - hR, 2.0 * stp, hD - hU));`)
        .replace('#include <begin_vertex>', `vec3 transformed = vec3(position.x * uScale, position.y, position.z * uScale);
vec2 mo = aMorph.xy * uScale;
float hh = (mo.x != 0.0 || mo.y != 0.0) ? 0.5 * (th(wxz + mo) + th(wxz - mo)) : th(wxz);
transformed.y = aMorph.z < 0.0 ? position.y : hh;`)
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvQuay = textureLod(uQuay, (vWPos.xz - uQuayRect.xy) / uQuayRect.zw, 0.0).rg;\nvNoisePos = vWPos.xz - floor(cameraPosition.xz / 1600.0) * 1600.0;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
#define TERRAIN_SURFACE_WET
float terrainWetClass = 0.0;
uniform float uQuayFar; varying vec2 vQuay;
uniform vec4 uLock[${LOCKS}]; uniform vec3 uLockHalf[${LOCKS}];
uniform vec4 uFoot[${CHARLES_FOOT}]; uniform int uFootN; uniform vec4 uFootBox;
uniform vec3 uWallAt; uniform vec2 uWallN;
bool inCharlesFoot(vec2 p, float y) {
  if (uFootN < 1 || y > 4.45) return false;
  if (p.x < uFootBox.x || p.y < uFootBox.y || p.x > uFootBox.z || p.y > uFootBox.w) return false;
  for (int i = 0; i < ${CHARLES_FOOT}; i++) {
    if (i >= uFootN) break;
    vec2 a = uFoot[i].xy, b = uFoot[i].zw, d = b - a, r = p - a;
    float l2 = dot(d, d), t = dot(r, d) / max(l2, 1e-6);
    if (t < -0.02 || t > 1.02) continue;
    vec2 q = a + d * t, n = vec2(-d.y, d.x);
    float side = dot(p - q, n) / max(length(d), 1e-6);
    if (side > 0.04 && side < 8.0) return true;
  }
  return false;
}
uvec4 cutTexel(int k) { return texelFetch(uCarGrid, ivec2(k & ${CAR_GRID - 1}, ${WALL_ROW} + k / ${CAR_GRID}), 0); }
${STREET_CUT_GLSL}
float wallBit(ivec2 c) {
  int k = c.y * int(uWallN.x) + c.x;
  uvec4 t = texelFetch(uCarGrid, ivec2((k >> 6) & ${CAR_GRID - 1}, ${WALL_ROW} + k / ${CAR_GRID * 64}), 0);
  return float((t[(k >> 4) & 3] >> uint(k & 15)) & 1u);
}
bool inLock(vec2 p) {
  vec2 w = (p - uWallAt.xy) / uWallAt.z, f = fract(w);
  ivec2 c = ivec2(floor(w));
  if (c.x >= 0 && c.y >= 0 && c.x < int(uWallN.x) - 1 && c.y < int(uWallN.y) - 1 &&
    mix(mix(wallBit(c), wallBit(c + ivec2(1, 0)), f.x), mix(wallBit(c + ivec2(0, 1)), wallBit(c + ivec2(1, 1)), f.x), f.y) > 0.5) return true;
  for (int i = 0; i < ${LOCKS}; i++) {
    vec2 d = p - uLock[i].xy, t = uLock[i].zw;
    float s = dot(d, t);
    if (abs(s) < uLockHalf[i].x && abs(d.y * t.x - d.x * t.y) < uLockHalf[i].y + uLockHalf[i].z * s) return true;
  }
  return false;
}
uniform sampler2D uOverview; uniform vec4 uOvRect; uniform sampler2D uDetail; uniform vec4 uDtRect; uniform float uDetailOn;
uniform sampler2D uRegTex; uniform vec4 uRegRect; uniform float uRegTexOn; uniform float uNight; uniform float uShadeK; uniform sampler2D uNoise; uniform sampler2D uMaterialMask;
uniform vec3 uGrass; uniform vec3 uWoodA; uniform vec3 uWoodB; uniform vec3 uLitter; uniform vec3 uBed; uniform vec3 uLeaves; uniform vec2 uLitterFar;
${CANAL_GLSL}
#define SEASON_GREEN
${TERRAIN_SNOW}
float seasonGreen = 0.0, seasonWood = 0.0, seasonTurf = 0.0;
varying vec3 vWPos; varying vec2 vNoisePos;
${strossPavingMaskGlsl}
${surfaceAtlasGlsl}
float h21(vec2 p){ p = fract(mod(p, 64.0)*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
int surfaceRawAt(ivec2 pixel) { return int(texelFetch(uMaterialMask, pixel, 0).r * 255.0 + 0.5); }
int surfaceIdAt(ivec2 pixel) { return surfaceRawAt(pixel) & ${MATERIAL_ID}; }
int groundMaterialAt(vec2 uv) {
  int stored = int(texture2D(uMaterialMask, uv).r * 255.0 + 0.5);
  if (stored < ${MATERIAL_EDGE_BIT}) return stored & ${MATERIAL_ID};

  ivec2 size = textureSize(uMaterialMask, 0);
  vec2 texel = uv * vec2(size) - 0.5;
  ivec2 a = clamp(ivec2(floor(texel)), ivec2(0), size - 1);
  ivec2 b = min(a + 1, size - 1);
  ivec4 raw = ivec4(surfaceRawAt(a), surfaceRawAt(ivec2(b.x, a.y)),
    surfaceRawAt(ivec2(a.x, b.y)), surfaceRawAt(b));
  // krajní bod patří z části sousednímu povrchu: hranice vede uvnitř bodu, ne po jeho kraji
  ivec4 ids = raw & ${MATERIAL_ID};
  vec4 share = 1.0 - vec4((raw >> ${MATERIAL_GAP_SHIFT}) & 7) / ${MATERIAL_GAP_STEPS}.0;
  vec2 f = fract(texel);
  vec4 weights = vec4((1.0 - f.x) * (1.0 - f.y), f.x * (1.0 - f.y), (1.0 - f.x) * f.y, f.x * f.y);
  int selected = stored & ${MATERIAL_ID};
  float best = dot(weights, mix(1.0 - share, share, vec4(equal(ids, ivec4(selected)))));
  for (int i = 0; i < 4; i++) {
    float vote = dot(weights, mix(1.0 - share, share, vec4(equal(ids, ivec4(ids[i])))));
    if (vote > best) { best = vote; selected = ids[i]; }
  }
  return selected;
}
`)
        // svah před lícem nábřežní zdi (quayCut.ts); terén se kreslí poslední, takže časný test hloubky zůstává
        .replace('#include <clipping_planes_fragment>', `if (distance(vWPos, cameraPosition) < uQuayFar && (vQuay.x < 0.0 && vWPos.y > vQuay.y - ${QUAY_UNDER} || inLock(vWPos.xz))) discard;
if (distance(vWPos.xz, cameraPosition.xz) < uCutFar && inStreetCut(vWPos.xz) && roadReady(vWPos.xz)) discard;
if (inCharlesFoot(vWPos.xz, vWPos.y)) discard;
#include <clipping_planes_fragment>`)
        .replace('#include <map_fragment>', `if (inCanalCut(vWPos.xz)) discard;
vec2 ouv = (vWPos.xz - uOvRect.xy) / uOvRect.zw;
vec4 gcol = texture2D(uOverview, ouv);
// Dokud se nahraje přehled, je v jeho slotu společná náhradní textura 1 × 1.
// Plochy dostanou tlumený tón dlažby a prudké svahy zelený tón podle již vykreslované výšky.
// Po nahrání přehledu rozhodují skutečné plochy, včetně zaplnění stínem v alfa kanálu.
if (textureSize(uOverview, 0).x == 1) {
  vec3 up = normalize(cross(dFdx(vWPos), dFdy(vWPos)));
  float slope = 1.0 - abs(up.y);
  // Hladina pod Staroměstským jezem je y = 0. Nízké svahy nábřeží ponech v barvě kamene.
  float woodland = smoothstep(0.003, 0.020, slope) * smoothstep(8.0, 20.0, vWPos.y);
  gcol.rgb = mix(vec3(0.24, 0.23, 0.21), vec3(0.10, 0.175, 0.068), woodland);
}
// okolí: textura krajinného pokryvu vně přehledové mapy města (prolnutí v pásu u jejího okraje)
float wo = 1.0;
float townLight = 0.0;
if (uRegTexOn > 0.5) {
  vec2 oe = min(ouv, 1.0 - ouv) * uOvRect.zw;
  wo = smoothstep(0.0, 350.0, min(oe.x, oe.y));
  if (wo < 1.0) {
    vec4 rc = texture2D(uRegTex, (vWPos.xz - uRegRect.xy) / uRegRect.zw);
    gcol = mix(rc, gcol, wo);
    // zástavba okolí v noci: rozptýlená světla (barva třídy „zástavba“ v textuře pokryvu)
    townLight = (1.0 - wo) * (1.0 - smoothstep(0.02, 0.06, distance(rc.rgb, vec3(0.371, 0.332, 0.279))));
  }
}
vec2 duv = (vWPos.xz - uDtRect.xy) / uDtRect.zw;
vec2 de = min(duv, 1.0 - duv);
float dw = uDetailOn * smoothstep(0.0, 0.06, min(de.x, de.y)) * wo;
// Rastr je při kolmém pohledu čitelný i po mipmapování. Z výšky přejdi v jeho
// masce na průměrný tón už načteného přehledu; ostatní plochy ponech beze změny.
float strossHeight = cameraPosition.y - vWPos.y;
if (dw > 0.0 && strossHeight > 90.0 && strossPavingAt(vWPos.xz)) dw *= 1.0 - smoothstep(90.0, 145.0, strossHeight);
if (dw > 0.0) gcol = mix(gcol, texture2D(uDetail, duv), dw);
// Posun o 1600 m = celý počet period ve všech čtyřech frekvencích; nemění fázi ani mipmapy.
// šum 3 oktáv (0,9 / 3,7 / 0,08 cyklu na metr) z předpočítané dlaždicové textury: 3 vzorky místo 12 hashů,
// mipmapy navíc tlumí třpyt na dálku (−0,5 ms GPU na UHD 630); kanály R, G, B = nezávislé mřížky, zeleň bere ty zbylé
vec3 nMid = texture2D(uNoise, vNoisePos*(0.9/${NOISE_CELLS}.0)).rgb, nFine = texture2D(uNoise, vNoisePos*(3.7/${NOISE_CELLS}.0)).rgb, nWide = texture2D(uNoise, vNoisePos*(0.08/${NOISE_CELLS}.0)).rgb;
// zeleň podle období: trávník násobkem, les (tmavší zelená textury korun) dvěma odstíny po skupinách stromů
vec3 gc = gcol.rgb;
// umělý trávník se s obdobím nemění, sníh na něm ale leží jako na trávě
seasonTurf = 1.0 - smoothstep(${TURF_NEAR}, ${TURF_FAR}, distance(gc, vec3(${TURF_LINEAR.map((v) => v.toFixed(4)).join(', ')})));
seasonGreen = clamp(min((gc.g - gc.r) * 20.0 - 0.4, (gc.g - gc.b) * 20.0 - 0.8), 0.0, 1.0);
if (seasonGreen > 0.0) {
  float wood = clamp(5.7 - gc.g * 20.0, 0.0, 1.0);
  seasonWood = wood * seasonGreen;
  vec3 wc = mix(uWoodA, uWoodB, clamp(nWide.r * 3.3 - 1.15, 0.0, 1.0)) * gc.g * 5.4;
  gc = mix(gc, mix(gc * uGrass, wc, wood), seasonGreen);
  if (uLitter.x > 0.0) {
    // spadané listí: v lese souvislé, na trávníku v ostrůvcích, než ho v zimě uklidí; jednotlivé listy jen zblízka, dál
    // průměrná barva a podíl spočítané předem (setSeason): z letadla je to polovina obrazu
    float camD = distance(vWPos, cameraPosition);
    if (camD < 90.0) {
      float spots = textureLod(uNoise, vNoisePos * (17.0/${NOISE_CELLS}.0), log2(max(1.0, 0.23 * camD * camD / max(0.3, cameraPosition.y - vWPos.y)))).r;
      float amt = uLitter.x * mix(smoothstep(0.35, 0.8, nWide.g) * 0.55 * (1.0 - 0.7 * uLitter.z), 0.8, wood) * seasonGreen;
      vec3 leaves = mix(mix(vec3(0.42, 0.27, 0.085), vec3(0.14, 0.095, 0.06), uLitter.z), mix(vec3(0.22, 0.12, 0.055), vec3(0.085, 0.06, 0.043), uLitter.z), nFine.r);
      gc = mix(gc, leaves, smoothstep(0.95 - amt * 0.75, 1.1 - amt * 0.75, spots + 0.28) * 0.85);
    } else gc = mix(gc, uLeaves, mix(uLitterFar.x * clamp(nWide.g * 2.2 - 0.77, 0.0, 1.0), uLitterFar.y, wood) * seasonGreen);
  }
}
// záhony: květy po skupinách, mimo sezónu holá zem
vec3 bd = gcol.rgb - uBed;
float bed = 1.0 - 160.0 * dot(bd, bd);
if (bed > 0.0) {
  vec3 flower = nMid.g < 0.42 ? vec3(0.62, 0.05, 0.07) : nMid.g < 0.56 ? vec3(0.8, 0.5, 0.06) : vec3(0.5, 0.2, 0.5);
  gc = mix(gc, mix(vec3(0.085, 0.06, 0.042), mix(vec3(0.1, 0.19, 0.05), flower, smoothstep(0.45, 0.6, nFine.b)), uLitter.y), min(1.0, bed * 1.5));
}
${gardenTerraces}
diffuseColor.rgb *= gc;
float dn = nMid.r*0.5 + nFine.g*0.3 + nWide.b*0.4;
// Diskrétní R8 maska má stejný výřez jako detailní barva. Nejdřív se vybere
// právě jeden materiál, teprve potom se jeho kresba utlumí k okraji detailu.
int materialId = dw > 0.0 ? groundMaterialAt(duv) : 0;
#ifndef USE_ENVMAP
${TURF_BASE}
#endif
float core = 1.0 - smoothstep(1100.0, 1400.0, length(vWPos.xz));
float paintedPath = materialId == ${GROUND_MATERIAL.path} ? 1.0 : 0.0;
bool shoulder = materialId == ${GROUND_MATERIAL.shoulder};
float sq = materialId == ${GROUND_MATERIAL.ground} || materialId == ${GROUND_MATERIAL.path} || shoulder ? core * dw : 0.0;
float taggedSetts = materialId == ${GROUND_MATERIAL.sett} ? dw : 0.0;
float taggedPaving = materialId == ${GROUND_MATERIAL.paving} ? dw : (shoulder ? (1.0 - core) * dw : 0.0);
float taggedMosaic = materialId == ${GROUND_MATERIAL.mosaic} ? dw : 0.0;
float taggedAsphalt = materialId == ${GROUND_MATERIAL.asphalt} ? dw : 0.0;
float taggedConcrete = materialId == ${GROUND_MATERIAL.concrete} ? dw : 0.0;
float taggedUnpaved = materialId == ${GROUND_MATERIAL.unpaved} ? dw : 0.0;
if (wetHere > 0.001) {
  terrainWetClass = sq * ${WET_SURFACE_FACTOR.granite.toFixed(2)}
    + taggedSetts * ${WET_SURFACE_FACTOR.cobble.toFixed(2)}
    + (taggedPaving + taggedMosaic) * ${WET_SURFACE_FACTOR.granite.toFixed(2)}
    + taggedAsphalt * ${WET_SURFACE_FACTOR.asphalt.toFixed(2)}
    + taggedConcrete * ${WET_SURFACE_FACTOR.concrete.toFixed(2)}
    + taggedUnpaved * ${WET_SURFACE_FACTOR.ballast.toFixed(2)};
}
// ostatní světlé plochy: jemná mřížka dlaždic
float lum = dot(diffuseColor.rgb, vec3(0.299,0.587,0.114));
vec2 cb = abs(fract(vWPos.xz*1.6)-0.5);
float cobble = smoothstep(0.42,0.5,max(cb.x,cb.y)) * step(0.55, lum) * step(diffuseColor.g, diffuseColor.r*1.08) * dw * (1.0 - max(sq, max(taggedPaving, max(taggedSetts, taggedMosaic))));
diffuseColor.rgb *= (0.82 + 0.3*dn) * (1.0 - cobble*0.18);
vec2 pixelWorld = fwidth(vWPos.xz);
float settMask = max(sq, taggedSetts);
if (settMask > 0.0) {
  // 18 × 14 cm staggered setts, on the same world phase as paved road meshes.
  // Fade individual joints once one stone covers fewer than about two screen pixels.
  vec2 stoneUv = vec2(vWPos.x / 0.18 + mod(floor(vWPos.z / 0.14), 2.0) * 0.5, vWPos.z / 0.14);
  vec2 stoneCell = floor(stoneUv), stoneFrac = fract(stoneUv), stoneFw = pixelWorld / vec2(0.18, 0.14);
  float joint = max(1.0 - smoothstep(0.035, 0.035 + stoneFw.x, min(stoneFrac.x, 1.0 - stoneFrac.x)),
                    1.0 - smoothstep(0.035, 0.035 + stoneFw.y, min(stoneFrac.y, 1.0 - stoneFrac.y)));
  // Širší filtr nesmí ztmavit celou řadu. Tón větších skupin zůstává i po splynutí spár.
  float width = max(stoneFw.x, stoneFw.y);
  joint *= 0.17 / max(0.17, 0.07 + width);
  float stoneDetail = 1.0 - smoothstep(0.28, 0.90, width);
  float stoneTone = 0.72 + 0.52 * h21(stoneCell);
  vec3 stoneBase = vec3(0.25, 0.24, 0.22);
  vec3 cobble = stoneBase * stoneTone * (1.0 - 0.42 * joint);
  vec3 grain = surfaceGrain(1.0, vWPos.xz, 2.0, ${SURFACE_MEAN_LINEAR.cobble}, 0.35);
  vec3 farTone = vec3(0.92 + 0.30 * (nFine.g - 0.5)) + vec3(0.17, 0.12, 0.06) * (nMid.r - 0.5);
  vec3 settColor = mix(stoneBase * farTone, cobble * grain, stoneDetail);
  diffuseColor.rgb = mix(diffuseColor.rgb, settColor, settMask);
}
if (taggedPaving > 0.0) {
  vec2 p = vec2(vWPos.x / 1.2 + mod(floor(vWPos.z / 0.6), 2.0) * 0.5, vWPos.z / 0.6);
  vec2 f = fract(p), fw = pixelWorld / vec2(1.2, 0.6);
  float joint = max(1.0 - smoothstep(0.005, 0.005 + fw.x, min(f.x, 1.0-f.x)),
                    1.0 - smoothstep(0.010, 0.010 + fw.y, min(f.y, 1.0-f.y)));
  float detail = 1.0 - smoothstep(0.35, 1.0, max(fw.x, fw.y));
  vec3 slabs = vec3(0.31, 0.30, 0.28) * (1.0 - 0.16 * joint * detail);
  slabs *= surfaceGrain(1.0, vWPos.xz, 2.0, ${SURFACE_MEAN_LINEAR.cobble}, 0.16 * detail);
  diffuseColor.rgb = mix(diffuseColor.rgb, slabs, taggedPaving);
}
if (taggedMosaic > 0.0) {
  // Drobné spáry a kresba rámu mají různé měřítko. Rám nesmí zmizet,
  // když jednotlivé šest centimetrů široké kameny klesnou pod rozlišení.
  vec2 stone = vWPos.xz / 0.06, frame = vWPos.xz / 0.72;
  float footprint = max(pixelWorld.x, pixelWorld.y);
  float nearGrain = 1.0 - smoothstep(0.5, 1.25, footprint / 0.06);
  float frameAA = footprint / 0.72;
  vec2 f = fract(frame), edge = min(f, 1.0 - f);
  float border = (1.0 - smoothstep(0.048, 0.048 + frameAA, min(edge.x, edge.y)))
    * (1.0 - smoothstep(0.32, 0.85, frameAA));
  vec2 cell = abs(fract(stone) - 0.5);
  float joint = smoothstep(0.43, 0.5, max(cell.x, cell.y));
  float tone = 1.0 + nearGrain * ((h21(floor(stone)) - 0.5) * 0.19 - joint * 0.22);
  vec3 grain = surfaceGrain(1.0, vWPos.xz, 2.0, ${SURFACE_MEAN_LINEAR.cobble}, 0.28);
  vec3 pattern = mix(vec3(0.34, 0.32, 0.29), vec3(0.23, 0.216, 0.20), border) * tone * grain;
  diffuseColor.rgb = mix(diffuseColor.rgb, pattern, taggedMosaic);
}
if (taggedAsphalt > 0.0) {
  float detail = 1.0 - smoothstep(0.10, 0.50, max(pixelWorld.x, pixelWorld.y) * 128.0);
  vec3 asphalt = vec3(0.16) * surfaceGrain(2.0, vWPos.xz, 4.0, ${SURFACE_MEAN_LINEAR.asphalt}, 0.48 * detail);
  diffuseColor.rgb = mix(diffuseColor.rgb, asphalt, taggedAsphalt);
}
if (taggedConcrete > 0.0) {
  vec2 p = vWPos.xz / 1.5, f = fract(p), fw = pixelWorld / 1.5;
  float joint = max(1.0 - smoothstep(0.02, 0.02 + fw.x, min(f.x, 1.0-f.x)),
                    1.0 - smoothstep(0.02, 0.02 + fw.y, min(f.y, 1.0-f.y)));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.31) * (1.0 - 0.18 * joint), taggedConcrete);
}
if (taggedUnpaved > 0.0) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.25, 0.20, 0.14) * (0.92 + 0.16 * dn), taggedUnpaved);
// Šedý konec ulice z mapy vyčnívá zpod pásu vozovky. V centru (jako v Ultra, groundShader.ts) dostane kostky, jinak by zůstal rozmazanou skvrnou.
if (materialId == ${GROUND_MATERIAL.none} && dw > 0.0 && core > 0.5 && vWPos.x < 620.0 && seasonGreen < 0.05 && gcol.r >= gcol.g * 0.97 && gcol.r - gcol.b < 0.12)
  diffuseColor.rgb *= surfaceGrain(1.0, vWPos.xz, 2.0, ${SURFACE_MEAN_LINEAR.cobble}, 0.78 * dw * (1.0 - smoothstep(0.08, 0.45, max(pixelWorld.x, pixelWorld.y))));
// Neutrální plocha bez značky povrchu mimo centrum: jemná kresba plochy bez vymyšlených spár.
if (materialId == ${GROUND_MATERIAL.ground} && dw > 0.0 && core < 1.0) {
  float chroma = max(gc.r, max(gc.g, gc.b)) - min(gc.r, min(gc.g, gc.b));
  float neutral = (1.0 - smoothstep(0.035, 0.095, chroma)) * (1.0 - seasonGreen);
  float near = 1.0 - smoothstep(0.035, 0.22, max(pixelWorld.x, pixelWorld.y));
  vec3 grain = surfaceGrain(2.0, vWPos.xz, 1.25, ${SURFACE_MEAN_LINEAR.asphalt}, 0.66 * near);
  // Z barevného atlasu vezmeme jen jas. Jeden násobek zachová poměr RGB povrchu.
  float luminance = dot(grain, vec3(0.2126, 0.7152, 0.0722));
  float tone = 1.0 + 0.14 * (nMid.r - 0.5) + 0.10 * (nFine.b - 0.5);
  diffuseColor.rgb *= mix(1.0, luminance * tone, (1.0 - core) * dw * neutral);
}
`)
        .replace('#include <color_fragment>', '#include <color_fragment>' + nightLawn('diffuseColor.rgb'))
        .replace('#include <aomap_fragment>', '#include <aomap_fragment>' + groundShadeGlsl('gcol.a'))
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>' + nightOnly(`if (townLight > 0.0 && uNight > 0.05) {
  // jednotlivá světla (body ~3 m v buňkách 11 m) a slabá záře
  vec2 cell = floor(vWPos.xz / 11.0);
  vec2 fr = fract(vWPos.xz / 11.0) - 0.5;
  float sp = step(0.72, h21(cell)) * (1.0 - smoothstep(0.08, 0.16, length(fr)));
  totalEmissiveRadiance += vec3(1.0, 0.74, 0.45) * townLight * uNight * (0.025 + sp * 0.8);
}`));
      patchGround(sh, 'terrain');
    };
    // 8 úrovní (do ~40 km) kvůli výhledu na okolí z letadla; bez okolí jsou vnější prstence za dohledem
    applyContactShade(mat, 'vWPos');
    applyLampLight(mat, 'ground');
    withNightVariant(mat);
    ultraGround(mat, () => this.mesh.geometry, () => this.mesh.parent);
    this.grid = buildClipmapGeometry(data.cell, 8);
    this.mesh = new THREE.Mesh(ClipmapView.wrap(this.grid), mat);
    this.mesh.onBeforeRender = (_r, _s, camera, geo) => this.view.before(geo, camera, this.uniforms.uCenter.value as THREE.Vector2, this.uniforms.uScale.value as number);
    this.mesh.onAfterRender = (_r, _s, _c, geo) => this.view.after(geo);
    // bez okolí se kreslí jen 6 vnitřních úrovní (~10 km, jako dřív); vnější až po setRegion
    this.applyDrawRange();
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    // kreslit až po ostatní neprůhledné geometrii: terén je vždy nejblíž kameře (střed sítě pod ní), takže by
    // šel první a budovy, silnice a stromy by ho pak překreslovaly; takhle jeho drahý fragment shader
    // (PBR, šum, dlažba, 2–3 textury) běží jen na viditelných pixelech (early-z), na UHD 630 −1 ms GPU v centru
    this.mesh.renderOrder = 1;
    this.mesh.name = 'terrain';
    ultraMode.register({
      name: 'tráva', part: 'grass',
      load: () => loadLate(() => import('./ultra/grass')),
      apply: ({ Grass }) => {
        this.grass = new Grass({ uniforms: this.uniforms, shade: (m) => this.shadeRoads(m), at: [new THREE.Vector2(), new THREE.Vector2()] }, (x, z) => this.heightAt(x, z), this.mesh.parent);
        this.mesh.parent?.add(this.grass.group);
      },
      remove: () => { this.grass?.dispose(); this.grass = null; },
    });
  }
  /** celá síť beze změn; kreslí se její obal s místem pro výběr podle záběru */
  private readonly grid: THREE.BufferGeometry;
  /** obal je nad nezměněnou `grid` */
  private onBase = false;
  readonly view = new ClipmapView();
  /** stébla kolem kamery, jen v Ultra */
  private grass: Grass | null = null;
  setPortalView(on:boolean):void {
    const mat=this.mesh.material as THREE.MeshStandardMaterial & { defines:Record<string,string> };
    if (('TUNNEL_CUT' in mat.defines)===on) return;
    if(on) mat.defines.TUNNEL_CUT=''; else delete mat.defines.TUNNEL_CUT;
    mat.needsUpdate=true;
  }

  /** Jen pro graf s ověřovaným tunelem; běžná distribuce má původní shader. */
  setPortalCuts(cuts: number[][]): void {
    this.portalCuts = cuts;
    if (!cuts.length) return;
    const mat = this.mesh.material as THREE.MeshStandardMaterial;
    const prev = mat.onBeforeCompile;
    const code = portalClipGlsl(cuts, 'vWPos.xz', 'vWPos.y');
    mat.onBeforeCompile = function(sh, r) {
      prev.call(this, sh, r);
      sh.fragmentShader = sh.fragmentShader.replace('void main() {', `void main() {${code}`);
    };
    mat.needsUpdate = true;
  }

  /** True where the portal shader removes DMR; used by automated ray checks as well as visual QA. */
  isPortalCut(x: number, z: number): boolean {
    for (const [ax, az, bx, bz, radius, start = 0, end = 0, , , , , shift = 0] of this.portalCuts) {
      const dx = bx - ax, dz = bz - az, length = Math.hypot(dx, dz);
      if (!length) continue;
      const rx = x - ax, rz = z - az, s = (rx * dx + rz * dz) / length;
      if (s >= -start && s <= length + end && Math.abs((rx * dz - rz * dx) / length - shift) < radius) return true;
    }
    return false;
  }

  // Záplata je součástí jediné sítě. Nikdy neupravovat CPU výšky pod mostem.
  private stefanik?: { base: THREE.BufferGeometry; join: THREE.BufferGeometry };
  private joinStreet?: TerrainData;
  private withBank: Partial<Record<string,THREE.BufferGeometry>> = {};
  private husitska?: ReturnType<typeof husitskaCut>;
  private husitskaJoins = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();
  // Jen v dosahu podrobných cest. Vzdálené prstence u mostu kvůli břehu nedělíme.
  private localJoin(join: THREE.BufferGeometry, x: number, z: number) {
    const scale = this.uniforms.uScale.value;
    const part = scale === 1 && Math.abs(x+1050) <= 800 && Math.abs(z-5040) <= 800
      ? 'strakonicka' : scale === 1 && Math.abs(x-5920) <= 800 && Math.abs(z-2880) <= 800
      ? 'prubezna' : scale === 1 && Math.abs(x-4544) <= 800 && Math.abs(z+1642) <= 800
      ? 'spojovaci' : scale === 1 && Math.abs(x-1020) <= 800 && Math.abs(z+2895) <= 800
      ? 'troja' : scale === 1 && x >= -1120 && x <= -160 && z >= -960 && z <= 160
      ? 'kosarek' : bankPart(x,z,scale);
    const vyton = scale === 1 && ((Math.abs(x+450) < 510 && Math.abs(z-2260) < 510) || (Math.abs(x+880) < 510 && Math.abs(z-2390) < 510));
    if (part || vyton) {
      const key = vyton ? 'vyton-' + part : part!;
      join = this.withBank[key] ??= stefanikTerrainJoin(this.data,this.joinStreet,part,vyton);
    }
    if (!this.husitska) return join;
    const known = this.husitskaJoins.get(join);
    if (known) return known;
    const joined = mergeGeometries([join, this.husitska.geometry]);
    if (!joined) throw new Error('Neslučitelné plochy terénu pod výhybkou.');
    joined.userData = { ...join.userData, husitska: true };
    this.husitskaJoins.set(join, joined);
    return joined;
  }

  installHusitskaCut(rails: Parameters<typeof husitskaCut>[0], deck: Parameters<typeof husitskaCut>[2]): void {
    if (!this.stefanik || this.husitska) return;
    this.husitska = husitskaCut(rails, (x, z) => this.drawnHeightAt(x, z), deck);
    if (!this.husitska) return;
    this.ahead.clear();
    this.moveStefanik(this.mesh.position.x, this.mesh.position.z);
  }
  private stefanikWires?: TerrainData;
  /** Výšky ulic u severního konce mostu jako čistá bilineární mřížka: na ní leží i dělí se trolej (tramOverhead.ts). */
  get stefanikGrid() { return this.stefanik ? this.stefanikWires ??= wireField(this.data, { minX: 200, minZ: -950, maxX: 560, maxZ: -820 }) : undefined; }

  /** výšky ulic, na které navazuje předmostí Štefánikova mostu */
  stefanikStreet(): TerrainData { return streetField(this.data, { minX: 280, minZ: -930, maxX: 490, maxZ: -570 }); }

  /** vrátí síť styku pro pásy silnic (ty leží na ulici, ne na zemi) */
  installStefanik(street = this.stefanikStreet()) {
    if (!this.stefanik) {
      const base = this.grid, old = this.mesh.geometry;
      this.joinStreet = street;
      const join = stefanikTerrainJoin(this.data, street);
      const { x, z } = this.mesh.position;
      this.mesh.geometry = ClipmapView.wrap(this.withCover(stefanikClipmap(base, this.localJoin(join, x, z), x, z, this.uniforms.uScale.value), base, x, z));
      old.dispose();
      this.stefanik = { base, join };
      this.applyDrawRange();
    }
    return stefanikTerrainJoin(street);
  }

  private cover: number[][][] | null = null;
  /** travnatý zásyp nad ústím tunelu (plochy z `letnaCoverFaces`), součást téže sítě: stejný povrch a žádný draw call navíc */
  setPortalCover(faces: number[][][]): void {
    this.cover = faces;
    this.ahead.clear();
    this.moveStefanik(this.mesh.position.x, this.mesh.position.z);
  }
  /** daleko od mostu je síť společná (`base`), tam zásyp není vidět */
  private withCover(geo: THREE.BufferGeometry, base: THREE.BufferGeometry, cx: number, cz: number): THREE.BufferGeometry {
    return this.cover && geo !== base ? addGroundPatch(geo, this.cover, cx, cz, this.uniforms.uScale.value) : geo;
  }

  private ahead = new Ahead<THREE.BufferGeometry>((geo) => {
    // Společná síť `base` drží Terrain; zahodit smí jen clipmapu nachystanou pro krok, který se nakonec nestal.
    if (geo !== this.stefanik?.base) geo.dispose();
  });
  private lastCam?: { x: number; z: number };
  /** kousek sítě pro krok, ke kterému se kamera blíží */
  private prepareStefanik(cam: THREE.Vector3): void {
    const last = this.lastCam;
    this.lastCam = { x: cam.x, z: cam.z };
    if (!this.stefanik || !last) return;
    const { x: cx, z: cz } = this.mesh.position;
    const next = nextCentre(cam.x, cam.z, cam.x - last.x, cam.z - last.z, cx, cz, Terrain.SNAP);
    if (!next) return;
    const { base, join } = this.stefanik, scale = this.uniforms.uScale.value;
    this.ahead.step(next.x + ',' + next.z + ',' + scale, () => this.gridSteps(base, join, next.x, next.z, scale));
  }
  private *gridSteps(base: THREE.BufferGeometry, join: THREE.BufferGeometry, x: number, z: number, scale: number) {
    const grid = yield* stefanikClipmapSteps(base, this.localJoin(join, x, z), x, z, scale);
    yield;
    return this.withCover(grid, base, x, z);
  }

  private moveStefanik(cx: number, cz: number) {
    if (!this.stefanik) return;
    const { base, join } = this.stefanik, old = this.mesh.geometry;
    const scale = this.uniforms.uScale.value;
    const prepared = this.ahead.take(cx + ',' + cz + ',' + scale);
    // Skok kamery nebo jiná škála: nachystaná síť patří k jinému středu a už se nepoužije.
    if (!prepared) this.ahead.clear();
    const grid = prepared
      ?? this.withCover(stefanikClipmap(base, this.localJoin(join, cx, cz), cx, cz, scale), base, cx, cz);
    // daleko od mostu je síť pořád stejná, nebalit a nenahrávat ji znovu
    if (grid !== base || !this.onBase) this.mesh.geometry = ClipmapView.wrap(grid);
    this.onBase = grid === base;
    this.applyDrawRange();
    if (old !== this.mesh.geometry) old.dispose();
  }

  private maxAniso: number;
  /** podklad, dokud worker nenamaluje texturu (#b4ad9f) */
  private empty = new THREE.DataTexture(new Uint8Array([180, 173, 159, 255]), 1, 1);

  /** kreslené úrovně clipmapy: 6 bez okolí (~10 km), 8 s okolím (setRegion) */
  private levels = 6;
  /** z výšky dvojnásobný krok sítě a o úroveň méně (stejný dosah, o čtvrtinu méně trojúhelníků) */
  private coarse = false;
  private applyDrawRange(): void {
    const end = this.mesh.geometry.userData.levelEnd as number[];
    this.mesh.geometry.setDrawRange(0, end[this.levels - 1 - (this.coarse ? 1 : 0)]);
  }

  /**
   * Hrubší síť z výšky (heightAboveGround = výška kamery nad terénem): nad 175 m dvojnásobný krok všech úrovní
   * a o jednu méně, pod 160 m zpět (hystereze). Silnice jako geometrie se nad y = 160 m nekreslí (RoadMeshes),
   * takže na hrubší síti nikdy nelevitují.
   */
  setViewHeight(heightAboveGround: number): void {
    const coarse = this.coarse ? heightAboveGround > 160 : heightAboveGround > 175;
    if (coarse === this.coarse) return;
    this.coarse = coarse;
    this.uniforms.uScale.value = coarse ? 2 : 1;
    if (this.stefanik) this.moveStefanik(this.mesh.position.x, this.mesh.position.z);
    else this.applyDrawRange();
  }

  /** Svahy po stranách Staroměstské mostecké věže; výšky v terrain.bin se nemění. */
  setCharlesFootCut(line: readonly (readonly [number, number])[], north: readonly (readonly [number, number])[] = []): void {
    // Mezi oběma zdmi leží věž. Spojnice přes průjezd nesmí vyříznout dlažbu.
    const simple = simplifyFootLine(line);
    const segsIn = [...footSegs(simple), ...footSegs(north)].slice(0, CHARLES_FOOT);
    const n = segsIn.length;
    const segs = this.uniforms.uFoot.value as THREE.Vector4[];
    for (let i = 0; i < CHARLES_FOOT; i++) {
      if (i < n) segs[i].set(segsIn[i][0], segsIn[i][1], segsIn[i][2], segsIn[i][3]);
      else segs[i].set(0, 0, 0, 0);
    }
    this.uniforms.uFootN.value = n;
    const box = n ? footBox([...simple, ...north]) : [0, 0, -1, -1] as const;
    (this.uniforms.uFootBox.value as THREE.Vector4).set(box[0], box[1], box[2], box[3]);
    this.charlesFoot = n ? { segs: segsIn, box, reach: footReachBox(segsIn, CHARLES_WATER_CUT) } : null;
  }

  /** Stejný ořez jako shader: svah před zdmi nájezdu se nekreslí. */
  inCharlesFoot(x: number, z: number, y = this.heightAt(x, z)): boolean {
    return this.charlesFoot ? inCharlesFootCut(x, z, y, this.charlesFoot.segs, this.charlesFoot.box) : false;
  }

  /** U ořezané paty lem hladiny sahá ke zdi, terén tam vodu nedrží. */
  charlesShoreFloorAt(x: number, z: number): number {
    const height = this.heightAt(x, z);
    return charlesShoreFloor(height, this.waterLevelAt(x, z), this.inCharlesFoot(x, z, height));
  }

  /** Trvalý ořez lemu používá konečnou mřížku města i před načtením dlaždice vozovek. */
  shoreSurfaceAt(x: number, z: number): number {
    if (this.canal && inCanal(this.canal, x, z)) return this.water.baseLevels[this.water.poolNear(x, z, 8)] - CANAL_DEPTH;
    const height = terraceHeight(x, z, bankHeight(x, z, sampleHeight(this.data, x, z)));
    const level = this.water.baseLevels[this.water.pool(x, z)];
    return charlesShoreFloor(height, level, this.inCharlesFoot(x, z, height));
  }

  /** Lem u zdí nájezdu cesty ani dům nestáhnou od paty. */
  keepCharlesShore(x: number, z: number): boolean {
    return this.charlesFoot ? nearCharlesFootWall(x, z, this.charlesFoot.segs, this.charlesFoot.box) : false;
  }

  /** Ořez i okolí buňky hloubky: svah se tam nekreslí, voda proto nesmí prosvítat. */
  charlesWaterCut(x: number, z: number): boolean {
    if (!this.charlesFoot) return false;
    const { segs, box, reach } = this.charlesFoot;
    if (x < reach[0] || z < reach[1] || x > reach[2] || z > reach[3]) return false;
    return inCharlesWaterCut(x, z, this.heightAt(x, z), segs, box, reach);
  }

  /** pole od nábřežních zdí: před jejich lícem se terén nad hladinou nekreslí (výšky pro kolize se nemění) */
  setQuays(f: QuayField): void {
    this.quays = f;
    // poloviční přesnost stačí (do 60 m po 3 cm) a jde lineárně filtrovat všude
    const half = Uint16Array.from(f.data, THREE.DataUtils.toHalfFloat);
    const t = new THREE.DataTexture(half, f.nx, f.nz, THREE.RGFormat, THREE.HalfFloatType);
    t.minFilter = t.magFilter = THREE.LinearFilter;
    t.needsUpdate = true;
    (this.uniforms.uQuay.value as THREE.Texture).dispose();
    this.uniforms.uQuay.value = t;
    (this.uniforms.uQuayRect.value as THREE.Vector4).set(f.x0 - f.cell / 2, f.z0 - f.cell / 2, f.nx * f.cell, f.nz * f.cell);
  }

  /** V úvodním panoramatu zdi přibývají s dlaždicemi a na okraji chybějí; místo mezery tam zůstává svah. */
  cutAtQuays(on: boolean): void { this.uniforms.uQuayFar.value = on ? QUAY_FAR : 0; }

  /** Podklad bez zářezu pro dobu, kdy worker ještě nedodal vozovku. */
  setRoadTiles(size: number, ready: (key: string) => boolean, missing = (key: string) => !ready(key)): void {
    this.roadTiles = { size, ready, missing, raw: { ...this.data, cut: undefined } };
  }

  /** Dosah vozovek je kratší než strana dlaždice. Každý soused se může načíst samostatně. */
  cutUnderRoads(cam: THREE.Vector3, far: number): void {
    const tiles = this.roadTiles;
    let mask = 0;
    if (tiles && far) {
      const { size, ready } = tiles, tx = Math.floor(cam.x / size) - 1, tz = Math.floor(cam.z / size) - 1;
      for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++)
        if (ready(tileKey(tx + i, tz + j))) mask |= 1 << (3 * j + i);
      this.uniforms.uRoadTiles.value.set(tx, tz, size, mask);
    }
    this.uniforms.uCutFar.value = mask ? far : 0;
  }

  private groundGrid(x: number, z: number): TerrainData {
    const t = this.roadTiles;
    return t && this.data.cut && inStreetCut(this.data.cut, x, z) && t.missing(tileKey(Math.floor(x / t.size), Math.floor(z / t.size)))
      ? t.raw : this.data;
  }

  private tops?: ReturnType<typeof streetTops>;
  /** výška ulice pod cestou `id` (OSM), která na nábřeží neleží na zemi */
  streetTop(id: number, x: number, z: number): number | undefined { return (this.tops ??= streetTops(this.data))(id, x, z); }
  /** Zem pod koncem mostu: kde most navazuje na ulici ve vlastní výšce, je to ona (bez 0,15 m tloušťky desky), jinde terén. */
  bankAt(x: number, z: number, reach?: number): number { const y = landingAt(x, z, reach); return y === undefined ? this.heightAt(x, z) : y - 0.15; }
  /** výška, na které v dlaždici stojí stromy: stejný výpočet jako při sázení ve workeru */
  plantedAt(roads: Parameters<typeof plantingHeight>[1], rect: Rect): (x: number, z: number) => number { return plantingHeight(this.data, roads, rect, (x, z) => this.heightAt(x, z)); }
  private walls: WallCut | null = null;
  /** u zdí v řece se terén nekreslí, svah od uzlu pod zdí trčel z vody */
  setWalls(f: WallCut | null): void {
    const walls = f ? wallBits(f) : new Uint16Array(0), cut = this.data.cut, from = Math.ceil(walls.length / 4);
    if (cut) {
      const { data, bitsAt } = cutTexels(cut), all = new Uint16Array(from * 4 + data.length);
      all.set(walls); all.set(data, from * 4);
      contactShade.append(all);
      this.uniforms.uCutAt.value.set(cut.x0, cut.z0, from, from + bitsAt);
      this.uniforms.uCutN.value.set(cut.bx, cut.bz);
    } else if (f) contactShade.append(walls);
    if (!f) return;
    this.walls = f;
    this.uniforms.uWallAt.value.set(f.x0, f.z0, f.cell);
    this.uniforms.uWallN.value.set(f.nx, f.nz);
  }

  private locks: ReturnType<typeof lockCut>[] = [];
  /** v plavebních komorách se terén nekreslí: mřížka po 10 m v nich dělala kužely u stěn a vrat */
  setLocks(sites: readonly LockSite[]): void {
    this.locks = sites.slice(0, LOCKS).map(lockCut);
    this.locks.forEach(({ axis, half }, i) => { (this.uniforms.uLock.value as THREE.Vector4[])[i].set(...axis); (this.uniforms.uLockHalf.value as THREE.Vector3[])[i].set(...half); });
  }

  private quays: QuayField | null = null;
  private charlesFoot: { segs: FootSeg[]; box: FootBox; reach: FootBox } | null = null;
  /** vzdálenost od řezu za lícem zdi; záporná = svah se nekreslí a voda tu nesmí být průhledná */
  quayAt(x: number, z: number): number {
    if (this.locks.some((l) => inLockCut(l, x, z)) || (this.walls && inWallCut(this.walls, x, z))) return -1;
    return this.quays ? quayAt(this.quays, x, z) : QUAY_RANGE;
  }

  /** posune síť terénu za kamerou (po SNAP metrech) */
  follow(cam: THREE.Vector3): void {
    const S = Terrain.SNAP;
    const cx = Math.round(cam.x / S) * S, cz = Math.round(cam.z / S) * S;
    if (this.mesh.position.x !== cx || this.mesh.position.z !== cz) this.moveStefanik(cx, cz);
    else this.prepareStefanik(cam);
    (this.uniforms.uCenter.value as THREE.Vector2).set(cx, cz);
    this.mesh.position.set(cx, 0, cz);
    this.grass?.update(cam, this.detail);
  }

  // ---------- textury země: postupný upload po pruzích (bez záseků), dvojitý buffer ----------
  private texCache = new Map<number, THREE.WebGLRenderTarget[]>();
  private uploads: { target: THREE.WebGLRenderTarget; data: Uint8Array; px: number; row: number; channels: 1 | 4; done: () => void }[] = [];
  /** dílky přehledové textury; nahrávají se, jen když nečeká nic jiného */
  private patches: { target: THREE.WebGLRenderTarget; data: Uint8Array; px: number; row: number; channels: 4; x: number; y: number; last: boolean }[] = [];

  /** prázdná sRGB textura px × px s mipmapami (paměť na GPU alokuje three.js, data nahráváme sami) */
  private stripTexture(px: number, slot: number, channels: 1 | 4 = 4): THREE.WebGLRenderTarget {
    let pair = this.texCache.get(px);
    if (!pair) { pair = []; this.texCache.set(px, pair); }
    if (!pair[slot]) {
      pair[slot] = new THREE.WebGLRenderTarget(px, px, {
        colorSpace: channels === 1 ? THREE.NoColorSpace : THREE.SRGBColorSpace,
        format: channels === 1 ? THREE.RedFormat : THREE.RGBAFormat,
        depthBuffer: false, generateMipmaps: false,
        minFilter: channels === 1 ? THREE.NearestFilter : THREE.LinearMipmapLinearFilter,
        magFilter: channels === 1 ? THREE.NearestFilter : THREE.LinearFilter,
        anisotropy: channels === 1 ? 1 : (slot === 2 ? Math.min(4, this.maxAniso) : this.maxAniso),
      });
    }
    return pair[slot];
  }

  /** Před prvním dílčím zápisem vyplnit celou úroveň 0, ne až líně uprostřed uploadu.
   * Mipy z ní vzniknou až při dokončení. Při zápisu celé první úrovně clear není potřeba. */
  private initStrip(renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget, partial: boolean): WebGLTexture {
    const props = renderer.properties.get(target.texture) as { __webglTexture?: WebGLTexture };
    if (!props.__webglTexture) {
      if (partial) {
        const previous = renderer.getRenderTarget();
        renderer.setRenderTarget(target);
        renderer.clearColor();
        renderer.setRenderTarget(previous);
      } else renderer.initRenderTarget(target);
    }
    return props.__webglTexture!;
  }

  /**
   * Paměť textury krajinného pokryvu okolí předem (při načítání): Firefox nově alokovanou texturu WebGL vyplní nulami
   * a u 4096² s mipmapami (~85 MB) to při prvním vzletu zastavilo hru na 55–70 ms (#139). `px` = REGION_TEX.
   */
  preallocRegionTexture(renderer: THREE.WebGLRenderer, px: number): void {
    const gl = renderer.getContext();
    const tex = this.initStrip(renderer, this.stripTexture(px, 2), true);
    renderer.state.bindTexture(gl.TEXTURE_2D, tex);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  /** nahraje část čekajících pruhů textur (volá Game každý snímek); maxRows = řádků 2048px textury */
  pumpUploads(renderer: THREE.WebGLRenderer, budgetBytes = TERRAIN_UPLOAD_BYTES): void {
    const gl = renderer.getContext() as WebGL2RenderingContext;
    let budget = budgetBytes;
    while ((this.uploads.length || this.patches.length) && budget > 0) {
      const patch = this.uploads.length ? undefined : this.patches[0], u = patch ?? this.uploads[0];
      const rows = uploadRows(u.px, u.row, budget, u.channels);
      const glTex = this.initStrip(renderer, u.target, rows < u.px);
      renderer.state.bindTexture(gl.TEXTURE_2D, glTex);
      renderer.state.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      renderer.state.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      renderer.state.pixelStorei(gl.UNPACK_ALIGNMENT, u.channels);
      renderer.state.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
      renderer.state.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
      renderer.state.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
      const rowBytes = u.px * u.channels;
      const format = u.channels === 1 ? gl.RED : gl.RGBA;
      gl.texSubImage2D(gl.TEXTURE_2D, 0, patch?.x ?? 0, (patch?.y ?? 0) + u.row, u.px, rows, format, gl.UNSIGNED_BYTE, u.data.subarray(u.row * rowBytes, (u.row + rows) * rowBytes));
      u.row += rows;
      budget -= rows * rowBytes;
      if (u.row >= u.px) {
        if (u.channels === 4 && patch?.last !== false) gl.generateMipmap(gl.TEXTURE_2D);
        if (patch) this.patches.shift();
        else this.uploads.shift()!.done();
      }
    }
  }

  private queueUpload(bytes: ArrayBuffer, px: number, slot: number, done: (t: THREE.Texture) => void, channels: 1 | 4 = 4): void {
    const target = this.stripTexture(px, slot, channels);
    this.uploads = this.uploads.filter((u) => u.target !== target);
    this.uploads.push({ target, data: new Uint8Array(bytes), px, row: 0, channels, done: () => done(target.texture) });
  }

  /** vlastní místo v `texCache`: přehled ve 2048 px by jinak psal do textury detailu okolí */
  private static readonly OVERVIEW_SLOT = 5;

  setOverview(tex: GroundTex, rect: Rect): void {
    this.overviewPx = tex.px;
    this.queueUpload(tex.rgba, tex.px, Terrain.OVERVIEW_SLOT, (t) => {
      this.uniforms.uOverview.value = t;
      (this.uniforms.uOvRect.value as THREE.Vector4).set(rect.minX, rect.minZ, rect.maxX - rect.minX, rect.maxZ - rect.minZ);
    });
    this.overview?.bitmap.close();
    this.overview = { bitmap: tex.map, rect };
  }

  /** domaluje čtverec přehledu od bodu [x, y]; mipmapy se přepočtou až po posledním */
  patchOverview({ rgba, px, x, y, last }: { rgba: ArrayBuffer; px: number; x: number; y: number; last: boolean }): void {
    this.patches.push({ target: this.stripTexture(this.overviewPx, Terrain.OVERVIEW_SLOT), data: new Uint8Array(rgba), px, row: 0, channels: 4, x, y, last });
  }
  private overviewPx = 0;

  private detailSlot = 0;
  /** nová detailní textura se nahrává do zadního bufferu a po dokončení se prohodí */
  setDetail(tex: GroundTex, rect: Rect, onShown?: () => void): void {
    const slot = this.detailSlot ^ 1;
    this.queueUpload(tex.rgba, tex.px, slot, (color) => {
      const show = (materials: THREE.Texture) => {
        this.detailSlot = slot;
        this.uniforms.uDetail.value = color;
        this.uniforms.uMaterialMask.value = materials;
        (this.uniforms.uDtRect.value as THREE.Vector4).set(rect.minX, rect.minZ, rect.maxX - rect.minX, rect.maxZ - rect.minZ);
        this.uniforms.uDetailOn.value = 1;
        this.detail?.bitmap.close();
        this.detail = { bitmap: tex.map, rect, ...(tex.green ? { green: { bits: new Uint8Array(tex.green.bits), px: tex.green.px } } : {}) };
        onShown?.();
      };
      if (tex.materials) this.queueUpload(tex.materials, tex.px, slot + 3, show, 1);
      else show(this.empty);
    });
  }

  /** přehled s dodatečně nahranými zahradami je celý na GPU */
  get patching(): boolean { return this.patches.length > 0; }
  get uploading(): boolean { return this.uploads.length > 0; }

  /** V korytě Čertovky vyřízne terén; dno a zdi kreslí canalMesh.ts. */
  setCanal(canal: Canal): void {
    const { x0, z0, nx, nz } = canal.mask, noise = this.uniforms.uNoise.value as THREE.DataTexture;
    packCanal(canal.mask, noise.image.data as Uint8Array);
    noise.needsUpdate = true;
    (this.uniforms.uCanalRect.value as THREE.Vector4).set(x0, z0, nx - 1, nz - 1);
    this.canal = canal;
  }
  private canal: Canal | null = null;

  /** Dno pod hladinou pro barvu vody: v korytě Čertovky a těsně za jeho obrysem dno, ne vysoký břeh. */
  floorAt(x: number, z: number): number {
    return this.canal && canalInset(this.canal, x, z) > -CANAL_SPAN + 0.05 ? this.waterLevelNear(x, z) - CANAL_DEPTH : this.heightAt(x, z);
  }

  heightAt(x: number, z: number): number {
    if (this.canal && inCanal(this.canal, x, z)) return this.waterLevelNear(x, z) - CANAL_DEPTH;
    const cut = this.husitska?.heightAt(x, z);
    if (cut !== undefined) return cut;
    const grid = this.groundGrid(x, z);
    if (grid !== this.data) return terraceHeight(x,z,bankHeight(x, z, terrainSurface(grid, x, z)));
    return terraceHeight(x,z,bankHeight(x, z, this.region ? blendedHeight(this.data, this.region, x, z) : sampleHeight(this.data, x, z)));
  }

  /** Terén, jak ho kreslí GPU poblíž kamery (trojúhelníky mřížky), pokud v bodě platí `ground` z kolizí; jinak null. V korytě Čertovky je síť vyříznutá, platí dno z kolizí. */
  drawnAt(x: number, z: number, ground: number): number | null {
    if (this.canal && inCanal(this.canal, x, z)) return null;
    const cut = this.husitska?.heightAt(x, z);
    if (cut !== undefined) return Math.abs(cut - ground) < 1e-3 ? cut : null;
    if (this.groundGrid(x, z) !== this.data) return Math.abs(this.heightAt(x, z) - ground) < 1e-3 ? ground : null;
    return Math.abs(this.heightAt(x, z) - ground) < 1e-3 ? ground + terraceHeight(x,z,bankHeight(x, z, terrainSurface(this.data, x, z))) - terraceHeight(x,z,bankHeight(x, z, sampleHeight(this.data, x, z))) : null;
  }
  /** výška kreslených trojúhelníků v městské mřížce; od plynulé `heightAt` se mezi vzorky liší o centimetry až desítky centimetrů */
  drawnHeightAt(x: number, z: number): number {
    if (this.canal && inCanal(this.canal, x, z)) return this.heightAt(x, z);
    return this.husitska?.heightAt(x, z) ?? terraceHeight(x,z,bankHeight(x, z, terrainSurface(this.groundGrid(x, z), x, z)));
  }

  // ---------- okolí Prahy (Region.ts) ----------
  /** výšky okolí (null = nenačteno) */
  region: TerrainData | null = null;

  /** výšky okolí: od teď je používá shader (mimo městskou mřížku) i heightAt / kolize */
  setRegion(r: TerrainData): void {
    this.region = r;
    const tex = new THREE.DataTexture(r.heights, r.nx, r.nz, THREE.RedFormat, THREE.FloatType);
    tex.minFilter = tex.magFilter = THREE.NearestFilter;
    tex.needsUpdate = true;
    this.uniforms.uRegH.value = tex;
    (this.uniforms.uRegGrid.value as THREE.Vector4).set(r.x0, r.z0, r.cell, 0);
    (this.uniforms.uRegN.value as THREE.Vector2).set(r.nx, r.nz);
    this.uniforms.uRegionOn.value = 1;
    this.levels = 8;
    this.applyDrawRange();
  }

  /** textura krajinného pokryvu okolí (nahrává se po pruzích jako ostatní textury země) */
  setRegionTexture(tex: GroundTex, rect: Rect): void {
    this.queueUpload(tex.rgba, tex.px, 2, (t) => {
      this.uniforms.uRegTex.value = t;
      (this.uniforms.uRegRect.value as THREE.Vector4).set(rect.minX, rect.minZ, rect.maxX - rect.minX, rect.maxZ - rect.minZ);
      this.uniforms.uRegTexOn.value = 1;
    });
    this.regionMap = { bitmap: tex.map, rect };
  }
  regionMap: { bitmap: ImageBitmap; rect: Rect } | null = null;

  /** silnice kreslené nad terénem: stejné zastínění zástavbou jako zem vedle nich (stačí ve vrcholech, mění se po metrech) */
  shadeRoads(mat: THREE.MeshStandardMaterial): void {
    const prev = mat.onBeforeCompile;
    mat.onBeforeCompile = (sh, r) => {
      prev.call(mat, sh, r);
      for (const k of ['uOverview', 'uOvRect', 'uDetail', 'uDtRect', 'uDetailOn']) sh.uniforms[k] = this.uniforms[k];
      sh.uniforms.uShadeK = surfaceUniforms.uShadeK;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D uOverview; uniform vec4 uOvRect; uniform sampler2D uDetail; uniform vec4 uDtRect; uniform float uDetailOn; varying float vOpen;')
        .replace('#include <project_vertex>', `#include <project_vertex>
vec2 swp = (modelMatrix * vec4(transformed, 1.0)).xz, sdu = (swp - uDtRect.xy) / uDtRect.zw, sde = min(sdu, 1.0 - sdu);
vOpen = mix(textureLod(uOverview, (swp - uOvRect.xy) / uOvRect.zw, 0.0).a, textureLod(uDetail, sdu, 1.0).a, uDetailOn * smoothstep(0.0, 0.06, min(sde.x, sde.y)));`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vOpen; uniform float uShadeK;')
        .replace('#include <aomap_fragment>', '#include <aomap_fragment>' + groundShadeGlsl('vOpen'));
    };
  }

  /** barva zeleně, spadané listí a záhony podle data (seasons.ts) */
  setSeason(s: GroundSeason): void {
    (this.uniforms.uGrass.value as THREE.Vector3).set(...s.grass);
    surfaceUniforms.uTurf.value.set(...s.grass);
    (this.uniforms.uWoodA.value as THREE.Vector3).set(...s.woodA);
    (this.uniforms.uWoodB.value as THREE.Vector3).set(...s.woodB);
    (this.uniforms.uLitter.value as THREE.Vector3).set(s.litter, s.beds, s.litterAge);
    const mix = THREE.MathUtils.lerp, age = s.litterAge, share = (amt: number) => 0.85 * THREE.MathUtils.smoothstep(0.78, 0.95 - amt * 0.75, 1.1 - amt * 0.75);
    (this.uniforms.uLeaves.value as THREE.Vector3).set(mix(0.32, 0.112, age), mix(0.195, 0.078, age), mix(0.07, 0.051, age));
    (this.uniforms.uLitterFar.value as THREE.Vector2).set(share(s.litter * 0.55 * (1 - 0.7 * age)), share(s.litter * 0.8));
  }

  /** 0 = den, 1 = noc (světla zástavby v okolí) */
  setNight(n: number): void { this.uniforms.uNight.value = n; }

  isWater(x: number, z: number): boolean { return this.water.isWater(x, z); }

  /** hladina řeky v bodě (úsek mezi jezy nebo komora, m nad y = 0); mimo řeku 0 */
  waterLevelAt(x: number, z: number): number { return this.water.levelAt(x, z); }

  /** hladina nejbližší řeky do r buněk masky (4 m) – přístaviště, mosty, břehy; nic poblíž → 0 */
  waterLevelNear(x: number, z: number, r = 8): number { return this.water.levels[this.water.poolNear(x, z, r)]; }

  /** nadmořská výška y = 0 (hladina pod Staroměstským jezem) */
  get waterLevelAsl(): number { return this.data.waterLevelAsl; }
}

/** buněk mřížky šumu na periodu textury (perioda 0,9 cyklu/m oktávy ≈ 36 m) */
const NOISE_CELLS = 32;

/**
 * Dlaždicový value noise (stejný jako dřívější vnoise v shaderu: hladká interpolace smoothstep mezi náhodnými
 * hodnotami v uzlech mřížky), 8 px na buňku, perioda NOISE_CELLS buněk; R, G, B = tři nezávislé mřížky,
 * alfa je volná (setCanal do ní uloží masku koryta Čertovky).
 */
export function noiseData(cells = NOISE_CELLS, pxPerCell = 8, seed = 1337): Uint8Array {
  const rnd = mulberry32(seed);
  const lattice = [0, 1, 2].map(() => Float32Array.from({ length: cells * cells }, () => rnd()));
  const px = cells * pxPerCell;
  const out = new Uint8Array(px * px * 4);
  const s = (t: number) => t * t * (3 - 2 * t);
  for (let y = 0; y < px; y++) for (let x = 0; x < px; x++) {
    const fx = x / pxPerCell, fy = y / pxPerCell;
    const ix = Math.floor(fx), iy = Math.floor(fy);
    const tx = s(fx - ix), ty = s(fy - iy);
    const x1 = (ix + 1) % cells, y1 = (iy + 1) % cells;
    const o = (y * px + x) * 4;
    for (let c = 0; c < 3; c++) {
      const L = lattice[c];
      const a = L[iy * cells + ix], b = L[iy * cells + x1], cc = L[y1 * cells + ix], d = L[y1 * cells + x1];
      out[o + c] = Math.round(255 * ((a + (b - a) * tx) * (1 - ty) + (cc + (d - cc) * tx) * ty));
    }
    out[o + 3] = 255;
  }
  return out;
}

function noQuay(): THREE.DataTexture {
  const t = new THREE.DataTexture(new Uint16Array([THREE.DataUtils.toHalfFloat(QUAY_RANGE), 0]), 1, 1, THREE.RGFormat, THREE.HalfFloatType);
  t.needsUpdate = true;
  return t;
}

function noiseTexture(): THREE.DataTexture {
  const px = NOISE_CELLS * 8;
  const t = new THREE.DataTexture(noiseData(), px, px, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/**
 * Statická síť clipmapy kolem (0, 0): úroveň 0 je čtverec ±R0 s krokem `cell`, úroveň k prstenec mezi
 * ±R0·2^(k−1) a ±R0·2^k s krokem cell·2^k. Atribut aMorph: (dx, dz) souseda pro vrcholy na vnějším okraji
 * úrovně v lichých pozicích (výška = průměr sousedů → bez trhlin), z = krok úrovně (pro normály).
 */
export function buildClipmapGeometry(cell: number, levels = 6, half = 32): THREE.BufferGeometry {
  const pos: number[] = [], morph: number[] = [], idx: number[] = [];
  const vmap = new Map<string, number>();
  const levelEnd: number[] = [];
  for (let L = 0; L < levels; L++) {
    const s = cell * 2 ** L;
    const inner = L === 0 ? -1 : half / 2; // vnitřní díra (v buňkách úrovně)
    const vert = (i: number, j: number): number => {
      const key = `${L},${i},${j}`;
      let v = vmap.get(key);
      if (v !== undefined) return v;
      v = pos.length / 3;
      vmap.set(key, v);
      pos.push(i * s, 0, j * s);
      // vnější okraj úrovně: liché pozice se zprůměrují se sousedy (hrubší úroveň má jen sudé)
      let mx = 0, mz = 0;
      if (L < levels - 1) {
        if ((Math.abs(i) === half) && (j & 1)) mz = s;
        else if ((Math.abs(j) === half) && (i & 1)) mx = s;
      }
      morph.push(mx, mz, s);
      return v;
    };
    for (let j = -half; j < half; j++) for (let i = -half; i < half; i++) {
      if (inner >= 0 && i >= -inner && i < inner && j >= -inner && j < inner) continue;
      const a = vert(i, j), b = vert(i + 1, j), c = vert(i + 1, j + 1), d = vert(i, j + 1);
      // CCW shora (osa z na jih): a → d → c, a → c → b
      idx.push(a, d, c, a, c, b);
    }
    levelEnd.push(idx.length);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aMorph', new THREE.Float32BufferAttribute(morph, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length).fill(0).map((_, k) => (k % 3 === 1 ? 1 : 0)), 3));
  g.setIndex(idx);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
  /** počet indexů na konci každé úrovně (drawRange podle dosahu) */
  g.userData.levelEnd = levelEnd;
  return g;
}

export function pointInArea(x: number, z: number, a: AreaRec): boolean {
  if (!pointInRing(x, z, a.p)) return false;
  for (const h of a.holes ?? []) if (pointInRing(x, z, h)) return false;
  return true;
}
