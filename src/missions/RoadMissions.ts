import { careerRank, courierVehicle } from './career';
import { addImpact, cleanDrive, overloaded, recordRating, settleRating, type DrivingLoss, type RatingKind, type RatingBook } from './rating';
import { DispatchRadio } from './radio';
import type { GameCtx } from '../core/ctx';
import type { Vehicle, VehicleManager } from '../vehicles/Vehicles';
import { physical } from '../settings/bindings';
import { keyLabel } from '../ui/keyLabels';
import type { Jobs, RoadJobKind } from '../save/jobs';
import { restorePart } from '../save/saveGuard';
import type { Maps } from '../ui/Maps';
import type { Waypoint } from '../activities/Activities';
import { t, fmtDist } from '../i18n';
import type { DutyKind } from './serviceDutyLogic';
import { formatClock } from '../activities/courierLogic';
import { MissionRunner as Runner, type Mission, type Offer, type Rating, type Mode } from './MissionRunner';

export interface OrderHooks {
  target(step: number): Waypoint;
  /** Měkký termín pro spropitné, nikoli limit celé mise. */
  timer(m: Mission): number;
  rate?(m: Mission): Rating;
  step(m: Mission): void;
  end(m: Mission, payout: number): void;
  /** zda smí hráč opustit vázané vozidlo pro pěší část aktuálního kroku */
  canExit?(m: Mission, vehicle: Vehicle): boolean;
  /** zda pěší část mise stále probíhá v dovoleném prostoru */
  allowFoot?(m: Mission): boolean;
  /** držení akce může mise omezit podle režimu nebo okolností */
  holding?(m: Mission): boolean;
  confirm?(m: Mission, dt: number): boolean;
  boarding?(): boolean;
  detail?(m: Mission): string;
  roughEvent?(): void;
  /** vůz jiného druhu, se kterým smí jízda začít (vlastní auto zapsané jako taxi) */
  vehicle?: Vehicle;
  /** konečné vyúčtování: co z tržby zůstane hráči */
  settle?(rating: Rating): Rating;
}

/** Adaptér obnovitelné mise si drží stav světa, panel a výlučnost sdílí s výjezdy. */
export interface ResumableJob {
  readonly active: boolean;
  /** název práce pro ostatní nabídky; bez něj se odmítnutí hlásí obecně */
  readonly title?: string;
  panel(): string | null;
  loadJob(jobs?: Jobs): void;
  saveJob(): Pick<Jobs, 'guide' | 'maintenance' | 'inspector' | 'employment' | 'duty' | 'courierRun' | 'taxi'>;
}

/** Řádky panelu zakázky v HUD; `hold` je podíl držení akce v procentech. */
export interface OrderPanel { title: string; hold: number | null; holdKey: string; step: string; details: string }

/** Služba s vlastním stavem (hasiči, policie, technická pomoc, popeláři): sdílí výlučnost, panel a stopu v uložení. */
export interface ServiceJob {
  readonly kind: 'fire' | 'police' | 'technical' | 'waste';
  readonly active: boolean;
  /** název pro ostatní služby; zobrazí se, proč nejde vzít další práci */
  readonly title: string;
  readonly step?: number;
  /** null = služba si stav ukazuje jinde */
  panel(): OrderPanel | null;
}

/** Co výlučnost práce nepočítá: samu sebe, nebo výjezdy složky, u které hráč právě slouží. */
type Exempt = ResumableJob | ServiceJob | { readonly kind: DutyKind };

/** Popisek klávesy pro podržení: na dotyku E, jinak podle nastavení. */
export const holdKeyLabel = (input: GameCtx['input']): string => input.touchMode ? 'E' : keyLabel(physical(input.bindings, 'KeyE'));

