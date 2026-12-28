import { roadSurface } from './roadSurface';
import { playerLamps } from '../vehicles/carLampMesh';
import { rollWheel } from '../vehicles/carLights';
import * as THREE from 'three';
import { drawnSurface } from '../roads/drawnSurface';
import type { Waypoint } from '../activities/Activities';
import type { GameCtx } from '../core/ctx';
import { ROAD_CLASSES } from '../data/roadCodec.mjs';
import { fmtMoney, fmtNum, t, type TKey } from '../i18n';
import type { RoadGraph } from '../roads/RoadGraph';
import type { Maps } from '../ui/Maps';
import type { PhoneApp } from '../ui/Phone';
import { CarBatch, CAR_LOD0_DIST, paintGeometry } from '../vehicles/carBatch';
import { ultraCars } from '../vehicles/carUltra';
import type { UltraCars, UltraCarSource } from '../vehicles/ultra/UltraCars';
import { PASSENGER_BODIES } from '../vehicles/carSpecs';
import { parkedLook, parkedPlate, slotKey, type StreetParking } from '../vehicles/StreetParking';
import { towChassis, towDeck, towLights, TOW_WHEEL_RADIUS } from '../vehicles/towModel';
import { clipFront } from '../vehicles/clipGeometry';
import { WORK_CABS } from '../vehicles/ultra/workCabs';
import { vehicleExit } from '../vehicles/vehicleExit';
import { Vehicle, type VehicleManager } from '../vehicles/Vehicles';
import { MissionRunner, type Mission, type Point } from './MissionRunner';
import { distance2D } from '../core/util';
import type { RoadMissions } from './RoadMissions';
import {
  aligned, BED_Y, CARGO_Z, deliveryZone, DROP_Z, rateTow, readTowSave, relative, resumeTow, stop, TOW_DEPOT, TOW_FEE, TOW_HEADING, TOW_ID, TOW_LOAD, TOW_UNLOAD,
  towMission, winch, type TowPose, type TowSave, type TowTarget,
} from './towLogic';

const pose = (v: Vehicle): TowPose => ({ x: v.pos.x, z: v.pos.z, heading: v.heading });
const keyOf = (p: Point) => slotKey(p.x, p.z);
const MODE = { kind: 'vehicle', id: TOW_ID } as const;

class RecoveryTruck extends Vehicle {
  override get label(): string { return t('tow.truck'); }
  override get workCab() { return 'cab-tow' as const; }
}

export class TowJob implements PhoneApp {
  readonly id = 'tow-service';
  readonly icon = '🛻';
  get label(): string { return t('tow.title'); }
  private truck: Vehicle | null = null;
  private batch: CarBatch | null = null;
  /** naložené auto v Ultra kreslí společná dávka podrobných aut */
  private shells: UltraCars | null = null;
  private cargo: UltraCarSource | null = null;
  private wheelRoll = 0;
  private readonly lamps = playerLamps({ lights: towLights });
  private mission: Mission | null = null;
  private target: TowTarget | null = null;
  private targetKey?: string;
  private pendingTruck?: TowPose;
  private lastSlot?: Point;
  private lastKey?: string;
  private completed = 0;
  private marker: Waypoint | null = null;
  private animation: { x: number; y: number; z: number; heading: number } | null = null;
  private lastSpeed = 0;
  private lastImpact = -10;
  private readonly matrix = new THREE.Matrix4();
  private readonly rotation = new THREE.Euler();
  private readonly quat = new THREE.Quaternion();
  private readonly body = new THREE.Quaternion();
  private readonly pos = new THREE.Vector3();
  private readonly scale = new THREE.Vector3(1, 1, 1);
  private readonly amber = new THREE.Color('#eea01d');
  private readonly cargoPaint = new THREE.Color();

  get isActive(): boolean { return !!this.mission || !!this.animation; }

  // Jediná práce najednou (`ResumableJob`); zakázku ukládá `serialize` zvlášť.
  get active(): boolean { return this.isActive; }
  get title(): string { return this.label; }
  panel(): null { return null; }
  loadJob(): void {}
  saveJob(): Record<string, never> { return {}; }

