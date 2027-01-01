// Placená služba hasičů, záchranky a policie v Real life: nástup na stanici, placený čas, výjezdy a jedna výplata na konci.
// Průběh výjezdu, vůz a oblečení patří misi (`DutyHost`), počty a peníze `serviceDutyLogic.ts`.
import type { GameCtx } from '../core/ctx';
import type { ServicesData, ServiceSite } from '../data/services';
import { fmtDist, fmtMoney, fmtNum, t } from '../i18n';
import type { Jobs } from '../save/jobs';
import { BESIDE } from './signOnStance';
import type { ResumableJob } from './RoadMissions';
import { DUTY_TERMS, STATION_RADIUS, advanceDuty, callAttempted, dutyPay, newDuty, onStandby, type Duty, type DutyKind } from './serviceDutyLogic';
import { retryDelay } from '../world/tileRetry';

export type { DutyKind } from './serviceDutyLogic';

export interface DutySlot { x: number; y?: number; z: number; h: number }

/** Složka, u které jde sloužit. Během služby neplatí za jednotlivé výjezdy a do kariéry je píše s `pay: 0`. */
export interface DutyHost {
  readonly kind: DutyKind;
  /** výjezd nebo úkol právě běží */
  readonly onCall: boolean;
  /** ohlášený výjezd čeká, až posádka nastoupí; do té doby to ještě není práce */
  readonly waiting?: boolean;
  /** hráč odešel od rozjetého výjezdu, od vozu i od místa zásahu; do návratu to není práce */
  readonly strayed?: boolean;
  /** Odvolá výjezd, na který nikdo nenastoupil nebo od kterého hráč odešel; vůz i služba zůstávají. */
  standDown?(): void;
  /** hráč sedí ve služebním voze přistaveném v `begin` */
  readonly aboard: boolean;
  /** přistaví vůz a oblékne hráče; false = teď to nejde */
  begin(slot: DutySlot): boolean;
  /** Zahájí výjezd; false = zkus to později. Hráč při něm může jíst nebo odpočívat: odpočinek služba ukončí až po přijetí. */
  dispatch(): boolean;
  /** vrátí vůz a oblečení; false = nejde bezpečně vystoupit nebo běží výjezd (volá se pak znovu) */
  end(): boolean;
}

interface DutyDeps {
  /** služba je jen v Real life */
  enabled(): boolean;
  sites(): Promise<ServicesData | null>;
  /** ulice u stanice, prázdná bez silničního grafu */
  street(site: ServiceSite): string;
  /** volné místo pro služební vůz u stanice */
  slot(site: ServiceSite): DutySlot | null;
  /** postaví hráče čelem k vozu nebo do volna a kameru za něj */
  stand(slot: DutySlot): void;
  /** jiná práce, únava nebo alkohol; důvod hráči oznámí sama */
  refuse(): boolean;
  /** hráče řeší policie (zadržení, soud, vězení): služba se neplatí, ani když sedí na vlastní stanici */
  held(): boolean;
  /** přeruší odpočinek nebo jídlo, aby šlo vyjet */
  interrupt(): void;
  navigate(target: { x: number; z: number }, kind: DutyKind): void;
  /** výplata do souhrnu profese */
  addPay(kind: DutyKind, pay: number): void;
  closePhone(): void;
  save(): void;
  random(): number;
}

type Closing = 'user' | 'absent' | 'over' | 'cancelled';
/** u vchodu stanice se nabídne nástup (m) */
const DOOR_REACH = 6;
/** Je-li vchod v datech dál od silnice (m), služební vůz by nestál u stanice a služba se tam nenabízí. */
const ROAD_REACH = 60;
const offered = (s: ServiceSite) => Math.hypot(s.drive.x - s.door[0], s.drive.z - s.door[1]) <= ROAD_REACH;
/** Delší mezera mezi snímky (s) je pauza, uspaný počítač nebo přestavené hodiny a neplatí se. */
const MAX_GAP = 2;
/** pěšky kolem přistaveného vozu (m); hráč k němu po nástupu může vyjít ode dveří */
const BESIDE_VEHICLE = Math.max(...BESIDE);
/** rezerva kolem místa, kde hráč po nástupu stojí (m) */
const STEP_ASIDE = 3;
/** Ohlášený výjezd bez posádky po této době převezme jiná (s); odhad, skutečná posádka vyjíždí do 2 minut. */
export const TURNOUT_LIMIT = 5 * 60;
/** pauza mezi pokusy vrátit vůz (s) */
const END_RETRY = 5;

