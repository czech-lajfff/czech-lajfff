import { vysehradRock } from './vysehradRock';
import { LandmarkQueue, PLACE_BUDGET_MS, PLACE_TRAVEL_R, siteRadius, type LandmarkArea, type PendingLandmark } from './landmarkQueue';
import { adventChains, adventNeedles, chainNear, farFence, FIR_NEAR, FIR_TIERS, firCone, firTrunk, needleMaterial } from './adventTree';
import * as THREE from 'three';
import { addMillWheelCollision, KAMPA_MILL_WHEEL, kampaMillWheel, MILL_WHEEL_PART } from './kampaMillWheel';
import { createWallensteinGarden } from './wallensteinGarden';
import { landmarkFloors } from './landmarkFloors';
import { marketHutParts } from '../attractions/marketHut';
import { toLocal } from '../geo/proj';
import { PALACKEHO_FRAME } from './palackehoLayout';
import type { Buildings } from './Buildings';
import type { Collision } from './Collision';
import type { Bridges } from './Bridges';
import { pointInRing } from '../core/util';
import type { WorldStream } from './WorldStream';
import { buildJosefovCemetery } from './josefovCemetery';
import { cemeteryLayout, CEMETERY_CENTER } from './josefovCemeteryLayout';
import { charlesUltraData, mergeGeos } from './Bridges';
import { ColorBatch, packGeometry, setNormal } from './colorBatch';
import { addDoor, doorDepth, paintDoor, withDoor } from './lodDither';
import { addLandmarkSurface, withAshlar, withGlassSnow, withLandmarkSurface } from './landmarkSurface';
import { LOD_DIST, LOD_BAND, lodLevel, lodSteps } from './viewLod';
import { TOWERS, marketStallPlaces, siteZone, type TowerSite } from './landmarkRules';
import { marketLayout } from '../city/ultra/marketLayout';
import { MarketStalls } from './marketStalls';
import { TOWER_MODELS, TowerKit } from './towerModels';
import { modelBox, ultraBox } from './modelBox';
import { betlemskaKaple, CHAPEL_JOIN } from './betlemskaKaple';
import { addStrahovCollision } from './strahovMonastery';
import { setZofinFloor } from './zofinModel';
import { zofinInView } from './zofinLayout';
import { DIAL_RE, ORLOJ } from './orlojModel';
import { orlojState, processionPose, PROCESSION_S } from './orlojLogic';
import { toWorld as castleWorld } from './castle/castleMesh';
import { CASTLE_ULTRA, FRAME } from './castle/castlePlan';
import { BUTTRESS_SITE } from './castle/cathedralPiers';
import { CATHEDRAL_BOXES } from './castle/cathedralPlan';
import { CHARLES_LAMPS, CHARLES_STATUES } from '../data/charlesBridge';
import { lampSpots, statueFrames, statueZone, type LampSpot } from './charlesLayout';
import { figureSize, type CharlesFigures } from './charlesFigures';
import { charlesStatue, charlesStatuePedestal, PEDESTAL_DEPTH } from './charlesStatues';
import { applyFloodlight, floodUniforms, setDimZone, setStreetLit, STREET_LIT } from './floodlight';
import { packTheatreNight } from './theatreNightProfile';
import type { CameraBox } from '../player/cameraObstruction';
import { applyLampLight } from './lampLight';
import { treeTexture } from './trees';
import { bridgeLampAnchors, type BridgeLampAnchor } from './bridgeDecorationLayout';
import { bridgeLampModel } from './bridgeDecorationModels';
import { PETRIN_LAT, PETRIN_LON, petrinCollision, petrinTower, setPetrinNightState, syncPetrinAtlas } from './petrinTower';
import { isOpenAt, petrinTowerHours } from '../attractions/calendar';
import { applySnow } from './surfaceWeather';
import { exhibitionViewRange } from './exhibitionModels';
import { jewishClockAngles } from './jewishTownHallClock';

const EXHIBITION_KEYS = ['industrialPalace', 'hanauPavilion'] as const;

/** jas teplé záře stánků vánočního trhu v noci (podíl slavnostního nasvícení) */
const MARKET_GLOW = 0.35;

/**
 * Sloučí statické meshe objektu podle materiálu (méně draw callů: věž ze 7 meshů → 2–3).
 * InstancedMesh a objekty se jménem 'anim' zůstávají samostatně.
 */