/** Jediný vlastník výjezdu, jeho panelu a služebního bodu. Volá se i mimo venkovní scénu. */
export class RoadMissions {
  ratings: RatingBook = {};
  onCompleted?: (kind: RatingKind, result: Rating) => void;
  record(kind: RatingKind, result: Rating): void {
    if (this.ctx.player.godMode) return;
    recordRating(this.ratings, kind, result);
    this.ctx.player.setCareerRanks({
      tram: careerRank(this.ratings.tram), ambulance: careerRank(this.ratings.ambulance), police: careerRank(this.ratings.police),
    });
    if (!result.cancelled) this.onCompleted?.(kind, result);
  }
  /** Výplata za celou službu; jednotlivé výjezdy v ní mají v kariéře nulu. */
  addPay(kind: DutyKind, pay: number): void {
    if (this.ctx.player.godMode) return;
    (this.ratings[kind] ??= { completed: 0, stars: 0, pay: 0, tips: 0 }).pay += pay;
  }
  redCrossing?: (a: { x: number; z: number }, b: { x: number; z: number }) => boolean;
  private prev = { x: 0, z: 0, speed: 0, heading: 0, overload: false };
  private loss = cleanDrive();
  readonly radio: DispatchRadio;
  taxiStats = { completed: 0, earned: 0, lastStars: 0 };
  get interrupted(): Jobs['interrupted'] {
    const m = this.current;
    return m && (m.kind === 'taxi' || m.kind === 'courier' || m.kind === 'ambulance') ? { kind: m.kind, id: m.id, step: m.step } : this.interruptedService;
  }
  private get interruptedService(): Jobs['interrupted'] {
    const s = this.services.find(service => service.active);
    return s ? { kind: s.kind, id: s.kind, step: s.step ?? 0 } : null;
  }
  current: Mission | null = null;
  private hooks: OrderHooks | null = null;
  private serial = 0;
  private resumable: ResumableJob[] = [];

  private services: ServiceJob[] = [];

  /** placená služba; vlastní výjezdy své složky pouští (`ServiceDuty`) */
  duty: (ResumableJob & { readonly kind: DutyKind | null }) | null = null;

  registerDuty(duty: NonNullable<RoadMissions['duty']>): void { this.duty = duty; this.registerResumable(duty); }
  registerResumable(job: ResumableJob): void { this.resumable.push(job); }
  registerService(service: ServiceJob): void { this.services.push(service); }

  /** Název právě vykonávané práce, nebo null; pro odmítnutí další nabídky a přehled práce. */
  activeTitle(): string | null {
    if (this.current) return this.titleOf(this.current.kind);
    return [...this.resumable, ...this.services].find(job => job.active)?.title ?? null;
  }

  private titleOf(kind: string): string {
    return t(kind === 'taxi' ? 'mission.taxi' : kind === 'ambulance' ? 'ems.service' : 'courier.app');
  }

  /** Hlášení, když nelze vzít další službu; vrací, zda hráče něco blokuje. */
  refuseSecond(except?: Exempt): boolean {
    if (!this.busy(except)) return false;
    const title = this.activeTitle();
    this.ctx.hud.notify(title && title !== (except && 'title' in except ? except.title : undefined) ? t('mission.busyWith', { job: title }) : t('mission.busy'));
    return true;
  }

  loadResumable(jobs?: Jobs, report?: (message: string) => void): void {
    this.resumable.forEach((job, i) => restorePart(`missions.${i}`, () => job.loadJob(jobs), report));
  }

  saveJobs(courier: Jobs['stats']['courier']): Jobs {
    const jobs: Jobs = { version: 1, ratings: this.ratings, stats: { taxi: this.taxiStats, courier }, interrupted: this.interrupted };
    for (const job of this.resumable) Object.assign(jobs, job.saveJob());
    if (jobs.courierRun) jobs.interrupted = null; // dávka se po načtení obnoví
    return jobs;
  }

  busy(...except: (Exempt | undefined)[]): boolean {
    const own = except.some(e => e && 'kind' in e && this.duty?.kind === e.kind) ? this.duty : null;
    return !!this.current || this.resumable.some(job => job !== own && !except.includes(job) && job.active) ||
      this.services.some(service => !except.includes(service) && service.active);
  }
  constructor(private ctx: GameCtx, private vm: VehicleManager, private maps: Maps, private inMetro: () => boolean, private transitioning: () => boolean) {
    vm.onImpact.push((vehicle, speed, property) => {
      if (!this.current || (this.current.kind === 'courier' ? vehicle !== this.vm.current : this.current.vehicleId !== vehicle.model.root.uuid)) return;
      addImpact(this.loss, speed, property);
    });
    this.radio = new DispatchRadio(ctx);
    vm.onExitAttempt ??= [];
    vm.onExitAttempt.push(v => {
      const m = this.current, h = this.hooks;
      if (!m || m.kind !== 'ambulance' || m.vehicleId !== v.model.root.uuid || !m.footSteps?.includes(m.step)) return true;
      const allowed = h?.canExit?.(m, v) === true;
      if (!allowed) this.ctx.hud.notify(t('ems.exitAtScene'), 'bad');
      return allowed;
    });
    vm.onEnter.push(v => {
      if (this.current?.kind === 'courier') {
        if (!this.courierMode(this.mode())) this.interrupt();
        else this.resetMotion();
      } else if (this.current && this.current.vehicleId !== v.model.root.uuid) this.interrupt();
    });
    vm.onExit.push(v => {
      // Běžné vystoupení k zákazníkovi příznak occupied ruší, potopení nikoliv.
      const m = this.current;
      const tied = !!m && m.vehicleId === v.model.root.uuid;
      const footPhase = !!m && m.kind === 'ambulance' && tied && m.footSteps?.includes(m.step) && this.hooks?.allowFoot?.(m);
      if (m && !footPhase && (tied || (m.kind === 'courier' && v.occupied))) this.cancel(m.id);
    });
  }

