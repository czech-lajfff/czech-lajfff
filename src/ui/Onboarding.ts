import type { Game } from '../core/Game';
import type { SaveData } from '../save/Save';
import { locale, onLanguageChange, t } from '../i18n';
import { ORLOJ } from '../activities/tripLogic';
import { helpKeys } from './keyLabels';
import { iconSvg } from './icons';
import {
  advanceOnboarding, needsClockDirections, closedNow, currentOnboardingStep, initialOnboarding, reopenOnboarding,
  sanitizeOnboarding, skipOnboarding, type NightClosedPlace,
} from './onboardingLogic';

type Context = Pick<Game, 'canTravel' | 'city' | 'input' | 'law' | 'occupied' | 'paused' | 'phone' | 'photo' | 'player' | 'time' | 'transit' | 'transitSys' | 'trip'>;

const TOUCH_CONTROLS = [
  ['walker', 'onboarding.controls.move'],
  ['eye', 'onboarding.controls.look'],
  ['phone', 'onboarding.controls.help'],
] as const;

type TramHint = 'riding' | 'exit' | 'wrong' | 'wrongHere' | 'invalid';

export class Onboarding {
  private state = initialOnboarding(true);
  private enabled = false;
  private firstCard = false;
  private readonly invitations: Array<() => void> = [];
  private startX = 0;
  private startZ = 0;
  private directions = false;
  private cameraOpen = false;
  private phoneOpened = false;
  private tripOpened = false;
  private closed: NightClosedPlace[] = [];
  /** minuta, pro kterou platí `closed` */
  private closedAt = -1;
  private nextUpdate = 0;
  private tramHint: TramHint | null = null;
  private readonly card = document.createElement('div');
  /** telefon na výšku s otevřeným fotoaparátem: karta je jen tento řádek, klepnutí ukáže celý pokyn (style.css) */
  private readonly fold = document.createElement('button');
  private readonly instruction = document.createElement('p');
  private readonly touchControls = document.createElement('ul');
  private readonly night = document.createElement('p');

  constructor(private readonly game: Context) {
    this.card.id = 'first-start';
    this.card.hidden = true;
    this.card.setAttribute('role', 'status');
    this.night.id = 'first-start-night';
    this.fold.id = 'first-start-fold';
    this.fold.type = 'button';
    this.fold.addEventListener('click', () => this.setOpen(!this.card.classList.contains('open')));
    this.setOpen(false);
    this.touchControls.id = 'first-start-controls';
    this.touchControls.setAttribute('role', 'list');
    this.touchControls.hidden = true;
    for (const [icon] of TOUCH_CONTROLS) {
      const row = document.createElement('li');
      row.innerHTML = iconSvg(icon);
      row.append(document.createElement('span'));
      this.touchControls.append(row);
    }
    this.card.append(this.fold, this.instruction, this.touchControls, this.night);
    // ve sloupci s penězi a cílem se karta řadí pod ně, takže se s nimi nemůže překrýt
    document.getElementById('hud-top-right')!.append(this.card);
    this.watchTouchStack();
    onLanguageChange.push(() => this.render());
  }

  get available(): boolean { return this.enabled; }
  get active(): boolean { return this.enabled && currentOnboardingStep(this.state) !== null; }

  /** Jen první karta nové hry, i když ji dočasně zakryje pauza nebo telefon. */
  get awaitingFirstCard(): boolean { return this.firstCard; }

  afterFirstCard(invite: () => void): void {
    if (this.firstCard || this.invitations.length) this.invitations.push(invite);
    else invite();
  }

  get tramTask(): boolean {
    return this.enabled && currentOnboardingStep(this.state) === 'tram' && !this.game.trip.state.done.includes('tram');
  }

  get saveTask(): boolean { return this.enabled && currentOnboardingStep(this.state) === 'save'; }

  /** Průvodce ještě čeká na první fotku (orloj); po fotce i po přeskočení už ne. */
  get awaitingPhoto(): boolean { return this.enabled && !this.state.skipped && !this.state.done.includes('photo'); }

  /** Karta průvodce zrovna říká, jak vyfotit orloj; hláška foťáku by to opakovala přes ciferník. */
  get photoTask(): boolean { return !this.card.hidden && this.card.dataset.step === 'photo'; }

  start(save: SaveData | null, enabled: boolean): void {
    this.enabled = enabled;
    this.firstCard = enabled && save === null;
    this.invitations.length = 0;
    this.state = save?.onboarding === undefined ? initialOnboarding(save !== null) : sanitizeOnboarding(save.onboarding);
    this.resetFacts();
    if (this.active) this.readNight();
    this.render();
  }

