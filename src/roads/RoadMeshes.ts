import { joinRoads } from '../world/stefanikRoadSurface';
import { GroundTread } from '../world/groundTread';
import { ultraMode } from '../render/ultraMode';
import { portalClipGlsl } from './portalClip';
import type { RaisedFaces } from '../world/raisedRoads';
import type { StefanikSurface } from '../world/stefanikSurface';
import { mosaicGlsl } from './sidewalkMosaic';
import { applyContactShade } from '../vehicles/contactShade';
import { applyLampLight } from '../world/lampLight';
import { withNightVariant } from '../world/nightVariant';
import { strossPavingMaskGlsl } from '../world/strossPaving';
import { ploughGlsl, ploughUniforms } from '../world/ploughTrack';
import { surfaceAtlasGlsl, surfaceAtlasTexture, SURFACE_MEAN_LINEAR } from '../world/surfaceAtlas';
import { WET_SURFACE_FACTOR } from '../city/surfaceWater';
import { PitchMarks } from '../world/pitchMarks';
import { groundCurbs, patchGround, ultraGround } from '../world/ultra/groundPatch';
import * as THREE from 'three';
import type { WorldStream, LoadedTile } from '../world/WorldStream';
import { laneSymbols } from './laneSymbols';
import { lanePaintGlsl } from './lanePaintShader';
import { COPING, COPING_TONE, KIND, RAIL_BED_ONLY, RAIL_STEADY, LAYER_STEPS, SMOOTH_WALL, WALL_FACE, type RoadGeo } from './roadGeometry';
import { DrawnStreet, type DrawnFaces } from './drawnStreet';
import { drawnSurface } from './drawnSurface';
import { ROAD_REPAIR_FILL, ROAD_REPAIR_SEAM } from './roadRepair';

/**
 * Meshe silnic po dlaždicích: geometrii (pásy vozovek, chodníků, přechodů…) staví worker světa, sem chodí
 * typovaná pole po kvadrantech 250 m. Jeden materiál pro všechny; vodorovné značení, zebry a dlažbu kreslí
 * shader podle atributů aRoad (u, v, polovina šířky, kód) a aMask (útlum značení v křižovatkách).
 * Kreslí se jen kvadranty do `drawDistance` od kamery (dál je silnice v malované textuře terénu).
 */
export class RoadMeshes {
  readonly group = new THREE.Group();
  readonly material: THREE.MeshStandardMaterial;
  private tiles = new Map<string, THREE.Mesh[]>();
  hasRoads(key: string): boolean { return !!this.tiles.get(key)?.length; }
  /** načtené dlaždice, jejichž pásy silnic nedorazily; ostatní nenačtené mezi ně nepatří */
  private readonly missing = new Set<string>();
  lacksRoads(key: string): boolean { return this.missing.has(key); }
  private hasPortalCuts = false;
  /** dlaždice, kde konec cesty čeká na načtení sousedů (jen Ultra) */
  private waiting = new Set<string>();
  drawDistance = 320;
  /** výška nakresleného povrchu pro postavy a věci v misích */
  readonly surface = new DrawnStreet(() => this.drawnFaces());
  /** statistiky pro ladění */
  readonly stats = { meshes: 0, triangles: 0 };

  /** kudy se chodí ve sněhu, jen pro Ultra */
  readonly tread = new GroundTread();
  /** ostré čáry hřišť, jen pro Ultra */
  private readonly pitches = new PitchMarks();

  /** rozpočítané vyvýšené plochy po úpravě pásů */
  private raising: { t: LoadedTile; steps: Generator<void, RaisedFaces> } | null = null;

  constructor(private readonly world: WorldStream, private readonly stefanik?: StefanikSurface,
    private readonly bands?: ReadonlyMap<string, readonly { quad: number; geo: RoadGeo }[]>,
    /** nové vyvýšené plochy pro pásy, které most nahradil, až budou spočtené */
    private readonly replaced?: (t: LoadedTile, faces: RaisedFaces) => void,
    /** od úpravy pásů do výměny ploch kolize neodpovídají kresbě (`rect`), pak už ano (`null`) */
    private readonly held?: (key: string, rect: LoadedTile['rect'] | null) => void) {
    this.group.name = 'roads';
    this.material = roadMaterial();
    ultraGround(this.material, () => [...this.tiles.values()].flat()[0]?.geometry, () => this.group.parent);
    world.onTileLoaded.push((t) => { this.setRoads(t, t.render?.roads ?? null); this.tread.add(t.key, t.data.roads); this.pitches.add(t.key, t.data.areas); });
    world.onTileRoads?.push((t, roads) => this.setRoads(t, roads));
    world.onTileUnloaded.push((t) => { this.removeTile(t.key); this.tread.remove(t.key); this.pitches.remove(t.key); });
    world.forEachTile((t) => { this.setRoads(t, t.render?.roads ?? null); this.tread.add(t.key, t.data.roads); this.pitches.add(t.key, t.data.areas); });
  }

