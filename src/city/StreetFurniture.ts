// Mobiliář z OSM (#213): lavičky, koše, sloupky, stojany na kola, pítka, reklamní sloupy, piknikové stoly,
// venkovní stoly na stolní tenis a kontejnery na tříděný odpad podle TileData.furn. Kusy v okolí kamery se slučují do jedné geometrie
// (1 draw call i bez WEBGL_multi_draw, stínový průchod 1 další), která se přestaví po posunu kamery o REBUILD_M.
// Kolize: obdélník půdorysu (FURN_FOOT) jako úsečky v kolizní mřížce dlaždice (Collision.addSegs), u přístřešku
// zastávky bez otevřené přední strany. Sklo přístřešků je druhá sloučená geometrie s průhledným materiálem
// (1 draw call navíc, jen když je přístřešek v dosahu). Do stejné geometrie kreslí i další zdroje (`addSource`):
// dopravní značky, označníky zastávek, kamery a drobný sezónní mobiliář. Kamery jsou obecné herní modely odvozené od
// vybraných uzlů silničního grafu a stanic metra, nikoli mapa skutečných bezpečnostních kamer.
import { onMalovankaSlab } from '../roads/ringPortals';
import * as THREE from 'three';
import type { GameCtx } from '../core/ctx';
import type { LoadedTile } from '../world/WorldStream';
import type { Seg } from '../world/Collision';
import type { Rect } from '../world/groundPaint';
import { StreetNameSigns } from '../roads/StreetNameSigns';
import { applyLampLight } from '../world/lampLight';
import { applySnow } from '../world/surfaceWeather';
import { shadowDepth } from '../world/colorBatch';
import { onLanguageChange, t } from '../i18n';
import { gardenSeason } from './gardenSeason';
import { findNutriaBankSites, type NutriaBankSite } from './nutriaSites';
import { effectRemaining as hackEffectRemaining, motionProgress, startHackEffect, type Hackable } from './hackable';
export { gardenSeason } from './gardenSeason';
import { furnitureBase, farPlinth, legsMesh, plinthColor, plinthMesh, postMesh } from './furnitureBase';
import { rasinLowerReach } from '../world/promenades';
import { roadsNear, walkLift } from './walkLift';
import { SEAT_KINDS } from './seatLogic';
import { FURN, FURN_FOOT, furnitureMeshes, type FurnKind, type FurnMesh } from './furnitureModels';

/** dosah vykreslení (m od kamery); sloupky jsou malé a v ústí ulic jich bývá hodně */
export const FURN_DRAW_M = 110;
const BOLLARD_DRAW_M = 70;
/** přístřešek je velký a u zastávek se na něj díváš zdálky */
const SHELTER_DRAW_M = 160;
/** do této vzdálenosti od středu přestavby plný model, dál hrubý (furnitureModels.ts) */
export const FURN_NEAR_M = 25;
/** přestavba geometrie po posunu kamery o tolik metrů */
export const REBUILD_M = 15;
/**
 * Lavičky, koše, stojany, pítka, stoly, přístřešky, kontejnery a reklamní sloupy: hrubý model je vedle plného znát
 * (lavička bez nohou, přístřešek bez skla a lavičky), proto drží plný model dál. Kamera se od středu přestavby vzdálí až o REBUILD_M, do 20 m od kamery jsou tak vždy celé. Ostatní druhy
 * ne: sloupky a zahrádky by v centru přidaly tisíce trojúhelníků.
 */
const SEEN_CLOSE: ReadonlySet<FurnKind> = new Set(['bench', 'waste_basket', 'bicycle_parking', 'drinking_water', 'picnic_table', 'table_tennis',
  'shelter', 'recycling', 'advertising_column']);
export const fullModelRadius = (kind: FurnKind): number => (SEEN_CLOSE.has(kind) ? 20 + REBUILD_M : FURN_NEAR_M);
/** nad touto výškou kamery nad terénem se mobiliář nekreslí (průlet) */
const MAX_VIEW_H = 90;
/** Dosah rohov nejširší podesty od středu mobiliáře. */
const PAVING_REACH = 2.3;

/** zahrádky kaváren (stolky, slunečníky, truhlíky) stojí od dubna do října */
const GARDEN_KINDS = new Set(['cafe_table', 'parasol', 'planter']);

/** model kusu pro společnou geometrii: neindexované vrcholy v lokálních souřadnicích (kouká na +z) */
export interface MergeMesh { pos: Float32Array; nrm: Float32Array; col: Float32Array; verts: number; glass?: FurnMesh['glass'] }
interface MovingMesh extends MergeMesh { moving?: { kind: 'bollard'; progress: number } }
interface FurnitureEffect { actionId: string; startedAt: number; until: number; passable?: boolean }

const furnitureId = (kind: FurnKind, x: number, z: number) => `furniture:${kind}:${Math.round(x * 10)},${Math.round(z * 10)}`;

/**
 * Další kusy ve společné geometrii mobiliáře (dopravní značky, označníky zastávek): všechno u kamery je jeden draw
 * call i bez WEBGL_multi_draw. `collect` přidá kusy kolem (cx, cz) s rezervou `margin` na posun kamery do další
 * přestavby; `dirty` vynutí přestavbu (nové nebo odebrané kusy).
 */