  constructor(private ctx: GameCtx, private vm: VehicleManager, private parking: StreetParking,
    private graph: () => RoadGraph | null, private maps: Maps, private jobs: Pick<RoadMissions, 'refuseSecond'>) {
    this.lamps.mesh.matrixAutoUpdate = false;
    this.lamps.mesh.visible = false;
    this.ctx.scene.add(this.lamps.mesh);
    vm.parkingAvailable = key => key !== this.targetKey && key !== this.lastKey;
    vm.onEnter.push(v => {
      if (v !== this.truck) return;
      this.lastSpeed = 0;
      this.ctx.hud.notify(t(this.mission ? this.mission.step === 0 ? 'tow.driveToCar' : 'tow.driveToDepot' : 'tow.dispatch'), 'info', 6500);
      if (this.mission) this.mark();
    });
    vm.onExit.push(v => { if (v === this.truck) this.maps.setMissionPoint(this.id, null); });
  }

  open(): [string, string] {
    const active = this.mission;
    const hint = !active ? 'tow.intro' : active.step === 0 ? 'tow.driveToCar' : 'tow.driveToDepot';
    return [this.label, `<p>${t(hint, { pay: fmtMoney(TOW_FEE) })}</p>
      <p>${t('tow.stats', { count: fmtNum(this.completed) })}</p>
      <button data-a="tow-map">${t('tow.mark')}</button>
      ${active && !this.animation ? `<button data-a="tow-cancel">${t('tow.cancel')}</button>` : ''}`];
  }

  act(a: string): [string, string] | void {
    if (a === 'tow-map') this.mark();
    else if (a === 'tow-cancel') { if (this.mission && !this.animation) this.finish('tow.cancelled'); }
    else return;
    return this.open();
  }

  load(raw: unknown): void {
    const s = readTowSave(raw);
    this.lastSlot = s.lastSlot;
    this.lastKey = s.lastSlot && keyOf(s.lastSlot);
    this.completed = s.completed;
    if (s.job && this.ctx.world.has(s.job.truck.x, s.job.truck.z)) { // vůz mimo podrobné město zakázku ukončí
      this.target = s.job.target;
      this.targetKey = keyOf(s.job.target);
      this.pendingTruck = s.job.truck;
      this.mission = resumeTow(s.job);
      this.mark();
    }
    this.hideSlots();
  }

  serialize(): TowSave {
    const m = this.mission, truck = this.truck ? { ...pose(this.truck), y: this.truck.pos.y, tunnelId: this.truck.bore?.id } : this.pendingTruck;
    const active = m?.state === 'active' && this.target && truck;
    return { v: 1, completed: this.completed, lastSlot: this.lastSlot, job: active && m.step <= 1
      ? { target: this.target!, truck, step: m.step as 0 | 1, clock: m.clock, damage: m.damage, roughEvents: m.roughEvents }
      : undefined };
  }

  /** Při uložení z kabiny nastoupí hráč po obnově pěšky vedle zaparkovaného vozu. */
  saveSpot(): { x: number; y: number; z: number; heading: number } | undefined {
    const v = this.truck;
    if (!v || v !== this.vm.current || !this.mission) return;
    const p = vehicleExit(this.ctx.collision, v.pos, v.heading, v.spec.radius, false, v.bore);
    if (p) return { x: p.x, z: p.z, y: v.bore ? p.yHint : this.ctx.collision.groundAt(p.x, p.z, p.yHint).y, heading: v.heading };
  }

  private mark(): void {
    const inCab = this.vm.current === this.truck && !!this.truck;
    const park = this.truck ? this.truck.pos : this.pendingTruck;
    let p: Point = TOW_DEPOT, label: TKey = 'tow.depot';
    if (!inCab && park) { p = park; label = 'tow.truck'; }
    else if (this.mission?.step === 0 && this.target) { p = this.target.approach; label = 'tow.pickup'; }
    const point = { x: p.x, z: p.z, keep: !!this.mission, get label() { return t(label); } };
    if (inCab && this.mission) {
      // Po nastoupení už osobní bod k vozu neplatí; po vystoupení by vedl na staré místo.
      if (this.marker && this.maps.waypoint === this.marker) {
        this.maps.waypoint = null;
        this.marker = null;
      }
      this.maps.setMissionPoint(this.id, point);
    } else { this.marker = point; this.maps.waypoint = point; }
  }