  serialize() { return this.enabled ? this.state : undefined; }

  openTrip(): void { this.tripOpened = true; }

  toggle(): void {
    if (this.active) {
      this.state = skipOnboarding(this.state);
    } else {
      const wasSkipped = this.state.skipped;
      this.state = reopenOnboarding(this.state);
      if (!wasSkipped) this.resetFacts();
      this.readNight();
    }
    this.render();
  }

  update(): void {
    if (!this.enabled) return;
    if (this.invitations.length && !this.firstCard && !this.game.paused && !this.game.input.uiOpen) {
      for (const invite of this.invitations.splice(0)) invite();
    }
    this.phoneOpened ||= this.game.phone.open;
    if (!this.active) return;
    if (performance.now() < this.nextUpdate) {
      // Zavření dveří nebo výstup musí odebrat výzvu hned.
      if (this.tramHint === 'exit' || this.tramHint === 'wrongHere') {
        const transit = this.game.transitSys, car = transit.riding;
        if (!car || !transit.canGetOff(car)) this.render();
      }
      return;
    }
    if (!this.game.photo.cameraMode && this.card.classList.contains('open')) this.setOpen(false);
    this.nextUpdate = performance.now() + 200;
    const { player, trip } = this.game;
    const moved = player.mode === 'foot' && Math.hypot(player.pos.x - this.startX, player.pos.z - this.startZ) > 0.6;
    const next = advanceOnboarding(this.state, {
      moved, phoneOpened: this.phoneOpened, tripOpened: this.tripOpened, trip: trip.state, saved: false,
    });
    const newMinute = Math.floor(this.game.time.seconds / 60) !== this.closedAt;
    const changed = newMinute && (this.readNight() || this.card.dataset.step === 'tram');
    const directions = needsClockDirections(currentOnboardingStep(next), player.pos, ORLOJ);
    const tramHint = this.readTramHint();
    if (tramHint !== this.tramHint || this.cameraOpen !== this.game.photo.cameraMode || directions !== this.directions || changed || next !== this.state || this.card.hidden !== this.covered) {
      this.state = next;
      this.render(tramHint);
    }
  }

  private readTramHint(): TramHint | null {
    const transit = this.game.transitSys, car = transit.riding;
    if (!this.tramTask || car?.kind !== 'tram') return null;
    const atDestination = car.dwell > 0 && car.line.variant.stops[car.stoppedAt]?.name === 'Újezd';
    const countsAt = (index: number) => this.game.trip.rideStepAt(car, index) === 'tram';
    if (atDestination && countsAt(car.stoppedAt)) {
      return transit.canGetOff(car) && transit.exitSpot(car) ? 'exit' : 'riding';
    }
    if (transit.willServeStop(car, 'Újezd', countsAt)) return 'riding';
    if (atDestination || transit.willServeStop(car, 'Újezd') ||
        car.line.variant.stops.some((stop, i) => i < car.next && stop.name === 'Újezd' && countsAt(i))) return 'invalid';
    return transit.canGetOff(car) && transit.exitSpot(car) ? 'wrongHere' : 'wrong';
  }

  private resetFacts(): void {
    this.startX = this.game.player.pos.x;
    this.startZ = this.game.player.pos.z;
    this.phoneOpened = this.tripOpened = false;
    this.nextUpdate = 0;
  }

  /** Znovu zjistí, co je zavřené; vrací, jestli se seznam změnil. */
  private readNight(): boolean {
    const { time, city, transit } = this.game;
    const { year, month, day } = city.calendar;
    const closed = closedNow({ y: year, m: month, d: day }, time.seconds, transit.routes);
    const changed = closed.join() !== this.closed.join();
    this.closed = closed;
    this.closedAt = Math.floor(time.seconds / 60);
    return changed;
  }

  private setOpen(open: boolean): void {
    this.card.classList.toggle('open', open);
    this.fold.setAttribute('aria-expanded', String(open));
  }

  /** Otevřené okno, pauza, rozdělaná činnost nebo řízení s policií; krok průvodce zůstává a karta se pak vrátí. */
  private get covered(): boolean {
    const { input, law, occupied, paused } = this.game;
    // V cele a ve vězení úkoly průvodce splnit nejde.
    const step = currentOnboardingStep(this.state);
    const walking = step === 'controls' || step === 'photo' || step === 'bridge';
    return paused || input.uiOpen || occupied || law.hasPendingCase || (walking && !this.game.canTravel);
  }

