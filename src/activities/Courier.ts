import { WALKER_GAUGE } from '../roads/walkGauge';
import { loadAddresses, type BuildingAddress } from '../data/addresses';
import * as THREE from 'three';
import type { GameCtx } from '../core/ctx';
import type { VehicleManager } from '../vehicles/Vehicles';
import type { Phone } from '../ui/Phone';
import type { ResumableJob, RoadMissions } from '../missions/RoadMissions';
import type { Jobs } from '../save/jobs';
import { RUN_VEHICLES, shiftRun, type CourierRun } from '../save/courierRun';
import { cleanDrive } from '../missions/rating';
import { vehicleExit } from '../vehicles/vehicleExit';
import { careerRank } from '../missions/career';
import type { Mission, Rating } from '../missions/MissionRunner';
import type { Waypoint } from './Activities';
import type { RoadGraph } from '../roads/RoadGraph';
import { BAG_HANDLE, PARCEL_BOTTOM, courierBackpack, courierParcel, layHandle } from './courierBag';
import { ultraMode } from '../render/ultraMode';
import type { PeopleRenderer } from '../people/PeopleRenderer';
import type { Places } from './Places';
import { Vehicle } from '../vehicles/Vehicles';
import { isBicycle } from '../vehicles/bikeLogic';
import type { CarryKind } from '../player/Avatar';
import { BONE } from '../player/avatarPose';
import { bodyDims } from '../player/avatarRig';
import { ARCHETYPES } from '../people/archetypes';
import { generatePerson } from '../people/generator';
import { STATE } from '../people/rig';
import { formatKc, mulberry32 } from '../core/util';
import { addCancelled, addDelivery, courierRatings, courierStats } from '../save/courierStats';
import { t, fmtNum } from '../i18n';
import { helpKeys } from '../ui/keyLabels';
import { nearestStops, deliveryLeg, mealTemperature, doorstepResult, averageRating, formatClock, SHOP_LABEL, courierDemand, courierOfferSeed, courierPreparationSeconds, courierBikeInWalkingZone, basketOpen, basketShare, type CourierDemand, type CourierDemandWeather } from './courierLogic';
import { dayClock, deliveryWindows, unloading, vanTravel } from './deliveryWindows';
import { planStops, timeline, type PlannedStop } from './stopPlan';

/** label může být getter (kategorie podniku v jazyce rozhraní) */
const html = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const GROCERY_BAG_MASS_KG = 12;
/** jak daleko od sebe stojí kurýr a zákazník při předání (m): natažené ruce se potkají a taška visí mezi nimi */
const HANDOFF_GAP = 1.3;
const smooth = (f: number): number => { const k = Math.min(1, Math.max(0, f)); return k * k * (3 - 2 * k); };
/** o kolik sekund musí hodiny předběhnout simulaci, aby šlo o pauzu, a ne o pomalý snímek */
const PAUSE_GAP = 3;
interface Place {
  x: number;
  z: number;
  kind?: string;
  /** adresa dveří zákazníka, pro uložení */
  address?: { street: string; number?: string };
  readonly label: string;
}
interface Offer {
  id: number;
  shop: Place;
  drop: Place;
  extra: Place[];
  /** velký nákup po taškách dodávkou */
  groceries: boolean;
  /** malý nákup do batohu: pěšky, na kole nebo autem */
  basket: boolean;
}
/** dveře zákazníka; popisek se skládá až při zobrazení, v jazyce rozhraní */
const doorstep = (x: number, z: number, address: { street: string; number?: string }): Place => ({
  x, z, address,
  get label() { return address.number ? t('courier.address', { street: address.street, number: address.number }) : address.street; },
});
const pickupPlace = (x: number, z: number, kind: string, groceries: boolean, basket: boolean): Place => ({
  x, z, kind,
  get label() { return t(groceries ? 'courier.grocery' : basket ? 'courier.basket' : SHOP_LABEL[kind] ?? 'courier.grocery'); },
});
interface Order extends Offer {
  stage: 'pickup' | 'deliver';
  limit: number;
  left: number;
  base: number;
  bags: number;
  age: number;
  ambientC: number;
  /** domluvené okno v `time.abs`; jen velké nákupy ve skutečném tempu */
  window?: PlannedStop;
  wp: Waypoint;
}

export class Courier implements ResumableJob {
  order: Order | null = null;
  offers: Offer[] = [];
  stats = courierStats();
  private offersAt = -1e9;
  private offersKey = '';
  private nextId = 1;
  private marker: THREE.Mesh;
  private pending: Order[] = [];
  private realistic = true;
  private addresses?: Map<string, BuildingAddress>;
  private addressesLoading = false;
  private prepLeft = 0;
  private prepSeconds = 0;
  private pickupPressed = false;
  private missionId: string | null = null;
  private result: ReturnType<typeof doorstepResult> | null = null;
  private van: Vehicle | null = null;
  private emptyPayloadKg = 0;
  private carrying = false;
  private customer: number | null = null;
  private handing = 0;
  private doorbellPressed = false;
  private doorOpenLeft = 0;
  private pickupAnimation = -1;
  private pickupStart = new THREE.Vector3();
  private pickupCrew: number[] = [];
  private pickupPositions: Array<{ x: number; y: number; z: number }> = [];
  private pickupPacks: Array<THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>> = [];
  private customerSpot: { x: number; y: number; z: number } | null = null;
  private pickupDoor: Place | null = null;
  private restrictedBike: Vehicle | null = null;
  private zoneWarned = false;
  /** zastávka, u které už hráč ví, že přijel před oknem */
  private earlyWarned: Order | null = null;
  /** vozidlo rozvozu a kde naposledy stálo mimo tunel */
  private ride: { vehicle: Vehicle; x: number; y: number; z: number; h: number } | null = null;
  /** vyřízené zastávky dávky */
  private done = 0;
  /** `time.abs` posledního kroku zakázky */
  private lastAbs = 0;
  private checkDoorAt = 0;
  private readonly restored = new WeakSet<Order>();
  /** dveře, podle kterých cíl vznikl a ještě nebyly ověřené; `tile` a `poi` je poznají i po přesunu a novém načtení */
  private readonly dropDoors = new WeakMap<Place, { tile: string; poi: number; x: number; z: number }>();
  private followAt = 0;
  private bag?: ReturnType<typeof courierParcel>;
  private backpack?: THREE.Mesh;
  private hand = new THREE.Vector3();
  /** kde stál člověk, když odložil nákup na zem */
  private putAt: THREE.Vector3 | null = null;
  private receiveHand = new THREE.Vector3();
  private waypointLabel(o: Order): string {
    if (o.stage === 'pickup' && this.prepLeft > 0) return this.hint(o);
    if (o.window && o.stage === 'deliver') return t('courier.wpDeliverWindow', { place: o.drop.label, window: this.windowText(o.window) });
    return t(o.stage === 'pickup' ? 'courier.wpPickupTime' : 'courier.wpDeliverTime', {
      place: (o.stage === 'pickup' ? o.shop : o.drop).label, time: formatClock(o.left),
    });
  }

  private windowText(w: PlannedStop): string {
    const { seconds, abs } = this.ctx.time;
    return `${dayClock(seconds + w.from - abs)}–${dayClock(seconds + w.to - abs)}`;
  }
  /** okno ještě nezačalo a zákazník není doma */
  private early(o: Order): boolean { return !!o.window && this.ctx.time.abs < o.window.from; }

  /** Rozpis zbývajících zastávek v pořadí, v jakém po sobě následují; bez oken nic. */
  private schedule(stops: readonly Order[]): string[] {
    const windows = stops.flatMap(s => s.window ?? []), p = this.ctx.player.pos;
    if (windows.length !== stops.length) return stops.map(() => '');
    const at = new Map(stops.map(s => [s.id, s.drop])), here = stops[0]?.stage === 'pickup' ? stops[0].shop : p;
    const start = this.ctx.time.abs + (here === p ? 0 : Math.max(this.prepLeft, vanTravel(p, here)));
    return timeline(windows, start, (a, b) => vanTravel(a === null ? here : at.get(a)!, at.get(b)!)).visits
      .map((v, i) => ` · ${this.windowText(windows[i])}${v.late > 0 ? ` <b>${t('courier.windowLate')}</b>` : ''}`);
  }

