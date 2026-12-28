import { waitForTravel } from '../world/waitForTravel';
import * as THREE from 'three';
import type { GameCtx } from '../core/ctx';
import { formatKc, pointInRing } from '../core/util';
import type { VehicleManager } from '../vehicles/Vehicles';
import type { LoadedTile } from '../world/WorldStream';
import { fmtNum, onLanguageChange, t } from '../i18n';
import { Avatar } from '../player/Avatar';
import { sunTimes } from '../city/sun';
import { toLocal } from '../geo/proj';
import { TREE_KINDS } from '../world/treeKinds';
import { TREE_SHAPE } from '../world/treeShapes';
import { hotAirBalloonModel } from '../vehicles/balloonModel';
import {
  BALLOON_BOUNDARY_BUFFER_SECONDS, BALLOON_BOUNDARY_MARGIN_M, BALLOON_DESCENT_SECONDS,
  BALLOON_FINAL_ALTITUDE_M, BALLOON_FLIGHT_SECONDS, BALLOON_MIN_LANDING_ALTITUDE_M,
  balloonSecondsToLanding, balloonSecondsToMapEdge, balloonUnavailable, balloonVisibleForFlights,
  beginBalloonDescent, newBalloonFlightState, stepBalloonApproach, stepBalloonFlight,
  type BalloonBounds, type BalloonConditions, type BalloonFlightSave, type BalloonFlightState,
  type BalloonLandingReason, type BalloonUnavailable,
} from '../vehicles/balloonFlight';

/** Přibližná herní schůzka na otevřeném trávníku ve Strahovské oblasti. Přesnou louku volí pilot podle větru. */
const BALLOON_MEETING = { lat: 50.0835, lon: 14.38515 };
/** Cena za osobu zaokrouhlená pro hru z aktuální nabídky privátního letu nad Prahou. */
const BALLOON_FARE = 6000;
const BOARD_RADIUS = 12;
const DISPLAY_RADIUS = 850;
const LOD_DISTANCE = 280;
const LOD_HYSTERESIS = 24;
const BASKET_FLOOR_Y = 0.17;
const PASSENGER_OFFSET_Z = -0.22;
const PILOT_OFFSET_Z = 0.22;
const BASKET_CLEAR_RADIUS = 1.15;
const TREE_UNKNOWN_RADIUS = 8;
const LANDING_TARGET_MAX_DISTANCE = 780;
const LANDING_TARGET_STEP = 60;
const LANDING_SEARCH_INTERVAL = 0.25;
const MAX_LANDING_DESCENT_MS = 2.5;
const OPEN_LANDING_AREAS = new Set([
  'grass', 'park', 'pitch', 'playground', 'vineyard', 'orchard', 'cemetery', 'scrub',
  'square', 'plaza', 'allotments', 'pitch_turf', 'pitch_clay', 'pitch_rubber', 'pitch_hard',
]);
const HEDGE_KIND = TREE_KINDS.indexOf('plot');

export interface BalloonWeather {
  rain: number;
  snow: number;
  visibilityScale: number;
  thunder: boolean;
  /** Slunce pod obzorem nebo nízko: hořák může osvítit koš. */
  sunElevation: number;
}

interface ViewState { firstPerson: boolean; yaw: number; pitch: number; distance: number; height: number; follow: boolean }
interface LandingTree { x: number; z: number; radius: number }
interface LandingSpot { x: number; z: number }
interface Flight {
  state: BalloonFlightState;
  finishing: boolean;
  view: ViewState;
  heading: number;
  landingTarget: LandingSpot | null;
  landingSearch: number;
  /** u okraje mapy se nenašlo nic volného; pilot se vrací dovnitř, dokud místo nenajde */
  inward?: boolean;
}

/** bod 500 m od okraje směrem do středu mapy; dost daleko, aby koš cestou neklesal */
function towardCentre(from: { x: number; z: number }, b: BalloonBounds): LandingSpot {
  const dx = (b.minX + b.maxX) / 2 - from.x, dz = (b.minZ + b.maxZ) / 2 - from.z, d = Math.hypot(dx, dz) || 1;
  return { x: from.x + dx / d * 500, z: from.z + dz / d * 500 };
}