  /** Na dotyku stojí karta, nabídka na E a F, cíl a navigace vlevo pod sebou; výška textu se mění s jazykem i písmem. */
  private watchTouchStack(): void {
    const hud = document.getElementById('hud')!;
    const names = new Map<Element, string>([[this.card, '--first-h']]);
    for (const [id, name] of [
      ['hud-prompt', '--prompt-h'],
      ['hud-mission', '--goal-h'],
      ['hud-vitals', '--vitals-h'],
      ['hud-wanted', '--wanted-h'],
      ['hud-ride', '--ride-h'],
      ['hud-notify', '--notify-h'],
      ['hud-help', '--help-h'],
      ['hud-now', '--clock-h'],
      ['hud-place', '--place-h'],
    ]) names.set(document.getElementById(id)!, name);
    const observer = new ResizeObserver(entries => {
      for (const { target, borderBoxSize: [box] } of entries) {
        if (target.id === 'hud-prompt') hud.classList.toggle('prompt-tall', box.blockSize > 66); // víc než dva řádky
        // hlášení o načítání leží vedle #hud, proto výšku výzvy, panelu jízdy i jeho výšku dostane celá stránka
        (['hud-prompt', 'hud-ride', 'stream-status'].includes(target.id) ? document.body : hud).style.setProperty(names.get(target)!, `${box.blockSize ? Math.ceil(box.blockSize) + 6 : 0}px`);
      }
    });
    for (const el of names.keys()) observer.observe(el);
    // panel navigace a hlášení o načítání vznikají až po průvodci
    requestAnimationFrame(() => {
      for (const [id, name] of [['nav-panel', '--nav-h'], ['stream-status', '--status-h']]) {
        const el = document.getElementById(id);
        if (el) { names.set(el, name); observer.observe(el); }
      }
    });
  }

  private render(tramHint = this.readTramHint()): void {
    this.tramHint = tramHint;
    const step = currentOnboardingStep(this.state);
    if (step !== 'controls') this.firstCard = false;
    this.card.hidden = !this.enabled || !step || this.covered;
    if (step === 'tram' && tramHint === 'exit') this.card.dataset.exit = 'true';
    else delete this.card.dataset.exit;
    if (!this.enabled || !step) {
      delete this.card.dataset.step;
      return;
    }
    if (this.card.dataset.step !== step) this.setOpen(false);
    this.card.dataset.step = step;
    const touchControls = step === 'controls' && this.game.input.touchMode;
    this.instruction.hidden = touchControls;
    this.touchControls.hidden = !touchControls;
    if (touchControls) {
      this.touchControls.querySelectorAll('span').forEach((label, index) => {
        label.textContent = t(TOUCH_CONTROLS[index][1]);
      });
    }
    this.cameraOpen = this.game.photo.cameraMode;
    // V hledáčku jsou na dotyku jen spoušť a zavření. Ikona telefonu se vrátí až po zavření.
    const closeCamera = this.cameraOpen && this.game.input.touchMode && (step === 'phone' || step === 'trip' || step === 'ticket' || step === 'tram' || step === 'save');
    const short = t(closeCamera ? 'onboarding.fold.closeCamera' : step === 'photo' ? 'onboarding.fold.photo' : 'onboarding.fold');
    if (this.fold.textContent !== short) this.fold.textContent = short;
    this.directions = needsClockDirections(step, this.game.player.pos, ORLOJ);
    const lines = step === 'tram' && !closeCamera ? this.game.trip.tramLines : undefined;
    const instruction = step === 'tram' && !closeCamera && tramHint ? t(`onboarding.tram.${tramHint}`) : lines?.length
      ? t('onboarding.tramLines', { lines: new Intl.ListFormat(locale(), { type: 'disjunction' }).format(lines) })
      : t(closeCamera ? 'onboarding.closeCamera' : this.directions ? 'onboarding.clockDirections' : `onboarding.step.${step}`, helpKeys(this.game.input.bindings));
    if (this.instruction.textContent !== instruction) this.instruction.textContent = instruction;
    this.night.hidden = touchControls || this.closed.length === 0;
    const places = new Intl.ListFormat(locale(), { type: 'conjunction' })
      .format(this.closed.map(place => t(`onboarding.closed.${place}`)));
    const note = places ? t('onboarding.night', { places }) : '';
    if (this.night.textContent !== note) this.night.textContent = note;
  }
}
