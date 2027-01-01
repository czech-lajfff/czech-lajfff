import type { Waypoint } from '../activities/Activities';
import type { GameCtx } from '../core/ctx';
import type { SceneSpot } from '../city/sceneWatch';
import { Vehicle, type VehicleManager } from '../vehicles/Vehicles';
import { slotKey } from '../vehicles/StreetParking';
import type { RoadGraph } from '../roads/RoadGraph';
import type { Traffic } from '../roads/Traffic';
import type { RoadMissions } from './RoadMissions';
import type { DutyHost, DutySlot, ServiceDuty } from './ServiceDuty';
import type { Mission, Point } from './MissionRunner';
import type { DressWeather } from '../people/generator';
import type { AmbulanceScene } from './AmbulanceScene';
import { t } from '../i18n';
import { loadLate } from '../core/loadLate';
import { distance2D } from '../core/util';
import { newYearZone } from '../attractions/newYearZone';
import { wageLine } from '../activities/wage';
import { AMBULANCE_HOURLY_RATE, ambulanceRating, emsDispatch, emsFootSteps, emsObjectives, emsSteps, type EmsCall, type EmsPlaces, type EmsStep } from './emsDispatch';
import { canContinueEmsOnFoot, canExitForEms, findEntrance, loadingPoint, LOADING_RADIUS, type Entrance } from './emsSceneLogic';
import { kerbSpot } from './incidentSites';
import { careerRank } from './career';

/** Od této vzdálenosti jsou načtené budovy i mobiliář a pacient dostane konkrétní místo na chodníku. */
const SETTLE_DISTANCE = 160;
/** volno od středu zaparkovaného auta k pacientovi (m) */
const PARKED_CLEARANCE = 5.5;
const PUSH_REACH = 3.5;
const OWNER = 'ems';
/** Kolemjdoucí nechávají posádce a nosítkům tolik místa (m). */
const SCENE_RADIUS = 3.8;
/** Dál od pacienta už sanitka stojí jinde a cesta k ní se volná nedrží (m). */
const WAY_LIMIT = 16;
/** Kde u příjmu čeká zdravotník: vzdálenost od sanitky. */
const DESK_RINGS = [9, 11, 13, 7];

type Plan = NonNullable<ReturnType<typeof emsDispatch>>;

interface Call extends EmsCall {
  steps: EmsStep[];
  id: string;
  seed: number;
  ambulance: Vehicle;
  places: EmsPlaces;
  patient: (Point & { heading: number }) | null;
  entrance?: Entrance | null;
  decided: boolean;
  mistakes: number;
}

/** Výjezd záchranky od výzvy přes vyšetření a rozhodnutí na místě po předání na příjmu. */
export class AmbulanceJob implements DutyHost {
  readonly kind = 'ambulance';
  /** Placená služba v Real life; bez ní se výzva přijímá ve voze. */
  duty: Pick<ServiceDuty, 'available' | 'callFinished'> | null = null;
  /** Sanitka přistavená na celou službu. */
  private post: Vehicle | null = null;
  /** Vyhlášený výjezd ve službě: začne, jakmile je hráč ve voze. */
  private alarm: { plan: Plan; seed: number } | null = null;
  private sequence = 0;
  private loading = false;
  private call: Call | null = null;
  scene: AmbulanceScene | null = null;
  /** Sanitka stojí bez řidiče a auta ji objíždějí. */
  private standing = false;
  /** Hráč má ruce na madle nosítek. */
  private gripping = false;
  /** Uvolní místo zásahu kolemjdoucím. */
  private openScene: (() => void) | null = null;
  private spot: SceneSpot | null = null;

  constructor(private ctx: GameCtx, private vm: VehicleManager, private jobs: RoadMissions,
    private sceneArgs: ConstructorParameters<typeof AmbulanceScene>, private graph: () => RoadGraph | null,
    private parkedNear: (x: number, z: number, r: number) => readonly Point[],
    private traffic: () => Pick<Traffic, 'addIncident' | 'releaseOwner'> | null,
    private setPoint: (at: Waypoint | null) => void = () => {}) {}

