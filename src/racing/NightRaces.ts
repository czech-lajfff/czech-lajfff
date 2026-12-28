// Noční závody aut (#1144): pověst a sázky, aplikace v telefonu, objevení srazu. Scéna srazu a závod (raceNight.ts)
// se stahují až poblíž místa, kde se dnes něco koná.
import type { GameCtx } from '../core/ctx';
import { loadLate } from '../core/loadLate';
import { fmtDist, fmtMoney, fmtNum, t } from '../i18n';
import type { DressWeather } from '../people/generator';
import type { PeopleRenderer } from '../people/PeopleRenderer';
import type { RoadGraph } from '../roads/RoadGraph';
import type { Traffic, TramSource } from '../roads/Traffic';
import type { Maps } from '../ui/Maps';
import type { PhoneApp } from '../ui/Phone';
import type { Vehicle, VehicleManager } from '../vehicles/Vehicles';
import { retryDelay } from '../world/tileRetry';
import { emptyRaceBook, readRaceBook, voidRace, type RaceBook } from './raceBook';
import type { RaceLaw } from './raceLaw';
import { meetsNow, type Meet } from './raceMeet';
import type { RaceNight } from './raceNight';
import { raceTime } from './raceText';

export interface RaceDeps {
  vehicles: VehicleManager;
  maps: Maps;
  people: PeopleRenderer;
  traffic: Traffic;
  graph(): RoadGraph | null;
  trams: TramSource;
  dress(): DressWeather;
  /** mokro a sníh na silnici 0–1 */
  surface(): { wet: number; snow: number };
  law(): RaceLaw;
  /** zákaz řízení */
  banned(): boolean;
  /** hráč právě dělá jinou práci nebo misi */
  busy(): boolean;
  limit(): number | null;
}
/** co z hostitele potřebuje RaceNight */
export interface RaceHost extends RaceDeps { readonly ctx: GameCtx; book: RaceBook; known(): void }

const LOAD_R = 500, NEAR_R = 230;

export class NightRaces implements RaceHost, PhoneApp {
  readonly id = 'races';
  readonly icon = '🏁';
  get label() { return t('nightRace.app'); }
  book: RaceBook = emptyRaceBook();
  readonly vehicles; readonly maps; readonly people; readonly traffic; readonly graph; readonly trams; readonly dress;
  readonly surface; readonly law; readonly banned; readonly busy; readonly limit;
  /** srazy této noci, obnovují se jednou za sekundu */
  private meets: Meet[] = [];
  private scan = 0;
  private night: RaceNight | null = null;
  private loading = false;
  private fails = 0;
  private retryAt = 0;
  private seen = 0;
  /** testy: sraz bez ohledu na čas a počasí */
  forced: Meet | null = null;

  constructor(readonly ctx: GameCtx, d: RaceDeps) {
    this.vehicles = d.vehicles; this.maps = d.maps; this.people = d.people; this.traffic = d.traffic; this.graph = d.graph; this.trams = d.trams;
    this.dress = d.dress; this.surface = d.surface; this.law = d.law; this.banned = d.banned; this.busy = d.busy; this.limit = d.limit;
    d.vehicles.onImpact.push((v, speed) => this.night?.playerCrash(v, speed));
  }

  get active(): boolean { return !!this.night?.busy; }
  get lit(): readonly Vehicle[] { return this.night?.lit ?? []; }
  get scene(): RaceNight | null { return this.night; }

  load(raw: unknown): void { this.book = readRaceBook(raw); }
  /** nic neprozrazuje do savu, dokud hráč závody nepotká */
  /** pád simulace uprostřed závodu: vklad zpět */
  refund(): void {
    const { book, stake } = voidRace(this.book);
    this.book = book;
    this.ctx.economy.earn(stake, t('ui.crashRefund'));
  }

  serialize(): RaceBook | undefined { return this.book.known || this.book.starts ? this.book : undefined; }
  known(): void { if (!this.book.known) this.book = { ...this.book, known: true }; }

