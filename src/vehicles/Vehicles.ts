import type { Unseen } from './eventParking';
import { showCarGlass } from './cockpitGlass';
import type { Bore } from '../roads/tunnels';
import { physical, type Action } from '../settings/bindings';
import { keyLabel } from '../ui/keyLabels';
import type { DryRoom } from '../city/dryRoom';
import { roadHazard, type RoadHazard } from '../city/pedHazard';
import { modeRules } from '../core/gameMode';
import { besideCar } from './besideCar';
import { brakeOn, litIndicator, rollWheel } from './carLights';
import { arcadeMark, markSurface, wheelMark } from './tireMarksLogic';
import type { TireMarks } from './tireMarks';
import { loadLate } from '../core/loadLate';
import { BeaconGlow } from './beaconGlow';
import { isServiceKind, beaconSides, beaconY, playerBeacon, type ServiceKind } from './beacons';
import { DrowsyDriver } from '../player/fatigue';
import { contactShade } from './contactShade';
import { PARK_MAX_TILT, resetPose, seatOnWheels, wheelPose, type WheelPose } from './wheelGround';
import { drawnSurface } from '../roads/drawnSurface';
import { parkedLook, parkedPlate, parkingSupport, slotKey } from './StreetParking';
import { plateSeed } from './plateSeed';
import { BOAT_REACH, boatShells, openTenders, PLANE_REACH, planeShells, realisticPaint, registerUltraCars, ultraCars, ULTRA_REACH, workCabs } from './carUltra';
import { ultraMode } from '../render/ultraMode';
import type { CarLamps, UltraCarSource } from './ultra/UltraCars';
import { driverRig } from './driverRig';
import { WORK_CABS, type WorkCab } from './ultra/workCabs';
import { clipFront } from './clipGeometry';
import { impairment } from '../player/alcohol';
import * as THREE from 'three';
import { cornerTurn, impactVelocity, pairImpactVelocity, resolveCapsule, separateCapsules, sweepCapsule,
  type CapsuleContact, type CollisionCircle, type CollisionSegment, type VehicleCapsule, type VehiclePose } from './vehicleCollision';
import type { VehicleObstacle } from '../world/Collision';
import type { GameCtx } from '../core/ctx';
import { STICKER_RANGE, placeSticker, taxiSticker } from './taxiSticker';
import type { OwnBody } from './ownCar';
import { carModel, bikeModel, cargoBikeModel, scooterModel, boatModel, kayakModel, raftModel, paddleboardModel, rowboatModel, planeModel, bakeProxy, proxyGeometry, proxyKey, type VehicleModel } from './models';
import { barHands, parkedBikeGeometry, setBikeDetail } from './ultra/bikeDetail';
import { cockpitMesh, dryCabin, DRY_HELM, DRY_PLANE, driverDrop, seatsMesh } from './cockpit';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import { CrashedCar } from '../physics/car/CrashedCar';
import { PlayerCar, limitPedal, roadGrip, type CarPose } from '../physics/car/PlayerCar';
import { cityProbe } from '../physics/car/cityProbe';
import { BODY_SPECS, CAR_SPECS, OPEN_TENDER, PAINT_KEY, TAXI_COLOR, passengerBody, type CarBody, type CarKind, type CarSpec } from './carSpecs';
import { chaseCamera, LONG_BODY } from '../player/longChase';
import { CARGO_BIKE_RIDE, isBicycle, isTwoWheeler, courierWalkingSpeed } from './bikeLogic';
import { carBatchOpaqueGeometry, CarBatch, CAR_GLASS_DIST, CAR_LOD0_DIST, nearestLimit, paintGeometry } from './carBatch';
import { carBodyGeometry } from './carGeometry';
import { clamp, damp, angleDiff, mulberry32, formatKc } from '../core/util';
import { toLocal } from '../geo/proj';
import type { LoadedTile } from '../world/WorldStream';
import { tileKey } from '../data/worldCodec.mjs';
import { Paddling, PaddleSplash } from './Paddling';
import { SupPaddle } from './supPaddle';
import { deepSpot, DRAFT, hullDepth, HULLS, keepAfloat, type DepthAt } from './shoreDepth';
import { depthOffWeirs } from './weirStop';
import { Oars } from './oars';
import { steeringCalm, turbulenceFelt } from '../player/skills';
import { eyePitch, facing, hasEyeView, posedEye } from './boatView';
import { CABIN_FLOOR, PILOT_SEAT, PLANE_KEY, PLANE_UP, POWER_LEVER, YOKE, yokeRim, yokeSteer } from './ultra/planeCabin';
import { Propeller } from './ultra/propeller';
import { PLANE_CABIN, PLANE_DUSK, PlaneLights } from './ultra/planeLights';
import { FlightDisplay, flightData } from './flightDisplay';
import { BOAT_KEY, DECK_Y, HELM, HELM_SEAT, THROTTLE, helmRim } from './ultra/boatHelm';
import { boatBob, wakeBob, boatDrift, planeDrift, turbulence } from '../city/wind';
import { airAttitude, liftFactor, dragCoef, stallSpeed, rotateSpeed, WHEEL_BRAKE, MAX_FLAPS, FLAP_LABELS } from './flightModel';
import { touchdownVerdict, rolloutVerdict } from '../airport/landing';
import { Skydive } from '../sports/Skydive';
import { getLanguage, t, tIn, fmtNum } from '../i18n';
import { bladeHeight, MAINTENANCE_KINDS, WORK_SPEED, type MaintenanceKind } from '../activities/maintenanceLogic';
import { BLADE_AHEAD, BLADE_HALF, bladeGeometry, MAINTENANCE_WHEEL_RADIUS, maintenanceGeometry, maintenanceLights } from './maintenanceModel';
import { playerLamps } from './carLampMesh';
import type { AvatarState, RideRig } from '../player/Avatar';
import { canOfferVehicleExit, planeCrashSpot, vehicleExit } from './vehicleExit';
import { createCarDamage, recordCarImpact, type CarDamageState } from './carDamage';
import { CarDamageDebris } from './carDamageDebris';
import { brakingDecelerationMps2, brakingPitchRad, centreOfGravityHeightM, cornerRollRad, roadSpeedAfterStep, roadFriction, steeringAngleRad, vehicleMassKg, type RoadSurface } from './roadPhysics';
import { GOD_ICE_GRIP, nearestCandidate } from '../modes/godPhysics';
import { advanceStroke, paddleboardBalance, paddleboardNorthBoundary, PADDLE_SPEEDS, rentalAvailability, rentalInSeason, ROWBOAT_FREEBOARD, ROWBOAT_SEAT_Y, strokePower, SUP_FALL_THRESHOLD, waterCraftVelocity, waterLevelBarrier,
  type PaddleCraftKind, type PaddleRentalSite, type RentalAvailability, type StrokeState } from './paddleCraftLogic';
import { certovkaClosed } from './certovkaLimit';
import { riverFlow } from '../world/waterDetail';
import { canDriveOff, pickRideSpot, rideCandidates, RideHazards, runwayPoses, type RideGround, type RideCandidate, type RidePose, type RideSurface, openWaterHeading, BIG_HEIGHT, crowded, wideStart, type RidePerson } from './rideSpawn';
import type { RoadGraph } from '../roads/RoadGraph';
import type { RunwayRec } from '../data/regionTypes';

export type VehicleKind = ServiceKind | 'car' | 'taxi' | 'van' | 'ebike' | 'cargoBike' | 'escooter' | 'boat' | 'paddle' | 'kayak' | 'paddleboard' | 'rowboat' | 'plane';

export interface WaterCurrentSample { x: number; z: number; y?: number }

export interface VehicleImpact {
  /** Vlastní rychlost před reakcí na střet (m/s). Po odrazu už může vůz téměř stát. */
  speedBefore?: number;
  /** Bod nárazu v lokálních herních souřadnicích. */
  location: { x: number; y: number; z: number };
  /** Přenesený impuls v kg·m/s, nikoli síla v newtonech. */
  force: number;
  normal: { x: number; z: number };
}

/** Výška nad vozovkou, od které karoserie naráží (jako dosud): obrubník, práh a nízký sokl vůz přejede. */
const BODY_BASE = 0.5;
/** zvětšení letadla kolem očí pilota ve výšce, viz `seatPilot` */
const CABIN_ZOOM = 5;
/** do této vzdálenosti (m) od letadla má cizí kamera blízkou rovinu 0,3 m; rozpětí křídel je 10 m */
const GUEST_NEAR_DIST = 15;
/** nejvýš tolik parkovaných aut přibude v jedné vlně (jednou za 1,5 s) */
const STREAM_ADD = 6;

function collisionMass(v: Vehicle): number {
  if (v.carSpec) return vehicleMassKg(v.carSpec, v.payloadKg);
  return v.kind === 'cargoBike' ? 135 : v.kind === 'ebike' ? 105 : v.kind === 'escooter' ? 82 : 1400;
}

/** A rounded footprint follows the real CarSpec body; bikes use their shorter wheelbase envelope. */
function collisionShape(v: Vehicle, pose: VehiclePose = { x: v.pos.x, z: v.pos.z, heading: v.heading }): VehicleCapsule | null {
  if (v.spec.water || v.kind === 'plane') return null;
  if (v.carSpec) return {
    ...pose, halfLength: v.carSpec.capsuleHalf, radius: v.carSpec.capsuleRadius,
    base: v.pos.y + BODY_BASE, height: v.carSpec.height - BODY_BASE, mass: collisionMass(v),
  };
  if (!isTwoWheeler(v.kind)) return null;
  const length = v.kind === 'cargoBike' ? 1.45 : v.kind === 'ebike' ? 0.95 : 0.72;
  const radius = v.kind === 'cargoBike' ? 0.44 : v.kind === 'ebike' ? 0.31 : 0.24;
  return { ...pose, halfLength: Math.max(0.08, length / 2 - radius), radius,
    base: v.pos.y + BODY_BASE, height: v.kind === 'escooter' ? 1.25 : 1.5, mass: collisionMass(v) };
}

function vehicleCapsule(v: Vehicle, pose: VehiclePose = { x: v.pos.x, z: v.pos.z, heading: v.heading }): VehicleCapsule | null {
  return collisionShape(v, pose);
}

function obstacleCircles(obstacles: readonly VehicleObstacle[]): CollisionCircle[] {
  return obstacles.map(o => ({ x: o.x, z: o.z, radius: o.radius, base: o.base, top: o.top }));
}

function poseVelocity(heading: number, speed: number): { x: number; z: number } {
  return { x: Math.sin(heading) * speed, z: Math.cos(heading) * speed };
}

/** Keep the body heading with its signed velocity after a glancing impact. */
function applyVelocity(v: Vehicle, velocity: { x: number; z: number }, turn: number): void {
  const speed = Math.hypot(velocity.x, velocity.z);
  const along = velocity.x * Math.sin(v.heading) + velocity.z * Math.cos(v.heading);
  if (speed > 0.08) {
    if (along < -0.15) {
      // A small head-on rebound reverses the signed speed; it must not instantly turn the car around.
      v.speed = -speed;
      v.heading += turn;
    } else {
      const target = Math.atan2(velocity.x, velocity.z);
      v.heading += clamp(angleDiff(v.heading, target), -0.35, 0.35) + turn;
      v.speed = speed;
    }
  } else {
    v.heading += turn;
    v.speed = 0;
  }
}

interface Spec {
  maxSpeed: number; accel?: number; brake?: number; steer?: number; wheelbase: number; radius: number;
  water?: boolean; cam: [number, number]; fee: number; reverse: number;
  /** sedlo (stupátko) nad středem vozidla: počátek postavy jezdce; `seatX`/`seatZ` posun do strany a vpřed */
  seatY: number; seatX?: number; seatZ?: number;
  /** póza viditelného jezdce (kolo, koloběžka, šlapadlo); v autě, lodi a letadle je hráč skrytý */
  rider?: AvatarState;
}
/** v osobním autě Ultra sedí oči blíž čelnímu sklu, sloupky pak zakryjí méně ulice; dodávky a cisterna mají výhled dost široký */
const ultraEye = (eye: THREE.Vector3, c: CarSpec): THREE.Vector3 => { if (c.cockpit.camera[1] < 1.44) { eye.z += 0.08; eye.y = Math.min(eye.y + 0.02, c.height - 0.18); } return eye; };
/** rozvor, poloměr a sedadlo osobních aut z tabulky CarSpec (carSpecs.ts, podle karoserie), zbytek je jízdní charakter */
const carGeom = (c: CarSpec) => ({ wheelbase: c.wheelbase, radius: c.radius, seatY: c.seatY, seatX: c.cockpit.driverX, seatZ: c.cockpit.seatZ });
const SPECS: Record<VehicleKind, Spec> = {
  police: { maxSpeed: 42, ...carGeom(BODY_SPECS.police), cam: [8, 2.2], fee: 0, reverse: 6 },
  ambulance: { maxSpeed: 34, ...carGeom(BODY_SPECS.ambulance), cam: [10, 2.8], fee: 0, reverse: 6 },
  responseVan: { maxSpeed: 35, ...carGeom(BODY_SPECS.responseVan), cam: [9.5, 2.6], fee: 0, reverse: 6 },
  fire: { maxSpeed: 26, ...carGeom(BODY_SPECS.fire), cam: [12, 3.2], fee: 0, reverse: 6 },
  car: { maxSpeed: 38, ...carGeom(CAR_SPECS.car), cam: [8, 2.2], fee: 150, reverse: 8 },
  van: { maxSpeed: 30, ...carGeom(CAR_SPECS.van), cam: [9.5, 2.6], fee: 150, reverse: 6 },
  taxi: { maxSpeed: 38, ...carGeom(CAR_SPECS.taxi), cam: [8, 2.2], fee: 0, reverse: 8 },
  ebike: { maxSpeed: 9.7, accel: 3.2, brake: 7, steer: 0.75, wheelbase: 1.1, radius: 0.45, seatY: 0.95, seatZ: -0.12, rider: 'bike', cam: [5, 1.9], fee: 30, reverse: 1.5 },
  // Nákladní elektrokolo: delší rozvor, nižší zrychlení a rychlost asistence do 25 km/h.
  cargoBike: { ...CARGO_BIKE_RIDE, rider: 'bike', cam: [5.8, 2.1], fee: 0, reverse: 1.2 },
  escooter: { maxSpeed: 6.9, accel: 2.8, brake: 6, steer: 0.8, wheelbase: 0.8, radius: 0.4, seatY: 0.2, rider: 'scooter', cam: [4.5, 2.0], fee: 40, reverse: 1 },
  boat: { maxSpeed: 11, accel: 2.2, brake: 3, steer: 0.5, wheelbase: 5, radius: 1.8, water: true, seatY: 0.7, cam: [12, 3], fee: 300, reverse: 2.5 },
  paddle: { maxSpeed: 2.6, accel: 0.8, brake: 1.5, steer: 0.9, wheelbase: 1.5, radius: 1.0, water: true, seatY: 0.61, seatX: -0.35, seatZ: -0.12, rider: 'pedalo', cam: [6, 2], fee: 150, reverse: 1 },
  kayak: { maxSpeed: 5.5, accel: 2.2, brake: 1.6, steer: 1.0, wheelbase: 2, radius: 0.55, water: true, seatY: 0.02, seatZ: -0.2, rider: 'kayak', cam: [8, 2.2], fee: 0, reverse: 2.6 },
  paddleboard: { maxSpeed: PADDLE_SPEEDS.paddleboard.maxSpeed, accel: PADDLE_SPEEDS.paddleboard.acceleration, brake: 0.35, steer: 0.48, wheelbase: 3.2, radius: 0.8, water: true, seatY: 0.17, rider: 'paddleboard', cam: [5.2, 1.8], fee: 0, reverse: 0.6 },
  rowboat: { maxSpeed: PADDLE_SPEEDS.rowboat.maxSpeed, accel: PADDLE_SPEEDS.rowboat.acceleration, brake: 0.4, steer: 0.38, wheelbase: 3.4, radius: 1.65, water: true, seatY: ROWBOAT_SEAT_Y + ROWBOAT_FREEBOARD, seatZ: -0.14, rider: 'rowboat', cam: [7, 2.1], fee: 0, reverse: 0.7 },
  plane: { maxSpeed: 70, accel: 10, brake: 6, steer: 0.4, wheelbase: 4, radius: 2.5, seatY: 1.1, cam: [16, 3.5], fee: 1500, reverse: 0 },
};

const isCarKind = (k: VehicleKind): k is CarKind => k === 'car' || k === 'van' || k === 'taxi';
const isPaddleCraft = (k: VehicleKind): k is PaddleCraftKind => k === 'paddleboard' || k === 'rowboat';

export class Vehicle {
  bore?: Bore;
  readonly spec: Spec;
  /** rozměry osobního auta (null u kol, lodí a letadla) */
  readonly carSpec: CarSpec | null;
  readonly model: VehicleModel;
  readonly cockpit: THREE.Mesh | null;
  /** skla auta; hledá se jen jednou, hledání jménem každý snímek u všech vozidel stálo víc než zbytek smyčky */
  readonly glass: THREE.Object3D | undefined;
  readonly pos = new THREE.Vector3();
  /** Dosah kolizního tvaru od středu, i při natočení vozu. */
  get wallCollisionRadius(): number {
    const capsule = vehicleCapsule(this);
    return capsule ? capsule.halfLength + capsule.radius : this.spec.radius;
  }
  heading = 0;
  speed = 0;
  steerAngle = 0;
  /** natočení klik (rad): úhel levého pedálu, dopředu ubývá */
  crank = 0;
  beacons = false;
  siren = false;
  beaconTime = 0;
  occupied = false;
  paid = false;
  owned = false;
  wasDriven = false;
  /** výchozí pozice (respawn letadla/lodí) */
  home: { x: number; z: number; h: number };
  /** Přidělené výdejní místo nákladního kola; obecná flotila, ne veřejná půjčovna. */
  depot?: 'florenc' | 'andel';
  // letadlo
  quat = new THREE.Quaternion();
  vel = new THREE.Vector3();
  throttle = 0;
  airborne = false;
  lean = 0;
  /** Body pitch and roll about the centre of gravity, in radians. */
  pitch = 0;
  /** Current payload in kg; the fire-tender load follows the amount of water in its tank. */
  payloadKg = 0;
  /** cisterna u zásahu stojí s otevřenými dveřmi kabiny a vytaženou přední roletou na obou bocích; nastavuje mise, při řízení neplatí */
  deployed = false;
  parked = true;
  /** Summoned vehicles belong to the god session and are never saved as owned vehicles. */
  godSummoned = false;
  /** místo zaparkovaného auta podél ulice (StreetParking.slotKey), odkud vozidlo pochází */
  slot?: string;
  /** Volitelný adaptér práce kreslí model sám a při manipulaci může podržet vůz na místě. */
  externalModel = false;
  /** kabina Ultra vozu s vlastním jednoduchým modelem (`WORK_CABS`), jen z místa řidiče */
  get workCab(): WorkCab | null { return this.maintenance ? 'cab-service' : this.carSpec?.body === 'wasteTruck' ? 'cab-waste' : null; }
  /** karoserii vždy kreslí dávka, rozsvícené čočky jsou proto samostatná síť přes ni */
  get batchLamps(): boolean { return !!this.maintenance || isServiceKind(this.kind) || this.carSpec?.body === 'wasteTruck'; }
  /** Nehratelný taxík v řadě taxi na stanovišti. */
  queueOnly = false;
  /** Volitelný proud / profil vodní hladiny pro vyhrazený úsek řeky. */
  currentAt?: (x: number, z: number, time: number) => WaterCurrentSample;
  /** pádlování na kajaku a raftu */
  readonly paddling: Paddling | null;
  /** pádlo paddleboardu */
  readonly sup: SupPaddle | null;
  /** vesla pramičky */
  readonly oars: Oars | null;
  controlsLocked = false;
  /** Publicly sourced rental site; in-game hire is charged hourly. */
  rentalSite?: PaddleRentalSite;
  rentalUntil = -Infinity;
  /** Stroke phase; kept only for the current session, not saved. */
  strokePhase = 0;
  strokeCount = 0;
  strokeSide: -1 | 0 | 1 = 0;
  strokeActive = false;
  kneeling = false;
  balanceExposure = 0;
  /** Kurýr v pěší zóně vede kolo krokem. */
  courierPedestrianSlow = false;
  // ---- letadlo: klapky, podvozek, brzdy (viz flightModel.ts) ----
  flaps = 0;
  gearDown = true;
  braking = false;
  blink = 0;
  /** dálková světla (jen Ultra, vozidlo hráče) */
  highBeam = false;
  signalSide = 0;
  signalTime = 0;
  wheelRoll = 0;
  /** motor běží, i když vůz neřídí hráč (soupeř závodu, taxík popojíždějící ve frontě): v Ultra svítí */
  engineOn = false;
  private rolledX = NaN;
  private rolledZ = NaN;
  /** Visual-only deformation, broken lamps and accident warning lights. */
  readonly damage: CarDamageState = createCarDamage();

  /** radlice pluhu: 0 = na vozovce, 1 = zvednutá; `lift` = o kolik je vozovka nakreslená nad zemí */
  blade: { up: number; lift: number } | null = null;

  /** semínko registrační značky v Ultra */
  plateSeed: number;

  /** barva laku (dávka zaparkovaných aut) */
  readonly paint: THREE.Color;