export interface MergeSource {
  /** Tato část se připojí na konec dávky a vynechá ze stínové mapy. */
  collectUnshadowed?: MergeSource['collect'];
  dirty: boolean;
  collect(cx: number, cz: number, margin: number, add: (m: MergeMesh, x: number, y: number, z: number, h: number) => void): void;
}

/** převzetí blízkých kusů podrobnými modely při přestavbě kolem (cx, cz) */
export interface FurnitureDetail { show(on: boolean): void; begin(cx: number, cz: number): void; take(m: MergeMesh, x: number, y: number, z: number, h: number): boolean; end(): void }

/** kusy dlaždice a kolize zahrádek (registrují se jen v sezóně, klíč `garden:…`) */
/** `stamp`: pořadí, ve kterém kusy dlaždice přibyly (načtení dlaždice, začátek sezóny zahrádek) */
interface TileFurn { furn: Float32Array; y: Float32Array; /** výška kusu nad `baseAt`: koš a kontejnery na svahu a na chodníku */ rise: Float32Array; /** podesta pod kusem, jen kde ji má */ plinths: Map<number, FurnMesh>; solids: Solid[]; stamp: number; bounds: Rect }
/** kolize jednoho kusu; `key` = pod kterým klíčem je v Collision, `hidden` = skrytý dočasnou plochou */
interface Solid { x: number; z: number; index: number; key: string; segs: Seg[]; hidden: boolean }

/** pruh kolizního obdélníku otočeného o h kolem (x, z): 4 úsečky */
export function footSegs(x: number, z: number, h: number, hx: number, hz: number, base: number, top: number): Seg[] {
  const c = Math.cos(h), s = Math.sin(h);
  // lokální +x → (cos h, −sin h), lokální +z → (sin h, cos h)
  const pt = (lx: number, lz: number): [number, number] => [x + lx * c + lz * s, z - lx * s + lz * c];
  const p = [pt(-hx, -hz), pt(hx, -hz), pt(hx, hz), pt(-hx, hz)];
  return p.map((a, i) => { const b = p[(i + 1) % 4]; return { ax: a[0], az: a[1], bx: b[0], bz: b[1], base, top, id: -1 }; });
}

type SignPoint = [number, number, number];
type SignUv = [number, number];

