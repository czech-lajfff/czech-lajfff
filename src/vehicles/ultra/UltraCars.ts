// Dávka vozidel Ultra: všechna podrobná auta kolem hráče (jeho vůz, zaparkovaná, provoz) kreslí jeden BatchedMesh
// karoserií a jeden BatchedMesh skel. Geometrie spočítá worker po zapnutí Ultra, nic se nestahuje.
import type { CarBatch } from '../carBatch';
import { registerWaste } from './wasteFine';
import { registerTow } from './towFine';
import { registerMaintenance, WORK_SEAT_SHIFT } from './maintenanceFine';
import * as THREE from 'three';
import type { CarDamageState } from '../carDamage';
import { EMERGENCY_LIVERY } from '../carGeometry';
import { OPEN_TENDER } from '../carSpecs';
import { applyCarDamageTexture } from '../carDamageShader';
import { canReleaseAfterUpload, isReleased, releaseAfterUpload, releaseBatchAttribute } from '../../render/releaseBatch';
import { skipParkedShadows } from '../../render/nearShadow';
import { shadowDepth } from '../../world/colorBatch';
import { SHELL_BODIES } from './carShell';
import { carBodyMaterial, carGlassUltra } from './carMaterials';
import type { LampSpots } from '../../transit/transitLamps';
import { adoptBatch, inSlices, releaseParts, uploadParts } from '../../core/gradualBatch';
import { SCREEN_GLOW, screenWorld } from './screenGlow';
import { unpackMesh, type PackedBatch, type PackedFleet, type ShellLevel, type ShellPart } from './shellPack';
import { WORK_CABS } from './workCabs';

/** stav světel 0–1; vlevo = +x (levý bok z pohledu řidiče) */
export interface CarLamps { head: number; tail: number; brake: number; reverse: number; left: number; right: number; day: number; /** odstavené auto, na kterém drží sníh */ snow?: number; /** jedoucí vůz s rozsvícenou palubní deskou a rychlost v km/h */ power?: number; speed?: number; /** 1 = vůz, který řídí hráč */ own?: number; /** světlo v kabině cestujících a otevření dveří MHD 0–1 */ cabin?: number; doors?: number; /** maják IZS: 1 = levá půlka rampy svítí, 2 = pravá, 3 = obě */ beacon?: number }
export const LAMPS_OFF: Readonly<CarLamps> = { head: 0, tail: 0, brake: 0, reverse: 0, left: 0, right: 0, day: 0, snow: 1 };

/** nejpodrobnější model dostane nejvýš tolik nejbližších aut a jen do této vzdálenosti od kamery (m) */
export const NEAR_CARS = 6;
export const NEAR_M = 13;
/** auto je celé za kamerou, když je jeho střed aspoň tak daleko za ní (m) */
const BEHIND_M = 3.5;
/** střední model do této vzdálenosti (m), dál hrubý */
export const MID_M = 32;
const CAPACITY = 768;
/** řádky textury s údaji o autech: poškození (3), kola, lak a semínko tabulky, světla (2), přístroje, zadní kola */
const ROWS = 9;

/** spočítá karoserie ve workeru a spojí je tam do dávek; po chybě vyhodí výjimku a `ultraMode` to zkusí znovu */
export function buildShells(bodies: readonly string[] = SHELL_BODIES, levels: readonly (ShellLevel | readonly [ShellLevel, ShellPart])[] = ['far', 'mid', 'near']): Promise<PackedFleet> {
  type Job = [string, ShellLevel, ShellPart?];
  const jobs = bodies.flatMap((b): Job[] => b in WORK_CABS ? [[b, 'near']] : levels.map((l): Job => typeof l === 'string' ? [b, l] : [b, ...l]));
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./shellWorker.ts', import.meta.url), { type: 'module' });
    const fail = (e: ErrorEvent | MessageEvent) => { worker.terminate(); reject(new Error(e instanceof ErrorEvent ? e.message || 'worker karoserií' : 'worker karoserií')); };
    worker.onerror = fail; worker.onmessageerror = fail;
    worker.onmessage = (ev: MessageEvent<PackedFleet>) => { worker.terminate(); resolve(ev.data); };
    worker.postMessage(jobs);
  });
}