const names = { fire: 'duty.fire', ambulance: 'duty.ambulance', police: 'duty.police' } as const;
/** krátce do panelu: 0:42 */
const clock = (seconds: number): string => `${Math.floor(seconds / 3600)}:${String(Math.floor(seconds / 60) % 60).padStart(2, '0')}`;
export const dutyTime = (seconds: number): string => {
  const minutes = Math.floor(seconds / 60);
  return t('duty.time', { h: fmtNum(Math.floor(minutes / 60)), m: fmtNum(minutes % 60) });
};

export class ServiceDuty implements ResumableJob {
  private readonly hosts = new Map<DutyKind, DutyHost>();
  private duty: Duty | null = null;
  /** načtená služba čeká, jestli v ní hráč chce pokračovat */
  private pending = false;
  /** upozornění na načtenou službu zazní, až simulace opravdu běží */
  private announce = false;
  /** stanice bez služby, u které hráč stojí a už ví, kam jít */
  private sentFrom = '';
  /** jak dlouho čeká ohlášený výjezd na posádku (s) */
  private waited = 0;
  private closing: Closing | null = null;
  /** hráč chce skončit, jakmile dojede výjezd */
  private leaving = false;
  private endWait = 0;
  /** kam až od vchodu sahá služba pěšky (m); vůz může stát dál než `STATION_RADIUS` */
  private reach = STATION_RADIUS;
  /** `time.abs` minulého snímku služby */
  private last = NaN;
  /** pokyn k vystoupení už zazněl */
  private told = false;
  private sites: ServiceSite[] = [];
  /** požadavek na stanice právě běží */
  private loading = false;
  /** po chybě nebo prázdném seznamu se stanice zkusí načíst hned při dalším otevření telefonu */
  private failed = false;
  /** po nepovedeném stažení (chyba nebo chybějící soubor) se zkouší i samo, s rostoucí prodlevou */
  private fails = 0;
  private retryAt = 0;

  constructor(private ctx: GameCtx, private deps: DutyDeps) {}

  /** Právě sloužená složka; mimo službu a mimo Real life null. */
  get kind(): DutyKind | null { return this.duty && !this.pending ? this.duty.kind : null; }
  get active(): boolean { return this.kind !== null; }
  /** služba, ve které právě neběží výjezd */
  get idle(): boolean { const kind = this.kind; return !!kind && !this.hosts.get(kind)!.onCall; }
  /** v tomto režimu se u složek slouží na stanici, výjezdy se v telefonu nevybírají */
  get available(): boolean { return this.deps.enabled(); }
  get title(): string { return this.duty ? t(names[this.duty.kind]) : t('duty.title'); }
  /** stav pro přehled a testy */
  get state(): Readonly<Duty> | null { return this.duty; }
  get waiting(): boolean { return this.pending; }

  register(host: DutyHost): void { this.hosts.set(host.kind, host); }

  callFinished(kind: DutyKind, result: 'done' | 'cancelled', own: boolean): void {
    const d = this.duty;
    if (!d || this.kind !== kind) return;
    if (result === 'done') d.calls++;
    else if (!own) this.close('cancelled');
    if (this.leaving) this.close('user');
    this.deps.save();
  }

  /** Nástup na stanici, u které hráč stojí. */
  start(site: ServiceSite): boolean {
    const kind = site.kind as DutyKind, host = this.hosts.get(kind);
    if (!host || this.duty || !this.deps.enabled() || !this.ctx.canTravel || !offered(site) || !this.near(site)) return false;
    if (this.deps.refuse() || !this.prepare(host, site)) return false;
    this.duty = newDuty(kind, site.id, this.deps.random);
    this.begun();
    this.ctx.hud.notify(t(this.duty.nextCall === null ? 'duty.startedPatrol' : 'duty.started', { rate: fmtMoney(DUTY_TERMS[kind].rate), app: t('police.title') }), 'info', 8000);
    return true;
  }

