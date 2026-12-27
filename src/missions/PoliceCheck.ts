import type { GameCtx } from '../core/ctx';
import { fmtDist, t, type TKey } from '../i18n';
import { formatKc } from '../core/util';
import type { Ped, Pedestrians } from '../city/Pedestrians';
import type { SceneSpot } from '../city/sceneWatch';
import { STATE } from '../people/rig';
import type { Traffic } from '../roads/Traffic';
import type { RoadMissions } from './RoadMissions';
import type { Transit } from '../transit/Transit';
import { angleDelta, MOVING, PARK } from '../roads/trafficLogic';
import type { AiCar } from '../roads/trafficStore';
import type { Maps } from '../ui/Maps';
import { Vehicle, type VehicleManager } from '../vehicles/Vehicles';
import { slotKey } from '../vehicles/StreetParking';
import type { Waypoint } from '../activities/Activities';
import { DispatchRadio } from './radio';
import {
  canContactSearchPerson, chooseSearchPerson, describePerson, matchesDescription, type PolicePersonDescription,
} from './policeSearchLogic';
import { advancePursuit, newPursuitState, PURSUIT, pursuitDirection, pursuitWasSafe, safePursuitGap, type PursuitDirection, type PursuitEnd, type PursuitState } from './pursuitLogic';
import { PoliceIntersection } from './PoliceIntersection';
import { PoliceAccident } from './PoliceAccident';
import type { PeopleRenderer } from '../people/PeopleRenderer';
import type { RoadGraph } from '../roads/RoadGraph';
import { addImpact, cleanDrive, settleRating } from './rating';
import { careerRank, policeSearchUnlocked } from './career';
import { CHECK_CASES, judgeCheck, MAX_PAID_SECONDS, POLICE_HOURLY_RATE, policePay, roadsideCheck, type CheckDecision, type RoadsideCheck } from './roadsideCheck';
import { wageLine } from '../activities/wage';
import type { OrderPanel, ServiceJob } from './RoadMissions';
import type { DutyHost, DutySlot, ServiceDuty } from './ServiceDuty';

const SEARCH_OWNER = 'police-search';
const PURSUIT_OWNER = 'police-pursuit';
const PATROL_CAR_OWNER = 'police-patrol-car';

const CHECK_STEPS = ['docs', 'test', 'release'] as const;
type CheckStage = typeof CHECK_STEPS[number];

interface ActivePursuit {
  target: AiCar;
  state: PursuitState;
  direction: PursuitDirection;
  backupRequested: boolean;
  backupJoined: boolean;
  impact: boolean;
  markerX: number;
  markerZ: number;
}

/** Police patrol, roadside checks, person enquiries and road-graph pursuits. */
export class PoliceCheck implements ServiceJob, DutyHost {
  /** Placená služba v Real life; bez ní hlídka začíná a končí v telefonu a platí se za úkon. */
  service: Pick<ServiceDuty, 'available' | 'callFinished' | 'statusOf' | 'ending' | 'finish'> | null = null;
  /** hlídka začala na služebně a platí se celá její doba */
  private paid = false;
  /** v minulém snímku běžel úkon; `solved` = skončil vyřešením */
  private working = false;
  private solved = false;
  private duty = false;
  private target: AiCar | null = null;
  private stage: CheckStage = 'docs';
  private search: { target: Ped; description: PolicePersonDescription; lastSeen: { x: number; z: number } } | null = null;
  private pursuit: ActivePursuit | null = null;
  private chase: { spots: SceneSpot[]; close: () => void } | null = null;
  private patrolVehicle: Vehicle | null = null;
  private patrolWaypoint: Waypoint | null = null;
  private searchSequence = 0;
  private readonly radio: DispatchRadio;
  private readonly intersection: PoliceIntersection;
  readonly accident: PoliceAccident;

  readonly kind = 'police';
  private check: RoadsideCheck | null = null;
  private checkSequence = 0;
  private mistakes = 0;
  private loss = cleanDrive();

  private resetTask(): void {
    this.loss = cleanDrive();
    this.mistakes = this.taskSeconds = 0;
  }
  /** sekundy práce na běžícím úkonu; podle nich se vyplácí služební příjem */
  private taskSeconds = 0;

