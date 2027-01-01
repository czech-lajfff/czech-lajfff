import { roadSurface } from './roadSurface';
import { newYearZone } from '../attractions/newYearZone';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { applyLampLight } from '../world/lampLight';
import { aimFacadeWindow, aimVessel, sprayRange } from './fireAim';
import { FireSupport } from './FireSupport';
import { HoseLine, nozzleGrip, nozzleMouth, truckOutlet } from '../effects/hoseLine';
import { consumeFireWater, FIRE_NOZZLE_FLOW_LPS, FIRE_TANK_CAPACITY_L, refillFireWater } from './fireWater';
import { facadeFirePlan, type FacadeFirePlan } from '../world/facade';
import type { Buildings } from '../world/Buildings';
import type { GameCtx } from '../core/ctx';
import type { PhoneApp } from '../ui/Phone';
import type { Fires } from '../effects/fire';
import { Vehicle, type VehicleManager } from '../vehicles/Vehicles';
import { engineAnchor, wheelSpots } from '../vehicles/carGeometry';
import { BODY_SPECS } from '../vehicles/carSpecs';
import { CAR_LOD0_DIST, CarBatch, charredCarBatchGeometry } from '../vehicles/carBatch';
import { fmtDist, fmtNum, t } from '../i18n';
import { distance2D } from '../core/util';
import type { RoadGraph } from '../roads/RoadGraph';
import type { Maps } from '../ui/Maps';
import type { Point } from './MissionRunner';
import type { OrderPanel, RoadMissions, ServiceJob } from './RoadMissions';
import type { DutyHost, DutySlot, ServiceDuty } from './ServiceDuty';
import { clearOfCrossings, clearOfWalls, kerbGap, nearestHydrant, pickIncident, roadSpot, streetAxis, type Hydrant, type IncidentSite } from './incidentSites';
import { BURNT_PAINT, ULTRA_REACH, ultraCars } from '../vehicles/carUltra';
import type { CarLamps, UltraCarSource } from '../vehicles/ultra/UltraCars';
import { footSegs } from '../city/StreetFurniture';
import { parkedLook, slotKey, type StreetSlot } from '../vehicles/StreetParking';
import { FIRE_HOURLY_RATE, fireRating, MAX_PAID_SECONDS } from './fireRating';
import { wageLine } from '../activities/wage';
import { closureCones, disposeCones, makeCones, placeCones } from './cones';
import { WetPatch } from '../effects/wetPatch';
import { plume } from '../effects/particles';
import { BIN_SIZE, BinModel, binStance, hookGeometry, mouthHeight } from './binModel';

const OWNER = 'fireCall';
/** Délka příjezdu po silnici a vzdálenost, od níž jsou budovy načtené a oheň dostane konkrétní místo. */
const RANGE = { min: 500, max: 3000 };
const SETTLE_DISTANCE = 170;
/** Doplňovací vedení je jedna hadice B (20 m). */
const SUPPLY_REACH = 20;
/** Ve službě se zásah platí jen tak daleko od vozu nebo místa (m); odhad, hadice i hydrant jsou blíž. */
const DUTY_REACH = 100;
/** U stanice se cisterna mezi výjezdy sama doplní. */
const STATION_REFILL = 60;
const HOUSE_RADIUS = 60;
/** od zaparkovaných aut má být ke kontejneru aspoň tolik, jinak by je oheň poškodil */
const BIN_CLEARANCE = 3;
/** nejdál od hlášeného místa, kam se hořící kontejner nebo auto podél ulice posune */
const SPOT_REACH = 45;
/** po zásahu si hasič oblek svlékne, až odejde nebo nasedne */
const UNDRESS_DISTANCE = 25;
const CAR_KEY = 'incident-car';
/** semínko značky hořícího auta a zhasnutá světla; na rozpálené kapotě sníh neleží */
const CAR_PLATE = 0.37;
const CAR_DARK: Readonly<CarLamps> = { head: 0, tail: 0, brake: 0, reverse: 0, left: 0, right: 0, day: 0, snow: 0 };
/** nejvýš tolik míst, když vybranou ulicí zrovna projíždí auto a nejde uzavřít */
const SITE_TRIES = 4;
/** Ohořelé auto odtáhnou, jakmile hráč odejde; do té doby ulice zůstává zavřená. */
const WRECK_DISTANCE = 120;

/** Ulice pro zásah: uzávěra pro provoz a zaparkovaná auta v okolí. */
export interface FireStreet {
  close(edge: number): boolean;
  reopen(edge: number): void;
  parkedNear(x: number, z: number, r: number): readonly StreetSlot[];
}

const STAGES = ['pickup', 'drive', 'deploy', 'spray', 'report'] as const;
/** `rake` nahrazuje u kontejneru poslední krok: rozhrabat obsah a dohasit skrytá ohniska */
type Stage = typeof STAGES[number] | 'rake';
type FireKind = 'car' | 'house' | 'bin';
/** Co hoří při výjezdu ve službě: kontejnery nejčastěji. Podíly jsou odhad (docs/MISSION-FIRE.md, Služba na stanici). */
export const dutyFire = (rnd: number): FireKind => rnd < 0.5 ? 'bin' : rnd < 0.75 ? 'car' : 'house';
/** Sekundy přesného proudu 250 l/min do uhašení; zdroje a přepočet v docs/MISSION-FIRE.md, Doba hašení. */
export const KNOCKDOWN: Record<FireKind, number> = { bin: 120, car: 180, house: 180 };
/** plameny kontejneru proti hořícímu autu */
const BIN_POWER = 0.45;
const RAKE_SECONDS = 180;
const RAKE_REACH = 2.4;
/** Od založení požáru po úplné roztavení kontejneru; část stihne shořet už během dojezdu. */
const MELT_SECONDS = 900;

const colored = (geometry: THREE.BufferGeometry, hex: number) => {
  const color = new THREE.Color(hex), count = geometry.attributes.position.count, values = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) color.toArray(values, i * 3);
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(values, 3));
  return geometry;
};

/** Nadzemní hydrant, nebo litinový poklop podzemního; na ten posádka při odběru nasadí hydrantový nástavec. */
function hydrantGeometry(pillar: boolean, standpipe: boolean): THREE.BufferGeometry {
  const parts = pillar ? [
    colored(new THREE.CylinderGeometry(.23, .23, .10, 10).translate(0, .05, 0), 0x343b3c),
    colored(new THREE.CylinderGeometry(.11, .14, .70, 10).translate(0, .45, 0), 0xc13e32),
    colored(new THREE.CylinderGeometry(.18, .18, .11, 10).translate(0, .83, 0), 0xc13e32),
    colored(new THREE.CylinderGeometry(.09, .09, .24, 8).rotateZ(Math.PI / 2).translate(.16, .55, 0), 0x9ca3a0),
    colored(new THREE.CylinderGeometry(.09, .09, .24, 8).rotateZ(Math.PI / 2).translate(-.16, .55, 0), 0x9ca3a0),
    colored(new THREE.CylinderGeometry(.14, .14, .14, 8).translate(0, .96, 0), 0xb9a77a),
  ] : [colored(new THREE.CylinderGeometry(.21, .22, .05, 14).scale(1, 1, 1.35).translate(0, .025, 0), 0x3b3f40)];
  if (!pillar && standpipe) parts.push(
    colored(new THREE.CylinderGeometry(.05, .05, .62, 8).translate(0, .35, 0), 0xa9afae),
    colored(new THREE.CylinderGeometry(.045, .045, .46, 8).rotateZ(Math.PI / 2).translate(0, .55, 0), 0xa9afae),
    colored(new THREE.CylinderGeometry(.02, .02, .3, 6).rotateX(Math.PI / 2).translate(0, .69, 0), 0xc13e32),
  );
  const geometry = mergeGeometries(parts)!;
  for (const part of parts) part.dispose();
  return geometry;
}