  private spawn(at: TowPose): Vehicle {
    // Odtah používá řízení dodávky, ale celou siluetu i saně kreslí vlastní dávkou aut.
    const truck = new RecoveryTruck('van', at.x, at.z, at.heading, '#eea01d', true);
    truck.externalModel = true;
    this.wheelRoll = 0;
    truck.paid = true;
    // Starý záznam nemá výšku. Na křížení pomůže směr vozu, jinak volíme ulici.
    const { collision } = this.ctx, graph = this.graph();
    const road = at.y === undefined && graph?.nearest(at.x, at.z, 'car', 10);
    const y = at.y !== undefined ? collision.groundAt(at.x, at.z, at.y).y
      : graph && road && Math.abs(Math.cos(graph.pointAt(road.edge, road.s).h - at.heading)) > 0.9
        ? roadSurface(collision, graph, road.edge, at).y : collision.streetAt(at.x, at.z).y;
    this.vm.addVehicle(truck, y);
    if (at.tunnelId !== undefined) this.vm.restoreParkedBore(truck, at.tunnelId);
    return truck;
  }

  private pickTarget(g: RoadGraph): TowTarget | undefined {
    const quiet = (e: number) => ['residential', 'living_street'].includes(ROAD_CLASSES[g.d.ways.cls[g.d.edges.way[e]]]);
    const pool = this.parking.slotsNear(TOW_DEPOT.x, TOW_DEPOT.z, 500)
      .filter(s => distance2D(s, TOW_DEPOT) > 220 && !this.vm.vehicles.some(v => v.slot === keyOf(s)))
      .sort((a, b) => distance2D(a, TOW_DEPOT) - distance2D(b, TOW_DEPOT) || a.x - b.x || a.z - b.z);
    for (const s of pool.slice(0, 24)) {
      const n = g.nearest(s.x, s.z, 'car', 5, quiet);
      if (!n || n.dist < 2.7 || n.dist > 4.7) continue;
      const forward = 9.5;
      const ahead = { x: n.x + Math.sin(s.heading) * forward, z: n.z + Math.cos(s.heading) * forward };
      const a = g.nearest(ahead.x, ahead.z, 'car', 1, e => e === n.edge);
      if (!a || !aligned({ ...a, heading: s.heading }, s)) continue;
      const road = roadSurface(this.ctx.collision, g, a.edge, a);
      const car = this.ctx.collision.groundAt(s.x, s.z, road.y);
      // Vůz na svahu může být výš než kabina stojící o délku soupravy dál.
      if (road.water || car.water || Math.abs(car.y - road.y) > 1.8) continue;
      const to = g.routeXZ(TOW_DEPOT.x, TOW_DEPOT.z, a.x, a.z, 'car', 18);
      const back = g.routeXZ(a.x, a.z, TOW_DEPOT.x, TOW_DEPOT.z, 'car', 18);
      if (to && back && to.length < 1900 && back.length < 1900) return { ...s, approach: { x: a.x, z: a.z } };
    }
  }

  private accept(): void {
    const graph = this.graph();
    if (!graph || !this.truck || this.vm.current !== this.truck || this.mission || !stop(this.truck.speed)) return;
    if (this.jobs.refuseSecond(this)) return;
    const target = this.pickTarget(graph);
    if (!target) { this.ctx.hud.notify(t('tow.noOffer'), 'bad'); return; }
    this.target = target;
    this.targetKey = keyOf(target);
    this.mission = towMission(target);
    this.lastImpact = -10;
    this.mark();
    this.ctx.hud.notify(t('tow.driveToCar'), 'info', 8000);
  }

  private hideSlots(): void {
    const keys = this.lastKey ? [this.lastKey] : [];
    if (this.targetKey && (this.mission?.step === 1 || this.animation)) keys.push(this.targetKey);
    this.parking.setTowHidden(...keys);
  }

  private finish(message?: TKey): void {
    if (this.truck) this.truck.controlsLocked = false;
    this.mission = null;
    this.target = null;
    this.targetKey = undefined;
    this.pendingTruck = undefined;
    this.animation = null;
    this.hideSlots();
    this.maps.setMissionPoint(this.id, null);
    if (this.maps.waypoint === this.marker) this.maps.waypoint = null;
    this.marker = null;
    if (message) this.ctx.hud.notify(t(message), 'bad');
  }