  get dutyVehicle(): Vehicle | null { return this.duty ? this.patrolVehicle : null; }
  get isActive(): boolean { return this.duty; }
  /** Hlídka bez rozdělaného úkonu; po těžkém pádu smí přijet záchranka. */
  get idle(): boolean { return this.duty && !this.target && !this.search && !this.pursuit && !this.intersection.busy && !this.accident.busy; }
  get active(): boolean { return this.duty; }
  get title(): string { return t('police.title'); }
  get onCall(): boolean { return this.duty && !this.idle; }
  get aboard(): boolean { return this.paid && !!this.patrolVehicle && this.fleet.current === this.patrolVehicle; }

  /** Nástup na služebně: hlídkový vůz stojí u ní. */
  begin(slot: DutySlot): boolean {
    if (this.duty || this.patrolVehicle) return false;
    this.startPatrol({ ...slot, slot: undefined });
    this.paid = true;
    this.ctx.player.avatar.setDuty('police');
    return true;
  }

  /** Doložený údaj o četnosti událostí chybí, úkony si proto hlídka vybírá sama. */
  dispatch(): boolean { return false; }

  end(): boolean {
    if (this.onCall || this.aboard) return false;
    if (this.paid) { this.endDuty(); this.ctx.player.avatar.setDuty(null); }
    return true;
  }

  /** Konec úkonu ohlásí službě; zrušený úkon ji neukončí, hlídka si ho vybrala sama. */
  private reportWork(): void {
    const working = this.onCall;
    if (this.paid && this.working && !working) this.service?.callFinished('police', this.solved ? 'done' : 'cancelled', true);
    if (!working) this.solved = false;
    this.working = working;
  }
  get step(): number { return CHECK_STEPS.indexOf(this.stage); }

  /** Další kontrola pro testy s pevným semínkem. */
  seedNext(seed: number): void { this.checkSequence = seed - 1; }

  constructor(private ctx: GameCtx, private traffic: Traffic, private peds: Pedestrians, private maps: Maps, transit: Transit,
    private jobs: RoadMissions, private fleet: VehicleManager, people: PeopleRenderer, graph: () => RoadGraph | null) {
    this.radio = new DispatchRadio(ctx);
    this.intersection = new PoliceIntersection(ctx, traffic, transit, peds, maps, (stars, seconds) => this.settle(stars, seconds));
    this.accident = new PoliceAccident(ctx, traffic, peds, people, maps, fleet, graph, this.radio, () => this.patrolVehicle,
      stars => { const result = this.settle(stars); this.restorePatrolMarker(); return result; });
    fleet.onImpact.push((v, speed, property, impact) => {
      if (!this.onCall || v !== this.patrolVehicle || v !== fleet.current || Math.abs(impact?.speedBefore ?? v.speed) <= MOVING) return;
      addImpact(this.loss, speed, property);
      if (this.pursuit) this.pursuit.impact = true;
    });
    fleet.onExitAttempt.push(v => {
      if (!this.pursuit || v !== this.patrolVehicle || this.pursuit.target.park === PARK.stopped) return true;
      ctx.hud.notify(t('police.pursuit.exit'));
      return false;
    });
    fleet.onExit.push(v => {
      if (v === this.patrolVehicle && !this.duty && !this.pursuit) this.removePatrolVehicle();
    });
  }

