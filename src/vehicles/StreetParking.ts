import type { RoadGraph } from '../roads/RoadGraph';
import { parkingDirection } from '../roads/parkingDirection';
import { parkingBodiesOverlap } from './parkingBodies';
import { parkedCarHash } from '../data/parkedCarHash.mjs';
import { applyCarGlass } from './carGeometry';
// Zaparkovaná auta podél ulic (#213) z TileData.cars (místa z parkovacích tagů OSM, tools/lib/parking.mjs). Auta
// do PARK_DRAW_M od kamery se slučují do jedné geometrie (1 draw call i bez WEBGL_multi_draw), do PARK_NEAR_M model
// LOD1 karoserie (do PARK_WHEELS_M s kulatými koly), dál kvádr s kabinou. Geometrie se přestaví po posunu kamery o REBUILD_M nebo při změně vozidel:
// místo, kde stojí (nebo odkud odjelo) vozidlo hráče z VehicleManager, zůstane prázdné. Kolize obdélníkem karoserie.
import * as THREE from 'three';
import type { GameCtx } from '../core/ctx';
import type { LoadedTile } from '../world/WorldStream';
import type { Collision, Seg } from '../world/Collision';
import { applyLampLight } from '../world/lampLight';
import { applySnow } from '../world/surfaceWeather';
import { shadowDepth } from '../world/colorBatch';
import { footSegs } from '../city/StreetFurniture';
import { BODY_SPECS, passengerBody, type CarBody, type CarSpec } from './carSpecs';
import { contactShade } from './contactShade';
import { PARK_MAX_TILT } from './wheelGround';
import { drawnSurface } from '../roads/drawnSurface';
import { carBatchGeometry, parkedNearGeometry } from './carBatch';
import { MOVING_RESERVE, realisticPaint, ultraCars, ULTRA_REACH } from './carUltra';
import type { UltraCars, UltraCarSource } from './ultra/UltraCars';
import { ultraMode } from '../render/ultraMode';
import { carShaped } from './carShape';
import type { CameraBox } from '../player/cameraObstruction';

export const PARK_DRAW_M = 170;
export const PARK_NEAR_M = 40;
const REBUILD_M = 15;
/** kulatá kola s disky: do 12 m od kamery i těsně před další přestavbou */
export const PARK_WHEELS_M = 12 + REBUILD_M;
/** vozidla a místa, která ovlivní přestavbu kolem jejího středu */
const NEAR_M = PARK_DRAW_M + REBUILD_M + 5;
const MAX_VIEW_H = 90;

/** barvy laku zaparkovaných aut (v Praze převažuje šedá, stříbrná, černá a bílá) */
export const PARK_COLORS = ['#7f8c8d', '#c9ccce', '#1b1b1b', '#ecf0f1', '#2c3e50', '#95a5a6', '#c0392b', '#2980b9', '#556b2f', '#8e6e53', '#16a085', '#d35400'];

/** karoserie a barva auta na místě (x, z): deterministicky podle polohy */
export function parkedLook(x: number, z: number): { body: CarBody; color: string } {
  const a = Math.round(x * 10), b = Math.round(z * 10);
  return { body: passengerBody(parkedCarHash(a, b)), color: ultraMode.active ? realisticPaint(x, z) : PARK_COLORS[Math.floor(parkedCarHash(b, a) * PARK_COLORS.length)] };
}

/** semínko značky auta na místě (x, z) */
export const parkedPlate = (x: number, z: number): number => 1 + Math.floor(parkedCarHash(Math.round(x), Math.round(z)) * 990);

/** klíč místa jako číslo: procházení všech míst v okolí nesmí skládat tisíce řetězců */
const slotId = (x: number, z: number): number => Math.round(x * 10) * 4194304 + Math.round(z * 10);
const idOf = (key: string): number => { const i = key.indexOf(','); return +key.slice(0, i) * 4194304 + +key.slice(i + 1); };
/** liší se dvě množiny klíčů míst v některém místě do `r` metrů od [x, z]? */
export function slotsDiffer(a: ReadonlySet<string>, b: ReadonlySet<string>, x: number, z: number, r: number): boolean {
  const near = (key: string) => { const i = key.indexOf(','); return Math.hypot(+key.slice(0, i) / 10 - x, +key.slice(i + 1) / 10 - z) < r; };
  for (const k of a) if (!b.has(k) && near(k)) return true;
  for (const k of b) if (!a.has(k) && near(k)) return true;
  return false;
}
/** klíč místa (0,1 m) */
export const slotKey = (x: number, z: number): string => `${Math.round(x * 10)},${Math.round(z * 10)}`;

interface CarMesh { pos: Float32Array; nrm: Float32Array; col: Float32Array; paint: Float32Array; verts: number }