  private begin(v: Vehicle): void {
    const s = this.target, m = this.mission;
    if (!s || !m || this.animation || this.vm.current !== v || !stop(v.speed)) return;
    const p = pose(v);
    if (m.step === 0 && !aligned(p, s) || m.step === 1 && distance2D(p, TOW_DEPOT) > deliveryZone.radius) return;
    const where = m.step === 0 ? s : { x: p.x + Math.sin(p.heading) * DROP_Z, z: p.z + Math.cos(p.heading) * DROP_Z };
    const g = this.ctx.collision.groundAt(where.x, where.z, v.pos.y);
    if (g.water || Math.abs(g.y - v.pos.y) > (m.step === 0 ? 2 : 1.15) || m.step === 1 &&
      (this.ctx.collision.inside(where.x, where.z, g.y + 0.5) || this.ctx.collision.resolve(where.x, where.z, 1.15, g.y + 0.3).hit)) {
      this.ctx.hud.notify(t('tow.noClearance'), 'bad');
      return;
    }
    // výchozí místo v osách posazeného vozu, ať zaparkované auto na začátku nakládky neposkočí
    const from = relative(p, where), start = this.pos.set(from.x, drawnSurface.at(where.x, where.z, g.y) - v.pos.y - v.tilt.dy, from.z).applyQuaternion(this.body.copy(v.tilt.q).invert());
    this.animation = { x: start.x, y: start.y, z: start.z, heading: m.step === 0 ? s.heading - p.heading : 0 };
    v.speed = 0;
    v.controlsLocked = true;
    this.hideSlots();
  }

  update(dt: number): void {
    if (!this.ctx.outdoors) { this.hide(); return; }
    const p = this.ctx.cityPos;
    if (this.truck && !this.vm.vehicles.includes(this.truck)) {
      this.truck = null;
      if (this.mission) this.finish('tow.lost');
    }
    if (!this.truck && distance2D(p, this.pendingTruck ?? TOW_DEPOT) < 140) {
      const at = this.pendingTruck ?? { ...TOW_DEPOT, heading: TOW_HEADING };
      if ((at.tunnelId === undefined || this.graph()) && this.ctx.world.isAreaLoaded(at.x, at.z, 24)) {
        this.truck = this.spawn(at);
        this.pendingTruck = undefined;
      }
    }
    const v = this.truck;
    if (!v) { this.draw(); return; }
    if (!this.mission && this.vm.current !== v && distance2D(p, v.pos) > 200) {
      this.vm.removeVehicle(v);
      this.truck = null;
      this.draw();
      return;
    }
    if (this.vm.current === v) {
      this.wheelRoll = rollWheel(this.wheelRoll, v.speed * dt, TOW_WHEEL_RADIUS);
      this.inCab(v, dt);
    }
    this.draw();
  }

  private inCab(v: Vehicle, dt: number): void {
    const p = pose(v), m = this.mission, s = this.target;
    const speed = Math.abs(v.speed);
    if (!m || !s) {
      if (stop(speed) && distance2D(p, TOW_DEPOT) < 18) this.prompt('tow.accept', () => this.accept());
    } else {
      const loss = this.lastSpeed - speed;
      const impact = m.step === 1 && !this.animation && loss > 4 && m.clock - this.lastImpact > 0.8;
      if (impact) this.lastImpact = m.clock;
      const next = MissionRunner.advance(m, {
        mode: MODE, dt, position: p, holding: !!this.animation,
        roughEvents: Number(impact), damage: impact ? Math.min(TOW_FEE - m.damage, 150) : 0,
      }, rateTow);
      this.mission = next;
      if (next.state === 'failed') this.finish('tow.timeout');
      else if (next.state === 'done') {
        this.lastSlot = { x: s.x, z: s.z };
        this.lastKey = keyOf(s);
        this.completed = Math.min(999999, this.completed + 1);
        this.finish();
        // U nuceného odtahu není spropitné. Městská sazba je základ, při poškození klesá.
        const { stars } = next.rating!;
        const pay = MissionRunner.payout(m, next);
        const label = t('tow.result', { stars: fmtNum(stars) });
        if (pay > 0) this.ctx.economy.earn(pay, label);
        else this.ctx.hud.notify(label);
      } else if (next.step !== m.step) {
        this.animation = null;
        v.controlsLocked = false;
        this.mark();
        this.ctx.hud.notify(t('tow.driveToDepot'), 'info', 8000);
      } else if (!this.animation && stop(speed)) {
        if (next.step === 0 && aligned(p, s)) this.prompt('tow.load', () => this.begin(v));
        else if (next.step === 0 && distance2D(p, s) < 19) this.prompt('tow.align', () => this.ctx.hud.notify(t('tow.driveToCar')));
        else if (next.step === 1 && distance2D(p, TOW_DEPOT) <= deliveryZone.radius) this.prompt('tow.unload', () => this.begin(v));
      }
    }
    this.lastSpeed = speed;
  }

  private prompt(key: TKey, action: () => void): void {
    this.ctx.offerInteraction({ key: 'KeyE', dist: 0, label: t(key), action });
  }

