// Taxi v Real life (#198): průkaz řidiče, zápis vlastního vozu, směna a vyúčtování v aplikaci „Práce“.
import type { GameCtx } from '../core/ctx';
import { modeRules } from '../core/gameMode';
import { nextOpening, isOpenAt } from '../attractions/calendar';
import { fmtDate, fmtDist, fmtMoney, fmtNum, t } from '../i18n';
import type { RatingStats } from '../missions/rating';
import type { ResumableJob, RoadMissions } from '../missions/RoadMissions';
import type { Jobs } from '../save/jobs';
import type { Vehicle } from '../vehicles/Vehicles';
import { CAR_FEE, PERMIT_FEE, PERMIT_YEARS, SHIFT_AWAY, TAXI_WAGE, firmBill, kmCost, newShift, officeHours, ownBill,
  type TaxiBill, type TaxiKindOfWork, type TaxiShift } from './taxiDutyLogic';

/** vlastní auto z telefonu: zapsat jde jen osobní vůz */
export interface OwnTaxiCar { readonly car: Vehicle | undefined; taxi: boolean }

const YEAR = 365.25 * 86400;
const workTime = (seconds: number): string => t('taxiDuty.time', { h: fmtNum(Math.floor(seconds / 3600)), m: fmtNum(Math.floor(seconds / 60) % 60) });

export class TaxiDuty implements ResumableJob {
  /** směna sama nebrání jiné práci, výlučnost hlídá jízda */
  readonly active = false;
  permitUntil = 0;
  shift: TaxiShift | null = null;
  /** poslední vyúčtování, telefon ho ukazuje do dalšího */
  bill: TaxiBill | null = null;
  own?: OwnTaxiCar;
  save: () => void = () => {};
  private asking: 'permit' | 'car' | null = null;
  /** vůz, ve kterém řidič směnu sám ukončil: nová začne tlačítkem nebo dalším nástupem */
  private stopped: Vehicle | null = null;
  private seen = 0;
  private loadedShift: TaxiShift | null = null;
  private last: { v: Vehicle; x: number; z: number } | null = null;

  constructor(private ctx: GameCtx, private missions: RoadMissions, private current: () => Vehicle | null) {}

  /** průkaz, mzda a náklady platí jen v Real life */
  get real(): boolean { return modeRules[this.ctx.gameMode].taxiLicence; }
  private get now(): number { return this.ctx.time.abs; }
  get permitted(): boolean { return this.permitUntil > this.now; }

  private kindOf(v: Vehicle | null): TaxiKindOfWork | null {
    return !v ? null : v.kind === 'taxi' ? 'firm' : this.own?.taxi && v === this.own.car ? 'own' : null;
  }
  /** Přijímá řidič v tomhle voze zakázky? Mimo Real life stačí sedět v taxi. */
  working(v: Vehicle | null): boolean {
    const kind = this.kindOf(v);
    return this.real ? !!kind && this.shift?.kind === kind && this.shift.leftAt === undefined : kind === 'firm';
  }
  /** Při nástupu do taxi bez průkazu: proč nepřijdou nabídky a kde ho získat. */
  get entryNote(): string | null { return this.real && !this.permitted ? t('taxiDuty.entryNeedPermit') : null; }
  get ownRide(): boolean { return this.real && this.shift?.kind === 'own'; }

