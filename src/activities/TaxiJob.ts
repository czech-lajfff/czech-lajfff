import { charlesTaxiExit, taxiExit, TAXI_EXIT_REACH, TOWER_EXIT, TOWER_HEADING } from './taxiExit';
import { poseLift } from '../vehicles/wheelGround';
import { WALKER_GAUGE } from '../roads/walkGauge';
import { onRoad } from '../transit/tramClearance';
import * as THREE from 'three';
import type { GameCtx } from '../core/ctx';
import { LANDMARKS, isGameplayTarget, type Landmark } from '../data/landmarks';
import { toLocal } from '../geo/proj';
import type { TaxiRide } from '../save/taxiRide';
import { type VehicleManager, Vehicle } from '../vehicles/Vehicles';
import { PeopleGroup, type PlacedPerson } from '../people/PlacePeople';
import type { PeopleRenderer } from '../people/PeopleRenderer';
import type { DressWeather } from '../people/generator';
import { STATE } from '../people/rig';
import { formatKc, mulberry32, distance2D } from '../core/util';
import { careerRank } from '../missions/career';
import { physical } from '../settings/bindings';
import { keyLabel } from '../ui/keyLabels';
import type { RoadMissions } from '../missions/RoadMissions';
import { t, fmtDist, fmtNum, loc } from '../i18n';
import { refresh59, catches59, VELESLAVIN, veleslavinRide } from './taxiVeleslavin';
import { TaxiDuty } from './TaxiDuty';
import type { TaxiBill } from './taxiDutyLogic';
import { TaxiWindow } from './taxiWindow';
import { waitForTravel } from '../world/waitForTravel';
import { modeRules } from '../core/gameMode';
import { TaxiMeter, taxiRating, estimateFare, taxiQueueHeadway } from './taxiMeter';
import { nearestRoyalRouteSegment, ROYAL_ROUTE_STOP_IDS, taxiTourStopCount } from './taxiRoutes';
import { TaxiStands, type TaxiStandRuntime } from './TaxiStands';
import type { RoadGraph } from '../roads/RoadGraph';
import { PIVOTS } from '../people/archetypes';
import { seatHeight } from '../people/rig';
import { seatDrop } from '../vehicles/cockpit';
import { PICKUP_RADIUS, markerHeight, waitingSpot } from './taxiPickup';
import { ColorGeo } from '../vehicles/colorGeo';
import { applyLampLight } from '../world/lampLight';
import { DISPATCH_LIFE, DISPATCH_RANGE, DISPATCH_REACH, dispatchPlan, offerDelay, recentAverage, taxiKind, type DispatchClass, type TaxiKind } from './taxiDispatch';

type Point = { x: number; z: number };
type Stop = Point & { lm: Pick<Landmark, 'name'> };
type Order = { pickup: Point; stops: Stop[]; metres: number; kind: TaxiKind; standId?: string; transferDrive?: number };
interface Dispatched { id: number; cls: DispatchClass | 'transfer'; order: Order; left: number }
const KIND_TEXT = { tour: 'taxi.tour', hurry: 'taxi.hurry', plain: 'taxi.plain', family: 'taxi.family' } as const;
/** rodina: druhý dospělý vlevo, dítě uprostřed; kufry nakládá řidič */
const FAMILY = [{ kind: 'adult', seat: -0.42 }, { kind: 'child', seat: 0 }] as const;
const LOAD_SECONDS = 6;
type QueueMove = { fromX: number; fromZ: number; fromH: number; toX: number; toZ: number; toH: number; elapsed: number; duration: number };
type QueueSession = { standId: string; position: number; remaining: number; move: QueueMove | null };
type QueueApproach = { standId: string; stopped: number };

export class TaxiJob {
  private customer: PlacedPerson | null = null;
  private dest: Stop | null = null;
  private pickup: Point | null = null;
  /** zákazník už stojí na chodníku; určí se až u místa, kde jsou načtená zaparkovaná auta */
  private placed = false;
  private offer: Order | null = null;
  private delay = 0;
  private group: PeopleGroup;
  /** další členové rodiny a jejich místo na zadní lavici */
  private party: { p: PlacedPerson; seat: number }[] = [];
  private luggage: THREE.Mesh | null = null;
  private loading = 0;
  private boardingSide?: -1 | 1;
  /** nabídky dispečinku pro aplikaci „Práce“ */
  readonly dispatch: Dispatched[] = [];
  private dispatchWait = 0;
  private transferWait = 0;
  private dispatchId = 0;
  private marker: THREE.Mesh;
  private rnd = mulberry32(5);
  private window = new TaxiWindow();
  private meter = new TaxiMeter();
  private lastX = 0;
  private lastZ = 0;
  private queue: QueueSession | null = null;
  private approach: QueueApproach | null = null;
  private blockedStand: string | null = null;
  private lastTaxi: Vehicle | null = null;
  private queueMarker: THREE.Mesh;
  readonly stands: TaxiStands;
  readonly duty: TaxiDuty;

