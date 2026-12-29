import * as THREE from 'three';
import type { GameCtx } from '../core/ctx';
import { clamp, formatKc } from '../core/util';
import { fmtNum, t } from '../i18n';
import { vehicleExit } from '../vehicles/vehicleExit';
import { helpKeys } from '../ui/keyLabels';
import { PeopleGroup, type PlacedPerson } from '../people/PlacePeople';
import { STATE } from '../people/rig';
import { wageLine } from '../activities/wage';
import { FUNICULAR_HOURLY, funicularPay, paidSeconds } from './driverJobLogic';
import { fmtTime } from './schedule';
import type { Car, Line, Transit } from './Transit';
import { platformSide } from './funicularPlatforms';
import { funicularBay } from './models';
import {
  funicularIntervalScore, funicularPassengerExchange, funicularPassingOffset, funicularService,
  funicularHeadway, funicularSmoothnessScore, nextFunicularDeparture, FUNICULAR_MAX_SPEED,
  FUNICULAR_ROUTE_METRES,
  funicularCentre,
  funicularDutyFront,
  funicularCabFace, funicularCabView,
} from './funicularDutyLogic';

const OFFER_RANGE = 24;
const CAR_HALF = 6;
const ACCELERATION = 0.55;
const BRAKING = 0.75;
const MAX_SAFE_DECELERATION = 1.4;
const DOOR_SECONDS = 4;

type Direction = 'up' | 'down';
type Phase = 'doors' | 'closing' | 'signal' | 'ready' | 'moving';
interface Shift {
  car: Car;
  counter: Car;
  direction: Direction;
  phase: Phase;
  /** vzdálenost od aktuální konečné, 0–(trasa−12 m) */
  progress: number;
  speed: number;
  station: string;
  doorsOpen: boolean;
  doorSeconds: number;
  stopKind: 'terminal' | 'intermediate';
  stopTarget: number;
  stops: number;
  intervalScores: number[];
  smoothEvents: number;
  acceleration: number;
  missedStops: number;
  completedLegs: number;
  /** odpracovaný čas a doba, která se platí: za každou dokončenou jízdu jeden interval i s čekáním ve stanici (s) */
  worked: number;
  credited: number;
  passengers: number;
  alighted: number;
  boarded: number;
  counterPassengers: number;
  plannedDeparture: number | null;
  lastDeparture: number | null;
  age: number;
}

/** Obsluha vozů lanovky: dveře, odbavení, signalizace, rozjezd, Nebozízek a intervaly DPP. */
export class FunicularDuty {
  shift: Shift | null = null;
  last: { legs: number; stops: number; smoothness: number; interval: number; pay: number } | null = null;
  private readonly up: Line | undefined;
  private readonly down: Line | undefined;
  private readonly cameraTarget = new THREE.Vector3();
  private readonly passengerFigures = new Set<PlacedPerson>();
  private passengerSeed = 74091;

  constructor(private ctx: GameCtx, private transit: Transit, private passengers: PeopleGroup, private busy: () => boolean) {
    this.up = transit.lines.find(l => l.route.mode === 'funicular' && l.variant.stops[0]?.name === 'Újezd'
      && l.variant.stops.some(s => s.name === 'Nebozízek'));
    this.down = transit.lines.find(l => l.route.mode === 'funicular' && l.variant.stops[0]?.name === 'Petřín'
      && l.variant.stops.at(-1)?.name === 'Újezd');
  }

  get active(): boolean { return this.shift !== null; }

  update(dt: number, work = dt): void {
    const sh = this.shift;
    if (!sh) { this.offer(); return; }
    if (!this.ctx.outdoors || this.ctx.player.mode !== 'transit' || this.transit.workingFunicular?.[0] !== sh.car) {
      this.end(false);
      return;
    }
    sh.age += dt;
    sh.worked += work;
    this.transit.updateFunicularDoors(sh.car, dt);
    this.transit.updateFunicularDoors(sh.counter, dt);
    if (sh.phase === 'moving') {
      this.move(sh, dt);
      if (sh.phase === 'moving') this.ctx.hud.setMission(this.status(sh));
    }
    else if (sh.phase === 'doors') this.updateDoors(sh, dt);
    else if (sh.phase === 'closing') this.updateClosing(sh);
    else if (sh.phase === 'signal') this.updateSignal(sh);
    else this.updateReady(sh);
    if (this.shift !== sh) return;
    this.placePair(sh);
    this.follow(sh);
    this.ctx.audio.engine('tram', this.ctx.input.isDown('KeyW') ? 0.34 : 0.12, sh.speed > 0.3);
  }

