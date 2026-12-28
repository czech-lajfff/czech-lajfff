import * as THREE from 'three';
import { PedaloDrive, pedaloGrip } from './pedalo';
import { horsePose } from './horsePose';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ColorGeo } from '../vehicles/colorGeo';
import { BAG_HANDLE } from '../activities/courierBag';
import { smoothstep } from '../core/util';
import { shadowDepth } from '../world/colorBatch';
import { CUT, archetypeIndex, ARCHETYPES, type HairStyle, BODIES, cutParts, proportions } from '../people/archetypes';
import { CARRY_ANGLES, PALETTE_SIZE, PART } from '../people/rig';
import type { PersonLook } from '../people/generator';
import {
  advanceGait,
  airPose,
  armToGrip,
  type BasketballPoseAction,
  blendPose,
  BONE,
  bungeePlatformPose,
  bungeePose, type BungeePose,
  climbPose,
  type ClimbPoseTargets,
  copyPose,
  fitnessPose,
  type FitnessPoseRig,
  gaitParams,
  gaitPose,
  guardPose,
  iceSkatePose,
  idlePose,
  landingPose,
  newPose,
  photoPose,
  remotePose,
  type PhotoPose,
  policeControlPose,
  punchPose,
  RIDE_RIGS,
  ridePose,
  sledPose,
  skiGrips,
  skiPose,
  supportLanding,
  springboardPose,
  swimPose,
  loungePose,
  boxingPose, type BoxingPose,
  type AvatarDims, type AvatarState, type PoseOut, type RideRig, type WheelRim,
} from './avatarPose';
import { rowPose } from './rowPose';
import { basketballPose, type HeldBall } from './basketballPose';
import { tennisPose, type TennisHands } from './tableTennisPose';
import { wallClimbPose, type WallClimbTargets } from './wallClimbPose';
import { canopyPose, jumpPose, type TogglePull } from './canopyPose';
import { BMX_COAST, bmxPose, type BmxRide } from './bmxPose';
import { SUP_IDLE, supPose } from './supPose';
import { isWorkState, WORK_FADE, workPose, type HandGrip, type WorkPose } from './crewPose';
import { paddleGrips, paddlePose, type PaddleRig } from './paddlePose';
import { missedBy, newSnackHold, reachSimple, snackHold, snackNod, THICK, type SnackBody, type SnackPose } from './snackPose';
import { sportPose, type SportPose } from './sportPose';
import { acquireAvatarGeometry, avatarMaterial, bodyDims, makeBones, releaseAvatarGeometry } from './avatarRig';
import { curlHand, makeHandBones, PINCH, pinchOffset, pinchPoint, RELAXED, wristOf } from './simpleHand';
import { DEFAULT_PALETTE, DUTY_WEAR, dutyOpts, tiedHair, type Duty } from './dutyWear';
import type { CareerUniform } from './playerLook';
import { HeroCostume } from './heroCostume';
import { lightPlayer, onUltraPeople, ultraPeople } from '../people/ultra/ultraFlag';
import type { FaceShape, UltraFigure } from '../people/ultra/UltraFigure';
import type { Wear } from '../people/wear';
import { gearKey, isHivis, type UltraGear } from '../people/ultra/ultraGearLook';
import type { GroundProbe } from '../people/ultra/ultraMotion';

type Vec3 = [number, number, number];

export type { AvatarState, RideRig } from './avatarPose';
export type { BasketballPoseAction } from './avatarPose';
export type { WorkPose } from './crewPose';
export type { Duty } from './dutyWear';
export type { SportPose, SportState } from './sportPose';

export interface AvatarOpts {
  /** archetyp C1a (index v ARCHETYPES); výchozí muž v běžném oblečení */
  arch?: number;
  /** účes (přepíše účes těla; vzhled hráče C3b) */
  hairStyle?: HairStyle;
  /** paleta 12 barev sRGB 0xRRGGBB podle PART (C1a) */
  palette?: readonly number[];
  /** rovnoměrné měřítko (výška = výška těla × měřítko) */
  scale?: number;
  /** jednotlivé barvy (přepíšou díly palety): tričko i rukávy, kalhoty, kůže, vlasy */
  shirt?: string; pants?: string; skin?: string; hair?: string;
  /** Generic, logo-free service rank marker, derived from the selected uniform and saved career. */
  careerBadge?: { service: 'ambulance' | 'police'; rank: number };
  careerUniform?: CareerUniform;
  /** oblečení po kusech, tvář a barva očí hráče; kreslí je jen podrobná postava */
  detail?: { wear?: Wear; face?: FaceShape; eyes?: number };
}

/** Postava hráče: jen ta se mimo Ultra smí kreslit podrobně (`lightPlayer`). */
export interface AvatarHero {
  /** kdy vyměnit jednoduchou za podrobnou: v náhledu editoru hned, ve městě mimo pohled nebo v klidu */
  swap: 'now' | 'unseen';
  /** připraví shadery, než se postava ukáže */
  warm?: (o: THREE.Object3D) => Promise<unknown>;
}

/** v těchto stavech má postava volná záda: batoh a taška se jinak nekreslí (sedadlo, plavání, sport) */
const CARRIES_BAG: ReadonlySet<AvatarState | 'boxing'> = new Set<AvatarState>(['ground', 'air', 'roll', 'hardLand', 'climb', 'vault', 'ledge', 'policeStop', 'policeCaution', 'policeGo']);

/** po kolika sekundách v klidu se jednoduchá postava smí vyměnit za podrobnou i na očích */
const REST = 1.5;
/** záběr s rovnoběžnými bočními stěnami: světlo Slunce a Měsíce nad stínovou mapou, kamera hráče se rozbíhá */
const parallel = (f: THREE.Frustum | THREE.FrustumArray): boolean => 'planes' in f && f.planes[0].normal.dot(f.planes[1].normal) < -0.9999;
/** Síť zůstane jen ve stínové mapě: v obraze se vynechá podle záběru, stíny vrhají jen směrová světla. */
function shadowOnly(mesh: THREE.Mesh): void {
  const culled = mesh.userData.culled = (mesh.userData.culled as boolean | undefined) ?? mesh.frustumCulled;
  const own = Object.getPrototypeOf(mesh).intersectsFrustum as THREE.Mesh['intersectsFrustum'];
  mesh.frustumCulled = true;
  mesh.intersectsFrustum = (frustum) => parallel(frustum) && (!culled || own.call(mesh, frustum));
}
function drawAgain(mesh: THREE.Mesh): void {
  if (mesh.userData.culled === undefined) return;
  Reflect.deleteProperty(mesh, 'intersectsFrustum');
  mesh.frustumCulled = mesh.userData.culled as boolean;
  delete mesh.userData.culled;
}

/** doba prolnutí pózy při změně stavu (s) */
const FADE = 0.22;
/** Jak postava nese náklad: podél těla, podává ho, nebo ho drží oběma rukama před břichem. */
export type CarryKind = 'side' | 'offer' | 'front';
const CARRY_KINDS = ['side', 'offer', 'front'] as const;
const carryGrip = new THREE.Vector3();
const CARRY_FADE = 0.3;
/** Krabici před tělem berou obě ruce a dráha je delší, přechod proto trvá déle (s). */
const CARRY_FADE_FRONT = 0.42;
/** Při těchto pózách zůstane taška v ruce; jinak (sezení, plavání, úder…) ruka patří póze. */
const CARRY_STATES: ReadonlySet<AvatarState> = new Set<AvatarState>(['ground', 'air', 'roll', 'hardLand']);
/** odtažení paže od těla (rad), aby taška neprocházela stehnem */
const CARRY_AWAY = 0.2;
/** Totéž v dlouhém kabátu, který je dole širší než nohy: jen postavám, kterým by se ho náklad dotýkal. */
const CARRY_AWAY_COAT: Readonly<Record<string, number>> = { 'senior-man': 0.22, 'senior-woman': 0.235 };
/** V dlouhém kabátu by tyhle postavy musely držet krabici daleko od boku, proto ji nesou oběma rukama před tělem. */
const BOX_IN_FRONT: ReadonlySet<string> = new Set(['woman', 'woman-bob', 'senior-woman']);
/** Krabice před tělem: výška středu jako díl výšky postavy, vzdálenost středu od osy těla a dlaň od středu do strany (m); prsty leží natažené po stěně. */
const FRONT_HOLD = { y: 0.6, z: 0.345, palm: 0.185, low: 0.03, fingers: (i: number): [number, number, number] => [i ? -0.1 : 0.1, -0.45, 0.89] };
const frontPose = newPose();
/** Dutina sevřené podrobné pěsti je o tolik blíž dlani než bod, kterým se drží silnější předměty (m). */
const CARRY_HOLLOW = 0.012;
/** Pravá dlaň na uchu: podél těla míří ke stehnu a ucho vede dopředu, při podávání míří dolů a ucho vede napříč. */
const CARRY_HOLD: Record<CarryKind, Pick<HandGrip, 'fingers' | 'palm'>> = {
  side: { fingers: [0, -1, 0], palm: [1, 0, 0] }, offer: { fingers: [0, 0, 1], palm: [0, -1, 0] }, front: { fingers: FRONT_HOLD.fingers(1), palm: [1, 0, 0] },
};
/** Totéž jako natočení ruky, aby se mezi způsoby nesení dala plynule otočit: osa y vede prsty, z dlaň. */
const CARRY_TURN = Object.fromEntries(CARRY_KINDS.map((kind) => {
  const y = new THREE.Vector3(...CARRY_HOLD[kind].fingers).normalize(), z = new THREE.Vector3(...CARRY_HOLD[kind].palm).addScaledVector(y, -y.dot(new THREE.Vector3(...CARRY_HOLD[kind].palm))).normalize();
  return [kind, new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(y, z), y, z))];
})) as Record<CarryKind, THREE.Quaternion>;
const carryTurn = new THREE.Quaternion(), carryAxis = new THREE.Vector3();
const BUNGEE_HANG: BungeePose = { stand: 0, crouch: 0, push: 0, fly: 0, stretch: 0, hang: 1 };
const BALL_FADE = 0.14;

const gloveGeometry = new THREE.SphereGeometry(.115, 10, 8);
gloveGeometry.userData.shared = true;
const gloveMaterials = new Map<string, THREE.MeshStandardMaterial>();
const guardGeometry = new THREE.SphereGeometry(.15, 12, 8);
guardGeometry.userData.shared = true;
const guardMaterials = new Map<string, THREE.MeshStandardMaterial>();
const mittGeometry = new THREE.SphereGeometry(.12, 12, 8);
mittGeometry.userData.shared = true;
const mittMaterials = new Map<string, THREE.MeshStandardMaterial>();
const gloveMaterial = (color: string) => {
  let m = gloveMaterials.get(color);
  if (!m) { m = new THREE.MeshStandardMaterial({ color, roughness: .68 }); m.userData.shared = true; gloveMaterials.set(color, m); }
  return m;
};
const guardMaterial = (color: string) => {
  let m = guardMaterials.get(color);
  if (!m) { m = new THREE.MeshStandardMaterial({ color, roughness: .72 }); m.userData.shared = true; guardMaterials.set(color, m); }
  return m;
};
const mittMaterial = (color: string) => {
  let m = mittMaterials.get(color);
  if (!m) { m = new THREE.MeshStandardMaterial({ color, roughness: .8 }); m.userData.shared = true; mittMaterials.set(color, m); }
  return m;
};