/** Herní balón: pilot řídí výšku, koš nese vítr a přistává na volném místě před hranicí mapy. */
export class BalloonRide {
  readonly group: THREE.Group;
  readonly launch: { x: number; z: number };
  private readonly near: THREE.Group;
  private readonly far: THREE.Group;
  private readonly flame: THREE.Mesh;
  private readonly flameLight: THREE.PointLight;
  private readonly pilot: Avatar;
  private readonly status: HTMLDivElement;
  private flight: Flight | null = null;
  private statusKey = '';
  private nearLod = true;
  private readonly landingTrees = new Map<string, LandingTree[]>();

  constructor(private readonly ctx: GameCtx, private readonly vehicles: VehicleManager, private readonly weather: () => BalloonWeather) {
    const [x, z] = toLocal(BALLOON_MEETING.lat, BALLOON_MEETING.lon);
    this.launch = { x, z };
    const model = hotAirBalloonModel();
    this.group = model.group;
    this.near = model.near;
    this.far = model.far;
    this.flame = model.flame;
    this.flameLight = model.flameLight;
    this.group.position.set(x, ctx.terrain.heightAt(x, z), z);
    this.group.visible = false;
    ctx.scene.add(this.group);

    this.pilot = new Avatar({ shirt: '#263e55', pants: '#34363a', skin: '#c89975' });
    this.pilot.root.name = 'balloon-pilot';
    this.pilot.root.position.set(0, BASKET_FLOOR_Y, PILOT_OFFSET_Z);
    this.near.add(this.pilot.root);

    // Stromy z hotové geometrie zahrnují i náhodnou zeleň parků, ne jen záznamy OSM.
    const cache = (tile: LoadedTile) => this.cacheLandingTrees(tile);
    ctx.world.forEachTile(cache);
    ctx.world.onTileLoaded.push(cache);
    ctx.world.onTileUnloaded.push((tile) => this.landingTrees.delete(tile.key));

    this.status = document.createElement('div');
    this.status.id = 'balloon-hud';
    this.status.className = 'balloon-hud';
    this.status.setAttribute('aria-live', 'polite');
    document.getElementById('app')?.append(this.status);
    onLanguageChange.push(() => this.updateStatus(true));
  }

  get active(): boolean { return this.flight !== null; }
  get elapsed(): number { return this.flight?.state.elapsed ?? 0; }
  get canRequestLanding(): boolean {
    const flight = this.flight;
    return !!flight && !flight.finishing && flight.state.descentElapsed === null
      && flight.state.altitude >= BALLOON_MIN_LANDING_ALTITUDE_M;
  }
  get position(): Readonly<{ x: number; z: number }> | null {
    return this.flight ? { x: this.flight.state.x, z: this.flight.state.z } : null;
  }

  serialize(): BalloonFlightSave | undefined {
    const flight = this.flight;
    if (!flight || flight.finishing) return undefined;
    return {
      state: { ...flight.state },
      heading: flight.heading,
      landingTarget: flight.landingTarget ? { ...flight.landingTarget } : null,
    };
  }

  /** Restore a paid flight after loading a save; no fare is charged a second time. */
  load(saved: BalloonFlightSave | undefined): void {
    if (!saved || this.flight) return;
    const { x, z } = saved.state;
    if (!this.insideMap(x, z, BALLOON_BOUNDARY_MARGIN_M)) return;
    const { rig, player } = this.ctx;
    const view: ViewState = { firstPerson: rig.firstPerson, yaw: rig.yaw, pitch: rig.pitch, distance: rig.targetDistance, height: rig.height, follow: rig.follow };
    const target = saved.landingTarget;
    this.flight = {
      state: { ...saved.state }, finishing: false, view, heading: saved.heading,
      landingTarget: target && this.insideMap(target.x, target.z) ? { ...target } : null,
      landingSearch: 0,
    };
    player.mode = 'cutscene';
    player.vel.set(0, 0, 0);
    rig.firstPerson = false;
    rig.setMode(36, 3.2, false);
    rig.yaw = saved.heading - Math.PI / 2;
    rig.pitch = 0.05;
    this.placePassenger(0);
    rig.target.copy(player.pos);
    rig.snap();
    this.updateStatus(true);
  }

