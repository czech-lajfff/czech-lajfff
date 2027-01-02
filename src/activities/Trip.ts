// Výlet po Praze: zlatá cesta jako aplikace v telefonu (kroky, navigace k dalšímu cíli, odměny). Logika kroků
// v tripLogic.ts; tady rozpoznání ve hře (jízdenka, fotky, chůze přes most, jízdy MHD, nákup, uložení).
import { formatKc } from '../core/util';
import { t, type TKey } from '../i18n';
import type { Input } from '../core/Input';
import { helpKeys } from '../ui/keyLabels';
import type { Economy } from './Economy';
import type { Waypoint } from './Activities';
import type { Car, Line } from '../transit/Transit';
import { TRIP_BONUS, TRIP_STEPS, markDone, nextStep, bridgeCrossing, continuousRide, rideGoal, rideStep, sanitizeTrip, tripTramServices, type BridgePoint, type TripState, type TripStep, type TripStepId, type TripTramInfo, type TripTransitLine } from './tripLogic';

type StopKind = 'tram' | 'funicular';

export interface TripDeps {
  input?: Pick<Input, 'bindings'>;
  economy: Economy;
  hud: { notify(text: string, kind?: 'info' | 'good' | 'bad', ms?: number): void };
  player: { pos: BridgePoint; swimming: boolean; godMode: boolean };
  photo: { taken: Set<string> };
  canTravel: () => boolean;
  getWaypoint: () => Waypoint | null;
  setWaypoint: (w: Waypoint | null) => void;
  /** Karta průvodce prvním spuštěním říká, co dál; hláška o dalším kroku Výletu by jí odporovala. */
  guideShown?: () => boolean;
  /** Aktuální linky MHD pro doplnění čísla linky a směru bez pevných hodnot v textu. */
  transit?: () => readonly TripTransitLine[];
  stopTarget?: (kind: StopKind, origin: readonly [number, number]) => { x: number; z: number; near: number } | null;
}

const tramCache = new WeakMap<readonly TripTransitLine[], TripTramInfo | null>();
const cachedTramInfo = (transit?: TripDeps['transit']): TripTramInfo | null => {
  if (!transit) return null;
  const lines = transit();
  if (tramCache.has(lines)) return tramCache.get(lines)!;
  const info = tripTramServices(lines);
  tramCache.set(lines, info);
  return info;
};

const stepLabel = (id: TripStepId, input?: TripDeps['input'], transit?: TripDeps['transit']) => {
  if (id === 'tram') {
    const info = cachedTramInfo(transit);
    if (info) return t('trip.step.tram.lines', { lines: info.lines.join(', ') });
  }
  return t(`trip.step.${id}` as TKey, helpKeys(input?.bindings ?? {}));
};

const targetNames: Partial<Record<TripStepId, TKey>> = {
  orloj: 'trip.target.orloj',
  bridge: 'trip.target.bridge',
  tram: 'trip.target.tram',
  funicular: 'trip.target.funicular',
  petrin: 'trip.target.petrin',
};

type TripSave = TripState & { crossing?: BridgePoint; guided?: true; autoGuided?: true; navigationOff?: true };

/** Poslední pěší krok musí ležet na mostě. První snímek po načtení zkontroluje návaznost na něj. */
function savedCrossing(raw: unknown): BridgePoint | null {
  const point = (raw as Partial<TripSave> | null)?.crossing;
  if (!point || ![point.x, point.y, point.z].every(Number.isFinite)) return null;
  const checked = bridgeCrossing(point, point, 0);
  return checked === 'done' ? null : checked;
}

export class Trip {
  state: TripState = { done: [] };
  /** cíl navigace výletu (po splnění kroku se nastaví další, dokud ho hráč nezmění) */
  private waypoint: Waypoint | null = null;
  private automatic = false;
  private navigationOff = false;
  private ride: { car: Car; line: Line; from: number; start: number; last: number } | null = null;
  private crossing: BridgePoint | null = null;
  private timer = 0;

  constructor(private d: TripDeps) {}

  load(raw: unknown): void {
    this.state = sanitizeTrip(raw);
    this.ride = null;
    this.crossing = this.state.done.includes('bridge') ? null : savedCrossing(raw);
    this.timer = 0;
    this.waypoint = null;
    const saved = raw as TripSave | null;
    this.automatic = false;
    this.navigationOff = saved?.navigationOff === true;
    // Starší uložení se zapnutou navigací obnoví ručně zvolený Výlet.
    if (saved?.guided === true && !this.d.getWaypoint()) this.navigate(saved.autoGuided === true);
  }
  serialize(): TripSave { return this.snapshot(this.state); }