  /** Další výzva pro testy s pevným semínkem. */
  seedNext(seed: number): void { this.sequence = seed - 1; }

  /** Aktuální krok a místa případu; null mimo výjezd. */
  get state(): { step: EmsStep; places: EmsPlaces; kind: string; transport: boolean; street: string } | null {
    const c = this.call, m = this.mission();
    return c && m ? { step: c.steps[m.step], places: c.places, kind: c.kind.id, transport: c.kind.transport, street: c.site.street } : null;
  }

  get dutyVehicle(): Vehicle | null { return this.call?.ambulance ?? this.post; }
  get onCall(): boolean { return !!this.call || !!this.alarm; }
  get waiting(): boolean { return !!this.alarm && !this.call && !this.loading && !this.aboard; }
  standDown(): void {
    if (!this.waiting) return;
    this.endAlarm();
    if (this.post) this.post.beacons = false;
  }
  get aboard(): boolean { return !!this.post && this.vm.current === this.post; }

  /** Nástup do služby: sanitka stojí u stanice, záchranář je v pracovním. */
  begin(slot: DutySlot): boolean {
    if (this.post || this.onCall || this.loading) return false;
    this.post = new Vehicle('ambulance', slot.x, slot.z, slot.h, '#fff', true);
    this.post.paid = true;
    this.post.slot = slotKey(slot.x, slot.z); // na jeho místě pak nestojí zaparkované auto
    this.vm.addVehicle(this.post);
    this.ctx.player.avatar.setDuty('ems');
    return true;
  }

  /** Výjezd během služby jede od místa, kde sanitka zrovna stojí. */
  dispatch(): boolean {
    const van = this.post;
    if (!van || this.onCall || this.jobs.busy(this)) return false;
    const seed = ++this.sequence, plan = this.plan(seed, van);
    if (!plan) return false;
    this.alarm = { plan, seed };
    van.beacons = true;
    this.announce(plan);
    if (!this.aboard) this.setPoint({ x: van.pos.x, z: van.pos.z, get label() { return t('ems.toVan'); } });
    return true;
  }

  end(): boolean {
    if (this.onCall || this.aboard) return false;
    if (this.post) {
      this.vm.removeVehicle(this.post);
      this.post = null;
      this.ctx.player.avatar.setDuty(null);
    }
    return true;
  }

  private endAlarm(): void {
    if (this.alarm) this.setPoint(null);
    this.alarm = null;
  }

  /** Ve službě výzva čeká na posádku ve voze; o potopenou sanitku záchranář přijde a služba skončí. */
  private standBy(): boolean {
    const van = this.post;
    if (!van) return false;
    if (!van.model.root.parent) {
      this.endAlarm();
      this.duty?.callFinished('ambulance', 'cancelled', false);
    } else if (this.alarm && this.aboard && !this.loading) void this.accept(this.alarm);
    return true;
  }

  private mission(): Mission | null {
    const m = this.jobs.current;
    return m && this.call?.id === m.id ? m : null;
  }

  private get weather(): DressWeather { return this.sceneArgs[3](); }

  private get acting(): boolean {
    return this.ctx.player.mode === 'foot' && !this.vm.current && !this.ctx.input.uiOpen && this.ctx.input.isDown('KeyE');
  }

