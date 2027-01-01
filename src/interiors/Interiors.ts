import { availableExit, clearExit, doorExits, occupiedExit, prepareExits, type ExitPoint } from './doorExit';
import { streetExitSpot } from './interiorExit';
import { bindOpeningVisit, canUseOpenInterior, type OpeningVisit } from '../activities/openingDoors';
import { InteriorCollision, type Box } from './InteriorCollision';
export { InteriorCollision } from './InteriorCollision';
import type { MissionRoomKind } from './missionRooms';
import { loadLate } from '../core/loadLate';
import { retryDelay } from '../world/tileRetry';

type MissionRoomsModule = typeof import('./missionRooms');
import * as THREE from 'three';
import type { GameCtx } from '../core/ctx';
import { mulberry32, formatKc } from '../core/util';
import { t, type TKey } from '../i18n';
import { helpKeys } from '../ui/keyLabels';
import { part, mergeParts } from '../attractions/common';
import { serviceRoute, type InteriorCast, type OccupancyKind, type CastSeat, type CastSpot } from './interiorPeople';
import { roomLight, roomMaterial, stainedGlass, windowMaterial, updateWindowSky, windowTint } from './roomMaterials';
import { isUltraRoom, UltraRooms, type RoomInfo, type UltraRoomType } from './ultra/ultraRooms';
import { vault, lancet } from './church';
import { collection, exhibit } from './museum';
import { roomPlan, windowLight } from './roomPlan';
import { backBar, dressCounter, finishRoom, sanctuary, stockedShelf } from './fittings';
import { exchangeDesk } from '../activities/exchangeDesk';
import { Performance } from '../attractions/Performance';
import { dateKey } from '../activities/purchaseLogic';
import { modeRules } from '../core/gameMode';
import { concertOffer, CONCERT_MINUTES, sameConcert, scheduledOffer, showStartLabel, SHOW_MINUTES } from '../attractions/performanceLogic';
import { addConcertEnsemble } from './concertEnsemble';
import { syntheticConcert } from '../attractions/music';
import { stageProjection } from '../attractions/stageProjection';
import type { InteriorCrowd } from './InteriorCrowd';
import { MunicipalVisit } from './municipalVisit';
import { CityWindowView, type CityViewPosition } from './cityView';
import { disposeInteriorScene } from './disposeScene';

import { Avatar } from '../player/Avatar';
import { advanceBout, boutResult, cleanHitPoints, defends, newBout, padMove, SPAR, BOXING_PUNCH_SECONDS, type BoutState, type BoxingMove } from './boxingLogic';
import { bagImpact, gymEquipment, interval, onBeat, type BoxingEquipment, type Station } from './gym';
import { fitnessLevel } from '../player/skills';
import { FOOD_PRICES } from '../activities/foodPrices';

export type InteriorType = 'gym' | 'boxing' | 'shop' | 'pub' | 'cafe' | 'restaurant' | 'fast_food' | 'museum' | 'church' | 'theatre' | 'mall' | 'hotel' | 'bank' | 'pharmacy' | 'klementinum-library';

/** název typu interiéru v aktuálním jazyce (bez vlastního jména) */
export const interiorName = (type: InteriorType): string => t(`interior.${type}`);

/** label může být funkce, aby se po přepnutí jazyka přeložil i uvnitř interiéru */
export interface InteriorSpot { x: number; z: number; label: string | (() => string); action: () => void; available?: () => boolean; radius?: number; key?: 'KeyE' | 'KeyF' }
type Spot = InteriorSpot;
type InteriorExit = { x: number; z: number; heading: number; heightHint?: number };
interface InteriorArrival {
  afterEnter?: (scene: THREE.Scene) => void;
  exitHeading?: number;
  visit?: OpeningVisit;
  resume?: { x: number; z: number; heading: number };
  cityView?: CityViewPosition;
}

/**
 * vlastní interiér (atrakce, src/attractions): scéna, kolize, interakční body a místo příchodu; `cast` = místa pro
 * postavy (obsluha, sedadla, stání, trasy; C2c), postavy podle obsazení vytvoří `InteriorCrowd`
 */
export interface BuiltInterior {
  scene: THREE.Scene;
  collision: InteriorCollision;
  spots: InteriorSpot[];
  spawn: { x: number; z: number };
  cast?: InteriorCast;
  updateLight?: (cloud: number, elevation: number) => void;
  update?: (dt: number) => void;
  dispose?: () => void;
  cityView?: CityWindowView;
  boxingActors?: BoxingActors;
  /** podklad pro podrobnou podobu místnosti v Ultra */
  ultra?: RoomInfo;
}
interface BoxingActors { opponent: Avatar; referee: Avatar; trainer: Avatar; trainee: Avatar }
type ExerciseStation = Station | 'sparring';
export type InteriorBuilder = (name: string, exit: (to?: { x: number; z: number; heading: number }) => Promise<void>) => BuiltInterior | Promise<BuiltInterior>;

/** výška horní plochy sedadel (m): nejvyšší muž má sedák 0,47 m, děti sedí s nohama nad podlahou */
const SEAT = 0.46;
const caseGlass = new THREE.MeshBasicMaterial({ color: '#b3d2c9', transparent: true, opacity: .095, depthWrite: false });
caseGlass.userData.shared = true;

/** druh obsazenosti podle typu interiéru */
const OCC_KIND: Record<InteriorType, OccupancyKind> = {
  gym: 'office', boxing: 'office', shop: 'shop', pharmacy: 'shop', mall: 'shop', pub: 'pub', restaurant: 'restaurant', cafe: 'cafe', fast_food: 'fast_food',
  museum: 'museum', church: 'church', theatre: 'theatre', hotel: 'office', bank: 'office', 'klementinum-library': 'museum',
};
/** jednotná barva oblečení obsluhy (bez značek, jen barva) */
const UNIFORM: Record<InteriorType, number> = {
  gym: 0x385358, boxing: 0x923e42, pub: 0xf2f2ee, restaurant: 0xf2f2ee, cafe: 0x2a2a2e, fast_food: 0xb8322a, shop: 0x2f5f9a, pharmacy: 0xeef2f0, mall: 0x2f5f9a,
  museum: 0x3a3f4a, church: 0x2a2a2e, theatre: 0x5a1e26, hotel: 0x1e2638, bank: 0x1e2638, 'klementinum-library': 0x3a3f4a,
};

/** deterministický hash jména (výběr postav podle podniku) */
function hashName(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h | 0;
}

/** Pocket interiéry: vlastní scéna, exteriér stojí, při výstupu se obnoví pozice. */
export class Interiors {
  scene: THREE.Scene | null = null;
  private cityView: CityWindowView | null = null;
  private spots: Spot[] = [];
  private customLight?: BuiltInterior['updateLight'];
  private customUpdate?: BuiltInterior['update'];
  private customDispose?: BuiltInterior['dispose'];
  private readonly windowLights = new WeakMap<THREE.Scene, THREE.DirectionalLight>();
  private outside?: Promise<ExitPoint[]>;
  private exiting?: Promise<void>;
  private exitPos: InteriorExit & { door?: { x: number; z: number } } = { x: 0, z: 0, heading: 0 };
  private savedCollision: unknown = null;
  /** Interiér se připravuje, scéna ještě není nasazená. */
  private entering = false;
  /** Jsme v interiéru nebo se do něj právě vstupuje: další vstup by se odmítl. */
  get busy(): boolean { return !!this.scene || this.entering; }
  current: { type: InteriorType | string; name: string } | null = null;
  onDress?: () => void;
  onExercise?: (station: ExerciseStation, seconds: number) => void;
  private set: { spot: Spot; station: Station; beat: number; hits: number; last: number } | null = null;
  private boxingActors: BoxingActors | null = null;
  private bout: BoutState | null = null;
  private boutMove: BoxingMove = 'guard';
  private boxingTime = 0;
  private boutMoveUntil = 0;
  private pendingPlayerHit: { at: number; move: BoxingMove } | null = null;
  private pendingOpponentHit: { at: number; move: BoxingMove } | null = null;
  private pendingTrainingHit: { at: number; station: Station; seconds: number; equipment: BoxingEquipment | null; set: NonNullable<Interiors['set']>; finish: boolean } | null = null;
  private trainingFinishAt = 0;
  private trainerMove: BoxingMove = 'guard';
  private trainerMoveUntil = 0;
  private opponentMove: BoxingMove = 'guard';
  private opponentMoveUntil = 0;
  private opponentRetreat: { x: number; z: number; remaining: number } | null = null;
  private opponentOpen: 'head' | 'body' = 'head';
  private nextOpponentAttack = 2.6;
  private opponentAttackCount = 0;
  private wasFirstPerson = false;
  private boutWorkSeconds = 0;
  onSleep?: () => void;
  /** po úspěšném nákupu: krok Výletu a případné doplnění energie */
  onBuy: ((key: TKey) => void) | null = null;
  /** důvod, proč obsluha položku neprodá (zjevně opilému alkohol), nebo null */
  refuse: ((key: TKey) => TKey | null) | null = null;
  onChange: ((scene: THREE.Scene | null) => void) | null = null;
  /** vlastní interiéry podle typu (registrují je atrakce, např. 'zlata-ulicka') */
  readonly custom = new Map<string, InteriorBuilder>();
  /** postavy v interiérech (vlastní vykreslovač; Game ho nastaví, bez něj interiéry zůstanou prázdné) */
  crowd: InteriorCrowd | null = null;
  /** předkompilace programů právě připravovaného interiéru (měření a testy) */
  warming: Promise<unknown> | null = null;

  /** podrobné vybavení místností, jen v Ultra */
  readonly ultraRooms: UltraRooms;
  readonly municipal: MunicipalVisit;
  readonly performance: Performance;