  private offer(): void {
    if (!this.ctx.canTravel || !this.up || !this.down) return;
    const p = this.ctx.player.pos;
    const candidates = [
      { name: 'Újezd', stop: this.up.variant.stops[0] },
      { name: 'Petřín', stop: this.down.variant.stops[0] },
    ];
    let best: { name: string; distance: number } | null = null;
    for (const candidate of candidates) {
      const d = Math.hypot(p.x - candidate.stop.x, p.z - candidate.stop.z);
      if (d <= OFFER_RANGE && (!best || d < best.distance)) best = { name: candidate.name, distance: d };
    }
    if (!best) return;
    const service = funicularService(this.ctx.time.date, this.ctx.time.seconds);
    if (!service.running) {
      this.ctx.offerInteraction({ key: 'KeyE', dist: best.distance,
        label: t('funicularDuty.closedPrompt', { station: best.name }),
        action: () => this.ctx.hud.notify(this.closedReason(service), 'info', 6500) });
      return;
    }
    this.ctx.offerInteraction({ key: 'KeyF', dist: best.distance,
      label: t('funicularDuty.offer', { station: best.name }), action: () => this.start(best!.name) });
  }

  private closedReason(service: ReturnType<typeof funicularService>): string {
    if (service.closure === 'reconstruction') return t('funicularDuty.reconstruction');
    if (service.closure === 'filming') return t('funicularDuty.filming');
    if (service.closure === 'maintenance') return t('funicularDuty.maintenance');
    const h = service.hours;
    return t('funicularDuty.closedHours', { from: fmtTime(h?.[0] ?? 7 * 3600), to: fmtTime(h?.[1] ?? 22 * 3600 + 15 * 60) });
  }

  start(station: string): void {
    const { player, time, rig, hud } = this.ctx;
    const service = funicularService(time.date, time.seconds);
    if (this.shift || !this.up || !this.down || !this.ctx.canTravel || this.busy()) return;
    if (!service.running) { hud.notify(this.closedReason(service), 'info', 6500); return; }
    const upStation = station === 'Újezd';
    const from = upStation ? this.up.variant.stops[0] : this.down.variant.stops[0];
    if (Math.hypot(player.pos.x - from.x, player.pos.z - from.z) > OFFER_RANGE) return;
    const cars = this.transit.cars.filter(c => c.kind === 'funicular');
    if (cars.length < 2) { hud.notify(t('funicularDuty.unavailable'), 'bad'); return; }
    if (this.ctx.refuseUnfit?.()) return;
    const primary = cars[0], counter = cars.find(c => c !== primary)!;
    const direction: Direction = upStation ? 'up' : 'down';
    primary.line = upStation ? this.up : this.down;
    counter.line = upStation ? this.down : this.up;
    const sh: Shift = {
      car: primary, counter, direction, phase: 'doors', progress: 0, speed: 0,
      station: upStation ? 'Újezd' : 'Petřín', doorsOpen: true, doorSeconds: 0,
      stopKind: 'terminal', stopTarget: 0, stops: 0, intervalScores: [],
      smoothEvents: 0, acceleration: 0, missedStops: 0, completedLegs: 0, worked: 0, credited: 0, passengers: 0, alighted: 0, boarded: 0, counterPassengers: 0,
      plannedDeparture: null, lastDeparture: null, age: 0,
    };
    const seed = Math.floor(time.seconds / 600) + time.today.d * 17;
    const mainLoad = funicularPassengerExchange(0, true, seed);
    const otherLoad = funicularPassengerExchange(0, true, seed + 913);
    sh.passengers = mainLoad.aboard;
    sh.boarded = mainLoad.boarded;
    sh.counterPassengers = otherLoad.aboard;
    this.transit.workingFunicular = [primary, counter];
    this.lastRoughAge = -Infinity;
    this.setCarLoad(primary, sh.passengers);
    this.setCarLoad(counter, sh.counterPassengers);
    this.setDoors(sh, true);
    primary.speed = counter.speed = 0;
    player.mode = 'transit';
    player.setVisible(false);
    this.placePair(sh);
    rig.setMode(17, 4.2, true);
    rig.target.copy(primary.mesh.position);
    rig.followYaw = primary.mesh.rotation.y;
    rig.snap();
    this.cabFace = null;
    this.shift = sh;
    this.exchangeFigures(sh, 0, mainLoad.boarded);
    this.ctx.audio.chime();
    hud.notify(t('funicularDuty.started', { station: sh.station, passengers: sh.passengers, ...helpKeys(this.ctx.input.bindings) }), 'info', 6500);
  }