/** dávka nad hotovými poli z workeru; místa pro auta založí `places` */
function batch(name: string, { mesh, parts }: PackedBatch, material: THREE.Material, capacity: number): THREE.BatchedMesh {
  const m = new THREE.BatchedMesh(capacity, mesh.position.length / 3, mesh.index.length, material);
  adoptBatch(m, unpackMesh(mesh), parts);
  m.name = name; m.frustumCulled = false; m.matrixAutoUpdate = false; m.sortObjects = material.transparent;
  // údaje o autě se berou podle původní instance, náhrada multi_draw proto nesmí instance slučovat
  m.userData.noFallbackMerge = true;
  return m;
}

/** založí skrytá místa pro auta */
function* places(m: THREE.BatchedMesh, capacity: number): Generator<void> {
  for (let i = 0; i < capacity; i++) { m.addInstance(0); m.setVisibleAt(i, false); if (i % 32 === 31) yield; }
}

/** auta jednoho zdroje (vozidla hráče, provoz, parkování); místa v dávce si drží mezi snímky */
export class UltraCarSource {
  private ids: number[] = [];
  private used = 0;
  constructor(private cars: UltraCars, private reserve = 0) {}

  begin(): void { this.used = 0; }

  /** `d2` = čtverec vzdálenosti od kamery; false = auto nakreslí běžná dávka */
  /** `fine` = dávka jen s neprůhlednými díly podrobného modelu: když na ně auto má nárok, nakreslí je ona. Skla zůstávají
   * tady, aby se všechna řadila zezadu dopředu v jedné dávce. */
  add(body: string, matrix: THREE.Matrix4, paint: THREE.Color, d2: number, seed: number, roll = 0, steer = 0, damage?: CarDamageState, lamps: Readonly<CarLamps> = LAMPS_OFF, glass = true, rearRoll = roll, fine?: UltraCarSource): boolean {
    const id = this.slot();
    if (id < 0) return false;
    const level = this.cars.level(d2, id, matrix.elements[12], matrix.elements[13], matrix.elements[14]);
    if (!this.cars.write(id, body, level, matrix, paint, seed, roll, steer, damage, lamps, glass, rearRoll)) return false;
    this.used++;
    if (level === 'near' && fine?.put(body, 'near', matrix, paint, seed, roll, steer, damage, lamps, false, rearRoll)) this.cars.split(id, body);
    return true;
  }

  private put(body: string, level: ShellLevel, matrix: THREE.Matrix4, paint: THREE.Color, seed: number, roll: number, steer: number, damage: CarDamageState | undefined, lamps: Readonly<CarLamps>, glass: boolean, rearRoll: number): boolean {
    const id = this.slot();
    if (id < 0 || !this.cars.write(id, body, level, matrix, paint, seed, roll, steer, damage, lamps, glass, rearRoll)) return false;
    this.used++;
    return true;
  }

  private slot(): number {
    let id = this.ids[this.used];
    if (id === undefined) { id = this.cars.take(this.reserve); if (id >= 0) this.ids.push(id); }
    return id;
  }

  /** stojící auta zdroje se nepřepisují, jen se podle vzdálenosti vymění podrobnost */
  relevel(i: number, body: string, d2: number, x?: number, y?: number, z?: number): void { this.cars.setLevel(this.ids[i], body, this.cars.level(d2, this.ids[i], x, y, z)); }

  end(): void { while (this.ids.length > this.used) this.cars.release(this.ids.pop()!); }
  get count(): number { return this.used; }
  /** Místa v dávce, platná po end(). */ get slots(): readonly number[] { return this.ids; }
}