  setPortalCuts(cuts: readonly number[][]): void {
    if (!cuts.length) return;
    this.hasPortalCuts = true;
    const material = this.material, previous = material.onBeforeCompile;
    const code = portalClipGlsl(cuts, 'vRW', 'vRoadY');
    material.onBeforeCompile = function (shader, renderer) {
      previous.call(this, shader, renderer);
      shader.fragmentShader = shader.fragmentShader.replace('void main() {', `void main() {${code}`);
    };
    material.needsUpdate = true;
  }

  setPortalView(on: boolean): void {
    if (!this.hasPortalCuts) return;
    const material = this.material as THREE.MeshStandardMaterial & { defines: Record<string, string> };
    if (('TUNNEL_CUT' in material.defines) === on) return;
    if (on) material.defines.TUNNEL_CUT = '';
    else delete material.defines.TUNNEL_CUT;
    material.needsUpdate = true;
  }

  private *drawnFaces(): Generator<DrawnFaces> {
    for (const list of this.tiles.values()) for (const { geometry: g } of list) {
      const b = g.boundingBox!;
      yield { position: g.getAttribute('position').array, index: g.index!.array, minX: b.min.x, maxX: b.max.x, minZ: b.min.z, maxZ: b.max.z };
    }
  }

  private setRoads(t: LoadedTile, roads: (RoadGeo | null)[] | null | undefined): void {
    this.removeTile(t.key);
    let list = roads;
    if (!list) { this.missing.add(t.key); return; }
    if (t.key === '0,-2' && this.stefanik) {
      this.held?.(t.key, t.rect);
      try {
        list = this.stefanik.load(list);
        if (this.stefanik.raised) this.raising = { t, steps: this.stefanik.raised };
        else this.held?.(t.key, null);
      }
      catch (e) { console.warn('Štefánikův most – ponechán základní kryt:', e); }
    }
    const bands = this.bands?.get(t.key);
    if (bands?.length) {
      // Původní pásy z workeru musí přežít opětovné načtení beze změny.
      list = list.slice();
      for (const { quad, geo } of bands) {
        const base = list[quad];
        if (base) list[quad] = { ...base, ...joinRoads(base, geo) };
      }
    }
    drawnSurface.set(t.key, list.filter(g => !!g));
    const meshes: THREE.Mesh[] = [];
    for (const g of list) {
      if (!g) continue;
      const m = new THREE.Mesh(toGeometry(g), this.material);
      m.receiveShadow = true;
      m.matrixAutoUpdate = false;
      m.name = 'roads:' + t.key;
      m.visible = false;
      meshes.push(m);
      this.group.add(m);
      this.stats.meshes++;
      this.stats.triangles += g.index.length / 3;
    }
    this.tiles.set(t.key, meshes);
    this.surface.clear();
  }

  private removeTile(key: string): void {
    if (key === '0,-2') { this.stefanik?.unload(); this.raising = null; this.held?.(key, null); }
    this.missing.delete(key);
    drawnSurface.remove(key);
    const list = this.tiles.get(key);
    if (!list) return;
    for (const m of list) {
      this.group.remove(m);
      this.stats.triangles -= (m.geometry.index?.count ?? 0) / 3;
      this.stats.meshes--;
      m.geometry.dispose();
    }
    this.tiles.delete(key);
    this.surface.clear();
    this.waiting.delete(key);
  }

  /** jsou načtení všichni sousedé dlaždice, i ti bez silnic */
  private surrounded(key: string): boolean {
    const [tx, tz] = key.split(',').map(Number);
    let n = 0;
    this.world.forEachTile((t) => { if (Math.abs(t.tx - tx) <= 1 && Math.abs(t.tz - tz) <= 1) n++; });
    return n === 9;
  }

