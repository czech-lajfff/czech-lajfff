// Dávka aut v jednom BatchedMesh (C4b): všechny karoserie (šest běžných, taxi, IZS) v obou úrovních detailu,
// barva laku z instance přes masku `aPaint`. Jeden draw call pro provoz (TrafficRender) a jeden pro zaparkovaná
// auta (Vehicles); dávky s jedoucími vozy mají variantu shaderu s pohybem kol.
import { applyLampLight } from '../world/lampLight';
import * as THREE from 'three';
import { compactFallbackInstances } from '../core/multiDrawFallback';
import { BODY_SPECS, CAR_BODIES, PAINT_KEY, PASSENGER_BODIES, type CarBody } from './carSpecs';
import { carShaped, carShapeWanted, CAR_GLASS, shadeCar, shadeGlass, showCarShape } from './carShape';
import { applyCarGlass, carBodyGeometry, carGlassMaterial, splitCarGlass, splitCarGlassSteps } from './carGeometry';
import { triCount } from './colorGeo';
import { shadowDepth } from '../world/colorBatch';
import { applyCarDamageTexture, cloneCarMaterial } from './carDamageShader';
import type { CarDamageState } from './carDamage';
import { ROUND_WHEEL } from './roundWheel';

/** plný model (LOD0) do této vzdálenosti od kamery (m, 3D); dál, z letadla a nad limit LOD1 */
export const CAR_LOD0_DIST = 40;
/** Průhledné sklo je potřeba jen poblíž: za touto vzdáleností se stejně nekreslí posádka. */
export const CAR_GLASS_DIST = 64;

/** geometrie zástupce s maskou laku (aPaint = 1, kde je barva PAINT_KEY → barví ji barva instance) */
export function paintGeometry(src: THREE.BufferGeometry, paintMask: boolean): THREE.BufferGeometry {
  const geo = src.clone();
  const col = geo.attributes.color as THREE.BufferAttribute;
  const paint = new Float32Array(col.count);
  for (let i = 0; i < col.count; i++) {
    const r = col.getX(i), g = col.getY(i), b = col.getZ(i);
    if (paintMask && r > 0.9 && g < 0.1 && b > 0.9) { paint[i] = 1; col.setXYZ(i, 1, 1, 1); }
  }
  geo.setAttribute('aPaint', new THREE.BufferAttribute(paint, 1));
  return geo;
}

const geoCache = new Map<string, { body: THREE.BufferGeometry; glass: THREE.BufferGeometry }>();
const fullCache = new Map<string, THREE.BufferGeometry>();
/** běžná auta, která mají na střední a vysoké upravený tvar a zastínění (`carShape.ts`) */
const SHAPED_BODIES: ReadonlySet<CarBody> = new Set<CarBody>([...PASSENGER_BODIES.map(([body]) => body), 'taxi', 'van']);
/** o kolik vrcholů a indexů nejvýš přibývá upravenému tvaru v LOD0 (lišty, prahy, kliky); hlídá test */
export const CAR_SHAPE_ROOM = 48;
const geoKey = (body: CarBody, lod: 0 | 1, shaped: boolean): string => `${body}|${lod}${shaped && SHAPED_BODIES.has(body) ? '|s' : ''}`;
function rawCarGeometry(body: CarBody, lod: 0 | 1, shaped: boolean): THREE.BufferGeometry {
  return carBodyGeometry(BODY_SPECS[body], lod, PAINT_KEY, true, 'intact', lod, false, shaped && SHAPED_BODIES.has(body));
}
/** Karoserie bez skel a skla po etapách (tvar, rozdělení, lak, zastínění), ať jde výpočet za běhu rozložit do snímků. */
function* buildParts(body: CarBody, lod: 0 | 1, shaped: boolean): Generator<void, void> {
  const soft = shaped && SHAPED_BODIES.has(body), key = geoKey(body, lod, shaped);
  const spec = BODY_SPECS[body], raw = rawCarGeometry(body, lod, shaped);
  yield;
  const split = yield* splitCarGlassSteps(raw);
  raw.dispose();
  yield;
  const painted = paintGeometry(split.body, spec.paintMask), glass = paintGeometry(split.glass, false);
  split.body.dispose(); split.glass.dispose();
  if (soft) { yield; shadeCar(painted, spec); yield; shadeGlass(glass, spec); }
  geoCache.set(key, { body: painted, glass });
}
function cachedCarGeometry(body: CarBody, lod: 0 | 1, shaped = false): { body: THREE.BufferGeometry; glass: THREE.BufferGeometry } {
  const key = geoKey(body, lod, shaped);
  if (!geoCache.has(key)) for (const _ of buildParts(body, lod, shaped));
  return geoCache.get(key)!;
}
/** Celá geometrie zůstává pro sloučenou dávku zaparkovaných vozů a její testy. */
export function carBatchGeometry(body: CarBody, lod: 0 | 1, shaped = false): THREE.BufferGeometry {
  const key = geoKey(body, lod, shaped);
  let full = fullCache.get(key);
  if (!full) {
    const spec = BODY_SPECS[body], raw = rawCarGeometry(body, lod, shaped), painted = paintGeometry(raw, spec.paintMask);
    raw.dispose();
    full = shaped && SHAPED_BODIES.has(body) ? shadeCar(painted, spec) : painted;
    fullCache.set(key, full);
  }
  return full;
}
const nearShaped = new Map<CarBody, THREE.BufferGeometry>();
/** Zaparkovaný vůz těsně u kamery: karoserie LOD1, kola a disky z LOD0. */
export function parkedNearGeometry(body: CarBody, shaped = false): THREE.BufferGeometry {
  const soft = shaped && SHAPED_BODIES.has(body), ready = soft ? nearShaped.get(body) : undefined;
  if (ready) return ready;
  const raw = carBodyGeometry(BODY_SPECS[body], 1, PAINT_KEY, true, 'intact', 0), g = paintGeometry(raw, BODY_SPECS[body].paintMask);
  raw.dispose();
  if (!soft) return g;
  nearShaped.set(body, shadeCar(g, BODY_SPECS[body]));
  return g;
}