  /** `body`: karoserie osobního auta (výchozí podle druhu, CAR_SPECS) */
  constructor(readonly kind: VehicleKind, x: number, z: number, heading: number, readonly color: string, readonly persistent = false, body?: CarBody, readonly maintenance?: MaintenanceKind, readonly raft = false) {
    this.carSpec = isServiceKind(kind) ? BODY_SPECS[kind] : isCarKind(kind) ? (body ? BODY_SPECS[body] : CAR_SPECS[kind]) : null;
    // auta: rozvor, poloměr a sedadlo podle karoserie
    this.spec = this.carSpec ? { ...SPECS[kind], ...carGeom(this.carSpec) } : SPECS[kind];
    // Cisterna i svozový vůz vznikají jako dodávka s jinou karoserií; kamera proto patří délce a střeše, ne druhu `van`.
    if (this.carSpec) this.spec = { ...this.spec, cam: chaseCamera(this.carSpec.length, this.carSpec.height, this.spec.cam[0], this.spec.cam[1]) };
    if (this.carSpec?.body === 'fire') this.payloadKg = this.carSpec.payloadCapacityKg;
    if (maintenance) this.spec = { ...this.spec, maxSpeed: WORK_SPEED, fee: 0 };
    if (raft && kind === 'kayak') this.spec = { ...this.spec, radius: 0.9, maxSpeed: 3.8, accel: 1.4, steer: 0.7, seatY: 0.23 };
    this.plateSeed = plateSeed(`${kind}|${this.carSpec?.body ?? ''}|${maintenance ?? ''}`, color, x, z);
    this.paint = new THREE.Color(kind === 'taxi' ? TAXI_COLOR : color);
    this.model = maintenance || isServiceKind(kind) ? { root: new THREE.Group(), wheels: [] } : this.carSpec ? carModel(kind === 'taxi' ? TAXI_COLOR : color, this.carSpec, this.damage)
      : kind === 'ebike' ? bikeModel(color) : kind === 'cargoBike' ? cargoBikeModel(color) : kind === 'escooter' ? scooterModel(color) : kind === 'boat' ? boatModel(color)
      : kind === 'paddle' ? boatModel(color, true) : kind === 'kayak' ? raft ? raftModel(color) : kayakModel(color) : kind === 'paddleboard' ? paddleboardModel(color) : kind === 'rowboat' ? rowboatModel(color) : planeModel();
    this.cockpit = this.carSpec ? cockpitMesh(this.carSpec) : null;
    if (this.cockpit) this.model.root.add(this.cockpit);
    if (this.cockpit) this.cockpit.visible = false;
    if (maintenance === 'plough') this.blade = { up: 1, lift: 0 };
    if (maintenance) {
      // z místa řidiče se vnější kabina nekreslí, její stín proto vrhá model kabiny
      this.cockpit!.castShadow = true;
    }
    if (maintenance || isServiceKind(kind)) {
      const lamps = playerLamps(maintenance ? { lights: maintenanceLights } : this.carSpec!);
      this.model.root.add(lamps.mesh);
      this.model.lights = [lamps.mesh];
      this.model.updateLamps = lamps.update;
    }
    this.sup = kind === 'paddleboard' ? new SupPaddle() : null;
    this.oars = kind === 'rowboat' ? new Oars() : null;
    if (this.oars) setOars(this.model, this.oars);
    if (this.model.paddles) this.sup?.apply(this.model.paddles[0], false);
    this.paddling = kind === 'kayak' ? new Paddling(raft ? 'raft' : 'kayak', [this.spec.seatX ?? 0, this.spec.seatY, this.spec.seatZ ?? 0]) : null;
    this.paddling?.apply(this.model.paddle);
    this.pos.set(x, 0, z);
    this.heading = heading;
    this.home = { x, z, h: heading };
    this.model.root.name = 'vehicle:' + kind;
    // zaparkované vozidlo kreslí jen sloučeného zástupce (1 draw call); auta kreslí společná dávka (VehicleManager)
    this.parts = this.model.root.children.filter(part => part !== this.cockpit);
    this.glass = this.carSpec ? this.model.root.getObjectByName('car-glass') : undefined;
    this.proxy = this.carSpec ? null : bakeProxy(this.model, proxyKey(kind, raft ? 'raft' : '', color));
    if (this.proxy) this.model.root.add(this.proxy);
    this.setDetailed(false);
  }
  private parts: THREE.Object3D[];
  private seats: THREE.Mesh | null = null;
  /** sedadla za skly řízeného vozu při pohledu zvenku; podrobná karoserie Ultra má vlastní */
  showSeats(on: boolean): void {
    if (on && !this.seats && this.carSpec) this.model.root.add(this.seats = seatsMesh(this.carSpec));
    if (this.seats) this.seats.visible = on;
  }
  private proxy: THREE.Mesh | null;
  private detailed = true;
  /** plný model (kola, vrtule, světla) jen při jízdě */
  setDetailed(on: boolean): void {
    if (on === this.detailed) return;
    this.detailed = on;
    for (const p of this.parts) p.visible = on && !this.shell;
    if (this.proxy) this.proxy.visible = !on && !this.shell;
  }
  /** podrobné kolo v Ultra zblízka: vymění se jen geometrie dílů i sloučeného zástupce */
  private fine = false;
  private plainProxy: THREE.BufferGeometry | null = null;
  showFine(on: boolean): void {
    if (on === this.fine || (this.kind !== 'ebike' && this.kind !== 'cargoBike' && this.kind !== 'escooter')) return;
    this.fine = on;
    setBikeDetail(this.model, this.kind, this.color, on);
    if (!this.proxy) return;
    this.plainProxy ??= this.proxy.geometry;
    // stojící kolo má řídítka rovně, i když ho jezdec odložil zatočené
    if (on) this.model.ride?.(0, 0);
    this.proxy.geometry = on ? parkedBikeGeometry(this.model, this.kind, this.color, proxyKey(this.kind, 'ultra', this.color)) : this.plainProxy;
  }
  /** v Ultra kreslí vůz dávka podrobných aut a vlastní díly se skryjí */
  private shell = false;
  setShell(on: boolean): boolean {
    if (on === this.shell) return false;
    this.shell = on;
    for (const p of this.parts) p.visible = this.detailed && !on;
    if (this.proxy) this.proxy.visible = !this.detailed && !on;
    return true;
  }
  private sticker: THREE.Mesh | null = null;
  /** nálepka taxi na čelním skle vlastního vozu */
  set taxiSticker(on: boolean) {
    if (on === !!this.sticker) return;
    if (on) this.model.root.add(this.sticker = taxiSticker());
    else { this.sticker!.removeFromParent(); this.sticker = null; }
  }
  get hasSticker(): boolean { return this.sticker !== null; }
  /** `fine` = vůz se kreslí podrobnou karoserií Ultra, její sklo má jiný tvar */
  showSticker(near: boolean, fine: boolean): void {
    if (!this.sticker) return;
    // náraz zepředu promáčkne nebo rozbije čelní sklo, nálepka by zůstala ve vzduchu; po opravě se vrátí
    this.sticker.visible = near && !(this.damage.depth > 0 && this.damage.nz > 0) && placeSticker(this.sticker, this.carSpec!.body as OwnBody, fine);
  }
  /** posazení koly na nakreslený povrch, jen pro obraz */
  readonly tilt = wheelPose();
  get hasShell(): boolean { return this.shell; }
  /** Vůz bez hráče posouvá simulace: kola se otočí o dráhu ujetou od minula, přemístění se nepočítá. */
  rollAlong(): void {
    const dx = this.pos.x - this.rolledX, dz = this.pos.z - this.rolledZ;
    this.rolledX = this.pos.x; this.rolledZ = this.pos.z;
    const along = dx * Math.sin(this.heading) + dz * Math.cos(this.heading);
    if (this.carSpec && Math.abs(along) > 1e-5 && Math.hypot(dx, dz) < 4) this.wheelRoll = rollWheel(this.wheelRoll, along, this.carSpec.wheelRadius);
  }

  /** kreslí se plný model (jinak zástupce nebo dávka aut) */
  get isDetailed(): boolean { return this.detailed; }
  get isFine(): boolean { return this.fine; }

  dispose(): void {
    this.showFine(false); // podrobná geometrie je společná
    // Zástupce a kola aut mají geometrii ve společné cache. Zvláštní poškozený materiál karoserie je vlastní.
    const geos = new Set<THREE.BufferGeometry>();
    this.model.root.traverse(o => {
      if (!(o instanceof THREE.Mesh) || o === this.proxy || o === this.cockpit || o.geometry.userData.shared || (this.carSpec && this.model.wheels.includes(o))) return;
      geos.add(o.geometry);
    });
    for (const geo of geos) geo.dispose();
    for (const light of this.model.lights ?? []) {
      for (const mat of Array.isArray(light.material) ? light.material : [light.material]) mat.dispose();
    }
    this.model.disposeDamage?.();
  }

  /** název v jazyce rozhraní (src/i18n, veh.*) */
  get label(): string {
    const body = this.carSpec?.body; // cisterna i svozový vůz jezdí jako dodávka
    return this.owned ? t('own.title') : this.maintenance ? t(`maintenance.${this.maintenance}`)
      : t(body === 'fire' || body === 'wasteTruck' ? `veh.${body}` : `veh.${this.kind}`);
  }
}

/** místo pro zaparkované vozidlo; `slot` = místo z TileData.cars (auto tam stojí i v StreetParking) */
interface ParkSpot { x: number; z: number; h: number; slot?: string }
interface RoadSpawnSpot { x: number; z: number; h: number; width: number }
interface RoadObstacle { ax: number; az: number; bx: number; bz: number; width: number }
export interface SpawnObstacle { x: number; z: number; y?: number; radius: number; height?: number }
interface SpawnShape { radius: number; width: number; height: number; water: boolean }
const GOD_ROADS = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'service', 'road']);
const PLANE_GRID = 32, PLANE_ROAD_MARGIN = 18;

function parkedCarBatch(): CarBatch {
  const extras: (readonly [string, THREE.BufferGeometry])[] = MAINTENANCE_KINDS.flatMap(kind => ([[0], [1], [0, true]] as const).map(([lod, inside]) => {
    const raw = maintenanceGeometry(kind, lod, undefined, inside), painted = paintGeometry(raw, false);
    raw.dispose();
    return [inside ? `${kind}|kabina` : `${kind}|${lod}`, painted] as const;
  }));
  for (const lod of [0, 1] as const) { const raw = bladeGeometry(lod); extras.push([`blade|${lod}`, paintGeometry(raw, false)]); raw.dispose(); }
  extras.push(['wasteTruck|kabina', clipFront(carBatchOpaqueGeometry('wasteTruck', 0), WORK_CABS['cab-waste'].rear)]);
  for (const lod of [0, 1] as const) {
    const raw = carBodyGeometry(BODY_SPECS.fire, lod, PAINT_KEY, true, 'intact', lod, true);
    extras.push([`${OPEN_TENDER}|${lod}`, paintGeometry(raw, false)]);
    raw.dispose();
  }
  const batch = new CarBatch('parked-cars', 64, true, extras);
  for (const [, geometry] of extras) geometry.dispose();
  return batch;
}

function setOars(model: VehicleModel, oars: Oars): void { model.oars?.forEach((oar, i) => oar.rotation.set(...oars.angles(i))); }

/** do této vzdálenosti od kamery jsou kola v Ultra podrobná (m) */
const BIKE_FINE = 25;

/** pomocné hodnoty pro posazení na kola */
const UP = new THREE.Vector3(0, 1, 0), YAW_Q = new THREE.Quaternion(), BACK_Q = new THREE.Quaternion();

/** jak dlouho stojí jedna část nápovědy k letadlu na dotyku (s) */
const PLANE_TIP = 5;

/** Správa vozidel: parkovaná auta kolem hráče, půjčovny, nastupování a řízení. */
export class VehicleManager {
  bores: Bore[] = [];
  private paddleSplash: PaddleSplash | null = null;
  readonly group = new THREE.Group();
  readonly vehicles: Vehicle[] = [];
  wakeAt = (_v: Vehicle, _x: number, _z: number) => 0;
  current: Vehicle | null = null;
  /** Sklon kamery před nástupem do dlouhého vozu; výstup ho vrátí. */
  private walkPitch: number | null = null;
  /** Hráč sám přepnul pohled; nouzový pohled řidiče ho nesmí přepsat. */
  eyesChosen = false;
  /** Pohled řidiče zapnutý jen proto, že za dlouhým vozem chybí místo. */
  autoEyes = false;
  /** Nouzový pohled už v této jízdě byl; podruhé se sám nezapne. */
  chaseEyesUsed = false;
  readonly skydive: Skydive;
  private rnd = mulberry32(7);
  reservedSlot?: string;
  reserveSlot(slot?: string) {
    if (this.reservedSlot === slot) return;
    this.reservedSlot = slot;
    const randomCar = slot && this.vehicles.find(v => !v.persistent && !v.occupied && !v.wasDriven && v.slot === slot);
    if (randomCar) this.removeVehicle(randomCar);
    this.version++;
  }
  private parkSpots: ParkSpot[] = [];
  private tileSpots = new Map<string, ParkSpot[]>();
  /** mění se s přidáním a odebráním vozidla (StreetParking pak přestaví zaparkovaná auta) */
  version = 0;
  private tileBikes = new Map<string, Vehicle[]>();
  private parkingHeading = (_x: number, _z: number, h: number) => h;

  setParkingHeading(heading: (x: number, z: number, h: number) => number): void {
    this.parkingHeading = heading;
    // První auta mohou být na místě dřív, než dorazí silniční graf.
    for (const v of this.vehicles) if (v.slot && v.parked && !v.wasDriven && !v.persistent) {
      v.heading = v.home.h = heading(v.pos.x, v.pos.z, v.heading);
      this.place(v);
    }
  }

  parkingClosed?: (x: number, z: number) => boolean;
  roadClosed?: (x: number, z: number) => boolean;
  private heldCar?: Vehicle;
  get strandedCar(): Vehicle | undefined {
    const v = this.heldCar;
    return v && v.parked && !v.occupied && !v.bore && this.roadClosed?.(v.pos.x, v.pos.z) ? v : undefined;
  }
  parkingAvailable?: (slot: string) => boolean;
  /** Road AI and public transport live outside VehicleManager; queried only when summoning. */
  nearbyActors: () => readonly SpawnObstacle[] = () => [];
  /** God-mode overrides for gravitational acceleration and surface grip. */
  gravity = 9.81;
  surfaceGrip = 1;
  private spawnTimer = 0;
  /** kolik parkovaných aut se má v této vlně ještě přidat, po jednom za snímek (šest najednou stálo 3–8 ms) */
  private streamLeft = 0;
  /** vlna přidávání parkovaných aut ještě běží: kdo podle vozidel něco přestavuje, počká na její konec */
  get streaming(): boolean { return this.streamLeft > 0; }
  // Pravá páčka (stisk), standardní mapování. Tlačítko 2 používá #307 pro interakci.
  private static readonly HORN_BUTTON = 11;
  private hornPad = -1;
  private hornHeld = false;
  private hornCooldown = 0;
  /** Impuls v tomto snímku, nezávislý na hlasitosti zvuku. */
  horn = false;
  /** Nastaví RoadSystem; v ostatních režimech řidičský zákaz nic nemění. */
  licenseBanActive: () => boolean = () => false;

  private licenseNeeded(v: Vehicle): boolean { return !!v.carSpec || isServiceKind(v.kind); }
  /** co říct při nástupu do taxi místo odkazu na nabídky (chybí průkaz) */
  taxiNote?: () => string | null;
  private vehicleBanned(v: Vehicle): boolean { return this.licenseBanActive() && this.licenseNeeded(v); }

  /** dálková světla jdou přepnout jen v Ultra a za tmy, jindy by nebylo nic vidět */
  get canHighBeam(): boolean { return ultraMode.active && !!this.current?.carSpec && this.dark() >= 0.3; }

  get canHorn(): boolean {
    return !!this.current?.carSpec && this.ctx.outdoors && this.ctx.player.mode === 'vehicle';
  }

  get roadHazard(): RoadHazard | null {
    const v = this.current;
    if (!v || !this.ctx.outdoors || this.ctx.player.mode !== 'vehicle') return null;
    const c = v.carSpec;
    if (!c && !isTwoWheeler(v.kind)) return null;
    const bikeLength = v.kind === 'cargoBike' ? 1.45 : 0.95;
    const bikeHalfWidth = v.kind === 'cargoBike' ? 0.48 : v.spec.radius;
    return roadHazard(v.pos.x, v.pos.y, v.pos.z, v.heading, v.speed, c ? c.length / 2 : bikeLength,
      c ? c.width / 2 : bikeHalfWidth, !!c?.beacon && v.beacons);
  }
  /** tma a mlha 0–1 (`vehicleLights`), nastavuje Game */
  dark: () => number = () => 0;
  /** Rychlost střetu (m/s) a poměr škody na okolí vůči vlastnímu vozidlu. */
  onImpact: ((vehicle: Vehicle, speed: number, property: number, impact?: VehicleImpact) => void)[] = [];
  /** `nx`, `nz`: směr z vozu k překážce (vytlačení z kolize míří opačně); bez něj čelo, při couvání záď. */
  impact(v: Vehicle, speed: number, property: number, nx?: number, nz?: number, detail?: VehicleImpact): void {
    if (v.carSpec) this.recordDamage(v.damage, v.carSpec, v.pos.x, v.pos.y, v.pos.z, v.heading, speed,
      nx ?? Math.sin(v.heading) * Math.sign(v.speed || 1), nz ?? Math.cos(v.heading) * Math.sign(v.speed || 1), v.model.setDamage ? () => v.model.setDamage!() : undefined, detail?.location);
    for (const listener of this.onImpact) listener(v, speed, property, detail);
  }
  /** Damage an AI car after the player/car contact in Traffic.update. */
  damageTrafficCar(car: { damage: CarDamageState; spec: CarSpec; x: number; y: number; z: number; h: number },
    speed: number, nx: number, nz: number): void {
    this.recordDamage(car.damage, car.spec, car.x, car.y, car.z, car.h, speed, nx, nz);
  }
  onEnter: ((v: Vehicle) => void)[] = [];
  onExit: ((v: Vehicle) => void)[] = [];
  /** mise mohou povolit nebo zablokovat vystoupení ještě před změnou režimu hráče */
  onExitAttempt: ((v: Vehicle) => boolean)[] = [];
  /** zaparkovaná auta (i taxi a dodávky) v jedné dávce: 1 draw call místo jednoho na auto */
  readonly parkedCars = parkedCarBatch();
  readonly damageDebris = new CarDamageDebris();
  private readonly beaconGlow = new BeaconGlow();
  private near = new Float64Array(64);
  private tmpM = new THREE.Matrix4();
  private tmpQ = new THREE.Quaternion();
  private tmpE = new THREE.Euler();
  private tmpV = new THREE.Vector3();
  private tmpPos = new THREE.Vector3();
  private tmpS = new THREE.Vector3(1, 1, 1);
  private up = new THREE.Vector3(0, 1, 0);

  constructor(private ctx: GameCtx) {
    window.addEventListener('gamepadconnected', (e) => {
      if (e.gamepad.mapping === 'standard') this.hornPad = e.gamepad.index;
    });
    window.addEventListener('gamepaddisconnected', (e) => {
      if (e.gamepad.index === this.hornPad) { this.hornPad = -1; this.hornHeld = false; }
    });
    this.skydive = new Skydive(ctx);
    this.group.name = 'vehicles';
    ctx.scene.add(this.group);
    registerUltraCars(ctx);
    this.group.add(this.damageDebris.mesh, this.beaconGlow.points);
    this.parkedCars.mesh.castShadow = true;
    this.group.add(this.parkedCars.mesh);
    this.group.add(this.parkedCars.glassMesh);
    // místa pro parkování a sdílená kola po dlaždicích (streaming světa)
    ctx.world.onTileLoaded.push((t) => this.addTile(t));
    ctx.world.onTileUnloaded.push((t) => this.removeTile(t));
    ctx.world.onParkingChanged.push((t) => this.updateTileParking(t));
    this.spawnFixed();
  }

  setGodPhysics(gravity: number, slippery: boolean): void {
    this.gravity = Number.isFinite(gravity) ? Math.max(0, Math.min(9.81, gravity)) : 9.81;
    this.surfaceGrip = slippery ? GOD_ICE_GRIP : 1;
  }

  /** půjčovny, lodě, letadlo, taxi stanoviště */
  private spawnFixed(): void {
    const at = (lat: number, lon: number) => toLocal(lat, lon);
    const add = (kind: VehicleKind, lat: number, lon: number, h: number, color: string, n = 1, spacing = 1.2,
      rentalSite?: PaddleRentalSite): Vehicle[] => {
      const [x, z] = at(lat, lon);
      const made: Vehicle[] = [];
      for (let i = 0; i < n; i++) {
        const v = new Vehicle(kind, x + Math.cos(h) * i * spacing, z - Math.sin(h) * i * spacing, h, color, true);
        v.rentalSite = rentalSite;
        this.addVehicle(v);
        made.push(v);
      }
      return made;
    };
    const requested = new URLSearchParams(location.search).get('vehicle');
    if (isServiceKind(requested)) add(requested, 50.08745, 14.42099, 0, '#fff');
    // e-kola (sdílená) a koloběžky z půjčovny
    const eb = '#2ecc71';
    add('ebike', 50.08762, 14.41955, 0, eb, 4);          // Staroměstské nám.
    add('ebike', 50.08640, 14.41470, 0.4, eb, 3);        // Křižovnické nám.
    add('ebike', 50.08130, 14.42770, 0.6, eb, 3);        // Václavské nám. dolní
    add('ebike', 50.08830, 14.40400, 1.2, eb, 3);        // Malostranské nám.
    add('ebike', 50.09480, 14.41620, 0.2, eb, 3);        // Letná, Metronom
    add('ebike', 50.07050, 14.41500, 1.57, eb, 3);       // Náplavka
    // Dvě doložená pražská mikrodepa (Těšnov a Anděl); souřadnice jsou herní přiblížení k lokalitám.
    add('cargoBike', 50.09099, 14.4373, 0, '#65745e')[0].depot = 'florenc';
    add('cargoBike', 50.07195, 14.4005, 0, '#65745e')[0].depot = 'andel';
    add('escooter', 50.08700, 14.42230, 0, '#e67e22', 3);
    add('escooter', 50.08560, 14.40780, 0.8, '#e67e22', 3);
    add('escooter', 50.07580, 14.41470, 0.8, '#e67e22', 2);
    // lodě na Vltavě (přístaviště Rašínovo nábřeží, Čechův most, Kampa)
    add('boat', 50.07300, 14.41330, Math.PI, '#1f4e79', 1);
    // bokem u konce můstku OSM 904269251 na Staroměstské náplavce, přídí od hausbótu OSM 485987435, na dosah z dlažby
    // celý trup na hloubce START_DEPTH, jinak by ho deepSpot odsunul do míst, odkud nemá kam vyplout
    add('boat', 50.0925373, 14.4178528, -1.16, '#7b241c', 1);
    add('boat', 50.08480, 14.41150, Math.PI, '#117a65', 1);
    add('paddle', 50.07930, 14.41160, Math.PI * 1.5, '#f1c40f', 3, 3);
    add('paddle', 50.08150, 14.41180, Math.PI * 1.5, '#3498db', 2, 3);
    // Self-propelled rentals: the Slovanka rowing boat on Slovanský ostrov and SUPs at Žluté lázně.
    add('rowboat', 50.0793436, 14.4122267, Math.PI, '#8b6848', 1, 1.5, 'slovanka');
    add('paddleboard', 50.05150, 14.41450, Math.PI, '#d9534f', 1, 1.5, 'yellow-baths');
    // vyhlídkové letadlo: Letenská pláň (dráha západ → východ)
    add('plane', 50.09928, 14.41850, 0, '#fff', 1); // volný pruh 900 m k jihu (ověřeno proti budovám)
    // Služební sanitka u základny ve Střešovicích.
    add('ambulance', 50.09168, 14.36332, 1.57, '#fff');
  }