  /** viditelnost kvadrantů podle vzdálenosti od kamery (z výšky se silnice nekreslí); vrátí, kam až se kreslí */
  updateVisibility(cam: THREE.Vector3): number {
    // jeden krok za snímek; do posledního platí celé původní plochy
    if (this.raising) {
      const { t, steps } = this.raising;
      try {
        const step = steps.next();
        if (step.done) { this.raising = null; this.replaced?.(t, step.value); this.held?.(t.key, null); }
      } catch (e) {
        // kolize drží původní plochy dál, takže zůstává i zámek
        this.raising = null;
        console.warn('Štefánikův most – ponechány původní vyvýšené plochy:', e);
      }
    }
    if (this.stefanik) this.stefanik.mesh.visible = this.stefanik.mesh.geometry.boundingSphere!.distanceToPoint(cam) < this.drawDistance;
    if (ultraMode.active) { this.tread.update(cam.x, cam.z); this.pitches.update(cam.x, cam.z); }
    const far = cam.y > 160 ? 0 : this.drawDistance;
    this.stefanik?.setHigh(!far);
    const curbs = groundCurbs();
    if (curbs && far) {
      // Ultra: obrubníky se dopočítají po jedné dlaždici na průchod, nejdřív u viditelných
      const next = [...this.tiles].find(([k, l]) => l.some((m) => m.visible) && (!l[0].geometry.hasAttribute('aCurb') || (this.waiting.has(k) && this.surrounded(k))));
      if (next) {
        const [tx, tz] = next[0].split(',').map(Number), around: LoadedTile[] = [];
        this.world.forEachTile((t) => around.push(t));
        const isFree = curbs.freeEnds(tx, tz, around);
        curbs.addCurbs(next[1].map((m) => m.geometry), isFree);
        if (isFree.waits && !this.surrounded(next[0])) this.waiting.add(next[0]); else this.waiting.delete(next[0]);
      }
    }
    for (const list of this.tiles.values()) for (const m of list) {
      const b = m.geometry.boundingBox!;
      const dx = Math.max(b.min.x - cam.x, 0, cam.x - b.max.x), dz = Math.max(b.min.z - cam.z, 0, cam.z - b.max.z);
      m.visible = Math.hypot(dx, dz) < far;
    }
    return far;
  }
}