  update(dt: number): void {
    if (this.flight) this.updateFlight(dt);
    else {
      const conditions = this.conditions();
      this.updatePreparation(conditions);
      this.offerBoarding();
    }
    const p = this.ctx.player.pos;
    const close = Math.hypot(p.x - this.launch.x, p.z - this.launch.z) < DISPLAY_RADIUS;
    this.group.visible = !!this.flight || (close && balloonVisibleForFlights(this.conditions()));
    this.updateLod();
    this.updateStatus();
  }

  private conditions(weather = this.weather()): BalloonConditions {
    const { date, hours } = this.ctx.time;
    const rise = sunTimes(date.getFullYear(), date.getMonth(), date.getDate()).rise;
    return {
      hoursAfterSunrise: hours - rise,
      windMs: this.vehicles.wind.z,
      rain: weather.rain,
      snow: weather.snow,
      visibilityScale: weather.visibilityScale,
      thunder: weather.thunder,
    };
  }

  private unavailable(): BalloonUnavailable | null { return balloonUnavailable(this.conditions()); }

  private updatePreparation(conditions: BalloonConditions): void {
    const prep = conditions.hoursAfterSunrise < 0 && balloonVisibleForFlights(conditions);
    this.flame.visible = prep;
    const elevation = this.weather().sunElevation;
    this.flameLight.visible = prep && elevation < 0.25;
    this.flameLight.intensity = this.flameLight.visible ? THREE.MathUtils.clamp(5 * (1 - elevation / 0.25), 1.5, 5) : 0;
    if (prep) this.flame.scale.y = 0.72 + Math.sin(this.ctx.time.abs * 7.3) * 0.16;
  }

  private updateLod(): void {
    if (!this.group.visible) return;
    const distance = this.ctx.camera.position.distanceTo(this.group.position);
    if (this.nearLod) this.nearLod = distance < LOD_DISTANCE + LOD_HYSTERESIS;
    else this.nearLod = distance < LOD_DISTANCE - LOD_HYSTERESIS;
    this.near.visible = this.nearLod;
    this.far.visible = !this.nearLod;
  }

  private offerBoarding(): void {
    const { ctx } = this;
    if (!ctx.canTravel || ctx.player.godMode || !ctx.player.onGround || ctx.player.swimming) return;
    if (!ctx.world.isAreaLoaded(this.launch.x, this.launch.z, 80)) return;
    const dist = Math.hypot(ctx.player.pos.x - this.launch.x, ctx.player.pos.z - this.launch.z);
    if (dist > BOARD_RADIUS) return;
    ctx.offerInteraction({ key: 'KeyE', dist, label: t('balloon.boardPrompt'), action: () => this.openBoarding() });
  }

  private openBoarding(): void {
    if (!this.ctx.canTravel || this.ctx.player.godMode || this.active) return;
    const unavailable = this.unavailable();
    const details = unavailable ? t(`balloon.unavailable.${unavailable}`) : t('balloon.description');
    this.ctx.hud.dialog(t('balloon.name'), `<p>${details}</p>${unavailable ? '' : `<p>${t('balloon.rules')}</p><p><small>${t('balloon.fareNote')}</small></p>`}`, unavailable ? [] : [{
      label: t('balloon.buy', { price: formatKc(BALLOON_FARE) }),
      action: () => this.start(),
    }]);
  }

  private start(): void {
    const { ctx } = this;
    if (!ctx.canTravel || ctx.player.godMode || ctx.player.mode !== 'foot' || this.active) return;
    const unavailable = this.unavailable();
    if (unavailable) { ctx.hud.notify(t(`balloon.unavailable.${unavailable}`), 'bad'); return; }
    if (!ctx.economy.spend(BALLOON_FARE, t('balloon.fareLog'))) {
      ctx.hud.notify(t('balloon.noMoney'), 'bad');
      return;
    }

    const player = ctx.player, rig = ctx.rig;
    const view: ViewState = { firstPerson: rig.firstPerson, yaw: rig.yaw, pitch: rig.pitch, distance: rig.targetDistance, height: rig.height, follow: rig.follow };
    const state = newBalloonFlightState(this.launch.x, this.launch.z);
    this.flight = { state, finishing: false, view, heading: player.heading, landingTarget: null, landingSearch: 0 };
    ctx.hud.closeDialog();
    player.mode = 'cutscene';
    player.vel.set(0, 0, 0);
    rig.firstPerson = false;
    // Kamera zůstává na boku koše, aby byly vidět podlaha, okraj i plášť balónu.
    rig.setMode(36, 3.2, false);
    rig.yaw = player.heading - Math.PI / 2;
    rig.pitch = 0.05;
    this.placePassenger(0);
    rig.target.copy(player.pos);
    rig.snap();
    ctx.audio.coin();
    ctx.hud.notify(t('balloon.takeoff'), 'good', 5000);
    this.updateStatus(true);
  }