  constructor(private ctx: GameCtx,
    private readonly loadMissionRoomsModule: () => Promise<MissionRoomsModule> = () => loadLate(() => import('./missionRooms'))) {
    this.municipal = new MunicipalVisit(ctx, this);
    this.ultraRooms = new UltraRooms(() => ctx.renderer ?? null, async (scene) => { await this.crowd?.warmup(scene, ctx.camera, []); });
    this.performance = new Performance(ctx, () => this.exit());
  }

  /** Current outdoor image in a lodging-room window, also exposed to browser checks. */
  get windowView(): CityWindowView | null { return this.cityView; }

  captureCityView(renderer: THREE.WebGLRenderer, city: THREE.Scene,
    prepare?: (camera: THREE.PerspectiveCamera) => () => void): boolean {
    return this.cityView?.capture(renderer, city, prepare) ?? false;
  }
  /** Zobrazí specializované dotykové tahy jen při lapách nebo sparingu; jinde zůstává běžné E/F. */
  get boxingControlsActive(): boolean { return this.current?.type === 'boxing' && (!!this.bout || this.set?.station === 'pads'); }

  private missionDoor: (() => void) | null = null;
  private missionRoomsModule: MissionRoomsModule | null = null;
  private missionRoomsPromise: Promise<MissionRoomsModule> | null = null;
  private missionRoomsRetryTimer: ReturnType<typeof setTimeout> | undefined;
  private missionRoomsFails = 0;

  /** Adaptér výjezdu zadá skutečné souřadnice vchodu. Při zrušení mise zavolá vrácenou funkci.
   * Odchod před splněním cíle dovolí návrat; starý callback nesmí dokončit další výjezd. */
  setMissionDoor(kind: MissionRoomKind, door: { x: number; z: number }, onObjective: () => void): () => void {
    const { x, z } = door;
    const clear = () => {
      if (this.missionDoor !== offer) return;
      this.missionDoor = null;
      this.clearMissionRoomsRetry();
    };
    const offer = () => {
      if (!this.ctx.canTravel) return;
      const p = this.ctx.player.pos, dist = Math.hypot(p.x-x,p.z-z);
      if (dist >= 2.2) return;
      const name = t(`missionRoom.${kind}`);
      const reachable = () => this.missionDoor === offer && this.ctx.canTravel
        && Math.hypot(this.ctx.player.pos.x - x, this.ctx.player.pos.z - z) < 2.2;
      // Na stejných dveřích už může být obecný vstup do podniku. Aktivní výjezd má přednost.
      this.ctx.offerInteraction({ key: 'KeyE', dist: dist - 2.2, label: t('places.enter', { name }), action: () => {
        if (!reachable()) return;
        if (this.missionRoomsModule) { this.enterMissionRoom(kind, name, x, z, offer, onObjective); return; }
        if (this.missionRoomsPromise) return;
        if (this.missionRoomsRetryTimer !== undefined) {
          this.ctx.hud.notify(t('ui.lateLoadFailed'), 'bad');
          return;
        }
        void this.loadMissionRooms().then(() => {
          if (reachable()) this.enterMissionRoom(kind, name, x, z, offer, onObjective);
        }, () => {
          if (this.missionDoor === offer) this.ctx.hud.notify(t('ui.lateLoadFailed'), 'bad');
        });
      } });
    };
    this.missionDoor = offer;
    return clear;
  }

  private enterMissionRoom(kind: MissionRoomKind, name: string, x: number, z: number,
    offer: () => void, onObjective: () => void): void {
    const module = this.missionRoomsModule;
    if (!module) return;
    this.enterWithBuilder(kind, name, x, z, 0, undefined, (_name, exit) => module.missionRooms(kind, () => { void exit(); }, () => {
      if (this.missionDoor === offer) { this.missionDoor = null; this.clearMissionRoomsRetry(); onObjective(); }
    }), undefined, () => this.missionDoor === offer);
  }

  /** Uvolní připravený interiér, který se po zrušení mise už nemá nasadit do scény. */
  private discardPrepared(built: BuiltInterior): void {
    if (built.ultra) this.ultraRooms.leave();
    built.dispose?.();
    built.cityView?.dispose();
    disposeInteriorScene(built.scene);
  }

  /** Místnosti mise jsou odložený modul: po výpadku rostoucí prodleva (retryDelay), úspěch se uloží. */
  private loadMissionRooms(): Promise<MissionRoomsModule> {
    if (this.missionRoomsModule) return Promise.resolve(this.missionRoomsModule);
    if (this.missionRoomsPromise) return this.missionRoomsPromise;
    let promise!: Promise<MissionRoomsModule>;
    promise = Promise.resolve().then(() => this.loadMissionRoomsModule()).then(module => {
      this.missionRoomsModule = module;
      this.missionRoomsFails = 0;
      this.clearMissionRoomsRetry();
      return module;
    }, error => {
      const delay = retryDelay(++this.missionRoomsFails);
      console.error(`Místnosti misí se nenačetly (další pokus za ${delay} ms):`, error);
      this.scheduleMissionRoomsRetry(delay);
      throw error;
    }).finally(() => {
      if (this.missionRoomsPromise === promise) this.missionRoomsPromise = null;
    });
    this.missionRoomsPromise = promise;
    return promise;
  }

  private scheduleMissionRoomsRetry(delay: number): void {
    if (!this.missionDoor || this.missionRoomsRetryTimer !== undefined) return;
    this.missionRoomsRetryTimer = setTimeout(() => {
      this.missionRoomsRetryTimer = undefined;
      if (!this.missionDoor || this.scene || this.missionRoomsModule) return;
      void this.loadMissionRooms().catch(() => {});
    }, delay);
  }

  private clearMissionRoomsRetry(): void {
    if (this.missionRoomsRetryTimer === undefined) return;
    clearTimeout(this.missionRoomsRetryTimer);
    this.missionRoomsRetryTimer = undefined;
  }

  /**
   * Vstup: scéna interiéru se postaví a její programy předkompilují během zatmívání (ve dvou úlohách mimo snímek
   * stisku klávesy), takže první snímek uvnitř nic nekompiluje. Scéna se zobrazí v polovině přechodu, nejdřív ale
   * po dokončení předkompilace (obrazovka mezitím zůstane černá).
   */
  enter(type: InteriorType | string, name: string, doorX: number, doorZ: number, seed: number, footprint?: readonly [number, number], arrival?: InteriorArrival): void {
    // Nepřerušitelná atrakce (např. let balónem) nesmí hráče přemístit do interiéru.
    if (this.ctx.player.mode === 'cutscene') return;
    this.enterWithBuilder(type, name, doorX, doorZ, seed, footprint, this.custom.get(type), arrival);
  }

  private enterWithBuilder(type: string, name: string, doorX: number, doorZ: number, seed: number,
    footprint?: readonly [number, number], builder?: InteriorBuilder, arrival?: InteriorArrival,
    canEnter?: () => boolean): void {
    // Vnořený ani souběžný vstup žádný volající nepotřebuje a příprava druhé místnosti by té první vzala
    // sdílené hosty a podrobné vybavení. Odmítá se proto dřív, než se cokoli postaví.
    if (this.scene || this.entering) return;
    this.entering = true;
    const ctx = this.ctx;
    let built: BuiltInterior | null = null;
    let preparing: Promise<BuiltInterior> | null = null;
    const prepare = (): Promise<BuiltInterior> => {
      if (built) return Promise.resolve(built);
      if (preparing) return preparing;
      preparing = Promise.resolve().then(() => builder
        ? builder(name, (to) => this.exit(to))
        : this.build(type === 'flat' ? 'hotel' : type as InteriorType, name, seed, footprint, type === 'flat'))
        .then(async (b) => {
          if (this.crowd && b.cast) {
            // jiné postavy každou hodinu, stejné při návratu ve stejné hodině
            const h = Math.floor(ctx.time.hours);
            const guests = this.crowd.populate(b.scene, b.cast, ctx.time.hours, (seed ^ Math.imul(h + 1, 0x9e3779b1) ^ hashName(name)) | 0);
            if (b.ultra) b.ultra.guests = guests;
          }
          if (b.ultra) updateWindowSky((ctx.time.hours - 6) * Math.PI / 12, 0);
          await this.ultraRooms.prepare(b.scene, b.ultra, windowLight(ctx.time.hours), windowTint);
          built = b;
          return b;
        });
      return preparing;
    };
    // příprava ve dvou úlohách mimo snímek stisku klávesy; scéna se zobrazí, až jsou programy hotové
    const ready = Promise.resolve().then(async () => {
      const b = await prepare();
      if (canEnter && !canEnter()) return;
      if (!this.crowd || this.scene === b.scene) return;
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      const w = this.crowd.warmup(b.scene, ctx.camera, [ctx.player.avatar.root]);
      this.warming = w;
      await w.catch(() => {});
    }).catch(() => {});
    ctx.fade(async () => {
      const prepared = await prepare().catch(() => {
        ctx.hud.notify(t('ui.lateLoadFailed'), 'bad');
        return null;
      });
      this.entering = false;
      if (!prepared) return;
      // Mise mohla skončit během stahování nebo zatmívání: scénu nesmíme nasadit.
      if (canEnter && !canEnter()) { this.discardPrepared(prepared); return; }
      const { scene, collision, spots, spawn, updateLight, cityView } = prepared;
      const from = arrival?.visit && bindOpeningVisit(scene, arrival.visit);
      this.exitPos = from ? { ...from, door: { x: doorX, z: doorZ } }
        : { x: doorX, z: doorZ, heading: arrival?.exitHeading ?? ctx.player.heading + Math.PI };
      const at = arrival?.resume ?? spawn;
      const heading = arrival?.resume?.heading ?? Math.PI;
      this.cityView = cityView ?? null;
      if (type === 'boxing') {
        const mirror = scene.getObjectByName('boxing:mirrors');
        if (mirror instanceof THREE.Mesh && mirror.material instanceof THREE.MeshBasicMaterial) {
          const target = new THREE.WebGLRenderTarget(384, 256);
          const camera = new THREE.PerspectiveCamera(65, 1.5, 0.1, 30);
          camera.position.set(-4.65, 1.58, 0.1);
          camera.lookAt(1, 1.1, 0.1);
          mirror.visible = false;
          const previous = ctx.renderer.getRenderTarget();
          try {
            ctx.renderer.setRenderTarget(target);
            ctx.renderer.render(scene, camera);
          } finally {
            ctx.renderer.setRenderTarget(previous);
            mirror.visible = true;
          }
          const material = mirror.material;
          material.color.set('#ffffff');
          material.map = target.texture;
          material.needsUpdate = true;
          const dispose = prepared.dispose;
          // Materiál zrcadla uvolní disposeInteriorScene při odchodu; cílový render target je jeho vlastní.
          prepared.dispose = () => { dispose?.(); target.dispose(); };
        }
      }
      if (cityView) {
        const viewAt: CityViewPosition = arrival?.cityView ?? (arrival?.visit ? {
          x: arrival.visit.from.x, z: arrival.visit.from.z, y: arrival.visit.from.heightHint ?? ctx.player.pos.y, heading: arrival.visit.from.heading,
        } : { x: doorX, z: doorZ, y: ctx.player.pos.y, heading: ctx.player.heading });
        const streetY = ctx.terrain?.heightAt(viewAt.x, viewAt.z) ?? viewAt.y;
        cityView.locate({ ...viewAt, y: streetY + 2.8 + (viewAt.lift ?? 0) });
      }
      this.customLight = updateLight;
      this.scene = scene;
      // východy se vybírají podle kolizí: nejdřív postavit památku, která u dveří čeká ve frontě
      if (from) ctx.world?.prepareSite?.(doorX, doorZ);
      this.outside = from && typeof ctx.world?.tilesNear === 'function'
        ? prepareExits(doorExits(ctx.collision, ctx.world, { x: doorX, z: doorZ }, from), () => this.scene === scene)
        : undefined;
      this.spots = spots;
      this.customUpdate = prepared.update;
      this.customDispose = prepared.dispose;
      this.current = { type, name };
      this.boxingActors = prepared.boxingActors ?? null;
      this.bout = null;
      this.boutMove = 'guard';
      this.boutMoveUntil = 0;
      this.pendingPlayerHit = this.pendingOpponentHit = this.pendingTrainingHit = null;
      this.nextOpponentAttack = 2.6;
      this.opponentAttackCount = 0;
      this.boutWorkSeconds = 0;
      this.set = null;
      this.savedCollision = ctx.player.collision;
      ctx.player.collision = collision as never;
      ctx.rig.collision = collision;
      scene.add(ctx.player.avatar.root);
      ctx.player.avatar.snapPose();
      ctx.player.mode = 'foot';
      ctx.player.pos.set(at.x, 0, at.z);
      ctx.player.heading = heading;
      ctx.player.sync();
      ctx.rig.yaw = heading;
      ctx.rig.setMode(4, 1.6, false);
      ctx.rig.target.copy(ctx.player.pos);
      ctx.rig.snap();
      ctx.hud.notify(`${name}`, 'info', 2500);
      this.onChange?.(scene);
      arrival?.afterEnter?.(scene);
    }, ready).catch(error => {
      this.entering = false;
      console.error('Příprava interiéru selhala', error);
    });
  }