  update(dt: number): void {
    this.scene?.update(dt);
    const m = this.mission(), c = this.call;
    const step = m && c ? c.steps[m.step] : null;
    if (c) { this.standInLane(c); this.followBed(c, step); }
    if (c) this.ctx.player.workPose = (step === 'check' || step === 'lift') && this.acting ? 'kneel' : this.pushing(step) ? 'push' : null;
    const pushing = this.pushing(step), { player } = this.ctx;
    if (pushing) {
      this.scene!.push(player.viewPos, player.heading, dt);
      // Kolize drží tělo na terénu, dlažba je nad ním; bez toho by nohy vedle nosítek zapadly.
      const root = player.avatar.root.position;
      root.y = Math.max(player.viewPos.y, this.sceneArgs[2](root.x, root.z));
      player.avatar.setWork(this.scene!.handsOn(player.avatar.root, -1));
    } else if (this.gripping) player.avatar.setWork(null);
    this.gripping = pushing;
    if (m && c && step) {
      if (this.ctx.player.workPose === 'kneel') {
        const p = this.ctx.player, at = c.places.patient;
        p.heading = Math.atan2(at.x - p.pos.x, at.z - p.pos.z);
      }
      if ((step === 'drive' || step === 'check') && !c.patient && distance2D(c.ambulance.pos, c.site) < SETTLE_DISTANCE) this.settle(c);
      if (step === 'decide') this.offerDecision(c, m);
      return;
    }
    if (this.standBy()) return;
    if (this.jobs.busy() || this.vm.current?.kind !== 'ambulance' || Math.abs(this.vm.current.speed) >= 0.8) return;
    this.ctx.offerInteraction({ key: 'KeyE', dist: 0, label: t('ems.accept'), action: () => {
      if (this.duty?.available) this.ctx.hud.notify(t('ems.atStation'), 'info', 8000);
      else void this.accept();
    } });
  }

  /** Hráč drží nosítka: jde pěšky v kroku převozu a je u nich. */
  private pushing(step: EmsStep | null): boolean {
    const p = this.ctx.player, bed = this.scene?.bed;
    return (step === 'push' || step === 'bring') && !!bed && p.mode === 'foot' && !this.vm.current && distance2D(p.pos, bed) < PUSH_REACH;
  }

  /** Volné místo na chodníku; když u ulice žádné není, hledá se nejbližší průchozí bod. */
  private settle(c: Call): void {
    if (!this.ctx.world.travelReady(c.site.x, c.site.z, 40)) return;
    this.ctx.world.prepareSite?.(c.site.x, c.site.z);
    const col = this.ctx.collision;
    // Zaparkované auto vedle pacienta by zakrylo ošetření a překáželo nosítkům.
    const cars = this.parkedNear(c.site.x, c.site.z, 36);
    const spot = kerbSpot(c.site, { groundAt: (x, z) => col.streetAt(x, z), resolve: (x, z, r, y, h) => col.resolve(x, z, r, y, h) }, 0.9, c.seed % 2 ? 1 : -1, p => Math.min(...cars.map(car => distance2D(car, p)), Infinity), PARKED_CLEARANCE) ?? col.freeSpot(c.site.x, c.site.z, 0.6, 16) ?? c.site;
    c.patient = { x: spot.x, z: spot.z, heading: c.site.heading };
    // Sanitka má zastavit u pacienta, ne až 24 m od něj: místo dojezdu se posune po vozovce na jeho úroveň.
    const sx = Math.sin(c.site.heading), sz = Math.cos(c.site.heading), along = (spot.x - c.site.x) * sx + (spot.z - c.site.z) * sz;
    c.places = { ...c.places, patient: c.patient, scene: { x: c.site.x + sx * along, z: c.site.z + sz * along } };
    this.openScene?.();
    this.watch({ x: spot.x, y: col.streetAt(spot.x, spot.z).y, z: spot.z, radius: SCENE_RADIUS });
    this.scene!.show({ patient: c.patient, posture: c.kind.posture, seed: c.seed });
    this.replan(c);
  }

  /** Přepočítá zbývající cíle po upřesnění míst nebo po rozhodnutí. */
  private replan(c: Call, limit?: number): void {
    const m = this.mission();
    if (!m) return;
    this.jobs.replan(m.id, emsObjectives(c.kind, c.steps, c.places, m.objectives.slice(0, m.step)), emsFootSteps(c.steps), limit);
  }

  private offerDecision(c: Call, m: Mission): void {
    const p = this.ctx.player;
    const dist = distance2D(p.pos, c.places.patient);
    if (p.mode !== 'foot' || this.vm.current || this.ctx.input.uiOpen || dist > 3) return;
    this.ctx.offerInteraction({ key: 'KeyE', dist, priority: true, label: t('ems.decide'), action: () => this.decide(c, m.id) });
  }