  /** parkovací místa podél ulic (střídavě strany) a stojany sdílených kol v dlaždici */
  private addTile(t: LoadedTile): void {
    const rnd = mulberry32(t.tx * 73856093 ^ t.tz * 19349663);
    // OSM trees (including individual trees in tree rows) get a low, vehicle-only trunk collider.
    // The pedestrian collision field and its route graph remain unchanged.
    const trunks: VehicleObstacle[] = [], top = this.ctx.terrain.plantedAt(t.data.roads, t.rect);
    for (let i = 0; i + 1 < t.data.trees.length; i += 2) {
      const x = t.data.trees[i], z = t.data.trees[i + 1], base = top(x, z);
      const mappedHeight = t.data.treeInfo[i + 1];
      const treeHeight = mappedHeight >= 2 ? mappedHeight : 8;
      const deck = this.ctx.collision.bridges.deckAt(x, z);
      if (deck !== null && base < deck && base + treeHeight > deck - 1.4) continue;
      trunks.push({ x, z, radius: 0.19, base, top: base + 2.4 });
    }
    this.ctx.collision.addVehicleObstacles(`trees:${t.key}`, trunks);
    this.updateTileParking(t, rnd);
    const bikes = this.tileBikes.get(t.key) ?? [];
    for (const poi of t.data.pois) if (poi.k === 'bicycle_rental') {
      const heading = rnd() * 6;
      if (bikes.some((v) => v.home.x === poi.x && v.home.z === poi.z)) continue;
      const v = new Vehicle('ebike', poi.x, poi.z, heading, '#2ecc71', true);
      this.addVehicle(v);
      bikes.push(v);
    }
    if (bikes.length) this.tileBikes.set(t.key, bikes);
  }

  private updateTileParking(t: LoadedTile, rnd = mulberry32(t.tx * 73856093 ^ t.tz * 19349663)): void {
    const okTypes = new Set(['residential', 'tertiary', 'secondary', 'unclassified', 'living_street']);
    const spots: ParkSpot[] = [];
    // ulice se stáním z OSM: vozidla k použití nahrazují auta na jejich místech (stejná karoserie i barva)
    const cars = t.data.cars;
    if (cars && (cars.length || t.data.parkingBase?.length || t.data.parkingMapped)) for (let i = 0; i < cars.length; i += 3) spots.push({ x: cars[i], z: cars[i + 1], h: cars[i + 2], slot: slotKey(cars[i], cars[i + 1]) });
    else for (const r of t.data.roads) {
      if (!okTypes.has(r.t) || r.bridge || r.tunnel) continue;
      const p = r.p;
      for (let i = 0; i < p.length - 2; i += 2) {
        const ax = p[i], az = p[i + 1], bx = p[i + 2], bz = p[i + 3];
        const len = Math.hypot(bx - ax, bz - az);
        if (len < 14) continue;
        const h = Math.atan2(bx - ax, bz - az);
        const nx = Math.cos(h), nz = -Math.sin(h);
        for (let s = 6; s < len - 6; s += 24) {
          const side = rnd() < 0.5 ? -1 : 1;
          const off = r.w / 2 + 0.1; // na kraji vozovky (napůl na obrubníku), aby nepřekáželo provozu
          spots.push({ x: ax + (bx - ax) * (s / len) + nx * off * side, z: az + (bz - az) * (s / len) + nz * off * side, h });
        }
      }
    }
    this.tileSpots.set(t.key, spots);
    this.parkSpots = [...this.tileSpots.values()].flat();
  }

  private removeTile(t: LoadedTile): void {
    this.tileSpots.delete(t.key);
    this.parkSpots = [...this.tileSpots.values()].flat();
    this.ctx.collision.removeVehicleObstacles(`trees:${t.key}`);
    const bikes = this.tileBikes.get(t.key);
    if (bikes) this.pruneTileBikes(bikes);
  }

  /** Zdroje míst startu režimu Jízda: dopravní graf (pruh a směr) a dráha letiště. */
  rideSources: { graph?: () => RoadGraph | null; runway?: () => RunwayRec | null; people?: (x: number, z: number, r: number) => readonly RidePerson[] } = {};

  /** Summons a free vehicle at the nearest clear surface suitable for its type. */
  summonGodVehicle(kind: VehicleKind, body?: CarBody, paint?: string, near?: { x: number; z: number }): Vehicle | null {
    const ride = this.ctx.gameMode === 'ride';
    // Jízda vyměňuje prostředek i z vozidla: nový musí vzniknout dřív, než starý zmizí
    if (!(this.ctx.player.godMode || ride) || !(ride ? this.ctx.canSwapRide : this.ctx.canTravel) || (body && !(body in BODY_SPECS))) return null;
    const shape = this.spawnShape(kind, body);
    const origin = this.ctx.player.pos;
    const actors = this.nearbyActors();
    let spot: { x: number; z: number; h: number; y: number } | null = null;
    if (shape.water) {
      spot = this.findWaterSpot(kind === 'boat' ? 'boat' : 'paddle', shape, near?.x ?? origin.x, near?.z ?? origin.z, actors, ride);
    } else if (ride) spot = kind === 'plane' ? this.findRunwaySpot(shape, actors)
      : this.rideSpot(isTwoWheeler(kind) ? 'cycle' : 'car', shape, actors, near);
    else if (kind === 'plane') spot = this.findPlaneSpot(shape, origin.x, origin.z, actors);
    else {
      const road = nearestCandidate(origin, this.loadedRoadSpots(), candidate => this.preparedRoadSpot(candidate, shape, actors));
      if (road) {
        const surface = this.ctx.collision.groundAt(road.x, road.z);
        spot = { ...road, y: surface.y };
      }
    }
    if (!spot) return null;

    // Replace the previous unoccupied summon only after finding a safe location for the new one.
    for (const old of [...this.vehicles]) if (old.godSummoned && !old.occupied && old !== this.current) this.removeVehicle(old);
    const color = kind === 'police' ? '#fff' : kind === 'ambulance' || kind === 'responseVan' ? '#fff'
      : kind === 'fire' ? '#c73d32' : kind === 'boat' ? '#1f4e79' : kind === 'paddle' ? '#f1c40f'
      : kind === 'plane' ? '#fff' : kind === 'ebike' ? '#2ecc71' : kind === 'cargoBike' ? '#65745e'
      : kind === 'escooter' ? '#e67e22' : kind === 'kayak' ? '#df573b' : kind === 'paddleboard' ? '#d9534f'
      : kind === 'rowboat' ? '#8b6848' : '#55758b';
    const vehicle = new Vehicle(kind, spot.x, spot.z, spot.h, ride && paint || color, true, body);
    vehicle.godSummoned = true;
    vehicle.paid = true;
    this.addVehicle(vehicle, spot.y);
    return vehicle;
  }

  private spawnShape(kind: VehicleKind, body?: CarBody): SpawnShape {
    const car = isServiceKind(kind) ? BODY_SPECS[kind] : body ? BODY_SPECS[body] : isCarKind(kind) ? CAR_SPECS[kind] : null;
    if (car) return { radius: Math.hypot(car.length / 2, car.width / 2) + 0.25, width: car.width, height: car.height, water: false };
    if (kind === 'boat') return { radius: 4.2, width: 3.6, height: 3.4, water: true };
    if (kind === 'paddle') return { radius: 1.2, width: 1.3, height: 2.4, water: true };
    if (kind === 'kayak' || kind === 'paddleboard') return { radius: 1.6, width: 0.9, height: 2.4, water: true };
    if (kind === 'rowboat') return { radius: 2, width: 1.6, height: 2.4, water: true };
    if (kind === 'plane') return { radius: 6.5, width: 13, height: 3.6, water: false };
    if (kind === 'cargoBike') return { radius: 1.6, width: 1.1, height: 2.1, water: false };
    if (kind === 'ebike' || kind === 'escooter') return { radius: 1.2, width: 0.8, height: 1.8, water: false };
    return { radius: 2, width: 2.2, height: 3, water: false };
  }

  /**
   * Bezpečné místo v načteném okolí pro kolo (i prkno a koloběžku) nebo auto v režimu Jízda.
   * Výchozí tvar je kolo.
   */
  rideSpot(surface: RideSurface, shape: SpawnShape = this.spawnShape('ebike'), actors: readonly SpawnObstacle[] = this.nearbyActors(),
    near: { x: number; z: number } = this.ctx.player.pos): (RidePose & { y: number }) | null {
    const tiles = [...this.ctx.world.tiles.values()].map(tile => tile.data);
    const col = this.ctx.collision, candidates = rideCandidates(tiles, surface), hazards = new RideHazards(tiles);
    const ground: RideGround = {
      height: (x, z, yHint) => col.groundAt(x, z, yHint).y,
      // po celé cestě voda a stejný svislý rozsah jako na startu
      blocked: (x, z, y) => col.groundAt(x, z, y + 1).water || col.resolve(x, z, shape.width / 2 + 0.1, y + 0.1, shape.height).hit,
    };
    // dlaždice je v `tiles` dřív, než má kolize: místo se ověřuje, ne jen okolí cíle
    const fits = (p: RidePose, road: RideCandidate, alone: boolean, wide: boolean) => this.ctx.world.travelReady(p.x, p.z, 20)
      && !(wide && !wideStart(p, road, this.rideSources.graph?.() ?? null)) && this.roadSpotSafe({ ...p, width: road.width }, shape, actors)
      && !col.groundAt(p.x, p.z).bridge && canDriveOff(p, ground) && !(alone && this.peopleAt(p, shape));
    const big = surface === 'car' && shape.height >= BIG_HEIGHT;
    // přednost má místo bez lidí a u velkých vozů široká ulice; když takové není, ustupuje se
    const wishes: readonly (readonly [alone: boolean, wide: boolean])[] = big
      ? [[true, true], [true, false], [false, true], [false, false]] : [[true, false], [false, false]];
    // meze pokusů: po první dostavbě už okolní památky stojí a další výběr je vidí
    for (let attempt = 0; attempt < 8; attempt++) {
      let chosen: RideCandidate | null = null, pose: RidePose | null = null, wish = wishes[0];
      for (wish of wishes) {
        const [alone, wide] = wish;
        pose = pickRideSpot(near, candidates, surface, hazards, this.rideSources.graph?.() ?? null,
          (p, road) => { chosen = road; return fits(p, road, alone, wide); });
        if (pose) break;
      }
      if (!pose || !chosen) return null;
      // památka z fronty se dostaví jen u vybraného místa, to se pak ověří znovu
      this.ctx.world.prepareSite?.(pose.x, pose.z);
      if (fits(pose, chosen, ...wish)) return { ...pose, y: col.groundAt(pose.x, pose.z).y };
    }
    return null;
  }

  /** Lidé do 3 m od obrysu prostředku nebo v cestě před ním. */
  private peopleAt(pose: RidePose, shape: SpawnShape): boolean {
    const people = this.rideSources.people;
    // `radius` je s rezervou delší než půlka vozu, obrys tedy spíš přesahuje
    return !!people && crowded(pose, this.ctx.collision.groundAt(pose.x, pose.z).y, shape.radius, shape.width / 2, people);
  }

  /**
   * Volné místo na skutečné dráze. Letiště leží mimo městské dlaždice: `rideSources.runway` smí dráhu vrátit
   * až po postavení letiště (terén a kolize budov).
   */
  private findRunwaySpot(shape: SpawnShape, actors: readonly SpawnObstacle[]): (RidePose & { y: number }) | null {
    const runway = this.rideSources.runway?.();
    if (!runway) return null;
    for (const pose of runwayPoses(runway)) {
      const surface = this.ctx.collision.groundAt(pose.x, pose.z);
      if (surface.water || surface.bridge || this.ctx.collision.inside(pose.x, pose.z, surface.y + 0.5) ||
          this.ctx.collision.resolve(pose.x, pose.z, shape.radius, surface.y + 0.1, shape.height).hit) continue;
      if (this.clearOfActors(pose.x, pose.z, surface.y, shape, actors)) return { ...pose, y: surface.y };
    }
    return null;
  }

  private loadedRoadSpots(): RoadSpawnSpot[] {
    const spots: RoadSpawnSpot[] = [];
    for (const tile of this.ctx.world.tiles.values()) for (const road of tile.data.roads) {
      if (!GOD_ROADS.has(road.t) || road.tunnel || road.w < 2.5) continue;
      const points = road.p;
      for (let i = 0; i < points.length - 2; i += 2) {
        const ax = points[i], az = points[i + 1], bx = points[i + 2], bz = points[i + 3];
        const len = Math.hypot(bx - ax, bz - az);
        if (len < 10) continue;
        const h = Math.atan2(bx - ax, bz - az);
        for (let along = 4; along < len - 4; along += 10) {
          const f = along / len;
          spots.push({ x: ax + (bx - ax) * f, z: az + (bz - az) * f, h, width: road.w });
        }
      }
    }
    return spots;
  }

  private loadedAt(x: number, z: number): boolean {
    const size = this.ctx.world.manifest.tileSize;
    return this.ctx.world.tiles.has(tileKey(Math.floor(x / size), Math.floor(z / size)));
  }

  private clearOfActors(x: number, z: number, y: number, shape: SpawnShape, actors: readonly SpawnObstacle[]): boolean {
    const player = this.ctx.player;
    if (Math.abs(player.pos.y - y) < shape.height / 2 + 1.1 && Math.hypot(player.pos.x - x, player.pos.z - z) < shape.radius + 0.7) return false;
    for (const other of this.vehicles) {
      const otherShape = this.spawnShape(other.kind, other.carSpec?.body);
      if (Math.abs(other.pos.y - y) >= (shape.height + otherShape.height) / 2 + 0.5) continue;
      if (Math.hypot(other.pos.x - x, other.pos.z - z) < shape.radius + otherShape.radius + 0.8) return false;
    }
    for (const other of actors) {
      if (other.y !== undefined && Math.abs(other.y - y) >= (shape.height + (other.height ?? 3)) / 2 + 0.5) continue;
      if (Math.hypot(other.x - x, other.z - z) < shape.radius + other.radius + 0.8) return false;
    }
    return true;
  }

  private roadSpotSafe(candidate: RoadSpawnSpot, shape: SpawnShape, actors: readonly SpawnObstacle[]): boolean {
    if (candidate.width < shape.width + 0.25 || !this.loadedAt(candidate.x, candidate.z)) return false;
    const surface = this.ctx.collision.groundAt(candidate.x, candidate.z);
    if (surface.water || this.ctx.collision.inside(candidate.x, candidate.z, surface.y + 0.5) ||
        this.ctx.collision.resolve(candidate.x, candidate.z, shape.radius, surface.y + 0.1, shape.height).hit) return false;
    return this.clearOfActors(candidate.x, candidate.z, surface.y, shape, actors);
  }

  /** výběr místa: dotaz, postavit jen u vyhovujícího, co čeká ve frontě, a ověřit ho znovu stejnou podmínkou */
  private preparedRoadSpot(candidate: RoadSpawnSpot, shape: SpawnShape, actors: readonly SpawnObstacle[]): boolean {
    if (!this.roadSpotSafe(candidate, shape, actors)) return false;
    this.ctx.world?.prepareSite?.(candidate.x, candidate.z);
    return this.roadSpotSafe(candidate, shape, actors);
  }

  private radialSpot(
    x: number, z: number, maxRadius: number, step: number,
    accepts: (px: number, pz: number, heading: number) => { y: number; heading?: number } | null,
  ): { x: number; z: number; h: number; y: number } | null {
    const origin = this.ctx.player.pos;
    for (let radius = 0; radius <= maxRadius; radius += step) {
      const count = radius === 0 ? 1 : Math.max(8, Math.ceil(2 * Math.PI * radius / step));
      for (let i = 0; i < count; i++) {
        const angle = radius === 0 ? this.ctx.player.heading : i * Math.PI * 2 / count;
        const px = x + Math.cos(angle) * radius, pz = z + Math.sin(angle) * radius;
        const heading = radius === 0 ? this.ctx.player.heading : Math.atan2(px - origin.x, pz - origin.z);
        const fit = accepts(px, pz, heading);
        if (fit) return { x: px, z: pz, h: fit.heading ?? heading, y: fit.y };
      }
    }
    return null;
  }

  private findWaterSpot(kind: 'boat' | 'paddle', shape: SpawnShape, x: number, z: number, actors: readonly SpawnObstacle[], downstream = false) {
    const fore = kind === 'boat' ? 3.3 : 0.65, aft = kind === 'boat' ? 3.35 : 0.65;
    const clearance = kind === 'boat' ? 3.4 : 2.4;
    return this.radialSpot(x, z, 2200, 8, (px, pz, radial) => {
      if (!this.loadedAt(px, pz)) return null;
      // v režimu Jízda míří příď po proudu
      let heading = radial;
      if (downstream) { const [, fx, fz] = riverFlow(px, pz); heading = Math.atan2(fx, fz); }
      // čluny a letadlo se hledají i daleko: postavit, co u zkoušeného místa čeká ve frontě
      this.ctx.world?.prepareSite?.(px, pz);
      const surface = this.ctx.collision.groundAt(px, pz, -Infinity);
      if (!surface.water || this.ctx.collision.inside(px, pz, surface.level - 0.1) ||
          this.ctx.collision.resolve(px, pz, kind === 'boat' ? 1.8 : 0.7, surface.level - 0.5, clearance).hit ||
          !this.clearOfActors(px, pz, surface.level, shape, actors)) return null;
      // v režimu Jízda dál od břehu a mostu, přídí do volné vody
      if (downstream) {
        const open = openWaterHeading(px, pz, heading, (tx, tz) => this.loadedAt(tx, tz) &&
          this.ctx.collision.groundAt(tx, tz, -Infinity).water && !this.ctx.collision.groundAt(tx, tz).bridge);
        if (open === null) return null;
        heading = open;
      }
      const fx = Math.sin(heading), fz = Math.cos(heading), sx = Math.cos(heading), sz = -Math.sin(heading);
      const points: [number, number, number][] = [
        [px, pz, shape.radius], [px + fx * fore, pz + fz * fore, 1.2], [px - fx * aft, pz - fz * aft, 1.2],
        [px + sx * 1.2, pz + sz * 1.2, 0.8], [px - sx * 1.2, pz - sz * 1.2, 0.8],
      ];
      for (const [tx, tz, radius] of points) {
        const water = this.ctx.collision.groundAt(tx, tz, -Infinity);
        if (!this.loadedAt(tx, tz) || !water.water || this.ctx.collision.hitsBridgeNavigation(tx, tz, radius, water.level, clearance)) return null;
      }
      return { y: surface.level, heading };
    });
  }

  private findPlaneSpot(shape: SpawnShape, x: number, z: number, actors: readonly SpawnObstacle[]) {
    const roadGrid = this.planeRoadGrid();
    return this.radialSpot(x, z, 800, 12, (px, pz) => {
      if (!this.loadedAt(px, pz) || this.nearPlaneRoad(px, pz, shape.radius, roadGrid)) return null;
      this.ctx.world?.prepareSite?.(px, pz);
      const surface = this.ctx.collision.groundAt(px, pz);
      if (surface.water || surface.bridge || this.ctx.collision.inside(px, pz, surface.y + 0.5) ||
          this.ctx.collision.resolve(px, pz, shape.radius, surface.y + 0.1, shape.height).hit ||
          !this.clearOfActors(px, pz, surface.y, shape, actors)) return null;
      const heading = this.openRunwayHeading(px, pz, surface.y, actors, roadGrid, shape.radius);
      return heading === null ? null : { y: surface.y, heading };
    });
  }

  private planeRoadGrid(): Map<string, RoadObstacle[]> {
    const grid = new Map<string, RoadObstacle[]>();
    for (const tile of this.ctx.world.tiles.values()) for (const road of tile.data.roads) {
      if (!GOD_ROADS.has(road.t) || road.tunnel) continue;
      const points = road.p;
      for (let i = 0; i < points.length - 2; i += 2) {
        const obstacle = { ax: points[i], az: points[i + 1], bx: points[i + 2], bz: points[i + 3], width: road.w };
        const x0 = Math.floor((Math.min(obstacle.ax, obstacle.bx) - PLANE_ROAD_MARGIN) / PLANE_GRID);
        const x1 = Math.floor((Math.max(obstacle.ax, obstacle.bx) + PLANE_ROAD_MARGIN) / PLANE_GRID);
        const z0 = Math.floor((Math.min(obstacle.az, obstacle.bz) - PLANE_ROAD_MARGIN) / PLANE_GRID);
        const z1 = Math.floor((Math.max(obstacle.az, obstacle.bz) + PLANE_ROAD_MARGIN) / PLANE_GRID);
        for (let gz = z0; gz <= z1; gz++) for (let gx = x0; gx <= x1; gx++) {
          const key = `${gx},${gz}`;
          const list = grid.get(key);
          if (list) list.push(obstacle); else grid.set(key, [obstacle]);
        }
      }
    }
    return grid;
  }

  private nearPlaneRoad(x: number, z: number, radius: number, grid: Map<string, RoadObstacle[]>): boolean {
    const cell = grid.get(`${Math.floor(x / PLANE_GRID)},${Math.floor(z / PLANE_GRID)}`);
    if (!cell) return false;
    for (const road of cell) {
      const dx = road.bx - road.ax, dz = road.bz - road.az;
      const length = dx * dx + dz * dz;
      const t = length > 0 ? clamp(((x - road.ax) * dx + (z - road.az) * dz) / length, 0, 1) : 0;
      const distance = Math.hypot(x - (road.ax + dx * t), z - (road.az + dz * t));
      if (distance < radius + road.width / 2) return true;
    }
    return false;
  }

  private openRunwayHeading(
    x: number, z: number, baseY: number, actors: readonly SpawnObstacle[], roadGrid: Map<string, RoadObstacle[]>, roadMargin: number,
  ): number | null {
    const corridor: SpawnShape = { radius: 1.5, width: 3, height: 3.5, water: false };
    for (let i = 0; i < 8; i++) {
      const heading = i * Math.PI / 4, fx = Math.sin(heading), fz = Math.cos(heading);
      const sx = Math.cos(heading), sz = -Math.sin(heading);
      let clear = true;
      // Require a clear approach even on a small open surface; sample its terrain and footprint.
      for (let along = 0; along <= 70 && clear; along += 10) for (const side of [-4, 0, 4]) {
        const px = x + fx * along + sx * side, pz = z + fz * along + sz * side;
        if (!this.loadedAt(px, pz)) { clear = false; break; }
        if (this.nearPlaneRoad(px, pz, roadMargin, roadGrid)) { clear = false; break; }
        const surface = this.ctx.collision.groundAt(px, pz);
        if (surface.water || surface.bridge || Math.abs(surface.y - baseY) > 2.5 ||
            this.ctx.collision.inside(px, pz, surface.y + 0.5) ||
            this.ctx.collision.resolve(px, pz, 1.3, surface.y + 0.1, 3.5).hit ||
            !this.clearOfActors(px, pz, surface.y, corridor, actors)) { clear = false; break; }
      }
      if (clear) return heading;
    }
    return null;
  }

  /** Nejbližší volné místo na načtené ulici; převzetí auta nikoho nepřemístí. */
  deliverySpot(from?: Vehicle): (ParkSpot & { y: number }) | undefined {
    const p = from?.pos ?? this.ctx.cityPos;
    const near: { s: ParkSpot; d: number }[] = [];
    for (const s of this.parkSpots) {
      const d = Math.hypot(s.x - p.x, s.z - p.z);
      if (from ? d > 800 : d < 3 || d >= 300) continue;
      if (s.slot && (s.slot === this.reservedSlot || this.parkingAvailable?.(s.slot) === false)) continue;
      if (this.parkingClosed?.(s.x, s.z)) continue;
      if (this.vehicles.some(v => v !== from && Math.hypot(v.pos.x - s.x, v.pos.z - s.z) < 6)) continue;
      near.push({ s, d });
    }
    for (const { s } of near.sort((a, b) => a.d - b.d)) {
      this.ctx.world?.prepareSite?.(s.x, s.z);
      // Stání vznikají u obrubníku, i když nad ulicí vede most.
      const y = parkingSupport(this.ctx.collision, s.x, s.z, s.h).y;
      if (!this.blockedStand(s, y)) return { ...s, y };
    }
    return undefined;
  }