export class UltraCars {
  /** podrobné vozy údržby a svozu do společné dávky vozidel a posun sedadla řidiče údržby */
  readonly work = { register: (batch: CarBatch) => { registerMaintenance(batch); registerWaste(batch); }, registerTow, seatShift: WORK_SEAT_SHIFT };
  readonly group = new THREE.Group();
  private solid: THREE.BatchedMesh;
  private glass: THREE.BatchedMesh;
  private geometry = new Map<string, number>();
  /** podrobná skla bez neprůhledných dílů; ty kreslí jiná dávka (`split`) */
  private panes = new Map<string, number>();
  private readonly livery = new Map(Object.entries(EMERGENCY_LIVERY).map(([k, v]) => [k, new THREE.Color(v.body)]));
  private readonly data: THREE.DataTexture;
  private readonly screens = new Map<string, readonly [number, number, number]>();
  private free: number[] = [];
  /** vzdálenosti nejbližších aut z minulého a tohoto snímku: podle nich se dělí nejpodrobnější model */
  private last: number[] = [];
  private now: number[] = [];
  /** vzdálenost, se kterou se auto dělilo o nejpodrobnější model minule a teď (0 = nedělilo) */
  private lastOf = new Float64Array(CAPACITY);
  private nowOf = new Float64Array(CAPACITY);
  private readonly eye = new THREE.Vector3();
  private readonly ahead = new THREE.Vector3();
  /** svítilny článků MHD pro záři v noci (`transitLamps.ts`) */
  readonly lampSpots = new Map<string, LampSpots>();
  readonly tris: { body: string; solid: number; glass: number }[] = [];

  /** sestaví dávku po částech, aby hra běžela dál; na grafickou kartu ji nahraje `show`. `capacity` = nejvýš tolik vozů najednou */
  static async build(fleet: PackedFleet, name?: string, pause?: () => Promise<void>, capacity?: number): Promise<UltraCars> {
    const cars = new UltraCars(fleet, name, true, capacity);
    await inSlices(cars.steps(), pause);
    return cars;
  }

  /** `later` = místa pro auta založí `build` */
  constructor(fleet: PackedFleet, name = 'ultra-cars', later = false, private readonly capacity = CAPACITY) {
    this.data = new THREE.DataTexture(new Float32Array(capacity * 4 * ROWS), capacity, ROWS, THREE.RGBAFormat, THREE.FloatType);
    fleet.models.forEach(({ body, level, screen, only }, i) => {
      (only === 'glass' ? this.panes : this.geometry).set(`${body}|${level}`, i);
      if (screen) this.screens.set(body, screen);
      this.tris.push({ body: `${body}|${level}`, solid: fleet.solid.parts[i].indexCount / 3, glass: fleet.glass.parts[i].indexCount / 3 });
    });
    const paint = carBodyMaterial(null, true), panes = carGlassUltra(null, true);
    applyCarDamageTexture(paint, this.data); applyCarDamageTexture(panes, this.data);
    this.solid = batch(name, fleet.solid, paint, capacity);
    this.solid.castShadow = this.solid.receiveShadow = true;
    this.solid.customDepthMaterial = shadowDepth.batched;
    this.glass = batch(`${name}-glass`, fleet.glass, panes, capacity);
    for (let i = capacity - 1; i >= 0; i--) this.free.push(i);
    this.group.name = name;
    this.group.add(this.solid, this.glass);
    if (!later) for (const _ of this.steps());
  }

  private *steps(): Generator<unknown> {
    yield;
    yield* places(this.solid, this.capacity);
    yield* places(this.glass, this.capacity);
  }

  /** pořadí zapnutí a vypnutí; nahrávání, které mezitím někdo vypnul, skončí */
  private turn = 0;

  /**
   * Připraví dávku ke kreslení: po částech ji nahraje na grafickou kartu, počká na `view` a přeloží shadery. Vrátí false,
   * když ji mezitím `hide` vypnulo; volající ji pak do scény nesmí dát. Nahraná pole zmizí z paměti, další zapnutí použije
   * geometrii, která zůstala na kartě.
   */
  async show(renderer: THREE.WebGLRenderer, camera: THREE.Camera, scene: THREE.Scene, view?: Promise<void>, pause?: () => Promise<void>): Promise<boolean> {
    const mine = ++this.turn, live = () => this.turn === mine, gl = renderer.getContext() as WebGL2RenderingContext, { solid, glass } = this;
    const failed = (error: unknown) => console.warn(`Ultra: příprava dávky ${this.group.name}`, error);
    // co se nenahraje tady, nahraje three.js při prvním kreslení; na odlesky a shadery se čeká i tak
    const needsUpload = (m: THREE.BatchedMesh) =>
      ([...Object.values(m.geometry.attributes), m.geometry.index!] as THREE.BufferAttribute[])
        .some((a) => !(a as { isGLBufferAttribute?: boolean }).isGLBufferAttribute && !isReleased(a));
    const waiting = [solid, glass].filter(needsUpload);
    let valid = true;
    if (waiting.length) {
      try { for (const m of waiting) canReleaseAfterUpload(m); }
      catch (error) { valid = false; failed(error); }
    }
    if (valid && waiting.length) {
      await inSlices((function* () {
        yield;
        for (const m of waiting) yield* uploadParts(gl, m.geometry, (attribute, name) => releaseBatchAttribute(m, attribute, name));
      })(), pause, undefined, live).catch(failed);
    }
    if (valid && live() && !gl.isContextLost()) for (const m of waiting) releaseAfterUpload(m);
    try {
      if (live()) await view;
      if (live()) await this.prepare(renderer, camera, scene);
    } catch (error) { failed(error); }
    return live();
  }