function hydrantModel(pillar: boolean): THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> {
  const geometry = hydrantGeometry(pillar, false);
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .8 });
  applyLampLight(material, 'object');
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return mesh;
}

/** Přihlížející stojí od ohně aspoň tak daleko (m), kdo je blíž, poodejde. */
const FIRE_KEEP = 15;
/** Krátká mise požáru auta nebo obytného domu. Rekvizity vznikají až po přijetí výjezdu. */
export class FireCall implements PhoneApp, ServiceJob, DutyHost {
  id = 'fireCall';
  icon = '🚒';
  get label() {
    return t('fire.app');
  }
  private truck: Vehicle | null = null;
  private awaitingExit: Vehicle | null = null;
  private readonly carBatch: CarBatch;
  readonly carRoot = new THREE.Group();
  private carCondition: 'intact' | 'burnt' = 'intact';
  private bin: { model: BinModel; mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>; melt: number } | null = null;
  private dressedAt: Point | null = null;
  private raking = false;
  private raked = 0;
  private hook?: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private smoulder?: ReturnType<typeof plume>;
  private readonly binUp = new THREE.Vector3();
  private readonly carMatrix = new THREE.Matrix4();
  private shells: ReturnType<typeof ultraCars> = null;
  private shell: UltraCarSource | null = null;
  private readonly carPaint = new THREE.Color('#457688');
  private readonly white = new THREE.Color('#ffffff');
  private hose?: HoseLine;
  private hydrant?: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private supplyHose?: HoseLine;
  private waterL = 0;
  private refilling = false;
  private emptyNotified = false;
  private stage: Stage = 'pickup';
  readonly kind = 'fire';
  /** Placená služba v Real life; bez ní se výjezd vybírá v telefonu. */
  duty: Pick<ServiceDuty, 'available' | 'callFinished' | 'phoneOf'> | null = null;
  /** Vůz přistavený na celou službu a jeho místo u stanice; mezi výjezdy je `truck` prázdný. */
  private post: { truck: Vehicle; at: Point } | null = null;
  /** co hoří */
  private burning: FireKind = 'car';
  private site: IncidentSite | null = null;
  private hydrantSpot: Hydrant | null = null;
  private settled = false;
  private closedEdge = -1;
  private sequence = 0;
  private elapsed = 0;
  private impacts = 0;
  private housePlan: FacadeFirePlan | null = null;
  private support: FireSupport | null = null;
  /** Dům po uhašení: ohořelá okna a mokrá zem zůstávají, dokud hráč neodejde. */
  private ruin: FacadeFirePlan | null = null;
  private wet?: WetPatch;
  private cones?: THREE.InstancedMesh;
  private openScene: (() => void) | null = null;
  private driveTime = 0;
  private sceneTime = 0;
  private outTime: number | null = null;
  private waterUsed = 0;
  private touchFlow = false;
  private nozzle = new THREE.Vector3();
  private joint = new THREE.Vector3();
  private endpoint = new THREE.Vector3();
  private supplyStart = new THREE.Vector3();
  private supplyEnd = new THREE.Vector3();

  get dutyVehicle(): Vehicle | null { return this.truck ?? this.post?.truck ?? null; }
  get active(): boolean { return !!this.truck; }
  get onCall(): boolean { return !!this.truck; }
  get waiting(): boolean { return !!this.post && !!this.truck && this.stage === 'pickup' && !this.aboard; }
  get strayed(): boolean {
    const { truck, site } = this;
    if (!this.post || !truck || !site || this.stage === 'pickup' || this.aboard) return false;
    const { x, z } = this.ctx.cityPos;
    return Math.min(Math.hypot(x - truck.pos.x, z - truck.pos.z), Math.hypot(x - site.x, z - site.z)) > DUTY_REACH;
  }
  standDown(): void { if (this.waiting || this.strayed) this.finish(false, true); }
  get aboard(): boolean { return !!this.post && this.vehicles.current === this.post.truck; }
  get title(): string { return t('fire.app'); }
  get step(): number { return this.stage === 'rake' ? STAGES.length - 1 : STAGES.indexOf(this.stage); }

  /** Text kroku podle toho, co hoří: `drive`, `driveHouse`, `driveBin`. */
  private keyFor<K extends string>(base: K): K | `${K}House` | `${K}Bin` {
    return this.burning === 'house' ? `${base}House` : this.burning === 'bin' ? `${base}Bin` : base;
  }

  /** Další výjezd pro testy s pevným semínkem. */
  seedNext(seed: number): void { this.sequence = seed - 1; }

  constructor(
    private ctx: GameCtx,
    private vehicles: VehicleManager,
    private fires: Fires,
    private maps: Pick<Maps, 'setMissionPoint'>,
    private jobs: Pick<RoadMissions, 'refuseSecond' | 'record'> & Partial<Pick<RoadMissions, 'radio'>>,
    private graph: () => RoadGraph | null,
    private street: FireStreet,
    private buildings?: Buildings,
    /** výška nakreslené dlažby; bez ní povrch pro chůzi */
    private drawn?: (x: number, z: number) => number,
  ) {
    vehicles.onImpact.push(v => { if (v === this.truck) this.impacts++; });
    this.carBatch = new CarBatch('fire-call-car', 1, false, [
      ['sedan|burnt|0', charredCarBatchGeometry('sedan', 0)],
      ['sedan|burnt|1', charredCarBatchGeometry('sedan', 1)],
    ], ['sedan']);
    this.carRoot.name = CAR_KEY;
    this.carRoot.add(this.carBatch.mesh);
    this.carBatch.begin();
    this.carBatch.end();
    vehicles.onExit.push(v => {
      if (v !== this.awaitingExit) return;
      this.awaitingExit = null;
      vehicles.removeVehicle(v);
    });
  }

  /** Stav ohoření vozidla po úspěšném hašení; pro scénářové testy a kontrolu vykreslení. */
  get carBurnt(): boolean { return this.carCondition === 'burnt'; }

  /** Water weighs approximately 1 kg/L, so tank level affects acceleration, braking, and body roll. */
  private syncTankLoad(): void {
    if (this.truck) this.truck.payloadKg = this.waterL;
  }