  private updateDoors(sh: Shift, dt: number): void {
    sh.doorSeconds += dt;
    const ready = sh.doorSeconds >= DOOR_SECONDS && !this.passengerFigures.size;
    const label = ready ? t('funicularDuty.closeDoors') : t('funicularDuty.exchange', {
      seconds: Math.ceil(Math.max(0, DOOR_SECONDS - sh.doorSeconds)), alighted: sh.alighted, boarded: sh.boarded,
    });
    this.ctx.offerInteraction({ key: 'KeyE', label, dist: 0, action: () => {
      if (this.shift !== sh || !ready || !sh.doorsOpen) return;
      this.setDoors(sh, false);
      sh.phase = 'closing';
      this.ctx.audio.bell();
    } });
    if (sh.stopKind === 'terminal' && ready) this.ctx.offerInteraction({ key: 'KeyF', label: t('funicularDuty.end'), dist: 0, action: () => this.end(true) });
    this.ctx.hud.setMission(t(sh.stopKind === 'intermediate' ? 'funicularDuty.stop' : 'funicularDuty.terminal', {
      station: sh.station, aboard: sh.passengers, alighted: sh.alighted, boarded: sh.boarded, seconds: Math.ceil(Math.max(0, DOOR_SECONDS - sh.doorSeconds)),
    }));
  }

  private updateClosing(sh: Shift): void {
    this.ctx.hud.setMission(t('funicularDuty.closing', { station: sh.station }));
    if (sh.car.mesh.userData.doorFraction > 0) return;
    if (sh.stopKind === 'terminal') {
      sh.phase = 'signal';
      return;
    }
    sh.stopTarget = this.trackLength() - CAR_HALF * 2;
    sh.stopKind = 'terminal';
    sh.phase = 'moving';
    this.assignLines(sh);
  }

  private updateSignal(sh: Shift): void {
    this.ctx.offerInteraction({ key: 'KeyE', label: t('funicularDuty.signal', { station: sh.station === 'Újezd' ? 'Petřín' : 'Újezd' }), dist: 0,
      action: () => {
        if (this.shift !== sh || sh.phase !== 'signal') return;
        sh.plannedDeparture = this.nextDeparture(this.ctx.time.seconds + 0.01);
        sh.phase = 'ready';
        this.ctx.audio.chime();
        this.ctx.hud.notify(t(sh.plannedDeparture === null ? 'funicularDuty.lastDeparture' : 'funicularDuty.signalled', {
          time: sh.plannedDeparture === null ? '' : fmtTime(sh.plannedDeparture),
        }), sh.plannedDeparture === null ? 'info' : 'good', 4000);
      } });
    this.ctx.offerInteraction({ key: 'KeyF', label: t('funicularDuty.end'), dist: 0, action: () => this.end(true) });
    this.ctx.hud.setMission(t('funicularDuty.signalStatus', { station: sh.station, aboard: sh.passengers }));
  }

  private updateReady(sh: Shift): void {
    this.ctx.offerInteraction({ key: 'KeyF', label: t('funicularDuty.end'), dist: 0, action: () => this.end(true) });
    if (sh.plannedDeparture === null) {
      this.ctx.hud.setMission(t('funicularDuty.serviceEnded', { station: sh.station, ...helpKeys(this.ctx.input.bindings) }));
      return;
    }
    const remaining = sh.plannedDeparture - this.ctx.time.seconds;
    if (remaining > 0) {
      this.ctx.hud.setMission(t('funicularDuty.waitDeparture', { station: sh.station, time: fmtTime(sh.plannedDeparture), seconds: Math.ceil(remaining), aboard: sh.passengers }));
      return;
    }
    this.ctx.hud.setMission(t('funicularDuty.departPrompt', { station: sh.station, ...helpKeys(this.ctx.input.bindings) }));
    if (this.ctx.input.isDown('KeyW')) this.depart(sh);
  }