  /**
   * Obecné místnosti sdílejí materiál i skladbu světel; stačí připravit programy jedné z nich.
   */
  async prewarm(camera: THREE.Camera): Promise<void> {
    const crowd = this.crowd;
    if (!crowd) return;
    const b = this.build('pub', '', 1);
    await crowd.warmup(b.scene, camera, [this.ctx.player.avatar.root, crowd.people.mesh]);
    disposeInteriorScene(b.scene);
  }

  /** výstup ven; `to` = jiné místo než dveře, kterými hráč vešel (např. druhý východ terminálu) */
  exit(to?: InteriorExit): Promise<void> {
    return this.leave(to, true);
  }

  /** Přesun do jiného interiéru naváže na případný běžící odchod a nečeká na provoz před dveřmi. */
  async exitForTransfer(): Promise<void> {
    const scene = this.scene;
    if (this.exiting) await this.exiting;
    if (this.scene === scene) await this.leave(undefined, false);
  }

  private leave(to: InteriorExit | undefined, waitForDoor: boolean): Promise<void> {
    if (this.exiting) return this.exiting;
    if (!this.scene) return Promise.resolve();
    const ctx = this.ctx;
    const { heading } = to ?? this.exitPos;
    const entry = this.exitPos;
    this.exiting = ctx.fade(async () => {
      if (!this.scene) return;
      // za návštěvy mohla zůstat ve frontě památka u cíle: místo se vybírá až s jejími kolizemi
      const goal = to ?? entry.door ?? entry;
      ctx.world?.prepareSite?.(goal.x, goal.z);
      let at = to;
      if (waitForDoor && !at && this.outside && entry.door && entry.heightHint !== undefined) {
        const from = { ...entry, heightHint: entry.heightHint };
        const door = entry.door;
        const points = await this.outside;
        const chosen = await availableExit(points, p => clearExit(ctx.collision, from, p) &&
          !occupiedExit(p, ctx.parking?.cameraObstaclesNear(p.x, p.z, 1, true) ?? []) &&
          !occupiedExit(p, ctx.rig.cameraObstacles?.(p.x, p.z, 1) ?? []),
          dt => ctx.advanceDoorTraffic?.(dt, door));
        if (!chosen) {
          ctx.hud.notify(t('veh.noExit'), 'info');
          const scene = this.scene;
          this.outside = prepareExits(doorExits(ctx.collision, ctx.world, entry.door, from), () => this.scene === scene);
          return;
        }
        at = { ...chosen, heading: chosen.heading ?? heading };
      }
      this.outside = undefined;
      ctx.player.collision = this.savedCollision as never;
      ctx.rig.collision = this.savedCollision as never;
      ctx.scene.add(ctx.player.avatar.root);
      // postavy interiéru: uvolnit, mesh vykreslovače ze scény (sdílený, uvolní ho jen vlastník)
      this.crowd?.clear();
      this.customDispose?.();
      this.customDispose = undefined;
      this.customUpdate = undefined;
      if (this.bout) ctx.rig.firstPerson = this.wasFirstPerson;
      if (this.performance.active) {
        this.performance.clear();
        ctx.player.mode = 'foot';
        ctx.player.avatar.animate(1, 0, 'ground');
        ctx.rig.firstPerson = false;
        ctx.rig.pitch = .25;
      }
      this.cityView?.dispose();
      this.cityView = null;
      this.ultraRooms.leave();
      // sdílené geometrie a materiály (userData.shared, např. vykreslovač postav) uvolňuje jen jejich vlastník
      disposeInteriorScene(this.scene);
      this.set = null;
      this.bout = null;
      this.boutWorkSeconds = 0;
      // Rozdané údery a doznívající série nesmí doběhnout při další návštěvě.
      this.pendingPlayerHit = this.pendingOpponentHit = this.pendingTrainingHit = null;
      this.trainingFinishAt = 0;
      if (this.boxingActors) {
        ctx.player.avatar.setBoxingGloves(null);
        ctx.player.avatar.setBoxingHeadguard(null);
      }
      this.boxingActors = null;
      this.scene = null;
      this.spots = [];
      this.customLight = undefined;
      this.current = null;
      this.warming = null;
      // Za návštěvy mohla přibýt překážka (zahrádka). Nejprve lokální korekce jako při chůzi;
      // teprve když výsledek zůstane v kolizi, najde se blízké volné místo na stejné vrstvě.
      // Výslovný cíl má přednost.
      const exit = at ?? streetExitSpot(ctx.collision, entry, ctx.world, entry.door);
      ctx.player.spawn(exit.x, exit.z, at?.heading ?? heading, exit.heightHint);
      ctx.rig.setMode(6, 1.7, false);
      ctx.rig.target.copy(ctx.player.pos);
      ctx.rig.snap();
      this.onChange?.(null);
    }).finally(() => {
      this.exiting = undefined;
    });
    return this.exiting;
  }