  open(): [string, string] {
    if (!this.truck && this.post) return [this.label, `<p>${t('fire.onDuty')}</p>${this.duty?.phoneOf('fire') ?? ''}`];
    if (!this.truck && this.duty?.available) return [this.label, `<p>${t('fire.atStation')}</p>`];
    if (!this.truck) return [this.label, `<p>${t('fire.intro')}</p>
      <button data-a="fire:bin">${t('fire.bin')}</button>
      <button data-a="fire:start">${t('fire.car')}</button>
      <button data-a="fire:house">${t('fire.house')}</button>`];
    const key = this.stage === 'report' ? 'houseOut' : this.stage === 'pickup' || this.stage === 'rake' ? this.stage : this.keyFor(this.stage);
    const action = this.stage === 'report' ? 'finish' : 'cancel';
    const label = this.stage === 'report' ? 'complete' : this.post ? 'cancelDuty' : 'cancel';
    const water = `<p>${t('fire.waterStatus', { water: fmtNum(Math.ceil(this.waterL)), capacity: fmtNum(FIRE_TANK_CAPACITY_L) })}</p>`;
    const report = this.stage === 'report' ? `<p>${t('fire.summary', {
      driving: fmtNum(Math.round(this.driveTime)), extinguishing: fmtNum(Math.round(this.outTime ?? this.sceneTime)),
      water: fmtNum(Math.round(this.waterUsed)), people: this.support?.evacuated ?? 0,
    })}</p>` : '';
    return [this.label, `<p>${t(`fire.${key}`)}</p>${water}${report}<button data-a="fire:${action}">${t(`fire.${label}`)}</button>`];
  }

  act(a: string) {
    if (this.post && !this.truck) return this.open();
    if (a === 'fire:start' && !this.truck && this.ctx.canTravel) this.start('car');
    else if (a === 'fire:bin' && !this.truck && this.ctx.canTravel) this.start('bin');
    else if (a === 'fire:house' && !this.truck && this.ctx.canTravel) this.start('house');
    else if (a === 'fire:cancel' && this.truck) {
      if (this.vehicles.current === this.truck) this.ctx.hud.notify(t('fire.exit'));
      else this.finish(false);
    } else if (a === 'fire:finish' && this.truck && this.stage === 'report') this.finish(true);
    else if ((a === 'fire:start' || a === 'fire:house' || a === 'fire:bin') && !this.ctx.canTravel) this.ctx.hud.notify(t('fire.foot'));
    else return;
    return this.open();
  }

  private route(pos: { x: number; z: number }, key: 'pickup' | 'drive' | 'driveHouse' | 'driveBin' | 'hydrant') {
    const street = this.site?.street;
    this.maps.setMissionPoint(OWNER, {
      x: pos.x, z: pos.z, keep: true,
      get label() { return key.startsWith('drive') && street ? t('fire.street', { street }) : t(`fire.${key}`); },
    });
  }

  /** Obytný dům u místa události, k jehož oknům je z ulice volný výhled a kde stojí cisterna mimo budovy. */
  private resolveHousePlan(site: Point): FacadeFirePlan | null {
    const center = (p: ArrayLike<number>) => {
      let x = 0, z = 0;
      for (let i = 0; i < p.length; i += 2) { x += p[i]; z += p[i + 1]; }
      return { x: x / (p.length / 2), z: z / (p.length / 2) };
    };
    const road = this.ctx.collision.streetAt(site.x, site.z).y;
    const houses = (this.buildings?.infosNear(site.x, site.z, HOUSE_RADIUS) ?? [])
      .map(info => ({ info, d: distance2D(center(info.rec.p), site) }))
      .filter(h => h.d <= HOUSE_RADIUS).sort((a, b) => a.d - b.d).slice(0, 24);
    for (const { info } of houses) {
      const plan = facadeFirePlan(info.rec, info.base, info.top, site);
      if (!plan?.entry) continue;
      const { x, z } = plan.approach, ground = this.ctx.collision.streetAt(x, z);
      const distance = Math.hypot(plan.anchor.x - x, plan.anchor.z - z);
      if (!ground.water && Math.abs(ground.y - road) < 1.5 && distance2D(plan.approach, site) < 40 &&
        !this.ctx.collision.inside(x, z, ground.y + 0.5) &&
        !this.ctx.collision.resolve(x, z, 1.2, ground.y, 2.6).hit &&
        this.ctx.collision.rayDistance(x, z, plan.anchor.x, plan.anchor.z, plan.anchor.y) >= distance - 0.75 &&
        // i proud vody zdola od proudnice musí do okna dostříknout, nejen pohled ve výšce okna
        (1 - this.ctx.collision.cameraClearFraction({ x, y: ground.y + 1.3, z }, plan.anchor)) * distance <= 1) return plan;
    }
    return null;
  }

  private adjacentFacade(plan: FacadeFirePlan): THREE.Vector3 | null {
    let best: THREE.Vector3 | null = null, bestDistance = 21;
    const origin = plan.approach;
    const ground = this.ctx.collision.streetAt(origin.x, origin.z).y;
    for (const info of this.buildings?.infosNear(origin.x, origin.z, 24) ?? []) {
      if (info.rec.id === plan.buildingId || info.top - info.base < 4) continue;
      const points = info.rec.p;
      for (let i = 0; i < points.length; i += 2) {
        const j = (i + 2) % points.length;
        const x = (points[i] + points[j]) * 0.5, z = (points[i + 1] + points[j + 1]) * 0.5;
        const d = Math.hypot(x - origin.x, z - origin.z), y = Math.max(ground + 1.6, info.base + 2.8);
        if (d < 3 || d >= bestDistance || y > info.top - 0.4) continue;
        if (this.ctx.collision.rayDistance(origin.x, origin.z, x, z, y) < d - 0.45) continue;
        bestDistance = d;
        best = new THREE.Vector3(x, y, z);
      }
    }
    return best;
  }

  private useWater(seconds: number): number {
    const duration = Math.min(Math.max(0, seconds), this.waterL / FIRE_NOZZLE_FLOW_LPS);
    const before = this.waterL;
    this.waterL = consumeFireWater(before, duration);
    this.waterUsed += before - this.waterL;
    this.syncTankLoad();
    return duration;
  }

  private target(): Point {
    return this.burning === 'house' && this.housePlan ? this.housePlan.approach : this.site!;
  }

  /** Nástup do služby: cisterna stojí u stanice, hasič má zásahový oděv. */
  begin(slot: DutySlot): boolean {
    if (this.truck || this.post || this.awaitingExit) return false;
    this.clearWreck();
    this.post = { truck: this.spawnTruck(slot), at: { x: slot.x, z: slot.z } };
    this.post.truck.slot = slotKey(slot.x, slot.z); // na jeho místě pak nestojí zaparkované auto
    this.waterL = FIRE_TANK_CAPACITY_L;
    this.post.truck.payloadKg = this.waterL;
    this.ctx.player.avatar.setDuty('firefighter');
    return true;
  }

  /** Výjezd během služby jede od místa, kde cisterna zrovna stojí. */
  dispatch(): boolean {
    const { post } = this;
    if (!post || this.truck) return false;
    this.start(dutyFire(Math.random()), { x: post.truck.pos.x, z: post.truck.pos.z, h: post.truck.heading });
    const site = this.site;
    if (!this.truck || !site) return false;
    const key = `fire.${this.keyFor('alarm')}` as const, { street } = site;
    this.jobs.radio?.send(() => t(key, { street }));
    return true;
  }

  end(): boolean {
    if (this.truck || this.aboard) return false;
    if (this.post) {
      this.vehicles.removeVehicle(this.post.truck);
      this.post = null;
      this.waterL = 0;
      this.ctx.player.avatar.setDuty(null);
    }
    return true;
  }

  private spawnTruck(at: DutySlot): Vehicle {
    const truck = new Vehicle('van', at.x, at.z, at.h, '#aa2525', true, 'fire');
    truck.paid = true;
    this.vehicles.addVehicle(truck, at.y);
    return truck;
  }