  /** vypne dávku a přeruší nahrávání. Hotová geometrie zůstane na kartě pro brzké zapnutí, uvolní ji až `dispose` (`UltraFeature.unload`). */
  hide(): void { this.turn++; }

  has(body: string): boolean { return this.geometry.has(`${body}|near`); }
  /** geometrie modelu; dávka bez podrobných modelů dá místo nich střední */
  private model(body: string, level: ShellLevel): number | undefined { return this.geometry.get(`${body}|${level}`) ?? (level === 'near' ? this.geometry.get(`${body}|mid`) : undefined); }
  /** neprůhledné díly místa `id` kreslí podrobná dávka: tady zůstanou jen skla, podrobná, pokud je dávka má */
  split(id: number, body: string): void {
    this.solid.setVisibleAt(id, false);
    const g = this.panes.get(`${body}|near`);
    if (g !== undefined) this.glass.setGeometryIdAt(id, g);
  }
  /** `reserve` = kolik míst musí po tomto zdroji zbýt ostatním */
  source(reserve = 0): UltraCarSource { return new UltraCarSource(this, reserve); }
  private parking?: UltraCarSource;
  /** Jediný zdroj statických aut. Při dalším zapnutí se znovu naplní tentýž seznam míst. */
  parkingSource(reserve: number): UltraCarSource {
    if (!this.parking) {
      this.parking = this.source(reserve);
      skipParkedShadows(this.solid, this.parking.slots);
    }
    return this.parking;
  }

  /** velikost geometrií na GPU v bajtech (docs, testy); platí i po uvolnění polí z paměti */
  get bytes(): number {
    let n = 0;
    for (const m of [this.solid, this.glass]) for (const a of [...Object.values(m.geometry.attributes), m.geometry.index!] as THREE.BufferAttribute[]) n += a.count * a.itemSize * a.array.BYTES_PER_ELEMENT;
    return n;
  }

  /**
   * Nový snímek (volá se jednou, před všemi zdroji); s kamerou se o nejpodrobnější model nedělí auta za ní.
   * `glow` = zhasnout odlesk displejů, dávka vedle aut ho nechá být.
   */
  frame(camera?: THREE.Camera, glow = true): void {
    if (glow && this.screens.size) screenWorld.value.w = 0;
    const l = this.last, o = this.lastOf;
    this.last = this.now.sort((a, b) => a - b); this.now = l; l.length = 0;
    this.lastOf = this.nowOf; this.nowOf = o; o.fill(0);
    if (camera) { this.eye.copy(camera.position); this.ahead.set(0, 0, -1).applyQuaternion(camera.quaternion); } else this.ahead.set(0, 0, 0);
  }

  /** podrobnost auta `id` na místě x, y, z ve vzdálenosti √d2 od kamery */
  level(d2: number, id = -1, x = this.eye.x, y = this.eye.y, z = this.eye.z): ShellLevel {
    if (d2 > MID_M * MID_M) return 'far';
    if (d2 > NEAR_M * NEAR_M) return 'mid';
    const e = this.eye, f = this.ahead;
    if ((x - e.x) * f.x + (y - e.y) * f.y + (z - e.z) * f.z < -BEHIND_M) return 'mid';
    // bez hlavní smyčky (úvodní obrazovka) snímek nikdo neukončí
    if (this.now.length > 256) this.frame();
    // právě přestavěné parkování se ptá podruhé, místo zabírá jen jednou
    if (id < 0 || !this.nowOf[id]) this.now.push(d2);
    // o pořadí rozhoduje minulý snímek; malá rezerva brání přeskakování dvou stejně vzdálených aut
    let closer = 0;
    while (closer < this.last.length && this.last[closer] < d2 - 0.3) closer++;
    // vzdalující se auto by jinak předběhla jeho vlastní vzdálenost z minulého snímku
    if (id >= 0) { const own = this.lastOf[id]; this.nowOf[id] = d2; if (own > 0 && own < d2 - 0.3) closer--; }
    return closer < NEAR_CARS ? 'near' : 'mid';
  }