/** Zbývající kroky upraveného tvaru; jeden krok nejvýš pár ms. */
function* shapeSteps(): Generator<void, void> {
  for (const body of SHAPED_BODIES) {
    for (const lod of [0, 1] as const) if (!geoCache.has(geoKey(body, lod, true))) { yield* buildParts(body, lod, true); yield; }
    if (!fullCache.has(geoKey(body, 1, true))) { carBatchGeometry(body, 1, true); yield; }
    if (!nearShaped.has(body)) { parkedNearGeometry(body, true); yield; }
  }
}
let shaping: Generator<void, void> | null = null;

/**
 * Upravený tvar se počítá, až když ho úroveň chce (na nízké a v Ultra nikdy). Při přepnutí za běhu po kouskách nejméně jeden
 * krok na volání, ať se snímek nezasekne; dokud nejsou všechny, kreslí se dosavadní tvar. `budgetMs` = Infinity: naráz.
 */
export function prepareCarShape(budgetMs = 0): void {
  if (!carShapeWanted() || carShaped()) return;
  const start = performance.now();
  shaping ??= shapeSteps();
  while (!shaping.next().done) if (performance.now() - start >= budgetMs) return;
  shaping = null;
  showCarShape();
}
/** Neprůhledná část dávky; skla se vykreslí až po postavách. */
export function carBatchOpaqueGeometry(body: CarBody, lod: 0 | 1): THREE.BufferGeometry { return cachedCarGeometry(body, lod).body; }
/** Skla ve vlastním průhledném BatchedMeshi. */
export function carBatchGlassGeometry(body: CarBody, lod: 0 | 1): THREE.BufferGeometry { return cachedCarGeometry(body, lod).glass; }

const charredGeoCache = new Map<string, THREE.BufferGeometry>();
/** Ohořelá karoserie pro jednu dávku: stejná geometrie a atributy, jiná barva laku a tmavá světla. */
export function charredCarBatchGeometry(body: CarBody, lod: 0 | 1): THREE.BufferGeometry {
  const key = `${body}|${lod}`;
  let g = charredGeoCache.get(key);
  if (!g) {
    const raw = carBodyGeometry(BODY_SPECS[body], lod, PAINT_KEY, true, 'burnt');
    g = paintGeometry(raw, false);
    raw.dispose();
    charredGeoCache.set(key, g);
  }
  return g;
}

/** svozový vůz blízko kamery v Ultra: stejná karoserie, kulatá kola */
function roundTruckGeometry(): THREE.BufferGeometry {
  const raw = carBodyGeometry({ ...BODY_SPECS.wasteTruck, wheelSegments: ROUND_WHEEL }, 0, PAINT_KEY, true), split = splitCarGlass(raw);
  const body = paintGeometry(split.body, BODY_SPECS.wasteTruck.paintMask);
  raw.dispose(); split.body.dispose(); split.glass.dispose();
  return body;
}