function mergeByMaterial(obj: THREE.Object3D): void {
  obj.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(obj.matrixWorld).invert();
  const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const remove: THREE.Object3D[] = [];
  obj.traverse((o) => {
    const m = o as THREE.Mesh;
    if (o === obj || !m.isMesh || (m as THREE.InstancedMesh).isInstancedMesh || o.name === 'anim' || Array.isArray(m.material)) return;
    const g = m.geometry.clone();
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
    (byMat.get(m.material) ?? byMat.set(m.material, []).get(m.material)!).push(g);
    remove.push(o);
  });
  if (remove.length < 2) return;
  for (const o of remove) o.parent?.remove(o);
  for (const [mat, geos] of byMat) {
    const mesh = new THREE.Mesh(mergeGeos(geos), mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    obj.add(mesh);
  }
}

function writeLandmarkColors(mesh: THREE.Mesh, colors: Float32Array, start: number): void {
  const [red, green, blue] = packTheatreNight((mesh.material as THREE.MeshStandardMaterial).color, mesh.userData.theatreNightPart);
  const { position, shade } = mesh.geometry.attributes;
  for (let i = 0; i < position.count; i++) {
    const factor = shade ? shade.getX(i) : 1, offset = start + i * 3;
    colors[offset] = red * factor;
    colors[offset + 1] = green * factor;
    colors[offset + 2] = blue * factor;
  }
}

/** Geometrie jedné plochy: zdrojové vrcholy se transformují přímo ve výřezu cílového pole. */
function mergeLandmarkMeshes(meshes: THREE.Mesh[]): THREE.BufferGeometry {
  const plain = (attr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute) =>
    attr instanceof THREE.BufferAttribute && attr.array instanceof Float32Array && attr.itemSize === 3 && !attr.normalized;
  if (!meshes.every(m => plain(m.geometry.attributes.position) && plain(m.geometry.attributes.normal))) {
    // Méně obvyklé atributy zachovají původní převod v jejich vlastním formátu.
    return mergeGeos(meshes.map(m => {
      const g = new THREE.BufferGeometry(), src = m.geometry;
      g.setAttribute('position', src.attributes.position.clone());
      g.setAttribute('normal', src.attributes.normal.clone());
      if (src.index) g.setIndex(src.index.clone());
      g.applyMatrix4(m.matrixWorld);
      const colors = new Float32Array(g.attributes.position.count * 3);
      writeLandmarkColors(m, colors, 0);
      g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      return g;
    }));
  }
  let vertices = 0, indices = 0;
  for (const { geometry } of meshes) {
    vertices += geometry.attributes.position.count;
    indices += geometry.index?.count ?? geometry.attributes.position.count;
  }
  const pos = new Float32Array(vertices * 3), nor = new Float32Array(vertices * 3);
  const col = new Float32Array(vertices * 3), idx = new Uint32Array(indices);
  const normalMatrix = new THREE.Matrix3();
  let vertex = 0, index = 0;
  for (const mesh of meshes) {
    const src = mesh.geometry, count = src.attributes.position.count;
    const start = vertex * 3, end = start + count * 3;
    pos.set(src.attributes.position.array, start);
    nor.set(src.attributes.normal.array, start);
    new THREE.BufferAttribute(pos.subarray(start, end), 3).applyMatrix4(mesh.matrixWorld);
    new THREE.BufferAttribute(nor.subarray(start, end), 3).applyNormalMatrix(normalMatrix.getNormalMatrix(mesh.matrixWorld));

    writeLandmarkColors(mesh, col, start);
    const sourceIndex = src.index?.array;
    if (sourceIndex) for (let i = 0; i < sourceIndex.length; i++) idx[index++] = vertex + sourceIndex[i];
    else for (let i = 0; i < count; i++) idx[index++] = vertex + i;
    vertex += count;
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(col, 3));
  merged.setIndex(new THREE.BufferAttribute(idx, 1));
  merged.computeBoundingSphere();
  return merged;
}

/** instance jedné úrovně detailu: dávka, id instance a geometrie */
/**
 * `rest`/`work`: pohyblivý díl bez WEBGL_multi_draw (`compact`) má polohu upečenou v geometrii, ne v matici instance
 * (klidová geometrie ve světě a pracovní kopie pro přepočet), aby měl jednotkovou matici a náhrada ho kreslila se
 * zbytkem památky
 */
interface LevelInstance { batch: ColorBatch; id: number; geo: number; rest?: THREE.BufferGeometry; work?: THREE.BufferGeometry }

/** díl památky v jedné dávce: instance po úrovních detailu (null = na té úrovni díl chybí) */
interface BatchSlot { inst: (LevelInstance | null)[] }

/** pohyblivý díl památky (`userData.part`): klidová poloha ve světě `world` (a inverze), instance v dávkách */
interface PartSlots { world: THREE.Matrix4; worldInv: THREE.Matrix4; slots: BatchSlot[]; /** poslední poloha ze `setPart` (podrobný model Ultra ji opakuje) */ local: THREE.Matrix4 }

/**
 * Památka v dávkách: geometrie každé úrovně detailu je v souřadnicích světa a má vlastní instanci, viditelná je
 * jen instance aktuální úrovně. Statické díly mají jednotkovou matici, pohyblivé díly (orloj) v klidu také, jinak
 * matici `world · pohyb · world⁻¹`. Stejná matice a geometrie za sebou v dávce dovolí náhradě multi_draw
 * (Firefox, core/multiDrawFallback.ts) kreslit sousední památky jedním rozsahem.
 */
export interface LandmarkEntry {
  /** světová matice památky (rámec modelu) */
  readonly matrix: THREE.Matrix4;
  /** střed obalové koule plného modelu ve světě a její poloměr (vzdálenost pro LOD) */
  readonly center: THREE.Vector3;
  readonly radius: number;
  detailScale?: number;
  /** počet úrovní detailu (1 = bez LOD) */
  readonly levels: number;
  /** aktuální úroveň detailu */
  level: number;
  /** skrytá památka (setVisible; LOD ji neodkryje) */
  hidden?: boolean;
  /** Mimo dohled; nezávislé na skrytí při předání zástupce přesnému modelu. */
  culled?: boolean;
  steps?: number;
  /** Shodná silueta napříč LOD: přepnout bez dvojí geometrie. */
  discreteLod?: boolean;
  handoff?: boolean;
  /** Podrobný model vrhá mimo Ultra stín svou úrovní 1 (`TowerSite.coarseShadow`). */
  coarseShadow?: boolean;
  readonly slots: BatchSlot[];
  readonly parts: Map<string, PartSlots>;
  updateView?: (cam: THREE.Vector3) => void;
}

type SurfaceKind = 'matte' | 'semi' | 'metal';
const SURFACES: Record<SurfaceKind, { roughness: number; metalness: number; vertices: number }> = {
  matte: { roughness: 0.9, metalness: 0, vertices: 32768 },
  semi: { roughness: 0.65, metalness: 0.3, vertices: 16384 },
  metal: { roughness: 0.3, metalness: 0.9, vertices: 8192 },
};

/** od téhle vzdálenosti se sochy Karlova mostu vymění za podrobnější, aniž by si toho hráč všiml */
const CARVE_DIST = 220;
const NO_FACING = new THREE.Vector3();
/** je socha blízko před kamerou, takže by výměna byla vidět? (nulový směr = vidět je všude) */
export function inCarveView(statue: THREE.Vector3, cam: THREE.Vector3, facing: THREE.Vector3): boolean {
  const d = cam.distanceTo(statue);
  return d < CARVE_DIST && (statue.x - cam.x) * facing.x + (statue.y - cam.y) * facing.y + (statue.z - cam.z) * facing.z >= -0.15 * d;
}

/**
 * Památky v dávkách podle druhu povrchu. S WEBGL_multi_draw zůstávají tři dávky; bez něj `compact`
 * používá společnou dávku pro všechny povrchy i LOD. Viditelné rozsahy spojí náhrada multi_draw;
 * parametry povrchu stejně jako barva a maska LOD patří k vrcholům, ne k instanci.
 */
export class LandmarkBatches {
  private readonly sets: Partial<Record<SurfaceKind, ColorBatch>> = {};
  /** všechny dávky (ladění, počty instancí) */
  readonly all: ColorBatch[] = [];
  /** památky s více úrovněmi detailu (updateLod) */
  readonly withLod: LandmarkEntry[] = [];

  /**
   * `flood`: jas nočního nasvícení (world/floodlight.ts; 1 = slavnostní nasvícení památek, 0 = žádné),
   * `eager`: dávky všech povrchů hned (jinak až s první geometrií daného povrchu)
   */
  constructor(private readonly group: THREE.Group, private readonly compact = false, private readonly opts: { flood?: number; eager?: boolean } = {}) {
    if (opts.eager !== false) for (const k of Object.keys(SURFACES) as SurfaceKind[]) this.batch(k);
  }

  get matte(): ColorBatch { return this.batch('matte'); }
  get semi(): ColorBatch { return this.batch('semi'); }
  get metal(): ColorBatch { return this.batch('metal'); }

  private batch(kind: SurfaceKind, shared?: ColorBatch): ColorBatch {
    if (shared) return shared;
    const key = this.compact ? 'matte' : kind;
    let b = this.sets[key];
    if (!b) {
      const s = SURFACES[key];
      const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: s.roughness, metalness: s.metalness });
      if ((this.opts.flood ?? 1) > 0) applyFloodlight(m, 'landmarks', this.opts.flood ?? 1);
      applySnow(m, 0.9, true);
      // stánky trhu stojí mezi lampami; věže mají vlastní reflektory, sochy na mostě čtou lucerny v zóně ztlumení
      if ((this.opts.flood ?? 1) < 1) applyLampLight(m, 'object');
      withDoor(m);
      if ((this.opts.flood ?? 1) === 1) withGlassSnow(m);
      if ((this.opts.flood ?? 1) === 1 && key === 'matte') withAshlar(m);
      if (this.compact) withLandmarkSurface(m);
      // Od začátku 32bitové indexy: společná dávka všech úrovní snadno přesáhne 65 535 vrcholů.
      b = this.sets[key] = new ColorBatch(m, {
        name: `landmarks:${key}`, vertices: this.compact ? 65536 : s.vertices,
      });
      b.mesh.customDepthMaterial = doorDepth;
      if (this.compact) b.mesh.userData.fallbackCompact = true;
      this.castCoarse(b.mesh);
      this.all.push(b);
      this.group.add(b.mesh);
    }
    return b;
  }

  /** instance po dávkách, které se ve stínovém průchodu vymění: [úroveň 0, úroveň 1], −1 = plocha v úrovni chybí; null = přepočítat */
  private swaps: Map<THREE.BatchedMesh, number[]> | null = null;

  private shadowSwaps(): Map<THREE.BatchedMesh, number[]> {
    if (this.swaps) return this.swaps;
    const out = this.swaps = new Map<THREE.BatchedMesh, number[]>();
    const add = (s: BatchSlot) => {
      const near = s.inst[0], far = s.inst[1];
      const any = near ?? far;
      if (!any) return;
      const { mesh } = any.batch, list = out.get(mesh) ?? out.set(mesh, []).get(mesh)!;
      list.push(near ? near.id : -1, far ? far.id : -1);
    };
    for (const e of this.withLod) {
      if (!castsCoarse(e)) continue;
      e.slots.forEach(add);
      for (const p of e.parts.values()) p.slots.forEach(add);
    }
    return out;
  }

  /**
   * Památky s `coarseShadow` vrhají mimo Ultra stín úrovní 1. Bod stínové mapy má ve střední kvalitě 18 cm a ve vysoké 9 cm,
   * prvky fasád a figury z úrovně 0 se v ní ztratí. Viditelnost se mění přímo v seznamu instancí:
   * `setVisibleAt` by náhradě multi_draw hlásil změnu a ta by v každém snímku skládala indexy znovu.
   */
  private castCoarse(mesh: THREE.BatchedMesh): void {
    const info = (mesh as unknown as { _instanceInfo: { visible: boolean }[] })._instanceInfo;
    const swap = (coarse: boolean) => {
      const list = this.shadowSwaps().get(mesh);
      if (list) for (let i = 0; i < list.length; i += 2) {
        if (list[i] >= 0) info[list[i]].visible = !coarse;
        if (list[i + 1] >= 0) info[list[i + 1]].visible = coarse;
      }
    };
    let swapped = false;
    mesh.onBeforeShadow = (...a) => {
      swapped = !this.fullDetail;
      if (swapped) swap(true);
      THREE.BatchedMesh.prototype.onBeforeShadow.apply(mesh, a);
    };
    mesh.onAfterShadow = () => { if (swapped) swap(false); swapped = false; };
  }

  private kindOf(m: THREE.Material): SurfaceKind | null {
    const s = m as THREE.MeshStandardMaterial;
    if (!s.isMeshStandardMaterial || s.map || s.transparent || s.emissive.getHex() !== 0 || s.vertexColors) return null;
    return s.metalness >= 0.6 ? 'metal' : s.metalness >= 0.15 ? 'semi' : 'matte';
  }

  /**
   * Přesune statické meshe objektu (ne InstancedMesh, ne 'anim', ne svítící/průhledné) do dávek; zbytek sloučí
   * podle materiálu. Objekt musí mít konečnou polohu. `lods` jsou hrubší úrovně téhož modelu ve stejném lokálním
   * rámci (poloha a natočení se převezmou z `obj`, do scény se nepřidávají). Podstrom s `userData.part` (jméno)
   * je pohyblivý díl: vlastní instance, hýbe se přes `setPart`; `userData.moving` = díl se hýbe stále (v dávce až
   * za díly, které jsou většinu času v klidu). `oneSurface` zachová čistě matný povrch vzdálených zástupců.
   * Optional `shared` appends every LOD to an existing ColorBatch instead of creating a renderer mesh.
   */
  add(obj: THREE.Object3D, lods: THREE.Object3D[] = [], oneSurface = false, shared?: ColorBatch): LandmarkEntry {
    obj.updateMatrixWorld(true);
    const matrix = obj.matrixWorld.clone();
    const inv = matrix.clone().invert();
    const levels = [obj, ...lods];
    const levelMeshes: Map<string, THREE.Mesh[]>[] = [];
    const partWorld = new Map<string, THREE.Matrix4>();
    const kindByKey = new Map<string, SurfaceKind>();
    const moving = new Set<string>();
    const remove: THREE.Object3D[] = [];
    levels.forEach((root, level) => {
      if (level > 0) { root.position.setFromMatrixPosition(matrix); root.quaternion.setFromRotationMatrix(matrix); root.scale.set(1, 1, 1); root.updateMatrixWorld(true); }
      const byKey = new Map<string, THREE.Mesh[]>();
      levelMeshes.push(byKey);
      root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh || (m as THREE.InstancedMesh).isInstancedMesh || o.name === 'anim' || Array.isArray(m.material)) return;
        const sourceKind = this.kindOf(m.material);
        if (!sourceKind) return;
        const kind = oneSurface ? 'matte' : sourceKind;
        // nejbližší předek s userData.part (pohyblivý díl), jinak statická část památky
        let part: THREE.Object3D | null = null;
        for (let p: THREE.Object3D | null = o; p && p !== root.parent; p = p.parent) if (typeof p.userData.part === 'string') { part = p; break; }
        const name = part ? (part.userData.part as string) : '';
        // klidová poloha dílu podle plného modelu (hrubší úrovně mají díly ve stejném rámci)
        if (part && !partWorld.has(name)) partWorld.set(name, part.matrixWorld.clone());
        if (part?.userData.moving) moving.add(name);
        const key = `${name}|${kind}`;
        kindByKey.set(key, kind);
        (byKey.get(key) ?? byKey.set(key, []).get(key)!).push(m);
        if (level === 0) remove.push(o);
      });
    });
    for (const o of remove) o.parent?.remove(o);
    const entry: LandmarkEntry = { matrix, center: new THREE.Vector3(), radius: 0, levels: levels.length, level: 0, slots: [], parts: new Map() };
    // obalová koule statických dílů plného modelu v rámci památky (vzdálenost pro LOD nezávislá na natočení)
    const box = new THREE.Box3(), pt = new THREE.Vector3();
    // pořadí v dávce: statické díly, díly v klidu (mimo animaci jednotková matice), nakonec stále pohyblivé
    // (`userData.moving`); sousední geometrie se stejnou maticí kreslí náhrada multi_draw jedním rozsahem
    const rank = (key: string) => { const n = key.slice(0, key.indexOf('|')); return !n ? 0 : moving.has(n) ? 2 : 1; };
    // co už je v dávkách, se po chybě smaže: napůl postavená památka se nesmí ukázat
    const added: { batch: ColorBatch; geo: number; instances: number }[] = [];
    try {
      for (const [key, kind] of [...kindByKey].sort((a, b) => rank(a[0]) - rank(b[0]))) {
        const name = key.slice(0, key.indexOf('|'));
        const slot: BatchSlot = { inst: [] };
        levelMeshes.forEach((byKey, level) => {
          const list = byKey.get(key);
          if (!list) { slot.inst.push(null); return; }
          const merged = mergeLandmarkMeshes(list);
          if (!name && level === 0) {
            const pos = merged.attributes.position;
            for (let i = 0; i < pos.count; i++) box.expandByPoint(pt.fromBufferAttribute(pos, i).applyMatrix4(inv));
          }
          const batch = this.batch(kind, shared);
          // A shared bridge batch keeps its own shading and has no landmark-surface attribute.
          if (this.compact && !shared) addLandmarkSurface(merged, SURFACES[kind]);
          // The bridge material has no screen-door shader; do not add an unused vertex attribute.
          if (!shared) addDoor(merged);
          const geo = batch.addGeometry(merged);
          const own = { batch, geo, instances: 0 };
          added.push(own);
          const id = batch.addInstance(geo);
          own.instances = 1;
          if (level > 0) batch.setVisible(id, false);
          const li: LevelInstance = { batch, id, geo };
          if (name && this.compact) {
            li.rest = merged;
            // pracovní kopie ve formátu dávky; polohy a normály do ní přepisuje bakePart
            li.work = packGeometry(merged).setAttribute('position', merged.attributes.position.clone());
          }
          slot.inst.push(li);
        });
        if (!name) entry.slots.push(slot);
        else {
          let p = entry.parts.get(name);
          if (!p) { const world = partWorld.get(name)!; entry.parts.set(name, (p = { world, worldInv: world.clone().invert(), slots: [], local: new THREE.Matrix4() })); }
          p.slots.push(slot);
        }
      }
      if (!box.isEmpty()) {
        const sphere = box.getBoundingSphere(new THREE.Sphere());
        (entry as { radius: number }).radius = sphere.radius;
        entry.center.copy(sphere.center).applyMatrix4(matrix);
      } else entry.center.setFromMatrixPosition(matrix);
      if (levels.length > 1) this.withLod.push(entry);
      this.swaps = null;
      mergeByMaterial(obj);
    } catch (error) {
      for (const a of added) a.batch.deleteGeometry(a.geo, a.instances);
      const at = this.withLod.indexOf(entry);
      if (at >= 0) this.withLod.splice(at, 1);
      this.swaps = null;
      throw error;
    }
    return entry;
  }

  /** smaže záznam z `add` i s geometrií v dávkách (vrácení nedokončeného zveřejnění) */
  remove(e: LandmarkEntry): void {
    for (const slots of [e.slots, ...[...e.parts.values()].map((p) => p.slots)])
      for (const s of slots) for (const li of s.inst) if (li) li.batch.deleteGeometry(li.geo);
    const at = this.withLod.indexOf(e);
    if (at >= 0) this.withLod.splice(at, 1);
    this.swaps = null;
  }

  /** místo pro geometrii, která přijde za běhu */
  reserve(size: Record<SurfaceKind, [vertices: number, indices: number]>): void {
    if (this.compact) { const all = Object.values(size); this.batch('matte').reserve(all.reduce((s, v) => s + v[0], 0), all.reduce((s, v) => s + v[1], 0)); return; }
    for (const kind of Object.keys(size) as SurfaceKind[]) this.batch(kind).reserve(...size[kind]);
  }

  /** po načtení: dávky na skutečnou velikost (ColorBatch.trim) */
  trim(): void {
    for (const b of this.all) b.trim();
    for (const b of this.linked) b.trim();
  }

  /** vymění geometrii nehybné památky za jinou se stejnými úrovněmi; záznam (viditelnost, předání do Ultra) zůstává */
  replace(e: LandmarkEntry, obj: THREE.Object3D, lods: THREE.Object3D[]): void {
    const next = this.add(obj, lods);
    this.withLod.splice(this.withLod.indexOf(next), 1);
    for (const s of e.slots) for (const li of s.inst) if (li) li.batch.deleteGeometry(li.geo);
    e.slots.splice(0, e.slots.length, ...next.slots);
    (e as { radius: number }).radius = next.radius;
    e.center.copy(next.center);
    this.applyLevel(e);
  }

  /** skryje nebo ukáže památku (všechny díly aktuální úrovně; zástupce věže na dálku po umístění přesného modelu) */
  setVisible(e: LandmarkEntry, on: boolean): void {
    e.hidden = !on;
    this.applyLevel(e);
  }

  setCulled(e: LandmarkEntry, culled: boolean): void {
    if (!!e.culled === culled) return;
    e.culled = culled;
    this.applyLevel(e);
  }

  setLevel(e: LandmarkEntry, level: number, steps = 0): void {
    level = Math.min(e.levels - 1, Math.max(0, level));
    if (e.level === level && (e.steps ?? 0) === steps) return;
    e.level = level;
    e.steps = steps;
    this.applyLevel(e);
  }

  private applyLevel(e: LandmarkEntry): void {
    const n = e.steps ?? 0, coarse = castsCoarse(e);
    this.swaps = null;
    const apply = (s: BatchSlot) => s.inst.forEach((li, l) => {
      if (!li) return;
      const visible = !e.hidden && !e.culled && (l === e.level || (n > 0 && l === e.level + 1));
      li.batch.setVisible(li.id, visible);
      // skrytá úroveň 1 může vrhat stín, nesmí jí proto zůstat maska z posledního přechodu
      if (!visible && !(coarse && l === 1)) return;
      const v = !visible ? 0 : l === e.level ? n : -n;
      const mesh = li.batch.mesh, r = mesh.getGeometryRangeAt(li.geo)!;
      paintDoor(mesh.geometry, r.vertexStart, r.vertexCount, v);
      // setPart znovu nahraje pracovní geometrii; musí nést tutéž masku.
      li.work?.attributes.lodDoor?.array.fill(v);
    });
    for (const s of e.slots) apply(s);
    for (const p of e.parts.values()) for (const s of p.slots) apply(s);
  }

  /**
   * Poloha pohyblivého dílu: `local` je transformace vůči klidové poloze dílu (v jeho souřadnicích). Klid
   * (jednotková `local`) = jednotková matice instance, díl se pak kreslí spolu se statickou částí.
   */
  setPart(e: LandmarkEntry, name: string, local: THREE.Matrix4): void {
    const p = e.parts.get(name);
    if (!p) return;
    p.local.copy(local);
    const w = local.equals(IDENTITY) ? partMatrix.identity() : partMatrix.multiplyMatrices(p.world, local).multiply(p.worldInv);
    for (const s of p.slots) for (const li of s.inst) {
      if (!li) continue;
      if (li.rest && li.work) bakePart(li, w);
      else li.batch.setMatrix(li.id, w);
    }
  }

  /** Ultra: i drobné památky drží podrobný model na plnou vzdálenost */
  fullDetail = false;
  detailScale(e: LandmarkEntry): number { return this.fullDetail ? Math.max(1, e.detailScale ?? 1) : e.detailScale ?? 1; }
  private activeDoors: LandmarkEntry[] = [];
  /** samostatné dávky (vánoční trh), které přepínají úrovně spolu s touto */
  readonly linked: LandmarkBatches[] = [];
  /** násobek prahů z posledního `updateLod` */
  doorScale = 1;

  updateDoors(cam: THREE.Vector3): void {
    for (const e of this.activeDoors) this.distanceLevel(e, cam, this.doorScale, null);
    for (const b of this.linked) b.updateDoors(cam);
  }

  /** LOD památek podle 3D vzdálenosti kamery od obalové koule (krátké pásmo u prahu), `scale` = násobek prahů
   * LOD_DIST.landmarks (dohled a výška kamery jako u LOD bloků budov). `force` ≥ 0 vynutí úroveň (ladění, A/B).
   */
  updateLod(cam: THREE.Vector3, scale: number, force: number | null = null): void {
    this.activeDoors.length = 0;
    this.doorScale = scale;
    for (const e of this.withLod) {
      const localScale = scale * this.detailScale(e);
      const d = this.distanceLevel(e, cam, scale, force);
      e.updateView?.(cam);
      if (force === null && !e.handoff && LOD_DIST.landmarks.some((end, i) =>
        i + 1 < e.levels && d > (end - LOD_BAND.landmarks) * localScale - 16 && d < end * localScale + 16)) this.activeDoors.push(e);
    }
    for (const b of this.linked) b.updateLod(cam, scale, force);
  }

  private distanceLevel(e: LandmarkEntry, cam: THREE.Vector3, scale: number, force: number | null): number {
    const d = Math.max(0, cam.distanceTo(e.center) - e.radius);
    if (!e.handoff) {
      scale *= this.detailScale(e);
      const l = Math.min(e.levels - 1, lodLevel(d, LOD_DIST.landmarks, scale));
      const n = force === null && !e.discreteLod && l + 1 < e.levels ? lodSteps(d, LOD_DIST.landmarks[l] * scale, LOD_BAND.landmarks * scale) : 0;
      this.setLevel(e, force ?? (n === 16 ? l + 1 : l), n === 16 ? 0 : n);
    }
    return d;
  }
}
/** podrobný model mimo přechod: stín za něj může vrhat úroveň 1 */
const castsCoarse = (e: LandmarkEntry): boolean => !!e.coarseShadow && e.levels > 1 && e.level === 0 && !e.steps && !e.hidden && !e.culled;
const partMatrix = new THREE.Matrix4();
const IDENTITY = new THREE.Matrix4();
const normalMatrix = new THREE.Matrix3();