  private mode(): Mode {
    if (!this.ctx.outdoors) return { kind: this.inMetro() ? 'metro' : 'interior' };
    const v = this.vm.current;
    if (this.ctx.player.mode === 'transit') return { kind: 'transitPassenger' };
    if (this.ctx.player.mode === 'vehicle' && v)
      return v.kind === 'plane' ? { kind: 'plane' } : { kind: 'vehicle', id: v.model.root.uuid };
    return { kind: this.ctx.canTravel ? 'foot' : 'interior' };
  }

  private resetMotion(): void {
    const v = this.vm.current;
    if (v) this.prev = { x: v.pos.x, z: v.pos.z, speed: v.speed, heading: v.heading, overload: false };
  }

  private courierMode(mode: Mode): boolean {
    const v = this.vm.current;
    return mode.kind === 'foot' || (mode.kind === 'vehicle' && !!v && !v.maintenance && !v.externalModel &&
      courierVehicle(v.kind, this.ratings.courier));
  }

  refreshTarget(id: string): void {
    if (this.current?.id === id && this.hooks) this.maps.setMissionPoint(id, this.hooks.target(this.current.step));
  }

  /** Upřesní zbytek mise podle situace na místě; splněné kroky zůstávají. */
  replan(id: string, objectives: Offer['objectives'], footSteps?: readonly number[], limit?: number): void {
    if (this.current?.id !== id) return;
    this.current = Runner.replan(this.current, objectives, footSteps, limit);
    this.refreshTarget(id);
  }

  expire(id: string): void {
    if (this.current?.id === id) this.finish(Runner.expire(this.current), 0);
  }

  /** Hráč stojí u místa, kde se drží E: ostatní nabídky na téže klávese (chodec, dveře) by práci přerušily. */
  get handsBusy(): boolean {
    const m = this.current, goal = m?.objectives[m.step], { mode, pos } = this.ctx.player;
    return goal?.kind === 'interactHold' && mode === 'foot' && Math.hypot(pos.x - goal.at.x, pos.z - goal.at.z) <= goal.at.radius;
  }

  /** `resume` = rozdělaná práce z uložené pozice */
  start(kind: RoadJobKind, spec: Pick<Offer, 'objectives' | 'limit' | 'base' | 'footSteps'>, hooks: OrderHooks, resume?: Pick<Mission, 'step' | 'clock'> & Partial<Pick<Mission, 'damage' | keyof DrivingLoss>>): boolean {
    const mode = this.mode();
    if (this.busy(kind === 'ambulance' ? { kind } : undefined) || this.transitioning() || (kind === 'courier' ? !this.courierMode(mode)
      : mode.kind !== 'vehicle' || (this.vm.current?.kind !== kind && (!hooks.vehicle || this.vm.current !== hooks.vehicle)))) return false;
    // Výjezd vlastní služby se neodmítá: zdatnost se posuzuje při nástupu.
    if (!resume && this.duty?.kind !== kind && this.ctx.refuseUnfit?.()) return false;
    const vehicleId = kind !== 'courier' && mode.kind === 'vehicle' ? mode.id : undefined;
    const m = { ...Runner.accept(Runner.offer({ ...spec, kind, id: kind + ':' + ++this.serial, vehicleId }), mode), ...resume };
    this.resetMotion();
    this.loss = cleanDrive();
    this.current = m;
    this.hooks = hooks;
    this.maps.setMissionPoint(m.id, hooks.target(m.step));
    return true;
  }

  /** Synchronní přechod režimu, než se přemístí hráč. */
  interrupt(): void {
    if (this.current) this.cancel(this.current.id);
  }

  cancel(id: string): void {
    if (this.current?.id === id) this.finish(Runner.cancel(this.current), 0);
  }