  private snapshot(state: TripState): TripSave {
    const guided = !!this.waypoint && this.d.getWaypoint() === this.waypoint;
    const disabled = this.navigationOff || (!!this.waypoint && !guided);
    return {
      done: [...state.done],
      ...(this.crossing ? { crossing: { ...this.crossing } } : {}),
      ...(guided ? { guided: true as const } : {}),
      ...(guided && this.automatic ? { autoGuided: true as const } : {}),
      ...(disabled ? { navigationOff: true as const } : {}),
    };
  }

  /** Stejné linky jako v telefonu, jen ve směru na Újezd. */
  get tramLines(): readonly string[] | undefined { return cachedTramInfo(this.d.transit)?.lines; }

  get next(): TripStep | null { return nextStep(this.state); }

  get instruction(): string {
    return this.next ? stepLabel(this.next.id, this.d.input, this.d.transit) : '';
  }

  /** Události nástupu a výstupu, včetně nástupu i výstupu před následujícím snímkem. */
  onRide(car: Car | null): void {
    if (car) {
      this.ride = (car.kind === 'tram' || car.kind === 'funicular') && car.stoppedAt >= 0 && !this.d.player.godMode
        ? { car, line: car.line, from: car.stoppedAt, start: car.s, last: car.s } : null;
      return;
    }
    const ride = this.ride;
    const id = ride && ride.car.dwell > 0 && ride.car.s === ride.last && ride.last > ride.start
      ? this.rideStepAt(ride.car, ride.car.stoppedAt) : null;
    this.ride = null;
    if (id) this.complete(id);
  }

  /** Stejná dvojice zastávek pro průvodce i odměnu, jen v nepřerušené jízdě od nástupu. */
  rideStepAt(car: Car, stop: number): TripStepId | null {
    const ride = this.ride;
    if (!ride || ride.car !== car || ride.line !== car.line || this.d.player.godMode || stop <= ride.from) return null;
    const stops = ride.line.variant.stops;
    return rideStep(car.kind, stops[ride.from], stops[stop]);
  }

  update(dt: number): void {
    const { player, economy, photo } = this.d;
    this.syncNavigation();
    const r = this.ride;
    if (r) {
      if (player.godMode || r.car.line !== r.line) this.ride = null;
      else if (!continuousRide(r.last, r.car.s, dt)) {
        this.ride = null;
        this.warnSkipped(r);
      } else r.last = r.car.s;
    }
    if (!this.state.done.includes('bridge') && this.d.canTravel() && !player.swimming && !player.godMode) {
      const crossing = bridgeCrossing(this.crossing, player.pos, dt);
      this.crossing = crossing === 'done' ? null : crossing;
      if (crossing === 'done') this.complete('bridge');
    } else this.crossing = null;
    this.timer -= dt;
    if (this.timer > 0) return;
    this.timer = 0.5;
    if (economy.hasValidTicket('funicular')) this.complete('ticket');
    if (photo.taken.has('orloj')) this.complete('orloj');
    if (photo.taken.has('petrin')) this.complete('petrin');
    const point = this.waypoint, step = this.next;
    if (point?.near !== undefined && point === this.d.getWaypoint() && step?.target) {
      const target = this.target(step.id, step.target);
      if (point.x !== target.x || point.z !== target.z || point.near !== target.near) this.setGuide(step.id, target);
    }
  }

  /** přeskočená zastávka (Tab) zrušila jízdu, která mohla splnit krok: hráč se to má dozvědět hned */
  private warnSkipped(r: { car: Car; line: Line; from: number }): void {
    const stops = r.line.variant.stops, id = rideGoal(r.car.kind, stops, r.from);
    if (id && !this.state.done.includes(id)) this.d.hud.notify(t('trip.skipped', { stop: stops[r.from].name }), 'bad', 7000);
  }

  /** splnění kroku: odměna, hláška s dalším krokem a navigace dál (když vede výlet) */
  complete(id: TripStepId): void {
    const r = markDone(this.state, id);
    if (!r.reward || this.d.economy.balanceAfterEarn(r.reward) === null) return;
    this.award(r, id);
  }

  /** Krok uložení a jeho odměna se projeví v živé hře až po společném zápisu. */
  save(write: (state: TripSave, money: number) => boolean): boolean {
    const r = markDone(this.state, 'save');
    const money = this.d.economy.balanceAfterEarn(r.reward);
    if (money === null || !write(this.snapshot(r.state), money)) return false;
    if (r.reward) this.award(r, 'save');
    return true;
  }

  /** splněný krok: krátký záběr kamery */
  onStep?: (id: TripStepId) => void;