  menu(onClose?: (dismissed: boolean) => void): void {
    if (!this.duty && this.service?.available) { this.ctx.hud.dialog(t('police.title'), t('police.atStation'), [], onClose); return; }
    if (!this.duty && !this.ctx.canTravel) { this.ctx.hud.notify(t('police.foot')); return; }
    if (!this.duty && this.maps.missionPoint) { this.ctx.hud.notify(t('police.search.busy')); return; }
    const options = this.duty ? [
      ...(this.pursuit ? [
        ...(!this.pursuit.backupRequested ? [{
          label: t('police.pursuit.backup'), action: () => this.requestBackup(this.pursuit!),
        }] : []),
        { label: t('police.pursuit.cancel'), action: () => this.cancelPursuit() },
      ] : this.target || this.search || this.intersection.busy || this.accident.busy ? [{
        label: t('police.case.cancel'),
        action: () => { this.clear(); this.ctx.hud.notify(t('police.case.cancelled')); },
      }] : [
        { label: t('police.pursuit.offer'), action: () => this.beginPursuit() },
        policeSearchUnlocked(careerRank(this.jobs.ratings.police))
          ? { label: t('police.search.offer'), action: () => this.beginSearch() }
          : { label: t('police.search.locked'), action: () => this.ctx.hud.notify(t('police.search.lockedHint')) },
        { label: t('police.intersection.offer'), action: () => this.beginIntersection() },
        { label: t('police.accident.offer'), action: () => this.beginAccident() },
      ]),
      ...(this.paid ? this.service && !this.service.ending ? [{ label: t('duty.finish'), action: () => this.service!.finish() }] : [] : [{ label: t('police.end'), action: () => this.endDuty() }]),
    ] : [{ label: t('police.start'), action: () => this.beginDuty() }];
    this.ctx.hud.dialog(t('police.title'), this.paid ? `${t('police.brief.paid')}<br><br>${this.service?.statusOf('police') ?? ''}` : t(this.duty ? 'police.brief.on' : 'police.brief'), options, onClose);
  }

  private clear(): void {
    this.intersection.cancel();
    this.accident.clear();
    if (this.pursuit) this.traffic.releasePursuit(this.pursuit.target);
    this.pursuit = null;
    this.unwatchChase();
    this.maps.setMissionPoint(PURSUIT_OWNER, null);
    if (this.target) this.traffic.releaseInspection(this.target);
    this.target = null;
    this.check = null;
    this.resetTask();
    this.stage = 'docs';
    this.clearSearch();
    this.restorePatrolMarker();
  }

  private beginDuty(): void {
    if (!this.ctx.canTravel || !this.ctx.outdoors) { this.ctx.hud.notify(t('police.foot')); return; }
    if (this.jobs.refuseSecond(this)) return;
    const spot = this.fleet.deliverySpot();
    this.clear();
    // Bez volného stání v okolí (pěší zóna) slouží hlídka pěšky.
    if (!spot) { this.duty = true; this.ctx.hud.notify(t('police.vehicle.missing'), 'info', 6500); return; }
    this.startPatrol(spot);
  }

  private startPatrol(spot: DutySlot & { slot?: string }): void {
    this.clear();
    const car = new Vehicle('police', spot.x, spot.z, spot.h, '#ffffff', true);
    car.paid = true;
    car.slot = spot.slot ?? slotKey(spot.x, spot.z);
    this.fleet.addVehicle(car, spot.y);
    this.patrolVehicle = car;
    this.duty = true;
    this.patrolWaypoint = { x: spot.x, z: spot.z, label: t('police.vehicle'), keep: true };
    this.maps.setMissionPoint(PATROL_CAR_OWNER, this.patrolWaypoint);
    this.ctx.hud.notify(t('police.vehicle.spawned'), 'info', 6500);
  }

  private endDuty(): void {
    this.clear();
    this.duty = this.paid = this.working = this.solved = false;
    this.maps.setMissionPoint(PATROL_CAR_OWNER, null);
    this.patrolWaypoint = null;
    this.removePatrolVehicle();
  }

  private removePatrolVehicle(): void {
    const car = this.patrolVehicle;
    if (!car || this.fleet.current === car) return;
    this.fleet.removeVehicle(car);
    this.patrolVehicle = null;
  }

  private cancelPursuit(): void {
    const pursuit = this.pursuit;
    if (!pursuit) return;
    this.traffic.releasePursuit(pursuit.target);
    this.maps.setMissionPoint(PURSUIT_OWNER, null);
    this.pursuit = null;
    this.unwatchChase();
    this.resetTask();
    this.ctx.hud.notify(t('police.pursuit.cancel'));
  }


  private directionLabel(d: PursuitDirection): string {
    return t(`police.pursuit.direction.${d}` as TKey);
  }