  setLevel(id: number, body: string, level: ShellLevel): void {
    const g = this.model(body, level)!;
    if (this.solid.getGeometryIdAt(id) !== g) { this.solid.setGeometryIdAt(id, g); this.glass.setGeometryIdAt(id, g); }
  }

  take(reserve = 0): number { return this.free.length > reserve ? this.free.pop()! : -1; }
  release(id: number): void { this.solid.setVisibleAt(id, false); this.glass.setVisibleAt(id, false); this.free.push(id); }

  write(id: number, body: string, level: ShellLevel, matrix: THREE.Matrix4, paint: THREE.Color, seed: number, roll: number, steer: number, damage: CarDamageState | undefined, l: Readonly<CarLamps>, glass: boolean, rearRoll = roll): boolean {
    const g = this.model(body, level);
    if (g === undefined) return false;
    for (const m of [this.solid, this.glass]) { if (m.getGeometryIdAt(id) !== g) m.setGeometryIdAt(id, g); m.setMatrixAt(id, matrix); }
    if (!this.solid.getVisibleAt(id)) this.solid.setVisibleAt(id, true);
    if (this.glass.getVisibleAt(id) !== glass) this.glass.setVisibleAt(id, glass);
    const a = this.data.image.data as Float32Array;
    const row = (r: number, x: number, y: number, z: number, w: number) => { const i = (r * this.capacity + id) * 4; a[i] = x; a[i + 1] = y; a[i + 2] = z; a[i + 3] = w; };
    row(0, damage?.x ?? 0, damage?.y ?? 0, damage?.z ?? 0, damage?.depth ?? 0);
    row(1, damage?.nx ?? 0, damage?.ny ?? 0, damage?.nz ?? 1, damage?.radius ?? 0.5);
    row(2, damage?.brokenMask ?? 0, damage?.hazards ? 1 : 0, damage?.strength ?? 0, damage ? 1 : 0);
    row(3, Math.sin(roll), Math.cos(roll), Math.sin(steer), Math.cos(steer));
    // vozidla IZS mají pevný lak
    paint = this.livery.get(body === OPEN_TENDER ? 'fire' : body) ?? paint;
    row(4, paint.r, paint.g, paint.b, seed);
    row(5, l.head, l.tail, l.brake, l.reverse);
    row(6, l.left, l.right, l.day, l.snow ?? 0);
    row(7, l.speed ?? 0, l.power ?? 0, l.cabin ?? 0, l.doors ?? l.beacon ?? 0);
    // displeje svítí na desku vlastního vozu (těžiště v souřadnicích vozu, MHD je nemá); ruce má jen vůz hráče
    const screen = this.screens.get(body);
    row(8, Math.sin(rearRoll), Math.cos(rearRoll), screen?.[1] ?? 0, screen?.[2] ?? 0);
    if (screen && l.own) screenWorld.value.set(...screen, 1).applyMatrix4(matrix).w = SCREEN_GLOW * (l.power ?? 0) * l.head;
    this.data.needsUpdate = true;
    return true;
  }

  /** uvolní geometrie, materiály i údaje; dávka se pak nesmí použít */
  dispose(): void {
    this.hide();
    this.group.removeFromParent();
    for (const m of [this.solid, this.glass]) { releaseParts(m.geometry); m.dispose(); (m.material as THREE.Material).dispose(); }
    this.data.dispose();
  }

  /** přeloží shadery pro cíl, do kterého se právě kreslí */
  prepare(renderer: THREE.WebGLRenderer, camera: THREE.Camera, scene: THREE.Scene): Promise<unknown> { return renderer.compileAsync(this.group, camera, scene); }
}