/** doba, za kterou se ruka zvedne k jídlu a zase klesne (s) */
const SNACK_FADE = 0.45;
const snackAim = new THREE.Vector3(), snackLips = new THREE.Vector3();

/**
 * Postava hráče a NPC s kostrou (C3a #67): geometrie archetypu C1a v nejvyšší kvalitě (LOD0, ≤ 800 trojúhelníků)
 * jako jeden `SkinnedMesh` se 14 kostmi pózy a 4 kostmi každé ruky (pánev, páteř, hrudník, hlava, nadloktí, předloktí, stehna, holeně,
 * chodidla) = jeden draw call v hlavním i stínovém průchodu. Geometrie je sdílená mezi postavami stejného
 * archetypu, barvy dává paleta v uniformu materiálu. Pózy počítá `avatarPose.ts` (chůze bez klouzání chodidel,
 * běh, skok, plavání, jízda); `root` je pořád stejná skupina (přesouvá se mezi scénou města a interiéru).
 * Vzhled jde změnit za běhu (`setLook`, vzhled hráče C3b): jiné tělo nebo účes vymění síť a kostru uvnitř `root`,
 * samotné barvy jen uniform. Po použití `dispose()` (uvolní materiál, texturu kostí a referenci na geometrii).
 */
/** na prkno si nikdo neklekne za čtvrt sekundy */
const KNEEL_FADE = 0.4;
/** o kolik (m) smí ruce chybět k žerdi, než ji začne pouštět, a kdy ji pustí úplně */
const LET_GO = [0.015, 0.05] as const;
/** pózy se svislou žerdí, kterou jednoduchá postava objímá natočeným zápěstím */
const POLES: ReadonlySet<AvatarState | null> = new Set<AvatarState>(['horse', 'paddleboard', 'paddleboardKneel', 'pedalo']);

export class Avatar {
  readonly root = new THREE.Group();
  private _mesh!: THREE.SkinnedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  /** Po teleportu a vstupu do interiéru: další póza platí hned, nedoznívá vstávání ani prolnutí z předchozí (plavání, skok). */
  snapPose(): void {
    this.standingFrom = this.pedestrianRecovery = this.released = this.armsFrom = null;
    this.state = null; this.fresh = true; this.fadeT = this.fade; this.boxingGap = Infinity;
  }

  private standingFrom: { pelvis: THREE.Vector3; rotations: THREE.Quaternion[]; time: number } | null = null;
  beginStanding(): void {
    this.standingFrom = { pelvis: this.bones[0].position.clone(), rotations: this.bones.map(b => b.quaternion.clone()), time: 0 };
  }
  private pedestrianRecovery: {
    pelvis: THREE.Vector3;
    rotations: THREE.Quaternion[];
    side: number;
  } | null = null;

  beginPedestrianRecovery(side: number): void {
    this.pedestrianRecovery = {
      pelvis: this.bones[BONE.PELVIS].position.clone(),
      rotations: this.bones.map(b => b.quaternion.clone()),
      side,
    };
  }

  /** Ležící chodec se přetočí k oporám, zvedne do kleku a teprve poté vstane. */
  posePedestrianRecovery(progress: number): void {
    const start = this.pedestrianRecovery;
    if (!start) return;
    const d = this.dims;
    const pose = (kneeling: boolean, out: PoseOut) => {
      out.rot.fill(0);
      out.pelvisY = -d.hipY * (kneeling ? 0.37 : 0.68);
      out.pelvisZ = kneeling ? -0.02 : -0.14;
      out.rot[BONE.PELVIS * 3] = kneeling ? 0.14 : 0.85;
      out.rot[BONE.PELVIS * 3 + 2] = kneeling ? 0.06 * start.side : 0.2 * start.side;
      out.rot[BONE.SPINE * 3] = kneeling ? 0.21 : 0.40;
      out.rot[BONE.HEAD * 3] = kneeling ? -0.2 : -0.62;
      out.rot[BONE.L_THIGH * 3] = kneeling ? -1.50 : -1.70;
      out.rot[BONE.R_THIGH * 3] = kneeling ? -0.40 : -1.62;
      out.rot[BONE.L_SHIN * 3] = kneeling ? 2.16 : 2.35;
      out.rot[BONE.R_SHIN * 3] = kneeling ? 1.98 : 2.35;
      for (const thigh of [BONE.L_THIGH, BONE.R_THIGH]) {
        // Kotník vyrovnává dopředný sklon pánve a pokrčené nohy.
        out.rot[(thigh + 2) * 3] = -(out.rot[BONE.PELVIS * 3] + out.rot[thigh * 3] + out.rot[(thigh + 1) * 3]);
      }
      for (const upper of [BONE.L_UPPER_ARM, BONE.R_UPPER_ARM]) {
        out.rot[upper * 3] = kneeling ? -0.64 : -1.20;
        out.rot[(upper + 1) * 3] = kneeling ? -0.26 : -0.10;
      }
    };
    pose(false, this.from);
    pose(true, this.target);
    if (progress < 0.37) {
      this.apply(this.from);
      const weight = 1 - smoothstep(0, 0.37, progress);
      this.bones[BONE.PELVIS].position.lerp(start.pelvis, weight);
      this.bones.forEach((b, i) => b.quaternion.slerp(start.rotations[i], weight));
    } else if (progress < 0.68) {
      blendPose(this.from, this.target, smoothstep(0.37, 0.68, progress), this.out);
      this.apply(this.out);
    } else {
      idlePose(d, this.time, this.idle);
      blendPose(this.target, this.idle, smoothstep(0.68, 1, progress), this.out);
      this.apply(this.out);
    }

    // Místní počátek postavy je na úrovni terénu. Opora může během pohybu
    // přejít z ruky a kolena na podrážku, proto ji měříme na hotové síti.
    this.root.updateMatrixWorld(true);
    this.mesh.computeBoundingBox();
    const bounds = this.mesh.boundingBox;
    if (bounds) {
      this.bones[BONE.PELVIS].position.y -= bounds.min.y;
      bounds.max.y -= bounds.min.y;
      bounds.min.y = 0;
    }
  }

  private _bones!: THREE.Bone[];
  /** zápěstí a prsty jednoduché postavy (`simpleHand.ts`) */
  private handBones: THREE.Bone[] = [];
  private readonly curls: [number, number] = [RELAXED, RELAXED];
  private _arch = 0;
  private _hair: HairStyle | undefined;
  private _dims!: AvatarDims;
  private _scale = 1;
  private palette: THREE.Color[] = Array.from({ length: PALETTE_SIZE }, () => new THREE.Color());
  /** vlastní vzhled pod služebním oděvem */
  private own: AvatarOpts;
  private _duty: Duty | null = null;
  /** služební oděv, jehož díly nese současná síť */
  private kit: Duty | undefined;
  private swimPalette: THREE.Color[] | null = null;
  private trafficUniformPalette: THREE.Color[] | null = null;
  private trafficCap: THREE.Mesh | null = null;
  private trafficBaton: THREE.Mesh | null = null;
  private material: THREE.MeshStandardMaterial;
  private sleeveIsTop = true;
  private phase = Math.random();
  private pedalo: PedaloDrive | null = null;
  private crank = Math.random() * Math.PI * 2;
  private time = Math.random() * 100;
  private boxingMove: BoxingPose = 'guard';
  private boxingMoveTime = 0;
  private boxingBlendTime = .1;
  private boxingFrom = newPose();
  private boxingTarget = newPose();
  private boxingLast = newPose();
  private boxingGap = Infinity;
  private state: AvatarState | null = null;
  private fadeT = FADE;
  private fade = FADE;
  private work: WorkPose | null = null;
  private sport: SportPose | null = null;
  private bungee: BungeePose | null = null;
  private poleTips: readonly [Vec3, Vec3] | null = null;
  private skiFeet: readonly [number, number] = [0, 0];
  private bmx: BmxRide = BMX_COAST;
  private toggles: TogglePull = [0, 0];
  private grips: [HandGrip, HandGrip] | [HandGrip] | null = null;
  private bat: TennisHands | null = null;
  private ball: HeldBall = { at: [-0.34, 0.7, 0.38], r: 0.12 };
  private ballHold: string | null = null;
  /** dlaně hráče stolního tenisu v souřadnicích pózy, už v dosahu paží */
  readonly batAt = [new THREE.Vector3(), new THREE.Vector3()] as const;
  /** úchopy předchozí pracovní pózy a jejich váha na začátku prolnutí; ruce je pouštějí postupně */
  private released: { grips: [HandGrip, HandGrip] | [HandGrip]; weight: number } | null = null;
  /** jak moc ruce pustily žerď, na kterou nedosáhnou (0–1) */
  private readonly loose = [0, 0];
  /** skutečná poloha paží jednoduché postavy na začátku přechodu na žerď nebo z ní a naposledy použité cíle */
  private armsFrom: { start: THREE.Quaternion[]; goal: THREE.Quaternion[] | null } | null = null;
  /** postava ještě neodehrála žádný čas: do pracovní pózy se nemá skládat ze stoje z konstruktoru */
  private fresh = true;
  private from = newPose();
  private target = newPose();
  private idle = newPose();
  private out = newPose();
  private fp = false;
  private assessmentPose = false;
  private rankBadge: THREE.Mesh | null = null;
  private rankBadgeKey = '';
  private uniformed = false;
  private gloveColor: string | null = null;
  private gloves: THREE.Mesh[] = [];
  private headguardColor: string | null = null;
  private headguard: THREE.Mesh | null = null;
  private mittColor: string | null = null;
  private mitts: THREE.Mesh[] = [];
  private heroCostume: HeroCostume | null = null;
  private carry: CarryKind | null = null;
  private readonly carryWeights = { side: 0, offer: 0, front: 0 };
  /** průběh přechodů (0–1); váhy z něj mají pozvolný začátek i konec, ruka se tak nerozjede naráz */
  private readonly carryFade = { side: 0, offer: 0, front: 0 };
  private readonly carryAt = new THREE.Vector3();
  /** jídlo nebo pití v ruce, jak moc ho ruce už drží (0–1) a kde je v tomto snímku */
  private snack: SnackPose | null = null;
  private snackLast: SnackPose | null = null;
  private snackW = 0;
  private readonly snackHeld = newSnackHold();
  private disposed = false;
  /** podrobná postava úrovně Ultra na stejné kostře; bez Ultra se její kód ani data nestahují */
  private ultra: UltraFigure | null = null;
  /** výška povrchu pro chodidla podrobné postavy (nepovinné; bez ní stojí na rovině svého počátku) */
  ground: GroundProbe | null = null;
  private fpArms = false;
  /** věnec volantu v tomto snímku (v měřítku kostry) a jeho střed */
  private rim: WheelRim | null = null;
  /** ruce na pultu řidiče: postava je ve voze */
  private atDesk = false;
  private readonly rimAt = new THREE.Vector3();
  private ultraToken = 0;
  /** výstroj, o kterou si postava Ultra naposledy řekla */
  private ultraGear = '{}';
  private lookHex: readonly number[] = [];
  private detail: AvatarOpts['detail'];
  /** batoh nebo taška podrobné postavy */
  private bag: THREE.Object3D | null = null;
  private offUltra: () => void = () => {};
  private kayakVest: THREE.Mesh | null = null;
  private kayakHelmet: THREE.Mesh | null = null;
  /** přilba bez vodácké vesty (seskok) */
  private helmet = false;
  private kayakGearMaterial: THREE.MeshStandardMaterial | null = null;

