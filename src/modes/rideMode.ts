/** Režim Jízda (#1809): po startu výběr prostředku a přesun rovnou do něj na vhodném místě. */
import type { Game } from '../core/Game';
import { Crowd } from '../attractions/crowd';
import { PEOPLE_CLEAR } from '../vehicles/rideSpawn';
import type { Vehicle } from '../vehicles/Vehicles';
import { toLocal } from '../geo/proj';
import { liveText, t } from '../i18n';
import { helpKeys } from '../ui/keyLabels';
import { RideBar } from '../ui/RideBar';
import { waitForTravel } from '../world/waitForTravel';
import { RidePicker } from '../ui/RidePicker';
import type { RideChoice } from './rideChoices';

/** přístaviště, kam se jede, když v načteném okolí není volná voda */
const DOCK = { lat: 50.07300, lon: 14.41330 };
/** Staroměstské náměstí pro pozemní prostředky tam, kde v okolí žádná ulice není (letiště za městem) */
const HOME = { x: 0, z: 0 };

/** Lidé ze všech venkovních zdrojů: chodci a skupinky, `game.people` (sedící, čekající, posádky, trhy) a davy. */
export function ridePeople(g: Game, x: number, z: number, r: number): { x: number; y?: number; z: number }[] {
  const found: { x: number; y: number; z: number }[] = [];
  g.peds.peopleWithin(x, z, r, found);
  g.people.peopleWithin(x, z, r, found);
  for (const crowd of Crowd.built) crowd.peopleWithin(x, z, r, found);
  // silvestrovský dav, který teprve vznikne, zabírá celé náměstí
  return g.attractions.newYear.expects(x, z, PEOPLE_CLEAR) ? [...found, { x, z }] : found;
}

export class RideMode {
  private picker: RidePicker;
  private bar: RideBar;
  private busy = false;
  private help?: () => string;
  private planeDraw?: (drawn: boolean) => void;
  /** právě jetý prostředek; před prvním výběrem chybí */
  private chosen: RideChoice | null = null;
  /** výběr zavřený odložením do hlavní nabídky, po návratu se nabídne znovu */
  private reoffer = false;
  /** místo startu, ze kterého mají chodci uhnout */
  private clearAt: { x: number; z: number } | null = null;

  constructor(private g: Game) {
    this.picker = new RidePicker(g, choice => void this.choose(choice));
    this.bar = new RideBar(() => this.swap(), () => this.back());
    // bez peněz, energie, jízdenky a chodeckých kláves (ridePicker.css)
    document.body.classList.add('ride-mode');
    g.vehicles.rideSources = {
      graph: () => g.roads.graph,
      // dráha až po postavení letiště: teprve pak má terén a kolize budov
      runway: () => g.airport.airport?.data.runways.find(r => r.ref === '06/24') ?? null,
      people: (x, z, r) => ridePeople(g, x, z, r),
    };
  }

  start(): void { this.picker.open(); }

  /** Odložení do hlavní nabídky: modální výběr by ji zablokoval. */
  suspend(): void {
    this.dismissHelp();
    this.planeDraw?.(false);
    if (!this.picker.isOpen) return;
    this.reoffer = this.chosen !== null;
    this.picker.close();
  }

  /** Klávesy režimu; volá smyčka snímku. */
  update(): void {
    const { input } = this.g;
    const at = this.clearAt;
    if (at) {
      const p = this.g.vehicles.current?.pos ?? this.g.player.pos;
      if (Math.hypot(p.x - at.x, p.z - at.z) > 20) this.keepClear(null);
    }
    // po návratu z nabídky bez výběru se výběr otevře znovu
    if (!this.chosen && !this.busy && !this.picker.isOpen && !input.uiOpen) this.picker.open();
    if (this.reoffer && !input.uiOpen) {
      this.reoffer = false;
      this.picker.open(true);
    }
    this.bar.show(this.chosen !== null && !input.uiOpen, input.touchMode);
    if (!this.chosen || input.uiOpen) return;
    if (input.pressed('Enter')) this.swap();
    else if (input.pressed('Backspace')) this.back();
  }

  /** Nabídka prostředků během jízdy; bez výběru jde zavřít. */
  private swap(): void {
    if (!this.busy && this.chosen && !this.g.input.uiOpen) this.picker.open(true);
  }

  /** „Zpět na cestu“: stejný prostředek znovu na nejbližším vhodném místě. */
  private back(): void {
    if (this.chosen && !this.g.input.uiOpen) void this.choose(this.chosen);
  }