  private depart(sh: Shift): void {
    if (this.shift !== sh || sh.phase !== 'ready' || sh.plannedDeparture === null) return;
    const actual = this.ctx.time.seconds;
    const expected = sh.lastDeparture === null ? sh.plannedDeparture : sh.lastDeparture + funicularHeadway(sh.lastDeparture);
    sh.intervalScores.push(funicularIntervalScore(actual, expected));
    sh.lastDeparture = actual;
    sh.direction = sh.station === 'Újezd' ? 'up' : 'down';
    sh.progress = 0;
    sh.speed = 0;
    sh.stopKind = sh.direction === 'up' ? 'intermediate' : 'terminal';
    sh.stopTarget = sh.direction === 'up' && sh.stopKind === 'intermediate'
      ? Math.max(0, this.up!.stopS[this.up!.variant.stops.findIndex(s => s.name === 'Nebozízek')] * this.scale() - CAR_HALF)
      : this.trackLength() - CAR_HALF * 2;
    sh.acceleration = 0;
    sh.doorSeconds = 0;
    sh.phase = 'moving';
    this.assignLines(sh);
    this.ctx.audio.engine('tram', 0.2, true);
  }

  private move(sh: Shift, dt: number): void {
    // snímek s nulovou délkou (hrubé hodiny prohlížeče) by ze zrychlení udělal natrvalo NaN
    if (dt <= 0) return;
    const input = this.ctx.input;
    const throttle = input.isDown('KeyW') ? 1 : 0;
    const brake = input.isDown('KeyS') ? 1 : 0;
    const emergency = input.isDown('Space');
    const oldSpeed = sh.speed;
    const acceleration = throttle * ACCELERATION - brake * BRAKING - (emergency ? MAX_SAFE_DECELERATION : 0);
    sh.speed = clamp(sh.speed + acceleration * dt, 0, FUNICULAR_MAX_SPEED);
    // Při dojezdu pomáhá bezpečnostní profil zabránit přejetí výhybny či koncové stanice.
    const remaining = sh.stopTarget - sh.progress;
    if (remaining > 0 && sh.speed * sh.speed / (2 * MAX_SAFE_DECELERATION) >= remaining) {
      sh.speed = Math.max(0, sh.speed - MAX_SAFE_DECELERATION * dt);
    }
    const actualAcceleration = (sh.speed - oldSpeed) / dt;
    const previousAcceleration = sh.acceleration;
    sh.acceleration += (actualAcceleration - previousAcceleration) * (1 - Math.exp(-dt / 0.2));
    const jerk = (sh.acceleration - previousAcceleration) / dt;
    if ((Math.abs(actualAcceleration) > 1 || Math.abs(jerk) > 4.5)
      && oldSpeed > 0.8 && this.lastRoughAge + 1.2 < sh.age) {
      sh.smoothEvents++;
      this.lastRoughAge = sh.age;
      this.ctx.hud.notify(t('funicularDuty.rough'), 'bad', 2500);
    }
    sh.progress += sh.speed * dt;
    sh.car.speed = sh.counter.speed = sh.speed;
    const terminal = sh.stopTarget >= this.trackLength() - CAR_HALF * 2 - 0.01;
    if (sh.progress >= sh.stopTarget - 0.3 && sh.speed < 0.28) {
      sh.progress = sh.stopTarget;
      sh.speed = sh.car.speed = sh.counter.speed = 0;
      if (terminal) this.arriveTerminal(sh);
      else this.arriveNebozizek(sh);
      return;
    }
    if (sh.progress > sh.stopTarget + 8) {
      sh.progress = sh.stopTarget;
      sh.speed = sh.car.speed = sh.counter.speed = 0;
      sh.missedStops++;
      if (terminal) this.arriveTerminal(sh);
      else {
        sh.stopTarget = this.trackLength() - CAR_HALF * 2;
        sh.stopKind = 'terminal';
        this.assignLines(sh);
      }
    }
  }