  constructor(
    private ctx: GameCtx,
    private vehicles: VehicleManager,
    phone: Phone,
    private setWaypoint: (w: Waypoint | null) => void,
    private missions: RoadMissions,
    private graph: () => RoadGraph | null,
    private people: PeopleRenderer,
    private places: Places,
  ) {
    this.marker = new THREE.Mesh(
      new THREE.CylinderGeometry(1.1, 1.1, 40, 16, 1, true),
      new THREE.MeshBasicMaterial({
        color: '#ff8a1f',
        transparent: true,
        opacity: 0.35,
        side: THREE.DoubleSide,
        depthWrite: false,
        forceSinglePass: true,
      }),
    );
    this.marker.visible = false;
    this.marker.name = 'courier-marker';
    ctx.scene.add(this.marker);
    const tuple = (r: { title: string; html: string } | void): [string, string] | void => (r ? [r.title, r.html] : undefined);
    phone.extraApps.push({
      id: 'courier',
      get label() {
        return t('courier.app');
      },
      icon: '📦',
      open: () => tuple(this.screen()),
      act: (a, v) => (a.startsWith('ap:courier:') ? tuple(this.action(a.slice('ap:courier:'.length), v)) : undefined),
    });
  }

  get onBike(): boolean {
    return this.ctx.player.mode === 'vehicle' && isBicycle(this.vehicles.current?.kind);
  }
  get rating(): number {
    return averageRating(this.stats.ratingSum, courierRatings(this.stats));
  }

  private demandWeather(): CourierDemandWeather {
    const w = this.ctx.weather;
    return { enabled: w.enabled, rain: w.p.rain, snow: w.p.snow, temp: w.temp };
  }

  private currentDemand(): CourierDemand {
    const time = this.ctx.time;
    return courierDemand(time.hours, time.today.wd, this.demandWeather(), this.ctx.weather.seed, time.day);
  }

  private offerSeed(groceries: boolean): number {
    const p = this.ctx.player.pos;
    return courierOfferSeed(this.ctx.weather.seed, Math.floor(this.ctx.time.abs / 60), this.ctx.time.today.wd, p.x, p.z, this.demandWeather(), groceries);
  }

  private offerContextKey(groceries: boolean, demand: CourierDemand): string {
    return `${this.offerSeed(groceries)}:${demand.offers}`;
  }

  // ---------- telefon ----------
  private screen(): { title: string; html: string } {
    const head = `${t('courier.head')} ${courierRatings(this.stats) ? `★ ${fmtNum(this.rating, 1)} (${courierRatings(this.stats)})` : ''}`;
    if (this.order) {
      const o = this.order;
      const target = o.stage === 'pickup' ? o.shop : o.drop, plan = this.schedule([o, ...this.pending]);
      return {
        title: head,
        html: `<div class="courier-card"><b>${t(o.stage === 'pickup' ? 'courier.pickup' : 'courier.deliver')}</b>: ${html(target.label)}<br>
        ${o.stage === 'pickup' ? `${t('courier.then', { drop: html(o.drop.label) })}<br>` : ''}${t('courier.left', { time: formatClock(o.left), reward: formatKc(o.base) })}<br>
        <small>${this.hint(o)}</small></div>
        <ol>${[o, ...this.pending].map((s, i) => `<li>${html(s.drop.label)}${plan[i] || ` · ${formatClock(s.left)}`} ${i && o.stage === 'deliver' && !this.carrying ? `<button data-a="ap:courier:next" data-v="${s.id}">${t('courier.go')}</button>` : ''}</li>`).join('')}</ol>
        <button data-a="ap:courier:cancel">${t('courier.cancelBtn')}</button>`,
      };
    }
    const rank = careerRank(this.missions.ratings.courier);
    const van = this.vehicles.current?.kind === 'van';
    if (van && rank < 3) return { title: head, html: t('courier.batchIntro') + this.historyHtml() };
    const demand = this.currentDemand();
    if (performance.now() - this.offersAt > 60000 || !this.offers.length || this.offersKey !== this.offerContextKey(van, demand)) this.makeOffers(demand);
    const rows = this.offers
      .map(
        (
          o,
        ) => `<div class="courier-card"><b>${o.shop.label}</b><ol>${[o.drop, ...o.extra].map((d) => `<li>${html(d.label)}</li>`).join('')}</ol><small>${this.estimate(o)}</small><br>
      <button data-a="ap:courier:accept" data-v="${o.id}">${t('courier.accept')}</button></div>`,
      )
      .join('');
    const level = t(demand.level === 'quiet' ? 'courier.demand.level.quiet' : demand.level === 'steady' ? 'courier.demand.level.steady' : 'courier.demand.level.busy');
    const rentals = this.ctx.canTravel
      ? `<button class="secondary" data-a="ap:courier:bike">${t('courier.navBike')}</button>
      <button class="secondary" data-a="ap:courier:cargoBike">${t('courier.navCargoBike')}</button>
      ${rank === 3 ? `<button class="secondary" data-a="ap:courier:van">${t('courier.navVan')}</button>` : ''}`
      : '';
    return {
      title: head,
      html: `<p>${t('courier.batchIntro')} ${t(rank === 3 ? 'career.van' : rank === 2 ? 'career.long' : 'career.local')}</p><p class="courier-demand courier-demand--${demand.level}">${t('courier.demand', { level })}</p><button data-a="ap:courier:tempo">${t(this.realistic ? 'courier.real' : 'courier.quick')}</button>${rows || t('courier.noShops')}<button data-a="ap:courier:refresh">${t('courier.refresh')}</button> ${rentals}${this.historyHtml()}`,
    };
  }

  private estimate(o: Offer): string {
    let prev = o.shop,
      meters = 0,
      reward = 0;
    for (const [i, drop] of [o.drop, ...o.extra].entries()) {
      const leg = Math.hypot(drop.x - prev.x, drop.z - prev.z) * 1.4;
      meters += leg;
      reward += deliveryLeg(leg, o.groceries ? 2 + (i % 2) : 1, this.realistic).base;
      prev = drop;
    }
    return t('courier.offerInfo', { km: fmtNum(meters / 1000, 1), reward: formatKc(reward) });
  }

  private hint(o: Order) {
    if (o.stage === 'pickup') return this.prepLeft > 0 ? t('courier.preparing', { place:o.shop.label, time: formatClock(this.prepLeft) }) : t(o.groceries ? 'courier.load' : o.basket ? 'courier.loadBasket' : 'courier.loadFoot', helpKeys(this.ctx.input.bindings));
    if (o.basket) return t('courier.walkBasket');
    if (!o.groceries) return t('courier.walk', { temp: mealTemperature(o.age, true, o.ambientC) });
    if (o.window && this.early(o)) return t('courier.early', { window: this.windowText(o.window) });
    return t(this.carrying ? 'courier.carry' : 'courier.park', { bags: o.bags });
  }

  private historyHtml(): string {
    const s = this.stats;
    return `<p style="font-size:12px;color:#8a96a6;margin-top:10px">${t('courier.history', { n: s.deliveries, earned: formatKc(s.earned) })}${s.cancelled ? t('courier.historyCancelled', { n: s.cancelled }) : ''}${s.last ? t('courier.last', { stars: '★'.repeat(s.last.stars) + '☆'.repeat(5 - s.last.stars) }) : ''}</p>`;
  }