let material: THREE.MeshStandardMaterial | null = null;
/** materiál dávky aut: barvy vrcholů × barva instance jen na lakovaných vrcholech (aPaint) */
export function carBatchMaterial(): THREE.MeshStandardMaterial {
  if (material) return material;
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.3 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aPaint;')
      .replace('#include <color_vertex>', `vColor = vec4(1.0);
#ifdef USE_COLOR
  vColor.rgb *= color.rgb;
#endif
#ifdef USE_BATCHING_COLOR
  vColor = mix(vColor, vColor * getBatchingColor(getIndirectIndex(gl_DrawID)), aPaint);
#endif`);
  };
  applyCarGlass(m);
  applyLampLight(m, 'object');
  m.name = 'car-batch';
  material = m;
  return m;
}

/**
 * Práh čtverce vzdálenosti pro nejvýš `cap` nejbližších (d2 = čtverce vzdáleností kandidátů v prvních n prvcích,
 * pole se přerovná). Kandidát se vybere, když d2 ≤ práh; bez omezení vrací r2.
 */
export function nearestLimit(d2: Float64Array, n: number, cap: number, r2: number): number {
  if (n <= cap) return r2;
  if (cap <= 0) return -1;
  const sub = d2.subarray(0, n);
  sub.sort();
  return Math.min(r2, sub[cap - 1]);
}

/** Plošina a ostatní nehybné díly musí mít stejný formát jako karoserie s koly. */
function fillAttributes(g: THREE.BufferGeometry): void {
  for (const [name, size] of [['aWheel', 3], ['aLamp', 1], ['aWindow', 1]] as const)
    if (!g.hasAttribute(name)) g.setAttribute(name, new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * size), size));
}

/**
 * Dávka aut: pevná zásoba instancí (vytvoří se předem, nepoužité se skryjí), geometrie podle karoserie a LOD.
 * Použití za snímek: `begin()`, `add(...)` pro každé auto, `end()`.
 */
export class CarBatch {
  readonly mesh: THREE.BatchedMesh;
  readonly glassMesh: THREE.BatchedMesh;
  private geoIds = new Map<string, number>();
  private glassGeoIds = new Map<string, number>();
  private geoTris = new Map<number, number>();
  private glassTris = new Map<number, number>();
  private ids: number[] = [];
  private glassIds: number[] = [];
  private used = 0;
  private shown = 0;
  private glassCount = 0;
  /** trojúhelníky a počet instancí LOD0 v posledním snímku (pro testy a měření) */
  tris = 0;
  lod0 = 0;

  /** Ultra: vozy z `roundShapes` mají v LOD0 kulatá kola; tvar se postaví až při prvním použití */
  round = false;
  /** klíč geometrie LOD0 → stavba stejného vozu s kulatými koly (atributy jako u `extras`) */
  readonly roundShapes = new Map<string, () => THREE.BufferGeometry>([['wasteTruck|0', roundTruckGeometry]]);
  /** skla stejných podrobných vozů; bez záznamu platí skla běžného modelu */
  readonly roundGlass = new Map<string, () => THREE.BufferGeometry>();
  private size = { vertices: 0, indices: 0 };
  /** tvar, se kterým jsou teď v dávce geometrie běžných aut */
  private shaped = false;
  private readonly bodies: readonly CarBody[];
  /** materiál vnějších stran skel; vnitřní strany zůstávají průhledné kvůli výhledu z vozu */
  private readonly glassOutside: THREE.Material;
  private glassSize = { vertices: 0, indices: 0 };

  private wheelData?: THREE.DataTexture;
  private readonly damageData: THREE.DataTexture;

