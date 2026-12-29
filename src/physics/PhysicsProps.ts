import { t } from '../i18n';
import { tileKey } from '../data/worldCodec.mjs';
import { AvatarFall } from './AvatarFall';
import { Avatar } from '../player/Avatar';
import type { PersonLook } from '../people/generator';
import { MAX_PED_RAGDOLLS, PED_FALL_RADIUS } from '../city/pedFallLogic';
import { applyLampLight } from '../world/lampLight';
import { applySnow } from '../world/surfaceWeather';
import * as THREE from 'three';
import type { GameCtx } from '../core/ctx';
import type { LoadedTile } from '../world/WorldStream';
import type { VehicleManager } from '../vehicles/Vehicles';
import { CityColliders, STREET_RISE } from './CityColliders';
import { CHUNK, CHUNK_CELLS, STATIC_R } from './cityChunks';
import { PhysicsWorld, type Rapier, type RWorld, type RBody, type RCollider } from './PhysicsWorld';
import { PROP_SPECS, PROP_KINDS, placeProps, osmFurniture, activationChanges, isLoose, REST_SECONDS, settleY, type PropKind } from './propLogic';
import { propGeometry, stallGeometry, AWNING_Y, STALL_LOOKS, type StallLook } from './propModels';
import { marketOpen, type StallPlace } from './marketStalls';
import { isLevel, levelSpot } from '../world/levelSpot';
import { onRoad } from '../transit/tramClearance';
import { shadowDepth } from '../world/colorBatch';
import { ultraMode } from '../render/ultraMode';
import { prepareUltra } from '../world/ultra/prepare';
import type { StallDetail } from './ultra/ultraStall';
import {
  BASKETBALL_BACKBOARD_FROM_RIM, BASKETBALL_BACKBOARD_HEIGHT, BASKETBALL_BACKBOARD_THICKNESS,
  BASKETBALL_BACKBOARD_WIDTH, BASKETBALL_BACKBOARD_Y, BASKETBALL_RIM_HEIGHT,
  BASKETBALL_RIM_CENTER_RADIUS, BASKETBALL_RIM_TUBE_RADIUS,
} from '../sports/basketballRules';

export interface BasketballBallHandle {
  read(position: THREE.Vector3, velocity: THREE.Vector3, rotation: THREE.Quaternion): void;
  place(position: THREE.Vector3, velocity: THREE.Vector3, spin?: THREE.Vector3): void;
  dispose(): void;
}

export interface BasketballHoopCollider {
  /** kotva výbavy `pitchEquipment` */
  readonly x: number; readonly y: number; readonly z: number; readonly heading: number; readonly reach: number;
}

interface Prop {
  kind: PropKind;
  tile: string;
  spawnId: string;
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
  active: boolean;
  idle: number;
  near: boolean;
  body: RBody | null;
  x: number;
  z: number;
  /** jen u stánku: jeho místo na trhu */
  stall?: StallPlace;
  /** ještě na místě, kam byl postaven; dokud do něj nikdo nestrčí, změna země v enginu s ním nepohne */
  home: { pos: THREE.Vector3; quat: THREE.Quaternion } | null;
}

/** Místní chodec vykreslený jako Avatar až do konce vstávání. */
export interface PedestrianFallHandle {
  x: number; y: number; z: number;
  active: boolean;
  elapsed: number;
  readonly start: THREE.Vector3;
  readonly avatar: Avatar;
  fall: AvatarFall | null;
}

/** druhy, které by se na svahu převrátily a skutálely; kužel, bedna a balík stojí i na 25°, míč se kutálet má; stánky mají místa na rovných trzích */
const TOPPLES: ReadonlySet<PropKind> = new Set<PropKind>(['bin', 'bench', 'cart']);

/** o kolik smí být zem v enginu výš nebo níž než terén, na který se předmět postaví (m) */
const MESH_GAP = 0.2;

/** dosah vykreslení objektů (m od kamery) */
const DRAW_R = 160;
/** podrobné stánky Ultra do této vzdálenosti od kamery (m) a nejvyšší počet jednoho druhu */
const STALL_NEAR = 15, STALL_NEAR_MAX = 8;