  private action(a: string, v?: string): { title: string; html: string } | void {
    if ((a === 'van' || a === 'bike' || a === 'cargoBike') && !this.order && this.ctx.canTravel) {
      const kind = a === 'van' ? 'van' : a === 'cargoBike' ? 'cargoBike' : 'ebike',
        p = this.ctx.player.pos;
      let nearest: Vehicle | undefined,
        distance = Infinity;
      for (const v of this.vehicles.vehicles) {
        const d = Math.hypot(v.pos.x - p.x, v.pos.z - p.z);
        if (!v.occupied && !v.maintenance && !v.externalModel && v.kind === kind && d < distance) {
          nearest = v;
          distance = d;
        }
      }
      if (nearest) {
        const depotKey = nearest.depot === 'andel' ? 'courier.depot.andel' : 'courier.depot.florenc';
        const key = kind === 'van' ? 'courier.vanLabel' : kind === 'cargoBike' ? depotKey : 'courier.bikeLabel';
        this.setWaypoint({
          x: nearest.pos.x,
          z: nearest.pos.z,
          get label() {
            return t(key);
          },
        });
        this.ctx.hud.notify(t(kind === 'van' ? 'courier.nearestVan' : kind === 'cargoBike' ? 'courier.nearestCargoBike' : 'courier.nearestBike', {
          dist: `${Math.round(distance)} m`, depot: t(depotKey),
        }));
      } else this.ctx.hud.notify(t(kind === 'van' ? 'courier.noVan' : kind === 'cargoBike' ? 'courier.noCargoBike' : 'courier.noBike'), 'bad');
      return this.screen();
    }
    if (a === 'tempo' && !this.order) {
      this.realistic = !this.realistic;
      return this.screen();
    }
    if (a === 'next' && this.order?.stage === 'deliver' && !this.carrying) {
      const i = this.pending.findIndex((o) => o.id === Number(v));
      if (i >= 0) {
        this.clearCustomer();
        this.order = this.pending.splice(i, 1, this.order)[0];
        if (this.missionId) this.missions.refreshTarget(this.missionId);
      }
      return this.screen();
    }
    if (a === 'accept') {
      const o = this.offers.find((x) => x.id === Number(v));
      if (o) this.accept(o);
      return this.screen();
    }
    if (a === 'cancel') {
      this.cancel();
      return this.screen();
    }
    if (a === 'refresh') {
      this.makeOffers();
      return this.screen();
    }
  }

  private ensureAddresses(): void {
    if (this.addresses || this.addressesLoading) return;
    this.addressesLoading = true;
    void loadAddresses().then(rows => {
      this.addressesLoading = false;
      this.addresses = new Map(rows.map(a => [a.id, a]));
      this.offersAt = -Infinity;
    }, error => {
      this.addressesLoading = false;
      console.warn('Adresy se nenačetly:', error);
    });
  }

  makeOffers(demand = this.currentDemand()): CourierDemand {
    if (!this.addresses) this.ensureAddresses();
    this.offersAt = performance.now();
    this.offers = [];
    const g = this.graph();
    const p = this.ctx.player.pos;
    const groceries = this.vehicles.current?.kind === 'van';
    const seed = this.offerSeed(groceries);
    this.offersKey = this.offerContextKey(groceries, demand);
    if (!g || !this.ctx.outdoors || (this.ctx.player.mode !== 'foot' && !['car', 'van', 'ebike', 'cargoBike'].includes(this.vehicles.current?.kind ?? '')))
      return demand;
    if (this.vehicles.current?.maintenance || this.vehicles.current?.externalModel) return demand;
    const rnd = mulberry32(seed);
    const doors = this.places.doors;
    const within = (ok: (type: string) => boolean) => doors.filter((d) => ok(d.type) && Math.hypot(d.x - p.x, d.z - p.z) < 1000);
    const shops = within((type) => (groceries ? type === 'shop' : !!SHOP_LABEL[type]));
    // vedle jídla nejvýš jeden malý nákup, a to poslední v seznamu; mimo jídelní špičku spíš než v ní
    const grocers = groceries || !basketOpen(this.ctx.time.hour) ? [] : within((type) => type === 'shop');
    const withBasket = grocers.length > 0 && rnd() < basketShare(demand.intensity);
    const total = withBasket ? Math.max(2, demand.offers) : demand.offers;
    for (let n = 0; n < 12 && this.offers.length < total; n++) {
      const basket = withBasket && grocers.length > 0 && !this.offers.some((o) => o.basket) && (this.offers.length === total - 1 || !shops.length), from = basket ? grocers : shops;
      if (!from.length) break;
      const sh = from.splice(Math.floor(rnd() * from.length), 1)[0];
      // Nakládka i vykládka mají být dosažitelné z vozovky, ne z hloubi pěší zóny.
      if (groceries && !g.nearest(sh.x, sh.z, 'car', 25)) continue;
      const long = !basket && this.offers.length === 1 && careerRank(this.missions.ratings.courier) >= 2;
      const pool = doors.filter((d) => {
        const dist = Math.hypot(d.x - sh.x, d.z - sh.z);
        return !d.landmark && (long ? dist >= 1400 && dist <= 2600 : dist >= 400 && dist < 1400);
      });
      const drops: Place[] = [];
      const count = rnd() < 0.5 ? 2 : 3;
      for (let tries = 0; pool.length && drops.length < count && tries < 24; tries++) {
        const d = pool.splice(Math.floor(rnd() * pool.length), 1)[0];
        if (drops.some((p) => Math.hypot(p.x - d.x, p.z - d.z) < 60)) continue;
        const street = g.nearest(d.x, d.z, groceries ? 'car' : null, groceries ? 28 : 60, (e) => !!g.nameOf(e));
        if (!street) continue;
        // POI může být uvnitř obrysu: postava musí stát na přístupné straně stěny.
        // Vstup stojí blízko u stěny; s větším odstupem by se cíl odsunul od domu, někdy až do vozovky.
        const spot = this.ctx.collision.freeSpot(d.x, d.z, 0.35, 4);
        if (spot) {
          // ID má přednost před blízkostí: dvě sousední budovy nesdílejí číslo.
          // Dlaždice nenesou typ OSM ID. U relace kontrolujeme i polohu centroidu.
          const row = this.addresses?.get('way/' + d.buildingId) ?? this.addresses?.get('relation/' + d.buildingId);
          const address = row && Math.hypot(d.x - row.x, d.z - row.z) < 70
            && g.nearest(d.x, d.z, groceries ? 'car' : null, groceries ? 28 : 60, e => g.nameOf(e) === row.street) ? row : null;
          // Adresu uzamkneme při vzniku nabídky; pozdní doplnění katalogu nesmí změnit rozjetou zakázku.
          const drop = doorstep(spot.x, spot.z, address ? { street: address.street, number: address.number } : { street: g.nameOf(street.edge)! });
          if (d.poi !== undefined) this.dropDoors.set(drop, { tile: d.tile, poi: d.poi, x: d.x, z: d.z });
          drops.push(drop);
        }
      }
      if (drops.length >= 2) {
        const [drop, ...extra] = nearestStops(sh, drops);
        this.offers.push({
          id: (0x80000000 | ((seed + this.offers.length) & 0x7fffffff)) >>> 0,
          groceries,
          basket,
          drop,
          extra,
          shop: pickupPlace(sh.x, sh.z, sh.type, groceries, basket),
        });
      }
    }
    return demand;
  }