  private beginPursuit(): void {
    const patrol = this.fleet.current;
    if (!this.duty || !patrol || patrol !== this.patrolVehicle || patrol.kind !== 'police' || !this.ctx.outdoors) {
      this.ctx.hud.notify(t('police.pursuit.needCar')); return;
    }
    if (this.maps.missionPoint && !this.pursuit) { this.ctx.hud.notify(t('police.search.busy')); return; }
    const fx = Math.sin(patrol.heading), fz = Math.cos(patrol.heading);
    let target: AiCar | null = null, best: number = PURSUIT.sightRange;
    for (const car of this.traffic.cars) {
      if (car.izs || car.park !== PARK.none || car.pursuit) continue;
      const dx = car.x - patrol.pos.x, dz = car.z - patrol.pos.z;
      const distance = Math.hypot(dx, dz), ahead = dx * fx + dz * fz;
      if (ahead < 5 || distance > best) continue;
      target = car; best = distance;
    }
    if (!target || !this.traffic.beginPursuit(target)) { this.ctx.hud.notify(t('police.pursuit.none')); return; }
    this.target = null;
    this.stage = 'docs';
    this.resetTask();
    const direction = pursuitDirection(target.h);
    this.pursuit = { target, state: newPursuitState(), direction, backupRequested: false, backupJoined: false,
      impact: false, markerX: target.x, markerZ: target.z };
    patrol.beacons = true;
    patrol.siren = true;
    this.maps.setMissionPoint(PATROL_CAR_OWNER, null);
    this.patrolWaypoint = null;
    this.watchChase(target, patrol);
    this.setPursuitMarker(target);
    this.radio.send(() => t('police.pursuit.report', { direction: this.directionLabel(direction) }));
  }

  /** Kolemjdoucí se ohlížejí za ujíždějícím autem i za hlídkou a uhnou z vozovky. */
  private watchChase(target: AiCar, patrol: Vehicle): void {
    this.unwatchChase();
    const spots = [target, patrol.pos].map((at): SceneSpot => ({ x: at.x, y: at.y, z: at.z, radius: 0, reach: 30, passing: true, focus: { x: at.x, y: at.y + 1, z: at.z } }));
    const close = spots.map((s) => this.peds.watchScene(s));
    this.chase = { spots, close: () => { for (const c of close) c(); } };
  }

  private moveChase(target: AiCar, patrol: Vehicle): void {
    this.chase?.spots.forEach((s, i) => {
      const at = i ? patrol.pos : target;
      s.x = s.focus!.x = at.x; s.y = at.y; s.focus!.y = at.y + 1; s.z = s.focus!.z = at.z;
    });
  }

  private unwatchChase(): void { this.chase?.close(); this.chase = null; }

  private setPursuitMarker(target: AiCar): void {
    this.maps.setMissionPoint(PURSUIT_OWNER, { x: target.x, z: target.z, label: t('police.pursuit.offer'), keep: true });
  }

  private requestBackup(pursuit: ActivePursuit): void {
    if (this.pursuit !== pursuit || !this.traffic.requestPursuitBackup(pursuit.target)) return;
    pursuit.backupRequested = true;
    this.radio.send(() => t('police.pursuit.backupSent'));
  }

  private requestPursuitStop(pursuit: ActivePursuit): void {
    const patrol = this.fleet.current, target = pursuit.target;
    if (this.pursuit !== pursuit || !patrol || !patrol.siren || !patrol.beacons || !this.traffic.requestPursuitStop(target)) {
      this.ctx.hud.notify(t('police.pursuit.stopUnsafe')); return;
    }
    this.radio.send(() => t('police.pursuit.stopSent'));
  }