  private hide(): void {
    if (this.batch) { this.batch.mesh.visible = false; this.batch.glassMesh.visible = false; }
    this.cargo?.begin(); this.cargo?.end();
  }

  private draw(): void {
    const v = this.truck, cam = this.ctx.camera.position;
    this.lamps.mesh.visible = false;
    if (!v || v.pos.distanceToSquared(cam) > 180 ** 2) { this.hide(); return; }
    if (!this.batch) {
      const parts = ([0, 1] as const).flatMap(lod => {
        const chassis = towChassis(lod === 0), deck = towDeck(lod === 0);
        const painted = paintGeometry(chassis, true);
        const entries: [string, THREE.BufferGeometry][] = [[`chassis|${lod}`, painted], [`deck|${lod}`, paintGeometry(deck, false)]];
        if (!lod) entries.push(['kabina', clipFront(painted, WORK_CABS['cab-tow'].rear)]);
        chassis.dispose(); deck.dispose();
        return entries;
      });
      this.batch = new CarBatch('tow-cars', 3, true, parts, PASSENGER_BODIES.map(([body]) => body));
      for (const [, g] of parts) g.dispose();
      this.batch.mesh.castShadow = true;
      // Multi-draw fallback je připojený globálně k rendereru, materiál je shodný s dávkou osobních aut.
      this.ctx.scene.add(this.batch.mesh);
      this.ctx.scene.add(this.batch.glassMesh);
    }
    const b = this.batch, lod = v.pos.distanceToSquared(cam) < CAR_LOD0_DIST ** 2 ? 0 : 1;
    const m = this.mission;
    const progress = m && this.animation ? (m.step === 0 ? m.progress / TOW_LOAD : 1 - m.progress / TOW_UNLOAD) : 1;
    const load = this.animation ? winch(progress, this.animation) : null;
    b.begin();
    const shells = ultraCars();
    b.round = !!shells;
    shells?.work.registerTow(b);
    // dávka přežije i vypnuté Ultra: neuvolněný náklad by v ní po návratu zůstal stát
    if (shells !== this.shells) { this.cargo?.begin(); this.cargo?.end(); this.cargo = shells?.source() ?? null; this.shells = shells; }
    this.cargo?.begin();
    const driving = v === this.vm.current;
    const chassis = this.part(v, 0, 0, 0);
    b.addCustom(driving && this.vm.workCab ? 'kabina' : `chassis|${lod}`, lod, chassis, this.amber, this.wheelRoll, driving ? v.steerAngle : 0);
    if (driving && !this.ctx.rig.firstPerson) {
      this.lamps.mesh.matrix.copy(chassis);
      this.lamps.mesh.matrixWorldNeedsUpdate = true;
      this.lamps.mesh.visible = true;
      this.lamps.update(this.vm.dark() >= 0.3, v.braking, v.blink, v.speed < -0.05);
    }
    b.addCustom(`deck|${lod}`, lod, this.part(v, 0, BED_Y, load?.slide ?? 0, -(load?.tilt ?? 0)), this.amber);
    if (this.target && (load || m?.step === 1)) {
      const look = parkedLook(this.target.x, this.target.z);
      const at = this.part(v, load?.x ?? 0, load?.y ?? BED_Y, load?.z ?? CARGO_Z, load?.pitch, load?.heading), paint = this.cargoPaint.set(look.color);
      // Náklad není v provozu: kola neotáčí a vlastní světla nemá. V Ultra je to stejné auto, jaké stálo u chodníku.
      if (!this.cargo?.add(look.body, at, paint, v.pos.distanceToSquared(cam), parkedPlate(this.target.x, this.target.z))) b.add(look.body, lod, at, paint, 0, 0);
    }
    b.end();
    this.cargo?.end();
  }

  private part(v: Vehicle, x: number, y: number, z: number, pitch = 0, yaw = 0): THREE.Matrix4 {
    // podvozek, plošina i náklad leží v rovině posazeného vozu, stejně jako kabina s řidičem
    this.body.setFromEuler(this.rotation.set(0, v.heading, 0)).multiply(v.tilt.q);
    this.pos.set(x, y, z).applyQuaternion(this.body).add(v.pos); this.pos.y += v.tilt.dy;
    this.quat.setFromEuler(this.rotation.set(pitch, yaw, 0, 'YXZ')).premultiply(this.body);
    return this.matrix.compose(this.pos, this.quat, this.scale);
  }
}