  /** `work` = kolik mezitím ušly hodiny (`time.step`), podle nich jde mzda a odpočty na místě; jízda jde krokem `dt`. */
  update(dt: number, work = dt): void {
    const before = this.current, h = this.hooks;
    if (!before || !h) return;
    const mode = this.mode();
    if (before.kind === 'courier' && !this.courierMode(mode)) { this.interrupt(); return; }
    if (before.kind === 'ambulance' && mode.kind === 'foot' &&
        (!before.footSteps?.includes(before.step) || !h.allowFoot?.(before))) { this.interrupt(); return; }
    const confirmed = before.clock + dt <= before.limit && h.confirm?.(before, dt);
    if (before !== this.current) return;
    const v = this.vm.current;
    const p = this.prev, loss = this.loss;
    if (v && dt > 0) {
      const high = !loss.impacts && overloaded(p.overload, dt, v.speed - p.speed, v.heading - p.heading, (p.speed + v.speed) / 2);
      if (high && !p.overload) loss.roughEvents++;
      if ((high && !p.overload) || loss.impacts) h.roughEvent?.();
      const dist = Math.hypot(v.pos.x - p.x, v.pos.z - p.z);
      if (dist > 0 && dist <= 2 + Math.max(Math.abs(p.speed), Math.abs(v.speed)) * dt && this.redCrossing?.(p, v.pos)) loss.redLights++;
      p.overload = high; p.heading = v.heading; p.speed = v.speed; p.x = v.pos.x; p.z = v.pos.z;
    }
    const canTreat = before.kind !== 'ambulance' || Math.abs(v?.speed ?? Infinity) < 0.8;
    const holding = h.holding ? h.holding(before) : canTreat && this.ctx.input.isDown('KeyE');
    const next = Runner.advance(before, { mode, dt, work, confirmed, position: v?.pos ?? this.ctx.player.pos,
      speed: h.boarding?.() ? Infinity : Math.abs(v?.speed ?? 0), ...loss, holding }, h.rate);
    if (loss.impacts || loss.roughEvents || loss.redLights) this.loss = cleanDrive();
    if (next.state !== 'active') { this.finish(next, Runner.payout(before, next)); return; }
    this.current = next;
    if (before.step !== next.step) {
      // Mezizastávka má vlastní tarif. Škodu uplatníme jednou, při prvním předání po události.
      if (before.kind === 'courier' && before.step > 0 && h.rate) {
        const rating = settleRating(h.rate(next), next);
        this.record('courier', rating);
        this.current = { ...next, ...cleanDrive(), damage: 0 };
        h.step({ ...next, rating });
      } else h.step(next);
      this.refreshTarget(next.id);
    }
  }

  panel(): OrderPanel | string | null {
    const m = this.current, wp = this.maps.missionPoint;
    if (!m) {
      // výjezd během placené služby má přednost před jejím přehledem
      for (const service of this.services) if (service.active) return service.panel() ?? this.duty?.panel() ?? null;
      for (const job of this.resumable) if (job.active) return job.panel();
      return null;
    }
    if (!wp || !this.hooks) return null;
    const p = this.ctx.player.pos, g = m.objectives[m.step];
    const hold = g.kind === 'interactHold' ? Math.floor(100 * m.progress / g.seconds) : null;
    const holdKey = hold === null ? 'E' : holdKeyLabel(this.ctx.input);
    return { title: this.titleOf(m.kind), hold, holdKey, step: t('mission.step', { step: m.step + 1, total: m.objectives.length, place: wp.label }),
      details: t('mission.details', { dist: fmtDist(Math.hypot(wp.x - p.x, wp.z - p.z)), time: formatClock(this.hooks.timer(m)) }) + (this.hooks.detail?.(m) ?? '') };
  }

  private finish(m: Mission, payout: number): void {
    const h = this.hooks!;
    if (m.rating && h.settle) {
      m = { ...m, rating: h.settle(m.rating) };
      payout = m.rating!.pay + m.rating!.tip;
    }
    this.current = this.hooks = null;
    this.maps.setMissionPoint(m.id, null);
    this.ctx.hud.setMission('');
    if (m.rating && (m.kind === 'taxi' || m.kind === 'courier' || m.kind === 'ambulance')) this.record(m.kind, m.rating);
    if (m.kind === 'taxi' && m.state === 'done' && m.rating) {
      this.taxiStats.completed++;
      this.taxiStats.lastStars = m.rating.stars;
      this.taxiStats.earned += payout;
    }
    h.end(m, payout);
  }
}