  accept(o: Offer): void {
    const g = this.graph();
    if (
      !g ||
      !this.ctx.outdoors ||
      (this.ctx.player.mode !== 'foot' && !['car', 'van', 'ebike', 'cargoBike'].includes(this.vehicles.current?.kind ?? '')) ||
      this.missions.busy() ||
      o.groceries !== (this.vehicles.current?.kind === 'van')
    )
      return;
    const mode = o.groceries || this.vehicles.current?.kind === 'car' ? 'car' : this.onBike ? 'bike' : 'foot';
    let prev = o.shop;
    const p = this.ctx.player.pos;
    let limit = Math.round(Math.hypot(p.x - prev.x, p.z - prev.z) / 4);
    const drops = [o.drop, ...o.extra], windows = o.groceries && this.realistic ? this.plannedWindows(o, drops) : null;
    const orders = (windows ? windows.map(w => drops[w.id]) : drops).map((drop, i): Order => {
      const len = g.routeXZ(prev.x, prev.z, drop.x, drop.z, mode)?.length ?? Math.hypot(prev.x - drop.x, prev.z - drop.z) * 1.4;
      const window = windows?.[i];
      const bags = o.groceries ? 2 + ((window?.id ?? i) % 2) : 1;
      const leg = deliveryLeg(len, bags, this.realistic);
      limit += leg.seconds;
      prev = drop;
      const id = this.nextId++, last = window ? Math.round(window.to - this.ctx.time.abs) : limit;
      return this.orderAt({
        ...o,
        id,
        ...(window ? { window: { ...window, id } } : {}),
        drop,
        bags,
        age: 0,
        ambientC: 20,
        stage: 'pickup',
        limit: last,
        left: last,
        base: leg.base,
      });
    });
    // Příprava probíhá souběžně s cestou k výdeji, v rámci rezervy první zastávky.
    const [first] = orders;
    if (!this.begin(orders)) return;
    this.followAt = 0;
    for (const order of orders) this.followDoor(order);
    this.van = o.groceries ? this.vehicles.current : null;
    this.rememberRide(); // uložit lze i před prvním krokem simulace
    this.emptyPayloadKg = this.van?.payloadKg ?? 0;
    this.prepSeconds = this.prepLeft = o.groceries ? (this.realistic ? 90 + orders.length * 30 : 8)
      : courierPreparationSeconds(o.shop.kind ?? 'restaurant', orders.length, this.realistic);
    this.missions.radio.send(() => t('courier.accepted', { shop: first.shop.label, drop: first.drop.label, time: formatClock(first.limit) }));
    this.offers = [];
    this.ctx.hud.notify(this.hint(first), 'good');
  }

  private orderAt(o: Omit<Order, 'wp'>): Order {
    const label = () => this.waypointLabel(order), { x, z } = o.stage === 'pickup' ? o.shop : o.drop;
    const order: Order = { ...o, wp: { x, z, keep: true, get label() { return label(); } } };
    return order;
  }

  /** Zapíše dávku do rámce zakázek; `resume` = pokračování z uložené pozice. */
  private begin(orders: Order[], resume?: Pick<CourierRun, 'done' | 'loaded' | 'clock' | 'loss'>): boolean {
    const [first, ...pending] = orders, done = resume?.done ?? 0, loss = resume?.loss ?? cleanDrive();
    if (!this.missions.start('courier', {
      objectives: Array.from({ length: 1 + done + orders.length }, () => ({ kind: 'confirm' as const })),
      base: 0, limit: Math.max(...orders.map(s => s.limit)) + 301,
    }, {
      target: () => (this.order ?? first).wp,
      timer: m => (this.order?.window ? this.order.left : (this.order ?? first).limit - m.clock),
      confirm: (m, dt) => this.update(m, dt),
      roughEvent: () => {
        if (this.order?.stage === 'deliver' && !this.van) this.ctx.hud.notify(t('courier.spill'), 'bad');
      },
      step: m => {
        if (m.step === 1) this.collect();
        else {
          this.settle(m.rating!);
          this.done++;
          this.replan();
          this.order = this.pending.shift()!;
          this.weighVan();
        }
      },
      rate: () => this.result
        ? { stars: this.result.stars, pay: this.result.reward - this.result.tip, tip: this.result.tip }
        : { stars: 1, pay: 0, tip: 0, cancelled: true },
      end: (m, payout) => {
        if (m.state !== 'done') this.missions.radio.send(() => t(m.failure === 'timeout' ? 'courier.tooLate' : 'courier.cancelled'));
        if (m.state === 'done') this.settle(m.rating!, payout);
        else if (m.failure === 'timeout') {
          addCancelled(this.stats, 1 + this.pending.length); // počítají se zákazníci, ne tašky; dávku, kterou kurýr nepřevzal, nedostane nikdo z nich
          this.ctx.hud.notify(t('courier.tooLate'), 'bad');
        } else this.ctx.hud.notify(t('courier.cancelled'));
        this.clearStop();
        this.order = null;
        this.pending = [];
        this.missionId = this.earlyWarned = null;
        this.weighVan();
        this.van = this.ride = null;
      },
    }, resume && { step: resume.loaded ? 1 + done : 0, clock: resume.clock, ...loss, damage: loss.vehicleDamage + loss.propertyDamage })) return false;
    this.missionId = this.missions.current!.id;
    this.lastAbs = this.ctx.time.abs;
    this.pickupPressed = false;
    this.order = first;
    this.pending = pending;
    this.done = done;
    return true;
  }

  // ---------- uložená pozice ----------
  get active(): boolean { return !!this.order; }
  get title(): string { return t('courier.app'); }
  /** panel kreslí rámec zakázek */
  panel(): null { return null; }

  private rememberRide(): void {
    const v = this.vehicles.current;
    if (v && !v.bore && (this.van ? v === this.van : RUN_VEHICLES.some((k) => k === v.kind)))
      this.ride = { vehicle: v, x: v.pos.x, y: v.pos.y, z: v.pos.z, h: v.heading };
  }

  saveJob(): Pick<Jobs, 'courierRun'> {
    const o = this.order, m = this.missions.current, r = this.ride;
    if (!o || !m || m.id !== this.missionId) return {};
    const kind = r?.vehicle.owned ? (r.vehicle.kind === 'van' ? 'ownVan' : 'ownCar')
      : RUN_VEHICLES.find((k) => k === r?.vehicle.kind);
    const { roughEvents, impacts, redLights, vehicleDamage, propertyDamage } = m, loss = { roughEvents, impacts, redLights, vehicleDamage, propertyDamage };
    const stops = [o, ...this.pending].map((s) => ({
      x: s.drop.x, z: s.drop.z, street: s.drop.address?.street ?? s.drop.label, ...(s.drop.address?.number ? { number: s.drop.address.number } : {}),
      bags: s.bags, limit: s.limit, base: s.base, age: s.age, ambientC: s.ambientC,
      ...(s.window ? { window: { from: s.window.from, to: s.window.to, service: s.window.service } } : {}),
    }));
    return { courierRun: { groceries: o.groceries, basket: o.basket, realistic: this.realistic,
      shop: { x: o.shop.x, z: o.shop.z, kind: o.shop.kind ?? 'restaurant' }, loaded: o.stage === 'deliver', done: this.done,
      ...(this.carrying ? { carrying: true } : {}),
      clock: m.clock, prep: this.prepSeconds, at: this.lastAbs, stops,
      ...(Object.values(loss).some(Boolean) ? { loss } : {}),
      ...(r && kind ? { vehicle: { kind, ...(kind === 'car' && r.vehicle.carSpec ? { body: r.vehicle.carSpec.body } : {}),
        x: r.x, y: r.y, z: r.z, h: Math.atan2(Math.sin(r.h), Math.cos(r.h)) } } : {}) } };
  }

  /**
   * Vzdálené dveře se ověřují až na vyžádání: přijatý cíl se za nimi posune. Když k nim nevede cesta,
   * předá se zásilka na ulici před domem.
   */
  private followDoor(o: Order): void {
    const from = this.dropDoors.get(o.drop);
    if (!from || (o === this.order && (this.customer !== null || this.doorbellPressed || this.doorOpenLeft > 0))) return;
    const door = this.places.doors.find((d) => d.tile === from.tile && d.poi === from.poi);
    let point: { x: number; z: number } | null | undefined;
    if (door) {
      if (!this.places.settled(door)) { this.places.verify(door); return; }
      if (door.x !== from.x || door.z !== from.z) point = this.ctx.collision.freeSpot(door.x, door.z, 0.35, 4);
    } else if (this.places.unreachable.get(from.tile)?.includes(from.poi)) point = this.graph()?.nearest(o.drop.x, o.drop.z, null, 60);
    else return; // dlaždice není načtená
    this.dropDoors.delete(o.drop);
    if (point) this.moveDrop(o, point.x, point.z);
  }