  private placePassenger(dt: number): void {
    const flight = this.flight;
    if (!flight) return;
    const { x, z, altitude, burning } = flight.state;
    const ground = this.ctx.terrain.heightAt(x, z);
    this.group.position.set(x, ground + altitude, z);
    this.group.rotation.y = flight.heading;
    this.flame.visible = burning;
    this.flame.scale.y = 0.72 + Math.sin(flight.state.elapsed * 7.3) * 0.16;
    const sunElevation = this.weather().sunElevation;
    const litFlame = burning && sunElevation < 0.25;
    this.flameLight.visible = litFlame;
    this.flameLight.intensity = litFlame ? THREE.MathUtils.clamp(5 * (1 - sunElevation / 0.25), 1.5, 5) : 0;
    this.pilot.animate(dt, 0, 'ground');

    const p = this.ctx.player;
    const c = Math.cos(flight.heading), s = Math.sin(flight.heading);
    p.pos.set(x + s * PASSENGER_OFFSET_Z, ground + altitude + BASKET_FLOOR_Y, z + c * PASSENGER_OFFSET_Z);
    p.heading = flight.heading;
    p.speed = 0;
    p.onGround = true;
    p.swimming = false;
    p.bore = undefined;
    p.avatar.animate(dt, 0, 'ground');
    p.sync();
    this.ctx.rig.target.copy(p.pos);
  }

  private updateFlight(dt: number): void {
    const flight = this.flight;
    if (!flight || flight.finishing) return;
    if (this.ctx.input.pressed('KeyI') && this.canRequestLanding) this.requestEarlyLanding();

    const wind = this.vehicles.wind;
    const bounds = this.ctx.world.bbox;
    if (flight.state.descentElapsed === null) {
      const edge = balloonSecondsToMapEdge(flight.state, wind.x, wind.y, wind.z, bounds);
      if (edge <= BALLOON_DESCENT_SECONDS + BALLOON_BOUNDARY_BUFFER_SECONDS) this.beginDescent('boundary');
      else if (flight.state.elapsed >= BALLOON_FLIGHT_SECONDS - BALLOON_DESCENT_SECONDS) this.beginDescent('scheduled');
    }

    const before = flight.state;
    flight.state = stepBalloonFlight(before, dt, wind.x, wind.y, wind.z, bounds);
    if (flight.state.descentElapsed !== null) this.updateLandingApproach(flight, before, dt, bounds);
    this.placePassenger(dt);
    if (flight.state.altitude <= 0 && flight.state.descentElapsed !== null && this.isSafeLandingSpot(flight.state.x, flight.state.z)) this.finish();
  }

  private requestEarlyLanding(): void {
    if (!this.canRequestLanding) return;
    this.beginDescent('requested');
    this.ctx.hud.notify(t('balloon.landRequested'), 'good', 5000);
    this.updateStatus(true);
  }

  private beginDescent(reason: BalloonLandingReason): void {
    const flight = this.flight;
    if (!flight || flight.state.descentElapsed !== null) return;
    const wind = this.vehicles.wind;
    const target = this.findLandingTarget(flight.state.x, flight.state.z, wind.x, wind.y, wind.z);
    let duration = BALLOON_DESCENT_SECONDS;
    if (reason !== 'scheduled' && target && wind.z > 0.5) {
      const distance = Math.hypot(target.x - flight.state.x, target.z - flight.state.z);
      const gradual = Math.max(60, flight.state.altitude / MAX_LANDING_DESCENT_MS);
      duration = Math.max(gradual, Math.min(BALLOON_DESCENT_SECONDS, distance / wind.z));
    }
    flight.state = beginBalloonDescent(flight.state, reason, duration);
    flight.landingTarget = target;
    flight.landingSearch = 0;
    this.updateStatus(true);
  }