  update(cloud = 0, elevation = (this.ctx.time.hours - 6) * Math.PI / 12, dt = 0): void {
    if (!this.scene) { this.missionDoor?.(); return; }
    if (!this.ctx.input.uiOpen && !document.hidden && Number.isFinite(dt) && dt > 0) this.boxingTime += dt * 1000;
    this.resolveBoxingHits();
    this.finishTraining();
    this.customLight?.(cloud, elevation);
    this.customUpdate?.(dt);
    if (this.boxingActors) {
      this.boxingActors.trainer.animateBoxing(dt, this.boxingTime < this.trainerMoveUntil ? this.trainerMove : 'guard');
      this.boxingActors.trainee.animateBoxing(dt, 'guard');
      this.boxingActors.opponent.animateBoxing(dt, this.boxingTime < this.opponentMoveUntil ? this.opponentMove : this.opponentOpen === 'head' ? 'guardBody' : 'guard');
      if (this.bout && (this.bout.remaining > SPAR.roundSeconds - 1 || this.bout.remaining < 1))
        this.boxingActors.referee.animateBoxing(dt, 'refereeSignal');
      else this.boxingActors.referee.animate(dt, 0, 'ground');
    }
    if (this.bout && !this.ctx.input.uiOpen && !document.hidden) this.updateBout(dt);
    if (this.performance.active) { this.performance.update(this.scene, dt); return; }
    const daylight = this.windowLights.get(this.scene);
    if (daylight) {
      daylight.intensity = .84 * windowLight(this.ctx.time.hours, cloud);
      updateWindowSky(elevation, cloud);
      this.ultraRooms.update(daylight.intensity / .84, windowTint);
    } else if (this.ultraRooms.present) {
      updateWindowSky(elevation, cloud);
      this.ultraRooms.update(windowLight(this.ctx.time.hours, cloud), windowTint);
    }
    if (this.current?.type === 'church') {
      roomLight.value.z = Math.max(0, Math.sin(elevation));
      roomLight.value.w = 1 - cloud;
    }
    const p = this.ctx.player.pos;
    if (this.set && (document.hidden || this.ctx.input.uiOpen || this.ctx.player.godMode ||
        Math.hypot(p.x-this.set.spot.x,p.z-this.set.spot.z) >= 2.2 || this.boxingTime-this.set.last > 3500)) {
      if (this.current?.type === 'boxing') this.ctx.player.avatar.setBoxingGloves(null);
      this.set = null;
    }
    if (this.current?.type === 'boxing' && (this.set?.station === 'bag' || this.set?.station === 'pads')) {
      this.ctx.player.avatar.animateBoxing(dt, this.boxingTime < this.boutMoveUntil ? this.boutMove : 'guard');
    }
    if (this.set?.station === 'pads') {
      this.ctx.offerInteraction({ key:'KeyF', dist:Math.hypot(p.x-this.set.spot.x,p.z-this.set.spot.z),
        label:typeof this.set.spot.label === 'function' ? this.set.spot.label() : this.set.spot.label,
        action:() => this.exerciseMove(this.set?.spot, 'cross') });
      if (this.ctx.input.pressed('KeyJ')) this.exerciseMove(this.set.spot, 'hook');
      if (this.ctx.input.pressed('KeyK')) this.exerciseMove(this.set.spot, 'uppercut');
    }
    if (this.bout?.phase === 'round' && this.boxingActors) {
      const opponent = this.boxingActors.opponent.root.position;
      const distance = Math.hypot(opponent.x-p.x, opponent.z-p.z);
      const label = t('boxing.control', { ...helpKeys(this.ctx.input.bindings), round:this.bout.round, time:Math.ceil(this.bout.remaining),
        score:`${this.bout.playerPoints}:${this.bout.opponentPoints}`, target:t(`boxing.zone.${this.opponentOpen}`) });
      if (distance < 3.4) {
        this.ctx.offerInteraction({ key:'KeyE', dist:distance, label:`${label} · ${t('boxing.move.jab')}`, action:() => this.performPunch('jab') });
        this.ctx.offerInteraction({ key:'KeyF', dist:distance, label:`${label} · ${t('boxing.move.cross')}`, action:() => this.performPunch('cross') });
        if (this.ctx.input.pressed('KeyJ')) this.performPunch('hook');
        if (this.ctx.input.pressed('KeyK')) this.performPunch('uppercut');
        const held: BoxingMove = this.ctx.input.isDown('KeyG') ? 'guard'
          : this.ctx.input.isDown('KeyQ') || Math.abs(this.ctx.input.axis('KeyA','KeyD')) > .25 ? 'slip'
            : Math.abs(this.ctx.input.axis('KeyS','KeyW')) > .25 ? 'footwork' : 'guard';
        const move = this.boxingTime < this.boutMoveUntil ? this.boutMove : held;
        this.ctx.player.avatar.animateBoxing(dt, move);
      }
    } else if (this.bout?.phase === 'rest' && this.boxingActors) {
      const opponent = this.boxingActors.opponent.root.position;
      const distance = Math.hypot(opponent.x-p.x, opponent.z-p.z);
      if (distance < 3.4) this.ctx.offerInteraction({ key:'KeyE', dist:distance,
        label:t('boxing.break',{round:this.bout.round,time:Math.ceil(this.bout.remaining),score:`${this.bout.playerPoints}:${this.bout.opponentPoints}`}), action:() => {} });
    }
    for (const s of this.spots) {
      if (this.bout && !(s.x === 0 && s.z > 5)) continue;
      const d = Math.hypot(s.x - p.x, s.z - p.z);
      if (d < (s.radius ?? 2.2) && (!s.available || s.available())) this.ctx.offerInteraction({ key: s.key ?? 'KeyE', label: typeof s.label === 'function' ? s.label() : s.label, dist: d, action: s.action });
    }
  }

  private finishTraining(): void {
    if (!this.trainingFinishAt || this.boxingTime < this.trainingFinishAt) return;
    if (this.set) {
      this.ctx.hud.notify(t('gym.result', { hits: this.set.hits }), this.set.hits >= 5 ? 'good' : 'info');
      if (this.current?.type === 'boxing') this.ctx.player.avatar.setBoxingGloves(null);
      this.set = null;
    }
    this.trainingFinishAt = 0;
  }

  private updateBout(dt: number): void {
    const state = this.bout, actors = this.boxingActors;
    if (!state || !actors || !Number.isFinite(dt) || dt <= 0) return;
    const next = advanceBout(state, dt);
    if (state.phase === 'round' && next.phase !== 'round' && this.boxingTime < Math.max(this.boutMoveUntil, this.pendingOpponentHit ? this.opponentMoveUntil : 0)) return;
    const p = this.ctx.player, level = fitnessLevel(p.skills.fitness);
    if (state.phase === 'round') {
      p.stamina = Math.max(0, p.stamina - dt * .00045 / (1 + (level - 1) / 9));
      const input = this.ctx.input;
      if (input.isDown('KeyG') || input.isDown('KeyQ') || Math.abs(input.axis('KeyA','KeyD')) > .25 || Math.abs(input.axis('KeyS','KeyW')) > .25
        || input.pressed('KeyE') || input.pressed('KeyF') || input.pressed('KeyJ') || input.pressed('KeyK')) this.recordBoutExercise(dt);
    }
    if (next.phase !== state.phase || next.round !== state.round) {
      this.ctx.audio.boxingGong();
      if (next.phase === 'rest') {
        p.pos.set(-1.7, 0.5, -0.65);
        actors.opponent.root.position.set(1.7, 0.5, -4.05);
        p.sync();
      }
      if (next.phase === 'rest') this.ctx.hud.notify(t('boxing.rest', { round:state.round }), 'info', 4000);
      else if (next.phase === 'round') this.ctx.hud.notify(t('boxing.round', { round:next.round }), 'info', 2500);
      else {
        const result = boutResult(next);
        this.ctx.hud.notify(t(`boxing.result.${result}`, { player:next.playerPoints, opponent:next.opponentPoints }), result === 'win' ? 'good' : 'info', 7000);
        p.avatar.setBoxingGloves(null); p.avatar.setBoxingHeadguard(null);
        p.avatar.root.position.y = p.pos.y;
        this.ctx.rig.firstPerson = this.wasFirstPerson;
        this.bout = null;
        return;
      }
    }
    this.bout = next;
    if (next.phase === 'round') {
      const opponent = actors.opponent.root;
      if (this.opponentRetreat) {
        const retreat = this.opponentRetreat, elapsed = Math.min(dt, retreat.remaining);
        opponent.position.x = Math.max(-2.05, Math.min(2.05, opponent.position.x + retreat.x * elapsed / .15));
        opponent.position.z = Math.max(-4.4, Math.min(-.3, opponent.position.z + retreat.z * elapsed / .15));
        retreat.remaining -= elapsed;
        if (retreat.remaining <= 0) this.opponentRetreat = null;
      }
      const dx = p.pos.x - opponent.position.x, dz = p.pos.z - opponent.position.z;
      const distance = Math.hypot(dx, dz) || 1;
      p.pos.x = Math.max(-2.05, Math.min(2.05, p.pos.x));
      p.pos.z = Math.max(-4.4, Math.min(-0.3, p.pos.z));
      if (distance < 0.7) {
        p.pos.x = Math.max(-2.05, Math.min(2.05, opponent.position.x + dx / distance * 0.7));
        p.pos.z = Math.max(-4.4, Math.min(-0.3, opponent.position.z + dz / distance * 0.7));
      }
      const towardX = dx / distance, towardZ = dz / distance;
      const desired = distance > 1.4 ? Math.min(distance - 1.3, dt * 0.8)
        : distance < 1 ? -Math.min(1.1 - distance, dt * 0.8) : 0;
      const circle = Math.sin(next.elapsed * 0.7) * dt * 0.35;
      opponent.position.x = Math.max(-2.05, Math.min(2.05, opponent.position.x + towardX * desired - towardZ * circle));
      opponent.position.z = Math.max(-4.4, Math.min(-0.3, opponent.position.z + towardZ * desired + towardX * circle));
      opponent.rotation.y = Math.atan2(p.pos.x - opponent.position.x, p.pos.z - opponent.position.z);
      const referee = actors.referee.root;
      const side = Math.atan2(p.pos.x - opponent.position.x, p.pos.z - opponent.position.z) + Math.PI * 0.75;
      referee.position.x = Math.max(-2.05, Math.min(2.05, (p.pos.x + opponent.position.x) / 2 + Math.sin(side) * 2.2));
      referee.position.z = Math.max(-4.4, Math.min(-0.3, (p.pos.z + opponent.position.z) / 2 + Math.cos(side) * 2.2));
      referee.rotation.y = Math.atan2(p.pos.x - referee.position.x, p.pos.z - referee.position.z);
      const approaching = next.elapsed >= this.nextOpponentAttack - 0.45;
      if (approaching && next.elapsed < this.nextOpponentAttack) {
        this.opponentMove = 'footwork';
        this.opponentMoveUntil = this.boxingTime + 450;
      }
      if (next.elapsed >= this.nextOpponentAttack) {
        const move = (['jab', 'hook', 'uppercut'] as const)[this.opponentAttackCount % 3];
        if (this.boxingTime < this.opponentMoveUntil && ['jab', 'cross', 'hook', 'uppercut'].includes(this.opponentMove)) return;
        this.pendingOpponentHit = { at: this.boxingTime + BOXING_PUNCH_SECONDS * 500, move };
        this.opponentMove = move;
        actors.opponent.animateBoxing(0, 'guard');
        actors.opponent.animateBoxing(0, move);
        this.opponentMoveUntil = this.boxingTime + BOXING_PUNCH_SECONDS * 1000;
        this.opponentAttackCount++;
        this.opponentOpen = this.opponentOpen === 'head' ? 'body' : 'head';
        this.nextOpponentAttack = next.elapsed + 2.1 + (this.opponentAttackCount % 3) * 0.45;
      }
    }
  }