  private award(r: ReturnType<typeof markDone>, id: TripStepId): void {
    const previous = this.next;
    this.state = r.state;
    this.onStep?.(id);
    this.d.economy.earn(r.reward, t('trip.log'));
    const nx = this.next;
    if (r.finished) this.d.hud.notify(t('trip.finished', { bonus: formatKc(TRIP_BONUS) }), 'good', 7000);
    else if (id === 'tram' && this.d.guideShown?.()) this.d.hud.notify(t('trip.tramDone'), 'good');
    else if (nx && !this.d.guideShown?.()) this.d.hud.notify(t('trip.next', { step: stepLabel(nx.id, this.d.input, this.d.transit) }), 'info', 7000);
    this.syncNavigation();
    const wp = this.d.getWaypoint();
    if (nx === previous || this.navigationOff || (wp && wp !== this.waypoint)) return;
    if (this.waypoint || this.d.guideShown?.()) this.navigate(this.waypoint ? this.automatic : true);
  }

  /** Nula čeká na podklady MHD. Běžné cíle a ruční bod mají vlastní pravidlo příjezdu. */
  stopArrivalRadius(point: Waypoint): number | undefined {
    return point === this.waypoint ? point.near : undefined;
  }

  private target(id: TripStepId, origin: readonly [number, number]): Pick<Waypoint, 'x' | 'z' | 'near'> {
    const [x, z] = origin;
    if (id === 'tram' || id === 'funicular') return this.d.stopTarget?.(id, origin) ?? { x, z, near: 0 };
    return { x, z };
  }

  private setGuide(id: TripStepId, point: Pick<Waypoint, 'x' | 'z' | 'near'>): void {
    const { input, transit } = this.d;
    this.waypoint = { ...point, get label() { const name = targetNames[id]; return name ? t(name) : stepLabel(id, input, transit); } };
    this.d.setWaypoint(this.waypoint);
  }

  private syncNavigation(): void {
    if (!this.waypoint) return;
    if (this.d.getWaypoint() !== this.waypoint) {
      this.navigationOff = true;
      this.waypoint = null;
      this.automatic = false;
    } else if (this.automatic && !this.d.guideShown?.()) {
      this.waypoint = null;
      this.automatic = false;
      this.d.setWaypoint(null);
    }
  }

  private navigate(automatic: boolean): void {
    const next = this.next;
    this.automatic = !!next?.target && automatic;
    if (next?.target) {
      this.setGuide(next.id, this.target(next.id, next.target));
    } else {
      if (this.waypoint && this.d.getWaypoint() === this.waypoint) this.d.setWaypoint(null);
      this.waypoint = null;
    }
  }

  /** Výslovná volba v telefonu může navázat i po vypnutí automatické navigace. */
  guide(): void {
    this.navigationOff = false;
    this.navigate(false);
  }

  /** obrazovka telefonu: kroky, odměny, tlačítko navigace k dalšímu */
  page(): [string, string] {
    const nx = this.next;
    const tramInfo = cachedTramInfo(this.d.transit);
    const tramDirs = tramInfo?.groups.length
      ? `<br><small>${tramInfo.groups.map((g) => `${g.lines.join(', ')} → ${g.headsign}`).join(' · ')}</small>`
      : '';
    const rows = TRIP_STEPS.map((s) => {
      const done = this.state.done.includes(s.id), cur = s === nx;
      // Po převodu na SVG se může pravá závorka od ikony oddělit.
      const label = stepLabel(s.id, this.d.input, this.d.transit).replace('(📷)', '<span class="trip-camera">$&</span>');
      const extra = s.id === 'tram' ? tramDirs : '';
      return `<div class="row trip-step ${done ? 'done' : ''}"><span>${done ? '✅' : cur ? '👉' : '⬜'} ${label}${extra}</span><span>${formatKc(s.reward)}</span></div>`;
    }).join('');
    // Na telefonu je tlačítko nad seznamem kroků, aby bylo vidět i na šířku bez posouvání.
    const nav = nx?.id === 'ticket'
      ? `<button class="trip-nav" data-focus="trip-primary" data-a="tickets">${t('phone.tickets.title')}</button>`
      : nx?.target ? `<button class="trip-nav" data-focus="trip-primary" data-a="trip-nav">${t('trip.navigate')}</button>` : '';
    const foot = nx ? '' : `<p class="phone-note">${t('trip.allDone')}</p>`;
    return [t('trip.title'), `<p class="phone-lead">${t('trip.intro', { bonus: formatKc(TRIP_BONUS) })}</p>${nav}${rows}${foot}`];
  }

  /** akce z telefonu; true = obsloužená */
  act(a: string): boolean {
    if (a !== 'trip-nav') return false;
    this.guide();
    return true;
  }
}