  /** `v` = vůz, který hráč řídí; `customer` = zákazník sedí ve voze */
  update(v: Vehicle | null, customer: boolean): void {
    if (!this.real) return;
    const now = this.now, dt = Math.min(2, Math.max(0, now - this.seen)), kind = this.kindOf(v);
    this.seen = now;
    if (this.stopped !== v) this.stopped = null;
    // kdo z taxi odešel k jiné práci nebo do placené služby, tomu směna rovnou skončí: dvě mzdy naráz neběží
    if (this.shift && this.missions.current?.kind !== 'taxi' && this.missions.busy()) this.end();
    const s = this.shift;
    if (s && kind !== s.kind) {
      s.leftAt ??= now;
      if (kind || now - s.leftAt > SHIFT_AWAY) this.end();
    } else if (s && s.leftAt !== undefined) {
      if (now - s.leftAt > SHIFT_AWAY) this.end(); else s.leftAt = undefined;
    }
    // placená služba složek ani jiná práce se s mzdou taxikáře nesčítá; vlastní jízda taxi směnu neblokuje
    if (!this.shift && kind === 'firm' && this.permitted && !this.stopped && (!this.missions.busy() || this.missions.current?.kind === 'taxi')) this.start('firm');
    const moved = v && this.last?.v === v ? Math.hypot(v.pos.x - this.last.x, v.pos.z - this.last.z) : 0;
    this.last = v && { v, x: v.pos.x, z: v.pos.z };
    if (!this.shift || !this.working(v)) return;
    this.shift.worked += dt;
    // skok polohy (odtah, obnova vozu) není jízda
    if (moved <= 60 * dt + 1) this.shift[customer ? 'fareM' : 'emptyM'] += moved;
  }

  start(kind: TaxiKindOfWork): void {
    this.stopped = null;
    this.shift = newShift(kind);
    this.ctx.hud.notify(t(kind === 'firm' ? 'taxiDuty.startedFirm' : 'taxiDuty.startedOwn', { wage: fmtMoney(TAXI_WAGE) }), 'info', 6000);
    this.save();
  }

  /** Ukončí směnu a vyplatí mzdu, nebo odečte zbylé kilometry. Směna tím zmizí, podruhé se nevyplatí. */
  end(save = true): void {
    const s = this.shift;
    if (!s) return;
    this.shift = null;
    let bill: TaxiBill | null = null;
    if (s.kind === 'firm') {
      const { wage } = bill = firmBill(s);
      this.credit(wage);
      this.ctx.economy.earn(wage, t('taxiDuty.wage'));
    } else if (s.fareM + s.emptyM >= 1) {
      const { cost } = bill = ownBill(s, 0, 0, this.ctx.time.today);
      this.ctx.economy.spend(cost, t('taxiDuty.cost'), true);
    }
    if (bill) this.bill = bill;
    // Krátká opuštěná směna se vyúčtuje, ale po návratu nehlásí „0 h 0 min“.
    if (s !== this.loadedShift || s.worked >= 60) this.ctx.hud.notify(t('taxiDuty.ended') + (bill ? ' ' + this.line(bill) : ''), 'info', 9000);
    if (save) this.save();
  }

  /** mzda patří do součtů kariéry i telefonu, zakázku ale nepřidá */
  private credit(pay: number): void {
    const row: RatingStats = this.missions.ratings.taxi ??= { completed: 0, stars: 0, pay: 0, tips: 0 };
    row.pay += pay;
    this.missions.taxiStats.earned += pay;
  }

  /** Vyúčtuje dokončenou jízdu: služební vůz dá jen spropitné, vlastní celou tržbu bez paliva a opotřebení. */
  settle(fare: number, tip: number): TaxiBill | null {
    const s = this.shift;
    if (!this.real || !s) return null;
    s.rides++; s.tips += tip;
    if (s.kind === 'firm') return null;
    return this.bill = ownBill(s, fare, tip, this.ctx.time.today);
  }

  line(b: TaxiBill): string {
    return b.kind === 'own'
      ? t('taxiDuty.lineOwn', { income: fmtMoney(b.fare + b.tip), fareKm: fmtDist(b.fareM), emptyKm: fmtDist(b.emptyM), cost: fmtMoney(b.cost), net: fmtMoney(b.net) })
      : t('taxiDuty.lineFirm', { time: workTime(b.worked), wage: fmtMoney(b.wage), tips: fmtMoney(b.tips), net: fmtMoney(b.net) });
  }

  panel(): null { return null; }

  saveJob(): Pick<Jobs, 'taxi'> {
    if (!this.real) return {};
    const s = this.shift && { ...this.shift, leftAt: this.shift.leftAt ?? this.now };
    return { taxi: { ...(this.permitUntil ? { permitUntil: this.permitUntil } : {}), ...(s ? { shift: s } : {}) } };
  }