  /** podrobná postava mimo Ultra, která čeká, až výměnu nebude vidět */
  private waiting: { /** až jsou hotové shadery */ show: (() => void) | null; drop: () => void } | null = null;
  private lacking = false;
  /** jak dlouho hráč stojí (s) */
  private restT = 0;

  constructor(opts: AvatarOpts = {}, private readonly hero: AvatarHero | null = null) {
    this.own = opts;
    this.setPalette(opts);
    this.material = avatarMaterial(this.palette);
    this.build(opts.arch ?? archetypeIndex(0, CUT.CASUAL), this.hairOf(opts), opts.scale ?? 1);
    this.setRankBadge(opts.careerUniform, opts.careerBadge);
    this.animate(0, 0);
    this.offUltra = onUltraPeople(() => this.syncUltra());
    if (this.wantsDetail) this.syncUltra();
  }

  /** má se tahle postava kreslit podrobně? Mimo Ultra jen hráč. */
  private get wantsDetail(): boolean { return ultraPeople() || (this.hero !== null && lightPlayer()); }

  /** Výměna jednoduché postavy za podrobnou není vidět z očí hráče a málo ruší, když stojí. */
  private get unseen(): boolean { return this.hero?.swap !== 'unseen' || this.fp || !this.root.visible || this.restT > REST; }

  /** Připojí nebo odpojí podrobnou postavu; jednoduchá síť zůstává v kostře kvůli rozměrům a ukáže se do stažení dat. */
  private syncUltra(): void {
    const token = ++this.ultraToken, gear = this.gearNow();
    this.dropWaiting();
    this.ultraGear = gearKey(gear);
    if (!this.wantsDetail || this.disposed) { this.dropUltra(); return; }
    // Průhledný materiál = přízrak vlastního rekordu při běhu, ten zůstává jednoduchý.
    const alive = () => token === this.ultraToken && !this.disposed && !this.material.transparent, light = !ultraPeople();
    this.lacking = false;
    // Až po dokončení volajícího kódu: postava vytvořená jen kvůli geometrii (padák) nic nestahuje.
    void Promise.resolve().then(() => (alive() ? import('../people/ultra/UltraFigure') : null)).then(m => m && m.UltraFigure.create(
      {
        arch: this._arch, hair: this._hair, palette: this.lookHex, swim: this.swimPalette !== null, gear, ...this.detail,
        // v plavkách a ve výstroji zůstává jen tvář
        ...((this.swimPalette !== null || gear.uniform || gear.hivis) && { wear: undefined }),
        light,
        ...(this.detail?.wear && { cloth: { pattern: this.detail.wear.pattern, trousers: this.detail.wear.trousers } }),
      }, this._bones, this.palette, this._dims, alive,
    )).then(async (figure) => {
      if (!figure) return;
      const show = () => this.showUltra(figure, light);
      if (!light) { show(); return; }
      this.dropWaiting();
      this.waiting = { show: null, drop: () => figure.dispose() };
      const own = this.waiting;
      await this.hero?.warm?.(figure.group).catch(() => {});
      // mezitím přišla jiná podoba nebo úroveň a tuhle už uvolnila
      if (this.waiting !== own) return;
      own.show = show;
      // převlečení už podrobné postavy se neodkládá
      if (this.ultra || this.unseen) this.showWaiting();
    }).catch((error: unknown) => {
      if (!alive()) return;
      // zjednodušené sítě nemají všechno oblečení: na předchozí podobě by zůstalo staré, proto jednoduchá postava
      if (light) { this.lacking = true; this.dropUltra(); }
      if (light && error instanceof Error && error.name === 'MissingPart') return;
      // Bez dat zůstává dnešní postava; další pokus přijde se změnou vzhledu nebo úrovně.
      console.warn('Postava Ultra se nenačetla', error);
    });
  }

  private showWaiting(): void { const show = this.waiting?.show; if (show) { this.waiting = null; show(); } }
  private dropWaiting(): void { const w = this.waiting; this.waiting = null; w?.drop(); }

  private showUltra(figure: UltraFigure, light: boolean): void {
    this.dropUltra();
    this.ultra = figure;
    this.bag = figure.bones[BONE.CHEST].children.find((o) => /^ultra-wear-(backpack|shoulder|crossbody)$/.test(o.name)) ?? null;
    this.root.add(figure.group);
    if (light) {
      // zjednodušené sítě stín nevrhají, stínová mapa střední kvality má bod asi 9 cm: stačí stín jednoduché postavy
      shadowOnly(this._mesh);
    } else this._mesh.layers.disableAll(); // Vrstvy skryjí jen tuto síť; kosti a výstroj, které na ní visí, se kreslí dál.
    this.hideSimpleGear();
    this.showOwnBody();
  }

  private dropUltra(): void {
    this.ultra?.dispose();
    this.ultra = this.bag = null;
    this._mesh.layers.set(0);
    drawAgain(this._mesh);
    this.hideSimpleGear();
    this.showOwnBody();
  }

  /** výstroj, kterou má podrobná postava nést právě teď */
  private gearNow(): UltraGear {
    const g: UltraGear = {}, duty = /^(police|ambulance):(\d)$/.exec(this.rankBadgeKey);
    if (this.trafficUniformPalette) { g.head = 'service'; g.hivis = 'vest'; g.baton = true; }
    else if (isHivis(this.lookHex[PART.TOP]) && this.swimPalette === null) g.hivis = 'full';
    if (duty && this.swimPalette === null) { g.duty = duty[1] as UltraGear['duty']; g.rank = Number(duty[2]); }
    if (this._duty && this.swimPalette === null) Object.assign(g, DUTY_WEAR[this._duty].ultra);
    if (this.uniformed && this.swimPalette === null) g.uniform = true;
    if (this.heroCostume) { g.head = 'work'; g.headColor = '#465c66'; }
    if (this.headguardColor) { g.head = 'guard'; g.headColor = this.headguardColor; }
    if (this.kayakHelmet?.visible) { g.head = 'helmet'; g.headColor = '#e8e7d8'; }
    if (this.kayakVest?.visible) g.lifeVest = true;
    if (this.gloveColor) g.gloves = this.gloveColor;
    return g;
  }

  /** po změně výstroje; bez Ultra nic nedělá */
  private syncGear(): void {
    if (!this.wantsDetail || this.disposed) return;
    if (gearKey(this.gearNow()) !== this.ultraGear) this.syncUltra();
    this.hideSimpleGear();
  }

  /** jednoduchý kus se skryje, až když ho podrobná postava opravdu nese */
  private hideSimpleGear(): void {
    const g: UltraGear = this.ultra?.gear ?? {};
    const show = (o: THREE.Object3D | null, on: boolean) => { if (o) { if (on) o.layers.set(0); else o.layers.disableAll(); } };
    show(this.trafficCap, g.head !== 'service'); show(this.trafficBaton, !g.baton);
    show(this.rankBadge, !g.duty); show(this.headguard, g.head !== 'guard');
    show(this.kayakVest, !g.lifeVest); show(this.kayakHelmet, g.head !== 'helmet');
    for (const glove of this.gloves) show(glove, !g.gloves);
    this.heroCostume?.fitUltra(g.head === 'work' ? this.ultra!.eye : null);
  }

  /** podrobná postava úrovně Ultra, jakmile je načtená */
  get detailed(): UltraFigure | null { return this.ultra; }
  /** podrobná postava pro tuhle podobu není, zůstává jednoduchá */
  get plain(): boolean { return this.lacking; }
  get mesh(): THREE.SkinnedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> { return this._mesh; }
  get bones(): THREE.Bone[] { return this._bones; }
  get arch(): number { return this._arch; }
  get dims(): AvatarDims { return this._dims; }
  get scale(): number { return this._scale; }

  /** barvy z palety a jednotlivých barev (mění barvy na místě: pole je uniform materiálu) */
  private setPalette(opts: AvatarOpts): void {
    const pal = [...(opts.palette ?? DEFAULT_PALETTE)];
    if (pal.length !== PALETTE_SIZE) throw new Error(`paleta postavy má ${PALETTE_SIZE} barev`);
    this.sleeveIsTop = pal[PART.SLEEVE] === pal[PART.TOP];
    this.lookHex = pal;
    this.detail = opts.detail;
    pal.forEach((h, i) => this.palette[i].setHex(h));
    const set = (part: number, c?: string) => { if (c) this.palette[part].set(c); };
    set(PART.TOP, opts.shirt); if (this.sleeveIsTop) set(PART.SLEEVE, opts.shirt);
    set(PART.BOTTOM, opts.pants); if (opts.pants && pal[PART.SHIN] === pal[PART.BOTTOM]) set(PART.SHIN, opts.pants);
    set(PART.HAIR, opts.hair);
    // kůže i holé paže a nohy (díly v barvě kůže)
    if (opts.skin) for (const p of [PART.SKIN, PART.SLEEVE, PART.SHIN]) if (p === PART.SKIN || pal[p] === pal[PART.SKIN]) this.palette[p].set(opts.skin);
  }

  /** účes: v uniformě záchranky a policie a ve výstražném svršku jsou dlouhé vlasy sepnuté */
  private hairOf(opts: AvatarOpts): HairStyle | undefined {
    const service = opts.careerUniform === 'ems-duty' || opts.careerUniform === 'police-duty' || isHivis(this.lookHex[PART.TOP]);
    return service ? tiedHair(opts) : opts.hairStyle;
  }