  /** Pokračování načtené služby; vůz je zase u stanice. */
  resume(): boolean {
    const d = this.duty, site = d && this.sites.find(s => s.id === d.site), host = d && this.hosts.get(d.kind);
    if (!d || !this.pending || !this.deps.enabled() || !this.ctx.canTravel) return false;
    if (!site || !host || !this.near(site)) {
      if (site) this.deps.navigate({ x: site.door[0], z: site.door[1] }, d.kind);
      this.ctx.hud.notify(t('duty.resumeAt'), 'info', 7000);
      return false;
    }
    if (this.deps.refuse() || !this.prepare(host, site)) return false;
    d.away = 0;
    this.pending = false;
    this.begun();
    this.ctx.hud.notify(t('duty.resumed'), 'info', 6000);
    return true;
  }

  private prepare(host: DutyHost, site: ServiceSite): boolean {
    const slot = this.deps.slot(site);
    if (!slot) { this.ctx.hud.notify(t('duty.noSpace'), 'bad', 7000); return false; }
    if (host.begin(slot)) {
      this.deps.stand(slot);
      this.reach = Math.max(STATION_RADIUS, Math.hypot(slot.x - site.door[0], slot.z - site.door[1]) + BESIDE_VEHICLE, this.distance(site) + STEP_ASIDE);
      return true;
    }
    this.ctx.hud.notify(t('duty.notNow'), 'bad');
    return false;
  }

  private begun(): void {
    this.closing = null;
    this.leaving = false;
    this.last = NaN;
    this.deps.closePhone();
    this.deps.save();
  }

  /** Konec na přání hráče: hned, nebo po dokončení výjezdu. Načtená služba se jen vyplatí. */
  finish(): void {
    const d = this.duty;
    if (!d) return;
    this.deps.closePhone();
    if (this.pending) { this.settle('user'); return; }
    const host = this.hosts.get(d.kind)!;
    if (host.onCall && !host.waiting && !host.strayed) {
      this.leaving = true;
      this.ctx.hud.notify(t('duty.afterCall'), 'info', 6000);
      return;
    }
    this.close('user');
  }

  /** Od této chvíle se neplatí; služba skončí, až složka převezme vůz. */
  private close(reason: Closing): void {
    if (this.closing) return;
    this.closing = reason;
    const host = this.hosts.get(this.duty!.kind)!;
    if (host.waiting || host.strayed) host.standDown?.();
    this.endWait = 0;
    this.told = false;
  }

  private tryEnd(dt: number): void {
    if ((this.endWait -= dt) > 0) return;
    this.endWait = END_RETRY;
    if (this.hosts.get(this.duty!.kind)!.end()) { this.settle(this.closing!); return; }
    if (!this.told) this.ctx.hud.notify(t('duty.leaveVehicle'), 'info', 7000);
    this.told = true;
  }

  private settle(reason: Closing): void {
    const d = this.duty!, pay = dutyPay(d);
    this.duty = null;
    this.pending = this.leaving = false;
    this.closing = null;
    if (pay) {
      this.ctx.economy.earn(pay, t('duty.pay', { job: t(names[d.kind]) }));
      this.deps.addPay(d.kind, pay);
    }
    this.ctx.hud.setMission('');
    this.ctx.hud.dialog(t('duty.endTitle'), `${t(`duty.end.${reason}`)}<br>${this.summary(d)}`, []);
    this.deps.save();
  }

  private summary(d: Duty): string {
    return t('duty.summary', { served: dutyTime(d.served), paid: dutyTime(d.paid), calls: fmtNum(d.calls), pay: fmtMoney(dutyPay(d)) });
  }