function toGeometry(g: RoadGeo): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(g.position, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(g.color, 3, true));
  geo.setAttribute('aRoad', new THREE.BufferAttribute(g.road, 4));
  geo.setAttribute('aLane', new THREE.BufferAttribute(g.lane, 1));
  geo.setAttribute('aMask', new THREE.BufferAttribute(g.mask, 1, true));
  geo.setIndex(new THREE.BufferAttribute(g.index, 1));
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/** materiál silnic: barvy vrcholů (sRGB), normála nahoru, značení v shaderu, posun hloubky do dálky */
export function roadMaterial(): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 });
  mat.polygonOffset = true;
  mat.polygonOffsetFactor = -1;
  mat.polygonOffsetUnits = -2;
  const symbols = laneSymbols();
  const atlas = surfaceAtlasTexture();
  mat.addEventListener('dispose', () => symbols.dispose());
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uLaneSymbols = { value: symbols };
    sh.uniforms.uSurfaceAtlas = { value: atlas };
    Object.assign(sh.uniforms, ploughUniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aLane; flat varying int vLane; attribute vec4 aRoad; attribute float aMask; varying vec4 vRoad; varying float vMask; varying vec2 vRW; varying float vRoadY;')
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);')
      .replace('#include <project_vertex>', `#include <project_vertex>
vLane = int(aLane); vRoadY = transformed.y; vRoad = aRoad; vMask = aMask; vRW = (modelMatrix * vec4(transformed, 1.0)).xz;
vec3 rmv = mvPosition.xyz;
float rdist = length(rmv);
// přednost vrstev kreslených přes vozovku (pás trati, zebra, stopčára): posun po paprsku ke kameře, který z každého
// úhlu odpovídá zvednutí o rlift; pásy přizpůsobené terénu (conformToTerrain) se jinak liší o centimetry
int rkind = int(aRoad.w + 0.5) >> 8;
float rlift = rkind == ${KIND.arrow} ? 0.02 : rkind == ${KIND.tram} ? 0.045 : (rkind == ${KIND.zebra} || rkind == ${KIND.stopline}) ? 0.055 : 0.0;
// vozovky v křižovatce dělí 2 až 4 mm, to hloubka od desítek metrů nerozliší: odstup proto roste s dálkou až na dvojnásobek
float rfar = clamp((rdist - 20.0) / 80.0, 0.0, 1.0);
if (rkind == ${KIND.carriage} || rkind == ${KIND.nonAsphalt}) rlift = rfar * 0.002 * ${LAYER_STEPS}.0 * fract(aRoad.w);
else if (rlift > 0.0) rlift += rfar * 0.024; // nejvyšší vozovka se zvedne o 2,4 cm, vrstvy nad ní stejně
if (rlift > 0.0) {
  vec3 rvd = rmv / rdist;
  float rsg = max(abs(dot(rvd, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz))), 0.02);
  if (rkind == ${KIND.tram} && (int(aRoad.w + 0.5) & ${RAIL_STEADY}) != 0) rsg = max(rsg, min(1.5 / rdist, 1.0)); // viz RAIL_STEADY
  rmv -= rvd * min(rlift / rsg, 0.25 * rdist);
}
// do dálky přitáhnout k kameře (hrubší úrovně terénu leží výš než jemná síť)
gl_Position = projectionMatrix * vec4(rmv * (1.0 - clamp((rdist - 40.0) * 0.000004, 0.0, 0.004)), 1.0);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec4 vRoad; varying float vMask; varying vec2 vRW; varying float vRoadY;
flat varying int vLane; uniform sampler2D uLaneSymbols;
#define ROAD_WET_SURFACE
float roadWetClass = 0.0, roadPuddle = 0.0, roadBasin = 0.0;
${strossPavingMaskGlsl}
${surfaceAtlasGlsl}
${ploughGlsl}
float rh(vec2 p){ p = fract(mod(p, 256.0)*vec2(0.1031,0.11369)); p += dot(p,p+34.56); return fract(p.x*p.y); }
float roadGrade(){
  vec2 dx = dFdx(vRW), dy = dFdy(vRW);
  float det = dx.x * dy.y - dy.x * dx.y;
  if (abs(det) < 1e-8) return 1.0;
  float hx = dFdx(vRoadY), hy = dFdy(vRoadY);
  vec2 slope = vec2(hx * dy.y - hy * dx.y, dx.x * hy - dy.x * hx) / det;
  return length(slope);
}
float aggregate(vec2 w, float footprint){
  return (rh(floor(mod(w, 8.0) * 96.0)) - 0.5) * (1.0 - smoothstep(0.004, 0.014, footprint));
}
float rline(float d, float hw, float fw){ return 1.0 - smoothstep(hw - fw, hw + fw, abs(d)); }
// Vzdálenost od vnější hrany pásu je v metrech, i na chodníku odsazeném od osy ulice.
#define GROUND_SNOW roadSnow
void roadSnow(inout vec3 base, inout float snow, float cover) {
  float u = abs(vRoad.x), hw = vRoad.z; vec3 bare = base;
  int code = int(vRoad.w + 0.5), kind = code >> 8;
  vec2 p = vRW * 0.83;
  vec2 cell = floor(p), f = smoothstep(vec2(0.0), vec2(1.0), fract(p));
  float drift = mix(mix(rh(cell), rh(cell + vec2(1,0)), f.x),
                    mix(rh(cell + vec2(0,1)), rh(cell + 1.0), f.x), f.y);
  float inset = hw - u;
  float bank = 1.0 - smoothstep(0.04, 0.24, inset - min(hw * 0.45, 0.65) * drift);
  bool walk = kind == ${KIND.footway} || kind == ${KIND.sidewalk} || kind == ${KIND.pedestrian};
  if (kind == ${KIND.stairRail}) {
    snow *= 0.1;
  } else if (${WALL_FACE}) {
    snow = cover * 0.04;
  } else if (walk) {
    // Pěší pásy se často setkávají v jedné rovině. Tenká vrstva sněhu zůstává přes celou šířku,
    // měkčí okraj pak nekreslí bílou čáru na každém spoji dvou pásů.
    base *= 1.0 - cover * 0.17;
    float edgeSnow = 1.0 - smoothstep(0.015, 0.23, inset);
    snow = cover * mix(0.20 + 0.22 * drift, 0.62, edgeSnow);
  } else if (kind == ${KIND.tram}) {
    // Kolejnice zůstávají rozježděné; světlý okraj po celé délce by uměle dělil vozovku.
    float rail = smoothstep(0.06, 0.19, abs(u - 0.7175));
    snow = cover * rail * ((code & 64) != 0 ? 0.75 : 0.05 + drift * 0.12);
  } else if (kind == ${KIND.carriage} || kind == ${KIND.nonAsphalt}) {
    float lanes = float(max(code & 7, 1));
    float laneWidth = max(1.0, 2.0 * hw / lanes);
    float wheel = abs(abs(mod(vRoad.x + hw, laneWidth) - laneWidth * 0.5) - 0.76);
    float slush = smoothstep(0.08, 0.39, wheel + 0.19 * (drift - 0.5));
    base = mix(base, vec3(0.14, 0.115, 0.09), cover * slush * (0.25 + 0.35 * drift));
    snow = cover * mix(0.015 + slush * (0.035 + drift * 0.12), 0.85, bank);
  } else snow *= kind == ${KIND.curb} ? 1.0 : 0.2;
  if (uPloughN > 0 && !walk && kind != ${KIND.stairRail} && kind != ${KIND.curb}) {
    vec2 pl = ploughAt(vRW);
    base = mix(base, bare * 0.82, pl.x * 0.9); // odhrnutý asfalt je mokrý
    snow = mix(snow * (1.0 - 0.95 * pl.x), cover * (0.7 + 0.3 * drift), pl.y);
  }
}
${lanePaintGlsl}`)
      .replace('#include <color_fragment>', `
diffuseColor.rgb *= pow(vColor.rgb, vec3(2.2));
{
  int code = int(vRoad.w + 0.5);
  int kind = code >> 8;
  bool settSurface = (code & 128) != 0;
  float pavingJoints = 0.0;
  if (wetHere > 0.001 || snowHere > 0.0) {
    if (kind == ${KIND.carriage}) roadWetClass = settSurface ? ${WET_SURFACE_FACTOR.cobble.toFixed(2)} : ${WET_SURFACE_FACTOR.asphalt.toFixed(2)};
    else if (kind == ${KIND.nonAsphalt}) roadWetClass = settSurface ? ${WET_SURFACE_FACTOR.cobble.toFixed(2)} : ${WET_SURFACE_FACTOR.concrete.toFixed(2)};
    else if (kind == ${KIND.tram}) roadWetClass = (code & 1) != 0 ? ${WET_SURFACE_FACTOR.grass.toFixed(2)}
      : (code & 64) != 0 ? ${WET_SURFACE_FACTOR.ballast.toFixed(2)}
      : settSurface ? ${WET_SURFACE_FACTOR.cobble.toFixed(2)} : ${WET_SURFACE_FACTOR.asphalt.toFixed(2)};
    else if (kind == ${KIND.sidewalk} || kind == ${KIND.footway}) roadWetClass = settSurface ? ${WET_SURFACE_FACTOR.cobble.toFixed(2)} : ${WET_SURFACE_FACTOR.concrete.toFixed(2)};
    else if (kind == ${KIND.pedestrian} || kind == ${KIND.mosaic}) roadWetClass = settSurface ? ${WET_SURFACE_FACTOR.cobble.toFixed(2)} : ${WET_SURFACE_FACTOR.granite.toFixed(2)};
    // svislý líc opěrné zdi déšť skoro nesmáčí a zrcadlení počítá s vodorovnou plochou: zeď by do výšky očí odrážela ulici
    else if (${WALL_FACE}) roadWetClass = 0.0;
    else if (kind == ${KIND.curb} || kind == ${KIND.zebra} || kind == ${KIND.stopline}) roadWetClass = ${WET_SURFACE_FACTOR.concrete.toFixed(2)};
  }
  // Místní dlažba je už v zemi. Jen pěší pásy uvnitř její masky by ji překreslily;
  // nástupiště, obruby a ostatní druhy silnic necháme ve stávající dávce.
  if (kind == ${KIND.footway} && strossPavingAt(vRW)) discard;
  float u = vRoad.x, v = vRoad.y, hw = vRoad.z;
  float fu = max(fwidth(u), 0.002), fv = max(fwidth(v), 0.002);
  if (kind == ${KIND.stairRail}) {
    // Pruty a dva vodorovné pásy ve stejné dávce jako stupně.
    float baluster = abs(fract(v / 0.22) - 0.5);
    float post = abs(fract(v / 1.76) - 0.5);
    if (u < 0.0) diffuseColor.rgb = vec3(0.216, 0.187, 0.147);
    if (u > 0.08 && u < 0.91 && baluster > max(0.13, min(0.25, fv * 1.8)) && post > 0.035) discard;
  }
  float paint = 0.0;
  float n1 = rh(floor(vRW * 2.0)), n2 = rh(floor(vRW * 0.25));
  // Stopa pixelu před zalomením souřadnic: na hraně místní mřížky nevznikne šev.
  vec2 fw = fwidth(vRW);
  float footprint = max(fw.x, fw.y);
  if (kind == 0 || kind == ${KIND.nonAsphalt}) {
    int lanes = code & 7; bool oneway = (code & 8) != 0; int center = (code >> 4) & 3; bool edge = (code & 64) != 0;
    float dash = paintDash(v,9.0,3.0,fv);
    if (vLane != 0) paint = lanePaint(vLane, lanes, center, hw, u, v, fu, fv, dash);
    else {
      if (!oneway && center > 0) {
        if (center == 3) paint = max(paint, rline(abs(u) - 0.16, 0.065, fu));
        else { float l = rline(u, 0.07, fu); paint = max(paint, center == 1 ? l * dash : l); }
      }
      if (oneway) {
        for (int k = 1; k < 8; k++) { if (k >= lanes) break; float pos = -hw + 2.0 * hw * float(k) / float(lanes); paint = max(paint, rline(u - pos, 0.065, fu) * dash); }
      } else {
        int lpd = max(1, lanes / 2);
        for (int k = 1; k < 4; k++) { if (k >= lpd) break; float pos = hw * float(k) / float(lpd); paint = max(paint, rline(abs(u) - pos, 0.065, fu) * dash); }
      }
    }
    if (edge) paint = max(paint, rline(abs(u) - (hw - 0.35), 0.1, fu));
    paint *= vMask * (1.0 - smoothstep(0.0, 1.0, fu * 6.0));
    if ((code & 128) != 0) {
      // Granite setts: atlas color detail replaces a second, misaligned procedural grid.
      float stoneDetail = 1.0 - smoothstep(0.08, 0.45, footprint);
      vec3 stone = surfaceGrain(1.0, vRW, 2.0, ${SURFACE_MEAN_LINEAR.cobble}, 0.78 * stoneDetail);
      diffuseColor.rgb *= stone;
      if (wetHere > 0.001) pavingJoints = (1.0 - smoothstep(0.82, 0.98, dot(stone, vec3(0.2126, 0.7152, 0.0722)))) * stoneDetail;
    } else if (kind == 0) {
      // Asfalt: kamenivo v centimetrové mřížce. Periodický hash dostává jen místní indexy;
      // stopa pixelu se počítá před zalomením souřadnic, takže na hraně dlaždice nevznikne šev.
      float tone = 0.96 + 0.32 * aggregate(vRW, footprint);
      // Řezaná oprava podél vozovky, nepravidelná délka a šířka; tmavá spára podél i napříč.
      float cell = floor(v / 23.0), s = mod(v, 23.0);
      float a = rh(vec2(cell, 17.0)), b = rh(vec2(cell, 53.0));
      vec2 d = abs(vec2(u - (a - 0.5) * hw, s - 10.0 - 4.0*b)) - vec2(0.65 + b, 1.2 + 3.8*a);
      float dist = max(d.x, d.y), aa = max(fu, fv);
      float repaired = 1.0 - smoothstep(-aa, aa, dist);
      float seam = rline(dist, 0.023, aa);
      // Napojení pásů pokládky a příčný řez tam, kde se měnil celý jízdní pruh.
      seam = max(seam, rline(u - 0.22, 0.014, fu) * 0.55);
      if (a > 0.64 && u > 0.22) seam = max(seam, rline(s - 3.0 - b, 0.023, fv));
      tone -= vMask * (${ROAD_REPAIR_FILL.toFixed(2)} * repaired * (1.0 - smoothstep(0.7, 2.0, aa)) + ${ROAD_REPAIR_SEAM.toFixed(2)} * seam * (1.0 - smoothstep(0.025, 0.12, aa)));
      diffuseColor.rgb *= tone;
      // Preserve the existing neutral base color; mipmaps fade aggregate with distance.
      float asphaltDetail = 1.0 - smoothstep(0.10, 0.50, footprint);
      diffuseColor.rgb *= surfaceGrain(2.0, vRW, 4.0, ${SURFACE_MEAN_LINEAR.asphalt}, 0.48 * asphaltDetail);
      // Litinový poklop (65 cm) uprostřed jednoho pruhu, nezávisle na geometrii křižovatek.
      float slot = floor(v / 47.0);
      float jitter = rh(vec2(slot, 83.0));
      float lane = floor(jitter * float(max(1, lanes)));
      vec2 lid = vec2(u + hw - (lane + 0.5) * 2.0 * hw / float(max(1, lanes)),
                      mod(v, 47.0) - 8.0 - 30.0*jitter);
      float r = length(lid);
      float cover = (1.0 - smoothstep(0.325-aa, 0.325+aa, r)) * vMask * (1.0 - smoothstep(0.12, 0.38, aa));
      vec2 ribs = abs(fract((lid.x + vec2(lid.y, -lid.y)) * 13.0) - 0.5);
      float relief = smoothstep(0.30, 0.46, max(ribs.x, ribs.y)) * (1.0 - smoothstep(0.012, 0.045, aa));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.037, 0.036, 0.035) * (1.0 + 0.38*relief - 0.58*rline(r-0.29, 0.012, aa)), cover);
    } else diffuseColor.rgb *= 0.92 + 0.08 * n1 + 0.06 * (n2 - 0.5);
  } else if (kind == 4) {
    // zebra: pruhy 0,5 m podél délky přechodu
    float st = 1.0 - smoothstep(0.5 - fv, 0.5 + fv, mod(v, 1.0));
    paint = st * (1.0 - smoothstep(hw - 0.2 - fu, hw - 0.2 + fu, abs(u)));
    // Tato vrstva nese jen nátěr. Mezery musí ukázat skutečný povrch silnice a kolejí pod ní.
    if (paint < 0.36) discard;
    diffuseColor.rgb = vec3(0.71, 0.70, 0.66) * (0.95 + 0.16 * aggregate(vRW, footprint));
  } else if (kind == ${KIND.mosaic}) {
    ${mosaicGlsl}
  } else if (kind == ${KIND.curb} && (code & 8) != 0 && !${SMOOTH_WALL}) {
    // opěrná zeď: kvádry v řádcích a krycí desky jako u zdí Čertovky (canalMesh.ts), zdálky průměrný tón
    bool top = u > -0.5, slab = u > -1.0 - ${COPING};
    vec2 size = slab ? vec2(1.2, 40.0) : vec2(1.1, 0.5), p = vec2(v, slab ? 20.0 : vRoadY), q = p / size;
    if (!slab) q.x += 0.5 * mod(floor(q.y), 2.0);
    vec2 e = min(fract(q), 1.0 - fract(q)) * size;
    float px = max(fv, top ? 0.0 : fwidth(vRoadY)), edge = top ? 1.0 : abs(u + 1.0 + ${COPING});
    float gap = (1.0 - smoothstep(0.012, 0.03, min(min(e.x, e.y), edge))) * (1.0 - smoothstep(0.02, 0.06, px));
    diffuseColor.rgb *= mix(1.0, 0.8 + 0.4 * rh(floor(q)), 1.0 - smoothstep(0.12, 0.4, px)) * (1.0 - 0.42 * gap) * (slab ? ${COPING_TONE} : 1.0);
  } else if (kind == 1 || kind == 7 || kind == 3) {
    if ((code & 128) != 0) {
      // Use the CC0 cobble tile instead of the former regular 11 cm stone grid.
      float stoneDetail = 1.0 - smoothstep(0.08, 0.45, footprint);
      vec3 stone = surfaceGrain(1.0, vRW, 2.0, ${SURFACE_MEAN_LINEAR.cobble}, 0.78 * stoneDetail);
      diffuseColor.rgb *= stone;
      if (wetHere > 0.001) pavingJoints = (1.0 - smoothstep(0.82, 0.98, dot(stone, vec3(0.2126, 0.7152, 0.0722)))) * stoneDetail;
    } else {
      // dlažba chodníků
      vec2 c = abs(fract(vRW * (kind == 3 ? 2.5 : 3.0)) - 0.5);
      float grout = smoothstep(0.4, 0.5, max(c.x, c.y));
      diffuseColor.rgb *= (1.0 - grout * 0.18) * (0.93 + 0.1 * rh(floor(vRW * 3.0)));
      if (wetHere > 0.001) pavingJoints = grout;
    }
  } else if (kind == 6) {
    // pás tramvajové trati (u = metry od osy koleje), rozchod 1 435 mm; z dálky (kolejnice pod pixel) jen průměrný tón
    float au = (code & ${RAIL_BED_ONLY}) != 0 ? 0.0 : abs(u);
    float near = 1.0 - smoothstep(0.03, 0.08, fu);
    if ((code & 1) != 0) {
      // Nízký drn překrývá pražce, ne hlavy kolejnic. Při patě kolejnice je úzká spára.
      float grain = aggregate(vRW, footprint);
      diffuseColor.rgb *= 0.98 + 0.04 * n1 + 0.48 * grain;
      diffuseColor.rgb *= 1.0 - 0.52 * rline(au - 0.7175, 0.078, fu) * near;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.34, 0.33, 0.32), rline(au - 0.7175, 0.035, fu) * near);
    } else if ((code & 64) != 0) {
      // samostatné těleso: štěrk (kamenivo 3–6 cm), betonové pražce po 0,6 m (2,6 × 0,24 m), kolejnice na nich
      float fine = 1.0 - smoothstep(0.01, 0.03, footprint);
      vec2 g = vRW * 22.0;
      float stone = rh(floor(mod(g, 256.0))) - 0.5;
      vec2 gc = abs(fract(g) - 0.5);
      float gap = smoothstep(0.3, 0.5, max(gc.x, gc.y));
      // mezi kolejnicemi tmavší (olej, prach z brzd), okraj lože se svažuje do stínu
      diffuseColor.rgb *= (0.97 + fine * (0.42 * stone - 0.2 * gap)) * (0.93 + 0.12 * n1) * (1.0 - 0.18 * smoothstep(1.2, 1.6, au)) * (1.0 - 0.14 * (1.0 - smoothstep(0.62, 0.75, au)));
      float inSl = 1.0 - smoothstep(1.25, 1.3 + fu, au);
      // z dálky (pražce pod pixel) průměrné pokrytí 0,24 / 0,6
      float sleepers = mix(rline(mod(v, 0.6) - 0.3, 0.12, fv), 0.4, smoothstep(0.08, 0.2, fv)) * inSl;
      // pražce tmavší než kamenivo a napůl zasypané (fotografie Podolského nábřeží: zašedlé pražce mezi světlejšími kameny)
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.085, 0.077, 0.068) * (0.9 + 0.2 * rh(vec2(floor(v / 0.6), 7.0))), clamp(sleepers, 0.0, 1.0) * 0.7);
      // stín patky a hlava kolejnice (širokopatní kolejnice, bez žlábku)
      diffuseColor.rgb *= 1.0 - 0.45 * rline(au - 0.7175, 0.06, fu) * near;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.34, 0.33, 0.32), rline(au - 0.7175, 0.035, fu) * mix(0.35, 1.0, near));
    } else {
      if ((code & 128) != 0) {
        // kostky ve vozovce z kostek: stejná kresba jako vozovka vedle, pás tratě v ní nevypadá jako hladký asfalt
        float stoneDetail = 1.0 - smoothstep(0.08, 0.45, footprint);
        diffuseColor.rgb *= surfaceGrain(1.0, vRW, 2.0, ${SURFACE_MEAN_LINEAR.cobble}, 0.78 * stoneDetail);
        if (wetHere > 0.001) {
          vec2 p = vec2(u, v) * 10.0, wide = fwidth(p); // před posunem řad, na jejich hranici by derivace skočila
          p.x += 0.5 * mod(floor(p.y), 2.0);
          vec2 c = abs(fract(p) - 0.5);
          pavingJoints = smoothstep(0.38, 0.5, max(c.x, c.y)) * (1.0 - smoothstep(0.25, 0.6, max(wide.x, wide.y)));
        }
      } else {
        // asfalt: zálivka podél kolejnic
        diffuseColor.rgb *= (0.975 + 0.32 * aggregate(vRW, footprint)) * (1.0 - 0.12 * rline(au - 1.0, 0.025, fu) * near);
      }
      // žlábkové kolejnice: žlábek a hlava. V kostkách (bit 128) by hlava s dálkou zanikla mezi kameny a v noci úplně,
      // proto je tam žlábek širší a zůstává i v dálce a hlava je světlejší.
      bool inSett = (code & 128) != 0;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.025), rline(au - 0.6675, inSett ? 0.024 : 0.017, fu) * (inSett ? mix(0.5, 0.9, near) : near * 0.9));
      diffuseColor.rgb = mix(diffuseColor.rgb, inSett ? vec3(0.44, 0.43, 0.41) : vec3(0.3, 0.29, 0.28), rline(au - 0.7175, 0.033, fu) * mix(inSett ? 0.65 : 0.35, 1.0, near));
    }
  }
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.8, 0.79, 0.75), clamp(paint, 0.0, 1.0) * 0.92);
  if (wetHere > 0.001 && roadWetClass > 0.0) {
    float flatness = 1.0 - smoothstep(0.018, 0.11, roadGrade());
    float gutter = smoothstep(0.68, 0.94, abs(u) / max(hw, 0.25));
    roadBasin = wetPuddleCoverage(vRW);
    roadPuddle = roadBasin * flatness * mix(0.77, 1.0, max(gutter, pavingJoints));
  }
}`);
    patchGround(sh, 'road');
  };
  applyLampLight(mat, 'ground');
  applyContactShade(mat, 'vec3(vRW.x, vRoadY, vRW.y)');
  withNightVariant(mat);
  return mat;
}
