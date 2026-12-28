import * as THREE from 'three';
import type { Game } from '../core/Game';
import { modeRules } from '../core/gameMode';
import { LANDMARKS } from '../data/landmarks';
import { toLocal } from '../geo/proj';
import { fmtDist, fmtNum, t, type TKey } from '../i18n';
import { formatKc } from '../core/util';
import { physical, type Action } from '../settings/bindings';
import { keyLabel } from '../ui/keyLabels';
import { savePhoto } from '../ui/photoAlbum';
import { droneControls } from '../vehicles/droneControls';
import { DroneFlight, type DroneFpvInput, type DroneGuide } from '../vehicles/DroneFlight';
import { droneHudText } from '../vehicles/droneHud';
import { DroneMesh } from '../vehicles/droneMesh';
import type { DroneInput, DroneVector } from '../vehicles/droneModel';
import { DRONE_RADIUS } from '../vehicles/droneSpace';
import { droneWorld } from '../vehicles/droneWorld';
import { createOrbit, followStep, headingTo, stepOrbit, stepRoute, yawCommand, type DronePlan } from './autopilot';
import { bestPack, chargePacks, DRONE_MIN_CHARGE, DRONE_PRICES, DRONE_RENT_SECONDS, hasDrone, loseDrone, readGarage, settleRent, type DroneGarage } from './garage';
import { createGimbal, GIMBAL, gimbalFov, moveGimbal, stepGimbal } from './gimbal';
import { DRONE_SIGNAL, droneSignal, smoothSignal } from './signal';
import { DRONE_ZONES, droneZoneAt, droneZoneDistance, LEGAL_CEILING, type DroneZone } from './zones';

export type DroneView = 'chase' | 'camera' | 'fpv';
export type DroneSound = 'start' | 'stop' | 'impact' | 'beep' | 'shutter';
type Choice = { label: string; action: () => void };

/** Mimo Real life mode se smí výš, dron ale zůstane v dosahu městského detailu. */
const FREE_CEILING = 400;
const SPORT = 2;
const TAKEOFF_WIND = 12;
const REACH = 2.4;
/** Odhad pokuty; zákon o civilním letectví určuje jen horní hranici. */
const ZONE_FINE = 10000;
const ZONE_GRACE = 15;

/**
 * Let dronem s kamerou (#1094). Načítá se až při otevření z telefonu. Postava celou dobu stojí na svém místě,
 * její simulace běží dál a vstup hráče přebírá dron.
 */