  private distance(site: ServiceSite): number {
    const p = this.ctx.cityPos;
    return Math.hypot(p.x - site.door[0], p.z - site.door[1]);
  }
  private near(site: ServiceSite): boolean { return this.distance(site) <= STATION_RADIUS; }

  /** Skutečný čas od minulého snímku; `dt` simulace je omezené a pod 20 FPS by službu zpomalilo. */
  private elapsed(dt: number): number {
    const now = this.ctx.time.abs, gap = now - this.last;
    this.last = now;
    return gap >= 0 && gap <= MAX_GAP ? gap : dt;
  }

  /** Volá se i v interiéru: jídlo a odpočinek u stanice do služby patří. */
  update(dt: number): void {
    if (!this.deps.enabled() || !this.hosts.size) return;
    this.loadSites();
    if (this.announce) { this.announce = false; this.ctx.hud.notify(t('duty.pendingNotice'), 'info', 10000); }
    const d = this.duty;
    if (!d || this.pending) { this.offerDoor(); return; }
    if (this.closing) { this.tryEnd(dt); return; }
    const host = this.hosts.get(d.kind)!, site = this.sites.find(s => s.id === d.site), { hud } = this.ctx;
    // Kdo opustil rozjetý výjezd, není v práci ani u stanice: vůz i posádka jsou jinde.
    const strayed = !!host.strayed, held = this.deps.held(), present = !held && (host.aboard || (!strayed && !!site && this.distance(site) <= this.reach));
    const elapsed = this.elapsed(dt), waiting = !!host.waiting;
    this.waited = waiting ? this.waited + elapsed : 0;
    if (this.waited >= TURNOUT_LIMIT) {
      host.standDown?.();
      hud.notify(t('duty.callLost'), 'info', 7000);
    }
    for (const event of advanceDuty(d, elapsed, present, host.onCall && !waiting && !strayed && !held)) {
      if (event === 'left') hud.notify(t(held ? 'duty.held' : strayed ? 'duty.strayed' : 'duty.left'), 'bad', 9000);
      else if (event === 'returned') hud.notify(t('duty.returned'), 'good');
      else if (event === 'standby') hud.notify(t('duty.standby'), 'info', 9000);
      else if (event === 'call') {
        const started = host.dispatch();
        if (started) this.deps.interrupt();
        callAttempted(d, started, this.deps.random);
      } else this.close(event);
    }
  }

  private offerDoor(): void {
    if (!this.ctx.canTravel) return;
    for (const site of this.sites) {
      if (!this.hosts.has(site.kind as DutyKind) || (this.duty && this.duty.site !== site.id)) continue;
      const dist = this.distance(site);
      if (dist > DOOR_REACH) { if (this.sentFrom === site.id) this.sentFrom = ''; continue; }
      if (!this.duty && !offered(site)) { this.sendOn(site); continue; }
      this.ctx.offerInteraction({ key: 'KeyE', dist, label: t(this.duty ? 'duty.resume' : 'duty.start', { job: t(names[site.kind as DutyKind]) }),
        action: () => { if (this.duty) this.resume(); else this.start(site); } });
    }
  }

  /** U stanice bez služby: kde se dá nastoupit a cesta tam. */
  private sendOn(site: ServiceSite): void {
    const kind = site.kind as DutyKind, other = this.nearest(kind);
    if (!other) return;
    if (this.sentFrom !== site.id) {
      this.sentFrom = site.id;
      const street = this.deps.street(other), dist = fmtDist(this.distance(other));
      this.ctx.hud.notify(t('duty.elsewhere', { place: street ? `${street}, ${dist}` : dist }), 'info', 9000);
    }
    this.ctx.offerInteraction({ key: 'KeyE', dist: this.distance(site), label: t('duty.navigate'),
      action: () => this.deps.navigate({ x: other.door[0], z: other.door[1] }, kind) });
  }