  private decide(c: Call, id: string): void {
    const findings = c.kind.checks.map(check => `<li>${t(check.finding)}</li>`).join('');
    const choose = (transport: boolean) => {
      if (this.jobs.current?.id !== id || c.decided) return;
      if (transport !== c.kind.transport) {
        // Lékař na telefonu rozhodnutí opraví; pacientovi to neublíží, posádka jen přijde o hvězdu.
        if (!c.mistakes) c.mistakes++;
        this.ctx.hud.notify(t(c.kind.transport ? 'ems.advice.transport' : 'ems.advice.stay'), 'info', 7000);
      }
      c.decided = true;
      if (!c.kind.transport) {
        c.steps = emsSteps(c.kind, false);
        this.replan(c);
        this.scene!.returnBed(loadingPoint(c.ambulance.pos, c.ambulance.heading));
      }
      else this.jobs.radio.send(() => t('ems.notice', { hospital: t(c.hospital.label), kind: t(c.kind.id) }));
    };
    this.ctx.hud.dialog(t('ems.decide.title'), `<p>${t(c.kind.id)}</p><ul>${findings}</ul><p>${t('ems.decide.text')}</p>`, [
      { label: t('ems.decide.transport'), action: () => choose(true) },
      { label: t('ems.decide.stay'), action: () => choose(false) },
    ]);
  }

  private plan(seed: number, van: Vehicle): Plan | null {
    const graph = this.graph(), w = this.weather;
    return graph && emsDispatch(seed, careerRank(this.jobs.ratings.ambulance), van.pos,
      { temp: w.temp, month: this.ctx.time.today.m, hour: this.ctx.time.hours, snow: (w.snowCover ?? 0) > 0.2 }, graph, p => newYearZone(this.ctx.time, p));
  }

  private announce(c: Plan): void {
    this.jobs.radio.send(() => t('ems.call', { place: c.site.street, kind: t(c.kind.id),
      priority: t(c.kind.urgent ? 'ems.urgent' : 'ems.standard') }));
  }

  /** Bez `alarm` si výzvu bere hráč sám ve stojící sanitce. */
  private async accept(alarm?: { plan: Plan; seed: number }): Promise<void> {
    if (this.loading) return;
    const vehicle = this.vm.current;
    if (!this.scene) {
      this.loading = true;
      try {
        const { AmbulanceScene } = await loadLate(() => import('./AmbulanceScene'));
        this.scene = new AmbulanceScene(...this.sceneArgs);
      } catch {
        this.ctx.hud.notify(t('ui.lateLoadFailed'), 'bad');
        if (alarm) {
          this.endAlarm();
          this.duty?.callFinished('ambulance', 'cancelled', true);
        }
        return;
      } finally {
        this.loading = false;
      }
    }
    if (this.vm.current !== vehicle || vehicle?.kind !== 'ambulance' || (!alarm && Math.abs(vehicle.speed) >= 0.8) || this.jobs.busy(this)) return;
    const seed = alarm?.seed ?? ++this.sequence, plan = alarm?.plan ?? this.plan(seed, vehicle);
    if (!plan) { this.ctx.hud.notify(t('ems.noCall')); return; }
    const c: Call = { ...plan, steps: [...plan.steps], id: '', seed, ambulance: vehicle, patient: null, decided: false, mistakes: 0,
      places: { scene: plan.site, patient: plan.site, loading: plan.site, hospital: plan.hospital, desk: plan.hospital } };
    const ok = this.jobs.start('ambulance', plan.spec, {
      target: step => this.target(c, step),
      timer: m => m.limit - m.clock,
      // Mzda je za skutečně odpracovaný čas od přijetí po předání; škody a chyby sníží jen hodnocení.
      // Ve službě se platí celý její čas najednou, ne jednotlivé výjezdy.
      rate: m => ({ ...ambulanceRating(m.clock, m.limit, c.mistakes, m.worked), ...(alarm && { pay: 0, protectedPay: 0 }) }),
      step: m => this.advanced(c, m),
      canExit: (m, v) => canExitForEms(v.speed, v.pos, this.footPlace(c, m.step)),
      allowFoot: () => canContinueEmsOnFoot(this.ctx.player.pos, c.places.patient, c.ambulance.pos),
      // Přeložit pacienta jde, až kolega přiveze nosítka.
      holding: () => this.acting && (c.steps[this.mission()?.step ?? 0] !== 'lift' || !!this.scene?.bedReady),
      confirm: m => this.confirmed(c, m),
      end: (m, payout) => {
        this.scene?.clear();
        this.leaveScene();
        this.standing = false;
        this.traffic()?.releaseOwner(OWNER);
        this.call = null;
        c.ambulance.beacons = c.ambulance.siren = false;
        this.ctx.player.workPose = null;
        if (!alarm) this.ctx.player.avatar.setDuty(null);
        if (m.state === 'done') {
          if (payout > 0) this.ctx.economy.earn(payout, `${t('ems.service')} · ${wageLine(m.worked, AMBULANCE_HOURLY_RATE, payout)}`);
          this.ctx.hud.notify(t(c.kind.transport ? 'ems.handover' : 'ems.treated'), 'good');
        } else this.ctx.hud.notify(t('ems.relief'), 'info');
        if (alarm) this.duty?.callFinished('ambulance', m.state === 'done' ? 'done' : 'cancelled', false);
      },
    });
    if (!ok) return;
    this.endAlarm();
    c.id = this.jobs.current!.id;
    vehicle.beacons = true;
    // Naléhavá výzva jede se sirénou, auta před sanitkou uhýbají ke kraji (Traffic.collectSirens).
    vehicle.siren = c.kind.urgent;
    this.call = c;
    this.ctx.player.avatar.setDuty('ems');
    if (!alarm) this.announce(c);
  }