  private updatePursuit(dt: number): void {
    const pursuit = this.pursuit;
    if (!pursuit) return;
    const patrol = this.fleet.current, target = pursuit.target;
    if (!patrol || patrol !== this.patrolVehicle || patrol.kind !== 'police' || !this.ctx.outdoors) {
      this.endPursuit('risk'); return;
    }
    this.moveChase(target, patrol);
    const live = this.traffic.cars.includes(target);
    const dx = target.x - patrol.pos.x, dz = target.z - patrol.pos.z;
    const distance = Math.hypot(dx, dz);
    const ahead = dx * Math.sin(patrol.heading) + dz * Math.cos(patrol.heading);
    const aligned = Math.abs(angleDelta(patrol.heading, target.h)) < 0.8;
    const inSight = live && distance <= PURSUIT.sightRange &&
      this.ctx.collision.rayDistance(patrol.pos.x, patrol.pos.z, target.x, target.z, (patrol.pos.y + target.y) / 2 + 1.2) >= distance - 1.5;
    const visible = live && (inSight || pursuit.backupJoined);
    const gap = safePursuitGap(Math.max(0, patrol.speed));
    const following = inSight && aligned && ahead > 0 && distance >= gap && distance <= PURSUIT.stopRange && patrol.speed > 2;
    const unsafe = inSight && aligned && ahead > 0 && distance < gap && patrol.speed > 2.5 && target.park === PARK.none;
    pursuit.state = advancePursuit(pursuit.state, {
      dt, visible, safelyFollowing: following, unsafe,
      targetStopped: live && target.park === PARK.stopped, impact: pursuit.impact,
    });
    // Jedna souvislá sekunda, nejvýš jednou i po opakovaném přiblížení.
    if (pursuit.state.unsafe >= 1) this.loss.roughEvents = 1;
    pursuit.impact = false;
    if (visible && live) {
      const direction = pursuitDirection(target.h);
      if (direction !== pursuit.direction) {
        pursuit.direction = direction;
        this.radio.send(() => t('police.pursuit.direction', { direction: this.directionLabel(direction) }));
      }
      if (Math.hypot(target.x - pursuit.markerX, target.z - pursuit.markerZ) >= 12) {
        pursuit.markerX = target.x; pursuit.markerZ = target.z;
        this.setPursuitMarker(target);
      }
    }
    if (pursuit.backupRequested && !pursuit.backupJoined && target.park === PARK.approach) {
      pursuit.backupJoined = true;
      this.radio.send(() => t('police.pursuit.backupJoined'));
    }
    if (!this.ctx.input.uiOpen && live && target.park === PARK.none && patrol.siren && patrol.beacons &&
      inSight && aligned && ahead > 0 && distance >= gap && distance <= PURSUIT.stopRange) {
      this.ctx.offerInteraction({ key: 'KeyE', dist: distance, label: t('police.pursuit.stop'),
        action: () => this.requestPursuitStop(pursuit) });
    }
    if (pursuit.state.end) this.endPursuit(pursuit.state.end);
  }

  private endPursuit(reason: PursuitEnd): void {
    const pursuit = this.pursuit;
    if (!pursuit) return;
    this.traffic.releasePursuit(pursuit.target, reason === 'stopped');
    this.maps.setMissionPoint(PURSUIT_OWNER, null);
    this.pursuit = null;
    this.unwatchChase();
    if (reason === 'stopped') {
      this.target = pursuit.target;
      // Kdo ujížděl, měl důvod: chybí mu oprávnění, nebo pil.
      const serious = CHECK_CASES.filter(c => c.stopsDriver);
      this.check = { kind: serious[++this.checkSequence % serious.length], fine: 0 };
      this.stage = 'docs';
      this.maps.setMissionPoint(PURSUIT_OWNER, { x: pursuit.target.x, z: pursuit.target.z,
        label: t('police.pursuit.identity'), keep: true });
      this.ctx.hud.notify(t(pursuitWasSafe(pursuit.state) ? 'police.pursuit.safe' : 'police.pursuit.review'),
        pursuitWasSafe(pursuit.state) ? 'good' : 'info', 5500);
      this.ctx.hud.notify(t('police.pursuit.stopped'), 'good', 7000);
      return;
    }
    this.target = null;
    const result = reason === 'risk' ? this.settle(5, this.taskSeconds, true) : '';
    if (reason === 'lost') {
      this.payTime(this.taskSeconds);
      this.resetTask();
    }
    this.ctx.hud.notify(t(`police.pursuit.${reason}` as TKey) + result, reason === 'risk' ? 'bad' : 'info', 7000);
  }

  private clearSearch(): void {
    const search = this.search;
    if (!search) return;
    search.target.missionHold = false;
    this.peds.releaseFavour(search.target, false);
    this.resetTask();
    this.search = null;
    this.maps.setMissionPoint(SEARCH_OWNER, null);
    this.restorePatrolMarker();
  }