  private moveDrop(o: Order, x: number, z: number): void {
    o.drop = doorstep(x, z, o.drop.address!);
    if (o.stage !== 'deliver') return;
    o.wp.x = x;
    o.wp.z = z;
    if (o === this.order && this.missionId) this.missions.refreshTarget(this.missionId);
  }

  /** Dlaždice i adresář mohou dorazit až cestou. Bez shody čísla a ulice zůstává původní bod. */
  private alignDrop(o: Order): void {
    const { address, x, z } = o.drop;
    if (!address?.number) return;
    if (!this.addresses) { this.ensureAddresses(); return; }
    let nearest = 16; // posun vstupu do 12 m a hledání volného bodu do 4 m
    let door;
    for (const d of this.places.doors) {
      if (d.landmark || d.buildingId === undefined) continue;
      const distance = Math.hypot(d.x - x, d.z - z);
      if (distance > nearest) continue;
      const row = this.addresses.get('way/' + d.buildingId) ?? this.addresses.get('relation/' + d.buildingId);
      if (row?.street !== address.street || row.number !== address.number || Math.hypot(d.x - row.x, d.z - row.z) >= 70) continue;
      nearest = distance;
      door = d;
    }
    if (!door) return;
    const point = this.ctx.collision.freeSpot(door.x, door.z, 0.35, 4);
    if (!point) return;
    if (!this.places.pendingDoorChecks && this.places.settled(door)) this.restored.delete(o);
    if (point.x !== x || point.z !== z) this.moveDrop(o, point.x, point.z);
  }

  loadJob(jobs?: Jobs): void {
    if (!jobs?.courierRun || this.order) return;
    const run = shiftRun(jobs.courierRun, this.ctx.time.abs), { groceries, basket } = run;
    // Vlastní vůz načítá telefon před zakázkami. Druhý vůz by zabral stejné místo.
    const ownedKind = run.vehicle?.kind === 'ownCar' ? 'car' : run.vehicle?.kind === 'ownVan' ? 'van' : null;
    const owned = ownedKind ? this.vehicles.vehicles.find(v => v.owned && v.kind === ownedKind) : undefined;
    if (ownedKind && !owned) { this.ctx.hud.notify(t('mission.interrupted'), 'info'); return; }
    const shop = pickupPlace(run.shop.x, run.shop.z, run.shop.kind, groceries, basket);
    const orders = run.stops.map((s): Order => {
      const id = this.nextId++;
      return this.orderAt({ id, shop, drop: doorstep(s.x, s.z, { street: s.street, number: s.number }), extra: [], groceries, basket,
        stage: run.loaded ? 'deliver' : 'pickup', limit: s.limit, left: s.window ? s.window.to - run.at : s.limit - run.clock,
        base: s.base, bags: s.bags, age: s.age, ambientC: s.ambientC, ...(s.window ? { window: { ...s.window, id } } : {}) });
    });
    for (const o of orders) if (o.drop.address?.number) {
      this.restored.add(o);
      this.alignDrop(o);
    }
    this.checkDoorAt = 0;
    if (!this.begin(orders, run)) { this.ctx.hud.notify(t('mission.interrupted'), 'info'); return; }
    this.carrying = run.carrying === true;
    this.realistic = run.realistic;
    this.prepSeconds = run.prep;
    this.prepLeft = Math.max(0, run.prep - run.clock);
    if (run.vehicle) {
      const { kind, x, y, z, h } = run.vehicle;
      const vehicle = kind === 'ownCar' || kind === 'ownVan' ? owned!
        : new Vehicle(kind, x, z, h, kind === 'car' ? '#748598' : kind === 'van' ? '#e8e8e4' : '#2ecc71', true, run.vehicle.body);
      if (!owned) {
        vehicle.paid = true; // poplatek už proběhl při prvním nástupu
        this.vehicles.addVehicle(vehicle, y);
      }
      this.ride = { vehicle, x: vehicle.pos.x, y: vehicle.pos.y, z: vehicle.pos.z, h: vehicle.heading };
      if (groceries) { this.van = vehicle; this.emptyPayloadKg = vehicle.payloadKg; this.weighVan(); }
    }
    this.missions.refreshTarget(this.missionId!);
    const [o] = orders;
    this.ctx.hud.notify(o.window ? t('courier.resumedWindow', { drop: o.drop.label, window: this.windowText(o.window) }) : t('courier.resumed', { place: (run.loaded ? o.drop : shop).label }), 'info', 9000);
  }

  /** Uložení za jízdy: hráč se vrátí pěšky k vozidlu dávky. */
  saveSpot(): { x: number; z: number; y: number; heading: number } | null {
    const r = this.ride;
    if (!this.order || !r || this.vehicles.current !== r.vehicle || !this.ctx.outdoors) return null;
    const p = vehicleExit(this.ctx.collision, r, r.h, r.vehicle.spec.radius, false);
    return p ? { x: p.x, z: p.z, y: this.ctx.collision.groundAt(p.x, p.z, p.yHint).y, heading: r.h } : null;
  }

  /** Okna zákazníků už v navrženém pořadí; `id` je pořadí dveří v nabídce. */
  private plannedWindows(o: Offer, drops: readonly Place[]): PlannedStop[] {
    const { abs, seconds } = this.ctx.time, ready = Math.max(90 + drops.length * 30, vanTravel(this.ctx.player.pos, o.shop));
    const travel = (a: number | null, b: number) => vanTravel(a === null ? o.shop : drops[a], drops[b]);
    const stops = drops.map((_, id) => ({ id, service: unloading(2 + id % 2) }));
    return planStops(deliveryWindows(stops, abs + ready, seconds + ready, travel, mulberry32(o.id)), abs + ready, travel);
  }

  /** Po každé zastávce se zbytek seřadí podle oken; hráč smí v telefonu jet jinam. */
  private replan(): void {
    const stops = this.pending, windows = stops.flatMap(s => s.window ?? []), p = this.ctx.player.pos;
    if (stops.length < 2 || windows.length !== stops.length) return;
    const at = new Map(stops.map(s => [s.id, s]));
    this.pending = planStops(windows, this.ctx.time.abs, (a, b) => vanTravel(a === null ? p : at.get(a)!.drop, at.get(b)!.drop)).map(w => at.get(w.id)!);
  }

  private clearCustomer(): void {
    if (this.customer !== null) this.people.remove(this.customer);
    this.customer = null; this.customerSpot = null;
    // daleko od zákazníka hráč tašku dál nese, ruku uvolní jen přerušené předání
    if (this.handing) {
      if (this.bag) this.bag.visible = false;
      this.ctx.player.avatar.setCarry(null);
    }
    this.handing = 0;
    this.doorbellPressed = false;
    this.doorOpenLeft = 0;
  }

  private clearPickupCrew(): void {
    for (const id of this.pickupCrew) this.people.remove(id);
    this.pickupCrew.length = 0; this.pickupPositions.length = 0;
    for (const pack of this.pickupPacks) { this.ctx.scene.remove(pack); pack.geometry.dispose(); pack.material.dispose(); }
    this.pickupPacks.length = 0;
    if (this.order?.stage === 'pickup' && this.bag) this.bag.visible = false;
    this.pickupDoor = null;
  }

  private restrictBikeInPedestrianZone(vehicle: Vehicle | null): void {
    if (this.restrictedBike && this.restrictedBike !== vehicle) this.restrictedBike.courierPedestrianSlow = false;
    this.restrictedBike = vehicle;
    if (vehicle) vehicle.courierPedestrianSlow = true;
  }