export class DroneMode {
  flight: DroneFlight | null = null;
  garage: DroneGarage;
  view: DroneView = 'chase';
  plan: DronePlan | null = null;
  signal = 1;
  /** háček pro zvuk: události letu; otáčky vrtulí dává `flight.thrust` */
  onSound: ((kind: DroneSound, at: DroneVector) => void) | null = null;
  private readonly hud = document.createElement('div');
  private readonly remote = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.035, 0.1), new THREE.MeshStandardMaterial({ color: 0x3a434b, roughness: 0.6 }));
  private readonly world;
  private gimbal = createGimbal();
  private input: DroneInput = { forward: 0, right: 0, vertical: 0, yaw: 0, wind: { x: 0, y: 0, z: 0 } };
  private fpvInput: DroneFpvInput | null = null;
  private command: 'none' | 'return' | 'land' | 'resume' = 'none';
  private look = { x: 0, y: 0 };
  private sport = false;
  private speedScale = 1;
  private route: { x: number; z: number }[] = [];
  private pack = 0;
  private parkedMesh: DroneMesh | null = null;
  private photoDue = false;
  /** Tento snímek se uloží jako fotka. */
  get photoPending(): boolean { return this.photoDue; }
  private leaving = false;
  private checkLeft = 0;
  private blocked = false;
  private planTime = 0;
  private zone: DroneZone | null = null;
  private zoneTime = 0;
  private zoneFined = false;
  private offered = false;
  private lostNoted = false;
  private phase = '';
  private readonly pivot = new THREE.Vector3();
  private readonly center = new THREE.Vector3();

  constructor(private readonly g: Game, raw: unknown) {
    this.garage = readGarage(raw, g.time.abs);
    this.world = droneWorld(g.collision, g.terrain);
    this.hud.id = 'drone-hud';
    g.maps.overlays.push((c, toS, s, mini) => this.drawMap(c, toS, s, mini));
    this.syncParked();
  }

  get active(): boolean { return this.flight !== null; }
  /** Dron právě spotřebovává vstup hráče (ne při sledování). */
  get piloting(): boolean { return this.leaving || (this.flight !== null && this.plan?.kind !== 'follow'); }
  /** Střed světa: kde je dron, tam se načítá a žije město. */
  get focus(): THREE.Vector3 | null {
    const p = this.flight?.state.position;
    return p ? this.center.set(p.x, p.y, p.z) : null;
  }
  get fov(): number | null {
    if (!this.flight) return null;
    if (this.view === 'fpv') return this.calm ? Math.min(85, this.garage.fpv.fov) : this.garage.fpv.fov;
    return this.view === 'camera' || this.photoDue ? gimbalFov(this.gimbal.zoom) : null;
  }
  private get calm(): boolean { return this.g.settings.reducedMotion; }
  private get strict(): boolean { return modeRules[this.g.gameMode].documentedActivities; }
  private get free(): boolean { return modeRules[this.g.gameMode].godMode || this.g.economy.isSandbox; }
  private get now(): number { return this.g.time.abs; }

  serialize(): unknown {
    const packs = [...this.garage.packs];
    if (this.flight) packs[this.pack] = this.flight.charge;
    return { ...this.garage, packs, fpv: { ...this.garage.fpv } };
  }

  // ---------- telefon ----------
  open(): void {
    if (this.leaving) return;
    if (this.flight) { this.autoMenu(); return; }
    chargePacks(this.garage, this.now);
    this.settle();
    if (!this.free && !hasDrone(this.garage, this.now)) { this.offerDrone(); return; }
    if (this.garage.parked) { this.parkedMenu(this.garage.parked); return; }
    if (this.garage.broken) { this.offerRepair(); return; }
    this.launch(null);
  }

  private settle(): void {
    const fee = settleRent(this.garage, this.now);
    if (!fee) return;
    this.g.economy.spend(fee, t('drone.fee.loss'), true);
    this.g.hud.notify(t('drone.rentSettled', { price: formatKc(fee) }), 'bad', 7000);
    this.syncParked();
  }

  private pay(price: number, label: TKey): boolean {
    if (this.free || this.g.economy.spend(price, t(label))) return true;
    this.g.hud.notify(t('drone.noMoney', { price: formatKc(price) }), 'bad');
    return false;
  }

  private offerDrone(): void {
    const { rent, buy, loss } = DRONE_PRICES;
    this.g.hud.dialog(t('drone.offer.title'), `<p>${t('drone.offer.body', { loss: formatKc(loss) })}</p><p>${t('drone.rules')}</p>`, [
      { label: t('drone.offer.rent', { price: formatKc(rent) }), action: () =>
        this.takeOffAndPay(rent, 'drone.fee.rent', () => { this.garage.rentUntil = this.now + DRONE_RENT_SECONDS; }) },
      { label: t('drone.offer.buy', { price: formatKc(buy) }), action: () =>
        this.takeOffAndPay(buy, 'drone.fee.buy', () => { this.garage.owned = true; }) },
    ]);
  }

  /** Nájem i koupě se účtují až po vzletu: když dron nevzlétne, nezmění se peníze ani sklad. */
  private takeOffAndPay(price: number, label: TKey, acquire: () => void): void {
    if (!this.free && !this.g.economy.canSpend(price)) { this.g.hud.notify(t('drone.noMoney', { price: formatKc(price) }), 'bad'); return; }
    const packs = this.garage.packs;
    this.garage.packs = [1, 1, 1];
    if (!this.launch(null)) { this.garage.packs = packs; return; }
    this.pay(price, label);
    acquire();
    this.g.save();
  }

  private offerRepair(): void {
    this.g.hud.dialog(t('drone.broken.title'), `<p>${t('drone.broken.body')}</p>`, [{
      label: t('drone.broken.repair', { price: formatKc(DRONE_PRICES.repair) }), action: () => {
        if (!this.pay(DRONE_PRICES.repair, 'drone.fee.repair')) return;
        this.garage.broken = false; this.g.hud.notify(t('drone.broken.done'), 'good'); this.g.save();
      },
    }]);
  }

  private parkedMenu(at: DroneVector): void {
    const p = this.g.player.pos, distance = Math.hypot(at.x - p.x, at.y - p.y, at.z - p.z), choices: Choice[] = [];
    if (!this.garage.broken && droneSignal(distance, this.isBlocked(at)) > DRONE_SIGNAL.weak)
      choices.push({ label: t('drone.parked.launch'), action: () => this.launch(at) });
    choices.push({ label: t('drone.parked.map'), action: () => this.g.setWaypoint({ x: at.x, z: at.z, get label() { return t('drone.parked.label'); } }) });
    choices.push({ label: t('drone.parked.lost'), action: () => this.lose() });
    this.g.hud.dialog(t('drone.parked.title'), `<p>${t('drone.parked.body', { distance: fmtDist(distance) })}</p>`, choices);
  }

  private lose(): void {
    const fee = loseDrone(this.garage);
    if (fee && !this.free) this.g.economy.spend(fee, t('drone.fee.loss'), true);
    this.g.hud.notify(fee && !this.free ? t('drone.lostFee', { price: formatKc(fee) }) : t('drone.lost'), 'bad', 7000);
    this.syncParked();
    this.g.save();
  }

  // ---------- let ----------
  /** Volné místo na zemi kousek od postavy, nejdřív před ní. */
  private pad(): DroneVector | null {
    const { pos, heading } = this.g.player;
    for (const turn of [0, 0.7, -0.7, 1.4, -1.4, 2.2, -2.2, Math.PI]) {
      const x = pos.x + Math.sin(heading + turn) * 1.6, z = pos.z + Math.cos(heading + turn) * 1.6;
      const ground = this.g.collision.groundAt(x, z, pos.y + 0.5);
      if (ground.water || Math.abs(ground.y - pos.y) > 0.8 || this.g.collision.resolve(x, z, DRONE_RADIUS + 0.1, ground.y, 0.6).hit) continue;
      return { x, y: ground.y + DRONE_RADIUS + 0.05, z };
    }
    return null;
  }

  /** Vrací, jestli dron skutečně vzlétl. */
  private launch(from: DroneVector | null): boolean {
    const g = this.g, fail = (key: TKey, params?: Record<string, string>): false => { g.hud.notify(t(key, params), 'bad', 6000); return false; };
    if (this.flight || this.leaving) return false;
    if (!g.canTravel) return fail('drone.takeoff.outdoors');
    chargePacks(this.garage, this.now);
    this.pack = bestPack(this.garage);
    const charge = this.garage.packs[this.pack];
    if (charge < DRONE_MIN_CHARGE && !this.free) return fail('drone.takeoff.battery');
    if (g.city.weather.windNow > TAKEOFF_WIND) return fail('drone.takeoff.wind', { wind: fmtNum(Math.round(g.city.weather.windNow)) });
    const home = this.pad();
    const start = from ?? home;
    if (!home || !start) return fail('drone.takeoff.obstructed');
    if (this.strict && droneZoneAt(start.x, start.z)) return fail('drone.takeoff.zone', { zone: droneZoneAt(start.x, start.z)!.code });
    const flight = new DroneFlight(start, this.world, this.free ? 1 : charge);
    Object.assign(flight.home, home);
    if (!flight.takeoff(true)) { const why = flight.takeoffFailure; flight.dispose(); return fail(why ?? 'drone.takeoff.battery'); }
    flight.state.yaw = g.rig.yaw;
    flight.ceiling = this.strict ? LEGAL_CEILING : FREE_CEILING;
    this.garage.parked = null;
    this.syncParked();
    this.flight = flight;
    this.view = 'chase'; this.plan = null; this.route = []; this.sport = false; this.speedScale = 1; this.signal = 1;
    this.gimbal = createGimbal();
    this.zone = null; this.zoneTime = 0; this.zoneFined = false; this.offered = false; this.lostNoted = false; this.checkLeft = 0; this.phase = 'takeoff';
    g.scene.add(flight.mesh.root, this.remote);
    document.body.appendChild(this.hud);
    this.refreshHud();
    this.onSound?.('start', start);
    const { rain, snow } = g.city.weather.p;
    if (rain > 0.15 || snow > 0.15) g.hud.notify(t('drone.wet'), 'info', 6000);
    return true;
  }

  /** Před ostatními systémy: vezme vstup hráče a zbytek snímku před nimi schová. */
  readInput(): void {
    if (!this.flight) { if (this.leaving) this.g.input.mute(); return; }
    const input = this.g.input, weather = this.g.city.weather;
    const wind = { x: weather.windDir.x * weather.windNow, y: 0, z: weather.windDir.y * weather.windNow };
    const free = !input.uiOpen;
    this.command = 'none'; this.fpvInput = null;
    this.input = { forward: 0, right: 0, vertical: 0, yaw: 0, wind };
    this.look.x = this.look.y = 0;
    if (free && input.consume('KeyC')) this.photoDue = true;
    if (this.plan?.kind === 'follow') {
      // Pohyb patří postavě nebo vozidlu; dronu zůstává ukončení a fotka.
      if (free && input.consume('KeyG')) this.stopPlan();
      return;
    }
    if (free) {
      const phase = this.flight.mode.phase;
      const frame = droneControls(input, wind);
      this.input = frame.input;
      this.look.x = input.mouseDX; this.look.y = input.mouseDY;
      const steered = Math.abs(frame.input.forward) + Math.abs(frame.input.right) + Math.abs(frame.input.vertical) > 0.4;
      if (frame.command === 'return') this.command = phase === 'returning' ? 'resume' : 'return';
      else if (frame.command === 'land') this.command = phase === 'landing' ? 'resume' : 'land';
      else if (steered && (this.plan || phase === 'returning') && this.signal > DRONE_SIGNAL.weak) { this.stopPlan(); this.command = 'resume'; }
      if (this.command !== 'none' && this.plan) this.stopPlan();
      if (input.pressed('KeyV')) this.nextView();
      if (input.pressed('KeyX')) { this.sport = !this.sport; this.g.hud.notify(t(this.sport ? 'drone.sportOn' : 'drone.sportOff'), 'info'); }
      if (input.wheel) this.gimbal = moveGimbal(this.gimbal, 0, -input.wheel);
      if (this.view === 'fpv') {
        const s = this.garage.fpv, mx = this.look.x / 28, my = this.look.y / 28;
        this.fpvInput = { settings: this.calm ? { ...s, acro: false } : s, sticks: {
          pitch: frame.input.forward - my, roll: frame.input.right + (s.acro && !this.calm ? mx : 0),
          yaw: frame.input.yaw + (s.acro && !this.calm ? 0 : mx), throttle: frame.input.vertical } };
      }
      if (input.pressed('KeyF')) this.autoMenu();
    } else if (this.view === 'fpv') this.fpvInput = { settings: { ...this.garage.fpv, acro: false }, sticks: { pitch: 0, roll: 0, yaw: 0, throttle: 0 } };
    input.mute();
  }

  private nextView(): void {
    this.view = this.view === 'chase' ? 'camera' : this.view === 'camera' ? 'fpv' : 'chase';
    if (this.view === 'fpv') { this.stopPlan(); if (this.strict) this.g.hud.notify(t('drone.fpvRule'), 'info', 6000); }
  }

  /** Volá Game po kameře hráče a před výběrem interakce. */
  update(dt: number): void {
    this.offerPickup();
    const f = this.flight, g = this.g;
    if (!f || this.leaving) return;
    const mode = g.player.mode, follow = this.plan?.kind === 'follow';
    if (!g.outdoors || !(mode === 'foot' || (follow && mode === 'vehicle'))) { this.recall(); return; }
    if (mode === 'foot') g.player.avatar.holdRemote();
    this.placeRemote(mode === 'foot');

    this.checkLeft -= dt;
    if (this.checkLeft <= 0) { this.checkLeft = 0.25; this.check(0.25); }
    const p0 = f.state.position, pilot = g.player.pos;
    this.signal = smoothSignal(this.signal, droneSignal(Math.hypot(p0.x - pilot.x, p0.y - pilot.y, p0.z - pilot.z), this.blocked), dt);
    if (this.signal < DRONE_SIGNAL.lost && f.mode.phase === 'flying') {
      this.stopPlan(); if (this.view === 'fpv') this.view = 'camera';
      this.command = 'return'; this.lostNoted = true;
      g.hud.notify(t('drone.signalLost'), 'bad', 6000); this.onSound?.('beep', p0);
    }
    const guide = this.guide(dt);
    this.speedScale += ((this.sport ? SPORT : 1) - this.speedScale) * Math.min(1, dt * 2);
    const input = { ...this.input, scale: this.speedScale };
    if (!guide && this.view !== 'fpv') this.steerView(input, dt);
    const cold = Math.max(0, Math.min(1, (5 - g.city.weather.temp) / 15));
    f.drain = (this.view === 'fpv' ? 2.2 : 1) * (this.sport ? 1.3 : 1) * (1 + 0.3 * cold);
    // Do nenačteného místa dron nevletí, počká na jeho domy.
    const loaded = g.world.isAreaLoaded(p0.x, p0.z, 60);
    if (loaded) f.update(dt, input, this.command, guide, this.fpvInput);
    this.command = 'none';
    f.cameraPitch = this.gimbal.pitch;
    this.gimbal = stepGimbal(this.gimbal, dt);
    this.afterStep(f);
    if (this.flight) { this.placeCamera(dt); this.refreshHud(); }
  }

  /** Myš a pravá páčka: do stran otáčejí dron, nahoru a dolů naklánějí kameru. */
  private steerView(input: DroneInput, dt: number): void {
    const f = this.flight!, turn = this.look.x * 0.0032 / Math.max(1, this.gimbal.zoom);
    if (turn && f.mode.phase !== 'landed') f.state = { ...f.state, yaw: f.state.yaw - Math.max(-3 * dt, Math.min(3 * dt, turn)) };
    this.gimbal = moveGimbal(this.gimbal, -this.look.y * 0.0026 / this.gimbal.zoom, 0);
    input.yaw /= Math.max(1, this.gimbal.zoom);
  }

  private guide(dt: number): DroneGuide | null {
    const f = this.flight!, plan = this.plan;
    if (!plan || f.mode.phase !== 'flying') return null;
    const p = f.state.position, g = this.g;
    this.planTime += dt;
    const driving = g.player.mode === 'vehicle';
    const step = plan.kind === 'orbit' ? stepOrbit(plan, p) : plan.kind === 'route' ? stepRoute(plan, p) : followStep(g.player.pos, g.rig.yaw, driving);
    if (plan.kind === 'follow') {
      if (g.player.mode === 'foot' && g.player.onGround) { const q = g.player.pos; Object.assign(f.home, { x: q.x, y: q.y + DRONE_RADIUS + 0.05, z: q.z }); }
      if (Math.hypot(p.x - g.player.pos.x, p.z - g.player.pos.z) > 220) { this.stopPlan(); g.hud.notify(t('drone.followLost'), 'bad'); return null; }
    }
    if (step.done || (plan.kind !== 'follow' && this.planTime > 420)) {
      this.stopPlan();
      g.hud.notify(t(!step.done ? 'drone.planStuck' : plan.kind === 'orbit' ? 'drone.orbitDone' : 'drone.routeDone'), step.done ? 'good' : 'bad');
      return null;
    }
    const wanted = headingTo(p, step.look ?? step.target);
    const flat = step.look ? Math.hypot(step.look.x - p.x, step.look.z - p.z) : 0;
    if (step.look && flat > 0.5) this.gimbal = { ...this.gimbal, targetPitch: Math.max(GIMBAL.min, Math.min(GIMBAL.max, Math.atan2(step.look.y - p.y, flat))) };
    return { target: step.target, speed: step.speed, yaw: step.look || Math.hypot(step.target.x - p.x, step.target.z - p.z) > 2 ? yawCommand(f.state.yaw, wanted) : 0 };
  }

  private stopPlan(): void {
    if (this.plan?.kind === 'follow') this.g.rig.snap();
    this.plan = null;
  }

  private isBlocked(at: DroneVector): boolean {
    const p = this.g.player.pos;
    return this.g.collision.rayDistance3d(p.x, p.y + 1.6, p.z, at.x, at.y, at.z) !== null;
  }

  /** Dražší dotazy čtyřikrát za sekundu: výhled na dron, zóny a baterie. */
  private check(dt: number): void {
    const f = this.flight!, p = f.state.position, g = this.g;
    this.blocked = this.isBlocked(p);
    // Návrat vede nad okolní zástavbou, nejvýš do povolené výšky.
    f.returnAltitude = Math.min(f.home.y + Math.min(f.ceiling - 10, 45), Math.max(p.y, f.home.y + 35));
    const zone = droneZoneAt(p.x, p.z);
    if (zone && zone !== this.zone) { g.hud.notify(t('drone.zoneIn', { zone: zone.code, name: t(`drone.zone.${zone.id}`) }), this.strict ? 'bad' : 'info', 7000); this.onSound?.('beep', p); }
    this.zone = zone;
    if (zone && this.strict && !this.zoneFined && g.settings.trafficRules === 'fines' && !g.economy.isSandbox) {
      this.zoneTime += dt;
      if (this.zoneTime > ZONE_GRACE) {
        this.zoneFined = true;
        g.economy.spend(ZONE_FINE, t('drone.fee.zone'), true);
        g.hud.notify(t('drone.zoneFine', { price: formatKc(ZONE_FINE), zone: zone.code }), 'bad', 9000);
      }
    }
    if (f.mode.offerReturn && !this.offered) {
      this.offered = true;
      g.hud.notify(t('drone.lowBattery', { key: this.key('KeyG') }), 'bad', 7000); this.onSound?.('beep', p);
    }
  }

  private afterStep(f: DroneFlight): void {
    const g = this.g, limit = this.view === 'fpv' ? 4 : 6;
    if (f.impact > limit && !f.crashed && (this.view === 'fpv' || this.sport)) {
      f.crash(); this.garage.broken = true; this.stopPlan(); this.view = 'chase';
      g.hud.notify(t('drone.crash'), 'bad', 6000); this.onSound?.('impact', f.state.position);
    }
    if (f.crashed && f.charge <= 0) this.garage.broken = true;
    const phase = f.crashed ? 'crashed' : f.mode.phase;
    if (phase !== this.phase) {
      this.phase = phase;
      if (phase === 'returning') { this.stopPlan(); if (this.view === 'fpv') this.view = 'camera'; if (!this.lostNoted) g.hud.notify(t('drone.returning'), 'info'); this.lostNoted = false; }
      if (phase === 'landing') { this.stopPlan(); if (this.view === 'fpv') this.view = 'camera';
        if (f.mode.reason) g.hud.notify(t(f.mode.reason === 'battery' ? 'drone.landBattery' : 'drone.landWind'), 'bad', 6000); }
    }
    if (f.landingLost && !f.crashed && f.mode.phase === 'landing') {
      // Uprostřed řeky není kam dosednout: řídí hráč. S dostatkem baterie se přistání zruší, jinak dosedne sám, jakmile bude břeh blízko.
      f.landingLost = false;
      if (f.mode.reason === null) f.mode = { phase: 'flying', offerReturn: false, reason: null };
      if (!this.lostNoted) { this.lostNoted = true; g.hud.notify(t('drone.noShore'), 'bad', 6000); }
    }
    if (f.mode.phase === 'landed') this.finish(f);
  }

  private finish(f: DroneFlight): void {
    const p = f.state.position, me = this.g.player.pos, distance = Math.hypot(p.x - me.x, p.y - me.y, p.z - me.z);
    this.garage.packs[this.pack] = f.charge; this.garage.chargedAt = this.now;
    if (f.landingLost) {
      this.lose();
    } else if (distance > 6) {
      this.garage.parked = { ...p };
      this.g.hud.notify(t(this.garage.broken ? 'drone.fell' : 'drone.landedAway', { distance: fmtDist(distance) }), 'info', 8000);
    } else this.g.hud.notify(t(this.garage.broken ? 'drone.packedBroken' : 'drone.packed'), this.garage.broken ? 'bad' : 'good');
    this.onSound?.('stop', p);
    this.leave(distance > 150);
    this.g.save();
  }

  /** Postava přešla jinam (interiér, metro, zadržení): dron se vrátí a sbalí bez hráče. */
  private recall(): void {
    const f = this.flight!;
    this.garage.packs[this.pack] = Math.max(0, f.charge - 0.05); this.garage.chargedAt = this.now;
    this.onSound?.('stop', f.state.position);
    this.g.hud.notify(t('drone.recalled'), 'info');
    this.leave(false);
  }

  private leaveTimer: ReturnType<typeof setTimeout> | null = null;
  private clearLeaveTimer(): void {
    if (this.leaveTimer !== null) { clearTimeout(this.leaveTimer); this.leaveTimer = null; }
  }

  /** Vrátí pohled k postavě; z dálky přes zatmění, než se její okolí načte. */
  private leave(far: boolean): void {
    this.clearLeaveTimer();
    const flight = this.flight;
    const end = (deferred = false) => {
      if (this.flight !== flight) return;
      this.flight?.dispose(); this.flight = null;
      this.plan = null; this.photoDue = false;
      this.remote.removeFromParent(); this.hud.remove();
      this.syncParked();
      if (!deferred || !this.g.fading) this.g.rig.snap();
    };
    const fade = document.getElementById('fade');
    // Probíhá-li jiné zatmění (vstup do domu, metro), pohled se přepne pod ním a obrazovka zůstane na něm.
    if (!far || !fade || this.g.fading) {
      if (this.leaving && !this.g.fading) fade?.classList.remove('on');
      this.leaving = false;
      end();
      return;
    }
    this.leaving = true;
    fade.classList.add('on');
    this.leaveTimer = setTimeout(() => {
      this.leaveTimer = null;
      if (this.flight !== flight) {
        if (!this.g.fading) fade.classList.remove('on');
        this.leaving = false;
        return;
      }
      end(true);
      const until = performance.now() + 4000, p = this.g.player.pos;
      const wait = () => {
        if (this.g.world.isAreaLoaded(p.x, p.z, 300) || performance.now() > until) {
          if (!this.g.fading) fade.classList.remove('on');
          this.leaving = false;
        } else this.leaveTimer = setTimeout(() => { this.leaveTimer = null; wait(); }, 100);
      };
      wait();
    }, this.calm ? 0 : 360);
  }

  // ---------- odložený dron ----------
  private syncParked(): void {
    const at = this.garage.parked;
    if (!at) { this.parkedMesh?.dispose(); this.parkedMesh = null; return; }
    this.parkedMesh ??= new DroneMesh();
    this.parkedMesh.root.position.set(at.x, at.y - DRONE_RADIUS + 0.06, at.z);
    if (!this.parkedMesh.root.parent) this.g.scene.add(this.parkedMesh.root);
  }

  private offerPickup(): void {
    const at = this.garage.parked, g = this.g;
    if (!at || this.flight) return;
    const p = g.player.pos, dist = Math.hypot(at.x - p.x, at.z - p.z);
    if (this.parkedMesh) this.parkedMesh.root.visible = dist < 80;
    if (dist > REACH || Math.abs(at.y - p.y) > 2 || !g.canTravel) return;
    g.offerInteraction({ key: 'KeyE', label: t('drone.pickup'), dist, action: () => {
      this.garage.parked = null; this.syncParked();
      g.hud.notify(t(this.garage.broken ? 'drone.packedBroken' : 'drone.packed'), this.garage.broken ? 'bad' : 'good'); g.save();
    } });
  }

  // ---------- automatické lety ----------
  private subjects(): { id: string; label: string; x: number; z: number; ground: number; top: number }[] {
    const p = this.flight!.state.position, yaw = this.flight!.state.yaw;
    return LANDMARKS.filter(lm => !lm.noGameplayTarget).map(lm => {
      const [x, z] = toLocal(lm.lat, lm.lon), distance = Math.hypot(x - p.x, z - p.z);
      const off = Math.abs(Math.atan2(Math.sin(headingTo(p, { x, z }) - yaw), Math.cos(headingTo(p, { x, z }) - yaw)));
      return { lm, x, z, distance, score: distance * (1 + off) };
    }).filter(s => s.distance < 450).sort((a, b) => a.score - b.score).slice(0, 3).map(({ lm, x, z }) => {
      const ground = this.g.terrain.heightAt(x, z), samples = [-2, -1, 0, 1, 2].flatMap(i => [-2, -1, 0, 1, 2].map(j => this.g.collision.buildingSurfaceAt(x + i * 8, z + j * 8) ?? -Infinity));
      // Věže bývají mimo střed půdorysu, oblet má zabrat i je.
      const roof = Math.max(...samples);
      return { id: lm.id, label: lm.name, x, z, ground, top: Math.max(roof, ground + (lm.photoHeight ?? lm.viewHeight ?? 12)) };
    });
  }

  private start(plan: DronePlan): void {
    this.plan = plan; this.planTime = 0;
    this.setPhase('flying');
    this.view = 'camera';
  }

  private autoMenu(): void {
    const f = this.flight, g = this.g;
    if (!f || !f.airborne || f.crashed) return;
    const choices: Choice[] = [], ceiling = Math.min(f.ceiling, 150);
    if (this.plan) choices.push({ label: t('drone.auto.stop'), action: () => this.stopPlan() });
    choices.push({ label: t('drone.auto.home'), action: () => { this.stopPlan(); this.setPhase('returning'); } });
    for (const s of this.subjects()) choices.push({ label: t('drone.auto.orbit', { name: s.label }), action: () => {
      if (this.strict && droneZoneDistance(s.x, s.z) < ORBIT_MARGIN) { g.hud.notify(t('drone.auto.zone'), 'bad', 6000); return; }
      this.start(createOrbit(f.state.position, s, ceiling));
    } });
    if (this.plan?.kind !== 'follow') choices.push({ label: t('drone.auto.follow'), action: () => this.start({ kind: 'follow' }) });
    const w = g.maps.waypoint;
    if (w && this.route.length < 8) choices.push({ label: t('drone.auto.add', { name: w.label, count: fmtNum(this.route.length) }), action: () => { this.route.push({ x: w.x, z: w.z }); g.hud.notify(t('drone.auto.added', { count: fmtNum(this.route.length) }), 'good'); } });
    const points = this.route.length ? this.route : w ? [{ x: w.x, z: w.z }] : [];
    if (points.length) choices.push({ label: t('drone.auto.route', { count: fmtNum(points.length) }), action: () => {
      if (this.strict && points.some(p => droneZoneAt(p.x, p.z))) { g.hud.notify(t('drone.auto.zone'), 'bad', 6000); return; }
      const p = f.state.position, ground = this.g.terrain.heightAt(p.x, p.z);
      this.start({ kind: 'route', points: points.map(q => ({ ...q })), next: 0, height: Math.min(ground + ceiling - 10, Math.max(p.y, ground + 45)) });
      this.route = [];
    } });
    choices.push({ label: t('drone.fpv.title'), action: () => this.fpvMenu() });
    g.hud.dialog(t('drone.auto.title'), `<p>${t('drone.auto.body')}</p>`, choices);
  }
  /** Volba z nabídky: přepne let bez čekání na klávesu; vybitá baterie si návrat vynutí znovu. */
  private setPhase(phase: 'flying' | 'returning'): void {
    const f = this.flight;
    if (f?.airborne && !f.crashed) f.mode = { phase, offerReturn: false, reason: null };
  }

  private fpvMenu(): void {
    const s = this.garage.fpv, next = (value: number, steps: number[]) => steps[(steps.findIndex(x => Math.abs(x - value) < 1e-6) + 1) % steps.length];
    const set = (change: Partial<typeof s>) => { Object.assign(s, change); this.fpvMenu(); };
    this.g.hud.dialog(t('drone.fpv.title'), `<p>${t(this.calm ? 'drone.fpv.calm' : 'drone.fpv.body', { key: this.key('KeyV') })}</p>`, [
      { label: t(s.acro ? 'drone.fpv.acro' : 'drone.fpv.level'), action: () => set({ acro: !s.acro }) },
      { label: t('drone.fpv.angle', { value: fmtNum(s.angle) }), action: () => set({ angle: next(s.angle, [0, 15, 25, 35, 45]) }) },
      { label: t('drone.fpv.fov', { value: fmtNum(s.fov) }), action: () => set({ fov: next(s.fov, [70, 85, 100, 120]) }) },
      { label: t('drone.fpv.rate', { value: fmtNum(Math.round(s.rate * 100)) }), action: () => set({ rate: next(s.rate, [0.5, 0.75, 1, 1.25, 1.5]) }) },
      { label: t('drone.fpv.expo', { value: fmtNum(Math.round(s.expo * 100)) }), action: () => set({ expo: next(s.expo, [0, 0.2, 0.4, 0.6, 0.8]) }) },
    ]);
  }

  // ---------- obraz ----------
  private placeCamera(dt: number): void {
    const f = this.flight!, p = f.state.position, camera = this.g.camera, yaw = f.state.yaw;
    const shot = this.photoDue && this.view === 'chase';
    f.mesh.root.visible = this.view === 'chase' && !shot;
    if (this.view === 'fpv' && f.acro) {
      const tilt = this.garage.fpv.angle * Math.PI / 180;
      camera.position.set(p.x, p.y, p.z);
      if (this.calm) camera.quaternion.setFromEuler(new THREE.Euler(tilt * 0.4, yaw + Math.PI, 0, 'YXZ'));
      else camera.quaternion.copy(f.acro.attitude).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt, Math.PI, 0, 'YXZ')));
    } else if (this.view !== 'chase' || shot) {
      // Závěs vyrovnává náklon dronu, obzor zůstává vodorovný.
      camera.position.set(p.x + Math.sin(yaw) * 0.08, p.y - 0.06, p.z + Math.cos(yaw) * 0.08);
      camera.quaternion.setFromEuler(new THREE.Euler(this.gimbal.pitch, yaw + Math.PI, 0, 'YXZ'));
    } else {
      const wanted = new THREE.Vector3(p.x - 3 * Math.sin(yaw), p.y + 1, p.z - 3 * Math.cos(yaw));
      const wall = this.g.collision.rayDistance3d(p.x, p.y, p.z, wanted.x, wanted.y, wanted.z);
      if (wall !== null) wanted.sub(this.pivot.set(p.x, p.y, p.z)).setLength(Math.max(0.6, wall - 0.3)).add(this.pivot);
      wanted.y = Math.max(wanted.y, this.g.collision.groundAt(wanted.x, wanted.z, wanted.y + 0.5).y + 0.3);
      // Plynulý dojezd jen v otáčení a výšce, vzdálenost od dronu drží pevně.
      if (camera.position.distanceTo(wanted) < 6 && !this.calm) camera.position.lerp(wanted, 1 - Math.exp(-14 * dt)); else camera.position.copy(wanted);
      camera.lookAt(p.x, p.y + 0.15, p.z);
    }
    camera.updateMatrixWorld();
    if (this.photoDue) {
      camera.fov = this.fov ?? camera.fov; camera.updateProjectionMatrix();
      this.onSound?.('shutter', p);
      this.g.photo.shoot();
    }
  }

  /** Hned po vykreslení, dokud plátno drží snímek z kamery dronu. */
  afterRender(): void {
    if (!this.photoDue) return;
    this.photoDue = false;
    if (!this.flight) return;
    const source = this.g.renderer.domElement, copy = document.createElement('canvas');
    copy.width = source.width; copy.height = source.height;
    copy.getContext('2d')!.drawImage(source, 0, 0);
    copy.toBlob(blob => {
      if (!blob) return;
      savePhoto(copy, blob).then(() => { this.photos++; this.g.hud.notify(t('drone.photoSaved'), 'good'); }, () => this.g.hud.notify(t('studio.albumError'), 'bad'));
    }, 'image/png');
  }
  /** počet fotek uložených do alba od načtení (testy) */
  photos = 0;

  private placeRemote(visible: boolean): void {
    const { viewPos: pos, heading, avatar } = this.g.player;
    this.remote.visible = visible && !avatar.firstPerson;
    this.remote.position.set(pos.x + Math.sin(heading) * 0.34, pos.y + 1.12, pos.z + Math.cos(heading) * 0.34);
    this.remote.rotation.set(0.5, heading, 0, 'YXZ');
  }

  private key(action: Action): string { return keyLabel(physical(this.g.input.bindings, action)); }

  refreshHud(): void {
    const f = this.flight;
    if (!f) return;
    const p = f.state.position, stats = droneHudText(p, f.home, this.g.terrain.heightAt(p.x, p.z), f.charge, this.signal, this.g.city.weather.windNow);
    const state = f.crashed ? t('drone.state.crashed') : f.mode.phase === 'returning' ? t('drone.state.returning') : f.mode.phase === 'landing' ? t('drone.state.landing')
      : this.plan?.kind === 'orbit' ? t('drone.state.orbit', { name: this.plan.label, percent: fmtNum(Math.min(100, Math.max(0, Math.round(this.plan.travelled / Math.PI * 50)))) })
      : this.plan?.kind === 'route' ? t('drone.state.route', { next: fmtNum(this.plan.next + 1), count: fmtNum(this.plan.points.length) })
      : this.plan ? t('drone.state.follow', { key: this.key('KeyG') })
      : t(this.view === 'fpv' ? 'drone.state.fpv' : this.view === 'camera' ? 'drone.state.camera' : 'drone.state.chase');
    const warn = this.zone ? t('drone.warn.zone', { zone: this.zone.code }) : this.signal < DRONE_SIGNAL.weak ? t('drone.warn.signal')
      : p.y - this.g.terrain.heightAt(p.x, p.z) > f.ceiling - 1 ? t('drone.warn.ceiling', { height: fmtDist(f.ceiling) }) : '';
    const keys = this.g.input.touchMode || this.plan?.kind === 'follow' ? '' : t('drone.keys', { view: this.key('KeyV'), photo: this.key('KeyC'), auto: this.key('KeyF'), home: this.key('KeyG'), land: this.key('KeyR'), sport: this.key('KeyX') });
    const lines: [string, string][] = [['stats', stats], ['state', state], ['warn', warn], ['keys', keys]];
    if (this.hud.childElementCount !== lines.length) this.hud.replaceChildren(...lines.map(([name]) => { const el = document.createElement('div'); el.className = name; return el; }));
    lines.forEach(([, text], i) => { const el = this.hud.children[i] as HTMLElement; if (el.textContent !== text) el.textContent = text; el.hidden = !text; });
  }

  private drawMap(c: CanvasRenderingContext2D, toS: (x: number, z: number) => [number, number], scale: number, mini: boolean): void {
    if (!this.flight && !this.garage.parked) return;
    c.save();
    for (const { points, code } of DRONE_ZONES) {
      c.beginPath();
      points.forEach(([x, z], i) => { const [sx, sy] = toS(x, z); if (i) c.lineTo(sx, sy); else c.moveTo(sx, sy); });
      c.closePath();
      c.fillStyle = 'rgba(214, 64, 52, .16)'; c.fill();
      c.strokeStyle = 'rgba(214, 64, 52, .9)'; c.lineWidth = mini ? 1 : 2; c.stroke();
      if (!mini && scale > 0.12) {
        const [sx, sy] = toS(points.reduce((s, p) => s + p[0], 0) / points.length, points.reduce((s, p) => s + p[1], 0) / points.length);
        c.fillStyle = '#b3261e'; c.font = '600 13px Signika, system-ui'; c.textAlign = 'center'; c.fillText(code, sx, sy);
      }
    }
    const at = this.flight?.state.position ?? this.garage.parked!;
    const [x, y] = toS(at.x, at.z);
    c.beginPath(); c.arc(x, y, mini ? 4 : 7, 0, Math.PI * 2);
    c.fillStyle = '#f4b942'; c.fill(); c.strokeStyle = '#14181e'; c.lineWidth = 2; c.stroke();
    c.restore();
  }
}

/** Oblet v Real life mode musí celý zůstat mimo zakázaný prostor. */
const ORBIT_MARGIN = 100;