  private description(d: PolicePersonDescription): string {
    const person = t(`police.search.person.${d.age}.${d.gender}` as TKey);
    const hairStyle = t(`police.search.hair.${d.hair}` as TKey);
    const hair = d.hairColour === null ? hairStyle : t('police.search.hair.coloured', {
      style: hairStyle, colour: t(`police.search.colour.${d.hairColour}` as TKey),
    });
    const bottom = t('police.search.garment', {
      garment: t(`police.search.bottom.${d.bottom}` as TKey), colour: t(`police.search.colour.${d.bottomColour}` as TKey),
    });
    const upper = d.top === null || d.topColour === null ? null : t('police.search.garment', {
      garment: t(`police.search.top.${d.top}` as TKey), colour: t(`police.search.colour.${d.topColour}` as TKey),
    });
    const clothes = upper === null ? bottom : t('police.search.outfit', { upper, lower: bottom });
    return t('police.search.description', { person, hair, clothes });
  }

  private beginSearch(): void {
    if (!this.duty || !this.ctx.canTravel || this.search || this.target) return;
    if (!policeSearchUnlocked(careerRank(this.jobs.ratings.police))) {
      this.ctx.hud.notify(t('police.search.lockedHint'));
      return;
    }
    if (this.maps.missionPoint && this.maps.missionPoint !== this.patrolWaypoint) { this.ctx.hud.notify(t('police.search.busy')); return; }
    if (this.patrolWaypoint) this.maps.setMissionPoint(PATROL_CAR_OWNER, null);
    const p = this.ctx.player.pos;
    const candidate = chooseSearchPerson(this.peds.list, p, (Math.floor(this.ctx.time.abs) ^ ++this.searchSequence) >>> 0);
    if (!candidate) { this.ctx.hud.notify(t('police.search.none')); return; }
    const profile = describePerson(candidate.look);
    this.resetTask();
    const search = this.search = { target: candidate, description: profile, lastSeen: { x: candidate.x, z: candidate.z } };
    candidate.missionHold = true;
    candidate.favourStep = () => {
      candidate.vx = candidate.vz = 0;
      candidate.state = STATE.WAIT;
      const dx = this.ctx.player.pos.x - candidate.x, dz = this.ctx.player.pos.z - candidate.z;
      if (Math.hypot(dx, dz) < 18) candidate.h = Math.atan2(dx, dz);
    };
    candidate.state = STATE.WAIT;
    const owner = this;
    this.maps.setMissionPoint(SEARCH_OWNER, {
      x: search.lastSeen.x, z: search.lastSeen.z, keep: true,
      get label() { return t('police.search.lastSeen', { description: owner.description(search.description) }); },
    });
    this.radio.send(() => t('police.search.dispatch', { description: this.description(profile) }));
  }

  private beginIntersection(): void {
    if (!this.duty || this.search || this.target || this.pursuit) return;
    if (this.maps.missionPoint && this.maps.missionPoint !== this.patrolWaypoint) { this.ctx.hud.notify(t('police.search.busy')); return; }
    if (this.patrolWaypoint) this.maps.setMissionPoint(PATROL_CAR_OWNER, null);
    this.resetTask();
    this.intersection.dispatch();
    this.restorePatrolMarker();
  }

  private beginAccident(): void {
    if (!this.duty || this.search || this.target || this.pursuit || this.intersection.busy) return;
    if (this.maps.missionPoint && this.maps.missionPoint !== this.patrolWaypoint) { this.ctx.hud.notify(t('police.search.busy')); return; }
    if (this.patrolWaypoint) this.maps.setMissionPoint(PATROL_CAR_OWNER, null);
    this.resetTask();
    if (!this.accident.dispatch()) { this.restorePatrolMarker(); this.ctx.hud.notify(t('police.accident.none')); }
  }

  /** Between tasks the map points back to the parked patrol car. */
  private restorePatrolMarker(): void {
    if (this.duty && this.patrolWaypoint && this.fleet.current !== this.patrolVehicle && !this.maps.missionPoint)
      this.maps.setMissionPoint(PATROL_CAR_OWNER, this.patrolWaypoint);
  }