  /** The basket is allowed to touch down only on a loaded, open, dry patch without building or tree crowns. */
  private isSafeLandingSpot(x: number, z: number): boolean {
    if (!this.insideMap(x, z, BALLOON_BOUNDARY_MARGIN_M + 8)
        || !this.ctx.world.travelReady(x, z, 8)) return false;
    if (!this.openAreaAt(x, z) || !this.treeCrownsClear(x, z, BASKET_CLEAR_RADIUS)) return false;
    const centerGround = this.ctx.collision.groundAt(x, z);
    if (centerGround.water || centerGround.bridge) return false;
    const center = this.ctx.collision.freeSpot(x, z, 0.55, 0);
    if (!center) return false;
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4;
      const px = x + Math.cos(a) * BASKET_CLEAR_RADIUS, pz = z + Math.sin(a) * BASKET_CLEAR_RADIUS;
      const ground = this.ctx.collision.groundAt(px, pz);
      if (ground.water || ground.bridge || !this.openAreaAt(px, pz)
          || this.ctx.collision.freeSpot(px, pz, 0.2, 0) === null) return false;
    }
    return true;
  }

  private openAreaAt(x: number, z: number): boolean {
    for (const tile of this.ctx.world.tilesNear(x, z, 1)) for (const area of tile.data.areas) {
      if (!OPEN_LANDING_AREAS.has(area.k) || !pointInRing(x, z, area.p)) continue;
      if (!(area.holes ?? []).some((hole) => pointInRing(x, z, hole))) return true;
    }
    return false;
  }

  private treeCrownsClear(x: number, z: number, clearance: number): boolean {
    for (const tile of this.ctx.world.tilesNear(x, z, TREE_UNKNOWN_RADIUS + clearance)) {
      for (const tree of this.landingTrees.get(tile.key) ?? []) {
        const r = tree.radius + clearance;
        if ((tree.x - x) ** 2 + (tree.z - z) ** 2 < r * r) return false;
      }
    }
    return true;
  }

  private cacheLandingTrees(tile: LoadedTile): void {
    const arrays = tile.render?.trees;
    if (!arrays?.count) { this.landingTrees.delete(tile.key); return; }
    const result: LandingTree[] = [];
    for (let i = 0; i < arrays.count; i++) {
      const m = i * 16, info = i * 3;
      const kind = Math.round(arrays.infos[info]);
      const x = arrays.matrices[m + 12], z = arrays.matrices[m + 14];
      const scale = Math.hypot(arrays.matrices[m + 4], arrays.matrices[m + 5], arrays.matrices[m + 6]);
      if (!Number.isFinite(x + z + scale)) continue;
      const kindName = TREE_KINDS[kind] as keyof typeof TREE_SHAPE | undefined;
      const radius = kind === HEDGE_KIND || kind === HEDGE_KIND + 1
        ? Math.hypot(arrays.matrices[m], arrays.matrices[m + 2]) + Math.hypot(arrays.matrices[m + 8], arrays.matrices[m + 10]) + 0.5
        : (kindName ? TREE_SHAPE[kindName].radius : TREE_UNKNOWN_RADIUS) * scale + 0.5;
      result.push({ x, z, radius });
    }
    this.landingTrees.set(tile.key, result);
  }

  private findLandingTarget(x: number, z: number, windX: number, windZ: number, speed: number): LandingSpot | null {
    const len = Math.hypot(windX, windZ);
    const dx = len > 1e-6 ? windX / len : 0;
    const dz = len > 1e-6 ? windZ / len : 0;
    const max = Math.min(LANDING_TARGET_MAX_DISTANCE, Math.max(0, speed) * BALLOON_DESCENT_SECONDS);
    for (let d = max; d >= LANDING_TARGET_STEP; d -= LANDING_TARGET_STEP) {
      const p = this.findOpenSpotNear(x + dx * d, z + dz * d, 16);
      if (p) return p;
    }
    return this.findOpenSpotNear(x, z, 48);
  }

  private findOpenSpotNear(x: number, z: number, radius: number): LandingSpot | null {
    if (this.isSafeLandingSpot(x, z)) return { x, z };
    for (let r = 4; r <= radius; r += 4) {
      const count = Math.max(8, Math.ceil(Math.PI * r / 5));
      for (let i = 0; i < count; i++) {
        const a = i / count * Math.PI * 2;
        const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
        if (this.isSafeLandingSpot(px, pz)) return { x: px, z: pz };
      }
    }
    return null;
  }

  /** Závěr přistání: pilot hledá volnou plochu (nejvýš 4× za sekundu) a míří na ni nad střechami. */
  private updateLandingApproach(flight: Flight, before: BalloonFlightState, dt: number, bounds: BalloonBounds): void {
    const { state } = flight, wind = this.vehicles.wind;
    if (before.altitude > BALLOON_FINAL_ALTITUDE_M && state.descentElapsed! < state.descentDuration) return;
    flight.landingSearch += dt;
    if (flight.landingSearch >= LANDING_SEARCH_INTERVAL) {
      flight.landingSearch = 0;
      const target = flight.landingTarget;
      if (this.isSafeLandingSpot(before.x, before.z)) flight.landingTarget = { x: before.x, z: before.z };
      else if (!target || Math.hypot(target.x - before.x, target.z - before.z) > 80 || !this.isSafeLandingSpot(target.x, target.z)) {
        const edge = balloonSecondsToMapEdge(state, wind.x, wind.y, wind.z, bounds);
        const found = this.findLandingTarget(before.x, before.z, wind.x, wind.y, wind.z)
          ?? this.findOpenSpotNear(before.x, before.z, Math.min(160, Math.max(48, edge * Math.max(0.1, wind.z))));
        // Přitisknutý k okraji by balon bez volné plochy v dosahu stál na místě, dokud se nezmění vítr.
        flight.inward ||= !found && edge <= 1;
        flight.landingTarget = found ?? (flight.inward ? towardCentre(before, bounds) : null);
      }
    }
    flight.state = stepBalloonApproach(before, state, flight.landingTarget, dt, wind.z);
  }

  private insideMap(x: number, z: number, margin = 0): boolean {
    const b = this.ctx.world.bbox;
    return x >= b.minX + margin && x <= b.maxX - margin && z >= b.minZ + margin && z <= b.maxZ - margin && this.ctx.world.has(x, z);
  }

  private finish(): void {
    const flight = this.flight;
    if (!flight || flight.finishing) return;
    flight.finishing = true;
    const { x, z } = this.launch;
    void this.ctx.fade(async () => {
      const release = this.ctx.world.pinFocus(x, z);
      try {
        await waitForTravel(this.ctx.world, x, z, 45);
        this.flight = null;
        this.group.position.set(x, this.ctx.terrain.heightAt(x, z), z);
        this.flame.visible = false;
        this.flameLight.visible = false;
        this.flameLight.intensity = 0;
        const player = this.ctx.player;
        player.mode = 'foot';
        player.spawn(x + 16, z + 10, flight.heading);
        const rig = this.ctx.rig;
        rig.firstPerson = flight.view.firstPerson;
        rig.setMode(flight.view.distance, flight.view.height, flight.view.follow);
        rig.yaw = flight.view.yaw;
        rig.pitch = flight.view.pitch;
        rig.target.copy(player.pos);
        rig.snap();
        this.ctx.hud.notify(t('balloon.returned'), 'good', 7000);
      } finally {
        release();
        this.updateStatus(true);
      }
    });
  }

  private updateStatus(force = false): void {
    const flight = this.flight;
    this.status.classList.toggle('show', !!flight);
    if (!flight) { this.statusKey = ''; this.status.textContent = ''; return; }
    const remaining = balloonSecondsToLanding(flight.state);
    const minutes = Math.ceil(remaining / 60);
    const altitude = Math.round(flight.state.altitude / 10) * 10;
    const wind = fmtNum(this.vehicles.wind.z, 1, 1);
    const descending = flight.state.descentElapsed !== null;
    const searching = flight.state.descentElapsed !== null
      && flight.state.descentElapsed >= flight.state.descentDuration && flight.state.altitude > 0;
    const key = `${minutes}|${altitude}|${wind}|${descending}|${searching}|${flight.finishing}`;
    if (force || key !== this.statusKey) {
      this.statusKey = key;
      this.status.textContent = flight.finishing
        ? t('balloon.recovering')
        : searching
          ? t('balloon.searchingLanding')
          : descending
          ? t('balloon.descending', { minutes, altitude, wind })
          : `${t('balloon.inFlight', { minutes, altitude, wind })} ${t('balloon.landHint')}`;
    }
  }
}