  /** Kde se v daném kroku pracuje mimo vůz. */
  private footPlace(c: Call, step: number): Point {
    const s = c.steps[step];
    return s === 'unload' || s === 'bring' || s === 'handover' ? c.places.hospital : c.places.patient;
  }

  private target(c: Call, step: number): Waypoint {
    const s = c.steps[step], p = c.places;
    const kind = c.kind, scene = () => this.scene;
    const at = s === 'drive' ? p.scene : s === 'transport' ? p.hospital : s === 'board' ? c.ambulance.pos
      : s === 'push' || s === 'load' || s === 'unload' ? p.loading : s === 'bring' || s === 'handover' ? p.desk : p.patient;
    return { x: at.x, z: at.z, near: s === 'drive' || s === 'transport' ? undefined : 25, get label() {
      return s === 'drive' ? c.site.street : s === 'check' ? t(kind.checks[step - 1].label) : s === 'transport' ? t(c.hospital.label)
        : s === 'lift' && !scene()?.bedReady ? t('ems.step.bed') : s === 'board' ? t('ems.return') : s === 'decide' ? t('ems.decide') : t(`ems.step.${s}`);
    } };
  }

  private confirmed(c: Call, m: Mission): boolean {
    const bed = this.scene?.bed;
    switch (c.steps[m.step]) {
      case 'decide': return c.decided;
      case 'push': return !!bed && distance2D(bed, c.places.loading) < LOADING_RADIUS;
      case 'board': return this.vm.current === c.ambulance;
      case 'bring': return !!bed && distance2D(bed, c.places.desk) < 2.6;
      default: return false;
    }
  }