  private contact(search: NonNullable<PoliceCheck['search']>): void {
    const p = search.target;
    if (this.search !== search || !this.ctx.canTravel || !this.peds.list.includes(p) || !canContactSearchPerson(this.distance(p))) return;
    const description = this.description(search.description);
    this.ctx.hud.dialog(t('police.title'), t('police.search.dialog', { description }), [{
      label: t('police.search.resolve'),
      action: () => {
        if (this.search !== search || !this.peds.list.includes(p) || !matchesDescription(search.description, p.look)) return;
        const result = this.settle(5);
        this.clearSearch();
        this.ctx.hud.notify(t('police.search.done') + result, 'good', 5500);
      },
    }]);
  }

  private distance(c: { x: number; y: number; z: number }): number {
    const p = this.ctx.player.pos;
    return Math.hypot(p.x - c.x, p.y - c.y, p.z - c.z);
  }

  update(dt = 0): void {
    this.reportWork();
    if (!this.duty) { this.accident.sweep(); return; }
    // O potopený hlídkový vůz policista přijde a služba skončí jako u hasičů a záchranky.
    if (this.paid && this.idle && this.patrolVehicle && !this.patrolVehicle.model.root.parent) this.service?.callFinished('police', 'cancelled', false);
    if (this.target || this.search || this.pursuit) this.taskSeconds += this.ctx.time.step; // mzda běží podle hodin
    if (this.patrolVehicle && this.fleet.current === this.patrolVehicle) {
      this.maps.setMissionPoint(PATROL_CAR_OWNER, null);
      this.patrolWaypoint = null;
    }
    if (this.pursuit) { this.updatePursuit(dt); return; }
    const accident = this.accident.busy;
    if (accident) this.taskSeconds += this.ctx.time.step;
    this.accident.update(dt);
    if (accident) return;
    if (this.intersection.busy) {
      this.intersection.update(dt);
      if (!this.intersection.busy) this.restorePatrolMarker();
      return;
    }
    const search = this.search;
    if (search) {
      if (!this.ctx.canTravel || !this.peds.list.includes(search.target)) {
        this.clearSearch();
        this.ctx.hud.notify(t('police.search.lost'));
        return;
      }
      if (this.ctx.input.uiOpen) return;
      const dist = this.distance(search.target);
      if (canContactSearchPerson(dist)) this.ctx.offerInteraction({
        key: 'KeyE', dist, label: t('police.search.contact'), action: () => this.contact(search),
      });
      return;
    }
    const c = this.target;
    if (c && (!this.ctx.outdoors || !this.traffic.cars.includes(c) || (c.park !== PARK.stopped && this.distance(c) > 160) ||
        (c.park !== PARK.approach && c.park !== PARK.stopped) || (c.park === PARK.approach && !this.ctx.canTravel))) {
      this.clear();
      this.ctx.hud.notify(t('police.lost'));
      return;
    }
    if (!this.ctx.canTravel || this.ctx.input.uiOpen) return;
    if (c) {
      const dist = this.distance(c);
      if (c.park === PARK.stopped && dist < 5) this.ctx.offerInteraction({
        key: 'KeyE', dist, label: t('police.speak'), action: () => this.dialog(c),
      });
      return;
    }
    let nearest: AiCar | undefined, dist = 28;
    for (const car of this.traffic.cars) {
      if (car.izs || car.park !== PARK.none || car.lane !== 0 || car.laneT < 1) continue;
      const d = this.distance(car);
      if (d < dist) { nearest = car; dist = d; }
    }
    const candidate = nearest;
    if (candidate) this.ctx.offerInteraction({ key: 'KeyE', dist, label: t('police.signal'), action: () => {
      if (!this.traffic.signalInspection(candidate)) { this.ctx.hud.notify(t('police.unsafe')); return; }
      this.target = candidate;
      this.check = roadsideCheck(++this.checkSequence);
      this.resetTask();
      const seen = this.check.kind.stage === 'seen' ? this.check.kind.finding : null;
      this.ctx.hud.notify(seen ? t('police.waitSeen', { finding: t(seen) }) : t('police.wait'), 'info', 6000);
    } });
  }