/** hrubý model na dálku: karoserie v laku nad prahem, tmavší kabina a pod prahem tmavé bloky v místech kol (40 trojúhelníků) */
function boxCar(body: CarBody): THREE.BufferGeometry {
  const s = BODY_SPECS[body], L = s.length, W = s.width, H = s.height;
  const sill = s.shape.sill;
  const low = new THREE.BoxGeometry(W, H * 0.63 - sill, L * 0.98); low.translate(0, (H * 0.63 + sill) / 2, 0);
  const cab = new THREE.BoxGeometry(W * 0.86, H * 0.36, L * 0.52); cab.translate(0, H * 0.63 + H * 0.18, -L * 0.04);
  const out: THREE.BufferGeometry[] = [];
  for (const [g, paint] of [[low, 1], [cab, 0]] as const) {
    const n = g.toNonIndexed(); n.deleteAttribute('uv');
    const c = n.attributes.position.count;
    n.setAttribute('color', new THREE.BufferAttribute(new Float32Array(c * 3).fill(paint ? 1 : 0.16), 3));
    n.setAttribute('aPaint', new THREE.BufferAttribute(new Float32Array(c).fill(paint), 1));
    out.push(n);
  }
  const pos: number[] = [], nrm: number[] = [], col: number[] = [], pnt: number[] = [];
  for (const g of out) {
    pos.push(...(g.attributes.position.array as Float32Array)); nrm.push(...(g.attributes.normal.array as Float32Array));
    col.push(...(g.attributes.color.array as Float32Array)); pnt.push(...(g.attributes.aPaint.array as Float32Array));
  }
  // Kola: pod prahem jen boky a čela, spodní hrana zúžená, aby se z boku četla kulatě. Bez nich by auto viselo ve vzduchu.
  const x = W * 0.49, top = s.wheelRadius * 1.1, bottom = s.wheelRadius * 0.6;
  const normal = new THREE.Vector3(), edge = new THREE.Vector3();
  const quad = (...p: P[]): void => {
    normal.set(...p[1]).sub(edge.set(...p[0])).cross(new THREE.Vector3(...p[2]).sub(edge)).normalize();
    for (const i of [0, 1, 2, 0, 2, 3]) { pos.push(...p[i]); nrm.push(normal.x, normal.y, normal.z); col.push(0.025, 0.025, 0.025); pnt.push(0); }
  };
  for (const z of [-s.axleZ, s.axleZ]) {
    quad([x, 0, z + bottom], [x, 0, z - bottom], [x, sill, z - top], [x, sill, z + top]);
    quad([-x, 0, z - bottom], [-x, 0, z + bottom], [-x, sill, z + top], [-x, sill, z - top]);
    quad([-x, 0, z + bottom], [x, 0, z + bottom], [x, sill, z + top], [-x, sill, z + top]);
    quad([x, 0, z - bottom], [-x, 0, z - bottom], [-x, sill, z - top], [x, sill, z - top]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aPaint', new THREE.Float32BufferAttribute(pnt, 1));
  return g;
}

type P = readonly [number, number, number];

/**
 * Hrubý model na dálku v Ultra: boční profil karoserie (kapota, sklo, střecha), prosklená zúžená kabina a tmavý spodek
 * místo kol; 30 trojúhelníků, se stupněm kufru 32. Přídí míří k +z.
 */
function profileCar(body: CarBody): THREE.BufferGeometry {
  const spec = BODY_SPECS[body], s = spec.shape, h = spec.length / 2, w = spec.width / 2;
  const zW = h - s.hood, zT = zW - s.screen;
  // krátký převis pod zadním oknem splývá se zádí (bez plošky na kufru)
  const trunk = s.rearBase > 0.3, zB = trunk ? -h + s.rearBase : -h, zR = Math.max(zB, -h + s.rearTop);
  const top = w - s.taper, under = w - 0.1, end = h - 0.3;
  const pos: number[] = [], nrm: number[] = [], col: number[] = [], paint: number[] = [];
  const a = new THREE.Vector3(), n = new THREE.Vector3();
  /** konvexní plocha, vrcholy proti směru hodin při pohledu zvenku; `tone` < 1 = nelakovaná */
  const face = (tone: number, ...p: P[]): void => {
    n.set(...p[1]).sub(a.set(...p[0])).cross(new THREE.Vector3(...p[2]).sub(a)).normalize();
    for (let i = 2; i < p.length; i++) for (const v of [p[0], p[i - 1], p[i]]) {
      pos.push(...v); nrm.push(n.x, n.y, n.z); col.push(tone, tone, tone); paint.push(tone === 1 ? 1 : 0);
    }
  };
  const GLASS = 0.09, DARK = 0.025;
  for (const k of [1, -1]) {
    const x = k * w;
    const side: P[] = [[x, s.sill, h], [x, s.sill, -h], [x, s.belt, -h], [x, s.belt, zW], [x, s.nose, h]];
    face(1, ...(k > 0 ? side : side.reverse()));
    const glass: P[] = [[x, s.belt, zW], [x, s.belt, zB], [k * top, s.roof, zR], [k * top, s.roof, zT]];
    face(GLASS, ...(k > 0 ? glass : glass.reverse()));
    const skirt: P[] = [[k * under, 0, end], [k * under, 0, -end], [k * under, s.sill, -end], [k * under, s.sill, end]];
    face(DARK, ...(k > 0 ? skirt : skirt.reverse()));
  }
  face(1, [-w, s.sill, h], [w, s.sill, h], [w, s.nose, h], [-w, s.nose, h]);
  face(1, [-w, s.nose, h], [w, s.nose, h], [w, s.belt, zW], [-w, s.belt, zW]);
  face(1, [w, s.sill, -h], [-w, s.sill, -h], [-w, s.belt, -h], [w, s.belt, -h]);
  if (trunk) face(1, [w, s.belt, -h], [-w, s.belt, -h], [-w, s.belt, zB], [w, s.belt, zB]);
  face(GLASS, [-w, s.belt, zW], [w, s.belt, zW], [top, s.roof, zT], [-top, s.roof, zT]);
  face(1, [-top, s.roof, zT], [top, s.roof, zT], [top, s.roof, zR], [-top, s.roof, zR]);
  face(GLASS, [w, s.belt, zB], [-w, s.belt, zB], [-top, s.roof, zR], [top, s.roof, zR]);
  face(DARK, [-under, 0, end], [under, 0, end], [under, s.sill, end], [-under, s.sill, end]);
  face(DARK, [under, 0, -end], [-under, 0, -end], [-under, s.sill, -end], [under, s.sill, -end]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aPaint', new THREE.Float32BufferAttribute(paint, 1));
  return g;
}

const meshCache = new Map<string, CarMesh>();
/** neindexované vrcholy karoserie (lod 0 = LOD1 s kulatými koly, lod 1 = LOD1 dávky aut, lod 2 = hrubý model: v Ultra profil auta, jinak dva kvádry) s maskou laku */
export function parkedCarMesh(body: CarBody, lod: 0 | 1 | 2): CarMesh {
  const ultra = lod === 2 && ultraMode.active;
  const shaped = lod !== 2 && carShaped(), key = `${body}|${lod}${ultra ? '|u' : ''}${shaped ? '|s' : ''}`;
  let m = meshCache.get(key);
  if (!m) {
    const src = lod === 2 ? (ultra ? profileCar(body) : boxCar(body)) : lod ? carBatchGeometry(body, 1, shaped) : parkedNearGeometry(body, shaped);
    const g = src.index ? src.toNonIndexed() : src;
    if (!g.attributes.normal) g.computeVertexNormals();
    m = {
      pos: Float32Array.from(g.attributes.position.array as Float32Array), nrm: Float32Array.from(g.attributes.normal.array as Float32Array),
      col: Float32Array.from(g.attributes.color.array as Float32Array), paint: Float32Array.from(g.attributes.aPaint.array as Float32Array),
      verts: g.attributes.position.count,
    };
    meshCache.set(key, m);
  }
  return m;
}

export interface StreetSlot { x: number; z: number; heading: number }

/** `excl` = klíče volných míst, bez kterých je v kolizi dlaždice (aby se zbytečně nepřestavovala) */
export { PARK_MAX_TILT };
/** Rovina opory stojícího auta podle středu obou náprav a obou boků. */
export function parkedSupport(
  height: (x: number, z: number) => number, x: number, z: number, h: number, spec: Pick<CarSpec, 'axleZ' | 'track'>,
) {
  const c = Math.cos(h), s = Math.sin(h);
  const at = (u: number, v: number) => height(x + u * c + v * s, z - u * s + v * c);
  const fl = at(spec.track, spec.axleZ), fr = at(-spec.track, spec.axleZ);
  const rl = at(spec.track, -spec.axleZ), rr = at(-spec.track, -spec.axleZ);
  // mez 0,6: při 0,3 zůstávala na strmých kreslených ulicích kola i půl metru ve vzduchu
  const grad = (d: number) => THREE.MathUtils.clamp(d, -PARK_MAX_TILT, PARK_MAX_TILT);
  return {
    y: (fl + fr + rl + rr) * 0.25,
    pitch: -Math.atan(grad((fl + fr - rl - rr) / (4 * spec.axleZ))),
    roll: Math.atan(grad((fl + rl - fr - rr) / (4 * spec.track))),
  };
}

/** o tolik nad terénem se koruna ještě hledá; `quayCrownAt` přidává 1,2 m (m) */
const CROWN_LIFT = 2;
/** Zem pod kolem: koruna nábřežní zdi leží nad terénem, a tak kolo, které stojí na ní, bere výšku z ní; jinde platí terén. */
export function parkedGround(land: number, crownAt: Collision['quayCrownAt'], x: number, z: number): number {
  return Math.max(land, crownAt?.(x, z, land + CROWN_LIFT) ?? -Infinity);
}

/** Stejná čtyři kola pro zaparkované i přebírané auto. Kolize dlaždice vznikají ještě před kreslením vozovky. */
export function parkingSupport(collision: Collision, x: number, z: number, h: number, drawn = true) {
  return parkedSupport((px, pz) => {
    const land = collision.standAt(px, pz);
    return parkedGround(drawn ? drawnSurface.at(px, pz, land) : land, collision.quayCrownAt, px, pz);
  }, x, z, h, BODY_SPECS[parkedLook(x, z).body]);
}

/** `y` = terén pro kolize; `top`, `pitch`, `roll` = posazení na nakreslený povrch, platí pro pásy silnic `stamp` (`seated` po autech) */
interface TileCars { key: string; box: [number, number, number, number]; seated: Float64Array; version: number; cars: Float32Array; y: Float32Array; top: Float32Array; pitch: Float32Array; roll: Float32Array; stamp: number; excl: string }

/** obdélník, ve kterém leží kola všech aut dlaždice */
function reach(cars: ArrayLike<number>): [number, number, number, number] {
  const b: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < cars.length; i += 3) { b[0] = Math.min(b[0], cars[i]); b[1] = Math.min(b[1], cars[i + 1]); b[2] = Math.max(b[2], cars[i]); b[3] = Math.max(b[3], cars[i + 1]); }
  return [b[0] - 3, b[1] - 3, b[2] + 3, b[3] + 3];
}

/** poloha místa z jeho klíče */
const spotOf = (key: string): [number, number] => { const i = key.indexOf(','); return [+key.slice(0, i) / 10, +key.slice(i + 1) / 10]; };
/** leží některý bod do `m` metrů od obdélníku aut dlaždice? */
const touches = ({ box: [x0, z0, x1, z1] }: TileCars, points: readonly (readonly [number, number])[], m = 0): boolean =>
  points.some(([x, z]) => x >= x0 - m && x <= x1 + m && z >= z0 - m && z <= z1 + m);

/** laky jako lineární barvy: převod řetězce při každé přestavbě stál přes desetinu jejího času */
const PAINTS = new Map<string, THREE.Color>();
const paintOf = (css: string): THREE.Color => {
  let c = PAINTS.get(css);
  if (!c) PAINTS.set(css, c = new THREE.Color(css));
  return c;
};

export class StreetParking {
  readonly mesh: THREE.Mesh;
  private geo = new THREE.BufferGeometry();
  private tiles = new Map<string, TileCars>();
  private freed = new Set<string>();
  private hidden = new Set<string>();
  private cap = 0;
  private center = { x: NaN, z: NaN };
  private dirty = true;
  private vehVersion = -1;
  /** v Ultra mají auta jiné laky, po přepnutí úrovně se přestaví */
  private ultra = false;
  private shaped = false;
  /** podrobná auta Ultra kolem kamery: do dávky se zapíší při přestavbě, každý snímek se jen vybere podrobnost */
  private shells: UltraCars | null = null;
  private source: UltraCarSource | null = null;
  private close: { x: number; y: number; z: number; body: CarBody }[] = [];
  private color = new THREE.Color();
  private pose = new THREE.Matrix4();
  private readonly angles = new THREE.Euler();
  /** Auto stojí na vozovce a obrubníku, jak se právě kreslí; počítá se až v dosahu a znovu jen po výměně pásů. */
  private seat(t: TileCars, i: number): void {
    if (t.version !== drawnSurface.version) { t.version = drawnSurface.version; t.stamp = drawnSurface.stamp(...t.box); }
    const k = i / 3, a = t.cars;
    if (t.seated[k] === t.stamp) return;
    t.seated[k] = t.stamp;
    const s = parkingSupport(this.ctx.collision, a[i], a[i + 1], a[i + 2]);
    t.top[k] = s.y; t.pitch[k] = s.pitch; t.roll[k] = s.roll;
  }
  private surface = 0;
  readonly stats = { total: 0, drawn: 0, near: 0, tris: 0 };

  /**
   * @param vehicles vozidla hráče (zaparkovaná k použití, kola, taxi): místo pod nimi nebo jejich výchozí místo
   *   (`slot`) se nekreslí; `version` se mění s přidáním a odebráním vozidla
   */
  constructor(private ctx: GameCtx, private vehicles: { version: number; streaming?: boolean; reservedSlot?: string; vehicles: readonly { pos: { x: number; z: number }; slot?: string }[] }) {
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.3 });
    applyCarGlass(mat);
    applyLampLight(mat, 'object');
    applySnow(mat, 1, false, undefined, true);
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.name = 'street-parking';
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.customDepthMaterial = shadowDepth.mesh;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    ctx.scene.add(this.mesh);
    this.grow(16384);
    ctx.world.onTileLoaded.push((t) => this.addTile(t));
    ctx.world.onTileUnloaded.push((t) => this.removeTile(t));
    ctx.world.onParkingChanged.push((t) => { this.removeTile(t); this.addTile(t); });
    ctx.world.forEachTile((t) => this.addTile(t));
  }

  private grow(verts: number): void {
    this.cap = verts;
    for (const [name, n] of [['position', 3], ['normal', 3], ['color', 3]] as const) {
      const a = new THREE.BufferAttribute(new Float32Array(verts * n), n);
      a.setUsage(THREE.DynamicDrawUsage);
      this.geo.setAttribute(name, a);
    }
  }

  private graph?: RoadGraph;
  private readonly deferred: { tile: TileCars; i: number; heading: number }[] = [];

  /** První dlaždice mohou být načtené před dokončením grafu ulic a tunelů. */
  setGraph(graph: RoadGraph): void {
    if (this.graph === graph) return;
    const pending: TileCars[] = [];
    this.ctx.world.forEachTile(tile => {
      const key = `park:${tile.key}`;
      const cars = this.tiles.get(key)?.cars;
      if (!cars) return;
      // Kolize uvnitř portálů odstraníme hned, ještě před rozloženým výpočtem směrů.
      if (graph.d.tunnels?.size && cars.some((x, i) => i % 3 === 0 && this.ctx.terrain.isPortalCut(x, cars[i + 1]))) {
        this.removeTile(tile);
        this.addTile(tile);
      }
      const current = this.tiles.get(key);
      if (current) pending.push(current);
    });
    this.graph = graph;
    // Po pozdním načtení grafu nejvýše jedna dlaždice na snímek. Nové dlaždice už
    // dostanou správný směr při přidání, starou kopii po výměně necháme být.
    let offset = 0;
    const next = () => {
      if (this.graph !== graph) return;
      const current = pending[0];
      offset = this.tiles.get(current.key) === current ? this.orient(current, graph, offset) : current.cars.length;
      if (offset >= current.cars.length) {
        pending.shift();
        offset = 0;
      }
      if (pending.length) requestAnimationFrame(next);
    };
    if (pending.length) requestAnimationFrame(next);
  }

  /** Obrat o půl kruhu nemění obdélník kolize. Přepočítá se pouze náklon modelu. */
  private orient(tile: TileCars, graph: RoadGraph, offset: number): number {
    const { cars } = tile;
    const deadline = performance.now() + 2;
    for (let i = offset; i < cars.length; i += 3) {
      // Čas měříme po osmi stáních, každé má tři souřadnice (x, z, směr).
      if (i > offset && i % 24 === 0 && performance.now() >= deadline) return i;
      const heading = parkingDirection(graph, cars[i], cars[i + 1], cars[i + 2]);
      if (heading === cars[i + 2]) continue;
      // Už zobrazenému autu před kamerou ponecháme směr, dokud se kamera nevzdálí.
      if (this.shown && Math.hypot(cars[i] - this.center.x, cars[i + 1] - this.center.z) < PARK_NEAR_M + REBUILD_M) {
        this.deferred.push({ tile, i, heading });
        continue;
      }
      cars[i + 2] = heading;
      if (tile.seated[i / 3] !== -1) {
        tile.seated[i / 3] = -1;
        this.dirty = true;
      }
    }
    return cars.length;
  }

  private addTile(t: LoadedTile): void {
    const slots = t.data.cars;
    if (!slots?.length) return;
    const terrain = this.ctx.terrain;
    const cars = slots.filter((_, i) => {
      const start = i - i % 3;
      return !terrain.isPortalCut(slots[start], slots[start + 1]);
    });
    if (!cars.length) return;
    // Měníme jen vlastní kopii stání. Vykreslování a kolize čtou totéž natočení bez dotazů na graf.
    if (this.graph) for (let i = 0; i < cars.length; i += 3)
      cars[i + 2] = parkingDirection(this.graph, cars[i], cars[i + 1], cars[i + 2]);
    const n = cars.length / 3;
    const tc: TileCars = { key: `park:${t.key}`, box: reach(cars), seated: new Float64Array(n).fill(-1), version: -1, cars, y: new Float32Array(n), top: new Float32Array(n), pitch: new Float32Array(n), roll: new Float32Array(n), stamp: -1, excl: '' };
    for (let k = 0; k < n; k++) this.settle(tc, k);
    this.tiles.set(tc.key, tc);
    this.setCollision(tc, this.freed);
    this.stats.total += cars.length / 3;
    this.dirty = true;
  }

  /** výška pro kolize; posazení na nakreslený povrch dopočítá `seat` */
  private settle({ cars, y, seated }: TileCars, k: number): void {
    const x = cars[k * 3], z = cars[k * 3 + 1];
    y[k] = parkingSupport(this.ctx.collision, x, z, cars[k * 3 + 2], false).y;
    seated[k] = -1;
  }

  /** Koruna zdi se staví až po autech téže dlaždice: auta, která na ní stojí, se pak zvednou i s kolizí. */
  private settleOnCrowns(): void {
    const { newCrowns } = this.ctx.collision, near = new Set<string>();
    // koruna přesahuje přes hranici dlaždice, proto i osm sousedních
    for (const key of newCrowns) {
      const [tx, tz] = key.split(',').map(Number);
      for (let x = tx - 1; x <= tx + 1; x++) for (let z = tz - 1; z <= tz + 1; z++) near.add(`park:${x},${z}`);
    }
    newCrowns.clear();
    for (const key of near) {
      const t = this.tiles.get(key);
      if (!t) continue;
      let moved = false;
      for (let k = 0; k < t.y.length; k++) {
        const was = t.y[k];
        this.settle(t, k);
        moved ||= t.y[k] !== was;
      }
      if (moved) { t.seated.fill(-1); this.setCollision(t, this.freed); this.dirty = true; }
    }
  }

  /** kolize aut dlaždice kromě volných míst (vozidlo hráče a místo před ním) */
  private setCollision(t: TileCars, freed: Set<string>): void {
    const a = t.cars, segs: Seg[] = [], excl: string[] = [];
    for (let i = 0, k = 0; i < a.length; i += 3, k++) {
      if (freed.size && freed.has(slotKey(a[i], a[i + 1]))) { excl.push(slotKey(a[i], a[i + 1])); continue; }
      const s = BODY_SPECS[parkedLook(a[i], a[i + 1]).body];
      // nízká překážka: hráč a auta narazí, paprsky chodců ve výšce 1 m (chodník u zdí) projdou
      segs.push(...footSegs(a[i], a[i + 1], a[i + 2], s.width / 2, s.length / 2, t.y[k] - 0.3, t.y[k] + 0.95));
    }
    t.excl = excl.join(';');
    this.ctx.collision.addSegs(t.key, segs);
  }

  /**
   * Volná místa: místo, odkud pochází vozidlo hráče, místa, která ho překrývají, a místo před ním (auto vpředu
   * odjelo), aby se dalo vyjet i rovně. Bez nich by vozidlo stálo v kolizi auta, které se pod ním jen nekreslí.
   */
  private updateFreed(): void {
    const used: { x: number; z: number; fx: number; fz: number; h: number; l: number; w: number }[] = [], keys = new Set<string>();
    for (const v of this.vehicles.vehicles) if (v.slot) keys.add(v.slot);
    const freed = new Set<string>([...keys, ...this.hidden]);
    if (this.vehicles.reservedSlot) freed.add(this.vehicles.reservedSlot);
    if (keys.size) {
      const ids = new Set<number>();
      for (const k of keys) ids.add(idOf(k));
      // míst je v načteném okolí přes deset tisíc; prochází se jen dlaždice, u kterých nějaké vozidlo je
      const spots = [...keys].map(spotOf);
      for (const t of this.tiles.values()) {
        if (!touches(t, spots)) continue;
        const a = t.cars;
        for (let i = 0; i < a.length; i += 3) if (ids.has(slotId(a[i], a[i + 1]))) {
          const x = a[i], z = a[i + 1], h = a[i + 2], spec = BODY_SPECS[parkedLook(x, z).body];
          used.push({ x, z, h, fx: Math.sin(h), fz: Math.cos(h), l: spec.length / 2, w: spec.width / 2 });
        }
      }
      // mřížka 10 m s vozidly hráče: každé místo se porovná jen s vozidly ze svého okolí
      const grid = new Map<number, number[]>(), cell = (x: number, z: number) => Math.floor(x / 10) * 65536 + Math.floor(z / 10);
      for (let k = 0; k < used.length; k++) {
        for (let gx = -1; gx <= 1; gx++) for (let gz = -1; gz <= 1; gz++) {
          const c = cell(used[k].x + gx * 10, used[k].z + gz * 10);
          const l = grid.get(c); if (l) l.push(k); else grid.set(c, [k]);
        }
      }
      const around = used.map(({ x, z }) => [x, z] as const);
      for (const t of this.tiles.values()) {
        if (!touches(t, around, 10)) continue;
        const a = t.cars;
        for (let i = 0; i < a.length; i += 3) {
          const l = grid.get(cell(a[i], a[i + 1]));
          if (l) for (const k of l) {
            const { x, z, fx, fz, h, l: al, w: aw } = used[k], dx = a[i] - x, dz = a[i + 1] - z;
            const fw = dx * fx + dz * fz, side = dx * fz - dz * fx;
            // Nechat volnou cestu vpřed, ale sousedy v kolmé či šikmé řadě skrýt jen při překrytí karoserií.
            let remove = fw > 2 && fw < 9 && Math.abs(side) < 1.5;
            if (!remove && dx * dx + dz * dz < 5.3 * 5.3) {
              const spec = BODY_SPECS[parkedLook(a[i], a[i + 1]).body];
              remove = parkingBodiesOverlap(fw, side, a[i + 2] - h, al, aw, spec.length / 2, spec.width / 2);
            }
            if (remove) { freed.add(slotKey(a[i], a[i + 1])); break; }
          }
        }
      }
    }
    this.freed = freed;
    const freedIds = new Set<number>();
    for (const k of freed) freedIds.add(idOf(k));
    const freedSpots = [...freed].map(spotOf);
    for (const t of this.tiles.values()) {
      if (!t.excl && !touches(t, freedSpots)) continue;
      const a = t.cars, excl: string[] = [];
      if (freed.size) for (let i = 0; i < a.length; i += 3) if (freedIds.has(slotId(a[i], a[i + 1]))) excl.push(slotKey(a[i], a[i + 1]));
      if (excl.join(';') !== t.excl) this.setCollision(t, freed);
    }
  }

  private removeTile(t: LoadedTile): void {
    const key = `park:${t.key}`, c = this.tiles.get(key);
    if (!c) return;
    this.tiles.delete(key);
    for (let j = this.deferred.length - 1; j >= 0; j--)
      if (this.deferred[j].tile === c) this.deferred.splice(j, 1);
    this.ctx.collision.removeTile(key);
    this.stats.total -= c.cars.length / 3;
    this.dirty = true;
  }

  /** Kreslí se zaparkovaná auta? V Ultra bývají všechna podrobná a hrubá síť je pak skrytá, kameře ale překážejí dál. */
  private shown = false;

  /** Vozidla viditelná v záběru kamery; geometrie se vrací jen pro blízká místa, nikoli celý tile. */
  cameraObstaclesNear(x: number, z: number, radius: number, includeHiddenScene = false): CameraBox[] {
    if (!this.shown && !includeHiddenScene) return [];
    const out: CameraBox[] = [];
    for (const worldTile of this.ctx.world.tilesNear(x, z, radius + 4)) {
      const tile = this.tiles.get(`park:${worldTile.key}`);
      if (!tile) continue;
      const { cars, y } = tile;
      for (let i = 0, k = 0; i < cars.length; i += 3, k++) {
        const px = cars[i], pz = cars[i + 1], heading = cars[i + 2];
        if ((px - x) ** 2 + (pz - z) ** 2 > (radius + 4) ** 2) continue;
        const key = slotKey(px, pz);
        if (this.freed.has(key) || this.hidden.has(key)) continue;
        const look = parkedLook(px, pz), spec = BODY_SPECS[look.body];
        if (Math.hypot(px - x, pz - z) > radius + Math.hypot(spec.length, spec.width) / 2) continue;
        out.push({ x: px, y: y[k], z: pz, heading, length: spec.length, width: spec.width,
          bottom: y[k] - 0.1, top: y[k] + spec.height });
      }
    }
    return out;
  }

  private range = 1;
  /** násobek dohledu z nastavení (`streetRange`) */
  setRange(k: number): void { if (k !== this.range) { this.range = k; this.dirty = true; } }

  update(visible: boolean): void {
    if (this.ctx.collision.newCrowns.size) this.settleOnCrowns();
    const cam = this.ctx.camera.position;
    const high = cam.y - this.ctx.terrain.heightAt(cam.x, cam.z) > MAX_VIEW_H;
    const shells = visible && !high ? ultraCars() : null;
    if (shells !== this.shells) {
      if (!shells) { this.source?.begin(); this.source?.end(); this.close.length = 0; }
      this.shells = shells; this.source = shells?.parkingSource(MOVING_RESERVE) ?? null; this.dirty = true;
    }
    if (ultraMode.active !== this.ultra) { this.ultra = ultraMode.active; this.dirty = true; }
    if (carShaped() !== this.shaped) { this.shaped = carShaped(); this.dirty = true; }
    if (this.vehicles.version !== this.vehVersion && !this.vehicles.streaming) {
      this.vehVersion = this.vehicles.version;
      const before = this.freed;
      this.updateFreed();
      // auta přibývají a mizí hlavně mimo dosah kreslení, tam není co přestavovat
      if (slotsDiffer(before, this.freed, this.center.x, this.center.z, NEAR_M) || !this.sameNear()) this.dirty = true;
    }
    if (drawnSurface.version !== this.surface) { this.surface = drawnSurface.version; this.dirty = true; }
    this.mesh.visible = visible && !high && this.stats.drawn > this.close.length;
    this.shown = visible && !high;
    if (!this.shown) return;
    if (this.dirty || Math.hypot(cam.x - this.center.x, cam.z - this.center.z) >= REBUILD_M) {
      this.rebuild(cam.x, cam.z);
      this.mesh.visible = this.stats.drawn > this.close.length;
    }
    for (let i = 0; i < this.close.length; i++) { const c = this.close[i]; this.source!.relevel(i, c.body, (c.x - cam.x) ** 2 + (c.y - cam.y) ** 2 + (c.z - cam.z) ** 2, c.x, c.y, c.z); }
  }

  /** polohy vozidel hráče poblíž středu poslední přestavby */
  private nearVehicles(cx: number, cz: number): number[] {
    const out: number[] = [];
    for (const v of this.vehicles.vehicles) if (Math.hypot(v.pos.x - cx, v.pos.z - cz) < NEAR_M) out.push(v.pos.x, v.pos.z);
    return out;
  }
  private built: number[] = [];
  private sameNear(): boolean {
    const now = this.nearVehicles(this.center.x, this.center.z), was = this.built;
    return now.length === was.length && now.every((v, i) => v === was[i]);
  }

  private rebuild(cx: number, cz: number): void {
    this.center = { x: cx, z: cz };
    for (let j = this.deferred.length - 1; j >= 0; j--) {
      const { tile, i, heading } = this.deferred[j];
      if (Math.hypot(tile.cars[i] - cx, tile.cars[i + 1] - cz) < PARK_NEAR_M + REBUILD_M) continue;
      tile.cars[i + 2] = heading;
      tile.seated[i / 3] = -1;
      this.deferred.splice(j, 1);
    }
    this.dirty = false;
    const R = PARK_DRAW_M * this.range + REBUILD_M, N2 = PARK_NEAR_M * PARK_NEAR_M, W2 = PARK_WHEELS_M * PARK_WHEELS_M;
    // místa obsazená vozidly hráče (stojí tam, nebo odtud odjela)
    const used = this.freed, vpos = this.built = this.nearVehicles(cx, cz);
    const pickT: TileCars[] = [], pickI: number[] = [], pickM: CarMesh[] = [];
    let verts = 0, near = 0;
    const source = this.source, U2 = ULTRA_REACH * ULTRA_REACH;
    const closeAt: number[] = [];
    this.close.length = 0;
    source?.begin();
    for (const t of this.tiles.values()) {
      const a = t.cars;
      for (let i = 0; i < a.length; i += 3) {
        const dx = a[i] - cx, dz = a[i + 1] - cz, d2 = dx * dx + dz * dz;
        if (d2 > R * R) continue;
        if (used.size && used.has(slotKey(a[i], a[i + 1]))) continue;
        let free = true;
        for (let k = 0; k < vpos.length; k += 2) if ((vpos[k] - a[i]) ** 2 + (vpos[k + 1] - a[i + 1]) ** 2 < 6.25) { free = false; break; }
        if (!free) continue;
        if (source && d2 < U2) {
          const look = parkedLook(a[i], a[i + 1]);
          this.seat(t, i);
          const y = t.top[i / 3];
          this.pose.makeRotationFromEuler(this.angles.set(t.pitch[i / 3], a[i + 2], t.roll[i / 3], 'YXZ')).setPosition(a[i], y, a[i + 1]);
          if (source.add(look.body, this.pose, this.color.copy(paintOf(look.color)), Infinity, parkedPlate(a[i], a[i + 1]))) {
            this.close.push({ x: a[i], y, z: a[i + 1], body: look.body });
            closeAt.push(a[i + 2]);
            continue;
          }
        }
        const lod = d2 < W2 ? 0 : d2 < N2 ? 1 : 2;
        const m = parkedCarMesh(parkedLook(a[i], a[i + 1]).body, lod);
        if (lod < 2) near++;
        pickT.push(t); pickI.push(i); pickM.push(m);
        verts += m.verts;
        this.seat(t, i);
      }
    }
    if (verts > this.cap) this.grow(Math.max(verts, this.cap * 2));
    const pos = this.geo.getAttribute('position') as THREE.BufferAttribute, nrm = this.geo.getAttribute('normal') as THREE.BufferAttribute;
    const col = this.geo.getAttribute('color') as THREE.BufferAttribute;
    const P = pos.array as Float32Array, N = nrm.array as Float32Array, C = col.array as Float32Array;
    source?.end();
    contactShade.beginParking();
    this.close.forEach((c, i) => contactShade.add(c.x, c.y, c.z, closeAt[i], BODY_SPECS[c.body]));
    let o = 0;
    const rotation = new THREE.Matrix3(), matrix = new THREE.Matrix4(), angles = this.angles;
    for (let q = 0; q < pickI.length; q++) {
      const t = pickT[q], i = pickI[q], a = t.cars, m = pickM[q];
      const x = a[i], z = a[i + 1], y = t.top[i / 3], h = a[i + 2];
      angles.set(t.pitch[i / 3], h, t.roll[i / 3], 'YXZ');
      const [m0, m1, m2, m3, m4, m5, m6, m7, m8] = rotation.setFromMatrix4(matrix.makeRotationFromEuler(angles)).elements;
      const look = parkedLook(x, z);
      contactShade.add(x, y, z, h, BODY_SPECS[look.body]);
      this.color.copy(paintOf(look.color));
      const pr = this.color.r, pg = this.color.g, pb = this.color.b;
      const mp = m.pos, mn = m.nrm, mc = m.col, paint = m.paint;
      for (let v = 0, w = 0; v < m.verts * 3; v += 3, w++) {
        const lx = mp[v], ly = mp[v + 1], lz = mp[v + 2];
        P[o + v] = x + lx * m0 + ly * m3 + lz * m6;
        P[o + v + 1] = y + lx * m1 + ly * m4 + lz * m7;
        P[o + v + 2] = z + lx * m2 + ly * m5 + lz * m8;
        const nx = mn[v], ny = mn[v + 1], nz = mn[v + 2];
        N[o + v] = nx * m0 + ny * m3 + nz * m6;
        N[o + v + 1] = nx * m1 + ny * m4 + nz * m7;
        N[o + v + 2] = nx * m2 + ny * m5 + nz * m8;
        const p = paint[w];
        C[o + v] = mc[v] * (1 - p + p * pr); C[o + v + 1] = mc[v + 1] * (1 - p + p * pg); C[o + v + 2] = mc[v + 2] * (1 - p + p * pb);
      }
      o += m.verts * 3;
    }
    for (const a of [pos, nrm, col]) { a.clearUpdateRanges(); a.addUpdateRange(0, o); a.needsUpdate = true; }
    this.geo.setDrawRange(0, o / 3);
    contactShade.endParking();
    this.stats.drawn = pickI.length + this.close.length;
    this.stats.near = near + this.close.length;
    this.stats.tris = o / 9;
  }

  /** Diskrétní dotaz pro dispečink, nikoli do smyčky snímku. Vrací jen aktuálně obsazená místa. */
  slotsNear(x: number, z: number, r: number): StreetSlot[] {
    const slots: StreetSlot[] = [];
    for (const { cars } of this.tiles.values()) for (let i = 0; i < cars.length; i += 3)
      if (Math.hypot(cars[i] - x, cars[i + 1] - z) < r && !this.freed.has(slotKey(cars[i], cars[i + 1])))
        slots.push({ x: cars[i], z: cars[i + 1], heading: cars[i + 2] });
    return slots;
  }

  /** Odtažené auto zmizí z kreslení i z kolize, včetně nově načtených dlaždic. */
  setTowHidden(...slots: string[]): void {
    this.hidden = new Set(slots);
    this.updateFreed();
    this.dirty = true;
  }

  /** zaparkovaná auta do r metrů od bodu (testy) */
  countNear(x: number, z: number, r: number): number {
    let n = 0;
    for (const t of this.tiles.values()) for (let i = 0; i < t.cars.length; i += 3) if (Math.hypot(t.cars[i] - x, t.cars[i + 1] - z) < r) n++;
    return n;
  }
}