  private arriveNebozizek(sh: Shift): void {
    sh.station = 'Nebozízek';
    sh.stopKind = 'intermediate';
    sh.doorsOpen = true;
    sh.phase = 'doors';
    sh.doorSeconds = 0;
    const seed = Math.floor(this.ctx.time.seconds / 60) + this.ctx.time.today.d * 101;
    const exchange = funicularPassengerExchange(sh.passengers, false, seed);
    sh.passengers = exchange.aboard;
    sh.alighted = exchange.alighted;
    sh.boarded = exchange.boarded;
    this.placePair(sh);
    this.exchangeFigures(sh, exchange.alighted, exchange.boarded);
    sh.stops++;
    this.setCarLoad(sh.car, sh.passengers);
    this.setDoors(sh, true);
    this.ctx.audio.bell();
    this.ctx.audio.say('Nebozízek');
  }

  private arriveTerminal(sh: Shift): void {
    const top = sh.direction === 'up';
    sh.station = top ? 'Petřín' : 'Újezd';
    sh.stopKind = 'terminal';
    sh.doorsOpen = true;
    sh.phase = 'doors';
    sh.doorSeconds = 0;
    sh.stops++;
    const seed = Math.floor(this.ctx.time.seconds / 60) + this.ctx.time.today.d * 211;
    const main = funicularPassengerExchange(sh.passengers, true, seed);
    const counter = funicularPassengerExchange(sh.counterPassengers, true, seed + 571);
    sh.passengers = main.aboard;
    sh.alighted = main.alighted;
    sh.boarded = main.boarded;
    sh.counterPassengers = counter.aboard;
    this.placePair(sh);
    this.exchangeFigures(sh, main.alighted, main.boarded);
    sh.completedLegs++;
    sh.credited += funicularHeadway(sh.lastDeparture ?? this.ctx.time.seconds);
    this.setCarLoad(sh.car, sh.passengers);
    this.setCarLoad(sh.counter, sh.counterPassengers);
    this.setDoors(sh, true);
    this.assignLines(sh);
    this.ctx.audio.chime();
    this.ctx.audio.say(sh.station);
  }

  private assignLines(sh: Shift): void {
    const up = sh.direction === 'up';
    sh.car.line = up ? this.up! : this.down!;
    sh.counter.line = up ? this.down! : this.up!;
    sh.car.s = clamp((sh.progress + CAR_HALF * 2) / this.scale(), 0, sh.car.line.track.length);
    sh.counter.s = clamp((sh.progress + CAR_HALF * 2) / this.scale(), 0, sh.counter.line.track.length);
    const atNebo = sh.station === 'Nebozízek' && sh.stopKind === 'intermediate';
    sh.car.stoppedAt = atNebo ? this.up!.variant.stops.findIndex(s => s.name === 'Nebozízek') : 0;
    sh.car.next = sh.car.stoppedAt + 1;
    sh.counter.stoppedAt = 0;
    sh.counter.next = 1;
  }

  private placePair(sh: Shift): void {
    const track = this.up!.track, length = FUNICULAR_ROUTE_METRES, scale = this.scale();
    const primaryS = sh.direction === 'up' ? CAR_HALF + sh.progress : length - CAR_HALF - sh.progress;
    const counterS = length - primaryS;
    this.placeOne(sh.car, track, primaryS / scale, primaryS, sh.direction, 0, length, scale);
    this.placeOne(sh.counter, track, counterS / scale, counterS, sh.direction === 'up' ? 'down' : 'up', 1, length, scale);
    this.assignLines(sh);
    sh.car.passengers = sh.passengers;
    sh.counter.passengers = sh.counterPassengers;
  }

  private placeOne(car: Car, track: Line['track'], pathS: number, worldS: number, direction: Direction,
    lane: 0 | 1, length: number, scale: number): void {
    // stejná místa ve stanicích jako běžný provoz
    const half = CAR_HALF / scale, s = funicularCentre(funicularDutyFront(clamp(pathS, half, track.length - half), half), track.length, ...(this.transit.funicularDock.get(track) ?? [half, half] as const));
    const [cx, cz, baseHeading] = track.sample(s);
    const offset = funicularPassingOffset(worldS, length, lane);
    const nx = Math.cos(baseHeading), nz = -Math.sin(baseHeading);
    const x = cx + nx * offset, z = cz + nz * offset;
    car.mesh.visible = true;
    this.transit.setFunicularPose(car, x, z, baseHeading + Math.PI, direction === 'up');
  }