  /** Služební příjem za odpracovaný čas úkonu, bez pokut. */
  private payTime(seconds: number): number {
    // Ve službě se platí celý její čas najednou, ne jednotlivé úkony.
    const pay = this.paid ? 0 : policePay(seconds), wage = wageLine(Math.min(seconds, MAX_PAID_SECONDS), POLICE_HOURLY_RATE, pay);
    if (pay > 0) this.ctx.economy.earn(pay, `${t('police.title')} · ${wage}`);
    return pay;
  }

  private settle(stars: number, seconds = this.taskSeconds, cancelled = false): string {
    const pay = this.payTime(seconds);
    const rating = settleRating({ stars, pay, protectedPay: pay, tip: 0, cancelled: cancelled || undefined }, this.loss);
    this.solved = !cancelled;
    this.jobs.record('police', rating);
    const key = this.loss.impacts ? 'police.rating.impact' : this.loss.roughEvents ? 'police.rating.gap'
      : stars < 5 ? 'police.rating.procedure' : 'police.rating.clean';
    this.resetTask();
    return ' ' + t(key, { stars: rating.stars });
  }

  private dialog(c: AiCar): void {
    if (this.target !== c || c.park !== PARK.stopped || !this.ctx.canTravel || this.distance(c) >= 5) return;
    const check = this.check ??= roadsideCheck(++this.checkSequence), finding = check.kind.finding;
    const seen = check.kind.stage === 'seen' && finding ? `<p>${t('police.seen', { finding: t(finding) })}</p>` : '';
    if (this.stage !== 'release') {
      const docs = this.stage === 'docs';
      const records = check.kind.stage === 'records' && finding ? t(finding) : t('police.valid');
      this.ctx.hud.dialog(t('police.title'), docs ? `<p>${t('police.greeting')}</p>${seen}` : `<p>${records}</p>`, [{
        label: t(docs ? 'police.docs' : 'police.test'),
        action: () => {
          if (this.target !== c) return;
          this.stage = docs ? 'test' : 'release';
          this.dialog(c);
        },
      }]);
      return;
    }
    const breath = check.kind.stage === 'breath' && finding ? t(finding) : t('police.negative');
    const summary = finding && check.kind.stage !== 'breath' ? `<p>${t('police.seen', { finding: t(finding) })}</p>` : '';
    const decide = (decision: CheckDecision) => () => this.decide(c, check, decision);
    this.ctx.hud.dialog(t('police.title'), `<p>${breath}</p>${summary}<p>${t('police.decide')}</p>`, [
      { label: t('police.release'), action: decide('release') },
      { label: t('police.warn'), action: decide('warn') },
      { label: t('police.fine'), action: decide('fine') },
      { label: t('police.report'), action: decide('report') },
    ]);
  }

  private decide(c: AiCar, check: RoadsideCheck, decision: CheckDecision): void {
    if (this.target !== c) return;
    const verdict = judgeCheck(check.kind, decision);
    if (verdict !== 'right') {
      this.mistakes++;
      this.ctx.hud.notify(t(verdict === 'noGrounds' ? (check.kind.finding ? 'police.tooMuch' : 'police.noOffence')
        : verdict === 'notOnSpot' ? 'police.notOnSpot' : 'police.tooMild'));
      this.dialog(c);
      return;
    }
    const result = this.settle(Math.max(3, 5 - this.mistakes));
    this.clear();
    this.ctx.hud.notify((decision === 'fine' ? t('police.done.fine', { fine: formatKc(check.fine) })
      : t(decision === 'warn' ? 'police.done.warn' : decision === 'report' ? 'police.done.report' : 'police.done')) + result, 'good', 7000);
  }

  panel(): OrderPanel | null {
    if (this.accident.busy) return this.accident.panel();
    const target = this.target ?? this.search?.target ?? null;
    if (!target) return null;
    const p = this.ctx.player.pos;
    return { title: this.title, hold: null, holdKey: '',
      step: t(this.search ? 'police.search.contact' : this.target!.park === PARK.stopped ? 'police.speak' : 'police.wait'),
      details: fmtDist(Math.hypot(target.x - p.x, target.z - p.z)) };
  }
}