  /** Mezi výjezdy: u stanice se nádrž doplní; o potopený vůz hasič přijde a služba skončí. */
  private standBy(dt: number): void {
    const { post } = this;
    if (!post) return;
    if (!post.truck.model.root.parent) { this.duty?.callFinished('fire', 'cancelled', false); return; }
    if (this.waterL < FIRE_TANK_CAPACITY_L && distance2D(post.truck.pos, post.at) < STATION_REFILL) {
      this.waterL = refillFireWater(this.waterL, dt);
      post.truck.payloadKg = this.waterL;
    }
  }

  private start(burning: FireKind, from?: DutySlot): void {
    if (this.jobs.refuseSecond(this)) return;
    const graph = this.graph(), p = this.ctx.cityPos;
    // Cisternu přiveze kolega na volné místo u hráče; v pěší zóně na nejbližší ulici.
    const parked = from ?? this.vehicles.deliverySpot(), road = parked ? null : graph?.nearest(p.x, p.z, 'car', 300) ?? null;
    const base = parked ?? (road && { x: road.x, z: road.z, h: graph!.pointAt(road.edge, road.s).h, y: roadSurface(this.ctx.collision, graph!, road.edge, road).y });
    this.clearWreck();
    for (let i = 0; graph && base && i < SITE_TRIES; i++) {
      const site = pickIncident(graph, base, ++this.sequence, RANGE, q => newYearZone(this.ctx.time, q));
      if (site && this.street.close(site.edge)) {
        this.closedEdge = site.edge;
        this.startAt(burning, site, base);
        return;
      }
    }
    if (!from) this.ctx.hud.notify(t('mission.unavailable')); // ve službě se výjezd zkusí za chvíli znovu
  }

  /** Odklidí ohořelé auto po posledním zásahu a ulici vrátí provozu. */
  clearWreck(): void {
    if (this.truck) return;
    this.undress();
    this.removeCar();
    this.clearRuin();
    this.reopen();
  }

  /** Po úspěšném zásahu zůstane oblek, dokud je hráč u místa; oděv jiné služby se nesahá. */
  private undress(): void {
    const { avatar } = this.ctx.player;
    if (this.dressedAt && !this.post && avatar.duty?.startsWith('firefighter')) avatar.setDuty(null);
    this.dressedAt = null;
  }

  private clearRuin(): void {
    this.wet?.dispose();
    this.wet = undefined;
    if (this.ruin) this.buildings?.setFacadeFire(null);
    this.ruin = null;
  }

  private removeCar(): void {
    this.carRoot.removeFromParent();
    this.ctx.collision.removeTile(CAR_KEY);
    this.bin?.mesh.removeFromParent();
    this.bin?.mesh.material.dispose();
    this.bin?.model.geometry.dispose();
    this.bin = null;
    this.endRake();
    this.carCondition = 'intact';
    this.writeCar();
  }

  private reopen(): void {
    if (this.closedEdge >= 0) this.street.reopen(this.closedEdge);
    this.closedEdge = -1;
    if (this.cones) disposeCones(this.cones);
    this.cones = undefined;
  }

  /** Kužely posádka postaví až po příjezdu na obou koncích uzavřeného úseku. */
  private closeStreet(): void {
    const graph = this.graph(), site = this.site;
    if (this.cones || this.closedEdge < 0 || !graph || !site) return;
    const edge = this.closedEdge, middle = graph.nearest(site.x, site.z, 'car', 25, e => e === edge)?.s;
    if (middle === undefined) return;
    const points = closureCones(s => graph.pointAt(edge, s), graph.d.edges.len[edge], middle, site.width, this.truck!.pos);
    this.cones = makeCones(8, 'fire-cones');
    placeCones(this.cones, points, (x, z) => this.ctx.collision.streetAt(x, z).y);
    this.ctx.scene.add(this.cones);
  }

  /** Zásahové místo: kolemjdoucí couvnou a po hašení tu zůstane mokro. */
  private openSite(x: number, z: number, wet: WetPatch): void {
    const y = this.ctx.collision.streetAt(x, z).y;
    this.openScene = this.ctx.peds.watchScene({ x, y, z, radius: FIRE_KEEP, focus: { x, y: y + 2.5, z } });
    this.wet = wet;
    this.ctx.scene.add(wet.mesh);
  }

  /** Výjezd na dané místo; `start` ho vybírá podle semínka, scénářový test ho předá přímo. */
  startAt(burning: FireKind, site: IncidentSite, base: DutySlot): void {
    if (this.truck) return;
    if (newYearZone(this.ctx.time, site)) { this.reopen(); this.ctx.hud.notify(t('fire.crowd')); return; }
    if (this.carRoot.parent) this.removeCar();
    this.clearRuin();
    this.burning = burning;
    this.site = site;
    this.settled = false;
    this.housePlan = null;
    const { post } = this;
    this.truck = post?.truck ?? this.spawnTruck(base);
    this.truck.beacons = true;
    // Ve službě zapne sirénu až řidič, prázdný vůz u stanice nehouká.
    this.truck.siren = !post || this.aboard;
    this.driveTime = this.sceneTime = this.waterUsed = this.elapsed = this.impacts = 0;
    this.outTime = null;
    if (!post) this.waterL = FIRE_TANK_CAPACITY_L;
    this.syncTankLoad();
    this.refilling = false;
    this.emptyNotified = false;
    this.dressedAt = null;
    this.ctx.player.avatar.setDuty('firefighter');
    this.stage = 'pickup';
    this.route(this.truck.pos, 'pickup');
    this.settle();
  }

  /** Skutečný hydrant z OSM; scénářový test si ho přistaví blíž. */
  placeHydrant(spot: Hydrant): void {
    this.removeHydrant();
    this.hydrantSpot = spot;
    this.hydrant = hydrantModel(spot.pillar);
    this.hydrant.position.set(spot.x, this.ctx.collision.streetAt(spot.x, spot.z).y, spot.z);
    this.ctx.scene.add(this.hydrant);
  }

  private removeHydrant(): void {
    this.hydrant?.removeFromParent();
    this.hydrant?.geometry.dispose();
    this.hydrant?.material.dispose();
    this.hydrant = undefined;
    this.hydrantSpot = null;
  }

  private setStandpipe(fitted: boolean): void {
    if (!this.hydrant || !this.hydrantSpot || this.hydrantSpot.pillar) return;
    this.hydrant.geometry.dispose();
    this.hydrant.geometry = hydrantGeometry(false, fitted);
  }

  /** Prázdná nádrž: navigace vede k hydrantu, dokud se nedoplní. */
  private runDry(): void {
    if (this.emptyNotified) return;
    this.emptyNotified = true;
    const at = this.hydrantSpot;
    if (at) this.route(at, 'hydrant');
    this.ctx.hud.notify(at ? t('fire.waterEmpty', { dist: fmtDist(distance2D(this.target(), at)) }) : t('fire.waterEmptyNoHydrant'), 'bad', 8000);
  }

  private routeToFire(): void {
    if (this.waterL <= 0 && this.hydrantSpot) this.route(this.hydrantSpot, 'hydrant');
    else this.route(this.target(), this.keyFor('drive'));
  }