  /** Stojí na místě auta dům nebo památka? Střed a oba konce; dotaz míří nad zaparkovaná auta. */
  private blockedStand(s: ParkSpot, y: number): boolean {
    const { collision } = this.ctx;
    return [0, -1.8, 1.8].some(along => {
      const x = s.x + Math.sin(s.h) * along, z = s.z + Math.cos(s.h) * along;
      return collision.inside(x, z, y + 0.5) || collision.resolve(x, z, 0.8, y + 1.2, 0.5).hit;
    });
  }

  /** Stání podél ulic v okolí, která nejsou vyhrazená ani uzavřená kvůli akci. */
  freeParking(p: { x: number; z: number }, reach: number): readonly ParkSpot[] {
    return this.parkSpots.filter(s => Math.hypot(s.x - p.x, s.z - p.z) < reach
      && !(s.slot && (s.slot === this.reservedSlot || this.parkingAvailable?.(s.slot) === false)) && !this.parkingClosed?.(s.x, s.z));
  }
  /** Je bod aspoň `gap` metrů od obrysu každého stání, ať už na něm auto teď stojí, nebo teprve přijede? */
  clearOfParked(p: { x: number; z: number }, gap: number): boolean { return !this.parkSpots.some(s => besideCar(s, p) < gap); }
  clearOfVehicles(p: { x: number; z: number }, gap = 6): boolean { return !this.vehicles.some(v => Math.hypot(v.pos.x - p.x, v.pos.z - p.z) < gap); }

  private offWeirs?: DepthAt;
  private readonly depthAt: DepthAt = (x, z) => {
    const { terrain } = this.ctx, { water } = terrain;
    this.offWeirs ??= depthOffWeirs(water, (px, pz) => (water.isWater(px, pz) ? water.levelAt(px, pz) - terrain.heightAt(px, pz) : -1));
    return this.offWeirs(x, z);
  };

  clearClosedParking(unseen: Unseen): void {
    for (const v of [...this.vehicles]) {
      if (v === this.current || v.occupied || !v.parked || v.persistent || v.owned || v.wasDriven || v.bore) continue;
      if (v.kind !== 'car' && v.kind !== 'van') continue;
      const { x, y, z } = v.pos;
      if (this.parkingClosed?.(x, z) && unseen(x, y, z)) this.removeVehicle(v);
    }
  }

  relocateParked(v: Vehicle, unseen: Unseen): boolean {
    const { x, y, z } = v.pos;
    if (v === this.current || v.occupied || !v.parked || v.bore || !this.parkingClosed?.(x, z)) return false;
    const dest = this.deliverySpot(v);
    if (!dest) {
      // Zákaz stání platí od půlnoci. Odjet se dá až do uzavření konkrétní ulice.
      if (v === this.heldCar || !this.roadClosed?.(x, z)) return false;
      // Prázdný seznam při načítání okolí ještě neznamená obsazenou ulici.
      const { world, cityPos } = this.ctx;
      if (!world.travelReady(x, z) || !world.travelReady(cityPos.x, cityPos.z, 800)) return false;
      this.heldCar = v;
      this.ctx.hud.notify(t('own.stranded'));
      return false;
    }
    if (!unseen(x, y, z)) return false;
    const ground = this.ctx.collision.groundAt(dest.x, dest.z, dest.y);
    if (ground.water || !unseen(dest.x, dest.y, dest.z)) return false;
    this.heldCar = undefined;
    v.pos.set(dest.x, dest.y, dest.z);
    v.heading = dest.h;
    v.slot = dest.slot ?? slotKey(dest.x, dest.z);
    v.pitch = v.lean = 0;
    this.place(v);
    this.version++;
    return true;
  }

  addVehicle(v: Vehicle, savedHeight?: number): void {
    const hull = HULLS[v.kind], at = { x: v.pos.x, z: v.pos.z, heading: v.heading };
    // kdo na svém místě pluje, zůstane (člun u můstku na náplavce); posouvá se jen z mělčiny
    const deep = hull && hullDepth(this.depthAt, at, hull) < DRAFT && deepSpot(this.depthAt, at, hull);
    if (deep) { v.pos.x = deep.x; v.pos.z = deep.z; }
    let g = this.ctx.collision.groundAt(v.pos.x, v.pos.z, v.spec.water ? -Infinity : 1e9);
    if (v.spec.water && !g.water) {
      // loď u přístaviště kousek na břehu (zaokrouhlení masky vody): nejbližší voda do 40 m
      const w = this.ctx.terrain.water;
      search: for (let r = 2; r <= 40; r += 2) for (let a = 0; a < 16; a++) {
        const x = v.pos.x + Math.cos((a / 16) * Math.PI * 2) * r, z = v.pos.z + Math.sin((a / 16) * Math.PI * 2) * r;
        if (w.isWater(x, z)) { v.pos.x = x; v.pos.z = z; g = this.ctx.collision.groundAt(x, z, -Infinity); break search; }
      }
    }
    v.pos.y = v.spec.water ? (g.water ? g.level : 0) : savedHeight ?? g.y;
    if (!v.spec.water && vehicleCapsule(v)) {
      const free = this.freeVehicleSpawn(v, v.pos.x, v.pos.z, v.pos.y);
      v.pos.x = free.x; v.pos.z = free.z;
    }
    this.place(v);
    this.vehicles.push(v);
    this.group.add(v.model.root);
    this.version++;
  }

  /** Popojíždění taxíku na stanovišti synchronizuje i hráče uvnitř vozu. */
  moveTaxiQueueVehicle(v: Vehicle, x: number, z: number, heading: number, speed = 0): void {
    if (!this.vehicles.includes(v)) return;
    const y = this.ctx.collision.groundAt(x, z, v.pos.y + 1).y;
    v.pos.set(x, y, z);
    v.heading = heading;
    v.speed = speed;
    this.place(v);
    if (v === this.current) {
      this.ctx.player.pos.copy(v.pos);
      this.ctx.player.heading = heading;
      this.ctx.rig.target.copy(v.pos);
    }
    this.version++;
  }

  removeVehicle(v: Vehicle): void {
    const i = this.vehicles.indexOf(v);
    if (i < 0 || this.current === v) return;
    this.vehicles.splice(i, 1);
    if (v === this.heldCar) this.heldCar = undefined;
    // Potopené kolo může zmizet i dřív než jeho zdrojová dlaždice.
    if (isBicycle(v.kind)) for (const [key, bikes] of this.tileBikes) {
      const index = bikes.indexOf(v);
      if (index < 0) continue;
      bikes.splice(index, 1);
      if (!bikes.length) this.tileBikes.delete(key);
      break;
    }
    v.dispose();
    this.group.remove(v.model.root);
    this.version++;
  }

  private recordDamage(damage: CarDamageState, spec: CarSpec, x: number, y: number, z: number, heading: number,
    speed: number, nx: number, nz: number, updateModel?: () => void, location?: { x: number; z: number }): void {
    const offset = location && { x: location.x - x, z: location.z - z };
    const impact = recordCarImpact(damage, spec, speed, nx, nz, heading, offset);
    if (!impact) return;
    if (impact.severity >= 0.18) this.damageDebris.add(x, y, z, heading, impact);
    updateModel?.();
  }

  private place(v: Vehicle): void {
    const r = v.model.root;
    if (v.kind === 'plane') {
      r.position.copy(v.pos);
      r.quaternion.copy(v.quat.setFromEuler(new THREE.Euler(0, v.heading, 0)));
    }
    else if (v.carSpec) {
      // Partial VehicleManager doubles in save/restore tests may lack constructor-initialized scratch vectors.
      const q = this.tmpQ ??= new THREE.Quaternion();
      const e = this.tmpE ??= new THREE.Euler();
      const offset = this.tmpV ??= new THREE.Vector3();
      const up = this.up ??= new THREE.Vector3(0, 1, 0);
      q.setFromEuler(e.set(v.pitch, v.heading, v.lean, 'YXZ'));
      const pivot = centreOfGravityHeightM(v.carSpec, v.payloadKg);
      offset.set(0, pivot, 0).applyQuaternion(q);
      r.position.copy(v.pos).addScaledVector(up, pivot).sub(offset);
      r.quaternion.copy(q);
      this.lean(v, r.position, r.quaternion);
    } else if (isTwoWheeler(v.kind)) {
      const t = this.seat(v);
      r.position.copy(v.pos); r.position.y += t.dy;
      r.rotation.set(t.pitch, v.heading, v.lean, 'YXZ');
    } else {
      r.position.copy(v.pos);
      if (v.kind === 'rowboat') r.position.y += ROWBOAT_FREEBOARD;
      r.rotation.set(0, v.heading, v.lean, 'YXZ');
    }
  }

  /** Posadí jednostopé vozidlo oběma koly na nakreslený povrch; jízdu to neovlivní. */
  private seat(v: Vehicle): WheelPose {
    const base = v.model.halfBase ?? v.spec.wheelbase / 2;
    return seatOnWheels(v.tilt, v.pos.x, v.pos.y, v.pos.z, v.heading, base, 0, (x, z) => this.ctx.collision.groundAt(x, z, v.pos.y + 0.6, undefined, v.bore).y);
  }

  /** Posadí karoserii všemi koly na nakreslený povrch; jízdu a kolize to neovlivní. */
  private lean(v: Vehicle, pos: THREE.Vector3, q: THREE.Quaternion): void {
    // auto s vlastní fyzikou má náklon země i zdvih kol v sobě
    if (this.physicalCar?.vehicle === v) { resetPose(v.tilt); return; }
    const at = v.pos, t = seatOnWheels(v.tilt, at.x, at.y, at.z, v.heading, v.carSpec!.axleZ, v.carSpec!.track,
      (x, z) => this.ctx.collision.groundAt(x, z, at.y + 0.6, undefined, v.bore).y,
      // stejná mez jako u zaparkovaných: auto po převzetí ve svahu neposkočí
      drawnSurface, Math.atan(PARK_MAX_TILT));
    // náklon kolem středu na zemi: pos = at + směr · náklon · směr⁻¹ · (pos − at)
    const yaw = YAW_Q.setFromAxisAngle(UP, v.heading), back = BACK_Q.copy(yaw).invert();
    yaw.multiply(t.q).multiply(back);
    pos.sub(at).applyQuaternion(yaw).add(at); pos.y += t.dy;
    q.premultiply(yaw);
  }

  /** Original mild grip multiplier for bikes, boats, and planes; road cars use the friction model below. */
  grip = 1;
  roadWet = 0;
  snowCover = 0;
  /** Surface of the nearest drivable road edge; off-road locations use an unpaved surface. */
  roadSurfaceAt: (x: number, z: number) => RoadSurface = () => 'asphalt';
  /** okamžitý vítr: x, y = směr (východ, jih), z = rychlost v m/s */
  readonly wind = new THREE.Vector3(1, 0, 0);
  /** Current weather for seasonal rentals; Game connects CityLife after construction. */
  rentalConditions: () => { wind: number; rain: number; snow: number } = () => ({ wind: this.wind.z, rain: 0, snow: 0 });
  /** kdy naposledy zazněla hláška o jezu (ms) */
  private weirNoteAt = -1e9;
  private restrictedNoteAt = -1e9;
  // ---- let nad okolím a přistání (nastavuje Game po načtení okolí Prahy, viz airport/) ----
  /** hranice letu (null = herní oblast + 1,5 km) */
  flightBounds: { minX: number; minZ: number; maxX: number; maxZ: number } | null = null;
  /** strop letu v m nad hladinou Vltavy */
  flightCeiling = 1500;
  /** zpevněná plocha pod bodem (dráha, pojezdová dráha, plocha); null = kontrola vypnutá */
  pavedAt: ((x: number, z: number) => boolean) | null = null;

  /** svět Rapieru, když běží (nastaví PhysicsProps); bez něj auto jede arkádově */
  carWorld: () => PhysicsWorld | null = () => null;
  /** jízda na vlastní vrstvě kol (#1347): zatím jen s `?carphys=1` */
  carPhysics = typeof location !== 'undefined' && new URLSearchParams(location.search).get('carphys') === '1';
  private ownCar: PlayerCar & { vehicle: Vehicle } | null = null;
  /** hráčovo auto ve světě Rapieru, pokud právě jede po vlastních kolech */
  get physicalCar(): PlayerCar & { vehicle: Vehicle } | null { return this.ownCar; }

  /** Těleso pro řízené auto: vznikne při jízdě, zmizí po vystoupení, výměně vozu a s vypnutou fyzikou. */
  private syncPhysicalCar(): void {
    const v = this.current?.carSpec ? this.current : null, world = this.carPhysics && v ? this.carWorld() : null, own = this.ownCar;
    if (own && (!world || own.vehicle !== v || own.payloadKg !== v.payloadKg || !own.alive)) {
      own.dispose(); this.ownCar = null;
      if (own.vehicle !== this.current && this.vehicles.includes(own.vehicle)) {
        const w = own.vehicle;
        w.pos.y = w.bore?.contact(w.pos.x, w.pos.z, 0)?.y ?? this.ctx.collision.groundAt(w.pos.x, w.pos.z, w.pos.y + 0.3).y;
        this.place(w);
      }
    }
    if (this.ownCar || !world || !v) return;
    const grip = { peak: 1, slide: 0.8 }, { collision } = this.ctx;
    const probe = cityProbe((x, z, y, out) => collision.groundAt(x, z, y, out, v.bore), () => grip, () => v.pos.y);
    this.ownCar = Object.assign(new PlayerCar(world, v.carSpec!, v.payloadKg, probe,
      { x: v.pos.x, y: v.pos.y, z: v.pos.z, heading: v.heading, speed: v.speed }), { vehicle: v });
    this.carGrip = grip;
  }
  private carGrip = { peak: 1, slide: 0.8 };

  /** Těleso pro auto z provozu, do kterého narazilo hráčovo auto na vlastní vrstvě kol; jinak null. */
  crashBody(spec: CarSpec, pose: CarPose): CrashedCar | null {
    const world = this.ownCar ? this.carWorld() : null;
    if (!world) return null;
    const { collision } = this.ctx, grip = roadGrip(this.roadSurfaceAt(pose.x, pose.z), this.roadWet, this.snowCover, this.surfaceGrip);
    return new CrashedCar(world, spec, (level) => cityProbe((x, z, y, out) => collision.groundAt(x, z, y, out), () => grip, level), pose);
  }

  private readonly driverFatigue = new DrowsyDriver();

  /** části dotykové nápovědy k letadlu, které ještě čekají, a za jak dlouho přijde další */
  private planeTips: (() => string)[] = [];
  private showedTouchCarHelp = false;
  private planeTipIn = 0;
  /** vozidlo, ke kterému patří ukázané a čekající rady */
  private hinted: Vehicle | null = null;
  /** Po výstupu, přesednutí, havárii i potopení rady k předchozímu vozidlu hned zmizí. */
  private dropStaleHints(): void {
    if (!this.hinted || this.current === this.hinted) return;
    this.hinted = null;
    this.planeTips = [];
    this.ctx.hud.dismissSource('vehicle-hint');
    this.ctx.hud.dismissSource('car-controls');
  }

  private planeHelp(): void {
    // Jízda ukazuje po výběru vlastní nápovědu, druhá by ji opakovala
    if (this.ctx.gameMode === 'ride') return;
    const { hud } = this.ctx;
    const exit = this.ctx.input.touchMode ? 'F' : keyLabel(physical(this.ctx.input.bindings, 'KeyF'));
    const challenge = modeRules[this.ctx.gameMode].letnaChallenge;
    if (this.ctx.input.touchMode) {
      // na malém displeji by celý návod zakryl přístroje i tlačítka: krátké části jdou po sobě
      hud.notify(t('veh.planeHelp'), 'info', PLANE_TIP * 1000, 'vehicle-hint');
      this.planeTips = [() => t('veh.planeSteer')];
      if (challenge) this.planeTips.push(() => t('skydive.planeHint', { exit }));
      this.planeTipIn = PLANE_TIP;
    } else {
      const hint = challenge ? ' ' + t('skydive.planeHint', { exit }) : '';
      const eyes = ultraCars() ? ' ' + t('veh.planeEyes', { view: keyLabel(physical(this.ctx.input.bindings, 'KeyV')) }) : '';
      hud.notify(t('veh.planeHelp') + eyes + hint, 'info', 9000, 'vehicle-hint');
    }
  }
  private nextPlaneTip(dt: number): void {
    if (!this.planeTips.length) return;
    if (this.current?.kind !== 'plane') { this.planeTips = []; return; }
    if ((this.planeTipIn -= dt) > 0) return;
    this.ctx.hud.notify(this.planeTips.shift()!(), 'info', PLANE_TIP * 1000, 'vehicle-hint');
    this.planeTipIn = PLANE_TIP;
  }

  update(dt: number, energy = 100): void {
    this.frameDt = dt;
    const { player, input, hud } = this.ctx;
    this.dropStaleHints();
    this.nextPlaneTip(dt);
    if (this.heldCar && !this.strandedCar) this.heldCar = undefined;
    this.damageDebris.mesh.visible = this.damageDebris.clusters > 0;
    if (this.tireMarks?.count && this.snowCover > 0.08) this.tireMarks.clear();
    this.horn = false;
    this.hornCooldown = Math.max(0, this.hornCooldown - dt);
    const held = this.hornPad >= 0 && !!navigator.getGamepads?.()[this.hornPad]?.buttons[VehicleManager.HORN_BUTTON]?.pressed;
    if (this.canHorn && !input.uiOpen && this.hornCooldown === 0
      && (input.pressed('KeyH') || (held && !this.hornHeld && document.hasFocus()))) {
      this.horn = true;
      this.hornCooldown = 0.4;
      this.ctx.audio.horn();
    }
    this.hornHeld = held;
    // vzdálená vozidla nekreslit (draw cally): auta a kola do 280 m, lodě a letadlo do 1,2 km
    const cam = this.ctx.camera.position, shells = ultraCars(), boats = shells && boatShells.get(BOAT_KEY), planes = shells && planeShells.get(PLANE_KEY);
    for (const v of this.vehicles) {
      if (v.rentalSite && v !== this.current) this.driftReleasedRental(v, dt);
      const d = Math.hypot(v.pos.x - cam.x, v.pos.z - cam.z);
      const seasonVisible = !v.rentalSite || rentalInSeason(v.rentalSite, this.ctx.time.today.m);
      v.model.root.visible = v === this.current || (seasonVisible && d < (v.kind === 'plane' || v.kind === 'boat' ? 1200 : 280));
      if (v.spec.water && v !== this.current && v.model.root.visible)
        v.model.root.position.y = v.pos.y + wakeBob(performance.now() / 1000, this.wakeAt(v, v.pos.x, v.pos.z));
      // silnice pod stojícím vozidlem se načetla až po něm
      if (v !== this.current && v.model.root.visible && (isTwoWheeler(v.kind) || v.isDetailed && v.carSpec) && v.tilt.version !== drawnSurface.version) this.place(v);
      const batchOnly = v.carSpec?.body === 'wasteTruck';
      v.setDetailed(!v.externalModel && !v.maintenance && !isServiceKind(v.kind) && !batchOnly && (v === this.current || v.occupied));
      const reshaped = v.setShell(v.kind === 'boat' ? !!boats && v.model.root.visible && d < BOAT_REACH.far : v.kind === 'plane' ? !!planes && v.model.root.visible && (v === this.current || d < PLANE_REACH.far) : !!shells && !!v.carSpec && v.isDetailed && !v.externalModel && shells.has(v.carSpec.body));
      if (reshaped) this.place(v);
      v.showFine(!!shells && v.model.root.visible && Math.hypot(d, cam.y - v.pos.y) < (v.isFine ? BIKE_FINE + 3 : BIKE_FINE));
      if (v.cockpit) v.cockpit.visible = v === this.current && this.ctx.rig.firstPerson && !v.hasShell;
      v.showSeats(v === this.current && v.isDetailed && !this.ctx.rig.firstPerson && !v.hasShell);
      if (v.glass) v.glass.visible = v.isDetailed && !v.hasShell && showCarGlass(v === this.current, this.ctx.rig.firstPerson);
      if (v.owned) v.showSticker(d < STICKER_RANGE, !!shells?.has(v.carSpec!.body));
      if (!v.isDetailed && !v.externalModel && v.model.updateLamps) v.model.lights![0].visible = false;
    }
    this.updateBeacons(dt);
    // dynamicky parkovaná auta kolem hráče
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) { this.spawnTimer = 1.5; this.streamLeft = STREAM_ADD; }
    if (this.streamLeft > 0) this.streamLeft = this.streamParked(1) ? this.streamLeft - 1 : 0;