/** Generic unbranded wooden sign; the label is its only textured component. */
function nutriaSignGeometry(sites: NutriaBankSite[], groundAt: (x: number, z: number) => number): THREE.BufferGeometry {
  const positions: number[] = [], normals: number[] = [], colors: number[] = [], uvs: number[] = [];
  const tri = [0, 1, 2, 0, 2, 3];
  for (const site of sites) {
    const x = site.x + site.inlandX * 1.25, z = site.z + 1.25, y = groundAt(x, z);
    const yaw = site.inlandX * Math.PI / 2, c = Math.cos(yaw), s = Math.sin(yaw);
    const point = (lx: number, ly: number, lz: number): SignPoint => [x + lx * c + lz * s, y + ly, z - lx * s + lz * c];
    const norm = (nx: number, ny: number, nz: number): SignPoint => [nx * c + nz * s, ny, -nx * s + nz * c];
    const face = (p: SignPoint[], n: SignPoint, color: string, uv: SignUv[]) => {
      const col = new THREE.Color(color), nn = norm(...n);
      for (const i of tri) {
        positions.push(...p[i]); normals.push(...nn); colors.push(col.r, col.g, col.b); uvs.push(...uv[i]);
      }
    };
    const box = (cx: number, cy: number, cz: number, w: number, h: number, d: number, color: string) => {
      const a = cx - w / 2, b = cx + w / 2, lo = cy - h / 2, hi = cy + h / 2, f = cz + d / 2, back = cz - d / 2;
      const flat: SignUv[] = [[.99, .99], [.99, .99], [.99, .99], [.99, .99]];
      face([point(a, lo, f), point(b, lo, f), point(b, hi, f), point(a, hi, f)], [0, 0, 1], color, flat);
      face([point(b, lo, back), point(a, lo, back), point(a, hi, back), point(b, hi, back)], [0, 0, -1], color, flat);
      face([point(a, lo, back), point(a, lo, f), point(a, hi, f), point(a, hi, back)], [-1, 0, 0], color, flat);
      face([point(b, lo, f), point(b, lo, back), point(b, hi, back), point(b, hi, f)], [1, 0, 0], color, flat);
      face([point(a, hi, f), point(b, hi, f), point(b, hi, back), point(a, hi, back)], [0, 1, 0], color, flat);
      face([point(a, lo, back), point(b, lo, back), point(b, lo, f), point(a, lo, f)], [0, -1, 0], color, flat);
    };
    box(0, .405, 0, .045, .81, .045, '#584638');
    const left = -.39, right = .39, low = .79, high = 1.13, zFace = .03;
    const frontUv: SignUv[] = [[0, 0], [1, 0], [1, 1], [0, 1]];
    face([point(left, low, zFace), point(right, low, zFace), point(right, high, zFace), point(left, high, zFace)], [0, 0, 1], '#ffffff', frontUv);
    // Flip the back-face UVs so the label reads correctly from both sides.
    face([point(right, low, -zFace), point(left, low, -zFace), point(left, high, -zFace), point(right, high, -zFace)], [0, 0, -1], '#ffffff', frontUv);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeBoundingSphere();
  return geo;
}

function paintNutriaSign(canvas: HTMLCanvasElement): void {
  const c = canvas.getContext('2d')!;
  c.clearRect(0, 0, canvas.width, canvas.height);
  c.fillStyle = '#ede7d7'; c.fillRect(0, 0, canvas.width, canvas.height);
  c.strokeStyle = '#455743'; c.lineWidth = 18; c.strokeRect(9, 9, canvas.width - 18, canvas.height - 18);
  c.strokeStyle = '#9b8a6f'; c.lineWidth = 4; c.strokeRect(26, 26, canvas.width - 52, canvas.height - 52);
  c.fillStyle = '#2c342e'; c.font = 'bold 120px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText(t('fauna.noFeed'), canvas.width / 2, canvas.height / 2 + 2, canvas.width - 80);
}

export class StreetFurniture {
  readonly mesh: THREE.Mesh;
  /** One shared-texture draw call for warning signs at modeled nutria banks. */
  readonly nutriaWarning: THREE.Mesh;
  readonly nutriaWarningTexture: THREE.CanvasTexture;
  nutriaWarningLabel: string;
  /** Neprůhledná texturovaná dávka mobiliáře bez vrhaného stínu. */
  readonly streetNames: StreetNameSigns;
  /** sklo přístřešků zastávek */
  readonly glass: THREE.Mesh;
  private geo = new THREE.BufferGeometry();
  private glassGeo = new THREE.BufferGeometry();
  private glassCap = 0;
  private shadowVerts = 0;
  private drawVerts = 0;
  private tiles = new Map<string, TileFurn>();
  private readonly pavingQueue = new Map<string, { rect: Rect; cursor: number }>();
  private nutriaSignSites: NutriaBankSite[];
  private stampN = 0;
  private cap = 0;
  private center = { x: NaN, z: NaN };
  private dirty = true;
  /** místa obsazená davem akce (Silvestr) nebo dočasnou plochou (kluziště, pouť, trh): mobiliář se tam nekreslí */
  occupied: ((x: number, z: number) => boolean) | null = null;
  /** co právě stojí jako bitová maska, 0 = nic (změna přestaví geometrii) */
  occupiedActive: (() => number) | null = null;
  private occ = 0;
  /** úroveň Ultra (city/ultra/streetDetail.ts) převezme kusy u kamery: vrátí true a společná geometrie je vynechá */
  private detail: FurnitureDetail | null = null;
  /** je sezóna zahrádek (duben až říjen podle data ve hře) */
  private season: boolean;
  private sources: MergeSource[] = [];
  private readonly deviceEffects = new Map<string, FurnitureEffect>();
  private readonly deviceCollision = new Map<string, Seg[]>();
  private lastDeviceSteps = new Map<string, number>();
  private now = 0;
  /** počty pro testy a ladění */
  readonly stats = { tiles: 0, total: 0, drawn: 0, tris: 0, glassTris: 0, gardens: 0 };

  constructor(private ctx: GameCtx) {
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
    applyLampLight(mat, 'object');
    applySnow(mat, 1, false, undefined, true);
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.name = 'street-furniture';
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.customDepthMaterial = shadowDepth.mesh;
    this.mesh.onBeforeShadow = () => this.geo.setDrawRange(0, this.shadowVerts);
    this.mesh.onAfterShadow = () => this.geo.setDrawRange(0, this.drawVerts);
    this.mesh.matrixAutoUpdate = false;
    // geometrie je jen kolem kamery a celá v záběru nebo těsně za ním: obalová koule by jen stála čas
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    ctx.scene.add(this.mesh);
    const gmat = new THREE.MeshStandardMaterial({ color: 0xcfe2e8, roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.26, depthWrite: false, side: THREE.DoubleSide });
    applyLampLight(gmat, 'object');
    this.glass = new THREE.Mesh(this.glassGeo, gmat);
    this.glass.name = 'street-shelter-glass';
    this.glass.matrixAutoUpdate = false;
    this.glass.frustumCulled = false;
    this.glass.visible = false;
    this.glass.renderOrder = 1;
    this.streetNames = new StreetNameSigns(ctx);
    this.nutriaSignSites = findNutriaBankSites((x, z) => ctx.terrain.isWater(x, z));
    const signCanvas = document.createElement('canvas'); signCanvas.width = 768; signCanvas.height = 288;
    this.nutriaWarningLabel = t('fauna.noFeed');
    paintNutriaSign(signCanvas);
    this.nutriaWarningTexture = new THREE.CanvasTexture(signCanvas);
    this.nutriaWarningTexture.colorSpace = THREE.SRGBColorSpace;
    this.nutriaWarningTexture.anisotropy = 2;
    const signMat = new THREE.MeshStandardMaterial({ map: this.nutriaWarningTexture, vertexColors: true, roughness: .82, side: THREE.DoubleSide });
    applyLampLight(signMat, 'object');
    applySnow(signMat, 1, false, undefined, true);
    this.nutriaWarning = new THREE.Mesh(nutriaSignGeometry(this.nutriaSignSites, (x, z) => ctx.terrain.heightAt(x, z)), signMat);
    this.nutriaWarning.name = 'nutria-no-feed-signs';
    this.nutriaWarning.castShadow = false; this.nutriaWarning.receiveShadow = false; this.nutriaWarning.frustumCulled = false;
    this.nutriaWarning.visible = false; this.nutriaWarning.matrixAutoUpdate = false;
    this.nutriaWarning.userData.label = this.nutriaWarningLabel;
    onLanguageChange.push(() => {
      this.nutriaWarningLabel = t('fauna.noFeed');
      this.nutriaWarning.userData.label = this.nutriaWarningLabel;
      paintNutriaSign(signCanvas);
      this.nutriaWarningTexture.needsUpdate = true;
    });
    ctx.scene.add(this.glass, this.streetNames.mesh, this.nutriaWarning);
    this.grow(4096);
    this.growGlass(512);
    this.season = gardenSeason(ctx.time.date);
    ctx.time.onDay.push(() => this.setSeason(gardenSeason(ctx.time.date)));
    ctx.world.onTileLoaded.push((t) => this.addTile(t));
    ctx.world.onTileRoads?.push((t) => this.restand(t.key));
    ctx.world.onTileUnloaded.push((t) => this.removeTile(t));
    ctx.world.forEachTile((t) => this.addTile(t));
  }

  /** zdroj dalších kusů ve společné geometrii (značky, označníky zastávek, kamery a sezónní drobnosti) */
  addSource(s: MergeSource): void {
    this.sources.push(s);
    this.dirty = true;
  }

  setDetail(d: FurnitureDetail | null): void {
    this.detail = d;
    this.dirty = true;
  }

  /** Only loaded map furniture can be operated; callers still apply the common radius and line-of-sight checks. */
  terminalTargets(x: number, z: number, radius: number): Hackable[] {
    const targets: Hackable[] = [];
    for (const tile of this.ctx.world.tilesNear(x, z, radius)) {
      const state = this.tiles.get(`furn:${tile.key}`);
      if (!state) continue;
      const a = state.furn;
      for (let i = 0; i < a.length; i += 4) {
        const kind = FURN[a[i + 2]];
        if (kind !== 'bollard') continue;
        const tx = a[i], tz = a[i + 1];
        if (Math.hypot(tx - x, tz - z) > radius) continue;
        const id = furnitureId(kind, tx, tz);
        const action = { id: 'bollard-lower', duration: 0, effectDuration: 35 };
        targets.push({
          id, kind, labelKey: 'hack.device.bollard', x: tx, z: tz,
          state: (now) => {
            const effect = this.deviceEffects.get(id), remaining = hackEffectRemaining(effect, now);
            const blockedRemaining = remaining === 0 ? this.deviceEffectRemaining(now) : 0;
            return { active: remaining > 0, remaining, actions: remaining > 0 || blockedRemaining > 0 ? [] : [action], blockedRemaining };
          },
          activate: (actionId, now) => this.activateDevice(id, actionId, now, action.effectDuration),
        });
      }
    }
    return targets;
  }

  private activateDevice(id: string, actionId: string, now: number, duration: number): boolean {
    const valid = actionId === 'bollard-lower';
    const sameKind = id.startsWith('furniture:bollard:');
    const effect = valid ? startHackEffect(actionId, now, duration) : null;
    if (!sameKind || !effect || [...this.deviceEffects.values()].some((current) => hackEffectRemaining(current, now) > 0)) return false;
    this.deviceEffects.delete(id);
    this.deviceEffects.set(id, { ...effect, passable: false });
    this.lastDeviceSteps.delete(id);
    this.dirty = true;
    return true;
  }

  private deviceEffectRemaining(now: number): number {
    let remaining = 0;
    for (const effect of this.deviceEffects.values()) remaining = Math.max(remaining, hackEffectRemaining(effect, now));
    return remaining;
  }

  private grow(verts: number): void {
    this.cap = verts;
    for (const [name, n] of [['position', 3], ['normal', 3], ['color', 3]] as const) {
      const a = new THREE.BufferAttribute(new Float32Array(verts * n), n);
      a.setUsage(THREE.DynamicDrawUsage);
      this.geo.setAttribute(name, a);
    }
  }

  private growGlass(verts: number): void {
    this.glassCap = verts;
    for (const name of ['position', 'normal'] as const) {
      const a = new THREE.BufferAttribute(new Float32Array(verts * 3), 3);
      a.setUsage(THREE.DynamicDrawUsage);
      this.glassGeo.setAttribute(name, a);
    }
  }

  private addTile(t: LoadedTile): void {
    const furn = t.data.furn;
    if (!furn || !furn.length) return;
    const y = new Float32Array(furn.length / 4), rise = new Float32Array(furn.length / 4), solids: Solid[] = [], plinths = new Map<number, FurnMesh>();
    const bounds = { minX: Infinity, minZ: Infinity, maxX: -Infinity, maxZ: -Infinity };
    const f = { furn, y, rise, plinths, solids, stamp: ++this.stampN, bounds };
    for (let i = 0, k = 0; i < furn.length; i += 4, k++) {
      const x = furn[i], z = furn[i + 1], kind = FURN[furn[i + 2]];
      if (!kind) continue;
      bounds.minX = Math.min(bounds.minX, x); bounds.maxX = Math.max(bounds.maxX, x);
      bounds.minZ = Math.min(bounds.minZ, z); bounds.maxZ = Math.max(bounds.maxZ, z);
      const foot = this.placeOnSurface(t, f, k, kind);
      if (FURN_FOOT[kind][2] <= 0) continue;
      const fs = this.solidSegs(kind, x, z, furn[i + 3], foot, y[k]);
      if (kind === 'bollard') {
        const id = furnitureId(kind, x, z);
        this.deviceCollision.set(id, fs);
        solids.push({ x, z, index: k, key: `device:${id}`, segs: fs, hidden: this.hides(x, z) });
      } else solids.push({ x, z, index: k, key: `${GARDEN_KINDS.has(kind) ? 'garden' : 'furn'}:${t.key}`, segs: fs, hidden: this.hides(x, z) });
    }
    this.tiles.set(`furn:${t.key}`, f);
    this.setCollision(solids, new Set(solids.map((s) => s.key)));
    this.stats.tiles = this.tiles.size;
    this.stats.total += furn.length / 4;
    this.dirty = true;
  }

  private solidSegs(kind: FurnKind, x: number, z: number, h: number, foot: { low: number }, y: number): Seg[] {
    const [hx, hz, height] = FURN_FOOT[kind], segs = footSegs(x, z, h, hx, hz, foot.low - 0.3, y + height);
    // přístřešek: přední strana (lokální +z, třetí úsečka) je otevřená
    if (kind === 'shelter') segs.splice(2, 1);
    return segs;
  }

  private placeOnSurface(t: LoadedTile, f: TileFurn, index: number, kind: FurnKind) {
    const i = index * 4, { furn, rise, y, plinths } = f, x = furn[i], z = furn[i + 1];
    const roads = kind === 'recycling' || kind === 'waste_basket' ? roadsNear(t.data.roads, x, z) : [];
    const reach = kind === 'shelter' ? this.baseAt(x, z) + 3 : 0;
    const foot = furnitureBase(kind, x, z, furn[i + 3], (px, pz) => this.baseAt(px, pz), (px, pz) => walkLift(roads, px, pz),
      // nad deskou a nad vyříznutým terénem nábřeží platí stejná zem jako pro ostatní kusy (koruna), jinde nakreslená ulice v bodě
      (px, pz) => onMalovankaSlab(px, pz) || this.ctx.collision.sunkenCrown?.(px, pz) ? this.baseAt(px, pz) : this.ctx.collision.drawnStreetAt(px, pz, reach));
    rise[index] = foot.y - this.baseAt(x, z);
    y[index] = foot.y + this.seatLift(kind, x, z, foot.y);
    if (foot.plinth) plinths.set(index, kind === 'waste_basket' ? postMesh(foot.plinth) : kind === 'shelter' ? legsMesh(foot.plinth) : plinthMesh(foot.plinth, plinthColor(t.data.areas, roads, x, z), foot.hidden));
    else plinths.delete(index);
    return foot;
  }

  /** Přepočet pat po načtení nebo přestavbě dlažby Rašínova nábřeží. */
  reseatPromenade(surface: Rect): void {
    const rect = { minX: surface.minX - PAVING_REACH, minZ: surface.minZ - PAVING_REACH,
      maxX: surface.maxX + PAVING_REACH, maxZ: surface.maxZ + PAVING_REACH };
    for (const [tile, { bounds }] of this.tiles) {
      if (bounds.maxX < rect.minX || bounds.minX > rect.maxX || bounds.maxZ < rect.minZ || bounds.minZ > rect.maxZ) continue;
      const key = tile.slice(5), before = this.pavingQueue.get(key)?.rect;
      this.pavingQueue.set(key, { cursor: 0, rect: before ? {
        minX: Math.min(before.minX, rect.minX), minZ: Math.min(before.minZ, rect.minZ),
        maxX: Math.max(before.maxX, rect.maxX), maxZ: Math.max(before.maxZ, rect.maxZ),
      } : rect });
    }
  }

  private pumpPromenadeFurniture(): void {
    for (const [key, job] of this.pavingQueue) {
      const tile = this.ctx.world.tiles.get(key), f = this.tiles.get(`furn:${key}`);
      if (!tile || !f) { this.pavingQueue.delete(key); continue; }
      const { furn } = f, adjusted: Seg[] = [];
      const { cursor, rect } = job;
      const deadline = performance.now() + 1;
      let i = cursor;
      for (; i < furn.length && (i === cursor || performance.now() < deadline); i += 4) {
        const index = i / 4, x = furn[i], z = furn[i + 1], kind = FURN[furn[i + 2]];
        if (!kind || !rasinLowerReach(x, z, PAVING_REACH) || x < rect.minX || x > rect.maxX || z < rect.minZ || z > rect.maxZ) continue;
        this.reseat(tile, f, index, kind, adjusted);
      }
      if (adjusted.length) this.ctx.collision.refreshSegHeights(adjusted);
      if (i < furn.length) job.cursor = i; else this.pavingQueue.delete(key);
      return;
    }
  }

  /** Znovu usadí kus i s patkou a výškou kolize; upravené úsečky přidá do `adjusted`. */
  private reseat(tile: LoadedTile, f: TileFurn, index: number, kind: FurnKind, adjusted: Seg[]): void {
    const oldY = f.y[index], oldPlinth = f.plinths.get(index);
    const foot = this.placeOnSurface(tile, f, index, kind);
    const solid = f.solids.find(s => s.index === index);
    if (solid) {
      const segs = this.solidSegs(kind, f.furn[index * 4], f.furn[index * 4 + 1], f.furn[index * 4 + 3], foot, f.y[index]);
      const { base, top } = segs[0];
      if (solid.segs[0].base !== base || solid.segs[0].top !== top) {
        for (const seg of solid.segs) { seg.base = base; seg.top = top; }
        adjusted.push(...solid.segs);
      }
    }
    if (oldY !== f.y[index] || oldPlinth !== f.plinths.get(index)) this.dirty = true;
  }

  /** povrch pod mobiliářem: terén, u okruhu na Malovance deska nad ním */
  private baseAt(x: number, z: number): number {
    return onMalovankaSlab(x, z) ? this.ctx.collision.groundAt(x, z, Infinity).y : this.ctx.collision.standAt(x, z);
  }

  /** Místa k sezení a zahrádky stojí na nakreslené dlažbě, aby seděl nad ní i ten, kdo je na nich. Koše a kontejnery mají chodník ve `furnitureBase`. */
  private seatLift(kind: FurnKind, x: number, z: number, y: number): number {
    return SEAT_KINDS.has(kind) || GARDEN_KINDS.has(kind) ? this.ctx.collision.footLift(x, z, y) : 0;
  }

  /** Nakreslený povrch dlaždice přišel až po jejím mobiliáři. */
  private restand(key: string): void {
    const f = this.tiles.get(`furn:${key}`);
    if (!f) return;
    const tile = this.ctx.world.tiles?.get(key), adjusted: Seg[] = [];
    for (let i = 0, k = 0; i < f.furn.length; i += 4, k++) {
      const x = f.furn[i], z = f.furn[i + 1], kind = FURN[f.furn[i + 2]];
      if (!kind) continue;
      // přístřešek závisí na zemi pod celým půdorysem, ne jen ve středu
      if (kind === 'shelter' && tile) { this.reseat(tile, f, k, kind, adjusted); continue; }
      const y = this.baseAt(x, z) + f.rise[k];
      f.y[k] = y + this.seatLift(kind, x, z, y);
    }
    if (adjusted.length) this.ctx.collision.refreshSegHeights(adjusted);
    this.dirty = true;
  }

  private removeTile(t: LoadedTile): void {
    this.pavingQueue.delete(t.key);
    const key = `furn:${t.key}`, f = this.tiles.get(key);
    if (!f) return;
    for (let i = 0; i < f.furn.length; i += 4) {
      const kind = FURN[f.furn[i + 2]];
      if (kind === 'bollard') {
        const id = furnitureId(kind, f.furn[i], f.furn[i + 1]);
        this.deviceEffects.delete(id); this.lastDeviceSteps.delete(id);
        this.ctx.collision.removeTile(`device:${id}`); this.deviceCollision.delete(id);
      }
    }
    this.tiles.delete(key);
    this.ctx.collision.removeTile(key);
    this.ctx.collision.removeTile(`garden:${t.key}`);
    this.stats.tiles = this.tiles.size;
    this.stats.total -= f.furn.length / 4;
    this.dirty = true;
  }

  /** stojí kus tam, kde je teď dočasná plocha? Nekreslí se a nemá ani kolizi. */
  private hides(x: number, z: number): boolean { return !!this.occ && !!this.occupied?.(x, z); }

  /** zapíše kolizi kusů pod klíči `keys`: bez skrytých, bez zahrádek mimo sezónu a bez právě zasunutých sloupků */
  private setCollision(solids: readonly Solid[], keys: ReadonlySet<string>): void {
    for (const key of keys) {
      const off = key.startsWith('garden:') ? !this.season : key.startsWith('device:') && !!this.deviceEffects.get(key.slice(7))?.passable;
      const segs = off ? [] : solids.flatMap((s) => (s.key === key && !s.hidden ? s.segs : []));
      if (segs.length) this.ctx.collision.addSegs(key, segs); else this.ctx.collision.removeTile(key);
    }
  }

  /** dočasná plocha vyrostla nebo zmizela: kolize se změní jen u klíčů, kterých se to týká */
  private refreshHidden(): void {
    for (const { solids } of this.tiles.values()) {
      const keys = new Set<string>();
      for (const s of solids) { const hidden = this.hides(s.x, s.z); if (hidden !== s.hidden) { s.hidden = hidden; keys.add(s.key); } }
      if (keys.size) this.setCollision(solids, keys);
    }
  }

  private range = 1;
  /** násobek dohledu z nastavení (`streetRange`) */
  setRange(k: number): void { if (k !== this.range) { this.range = k; this.dirty = true; } }

  update(visible: boolean, now = this.now): void {
    this.advanceDeviceEffects(now);
    this.pumpPromenadeFurniture();
    this.streetNames.update(visible);
    const cam = this.ctx.camera.position;
    const high = cam.y - this.ctx.terrain.heightAt(cam.x, cam.z) > MAX_VIEW_H;
    this.mesh.visible = visible && !high && this.stats.tris > 0;
    this.glass.visible = this.mesh.visible && this.stats.glassTris > 0;
    this.nutriaWarning.visible = visible && !high && this.nutriaSignSites.some((s) =>
      Math.hypot(s.x + s.inlandX * 1.25 - cam.x, s.z + 1.25 - cam.z) < 70,
    );
    this.detail?.show(visible && !high);
    // i v interiéru a z výšky: hráč se může vrátit rovnou na místo skrytého kusu
    const occ = this.occupiedActive?.() ?? 0;
    if (occ !== this.occ) { this.occ = occ; this.dirty = true; this.refreshHidden(); }
    if (!visible || high) return;
    if (!this.dirty && !this.sources.some((s) => s.dirty) && Math.hypot(cam.x - this.center.x, cam.z - this.center.z) < REBUILD_M) return;
    this.rebuild(cam.x, cam.z);
    this.mesh.visible = this.stats.tris > 0;
    this.glass.visible = this.stats.glassTris > 0;
  }

  private advanceDeviceEffects(now: number): void {
    this.now = now;
    let activeCount = 0;
    for (const [id, effect] of this.deviceEffects) {
      if (effect.until <= now) {
        const { passable } = effect;
        this.deviceEffects.delete(id);
        if (passable) this.restoreDeviceCollision(id);
        this.lastDeviceSteps.delete(id); this.dirty = true;
        continue;
      }
      activeCount++;
      const progress = this.deviceProgress(effect, now), passable = progress >= 0.94;
      if (passable !== !!effect.passable) {
        effect.passable = passable;
        if (passable) this.ctx.collision.removeTile(`device:${id}`); else this.restoreDeviceCollision(id);
      }
      const step = Math.round(progress * 6);
      if (this.lastDeviceSteps.get(id) !== step) { this.lastDeviceSteps.set(id, step); this.dirty = true; }
    }
    if (!activeCount && this.lastDeviceSteps.size) this.lastDeviceSteps.clear();
  }

  private deviceProgress(effect: FurnitureEffect, now: number): number {
    return motionProgress(effect, now);
  }

  private restoreDeviceCollision(id: string): void {
    const segs = this.deviceCollision.get(id), key = `device:${id}`;
    if (!segs) return;
    for (const { solids } of this.tiles.values()) if (solids.some((s) => s.key === key && s.hidden)) return;
    this.ctx.collision.addSegs(key, segs);
  }

  /** začátek nebo konec sezóny zahrádek: kolize stolků zapnout / vypnout a přestavět geometrii */
  private setSeason(on: boolean): void {
    if (on === this.season) return;
    this.season = on;
    for (const [key, f] of this.tiles) {
      const gk = `garden:${key.slice(5)}`;
      if (!f.solids.some((s) => s.key === gk)) continue;
      if (on) f.stamp = ++this.stampN;
      this.setCollision(f.solids, new Set([gk]));
    }
    this.dirty = true;
  }

  /** sloučí kusy do FURN_DRAW_M (+ rezerva na posun do další přestavby) kolem (cx, cz) */
  private rebuild(cx: number, cz: number): void {
    this.center = { x: cx, z: cz };
    this.dirty = false;
    const near = furnitureMeshes(0), far = furnitureMeshes(1);
    const share = this.range, R = FURN_DRAW_M * share + REBUILD_M, RB = BOLLARD_DRAW_M * share + REBUILD_M, RS = SHELTER_DRAW_M * share + REBUILD_M;
    // první průchod: výběr a počet vrcholů
    let verts = 0, gverts = 0, gardens = 0, plinthsDrawn = 0;
    const PX: number[] = [], PY: number[] = [], PZ: number[] = [], PH: number[] = [], pickM: MovingMesh[] = [];
    this.detail?.begin(cx, cz);
    const add = (m: MergeMesh, x: number, y: number, z: number, h: number) => {
      if (this.detail?.take(m, x, y, z, h)) return;
      PX.push(x); PY.push(y); PZ.push(z); PH.push(h); pickM.push(m as MovingMesh);
      verts += m.verts;
      if (m.glass) gverts += m.glass.verts;
    };
    for (const f of this.tiles.values()) {
      const a = f.furn;
      for (let i = 0; i < a.length; i += 4) {
        if (!near[a[i + 2]]) continue;
        const k = FURN[a[i + 2]], r = k === 'bollard' ? RB : k === 'shelter' ? RS : R, dx = a[i] - cx, dz = a[i + 1] - cz, d2 = dx * dx + dz * dz;
        if (d2 > r * r) continue;
        if (this.hides(a[i], a[i + 1])) continue;
        if (GARDEN_KINDS.has(k)) { if (!this.season) continue; gardens++; }
        const base = (d2 < fullModelRadius(k) ** 2 ? near : far)[a[i + 2]], id = k === 'bollard' ? furnitureId(k, a[i], a[i + 1]) : '';
        const effect = id ? this.deviceEffects.get(id) : undefined;
        const moving = effect && k === 'bollard'
          ? { ...base, moving: { kind: k, progress: this.deviceProgress(effect, this.now) } as const }
          : base;
        add(moving, a[i], f.y[i >> 2], a[i + 1], a[i + 3]);
        const plinth = f.plinths.get(i >> 2);
        if (plinth) { add(d2 < fullModelRadius(k) ** 2 ? plinth : farPlinth(plinth), a[i], f.y[i >> 2], a[i + 1], a[i + 3]); plinthsDrawn++; }
      }
    }
    const furnDrawn = pickM.length - plinthsDrawn;
    for (const src of this.sources) { src.collect(cx, cz, REBUILD_M, add); src.dirty = false; }
    this.shadowVerts = verts;
    for (const src of this.sources) src.collectUnshadowed?.(cx, cz, REBUILD_M, add);
    if (verts > this.cap) this.grow(Math.max(verts, this.cap * 2));
    if (gverts > this.glassCap) this.growGlass(Math.max(gverts, this.glassCap * 2));
    const GP = this.glassGeo.getAttribute('position').array as Float32Array, GN = this.glassGeo.getAttribute('normal').array as Float32Array;
    let go = 0;
    const pos = this.geo.getAttribute('position') as THREE.BufferAttribute, nrm = this.geo.getAttribute('normal') as THREE.BufferAttribute;
    const col = this.geo.getAttribute('color') as THREE.BufferAttribute;
    const P = pos.array as Float32Array, N = nrm.array as Float32Array, C = col.array as Float32Array;
    let o = 0;
    for (let q = 0; q < pickM.length; q++) {
      const m = pickM[q], x = PX[q], z = PZ[q], y = PY[q], h = PH[q], c = Math.cos(h), s = Math.sin(h);
      const mp = m.pos, mn = m.nrm;
      for (let v = 0; v < m.verts * 3; v += 3) {
        const lx = mp[v], lz = mp[v + 2], nx = mn[v], ny = mn[v + 1], nz = mn[v + 2];
        let ly = mp[v + 1];
        if (m.moving?.kind === 'bollard') ly *= 1 - 0.96 * m.moving.progress;
        P[o + v] = x + lx * c + lz * s; P[o + v + 1] = y + ly; P[o + v + 2] = z - lx * s + lz * c;
        N[o + v] = nx * c + nz * s; N[o + v + 1] = ny; N[o + v + 2] = -nx * s + nz * c;
      }
      C.set(m.col, o);
      o += m.verts * 3;
      const g = m.glass;
      if (g) {
        for (let v = 0; v < g.verts * 3; v += 3) {
          const lx = g.pos[v], lz = g.pos[v + 2];
          GP[go + v] = x + lx * c + lz * s; GP[go + v + 1] = y + g.pos[v + 1]; GP[go + v + 2] = z - lx * s + lz * c;
          const nx = g.nrm[v], nz = g.nrm[v + 2];
          GN[go + v] = nx * c + nz * s; GN[go + v + 1] = g.nrm[v + 1]; GN[go + v + 2] = -nx * s + nz * c;
        }
        go += g.verts * 3;
      }
    }
    for (const name of ['position', 'normal']) {
      const a = this.glassGeo.getAttribute(name) as THREE.BufferAttribute;
      a.clearUpdateRanges(); a.addUpdateRange(0, go); a.needsUpdate = true;
    }
    this.glassGeo.setDrawRange(0, go / 3);
    this.stats.glassTris = go / 9;
    const drawn = furnDrawn;
    for (const a of [pos, nrm, col]) { a.clearUpdateRanges(); a.addUpdateRange(0, o); a.needsUpdate = true; }
    this.drawVerts = o / 3;
    this.geo.setDrawRange(0, this.drawVerts);
    this.stats.drawn = drawn;
    this.stats.gardens = gardens;
    this.detail?.end();
    this.stats.tris = o / 9;
  }

  /** kusy do r metrů od bodu (testy): počty podle druhu */
  /**
   * kusy do r m od (x, z) včetně výšky terénu pod nimi; mimo sezónu bez zahrádek, pod davem akce nic
   * (sedící lidé, SeatedPeople)
   */
  /** poslední `stamp` (kusy s vyšším přibyly později) */
  get stamp(): number { return this.stampN; }

  forEachNear(x: number, z: number, r: number, cb: (kind: FurnKind, x: number, z: number, h: number, y: number, stamp: number) => void): void {
    const r2 = r * r;
    for (const f of this.tiles.values()) {
      const a = f.furn;
      for (let i = 0, k = 0; i < a.length; i += 4, k++) {
        const dx = a[i] - x, dz = a[i + 1] - z;
        if (dx * dx + dz * dz > r2) continue;
        const kind = FURN[a[i + 2]];
        if (!kind || (!this.season && GARDEN_KINDS.has(kind))) continue;
        if (this.hides(a[i], a[i + 1])) continue;
        cb(kind, a[i], a[i + 1], a[i + 3], f.y[k], f.stamp);
      }
    }
  }

  near(x: number, z: number, r: number): Record<string, number> {
    const out: Record<string, number> = {};
    for (const f of this.tiles.values()) {
      for (let i = 0; i < f.furn.length; i += 4) {
        if (Math.hypot(f.furn[i] - x, f.furn[i + 1] - z) > r) continue;
        const k = FURN[f.furn[i + 2]];
        out[k] = (out[k] ?? 0) + 1;
      }
    }
    return out;
  }
}