/** stánky: na markýze leží tenká vrstva sněhu, pult a zboží pod ní zůstávají bez něj */
export function stallMaterial(look: StallLook): THREE.MeshStandardMaterial {
  // Oblému zboží chybí spodní plošky, bez druhé strany by bylo zdola duté; stín dál vrhají jen odvrácené plochy. Stažená
  // plachta má obě strany v geometrii: posun stínu a světlo lamp bere shader z neotočené normály, kryté plochy by se lišily.
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: look === 'closed' ? THREE.FrontSide : THREE.DoubleSide, shadowSide: THREE.BackSide });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vAwning;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvAwning = step(${AWNING_Y.toFixed(2)}, position.y);`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vAwning;');
  };
  mat.customProgramCacheKey = () => 'stall';
  applySnow(mat, 0.85, false, undefined, false, 'vAwning');
  applyLampLight(mat, 'object');
  return mat;
}

interface Placing { tile: LoadedTile; list: Prop[]; spots: { p: ReturnType<typeof placeProps>[number]; spawnId: string; at: { y: number } }[]; next: number; until: number }

/**
 * Fyzika drobných objektů (popelnice, kužely, lavičky, bedny, stánky) přes Rapier. Knihovna i wasm jsou
 * samostatný chunk mimo hlavní bundle; stahují se na konci načítání (`warmUp`).
 * Objekty se kreslí instancovaně (1 draw call na druh, jen do DRAW_R). Kolem hráče jsou statické kolidery:
 * terén a stěny budov z kolizní mřížky (CityColliders), svět, načtení a krok drží PhysicsWorld. Hráč a vozidlo
 * jsou kinematická tělesa (objekty odstrkují, samy se nezastaví – vozidla mají dál arkádovou fyziku).
 * Tělesa se uspávají (Rapier) a za releaseR se uvolní; objekt si pamatuje polohu, kam ho hráč odstrčil.
 */
export class PhysicsProps {
  readonly props: Prop[] = [];
  private byTile = new Map<string, Prop[]>();
  /** dlaždice s předměty, které ještě nevznikly */
  private placing: Placing[] = [];
  // Stabilní pořadí placeProps rozpozná obsazené místo i po novém načtení původu.
  private liveSpawns = new Set<string>();
  private awaitingTile = new Set<Prop>();
  /** stánek má pro každou podobu vlastní síť, prázdná se nekreslí */
  private meshes = new Map<PropKind | StallLook, THREE.InstancedMesh>();
  /** podrobné stánky u kamery, jen v Ultra */
  private nearStalls = new Map<StallLook, THREE.InstancedMesh>();
  /** svět Rapieru; další fyzika (vozidla) se připojí k němu, druhý svět nevzniká */
  readonly core = new PhysicsWorld(() => this.enabled);
  readonly city: CityColliders;
  private fall: AvatarFall | null = null;
  private fallTime = 0;
  private pedestrianFalls = new Set<PedestrianFallHandle>();
  private held: Prop | null = null;
  private basketballBodies = new Set<RBody>();
  private slippery = false;
  private kin: RBody | null = null;
  private kinCollider: RCollider | null = null;
  private kinShape = '';
  private drawTimer = 0;
  private hitTimer = 0;
  private updatedAt = -Infinity;
  /** za kolik vteřin hry obnovit okno kolizí postavené při načítání; 0 = není co */
  private warm = 0;
  enabled = true;
  readonly stats = { loadMs: 0, active: 0, awake: 0, statics: 0, stepMs: 0, drawn: 0, cityMs: 0 };

  constructor(private ctx: GameCtx, private vehicles: VehicleManager) {
    this.city = new CityColliders(this.core, () => ctx.collision);
    if (typeof location !== 'undefined' && new URLSearchParams(location.search).get('physchunks') === '0') this.city.chunksEnabled = false;
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
    applyLampLight(mat, 'object');
    const goodsMat = stallMaterial('produce'), closedMat = stallMaterial('closed');
    const looks: readonly string[] = STALL_LOOKS, isLook = (k: PropKind | StallLook): k is StallLook => looks.includes(k);
    for (const k of [...PROP_KINDS.filter((kind) => kind !== 'stall'), ...STALL_LOOKS]) {
      const m = new THREE.InstancedMesh(isLook(k) ? stallGeometry(k) : propGeometry(k), isLook(k) ? (k === 'closed' ? closedMat : goodsMat) : mat, isLook(k) ? 64 : 512);
      m.count = 0;
      m.castShadow = true;
      m.customDepthMaterial = shadowDepth.instanced;
      m.receiveShadow = true;
      m.frustumCulled = false;
      m.name = (isLook(k) ? 'props:stall-' : 'props:') + k;
      ctx.scene.add(m);
      this.meshes.set(k, m);
    }
    let detail = false;
    ultraMode.register<StallDetail>({
      name: 'stánky na trzích', part: 'street',
      load: async () => (await import('./ultra/ultraStall')).loadStallDetail(),
      apply: (d) => {
        detail = true;
        const make = (g: THREE.BufferGeometry, m: THREE.Material, n = 1) => new THREE.InstancedMesh(g, m, n);
        void prepareUltra(d.geometry.closed, [d.material], ctx.scene, make).then(() => {
          if (!detail || this.nearStalls.size) return;
          for (const k of STALL_LOOKS) {
            const m = make(d.geometry[k], d.material, STALL_NEAR_MAX);
            m.count = 0; m.castShadow = m.receiveShadow = true; m.customDepthMaterial = shadowDepth.instanced; m.frustumCulled = false;
            m.name = 'props:stall-ultra-' + k; m.visible = this.meshes.get(k)!.visible;
            ctx.scene.add(m);
            this.nearStalls.set(k, m);
          }
          this.drawTimer = 0;
        });
      },
      remove: () => {
        detail = false;
        for (const m of this.nearStalls.values()) { ctx.scene.remove(m); m.dispose(); }
        this.nearStalls.clear();
        this.drawTimer = 0;
      },
    });
    this.core.afterStep.add(this.releaseTouched);
    // za povodně a v interiéru se fyzika nekrokuje, auto pak jede arkádově
    vehicles.carWorld = () => this.enabled && this.core.world && ctx.simTime - this.updatedAt < 0.5 ? this.core : null;
    ctx.world.onTileLoaded.push((t) => this.addTile(t));
    ctx.world.onTileUnloaded.push((t) => this.removeTile(t));
    ctx.world.forEachTile((t) => this.addTile(t));
  }

  private get R(): Rapier | null { return this.core.R; }
  private get world(): RWorld | null { return this.core.world; }
  private get staticBody(): RBody | null { return this.core.staticBody; }
  private get loading(): boolean { return this.core.loading; }
  private get loadTask(): Promise<void> | null { return this.core.loadTask; }
  get gravityMagnitude(): number { return this.core.gravityMagnitude; }
  get slipperySurface(): boolean { return this.slippery; }

  /** na ledu nebo se sníženou tíží nic svoje místo nedrží */
  private get freed(): boolean { return this.slippery || this.core.gravityMagnitude < 9.81; }

  /** Updates gravity and contact friction for current and future bodies. */
  setGodPhysics(gravity: number, slippery: boolean): void {
    this.core.gravityMagnitude = Number.isFinite(gravity) ? Math.max(0, Math.min(9.81, gravity)) : 9.81;
    this.slippery = slippery;
    const friction = slippery ? 0.025 : 0.7;
    if (this.freed) for (const prop of this.props) prop.home = null;
    for (const prop of this.props) if (prop.body) {
      for (let i = 0; i < prop.body.numColliders(); i++) prop.body.collider(i).setFriction(friction);
    }
    this.city.setSlippery(slippery);
    this.fall?.setFriction(slippery ? 0.025 : 0.5);
  }

  private addTile(t: LoadedTile): void {
    if (this.byTile.has(t.key)) return;
    this.city.invalidate(t.rect.minX, t.rect.minZ, t.rect.maxX, t.rect.maxZ);
    const list: Prop[] = [];
    this.byTile.set(t.key, list);
    // Kde předmět vůbec smí stát, se rozhodne hned: mobiliář dlaždice (posluchači po fyzice) by výsledek změnil.
    const col = this.ctx.collision, spots: Placing['spots'] = [];
    placeProps(t.tx, t.tz, t.rect, t.data.roads, t.data.pois, t.data.areas, 140, osmFurniture(t.data.furn), t.data.furn).forEach((p, i) => {
      const spawnId = t.key + ':' + i;
      if (this.liveSpawns.has(spawnId)) return;
      const at = { ...col.groundAt(p.x, p.z, 1e9) };
      if (at.water || at.bridge) return;
      // ne do zdí: kruh objektu nesmí narážet do stěn budov
      if (col.resolve(p.x, p.z, PROP_SPECS[p.kind].radius, at.y + 0.3, 1).hit) return;
      spots.push({ p, spawnId, at });
    });
    this.placing.push({ tile: t, list, spots, next: 0, until: col.mark() });
    // Při načítání vzniknou hned. Za hry po krocích (`update`): hledání rovného místa stálo na pomalém procesoru desítky ms v jednom snímku.
    if (this.updatedAt === -Infinity) this.place(Infinity);
  }

  /** vytvoří čekající předměty; po překročení `budgetMs` pokračuje v dalším snímku, aspoň jeden krok udělá vždy */
  private place(budgetMs: number): void {
    const until = performance.now() + budgetMs;
    while (this.placing.length) {
      // Po skoku čeká víc dlaždic naráz: nejdřív ta, u které hráč stojí.
      if (!this.placing[0].next) this.placing.sort((a, b) => this.distanceTo(a.tile) - this.distanceTo(b.tile));
      const job = this.placing[0];
      if (job.next < job.spots.length) this.placeOne(job, job.next++);
      else {
        this.placing.shift();
        // Předmět mohl před načtením sousední dlaždice dojet a usnout.
        for (const q of this.awaitingTile) this.transferOwner(q);
        this.drawTimer = 0;
      }
      if (performance.now() >= until) return;
    }
  }

  private distanceTo({ rect: r }: LoadedTile): number {
    const p = this.ctx.player.pos;
    return Math.hypot(Math.max(r.minX - p.x, 0, p.x - r.maxX), Math.max(r.minZ - p.z, 0, p.z - r.maxZ));
  }

  private placeOne({ tile: t, list, spots, until }: Placing, i: number): void {
    const { p, spawnId, at } = spots[i];
    const spec = PROP_SPECS[p.kind];
    const g = TOPPLES.has(p.kind) ? this.level(p, at.y, t.data.roads, list, until) : at;
    if (!g) return;
    const prop: Prop = {
      kind: p.kind, spawnId, tile: t.key, x: p.x, z: p.z, active: false, idle: 0, near: false, body: null, home: null,
      pos: new THREE.Vector3(p.x, g.y + spec.half[1], p.z),
      quat: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.h),
    };
    if (p.stall) prop.stall = { ...p.stall, x: p.x, y: g.y, z: p.z, h: p.h };
    // volné předměty (míč, vozík, balík) se rozjet smějí
    if (!isLoose(p.kind) && !this.freed) prop.home = { pos: prop.pos.clone(), quat: prop.quat.clone() };
    this.liveSpawns.add(spawnId);
    list.push(prop);
    this.props.push(prop);
  }

  /** Posune předmět ze svahu na nejbližší rovné místo mimo vozovku a vrátí jeho výšku; null = není kam. */
  private level(p: { kind: PropKind; x: number; z: number }, y: number, roads: LoadedTile['data']['roads'], placed: readonly Prop[], until: number): { y: number } | null {
    const col = this.ctx.collision, { half, radius } = PROP_SPECS[p.kind];
    const height = (x: number, z: number) => col.groundAt(x, z, y + 1).y, r = Math.max(0.6, half[0]);
    // engine má zem v řídké mřížce (CityColliders): na hraně svahu je jinde než terén a předmět by z ní sjel
    const cell = CHUNK / CHUNK_CELLS, nodes = new Map<string, number>();
    const node = (i: number, j: number) => {
      const k = `${i},${j}`;
      let v = nodes.get(k);
      if (v === undefined) nodes.set(k, v = col.floorsAbove(i * cell, j * cell, STREET_RISE));
      return v;
    };
    const mesh = (x: number, z: number) => {
      const i = Math.floor(x / cell), j = Math.floor(z / cell), u = x / cell - i, v = z / cell - j;
      return (node(i, j) * (1 - u) + node(i + 1, j) * u) * (1 - v) + (node(i, j + 1) * (1 - u) + node(i + 1, j + 1) * u) * v;
    };
    const stands = (x: number, z: number) => Math.abs(mesh(x, z) - height(x, z)) < MESH_GAP && isLevel(height, x, z, r) && isLevel(mesh, x, z, r);
    const free = (x: number, z: number) => {
      const g = col.groundAt(x, z, y + 1);
      return !g.water && !g.bridge && !onRoad(roads, x, z, radius) && !col.resolve(x, z, radius, g.y + 0.3, 1, undefined, false, false, until).hit
        && !placed.some((q) => Math.hypot(q.x - x, q.z - z) < radius + PROP_SPECS[q.kind].radius);
    };
    // Levné kontroly napřed: sklon se měří jen tam, kam předmět smí (výsledek je stejný, hledání kratší).
    const spot = levelSpot((x, z) => ((x === p.x && z === p.z) || free(x, z)) && stands(x, z), p.x, p.z, () => true);
    if (!spot) return null;
    if (spot.x === p.x && spot.z === p.z) return { y };
    p.x = spot.x; p.z = spot.z;
    return { y: height(p.x, p.z) };
  }

  private removeTile(t: LoadedTile): void {
    const list = this.byTile.get(t.key);
    if (!list) return;
    const set = new Set(list);
    this.placing = this.placing.filter((job) => job.list !== list);
    if (this.held && set.has(this.held)) this.held = null;
    for (const p of list) {
      this.awaitingTile.delete(p);
      this.liveSpawns.delete(p.spawnId);
      if (p.body && this.world) this.world.removeRigidBody(p.body);
    }
    for (let i = this.props.length - 1; i >= 0; i--) if (set.has(this.props[i])) this.props.splice(i, 1);
    this.byTile.delete(t.key);
    this.city.invalidate(t.rect.minX, t.rect.minZ, t.rect.maxX, t.rect.maxZ);
    this.drawTimer = 0;
  }

  /** líné načtení Rapieru (dynamický import → samostatný chunk s wasm); souběžná volání sdílejí jeden běh */
  loadAfterFrame(): Promise<void> { return this.core.load(); }

  /**
   * Při načítání: Rapier, kolize kolem startu a první krok, ať nepadnou do prvního snímku hry. Když hra začne
   * dřív, než se stáhne, proběhne to jako dřív za hry.
   */
  async warmUp(x: number, z: number): Promise<void> {
    await this.core.load();
    if (this.updatedAt > -Infinity || !this.enabled || !this.core.world) return;
    this.core.follow(x, z);
    this.city.update(x, this.ctx.collision.groundAt(x, z).y, z, 0);
    this.core.world.step();
    this.warm = 1;
  }

  get ready(): boolean { return !!this.world; }
  get activePedRagdolls(): number { return this.pedestrianFalls.size; }

  /** Spustí nejvýše tři místní ragdolly chodců ve stejném Rapier světě jako hráč a volné předměty. */
  startPedestrianFall(look: PersonLook, x: number, y: number, z: number, heading: number,
                      velocity: { x: number; y: number; z: number }): PedestrianFallHandle | null {
    if (!this.enabled || !this.R || !this.world) return null;
    if (this.pedestrianFalls.size >= MAX_PED_RAGDOLLS) {
      // Při souběhu v témž snímku vyber nejbližší. Už vykreslené tělo nech dokončit pád.
      const camera = this.ctx.camera.position;
      let farthest: PedestrianFallHandle | null = null;
      let distance = Math.hypot(x - camera.x, y - camera.y, z - camera.z);
      for (const handle of this.pedestrianFalls) {
        if (handle.elapsed > 0) continue;
        const candidate = Math.hypot(handle.x - camera.x, handle.y - camera.y, handle.z - camera.z);
        if (candidate > distance) { distance = candidate; farthest = handle; }
      }
      if (!farthest) return null;
      this.cancelPedestrianFall(farthest);
    }
    const avatar = Avatar.fromLook(look);
    avatar.root.position.set(x, y, z);
    avatar.root.rotation.y = heading;
    avatar.root.name = 'pedestrian-ragdoll';
    this.ctx.scene.add(avatar.root);
    avatar.root.updateWorldMatrix(true, true);
    const start = new THREE.Vector3(x, y, z);
    const fall = new AvatarFall(this.R, this.world, avatar, new THREE.Vector3(velocity.x, velocity.y, velocity.z), start, this.core.origin);
    fall.tipPedestrian(heading);
    const handle: PedestrianFallHandle = { x, y, z, active: true, elapsed: 0, start, avatar, fall };
    this.pedestrianFalls.add(handle);
    return handle;
  }

  cancelPedestrianFall(handle: PedestrianFallHandle | null | undefined): void {
    if (!handle || !this.pedestrianFalls.delete(handle)) return;
    handle.fall?.dispose();
    handle.avatar.dispose();
    handle.active = false;
  }

  /**
   * Jediné aktivní sportovní těleso sdílí Rapier, tíži, terén i kolize z PhysicsProps; žádný druhý fyzikální svět.
   * Ball má rozměr a odraz z FIBA Equipment 2026, volající odpovídá za jeho vykreslení a vlastnictví.
   */
  createBasketballBall(position: THREE.Vector3, radius: number, mass: number, restitution: number): BasketballBallHandle | null {
    const { R, world } = this;
    if (!R || !world || ![position.x, position.y, position.z, radius, mass, restitution].every(Number.isFinite) ||
        radius <= 0 || mass <= 0 || restitution < 0 || restitution > 1) return null;
    const at0 = this.core.toPhysics(position);
    const body = world.createRigidBody(R.RigidBodyDesc.dynamic()
      .setTranslation(at0.x, at0.y, at0.z)
      .setLinearDamping(0).setAngularDamping(0.16) // bez odporu, ať let odpovídá kreslené dráze
      .setCanSleep(true).setCcdEnabled(true));
    const collider = R.ColliderDesc.ball(radius).setMass(mass).setFriction(0.55).setRestitution(restitution)
      .setRestitutionCombineRule(R.CoefficientCombineRule.Max);
    world.createCollider(collider, body);
    this.basketballBodies.add(body);
    if (!this.city.ready) { const p = this.ctx.player.pos; this.city.update(p.x, p.y, p.z, 0); }
    let active = true;
    return {
      read: (p, v, q) => {
        if (!active) return;
        const at = this.core.toWorld(body.translation()), speed = body.linvel(), turn = body.rotation();
        p.set(at.x, at.y, at.z); v.set(speed.x, speed.y, speed.z); q.set(turn.x, turn.y, turn.z, turn.w);
      },
      place: (p, v, spin = new THREE.Vector3()) => {
        if (!active) return;
        body.setTranslation(this.core.toPhysics(p), true);
        body.setLinvel({ x: v.x, y: v.y, z: v.z }, true);
        body.setAngvel({ x: spin.x, y: spin.y, z: spin.z }, true);
      },
      dispose: () => {
        if (!active) return;
        active = false;
        if (this.world) this.world.removeRigidBody(body);
        this.basketballBodies.delete(body);
      },
    };
  }

  /** Statické kolidery pro desku a obroučku obou košů, aktivní pouze při basketbalovém zápase. */
  addBasketballHoops(hoops: readonly BasketballHoopCollider[]): (() => void) | null {
    const { R, world, staticBody } = this;
    if (!R || !world || !staticBody || !hoops.length) return null;
    const colliders: RCollider[] = [];
    const create = (desc: ReturnType<Rapier['ColliderDesc']['cuboid']>) => colliders.push(world.createCollider(desc, staticBody));
    for (const hoop of hoops) {
      const { x, y, z, heading, reach } = hoop;
      if (![x, y, z, heading, reach].every(Number.isFinite) || reach <= BASKETBALL_BACKBOARD_FROM_RIM) continue;
      const c = Math.cos(heading), s = Math.sin(heading);
      const quaternion = { x: 0, y: Math.sin(heading / 2), z: 0, w: Math.cos(heading / 2) };
      const at = (localZ: number, localY: number) => this.core.toPhysics({ x: x + s * localZ, y: y + localY, z: z + c * localZ });
      const boardZ = reach - BASKETBALL_BACKBOARD_FROM_RIM;
      const board = at(boardZ, BASKETBALL_BACKBOARD_Y);
      create(R.ColliderDesc.cuboid(BASKETBALL_BACKBOARD_WIDTH / 2, BASKETBALL_BACKBOARD_HEIGHT / 2,
        BASKETBALL_BACKBOARD_THICKNESS / 2).setTranslation(board.x, board.y, board.z).setRotation(quaternion));
      // Kuličky se překrývají po obvodu; obvodová odchylka od kruhu je menší než 5 mm.
      for (let i = 0; i < 16; i++) {
        const a = i * Math.PI / 8;
        const localX = Math.sin(a) * BASKETBALL_RIM_CENTER_RADIUS;
        const localZ = reach + Math.cos(a) * BASKETBALL_RIM_CENTER_RADIUS;
        const p = this.core.toPhysics({ x: x + c * localX + s * localZ, y: y + BASKETBALL_RIM_HEIGHT,
          z: z - s * localX + c * localZ });
        create(R.ColliderDesc.ball(BASKETBALL_RIM_TUBE_RADIUS + 0.004).setTranslation(p.x, p.y, p.z));
      }
    }
    let active = true;
    return () => {
      if (!active) return;
      active = false;
      for (const collider of colliders) world.removeCollider(collider, false);
    };
  }

  /** budgetMs: zbývající čas snímku na stavbu dalších koliderů města */
  update(dt: number, budgetMs = 2): void {
    this.updatedAt = this.ctx.simTime;
    const p = this.ctx.player;
    if (this.fall && (!p.ragdollActive || p.mode !== 'foot' || !this.enabled)) {
      this.fall.dispose(); this.fall = null; p.ragdollActive = false;
    }
    const velocity = p.fallVelocity;
    p.fallVelocity = null;
    if (!this.enabled) return;
    if (this.placing.length) this.place(budgetMs);
    // zaparkovaná auta a část mobiliáře přibudou až za hry, uložená poloha může být i na střeše
    if (this.warm > 0 && (this.warm -= dt) <= 0) this.city.refresh();
    this.core.retry(dt);
    this.stats.loadMs = this.core.loadMs;
    if (velocity && p.mode === 'foot' && p.moveState === 'hardLand' && !this.fall) {
      if (!this.R || !this.world) {
        p.fallVelocity = velocity; // jen dokud pořád trvá tentýž dopad
      }
      else {
        const fp = p.avatar.firstPerson;
        p.avatar.firstPerson = false; // pro výchozí polohy nezmenšovat trup jako v pohledu očima
        this.fall = new AvatarFall(this.R,this.world,p.avatar,velocity,p.pos,this.core.origin);
        this.fall.setFriction(this.slippery ? 0.025 : 0.5);
        p.avatar.firstPerson = fp;
        p.ragdollActive = true; this.fallTime = 0;
      }
    }
    const v = this.vehicles.current;
    const fx = p.pos.x, fz = p.pos.z;
    if (this.world && this.R) this.simulate(dt, fx, fz, v, budgetMs);
    this.drawTimer -= dt;
    if (this.drawTimer <= 0 || this.stats.awake > 0) { this.drawTimer = 0.5; this.draw(); }
  }

  private simulate(dt: number, fx: number, fz: number, v: VehicleManager['current'], budgetMs: number): void {
    const R = this.R!, world = this.world!;
    this.core.follow(fx, fz);
    // aktivace a uvolnění těles
    const { activate, release } = activationChanges(this.props, fx, fz);
    for (const i of release) this.deactivate(this.props[i]);
    if ((activate.length || this.fall || this.basketballBodies.size || this.pedestrianFalls.size) || this.city.ready) {
      const t0 = performance.now();
      this.city.update(fx, this.ctx.player.pos.y, fz, budgetMs);
      this.stats.cityMs = performance.now() - t0;
    }
    for (const i of activate) if (this.props[i] !== this.held) this.activate(this.props[i], R, world);
    // kinematické těleso hráče / vozidla
    this.updateKinematic(R, world, v);
    this.handleLoose(fx, fz);
    // krok simulace (pevný krok, max. 3 kroky za snímek)
    const steps = this.core.step(dt);
    if (steps) this.stats.stepMs = this.core.stepMs;
    this.stats.statics = this.city.count;
    if (this.fall) {
      this.fallTime += steps/60;
      const pelvis = this.fall.bodies[0], pos = this.core.toWorld(pelvis.translation()), vel = pelvis.linvel();
      const p = this.ctx.player;
      if (this.fallTime > .85 && (Math.hypot(vel.x,vel.y,vel.z) < .35 || this.fallTime >= 2.4)) {
        const g = this.ctx.collision.groundAt(pos.x,pos.z,pos.y + .3);
        if (!g.water && !this.ctx.collision.resolve(pos.x,pos.z,.35,g.y).hit)
          p.pos.set(pos.x,g.y,pos.z);
        else p.pos.copy(this.fall.start);
        p.sync(); // převod pózy již vůči novému místu vstávání
        this.fall.pose();
        p.avatar.beginStanding();
        this.fall.dispose(); this.fall = null; p.ragdollActive = false;
      } else {
        p.pos.set(pos.x, pos.y, pos.z); // kamera i zvuk následují pánev
        p.sync();
        this.fall.pose();
      }
    }
    this.stepPedestrianFalls(steps);
    // přepis poloh
    let awake = 0, active = 0;
    this.hitTimer -= dt;
    for (const q of this.props) {
      if (!q.body) continue;
      if (q.body.isSleeping() && isLoose(q.kind)) {
        q.idle += steps / 60;
        if (q.idle >= REST_SECONDS) { this.deactivate(q); continue; }
      } else q.idle = 0;
      active++;
      if (q.body.isSleeping()) continue;
      if (q.home) { this.settleHome(q); continue; }
      awake++;
      const t = this.core.toWorld(q.body.translation()), r = q.body.rotation();
      // mimo statické kolidery (odletěl daleko): uspat a postavit na zem
      if (Math.abs(t.x - this.city.center.x) > STATIC_R - 2 || Math.abs(t.z - this.city.center.z) > STATIC_R - 2) {
        const gy = this.ctx.collision.groundAt(t.x, t.z, t.y + 1).y + PROP_SPECS[q.kind].half[1];
        t.y = Math.max(gy, Math.min(t.y, gy + 0.05));
        q.body.setTranslation(this.core.toPhysics(t), false);
        q.body.setLinvel({ x: 0, y: 0, z: 0 }, false);
        q.body.setAngvel({ x: 0, y: 0, z: 0 }, false);
        q.body.sleep();
      }
      q.pos.set(t.x, t.y, t.z);
      q.quat.set(r.x, r.y, r.z, r.w);
      q.x = t.x; q.z = t.z;
      this.transferOwner(q);
      const lv = q.body.linvel();
      if (this.hitTimer <= 0 && v && Math.hypot(lv.x, lv.z) > 6 && q.kind !== 'cone') {
        this.hitTimer = 0.6;
        this.ctx.audio.crash();
        // Letící předmět sám o sobě není další škoda na hráčův účet.
        const hull = this.vehicles.physicalCar?.collider ?? this.kinCollider;
        if (hull && Math.abs(v.speed) > 4) {
          let contact = false;
          world.contactPair(hull, q.body.collider(0), manifold => { if (manifold.numSolverContacts()) contact = true; });
          if (contact) this.vehicles.impact(v, Math.abs(v.speed), 0.5);
        }
      }
    }
    this.stats.active = active;
    this.stats.awake = awake;
  }

  posePedestrianGetUp(handle: PedestrianFallHandle, progress: number): void {
    if (!handle.active) return;
    if (handle.fall) {
      const pos = this.ctx.collision.resolve(handle.x, handle.z, 0.48, handle.y, 1.8);
      handle.x = pos.x; handle.z = pos.z;
      handle.y = this.ctx.collision.groundAt(pos.x, pos.z, handle.y + 0.6).y;
      handle.avatar.root.position.set(handle.x, handle.y, handle.z);
      handle.avatar.root.updateWorldMatrix(true, true);
      handle.fall.pose();
      const pelvis = handle.avatar.bones[0];
      handle.avatar.beginPedestrianRecovery(pelvis.rotation.z < 0 ? -1 : 1);
      handle.fall.dispose();
      handle.fall = null;
    }
    handle.avatar.posePedestrianRecovery(progress);
  }

  private stepPedestrianFalls(steps: number): void {
    if (!this.pedestrianFalls.size || !this.R || !this.world) return;
    const col = this.ctx.collision;
    for (const handle of this.pedestrianFalls) {
      if (!handle.fall) continue;
      handle.elapsed += steps / 60;
      handle.fall.pose();
      const pos = this.core.toWorld(handle.fall.bodies[0].translation());
      const ground = col.groundAt(pos.x, pos.z, pos.y + 0.3);
      if (!ground.water && !col.resolve(pos.x, pos.z, PED_FALL_RADIUS, ground.y, 1.8).hit) {
        handle.x = pos.x; handle.y = ground.y; handle.z = pos.z;
      }
    }
  }

  private transferOwner(q: Prop): void {
    const size = this.ctx.world.manifest.tileSize;
    const owner = tileKey(Math.floor(q.x / size), Math.floor(q.z / size));
    if (owner === q.tile) { this.awaitingTile.delete(q); return; }
    const next = this.byTile.get(owner);
    if (!next) { this.awaitingTile.add(q); return; }
    const old = this.byTile.get(q.tile);
    if (old) {
      const idx = old.indexOf(q);
      if (idx >= 0) old.splice(idx, 1);
    }
    next.push(q);
    q.tile = owner;
    this.awaitingTile.delete(q);
  }

  private releaseHeld(speed: number): void {
    const q = this.held;
    if (!q) return;
    this.held = null;
    this.launch(q, speed, speed ? 3 : 0);
  }

  /** po každém kroku enginu: předmět, do kterého narazilo něco pohyblivého (hráč, auto, chodec, míč, jiný rozhýbaný předmět), už svému místu nepatří */
  private readonly releaseTouched = (): void => {
    const world = this.world!;
    for (const q of this.props) {
      if (!q.home || !q.body || q.body.isSleeping()) continue;
      const own = q.body.collider(0);
      let hit = false;
      world.contactPairsWith(own, (other) => {
        const body = other.parent();
        if (hit || !body || body.isFixed() || this.props.some((o) => o.home && o.body?.handle === body.handle)) return;
        world.contactPair(own, other, (manifold) => { if (manifold.numSolverContacts()) hit = true; });
      });
      if (hit) q.home = null;
    }
  };

  /** přepnutí sítě země v enginu (CityColliders) předmět probudí a na svahu by ho převrátilo: zpět na místo a spát */
  private settleHome(q: Prop): void {
    const { pos, quat } = q.home!, body = q.body!;
    body.setTranslation(this.core.toPhysics(pos), false);
    body.setRotation({ x: quat.x, y: quat.y, z: quat.z, w: quat.w }, false);
    body.setLinvel({ x: 0, y: 0, z: 0 }, false);
    body.setAngvel({ x: 0, y: 0, z: 0 }, false);
    body.sleep();
  }

  private launch(q: Prop, speed: number, up: number): void {
    q.home = null;
    this.activate(q, this.R!, this.world!);
    const h = this.ctx.player.heading;
    // nové těleso spí a nulová rychlost ho neprobudí: položený předmět by zůstal viset ve vzduchu
    q.body!.wakeUp();
    q.body!.setLinvel({ x: Math.sin(h) * speed, y: up, z: Math.cos(h) * speed }, true);
  }

  private handleLoose(x: number, z: number): void {
    const p = this.ctx.player, col = this.ctx.collision;
    const foot = p.mode === 'foot' && !p.swimming;
    if (this.held) {
      if (!foot) { this.releaseHeld(0); return; }
      const q = this.held, dx = Math.sin(p.heading), dz = Math.cos(p.heading);
      const reach = Math.max(0, col.rayDistance(x, z, x + dx, z + dz, p.pos.y + 1) - PROP_SPECS[q.kind].radius);
      q.x = x + dx * reach; q.z = z + dz * reach;
      q.pos.set(q.x, p.pos.y + 1, q.z);
      this.transferOwner(q);
      this.drawTimer = 0;
      this.ctx.offerInteraction({ key: 'KeyE', label: t('props.drop'), dist: -1, action: () => this.releaseHeld(0) });
      this.ctx.offerInteraction({ key: 'KeyF', label: t('props.throw'), dist: -1, action: () => this.releaseHeld(8) });
      return;
    }
    let nearest: Prop | null = null, dist = 1.65;
    for (const q of this.props) {
      if (!isLoose(q.kind)) continue;
      const d2 = (q.x - x) ** 2 + (q.z - z) ** 2;
      const near = d2 < (foot ? 2 : 8) ** 2;
      if (near && !q.near && !q.body && q.idle >= REST_SECONDS) this.activate(q, this.R!, this.world!);
      q.near = near;
      if (!foot || d2 >= dist * dist || Math.abs(q.pos.y - p.pos.y - 0.7) > 1.1) continue;
      const d = Math.sqrt(d2);
      if (col.rayDistance(x, z, q.x, q.z, q.pos.y) + 0.01 < d) continue;
      nearest = q; dist = d;
    }
    if (!nearest) return;
    const q = nearest, cart = q.kind === 'cart';
    if (!cart) this.ctx.offerInteraction({ key: 'KeyE', dist, label: t('props.take'), action: () => {
      this.deactivate(q); this.held = q; q.idle = REST_SECONDS;
    } });
    this.ctx.offerInteraction({ key: 'KeyF', dist, label: t(cart ? 'props.push' : 'props.kick'),
      action: () => this.launch(q, cart ? 2.5 : 6, cart ? 0 : 1.8) });
  }

  private activate(q: Prop, R: Rapier, world: RWorld): void {
    if (q.body) return;
    q.idle = 0;
    const spec = PROP_SPECS[q.kind], at = this.core.toPhysics(q.pos);
    const desc = R.RigidBodyDesc.dynamic()
      .setTranslation(at.x, at.y, at.z)
      .setRotation({ x: q.quat.x, y: q.quat.y, z: q.quat.z, w: q.quat.w })
      .setLinearDamping(0.2).setAngularDamping(1.2)
      .setCanSleep(true).setSleeping(true);
    const body = world.createRigidBody(desc);
    const [hx, hy, hz] = spec.half;
    const cd = spec.shape === 'sphere' ? R.ColliderDesc.ball(hx) : spec.shape === 'cylinder' ? R.ColliderDesc.cylinder(hy, hx) : spec.shape === 'cone' ? R.ColliderDesc.cone(hy, hx) : R.ColliderDesc.cuboid(hx, hy, hz);
    cd.setMass(spec.mass).setFriction(this.slippery ? 0.025 : 0.7).setRestitution(q.kind === 'ball' ? 0.85 : 0.15);
    world.createCollider(cd, body);
    q.body = body;
    q.active = true;
  }

  private deactivate(q: Prop): void {
    if (!q.body || !this.world) { q.active = false; return; }
    if (q.home) { this.world.removeRigidBody(q.body); q.body = null; q.active = false; return; }
    const t = this.core.toWorld(q.body.translation()), r = q.body.rotation();
    const g = this.ctx.collision.groundAt(t.x, t.z, t.y + 1).y;
    q.pos.set(t.x, settleY(t.y, g, PROP_SPECS[q.kind].half[1]), t.z);
    q.quat.set(r.x, r.y, r.z, r.w);
    q.x = t.x; q.z = t.z;
    this.transferOwner(q);
    this.world.removeRigidBody(q.body);
    q.body = null;
    q.active = false;
  }

  /** kinematické těleso hráče (kapsle) nebo vozidla (kvádr podle poloměru vozidla) */
  private updateKinematic(R: Rapier, world: RWorld, v: VehicleManager['current']): void {
    const p = this.ctx.player;
    const onFoot = p.mode === 'foot' && !this.fall;
    // auto s vlastní fyzikou naráží do předmětů samo
    const inCar = p.mode === 'vehicle' && v && !this.vehicles.physicalCar && !v.spec.water && v.kind !== 'plane';
    const shape = onFoot ? 'foot' : inCar ? 'veh:' + v!.kind : '';
    const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), onFoot ? 0 : v?.heading ?? 0);
    if (shape !== this.kinShape) {
      if (this.kin) world.removeRigidBody(this.kin);
      this.kin = null;
      this.kinCollider = null;
      this.kinShape = shape;
      if (!shape) return;
      const pos = this.core.toPhysics(onFoot ? { x: p.pos.x, y: p.pos.y + 0.9, z: p.pos.z } : { x: v!.pos.x, y: v!.pos.y + 0.8, z: v!.pos.z });
      this.kin = world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(pos.x, pos.y, pos.z)
        .setRotation({ x: turn.x, y: turn.y, z: turn.z, w: turn.w })); // jinak by první krok stálo napříč a strčilo do věcí vedle auta
      const r = v?.spec.radius ?? 1;
      const cd = onFoot ? R.ColliderDesc.capsule(0.5, 0.35)
        : v!.kind === 'cargoBike' ? R.ColliderDesc.cuboid(0.48, 0.6, 1.25)
        : v!.kind === 'ebike' || v!.kind === 'escooter' ? R.ColliderDesc.cuboid(0.3, 0.6, 0.9)
        : R.ColliderDesc.cuboid(Math.max(0.5, r * 0.95), 0.75, Math.max(1, r * 2.2));
      this.kinCollider = world.createCollider(cd, this.kin);
    }
    if (!this.kin) return;
    if (onFoot) this.kin.setNextKinematicTranslation(this.core.toPhysics({ x: p.pos.x, y: p.pos.y + 0.9, z: p.pos.z }));
    else if (v) {
      this.kin.setNextKinematicTranslation(this.core.toPhysics({ x: v.pos.x, y: v.pos.y + 0.8, z: v.pos.z }));
      this.kin.setNextKinematicRotation({ x: turn.x, y: turn.y, z: turn.z, w: turn.w });
    }
    void this.kinCollider;
  }

  /** instance objektů do DRAW_R od kamery (1 draw call na druh) */
  private draw(): void {
    const cam = this.ctx.camera.position;
    const counts = new Map<THREE.InstancedMesh, number>(), { time } = this.ctx;
    const m4 = new THREE.Matrix4(), one = new THREE.Vector3(1, 1, 1), off = new THREE.Vector3();
    let drawn = 0;
    for (const q of this.props) {
      if (isLoose(q.kind) && q.pos.distanceToSquared(cam) > 40 * 40) continue;
      if (Math.abs(q.x - cam.x) > DRAW_R || Math.abs(q.z - cam.z) > DRAW_R) continue;
      const look = q.stall ? (marketOpen(q.stall.market, time.today, time.hours) ? q.stall.goods : 'closed') : q.kind;
      let mesh = this.meshes.get(look)!;
      const near = q.stall && q.pos.distanceToSquared(cam) < STALL_NEAR * STALL_NEAR ? this.nearStalls.get(look as StallLook) : undefined;
      if (near && (counts.get(near) ?? 0) < STALL_NEAR_MAX) mesh = near;
      const n = counts.get(mesh) ?? 0;
      if (n >= mesh.instanceMatrix.count) continue;
      // těleso má počátek ve středu, model u podstavy
      off.set(0, -PROP_SPECS[q.kind].half[1], 0).applyQuaternion(q.quat).add(q.pos);
      m4.compose(off, q.quat, one);
      mesh.setMatrixAt(n, m4);
      counts.set(mesh, n + 1);
      drawn++;
    }
    for (const mesh of [...this.meshes.values(), ...this.nearStalls.values()]) {
      mesh.count = counts.get(mesh) ?? 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
    this.stats.drawn = drawn;
  }

  /** stánky na svém místě; odsunutý nebo převrácený prodavače nemá */
  stallsInPlace(): StallPlace[] {
    return this.props.flatMap((q) => (q.stall && Math.hypot(q.pos.x - q.stall.x, q.pos.z - q.stall.z) < 0.3 && 1 - 2 * (q.quat.x ** 2 + q.quat.z ** 2) > 0.97 ? [q.stall] : []));
  }

  /** skryje / ukáže objekty (interiéry, metro) */
  setVisible(on: boolean): void {
    if (!on) { this.releaseHeld(0); this.endFall(); }
    for (const m of [...this.meshes.values(), ...this.nearStalls.values()]) m.visible = on;
  }

  /** V interiéru a metru se fyzika nekrokuje: rozběhnutý pád postavy by nikdy neskončil a hráč by se nehnul. */
  private endFall(): void {
    if (!this.fall) return;
    this.fall.dispose(); this.fall = null;
    this.ctx.player.ragdollActive = false;
    this.ctx.player.avatar.beginStanding();
  }
}