  /** Oheň, hydrant a posádka vzniknou, až je okolí načtené; dům bez vhodné fasády nahradí požár auta v téže ulici. */
  private settle(): void {
    const site = this.site;
    if (this.settled || !site || !this.truck || !this.ctx.world.travelReady(site.x, site.z, 60)) return;
    if (distance2D(this.truck.pos, site) > SETTLE_DISTANCE && distance2D(this.ctx.cityPos, site) > SETTLE_DISTANCE) return;
    this.settled = true;
    this.ctx.world.prepareSite?.(site.x, site.z);
    const { collision } = this.ctx;
    const plan = this.burning === 'house' ? this.resolveHousePlan(site) : null;
    if (this.burning === 'house' && !plan) {
      this.burning = 'car';
      this.ctx.hud.notify(t('fire.changed'), 'info', 7000);
    }
    this.fires.knockdown = KNOCKDOWN[this.burning] / (this.burning === 'bin' ? BIN_POWER : 1);
    if (plan) {
      this.housePlan = plan;
      this.buildings?.setFacadeFire(plan, true, 0.9);
      this.fires.startAt(plan.anchor, 1, plan.windows, plan.normal);
      this.support = new FireSupport(this.ctx, plan, this.adjacentFacade(plan), () => {
        if (this.stage !== 'spray') return;
        this.stow();
        this.stage = 'deploy';
      });
      this.support.root.visible = false;
      const n = plan.normal, x = plan.anchor.x + n.x * 2.4, z = plan.anchor.z + n.z * 2.4;
      this.openSite(x, z, new WetPatch(x, z, Math.atan2(plan.tangent.x, plan.tangent.z), 5.2, 3.4, (px, pz) => collision.streetAt(px, pz).y));
    } else {
      // Auto stojí u pravého okraje vozovky, aby cisterna mohla zastavit za ním; zaparkovaným autům se vyhne ke středu.
      const bin = this.burning === 'bin', { length, width } = bin ? BIN_SIZE : BODY_SPECS.sedan;
      const parked = this.street.parkedNear(site.x, site.z, SPOT_REACH + 12).map(s => {
        const spec = BODY_SPECS[parkedLook(s.x, s.z).body];
        return { ...s, length: spec.length, width: spec.width };
      });
      const body = { length, width }, graph = this.graph(), at = streetAxis(graph, site);
      const crossings = graph ? clearOfCrossings(graph, site, body, SPOT_REACH) : () => true;
      const walls = clearOfWalls(body, { groundAt: (px, pz) => collision.streetAt(px, pz),
        resolve: (px, pz, r, y, h) => collision.resolve(px, pz, r, y, h), inside: (px, pz, y) => collision.inside(px, pz, y) });
      const fits = (p: Point & { heading: number }) => crossings(p) && walls(p);
      const spot = bin ? kerbGap(site, body, parked, 0.7, at, BIN_CLEARANCE, SPOT_REACH, fits) : roadSpot(site, body, parked, at, SPOT_REACH, fits);
      const { x, z } = spot;
      this.site = { ...site, x, z, heading: spot.heading };
      const fx = Math.sin(spot.heading), fz = Math.cos(spot.heading);
      // Na nábřeží a u zdí leží vozovka výš než terén pod ní.
      this.carRoot.position.set(x, collision.streetAt(x, z).y, z);
      this.carRoot.rotation.set(0, spot.heading, 0, 'YXZ');
      this.carCondition = 'intact';
      if (!this.carRoot.parent) this.ctx.scene.add(this.carRoot);
      const y = this.carRoot.position.y;
      collision.addSegs(CAR_KEY, footSegs(x, z, spot.heading, width / 2, length / 2, y - 0.3, y + 0.95));
      if (bin) this.placeBin(); else this.seatCar();
      this.writeCar();
      if (bin) {
        this.fires.startAttached(this.carRoot, new THREE.Vector3(), BIN_POWER);
        this.fires.setVessel(mouthHeight(this.bin!.melt), BIN_POWER);
      }
      else {
        const engine = engineAnchor(BODY_SPECS.sedan);
        this.fires.startAttached(this.carRoot, engine);
        this.fires.setCar(BODY_SPECS.sedan.width / 2, engine.z - (BODY_SPECS.sedan.length / 2 - BODY_SPECS.sedan.shape.hood));
      }
      this.openSite(x, z, new WetPatch(x + fx * 1.2, z + fz * 1.2, spot.heading, 4.2, 2.6, (px, pz) => collision.streetAt(px, pz).y));
    }
    const graph = this.graph(), hydrant = graph && nearestHydrant(graph, this.site!, SUPPLY_REACH - 2);
    if (hydrant) this.placeHydrant(hydrant);
    if (this.stage === 'drive') this.route(this.target(), this.keyFor('drive'));
  }