  constructor(private ctx: GameCtx, private vm: VehicleManager, private missions: RoadMissions, people: PeopleRenderer,
    dress: () => DressWeather, private snap: (x: number, z: number) => Point | null,
    private roadLength: (a: Point, b: Point) => number | null,
    private getRoadGraph: () => RoadGraph | null, getTransitStops: () => readonly { x: number; z: number }[],
    private trafficCrashes: () => number, private parked: (x: number, z: number, r: number) => readonly Point[]) {
    this.group = new PeopleGroup(people, dress, (x, z) => ctx.collision.feetAt(x, z));
    this.duty = new TaxiDuty(ctx, missions, () => this.driven);
    this.stands = new TaxiStands(ctx, vm, getRoadGraph, getTransitStops);
    this.marker = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 40, 16, 1, true), new THREE.MeshBasicMaterial({ color: '#ffd000', transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false, forceSinglePass: true }));
    this.marker.visible = false;
    this.queueMarker = new THREE.Mesh(new THREE.RingGeometry(1.05, 1.3, 32), new THREE.MeshBasicMaterial({ color: '#33c4ff', transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
    this.queueMarker.rotation.x = -Math.PI / 2;
    this.queueMarker.visible = false;
    ctx.scene.add(this.marker, this.queueMarker);
    vm.onExit.push(() => {
      this.offer = null;
      if (this.queue) { this.blockedStand = this.queue.standId; this.queue = null; this.ctx.hud.setMission(''); }
      this.approach = null; this.queueMarker.visible = false; this.lastTaxi = null; this.delay = 4;
    });
  }

  private get driven(): Vehicle | null { return this.ctx.outdoors && this.ctx.player.mode === 'vehicle' ? this.vm.current : null; }
  get active(): boolean { return this.duty.working(this.driven); }
  /** nabídka jízdy čeká na přijetí (na dotyku k ní patří tlačítko Odmítnout) */
  get canDecline(): boolean { return !!this.offer && this.active; }

  private get average(): number | null { return recentAverage(this.missions.ratings.taxi?.career?.recent); }

  private validTransfer(o: Order, v: Vehicle, accepting = false): boolean {
    if (o.transferDrive === undefined) return true;
    if (this.duty.ownRide) return false;
    const drive = refresh59(this.ctx.time.today, this.ctx.time.seconds, o.transferDrive, accepting, () => {
      const graph = this.getRoadGraph();
      return graph && veleslavinRide(graph, v.pos, o.pickup);
    });
    if (drive === null) return false;
    o.transferDrive = drive;
    return true;
  }

  /** dispečink: nejvýš jeden pokus o zakázku za dvě sekundy, hledání trasy se nehromadí */
  private updateDispatch(dt: number, v: Vehicle): void {
    const list = this.dispatch;
    for (let i = list.length - 1; i >= 0; i--) {
      list[i].left -= dt;
      if (list[i].left <= 0 || !this.validTransfer(list[i].order, v) || distance2D(v.pos, list[i].order.pickup) > DISPATCH_REACH) list.splice(i, 1);
    }
    this.transferWait -= dt;
    if ((this.dispatchWait -= dt) > 0) return;
    this.dispatchWait = 2;
    const plan = dispatchPlan(careerRank(this.missions.ratings.taxi), this.average, this.ctx.time.hour);
    for (const d of list) if (d.cls !== 'transfer') { const i = plan.indexOf(d.cls); if (i >= 0) plan.splice(i, 1); }
    // Vlastní vůz bez taxametru smí jen jízdy s cenou sjednanou předem.
    if (!plan.length && this.transferWait <= 0 && !this.duty.ownRide && !list.some(d => d.cls === 'transfer')
        && catches59(this.ctx.time.today, this.ctx.time.seconds, 0)) {
      this.transferWait = 30;
      const graph = this.getRoadGraph(), pickup = this.vm.randomRoadPoint(v.pos, 80, 800);
      const ride = graph && pickup && veleslavinRide(graph, v.pos, pickup);
      if (pickup && ride && catches59(this.ctx.time.today, this.ctx.time.seconds, ride.drive)) {
        const stop = { ...VELESLAVIN, lm: { get name() { return t('taxi.veleslavin'); } } };
        list.push({ id: ++this.dispatchId, cls: 'transfer', left: DISPATCH_LIFE,
          order: { pickup, stops: [stop], metres: ride.metres, transferDrive: ride.drive, kind: 'family' } });
      }
      return;
    }
    const cls = plan[0], order = cls && this.makeOffer(v, undefined, undefined, cls);
    if (order) list.push({ id: ++this.dispatchId, cls, order, left: DISPATCH_LIFE * (0.6 + 0.4 * this.rnd()) });
  }

  /** přijme zakázku z telefonu; false = nabídka už neplatí (odmítnutí kvůli únavě nebo alkoholu ohlásí samo) */
  take(id: number): boolean {
    const d = this.dispatch.find((o) => o.id === id), v = this.vm.current;
    if (!d || !v || !this.active || this.customer || this.missions.busy()) return false;
    if (!this.validTransfer(d.order, v, true)) {
      this.dispatch.splice(this.dispatch.indexOf(d), 1);
      return false;
    }
    if (this.ctx.refuseUnfit?.()) return true;
    if (this.queue) this.blockedStand = this.queue.standId;
    this.accept(d.order, v);
    return !!this.customer;
  }

  /** nabídka dispečinku do aplikace „Práce“ */
  dispatchHtml(): string {
    if (!this.active || this.customer) return '';
    const v = this.vm.current!, avg = this.average;
    const rows = this.dispatch.map(({ id, cls, order: o }) => `<div class="row"><span><b>${t(`taxi.class.${cls}`)}</b> · ${t(KIND_TEXT[o.kind])}<br>
      ${o.stops.map((s) => s.lm.name).join(' → ')}<br><small>${t('taxi.dispatchRow', { dist: fmtDist(o.metres), away: fmtDist(distance2D(v.pos, o.pickup)) })}</small></span>
      <button data-a="jobs:take" data-v="${id}">${formatKc(estimateFare(o.metres))}</button></div>`).join('');
    return `<h3>${t('taxi.dispatch')}</h3><p>${avg === null ? t('taxi.noAverage') : t('taxi.average', { n: fmtNum(avg, 1) })}</p>${rows || `<p>${t('taxi.dispatchEmpty')}</p>`}`;
  }

  private makeOffer(v: Vehicle, pickupPoint?: Point, stand?: TaxiStandRuntime, cls?: DispatchClass): Order | null {
    if (!this.snap(v.pos.x, v.pos.z)) return null;
    const pickup = pickupPoint ?? this.vm.randomRoadPoint(v.pos, 80, cls ? 800 : 450);
    if (!pickup) return null;
    const rank = careerRank(this.missions.ratings.taxi);
    let kind = taxiKind(this.rnd());
    if (kind === 'tour' && (!cls || cls === 'short')) {
      const count = taxiTourStopCount(rank);
      const route = ROYAL_ROUTE_STOP_IDS.map(id => {
        const lm = LANDMARKS.find(candidate => candidate.id === id);
        if (!lm) return null;
        const [x, z] = toLocal(lm.lat, lm.lon), point = this.snap(x, z);
        return point ? { ...point, lm } : null;
      });
      const stops = nearestRoyalRouteSegment(pickup, route, count);
      if (stops.length === count) {
        let metres = 0, from = pickup;
        for (const stop of stops) {
          const len = this.roadLength(from, stop);
          if (len === null) return null;
          metres += len; from = stop;
        }
        return metres > 0 ? { pickup, stops, metres, kind: 'tour', standId: stand?.data.id } : null;
      }
    }
    // okruh po památkách nevyšel: jede se k jedné z nich
    if (kind === 'tour') kind = 'plain';
    const [near, far] = cls ? DISPATCH_RANGE[cls] : [400, (stand ? 8000 : 2600) * rank];
    const pool = LANDMARKS.flatMap(lm => {
      if (!isGameplayTarget(lm)) return [];
      const [x, z] = toLocal(lm.lat, lm.lon), d = distance2D(pickup, { x, z });
      return d > near && d < far ? [{ x, z, lm }] : [];
    });
    const stops: Stop[] = [];
    let metres = 0, from = pickup;
    // Při odpojené síti nerozbíhat desítky hledání A* v jednom snímku.
    for (let tries = 0; tries < 4 && pool.length && stops.length < 1; tries++) {
      const [s] = pool.splice(Math.floor(this.rnd() * pool.length), 1);
      const pt = this.snap(s.x, s.z);
      if (!pt || distance2D(from, pt) < 180) continue;
      const len = this.roadLength(from, pt);
      if (len === null) continue;
      stops.push({ ...pt, lm: s.lm }); metres += len; from = pt;
    }
    return stops.length ? { pickup, stops, metres, kind, standId: stand?.data.id } : null;
  }

  offerPanel(): string | null {
    const o = this.offer;
    if (!o || !this.active) return null;
    const key = this.ctx.input.touchMode ? 'E' : keyLabel(physical(this.ctx.input.bindings, 'KeyE'));
    return t(this.duty.ownRide ? 'taxi.offerAgreed' : 'taxi.offer', { key, type: t(KIND_TEXT[o.kind]),
      route: o.stops.map(s => s.lm.name).join(' → '), dist: fmtDist(o.metres), fare: formatKc(estimateFare(o.metres)) });
  }

  private snapshot?: () => TaxiRide | undefined;

  saveRide(): TaxiRide | undefined { return this.snapshot?.(); }

  /** Telefon už načetl vlastní auto. V tunelu obnovuje vůz samotný tunel. */
  restoreRide(ride: TaxiRide, tunnel = false): boolean {
    const { vehicle: at } = ride;
    if (this.customer || this.missions.busy() || !this.ctx.outdoors || !this.ctx.world.has(at.x, at.z) ||
        (this.duty.real && this.duty.shift?.kind !== (at.own ? 'own' : 'firm'))) return false;
    const own = this.duty.own;
    if (at.own && (!own?.taxi || !own.car || own.car.kind !== 'car' || own.car === this.vm.strandedCar ||
        Math.hypot(own.car.pos.x - at.x, own.car.pos.y - at.y, own.car.pos.z - at.z) > 5)) return false;
    const v = at.own ? own!.car! : tunnel ? this.vm.current : new Vehicle('taxi', at.x, at.z, at.h, '#ffd000');
    if (!v || (!at.own && v.kind !== 'taxi') || (tunnel ? this.vm.current !== v : !!this.vm.current)) return false;
    if (!tunnel) {
      if (!at.own) this.vm.addVehicle(v, at.y);
      this.vm.enter(v);
      if (this.vm.current !== v) {
        if (!at.own) this.vm.removeVehicle(v);
        return false;
      }
    }
    const stops = ride.stops.map(({ x, z, name }) => ({ x, z, lm: { get name() { return ride.transfer ? t('taxi.veleslavin') : name; } } }));
    this.accept({ pickup: ride.pickup, stops, metres: ride.metres, kind: ride.kind,
      ...(ride.transfer ? { transferDrive: 0 } : {}) }, v, ride);
    return !!this.customer;
  }

  private accept(o: Order, v: Vehicle, resume?: TaxiRide): void {
    // Termín je v sekundách od přijetí. Hodiny jízdy mimo simulaci stojí.
    let deadline = resume?.deadline ?? Infinity, crashesAtPickup = this.trafficCrashes();
    const timed = o.kind === 'hurry', own = this.duty.ownRide, agreed = resume?.agreed ?? estimateFare(o.metres);
    let bill: TaxiBill | null = null, fare = 0;
    const started = this.missions.start('taxi', {
      objectives: [{ kind: 'goTo', at: { ...o.pickup, radius: PICKUP_RADIUS }, maxSpeed: 1 },
        ...o.stops.map((s, i) => ({ kind: 'goTo' as const, at: { ...s, radius: o.transferDrive !== undefined ? 5 : 25 }, maxSpeed: i === o.stops.length - 1 ? 1 : undefined }))],
      base: 0, limit: Number.MAX_SAFE_INTEGER,
    }, {
      target: i => i ? { ...o.stops[i - 1], get label() { return o.stops[i - 1].lm.name; } } : { ...o.pickup, get label() { return t('taxi.customer'); } },
      boarding: () => !this.dest && (!this.customer || this.customer.state !== STATE.SIT || this.party.some((q) => q.p.state !== STATE.SIT)),
      timer: m => !timed || !m.step ? m.clock : Math.max(0, deadline - m.clock),
      vehicle: own ? v : undefined,
      detail: m => m.step ? own ? t('taxi.agreed', { fare: formatKc(agreed), dist: fmtDist(this.meter.metres) }) : (o.transferDrive !== undefined ? ' · ' + t('taxi.veleslavin') : '') + t('taxi.meter', { fare: formatKc(this.meter.fare), dist: fmtDist(this.meter.metres), wait: Math.floor(this.meter.wait) }) : '',
      step: m => {
        this.dest = o.stops[m.step - 1];
        if (m.step !== 1) return;
        crashesAtPickup = this.trafficCrashes();
        if (v.kind === 'taxi') this.window.open(v.model.root); // průhled má rozměry karoserie taxi
        this.lastX = v.pos.x; this.lastZ = v.pos.z;
        this.meter = new TaxiMeter();
        if (timed) deadline = m.clock + o.metres / 8 + 45;
        const lm = this.dest.lm;
        this.missions.radio.send(() => t('taxi.passengerSays', { name: lm.name }));
      },
      rate: m => {
        this.meter.crash ||= this.trafficCrashes() > crashesAtPickup;
        return taxiRating(this.meter, o.metres, m.clock > deadline, own ? agreed : undefined);
      },
      settle: r => {
        fare = r.pay;
        bill = this.duty.settle(r.pay, r.tip);
        // do výdělku se počítá jen to, co řidiči zůstane
        return !this.duty.real ? r : { ...r, pay: bill?.kind === 'own' ? Math.max(0, r.pay - bill.cost) : 0 };
      },
      end: (m, payout) => {
        this.snapshot = undefined;
        this.window.close();
        const c = this.customer, party = this.party;
        this.customer = this.dest = this.pickup = null;
        this.party = [];
        if (this.luggage) this.luggage.visible = false;
        this.marker.visible = false;
        this.delay = 4;
        if (!m.rating) {
          if (c) this.group.remove(c);
          for (const q of party) this.group.remove(q.p);
          this.missions.radio.send(() => t('taxi.shiftEnded')); return;
        }
        if (c) {
          const co = Math.cos(v.heading), si = Math.sin(v.heading);
          // vystupuje se vpravo k obrubníku; kladné x vozu míří doleva do vozovky
          const spot = (d: number, back: number) => ({ x: v.pos.x + co * d - si * back, z: v.pos.z - si * d - co * back });
          [c, ...party.map((q) => q.p)].forEach((p, i) => {
            const curb = [-4, -5, -3, -2.2].map((d) => spot(d, i * 0.9)).find((q) => this.standable(q)) ?? spot(-4, i * 0.9);
            Object.assign(p, spot(-1.2, i * 0.7));
            this.group.walkTo(p, curb.x, curb.z);
            // rodina počká u kufrů a odejde s nimi, sám zákazník zmizí na chodníku
            p.arrive = party.length ? null : () => true;
            this.group.after(p, 5 + i * 0.4, () => this.group.remove(p));
          });
          if (party.length) {
            this.placeLuggage(spot(-1.6, 2.4), v.heading);
            this.group.after(party[0].p, 5, () => {
              // další zákazník už mohl kufry postavit jinam
              if (this.luggage && !this.customer) this.luggage.visible = false;
              this.group.remove(party[0].p);
            });
          }
        }
        const label = t(this.duty.real && !own ? 'taxi.receiptFirm' : 'taxi.receipt', { stars: '★'.repeat(m.rating.stars), fare: formatKc(fare), tip: formatKc(m.rating.tip) });
        this.missions.radio.send(() => t('mission.taxiDone'));
        this.ctx.economy.earn(own ? fare + m.rating.tip : payout, label);
        if (bill?.kind === 'own') {
          this.ctx.economy.spend(bill.cost, t('taxiDuty.cost'), true);
          this.ctx.hud.notify(this.duty.line(bill), 'info', 9000);
        }
        this.ctx.hud.notify(label, 'good'); this.ctx.audio.coin();
        // Mise, hodnocení, účet směny i peněženka už patří do stejného zápisu.
        this.duty.save();
      },
    }, resume && { step: resume.step, clock: resume.clock, ...resume.loss,
      damage: resume.loss.vehicleDamage + resume.loss.propertyDamage });
    if (!started) return;
    this.offer = null;
    this.queue = null;
    this.delay = 4;
    this.ctx.hud.setMission('');
    this.pickup = o.pickup;
    this.boardingSide = resume?.boardingSide;
    const atStand = resume?.atStand ?? !!o.standId;
    this.placed = atStand; // na stanovišti čeká přímo u vozu
    const seated = (i: number) => !!resume?.step || !!resume?.seated?.[i];
    const seed = (i: number) => resume?.seeds[i] ?? Math.floor(this.rnd() * 1e9);
    this.customer = this.group.spawn({ ...o.pickup, seed: seed(0), state: seated(0) ? STATE.SIT : STATE.WAVE });
    if (o.kind === 'family') {
      this.party = FAMILY.map(({ kind, seat }, i) => ({ seat, p: this.group.spawn({ x: o.pickup.x + 0.9 * (i + 1), z: o.pickup.z + 0.35 * (i + 1), kind,
        seed: seed(i + 1), state: seated(i + 1) ? STATE.SIT : STATE.STAND }) }));
      this.loading = resume?.loading ?? LOAD_SECONDS;
      if (this.loading > 0) this.placeLuggage({ x: o.pickup.x - 0.8, z: o.pickup.z + 0.3 }, 0);
    } else this.loading = 0;
    const i = this.dispatch.findIndex((d) => d.order === o);
    if (i >= 0) this.dispatch.splice(i, 1);
    this.meter = new TaxiMeter(resume?.meter);
    if (resume?.step) {
      this.dest = o.stops[resume.step - 1];
      this.lastX = v.pos.x; this.lastZ = v.pos.z;
      if (v.kind === 'taxi') this.window.open(v.model.root);
    }
    if (!this.loading && this.luggage) this.luggage.visible = false;
    if (resume) {
      if (seated(0)) this.sitIn(v, this.customer, 0.38);
      this.party.forEach(({ p, seat }, i) => { if (seated(i + 1)) this.sitIn(v, p, seat); });
    }
    this.snapshot = () => {
      const m = this.missions.current;
      if (!m || m.kind !== 'taxi' || !this.customer || this.vm.current !== v) return;
      const { step, clock, roughEvents, impacts, redLights, vehicleDamage, propertyDamage } = m;
      const meter = this.meter.snapshot();
      if (step && this.trafficCrashes() > crashesAtPickup) meter.crash = true;
      return { kind: o.kind, pickup: { x: o.pickup.x, z: o.pickup.z },
        stops: o.stops.map(s => ({ x: s.x, z: s.z, name: s.lm.name })), metres: o.metres, agreed,
        transfer: o.transferDrive !== undefined, vehicle: { own, x: v.pos.x, y: v.pos.y, z: v.pos.z,
          h: Math.atan2(Math.sin(v.heading), Math.cos(v.heading)) },
        seeds: [this.customer.seed, ...this.party.map(q => q.p.seed)],
        ...(!step ? { atStand, boardingSide: this.boardingSide, seated: [this.customer.state === STATE.SIT, ...this.party.map(q => q.p.state === STATE.SIT)] } : {}),
        loading: !step && this.party.length ? Math.max(0, this.loading) : 0,
        step, clock, ...(timed && step ? { deadline } : {}), meter,
        loss: { roughEvents, impacts, redLights, vehicleDamage, propertyDamage } };
    };
    if (!resume) this.missions.radio.send(() => t('taxi.newOrder'));
  }

  /** smí tu stát člověk: ne na vozovce, v průjezdu tramvaje, pod stavbou ani v překážce */
  private standable({ x, z }: Point): boolean {
    const { world, collision } = this.ctx, roads = world.tiles?.get(`${Math.floor(x / 500)},${Math.floor(z / 500)}`)?.data.roads ?? [];
    if (onRoad(roads, x, z, 0.3) || (world.tramClear?.railDistance(x, z) ?? Infinity) < WALKER_GAUGE) return false;
    return !!collision.freeSpot(x, z, 0.4, 0);
  }

  /** postaví zákazníka, rodinu i kufry na chodník k mezeře mezi auty */
  private placeParty(c: PlacedPerson): void {
    this.placed = true;
    const at = this.pickup!, road = this.snap(at.x, at.z), { collision } = this.ctx;
    const parked = [...this.parked(at.x, at.z, 20), ...this.vm.vehicles.filter((v) => v !== this.vm.current && v.carSpec).map((v) => v.pos)];
    const spot = road && waitingSpot(at, road, parked, (p) => this.standable(p));
    if (!spot || !road) return;
    const out = Math.hypot(spot.x - road.x, spot.z - road.z) || 1, nx = (spot.x - road.x) / out, nz = (spot.z - road.z) / out;
    // `along` podél ulice, `back` od vozovky; kde se tam stát nedá, blíž k zákazníkovi nebo za něj
    const near = (along: number, back: number): Point => {
      const at = ([a, b]: number[]): Point => ({ x: spot.x - nz * a + nx * b, z: spot.z + nx * a + nz * b });
      return [[along, back], [along, 0], [along, back + 0.6], [along / 2, back + 0.6], [along / 2, 0]].map(at).find((p) => this.standable(p)) ?? at([along / 2, 0]);
    };
    const move = (p: PlacedPerson, to: Point) => { p.x = to.x; p.z = to.z; p.y = collision.feetAt(to.x, to.z); };
    move(c, spot);
    this.party.forEach(({ p }, i) => { move(p, near(0.85 * (i ? -1 : 1), 0.35)); p.heading = Math.atan2(-nx, -nz); });
    if (this.party.length && this.loading > 0) this.placeLuggage(near(1.7, 0.1), Math.atan2(-nx, -nz));
  }

  /** dva kufry a taška v jednom draw callu */
  private placeLuggage(at: Point, heading: number): void {
    if (!this.luggage) {
      const g = new ColorGeo();
      g.box(0.46, 0.62, 0.26, 0, 0.36, 0, '#2f4858').box(0.4, 0.52, 0.24, 0.52, 0.31, 0.05, '#8c3b3b').box(0.42, 0.26, 0.24, 0, 0.8, 0, '#5b5f4a');
      for (const x of [-0.08, 0.08, 0.44, 0.6]) g.box(0.02, 0.28, 0.02, x, x > 0.3 ? 0.7 : 1.03, x > 0.3 ? 0.13 : -0.13, '#9a9a96');
      const material = new THREE.MeshLambertMaterial({ vertexColors: true });
      applyLampLight(material, 'object');
      this.luggage = new THREE.Mesh(g.build(), material);
      this.luggage.name = 'taxi-luggage';
      this.ctx.scene.add(this.luggage);
    }
    this.luggage.position.set(at.x, this.ctx.collision.feetAt(at.x, at.z), at.z);
    this.luggage.rotation.y = heading;
    this.luggage.visible = true;
  }

  update(dt: number): void {
    this.group.update(dt);
    this.duty.update(this.driven, !!this.dest);
    this.stands.update(dt, this.ctx.time.hour, this.ctx.camera.position);
    if (!this.active) {
      this.offer = null; this.marker.visible = false;
      this.queueMarker.visible = false;
      if (this.queue) { this.blockedStand = this.queue.standId; this.queue = null; this.ctx.hud.setMission(''); }
      this.approach = null; this.lastTaxi = null;
      this.dispatch.length = 0;
      return;
    }
    const v = this.vm.current!, c = this.customer;
    if (this.lastTaxi !== v) {
      this.lastTaxi = v;
      this.offer = null; this.approach = null; this.queueMarker.visible = false;
      this.delay = 4;
    }
    if (this.blockedStand) {
      const blocked = this.stands.get(this.blockedStand);
      if (!blocked || distance2D(v.pos, blocked) > 40) this.blockedStand = null;
    }
    if (!c && !this.missions.busy()) {
      this.updateDispatch(dt, v);
      if (this.queue) { this.updateQueue(dt, v); return; }
      // vůz bez taxametru smí jen objednávky z aplikace s cenou předem, na stanoviště nepatří
      const stand = v.kind === 'taxi' ? this.stands.nearest(v.pos.x, v.pos.z, 32) : null;
      if (stand && stand.data.id !== this.blockedStand) {
        const target = this.stands.join(stand, v);
        if (target) { this.updateQueueApproach(dt, stand, target.position, target.slot, target.ready, v); return; }
      }
      this.approach = null; this.queueMarker.visible = false;
      this.delay -= dt;
      if (!this.offer && this.delay <= 0) { this.offer = this.makeOffer(v); this.delay = offerDelay(this.average); }
      this.offerInteraction(v);
      return;
    }
    this.approach = null; this.queueMarker.visible = false;
    if (!c) return;
    const target = this.dest ?? c;
    // zblízka by sloup zakryl zákazníka, který mává, zůstane z něj jen nízký kruh na zemi
    const height = markerHeight(distance2D(v.pos, target));
    this.marker.visible = true;
    this.marker.scale.y = height / 40;
    this.marker.position.set(target.x, this.ctx.collision.groundAt(target.x, target.z).y + height / 2, target.z);
    const co = Math.cos(v.heading), si = Math.sin(v.heading);
    if (!this.dest) {
      if (!this.placed && distance2D(v.pos, this.pickup!) < 150) this.placeParty(c);
      for (const { p, seat } of this.party) if (p.state === STATE.SIT) this.sitIn(v, p, seat);
      if (c.state === STATE.SIT) this.sitIn(v, c, 0.38);
      else c.heading = Math.atan2(v.pos.x - c.x, v.pos.z - c.z);
      // zadní dveře na straně, kde zákazník čeká (kladné x vozu míří doleva)
      // Po usazení už poloha zákazníka odpovídá sedadlu, ne straně nástupu.
      const sign = this.boardingSide ?? ((c.x - v.pos.x) * co - (c.z - v.pos.z) * si > 0 ? 1 : -1);
      const side = 1.1 * sign;
      const door = { x: v.pos.x + co * side - si * 0.6, z: v.pos.z - si * side - co * 0.6 };
      if (Math.abs(v.speed) < 1 && distance2D(c, door) < 8 && distance2D(v.pos, this.pickup!) < PICKUP_RADIUS) {
        // nejdřív zavazadla do kufru, pak nastoupí celá rodina
        if (this.party.length && (this.loading -= dt) > 0) return;
        if (this.party.length && this.luggage) this.luggage.visible = false;
        for (const { p } of this.party) {
          if (p.state === STATE.SIT) continue;
          if (distance2D(p, door) < 0.5) { p.target = null; this.group.setState(p, STATE.SIT); }
          else if (!p.target) this.group.walkTo(p, door.x, door.z, 1.6);
        }
        if (c.state === STATE.SIT) return;
        if (distance2D(c, door) < 0.4) { this.boardingSide = sign; c.target = null; this.group.setState(c, STATE.SIT); }
        else this.group.walkTo(c, door.x, door.z, 1.8);
      } else if (c.target) {
        c.target = null; this.group.setState(c, STATE.WAVE);
        for (const { p } of this.party) if (p.target) { p.target = null; this.group.setState(p, STATE.STAND); }
      }
      return;
    }
    this.sitIn(v, c, 0.38);
    for (const { p, seat } of this.party) this.sitIn(v, p, seat);
    const metres = Math.min(Math.hypot(v.pos.x - this.lastX, v.pos.z - this.lastZ), 40 * dt);
    this.meter.sample(dt, metres, Math.abs(v.speed)); this.lastX = v.pos.x; this.lastZ = v.pos.z;
  }

  private sitIn(v: Vehicle, c: PlacedPerson, seat: number): void {
    const co = Math.cos(v.heading), si = Math.sin(v.heading);
    const spec = v.carSpec!, back = 0.66 - spec.cockpit.seatZ; // na zadní lavici
    c.x = v.pos.x + seat * co - back * si; c.z = v.pos.z - seat * si - back * co;
    c.heading = c.shown = v.heading; c.y = v.pos.y + poseLift(v.tilt, seat, -back) + spec.seatY - seatDrop(spec) - seatHeight(PIVOTS, c.look.body, c.look.scale);
    this.group.people.setTransform(c.id, c.x, c.y, c.z, c.heading);
  }

  private updateQueueApproach(dt: number, stand: TaxiStandRuntime, position: number, slot: Point, ready: boolean, vehicle: Vehicle): void {
    this.approach ??= { standId: stand.data.id, stopped: 0 };
    if (this.approach.standId !== stand.data.id) this.approach = { standId: stand.data.id, stopped: 0 };
    const y = this.ctx.collision.groundAt(slot.x, slot.z).y;
    this.queueMarker.position.set(slot.x, y + 0.08, slot.z);
    this.queueMarker.visible = true;
    this.ctx.hud.setMission(t('taxi.queueApproach', { stand: loc(stand.data.name, stand.data.nameEn) }));
    if (!ready) this.approach.stopped = 0;
    else if (distance2D(vehicle.pos, slot) < 0.85 && Math.abs(vehicle.speed) < 0.15) this.approach.stopped += dt;
    else this.approach.stopped = 0;
    if (this.approach.stopped >= 0.55) this.joinQueue(stand, position);
  }

  private joinQueue(stand: TaxiStandRuntime, position: number): void {
    const interval = taxiQueueHeadway(stand.data.ridesPerHour, stand.data.demand, this.ctx.time.hour, this.ctx.gameMode);
    this.queue = { standId: stand.data.id, position, remaining: interval * (position > 0 ? 1 : 0.5), move: null };
    this.delay = Infinity;
    this.approach = null; this.queueMarker.visible = false;
    this.ctx.hud.notify(t('taxi.queueJoined', { stand: loc(stand.data.name, stand.data.nameEn) }), 'info', 5000);
    this.updateQueueHud();
  }

  private updateQueue(dt: number, vehicle: Vehicle): void {
    const queue = this.queue;
    if (!queue) return;
    const stand = this.stands.get(queue.standId);
    if (!stand || distance2D(vehicle.pos, stand) > 45 || Math.abs(vehicle.speed) > 3) {
      this.queue = null;
      this.offer = null;
      this.blockedStand = stand?.data.id ?? queue.standId;
      this.ctx.hud.setMission('');
      this.delay = 4;
      return;
    }

    if (this.offer) { this.offerInteraction(vehicle); return; }

    if (!this.offer && !this.ctx.input.uiOpen && this.ctx.input.pressed('KeyN')) {
      this.queue = null;
      this.blockedStand = stand.data.id;
      this.ctx.hud.setMission('');
      this.delay = 4;
      this.ctx.hud.notify(t('taxi.queueLeft'), 'info');
      return;
    }

    if (queue.move) {
      queue.move.elapsed += dt;
      const p = Math.min(1, queue.move.elapsed / queue.move.duration);
      const smooth = p * p * (3 - 2 * p);
      const x = queue.move.fromX + (queue.move.toX - queue.move.fromX) * smooth;
      const z = queue.move.fromZ + (queue.move.toZ - queue.move.fromZ) * smooth;
      const heading = queue.move.fromH + Math.atan2(Math.sin(queue.move.toH - queue.move.fromH), Math.cos(queue.move.toH - queue.move.fromH)) * smooth;
      this.vm.moveTaxiQueueVehicle(vehicle, x, z, heading);
      if (p >= 1) queue.move = null;
      this.updateQueueHud();
      return;
    }

    queue.remaining = Math.max(0, queue.remaining - dt);
    if (queue.remaining > 0) { this.updateQueueHud(); return; }
    const headway = taxiQueueHeadway(stand.data.ridesPerHour, stand.data.demand, this.ctx.time.hour, this.ctx.gameMode);
    if (queue.position > 0) {
      const from = { x: vehicle.pos.x, z: vehicle.pos.z };
      const to = this.stands.advance(stand);
      if (!to) { queue.remaining = headway; this.updateQueueHud(); return; }
      queue.position--;
      queue.remaining = queue.position > 0 ? headway : 0;
      queue.move = { fromX: from.x, fromZ: from.z, fromH: vehicle.heading, toX: to.x, toZ: to.z, toH: to.heading, elapsed: 0, duration: Math.hypot(to.x - from.x, to.z - from.z) / 1.45 };
      this.ctx.hud.notify(t('taxi.queueAdvance', { stand: loc(stand.data.name, stand.data.nameEn) }), 'info', 3500);
      this.updateQueueHud();
      return;
    }

    this.offer = this.makeOffer(vehicle, this.stands.pickupPoint(vehicle), stand);
    if (!this.offer) {
      queue.remaining = headway * 0.5;
      this.updateQueueHud();
      return;
    }
    this.ctx.hud.setMission('');
    this.offerInteraction(vehicle);
  }

  private offerInteraction(vehicle: Vehicle): void {
    if (!this.offer || this.ctx.input.uiOpen) return;
    if (this.ctx.input.pressed('KeyN')) {
      this.offer = null;
      if (this.queue) {
        const stand = this.stands.get(this.queue.standId);
        this.queue.remaining = stand
          ? taxiQueueHeadway(stand.data.ridesPerHour, stand.data.demand, this.ctx.time.hour, this.ctx.gameMode) * 0.5
          : 120;
        this.updateQueueHud();
      } else {
        this.ctx.hud.setMission('');
        this.delay = 4;
      }
      return;
    }
    this.ctx.offerInteraction({ key: 'KeyE', label: t('taxi.accept'), dist: 0, action: () => { if (this.offer) this.accept(this.offer, vehicle); } });
  }

  private updateQueueHud(): void {
    const status = this.queueStatus;
    if (status) this.ctx.hud.setMission(status.text);
  }

  /** Aktuální řada a lokalizovaný odhad čekání pro HUD. */
  get queueStatus(): { standId: string; position: number; seconds: number; text: string } | null {
    const queue = this.queue;
    if (!queue) return null;
    const stand = this.stands.get(queue.standId);
    if (!stand) return null;
    const headway = taxiQueueHeadway(stand.data.ridesPerHour, stand.data.demand, this.ctx.time.hour, this.ctx.gameMode);
    const seconds = queue.remaining + Math.max(0, queue.position - 1) * headway;
    const wait = modeRules[this.ctx.gameMode].realTime
      ? t('taxi.queueWaitMinutes', { count: Math.max(1, Math.ceil(seconds / 60)) })
      : t('taxi.queueWaitSeconds', { count: Math.max(1, Math.ceil(seconds)) });
    return { standId: queue.standId, position: queue.position, seconds,
      text: t('taxi.queueWaiting', { stand: loc(stand.data.name, stand.data.nameEn), cars: t('taxi.queueCars', { count: queue.position }), wait }) };
  }

  /** objednat taxi jako pasažér: rychlé cestování za tarif (60 Kč + 36 Kč/km) */
  ride(lm: Landmark): void {
    if (!this.ctx.canTravel) { this.ctx.hud.notify(t('phone.outsideOnly'), 'bad'); return; }
    // Zatmění při přesunu zruší běžící zakázku.
    if (this.missions.refuseSecond()) return;
    const player = this.ctx.player;
    const p = player.pos.clone();
    const [x, z] = toLocal(lm.lat, lm.lon);
    const km = (Math.hypot(x - p.x, z - p.z) * 1.35) / 1000;
    const fare = Math.round(60 + 36 * km);
    const tooExpensive = () => this.ctx.hud.notify(t('taxi.tooExpensive', { fare: formatKc(fare) }), 'bad');
    if (!this.ctx.economy.canSpend(fare)) { tooExpensive(); return; }
    const departure = { x: p.x, y: p.y, z: p.z, heading: player.heading, bore: player.bore };
    void this.ctx.fade(async () => {
      // Stržení až se samotným přesunem: pagehide během zatmívání nesmí uložit jízdné bez cesty.
      if (!this.ctx.outdoors || player.mode !== 'foot') return;
      const tower = lm.id === 'stm-vez';
      const exitX = tower ? TOWER_EXIT.x : x + 6, exitZ = tower ? TOWER_EXIT.z : z + 6;
      // Volné místo ověřuj až s kolizemi v celém dosahu hledání; nouzové dlaždice nejsou bezpečný výstup.
      const releaseFocus = this.ctx.world.pinFocus(exitX, exitZ);
      try {
        await waitForTravel(this.ctx.world, exitX, exitZ, TAXI_EXIT_REACH);
      } finally {
        releaseFocus();
      }
      if (!this.ctx.world.travelReady(exitX, exitZ, TAXI_EXIT_REACH)) {
        this.ctx.hud.notify(t('taxi.travelFailed'), 'bad');
        return;
      }
      if (!this.ctx.outdoors || player.mode !== 'foot') return;
      // u památky na ulici, ne v budově (rozhledna, věže)
      const { world, collision } = this.ctx;
      const tiles = world.tilesNear(exitX, exitZ, TAXI_EXIT_REACH + 20).map(tile => tile.data);
      const f = lm.id === 'karluv-most'
        ? charlesTaxiExit(collision.bridges.named.filter(b => b.name === 'Karlův most'), exitX, exitZ,
          (px, pz) => collision.groundAt(px, pz).bridge && !!collision.freeSpot(px, pz, .4, 0))
        : taxiExit(exitX, exitZ, tiles, (px, pz) =>
          (!tower || Math.hypot(px - exitX, pz - exitZ) <= 3) &&
          (world.tramClear?.railDistance(px, pz) ?? Infinity) >= WALKER_GAUGE && !!collision.freeSpot(px, pz, .4, 0));
      if (!f) { this.ctx.hud.notify(t('taxi.travelFailed'), 'bad'); return; }
      if (!this.ctx.economy.canSpend(fare)) { tooExpensive(); return; }
      // Zaplať až po úspěšném přesunu. Když se zůstatek mezitím změnil, vrať hráče na původní místo.
      try { player.spawn(f.x, f.z, tower ? TOWER_HEADING : undefined); }
      catch (error) {
        player.spawn(departure.x, departure.z, departure.heading, departure.y, departure.bore);
        throw error;
      }
      if (!this.ctx.economy.spend(fare, t('taxi.rideLog', { name: lm.name }))) {
        player.spawn(departure.x, departure.z, departure.heading, departure.y, departure.bore);
        this.ctx.rig.target.copy(player.pos);
        this.ctx.rig.snap();
        tooExpensive();
        return;
      }
      if (tower) this.ctx.rig.yaw = this.ctx.rig.followYaw = TOWER_HEADING;
      this.ctx.rig.target.copy(this.ctx.player.pos);
      this.ctx.rig.snap();
      this.ctx.hud.notify(t('taxi.arrived', { name: lm.name, fare: formatKc(fare) }), 'good');
    }).catch((error) => {
      console.error('taxi travel failed:', error);
      this.ctx.hud.notify(t('taxi.travelFailed'), 'bad');
    });
  }
}