  private advanced(c: Call, m: Mission): void {
    const before = c.steps[m.step - 1];
    if (before === 'check') this.ctx.hud.notify(t(c.kind.checks[m.step - 2].finding), 'info', 5500);
    if (c.steps[m.step] === 'decide') this.scene!.fetchBed(loadingPoint(c.ambulance.pos, c.ambulance.heading));
    if (before === 'lift') {
      this.scene!.lift();
      c.places = { ...c.places, loading: loadingPoint(c.ambulance.pos, c.ambulance.heading) };
      this.replan(c);
    } else if (before === 'load') { this.scene!.stow(); this.leaveScene(); }
    else if (before === 'transport') {
      const loading = loadingPoint(c.ambulance.pos, c.ambulance.heading);
      c.entrance = this.entranceNear(c, loading);
      c.places = { ...c.places, loading, hospital: { x: c.ambulance.pos.x, z: c.ambulance.pos.z }, desk: c.entrance?.desk ?? this.desk(c, loading) };
      this.replan(c);
    } else if (before === 'unload') {
      this.scene!.unload(c.places.loading, c.ambulance.heading, c.places.desk, c.seed, c.entrance);
      const { desk } = c.places;
      this.leaveScene();
      this.watch({ x: desk.x, y: this.ctx.collision.streetAt(desk.x, desk.z).y, z: desk.z, radius: SCENE_RADIUS });
    }
  }

  /** Odstavenou sanitku auta objedou vedlejším pruhem nebo volným protisměrem; po rozjezdu překážka zmizí. */
  private standInLane(c: Call): void {
    const v = c.ambulance, stands = this.vm.current !== v;
    if (stands === this.standing) return;
    this.standing = stands;
    if (stands) this.traffic()?.addIncident({ owner: OWNER, x: v.pos.x, z: v.pos.z, heading: v.heading, length: v.carSpec!.length, width: v.carSpec!.width, blocks: 'lane' });
    else this.traffic()?.releaseOwner(OWNER);
  }

  private leaveScene(): void { this.openScene?.(); this.openScene = this.spot = null; }

  private watch(spot: SceneSpot): void { this.openScene = this.ctx.peds.watchScene(this.spot = spot); }

  /** Lidé se dívají na pacienta, i když ho posádka veze, a cestu k sanitce nechávají volnou. */
  private followBed(c: Call, step: EmsStep | null): void {
    const { spot, scene } = this, bed = scene?.bed;
    if (!spot) return;
    spot.way = loadingPoint(c.ambulance.pos, c.ambulance.heading);
    if (distance2D(spot, spot.way) > WAY_LIMIT) spot.way = null;
    spot.focus = bed && (step === 'push' || step === 'load' || step === 'bring' || step === 'handover') ? { x: bed.x, y: spot.y + 0.9, z: bed.z } : null;
  }

  /** Vchod příjmu v nejbližší rovné stěně, ke které se od zádi dá dojet přímo a po rovině. */
  private entranceNear(c: Call, from: Point): Entrance | null {
    const col = this.ctx.collision, y = c.ambulance.pos.y;
    return findEntrance(from, (x, z, x1, z1) => col.rayDistance(x, z, x1, z1, y + 1.5), p => {
      const g = col.streetAt(p.x, p.z);
      return !g.water && Math.abs(g.y - y) < 0.8 && !col.resolve(p.x, p.z, 0.6, g.y, 1.8).hit;
    });
  }

  /** Volné místo poblíž zádi, kam se dá dojít přímo; přednost má místo mimo vozovku. */
  private desk(c: Call, from: Point): Point {
    const col = this.ctx.collision, y = c.ambulance.pos.y, graph = this.graph();
    let onRoad: Point | null = null;
    for (const r of DESK_RINGS) for (let i = 0; i < 12; i++) {
      const a = c.ambulance.heading + Math.PI + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * Math.PI / 6;
      const x = from.x + Math.sin(a) * r, z = from.z + Math.cos(a) * r, g = col.streetAt(x, z);
      if (g.water || Math.abs(g.y - y) > 0.8 || col.resolve(x, z, 0.9, g.y, 1.8).hit ||
        col.rayDistance(from.x, from.z, x, z, y + 1) < r - 0.1) continue;
      const road = graph?.nearest(x, z, 'car', 12);
      if (!road || road.dist > graph!.d.ways.w[graph!.d.edges.way[road.edge]] / 2 + 0.8) return { x, z };
      onRoad ??= { x, z };
    }
    return onRoad ?? from;
  }
}