  private ensureBackpack(): void {
    if (!this.backpack) this.backpack = courierBackpack();
    const avatar = this.ctx.player.avatar;
    if (this.backpack.parent !== avatar.bones[BONE.CHEST]) {
      avatar.bones[BONE.CHEST].add(this.backpack);
      const scale = avatar.dims.height / 1.78;
      this.backpack.scale.setScalar(scale);
      this.backpack.position.set(0, 1.22 * scale - avatar.dims.chestY, -0.22 * scale);
    }
    this.backpack.visible = true;
  }

  /** Co má kurýr v ruce: velký nákup začíná krabicí, poslední kus a jídlo jsou v papírové tašce. */
  private ensureParcel(): THREE.Mesh {
    const kind = this.order?.groceries && this.order.bags > 1 ? 'box' : 'bag', fine = ultraMode.has('people'), look = `${kind}:${fine}`;
    if (this.bag?.userData.look !== look) {
      if (this.bag) { this.bag.removeFromParent(); this.bag.geometry.dispose(); this.bag.material.dispose(); }
      this.bag = courierParcel(kind, fine);
      this.bag.userData.look = look;
      this.ctx.scene.add(this.bag);
    }
    return this.bag;
  }

  /** Tašku drží jedna ruka u boku, krabici postavy v dlouhém kabátu oběma rukama před tělem. */
  private get holdKind(): CarryKind {
    return this.order?.groceries && this.order.bags > 1 && this.ctx.player.avatar.boxInFront ? 'front' : 'side';
  }

  /** taška visí uchem v bodě `hand` */
  private hangBag(hand: THREE.Vector3, heading: number): void {
    const parcel = this.ensureParcel();
    parcel.position.copy(hand);
    parcel.position.y -= BAG_HANDLE;
    layHandle(parcel, this.ctx.player.avatar.carryFront); // krabici před tělem drží dlaně na bocích, ucho leží na víku
    parcel.rotation.y = heading;
    parcel.visible = true;
  }

  /**
   * Když ruka patří póze (sezení, úder), nákup stojí na zemi tam, kde ho člověk odložil. Při plavání, bruslení nebo šplhání
   * ho není kam položit a dál než na krok od člověka nezůstane.
   */
  private get canPutDown(): boolean {
    const p = this.ctx.player;
    return p.onGround && !p.swimming && !p.skating && (!this.putAt || Math.hypot(p.pos.x - this.putAt.x, p.pos.z - this.putAt.z) < 1.2);
  }

  /** nákup na zemi vedle pravé nohy */
  private putDown(): void {
    if (this.putAt) return;
    this.putAt = this.ctx.player.pos.clone();
    const { pos, heading } = this.ctx.player, sin = Math.sin(heading), cos = Math.cos(heading), parcel = this.ensureParcel();
    const x = pos.x + sin * 0.3 - cos * 0.38, z = pos.z + cos * 0.3 + sin * 0.38;
    parcel.position.set(x, this.ctx.collision.groundAt(x, z, pos.y + 0.3).y + PARCEL_BOTTOM, z);
    layHandle(parcel, 0);
    parcel.rotation.y = heading + Math.PI / 2;
  }

  private ensurePickupCrew(order: Order, y: number): void {
    if (this.pickupDoor === order.shop && this.pickupCrew.length) return;
    this.clearPickupCrew();
    this.pickupDoor = order.shop;
    const door = order.shop;
    const placed: Array<{ x: number; z: number }> = [];
    const offsets: Array<[number, number]> = [
      [0.6, 0], [-0.9, 0.7], [0.9, 0.9], [-1.6, -0.5], [1.6, -0.5],
      [0, 1.6], [0, -1.6], [-1.6, 1.1], [1.6, 1.1],
    ];
    for (let i = 0; i < 3; i++) {
      let spot: { x: number; z: number } | null = null;
      const candidates = [...offsets];
      for (const r of [0.55, 0.9, 1.3, 1.7, 2.05, 2.5, 3, 3.5]) for (let n = 0; n < 16; n++) {
        const a = (n + i * 2) * Math.PI / 8;
        candidates.push([Math.cos(a) * r, Math.sin(a) * r]);
      }
      for (const [dx, dz] of candidates) {
        const candidate = this.ctx.collision.freeSpot(door.x + dx, door.z + dz, 0.32, 0.45);
        if (candidate && !((this.ctx.world.tramClear?.railDistance(candidate.x, candidate.z) ?? Infinity) < WALKER_GAUGE) && placed.every(p => Math.hypot(candidate.x - p.x, candidate.z - p.z) > 0.62)) {
          spot = candidate;
          break;
        }
      }
      if (!spot) continue;
      placed.push(spot);
      const ground = this.ctx.collision.feetAt(spot.x, spot.z, y + 1);
      const heading = Math.atan2(door.x - spot.x, door.z - spot.z);
      const look = generatePerson(order.id + 1201 + i * 19, { temp: this.ctx.weather.temp, rain: this.ctx.weather.p.rain, snow: this.ctx.weather.p.snow, month: this.ctx.time.today.m }, 'adult');
      const id = this.people.add(look, spot.x, ground, spot.z, heading, STATE.WAIT);
      this.pickupCrew.push(id); this.pickupPositions.push({ x: spot.x, y: ground, z: spot.z });
      if (i === 0) this.people.setCarry(id, true);
      else {
        const pack = courierBackpack();
        pack.material.color.set(i === 1 ? '#a7c7ba' : '#c9a7a5');
        const scale = look.scale * bodyDims(ARCHETYPES[look.arch].body).height / 1.78;
        pack.scale.setScalar(scale);
        pack.position.set(spot.x - Math.sin(heading) * 0.22 * scale, ground + 1.22 * scale, spot.z - Math.cos(heading) * 0.22 * scale);
        pack.rotation.y = heading; this.ctx.scene.add(pack); this.pickupPacks.push(pack);
      }
    }
  }

  /** Estimate a typical grocery bag at 12 kg; restore the previous load after delivery. */
  private weighVan(): void {
    if (!this.van) return;
    const bags = [this.order, ...this.pending].reduce((n, s) => n + (s?.stage === 'deliver' ? s.bags : 0), 0);
    this.van.payloadKg = this.emptyPayloadKg + bags * GROCERY_BAG_MASS_KG;
  }

  private clearStop(): void {
    this.clearCustomer();
    this.clearPickupCrew();
    this.restrictBikeInPedestrianZone(null);
    this.zoneWarned = false;
    this.carrying = false;
    this.result = null;
    if (this.bag) this.bag.visible = false;
    if (this.backpack) this.backpack.visible = false;
    this.pickupAnimation = -1;
    this.ctx.player.avatar.setCarry(null);
    this.marker.visible = false;
  }

  cancel(): void {
    if (this.missionId) this.missions.cancel(this.missionId);
  }

  private collect(): void {
    const o = this.order!;
    for (const stop of [o, ...this.pending]) {
      stop.stage = 'deliver';
      stop.wp.x = stop.drop.x;
      stop.wp.z = stop.drop.z;
      stop.ambientC = this.ctx.weather.temp;
      stop.age = 0;
    }
    if (this.pickupCrew[0] !== undefined) this.people.setCarry(this.pickupCrew[0], false);
    if (!o.groceries && !this.van) this.ensureBackpack();
    this.weighVan();
    const time = formatClock(o.left);
    this.missions.radio.send(() => o.window ? t('courier.pickedUpWindow', { drop: o.drop.label, window: this.windowText(o.window) }) : t('courier.pickedUp', { drop: o.drop.label, time }));
    this.ctx.hud.notify(this.hint(o), 'good');
  }