  private exerciseMove(spot: Spot | undefined, move: BoxingMove): void {
    if (!spot) return;
    this.trainingMove(spot, 'pads', move);
  }

  private trainingMove(spot: Spot, station: Station, move: BoxingMove, equipment: BoxingEquipment | null = null): void {
    if (this.ctx.player.godMode) { this.ctx.hud.notify(t('gym.disabled')); return; }
    const now = this.boxingTime, set = this.set;
    if (!set || set.spot !== spot) {
      if (move !== 'jab') return;
      this.set = { spot, station, beat:0, hits:0, last:now };
      if (this.current?.type === 'boxing') this.ctx.player.avatar.setBoxingGloves('#a83d36');
      return;
    }
    if (now < this.boutMoveUntil) return;
    const seconds = (now-set.last)/1000;
    const expected = station === 'pads' ? padMove(set.beat) : move;
    if (onBeat(seconds,interval(station,set.beat)) && move === expected) {
      this.pendingTrainingHit = { at: now + BOXING_PUNCH_SECONDS * 500, station, seconds, equipment, set, finish: set.beat + 1 >= 8 };
      if (station === 'pads') {
        this.trainerMove = move; this.trainerMoveUntil = now + BOXING_PUNCH_SECONDS * 1000;
        this.boxingActors?.trainer.animateBoxing(0, 'guard');
        this.boxingActors?.trainer.animateBoxing(0, move);
      }
      this.boutMove = move; this.boutMoveUntil = now + BOXING_PUNCH_SECONDS * 1000;
      this.ctx.player.avatar.animateBoxing(0, 'guard');
      this.ctx.player.avatar.animateBoxing(0, move);
    }
    set.last = now;
    if (++set.beat >= 8 && !this.pendingTrainingHit) {
      this.ctx.hud.notify(t('gym.result',{hits:set.hits}), set.hits >= 5 ? 'good' : 'info');
      if (this.current?.type === 'boxing') this.ctx.player.avatar.setBoxingGloves(null);
      this.set = null;
    }
  }

  private startBout(): void {
    const actors = this.boxingActors;
    if (!actors || this.current?.type !== 'boxing' || this.ctx.player.godMode || this.bout) return;
    this.set = null;
    this.bout = newBout();
    this.nextOpponentAttack = 2.6;
    this.opponentAttackCount = 0;
    this.opponentOpen = 'head';
    this.boutWorkSeconds = 0;
    this.opponentMove = 'guard'; this.opponentMoveUntil = 0;
    this.opponentRetreat = null;
    const p = this.ctx.player;
    this.wasFirstPerson = this.ctx.rig.firstPerson;
    this.ctx.rig.firstPerson = false;
    p.pos.set(0,.5,-2.35); p.heading = 0; p.sync(); p.avatar.root.position.y = .5;
    actors.opponent.root.position.set(0,.5,-1.42); actors.opponent.root.rotation.y = Math.PI;
    p.avatar.setBoxingGloves('#a83d36'); p.avatar.setBoxingHeadguard('#a83d36');
    actors.opponent.setBoxingGloves('#244f79'); actors.opponent.setBoxingHeadguard('#244f79');
    this.ctx.rig.target.copy(p.pos); this.ctx.rig.followYaw = p.heading;
    this.ctx.audio.boxingGong();
    this.ctx.hud.notify(t('boxing.round',{round:1}), 'info', 2500);
  }

  private performPunch(move: BoxingMove): void {
    const state = this.bout, actors = this.boxingActors;
    if (!state || state.phase !== 'round' || !actors || !['jab','cross','hook','uppercut'].includes(move)) return;
    if (this.boxingTime < this.boutMoveUntil) return;
    this.boutMove = move;
    this.boutMoveUntil = this.boxingTime + BOXING_PUNCH_SECONDS * 1000;
    this.pendingPlayerHit = { at: this.boxingTime + BOXING_PUNCH_SECONDS * 500, move };
    this.ctx.player.avatar.animateBoxing(0, 'guard');
    this.ctx.player.avatar.animateBoxing(0, move);
    this.recordBoutExercise(.5);
  }

  private resolveBoxingHits(): void {
    const training = this.pendingTrainingHit;
    if (training && this.boxingTime >= training.at) {
      this.pendingTrainingHit = null;
      training.set.hits++;
      this.onExercise?.(training.station, training.seconds);
      this.ctx.audio.boxingHit(training.station === 'pads');
      if (training.station === 'bag') training.equipment?.hitBag(bagImpact(training.seconds, fitnessLevel(this.ctx.player.skills.strength)));
      if (training.finish && this.set === training.set) {
        this.trainingFinishAt = this.boutMoveUntil;
      }
    }
    const state = this.bout, actors = this.boxingActors;
    if (!state || state.phase !== 'round' || !actors) {
      this.pendingPlayerHit = this.pendingOpponentHit = null;
      return;
    }
    const p = this.ctx.player, opponent = actors.opponent.root.position;
    const playerHit = this.pendingPlayerHit;
    if (playerHit && this.boxingTime >= playerHit.at) {
      this.pendingPlayerHit = null;
      const dx = opponent.x - p.pos.x, dz = opponent.z - p.pos.z, distance = Math.hypot(dx, dz);
      const facing = distance > 1e-5 ? (dx * Math.sin(p.heading) + dz * Math.cos(p.heading)) / distance : 0;
      const zone = playerHit.move === 'uppercut' ? 'body' : 'head';
      const points = cleanHitPoints(playerHit.move, zone, this.opponentOpen, distance, facing, fitnessLevel(p.skills.boxing));
      if (points) {
        this.bout = { ...this.bout!, playerPoints: this.bout!.playerPoints + points, clean: this.bout!.clean + 1 };
        const length = distance || 1;
        this.opponentRetreat = { x: dx / length * .25, z: dz / length * .25, remaining: .15 };
        this.opponentMove = 'slip';
        this.pendingOpponentHit = null;
        this.opponentMoveUntil = this.boxingTime + 220;
        p.stamina = Math.max(0, p.stamina - .008);
      }
      this.ctx.audio.boxingHit(!points);
    }
    const opponentHit = this.pendingOpponentHit;
    if (opponentHit && this.boxingTime >= opponentHit.at) {
      this.pendingOpponentHit = null;
      const input = this.ctx.input;
      const guard = input.isDown('KeyG') ? 'guard' : input.isDown('KeyQ') || Math.abs(input.axis('KeyA','KeyD')) > .25 ? 'slip' : Math.abs(input.axis('KeyS','KeyW')) > .25 ? 'footwork' : 'jab';
      const distance = Math.hypot(opponent.x - p.pos.x, opponent.z - p.pos.z);
      const stopped = defends(guard, opponentHit.move === 'uppercut' ? 'body' : 'head', distance);
      if (distance <= 1.4) {
        this.bout = { ...this.bout!, defended: this.bout!.defended + Number(stopped), opponentPoints: this.bout!.opponentPoints + Number(!stopped) };
        this.ctx.audio.boxingHit(stopped);
      }
    }
  }

  private recordBoutExercise(seconds: number): void {
    if (!Number.isFinite(seconds) || seconds <= 0) return;
    this.boutWorkSeconds += seconds;
    const whole = Math.floor(this.boutWorkSeconds);
    if (whole > 0) {
      this.boutWorkSeconds -= whole;
      this.onExercise?.('sparring', whole);
    }
  }