/** poloha dílu upečená do geometrie v dávce (klidová geometrie · `w`), matice instance zůstává jednotková */
function bakePart(li: LevelInstance, w: THREE.Matrix4): void {
  const rest = li.rest!, work = li.work!;
  const rp = rest.attributes.position.array as Float32Array, rn = rest.attributes.normal.array as Float32Array;
  const wp = work.attributes.position as THREE.BufferAttribute, wn = work.attributes.normal as THREE.BufferAttribute;
  const P = wp.array as Float32Array, e = w.elements;
  const n = normalMatrix.getNormalMatrix(w).elements;
  for (let i = 0; i < rp.length; i += 3) {
    const x = rp[i], y = rp[i + 1], z = rp[i + 2];
    P[i] = e[0] * x + e[4] * y + e[8] * z + e[12];
    P[i + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
    P[i + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
    const a = rn[i], b = rn[i + 1], c = rn[i + 2];
    setNormal(wn, i / 3, n[0] * a + n[3] * b + n[6] * c, n[1] * a + n[4] * b + n[7] * c, n[2] * a + n[5] * b + n[8] * c);
  }
  wp.needsUpdate = true; wn.needsUpdate = true;
  li.batch.mesh.setGeometryAt(li.geo, work);
}

export interface LandmarkSite { name: string; x: number; z: number; placed: boolean | null }

type LandmarkWorld = Pick<WorldStream, 'isAreaLoaded' | 'tilesNear'>;

/** vánoční trh: běžná podoba a místa, na která ho úroveň Ultra postaví podrobně (city/ultra) */
export interface MarketSite {
  parent: THREE.Object3D; plain: THREE.Object3D; tree: THREE.Vector3;
  /** stánky, které právě stojí mimo úroveň Ultra (v nízké bez uliček), a úplné rozmístění pro ostatní úrovně */
  stalls: readonly CameraBox[]; readonly all: readonly CameraBox[];
  /** `true` = nízká úroveň: jen boudy kolem stromu, bez uliček a prodavačů */
  setFew(on: boolean): void;
  /** otevírací doba: mimo ni mají stánky spuštěné okenice, boudy nízké úrovně zhasnuté okno v barvě prken */
  setOpen(open: boolean): void;
  /** další pulty úrovně Ultra (kruhové občerstvení), jinak nic */
  counters?: readonly CameraBox[] | null;
  /** výška dlažby */
  ground(x: number, z: number): number;
  /** překážky podrobného trhu (stánky, pódium, občerstvení, betlém), dokud stojí úroveň Ultra; jinak platí `stalls` */
  ultra: readonly CameraBox[] | null;
  /** v režimu God trh stojí celý rok a mimo sezónu je jen skrytý */
  shown(): boolean;
  /** zavolá se, když sezóna trh ukáže nebo skryje */
  onShown: (() => void) | null;
}

/** umístěný přesný model z TOWERS: rámec, pata (`origin`, světová výška) a terén kolem (místní souřadnice, výška od paty) */
export interface PlacedLandmark { entry: LandmarkEntry; site: TowerSite; origin: number; under: number; ground: (x: number, z: number) => number;
  /** vstupní data podrobného modelu pro worker */
  data?: unknown;
  /** vlastní výměna běžného modelu, který není v dávkách památek (těleso Karlova mostu) */
  swap?: (hidden: boolean) => void;
}

export interface LandmarkRuntime {
  setRockStone?: ReturnType<typeof vysehradRock>['setStone'];
  /** umístěné přesné modely podle klíče (podrobné modely Ultra je nahrazují, world/ultra/landmarks) */
  placed: ReadonlyMap<string, PlacedLandmark>;
  setChristmas?(visible: boolean): void;
  market: MarketSite | null;
  /** Překážky vánočních stánků pro near-plane kameru; nejsou fyzickou kolizí hráče. */
  cameraStalls(): readonly CameraBox[];
  group: THREE.Group;
  /** `hours` = místní herní čas 0–24, `date` = kalendářní den hry (ciferník a kalendářní deska orloje) */
  update(dt: number, hours: number, date: Date, playerPos: THREE.Vector3): void;
  /** spustí průvod orloje (při celé hodině v provozních hodinách, orlojLogic.orlojShows) */
  strikeHour(): void;
  /** čas od začátku průvodu orloje (s), −1 = klid */
  readonly orlojT: number;
  /** místo na náměstí před orlojem (vzdálenost pro hlášku a zvonek) */
  orlojPos: THREE.Vector3;
  nepomukPos: THREE.Vector3 | null;
  /** výška počátku přesného modelu věže nebo pomníku (TOWERS), dokud není postavený, undefined */
  towerOrigin(key: string): number | undefined;
  /** plynové lucerny na parapetech Karlova mostu (CityLife je přidá k pouličním lampám) */
  charlesLamps: LampSpot[];
  /** Čechův and Legií candelabra; Mánesův concrete pylons remain in the bridge batch. */
  bridgeLampDecorations: BridgeLampAnchor[];
  bridgeLampEntries: LandmarkEntry[];
  /** sochy Karlova mostu: jméno, střed podstavce, výška desky a natočení (testy a ladění) */
  charlesStatues: { id: number; name: string; kind: string; x: number; z: number; y: number; rotY: number }[];
  /** Switches one Charles Bridge statue between its normal sculptural model and a retained pedestal. */
  setCharlesStatueAtPedestal(id: number, atPedestal: boolean): boolean;
  /** Current position of the sculptural figure relative to its pedestal. */
  charlesStatueAtPedestal(id: number): boolean;
  /**
   * Podrobnější stažené sochy Karlova mostu. `all` (před startem simulace) je vymění hned, jinak se mění po jedné
   * v `updateLod`, až na ně není vidět zblízka.
   */
  carveStatues(figures: CharlesFigures, all?: boolean): void;
  /**
   * Pojmenovaná místa vlastních modelů (ladění, `tests/dev/landmarks.mjs`): `placed` = vlastní model stojí, false =
   * vynechán, protože věž modeluje OSM, null = čeká na dlaždice.
   */
  sites: LandmarkSite[];
  /** zástupci věží na dálku podle klíče modelu (skrytí po umístění přesného modelu; testy) */
  farProxies: Map<string, LandmarkEntry>;
  /**
   * Umístí památky, které čekaly na načtení okolních dlaždic (výška střechy, kontrola OSM věží).
   * `ready(x, z, r)` vrací true, když jsou dlaždice v okruhu načtené. Volá Game po každé nové dlaždici.
   */
  /** Připraví památky s načteným okolím; `all` je postaví hned (načítání), jinak je po jedné staví `update`. */
  placePending(world: LandmarkWorld, all?: boolean): void;
  /** Postaví připravené památky: vždy aspoň jednu, další jen do `budgetMs`. */
  placeReady(budgetMs: number): void;
  /** Před přesunem hráče postaví připravené památky kolem cíle, aby měly kolize. */
  placeNear(x: number, z: number): void;
  /** Památky do `range` od bodu a v polohách `also`, které ještě čekají na dlaždice. */
  waitingNear(x: number, z: number, range: number, also?: readonly (readonly number[])[]): LandmarkArea[];
  /** Zahodí rozpracovanou stavbu (první krok); postaví se znovu. */
  dropPartial(): void;
  /**
   * LOD vlastních modelů (gotické věže, Petřínská rozhledna) podle polohy kamery; `scale` = násobek prahů
   * LOD_DIST.landmarks (dohled a výška kamery). Volá Game spolu s LOD budov.
   */
  /** `facing` = směr pohledu kamery (bez něj se bere, že je vidět všude) */
  updateLod(cam: THREE.Vector3, scale: number, facing?: THREE.Vector3): void;
  /** vynucená úroveň detailu památek (ladění, A/B snímky v tests/dev/landmarks.mjs), null = podle vzdálenosti */
  forceLod: number | null;
  /** dávky památek (instance, úrovně detailu, pohyblivé díly) */
  batches: LandmarkBatches;
}

/** `compact`: jedna společná dávka bez WEBGL_multi_draw (viz LandmarkBatches). */
export function createLandmarks(scene: THREE.Scene, collision: Collision, buildings: Buildings, bridges: Bridges, christmas: boolean, compact = false, seasonalCalendar = false): LandmarkRuntime {
  const group = new THREE.Group();
  group.name = 'landmarks';
  const batches = new LandmarkBatches(group, compact);
  const rock = vysehradRock(collision);
  group.add(rock);
  const ground = (x: number, z: number) => collision.groundAt(x, z).y;
  const roofAt = (x: number, z: number): number => {
    let best = ground(x, z);
    for (const info of buildings.infosNear(x, z, 150)) {
      const p = info.rec.p;
      if (Math.abs(p[0] - x) > 150 || Math.abs(p[1] - z) > 150) continue;
      if (pointInRing(x, z, p)) best = Math.max(best, info.top - (info.rec.h > 12 ? 4 : 0));
    }
    return best;
  };
  // památky závislé na OSM budovách čekají, až budou okolní dlaždice načtené (streaming)
  const pending: PendingLandmark<LandmarkWorld>[] = [];
  const ready = new LandmarkQueue<LandmarkWorld>(pending);
  const sites: LandmarkSite[] = [];
  const place = (obj: THREE.Object3D, lat: number, lon: number, y: 'ground' | 'roof' | number, rotY = 0, lods: THREE.Object3D[] = []) => {
    const [x, z] = toLocal(lat, lon);
    if (y === 'roof') { pending.push({ x, z, run: () => place(obj, lat, lon, roofAt(x, z), rotY, lods) }); return obj; }
    obj.position.set(x, typeof y === 'number' ? y : ground(x, z), z);
    obj.rotation.y = rotY;
    group.add(obj);
    batches.add(obj, lods);
    obj.traverse((o) => { if ((o as THREE.Mesh).isMesh && !(o as THREE.BatchedMesh).isBatchedMesh) { o.castShadow = true; o.receiveShadow = true; } });
    return obj;
  };

  // Three LODs for Čechův and Legií are controlled by LandmarkBatches but share the existing bridge ColorBatch;
  // Mánesův concrete pylons are already rendered and LOD-switched by the bridge batch.
  const bridgeLampDecorations = bridgeLampAnchors(bridges.historicLamps, bridges.manesLamps);
  const bridgeLampEntries: LandmarkEntry[] = [];
  for (const p of bridgeLampDecorations) {
    const design = p.design;
    if (design === 'manes') continue;
    const make = (lod: 0 | 1 | 2) => {
      const obj = new THREE.Group();
      obj.add(bridgeLampModel(design, lod));
      obj.position.set(p.x, p.y, p.z);
      obj.rotation.y = p.yaw;
      return obj;
    };
    const obj = make(0);
    group.add(obj);
    const entry = batches.add(obj, [make(1), make(2)], true, bridges.landmarkBatch);
    entry.discreteLod = true;
    bridgeLampEntries.push(entry);
  }

  /**
   * Vlastní model věže místo OSM částí (#45): čeká na dlaždice, pata = nejnižší terén pod nahrazenými částmi od
   * země (stejně jako je staví worker), nejvýš 1,5 m pod povrchem ve středu věže (ulice, deska mostu). Kolize podle půdorysů modelu.
   */
  /** dávkové záznamy vlastních modelů věží podle klíče (pohyblivé díly orloje) */
  const towerEntries = new Map<string, LandmarkEntry>();
  const towerOrigins = new Map<string, number>();
  const placedModels = new Map<string, PlacedLandmark>();
  const farProxies = new Map<string, LandmarkEntry>();
  const modelFor = (t: TowerSite) => t.key === 'betlemskaKaple' ? betlemskaKaple : TOWER_MODELS[t.key];
  /**
   * Zástupce věže na dálku, než se načtou dlaždice kolem ní (streaming do 850 m): nejhrubší úroveň modelu, pata
   * odhadnutá z terénu v rozích rámce (bez OSM částí a desek mostů). OSM části věží jsou skryté i v blocích LOD,
   * bez zástupce by z Karlova mostu chyběly věže sv. Víta a ze vzdálených vyhlídek všechny věže. Bez kolize;
   * po umístění přesného modelu se skryje. Orloj zástupce nemá.
   */
  // U Šítkovské věže je DMR ve dně. Výška trupu od hladiny musí být stejná v obou modelech.
  const towerWaterDatum = (t: TowerSite): number | undefined => {
    const [x, z] = t.c, terrain = collision.terrain;
    return t.datum ?? (t.atWaterLevel && terrain.water.pool(x, z) > 0 ? terrain.waterLevelAt(x, z) : undefined);
  };
  const farProxy = (t: TowerSite): { entry: LandmarkEntry; obj: THREE.Object3D } | null => {
    if (t.noProxy || t.key === 'orloj') return null;
    const [x, z] = t.c, c = Math.cos(t.a), s = Math.sin(t.a), terrain = collision.terrain;
    let base = Infinity;
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) base = Math.min(base, terrain.heightAt(x + (u * t.w * c - v * t.d * s) / 2, z + (u * t.w * s + v * t.d * c) / 2));
    const floor = terrain.heightAt(x, z);
    const origin = towerWaterDatum(t) ?? (t.onGround ? floor : Math.max(base, floor - 1.5));
    const k = new TowerKit();
    k.lod = 2;
    k.under = 3 + origin - Math.min(base, origin);
    modelFor(t)(k);
    const obj = k.group;
    collision.modelBoxes.set(t.key, ultraBox(t.key, modelBox(obj, x, origin, z, t.a)));
    obj.position.set(x, origin, z);
    obj.rotation.y = -t.a;
    group.add(obj);
    return { entry: batches.add(obj, [], compact), obj };
  };
  const lodCamera = new THREE.Vector3(), lodFacing = new THREE.Vector3();
  let lodScale = 1;
  const handoffs: { proxy: NonNullable<ReturnType<typeof farProxy>>; exact: LandmarkEntry; age: number }[] = [];
  const placeTower = (t: TowerSite) => {
    const [x, z] = t.c;
    const site: LandmarkSite = { name: t.name, x, z, placed: null };
    sites.push(site);
    const proxy = farProxy(t);
    if (proxy) farProxies.set(t.key, proxy.entry);
    pending.push({ x, z, radius: siteRadius(t.w, t.d), run: (_, later) => {
      const near = buildings.infosNear(x, z, 40);
      let base = Infinity;
      if (t.onGround) base = collision.groundAt(x, z).y;
      else for (const i of near) if (t.ids.includes(i.rec.id) && (i.rec.minH ?? 0) <= 2.5) base = Math.min(base, i.base);
      if (!Number.isFinite(base)) {
        // OSM části chybí (jiná data): nejnižší terén v rozích rámce
        base = Infinity;
        const c = Math.cos(t.a), s = Math.sin(t.a);
        for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) base = Math.min(base, collision.terrain.heightAt(x + (u * t.w * c - v * t.d * s) / 2, z + (u * t.w * s + v * t.d * c) / 2));
      }
      // pata pod úrovní ulice (DMR u Staroměstské věže klesá pod mostem na −3 m, náměstí a deska mostu ve 4,3 m):
      // model stojí na ulici, aby výšky OSM (průjezd, tělo) platily od ní, a pilíře sahají až na terén
      const floor = collision.groundAt(x, z).y;
      const origin = t.discreteLod && proxy ? proxy.obj.position.y : (t.datum ?? towerWaterDatum(t) ?? Math.max(base, floor - 1.5));
      const tc = Math.cos(t.a), ts = Math.sin(t.a);
      const ground = (lx: number, lz: number) => collision.groundAt(x + lx * tc - lz * ts, z + lx * ts + lz * tc).y - origin;
      // plný model a hrubší úrovně detailu (LOD_DIST.landmarks) ve stejném rámci; kolize z plného modelu
      const kits: TowerKit[] = [];
      const drop = () => { for (const kit of kits.splice(0)) kit.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose()); };
      try {
        for (let lod = 0; lod < 3; lod++) {
          const k = new TowerKit();
          kits.push(k);
          k.lod = lod;
          k.ground = ground;
          k.under = 3 + origin - Math.min(base, origin);
          modelFor(t)(k);
        }
      } catch (error) { drop(); throw error; }
      // druhý krok (v dalším snímku): až tady se model dostane do scény, dávek a kolizí
      const finish = () => {
        const k = kits[0];
        const obj = k.group;
        const box = ultraBox(t.key, modelBox(obj, x, origin, z, t.a));
        obj.position.set(x, origin, z);
        obj.rotation.y = -t.a;
        // dávky jako první: když selžou, nic po sobě nenechají a ve scéně ani v kolizích ještě nic není
        const exact = batches.add(obj, kits.slice(1).map((kk) => kk.group));
        group.add(obj);
        collision.modelBoxes.set(t.key, box);
        exact.detailScale = t.detailScale;
        exact.coarseShadow = t.coarseShadow;
        towerEntries.set(t.key, exact);
        if (t.key !== BUTTRESS_SITE.key) placedModels.set(t.key, { entry: exact, site: t, origin, under: k.under, ground });
        exact.discreteLod = t.discreteLod;
        if (proxy && exact.discreteLod) {
          // Obě geometrie mají tutéž siluetu a patu. Nikdy nekreslit zástupce i model najednou.
          batches.setLevel(exact, lodLevel(lodCamera.distanceTo(exact.center) - exact.radius, LOD_DIST.landmarks, lodScale));
          batches.setVisible(proxy.entry, false);
          proxy.obj.visible = false;
        } else if (proxy) {
          exact.handoff = true;
          batches.setVisible(exact, false);
          handoffs.push({ proxy, exact, age: 0 });
        }
        towerOrigins.set(t.key, origin);
        const c = Math.cos(t.a), s = Math.sin(t.a);
        if (k.floorAt) {
          const floor = k.floorAt, reach = Math.hypot(t.w, t.d) / 2 + 25;
          collision.sportSurfaces.push((px, pz) => {
            const dx = px - x, dz = pz - z;
            if (Math.abs(dx) > reach || Math.abs(dz) > reach) return undefined;
            const y = floor(dx * c + dz * s, dz * c - dx * s);
            return y === undefined ? undefined : origin + y;
          });
        }
        if (k.crownAt) {
          const crown = k.crownAt, before = collision.crownAt, reach = Math.max(k.reach, Math.hypot(t.w, t.d) / 2);
          collision.crownAt = (px, pz, hint) => {
            const dx = px - x, dz = pz - z;
            const y = Math.abs(dx) > reach || Math.abs(dz) > reach ? undefined : crown(dx * c + dz * s, dz * c - dx * s, hint - origin);
            return y === undefined ? before?.(px, pz, hint) : origin + y;
          };
        }
        if (t.key === 'strahovMonastery') addStrahovCollision(collision, t, k, origin);
        else for (const wall of k.walls) {
          const p = wall.p, n = p.length / 2;
          const wx = (i: number) => x + p[i * 2] * c - p[i * 2 + 1] * s, wz = (i: number) => z + p[i * 2] * s + p[i * 2 + 1] * c;
          // Vnitřek zdí je hmota jako u domu, jinak by ho hledání volného místa nabídlo k výstupu (#1620).
          const ring = Array.from({ length: n }, (_, i) => [wx(i), wz(i)]).flat();
          collision.addSolidFootprint(`landmark:${t.key}`, ring, origin - k.under, origin + wall.top);
          for (let i = 0; i < n; i++) {
            // Společnou hranu kaple už dodává východní část z dlaždice.
            if (t.key === 'betlemskaKaple' && i === CHAPEL_JOIN) continue;
            const j = (i + 1) % n;
            collision.addSeg({ ax: wx(i), az: wz(i), bx: wx(j), bz: wz(j), base: origin - k.under, top: origin + wall.top, id: -1 });
          }
        }
        if (t.key === 'zofin') setZofinFloor(collision, origin);
        if (k.floors.length) collision.sportSurfaces.push(landmarkFloors(k.floors, t, origin));
        site.placed = true;
        // `ground` si pamatuje PlacedLandmark a sdílí s `kits` kontext uzávěru: bez vyprázdnění by stavebnice
        // všech úrovní detailu zůstaly v paměti.
        kits.length = 0;
      };
      later({ finish, drop });
    } });
  };

  // Staroměstský orloj (F5 B2): vlastní model v rámci `orloj` (TOWERS, jižní stěna radniční věže), pohyblivé díly
  // (ručičky, zvěrokruh, Slunce, Měsíc, kalendářní deska, okénka, apoštolové, figury) přes setPart
  const orlojSite = TOWERS.find((t) => t.key === 'orloj')!;
  const ocs = Math.cos(orlojSite.a), osn = Math.sin(orlojSite.a);
  const orlojFront = ORLOJ.face + 6;
  const orlojPos = new THREE.Vector3(orlojSite.c[0] - osn * orlojFront, 0, orlojSite.c[1] + ocs * orlojFront);
  orlojPos.y = ground(orlojPos.x, orlojPos.z) + 1.7;

  // Stejná streamovaná cesta dávkuje i celé historické fasády (např. sv. Voršilu), kolizi a LOD podle OSM rámce.
  // Gotické věže (#45): mostecké věže Karlova mostu s branami, Juditina věž, Prašná brána, Svatomikulášská zvonice,
  // západní věže sv. Víta, vrchol radniční věže, věže Týnského chrámu se štítem (F5 B1), Velká jižní věž sv. Víta
  // a věže Vyšehradské baziliky (F5 B3), pomník Jana Husa a socha sv. Václava (F5 B4). Vlastní model stojí na poloze
  // a v natočení OSM věže, její části
  // skrývá landmarkRules (dlaždice, LOD bloky, vzdálený LOD, kolize) a kolize odpovídá modelu (průjezdy bran volné).
  for (const t of TOWERS) placeTower(t);
  CATHEDRAL_BOXES.forEach((b, i) => collision.modelBoxes.set(`cathedral:${i}`, { ...b, x: FRAME.x, z: FRAME.z, a: FRAME.a }));
  const [wheelX, wheelZ] = toLocal(KAMPA_MILL_WHEEL.lat, KAMPA_MILL_WHEEL.lon);
  const wheelY = collision.terrain.waterLevelAt(wheelX, wheelZ) + KAMPA_MILL_WHEEL.radius - .3;
  const wheel = kampaMillWheel(0);
  wheel.position.set(wheelX, wheelY, wheelZ);
  wheel.rotation.y = Math.PI / 2;
  group.add(wheel);
  // Čertovka má sdílené lampy s mostovkou. Slavnostní nasvícení památek sem nepatří.
  const wheelEntry = batches.add(wheel, [kampaMillWheel(1), kampaMillWheel(2)], true, bridges.landmarkBatch);
  wheelEntry.discreteLod = true;
  addMillWheelCollision(collision, wheelX, wheelY, wheelZ);
  const wheelRotation = new THREE.Matrix4();
  let wheelAngle = 0;

  // Petřínská rozhledna: příhradový model místo plných jehlanů i nízké podezdívky z OSM (ty skrývá landmarkRules),
  // kolize = podezdívka (vč. plného půdorysu pro loadedSpot), patky nohou a šachta.
  // Atlasová mříž/oblouky/okna mají vlastní síť pro LOD0 i LOD1 s plynulým prolnutím přes lodDoor (+1 dc v LOD0/1, 0 v LOD2).
  const [petrinX, petrinZ] = toLocal(PETRIN_LAT, PETRIN_LON);
  const petrinObj = petrinTower(0);
  const petrinLod1 = petrinTower(1);
  const petrinLod2 = petrinTower(2);
  petrinObj.position.set(petrinX, ground(petrinX, petrinZ), petrinZ);
  group.add(petrinObj);
  const petrinEntry = batches.add(petrinObj, [petrinLod1, petrinLod2]);
  const takePetrinAtlas = (root: THREE.Object3D): THREE.Mesh | null => {
    let found: THREE.Mesh | null = null;
    root.traverse((o) => { if (!found && (o as THREE.Mesh).isMesh && o.userData.petrinLattice) found = o as THREE.Mesh; });
    return found;
  };
  const petrinAtlas0 = takePetrinAtlas(petrinObj);
  const petrinAtlas1 = takePetrinAtlas(petrinLod1);
  if (petrinAtlas0) { petrinAtlas0.castShadow = true; petrinAtlas0.receiveShadow = true; }
  if (petrinAtlas1) {
    petrinAtlas1.castShadow = true;
    petrinAtlas1.receiveShadow = true;
    petrinAtlas1.visible = false;
    petrinObj.add(petrinAtlas1);
  }
  syncPetrinAtlas(petrinEntry, petrinAtlas0, petrinAtlas1);
  sites.push({ name: 'Petřínská rozhledna', ...petrinCollision(collision, petrinX, petrinZ), placed: true });
  // sochy a sousoší na Karlově mostě (uzly OSM, src/data/charlesBridge.ts) a plynové lucerny na parapetech;
  // každá socha má vlastní rámec a úrovně detailu (LOD_DIST.landmarks), kolize podle podstavce
  let nepomukPos: THREE.Vector3 | null = null;
  const charlesEntries = new Map<number, LandmarkEntry>();
  const charlesPedestals = new Map<number, LandmarkEntry>();
  const charlesAtPedestal = new Map<number, boolean>();
  // St John of Nepomuk is the best-known Charles Bridge sculpture. Keep a second, normally hidden pedestal in the
  // same landmark batches so its body can leave and return without making the stone plinth vanish.
  const LIVING_STATUE_ID = 1326769332;
  const charlesLines = bridges.named.filter((b) => b.name === 'Karlův most');
  const frames = statueFrames(charlesLines, CHARLES_STATUES, toLocal);
  const statueUnder = (f: (typeof frames)[number]): number => f.statue.kind === 'bruncvik' ? Math.max(3, f.y - collision.terrain.waterLevelAt(f.x, f.z) + 0.5) : 1.5;
  /** sochy čekající na podrobnější podobu (`carveStatues`) */
  const uncarved = new Map(frames.map((f) => [f.statue.id, f]));
  let carvings: CharlesFigures | null = null;
  /** vymění nejvýš jednu sochu; false = teď žádnou */
  const carveNext = (all = false): boolean => {
    for (const [id, f] of uncarved) {
      const entry = charlesEntries.get(id), carving = carvings?.get(id);
      if (!entry || !carving) { uncarved.delete(id); continue; }
      // výměna jen z dálky, za zády kamery, nebo když je socha pryč z podstavce
      if (!all && !entry.hidden && inCarveView(entry.center, lodCamera, lodFacing)) continue;
      const kits = [0, 1, 2].map((lod) => { const k = new TowerKit(); k.lod = lod; k.under = statueUnder(f); charlesStatue(k, f.statue, carving); return k.group; });
      kits[0].position.set(f.x, f.y, f.z); kits[0].rotation.y = f.rotY;
      batches.replace(entry, kits[0], kits.slice(1));
      uncarved.delete(id);
      return true;
    }
    if (!uncarved.size) carvings = null; // data už drží dávka
    return false;
  };
  for (const f of frames) {
    const kits = [0, 1, 2].map((lod) => {
      const k = new TowerKit();
      k.lod = lod;
      // Bruncvík: sloup od hladiny pod mostem
      k.under = statueUnder(f);
      charlesStatue(k, f.statue);
      return k;
    });
    const obj = kits[0].group;
    obj.position.set(f.x, f.y, f.z);
    obj.rotation.y = f.rotY;
    group.add(obj);
    const entry = batches.add(obj, kits.slice(1).map((k) => k.group));
    charlesEntries.set(f.statue.id, entry);
    charlesAtPedestal.set(f.statue.id, true);
    // podrobná podoba v Ultra (ultra/landmarks/charles.ts)
    placedModels.set(`charles:${f.statue.id}`, { entry, site: { key: `charles:${f.statue.id}`, name: f.statue.name, c: [f.x, f.z], a: -f.rotY, w: 4, d: 3, ids: [] }, origin: f.y, under: kits[0].under, ground: () => 0 });
    if (f.statue.id === LIVING_STATUE_ID) {
      const base = new TowerKit();
      base.lod = 0;
      base.under = 1.5;
      charlesStatuePedestal(base, f.statue);
      const pedestalObj = base.group;
      pedestalObj.position.set(f.x, f.y, f.z);
      pedestalObj.rotation.y = f.rotY;
      group.add(pedestalObj);
      const pedestalEntry = batches.add(pedestalObj);
      batches.setVisible(pedestalEntry, false);
      charlesPedestals.set(f.statue.id, pedestalEntry);
    }
    const c = Math.cos(f.rotY), sn = Math.sin(f.rotY);
    for (const wall of kits[0].walls) {
      const p = wall.p, n = p.length / 2;
      // lokální (x, z) → svět při rotation.y = rotY: x' = x cos + z sin, z' = −x sin + z cos
      const wx = (i: number) => f.x + p[i * 2] * c + p[i * 2 + 1] * sn, wz = (i: number) => f.z - p[i * 2] * sn + p[i * 2 + 1] * c;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        collision.addSeg({ ax: wx(i), az: wz(i), bx: wx(j), bz: wz(j), base: f.y - kits[0].under, top: f.y + wall.top, id: -1 });
      }
    }
    // sv. Jan Nepomucký: místo na chodníku před reliéfy podstavce (sáhnout pro štěstí, Places.ts)
    if (f.statue.kind === 'nepomuk') nepomukPos = new THREE.Vector3(f.x + Math.sin(f.rotY) * (PEDESTAL_DEPTH / 2 + 0.6), f.y, f.z + Math.cos(f.rotY) * (PEDESTAL_DEPTH / 2 + 0.6));
  }
  const body = bridges.charlesBody;
  if (body) {
    const box = new THREE.Box3().setFromArray(body.heights.flatMap((h, i) => [body.p[i * 2], h, body.p[i * 2 + 1], body.p[i * 2], body.water, body.p[i * 2 + 1]])), ball = box.getBoundingSphere(new THREE.Sphere()), x = body.p[0], z = body.p[1];
    placedModels.set('charlesBridge', {
      entry: { matrix: new THREE.Matrix4().setPosition(x, 0, z), center: ball.center, radius: ball.radius, levels: 1, level: 0, slots: [], parts: new Map() },
      site: { key: 'charlesBridge', name: 'Karlův most', c: [x, z], a: 0, w: 1, d: 1, ids: [] }, origin: body.water, under: 0, ground: () => 0,
      data: charlesUltraData(body), swap: (hidden) => bridges.showBody('charles', !hidden),
    });
  }
  const palackeho = bridges.palackehoBody;
  if (palackeho) {
    const [x, z] = palackeho.origin, box = new THREE.Box3();
    for (const s of [0, PALACKEHO_FRAME.length]) for (const o of [-9, 9]) { const p = PALACKEHO_FRAME.at(s, o); box.expandByPoint(new THREE.Vector3(p.x, palackeho.water, p.z)); }
    box.max.y = Math.max(...palackeho.heights) + 1.2;
    const ball = box.getBoundingSphere(new THREE.Sphere());
    placedModels.set('palackehoBridge', {
      entry: { matrix: new THREE.Matrix4().setPosition(x, 0, z), center: ball.center, radius: ball.radius, levels: 1, level: 0, slots: [], parts: new Map() },
      site: { key: 'palackehoBridge', name: 'Palackého most', c: [x, z], a: 0, w: 1, d: 1, ids: [] }, origin: palackeho.water, under: 0, ground: () => 0,
      data: palackeho, swap: (hidden) => bridges.showBody('palackeho', !hidden),
    });
  }
  for (const [part, name, body] of [['cech', 'Čechův most', bridges.cechBody], ['legii', 'most Legií', bridges.legiiBody]] as const) {
    if (!body) continue;
    const [x, z] = body.origin, [ux, uz] = body.u, key = `${part}Bridge`, box = new THREE.Box3(), end = body.piers[body.piers.length - 1].s;
    for (const s of [0, end]) for (const o of [-12, 12]) box.expandByPoint(new THREE.Vector3(x + s * ux + o * uz, body.water, z + s * uz - o * ux));
    box.max.y = Math.max(...body.heights) + 1;
    const ball = box.getBoundingSphere(new THREE.Sphere());
    placedModels.set(key, {
      entry: { matrix: new THREE.Matrix4().setPosition(x, 0, z), center: ball.center, radius: ball.radius, levels: 1, level: 0, slots: [], parts: new Map() },
      site: { key, name, c: [x, z], a: 0, w: 1, d: 1, ids: [] }, origin: body.water, under: 0, ground: () => 0,
      data: body, swap: (hidden) => bridges.showBody(part, !hidden),
    });
  }
  // plné klíny opěrného systému vystřídají v Ultra prolamované oblouky
  const swapButtresses = (hidden: boolean) => { const e = towerEntries.get(BUTTRESS_SITE.key); if (e) batches.setCulled(e, hidden); };
  // Hrad nese zástavba (castle/castlePlan.ts); v Ultra se před ni staví podrobný plášť, takže se nic neskrývá
  for (const [key, { c: [u, v], r }] of Object.entries(CASTLE_ULTRA)) {
    const [x, z] = castleWorld(u, v);
    placedModels.set(key, {
      entry: { matrix: new THREE.Matrix4().makeRotationY(-FRAME.a).setPosition(x, 0, z), center: new THREE.Vector3(x, 76, z), radius: r, levels: 1, level: 0, slots: [], parts: new Map() },
      site: { key, name: 'Pražský hrad', c: [x, z], a: FRAME.a, w: 1, d: 1, ids: [] }, origin: 62, under: 0, ground: () => 0, swap: key === 'hradKatedrala' ? swapButtresses : () => {},
    });
  }
  const charlesLamps = lampSpots(charlesLines, CHARLES_LAMPS, frames, toLocal);
  // v noci jsou sochy na mostě siluety proti nasvícenému Hradu (svítí na ně jen lucerny), věže zůstávají nasvícené
  const dim = statueZone(frames);
  if (dim) setDimZone({ name: 'Karlův most', ...dim });
  setStreetLit(STREET_LIT.map((key) => siteZone(key)!));

  // vánoční trh na Staroměstském náměstí
  // Přepínat po startu ji potřebuje ruční kalendář a hra otevřená přes půlnoc na začátku nebo konci sezóny; jinak se nestaví.
  const seasonalRoot = seasonalCalendar ? new THREE.Group() : null;
  if (seasonalRoot) {
    seasonalRoot.name = 'seasonal-market';
    seasonalRoot.visible = christmas;
    group.add(seasonalRoot);
  }
  let marketSite: MarketSite | null = null;
  if (christmas || seasonalRoot) {
    const [cx, cz] = toLocal(50.08752, 14.42112);
    const cy = ground(cx, cz), centre = new THREE.Vector3(cx, cy, cz);
    // stánky stojí kolem Husova pomníku, ne v něm (elipsa podstavce + 3 m); nízká úroveň má jen je, ostatní i uličky
    const few: CameraBox[] = marketStallPlaces(cx, cz).map(({ x, z, heading }) => {
      const y = ground(x, z);
      return { x, y, z, heading, length: 2.5, width: 3.6, bottom: y, top: y + 3.3 };
    });
    const all = marketLayout(centre, few, ground);
    const root = seasonalRoot ?? group, plain = new THREE.Group();
    let rows: MarketStalls | null = null, windows: THREE.MeshStandardMaterial | null = null, open = true;
    /** okna bud nízké úrovně: všechna sdílejí jeden materiál, zavřené je plocha v barvě boudy */
    const lightWindows = () => {
      if (!windows) return;
      windows.color.set(open ? '#d9a35a' : '#7a5233');
      // okno je mimo dávku, a lampy ho proto neosvětlí: bez slabého svitu by zavřená okenice byla v noci černá díra
      windows.emissive.set(open ? '#f0a850' : '#7a5233');
      windows.emissiveIntensity = open ? 0.9 : 0.12;
    };
    root.add(plain);
    /** strom se stánky; `huts` = jednoduché boudy nízké úrovně ve společné dávce se stromem, jinak vlastní dávka stánků */
    const build = (huts: boolean): THREE.Group => {
      const parent = new THREE.Group(), market = new THREE.Group();
      // Strom má dvě úrovně: do 40 m s větvemi, dál kužely. Boudy jsou v obou, v dávce tak zůstane jediný rozsah.
      const tree = new THREE.Group(), far = new THREE.Group(), farTree = new THREE.Group();
      for (const { color, geometry } of firTrunk()) tree.add(new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color, roughness: 0.9 })));
      const fir = new THREE.MeshStandardMaterial({ color: '#1f4a2a', roughness: 0.9 });
      for (let i = 0; i < FIR_TIERS; i++) farTree.add(new THREE.Mesh(firCone(i), fir));
      farTree.add(new THREE.Mesh(farFence(), new THREE.MeshStandardMaterial({ color: '#6a4a31', roughness: 0.9 })));
      farTree.position.copy(centre);
      far.add(farTree);
      const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.8), new THREE.MeshStandardMaterial({ color: '#ffd76a', emissive: '#ffb020', emissiveIntensity: 2 }));
      star.position.y = 23;
      tree.add(star);
      farTree.add(star.clone());
      tree.position.copy(centre);
      market.add(tree);
      if (huts) {
        // dřevěné boudy (attractions/marketHut.ts), barvy dílů se v dávce převedou na barvy vrcholů
        const hutMats = new Map<string, THREE.MeshStandardMaterial>();
        const lampMat = new THREE.MeshStandardMaterial({ emissive: '#ffbb55', emissiveIntensity: 2, color: '#000' });
        // prosvětlené prodejní okno: teplé světlo zevnitř, dokud je otevřeno
        const openMat = new THREE.MeshStandardMaterial({ color: '#d9a35a', emissive: '#f0a850', emissiveIntensity: 0.9, roughness: 0.9 });
        windows = openMat;
        lightWindows();
        marketStallPlaces(cx, cz).forEach(({ i }, k) => {
          const stall = new THREE.Group();
          for (const p of marketHutParts(i % 3 === 2 ? '#7c2a24' : '#b23a2e')) {
            const mat = p.glow ? lampMat : p.lit ? openMat : hutMats.get(p.color) ?? hutMats.set(p.color, new THREE.MeshStandardMaterial({ color: p.color, roughness: 0.9 })).get(p.color)!;
            stall.add(new THREE.Mesh(p.geo, mat));
          }
          stall.position.set(few[k].x, few[k].y, few[k].z);
          stall.lookAt(cx, stall.position.y, cz);
          market.add(stall);
          far.add(stall.clone());
        });
      }
      parent.add(market);
      // vlastní dávky bez slavnostního nasvícení: trh osvětlují jen řetězy světel a prosvětlené stánky, slabá teplá záře místo reflektorů
      const marketBatches = new LandmarkBatches(parent, false, { flood: MARKET_GLOW, eager: false }), entry = marketBatches.add(market, [far]);
      // vzdálenost se měří ke stromu, ne ke středu celého trhu
      entry.center.set(cx, cy + 2, cz);
      (entry as { radius: number }).radius = 0;
      entry.detailScale = FIR_NEAR / LOD_DIST.landmarks[0];
      batches.linked.push(marketBatches);
      const stalls = huts ? null : new MarketStalls(all, MARKET_GLOW);
      if (stalls) { rows = stalls; stalls.setOpen(open); parent.add(stalls.mesh, stalls.shadow, stalls.bulbs); }
      const chains = adventChains();
      chains.mesh.position.copy(centre);
      const eye = new THREE.Vector3();
      chains.mesh.onBeforeRender = (_r, _s, camera) => chains.setNear(entry.level > 0 ? 0 : chainNear(eye.setFromMatrixPosition(camera.matrixWorld).distanceTo(entry.center) / marketBatches.doorScale));
      parent.add(chains.mesh);
      // jehličí má vlastní materiál s atlasem stromů (+1 draw call do 44 m), úroveň přebírá z dávky trhu
      const { material, depth, door } = needleMaterial(treeTexture()), needles = new THREE.Mesh(adventNeedles(), material);
      applyFloodlight(material, 'landmarks', MARKET_GLOW);
      applyLampLight(material, 'object');
      needles.name = 'advent-needles';
      needles.position.copy(centre);
      needles.customDepthMaterial = depth;
      entry.updateView = (cam) => {
        stalls?.update(cam, marketBatches.doorScale);
        needles.visible = cam.distanceTo(entry.center) < FIR_NEAR * marketBatches.doorScale + 16;
      };
      needles.onBeforeRender = () => { door.value = entry.steps ?? 0; needles.geometry.setDrawRange(0, entry.level > 0 ? 0 : Infinity); };
      // v pásmu přechodu vrhá stín jen jedna podoba stromu (doorDepth)
      needles.onBeforeShadow = () => needles.geometry.setDrawRange(0, entry.level > 0 || (entry.steps ?? 0) >= 8 ? 0 : Infinity);
      parent.add(needles);
      parent.traverse((o) => { if ((o as THREE.Mesh).isMesh && !o.userData.noShadow) o.castShadow = true; });
      plain.add(parent);
      return parent;
    };
    // staví se jen podoba, kterou nastavení opravdu potřebuje
    const built = new Map<boolean, THREE.Group>();
    marketSite = {
      parent: root, plain, tree: centre, all, stalls: all, ground, ultra: null, shown: () => root.visible, onShown: null,
      setFew(on) {
        if (!built.has(on)) built.set(on, build(on));
        for (const [key, g] of built) g.visible = key === on;
        this.stalls = on ? few : all;
      },
      setOpen(on) { if (on === open) return; open = on; rows?.setOpen(on); lightWindows(); },
    };
  }

  group.traverse((o) => { if ((o as THREE.Mesh).isMesh && !o.userData.noShadow) o.castShadow = true; });
  scene.add(group);
  const updateGarden = createWallensteinGarden(group, collision);

  // orloj: ciferník a kalendář se přepočítají po herních minutách, průvod po snímcích
  let strikeT = -1, dialKey = -1;
  const mA = new THREE.Matrix4(), mB = new THREE.Matrix4();
  const rotZ = (a: number) => mA.makeRotationZ(-a);
  /** úhel po směru hodinových ručiček, posun po ručičce (m), natočení kolem ručičky */
  const onHand = (a: number, r: number, spin = 0) => mA.makeRotationZ(-a).multiply(mB.makeTranslation(0, r, 0)).multiply(mB.makeRotationY(spin));
  const updateOrloj = (dt: number, hours: number, date: Date) => {
    const e = towerEntries.get('orloj');
    if (!e) return;
    const key = (date.getFullYear() * 400 + date.getMonth() * 32 + date.getDate()) * 1440 + Math.floor(hours * 60);
    if (key !== dialKey) {
      dialKey = key;
      const s = orlojState(date.getFullYear(), date.getMonth() + 1, date.getDate(), hours);
      batches.setPart(e, 'sunHand', rotZ(s.sun));
      batches.setPart(e, 'sun', onHand(s.sun, s.sunR * DIAL_RE));
      batches.setPart(e, 'moonHand', rotZ(s.moon));
      batches.setPart(e, 'moon', onHand(s.moon, s.moonR * DIAL_RE, s.phase));
      batches.setPart(e, 'zodiac', rotZ(s.zodiac));
      batches.setPart(e, 'calendar', rotZ(s.calendar));
    }
    if (strikeT < 0) return;
    strikeT += dt;
    // po průvodu klidová poloha (přesýpací hodiny otočené o 180° a kolotoč o 360° vypadají stejně): díly mají
    // jednotkovou matici a náhrada multi_draw je kreslí se zbytkem orloje
    if (strikeT > PROCESSION_S) strikeT = -1;
    const p = processionPose(strikeT);
    batches.setPart(e, 'shutterL', mA.makeRotationY(-1.75 * p.shutter));
    batches.setPart(e, 'shutterR', mA.makeRotationY(1.75 * p.shutter));
    batches.setPart(e, 'carouselL', mA.makeRotationY(p.carousel));
    batches.setPart(e, 'carouselR', mA.makeRotationY(-p.carousel));
    batches.setPart(e, 'deathArm', mA.makeRotationX(p.deathArm));
    batches.setPart(e, 'hourglass', mA.makeRotationZ(p.hourglass));
    batches.setPart(e, 'turkHead', mA.makeRotationY(p.turk));
    batches.setPart(e, 'miserHead', mA.makeRotationX(p.miser));
    batches.setPart(e, 'vanityHead', mA.makeRotationY(p.vanity));
  };
  let jewishDialKey = -1;
  const updateJewishClock = (hours: number) => {
    const key = Math.floor(hours * 60);
    const e = towerEntries.get('jewishTownHall');
    if (!e) return;
    if (key === jewishDialKey) return;
    jewishDialKey = key;
    const angle = jewishClockAngles(hours);
    batches.setPart(e, 'hebrewHourHand', mA.makeRotationZ(angle.hour));
    batches.setPart(e, 'hebrewMinuteHand', mA.makeRotationZ(angle.minute));
    // stejné ciferníky na všech čtyřech stranách věže
    for (const side of ['', '2', '3', '4']) {
      batches.setPart(e, `romanHourHand${side}`, mA.makeRotationZ(-angle.hour));
      batches.setPart(e, `romanMinuteHand${side}`, mA.makeRotationZ(-angle.minute));
    }
  };
  // Hřbitov čeká na podrobný terén stejně jako okolní památky.
  pending.push({ x: CEMETERY_CENTER[0], z: CEMETERY_CENTER[1], run: (world, later) => {
    for (const tile of world.tilesNear(...CEMETERY_CENTER, 0)) {
      const layout = cemeteryLayout(tile.data);
      if (layout) { later(buildJosefovCemetery(group, batches, collision, layout)); break; }
    }
  } });
  return {
    setRockStone: rock.setStone,
    setChristmas: seasonalRoot ? visible => { seasonalRoot.visible = visible; marketSite?.onShown?.(); } : undefined,
    market: marketSite,
    cameraStalls: () => (seasonalRoot ? seasonalRoot.visible : christmas) ? marketSite?.ultra ?? marketSite?.stalls ?? [] : [],
    group,
    batches,
    placed: placedModels,
    bridgeLampDecorations,
    bridgeLampEntries,
    forceLod: null,
    updateLod(cam, scale, facing) {
      lodCamera.copy(cam);
      rock.updateLod(cam, this.forceLod);
      lodFacing.copy(facing ?? NO_FACING);
      lodScale = scale;
      const zofin = towerEntries.get('zofin');
      if (zofin) {
        const hidden = zofin.hidden ?? false;
        const show = this.forceLod !== null || zofinInView(cam.x, cam.y, cam.z, hidden);
        if (show === hidden) batches.setVisible(zofin, show);
      }
      // hned po poloze a směru kamery: s pohledem starým až 0,2 s by se při otočení měnily sochy v záběru
      if (carvings) carveNext();
      batches.updateLod(cam, scale, this.forceLod);
      syncPetrinAtlas(petrinEntry, petrinAtlas0, petrinAtlas1);
    },
    orlojPos,
    nepomukPos,
    towerOrigin: (key) => towerOrigins.get(key),
    charlesLamps,
    charlesStatues: frames.map((f) => ({ id: f.statue.id, name: f.statue.name, kind: f.statue.kind, x: f.x, z: f.z, y: f.y, rotY: f.rotY })),
    setCharlesStatueAtPedestal(id, atPedestal) {
      const statue = charlesEntries.get(id);
      if (!statue) return false;
      batches.setVisible(statue, atPedestal);
      const pedestal = charlesPedestals.get(id);
      if (pedestal) batches.setVisible(pedestal, !atPedestal);
      charlesAtPedestal.set(id, atPedestal);
      return true;
    },
    charlesStatueAtPedestal(id) { return charlesAtPedestal.get(id) ?? false; },
    sites,
    farProxies,
    strikeHour() { strikeT = 0; },
    get orlojT() { return strikeT; },
    carveStatues(figures, all = false) {
      if (!uncarved.size) return;
      if (!carvings) { carvings = figures; batches.reserve(figureSize(figures)); }
      if (all) while (carveNext(true));
    },
    placePending(world, all = false) {
      ready.collect(world);
      if (all) ready.run(Infinity);
    },
    placeReady(budgetMs) { ready.run(budgetMs); },
    placeNear(x, z) { ready.runNear(x, z, PLACE_TRAVEL_R); },
    waitingNear: (x, z, range, also) => ready.waiting(x, z, range, also),
    dropPartial() { ready.drop(); },
    update(dt, hours, date, pos) {
      ready.run(PLACE_BUDGET_MS);
      const petrinOpen = isOpenAt(petrinTowerHours({ y: date.getFullYear(), m: date.getMonth() + 1, d: date.getDate() }), hours);
      setPetrinNightState(petrinOpen, floodUniforms.uFloodNight.value);
      // Připravenost streamu nemá vzdálenostní práh. Prolneme jednou během 0,25 s.
      for (let i = handoffs.length - 1; i >= 0; i--) {
        const h = handoffs[i], n = lodSteps(h.age += dt, 0.25, 0.25);
        if (!n) continue;
        const target = this.forceLod ?? lodLevel(lodCamera.distanceTo(h.exact.center) - h.exact.radius, LOD_DIST.landmarks, lodScale * batches.detailScale(h.exact));
        batches.setLevel(h.exact, target, n === 16 ? 0 : -n);
        if (h.exact.hidden) batches.setVisible(h.exact, true);
        if (n < 16) batches.setLevel(h.proxy.entry, 0, n);
        else {
          batches.setVisible(h.proxy.entry, false);
          h.proxy.obj.visible = false;
          h.exact.handoff = false;
          handoffs.splice(i, 1);
        }
      }
      // Mimo dosah mohou zástupci nebo načtené modely probudit prázdnou dávku
      // i za celým blokem domů. Použijeme stejný vzorek kamery jako pro LOD.
      for (const key of EXHIBITION_KEYS) {
        const proxy = farProxies.get(key), exact = towerEntries.get(key);
        const anchor = (proxy ?? exact)?.matrix.elements;
        if (!anchor) continue;
        const range = exhibitionViewRange(key, lodCamera.y);
        const dx = lodCamera.x - anchor[12], dz = lodCamera.z - anchor[14];
        const culled = this.forceLod === null && dx * dx + dz * dz > range * range;
        if (proxy) batches.setCulled(proxy, culled);
        if (exact) batches.setCulled(exact, culled);
      }
      if (lodCamera.distanceToSquared(wheelEntry.center) < (180 * lodScale) ** 2) {
        wheelAngle = (wheelAngle + dt * Math.PI / 24) % (2 * Math.PI);
        batches.setPart(wheelEntry, MILL_WHEEL_PART, wheelRotation.makeRotationZ(wheelAngle));
      }
      updateOrloj(dt, hours, date); updateJewishClock(hours); updateGarden(dt, hours, date, pos); },
  };
}