  private update(m: Mission, dt: number): boolean {
    const o = this.order!;
    const clock = m.clock + dt, { abs } = this.ctx.time, skipped = abs - this.lastAbs - dt;
    this.lastAbs = abs;
    // skutečné hodiny běží i v pauze, zakázka ne: okna se posunou o dobu, kdy simulace stála
    if (skipped > PAUSE_GAP) {
      for (const { window } of [o, ...this.pending]) if (window) { window.from += skipped; window.to += skipped; }
      // kratší posun se na hodinách sotva pozná
      if (o.window && skipped >= 60) this.ctx.hud.notify(t('courier.windowMoved', { drop: o.drop.label, window: this.windowText(o.window) }), 'info', 7000);
    }
    for (const stop of [o, ...this.pending]) {
      stop.left = stop.window ? stop.window.to - this.ctx.time.abs : stop.limit - clock;
      if (m.step > 0) stop.age += dt;
    }
    this.prepLeft = Math.max(0, this.prepSeconds - clock);
    if (o.left < -300) {
      if (m.step === 0) {
        this.missions.expire(m.id);
        return false;
      }
      return true; // propadlá zastávka: posun bez výplaty, zbytek dávky může ještě stihnout
    }
    const p = this.ctx.player.pos,
      v = this.vehicles.current;
    this.rememberRide();
    if (o.stage !== 'pickup' && this.pickupDoor && Math.hypot(p.x - this.pickupDoor.x, p.z - this.pickupDoor.z) > 60) this.clearPickupCrew();
    let restrictedZone = false;
    const graph = this.graph();
    if (this.missionId && this.onBike && graph && v) {
      restrictedZone = courierBikeInWalkingZone(graph, p.x, p.z);
    }
    if (restrictedZone && v) {
      this.restrictBikeInPedestrianZone(v);
      if (!this.zoneWarned) this.ctx.hud.notify(t('courier.dismountZone'), 'bad');
      this.zoneWarned = true;
    } else {
      this.restrictBikeInPedestrianZone(null);
      this.zoneWarned = false;
    }
    const speed = Math.abs(v?.speed ?? 0);
    if (clock >= this.followAt) {
      this.followAt = clock + 1;
      for (const order of [o, ...this.pending]) this.followDoor(order);
    }
    if (this.restored.has(o) && clock >= this.checkDoorAt && this.customer === null && !this.doorbellPressed && this.doorOpenLeft <= 0) {
      this.checkDoorAt = clock + 1;
      if (Math.hypot(p.x - o.drop.x, p.z - o.drop.z) < 200) this.alignDrop(o);
    }
    const target = o.stage === 'pickup' ? o.shop : o.drop;
    const d = Math.hypot(p.x - target.x, p.z - target.z);
    const y = this.ctx.collision.groundAt(target.x, target.z, this.ctx.collision.standAt(target.x, target.z) + 1).y;
    const nearFloor = Math.abs(p.y - y) < 4;
    this.marker.visible = this.ctx.outdoors && (d > 8 || o.stage === 'pickup');
    this.marker.position.set(target.x, y + 20, target.z);
    if (o.stage === 'pickup') {
      if (d <= 60) {
        this.ensurePickupCrew(o, y);
        const staff = this.pickupCrew[0], place = this.pickupPositions[0];
        if (staff !== undefined && place) {
          this.people.setTransform(staff, place.x, place.y, place.z, Math.atan2(p.x - place.x, p.z - place.z));
          if (this.pickupAnimation < 0 && !this.van) {
            this.people.carryHandPoint(staff, this.pickupStart);
            this.hangBag(this.pickupStart, Math.atan2(p.x - place.x, p.z - place.z));
          }
        }
      } else this.clearPickupCrew();
      if (this.pickupAnimation >= 0) {
        this.pickupAnimation = Math.min(0.8, this.pickupAnimation + dt);
        const staff = this.pickupCrew[0];
        if (staff !== undefined) this.people.carryHandPoint(staff, this.pickupStart);
        const parcel = this.ensureParcel(), { avatar, heading } = this.ctx.player, time = this.pickupAnimation;
        // z ruky do ruky, jídlo potom do batohu, nákup zůstane v ruce
        avatar.setCarry('offer');
        avatar.carryPoint(this.hand);
        this.hand.lerpVectors(this.pickupStart, this.hand, smooth((time - 0.25) / 0.25));
        this.hangBag(this.hand, heading);
        if (!o.groceries) {
          this.ensureBackpack();
          this.backpack!.visible = time >= 0.6;
          this.backpack!.getWorldPosition(this.receiveHand);
          parcel.position.lerp(this.receiveHand, smooth((time - 0.5) / 0.3));
        }
        if (time < 0.8) return false;
        if (o.groceries) { avatar.setCarry(this.holdKind); this.pickupAnimation = -1; return true; }
        parcel.visible = false;
        this.backpack!.visible = true;
        this.ctx.player.avatar.setCarry(null);
        this.pickupAnimation = -1;
        return true;
      }
      const pressed = this.pickupPressed;
      this.pickupPressed = false;
      if (this.prepLeft > 0 || !nearFloor || speed >= 1) return false;
      if (this.van) return v === this.van && d <= 30;
      if (!this.ctx.canTravel || d > 15) return false;
      const staffPosition = this.pickupPositions[0];
      const staffDistance = staffPosition ? Math.hypot(p.x - staffPosition.x, p.z - staffPosition.z) : d;
      if (staffDistance > 1.5 || (staffPosition && staffDistance < 0.6)) return false;
      if (pressed) {
        if (staffPosition) this.ctx.player.face(staffPosition.x, staffPosition.z);
        if (this.pickupCrew[0] !== undefined) {
          this.people.carryHandPoint(this.pickupCrew[0], this.pickupStart);
          this.people.setCarry(this.pickupCrew[0], true);
        } else this.pickupStart.set(target.x, y + 1, target.z);
        this.ensureBackpack();
        this.backpack!.visible = false;
        this.hangBag(this.pickupStart, this.ctx.player.heading);
        this.pickupAnimation = 0;
        return false;
      }
      this.ctx.offerInteraction({
        key: 'KeyE', dist: -1, label: t('courier.pickup'),
        action: () => { this.pickupPressed = true; },
      });
      return false;
    }
    if (v && this.carrying) this.carrying = false;
    const meal = !o.groceries && !this.van;
    if (meal) this.ensureBackpack();
    if (this.backpack) this.backpack.visible = meal;
    const onRack = this.onBike && !this.van && v !== null;
    const showBag = o.groceries && (onRack || (this.ctx.player.mode === 'foot' && (!this.van || this.carrying)));
    if (!this.handing) this.ctx.player.avatar.setCarry(showBag && !onRack ? this.holdKind : null);
    if (showBag && !this.handing) {
      if (onRack || this.ctx.player.avatar.canCarry) this.putAt = null;
      if (onRack) {
        const parcel = this.ensureParcel(), loadForward = v.kind === 'cargoBike' ? 0.92 : -0.55;
          layHandle(parcel, 0);
        // náklad sedí na nakresleném kole i ve svahu a v náklonu
        parcel.position.set(0, v.kind === 'cargoBike' ? 0.87 : 0.91, loadForward).applyEuler(v.model.root.rotation).add(v.model.root.position);
        parcel.rotation.y = v.heading;
      } else if (this.ctx.player.avatar.canCarry) this.hangBag(this.ctx.player.avatar.carryPoint(this.hand), this.ctx.player.heading + this.ctx.player.avatar.carryAlong * Math.PI / 2); // ucho vede ve směru chůze, před tělem napříč
      else this.putDown();
    }
    if (this.bag && !this.handing) this.bag.visible = showBag && (onRack || this.ctx.player.avatar.canCarry || this.canPutDown);
    if (d > 60) {
      this.clearCustomer();
      return false;
    }
    if (this.early(o) && this.earlyWarned !== o) {
      this.earlyWarned = o;
      this.ctx.hud.notify(this.hint(o), 'info', 7000);
    }
    const heading = Math.atan2(p.x - target.x, p.z - target.z);
    if (
      this.van &&
      !this.carrying &&
      !this.early(o) &&
      !v &&
      this.ctx.canTravel &&
      Math.abs(p.y - this.van.pos.y) < 3 &&
      Math.hypot(p.x - this.van.pos.x, p.z - this.van.pos.z) < 4 &&
      Math.hypot(target.x - this.van.pos.x, target.z - this.van.pos.z) < 35
    ) {
      this.ctx.offerInteraction({
        key: 'KeyE',
        dist: 0,
        label: t('courier.bag'),
        action: () => {
          this.carrying = true;
          this.ctx.hud.notify(this.hint(o));
        },
      });
    }
    if (d > 3 || !nearFloor || !this.ctx.canTravel || (this.van && !this.carrying) || this.early(o)) {
      if (this.handing && this.bag) this.bag.visible = false;
      this.handing = 0;
      if (this.customer !== null) this.people.setCarry(this.customer, false);
      return false;
    }
    if (this.doorbellPressed) {
      this.doorbellPressed = false;
      this.doorOpenLeft = 0.8;
      this.ctx.audio.bell(0.1);
      this.ctx.hud.notify(t('courier.customerComing'), 'info');
      return false;
    }
    if (this.doorOpenLeft > 0) {
      this.doorOpenLeft = Math.max(0, this.doorOpenLeft - dt);
      if (this.customer === null && this.doorOpenLeft <= 0.45) {
        const look = generatePerson(o.id, {
          temp: this.ctx.weather.temp,
          rain: this.ctx.weather.p.rain,
          snow: this.ctx.weather.p.snow,
          month: this.ctx.time.today.m,
        });
        const doorDistance = Math.hypot(p.x - target.x, p.z - target.z) || 1;
        const out = Math.min(0.25, Math.max(0, doorDistance - HANDOFF_GAP)); // vyjde naproti, jen když je na tašku mezi nimi místo
        const spot = this.ctx.collision.freeSpot(target.x + (p.x - target.x) / doorDistance * out,
          target.z + (p.z - target.z) / doorDistance * out, 0.35, 0.35)
          ?? this.ctx.collision.freeSpot(target.x, target.z, 0.35, 1.3);
        if (!spot) return false;
        this.customerSpot = { x: spot.x, z: spot.z, y: this.ctx.collision.feetAt(spot.x, spot.z, y + 1) };
        this.customer = this.people.add(look, spot.x, this.customerSpot.y, spot.z, heading, STATE.WAIT);
      }
      if (this.customer !== null && this.customerSpot) this.people.setTransform(this.customer, this.customerSpot.x, this.customerSpot.y, this.customerSpot.z, heading);
      if (this.customer !== null && this.doorOpenLeft === 0) this.people.setState(this.customer, STATE.WAIT);
      return false;
    }
    if (this.customer === null) {
      this.ctx.offerInteraction({
        key: 'KeyE', dist: -1, label: t('courier.ringBell'),
        action: () => { this.doorbellPressed = true; },
      });
      return false;
    }
    const customerSpot = this.customerSpot;
    if (!customerSpot) return false;
    this.people.setTransform(this.customer, customerSpot.x, customerSpot.y, customerSpot.z,
      Math.atan2(p.x - customerSpot.x, p.z - customerSpot.z));
    const handoffDistance = Math.hypot(p.x - customerSpot.x, p.z - customerSpot.z);
    if (!this.handing && handoffDistance >= 0.6 && handoffDistance <= 1.4)
      this.ctx.offerInteraction({
        key: 'KeyE',
        dist: -1,
        label: t('courier.hand'),
        action: () => {
          this.ctx.player.heading = Math.atan2(customerSpot.x - p.x, customerSpot.z - p.z);
          this.handing = 0.001;
        },
      });
    else if (this.handing) {
      this.people.setCarry(this.customer, true);
      this.handing += dt;
      if (handoffDistance < HANDOFF_GAP && handoffDistance > 0.01) {
        // kurýr ustoupí, aby se taška vešla mezi ně
        const back = Math.min(HANDOFF_GAP - handoffDistance, dt * 0.9) / handoffDistance;
        const free = this.ctx.collision.resolve(p.x + (p.x - customerSpot.x) * back, p.z + (p.z - customerSpot.z) * back, 0.3, p.y);
        p.x = free.x; p.z = free.z;
        // za zády má zeď: o zbytek ustoupí zákazník
        const now = Math.hypot(p.x - customerSpot.x, p.z - customerSpot.z), left = Math.min(HANDOFF_GAP - now, handoffDistance + dt * 0.9 - now);
        if (left > 0.001 && now > 0.01) {
          const room = this.ctx.collision.resolve(customerSpot.x + (customerSpot.x - p.x) / now * left, customerSpot.z + (customerSpot.z - p.z) / now * left, 0.3, customerSpot.y);
          customerSpot.x = room.x; customerSpot.z = room.z;
          this.people.setTransform(this.customer, room.x, customerSpot.y, room.z, Math.atan2(p.x - room.x, p.z - room.z));
        }
      }
      // kurýr tašku zvedne před sebe, zákazník ji převezme a kurýrova paže klesne
      const { avatar, heading: own } = this.ctx.player, passed = smooth((this.handing - 0.5) / 0.5);
      avatar.setCarry(this.handing < 1 ? 'offer' : null);
      avatar.carryPoint(this.hand);
      this.people.carryHandPoint(this.customer, this.receiveHand);
      this.hand.lerpVectors(this.hand, this.receiveHand, passed);
      // z boku se taška otočí napříč spolu s paží; ucho nerozlišuje strany, u zákazníka tak stačí stejné natočení
      const turned = o.groceries && this.holdKind === 'side' ? 1 - smooth(this.handing / 0.3) : 0;
      this.hangBag(this.hand, own + turned * Math.PI / 2);
      const parcel = this.bag!;
      if (this.handing < 1.2) return false;
      if (this.handing < 2.2 && o.bags <= 1) {
        const dx = target.x - customerSpot.x, dz = target.z - customerSpot.z, length = Math.hypot(dx, dz);
        if (length > 0.05) {
          this.people.setState(this.customer, STATE.WALK);
          const step = Math.min(length, 0.35 * (this.handing - 1.2));
          const point = this.ctx.collision.resolve(customerSpot.x + dx / length * step, customerSpot.z + dz / length * step, 0.3, customerSpot.y);
          this.people.setTransform(this.customer, point.x, customerSpot.y, point.z, Math.atan2(dx, dz));
          this.people.setGait(this.customer, this.handing * 6, 0.6);
          this.hangBag(this.people.carryHandPoint(this.customer, this.receiveHand), Math.atan2(dx, dz));
        }
        return false;
      }
      parcel.visible = false;
      this.ctx.player.avatar.setCarry(null);
      if (--o.bags > 0) {
        this.weighVan();
        this.carrying = false;
        this.handing = 0;
        this.people.setCarry(this.customer, false);
        this.ctx.hud.notify(this.hint(o));
      } else {
        this.result = doorstepResult(o.base, o.window && o.left >= 0 ? o.limit : o.left, o.limit, 0, o.groceries || o.basket ? null : mealTemperature(o.age, true, o.ambientC), this.realistic);
        return true;
      }
    }
    return false;
  }

  /** Mezizastávka platí jen při přechodu kroku; poslední zastávka použije výplatu Runneru. */
  private settle({ stars, pay, tip }: Rating, reward = pay + tip): void {
    const o = this.order!, r = this.result;
    this.clearStop();
    if (!r) {
      addCancelled(this.stats, 1);
      this.ctx.hud.notify(t('courier.tooLate'), 'bad');
      return;
    }
    if (reward > 0) this.ctx.economy.earn(reward, t('courier.earnLog', { drop: o.drop.label, stars: '★'.repeat(stars) }));
    addDelivery(this.stats, stars, reward);
    if (reward > 0) this.ctx.audio.coin();
    const message = () => t(r.late ? 'courier.deliveredLate' : 'courier.deliveredOnTime', {
      stars: '★'.repeat(stars) + '☆'.repeat(5 - stars),
      reward: formatKc(reward),
      tip: tip ? t('courier.tip', { tip: formatKc(tip) }) : '',
    });
    this.missions.radio.send(message);
    this.ctx.hud.notify(message(), r.late ? 'info' : 'good', 6000);
  }
}