  private build(type: InteriorType, name: string, seed: number, footprint?: readonly [number, number], flat = false) {
    const rnd = mulberry32(seed);
    const scene = new THREE.Scene();
    const big = type === 'church' || type === 'museum' || type === 'theatre' || type === 'mall';
    const { W, D, tables } = flat ? { W: 5, D: 6, tables: [] } : roomPlan(type, seed, footprint);
    const H = type === 'church' ? 22 : big ? 9 : 3.6;
    const room: Box = { x0: -W / 2, z0: -D / 2, x1: W / 2, z1: D / 2 };
    const boxes: Box[] = [];
    const spots: Spot[] = [];
    const wallCol = type === 'church' ? '#cfc6b4' : type === 'pub' ? '#7a5a3c' : type === 'museum' ? '#e9e4da' : ['#efe6d2', '#dde6e8', '#f3ead8', '#e6dccb'][Math.floor(rnd() * 4)];
    const replaced: THREE.Object3D[] = [];
    let exhibits: RoomInfo['exhibits'];
    const furn: THREE.BufferGeometry[] = [];
    const fbox = (w: number, h: number, d: number, x: number, y: number, z: number, c: string, ry = 0) =>
      furn.push(part(new THREE.BoxGeometry(w, h, d), { color: c, pos: [x, y, z], rot: [0, ry, 0] }));
    const plane = (w: number, h: number, x: number, y: number, z: number, rx: number, ry: number, color: string, surface = 1) =>
      furn.push(part(new THREE.PlaneGeometry(w, h), { pos: [x,y,z], rot: [rx,ry,0], color, extra:{surface:[surface]} }));
    if (type !== 'church') plane(W,D,0,H,0,Math.PI/2,0,'#e9dfcd');
    plane(W,H,0,H/2,-D/2,0,0,wallCol);
    plane(W,H,0,H/2,D/2,0,Math.PI,wallCol);
    plane(D,H,-W/2,H/2,0,0,Math.PI/2,wallCol);
    plane(D,H,W/2,H/2,0,0,-Math.PI/2,wallCol);
    const wood = ['pub','restaurant','theatre','hotel'].includes(type);
    plane(W,D,0,0,0,-Math.PI/2,0,wood ? '#96765c' : '#bdb5a3', wood ? 2 : type === 'church' ? 4 : 3);
    const panes: THREE.BufferGeometry[] = [];
    const church = type === 'church';
    finishRoom(fbox,type,W,D,H,(w,h,d,x,y,z,c) => panes.push(church ? lancet(x,y,z,d,h)
      : part(new THREE.BoxGeometry(w,h,d), { color: c, pos:[x,y,z] })));
    const glass = church ? stainedGlass : windowMaterial;
    const windows = new THREE.Mesh(mergeParts(panes), glass);
    if (church) windows.onBeforeRender = () => glass.color.setScalar(.055 + daylight.intensity);
    scene.add(windows);
    if (!flat) backBar(fbox,type,W,D);
    const roomLights = new THREE.HemisphereLight('#ffe3bf','#baa28e',1.45);
    scene.add(roomLights);
    const daylight = new THREE.DirectionalLight('#e4efff', .84 * windowLight(this.ctx.time.hours));
    daylight.position.set(-5,4,1);
    scene.add(daylight);
    this.windowLights.set(scene, daylight);
    scene.background = new THREE.Color('#1a1714');
    /** stůl: deska ve výšce 0,75 m na podnoži (kolena sedících pod deskou) */
    const table = (w: number, d: number, x: number, z: number, c: string) => {
      fbox(w, 0.05, d, x, 0.75, z, c);
      if (w > 1.4) for (const k of [-1, 1]) fbox(0.08, 0.72, d * 0.7, x + k * (w / 2 - 0.25), 0.36, z, c);
      else { fbox(0.1, 0.72, 0.1, x, 0.36, z, c); fbox(0.45, 0.04, 0.45, x, 0.02, z, c); }
    };
    /** sedadlo s horní plochou ve výšce SEAT; `h` = natočení sedícího (opěradlo za ním) */
    const chair = (x: number, z: number, h: number, c: string, back = true) => {
      const fx = Math.sin(h), fz = Math.cos(h);
      fbox(0.42, 0.05, 0.42, x, SEAT - 0.025, z, c, h);
      for (const dx of [-.16,.16]) for (const dz of [-.16,.16])
        fbox(.055,SEAT-.05,.055,x+dx,(SEAT-.05)/2,z+dz,c,h);
      if (back) fbox(0.42, 0.45, 0.05, x - fx * 0.19, SEAT + 0.22, z - fz * 0.19, c, h);
    };
    /** lavice délky `w` podél osy x; sedící hledí ve směru `h` (0 = +z), opěradlo za nimi */
    const bench = (w: number, x: number, z: number, h: number, c: string, back = true) => {
      const fz = Math.cos(h);
      fbox(w, 0.05, 0.4, x, SEAT - 0.025, z, c);
      for (const side of [-1,1]) {
        fbox(.12, SEAT-.05, .37, x+side*(w/2-.15), (SEAT-.05)/2, z, c);
        if (back) fbox(.09, .59, .08, x+side*(w/2-.15), SEAT+.19, z-fz*.2, c);
      }
      if (back) fbox(w, 0.5, 0.06, x, SEAT + 0.25, z - fz * 0.22, c);
    };
    const cast: InteriorCast = { kind: OCC_KIND[type], staff: [], seats: [], stands: [], routes: [], uniform: UNIFORM[type] };
    const seat = (x: number, z: number, heading: number): void => { cast.seats.push({ x, z, heading, top: SEAT } satisfies CastSeat); };
    const stand = (x: number, z: number, heading: number): void => { cast.stands.push({ x, z, heading } satisfies CastSpot); };
    /** obsluha za pultem (pult ve výšce z, obsluha na straně −z, hledí na +z) */
    const staffAt = (x: number, z: number, heading = 0): void => { cast.staff.push({ x, z, heading }); };
    const box = (w: number, h: number, d: number, x: number, z: number, c: string, y = 0, solid = true) => {
      fbox(w,h,d,x,y+h/2,z,c);
      if (solid) boxes.push({ x0: x - w / 2, z0: z - d / 2, x1: x + w / 2, z1: z + d / 2 });
    };
    // dveře (výstup) na jižní stěně (+z)
    box(1.6, 2.4, 0.1, 0, D / 2 - 0.05, '#4a3020', 0, false);
    fbox(.16,.045,.12,.58,1,D/2-.15,'#baa373');
    spots.push({ x: 0, z: D / 2 - 1, label: () => t('interior.leave'), action: () => { if (this.scene === scene) void this.exit(); } });
    const e = this.ctx.economy;
    // položky nabídky jsou klíče slovníku, překládají se až při zobrazení
    const buy = (key: TKey, price: number, then?: () => void) => () => {
      if (!canUseOpenInterior(this.ctx, this, scene)) return;
      const label = t(key);
      const refused = this.refuse?.(key);
      if (refused) { this.ctx.hud.notify(t(refused), 'bad'); return; }
      if (!e.spend(price, label)) { this.ctx.hud.notify(t('places.noMoney'), 'bad'); return; }
      this.ctx.audio.coin();
      this.ctx.hud.notify(t('interior.bought', { label, price: formatKc(price) }), 'good');
      then?.();
      this.onBuy?.(key);
    };
    type CounterItem = { label: TKey; price: number; then?: () => void } | { label: TKey; action: () => void; caption?: string };
    const counter = (z: number, label: TKey, menu: CounterItem[] | (() => { items: CounterItem[]; body: string })) => {
      box(W * 0.5, 1.05, 0.8, 0, z, type === 'pub' ? '#3d2716' : '#6b5a48');
      dressCounter(fbox,type,W,z);
      spots.push({
        x: 0, z: z + 1.2, label: () => t(label),
        action: () => {
          const { items, body } = typeof menu === 'function' ? menu() : { items: menu, body: t('interior.whatWillYouHave', { name }) };
          this.ctx.hud.dialog(interiorName(type), body, items.map(m => 'action' in m
            ? { label: m.caption ?? t(m.label), action: () => { if (canUseOpenInterior(this.ctx, this, scene)) m.action(); } }
            : { label: t('interior.item', { label: t(m.label), price: formatKc(m.price) }), action: buy(m.label, m.price, m.then) }));
        },
      });
    };
    const eat = () => { this.ctx.player.stamina = 1; };
    let boxingEquipment: BoxingEquipment | null = null;
    let boxingActors: BoxingActors | undefined;
    switch (type) {
      case 'gym':
      case 'boxing':
        boxingEquipment = gymEquipment(type,fbox,furn,(x,z,w,d) => boxes.push({x0:x-w/2,x1:x+w/2,z0:z-d/2,z1:z+d/2}), (station,x,z) => {
          const spot: Spot = { x,z,label: () => {
            const set = this.set;
            if (!set || set.spot !== spot) return t(`gym.${station}`);
            const elapsed = (this.boxingTime - set.last) / 1000, target = interval(station, set.beat);
            const cue = onBeat(elapsed, target) ? 'gym.now' : elapsed > target ? 'gym.late' : 'gym.wait';
            if (station !== 'pads') return t(cue, {n:set.beat+1});
            const move = padMove(set.beat);
            const key = move === 'jab' ? 'E' : move === 'cross' ? 'F' : move === 'hook' ? 'J' : 'K';
            return t('gym.padCue', { move:t(`boxing.move.${move}`), key, cue:t(cue,{n:set.beat+1}) });
          },action: () => {
            if (this.ctx.player.godMode) { this.ctx.hud.notify(t('gym.disabled')); return; }
            this.trainingMove(spot,station,'jab',boxingEquipment);
          }};
          spots.push(spot);
        });
        if (type === 'boxing') {
          const opponent = new Avatar({ shirt:'#365b78', pants:'#202833' });
          const referee = new Avatar({ shirt:'#e8e4d8', pants:'#17191c' });
          const trainer = new Avatar({ shirt:'#8f3438', pants:'#202833' });
          const trainee = new Avatar({ shirt:'#526c45', pants:'#202833' });
          opponent.root.position.set(0,.5,-1.42); opponent.root.rotation.y = Math.PI;
          referee.root.position.set(1.7,.5,-3.9); referee.root.rotation.y = -Math.PI/2;
          trainer.root.position.set(3.0,0,2.3); trainer.root.rotation.y = -Math.PI / 2;
          trainee.root.position.set(-3.35,0,3.0); trainee.root.rotation.y = Math.PI;
          opponent.setBoxingGloves('#244f79'); opponent.setBoxingHeadguard('#244f79');
          trainer.setFocusMitts('#252b30');
          trainee.setBoxingGloves('#a83d36');
          scene.add(opponent.root, referee.root, trainer.root, trainee.root);
          boxingActors = { opponent, referee, trainer, trainee };
          spots.push({ x:0, z:-2.35, radius:2.2, label:() => t('boxing.start'), action:() => this.startBout() });
        }
        break;
      case 'pub':
      case 'restaurant':
        counter(-D / 2 + 1.5, 'interior.counter.bar', [
          { label: 'item.beer', price: 65 }, { label: 'item.nonAlcBeer', price: 55 },
          { label: 'item.svickova', price: FOOD_PRICES['item.svickova'], then: eat }, { label: 'item.friedCheese', price: FOOD_PRICES['item.friedCheese'], then: eat },
          { label: 'item.utopenec', price: FOOD_PRICES['item.utopenec'], then: eat },
          { label: 'item.beer10', price: 55 }, { label: 'item.wine', price: 80 }, { label: 'item.shot', price: 70 },
        ]);
        staffAt(-W * 0.12, -D / 2 + 0.6); staffAt(W * 0.12, -D / 2 + 0.6);
        stand(-W * 0.2, -D / 2 + 2.35, Math.PI); stand(W * 0.2, -D / 2 + 2.35, Math.PI); stand(W * 0.2 + 0.7, -D / 2 + 2.5, Math.PI - 0.4);
        for (const {x,z} of tables) {
          table(2.2, 1.0, x, z, '#4a3322');
          bench(2.0, x, z - 0.78, 0, '#3d2a1c'); bench(2.0, x, z + 0.78, Math.PI, '#3d2a1c');
          boxes.push({ x0: x - 1.1, z0: z - 1.0, x1: x + 1.1, z1: z + 1.0 });
          for (const dx of [-0.5, 0.5]) { seat(x + dx, z - 0.86, 0); seat(x + dx, z + 0.86, Math.PI); }
        }
        // Pravou uličkou kolem konce pultu, nikoli skrz stoly či frontu.
        cast.staff[1].route = serviceRoute(cast.staff[1], tables);
        cast.routes.push([{ x: 0, z: -D / 2 + 3 }, { x: 0, z: D / 2 - 3.5 }]);
        break;
      case 'cafe':
        counter(-D / 2 + 1.5, 'interior.counter.order', [
          { label: 'item.espresso', price: 59 }, { label: 'item.cappuccino', price: 79 }, { label: 'item.medovnik', price: 95, then: eat },
          { label: 'item.vetrnik', price: FOOD_PRICES['item.vetrnik'], then: eat }, { label: 'item.mulledWine', price: 89 },
        ]);
        staffAt(0.8, -D / 2 + 0.6);
        stand(0.9, -D / 2 + 2.4, Math.PI); stand(1.0, -D / 2 + 3.2, Math.PI);
        for (let i = 0; i < 6; i++) {
          const x = (i % 3 - 1) * 2.6, z = -D / 2 + 5 + Math.floor(i / 3) * 3;
          table(0.8, 0.8, x, z, '#d8d0c0');
          chair(x - 0.72, z, Math.PI / 2, '#6a4a32'); chair(x + 0.72, z, -Math.PI / 2, '#6a4a32');
          fbox(1.95,.32,1.95,x,9.3,z,'#c7af91');
          boxes.push({ x0: x - 0.95, z0: z - 0.45, x1: x + 0.95, z1: z + 0.45 });
          seat(x - 0.78, z, Math.PI / 2); seat(x + 0.78, z, -Math.PI / 2);
        }
        cast.routes.push([{ x: -1.3, z: -D / 2 + 3.2 }, { x: -1.3, z: D / 2 - 3 }]);
        break;
      case 'fast_food':
        counter(-D / 2 + 1.5, 'interior.counter.order', [
          { label: 'item.sausage', price: FOOD_PRICES['item.sausage'], then: eat }, { label: 'item.cheeseBun', price: FOOD_PRICES['item.cheeseBun'], then: eat },
          { label: 'item.trdelnik', price: 130, then: eat }, { label: 'item.lemonade', price: 55 },
        ]);
        staffAt(-1.2, -D / 2 + 0.6); staffAt(1.2, -D / 2 + 0.6);
        for (let k = 0; k < 4; k++) stand(k % 2 ? 1.3 : -1.3, -D / 2 + 2.4 + Math.floor(k / 2) * 0.8, Math.PI);
        // stolky na stání
        for (const x of [-W * 0.3, W * 0.3]) {
          const z = 1.5;
          fbox(0.08, 1.05, 0.08, x, 0.525, z, '#8a8a8a'); fbox(0.6, 0.04, 0.6, x, 1.07, z, '#c8c2b4');
          boxes.push({ x0: x - 0.3, z0: z - 0.3, x1: x + 0.3, z1: z + 0.3 });
          stand(x, z - 0.55, 0); stand(x + 0.55, z, -Math.PI / 2);
        }
        break;
      case 'shop':
      case 'pharmacy':
      case 'mall':
        for (const x of [-W/3.5, 0, W/3.5]) {
          stockedShelf(fbox, x, D*.5, type === 'pharmacy', rnd);
          boxes.push({ x0: x-.43, x1: x+.43, z0: -D*.25, z1: D*.25 });
        }
        {
          // nakupující u regálů (hledí k regálu) a mezi uličkami
          const a = W / 7, L = D * 0.25;
          for (let k = 0; k < 8; k++) {
            const sx = k % 2 ? 1 : -1, near = (k >> 1) % 2 ? 1 : -1;
            stand(sx * a + near * 0.6, -L + 1 + ((k * 0.618) % 1) * (2 * L - 2), near > 0 ? Math.PI / 2 : -Math.PI / 2);
          }
          cast.routes.push([{ x: a, z: -L - 1 }, { x: a, z: L + 1 }, { x: -a, z: L + 1 }, { x: -a, z: -L - 1 }]);
          cast.routes.push([{ x: -a, z: L + 1 }, { x: -a, z: -L - 1 }, { x: a, z: -L - 1 }, { x: a, z: L + 1 }]);
          staffAt(0.9, -D / 2 + 0.6);
          stand(-0.9, -D / 2 + 2.4, Math.PI);
        }
        counter(-D / 2 + 1.5, 'interior.counter.till', type === 'pharmacy'
          ? [{ label: 'item.plasters', price: 59 }, { label: 'item.vitamins', price: 149, then: eat }]
          : [{ label: 'item.rollCheese', price: 45, then: eat }, { label: 'item.water', price: 22 }, { label: 'item.map', price: 99 },
            { label: 'item.tshirt', price: 399, then: () => this.ctx.player.recolor() }, { label: 'item.magnet', price: 89 }]);
        break;
      case 'museum': {
        const pieces = collection(name, seed);
        const cases: THREE.BufferGeometry[] = [];
        for (let i = 0; i < 8; i++) {
          const x = (i % 2 ? 1 : -1) * W * 0.3, z = -D / 2 + 5 + Math.floor(i / 2) * 6;
          box(1.4, 1.0, 1.4, x, z, '#f2efe8');
          cases.push(part(new THREE.BoxGeometry(1.34,.92,1.34), {pos:[x,1.48,z],color:'#ffffff'}));
          const piece = pieces[i % pieces.length];
          exhibit(piece,i,x,z,fbox,furn);
          for (const dx of [-.65,.65]) for (const dz of [-.65,.65])
            fbox(.036,.96,.036,x+dx,1.48,z+dz,'#88765c');
          fbox(1.4,.065,1.4,x,1.98,z,'#bac5bb');
          fbox(.34,.025,.17,x+.35,1.02,z+.47,'#d7cba8');
          const title = `exhibit.${piece}` as const;
          spots.push({ x: x + (i % 2 ? -1.4 : 1.4), z, label: () => t('interior.inspect', { title: t(title) }), action: () => this.ctx.hud.notify(`🏛️ ${t(title)}`, 'info') });
          // návštěvníci u vitríny (hledí na exponát)
          const side = i % 2 ? -1 : 1;
          for (const [ox, oz] of [[1.3 * side, 0.8], [1.3 * side, -0.8], [0.3 * side, 1.4], [0.3 * side, -1.4]]) stand(x + ox, z + oz, Math.atan2(-ox, -oz));
        }
        const glazing = new THREE.Mesh(mergeParts(cases), caseGlass);
        scene.add(glazing); replaced.push(glazing); exhibits = pieces;
        for (const [a, b] of [[-3, 3], [3, -3], [-1.5, 1.5]]) cast.routes.push([{ x: a, z: -D / 2 + 4 }, { x: b, z: -D / 2 + 10 }, { x: a, z: D / 2 - 8 }, { x: b, z: 0 }]);
        staffAt(0.8, D / 2 - 4.75);
        counter(D / 2 - 4, 'interior.counter.museum', [{ label: 'item.catalogue', price: 350 }, { label: 'item.postcard', price: 25 }]);
        break;
      }
      case 'church': {
        // lavice, sloupy, oltář, vitráže
        // lavice se sedákem a opěradlem, věřící hledí k oltáři (−z)
        for (let z = -D / 2 + 12; z < D / 2 - 6; z += 2) for (const x of [-4.5, 4.5]) {
          bench(5, x, z + 0.05, Math.PI, '#5a3d26');
          boxes.push({ x0: x - 2.5, z0: z - 0.3, x1: x + 2.5, z1: z + 0.3 });
          for (const dx of [-1.8, -0.6, 0.6, 1.8]) seat(x + dx, z + 0.12, Math.PI);
        }
        cast.routes.push([{ x: 0, z: D / 2 - 6 }, { x: 0, z: -D / 2 + 8 }], [{ x: 1, z: -D / 2 + 7 }, { x: -1, z: D / 2 - 5 }]);
        for (let z = -D / 2 + 6; z < D / 2 - 3; z += 7) for (const x of [-8, 8]) {
          furn.push(part(new THREE.CylinderGeometry(.8,.9,9.5,10), {pos:[x,4.75,z],color:'#bdb4a2'}));
          fbox(1.95,.32,1.95,x,9.3,z,'#c7af91');
          boxes.push({ x0: x - 0.9, z0: z - 0.9, x1: x + 0.9, z1: z + 0.9 });
        }
        vault(furn,W,D);
        sanctuary(fbox,D);
        box(4,1.2,1.6,0,-D/2+4,'#c7b697');
        fbox(4.3,.14,1.8,0,1.25,-D/2+4,'#e6ddc9');
        fbox(.25,3.8,.22,0,3.7,-D/2+.72,'#bc9754');
        fbox(1.95,.23,.22,0,4.35,-D/2+.72,'#bc9754');
        for (const x of [-1.6,-1.2,1.2,1.6]) {
          fbox(.17,.13,.17,x,1.38,-D/2+4,'#ab864f');
          fbox(.08,.38,.08,x,1.63,-D/2+4,'#eee0b4');
        }
        spots.push({ x: 2.5, z: -D / 2 + 6, label: () => t('interior.candle', { price: formatKc(20) }), action: buy('item.candle', 20, () => this.ctx.audio.chime()) });
        break;
      }
      case 'theatre':
        // řady sedadel s opěradlem, diváci hledí k jevišti (−z)
        for (let r = 0; r < 8; r++) {
          const z = -D / 2 + 10 + r * 1.8;
          bench(W * 0.7, 0, z + 0.05, Math.PI, '#7a1020');
          boxes.push({ x0: -W * 0.35, z0: z - 0.3, x1: W * 0.35, z1: z + 0.3 });
          if (r < 5) for (let k = 0; k < 16; k++) seat(-4.5 + k * 0.6, z + 0.12, Math.PI);
        }
        staffAt(-0.8, D / 2 - 4.75);
        box(W * 0.9, 1.2, 6, 0, -D / 2 + 3, '#3a2a1a');
        if (name === 'Rudolfinum') addConcertEnsemble(scene, -D / 2 + .4, W * .7, 1.2);
        counter(D / 2 - 4, 'interior.counter.till', () => {
          const { ctx } = this;
          const real = modeRules[ctx.gameMode].documentedActivities;
          const concert = name === 'Rudolfinum';
          const current = () => concert
            ? concertOffer(ctx.gameMode, 'rudolfinum', dateKey(ctx.time.today), ctx.time.seconds)
            : scheduledOffer(ctx.gameMode, 'theatre', dateKey(ctx.time.today), ctx.time.seconds);
          const show = current();
          if (concert && !show) return { body: t(real ? 'show.noOffer' : 'show.concertSeasonBreak'), items: [] };
          if (real && !show) return { body: t('show.noOffer'), items: [] };
          const price = show?.price ?? 690;
          const values = {
            min: concert ? CONCERT_MINUTES : SHOW_MINUTES.theatre, price: formatKc(price), time: show ? showStartLabel(show.start) : '',
            venue: t('show.concertVenue.rudolfinum'),
            minPrice: formatKc(show && 'priceRange' in show ? show.priceRange?.min ?? price : price),
            maxPrice: formatKc(show && 'priceRange' in show ? show.priceRange?.max ?? price : price),
          };
          return {
            body: concert
              ? `<p>${t('interior.whatWillYouHave', { name })}</p><p>${t(show && 'model' in show && show.model ? 'show.concertInfoModel' : 'show.concertInfo', values)}</p>`
              : t('interior.whatWillYouHave', { name }),
            items: [{
              label: concert ? 'show.concert' : 'item.show',
              caption: t(concert ? show && 'model' in show && show.model ? 'show.concertScheduledModel' : 'show.concertScheduled' : show ? 'show.theatreScheduled' : 'show.theatreBuy', values),
              action: () => {
                if (this.scene !== scene || this.performance.active || ctx.player.mode !== 'foot') return;
                const latest = current();
                if (concert ? !sameConcert(show as ReturnType<typeof concertOffer>, latest as ReturnType<typeof concertOffer>) : show !== latest) {
                  ctx.hud.notify(t('show.noOffer'), 'info'); return;
                }
                if (!ctx.economy.canSpend(price)) { ctx.hud.notify(t('places.noMoney'), 'bad'); return; }
                void ctx.fade(() => {
                  // Během zatmívání může hráč odejít, sál zavřít nebo se změnit nabídka představení.
                  if (!canUseOpenInterior(ctx, this, scene) || this.performance.active) return;
                  const afterFade = current();
                  if (concert ? !sameConcert(show as ReturnType<typeof concertOffer>, afterFade as ReturnType<typeof concertOffer>) : show !== afterFade) {
                    ctx.hud.notify(t('show.noOffer'), 'info'); return;
                  }
                  if (!ctx.economy.spend(price, t(concert ? 'show.concert' : 'item.show'))) { ctx.hud.notify(t('places.noMoney'), 'bad'); return; }
                  const startsAt = afterFade ? ctx.time.abs + afterFade.start - ctx.time.seconds : undefined;
                  ctx.audio.coin();
                  if (concert) {
                    this.startConcert(scene, { x: 0, y: SEAT, z: -D / 2 + 19.1, pitch: -.11 }, startsAt ?? ctx.time.abs);
                  } else {
                    const stage = stageProjection(scene, 8, -D / 2 + 1);
                    daylight.intensity = .08;
                    this.performance.start(scene, 'theatre', { x: 0, y: SEAT, z: -D / 2 + 19.1, pitch: -.11 },
                      frame => { roomLights.intensity = frame.cue === 1 || frame.cue === 3 ? 1 : .22; stage.draw(frame); }, stage.dispose, startsAt);
                  }
                });
              },
            }, { label: 'item.programme', price: 60 }],
          };
        });
        break;
      default:
        if (flat) {
          // Stejná skořepina jako pokoj; soukromé zařízení bez recepce a hostů.
          box(1.45,.36,2.1,1.55,-1.7,'#705540');
          fbox(1.42,.16,2.05,1.55,.44,-1.7,'#dcd5c6');
          fbox(1.40,.07,1.43,1.55,.55,-1.44,'#798f9a');
          fbox(.9,.12,.43,1.55,.58,-2.39,'#eee9df');
          box(1.55,2.05,.64,-1.4,-2.57,'#96765c');
          for (const x of [-1.46,-1.34]) fbox(.035,.23,.05,x,1.1,-2.22,'#bbad92');
          spots.push({ x: .6, z: -1.6, label: () => t('energy.sleep'), action: () => this.onSleep?.() },
            { x: -1.4, z: -1.85, label: () => t('ui.look'), action: () => this.onDress?.() });
          break;
        }
        if (type === 'hotel') spots.push({ x: W / 2 - 1.4, z: 0, label: () => t('energy.sleep'), action: () => this.onSleep?.() });
        counter(-D / 2 + 1.5, 'interior.counter.reception', [{ label: 'item.coffee', price: 79 }, { label: 'item.exchange', action: () => exchangeDesk(this.ctx, () => canUseOpenInterior(this.ctx, this, scene)) }]);
        staffAt(-0.8, -D / 2 + 0.6);
        stand(1.0, -D / 2 + 2.4, Math.PI); stand(-1.2, -D / 2 + 3.4, Math.PI + 0.3);
        // křesla u stěny
        for (const z of [-1, 0.8]) { chair(W / 2 - 0.6, z, -Math.PI / 2, '#3a4a5a'); seat(W / 2 - 0.64, z, -Math.PI / 2); boxes.push({ x0: W / 2 - 0.85, z0: z - 0.25, x1: W / 2, z1: z + 0.25 }); }
        cast.routes.push([{ x: -W / 4, z: D / 2 - 3 }, { x: -W / 4, z: -D / 2 + 4 }, { x: W / 4, z: -D / 2 + 4 }]);
    }
    let ultra: RoomInfo | undefined;
    if (furn.length) {
      const fm = new THREE.Mesh(mergeParts(furn), roomMaterial);
      if (church) {
        roomLight.value.set(W/2,D,windowLight(this.ctx.time.hours),1);
      }
      fm.name = 'interior:furniture';
      if (flat || isUltraRoom(type)) ultra = { type: flat ? 'flat' : type as UltraRoomType, W, D, H, seed, tables, furniture: fm, windows, hemi: roomLights, exhibits, concert: name === 'Rudolfinum', replaced };
      scene.add(fm);
    }
    if (boxingEquipment) scene.add(boxingEquipment.bag);
    if (type === 'boxing') {
      const mirrorGeometry = new THREE.PlaneGeometry(2.65, 1.48);
      const positions = [-3.2, 0.1, 3.4].map(z => {
        const geometry = mirrorGeometry.toNonIndexed();
        geometry.rotateY(Math.PI / 2);
        geometry.translate(-4.83, 1.58, z);
        return geometry;
      });
      const mirror = new THREE.Mesh(mergeParts(positions), new THREE.MeshBasicMaterial({ color: '#aebfc2' }));
      mirror.name = 'boxing:mirrors';
      scene.add(mirror);
      mirrorGeometry.dispose();
      for (const geometry of positions) geometry.dispose();
    }
    const collision = new InteriorCollision(room, boxes);
    if (type === 'boxing') {
      collision.groundAt = (x: number, z: number) => ({
        y: Math.abs(x) <= 2.5 && Math.abs(z + 2.35) <= 2.5 ? 0.5
          : Math.abs(x) <= 0.6 && z >= 0.15 && z <= 0.65 ? 0.25 : 0,
        water: false, bridge: false,
      });
    }
    return { scene, collision, spots, spawn: { x: 0, z: D / 2 - 2 }, cast: flat ? undefined : cast, ultra,
      update:boxingEquipment ? (dt: number) => boxingEquipment?.update(dt) : undefined,
      boxingActors,
      dispose:boxingActors ? () => { boxingActors?.opponent.dispose(); boxingActors?.referee.dispose(); boxingActors?.trainer.dispose(); boxingActors?.trainee.dispose(); } : undefined };
  }