  loadJob(jobs?: Jobs): void {
    this.permitUntil = 0; this.loadedShift = this.shift = this.bill = null; this.stopped = this.last = null; this.asking = null;
    this.seen = this.now;
    if (!this.real || !jobs) return;
    if (jobs.taxi) {
      this.permitUntil = jobs.taxi.permitUntil ?? 0;
      // pokračuje jen směna, kterou řidič opustil před chvílí; starší se hned vyúčtuje
      this.loadedShift = this.shift = jobs.taxi.shift ? { ...jobs.taxi.shift } : null;
      // Řidič s přijatou zakázkou nevystoupil. Vypnutá simulace není odpracovaná doba.
      if (this.shift && jobs.taxiRide && this.shift.kind === (jobs.taxiRide.vehicle.own ? 'own' : 'firm'))
        this.shift.leftAt = this.now;
      if (this.shift && this.now - (this.shift.leftAt ?? 0) > SHIFT_AWAY) this.end(false);
    } else if (jobs.stats.taxi.completed > 0 || (jobs.ratings.taxi?.completed ?? 0) > 0 || jobs.interrupted?.kind === 'taxi') {
      // kdo jezdil před zavedením průkazu, má ho a jednou se dozví, co se změnilo
      this.permitUntil = this.now + PERMIT_YEARS * YEAR;
      this.ctx.hud.notify(t('taxiDuty.changed', { wage: fmtMoney(TAXI_WAGE) }), 'info', 15000);
    }
  }

  private get officeOpen(): boolean { return isOpenAt(officeHours(this.ctx.time.today), this.ctx.time.hours); }
  private get car(): OwnTaxiCar | null { return this.own?.car && this.own.car.kind === 'car' ? this.own : null; }

  act(value: string): void {
    const { hud, economy } = this.ctx;
    if (value === 'permit' || value === 'car') this.asking = value;
    else if (value === 'back') this.asking = null;
    else if (value === 'end') {
      if (this.missions.current?.kind === 'taxi') return;
      this.stopped = this.current();
      this.end();
    }
    else if (value === 'start') {
      const kind = this.kindOf(this.current());
      if (kind && this.permitted && !this.shift && !this.missions.refuseSecond()) this.start(kind);
    } else if (value === 'pay' && this.asking) {
      const permit = this.asking === 'permit', own = this.car;
      if (permit ? this.permitted : !own || own.taxi || !this.permitted) { this.asking = null; return; }
      if (!this.officeOpen) { hud.notify(this.closedText(), 'bad', 6000); return; }
      if (!economy.spend(permit ? PERMIT_FEE : CAR_FEE, t(permit ? 'taxiDuty.permit' : 'taxiDuty.carEntry'))) { hud.notify(t('veh.noMoney'), 'bad'); return; }
      this.asking = null;
      if (permit) this.permitUntil = this.now + PERMIT_YEARS * YEAR;
      else own!.taxi = true;
      hud.notify(t(permit ? 'taxiDuty.permitDone' : 'taxiDuty.carDone'), 'good', 6000);
      this.save();
    }
  }

  private closedText(): string {
    const { today, hours } = this.ctx.time;
    return t('taxiDuty.officeClosed', { when: nextOpening(officeHours, today, hours) ?? '–' });
  }