  update(dt: number, visible: boolean): void {
    this.scan -= dt;
    if (this.scan <= 0) { this.scan = 1; this.refreshMeets(); }
    const p = this.ctx.cityPos;
    let near: Meet | null = null, best = LOAD_R;
    if (visible) for (const m of this.meets) { const d = Math.hypot(m.site.x - p.x, m.site.z - p.z); if (d < best) { best = d; near = m; } }
    if (near && !this.night && !this.loading && this.ctx.simTime >= this.retryAt) void this.fetchScene();
    if (near && best < NEAR_R && this.seen !== near.seed && !this.active) { this.seen = near.seed; this.ctx.hud.notify(t('nightRace.near'), 'info', 6000); }
    this.night?.update(dt, near, visible);
  }

  private refreshMeets(): void {
    const { time } = this.ctx, w = this.surface();
    this.meets = this.forced ? [this.forced] : meetsNow({ day: time.day, wd: time.today.wd, hours: time.hours, wet: w.wet, snow: w.snow });
  }

  private async fetchScene(): Promise<void> {
    this.loading = true;
    try {
      const { RaceNight } = await loadLate(() => import('./raceNight'));
      this.night = new RaceNight(this);
      this.law().onMeetRaided = (id) => this.night?.raid(id);
    } catch { this.retryAt = this.ctx.simTime + retryDelay(++this.fails) / 1000; } finally { this.loading = false; }
  }

  offer(): void {
    if (this.busy()) return;
    const o = this.night?.offer();
    if (o) this.ctx.offerInteraction(o);
  }
  panel(): string | null { return this.night?.panel() ?? null; }
  /** režim skončil (povodeň, jiný svět): auta i lidé pryč */
  stop(): void { this.night?.dispose(); this.night = null; }

  // ---- telefon ----
  open(): [string, string] { this.refreshMeets(); return this.refresh(); }
  refresh(): [string, string] {
    const b = this.book, p = this.ctx.cityPos;
    if (!b.known && !b.starts) return [this.label, `<p>${t('nightRace.about')}</p><p>${t('nightRace.unknown')}</p>`];
    const meets = this.meets.map((m) => `<section><h4>${t('nightRace.site', { street: m.site.street })}</h4>
      <p>${t('nightRace.siteInfo', { distance: fmtDist(Math.hypot(m.site.x - p.x, m.site.z - p.z)), cars: m.cars })}</p>
      <button data-a="raceMark" data-v="${m.site.id}">${t('nightRace.mark')}</button></section>`).join('');
    const l = b.last;
    const last = l ? `<h3>${t('nightRace.last')}</h3><p>${t(l.end === 'finished' ? 'nightRace.lastFinished' : l.end === 'police' ? 'nightRace.lastPolice' : 'nightRace.lastOut',
      { kind: t(`nightRace.kind.${l.kind}`), place: l.place, field: l.field, time: raceTime(l.time) })}</p>
      <p>${t(l.prize ? 'nightRace.lastWon' : 'nightRace.lastLost', { prize: fmtMoney(l.prize), stake: fmtMoney(l.stake), rep: (l.rep > 0 ? '+' : '') + fmtNum(l.rep) })}</p>` : '';
    const cancel = this.night?.busy && !this.night.racing ? `<p><button data-a="raceCancel">${t('nightRace.cancel')}</button></p>` : '';
    return [this.label, `<p>${t('nightRace.rep', { rep: b.rep })}</p><p>${t('nightRace.stats', { starts: b.starts, wins: b.wins, balance: fmtMoney(b.balance) })}</p>${cancel}
      ${last}<h3>${t('nightRace.tonight')}</h3>${meets || `<p>${t('nightRace.none')}</p>`}`];
  }
  act(action: string, value?: string): [string, string] | undefined {
    if (action === 'raceCancel') { this.night?.cancel(); return this.refresh(); }
    if (action !== 'raceMark') return;
    const m = this.meets.find((q) => q.site.id === value);
    if (m) {
      this.maps.waypoint = { x: m.site.x, z: m.site.z, get label() { return t('nightRace.site', { street: m.site.street }); } };
      this.ctx.hud.notify(t('nightRace.marked'));
    }
    return this.refresh();
  }
}