  private setDoors(sh: Shift, open: boolean): void {
    sh.doorsOpen = open;
    this.transit.setFunicularDoors(sh.car, open);
    this.transit.setFunicularDoors(sh.counter, open);
  }

  private setCarLoad(car: Car, count: number): void { car.passengers = count; }
  /** Modelové postavy opravdu dojdou k otevřeným dveřím a vystoupí od vozu. */
  private exchangeFigures(sh: Shift, alighted: number, boarded: number): void {
    const mesh = sh.car.mesh;
    const walk = (i: number, boarding: boolean) => {
      const { floor, z } = funicularBay(i % 4);
      const side = platformSide(sh.station, i + 1);
      // mezi řadami stojících cestujících až do uličky, ať do nich nevstoupí
      const inside = mesh.localToWorld(new THREE.Vector3(side * 0.1, floor, z + 0.32));
      const outside = mesh.localToWorld(new THREE.Vector3(side * 2.15, floor, z + 0.32));
      const platform = this.ctx.collision.groundAt(outside.x, outside.z, outside.y + 0.4).y;
      const start = boarding ? outside : inside, end = boarding ? inside : outside;
      const person = this.passengers.spawn({ seed: this.passengerSeed++, x: start.x, z: start.z,
        y: boarding ? platform : inside.y, heading: Math.atan2(end.x - start.x, end.z - start.z), state: STATE.STAND, sheltered: true });
      this.passengerFigures.add(person);
      const distance = Math.hypot(outside.x - inside.x, outside.z - inside.z);
      const heightAt = (x: number, z: number) => {
        const outward = Math.hypot(inside.x - x, inside.z - z) / distance;
        return THREE.MathUtils.lerp(inside.y, platform, clamp((outward - 0.52) / 0.48, 0, 1));
      };
      this.passengers.after(person, 1.05, () => {
        this.passengers.walkTo(person, end.x, end.z, 1.2, STATE.STAND, undefined, heightAt);
      });
      person.arrive = () => { this.passengerFigures.delete(person); return true; };
    };
    for (let i = 0; i < Math.min(4, alighted); i++) walk(i, false);
    for (let i = 0; i < Math.min(3, boarded); i++) walk(i + (alighted > 0 ? 1 : 0), true);
  }
  private scale(): number { return this.up ? FUNICULAR_ROUTE_METRES / this.up.track.length : 1; }
  private trackLength(): number { return FUNICULAR_ROUTE_METRES; }
  private nextDeparture(seconds: number): number | null {
    return nextFunicularDeparture(this.ctx.time.date, seconds);
  }

  /** Směr, kterým se kabina naposledy srovnala; při změně směru se pohled otočí hned. */
  private cabFace: string | null = null;

  private follow(sh: Shift): void {
    const { player, rig } = this.ctx;
    // The external camera needs a high target, while first person uses eye height above the bay floor.
    rig.height = rig.firstPerson ? 1.6 : 4.2;
    if (rig.firstPerson) {
      // Vůz má +z vždy z kopce. Řidič stojí v čelním oddílu a dívá se po směru jízdy, ne skrz přepážky.
      const cab = funicularCabView(sh.direction, sh.car.mesh.rotation.y);
      player.pos.copy(sh.car.mesh.localToWorld(this.cameraTarget.set(0, cab.floor, cab.z)));
      rig.followYaw = cab.yaw;
      const next = funicularCabFace(this.cabFace, sh.direction, cab.bay);
      if (next.snap) rig.yaw = cab.yaw;
      this.cabFace = next.face;
    } else {
      player.pos.copy(sh.car.mesh.position);
      rig.followYaw = sh.car.mesh.rotation.y;
      this.cabFace = null;
    }
    player.speed = sh.speed;
    rig.target.copy(player.pos);
  }