  private placeBin(): void {
    const model = new BinModel(), material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, side: THREE.DoubleSide });
    applyLampLight(material, 'object');
    const mesh = new THREE.Mesh(model.geometry, material);
    mesh.name = 'incident-bin';
    mesh.castShadow = mesh.receiveShadow = true;
    this.carRoot.add(mesh);
    // Rychlejší dojezd zachrání větší část nádoby.
    this.bin = { model, mesh, melt: Math.min(0.85, 0.2 + this.elapsed / MELT_SECONDS) };
    model.set(this.bin.melt, 0);
    this.seatBin();
  }

  /** Kolečka stojí na nakreslené dlažbě a nádoba i s vyhrabaným obsahem se naklání s ulicí. Povrch se může dočíst až po příjezdu. */
  private seatBin(): void {
    if (!this.bin) return;
    const root = this.carRoot.position, h = this.carRoot.rotation.y, c = Math.cos(h), s = Math.sin(h);
    const ground = this.drawn ?? ((x: number, z: number) => this.ctx.collision.streetAt(x, z).y);
    const { y, slopeX, slopeZ } = binStance((u, v) => ground(root.x + u * c + v * s, root.z - u * s + v * c));
    root.y = y;
    this.bin.mesh.quaternion.setFromUnitVectors(THREE.Object3D.DEFAULT_UP, this.binUp.set(-slopeX, 1, -slopeZ).normalize());
  }

  /** Auto stojí všemi koly na nakreslené dlažbě a naklání se s ulicí jako ostatní vozy. Povrch se může dočíst až po příjezdu. */
  private seatCar(): void {
    const root = this.carRoot, { track, axleZ } = BODY_SPECS.sedan, h = root.rotation.y, c = Math.cos(h), s = Math.sin(h);
    const ground = this.drawn ?? ((x: number, z: number) => this.ctx.collision.streetAt(x, z).y);
    const [a, b, d, e] = wheelSpots(BODY_SPECS.sedan).map(([u, v]) => ground(root.position.x + u * c + v * s, root.position.z - u * s + v * c));
    root.position.y = (a + b + d + e) / 4;
    root.rotation.x = -Math.atan((a + b - d - e) / (4 * axleZ)); root.rotation.z = Math.atan((a + d - b - e) / (4 * track));
  }

  /** Uhašený obsah hasič rozhrabe a prolije, jinak by se od skrytých ohnisek znovu vzňal. */
  private updateRake(dt: number): void {
    const { player, input } = this.ctx, at = this.carRoot.position, bin = this.bin;
    if (!bin) return;
    if (!this.smoulder) {
      this.smoulder = plume();
      this.smoulder.mesh.geometry.instanceCount = 28;
      this.smoulder.u.radius.value = 0.5;
      this.smoulder.mesh.scale.setScalar(0.3);
      this.smoulder.mesh.position.set(at.x, at.y + 0.2, at.z);
      this.ctx.scene.add(this.smoulder.mesh);
    }
    const left = 1 - this.raked / RAKE_SECONDS;
    this.smoulder.mesh.visible = left > 0.02;
    this.smoulder.u.power.value = 0.16 * left;
    this.smoulder.u.time.value += dt;
    const near = this.ctx.outdoors && player.mode === 'foot' && !input.uiOpen && distance2D(player.pos, at) < RAKE_REACH;
    if (!near) this.stopRaking();
    if (this.raking) {
      this.raked += dt;
      const pull = Math.sin(this.raked * 2.1), reach = 0.06 * pull;
      player.workPose = 'tool';
      player.heading = Math.atan2(at.x - player.pos.x, at.z - player.pos.z);
      player.avatar.setWork({ leftHand: [0.02, 0.88 + 0.03 * pull, 0.5 + reach], rightHand: [-0.13, 1.12, 0.2 + reach] });
      this.hook ??= this.makeHook();
      // Násada prochází oběma dlaněmi, hroty míří do obsahu.
      const a = player.avatar.palmPoint(0, this.nozzle), b = player.avatar.palmPoint(1, this.joint);
      const axis = this.endpoint.copy(b).sub(a).normalize();
      this.hook.position.copy(a).addScaledVector(axis, -1.05);
      this.hook.quaternion.setFromUnitVectors(THREE.Object3D.DEFAULT_UP, axis);
      bin.model.set(bin.melt, this.raked / RAKE_SECONDS);
      if (this.raked >= RAKE_SECONDS) { this.finish(true); return; }
    }
    if (near) this.ctx.offerInteraction({ key: 'KeyE', dist: 0, label: t(this.raking ? 'tech.pause' : 'fire.rakeStart'),
      action: () => { if (this.raking) this.stopRaking(); else this.raking = true; } });
  }

  private makeHook(): THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> {
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.65 });
    applyLampLight(material, 'object');
    const hook = new THREE.Mesh(hookGeometry(), material);
    hook.castShadow = true;
    this.ctx.scene.add(hook);
    return hook;
  }

  private stopRaking(): void {
    if (this.raking) {
      this.ctx.player.workPose = null;
      this.ctx.player.avatar.setWork(null);
    }
    this.raking = false;
    this.hook?.removeFromParent();
    this.hook?.geometry.dispose();
    this.hook?.material.dispose();
    this.hook = undefined;
  }

  private endRake(): void {
    this.stopRaking();
    this.raked = 0;
    this.smoulder?.mesh.removeFromParent();
    this.smoulder?.mesh.geometry.dispose();
    this.smoulder?.mesh.material.dispose();
    this.smoulder = undefined;
  }

  panel(): OrderPanel | null {
    if (!this.truck) return null;
    const p = this.ctx.player.pos, at = this.stage === 'pickup' ? this.truck.pos : this.target();
    const place = this.stage === 'drive' && this.site ? t('fire.street', { street: this.site.street })
      : t(this.stage === 'pickup' ? 'fire.pickup' : this.stage === 'deploy' ? 'fire.unroll' : this.stage === 'spray' ? 'fire.flow' : this.stage === 'rake' ? 'fire.rakeStep' : 'fire.complete');
    return { title: this.title, hold: null, holdKey: '', step: t('mission.step', { step: this.step + 1, total: STAGES.length, place }),
      details: this.stage === 'rake' ? t('fire.rakeProgress', { pct: Math.floor(100 * this.raked / RAKE_SECONDS) }) : `${fmtDist(Math.hypot(at.x - p.x, at.z - p.z))} · ${t('fire.waterStatus', {
        water: fmtNum(Math.ceil(this.waterL)), capacity: fmtNum(FIRE_TANK_CAPACITY_L) })}` };
  }

  /** Mzda za odpracovaný čas a hodnocení podle dojezdu, jízdy a hospodaření s vodou. */
  private settlePay(): void {
    const { post } = this, result = fireRating({ seconds: this.elapsed, driveSeconds: this.driveTime, meters: this.site?.meters ?? 0,
      water: this.waterUsed, impacts: this.impacts });
    // Ve službě se platí celý její čas najednou, ne jednotlivé výjezdy.
    const rating = post ? { ...result, pay: 0, protectedPay: 0 } : result;
    this.jobs.record('fire', rating);
    if (rating.pay > 0) this.ctx.economy.earn(rating.pay, `${this.title} · ${wageLine(Math.min(this.elapsed, MAX_PAID_SECONDS), FIRE_HOURLY_RATE, rating.pay)}`);
    this.ctx.hud.notify(t('fire.rating', { stars: rating.stars }), 'good');
  }

  /** Běžný i ohořelý vůz sdílejí jednu CarBatch; změna stavu nepřidává průchod kreslení. V Ultra ho kreslí společná dávka podrobných aut. */
  private writeCar(): void {
    const shells = ultraCars();
    if (shells !== this.shells) {
      // dávka přežije i vypnuté Ultra: bez uvolnění místa by v ní vůz po návratu zůstal stát navždy
      this.shell?.begin(); this.shell?.end();
      this.shell = shells?.source() ?? null; this.shells = shells;
    }
    this.shell?.begin();
    if (!this.carRoot.parent || this.bin) {
      this.shell?.end();
      this.carBatch.begin();
      this.carBatch.end();
      return;
    }
    const p = this.carRoot.position, c = this.ctx.camera.position;
    const d2 = (p.x - c.x) ** 2 + (p.y - c.y) ** 2 + (p.z - c.z) ** 2;
    const lod = d2 < CAR_LOD0_DIST * CAR_LOD0_DIST ? 0 : 1, burnt = this.carCondition === 'burnt';
    this.carRoot.updateMatrix();
    const detailed = d2 < ULTRA_REACH * ULTRA_REACH
      && !!this.shell?.add('sedan', this.carRoot.matrix, burnt ? BURNT_PAINT : this.carPaint, d2, CAR_PLATE, 0, 0, undefined, CAR_DARK, !burnt);
    this.shell?.end();
    this.carBatch.begin();
    if (detailed) { /* nakreslila ho dávka Ultra */ }
    else if (burnt) this.carBatch.addCustom(`sedan|burnt|${lod}`, lod, this.carMatrix, this.white);
    else this.carBatch.add('sedan', lod, this.carMatrix, this.carPaint);
    this.carBatch.end();
  }

  private stow() {
    if (!this.hose) return;
    this.ctx.player.workPose = null;
    this.ctx.player.avatar.setWork(null);
    this.ctx.audio.stopWaterHiss();
    this.fires.release();
    this.hose.dispose();
    this.hose = undefined;
  }

  private removeSupplyHose() {
    if (!this.supplyHose) return;
    this.supplyHose.dispose();
    this.supplyHose = undefined;
  }

  private disconnectHydrant() {
    if (this.refilling) this.setStandpipe(false);
    this.refilling = false;
    this.removeSupplyHose();
  }

  /** Odpojení během výjezdu: s vodou v nádrži vede navigace zpět k zásahu, s prázdnou dál k hydrantu. */
  private stopRefill() {
    if (!this.refilling) return;
    this.disconnectHydrant();
    if (this.waterL <= 0) return;
    if (this.stage === 'drive') this.routeToFire(); else this.clearRoute();
  }

  private connectHydrant() {
    this.refilling = true;
    this.setStandpipe(true);
    this.supplyHose = new HoseLine('B');
    this.ctx.scene.add(this.supplyHose.mesh);
    this.ctx.hud.notify(t('fire.hydrantConnected'), 'info');
  }

  private updateWaterSupply(dt: number) {
    const hydrant = this.hydrantSpot;
    if (!this.truck || !this.hydrant || !hydrant || this.stage === 'report' || this.stage === 'rake') return;
    const truckNear = distance2D(this.truck.pos, hydrant) <= SUPPLY_REACH;
    if (!truckNear) this.stopRefill();
    if (this.refilling) {
      const before = this.waterL;
      this.waterL = refillFireWater(this.waterL, dt);
      this.syncTankLoad();
      if (before <= 0 && this.waterL > 0) this.emptyNotified = false;
      if (this.waterL >= FIRE_TANK_CAPACITY_L) {
        this.stopRefill();
        this.ctx.hud.notify(t('fire.hydrantFull'), 'good');
      } else if (this.supplyHose) {
        const fromY = this.ctx.collision.streetAt(hydrant.x, hydrant.z).y;
        const a = this.supplyStart.set(hydrant.x + .24, fromY + .54, hydrant.z);
        const b = this.supplyEnd.set(
          this.truck.pos.x - 2.7 * Math.sin(this.truck.heading),
          this.truck.pos.y + .63,
          this.truck.pos.z - 2.7 * Math.cos(this.truck.heading),
        );
        this.supplyHose.lay(a, b, (x, z) => this.ctx.collision.streetAt(x, z).y);
      }
    }
    const player = this.ctx.player;
    if (!this.ctx.outdoors || player.mode !== 'foot' || this.ctx.input.uiOpen || distance2D(player.pos, hydrant) > 2.6 || this.waterL >= FIRE_TANK_CAPACITY_L) return;
    this.ctx.offerInteraction({
      key: 'KeyE', dist: 0,
      label: t(this.refilling ? 'fire.hydrantDisconnect' : 'fire.hydrantConnect'),
      action: () => {
        if (this.refilling) {
          this.stopRefill();
          this.ctx.hud.notify(t('fire.hydrantDisconnected'), 'info');
        } else if (!truckNear) this.ctx.hud.notify(t('fire.hydrantMoveTruck'));
        else this.connectHydrant();
      },
    });
  }

  private clearRoute() {
    this.maps.setMissionPoint(OWNER, null);
  }

  /** `own` = výjezd zrušila okolnost, ne hráč; služba pak pokračuje. */
  private finish(success: boolean, own = false) {
    const departing = this.truck, { post } = this;
    const kind = this.burning;
    if (success) this.settlePay();
    this.elapsed = 0;
    // Při uzavření náměstí může tryExit odmítnout výstup bez bezpečného místa.
    // Ukonči výjezd hned, ale vůz ponech hráči, dokud nevystoupí.
    if (this.truck) this.truck.beacons = this.truck.siren = false;
    if (post) { /* služební vůz zůstává do konce služby */ }
    else if (this.truck && this.vehicles.current === this.truck) this.awaitingExit = this.truck;
    else if (this.truck) this.vehicles.removeVehicle(this.truck);
    this.truck = null;
    this.support?.dispose();
    this.support = null;
    if (post) this.ctx.player.avatar.setDuty('firefighter');
    else if (success && !this.awaitingExit) this.dressedAt = { x: this.ctx.cityPos.x, z: this.ctx.cityPos.z };
    else this.ctx.player.avatar.setDuty(null);
    this.ctx.audio.stopWaterHiss();
    this.stow();
    this.disconnectHydrant();
    this.fires.stop();
    this.endRake();
    this.removeHydrant();
    this.openScene?.();
    this.openScene = null;
    this.fires.setWork(null);
    if (!post) this.waterL = 0;
    if (kind !== 'house') {
      if (success) {
        this.carCondition = 'burnt';
        this.writeCar();
      } else {
        this.removeCar();
        this.clearRuin();
      }
    } else {
      this.ruin = this.housePlan;
      if (!success) { this.buildings?.setFacadeFire(null); this.clearRuin(); }
      this.housePlan = null;
    }
    // Ohořelé auto v ulici zůstává, uzávěru proto zruší až jeho odtah.
    if (!this.carRoot.parent) this.reopen();
    this.burning = 'car';
    this.site = null;
    this.clearRoute();
    if (departing) {
      departing.payloadKg = this.waterL;
      (departing as Vehicle & { deployed?: boolean }).deployed = false;
    }
    this.ctx.hud.notify(t(kind === 'house' && success ? 'fire.houseClosed' : success ? kind === 'bin' ? 'fire.doneBin' : 'fire.done' : 'fire.cancelled'));
    if (post) this.duty?.callFinished('fire', success ? 'done' : 'cancelled', own);
  }

  private reportHouse(): void {
    this.support?.stop();
    this.stow();
    this.disconnectHydrant();
    this.fires.stop();
    this.stage = 'report';
    this.buildings?.setFacadeFire(this.housePlan, false, 1);
    this.clearRoute();
    this.ctx.hud.notify(t('fire.houseOut'));
  }

  update(dt = 0, work = dt) {
    if (this.carRoot.parent) { if (!this.bin) this.seatCar(); this.writeCar(); }
    this.seatBin();
    if (!this.truck) {
      this.ctx.audio.stopWaterHiss();
      if (this.dressedAt && (this.ctx.player.mode !== 'foot' || !this.ctx.outdoors || distance2D(this.dressedAt, this.ctx.cityPos) > UNDRESS_DISTANCE)) this.undress();
      const left = this.carRoot.parent ? this.carRoot.position : this.ruin?.anchor;
      if (left && distance2D(left, this.ctx.cityPos) > WRECK_DISTANCE) this.clearWreck();
      this.standBy(dt);
      return;
    }
    const { player, input, hud, rig } = this.ctx,
      truck = this.truck;
    if (newYearZone(this.ctx.time, this.target())) {
      if (this.vehicles.current === truck && !this.post) { truck.speed = 0; this.vehicles.tryExit(); }
      this.finish(false, true);
      return;
    }
    // Potopený vůz odstraní VehicleManager. Nabídka nesmí zůstat viset.
    if (!truck.model.root.parent) {
      this.finish(false);
      return;
    }
    // Odstavený vůz svítí na místo zásahu, dokud u něj posádka pracuje.
    const working = this.settled && this.vehicles.current !== truck && distance2D(truck.pos, this.target()) < 22;
    this.fires.setWork(working ? truck.pos : null);
    // Otevřené dveře a roletu kreslí vozidla; bez jejich modelu příznak nic nedělá.
    (truck as Vehicle & { deployed?: boolean }).deployed = working;
    if (this.stage === 'report') return;
    // Mzda běží podle hodin; pobyt v budově nebo v metru se nepočítá.
    if (this.ctx.outdoors) this.elapsed += work;
    this.settle();
    if (this.wet) this.wet.amount = this.waterUsed / (FIRE_NOZZLE_FLOW_LPS * 5);
    if (this.stage === 'pickup' && this.vehicles.current === truck) {
      this.stage = 'drive';
      truck.siren = true;
      this.routeToFire();
    }
    if (this.stage === 'drive' && this.sceneTime === 0 && this.vehicles.current === truck) this.driveTime += dt;
    if (this.bin && this.fires.intensity > 0) {
      this.bin.melt = Math.min(1, this.bin.melt + dt * this.fires.intensity / MELT_SECONDS);
      this.bin.model.set(this.bin.melt, 0);
      this.fires.setVessel(mouthHeight(this.bin.melt), BIN_POWER);
    }
    if (this.stage === 'rake') { this.updateRake(dt); return; }
    if (this.stage === 'drive' && this.settled && distance2D(truck.pos, this.target()) < 19 && this.vehicles.current === truck) {
      this.stage = 'deploy';
      this.closeStreet();
      this.clearRoute();
      hud.notify(t(`fire.${this.keyFor('deploy')}`));
    }
    if (this.stage === 'deploy' && distance2D(truck.pos, this.target()) >= 22) {
      this.stage = 'drive';
      this.routeToFire();
    }
    if (
      this.stage === 'deploy' && this.outTime === null &&
      this.ctx.outdoors &&
      player.mode === 'foot' &&
      distance2D(truck.pos, this.target()) < 22 &&
      distance2D(player.pos, truck.pos) < 5
    ) {
      this.ctx.offerInteraction({
        key: 'KeyE',
        dist: 0,
        label: t('fire.unroll'),
        action: () => {
          this.stage = 'spray';
          this.touchFlow = false;
          this.hose = new HoseLine('C');
          // Proud do okna vede hasič v kouři: masku a láhev si bere spolu s hadicí.
          if (this.burning === 'house') this.ctx.player.avatar.setDuty('firefighter-ba');
          this.ctx.scene.add(this.hose.mesh);
          const instruction = `fire.${this.keyFor('spray')}` as const;
          hud.notify(t(input.touchMode ? `${instruction}.touch` : instruction), 'info', 9000);
        },
      });
    }
    this.updateWaterSupply(dt);
    if (this.support) {
      const arrived = this.stage === 'deploy' || this.stage === 'spray';
      if (arrived || this.sceneTime > 0) this.sceneTime += dt;
      const playerFlowing = this.stage === 'spray' && !!this.hose && this.ctx.outdoors && player.mode === 'foot'
        && distance2D(player.pos, truck.pos) <= 25 && !input.uiOpen && (input.isDown('KeyJ') || this.touchFlow);
      if (this.fires.intensity <= 0) this.outTime ??= this.sceneTime;
      const used = this.support.update(dt, arrived, truck, playerFlowing, this.outTime === null && !this.refilling ? this.waterL : 0);
      if (used > 0) this.useWater(used);
      if (arrived && this.outTime !== null && this.support.complete) {
        this.reportHouse();
        return;
      }
    }
    if (this.stage !== 'spray' || !this.hose) { this.ctx.audio.stopWaterHiss(); return; }
    if (this.fires.intensity <= 0) {
      if (this.burning === 'house') {
        this.ctx.audio.stopWaterHiss();
        this.stow();
        this.stage = 'deploy';
        hud.notify(t('fire.finishEvacuation'), 'info');
      } else if (this.burning === 'bin') {
        this.ctx.audio.stopWaterHiss();
        this.stow();
        this.disconnectHydrant();
        this.stage = 'rake';
        hud.notify(t('fire.rake'), 'info', 9000);
      } else this.finish(true);
      return;
    }
    if (!this.ctx.outdoors || player.mode !== 'foot' || distance2D(player.pos, truck.pos) > 25) {
      this.stow();
      this.stopRefill();
      this.stage = 'deploy';
      return;
    }
    const h = rig.forwardYaw,
      ground = (x: number, z: number) => this.ctx.collision.streetAt(x, z).y;
    // Hasič stojí čelem ke směru proudu; ústí je před ním, kousek vpravo od osy těla.
    player.workPose = 'hose';
    player.avatar.setWork({ pitch: -rig.pitch, ...nozzleGrip(-rig.pitch) });
    if (player.speed < 0.4) player.avatar.root.rotation.y = player.heading = h;
    // Proud i hadice vycházejí z ruky, kterou je na postavě vidět, takže se od ní neodpojí ani při otáčení a naklánění.
    nozzleMouth(player.avatar.palmPoint(0, this.nozzle), h, -rig.pitch, this.nozzle);
    const a = this.joint, via = truckOutlet(truck, player.pos, a);
    this.hose.hold(a, this.nozzle, ground, h, -rig.pitch, via);
    if (input.touchMode)
      this.ctx.offerInteraction({
        key: 'KeyE',
        dist: 0,
        label: t(this.touchFlow ? 'fire.close' : 'fire.flow'),
        action: () => {
          this.touchFlow = !this.touchFlow;
        },
      });
    if (input.uiOpen || (!input.isDown('KeyJ') && !this.touchFlow)) {
      this.ctx.audio.stopWaterHiss();
      this.fires.release();
      return;
    }
    if (this.waterL <= 0) {
      this.ctx.audio.stopWaterHiss();
      this.fires.release();
      this.runDry();
      return;
    }
    if (this.burning === 'house' && this.housePlan) {
      const shot = aimFacadeWindow(this.nozzle, h, rig.pitch, this.housePlan);
      if (shot) {
        const flowSeconds = this.useWater(dt), { normal } = this.housePlan;
        // Roh jiného domu nebo sloup v cestě proud zastaví; bez toho by voda prošla zdí.
        const length = Math.hypot(shot.point.x - this.nozzle.x, shot.point.z - this.nozzle.z);
        const clear = this.ctx.collision.cameraClearFraction(this.nozzle, shot.point), blocked = (1 - clear) * length > 1;
        this.endpoint.set(shot.point.x, shot.point.y, shot.point.z);
        // Do hořícího okna voda vletí a promění se tam v páru; na zdi se rozstříkne.
        if (shot.hit && !blocked) this.endpoint.set(shot.point.x - normal.x * 0.3, shot.point.y, shot.point.z - normal.z * 0.3);
        if (blocked) this.endpoint.lerpVectors(this.nozzle, this.endpoint, Math.max(0.05, clear));
        this.fires.aim(this.nozzle, this.endpoint, {
          hit: shot.hit && !blocked,
          inside: shot.hit && !blocked,
          wallNormal: blocked ? { x: -Math.sin(h), y: 0, z: -Math.cos(h) } : { x: normal.x, y: 0, z: normal.z },
        }, flowSeconds);
        this.ctx.audio.waterHiss(this.nozzle, player.pos);
        if (this.waterL <= 0) this.runDry();
        return;
      }
    }
    if (this.bin) {
      const at = this.carRoot.position, inside = aimVessel(this.nozzle, h, rig.pitch, { x: at.x, z: at.z, base: at.y, mouth: at.y + mouthHeight(this.bin.melt) });
      if (inside) {
        const flowSeconds = this.useWater(dt);
        this.fires.aim(this.nozzle, this.endpoint.set(inside.x, inside.y, inside.z), { inside: true }, flowSeconds);
        this.ctx.audio.waterHiss(this.nozzle, player.pos);
        if (this.waterL <= 0) this.runDry();
        return;
      }
    }
    // Sklon pohledu ovládá dostřik, azimut směr. Dopad na svah dopočítá sdílený efekt.
    const range = sprayRange(rig.pitch);
    const x = this.nozzle.x + Math.sin(h) * range,
      z = this.nozzle.z + Math.cos(h) * range;
    const flowSeconds = this.useWater(dt);
    this.fires.aim(this.nozzle, this.endpoint.set(x, ground(x, z), z), this.burning === 'house' ? { hit: false } : {}, flowSeconds);
    this.ctx.audio.waterHiss(this.nozzle, player.pos);
    if (this.waterL <= 0) this.runDry();
  }
}