  /**
   * Taxi v aplikaci „Práce“: plné je jen tlačítko dalšího kroku, ostatní jsou odkazy pod ním.
   * `find` = tlačítko hledání vozu, když je k čemu; `more` = odkazy na jiné práce; `offers` = nabízejí se zakázky.
   */
  phoneSection(find = '', more = '', offers = false): string {
    const links = (...rows: string[]) => { const html = rows.join(''); return html && `<div class="phone-links">${html}</div>`; };
    if (!this.real) return `<p>${t('jobs.taxiHint')}</p>${find}${links(more)}`;
    const button = (value: string, label: string) => `<button data-a="jobs:taxiDuty" data-v="${value}">${label}</button>`;
    const head = `<h3>${t('taxiDuty.title')}</h3>`;
    if (this.asking) {
      const permit = this.asking === 'permit';
      return `${head}<p><b>${t(permit ? 'taxiDuty.permit' : 'taxiDuty.carEntry')}</b></p><p>${t(permit ? 'taxiDuty.permitTerms' : 'taxiDuty.carTerms')}</p>
        <p>${this.officeOpen ? t('taxiDuty.officeOpen') : this.closedText()}</p>
        ${this.officeOpen ? button('pay', t('taxiDuty.apply', { price: fmtMoney(permit ? PERMIT_FEE : CAR_FEE) })) : ''}${links(button('back', t('taxiDuty.back')))}`;
    }
    const s = this.shift, askPermit = button('permit', t('taxiDuty.askPermit', { price: fmtMoney(PERMIT_FEE) }));
    if (!this.permitted && !s) return `${head}<p>${t('taxiDuty.needPermit')}</p>${askPermit}${links(more)}${this.billRows()}`;
    const own = this.car, until = fmtDate(new Date(this.permitUntil * 1000), { day: 'numeric', month: 'numeric', year: 'numeric', timeZone: 'Europe/Prague' });
    const kind = this.kindOf(this.current());
    const status = s ? `<p>${t(s.kind === 'firm' ? 'taxiDuty.nowFirm' : 'taxiDuty.nowOwn', { time: workTime(s.worked), tips: fmtMoney(s.tips), fareKm: fmtDist(s.fareM), emptyKm: fmtDist(s.emptyM) })}
        ${s.leftAt === undefined ? '' : `<br>${t('taxiDuty.away')}`}</p>` : kind ? '' : `<p>${t(own?.taxi ? 'taxiDuty.hintOwn' : 'jobs.taxiHint')}</p>`;
    const riding = this.missions.current?.kind === 'taxi', end = s && !riding ? button('end', t('taxiDuty.end')) : '';
    // konec směny je hlavní krok, jen když u taxi žádný jiný není
    const next = !s && kind ? button('start', t('taxiDuty.start')) : find, main = next || (offers ? '' : end);
    const listed = own?.taxi ? `<p>${t('taxiDuty.carListed')}</p>` : '';
    const rest = [main === end ? '' : end, own && !own.taxi && this.permitted ? button('car', t('taxiDuty.askCar', { price: fmtMoney(CAR_FEE) })) : '', this.permitted ? '' : askPermit, more];
    // průkaz, který vyprší během směny, ji nepřeruší: lze ji dojezdit a ukončit, další bez nového nezačne
    const terms = this.permitted ? `<p>${t('taxiDuty.validUntil', { date: until })}</p><p>${t('taxiDuty.terms', { wage: fmtMoney(TAXI_WAGE), km: fmtNum(kmCost(this.ctx.time.today), 2, 2) })}</p>${listed}` : `<p>${t('taxiDuty.expired')}</p>`;
    return `${head}${terms}${status}${main}${links(...rest)}${this.billRows()}`;
  }

  private billRows(): string {
    const b = this.bill;
    if (!b) return '';
    const row = (label: string, value: string) => `<div class="row"><span>${label}</span><b>${value}</b></div>`;
    const rows = b.kind === 'own'
      ? [row(t('taxiDuty.row.fare'), fmtMoney(b.fare)), row(t('taxiDuty.row.tips'), fmtMoney(b.tip)), row(t('taxiDuty.row.fareKm'), fmtDist(b.fareM)),
        row(t('taxiDuty.row.emptyKm'), fmtDist(b.emptyM)), row(t('taxiDuty.row.cost'), fmtMoney(-b.cost))]
      : [row(t('taxiDuty.row.time'), workTime(b.worked)), row(t('taxiDuty.row.wage'), fmtMoney(b.wage)), row(t('taxiDuty.row.tips'), fmtMoney(b.tips))];
    return `<h3>${t(b.kind === 'own' ? 'taxiDuty.billOwn' : 'taxiDuty.billFirm')}</h3>${rows.join('')}${row(t('taxiDuty.row.net'), fmtMoney(b.net))}`;
  }
}