  private status(sh: Shift): string {
    const avg = (a: number[]) => a.length ? Math.round(a.reduce((sum, n) => sum + n, 0) / a.length) : 100;
    return t('funicularDuty.status', { station: sh.station, direction: sh.direction === 'up' ? 'Petřín' : 'Újezd',
      speed: fmtNum(sh.speed * 3.6, 1), max: fmtNum(FUNICULAR_MAX_SPEED * 3.6, 1), aboard: sh.passengers, distance: Math.max(0, Math.round(sh.stopTarget - sh.progress)),
      smoothness: funicularSmoothnessScore(sh.smoothEvents), interval: avg(sh.intervalScores) });
  }

  private end(atStation: boolean): void {
    const sh = this.shift;
    if (!sh) return;
    const { player, rig, hud, economy, collision } = this.ctx;
    const atTerminal = sh.stopKind === 'terminal' && (sh.phase === 'doors' || sh.phase === 'signal' || sh.phase === 'ready');
    if (atStation && !atTerminal) return;
    const rewardable = atStation && atTerminal;
    this.setDoors(sh, false);
    sh.car.speed = sh.counter.speed = 0;
    if (!atTerminal) sh.station = sh.direction === 'up' ? 'Újezd' : 'Petřín';
    this.assignLines(sh);
    const car = sh.car;
    for (const vehicle of [sh.car, sh.counter]) {
      const terminal = vehicle === sh.car ? sh.station : sh.station === 'Petřín' ? 'Újezd' : 'Petřín';
      let idx = vehicle.line.variant.stops.findIndex(stop => stop.name === terminal);
      if (idx < 0) idx = vehicle.line.variant.stops.length - 1;
      vehicle.s = vehicle.line.stopS[clamp(idx, 0, vehicle.line.stopS.length - 1)];
      vehicle.stoppedAt = clamp(idx, 0, vehicle.line.variant.stops.length - 1);
      vehicle.next = vehicle.stoppedAt + 1;
      vehicle.dwell = 8;
      vehicle.speed = 0;
      this.transit.setFunicularDoors(vehicle, false);
    }
    const exit = this.transit.funicularExit(car) ?? vehicleExit(collision, car.mesh.position, car.mesh.rotation.y, 3.2, false);
    this.shift = null;
    this.cabFace = null;
    this.transit.workingFunicular = null;
    for (const person of this.passengerFigures) this.passengers.remove(person);
    this.passengerFigures.clear();
    if (this.ctx.outdoors && player.mode === 'transit') {
      const exitHeading = exit && 'heading' in exit && typeof exit.heading === 'number' ? exit.heading : undefined;
      player.mode = 'foot';
      player.setVisible(true);
      if (exit) player.spawn(exit.x, exit.z, exitHeading ?? car.mesh.rotation.y, exit.yHint);
      player.speed = 0;
      rig.setMode(6, 1.7, false);
      if (exitHeading !== undefined) {
        rig.yaw = exitHeading;
        rig.pitch = 0;
      }
      rig.target.copy(player.pos);
      rig.snap();
    }
    this.ctx.audio.stopEngine();
    hud.setMission('');
    const avg = (a: number[]) => a.length ? a.reduce((sum, n) => sum + n, 0) / a.length : 0;
    const smoothness = funicularSmoothnessScore(sh.smoothEvents);
    const interval = Math.round(avg(sh.intervalScores));
    const total = Math.round((smoothness * 7 + interval * 5) / 12);
    // hodinová mzda jako u autobusu; hrubé manévry a vynechaná zastávka jsou v hodnocení, ze mzdy se nestrhávají
    const pay = rewardable ? funicularPay(sh.worked, sh.credited) : 0;
    this.last = { legs: sh.completedLegs, stops: sh.stops, smoothness, interval, pay };
    if (pay) economy.earn(pay, t('funicularDuty.payLog'));
    if (rewardable) hud.dialog(t('funicularDuty.title'), sh.completedLegs ? t('funicularDuty.result', { legs: sh.completedLegs, stops: sh.stops,
      smoothness, interval, pay: pay ? wageLine(paidSeconds(sh.worked, sh.credited), FUNICULAR_HOURLY, pay) : formatKc(0), result: total }) : t('transit.dutyNoRide'), []);
  }

  private lastRoughAge = -Infinity;
}