  private loadSites(): void {
    if (this.sites.length || this.loading || Date.now() < this.retryAt) return;
    this.loading = true;
    this.failed = false;
    this.deps.sites().then(data => {
      if (!data) throw new Error('chybí soubor se stanicemi');
      this.sites = data.sites.filter(s => s.kind !== 'hospital');
      this.failed = !this.sites.length;
      // Platný prázdný seznam se sám znovu nestahuje, zkusí to jen telefon.
      this.retryAt = Infinity;
      this.loading = false;
    })
      .catch(error => {
        console.warn('service sites:', error);
        this.failed = true;
        this.retryAt = Date.now() + retryDelay(++this.fails);
        this.loading = false;
      });
  }

  private nearest(kind: DutyKind): ServiceSite | null {
    let best: ServiceSite | null = null;
    for (const s of this.sites) if (s.kind === kind && offered(s) && (!best || this.distance(s) < this.distance(best))) best = s;
    return best;
  }

  panel(): string | null {
    const d = this.duty;
    if (!d || this.pending) return null;
    const state = this.closing ? t('duty.state.ending') : d.away > 0 ? t('duty.state.away')
      : onStandby(d) && !this.hosts.get(d.kind)!.onCall ? t('duty.state.standby') : `${clock(d.paid)} · ${fmtMoney(dutyPay(d))}`;
    return t('duty.panel', { job: t(names[d.kind]), state });
  }

  /** Odsloužený čas do aplikace složky; mimo její službu prázdné. */
  statusOf(kind: DutyKind): string { return this.duty && this.kind === kind ? this.summary(this.duty) : ''; }
  /** služba už končí, nebo skončí po výjezdu */
  get ending(): boolean { return !!this.closing || this.leaving; }
  private finishButton(): string {
    return this.ending ? `<p>${t(this.leaving ? 'duty.afterCall' : 'duty.state.ending')}</p>` : `<button data-a="jobs:duty" data-v="finish">${t('duty.finish')}</button>`;
  }
  /** Přehled služby s tlačítkem na konec v aplikaci složky. */
  phoneOf(kind: DutyKind): string { const status = this.statusOf(kind); return status && `<p>${status}</p>${this.finishButton()}`; }

  /** Část aplikace „Práce“; prázdná, dokud se nepřihlásí žádná složka. */
  phoneSection(): string {
    if (!this.deps.enabled() || !this.hosts.size) return '';
    if (this.failed) { this.retryAt = 0; this.loadSites(); }
    const d = this.duty, button = (action: string, label: string) => `<button data-a="jobs:duty" data-v="${action}">${label}</button>`;
    const head = `<h3>${t('duty.title')}</h3>`;
    if (d) return `${head}<p><b>${t(names[d.kind])}</b><br>${this.pending ? t('duty.interrupted') + '<br>' : ''}${this.summary(d)}</p>`
      + (this.pending ? button('resume', t('duty.resume', { job: t(names[d.kind]) })) : '')
      + this.finishButton();
    return head + `<p>${t('duty.offer')}</p>` + [...this.hosts.keys()].map(kind => {
      const site = this.nearest(kind), terms = DUTY_TERMS[kind];
      if (!site) return '';
      return `<p><b>${t(names[kind])}</b><br>${t('duty.terms', { rate: fmtMoney(terms.rate), hours: fmtNum(terms.paidHours), dist: fmtDist(this.distance(site)) })}</p>`
        + (this.near(site) ? button('start:' + kind, t('duty.start', { job: t(names[kind]) })) : button('go:' + kind, t('duty.navigate')));
    }).join('');
  }

  /** tlačítko z telefonu */
  act(value: string): void {
    if (value === 'resume') { this.resume(); return; }
    if (value === 'finish') { this.finish(); return; }
    const [action, kind] = value.split(':') as [string, DutyKind], site = this.nearest(kind);
    if (!site) return;
    if (action === 'start') this.start(site);
    else if (action === 'go') this.deps.navigate({ x: site.door[0], z: site.door[1] }, kind);
  }

  saveJob(): Pick<Jobs, 'duty'> { return this.duty ? { duty: { ...this.duty } } : {}; }
  loadJob(jobs?: Jobs): void {
    this.duty = jobs?.duty ? { ...jobs.duty } : null;
    this.pending = !!this.duty;
    this.closing = null;
    this.leaving = false;
    this.announce = this.pending;
  }
}