  /** síť a kostra archetypu (sdílená geometrie z keše) */
  private build(arch: number, hair: HairStyle | undefined, scale: number): void {
    this._arch = arch;
    this._hair = hair;
    this._scale = scale;
    this._dims = bodyDims(ARCHETYPES[arch].body);
    this._bones = makeBones(this._dims);
    this.handBones = makeHandBones(this._dims, proportions(BODIES[ARCHETYPES[arch].body]).armR, this._bones);
    const mesh = new THREE.SkinnedMesh(acquireAvatarGeometry(arch, hair, this.kit), this.material);
    mesh.name = 'avatar';
    mesh.add(this._bones[BONE.PELVIS]);
    mesh.updateMatrixWorld(true);
    mesh.bind(new THREE.Skeleton([...this._bones, ...this.handBones]));
    // až po navázání: klidová poloha sítě má prsty i palec natažené
    for (const side of [0, 1] as const) curlHand(this.handBones, side, this._dims.armTilt, this.curls[side]);
    mesh.castShadow = true;
    mesh.customDepthMaterial = shadowDepth.skinned;
    // pevná obalová koule (stání, sezení s počátkem na sedáku, plavání s rukama nad hlavou)
    mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, this._dims.height * 0.35, 0), this._dims.height * 0.95);
    this._mesh = mesh;
    this.root.add(mesh);
    this.root.scale.setScalar(scale);
    if (this.trafficUniformPalette) this.attachTrafficGear();
    if (this.fp) this._bones[BONE.SPINE].scale.setScalar(1e-3);
    if (this.kayakVest) {
      // Nová kostra může mít jiné rozměry hlavy i trupu.
      this.kayakVest.geometry.dispose();
      this.kayakHelmet?.geometry.dispose();
      this.kayakGearMaterial?.dispose();
      this.buildKayakGear();
    }
  }

  /** Neutrální plovací vesta a vodácká přilba; vybavení se ukáže jen v kajaku. */
  private buildKayakGear(): void {
    // Plovací vesta obepíná trup podle skutečných rozměrů těla: dole u pasu, nahoře pod pažemi, s popruhy a rameny.
    const pos = this._mesh.geometry.attributes.position, skin = this._mesh.geometry.attributes.skinIndex, { chestY, shoulderX, shoulderY } = this._dims;
    let wide = 0, front = 0, back = 0;
    for (let i = 0; i < pos.count; i++) {
      const bone = skin.getX(i), y = pos.getY(i) - chestY;
      if ((bone !== BONE.CHEST && bone !== BONE.SPINE) || y < -0.2 || y > 0.08) continue;
      wide = Math.max(wide, Math.abs(pos.getX(i))); front = Math.max(front, pos.getZ(i)); back = Math.max(back, -pos.getZ(i));
    }
    const vest = new ColorGeo(), mid = (front - back) / 2, deep = (front + back) / 2 + 0.035, top = shoulderY - chestY - 0.06;
    wide += 0.028;
    const ring = (from: number, to: number, grow: number, color: string) => {
      const g = new THREE.CylinderGeometry(1, 1, to - from, 14, 1, grow > 0);
      // plochý ovál: boky jsou rovnější než u elipsy, aby trup neprorážel v rozích
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), z = p.getZ(i), k = x || z ? (x ** 4 + z ** 4) ** -0.25 : 0;
        p.setXYZ(i, x * k * (wide + grow), p.getY(i) + (from + to) / 2, z * k * (deep + grow) + mid);
      }
      g.computeVertexNormals();
      vest.add(g, color);
    };
    ring(-0.2, top, 0, '#ed9b27');
    ring(-0.13, -0.105, 0.006, '#33373a');
    ring(-0.01, 0.015, 0.006, '#33373a');
    vest.box(0.012, top + 0.2, 0.01, 0, (top - 0.2) / 2, mid + deep + 0.004, '#33373a');
    // popruh leží na rameni a šikmo sbíhá k hornímu okraji vesty vpředu i vzadu
    const lift = shoulderY - chestY + 0.032, flat = 0.06, run = deep - 0.012 - flat, drop = lift - top + 0.02;
    for (const sx of [-1, 1]) {
      vest.box(0.075, 0.024, flat * 2 + 0.01, sx * shoulderX * 0.5, lift, mid, '#ed9b27');
      for (const sz of [-1, 1]) vest.box(0.075, 0.024, Math.hypot(run, drop), sx * shoulderX * 0.5, lift - drop / 2, mid + sz * (flat + run / 2), '#ed9b27', sz * Math.atan2(drop, run));
    }
    // Helma je větší než nejvyšší účes, vlasy pod ní nejsou vidět.
    const helmet = new ColorGeo();
    const dome = new THREE.SphereGeometry(1, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.56);
    dome.scale(0.142, 0.15, 0.164);
    dome.translate(0, 0.195, 0.004);
    // Vykroj čelo nad obočím, ale po stranách nech přilbu přes uši.
    const head = proportions(BODIES[ARCHETYPES[this._arch].body]), rim = head.headY + head.headR * 0.49 - this._dims.neckY;
    const points = dome.attributes.position, bottom = 0.195 + 0.15 * Math.cos(Math.PI * 0.56);
    for (let i = 0; i < points.count; i++) {
      const y = points.getY(i), front = smoothstep(0.045, 0.118, points.getZ(i));
      points.setY(i, y + front * (rim - bottom) * (0.345 - y) / (0.345 - bottom));
    }
    dome.computeVertexNormals();
    helmet.add(dome, '#e8e7d8');
    helmet.box(0.2, 0.014, 0.04, 0, rim, 0.146, '#45494a');
    this.kayakGearMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78 });
    this.kayakVest = new THREE.Mesh(vest.build(), this.kayakGearMaterial);
    this.kayakHelmet = new THREE.Mesh(helmet.build(), this.kayakGearMaterial);
    this.kayakVest.name = 'kayak-life-vest';
    this.kayakHelmet.name = 'kayak-helmet';
    this.kayakVest.castShadow = this.kayakHelmet.castShadow = true;
    this._bones[BONE.CHEST].add(this.kayakVest);
    this._bones[BONE.HEAD].add(this.kayakHelmet);
    this.updateKayakGear(this.state === 'kayak');
  }

  private updateKayakGear(active: boolean): void {
    if ((active || this.helmet) && !this.kayakVest) this.buildKayakGear();
    if (!this.kayakVest || !this.kayakHelmet) return;
    if (this.kayakVest) {
      if (this.kayakVest.parent !== this._bones[BONE.CHEST]) this._bones[BONE.CHEST].add(this.kayakVest);
      this.kayakVest.visible = active;
    }
    if (this.kayakHelmet) {
      if (this.kayakHelmet.parent !== this._bones[BONE.HEAD]) this._bones[BONE.HEAD].add(this.kayakHelmet);
      this.kayakHelmet.visible = active || this.helmet;
    }
    this.syncGear();
  }

  /** Sportovní přilba přes jakýkoli vzhled, v Ultra s vlasy schovanými pod ní. */
  setHelmet(on: boolean): void {
    if (this.disposed || on === this.helmet) return;
    this.helmet = on;
    this.updateKayakGear(this.state === 'kayak');
  }

  /**
   * Nový vzhled za běhu (menu vzhledu, obchod). Stejný archetyp, účes a měřítko = jen barvy; jinak se vymění síť
   * a kostra uvnitř `root` (stav animace a pohled z první osoby zůstávají).
   */
  setLook(opts: AvatarOpts): void {
    if (this.disposed) return;
    this.own = opts;
    this.wear(this._duty ? dutyOpts(opts, this._duty) : opts);
  }

  /** Služební oděv role v misi (`null` = vlastní vzhled). Nic se neukládá; změna vlastního vzhledu se projeví po službě. */
  setDuty(duty: Duty | null): void {
    if (this.disposed || duty === this._duty) return;
    this._duty = duty;
    this.wear(duty ? dutyOpts(this.own, duty) : this.own);
  }
  get duty(): Duty | null { return this._duty; }

  private wear(opts: AvatarOpts): void {
    const wasSwimming = this.swimPalette !== null;
    this.setSwimKit(false);
    this.setPalette(opts);
    if (this.trafficUniformPalette) {
      this.trafficUniformPalette = this.palette.map(c => c.clone());
      this.applyTrafficPalette();
    }
    const arch = opts.arch ?? archetypeIndex(0, CUT.CASUAL), scale = opts.scale ?? 1, hair = this.hairOf(opts);
    if (arch === this._arch && hair === this._hair && scale === this._scale && (this._duty ?? undefined) === this.kit) {
      this.setRankBadge(opts.careerUniform, opts.careerBadge);
      this.setSwimKit(wasSwimming);
      if (this.wantsDetail) this.syncUltra();
      return;
    }
    const keepHeroCostume = this.heroCostume !== null;
    this.setHeroCostume(false);
    this.clearRankBadge();
    this.teardown();
    this.kit = this._duty ?? undefined;
    this.build(arch, hair, scale);
    this.setRankBadge(opts.careerUniform, opts.careerBadge);
    if (this.gloveColor) this.setBoxingGloves(this.gloveColor);
    if (this.headguardColor) this.setBoxingHeadguard(this.headguardColor);
    if (this.mittColor) this.setFocusMitts(this.mittColor);
    if (keepHeroCostume) this.setHeroCostume(true);
    this.apply(this.out);
    this.setSwimKit(wasSwimming);
    if (this.wantsDetail) this.syncUltra();
  }

  private setRankBadge(uniform: CareerUniform | undefined, badge?: AvatarOpts['careerBadge']): void {
    this.uniformed = uniform !== undefined;
    const service = uniform === 'ems-duty' ? 'ambulance' : uniform === 'police-duty' ? 'police' : null;
    const rank = service && badge?.service === service && Number.isFinite(badge.rank) ? Math.min(3, Math.max(1, Math.floor(badge.rank))) : 0;
    const key = rank ? `${service}:${rank}` : '';
    if (key === this.rankBadgeKey) return;
    this.clearRankBadge();
    if (!service || !rank) return;

    const bars: THREE.BufferGeometry[] = [];
    for (let i = 0; i < rank; i++) {
      const bar = new THREE.BoxGeometry(0.12, 0.014, 0.012);
      bar.translate(0, 0.035 + i * 0.023, 0.13);
      bars.push(bar);
    }
    const geometry = mergeGeometries(bars, false);
    for (const bar of bars) bar.dispose();
    if (!geometry) return;
    const material = new THREE.MeshStandardMaterial({
      color: service === 'ambulance' ? 0x20394d : 0xdde4e9,
      metalness: service === 'police' ? 0.35 : 0.05, roughness: 0.48,
    });
    const marker = this.rankBadge = new THREE.Mesh(geometry, material);
    marker.name = 'career-rank-insignia';
    marker.castShadow = false;
    marker.receiveShadow = false;
    marker.frustumCulled = false;
    this._bones[BONE.CHEST].add(marker);
    this.rankBadgeKey = key;
    this.syncGear();
  }

  private clearRankBadge(): void {
    if (!this.rankBadge) { this.rankBadgeKey = ''; return; }
    this.rankBadge.removeFromParent();
    this.rankBadge.geometry.dispose();
    (this.rankBadge.material as THREE.Material).dispose();
    this.rankBadge = null;
    this.rankBadgeKey = '';
  }

  /** Přidá původní výstroj k C1a kostře; každý díl následuje hlavu, pánev nebo chodidlo. */
  setHeroCostume(enabled: boolean): void {
    if (enabled === (this.heroCostume !== null) || this.disposed) return;
    if (enabled) this.heroCostume = new HeroCostume(this._bones, this.dims);
    else { this.heroCostume?.dispose(); this.heroCostume = null; }
    this.syncGear();
  }

  setHeroMotion(dt: number, gliding: boolean, windX: number, windZ: number, compression: number): void {
    this.heroCostume?.update(dt, gliding, windX, windZ, compression);
  }

  /** odebere síť a uvolní kostru a referenci na geometrii (materiál zůstává) */
  private teardown(): void {
    this.clearRankBadge();
    this.dropWaiting();
    this.dropUltra();
    this._mesh.removeFromParent();
    this._mesh.skeleton.dispose();
    releaseAvatarGeometry(this._arch, this._hair, this.kit);
  }

  /** NPC podle vzhledu z generátoru C1a (`generatePerson`) */
  static fromLook(look: Pick<PersonLook, 'arch' | 'palette' | 'scale'>): Avatar {
    return new Avatar({ arch: look.arch, palette: look.palette, scale: look.scale });
  }

  /** výška postavy v metrech */
  get height(): number { return this.dims.height * this.scale; }

  /** barva oblečení (obchod) */
  get shirtColor(): THREE.Color { return this.palette[PART.TOP]; }
  setShirt(c: THREE.Color): void {
    this.palette[PART.TOP].copy(c);
    if (this.sleeveIsTop) this.palette[PART.SLEEVE].copy(c);
  }

  /** Temporary duty uniform without changing the player's saved civilian appearance. */
  setTrafficUniform(on: boolean): void {
    if (this.disposed) return;
    if (on) {
      if (!this.trafficUniformPalette) this.trafficUniformPalette = this.palette.map(c => c.clone());
      this.applyTrafficPalette();
      this.attachTrafficGear();
      this.syncGear();
      return;
    }
    const original = this.trafficUniformPalette;
    if (!original) return;
    original.forEach((color, i) => this.palette[i].copy(color));
    this.trafficUniformPalette = null;
    this.trafficCap?.removeFromParent();
    this.trafficBaton?.removeFromParent();
    this.syncGear();
  }

  private applyTrafficPalette(): void {
    // Generic fluorescent outerwear over a dark-blue uniform; no insignia, text or copied logo.
    this.palette[PART.TOP].set('#d9e944');
    this.palette[PART.SLEEVE].set('#203754');
    this.palette[PART.BOTTOM].set('#17283d');
    this.palette[PART.SHIN].set('#17283d');
    this.palette[PART.SHOES].set('#111820');
    this.palette[PART.ACCENT].set('#d8d7c9');
  }

  /** Attach a generic dark cap independently of traffic equipment. */
  attachPoliceCap(): void {
    if (!this.trafficCap) {
      const body = new THREE.CylinderGeometry(0.095, 0.095, 0.06, 8);
      body.translate(0, 0.02, 0);
      const brim = new THREE.BoxGeometry(0.2, 0.018, 0.14);
      brim.translate(0, -0.018, 0.065);
      const capGeometry = mergeGeometries([body, brim])!;
      body.dispose(); brim.dispose();
      this.trafficCap = new THREE.Mesh(capGeometry, new THREE.MeshStandardMaterial({ color: '#1b3048', roughness: 0.8 }));
      this.trafficCap.name = 'police-cap';
      this.trafficCap.castShadow = false;
      this.trafficCap.frustumCulled = false;
    }
    const head = this.bones[BONE.HEAD];
    this.trafficCap.removeFromParent();
    head.add(this.trafficCap);
    this.trafficCap.position.set(0, this.dims.height - this.dims.neckY - 0.015, 0);
  }

  private attachTrafficGear(): void {
    this.attachPoliceCap();
    if (!this.trafficBaton) {
      this.trafficBaton = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.46, 6), new THREE.MeshBasicMaterial({ color: '#fff0a8', toneMapped: false }));
      this.trafficBaton.name = 'traffic-baton';
      this.trafficBaton.castShadow = false;
      this.trafficBaton.frustumCulled = false;
    }
    const hand = this.bones[BONE.R_FOREARM];
    this.trafficBaton.removeFromParent();
    hand.add(this.trafficBaton);
    const reach = this.dims.forearm + this.dims.handLen * 0.3;
    this.trafficBaton.position.set(-Math.sin(this.dims.armTilt) * reach, -Math.cos(this.dims.armTilt) * reach, 0);
    this.trafficBaton.rotation.set(0, 0, Math.PI - this.dims.armTilt);
  }

  /**
   * Pohled z první osoby: kamera je uvnitř hlavy a ramena by ořízla přední rovina kamery, proto se trup od pasu
   * nahoru (páteř a její potomci: hrudník, hlava, paže) stáhne do bodu. Pohledem dolů jsou vidět nohy.
   */
  set firstPerson(on: boolean) {
    if (on === this.fp) return;
    this.fp = on;
    this.showOwnBody();
  }
  get firstPerson(): boolean { return this.fp; }

  /** V první osobě nechá podrobné postavě paže (řidič s rukama na volantu); jednoduchá postava se chová jako bez toho. */
  set firstPersonArms(on: boolean) {
    if (on === this.fpArms) return;
    this.fpArms = on;
    this.showOwnBody();
  }
  get firstPersonArms(): boolean { return this.fpArms; }

  private showOwnBody(): void {
    const arms = this.fp && this.fpArms && this.ultra !== null;
    this.bones[BONE.SPINE].scale.setScalar(this.fp && !arms ? 1e-3 : 1);
    const head = this.bones[BONE.HEAD].scale.setScalar(arms ? 1e-3 : 1);
    if (this.ultra && !arms) head.copy(this.ultra.headScale);
    this.ultra?.setFirstPerson(arms);
  }

  /**
   * Póza pro snímek. `speed` v m/s (u kola a šlapadla rychlost vozidla → kadence šlapání), `state` podle situace:
   * ground, air, swim, sit, lounge, bike, bmx, scooter, pedalo, paddleboard, paddleboardKneel, rowboat, sled, freefall,
   * canopy a policeStop/policeCaution/policeGo. `ride` nastaví geometrii vozidla.
   */
  animate(dt: number, speed: number, state: AvatarState = 'ground', ride?: RideRig, phase = 0, fitnessRig?: FitnessPoseRig, basketballAction: BasketballPoseAction = 'dribble', climb?: ClimbPoseTargets | WallClimbTargets): void {
    if (this.disposed) return;
    this.boxingGap += Math.max(0, dt);
    if (state !== this.state) {
      const done = smoothstep(0, 1, this.fadeT / this.fade);
      if (this.grips) this.released = { grips: this.grips, weight: done };
      else if (this.released) this.released.weight *= 1 - done;
      if (this.state !== null) { copyPose(this.out, this.from); this.fadeT = 0; }
      if (this.state !== null && !this.fresh && (this.armsFrom || POLES.has(state) || POLES.has(this.state))) this.armsFrom = { start: this.poleArms().map((b) => b.quaternion.clone()), goal: null };
      this.fade = isWorkState(state) || isWorkState(this.state) ? WORK_FADE : state === 'paddleboardKneel' || this.state === 'paddleboardKneel' ? KNEEL_FADE : FADE;
      // první póza po vytvoření platí hned (pacient už leží, záchranář už klečí)
      if (this.fresh && isWorkState(state)) { this.fadeT = this.fade; this.released = null; }
      // Dokončená otočka je pro následné lineární prolnutí totéž co nulový úhel.
      if (this.state === 'roll') this.from.rot[BONE.PELVIS*3] %= Math.PI*2;
      if (this.state === 'roll' && this.from.rot[BONE.PELVIS*3] > Math.PI) this.from.rot[BONE.PELVIS*3] -= Math.PI*2;
      this.state = state;
      // Při dosednutí do kajaku mají být dlaně hned na žerdi; prolínání by je na několik snímků odlepilo.
      if (state === 'kayak') this.fadeT = this.fade;
    }
    // z ruky na ruku míč přechází plynule sám, ostatní změny (střela, obrana) se prolnou jako nová póza
    const hold = state !== 'basketball' ? null : basketballAction === 'gather' ? 'dribble' : basketballAction;
    if (hold && this.ballHold && hold !== this.ballHold) {
      if (this.grips) this.released = { grips: this.grips, weight: 1 };
      copyPose(this.out, this.from); this.fadeT = 0; this.fade = BALL_FADE;
    }
    this.ballHold = hold;
    if (dt > 0) this.fresh = false;
    if (this.fadeT >= this.fade) this.released = null;
    this.grips = null; this.atDesk = false;
    if (this.pedalo) this.pedalo.visible = false;
    this.updateKayakGear(state === 'kayak');
    this.rim = null;
    this.time += dt;
    const d = this.dims, k = 1 / this.scale, sp = Math.max(0, speed) * k;
    const tgt = this.target;
    switch (state) {
      case 'ground': {
        const gp = gaitParams(sp, d.height);
        gp.natural = this.ultra !== null;
        this.phase = advanceGait(this.phase, sp * dt, gp);
        idlePose(d, this.time, this.idle);
        const w = smoothstep(0.05, 0.6, sp);
        if (w > 0) blendPose(this.idle, gaitPose(d, this.phase, gp, tgt), w, tgt);
        else copyPose(this.idle, tgt);
        break;
      }
      case 'policeStop': case 'policeCaution': case 'policeGo':
        policeControlPose(d, state === 'policeCaution' ? 'caution' : state === 'policeGo' ? 'go' : 'stop', this.time, tgt);
        break;
      case 'roll': case 'hardLand': landingPose(d, state === 'roll', phase, tgt); break;
      case 'punch': punchPose(d, phase, tgt); break;
      case 'guard': guardPose(d, tgt); break;
      case 'sled': sledPose(d, tgt); break;
      case 'skiClassic': case 'skiDouble': case 'skiDownhill': case 'skiPlow': {
        const at = (p: Vec3): Vec3 => [p[0] * k, p[1] * k, p[2] * k], tips = this.poleTips;
        this.grips = skiGrips(d, state, phase, tips && [at(tips[0]), at(tips[1])]);
        skiPose(d, state, phase, tgt, this.grips, [this.skiFeet[0] * k, this.skiFeet[1] * k], smoothstep(0, 0.8, speed));
        break;
      }
      case 'horse': this.grips = horsePose(d, k, this.time, tgt); break;
      case 'paddleboard': case 'paddleboardKneel':
        this.grips = supPose(d, state === 'paddleboardKneel', ride?.sup ?? SUP_IDLE, k, tgt);
        break;
      case 'rowboat': this.grips = rowPose(d, phase, ride?.oars ?? null, k, this.time, tgt); break;
      case 'skate':
        this.phase = (this.phase + dt * Math.min(0.95, sp * 0.18)) % 1;
        iceSkatePose(d, this.phase * Math.PI * 2, smoothstep(0.1, 4.5, sp), tgt);
        break;
      case 'air': airPose(d, tgt); break;
      case 'basketball': {
        const gp = gaitParams(sp, d.height, [1.5, 2.6]), b = this.ball; // na hřišti se popobíhá, dlouhý krok chůze by vypadal jako výpad
        this.phase = advanceGait(this.phase, sp * dt, gp);
        this.grips = basketballPose(d, basketballAction, phase, { at: [b.at[0] * k, b.at[1] * k, b.at[2] * k], r: b.r * k }, this.phase, gp, smoothstep(0.05, 0.6, sp), tgt);
        break;
      }
      case 'freefall': jumpPose(false, phase, tgt); break; // phase 1 = pasažér tandemu, 2 = instruktor
      case 'canopy': this.grips = canopyPose(d, phase, tgt, this.toggles); break;
      case 'bungeePlatform': bungeePlatformPose(d, this.time, tgt); break;
      case 'bungee': bungeePose(d, this.bungee ?? BUNGEE_HANG, this.time, tgt); break;
      case 'lounge': loungePose(d, this.time, tgt); break;
      case 'swim': swimPose(d, this.time, smoothstep(0.15, 1.1, sp), tgt); break;
      case 'bmx': this.grips = bmxPose(d, this.bmx, k, this.time, tgt); break;
      case 'kayak': {
        // bez pádla z lodi (vzdálený člověk, náhled) drží žerď v klidu před sebou
        const [y, z] = ride?.grip ?? [0.48, 0.42], rig: PaddleRig = ride?.paddle ?? { grips: [[0.33, y, z], [-0.33, y, z]] };
        const at = (g: Readonly<[number, number, number]>): [number, number, number] => [g[0] * k, g[1] * k, g[2] * k];
        const held: PaddleRig = { grips: [at(rig.grips[0]), at(rig.grips[1])], bench: rig.bench };
        paddlePose(d, held, this.time, tgt, this.scale);
        if (rig.bench === undefined) this.grips = paddleGrips(held);
        break;
      }
      case 'pullup': case 'dip': case 'bench': {
        const rig = fitnessRig && Object.fromEntries(Object.entries(fitnessRig).map(([key, value]) => [key, typeof value === 'number' ? value * k : value])) as FitnessPoseRig;
        fitnessPose(d, state, phase, tgt, rig);
        break;
      }
      case 'lie': case 'sitSupport': case 'kneel': case 'push': case 'hose': case 'tool': {
        const gp = gaitParams(sp, d.height);
        gp.natural = this.ultra !== null;
        if (state === 'push') this.phase = advanceGait(this.phase, (this.work?.reverse ? -sp : sp) * dt, gp);
        this.grips = workPose(d, state, this.work, k, this.time, this.phase, gp, smoothstep(0.05, 0.6, sp), tgt);
        break;
      }
      case 'tableTennis': {
        const gp = gaitParams(sp, d.height), move = smoothstep(0.05, 0.6, sp), hands = this.bat;
        gp.natural = this.ultra !== null;
        if (!hands) { idlePose(d, this.time, tgt); break; }
        const at = (g: HandGrip): HandGrip => ({ ...g, at: [g.at[0] * k, g.at[1] * k, g.at[2] * k] }), left = at(hands.left), right = at(hands.right);
        this.phase = advanceGait(this.phase, sp * dt, gp);
        this.grips = tennisPose(d, { left, right }, this.phase, gp, move, tgt);
        for (const [side, g] of this.grips.entries()) this.batAt[side].set(g.at[0], g.at[1], g.at[2]);
        break;
      }
      case 'kick': case 'sideFoot': case 'header': case 'thighTouch': case 'vault': case 'ledge': case 'keeperSave': case 'keeper':
      case 'skateboard': case 'dribbleFeet': case 'defend': case 'celebrate': case 'dejected': {
        const gp = gaitParams(sp, d.height);
        gp.natural = this.ultra !== null;
        if (state === 'dribbleFeet') this.phase = advanceGait(this.phase, sp * dt, gp);
        sportPose(d, state, this.sport, k, phase, this.time, this.phase, gp, smoothstep(0.05, 0.6, sp), tgt);
        break;
      }
      case 'climb':
        if (climb && 'slope' in climb) this.grips = wallClimbPose(d, climb, tgt);
        else if (climb) climbPose(d, climb, tgt); else idlePose(d, this.time, tgt);
        break;
      default: {
        const base = ride ?? RIDE_RIGS[state];
        const crankScale = state === 'pedalo' && !ride ? d.height / 1.78 : k;
        const rig: RideRig = {
          crank: base.crank && [base.crank[0] * crankScale, base.crank[1] * crankScale], crankR: base.crankR * crankScale,
          grip: base.grip && [base.grip[0] * k, base.grip[1] * k], recline: base.recline, wheelGrip: base.wheelGrip, footwell: base.footwell,
          bar: base.bar && { half: base.bar.half * k, turn: base.bar.turn, behind: base.bar.behind * k },
        };
        if (base.wheelRim && base.wheelGrip) {
          // věnec je v metrech, póza v měřítku kostry
          const [half, y, z] = base.wheelGrip;
          rig.wheelGrip = [half * k, y * k, z * k]; rig.wheelRim = this.rim = { ...base.wheelRim, radius: base.wheelRim.radius * k };
          this.rimAt.set(0, y * k, z * k);
        } else if (base.hands && !base.wheelGrip) {
          const at = (g: HandGrip): HandGrip => ({ ...g, at: [g.at[0] * k, g.at[1] * k, g.at[2] * k] });
          this.atDesk = state !== 'bike'; // na kole postava v kabině není
          rig.hands = this.grips = [at(base.hands[0]), at(base.hands[1])];
        }
        // kadence: kolo ~1 otáčka na 4,5 m (nejvýš 1,5 ot/s), šlapadlo ~1 otáčka na 2,2 m
        const rev = state === 'bike' ? Math.min(speed / 4.5, 1.5) : state === 'pedalo' ? Math.min(speed / 2.2, 1.3) : 0;
        // dopředu: pedál vpředu klesá
        this.crank = base.turn ?? this.crank - rev * dt * Math.PI * 2;
        ridePose(d, state, rig, this.crank, this.time, tgt);
        if (state === 'pedalo' && rig.crank) {
          if (!this.pedalo) this.root.add(this.pedalo = new PedaloDrive());
          this.pedalo.visible = true;
          this.pedalo.pose(d, rig, this.crank);
          this.grips = [pedaloGrip(k)];
        }
      }
    }
    if (state === 'kayak') copyPose(tgt, this.out);
    else if (this.fadeT < this.fade) {
      this.fadeT += dt;
      blendPose(this.from, tgt, smoothstep(0, 1, this.fadeT / this.fade), this.out);
    } else copyPose(tgt, this.out);
    if (this.boxingGap < .2) blendPose(this.boxingLast, this.out, smoothstep(0, 1, this.boxingGap / .2), this.out);
    if (state === 'roll' || state === 'hardLand') supportLanding(d, this.out);
    this.apply(this.out);
    const from = this.standingFrom;
    if (from) {
      from.time += dt;
      const weight = 1 - smoothstep(0, .45, from.time);
      this.bones[0].position.lerp(from.pelvis, weight);
      this.bones.forEach((b,i) => b.quaternion.slerp(from.rotations[i],weight));
      if (!weight) this.standingFrom = null;
    }
    if (this.assessmentPose) this.applyAssessmentPose();
    this.applyCarryingPose(dt);
    this.fadeSnack(dt, state);
    this.moveUltra(dt, speed, state, from !== null);
    if (!this.ultra) this.curlHands(dt);
    this.holdSnack();
  }

  /** Úchopy pálky a volné ruky pro pózu tableTennis (metry v soustavě postavy). */
  setBat(hands: TennisHands): void { this.bat = hands; }

  /** Basketbalový míč pro pózu basketball: střed a poloměr (metry v soustavě postavy). */
  setBall(ball: HeldBall): void { this.ball = ball; }

  /** Podrobnosti sportovních póz (kick, vault, keeperSave, skateboard…); null = výchozí. Fáze jde do `animate`. */
  setSport(sport: SportPose | null): void { this.sport = sport; }

  /** Podíly fází skoku na laně (stav `bungee`); null = volné houpání. */
  setBungee(pose: BungeePose | null): void { this.bungee = pose; }

  /** Pro příští `animate` v soustavě postavy (m): hroty levé a pravé hole, podle nich ruce natočí madla, a výšky lyží pod botami. */
  setSkis(tips: readonly [Vec3, Vec3], feet: readonly [number, number]): void { this.poleTips = tips; this.skiFeet = feet; }

  /** Střed předmětu v dlani (0 levá, 1 pravá) ve světě podle skutečné polohy ruky; matice kostí musí být čerstvé. */
  palmAt(side: number, out: THREE.Vector3): THREE.Vector3 {
    if (this.ultra) return this.ultra.palm(side, out);
    const d = this.dims, l = d.handLen * 0.5;
    return wristOf(this.handBones, side).localToWorld(out.set((side ? -1 : 1) * Math.sin(d.armTilt) * l, -Math.cos(d.armTilt) * l, 0));
  }

  /** Místo mezi palcem a špičkami prstů (0 levá, 1 pravá) ve světě, kde ruka drží sousto z tácku; matice kostí musí být čerstvé. */
  pinchAt(side: number, out: THREE.Vector3): THREE.Vector3 {
    return this.ultra ? this.ultra.pinch(side, out) : pinchPoint(this.handBones, side, this.dims, out);
  }

  /** Podrobnosti pracovních póz lie, sitSupport, kneel, push, hose a tool (cíle rukou, výška podložky…); null = výchozí. */
  setWork(work: WorkPose | null): void { this.work = work; }

  /** stažení řidiček padáku pro stav `canopy` */
  setToggles(pull: TogglePull): void { this.toggles = pull; }

  /** jízda na BMX pro stav `bmx`: kliky, řídítka a postoj */
  setBmx(ride: BmxRide): void { this.bmx = ride; }

  /** doladění pózy podrobné postavy; bez Ultra nic nedělá */
  private moveUltra(dt: number, speed: number, state: AvatarState | 'boxing', standing = false): void {
    this.restT = state === 'ground' && speed < 0.05 ? this.restT + dt : 0;
    if (this.waiting && this.unseen) this.showWaiting();
    if (this.bag) this.bag.visible = CARRIES_BAG.has(state) && !this._bones[BONE.CHEST].children.some((o) => o.visible && o.name === 'courier-backpack');
    this.ultra?.move({
      dt, speed, state, phase: this.phase, root: this.root, ground: this.ground,
      body: !standing && !this.assessmentPose, arms: this.carryTotal < 1 && !this.assessmentPose, free: 1 - this.carryTotal, hold: this.trafficUniformPalette !== null,
      cabin: this.atDesk ? 0 : undefined,
      pillow: state === 'lie' ? { y: (this.work?.surface ?? 0.65) / this._scale, weight: smoothstep(0, 1, this.fadeT / this.fade) } : undefined,
      rim: this.rim && !this.carrying ? { at: this.rimAt, ...this.rim, weight: smoothstep(0, 1, this.fadeT / FADE) } : undefined,
    });
    const held = smoothstep(0, 1, this.fadeT / this.fade);
    if (this.released) this.ultra?.grasp(this.released.grips, this.released.weight * (1 - held));
    if (this.grips) this.ultra?.grasp(this.grips, held);
    if (this.carrying && this.ultra) this.graspLoad(this.ultra);
  }

  /** Prsty jednoduché ruky kolem toho, co drží; volná ruka je má lehce pokrčené. */
  private curlHands(dt: number): void {
    const held = smoothstep(0, 1, this.fadeT / this.fade), w = this.carryWeights, front = Math.min(1, w.front), bag = Math.min(1, w.side + w.offer);
    for (const side of [0, 1] as const) {
      let c = this.rim ? 0.95 : this.grips?.[side]?.curl ?? RELAXED;
      c = RELAXED + (c - RELAXED) * held;
      if (this.released) c += ((this.released.grips[side]?.curl ?? RELAXED) - RELAXED) * this.released.weight * (1 - held);
      if (side && this.trafficUniformPalette) c = 0.95;
      if (side) c += (0.95 - c) * bag;
      this.curls[side] = c + (-0.3 - c) * front;
      wristOf(this.handBones, side).quaternion.identity();
      curlHand(this.handBones, side, this.dims.armTilt, this.curls[side]);
    }
    if (this.carryTotal > 0) { this.armsFrom = null; return; }
    if (this.grips && POLES.has(this.state)) this.graspSimple(this.grips, dt);
    else this.loose[0] = this.loose[1] = 0;
    if (this.armsFrom && held >= 1) this.armsFrom = null;
    if (this.armsFrom) this.blendArms(this.armsFrom, held);
  }

  private poleArms(): THREE.Bone[] {
    const b = this.bones;
    return [b[BONE.L_UPPER_ARM], b[BONE.L_FOREARM], wristOf(this.handBones, 0), b[BONE.R_UPPER_ARM], b[BONE.R_FOREARM], wristOf(this.handBones, 1)];
  }

  /**
   * Přechod na žerď nebo z ní: paže vyjdou z polohy, ve které opravdu byly. Póza a úchop mohou mít předloktí stočené skoro
   * opačně, proto se směr otáčení zvolí na začátku a drží (`slerp` by uprostřed přeskočil na druhou stranu).
   */
  private blendArms(arms: NonNullable<Avatar['armsFrom']>, held: number): void {
    const bones = this.poleArms(), before = arms.goal ?? arms.start;
    arms.goal = bones.map((b, i) => {
      const goal = b.quaternion.clone();
      if (goal.dot(before[i]) < 0) goal.set(-goal.x, -goal.y, -goal.z, -goal.w);
      const from = arms.start[i], angle = Math.acos(THREE.MathUtils.clamp(from.dot(goal), -1, 1)), sin = Math.sin(angle);
      if (sin < 1e-4) return goal;
      const a = Math.sin((1 - held) * angle) / sin, c = Math.sin(held * angle) / sin;
      b.quaternion.set(from.x * a + goal.x * c, from.y * a + goal.y * c, from.z * a + goal.z * c, from.w * a + goal.w * c).normalize();
      return goal;
    });
  }

  /** Dlaň jednoduché postavy na úchop: bez natočení zápěstí by žerď ležela vedle pěsti. Ostatní náčiní
   * (vesla, pálka, poutka, proudnice …) se kreslí v ose předloktí (`palmPoint`), tam ruka zůstává rovně. */
  private graspSimple(grips: readonly HandGrip[], dt: number): void {
    grips.forEach((g, side) => {
      reachSimple(this.bones, wristOf(this.handBones, side), this.dims, side as 0 | 1, g, 1 / this._scale, 1, snackAim);
      // na co paže nedosáhne, to ruka pustí a po přiblížení zase uchopí
      this.loose[side] = THREE.MathUtils.damp(this.loose[side], smoothstep(LET_GO[0], LET_GO[1], missedBy), 14, dt);
      if (this.loose[side] > 0.01) curlHand(this.handBones, side as 0 | 1, this.dims.armTilt, this.curls[side] += (RELAXED - this.curls[side]) * this.loose[side]);
    });
  }

  /** Podrobné ruce na nákladu. Mezi způsoby nesení přechází cíl, natočení i sevření podle vah, jinak by ruka v půlce škubla. */
  private graspLoad(ultra: UltraFigure): void {
    const w = this.carryWeights, sum = w.side + w.offer + w.front, front = w.front / sum;
    this.root.worldToLocal(this.palmPoint(1, this.carryAt));
    carryTurn.set(0, 0, 0, 0);
    for (const kind of CARRY_KINDS) {
      const q = CARRY_TURN[kind], k = carryTurn.dot(q) < 0 ? -w[kind] : w[kind];
      carryTurn.set(carryTurn.x + q.x * k, carryTurn.y + q.y * k, carryTurn.z + q.z * k, carryTurn.w + q.w * k);
    }
    carryTurn.normalize();
    const palm = carryAxis.set(0, 0, 1).applyQuaternion(carryTurn).toArray(), fingers = carryAxis.set(0, 1, 0).applyQuaternion(carryTurn).toArray();
    const box = this.frontPalm(1), at = box.map((v, i) => (this.carryAt.getComponent(i) + palm[i] * CARRY_HOLLOW) * (1 - front) + v * front) as [number, number, number];
    ultra.grasp([null, { at, fingers, palm, curl: 0.95 - 1.25 * front }], Math.min(1, sum));
    if (w.front) ultra.grasp([{ at: this.frontPalm(0), fingers: FRONT_HOLD.fingers(0), palm: [-1, 0, 0], curl: -0.3 }], Math.min(1, w.front));
  }

  /** Taška v pravé ruce za ucho: `side` visí podél těla, `offer` ji podává před sebe; null = prázdná ruka. */
  setCarry(kind: CarryKind | null): void { this.carry = kind; }
  /** taška je v ruce, nebo ji ruka právě bere či pouští */
  get holding(): boolean { return this.carrying; }
  private get carrying(): boolean { return this.carryWeights.side + this.carryWeights.offer + this.carryWeights.front > 0; }

  /** Může postava v téhle póze držet tašku? */
  get canCarry(): boolean { return this.state === null || CARRY_STATES.has(this.state); }

  /** Nese v tomhle oblečení krabici raději oběma rukama před sebou? */
  get boxInFront(): boolean {
    const { body, cut } = ARCHETYPES[this._arch];
    return !!cutParts(cut).coat && BOX_IN_FRONT.has(BODIES[body].id);
  }
  /** jak moc je náklad před tělem: 0 u boku, 1 před břichem */
  get carryFront(): number {
    const { side, offer, front } = this.carryWeights;
    return front / Math.max(1, side + offer + front);
  }
  private get carryTotal(): number { return Math.min(1, this.carryWeights.side + this.carryWeights.offer + this.carryWeights.front); }
  /** jak moc je náklad natočený podél těla: 1 u boku, 0 napříč při podání a před břichem; mezi nimi se otáčí s rukou */
  get carryAlong(): number {
    const { side, offer, front } = this.carryWeights, sum = side + offer + front;
    return sum ? side / sum : this.carry === 'side' ? 1 : 0;
  }
  /** dlaň na boku krabice nesené před tělem (soustava postavy) */
  private frontPalm(side: 0 | 1): [number, number, number] {
    const k = this.root.scale.x;
    return [(side ? -1 : 1) * FRONT_HOLD.palm / k, FRONT_HOLD.y * this.dims.height - FRONT_HOLD.low / k, FRONT_HOLD.z / k];
  }

  /** Místo v dlani, kterým prochází ucho nesené tašky (svět); u krabice před tělem místo nad jejím středem, kde má držadlo. */
  carryPoint(out = new THREE.Vector3()): THREE.Vector3 {
    this.palmPoint(1, out);
    if (!this.carrying) return out;
    // Podrobná ruka se kolem ucha ohne a předloktí se tím posune: ucho zůstává tam, kam prsty míří.
    if (this.ultra) out.lerp(this.root.localToWorld(carryGrip.copy(this.carryAt)), Math.min(1, this.carryWeights.side + this.carryWeights.offer));
    const front = this.carryFront;
    if (!front) return out;
    this.root.updateWorldMatrix(true, false);
    const k = this.root.scale.x;
    return out.lerp(this.root.localToWorld(carryGrip.set(0, FRONT_HOLD.y * this.dims.height + BAG_HANDLE / k, FRONT_HOLD.z / k)), front);
  }

  private get carryAway(): number {
    const { body, cut } = ARCHETYPES[this._arch];
    return (cutParts(cut).coat && CARRY_AWAY_COAT[BODIES[body].id]) || CARRY_AWAY;
  }

  private applyCarryingPose(dt: number): void {
    const w = this.carryWeights, step = Math.max(0, dt) / (this.carry === 'front' || this.carryFade.front > 0 ? CARRY_FADE_FRONT : CARRY_FADE), upper = this.bones[BONE.R_UPPER_ARM].rotation, fore = this.bones[BONE.R_FOREARM].rotation;
    for (const kind of CARRY_KINDS) {
      const f = this.carryFade;
      f[kind] = Math.min(1, Math.max(0, f[kind] + (this.carry === kind && this.canCarry ? step : -step)));
      w[kind] = smoothstep(0, 1, f[kind]);
    }
    if (!this.carrying) return;
    const total = Math.max(1, w.side + w.offer + w.front), side = w.side / total, offer = w.offer / total, rest = 1 - side - offer;
    // paže s taškou se při chůzi skoro nehoupá a drží ji kousek od stehna
    upper.set(upper.x * (rest + side * 0.2) + offer * CARRY_ANGLES[0], upper.y * rest, upper.z * rest - side * this.carryAway + offer * CARRY_ANGLES[2]);
    fore.set(fore.x * rest - side * 0.1 + offer * CARRY_ANGLES[1], fore.y * rest, fore.z * rest);
    if (w.front) this.holdInFront(w.front / total);
  }

  /** Obě dlaně na bocích krabice; cíle jsou v soustavě hrudníku, kroucení trupu při chůzi je tak nerozhodí. */
  private holdInFront(weight: number): void {
    const chest = this.bones[BONE.CHEST];
    chest.updateWorldMatrix(true, false);
    for (const i of [0, 1] as const) {
      const bone = i ? BONE.R_UPPER_ARM : BONE.L_UPPER_ARM, arm = this.bones[bone];
      const at = chest.worldToLocal(this.root.localToWorld(carryGrip.set(...this.frontPalm(i))));
      armToGrip(this.dims, i, arm.position.toArray(), at.toArray(), 0, -1, frontPose, -0.4, 0.25);
      for (const b of [bone, bone + 1]) {
        const r = this.bones[b].rotation, o = b * 3;
        r.set(r.x + (frontPose.rot[o] - r.x) * weight, r.y + (frontPose.rot[o + 1] - r.y) * weight, r.z + (frontPose.rot[o + 2] - r.z) * weight);
      }
    }
  }

  /**
   * Jídlo nebo pití v ruce, ve stoje i při chůzi; `bite` mění volající každý snímek (0 v klidu, 1 u úst). Ruce se k němu
   * zvednou a spustí plynule. V jiném stavu než `ground` ho postava nedrží.
   */
  setSnack(snack: SnackPose | null): void {
    this.snack = snack;
    // jinou věc vezme ruka, až se s dosavadní spustí
    if (snack && (this.snackW <= 0 || snack.item === this.snackLast?.item)) this.snackLast = snack;
  }

  /**
   * Střed úchopu drženého jídla nebo pití ve světě podle skutečné polohy ruky (+y nahoru, u tácku střed dna a +x podél klobásy)
   * po posledním `animate`. Vrací false, když ho postava nedrží a kreslit se nemá. Sousto z tácku je v `pinchAt(1)`.
   */
  snackAt(outPosition: THREE.Vector3, outQuaternion: THREE.Quaternion): boolean {
    if (!this.snackLast || this.snackW <= 0) return false;
    const h = this.snackHeld, g = h.grips[h.side]!, root = this.root;
    root.updateWorldMatrix(true, true);
    // ruka je při zvedání jinde než cíl: věc se drží jí
    snackAim.set(...g.at);
    this.palmAt(h.side, outPosition);
    root.worldToLocal(outPosition).sub(snackAim).add(h.at);
    root.localToWorld(outPosition);
    root.getWorldQuaternion(outQuaternion).multiply(h.turn);
    return true;
  }

  private fadeSnack(dt: number, state: AvatarState): void {
    if (this.snack && this.snackW <= 0) this.snackLast = this.snack;
    const on = this.snack !== null && this.snack.item === this.snackLast?.item && state === 'ground' && !this.carrying && !this.assessmentPose;
    this.snackW = Math.min(1, Math.max(0, this.snackW + (on ? dt : -dt) / SNACK_FADE));
    if (this.snackW > 0 && this.snackLast) this.bones[BONE.HEAD].rotation.x += snackNod(this.snackLast) * smoothstep(0, 1, this.snackW);
    else if (!this.snack) this.snackLast = null;
  }

  /** rty a sevření prstů té podoby, která je zrovna vidět */
  private snackBody(): SnackBody {
    const u = this.ultra, d = this.dims;
    if (u) return { fine: true, lips: u.lips, ...u.pinchHold(1) };
    const pinch = pinchOffset(this.handBones, 1, d);
    pinch[1] -= THICK / this._scale;
    return { fine: false, lips: snackLips.set(0, d.chinY - d.neckY + 0.024 * d.height, d.lipZ), pinch, curl: PINCH };
  }

  private holdSnack(): void {
    if (!this.snackLast || this.snackW <= 0) return;
    const w = smoothstep(0, 1, this.snackW), { grips } = snackHold(this.bones, this.dims, this.snackLast, 1 / this._scale, this.snackHeld, this.snackBody());
    if (this.ultra) this.ultra.grasp(grips, w);
    else grips.forEach((g, i) => {
      if (!g) return;
      const side = i as 0 | 1;
      g.at = reachSimple(this.bones, wristOf(this.handBones, side), this.dims, side, g, 1 / this._scale, w, snackAim).toArray();
      curlHand(this.handBones, side, this.dims.armTilt, this.curls[side] + (g.curl - this.curls[side]) * w, side && this.snackLast!.item === 'tray' ? w : 0);
    });
  }

  /** Přidá rukavice na zápěstí a přepíše pózu v tomto snímku, aniž by změnil krok hráče. */
  animateBoxing(dt: number, move: BoxingPose = 'guard'): void {
    if (this.disposed) return;
    const entering = this.boxingGap > .1;
    if (entering) copyPose(this.out, this.boxingLast);
    this.boxingGap = 0;
    this.grips = this.released = null; // rukavice nesmí zůstat na nosítkách ani proudnici
    this.time += Math.max(0, dt);
    if (entering || move !== this.boxingMove) {
      this.boxingBlendTime = 0;
      copyPose(this.boxingLast, this.boxingFrom);
      this.boxingMove = move;
      this.boxingMoveTime = 0;
    } else this.boxingMoveTime += Math.max(0, dt);
    boxingPose(this.dims, this.time, move, this.boxingTarget, this.boxingMoveTime);
    if (this.boxingBlendTime < .1) {
      this.boxingBlendTime = Math.min(.1, this.boxingBlendTime + Math.max(0, dt));
      blendPose(this.boxingFrom, this.boxingTarget, this.boxingBlendTime / .1, this.out);
    } else copyPose(this.boxingTarget, this.out);
    copyPose(this.out, this.boxingLast);
    this.apply(this.out);
    this.moveUltra(dt, 0, 'boxing');
  }

  setBoxingGloves(color: string | null): void {
    this.gloves.forEach(g => g.removeFromParent());
    this.gloves = [];
    this.gloveColor = color;
    if (!color) { this.syncGear(); return; }
    for (const index of [BONE.L_FOREARM, BONE.R_FOREARM]) {
      const glove = new THREE.Mesh(gloveGeometry, gloveMaterial(color));
      const sign = index === BONE.L_FOREARM ? 1 : -1;
      const along = this.dims.forearm + this.dims.handLen * .5;
      glove.name = 'boxing-glove';
      glove.scale.set(1.05, (this.dims.handLen * .5 + .035) / .115, 1.2);
      glove.position.set(sign * Math.sin(this.dims.armTilt) * along, -Math.cos(this.dims.armTilt) * along, 0);
      glove.rotation.z = sign * this.dims.armTilt;
      glove.castShadow = true;
      this.bones[index].add(glove);
      this.gloves.push(glove);
    }
    this.syncGear();
  }

  setBoxingHeadguard(color: string | null): void {
    this.headguard?.removeFromParent();
    this.headguard = null;
    this.headguardColor = color;
    if (!color) { this.syncGear(); return; }
    const guard = new THREE.Mesh(guardGeometry, guardMaterial(color));
    guard.scale.set(1.05, .72, .9);
    guard.position.set(0,.12,0);
    guard.castShadow = true;
    this.bones[BONE.HEAD].add(guard);
    this.headguard = guard;
    this.syncGear();
  }

  /** Placed training pads on a coach's hands; they follow the forearm bones during coaching combinations. */
  setFocusMitts(color: string | null): void {
    this.mitts.forEach(m => m.removeFromParent());
    this.mitts = [];
    this.mittColor = color;
    if (!color) return;
    for (const index of [BONE.L_FOREARM, BONE.R_FOREARM]) {
      const mitt = new THREE.Mesh(mittGeometry, mittMaterial(color));
      const sign = index === BONE.L_FOREARM ? 1 : -1;
      const along = this.dims.forearm + this.dims.handLen * .5;
      mitt.name = 'boxing-mitt';
      mitt.scale.set(1.05, (this.dims.handLen * .5 + .035) / .12, .8);
      mitt.position.set(sign * Math.sin(this.dims.armTilt) * along, -Math.cos(this.dims.armTilt) * along, 0);
      mitt.rotation.z = sign * this.dims.armTilt;
      mitt.castShadow = true;
      this.bones[index].add(mitt);
      this.mitts.push(mitt);
    }
  }

  /** Krátký podřep a předklon při herní kontrole pacienta; nejde o klinickou pózu. */
  setAssessmentPose(active: boolean): void { this.assessmentPose = active; }

  private applyAssessmentPose(): void {
    const b = this.bones;
    b[BONE.PELVIS].position.y -= this.dims.height * 0.12;
    b[BONE.SPINE].rotation.x = 0.24;
    b[BONE.HEAD].rotation.x = -0.18;
    for (const [thigh, shin, foot] of [[BONE.L_THIGH, BONE.L_SHIN, BONE.L_FOOT], [BONE.R_THIGH, BONE.R_SHIN, BONE.R_FOOT]]) {
      b[thigh].rotation.x = -0.78;
      b[shin].rotation.x = 1.28;
      b[foot].rotation.x = -0.45;
    }
    for (const [upper, forearm] of [[BONE.L_UPPER_ARM, BONE.L_FOREARM], [BONE.R_UPPER_ARM, BONE.R_FOREARM]]) {
      b[upper].rotation.x = -0.75;
      b[forearm].rotation.x = -0.78;
    }
  }

  setSwimKit(on: boolean): void {
    if (!on) {
      if (this.swimPalette) this.swimPalette.forEach((color, i) => this.palette[i].copy(color));
      const changed = this.swimPalette !== null;
      this.swimPalette = null;
      if (changed && this.wantsDetail) this.syncUltra();
      return;
    }
    if (this.swimPalette || this.trafficUniformPalette || ARCHETYPES[this._arch].cut !== CUT.CASUAL) return;
    this.swimPalette = this.palette.map(color => color.clone());
    this.palette[PART.TOP].setHex(0x244e77);
    this.palette[PART.BOTTOM].setHex(0x183e63);
    for (const part of [PART.SLEEVE, PART.SHIN, PART.SHOES, PART.SOLE]) this.palette[part].copy(this.palette[PART.SKIN]);
    if (this.wantsDetail) this.syncUltra();
  }

  poseSpringboard(rotation: number, form: 'straight' | 'tuck' | 'pike'): void {
    springboardPose(rotation, form, this.out);
    this.apply(this.out);
  }

  /** Náhled nemění stav animace; původní póza zůstává v out. */
  setPhotoPose(pose: PhotoPose): void { this.apply(pose === 'original' ? this.out : photoPose(this.out, pose, this.dims)); }

  /** Držení ovladače dronu; volá se po běžné animaci a její stav nemění. */
  holdRemote(): void { this.apply(remotePose(this.out, this.dims)); }

  private apply(p: PoseOut): void {
    const r = p.rot, b = this.bones;
    for (let i = 0; i < b.length; i++) b[i].rotation.set(r[i * 3], r[i * 3 + 1], r[i * 3 + 2]);
    b[BONE.PELVIS].position.set(0, this.dims.hipY + p.pelvisY, p.pelvisZ);
  }

  /** bříško chodidla ve světových souřadnicích (side 0 = levé); pro měření klouzání (tests/dev/people.mjs) */
  footPoint(side: 0 | 1, out = new THREE.Vector3()): THREE.Vector3 {
    const f = this.bones[side ? BONE.R_FOOT : BONE.L_FOOT];
    f.updateWorldMatrix(true, false);
    return f.localToWorld(out.set(0, -this.dims.ankleY, this.dims.ballZ));
  }

  /** Horní bod hlavy ve světových souřadnicích, včetně natočení při letu. */
  headTopPoint(out = new THREE.Vector3()): THREE.Vector3 {
    const h = this.bones[BONE.HEAD];
    h.updateWorldMatrix(true, false);
    return h.localToWorld(out.set(0, this.dims.height - this.dims.neckY, 0));
  }

  /** Střed dlaně ve světových souřadnicích; pro kontrolu úchopu kajakářského pádla. */
  handPoint(side: 0 | 1, out = new THREE.Vector3()): THREE.Vector3 {
    const forearm = this.bones[side ? BONE.R_FOREARM : BONE.L_FOREARM];
    forearm.updateWorldMatrix(true, false);
    return forearm.localToWorld(out.set(0, -this.dims.forearm + 0.01, 0));
  }

  /** Střed dlaně na konci předloktí; kontrolní bod IK pro úchop hrazdy a bradel. */
  palmPoint(side: 0 | 1, out = new THREE.Vector3()): THREE.Vector3 {
    const f = this.bones[side ? BONE.R_FOREARM : BONE.L_FOREARM], sign = side ? -1 : 1;
    const d = this.dims, along = d.forearm + d.handLen * 0.5;
    f.updateWorldMatrix(true, false);
    return f.localToWorld(out.set(sign * Math.sin(d.armTilt) * along, -Math.cos(d.armTilt) * along, 0));
  }

  wristPoint(side: 0 | 1, out = new THREE.Vector3()): THREE.Vector3 {
    const f = this.bones[side ? BONE.R_FOREARM : BONE.L_FOREARM], sign = side ? -1 : 1;
    const d = this.dims;
    f.updateWorldMatrix(true, false);
    return f.localToWorld(out.set(sign * Math.sin(d.armTilt) * d.forearm, -Math.cos(d.armTilt) * d.forearm, 0));
  }

  /** Brada v souřadnicích světa; používá ji pózový unit test pro kontrolu shybu nad tyčí. */
  chinPoint(out = new THREE.Vector3()): THREE.Vector3 {
    const h = this.bones[BONE.HEAD];
    h.updateWorldMatrix(true, false);
    return h.localToWorld(out.set(0, this.dims.chinY - this.dims.neckY, 0));
  }

  /** uvolní materiál, texturu kostí a referenci na sdílenou geometrii; odebere postavu ze scény */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.offUltra();
    this.heroCostume?.dispose();
    this.heroCostume = null;
    this.pedalo?.dispose();
    this.root.removeFromParent();
    this.teardown();
    if (this.trafficCap) { this.trafficCap.geometry.dispose(); (this.trafficCap.material as THREE.Material).dispose(); this.trafficCap = null; }
    if (this.trafficBaton) { this.trafficBaton.geometry.dispose(); (this.trafficBaton.material as THREE.Material).dispose(); this.trafficBaton = null; }
    this.kayakVest?.geometry.dispose();
    this.kayakHelmet?.geometry.dispose();
    this.kayakGearMaterial?.dispose();
    this.material.dispose();
  }
}