  constructor(name: string, readonly capacity: number, animate = false,
    extras: readonly (readonly [string, THREE.BufferGeometry])[] = [], bodies: readonly CarBody[] = CAR_BODIES) {
    const geos: [string, THREE.BufferGeometry][] = [], glassGeos: [string, THREE.BufferGeometry][] = [];
    let nv = 0, ni = 0, gnv = 0, gni = 0;
    this.bodies = bodies;
    // místo v dávce se rezervuje pro větší z obou tvarů, ať jde za běhu vyměnit
    const reserve = new Map<string, [vertices: number, indices: number]>();
    for (const body of bodies) for (const lod of [0, 1] as const) {
      const g = carBatchOpaqueGeometry(body, lod), glass = carBatchGlassGeometry(body, lod), extra = lod === 0 && SHAPED_BODIES.has(body) ? CAR_SHAPE_ROOM : 0;
      const room: [number, number] = [g.attributes.position.count + extra, g.index!.count + extra];
      geos.push([`${body}|${lod}`, g]);
      reserve.set(`${body}|${lod}`, room);
      nv += room[0]; ni += room[1];
      glassGeos.push([`${body}|${lod}`, glass]);
      gnv += glass.attributes.position.count; gni += glass.index!.count;
    }
    for (const [key, g] of extras) {
      fillAttributes(g);
      geos.push([key, g]);
      nv += g.attributes.position.count; ni += g.index!.count;
    }
    this.damageData = new THREE.DataTexture(new Float32Array(capacity * 4 * 3), capacity, 3, THREE.RGBAFormat, THREE.FloatType);
    this.damageData.magFilter = this.damageData.minFilter = THREE.NearestFilter;
    this.damageData.generateMipmaps = false;
    this.damageData.flipY = false;
    this.damageData.needsUpdate = true;
    const base = carBatchMaterial();
    let mat = cloneCarMaterial(base);
    applyCarDamageTexture(mat, this.damageData);
    if (animate) {
      // Jen dávka jedoucích aut; sin/cos jednou na CPU, nikoli pro každý vrchol.
      const data = this.wheelData = new THREE.DataTexture(new Float32Array(capacity * 4), capacity, 1, THREE.RGBAFormat, THREE.FloatType);
      data.magFilter = data.minFilter = THREE.NearestFilter;
      data.generateMipmaps = false;
      data.flipY = false;
      const previous = mat.onBeforeCompile;
      const key = mat.customProgramCacheKey();
      mat.onBeforeCompile = (sh, renderer) => {
        previous.call(mat, sh, renderer);
        sh.uniforms.wheelData = { value: data };
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', `#include <common>
attribute vec3 aWheel;
uniform sampler2D wheelData;
vec3 wheelRotate(vec3 v, vec4 sc) {
  v.yz = mat2(sc.y, sc.x, -sc.x, sc.y) * v.yz;
  if (aWheel.z > 0.) v.xz = mat2(sc.w, -sc.z, sc.z, sc.w) * v.xz;
  return v;
}`)
          .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
vec4 sc;
if (aWheel.y > 0.) {
  sc = texelFetch(wheelData, ivec2(int(getIndirectIndex(gl_DrawID)), 0), 0);
  objectNormal = wheelRotate(objectNormal, sc);
}`)
          .replace('#include <begin_vertex>', `#include <begin_vertex>
if (aWheel.y > 0.) transformed = aWheel + wheelRotate(transformed - aWheel, sc);`);
      };
      mat.customProgramCacheKey = () => key + '|kola';
    }
    // Sklo je oboustranné a průhledné: s DoubleSide ho three.js kreslí nadvakrát a u obou průchodů přepne stranu
    // s needsUpdate, takže každý snímek dvakrát hledá program. Dva stálé materiály nad skupinami geometrie
    // kreslí totéž ve stejném pořadí (nejdřív zadní, pak přední strany) bez hledání.
    const glassMats = [THREE.BackSide, THREE.FrontSide].map((side) => {
      const m = cloneCarMaterial(carGlassMaterial(base));
      m.side = side;
      applyCarDamageTexture(m, this.damageData);
      return m;
    });
    this.glassOutside = glassMats[1];
    this.size = { vertices: nv, indices: ni };
    this.glassSize = { vertices: gnv, indices: gni };
    this.mesh = new THREE.BatchedMesh(capacity, nv, ni, mat);
    // Lak i pohyb kol čtou data původní instance.
    compactFallbackInstances(this.mesh);
    for (const [key, g] of geos) {
      const id = this.mesh.addGeometry(g, ...(reserve.get(key) ?? []));
      this.geoIds.set(key, id);
      this.geoTris.set(id, triCount(g));
    }
    this.glassMesh = new THREE.BatchedMesh(capacity, gnv, gni, glassMats as unknown as THREE.Material); // typ zná jen jeden materiál, skupiny umí
    compactFallbackInstances(this.glassMesh);
    for (const [key, g] of glassGeos) {
      const id = this.glassMesh.addGeometry(g);
      this.glassGeoIds.set(key, id);
      this.glassTris.set(this.geoIds.get(key)!, triCount(g));
    }
    this.splitGlassSides();
    const first = this.geoIds.get(`${bodies[0]}|1`)!;
    const firstGlass = this.glassGeoIds.get(`${bodies[0]}|1`)!;
    const white = new THREE.Color(1, 1, 1);
    for (let i = 0; i < capacity; i++) {
      const id = this.mesh.addInstance(first);
      const glassId = this.glassMesh.addInstance(firstGlass);
      // barvy instancí od začátku (program s USE_BATCHING_COLOR se předkompiluje při načítání)
      this.mesh.setColorAt(id, white);
      this.glassMesh.setColorAt(glassId, white);
      this.mesh.setVisibleAt(id, false);
      this.glassMesh.setVisibleAt(glassId, false);
      this.ids.push(id);
      this.glassIds.push(glassId);
    }
    this.mesh.name = name;
    this.mesh.sortObjects = false;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = true;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.customDepthMaterial = shadowDepth.batchedColor;
    this.glassMesh.name = `${name}-glass`;
    this.glassMesh.sortObjects = true;
    this.glassMesh.frustumCulled = false;
    this.glassMesh.castShadow = false;
    this.glassMesh.receiveShadow = false;
    this.glassMesh.matrixAutoUpdate = false;
  }

  private splitGlassSides(): void {
    const g = this.glassMesh.geometry;
    g.clearGroups();
    g.addGroup(0, Infinity, 0);
    g.addGroup(0, Infinity, 1);
  }

  /** id geometrie karoserie a LOD v dávce */
  geometryId(body: CarBody, lod: 0 | 1): number { return this.geoIds.get(`${body}|${lod}`)!; }

  begin(): void { this.used = 0; this.glassCount = 0; this.tris = 0; this.lod0 = 0; if (this.shaped !== carShaped()) this.reshape(); }

  /** Přepnutí úrovně grafiky: geometrie běžných aut se vymění na svém místě v dávce. */
  private reshape(): void {
    const shaped = carShaped();
    this.glassOutside.opacity = shaped ? CAR_GLASS.outside : CAR_GLASS.plain;
    for (const body of this.bodies) for (const lod of [0, 1] as const) {
      if (!SHAPED_BODIES.has(body)) continue;
      const id = this.geoIds.get(`${body}|${lod}`)!, { body: g, glass } = cachedCarGeometry(body, lod, shaped);
      this.mesh.setGeometryAt(id, g);
      this.glassMesh.setGeometryAt(this.glassGeoIds.get(`${body}|${lod}`)!, glass);
      this.geoTris.set(id, triCount(g));
    }
    this.shaped = shaped;
  }

  /** přidá auto (matice ve světě, barva laku); false = dávka je plná */
  add(body: CarBody, lod: 0 | 1, matrix: THREE.Matrix4, color: THREE.Color, roll = 0, steer = 0, damage?: CarDamageState, glass = true): boolean {
    return this.addGeometry(`${body}|${lod}`, lod, matrix, color, roll, steer, damage, glass);
  }

  addCustom(key: string, lod: 0 | 1, matrix: THREE.Matrix4, color: THREE.Color, roll = 0, steer = 0, damage?: CarDamageState, glass = true): boolean {
    return this.addGeometry(key, lod, matrix, color, roll, steer, damage, glass);
  }

  /** geometrie s kulatými koly; dávka kvůli ní jednou naroste, mimo Ultra zůstává malá */
  private roundId(key: string): number | undefined {
    const make = this.roundShapes.get(key), plain = this.geoIds.get(key);
    if (!make || plain === undefined) return undefined;
    const name = `${key.split('|')[0]}|round|0`, known = this.geoIds.get(name);
    if (known !== undefined) return known;
    const g = make(), size = this.size;
    fillAttributes(g);
    size.vertices += g.attributes.position.count; size.indices += g.index!.count;
    this.mesh.setGeometrySize(size.vertices, size.indices);
    const id = this.mesh.addGeometry(g);
    this.geoIds.set(name, id);
    this.geoTris.set(id, triCount(g));
    this.glassTris.set(id, this.glassTris.get(plain) ?? 0);
    const panes = this.roundGlass.get(key)?.(), panesSize = this.glassSize;
    if (panes) {
      fillAttributes(panes);
      panesSize.vertices += panes.attributes.position.count; panesSize.indices += panes.index!.count;
      this.glassMesh.setGeometrySize(panesSize.vertices, panesSize.indices);
      this.splitGlassSides(); // zvětšená dávka má novou geometrii bez skupin
      this.glassGeoIds.set(name, this.glassMesh.addGeometry(panes));
      this.glassTris.set(id, triCount(panes));
      panes.dispose();
    }
    g.dispose();
    return id;
  }

  private addGeometry(key: string, lod: 0 | 1, matrix: THREE.Matrix4, color: THREE.Color, roll: number, steer: number, damage?: CarDamageState, glass = true): boolean {
    if (this.used >= this.ids.length) return false;
    const fine = this.round && !lod ? this.roundId(key) : undefined, gid = fine ?? this.geoIds.get(key);
    if (gid === undefined) return false;
    const slot = this.used++, m = this.mesh, id = this.ids[slot], glassId = this.glassIds[slot];
    if (id !== glassId) throw new Error('Dávky karoserie a skel mají rozdílné indexy instancí');
    if (m.getGeometryIdAt(id) !== gid) m.setGeometryIdAt(id, gid);
    m.setMatrixAt(id, matrix);
    m.setColorAt(id, color);
    const pixels = this.damageData.image.data as Float32Array;
    const a = id * 4, b = (this.capacity + id) * 4, c = (this.capacity * 2 + id) * 4;
    pixels[a] = damage?.x ?? 0; pixels[a + 1] = damage?.y ?? 0; pixels[a + 2] = damage?.z ?? 0; pixels[a + 3] = damage?.depth ?? 0;
    pixels[b] = damage?.nx ?? 0; pixels[b + 1] = damage?.ny ?? 0; pixels[b + 2] = damage?.nz ?? 1; pixels[b + 3] = damage?.radius ?? 0.5;
    pixels[c] = damage?.brokenMask ?? 0; pixels[c + 1] = damage?.hazards ? 1 : 0;
    pixels[c + 2] = damage?.strength ?? 0; pixels[c + 3] = damage ? 1 : 0;
    const glassGid = (fine === undefined ? undefined : this.glassGeoIds.get(`${key.slice(0, -2)}|round|0`)) ?? this.glassGeoIds.get(key);
    if (glass && glassGid !== undefined) {
      if (this.glassMesh.getGeometryIdAt(glassId) !== glassGid) this.glassMesh.setGeometryIdAt(glassId, glassGid);
      this.glassMesh.setMatrixAt(glassId, matrix);
      this.glassMesh.setColorAt(glassId, color);
      if (!this.glassMesh.getVisibleAt(glassId)) this.glassMesh.setVisibleAt(glassId, true);
      this.glassCount++;
    } else if (this.glassMesh.getVisibleAt(glassId)) this.glassMesh.setVisibleAt(glassId, false);
    if (this.wheelData) {
      const a = this.wheelData.image.data as Float32Array, i = id * 4;
      a[i] = Math.sin(roll); a[i + 1] = Math.cos(roll);
      a[i + 2] = Math.sin(steer); a[i + 3] = Math.cos(steer);
    }
    if (!m.getVisibleAt(id)) m.setVisibleAt(id, true);
    this.tris += this.geoTris.get(gid)! + (glass && glassGid !== undefined ? this.glassTris.get(gid)! : 0);
    if (!lod) this.lod0++;
    return true;
  }

  /** skryje instance nepoužité v tomto snímku */
  end(): void {
    for (let i = this.used; i < this.shown; i++) this.mesh.setVisibleAt(this.ids[i], false);
    for (let i = this.used; i < this.shown; i++) this.glassMesh.setVisibleAt(this.glassIds[i], false);
    if (this.used) {
      this.damageData.needsUpdate = true;
      if (this.wheelData) this.wheelData.needsUpdate = true;
    }
    this.shown = this.used;
    this.mesh.visible = this.used > 0;
    this.glassMesh.visible = this.glassCount > 0;
  }

  /** Uvolní i vlastní zdroje dávky (klony materiálů a datové textury); jen pro jednorázové dávky. */
  dispose(): void {
    this.mesh.dispose(); this.glassMesh.dispose();
    for (const m of [this.mesh.material, this.glassMesh.material].flat()) m.dispose();
    this.damageData.dispose(); this.wheelData?.dispose();
  }

  /** počet aut v posledním snímku */
  get count(): number { return this.used; }

  /** geometrie karoserie instance i (pro testy) */
  bodyAt(i: number): { body: CarBody; lod: number } | null {
    if (i >= this.used) return null;
    const gid = this.mesh.getGeometryIdAt(this.ids[i]);
    for (const [k, v] of this.geoIds) if (v === gid) {
      const [body, mode, customLod] = k.split('|');
      return { body: body as CarBody, lod: +(customLod ?? mode) };
    }
    return null;
  }
}