    // U služebního vozu zůstávají i kola v dávce; zapiš matici až po pohybu.
    const car = this.current;
    const road = car?.kind === 'car' || car?.kind === 'van' || car?.kind === 'taxi';
    const slowing = this.driverFatigue.update(energy, road, car?.speed ?? 0, this.ctx.time.hour, dt);
    if (this.driverFatigue.warning) hud.notify(t('energy.driverWarning'));
    if (this.current?.rentalSite && this.current.rentalUntil <= this.ctx.time.abs) this.renewRentalOrReturn(this.current);
    if (this.ownCar || this.carPhysics) this.syncPhysicalCar();
    if (this.current) {
      this.drive(this.current, dt, slowing);
      const v = this.current;
      if (v?.carSpec) { // po havárii letadla nebo utopení je current už null
        this.ctx.rig.firstPersonHeading = v.heading;
        // oči řidiče zůstávají na místě v nakloněné kabině
        const eye = this.ctx.rig.firstPersonOffset.set(...v.carSpec.cockpit.camera);
        if (this.workCab) eye.set(...WORK_CABS[this.workCab].spec.cockpit.camera);
        else if (v.hasShell) ultraEye(eye, v.carSpec);
        eye.applyQuaternion(v.tilt.q); eye.y += v.tilt.dy;
      }
      this.writeParked();
      if (v?.carSpec && v.isDetailed) contactShade.add(v.pos.x, v.pos.y, v.pos.z, v.heading, v.carSpec);
      if (v) {
        const exit = () => this.tryExit();
        // v režimu Jízda se nevystupuje vůbec: k tomu slouží „Vyměnit“
        const ride = this.ctx.gameMode === 'ride';
        if (canOfferVehicleExit(v, ride)) {
          const label = t('veh.exit');
          const touchCar = this.ctx.input.touchMode && v.carSpec
            ? { kind: 'exit' as const, prompt: label } : undefined;
          this.ctx.offerInteraction({ key: 'KeyF', label, onButton: !touchCar, touchCar, dist: -Infinity, action: exit });
        } else if (!ride && !v.controlsLocked && v.kind === 'plane' && v.airborne) {
          this.skydive.offer(v.pos.x, v.pos.y - 2, v.pos.z, exit);
        }
      }
      return;
    }
    this.writeParked();
    if (this.skydive.active) { this.skydive.update(dt, this.wind); return; }
    if (player.mode !== 'foot') return;
    // nabídka nastoupení
    let best: Vehicle | null = null, bd = 1e9;
    for (const v of this.vehicles) {
      if (v.queueOnly) continue;
      if (v.rentalSite && !rentalInSeason(v.rentalSite, this.ctx.time.today.m) && v.rentalUntil <= this.ctx.time.abs) continue;
      const d = Math.hypot(v.pos.x - player.pos.x, v.pos.z - player.pos.z) - v.spec.radius;
      if (d < 2.5 && d < bd && Math.abs(v.pos.y - player.pos.y) < 3) { bd = d; best = v; }
    }
    if (best) {
      const v = best;
      if (v.rentalSite) {
        this.ctx.offerInteraction({ key: 'KeyF', label: t('watercraft.rentalPrompt', { name: v.label }), dist: bd,
          action: () => this.showRentalInfo(v) });
        return;
      }
      const touchCar = this.ctx.input.touchMode && v.carSpec && v !== this.strandedCar && !this.vehicleBanned(v)
        ? { kind: 'enter' as const, prompt: !v.paid && v.spec.fee
          ? t('veh.touchEnterFee', { fee: formatKc(v.spec.fee) }) : t('veh.touchEnter') }
        : undefined;
      this.ctx.offerInteraction({ key: 'KeyF', label: this.entryLabel(v), touchCar, dist: bd, action: () => this.enter(v) });
    }
  }

  private entryLabel(v: Vehicle): string {
    if (v === this.strandedCar) return t('own.strandedPrompt');
    if (this.vehicleBanned(v)) return t('driverPoints.vehiclePrompt');
    const fee = v.paid || v.spec.fee === 0 ? '' : ` (${formatKc(v.spec.fee)})`;
    return t('veh.enter', { name: v.label, fee });
  }

  private rentalOffer(v: Vehicle): RentalAvailability | null {
    if (!v.rentalSite) return null;
    const day = this.ctx.time.today;
    return rentalAvailability(v.rentalSite, { month: day.m, weekday: day.wd, hour: this.ctx.time.hour, minute: this.ctx.time.minute }, this.rentalConditions());
  }

  private showRentalInfo(v: Vehicle): void {
    if (!v.rentalSite) return;
    const activeLease = v.rentalUntil > this.ctx.time.abs;
    const offer = this.rentalOffer(v);
    const rate = (price: number) => t('watercraft.rate', { price: formatKc(price) });
    const status = activeLease ? t('watercraft.status.paid') : offer?.open ? t('watercraft.status.open')
      : offer?.reason === 'season' ? t('watercraft.status.season')
        : offer?.reason === 'weather' ? t('watercraft.status.weather') : t('watercraft.status.hours');
    const details = v.rentalSite === 'yellow-baths'
      ? t('watercraft.details.sup', { season: t('watercraft.season.sup'), dayRate: rate(250), eveningRate: rate(350), status })
      : t('watercraft.details.rowboat', { season: t('watercraft.season.rowboat'), rate: rate(300), status });
    const mayRent = activeLease || !!offer?.open;
    const label = activeLease ? t('watercraft.reboard') : t('watercraft.rentNow', { rate: rate(offer?.rate ?? 0) });
    this.ctx.hud.dialog(t('watercraft.rentalTitle', { name: v.label }), details,
      mayRent ? [{ label, action: () => this.enter(v) }] : []);
  }

  private renewRentalOrReturn(v: Vehicle): void {
    const offer = this.rentalOffer(v);
    if (offer?.open && offer.rate !== null
      && this.ctx.economy.spend(offer.rate, t('watercraft.rentLog', { name: v.label }))) {
      v.rentalUntil = this.ctx.time.abs + 3600;
      return;
    }
    this.ctx.hud.notify(t('watercraft.rentalEnded'), 'info', 5000);
    this.fallIntoWater(v, false);
  }

  /** An unattended hired craft drifts with the same current and wind as a player-controlled craft. */
  private driftReleasedRental(v: Vehicle, dt: number): void {
    if (!isPaddleCraft(v.kind) || !v.rentalSite || !v.wasDriven || v.occupied || dt <= 0) return;
    const collision = this.ctx.collision;
    const here = collision.groundAt(v.pos.x, v.pos.z, -Infinity);
    if (!here.water) return;
    const [, fx, fz] = riverFlow(v.pos.x, v.pos.z);
    const velocity = waterCraftVelocity(0, v.heading, { x: fx, z: fz }, { x: this.wind.x, z: this.wind.y }, this.wind.z);
    let nx = v.pos.x + velocity.x * dt, nz = v.pos.z + velocity.z * dt;
    if (v.kind === 'paddleboard') {
      const bound = paddleboardNorthBoundary(v.rentalSite, v.pos.z, nz);
      nx = bound.blocked ? v.pos.x : nx; nz = bound.z;
    }
    const at = { x: v.pos.x, z: v.pos.z, heading: v.heading };
    ({ x: nx, z: nz } = keepAfloat(this.depthAt, at, { ...at, x: nx, z: nz }, HULLS[v.kind]));
    const res = collision.resolve(nx, nz, v.spec.radius, here.level - 0.5, 1.5);
    const next = collision.groundAt(res.x, res.z, -Infinity);
    if (res.hit || !next.water || Math.abs(next.level - here.level) > 0.3) return;
    v.pos.set(res.x, next.level + Math.sin(performance.now() / 700) * boatBob(this.wind.z), res.z);
    this.place(v);
  }

  private updatePaddleTools(v: Vehicle): void {
    if (v.oars) setOars(v.model, v.oars);
    if (v.model.paddles) v.sup?.apply(v.model.paddles[0], v.occupied);
  }

  /**
   * Zaparkovaná auta do dávky: LOD0 do CAR_LOD0_DIST (nejvýš 12 nejbližších), dál a z letadla LOD1. Matice
   * z polohy a natočení vozidla (auto stojí, náklon 0).
   */
  private writeParked(): void {
    const cam = this.ctx.camera.position, B = this.parkedCars;
    const aerial = this.current?.kind === 'plane';
    const r2 = CAR_LOD0_DIST * CAR_LOD0_DIST;
    const d2 = (v: Vehicle) => (v.pos.x - cam.x) ** 2 + (v.pos.y - cam.y) ** 2 + (v.pos.z - cam.z) ** 2;
    let n = 0;
    if (!aerial) for (const v of this.vehicles) if (v.carSpec && !v.externalModel && v.model.root.visible && !v.isDetailed && n < this.near.length) { const d = d2(v); if (d < r2) this.near[n++] = d; }
    const lim = aerial ? -1 : nearestLimit(this.near, n, 12, r2);
    B.begin();
    const shells = ultraCars();
    B.round = !!shells;
    shells?.work.register(B);
    if (shells && this.shellCars?.owner !== shells) this.shellCars = { owner: shells, source: shells.source() };
    const ultra = shells ? this.shellCars!.source : null;
    shells?.frame(this.ctx.camera); ultra?.begin();
    this.drawWorkCab();
    this.drawBoats();
    this.drawPlanes();
    const tender = this.openTender(!!shells);
    for (const v of this.vehicles) {
      if (!v.carSpec || v.externalModel || !v.model.root.visible) continue;
      if (v.isDetailed) {
        if (v.hasShell && ultra) {
          v.model.root.updateMatrix();
          ultra.add(v.carSpec.body, v.model.root.matrix, v.paint, d2(v), v.plateSeed, v.model.wheels[0].rotation.x, v.steerAngle, v.damage, this.lampsOf(v), true, v.model.wheels[2]?.rotation.x);
        }
        if (v !== this.current) contactShade.add(v.pos.x, v.pos.y, v.pos.z, v.heading, v.carSpec);
        continue;
      }
      const d = d2(v);
      if (v.carSpec) {
        this.tmpQ.setFromEuler(this.tmpE.set(v.pitch, v.heading, v.lean, 'YXZ'));
        this.bodyOrigin(v, this.tmpQ);
      } else {
        this.tmpQ.setFromAxisAngle(this.up, v.heading);
        this.tmpPos.copy(v.pos);
      }
      const own = v === this.current;
      if (!own) v.rollAlong();
      const open = v.deployed && !own && v.carSpec.body === 'fire';
      const shell = !!ultra && !v.maintenance && !aerial && d < ULTRA_REACH * ULTRA_REACH && shells!.has(v.carSpec.body);
      this.lean(v, this.tmpPos, this.tmpQ);
      // nálepka i rozsvícené čočky jsou součástí modelu, karoserie se kreslí z dávky: obojí musí mít stejný náklon
      const running = this.running(v), lamps = running || v.beacons ? this.lampsOf(v) : undefined;
      const hazards = v.damage.hazards && Math.abs(v.speed) < 0.5;
      const lit = !!v.model.updateLamps && running && (v.batchLamps || !!lamps?.head || !!lamps?.brake || !!lamps?.reverse || hazards);
      if (v.hasSticker || v.batchLamps || lit) { v.model.root.position.copy(this.tmpPos); v.model.root.quaternion.copy(this.tmpQ); }
      this.tmpM.compose(this.tmpPos, this.tmpQ, this.tmpS);
      const lod = d < r2 && d <= lim && B.lod0 < 12 ? 0 : 1;
      if (shell && open && tender?.source.add(OPEN_TENDER, this.tmpM, v.paint, d, v.plateSeed, v.wheelRoll, 0, v.damage, lamps)) {
        contactShade.add(v.pos.x, v.pos.y, v.pos.z, v.heading, v.carSpec);
        continue;
      }
      if (shell && ultra!.add(v.carSpec.body, this.tmpM, v.paint, d, v.plateSeed, v.wheelRoll, own ? v.steerAngle : 0, v.damage, lamps)) {
        // služební vůz jede v dávce: kabina i oči řidiče patří k nakloněné karoserii Ultra
        if (own && this.ctx.rig.firstPerson) {
          if (v.cockpit) v.cockpit.visible = false;
          const eye = ultraEye(this.ctx.rig.firstPersonOffset.set(...v.carSpec.cockpit.camera), v.carSpec).applyQuaternion(v.tilt.q); eye.y += v.tilt.dy;
        }
        contactShade.add(v.pos.x, v.pos.y, v.pos.z, v.heading, v.carSpec);
        continue;
      }
      const showGlass = d <= CAR_GLASS_DIST * CAR_GLASS_DIST && showCarGlass(own, this.ctx.rig.firstPerson);
      // z pohledu řidiče platí kabina z cockpit.ts, podrobné sedadlo a stěna by v ní překážely
      B.round = !!shells && !(own && this.ctx.rig.firstPerson);
      const added = v.maintenance
        ? B.addCustom(`${v.maintenance}|${own && this.ctx.rig.firstPerson ? 'kabina' : lod}`, lod, this.tmpM, v.paint, v.wheelRoll, own ? v.steerAngle : 0, v.damage, showGlass)
        : open ? B.addCustom(`${OPEN_TENDER}|${lod}`, lod, this.tmpM, v.paint, v.wheelRoll, 0, v.damage, false)
        : own && this.workCab ? B.addCustom('wasteTruck|kabina', lod, this.tmpM, v.paint, v.wheelRoll, v.steerAngle, v.damage, false)
        : B.add(v.carSpec.body, lod, this.tmpM, v.paint, v.wheelRoll, own ? v.steerAngle : 0, v.damage, showGlass);
      if (!added) break;
      // i osobní vůz z dávky, který jede bez hráče (taxi ze stanoviště, noční sraz a závod)
      if (v.model.updateLamps && (v.model.lights![0].visible = lit) && !own && lamps)
        v.model.updateLamps(!!lamps.head, !!lamps.brake, 0, !!lamps.reverse, hazards, v.damage.brokenMask);
      B.round = !!shells;
      if (v.blade) B.addCustom(`blade|${lod}`, lod, this.bladeMatrix(v), v.paint);
      contactShade.add(v.pos.x, v.pos.y, v.pos.z, v.heading, v.carSpec);
    }
    B.end();
    ultra?.end(); tender?.source.end();
  }

  /** podrobná otevřená cisterna; než ji worker postaví, stojí tam zavřená */
  private openTender(on: boolean): ReturnType<typeof openTenders.get> {
    openTenders.update(on && this.vehicles.some((v) => v.deployed && v !== this.current && v.model.root.visible) ? OPEN_TENDER : null);
    const t = openTenders.get(OPEN_TENDER);
    t?.cars.frame(undefined, false); t?.source.begin();
    return t;
  }

  /** poloha radlice: obě její strany sledují povrch, ať vůz stojí na rovině, nebo ve svahu */
  private bladeMatrix(v: Vehicle): THREE.Matrix4 {
    const s = Math.sin(v.heading), c = Math.cos(v.heading), x = v.pos.x + s * BLADE_AHEAD, z = v.pos.z + c * BLADE_AHEAD;
    const top = (k: number): number => v.bore?.contact(x + c * k, z - s * k, 0)?.y ?? this.ctx.collision.groundAt(x + c * k, z - s * k, v.pos.y + 0.5).y;
    // u obrubníku nebo na hraně mostu se radlice vozu drží, neskočí
    const near = (y: number): number => Math.max(v.pos.y - 0.4, Math.min(v.pos.y + 0.4, y)), left = near(top(BLADE_HALF)), right = near(top(-BLADE_HALF));
    this.tmpPos.set(x, (left + right) / 2 + v.blade!.lift + bladeHeight(v.blade!.up), z);
    this.tmpQ.setFromEuler(this.tmpE.set(0, v.heading, Math.atan2(left - right, 2 * BLADE_HALF), 'YXZ'));
    return this.tmpM.compose(this.tmpPos, this.tmpQ, this.tmpS);
  }

  private shellCars: { owner: object; source: UltraCarSource } | null = null;
  private lamps: CarLamps = { head: 0, tail: 0, brake: 0, reverse: 0, left: 0, right: 0, day: 0 };
  /** jede vůz? řídí ho hráč, nebo ho posouvá simulace; odstavené auto zůstává zhasnuté */
  private running(v: Vehicle): boolean { return v === this.current || v.engineOn || Math.abs(v.speed) > 0.3; }

  /** Majáky běží i odstavenému vozu; odlesk a záře patří řízenému, jinak nejbližšímu se zapnutými majáky. */
  private updateBeacons(dt: number): void {
    playerBeacon.value.w = 0;
    this.beaconGlow.clear();
    this.beaconGlow.setDark(this.dark());
    const p = this.ctx.player.pos;
    let near: Vehicle | null = null, best = Infinity;
    for (const v of this.vehicles) {
      if (!v.beacons || !v.carSpec?.beacon) continue;
      v.beaconTime += dt;
      const d = v === this.current ? -1 : Math.hypot(v.pos.x - p.x, v.pos.z - p.z);
      if (d < best) { best = d; near = v; }
    }
    if (!near) return;
    // záře patří ke karoserii posazené na kola; silnice pod odstaveným vozem se mohla načíst až po něm
    if (near !== this.current && !near.externalModel) this.place(near);
    this.emitBeacon(near);
  }

  private emitBeacon(v: Vehicle): void {
    const { position, quaternion } = v.model.root, spec = v.carSpec!, sides = beaconSides(v.beaconTime);
    // služební vozy kreslí v Ultra dávka (jen do ULTRA_REACH) a `hasShell` u nich zůstává vypnuté
    const shell = v.hasShell || (!v.maintenance && !!ultraCars()?.has(spec.body) && position.distanceToSquared(this.ctx.camera.position) < ULTRA_REACH * ULTRA_REACH);
    // Světlo na ulici vychází z právě svítící půlky rampy, takže se s bliknutím střídá zleva doprava.
    this.tmpV.set(((sides & 1) - (sides >> 1)) * spec.beacon!.x * 0.65, beaconY(spec, shell), spec.beacon!.z).applyQuaternion(quaternion).add(position);
    playerBeacon.value.set(this.tmpV.x, this.tmpV.y, this.tmpV.z, sides ? 1 : 0);
    this.beaconGlow.set(spec, position, quaternion, sides, shell);
  }

  /** světla vozu pro dávku Ultra; stejná pravidla jako `updateLamps`. Odstavený vůz má jen majáky a výstražná světla */
  private lampsOf(v: Vehicle): CarLamps {
    const l = this.lamps, on = this.running(v), night = on && this.dark() >= (v.kind === 'plane' ? PLANE_DUSK : 0.3), hazards = v.damage.hazards && Math.abs(v.speed) < 0.5;
    const flash = hazards ? litIndicator(1, performance.now() / 1000) : 0;
    l.head = l.tail = night ? 1 : 0;
    l.day = on && !night ? 1 : 0;
    l.cabin = night && v.kind === 'plane' ? PLANE_CABIN[this.ctx.rig.firstPerson && !this.guestView ? 'pilot' : 'outside'] : 0;
    l.power = l.own = on ? 1 : 0; l.speed = Math.abs(v.speed) * 3.6;
    l.brake = on && v.braking ? 1 : 0;
    l.reverse = on && v.speed < -0.05 ? 1 : 0;
    l.left = flash || (v.blink > 0 ? 1 : 0); l.right = flash || (v.blink < 0 ? 1 : 0);
    l.beacon = v.beacons ? beaconSides(v.beaconTime) : 0;
    return l;
  }

  /** Půjčovna se při návratu dlaždice nesmí zduplikovat; odložené kolo uklidíme, až se hráč vzdálí. */
  private pruneTileBikes(bikes: Vehicle[]): void {
    const p = this.ctx.player.pos;
    for (let i = bikes.length - 1; i >= 0; i--) {
      const v = bikes[i];
      if (v !== this.current && (!v.wasDriven || Math.hypot(v.pos.x - p.x, v.pos.z - p.z) > 320)) this.removeVehicle(v);
    }
  }

  /** klávesa V: z místa řidiče nebo z očí na otevřeném plavidle; false = tohle vozidlo pohled z očí nemá */
  toggleEyes(): boolean {
    const v = this.current, { rig } = this.ctx;
    if (!v || !(v.carSpec || this.eyeView(v))) return false;
    rig.firstPerson = !rig.firstPerson;
    this.eyesChosen = true;
    this.autoEyes = false;
    rig.yaw += facing(v.kind);
    if (facing(v.kind)) rig.pitch = rig.firstPerson ? eyePitch(v.kind) : 0.22;
    return true;
  }

  /** plavidlo s pohledem z očí; motorový člun ho má, jen když je postavené stanoviště kormidelníka */
  private eyeView(v: Vehicle): boolean { return hasEyeView(v.kind) || this.atHelm || this.atYoke; }

  /** hráč stojí u kormidla podrobného člunu Ultra; jednoduchý člun kormidelnu nemá a hráče neukazuje */
  private get atHelm(): boolean { return this.current?.kind === 'boat' && !!ultraCars() && !!boatShells.get(BOAT_KEY); }

  /** pilot sedí v podrobném letadle Ultra; jednoduchý model kabinu nemá */
  private get atYoke(): boolean { const v = this.current; return v?.kind === 'plane' && v.hasShell; }

  /** herní kamera se nakloní s letadlem; volá se jednou za snímek hned po `CameraRig.update`, který ji staví rovně */
  tiltPilotView(camera: THREE.Camera): void {
    const v = this.current;
    if (!v || !this.atYoke || !this.ctx.rig.firstPerson) return;
    camera.quaternion.premultiply(this.tmpQ.setFromAxisAngle(this.up, -this.ctx.rig.firstPersonHeading)).premultiply(v.quat);
    camera.updateMatrixWorld();
  }

  /**
   * Blízká rovina pro pohled z kabiny letadla, jinak null. Kameru `eye` jen čte, protože ji volá i fotorežim se svou
   * kamerou; cizí kamera dál od letadla dostane null, aby v dálce zbytečně neubývala přesnost hloubky.
   */
  pilotNear(eye: THREE.Vector3): number | null {
    const v = this.current;
    if (!v || !this.atYoke || !this.ctx.rig.firstPerson) return null;
    if (this.guestView) return eye.distanceTo(v.pos) < GUEST_NEAR_DIST ? 0.3 : null;
    return v.model.root.scale.x > 1 ? 0.6 : 0.1;
  }

  /**
   * Fotorežim a volná kamera (`on`) se dívají odjinud než z očí pilota: letadlo i postava pak mají skutečnou velikost.
   * Ve fotorežimu a v pauze `update` neběží, proto se změna hned zapíše i do dávky letadel.
   */
  setGuestView(on: boolean): void {
    if (this.guestView === on) return;
    this.guestView = on;
    const v = this.current;
    if (!v || !this.farCabin || !this.atYoke || !this.ctx.rig.firstPerson) return;
    this.zoomCabin(v, on ? 1 / CABIN_ZOOM : CABIN_ZOOM);
    this.frameDt = 0;
    this.drawPlanes();
  }
  private guestView = false;

  /** zvětší nebo vrátí letadlo s pilotem kolem jeho očí */
  private zoomCabin(v: Vehicle, k: number): void {
    for (const o of [v.model.root, this.ctx.player.avatar.root]) { o.scale.multiplyScalar(k); o.position.sub(this.cabinEye).multiplyScalar(k).add(this.cabinEye); }
  }
  private readonly cabinEye = new THREE.Vector3();

  /** hráč z očí vidí vlastní ruce: v kabině Ultra na volantu, na otevřeném plavidle na pádle nebo veslech */
  get ownHands(): boolean {
    const v = this.current;
    return this.closeCabin || (!!v && this.ctx.rig.firstPerson && this.eyeView(v) && !!ultraCars());
  }

  /** kabina hráčova vozidla, ve které nesněží ani neprší (`Weather.cabin`); kolo a otevřená plavidla nemají nic */
  dryRoom(room: DryRoom): void {
    const v = this.current, work = this.workCab;
    const boxes = !v ? null : this.atYoke ? DRY_PLANE : this.atHelm ? DRY_HELM : work ? dryCabin(WORK_CABS[work].spec, true) : v.carSpec && dryCabin(v.carSpec, v.externalModel || !!v.maintenance);
    if (!v || !boxes) return;
    v.model.root.updateMatrix();
    room.begin();
    for (const box of boxes) room.add(v.model.root.matrix, box);
    room.end();
  }

  /** řidič sedí v kabině Ultra: strop a sloupky má tak blízko, že je běžná blízká rovina kamery usekne */
  get closeCabin(): boolean {
    const v = this.current, spec = v?.carSpec;
    return !!spec && this.ctx.rig.firstPerson && (!!this.workCab || (!v!.workCab && !v!.externalModel && !!ultraCars()?.has(spec.body)));
  }

  /** hráč sedí v plné kabině pracovního vozu, který má zvenku vlastní jednoduchý model */
  get workCab(): WorkCab | null {
    const key = this.current?.workCab;
    return key && this.ctx.rig.firstPerson && ultraCars() && workCabs.get(key) ? key : null;
  }

  /** kabinu si vůz vyžádá hned po nastoupení, kreslí se jen z místa řidiče */
  private drawWorkCab(): void {
    const v = this.current;
    workCabs.update(ultraCars() && v ? v.workCab : null);
    const seated = this.workCab;
    for (const [key, { cars, source }] of workCabs.ready()) {
      cars.frame(); source.begin();
      if (v && key === seated) {
        this.tmpQ.setFromEuler(this.tmpE.set(v.pitch, v.heading, v.lean, 'YXZ'));
        this.lean(v, this.bodyOrigin(v, this.tmpQ), this.tmpQ);
        this.tmpM.compose(this.tmpPos, this.tmpQ, this.tmpS);
        source.add(key, this.tmpM, v.paint, 0, v.plateSeed, 0, v.steerAngle, undefined, this.lampsOf(v));
        if (v.cockpit) v.cockpit.visible = false;
      }
      source.end();
    }
  }

  /** podrobné motorové čluny; až po kabinách, jejich nový snímek zhasíná odlesk displejů */
  private drawBoats(): void {
    const cam = this.ctx.camera.position;
    let near = false;
    if (ultraCars()) for (const v of this.vehicles) near ||= v.kind === 'boat' && v.model.root.visible && Math.hypot(v.pos.x - cam.x, v.pos.z - cam.z) < BOAT_REACH.load;
    boatShells.update(near ? BOAT_KEY : null);
    const shell = boatShells.get(BOAT_KEY);
    if (!shell) return;
    shell.cars.frame(undefined, false); shell.source.begin();
    for (const v of this.vehicles) {
      if (v.kind !== 'boat' || !v.hasShell || !v.model.root.visible) continue;
      const root = v.model.root, own = v === this.current;
      root.updateMatrix();
      // devítimetrová loď zabere v záběru víc než auto: podrobnost se dělí podle poloviční vzdálenosti
      const d2 = own ? 0 : ((root.position.x - cam.x) ** 2 + (root.position.y - cam.y) ** 2 + (root.position.z - cam.z) ** 2) / 4;
      // plná dávka: člun kreslí jednoduchý model
      if (!shell.source.add(BOAT_KEY, root.matrix, v.paint, d2, v.plateSeed, 0, own ? v.steerAngle : 0, undefined, own ? this.lampsOf(v) : undefined, true, own ? v.throttle * THROTTLE.swing : 0)) v.setShell(false);
    }
    shell.source.end();
  }

  private propellers = new Map<Vehicle, Propeller>();
  private flightDisplay: FlightDisplay | null = null;
  private planeLights: PlaneLights | null = null;
  /** podrobná letadla, jejich vrtule a displej před pilotem */
  private drawPlanes(): void {
    const cam = this.ctx.camera.position;
    let near = false;
    if (ultraCars()) for (const v of this.vehicles) near ||= v.kind === 'plane' && (v === this.current || (v.model.root.visible && Math.hypot(v.pos.x - cam.x, v.pos.z - cam.z) < PLANE_REACH.load));
    planeShells.update(near ? PLANE_KEY : null);
    const shell = planeShells.get(PLANE_KEY);
    for (const [v, p] of this.propellers) if (!shell || !v.hasShell || !this.vehicles.includes(v)) { p.dispose(); this.propellers.delete(v); }
    const seated = this.atYoke && this.ctx.rig.firstPerson;
    if (this.planeLights && !this.atYoke) { this.planeLights.dispose(); this.planeLights = null; }
    if (!seated && this.flightDisplay) { this.flightDisplay.dispose(); this.flightDisplay = null; }
    if (!shell) return;
    shell.cars.frame(undefined, false); shell.source.begin();
    for (const v of this.vehicles) {
      if (v.kind !== 'plane' || !v.hasShell || !v.model.root.visible) continue;
      const root = v.model.root, own = v === this.current;
      root.updateMatrix();
      const d2 = own ? 0 : ((root.position.x - cam.x) ** 2 + (root.position.y - cam.y) ** 2 + (root.position.z - cam.z) ** 2) / 4;
      if (!shell.source.add(v.gearDown ? PLANE_KEY : PLANE_UP, root.matrix, v.paint, d2, v.plateSeed, 0, own ? v.steerAngle : 0, undefined, own ? this.lampsOf(v) : undefined, true, own ? v.throttle * POWER_LEVER.swing : 0)) { v.setShell(false); continue; }
      let p = this.propellers.get(v);
      if (!p) { this.propellers.set(v, p = new Propeller()); root.add(p.root); }
      p.spin(own ? v.throttle : 0, own, this.frameDt);
    }
    shell.source.end();
    const v = this.current;
    if (v && this.atYoke) {
      this.planeLights ??= new PlaneLights();
      if (this.planeLights.mesh.parent !== v.model.root) v.model.root.add(this.planeLights.mesh);
      this.planeLights.update(true, this.dark(), this.frameDt);
    }
    if (seated && v) {
      this.flightDisplay ??= new FlightDisplay();
      if (this.flightDisplay.mesh.parent !== v.model.root) v.model.root.add(this.flightDisplay.mesh);
      this.flightDisplay.update(flightData(v.quat, v.speed, v.pos.y));
    }
  }

  /** pilot v kabině Ultra a poloha jeho očí; mimo Ultra zůstává letadlo jen zvenku */
  private seatPilot(v: Vehicle, turn: number, dt: number): void {
    const { player, rig } = this.ctx, av = player.avatar.root, root = v.model.root, seated = this.atYoke;
    root.scale.setScalar(1); av.scale.setScalar(player.avatar.scale);
    player.setVisible(seated);
    rig.firstPersonSeat = seated;
    if (!seated) { rig.firstPerson = false; return; }
    player.avatar.animate(dt, 0, 'sit', {
      crank: null, crankR: 0, grip: null, recline: 0.04,
      wheelGrip: [0.18, YOKE.hub[1] - PILOT_SEAT[1], YOKE.hub[2] - PILOT_SEAT[2]], wheelRim: yokeRim(v.steerAngle),
      footwell: [CABIN_FLOOR - PILOT_SEAT[1], YOKE.hub[2] - PILOT_SEAT[2] + 0.2],
    });
    av.position.set(...PILOT_SEAT).applyQuaternion(v.quat).add(v.pos);
    const eye = posedEye(player.avatar.bones, player.avatar.dims, this.tmpV).multiplyScalar(player.avatar.scale).applyQuaternion(v.quat).add(av.position);
    rig.firstPersonOffset.copy(eye).sub(v.pos).applyAxisAngle(this.up, -rig.followYaw);
    rig.firstPersonHeading = rig.followYaw;
    if (!rig.firstPerson) return;
    // pohled drží směr vůči letadlu i v zatáčce
    rig.yaw += turn;
    // Kabina potřebuje blízkou rovinu 10 cm, s ní by se ale na dálku slévaly silnice s terénem. Ve výšce se proto letadlo
    // s pilotem zvětší kolem očí: obraz je stejný a rovina může být dál.
    const h = v.pos.y - this.ctx.collision.groundAt(v.pos.x, v.pos.z, v.pos.y).y;
    this.farCabin = h > (this.farCabin ? 35 : 45);
    this.cabinEye.copy(eye);
    if (this.farCabin && !this.guestView) this.zoomCabin(v, CABIN_ZOOM);
  }
  private farCabin = false;
  private frameDt = 0;

  /** počátek modelu nakloněného kolem těžiště */
  private bodyOrigin(v: Vehicle, q: THREE.Quaternion): THREE.Vector3 {
    const pivot = centreOfGravityHeightM(v.carSpec!, v.payloadKg);
    this.tmpV.set(0, pivot, 0).applyQuaternion(q);
    return this.tmpPos.copy(v.pos).addScaledVector(this.up, pivot).sub(this.tmpV);
  }

  /** doplní kolem hráče nejvýš `max` parkovaných aut a vrátí, kolik jich přidalo */
  private streamParked(max = STREAM_ADD): number {
    for (const [key, bikes] of this.tileBikes) if (!this.tileSpots.has(key)) this.pruneTileBikes(bikes);
    const p = this.ctx.player.pos;
    // odstranit vzdálená
    for (const v of [...this.vehicles]) {
      if (!v.persistent && !v.occupied && Math.hypot(v.pos.x - p.x, v.pos.z - p.z) > 320) this.removeVehicle(v);
    }
    const parked = this.vehicles.filter((v) => !v.persistent).length;
    if (parked >= 28) return 0;
    const colors = ['#c0392b', '#2c3e50', '#7f8c8d', '#ecf0f1', '#16a085', '#8e44ad', '#2980b9', '#d35400', '#1b1b1b', '#95a5a6', '#556b2f'];
    let tries = 0;
    let added = 0;
    while (added < max && tries++ < 80 && this.parkSpots.length) {
      const s = this.parkSpots[Math.floor(this.rnd() * this.parkSpots.length)];
      const d = Math.hypot(s.x - p.x, s.z - p.z);
      if (s.slot && s.slot === this.reservedSlot) continue;
      if (d < 60 || d > 280 || this.parkingClosed?.(s.x, s.z)) continue;
      if (this.vehicles.some((v) => Math.hypot(v.pos.x - s.x, v.pos.z - s.z) < 6)) continue;
      if (s.slot && this.parkingAvailable?.(s.slot) === false) continue;
      let v: Vehicle;
      if (s.slot) {
        // místo podél ulice: stejné auto, jaké tam kreslí StreetParking
        const look = parkedLook(s.x, s.z);
        v = new Vehicle('car', s.x, s.z, this.parkingHeading(s.x, s.z, s.h), look.color, false, look.body);
        v.plateSeed = parkedPlate(s.x, s.z); // stejná značka, jakou auto mělo mezi zaparkovanými
        v.slot = s.slot;
      } else {
        const kind: VehicleKind = this.rnd() < 0.12 ? 'van' : 'car';
        const body = kind === 'car' ? passengerBody(this.rnd()) : undefined, paint = (c: string) => (ultraMode.active ? realisticPaint(s.x, s.z) : c);
        v = new Vehicle(kind, s.x, s.z, this.parkingHeading(s.x, s.z, s.h + (this.rnd() < 0.5 ? Math.PI : 0)), paint(colors[Math.floor(this.rnd() * colors.length)]), false, body);
      }
      this.addVehicle(v, parkingSupport(this.ctx.collision, s.x, s.z, s.h).y);
      added++;
    }
    return added;
  }

  /** po alkoholu se neřídí nic, ani kolo, koloběžka či loďka (`drivingBanned`; ověř dřív, než se strhne půjčovné nebo startovné) */
  tooDrunk(): boolean { return this.ctx.player.drinkPending || this.ctx.player.drunk > 0; }

  enter(v: Vehicle): void {
    const { player, economy, hud, rig, gameMode } = this.ctx;
    if (this.current || player.mode !== 'foot' || !this.ctx.outdoors || !this.vehicles.includes(v) || v.queueOnly) return;
    if (v === this.strandedCar) { hud.notify(t('own.stranded')); return; }
    if (this.vehicleBanned(v)) { hud.notify(t('driverPoints.vehicleDenied'), 'bad'); return; }
    if (this.tooDrunk()) { hud.notify(t('veh.drunk'), 'bad'); return; }
    if (v.rentalSite && v.rentalUntil <= this.ctx.time.abs) {
      const offer = this.rentalOffer(v);
      if (!offer?.open || offer.rate === null) {
        hud.notify(t(offer?.reason === 'season' ? 'watercraft.status.season'
          : offer?.reason === 'weather' ? 'watercraft.status.weather' : 'watercraft.status.hours'), 'bad');
        return;
      }
      if (!economy.spend(offer.rate, t('watercraft.rentLog', { name: v.label }))) { hud.notify(t('veh.noMoney'), 'bad'); return; }
      v.rentalUntil = this.ctx.time.abs + 3600;
    } else if (!v.rentalSite && !v.paid && v.spec.fee > 0) {
      if (!economy.spend(v.spec.fee, v.label)) { hud.notify(t('veh.noMoney'), 'bad'); return; }
      v.paid = true;
    }
    player.bore = v.bore;
    this.current = v;
    this.dropStaleHints();
    this.hinted = v;
    v.occupied = true;
    v.wasDriven = true;
    v.parked = false;
    player.mode = 'vehicle';
    const open = isTwoWheeler(v.kind) || v.kind === 'paddle' || v.kind === 'kayak' || isPaddleCraft(v.kind) || !!v.carSpec;
    player.setVisible(open);
    if (player.swimming) { player.swimming = false; player.onGround = false; player.vel.set(0, 0, 0); }
    rig.setMode(v.spec.cam[0], v.spec.cam[1], true);
    rig.yaw = v.heading;
    rig.firstPerson = false;
    this.eyesChosen = false;
    this.autoEyes = false;
    this.chaseEyesUsed = false;
    rig.firstPersonSeat = !!v.carSpec || hasEyeView(v.kind);
    rig.followPitch = eyePitch('');
    // Ruční sklon se při nástupu nepřepisuje. Stojící vůz ho sám nevrátí.
    this.walkPitch = v.carSpec && v.carSpec.length >= LONG_BODY ? rig.pitch : null;
    if (v.carSpec) rig.firstPersonOffset.set(...v.carSpec.cockpit.camera);
    rig.firstPersonHeading = v.heading;
    if (isPaddleCraft(v.kind)) {
      v.strokePhase = v.strokeCount = 0; v.strokeSide = v.kind === 'rowboat' ? 0 : -1; v.strokeActive = false;
      v.kneeling = false; v.balanceExposure = 0; v.sup?.rest(); v.oars?.rest();
      this.ctx.audio.stopEngine();
      const device = this.ctx.input.controlDevice;
      const touch = device === 'touch', gamepad = device === 'gamepad';
      let help: string;
      if (v.kind === 'paddleboard') {
        if (touch) help = t('watercraft.supHelp.touch');
        else if (gamepad) help = t('watercraft.supHelp.gamepad');
        else {
          const keys = this.ctx.input.bindings;
          const key = (code: Action) => keyLabel(physical(keys, code));
          help = tIn(getLanguage(), 'watercraft.supHelp', {
            forward: key('KeyW'), reverse: key('KeyS'), left: key('KeyA'), right: key('KeyD'),
            stance: key('KeyV'), exit: key('KeyF'),
          });
        }
      } else if (touch) help = t('watercraft.rowboatHelp.touch');
      else if (gamepad) help = t('watercraft.rowboatHelp.gamepad');
      else {
        const keys = this.ctx.input.bindings;
        const key = (code: Action) => keyLabel(physical(keys, code));
        help = tIn(getLanguage(), 'watercraft.rowboatHelp', {
          forward: key('KeyW'), reverse: key('KeyS'), left: key('KeyA'), right: key('KeyD'), view: key('KeyV'), exit: key('KeyF'),
        });
      }
      if (gameMode !== 'ride') hud.notify(help, 'info', 7500, 'vehicle-hint');
    }
    if (v.kind === 'plane') {
      v.quat.setFromEuler(new THREE.Euler(0, v.heading, 0, 'YXZ'));
      v.vel.set(0, 0, 0);
      v.throttle = 0;
      v.gearDown = true;
      this.planeHelp();
    } else if (gameMode !== 'ride' && isServiceKind(v.kind)) {
      const { bindings } = this.ctx.input;
      hud.notify(t('veh.serviceHelp', {
        beacon: keyLabel(physical(bindings, 'KeyJ')), siren: keyLabel(physical(bindings, 'KeyK')),
      }), 'info', 6000, 'vehicle-hint');
    } else if (gameMode !== 'ride' && v.kind === 'taxi') {
      hud.notify(this.taxiNote?.() ?? t('veh.taxiJob'), 'info', 6000, 'vehicle-hint');
    }
    if (gameMode !== 'ride' && v.carSpec && this.ctx.input.touchMode && !this.showedTouchCarHelp) {
      this.showedTouchCarHelp = true;
      hud.notify(t('veh.touchDriveHelp'), 'info', 6500, 'car-controls');
    }
    for (const f of this.onEnter) f(v);
  }

  /** Vůz obnovený jiným systémem musí mít ověřené patro i po vystoupení řidiče. */
  restoreParkedBore(v: Vehicle, id: number): void {
    const bore = this.bores.find(b => b.id === id);
    const c = bore?.contact(v.pos.x, v.pos.z, 0.35);
    v.bore = c && !c.hit ? bore : undefined;
    v.pos.y = c && !c.hit ? c.y : this.ctx.collision.groundAt(v.pos.x, v.pos.z).y;
    this.place(v);
  }

  /** Obnova jen nad týmž ověřeným tubusem, nikoli libovolně nízkým heightHint; vrací false, pokud tubus chybí nebo je blokovaný. */
  restoreBore(id:number, kind:'car'|'van'|'taxi'|undefined, x:number,z:number,heading:number):boolean {
    const bore=this.bores.find(b=>b.id===id), c=bore?.contact(x,z,0.35);
    if(!bore || !c || c.hit) return false;
    this.ctx.player.spawn(x,z,heading,c.y,bore);
    if(kind){
      // Aplikace vlastního auta už obnovila zaparkovaný vůz před návratem řidiče.
      const saved = this.vehicles.find(v => v.owned && v.kind === kind && v.bore === bore &&
        Math.hypot(v.pos.x - x, v.pos.z - z) < 0.1);
      const car = saved ?? new Vehicle(kind, x, z, heading, '#748598');
      car.bore = bore;
      car.paid = true;
      if (!saved) this.addVehicle(car, c.y);
      this.enter(car);
    }
    this.ctx.rig.target.copy(this.ctx.player.pos); this.ctx.rig.snap();
    return true;
  }

  /** Režim Jízda: odstraní nepoužitá vyvolaná vozidla; `keep` je nový, do kterého se teprve nastoupí. */
  dropSummoned(keep?: Vehicle): void {
    for (const old of [...this.vehicles]) if (old !== keep && old.godSummoned && !old.occupied && old !== this.current) this.removeVehicle(old);
  }

  /**
   * Režim Jízda: výměna prostředku. Řidič opustí současný vůz kdekoli (i za letu) a ten hned zmizí
   * i se zvukem a světly. Volat až po tom, co nový prostředek opravdu vznikl.
   */
  discardCurrent(): void {
    const v = this.current;
    if (!v || this.ctx.gameMode !== 'ride') return;
    const { player } = this.ctx;
    this.leaveVehicle(v, { x: v.pos.x, z: v.pos.z, yHint: v.pos.y, swim: false });
    player.avatar.root.scale.setScalar(player.avatar.scale);
    this.removeVehicle(v);
  }

  tryExit(): void {
    const v = this.current;
    if (!v || v.controlsLocked) return;
    const { hud, collision } = this.ctx;
    if (v.kind === 'plane' && v.airborne) {
      if (!modeRules[this.ctx.gameMode].letnaChallenge) { hud.notify(t('veh.landFirst'), 'bad'); return; }
      const heading = new THREE.Euler().setFromQuaternion(v.quat, 'YXZ').y;
      if (this.skydive.begin({
        x: v.pos.x, y: v.pos.y, z: v.pos.z, vx: v.vel.x, vy: v.vel.y, vz: v.vel.z, heading,
      })) {
        this.current = null;
        this.dropStaleHints();
        this.resetPlane(v);
        for (const f of this.onExit) f(v);
      }
      return;
    }
    if (Math.abs(v.speed) > 4 && v.kind !== 'plane') { hud.notify(t('veh.stopFirst'), 'bad'); return; }
    if (this.onExitAttempt.some(check => !check(v))) return;
    const spot = vehicleExit(collision, v.pos, v.heading, v.spec.radius, !!v.spec.water, v.bore);
    if (!spot) { hud.notify(t('veh.noExit'), 'bad'); return; }
    this.leaveVehicle(v, spot);
  }

  private leaveVehicle(v: Vehicle, spot: NonNullable<ReturnType<typeof vehicleExit>>): void {
    const { player, collision, hud } = this.ctx;
    if (spot.swim) hud.notify(t('veh.jumpWater'), 'info');
    // Majáky na místě zásahu blikají dál, siréna s řidičem utichne.
    v.siren = false;
    this.ctx.audio.stopPlayerSiren();
    this.paddleSplash?.clear();
    if (v.paddling) { v.paddling.stroke.rest(); v.paddling.apply(v.model.paddle); }
    v.occupied = false;
    v.speed = 0; v.signalSide = v.blink = 0; v.highBeam = false; v.braking = false; v.pitch = v.lean = v.steerAngle = 0;
    v.parked = true;
    this.current = null;
    player.mode = 'foot';
    player.setVisible(true);
    player.spawn(spot.x, spot.z, v.heading, spot.yHint, v.bore);
    if (spot.swim) {
      player.pos.y = collision.groundAt(spot.x, spot.z, spot.yHint).level + 0.6;
      player.vel.y = 2;
      player.swimming = player.onGround = false;
      player.sync();
    }
    this.restoreWalkView();
    this.dropStaleHints();
    for (const f of this.onExit) f(v);
  }

  /** Výstup i potopení: pěší kamera, sklon z chůze, bez sedadla a bez nouzového pohledu. */
  private restoreWalkView(): void {
    const { rig } = this.ctx;
    rig.setMode(6, 1.7, false);
    rig.firstPerson = false;
    this.eyesChosen = false;
    this.autoEyes = false;
    this.chaseEyesUsed = false;
    rig.followPitch = eyePitch('');
    if (this.walkPitch !== null) { rig.pitch = this.walkPitch; this.walkPitch = null; }
    rig.firstPersonSeat = false;
    rig.endViewBlend();
  }

  private groundCollision(v: Vehicle, x: number, z: number, previousHeading: number): {
    x: number; z: number; hit: boolean; nx: number; nz: number; contact: CapsuleContact | null;
    impactSpeed: number; force: number;
  } {
    const shape = vehicleCapsule(v);
    if (!shape || typeof this.ctx.collision.vehicleSegmentsNear !== 'function' || typeof this.ctx.collision.vehicleObstaclesNear !== 'function') {
      const res = this.ctx.collision.resolve(x, z, v.spec.radius, v.pos.y + 0.3, 1.5);
      return { x: res.x, z: res.z, hit: res.hit, nx: res.nx, nz: res.nz, contact: null,
        impactSpeed: res.hit ? Math.abs(v.speed) : 0, force: 0 };
    }
    const start = { x: v.pos.x, z: v.pos.z, heading: previousHeading };
    const end = { x, z, heading: v.heading };
    const distance = Math.hypot(x - v.pos.x, z - v.pos.z);
    const reach = shape.halfLength + shape.radius + distance + 1;
    const cx = (x + v.pos.x) * 0.5, cz = (z + v.pos.z) * 0.5;
    const segments = this.ctx.collision.vehicleSegmentsNear(cx, cz, reach, v.pos.y + BODY_BASE, shape.height ?? 2);
    const circles = obstacleCircles(this.ctx.collision.vehicleObstaclesNear(cx, cz, reach, v.pos.y + BODY_BASE, shape.height ?? 2));
    const others: { vehicle: Vehicle; shape: VehicleCapsule }[] = [];
    for (const other of this.vehicles) {
      if (other === v) continue;
      const otherShape = vehicleCapsule(other);
      if (!otherShape || Math.hypot(other.pos.x - cx, other.pos.z - cz) > reach + otherShape.halfLength + otherShape.radius) continue;
      others.push({ vehicle: other, shape: otherShape });
    }
    const broadCapsules = others.map(({ shape: other }) => other);
    const masses = others.map(({ vehicle: other }) => collisionMass(other) * (other.occupied || Math.abs(other.speed) > 0.5 ? 1 : 2));
    const swept = sweepCapsule(start, end, shape, segments, circles, broadCapsules, masses);
    let px = swept.x, pz = swept.z, contact = swept.contact;
    let impactSpeed = 0, force = 0;
    const impactedVehicle = swept.capsuleIndex === null ? null : others[swept.capsuleIndex]?.vehicle ?? null;
    for (let i = 0; i < others.length; i++) {
      const { vehicle: other } = others[i];
      const next = swept.capsulePoses[i];
      const moved = Math.hypot(next.x - other.pos.x, next.z - other.pos.z);
      if (moved > 0.005) {
        other.pos.x = next.x; other.pos.z = next.z;
        if (other.slot && moved > 0.35) other.slot = undefined;
        this.place(other);
      }
    }
    const settled = resolveCapsule({ ...shape, x: px, z: pz, heading: v.heading }, segments, circles, [], 8);
    px = settled.x; pz = settled.z;
    if (settled.contact && !contact) contact = settled.contact;
    if (contact) {
      const currentVelocity = poseVelocity(v.heading, v.speed);
      if (impactedVehicle) {
        const otherMoving = impactedVehicle.occupied || Math.abs(impactedVehicle.speed) > 0.5;
        const otherVelocity = otherMoving ? poseVelocity(impactedVehicle.heading, impactedVehicle.speed) : { x: 0, z: 0 };
        const otherMass = collisionMass(impactedVehicle) * (otherMoving ? 1 : 2);
        const pair = pairImpactVelocity(currentVelocity, otherVelocity, contact.nx, contact.nz,
          shape.mass ?? collisionMass(v), otherMass);
        impactSpeed = pair.normalSpeed;
        if (impactSpeed > 0.1) {
          const sign = Math.sign(impactedVehicle.speed || 1);
          applyVelocity(v, pair.a, cornerTurn(contact, { x: px, z: pz, heading: v.heading }, shape.halfLength, shape.radius, impactSpeed));
          if (impactedVehicle.occupied) {
            const otherSpeed = Math.hypot(pair.b.x, pair.b.z);
            if (otherSpeed > 0.08) {
              impactedVehicle.heading = Math.atan2(sign < 0 ? -pair.b.x : pair.b.x, sign < 0 ? -pair.b.z : pair.b.z);
              impactedVehicle.speed = sign * otherSpeed;
            } else impactedVehicle.speed = 0;
          }
          if (impactSpeed > 4 && impactedVehicle.carSpec) this.recordDamage(impactedVehicle.damage, impactedVehicle.carSpec,
            impactedVehicle.pos.x, impactedVehicle.pos.y, impactedVehicle.pos.z, impactedVehicle.heading, impactSpeed, contact.nx, contact.nz,
            impactedVehicle.model.setDamage ? () => impactedVehicle.model.setDamage!() : undefined,
            { x: contact.obstacleX, z: contact.obstacleZ });
          const ownMass = shape.mass ?? collisionMass(v);
          force = impactSpeed * (1 + 0.04) * ownMass * otherMass / (ownMass + otherMass);
        }
      } else {
        const response = impactVelocity(currentVelocity.x, currentVelocity.z, contact.nx, contact.nz, shape.mass ?? collisionMass(v));
        impactSpeed = response.normalSpeed;
        if (impactSpeed > 0.1) {
          applyVelocity(v, { x: response.vx, z: response.vz }, cornerTurn(contact, { x: px, z: pz, heading: v.heading }, shape.halfLength, shape.radius, impactSpeed));
          force = response.impulse;
        }
      }
    }
    return { x: px, z: pz, hit: !!contact, nx: contact?.nx ?? 0, nz: contact?.nz ?? 0, contact, impactSpeed, force };
  }

  /** Move a newly added car or bicycle to the nearest free point rather than creating it inside a wall or tree. */
  private freeVehicleSpawn(v: Vehicle, x: number, z: number, y: number): { x: number; z: number } {
    const shape = vehicleCapsule(v, { x, z, heading: v.heading });
    if (!shape || typeof this.ctx.collision.vehicleSegmentsNear !== 'function' || typeof this.ctx.collision.vehicleObstaclesNear !== 'function') return { x, z };
    shape.base = y + BODY_BASE;
    const clear = (px: number, pz: number) => {
      const at = { ...shape, x: px, z: pz };
      const reach = shape.halfLength + shape.radius + 1;
      // A street-parking slot deliberately replaces the car rendered at this exact location.
      const worldSegments = this.ctx.collision.vehicleSegmentsNear(px, pz, reach, y + BODY_BASE, shape.height ?? 2);
      const segments: CollisionSegment[] = v.slot ? worldSegments.filter(segment => segment.id !== -1) : worldSegments;
      const circles = obstacleCircles(this.ctx.collision.vehicleObstaclesNear(px, pz, reach, y + BODY_BASE, shape.height ?? 2));
      if (resolveCapsule(at, segments, circles).hit) return false;
      return !this.vehicles.some(other => other !== v && vehicleCapsule(other) &&
        separateCapsules(at, vehicleCapsule(other)!, shape.mass, collisionMass(other)).hit);
    };
    if (clear(x, z)) return { x, z };
    for (let ring = 0.35; ring <= 4.5; ring += 0.35) {
      const n = Math.max(16, Math.ceil(ring * 5));
      for (let i = 0; i < n; i++) {
        const a = i * Math.PI * 2 / n, px = x + Math.cos(a) * ring, pz = z + Math.sin(a) * ring;
        if (clear(px, pz)) return { x: px, z: pz };
      }
    }
    // In a dense courtyard, return the least-penetrating resolved point as a safe escape fallback.
    const reach = shape.halfLength + shape.radius + 1;
    const worldSegments = this.ctx.collision.vehicleSegmentsNear(x, z, reach, y + BODY_BASE, shape.height ?? 2);
    const segments: CollisionSegment[] = v.slot ? worldSegments.filter(segment => segment.id !== -1) : worldSegments;
    const circles = obstacleCircles(this.ctx.collision.vehicleObstaclesNear(x, z, reach, y + BODY_BASE, shape.height ?? 2));
    const resolved = resolveCapsule(shape, segments, circles, [], 12);
    return { x: resolved.x, z: resolved.z };
  }

  /** A SUP fall leaves the board nearby; the player swims and can reboard within the paid rental. */
  private fallIntoWater(v: Vehicle, notify = true): void {
    if (this.current !== v) return;
    const { player, rig, collision, hud } = this.ctx;
    const rightX = Math.cos(v.heading), rightZ = -Math.sin(v.heading), offset = v.spec.radius * 0.72;
    const candidates = [
      [v.pos.x + rightX * offset, v.pos.z + rightZ * offset],
      [v.pos.x - rightX * offset, v.pos.z - rightZ * offset],
      [v.pos.x, v.pos.z],
    ];
    let at = { x: v.pos.x, z: v.pos.z, level: v.pos.y };
    for (const [x, z] of candidates) {
      const ground = collision.groundAt(x, z, -Infinity);
      if (ground.water) { at = { x, z, level: ground.level }; break; }
    }
    v.occupied = false;
    v.speed = 0;
    v.strokeActive = false;
    v.balanceExposure = 0;
    v.kneeling = false;
    v.parked = true;
    this.current = null;
    this.dropStaleHints();
    player.mode = 'foot';
    player.setVisible(true);
    player.spawn(at.x, at.z, v.heading, at.level);
    const ground = collision.groundAt(at.x, at.z, at.level);
    if (ground.water) {
      player.pos.y = ground.level + 1.2;
      player.vel.y = -1.5;
      player.swimming = player.onGround = false;
      player.sync();
    }
    rig.setMode(6, 1.7, false);
    rig.yaw = v.heading;
    rig.target.copy(player.pos);
    rig.snap();
    this.ctx.audio.squelch();
    if (notify) hud.notify(t('watercraft.fall'), 'bad', 4500);
    for (const f of this.onExit) f(v);
  }

  /** stopy pneumatik; modul se stahuje až s prvním smykem */
  private tireMarks?: TireMarks;
  private tireMarksLoading = false;

  private skid(v: Vehicle, pedal: number, handbrake: boolean, own: PlayerCar | null): void {
    const c = v.carSpec!, surface = markSurface(this.roadSurfaceAt(v.pos.x, v.pos.z), this.roadWet, this.snowCover);
    const sin = Math.sin(v.heading), cos = Math.cos(v.heading);
    // pořadí kol jako v CarWheels: přední +x, −x, zadní +x, −x
    for (let i = 0; i < 4; i++) {
      const front = i < 2, w = own?.wheels.wheels[i];
      const strength = surface * (w ? wheelMark(w.contact, w.slip, w.angle, v.speed) : arcadeMark(v.speed, pedal, handbrake, front));
      if (strength > 0 && !this.tireMarks) return this.loadTireMarks();
      if (!this.tireMarks) continue;
      const lx = i % 2 ? -c.track : c.track, lz = front ? c.axleZ : -c.axleZ, x = v.pos.x + cos * lx + sin * lz, z = v.pos.z - sin * lx + cos * lz;
      // vozovka se kreslí nad zemí a mostovkou, po kterých jedou kola: výška z trojúhelníků pásů, jako u posazení kol
      const y = strength > 0 ? drawnSurface.at(x, z, this.ctx.collision.groundAt(x, z, v.pos.y + 0.3).y) + 0.012 : 0;
      this.tireMarks.add(i, x, y, z, c.wheelWidth, strength);
    }
  }

  private loadTireMarks(): void {
    if (this.tireMarksLoading) return;
    this.tireMarksLoading = true;
    loadLate(() => import('./tireMarks')).then(
      ({ TireMarks }) => { this.tireMarks = new TireMarks(this.ctx.scene); },
      // další pokus až za chvíli, jinak by se při smyku opakoval každý snímek
      (error) => { setTimeout(() => { this.tireMarksLoading = false; }, 30_000); console.warn('Stopy pneumatik se nenačetly.', error); },
    );
  }

  private drive(v: Vehicle, dt: number, slowing: boolean): void {
    if (v.kind === 'plane') return this.fly(v, dt);
    if (v.controlsLocked) return;
    const { input, collision, player, rig } = this.ctx;
    const s = v.spec;
    const previousSpeed = v.speed;
    const banned = this.vehicleBanned(v);
    // Po dosažení limitu může řidič pouze bezpečně zabrzdit a vystoupit; zezadu jej zákaz neurychluje.
    const pedal = banned ? (Math.abs(v.speed) > 0.05 ? -Math.sign(v.speed) : 0) : input.axis('KeyS', 'KeyW');
    // Varování pouze ubere plyn; volant, ruční brzda i brzdění proti směru fungují dál.
    let thr = slowing && pedal * v.speed >= 0 ? 0 : pedal;
    const imbalance = isBicycle(v.kind) ? impairment(this.ctx.player.drunk) : 0;
    const steerIn = input.axis('KeyD', 'KeyA') + (imbalance ? Math.sin(performance.now() * .0013) * .35 * imbalance : 0);
    v.paddling?.stroke.update(dt, thr, steerIn, Math.abs(v.speed) / (s.maxSpeed ?? 1));
    const manualCraft = isPaddleCraft(v.kind);
    const handbrake = !manualCraft && input.isDown('Space');
    if (manualCraft) {
      if (v.kind === 'paddleboard' && input.pressed('KeyV') && !input.uiOpen) {
        v.kneeling = !v.kneeling;
        v.balanceExposure *= 0.35;
      }
      if (v.kind === 'paddleboard' && input.pressed('Space') && !input.uiOpen) {
        this.fallIntoWater(v);
        return;
      }
      const direction = Number(input.isDown('KeyW')) - Number(input.isDown('KeyS'));
      const sideInput = input.isDown('KeyA') === input.isDown('KeyD') ? 0 : input.isDown('KeyD') ? 1 : -1;
      const stroke: StrokeState = { phase: v.strokePhase, count: v.strokeCount, side: v.strokeSide, active: v.strokeActive };
      const next = advanceStroke(stroke, dt, direction !== 0 && !input.uiOpen, v.kind, sideInput);
      v.strokePhase = next.phase; v.strokeCount = next.count; v.strokeSide = next.side; v.strokeActive = next.active;
      v.sup?.update(dt, next, v.kneeling);
      if (v.oars) {
        const c = Math.cos(v.heading), n = Math.sin(v.heading), root = v.model.root.position;
        v.oars.update(dt, next, (x, z) => this.ctx.terrain.heightAt(root.x + x * c + z * n, root.z - x * n + z * c) - root.y);
      }
      const power = strokePower(v.strokePhase, v.strokeActive);
      if (direction && power) v.speed += direction * power * (s.accel ?? 0) * dt;
      v.speed = damp(v.speed, 0, v.strokeActive ? 0.08 : 0.2, dt);
      const speedLimit = s.maxSpeed * (v.kind === 'paddleboard' && v.kneeling ? 0.78 : 1);
      v.speed = clamp(v.speed, -Math.min(s.reverse, speedLimit), speedLimit);
      thr = direction;
      if (v.kind === 'paddleboard') {
        v.balanceExposure = paddleboardBalance(v.balanceExposure, dt, this.wind.z,
          this.wakeAt(v, v.pos.x, v.pos.z), steerIn, v.speed, v.kneeling);
        if (v.balanceExposure >= SUP_FALL_THRESHOLD) { this.fallIntoWater(v); return; }
      }
    }
    const own = this.ownCar?.vehicle === v ? this.ownCar : null;
    const ride = own?.begin({ x: v.pos.x, y: v.pos.y, z: v.pos.z, heading: v.heading, speed: v.speed });
    // tíže a led z božského režimu; v běžné hře 1
    const worldGrip = s.water ? 1 : Math.max(0.08, this.surfaceGrip * this.gravity / 9.81);
    const grip = s.water ? 1 : this.grip * worldGrip;
    const friction = v.carSpec
      ? roadFriction(this.roadSurfaceAt(v.pos.x, v.pos.z), this.roadWet, this.snowCover) * worldGrip
      : grip;
    const brake = v.carSpec
      ? brakingDecelerationMps2(v.carSpec, v.payloadKg, friction)
      : (s.brake ?? 0) * (0.5 + 0.5 * grip);
    const accel = v.carSpec ? 0 : (s.accel ?? 0) * (0.75 + 0.25 * grip);
    if (manualCraft || own) { /* rychlost určují záběry výše, u vlastní fyziky kola */ }
    else if (v.carSpec) v.speed = roadSpeedAfterStep(v.carSpec, v.payloadKg, v.speed, thr, s.maxSpeed, friction, dt);
    else if (thr > 0) v.speed += (v.speed < 0 ? brake : accel * (1 - Math.max(0, v.speed) / s.maxSpeed * 0.7)) * thr * dt;
    else if (thr < 0) v.speed -= (v.speed > 0 ? brake : accel * 0.6) * -thr * dt;
    else v.speed = damp(v.speed, 0, s.water ? 0.4 : 0.9 * worldGrip, dt);
    if (handbrake && !own) {
      if (v.carSpec) v.speed = Math.sign(v.speed) * Math.max(0, Math.abs(v.speed) - brake * 0.75 * dt);
      else v.speed = damp(v.speed, 0, 3 * worldGrip, dt);
    }
    if (own && ride) {
      v.speed = ride.to.speed;
      Object.assign(this.carGrip, roadGrip(this.roadSurfaceAt(v.pos.x, v.pos.z), this.roadWet, this.snowCover, this.surfaceGrip));
      const device = input.controlDevice;
      Object.assign(own.input, { pedal: limitPedal(thr, v.speed, s.maxSpeed, s.reverse), handbrake, steer: steerIn,
        device: device === 'gamepad' || device === 'touch' ? device : 'keys' });
    } else if (!manualCraft) v.speed = clamp(v.speed, -s.reverse, s.maxSpeed);
    if (v.courierPedestrianSlow) v.speed = courierWalkingSpeed(previousSpeed, v.speed, dt);
    const speedFactor = 1 / (1 + Math.abs(v.speed) * 0.04);
    const steerTarget = v.carSpec
      ? steeringAngleRad(
        v.carSpec, v.payloadKg, v.speed, steerIn * speedFactor, friction, s.wheelbase, v.carSpec.track,
      )
      : steerIn * (s.steer ?? 0) * speedFactor * (0.8 + 0.2 * grip);
    if (own) v.steerAngle = own.wheels.steer;
    const steerGrip = v.carSpec ? friction / 0.8 : grip;
    if (!own) v.steerAngle = damp(v.steerAngle, steerTarget,
      8 * steeringCalm(steerGrip, player.skills.driving) / (1 + 4 * imbalance), dt);
    const yawRate = s.water
      ? steerIn * (s.steer ?? 0) * 0.6 * Math.min(1, Math.abs(v.speed) / 2 + 0.3) * Math.sign(v.speed || 1)
      : (v.speed / s.wheelbase) * Math.tan(v.steerAngle);
    const prevHeading = ride?.from.heading ?? v.heading;
    if (ride) { v.pos.set(ride.from.x, ride.from.y, ride.from.z); v.heading = ride.to.heading; }
    else v.heading += yawRate * dt;
    let nx = ride?.to.x ?? v.pos.x + Math.sin(v.heading) * v.speed * dt;
    let nz = ride?.to.z ?? v.pos.z + Math.cos(v.heading) * v.speed * dt;
    if (s.water) {
      if (manualCraft) {
        const [, flowX, flowZ] = riverFlow(v.pos.x, v.pos.z);
        const velocity = waterCraftVelocity(v.speed, v.heading, { x: flowX, z: flowZ },
          { x: this.wind.x, z: this.wind.y }, this.wind.z);
        nx = v.pos.x + velocity.x * dt;
        nz = v.pos.z + velocity.z * dt;
      } else {
        const drift = boatDrift(this.wind.z) * dt;
        nx += this.wind.x * drift; nz += this.wind.y * drift;
        const current = v.currentAt?.(nx, nz, this.ctx.simTime);
        if (current) { nx += current.x * dt; nz += current.z * dt; }
      }
      // voda po úsecích mezi jezy (#31): přes jez ani vrata komory loď nepropluje (mosty se ignorují)
      const here = collision.groundAt(v.pos.x, v.pos.z, -Infinity);
      const direction = Math.sign(v.speed || 1);
      const ahead = collision.groundAt(v.pos.x + Math.sin(v.heading) * 18 * direction,
        v.pos.z + Math.cos(v.heading) * 18 * direction, -Infinity);
      if (here.water && ahead.water && Math.abs(ahead.level - here.level) > 0.3
        && performance.now() - this.weirNoteAt > 6000) {
        this.weirNoteAt = performance.now();
        this.ctx.hud.notify(t('veh.weir', { h: fmtNum(Math.abs(ahead.level - here.level), 1, 1) }), 'info', 4500);
      }
      if (v.kind === 'boat' && certovkaClosed(v.pos, { x: nx, z: nz })) {
        nx = v.pos.x; nz = v.pos.z;
        v.speed = 0;
        v.heading = prevHeading;
        if (performance.now() - this.restrictedNoteAt > 7000) {
          this.restrictedNoteAt = performance.now();
          this.ctx.hud.notify(t('watercraft.certovka'), 'bad', 6500);
        }
      }
      if (v.kind === 'paddleboard' && v.rentalSite) {
        const boundary = paddleboardNorthBoundary(v.rentalSite, v.pos.z, nz);
        if (boundary.warn && performance.now() - this.restrictedNoteAt > 7000) {
          this.restrictedNoteAt = performance.now();
          this.ctx.hud.notify(t('watercraft.noSailing'), 'bad', 6500);
        }
        if (boundary.blocked) {
          nx = v.pos.x;
          nz = boundary.z;
          v.speed = 0;
          v.heading = prevHeading;
        }
      }
      // pilíře mostů (stěny od dna po spodek desky): loď se odrazí, pod oblouky propluje
      const res = collision.resolve(nx, nz, s.radius, here.level - 0.5, 1.5);
      const clearance = v.kind === 'boat' ? 3.4 : 2.4; // nejvyšší bod i s houpáním (u šlapadla i postava)
      const hw = Math.sin(v.heading), hz = Math.cos(v.heading);
      const fore = v.kind === 'boat' ? 3.3 : 0.65, aft = v.kind === 'boat' ? 3.35 : 0.65;
      const blocked = here.water && (
        collision.hitsBridgeNavigation(res.x, res.z, s.radius, here.level, clearance) ||
        collision.hitsBridgeNavigation(res.x + hw * fore, res.z + hz * fore, s.radius, here.level, clearance) ||
        collision.hitsBridgeNavigation(res.x - hw * aft, res.z - hz * aft, s.radius, here.level, clearance));
      if (res.hit || blocked) {
        const impact = Math.abs(v.speed);
        if (impact > 4) {
          const nx = 'nx' in res && res.hit ? -res.nx : Math.sin(v.heading) * Math.sign(v.speed || 1);
          const nz = 'nz' in res && res.hit ? -res.nz : Math.cos(v.heading) * Math.sign(v.speed || 1);
          this.impact(v, impact, 0.5, nx, nz);
        }
        v.speed *= 0.35;
        if (impact > 3) { this.ctx.audio.crash(); this.ctx.hud.notify(t('veh.bump'), 'bad', 1500); }
        if (blocked) v.heading = prevHeading;
        nx = blocked ? v.pos.x : res.x; nz = blocked ? v.pos.z : res.z;
      }
      const hull = HULLS[v.kind];
      if (hull && here.water) { // na šikmý břeh trup nenajede, jen po něm sklouzne
        const to = keepAfloat(this.depthAt, { x: v.pos.x, z: v.pos.z, heading: prevHeading }, { x: nx, z: nz, heading: v.heading }, hull);
        if (to.x !== nx || to.z !== nz) v.speed = damp(v.speed, 0, 5, dt);
        nx = to.x; nz = to.z; v.heading = to.heading;
      }
      const g = collision.groundAt(nx, nz, -Infinity);
      const weir = g.water && here.water && Math.abs(g.level - here.level) > 0.3;
      if (waterLevelBarrier(here, g)) {
        v.speed *= -0.3; nx = v.pos.x; nz = v.pos.z;
        if (weir && performance.now() - this.weirNoteAt > 6000) {
          this.weirNoteAt = performance.now();
          this.ctx.hud.notify(t('veh.weir', { h: fmtNum(Math.abs(g.level - here.level), 1, 1) }), 'info', 4500);
        }
      }
      const now = this.ctx.simTime;
      const finalCurrent = v.currentAt?.(nx, nz, now);
      const lvl = here.water ? (g.water && !weir ? g.level : here.level) : v.pos.y;
      const followsCurrentSurface = !!finalCurrent && Number.isFinite(finalCurrent.y);
      const surface = followsCurrentSurface ? finalCurrent!.y! : lvl + Math.sin(now * (1000 / 700)) * boatBob(this.wind.z);
      // Speciální profil řeky už vrací skutečnou hladinu vlny; další houpání podle wall-clocku by kajak odlepilo.
      const bob = followsCurrentSurface ? 0 : wakeBob(now, this.wakeAt(v, nx, nz));
      v.pos.set(nx, surface + bob, nz);
      v.lean = damp(v.lean, -steerIn * 0.06 * Math.min(1, Math.abs(v.speed) / 4) + Math.sin(performance.now() / 900) * boatBob(this.wind.z) * 0.25 + (v.paddling?.stroke.lean() ?? 0), 3, dt);
    } else {
      if (!v.bore && this.bores.length && v.carSpec) v.bore = this.bores.find(b => b.enters(v.pos, nx, nz, s.radius));
      const boreContact = v.bore?.contact(nx, nz, s.radius);
      if (!boreContact) v.bore = undefined;
      player.bore = v.bore;
      const speedBefore = v.speed;
      const res = boreContact ?? this.groundCollision(v, nx, nz, prevHeading);
      if (res.hit) {
        const collisionResult = 'impactSpeed' in res ? res : null;
        const impact = collisionResult?.impactSpeed ?? Math.abs(v.speed);
        if (impact > 4) {
          const nx = 'nx' in res ? -res.nx : undefined, nz = 'nz' in res ? -res.nz : undefined;
          this.impact(v, impact, 0.5, nx, nz, collisionResult?.contact ? {
            location: { x: collisionResult.contact.obstacleX, y: v.pos.y + 0.45, z: collisionResult.contact.obstacleZ },
            speedBefore, force: collisionResult.force,
            normal: { x: collisionResult.contact.nx, z: collisionResult.contact.nz },
          } : undefined);
        }
        if (isBicycle(v.kind) && collisionResult?.contact && impact >= 6) {
          this.ctx.audio.crash();
          const seat = player.avatar.root.position.clone();
          this.leaveVehicle(v, { x: res.x, z: res.z, yHint: v.pos.y, swim: false });
          player.avatar.root.position.copy(seat); // předat ještě pózu na sedle, ne stoj na zemi
          player.bikeImpact(impact);
          return;
        }
        if (impact > 12) { this.ctx.audio.crash(); this.ctx.hud.notify(t('veh.bump'), 'bad', 1500); }
      }
      nx = res.x; nz = res.z;
      const g = boreContact ? { y:boreContact.y, water:false, level:boreContact.y } : collision.groundAt(nx, nz, v.pos.y);
      if (g.water) {
        // auto ve vodě → hráč plave, auto se ztratí
        this.ctx.hud.notify(t('veh.sank', { name: v.label }), 'bad');
        const pv = v;
        pv.siren = false;
        this.ctx.audio.stopPlayerSiren();
        this.current = null;
        this.dropStaleHints();
        player.mode = 'foot';
        player.setVisible(true);
        for (const f of this.onExit) f(pv);
        player.spawn(nx, nz, v.heading);
        player.pos.y = g.level - 1;
        this.restoreWalkView();
        this.removeVehicle(pv);
        return;
      }
      // příliš strmý výstup (schody, zdi)
      if (g.y - v.pos.y > 1.0) { v.speed *= -0.2; nx = v.pos.x; nz = v.pos.z; }
      const gy = boreContact?.y ?? collision.groundAt(nx, nz, v.pos.y).y;
      if (isBicycle(v.kind) && thr > 0 && v.speed > 0 && !handbrake)
        player.train('cycle', Math.min(v.speed * dt, Math.hypot(nx - v.pos.x, nz - v.pos.z)));
      if (v.carSpec && !v.bore) this.skid(v, thr, handbrake, own);
      // Tlumení jen při klesání: při výjezdu do svahu by jinak kola zajížděla pod povrch.
      v.pos.set(nx, Math.max(gy, damp(v.pos.y, gy, 20, dt)), nz);
      const two = isTwoWheeler(v.kind);
      if (own && ride) {
        const normal = 'nx' in res && res.hit && (res.nx || res.nz) ? { x: res.nx, z: res.nz } : undefined;
        const p = own.settle(ride.to, { x: nx, y: gy, z: nz, heading: v.heading, speed: v.speed }, normal);
        v.pos.set(p.x, p.y, p.z); v.heading = p.heading; v.pitch = own.pitch; v.lean = own.roll;
      } else if (v.carSpec) {
        const longitudinalAccel = dt > 0 ? (v.speed - previousSpeed) / dt : 0;
        const lateralAccel = yawRate * v.speed;
        v.lean = damp(v.lean, cornerRollRad(v.carSpec, v.payloadKg, lateralAccel, v.carSpec.track), 6, dt);
        v.pitch = damp(v.pitch, brakingPitchRad(v.carSpec, v.payloadKg, longitudinalAccel, s.wheelbase), 8, dt);
      } else {
        v.pitch = 0;
        v.lean = two ? damp(v.lean, -v.steerAngle * Math.min(1, Math.abs(v.speed) / 5) * 0.8, 6, dt)
          : isServiceKind(v.kind) ? damp(v.lean, clamp(yawRate * v.speed * s.seatY * 0.013, -0.095, 0.095), 6, dt) : 0;
      }
    }
    if (v.maintenance) v.wheelRoll = rollWheel(v.wheelRoll, v.speed * dt, MAINTENANCE_WHEEL_RADIUS);
    else if (v.carSpec && !v.isDetailed) v.wheelRoll = own ? rollWheel(v.wheelRoll, own.wheels.axleSpin(false) * dt, 1) : rollWheel(v.wheelRoll, v.speed * dt, v.carSpec.wheelRadius);
    // vlastní fyzika: každé kolo svými otáčkami (prokluz, zablokování); další zadní náprava jede s první
    for (const [i, w] of v.model.wheels.entries())
      w.rotation.x += own ? own.wheels.wheels[i < 4 ? i : 2 + i % 2].spin * dt : (v.speed * dt) / (w.userData.radius ?? v.model.wheelRadius ?? 0.34);
    if (v.model.wheels.length >= 2 && v.carSpec) {
      v.model.wheels[0].rotation.y = v.model.wheels[1].rotation.y = v.steerAngle;
    }
    if (isBicycle(v.kind)) {
      // šlape, jen když přidává; při dojezdu kliky i nohy stojí (1 otáčka na 4,5 m)
      if (thr > 0 && v.speed > 0 && !handbrake) v.crank -= Math.min(v.speed / 4.5, 1.5) * dt * Math.PI * 2;
      v.model.ride?.(v.crank, clamp(v.steerAngle, -0.6, 0.6));
    }
    this.updatePaddleTools(v);
    v.paddling?.apply(v.model.paddle);
    this.place(v);
    if (v.paddling) (this.paddleSplash ??= new PaddleSplash(this.ctx.scene)).update(dt, v.paddling.stroke, v.model.root, v.pos.y, v.currentAt?.(v.pos.x, v.pos.z, this.ctx.simTime) ?? { x: 0, z: 0 });
    if (this.canHighBeam && !input.uiOpen && input.pressed('KeyU')) {
      v.highBeam = !v.highBeam;
      this.ctx.hud.notify(t(v.highBeam ? 'veh.highBeam' : 'veh.lowBeam', { key: keyLabel(physical(input.bindings, 'KeyU')) }), 'info', 3000);
    }
    if (isServiceKind(v.kind)) {
      if (!input.uiOpen && input.pressed('KeyJ')) { v.beacons = !v.beacons; v.beaconTime = 0; }
      if (!input.uiOpen && input.pressed('KeyK')) v.siren = !v.siren;
      if (v.beacons) this.emitBeacon(v);
      if (v.siren && !document.hidden) this.ctx.audio.playerSiren(v.kind === 'responseVan' ? 'police' : v.kind);
      else this.ctx.audio.stopPlayerSiren();
    }
    // hráč sedí ve vozidle
    player.pos.copy(v.pos);
    player.heading = v.heading;
    player.speed = Math.abs(v.speed);
    // jezdec na sedle (natočený i nakloněný s vozidlem); kadence šlapání podle rychlosti
    const av = player.avatar.root;
    const riderHeading = v.kind === 'rowboat' ? v.heading + Math.PI : v.heading;
    const wheeled = isTwoWheeler(v.kind);
    av.rotation.set(wheeled ? v.tilt.pitch : 0, riderHeading, v.lean, 'YXZ');
    const riderState: AvatarState = v.kind === 'paddleboard' ? v.kneeling ? 'paddleboardKneel' : 'paddleboard'
      : v.kind === 'rowboat' ? 'rowboat' : s.rider ?? 'sit';
    const kayakRig: RideRig | undefined = v.paddling ? { crank: null, crankR: 0, grip: null, paddle: v.paddling.rig() } : v.sup ? { crank: null, crankR: 0, grip: null, sup: v.sup.grip() } : v.oars ? { crank: null, crankR: 0, grip: null, oars: v.oars } : undefined;
    const seats = v.model.rider, saddle: RideRig | undefined = seats && {
      crank: [seats.crank[0] - s.seatY, seats.crank[1] - (s.seatZ ?? 0)], crankR: seats.crankR, turn: v.crank,
      grip: [seats.bars[0] - s.seatY, seats.bars[1] - (s.seatZ ?? 0)], bar: { half: seats.half, behind: seats.behind, turn: clamp(v.steerAngle, -0.6, 0.6) },
    };
    // podrobná postava drží gripy celou dlaní; jednoduchá nemá prsty a stačí jí místo na řídítkách
    if (saddle && ultraCars()) saddle.hands = barHands(saddle.grip!, saddle.bar!);
    const inWorkCab = this.workCab, car = inWorkCab ? WORK_CABS[inWorkCab].spec : v.carSpec;
    const cockpit = car?.cockpit, helm = this.atHelm;
    const seatX = cockpit?.driverX ?? s.seatX ?? 0;
    // z kabiny Ultra jsou vidět paže: ramena musí být pod očima i ve vysokém voze
    const avatarSeatY = (inWorkCab ? car!.seatY : s.seatY) - (car ? Math.max(driverDrop(car, player.avatar.height), this.closeCabin ? 0.22 : 0) : 0);
    const seatShift = (v.maintenance || v.workCab === 'cab-tow') && !rig.firstPerson ? ultraCars()?.work.seatShift ?? 0 : 0;
    if (v.paddling) av.position.fromArray(v.paddling.place);
    else av.position.set(seatX, avatarSeatY, ((inWorkCab ? cockpit!.seatZ : s.seatZ) ?? 0) + seatShift);
    if (v.kind === 'boat') {
      if (helm) av.position.set(...HELM_SEAT);
      player.setVisible(helm);
      rig.firstPersonSeat = helm;
      if (!helm) rig.firstPerson = false;
      // plynová páka: vpřed podle tahu, vzad podle zpátečky
      v.throttle = damp(v.throttle, clamp(thr, -1, 1), 5, dt);
    }
    if (cockpit) {
      av.quaternion.copy(v.model.root.quaternion);
      av.position.applyQuaternion(av.quaternion).add(v.model.root.position);
    } else {
      av.position.applyEuler(av.rotation).add(wheeled ? v.model.root.position : v.pos);
    }
    player.avatar.animate(dt, Math.abs(v.speed), riderState, car && cockpit
      ? driverRig(car, avatarSeatY, v.steerAngle, this.closeCabin || (!v.externalModel && !v.maintenance && !!ultraCars()?.has(car.body)))
      : helm ? {
          crank: null, crankR: 0, grip: null, recline: 0.04,
          wheelGrip: [0.18, HELM.hub[1] - HELM_SEAT[1], HELM.hub[2] - HELM_SEAT[2]], wheelRim: helmRim(v.steerAngle),
          footwell: [DECK_Y - HELM_SEAT[1], HELM.hub[2] - HELM_SEAT[2] + 0.2],
        }
      : saddle ?? kayakRig, manualCraft ? (v.strokeActive ? v.strokePhase : -1) : 0);
    rig.followYaw = v.heading;
    rig.followPitch = eyePitch(rig.firstPerson ? v.kind : '');
    if (this.eyeView(v)) {
      if (rig.firstPerson) rig.followYaw += facing(v.kind);
      posedEye(player.avatar.bones, player.avatar.dims, this.tmpV).multiplyScalar(player.avatar.scale)
        .applyQuaternion(av.quaternion).add(av.position).sub(v.pos);
      rig.firstPersonOffset.copy(this.tmpV.applyAxisAngle(this.up, -v.heading));
      rig.firstPersonHeading = v.heading;
    }
    if (v.model.updateLamps) {
      // Čárkou/tečkou lze signalizovat ještě před zatočením; bez nich podle vstupu řízení.
      const manual = input.pressed('Comma') ? 1 : input.pressed('Period') ? -1 : 0;
      if (manual) v.signalSide = v.signalSide === manual ? 0 : manual;
      v.signalTime += dt;
      v.blink = litIndicator(v.signalSide || Math.sign(steerIn), v.signalTime);
      v.braking = brakeOn(previousSpeed, v.speed, dt, thr, handbrake);
      v.model.updateLamps(this.dark() >= 0.3, v.braking, v.blink, v.speed < -0.05,
        v.damage.hazards && Math.abs(v.speed) < 0.5, v.damage.brokenMask);
    }
    let enclosure = 0;
    if (v.bore) {
      const [a,b] = [v.bore.axis[0],v.bore.axis.at(-1)!];
      enclosure = Math.min(1, Math.hypot(v.pos.x-a.x,v.pos.z-a.z)/12, Math.hypot(v.pos.x-b.x,v.pos.z-b.z)/12);
    }
    if (v.kind === 'kayak' || manualCraft) this.ctx.audio.stopEngine();
    else this.ctx.audio.engine(v.kind, Math.abs(v.speed) / s.maxSpeed, true, enclosure);
  }

  private fly(v: Vehicle, dt: number): void {
    const { input, collision, player, rig, hud } = this.ctx;
    if (input.isDown('ShiftLeft')) v.throttle = Math.min(1, v.throttle + dt * 0.5);
    // ne Ctrl: s W (nos dolů) by zavřel kartu a s R ji obnovil, což stránka nemůže zakázat
    if (input.isDown('KeyX')) v.throttle = Math.max(0, v.throttle - dt * 0.5);
    const pitchIn = input.axis('KeyW', 'KeyS'); // S = nos nahoru
    const rollIn = input.axis('KeyA', 'KeyD');
    const yawIn = input.axis('KeyE', 'KeyQ'), course = rig.followYaw;
    v.steerAngle = damp(v.steerAngle, yokeSteer(-rollIn), 7, dt);
    if (!input.uiOpen && input.pressed('KeyR')) {
      v.flaps = v.flaps >= MAX_FLAPS ? 0 : v.flaps + 1;
      hud.notify(t('veh.flaps', { deg: FLAP_LABELS[v.flaps] }), 'info', 1200, 'urgent');
    }
    if (!input.uiOpen && input.pressed('KeyG')) {
      if (!v.airborne) hud.notify(t('veh.gearGround'), 'bad', 1500);
      else { v.gearDown = !v.gearDown; hud.notify(t(v.gearDown ? 'veh.gearDown' : 'veh.gearUp'), 'info', 1200, 'urgent'); }
    }
    for (const g of v.model.gear ?? []) g.visible = v.gearDown && !v.hasShell;
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(v.quat);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(v.quat);
    const speed = v.vel.dot(fwd);
    const ctrl = clamp(speed / 30, 0.15, 1.2);
    const vStall = stallSpeed(v.flaps);
    const groundGrip = Math.max(0.06, this.surfaceGrip * this.gravity / 9.81);
    if (v.airborne) {
      // přetažení: pod 20 m/s padá nos dolů
      const stall = speed < vStall && fwd.y > -0.3 ? (vStall - speed) * 0.05 : 0;
      airAttitude(v.quat, pitchIn, rollIn, yawIn, ctrl, stall, dt);
    } else {
      // na zemi: řízení předním kolem
      v.heading += yawIn * 0.6 * dt * groundGrip + -rollIn * 0.5 * dt * clamp(speed / 10, 0, 1) * groundGrip;
      const e = new THREE.Euler().setFromQuaternion(v.quat, 'YXZ');
      const pitch = speed > rotateSpeed(v.flaps) ? clamp(e.x - pitchIn * dt * 0.6, -0.3, 0.05) : 0;
      v.quat.setFromEuler(new THREE.Euler(pitch, v.heading, 0, 'YXZ'));
    }
    v.quat.normalize();
    // síly: tah, odpor, vztlak, gravitace
    const thrust = v.throttle * 16;
    const acc = fwd.clone().multiplyScalar(thrust);
    acc.addScaledVector(v.vel, -dragCoef(v.flaps, v.gearDown) * v.vel.length());
    const gravity = this.gravity;
    const lift = liftFactor(speed, v.flaps) * gravity;
    acc.addScaledVector(up, lift);
    acc.y -= gravity;
    v.vel.addScaledVector(acc, dt);
    // boční skluz se tlumí (jednoduchá aerodynamika), dopředná a svislá složka zůstává
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(v.quat);
    v.vel.addScaledVector(right, -v.vel.dot(right) * Math.min(1, dt * (v.airborne ? 1.5 : 8)));
    // za letu se rychlost postupně stáčí do směru trupu
    if (v.airborne) {
      const sp = v.vel.length();
      v.vel.lerp(fwd.clone().multiplyScalar(sp), Math.min(1, dt * 0.8));
    }
    const next = v.pos.clone().addScaledVector(v.vel, dt);
    if (v.airborne) {
      // vítr snáší letadlo a v poryvech s ním kývá; u země slábne, aby přistání zůstalo zvládnutelné
      const h = v.pos.y - collision.groundAt(v.pos.x, v.pos.z, v.pos.y).y, drift = planeDrift(this.wind.z, h) * dt;
      next.x += this.wind.x * drift; next.z += this.wind.y * drift;
      v.quat.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), turbulence(performance.now() / 1000, this.wind.z, h) * turbulenceFelt(player.skills.piloting) * dt)).normalize();
    }
    const g = collision.groundAt(next.x, next.z, next.y);
    const groundY = g.water ? g.level : g.y;
    v.braking = false;
    if (next.y <= groundY + 0.02) {
      const vy = v.vel.y;
      const e = new THREE.Euler().setFromQuaternion(v.quat, 'YXZ');
      const paved = this.pavedAt ? this.pavedAt(next.x, next.z) : true;
      const gs = Math.hypot(v.vel.x, v.vel.z);
      const verdict = v.airborne
        ? touchdownVerdict({ vy, roll: e.z, pitch: -e.x, speed: gs, gearDown: v.gearDown, paved, water: g.water })
        : rolloutVerdict(gs, paved) ?? (g.water ? t('land.rollWater') : null);
      if (verdict) { this.crashPlane(v, verdict); return; }
      if (v.airborne && gs > 10) hud.notify(t(paved ? 'veh.touchdownPaved' : 'veh.touchdown'), 'good', 2500, 'urgent');
      next.y = groundY;
      v.vel.y = Math.max(0, v.vel.y);
      v.airborne = false;
      v.heading = e.y;
      // brzdy kol (mezerník) a valivý odpor
      if (input.isDown('Space')) {
        const sp = v.vel.length();
        if (sp > 0) v.vel.multiplyScalar(Math.max(0, sp - WHEEL_BRAKE * groundGrip * dt) / sp);
        v.braking = true;
      }
      v.vel.multiplyScalar(1 - dt * 0.05 * (v.airborne ? 1 : groundGrip));
    } else if (next.y > groundY + 1.5) v.airborne = true;
    // budovy
    const res = collision.resolve(next.x, next.z, 2, next.y, 2);
    if (res.hit && v.vel.length() > 8) { this.crashPlane(v, t('veh.hitBuilding')); return; }
    if (res.hit) { next.x = res.x; next.z = res.z; v.vel.multiplyScalar(0.3); }
    // hranice letu (po načtení okolí celé okolí Prahy)
    const b = this.ctx.world.bbox;
    const fb = this.flightBounds ?? { minX: b.minX - 1500, maxX: b.maxX + 1500, minZ: b.minZ - 1500, maxZ: b.maxZ + 1500 };
    if (next.x < fb.minX || next.x > fb.maxX || next.z < fb.minZ || next.z > fb.maxZ || next.y > this.flightCeiling) {
      hud.notify(t('veh.atc'), 'bad', 2000);
      v.quat.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), dt * 1.2));
    }
    v.pos.copy(next);
    v.model.root.position.copy(v.pos);
    v.model.root.quaternion.copy(v.quat);
    if (v.model.prop) v.model.prop.rotation.z += v.throttle * dt * 60;
    v.speed = v.vel.length();
    player.pos.copy(v.pos);
    player.speed = v.speed;
    player.avatar.root.position.copy(v.pos).add(new THREE.Vector3(0, v.spec.seatY, 0).applyQuaternion(v.quat));
    player.avatar.root.quaternion.copy(v.quat);
    rig.followYaw = new THREE.Euler().setFromQuaternion(v.quat, 'YXZ').y;
    this.seatPilot(v, angleDiff(course, rig.followYaw), dt);
    rig.target.copy(v.pos);
    this.ctx.audio.engine('plane', v.throttle, true);
  }

  private crashPlane(v: Vehicle, msg: string): void {
    const { hud, player, rig, collision } = this.ctx;
    this.ctx.audio.crash();
    hud.notify(t('veh.insurance', { msg }), 'bad', 5000);
    this.ctx.economy.spend(1000, t('veh.crashLog'), true);
    const px = v.pos.x, pz = v.pos.z;
    this.current = null;
    this.dropStaleHints();
    v.paid = false;
    this.resetPlane(v);
    player.mode = 'foot';
    player.setVisible(true);
    const spot = planeCrashSpot(collision, px, pz);
    player.spawn(spot.x, spot.z);
    if (spot.swimY !== undefined) player.pos.y = spot.swimY;
    rig.setMode(6, 1.7, false);
  }

  /** Neobsazený letoun vrátí hra na stojánku; žádný autopilot ani další aktivní fyzika. */
  private resetPlane(v: Vehicle): void {
    v.occupied = v.airborne = v.braking = false;
    v.parked = true;
    v.speed = 0;
    v.vel.set(0, 0, 0);
    v.throttle = v.steerAngle = 0;
    v.model.root.scale.setScalar(1); this.ctx.player.avatar.root.scale.setScalar(this.ctx.player.avatar.scale);
    v.flaps = 0;
    v.gearDown = true;
    for (const gp of v.model.gear ?? []) gp.visible = !v.hasShell;
    v.pos.set(v.home.x, 0, v.home.z);
    v.heading = v.home.h;
    v.pos.y = this.ctx.collision.groundAt(v.home.x, v.home.z, 1e9).y;
    v.setDetailed(false);
    this.place(v);
  }

  /** nejbližší místo pro pěšího NPC/zákazníka: chodník u silnice */
  randomRoadPoint(near: THREE.Vector3, minD: number, maxD: number): { x: number; z: number } | null {
    for (let i = 0; i < 200; i++) {
      const s = this.parkSpots[Math.floor(this.rnd() * this.parkSpots.length)];
      if (!s) return null;
      const d = Math.hypot(s.x - near.x, s.z - near.z);
      if (d >= minD && d <= maxD) return s;
    }
    return null;
  }

  angleTo(v: Vehicle, x: number, z: number): number { return angleDiff(v.heading, Math.atan2(x - v.pos.x, z - v.pos.z)); }
}