  private async choose(choice: RideChoice): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.picker.lock(true);
    this.dismissHelp();
    let reopenPicker = false;
    try {
      // Vozidlo se zakládá až po zatmívačce: během ní je `canTravel` vypnuté a nic by nevzniklo.
      const ok = choice.board ? await this.board(choice.board) : await this.vehicle(choice);
      if (ok) {
        this.chosen = choice;
        this.keepClear(choice);
        if (choice.controls === 'plane' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
          && !await this.waitForPlaneDraw()) {
          reopenPicker = true;
          return;
        }
        this.picker.close();
        const touch = this.g.input.touchMode ? '.touch' : '';
        // Shift slovem: „⇧ L“ z obecných popisků nikomu nic neřekne
        const keys = Object.fromEntries(Object.entries(helpKeys(this.g.input.bindings)).map(([k, v]) => [k, v.replace(/^⇧ [LR]$/, 'Shift')]));
        const text = t(`ride.help.${choice.controls}${touch}` as const, keys);
        this.help = liveText(text);
        this.g.hud.notify(text, 'info', 7000, choice.controls === 'car' && touch ? 'car-controls' : undefined);
      } else this.fail();
    } catch (error) {
      console.error(error);
      this.fail();
    } finally {
      this.busy = false;
      this.picker.lock(false);
      if (reopenPicker && this.picker.isOpen) this.picker.open(true);
    }
  }

  /** Volá se až po skutečném vykreslení venkovního pohledu. */
  afterCityDraw(): void { this.planeDraw?.(true); }

  private waitForPlaneDraw(): Promise<boolean> {
    if (document.hidden) return Promise.resolve(false);
    return new Promise(resolve => {
      const finish = (drawn: boolean) => {
        this.planeDraw = undefined;
        window.clearTimeout(timeout);
        document.removeEventListener('visibilitychange', hidden);
        resolve(drawn);
      };
      const hidden = () => { if (document.hidden) finish(false); };
      const timeout = window.setTimeout(() => finish(false), 2000);
      this.planeDraw = finish;
      document.addEventListener('visibilitychange', hidden);
    });
  }

  private dismissHelp(): void {
    if (!this.help) return;
    this.g.hud.dismissNotice(this.help());
    this.help = undefined;
  }

  /** Chodci uhnou z místa startu a z cesty před ním, dokud prostředek neodjede. */
  private keepClear(choice: RideChoice | null): void {
    const g = this.g, v = g.vehicles.current;
    const p = choice && choice.controls !== 'plane' && !v?.spec?.water ? v?.pos ?? g.player.pos : null;
    this.clearAt = p ? { x: p.x, z: p.z } : null;
    const h = v ? v.heading : g.player.heading;
    g.peds?.closures.set('ride-start', p
      ? { strips: [{ ax: p.x, az: p.z, bx: p.x + Math.sin(h) * 12, bz: p.z + Math.cos(h) * 12, r: 4 }] } : null);
  }

  /** Neúspěch: hráč zůstává v původním prostředku. */
  private fail(): void {
    if (this.picker.isOpen) this.picker.message(t('ride.failed'));
    else this.g.hud.notify(t('ride.failed'), 'bad');
  }

  /** Delší čekání je vždy za zamčeným výběrem, i při „Zpět na cestu“. */
  private hold(): void {
    if (this.picker.isOpen) return;
    this.picker.open(true);
    this.picker.lock(true);
  }

  /** Výběr místa, přesun i nasednutí v jednom kroku: mezi ně se nevejde snímek, ve kterém by místo obsadil vůz či chodec. */
  private async board(kind: 'skateboard' | 'scooter'): Promise<boolean> {
    const mount = (spot: { x: number; z: number; h: number } | null): boolean => {
      if (!spot) return false;
      this.leave();
      this.g.player.spawn(spot.x, spot.z, spot.h);
      return this.g.skateboard.mount(kind);
    };
    const spot = this.g.vehicles.rideSpot('cycle');
    return spot ? mount(spot)
      : this.moved(HOME, () => mount(this.g.vehicles.rideSpot('cycle', undefined, undefined, HOME)));
  }

  /** V okolí není kde: načte náhradní místo (hráč zatím zůstává, kde je) a teprve pak v něm `act` nasedne. */
  private async moved(at: { x: number; z: number }, act: () => boolean): Promise<boolean> {
    const g = this.g;
    this.hold();
    this.picker.message(t('ride.moving'));
    const release = g.world.pinFocus(at.x, at.z);
    try {
      // pojistka: kdyby přesto běžela nabídka, pod ní se nic nemění
      return await waitForTravel(g.world, at.x, at.z, 45) && !g.atTitle && act();
    } finally {
      release();
    }
  }

  /** Opustí dosavadní prostředek; volá se, až když nový má kde vzniknout. */
  private leave(keep?: Vehicle): void {
    this.g.skateboard.stop();
    this.g.vehicles.discardCurrent();
    this.g.vehicles.dropSummoned(keep);
  }

  private async vehicle(choice: RideChoice): Promise<boolean> {
    const g = this.g, kind = choice.vehicle!;
    if (kind === 'plane') {
      this.hold();
      let ready = false;
      await g.fade(async () => { ready = await this.toRunway(); });
      if (!ready) return false;
    }
    const water = kind === 'boat' || kind === 'paddle' || kind === 'kayak' || kind === 'paddleboard' || kind === 'rowboat';
    const enter = (vehicle: Vehicle | null): boolean => {
      if (!vehicle) return false;
      this.leave(vehicle);
      g.vehicles.enter(vehicle);
      return g.vehicles.current === vehicle;
    };
    const vehicle = g.vehicles.summonGodVehicle(kind, choice.body, choice.paint);
    if (vehicle || kind === 'plane') return enter(vehicle);
    // bez vody v okolí se jede k přístavišti, bez ulice na náměstí
    const [x, z] = water ? toLocal(DOCK.lat, DOCK.lon) : [HOME.x, HOME.z];
    return this.moved({ x, z }, () => enter(g.vehicles.summonGodVehicle(kind, choice.body, choice.paint, { x, z })));
  }

  /** Letiště se staví za běhu; postup je vidět v panelu (obrazovka se po 360 ms zatmí jen kolem něj). */
  private async toRunway(): Promise<boolean> {
    const g = this.g, start = performance.now();
    const tick = () => this.picker.message(t('ride.loading', { s: Math.round((performance.now() - start) / 1000) }));
    tick();
    const timer = window.setInterval(tick, 500);
    try {
      if (!await g.airport.prepareArrival()) return false;
    } finally {
      window.clearInterval(timer);
    }
    console.info(`ride: letiště připraveno za ${((performance.now() - start) / 1000).toFixed(1)} s`);
    return true;
  }
}