  /** Used by a real concert hall after its dated ticket has been bought. */
  startConcert(scene: THREE.Scene, seat: { x: number; y: number; z: number; pitch: number }, startsAt: number): void {
    if (this.scene !== scene || this.performance.active || this.ctx.player.mode !== 'foot') return;
    const ensemble = scene.getObjectByName('concert:ensemble');
    const light = scene.getObjectByName('concert:stageLight') as THREE.PointLight | undefined;
    let music: ReturnType<typeof syntheticConcert> | null = null, volume = -1;
    this.performance.start(scene, 'concert', seat, frame => {
      const playing = frame.waiting === 0;
      if (ensemble) ensemble.visible = playing;
      const interval = frame.cue === 1, applause = frame.cue === 3;
      if (playing && !interval && !applause && !music && this.ctx.audio.context) music = syntheticConcert(this.ctx.audio.context);
      const target = music && playing && !interval && !applause && !this.ctx.audio.muted ? this.ctx.audio.volumes.effects * .13 : 0;
      if (music && Math.abs(target - volume) > .001) { music.setVolume(target); volume = target; }
      if (light) light.intensity = playing ? interval ? 2.2 : applause ? 3.2 : 8 : 0;
    }, () => {
      music?.stop();
      if (ensemble) ensemble.visible = false;
      if (light) light.intensity = 0;
    }, startsAt);
  }
}
