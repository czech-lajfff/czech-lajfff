import type { SummerSurface } from '../city/summerExposure';
import { HeroHelp } from './heroHelp';
import { formatKc } from '../core/util';
import type { Bindings } from '../settings/bindings';
import { helpKeys } from './keyLabels';
import { t, fmtNum, fmtPct, fmtDate, getLanguage, onLanguageChange } from '../i18n';
import type { WantedState } from '../law/wanted';
import type { IncidentRole } from '../law/wanted';

import type { RoadMissions } from '../missions/RoadMissions';
import { dialogChoice } from './viewLogic';
import { iconizeDom, iconSvg, setIconText } from './icons';
import { HudGlance, wantedNews, type HudMode } from './hudGlance';
import { escapeHtml, NoticeLog } from './phoneHome';
import { NoticeQueue, noticeTime, type QueuedNotice, readingTime } from './noticeQueue';
import { TouchNotices, tallNotice, updateNoticeOverflow } from './touchNotices';

export interface PoliceControlButton {
  id: string;
  label: string;
  shortcut?: string;
  disabled?: boolean;
  pressed?: boolean;
  secondary?: boolean;
}

export interface PoliceControlPanel {
  title: string;
  status: string;
  detail: string;
  hint: string;
  buttons: readonly PoliceControlButton[];
  action: (id: string) => void;
}

const $ = (id: string) => document.getElementById(id)!;

export interface BasketballHudPanel {
  readonly title: string;
  readonly score: string;
  readonly possession: string;
  readonly controls: string;
  readonly powerLabel: string;
  readonly charge: number;
  readonly charging: boolean;
  readonly canShoot: boolean;
  readonly aiming: boolean;
}

/** Jízda MHD na HUD: číslo a barva linky, směr, příští zastávka a pár dalších. */
export interface HudRide { line: string; color: string; text: string; to: string; stop: string; standing: boolean; stops: string[] }

/** HUD (DOM overlay): čas, peníze, jízdenka, mise, rychlost, interakční výzva, notifikace, dialogy. */
export class HUD {
  private el = $('hud');
  private wantedEl = $('hud-wanted');
  private wantedLabel = $('hud-wanted-label');
  private wantedLevel = $('hud-wanted-level');
  private wantedMarks = $('hud-wanted-marks');
  /** tečky stupně mezi údaji, když na malém telefonu panel pátrání ustoupí oznámení */
  private wantedMini = $('hud-wanted-mini');
  private wantedStatus = $('hud-wanted-state');
  private wantedSnapshot: WantedState | null = null;
  private wantedStamp = '';
  private wantedHeld = false;
  private wantedTold: { level: number; watched: boolean } | null = null;
  private wantedTimer = 0;
  private fight = $('hud-fight');
  private fightLabel = $('hud-fight-label');
  private fightRole = $('hud-fight-role');
  private fightEnduranceLabel = $('hud-fight-endurance-label');
  private fightEndurance = $('hud-fight-endurance') as HTMLMeterElement;
  private fightStatus = $('hud-fight-status');
  private fightSnapshot: { stamina: number; role: IncidentRole; down: boolean } | null = null;
  private alcohol = $('hud-alcohol');
  private alcoholRounded = -1;
  private alcoholLevel = 0;
  private alcoholLang = getLanguage();
  /** Hladina alkoholu; po vystřízlivění na jejím místě kocovina. */
  setAlcohol(level: number, hungover = false): void {
    const sober = level < .005, n = sober && hungover ? -2 : Math.round(level * 100), lang = getLanguage();
    this.alcoholLevel = n === -2 ? 1 : level;
    if (n === this.alcoholRounded && lang === this.alcoholLang) return;
    this.alcoholRounded = n;
    this.alcoholLang = lang;
    this.alcohol.textContent = n === -2 ? t('condition.hangoverLabel') : t('alcohol.label', { n: fmtNum(n / 100, 2, 2) });
  }
  private energy = $('hud-energy') as HTMLMeterElement;
  private energyRow = $('hud-energy-row');
  private energyValue = $('hud-energy-value');
  private energyLevel = -1;
  private energyLang = getLanguage();
  setEnergy(level: number): void {
    const n = Math.round(level);
    const lang = getLanguage();
    if (this.energyLevel === n && this.energyLang === lang) return;
    this.energyLevel = this.energy.value = n;
    this.energyLang = lang;
    this.energyValue.textContent = fmtPct(n / 100);
    this.energyRow.classList.toggle('low', n <= 35);
  }
  private alertness = $('hud-alertness');
  private alertnessMeter = $('hud-alertness-meter') as HTMLMeterElement;
  private alertnessValue = $('hud-alertness-value');
  private alertnessLevel = -1;
  private alertnessLang = getLanguage();
  setAlertness(level: number): void {
    const n = Math.round(Math.max(0, Math.min(1, level)) * 100);
    const lang = getLanguage();
    if (n === this.alertnessLevel && lang === this.alertnessLang) return;
    this.alertnessLevel = n;
    this.alertnessLang = lang;
    this.alertness.hidden = n === 0;
    this.alertnessMeter.value = n;
    this.alertnessValue.textContent = fmtPct(n / 100);
    this.alertness.title = t('energy.alertnessNote');
    this.alertnessMeter.setAttribute('aria-valuetext', `${t('energy.alertness')}: ${fmtPct(n / 100)}`);
  }

  /** Zadrženého už nikdo nehledá: ukazatel pozornosti je po dobu zadržení a vězení skrytý. */
  holdWanted(held: boolean): void {
    if (held === this.wantedHeld) return;
    this.wantedHeld = held;
    if (this.wantedSnapshot) this.setWanted(this.wantedSnapshot);
  }

  /** Four-step pursuit indicator; its level is game alert pressure, not a legal status. */
  setWanted(state: WantedState): void {
    this.wantedSnapshot = state;
    const lang = getLanguage();
    const stamp = `${state.level}:${state.watched}:${lang}:${this.wantedHeld}`;
    if (stamp === this.wantedStamp) return;
    this.wantedStamp = stamp;
    this.wantedEl.hidden = this.wantedMini.hidden = state.level === 0 || this.wantedHeld;
    this.wantedEl.dataset.level = String(state.level);
    if (!state.level || this.wantedHeld) { clearTimeout(this.wantedTimer); this.wantedTold = null; return; }
    const label = t('law.alert.label');
    const level = t('law.alert.level', { level: state.level });
    const status = t(state.watched ? 'law.alert.watched' : 'law.alert.lost');
    this.wantedLabel.textContent = label;
    this.wantedLevel.textContent = level;
    this.wantedMini.textContent = this.wantedMarks.textContent = '●'.repeat(state.level) + '○'.repeat(4 - state.level);
    this.wantedStatus.textContent = status;
    this.wantedEl.setAttribute('aria-label', `${label}. ${level}. ${status}`);
    this.wantedMini.setAttribute('aria-label', `${label}. ${level}. ${status}`);
    this.tellWanted();
  }

  /** Na úzkém telefonu zbývají z panelu tečky (hud.css), změnu tam řekne krátké oznámení; pohled chodců kolísá, proto až když chvíli trvá. */
  private tellWanted(wait = 0): void {
    clearTimeout(this.wantedTimer);
    const state = this.wantedSnapshot, news = state && wantedNews(this.wantedTold, state);
    if (!news) return;
    const { level, watched } = state;
    this.wantedTimer = window.setTimeout(() => {
      if (!this.wantedMini.getClientRects().length) {
        // panel stačí sám; když není vidět ani on, HUD je schovaný a změna se ohlásí po návratu
        if (!this.wantedEl.getClientRects().length) this.tellWanted(1500);
        return;
      }
      this.wantedTold = { level, watched };
      const status = t(watched ? 'law.alert.watched' : 'law.alert.lost');
      this.notify(news === 'level' ? `${t('law.alert.label')}: ${t('law.alert.level', { level })}. ${status}` : status, 'info', 2600, 'urgent');
    }, news === 'level' ? wait : 1500);
  }

  /** Compact, non-lethal 1-v-1 status; stamina is not an injury or health value. */
  setFight(state: { stamina: number; role: IncidentRole; down: boolean } | null): void {
    this.fightSnapshot = state;
    this.renderFight();
  }

  private renderFight(): void {
    const f = this.fightSnapshot;
    this.fight.hidden = !f;
    if (!f) return;
    const label = t('law.fight.title');
    const role = t(`law.fight.role.${f.role}`);
    const status = t(f.down ? 'law.fight.down' : 'law.fight.opponent');
    this.fightLabel.textContent = label;
    this.fightRole.textContent = role;
    this.fightEnduranceLabel.textContent = t('law.fight.opponent');
    this.fightEndurance.value = Math.max(0, Math.min(1, f.stamina));
    this.fightStatus.textContent = f.down ? status : '';
    this.fight.setAttribute('aria-label', `${label}. ${role}. ${status}`);
  }

  private clock = $('hud-clock');
  private date = $('hud-date');
  private weather = $('hud-weather');
  private summerSurface = $('hud-summer-surface');
  private summerSurfaceKind: SummerSurface | null = null;
  private summerSurfaceLang = getLanguage();
  private money = $('hud-money');
  private ticket = $('hud-ticket');
  private mission = $('hud-mission');
  private missionGoal = false;
  private running = $('hud-run');
  private runningFull = this.running.querySelector('.run-full')!;
  private runningCompact = this.running.querySelector('.run-compact')!;
  private speedometer = $('hud-speedometer');
  private speed = $('hud-speed');
  private speedUnit = $('hud-speed-unit');
  private speedLimit = $('hud-speed-limit');
  private speedLimitValue = $('hud-speed-limit-value');
  private speedLimitLabel = $('hud-speed-limit-label');
  private speedRounded = Number.NaN;
  private limitShown: number | null = null;
  private speedLang = getLanguage();
  private prompt = $('hud-prompt');
  private policeControl = $('hud-police-control');
  private policeControlSignature = '';
  private policeControlAction: (id: string) => void = () => {};
  private exercise = $('hud-exercise');
  private exerciseText = '';
  private heroPanel: HTMLDivElement | null = null;
  private heroTitle: HTMLElement | null = null;
  private heroHelp: HTMLElement | null = null;
  private readonly heroHelpState = new HeroHelp();
  private heroMeter: HTMLProgressElement | null = null;
  private heroState: HTMLElement | null = null;
  private heroPercent = -1;
  private heroLanguage = getLanguage();
  private help = $('hud-help');
  private helpBindings: Bindings = {};

  setHelpKeys(bindings: Bindings): void {
    this.helpBindings = bindings;
    const items = t('hud.help', helpKeys(bindings)).split(' · ');
    this.help.replaceChildren(...items.map(label => {
      const item = document.createElement('span');
      item.textContent = label;
      return item;
    }));
  }
  private moneyValue = 0;
  private missionText = '';
  private glanceState = new HudGlance();
  private placeEl = $('hud-place');
  private placeName: string | null = null;
  private rideEl = $('hud-ride');
  private rideLine = $('hud-ride-line');
  private rideTo = $('hud-ride-to');
  private rideNext = $('hud-ride-next');
  private rideStops = $('hud-ride-stops');
  private rideStamp = '';
  private notifyBox = $('hud-notify');
  private touchNotices = new TouchNotices(this.notifyBox);
  private dialogEl = $('dialog');
  private lastPrompt = '';
  private dialogOpener: HTMLElement | null = null;
  private dialogOnClose: ((dismissed: boolean) => void) | null = null;
  private basketballEl = document.createElement('section');
  private basketballTitle = document.createElement('strong');
  private basketballScore = document.createElement('div');
  private basketballPossession = document.createElement('div');
  private basketballControls = document.createElement('small');
  private basketballPower = document.createElement('progress');
  private basketballPowerLabel = document.createElement('span');
  private basketballCharge = -1;
  dialogOpen = false;
  onDialogChange: ((open: boolean) => void) | null = null;

  constructor() {
    this.basketballEl.id = 'hud-basketball';
    this.basketballEl.hidden = true;
    this.basketballEl.setAttribute('role', 'status');
    this.basketballEl.setAttribute('aria-live', 'polite');
    this.basketballEl.append(this.basketballTitle, this.basketballScore, this.basketballPossession,
      this.basketballPowerLabel, this.basketballPower, this.basketballControls);
    this.el.appendChild(this.basketballEl);
    onLanguageChange.push(() => {
      // I klíč pro sloučení opakované zprávy musí odpovídat novému jazyku.
      const visible = [...this.shownNotices.values()];
      this.shownNotices.clear();
      for (const shown of visible) {
        const text = shown.notice.text;
        if (this.shownNotices.has(text)) { shown.el.remove(); continue; }
        setIconText(shown.el.lastElementChild as HTMLElement, text);
        this.shownNotices.set(text, shown);
      }
      this.setHelpKeys(this.helpBindings);
      this.wantedStamp = '';
      if (this.wantedSnapshot) this.setWanted(this.wantedSnapshot);
      this.renderFight();
      this.moneySum = 0; this.moneyChange.hidden = true;
    });
  }

  show(): void { this.el.classList.remove('hidden'); }

  /** rozhraní je skryté (před vstupem do města, při natáčení) */
  get concealed(): boolean { return this.el.classList.contains('hidden'); }

  /** podoba HUD podle situace; rozložení řeší hud.css */
  setMode(mode: HudMode): void {
    if (this.el.dataset.mode !== mode) this.el.dataset.mode = mode;
    // Uvnitř se venkovní vzdálenost neobnovuje. Úkoly v místnosti mají vlastní text.
    if (mode === 'indoor' && this.missionGoal) this.setMission('');
  }

  /** Ukáže jen údaje, které hráč právě potřebuje. DOM se mění jen při změně viditelnosti. */
  glance(i: { now: number; mode: HudMode; all: boolean; ticket: number | null }): void {
    const v = this.glanceState.update({ ...i, money: this.moneyValue, energy: this.energyLevel, alcohol: this.alcoholLevel, date: this.date.textContent ?? '' });
    for (const [el, on] of [[this.money, v.money], [this.energyRow, v.energy], [this.ticket, v.ticket],
      [this.alcohol, v.alcohol], [this.date, v.date], [this.help, v.help]] as const) if (el.hidden === on) el.hidden = !on;
  }

  setCruise(on: boolean): void { if (this.el.hasAttribute('data-cruise') !== on) this.el.toggleAttribute('data-cruise', on); }

  /** Uliční tabulka nové ulice; vlastní jméno, nepřekládá se. */
  setPlace(name: string | null): void {
    if (name === this.placeName) return;
    this.placeName = name;
    if (name && document.body.classList.contains('touch')) {
      this.placeEl.textContent = name.replace(/náměstí/iu, word => word.slice(0, 3) + '.');
      this.placeEl.setAttribute('role', 'status');
      this.placeEl.setAttribute('aria-label', name);
    } else if (name) this.placeEl.textContent = name;
    this.placeEl.hidden = !name;
  }

  setRide(ride: HudRide | null): void {
    const stamp = ride ? JSON.stringify([ride, getLanguage()]) : '';
    if (stamp === this.rideStamp) return;
    this.rideStamp = stamp;
    this.rideEl.hidden = !ride;
    if (!ride) return;
    this.rideLine.textContent = ride.line;
    this.rideLine.style.setProperty('--line-color', ride.color);
    this.rideLine.style.setProperty('--line-text', ride.text);
    this.rideTo.textContent = ride.to;
    this.rideNext.textContent = t(ride.standing ? 'hud.ride.at' : 'hud.ride.next', { stop: ride.stop });
    this.rideStops.replaceChildren(...ride.stops.map(name => { const li = document.createElement('li'); li.textContent = name; return li; }));
    this.rideStops.hidden = !ride.stops.length;
  }

  /** datum na zamčené obrazovce telefonu */
  get dateText(): string { return this.date.textContent ?? ''; }
  setClock(time: string, date: Date): void {
    this.clock.textContent = time;
    this.date.textContent = `${fmtDate(date, { weekday: 'long', day: 'numeric', month: 'long' })} · ${t('hud.city')}`;
  }
  /** ikona počasí a teplota u času */
  private weatherIcon = '';
  private weatherTemp = NaN;
  setWeather(icon: string, label: string, temp: number): void {
    if (this.weather.title !== label) this.weather.title = label;
    if (icon === this.weatherIcon && temp === this.weatherTemp) return;
    this.weatherIcon = icon;
    this.weatherTemp = temp;
    setIconText(this.weather, `${icon} ${temp} °C`);
  }
  setSummerSurface(kind: SummerSurface | null): void {
    const lang = getLanguage();
    if (kind === this.summerSurfaceKind && lang === this.summerSurfaceLang) return;
    this.summerSurfaceKind = kind;
    this.summerSurfaceLang = lang;
    this.summerSurface.hidden = kind === null;
    this.summerSurface.textContent = kind === null ? '' : t(`summerSurface.${kind}`);
  }
  setMoney(n: number): void {
    const text = formatKc(n), delta = n - this.moneyValue;
    if (this.moneyKnown && delta) this.showMoneyChange(delta);
    this.moneyKnown = true;
    this.moneyValue = n;
    if (this.money.textContent !== text) this.money.textContent = text;
    this.money.classList.toggle('debt', n < 0);
  }
  private moneyKnown = false;
  private moneyChange = document.createElement('small');
  private moneySum = 0;
  private moneyTimer = 0;
  /** Odměna či platba na 4 s vedle zůstatku; rychle po sobě jdoucí změny se sečtou. Zprávu pro čtečky dává oznámení. */
  private showMoneyChange(delta: number): void {
    if (!this.moneyChange.id) {
      this.moneyChange.id = 'hud-money-change';
      this.moneyChange.setAttribute('aria-hidden', 'true');
      this.money.before(this.moneyChange);
    }
    this.moneySum += delta;
    this.moneyChange.hidden = this.moneySum === 0;
    this.moneyChange.textContent = (this.moneySum > 0 ? '+' : '') + formatKc(this.moneySum);
    this.moneyChange.classList.toggle('gain', this.moneySum > 0);
    clearTimeout(this.moneyTimer);
    this.moneyTimer = window.setTimeout(() => { this.moneySum = 0; this.moneyChange.hidden = true; }, 4000);
  }
  setTicket(s: string): void { setIconText(this.ticket, s); }
  private orderTitle = document.createElement('strong');
  private orderStep = document.createElement('div');
  private orderDetails = document.createElement('small');
  private orderHold = document.createElement('progress');

  setOrder(panel: Exclude<ReturnType<RoadMissions['panel']>, string | null>): void {
    this.missionGoal = false;
    if (this.orderTitle.parentNode !== this.mission)
      this.mission.replaceChildren(this.orderTitle, this.orderStep, this.orderDetails, this.orderHold);
    const hold = panel.hold === null ? '' : t('mission.hold', { key: panel.holdKey, pct: panel.hold });
    for (const [el, text] of [[this.orderTitle, panel.title], [this.orderStep, panel.step],
      [this.orderDetails, hold ? panel.details + ' · ' + hold : panel.details]] as const) if (el.textContent !== text) el.textContent = text;
    if (this.orderHold.hidden !== (panel.hold === null)) this.orderHold.hidden = panel.hold === null;
    if (panel.hold !== null && (this.orderHold.value !== panel.hold || this.orderHold.getAttribute('aria-label') !== hold)) {
      this.orderHold.max = 100;
      this.orderHold.value = panel.hold;
      this.orderHold.setAttribute('aria-label', hold);
    }
  }

  /** `goal`: jen vzdálenost k bodu na mapě, žádná rozdělaná činnost */
  setMission(s: string, goal = false): void {
    this.missionGoal = goal;
    if (this.orderTitle.parentNode !== this.mission && this.missionText === s) return;
    this.missionText = s;
    setIconText(this.mission, s);
  }
  /** Hráč něco dělá a HUD to ukazuje: mise, směna, závod, sport, pátrání nebo potyčka. Nová činnost se stavem v HUD sem patří sama. */
  get activity(): boolean {
    return (!this.missionGoal && this.mission.childNodes.length > 0) || !this.policeControl.classList.contains('hidden')
      || [this.running, this.exercise, this.wantedEl, this.fight, this.basketballEl, $('hud-sport')].some(el => !el.hidden);
  }
  setRunning(panel: { full: string; compact: string } | null): void {
    const starting = this.running.hidden && panel !== null;
    if (this.running.hidden !== (panel === null)) this.running.hidden = panel === null;
    if (panel && this.runningFull.textContent !== panel.full) this.runningFull.textContent = panel.full;
    if (panel && this.runningCompact.textContent !== panel.compact) this.runningCompact.textContent = panel.compact;
    if (starting) this.running.scrollTop = 0;
  }
  setSpeed(kmh: number | null, limit: number | null = null): void {
    const lang = getLanguage();
    if (lang !== this.speedLang) {
      this.speedUnit.textContent = t('hud.speedUnit');
      this.speedLimitLabel.textContent = t('hud.speedLimit');
    }
    if (kmh === null) {
      // volá se každý snímek: třídy se zapisují, jen když se opravdu mění
      if (!this.speedometer.classList.contains('hidden')) this.speedometer.classList.add('hidden');
      if (!this.speedLimit.classList.contains('hidden')) this.speedLimit.classList.add('hidden');
      this.speedRounded = Number.NaN;
      this.limitShown = null;
      this.speedLang = lang;
      return;
    }
    const rounded = Math.round(kmh);
    this.speedometer.classList.remove('hidden');
    if (rounded !== this.speedRounded || lang !== this.speedLang) this.speed.textContent = fmtNum(rounded);
    const shownLimit = limit !== null && Number.isFinite(limit) && limit > 0 ? limit : null;
    this.speedLimit.classList.toggle('hidden', shownLimit === null);
    if (shownLimit !== null && (shownLimit !== this.limitShown || lang !== this.speedLang)) {
      const formatted = fmtNum(shownLimit);
      this.speedLimitValue.textContent = formatted;
      this.speedLimitLabel.textContent = t('hud.speedLimit');
      this.speedLimit.setAttribute('aria-label', t('hud.speedLimitAria', { limit: formatted }));
    }
    this.speedRounded = rounded;
    this.limitShown = shownLimit;
    this.speedLang = lang;
  }
  setCameraMode(on: boolean): void { this.el.classList.toggle('camera', on); }

  /** Panel utkání vzniká jen během hry; veškerý jeho text dodává lokalizovaná sportovní vrstva. */
  setBasketball(panel: BasketballHudPanel | null): void {
    if (!panel) {
      if (this.basketballEl.hidden) return;
      this.basketballEl.hidden = true;
      this.el.classList.remove('basketball-active', 'basketball-aim');
      this.basketballCharge = -1;
      return;
    }
    this.basketballEl.hidden = false;
    this.el.classList.add('basketball-active');
    this.el.classList.toggle('basketball-aim', panel.aiming);
    const text = (el: HTMLElement, value: string) => { if (el.textContent !== value) el.textContent = value; };
    text(this.basketballTitle, panel.title);
    text(this.basketballScore, panel.score);
    text(this.basketballPossession, panel.possession);
    text(this.basketballControls, panel.controls);
    text(this.basketballPowerLabel, panel.powerLabel);
    this.basketballPower.hidden = !panel.charging;
    this.basketballPowerLabel.hidden = !panel.charging;
    this.basketballPower.max = 100;
    this.basketballPower.setAttribute('aria-label', panel.powerLabel);
    const charge = Math.round(Math.max(0, Math.min(1, panel.charge)) * 100);
    if (charge !== this.basketballCharge) { this.basketballPower.value = charge; this.basketballCharge = charge; }
    this.basketballEl.classList.toggle('can-shoot', panel.canShoot);
  }

  /** nabídka na E a F; `note` = text, podle kterého se mezi nimi rozhoduje, stojí přímo nad ní */
  setPrompt(text: string | null, note: string | null = null): void {
    if (note) text = `<div class="prompt-note">${escapeHtml(note)}</div>${text ?? ''}`;
    if ((text ?? '') === this.lastPrompt) return;
    this.lastPrompt = text ?? '';
    if (!text) { this.prompt.classList.remove('show'); return; }
    this.prompt.innerHTML = text;
    iconizeDom(this.prompt);
    this.prompt.classList.add('show');
  }

  /** Ovládací panel služby policisty; jeho tlačítka fungují myší i dotykem. */
  setPoliceControlPanel(panel: PoliceControlPanel | null): void {
    if (!panel) {
      this.policeControl.hidden = true;
      this.policeControl.classList.add('hidden');
      this.policeControl.replaceChildren();
      this.policeControlSignature = '';
      this.policeControlAction = () => {};
      return;
    }
    this.policeControl.hidden = false;
    this.policeControl.classList.remove('hidden');
    this.policeControlAction = panel.action;
    // Průběžné údaje se mění každou sekundu: přepíše se jen jejich text, aby tlačítka neztratila rozdělaný klik ani fokus.
    const signature = JSON.stringify([panel.title, panel.status, panel.hint, panel.buttons]);
    if (signature === this.policeControlSignature) {
      const detail = this.policeControl.querySelector('.police-control-detail');
      if (detail && detail.textContent !== panel.detail) detail.textContent = panel.detail;
      return;
    }
    const focused = (document.activeElement as HTMLElement | null)?.dataset?.controlCommand;
    this.policeControlSignature = signature;
    const title = document.createElement('strong'); title.className = 'police-control-title'; title.textContent = panel.title;
    const status = document.createElement('div'); status.className = 'police-control-status'; status.setAttribute('role', 'status'); status.textContent = panel.status;
    const detail = document.createElement('div'); detail.className = 'police-control-detail'; detail.textContent = panel.detail;
    const hint = document.createElement('small'); hint.className = 'police-control-hint'; hint.textContent = panel.hint;
    const buttons = document.createElement('div'); buttons.className = 'police-control-buttons';
    for (const item of panel.buttons) {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.controlCommand = item.id;
      button.disabled = !!item.disabled;
      button.className = item.secondary ? 'secondary' : '';
      button.setAttribute('aria-pressed', String(!!item.pressed));
      if (item.shortcut) button.setAttribute('aria-keyshortcuts', item.shortcut);
      button.textContent = item.shortcut ? `${item.shortcut} · ${item.label}` : item.label;
      button.onclick = () => this.policeControlAction(item.id);
      buttons.appendChild(button);
    }
    this.policeControl.replaceChildren(title, status, detail, hint, buttons);
    if (focused) this.policeControl.querySelector<HTMLButtonElement>(`[data-control-command="${focused}"]`)?.focus();
  }

  /** Průběh cvičení nebo úklidu; `inPlace` = pohyb je zamčený, nápověda kláves pohybu se skryje. */
  setExercise(text: string | null, inPlace = false): void {
    const next = text ?? '';
    this.exercise.classList.toggle('in-place', inPlace);
    if (next === this.exerciseText) return;
    this.exerciseText = next;
    this.exercise.textContent = next;
    this.exercise.hidden = !next;
  }

  /** Ovládání ukázky Péráka a nabití pružin, bez zápisu do telefonu ani herního savu. */
  setHeroTrial(active: boolean, charge = 0, gliding = false): void {
    if (!active) {
      this.heroPanel?.classList.add('hidden');
      return;
    }
    if (!this.heroPanel) {
      const panel = document.createElement('div');
      panel.className = 'hero-hud';
      panel.setAttribute('aria-label', t('hero.hud.title'));
      const title = document.createElement('strong');
      title.textContent = t('hero.hud.title');
      const state = document.createElement('div');
      state.setAttribute('aria-live', 'polite');
      const meter = document.createElement('progress');
      meter.max = 100;
      meter.value = 0;
      meter.setAttribute('aria-label', t('hero.hud.chargeLabel'));
      const help = document.createElement('p');
      help.textContent = t('hero.hud.controls');
      panel.append(title, state, meter, help);
      this.heroPanel = panel;
      this.heroTitle = title;
      this.heroHelp = help;
      this.heroState = state;
      this.heroMeter = meter;
      // klepnutí na panel: leží pod dotykovou vrstvou páčky, takže se pozná podle polohy a nic jí nebere
      window.addEventListener('pointerdown', (e) => {
        const r = panel.getBoundingClientRect();
        if (r.width && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) this.heroHelpState.reveal(performance.now());
      }, { capture: true });
      this.el.append(panel);
    } else {
      const shown = this.heroHelpState.update(performance.now(), Math.round(charge * 100), gliding);
      this.heroPanel.classList.toggle('help-off', !shown);
    }
    this.heroPanel.classList.remove('hidden');
    const language = getLanguage();
    if (language !== this.heroLanguage) {
      this.heroLanguage = language;
      this.heroTitle!.textContent = t('hero.hud.title');
      this.heroHelp!.textContent = t('hero.hud.controls');
      this.heroPanel.setAttribute('aria-label', t('hero.hud.title'));
      this.heroMeter!.setAttribute('aria-label', t('hero.hud.chargeLabel'));
    }
    const percent = Math.round(Math.max(0, Math.min(1, charge)) * 100);
    if (percent !== this.heroPercent) {
      this.heroPercent = percent;
      this.heroMeter!.value = percent;
    }
    const aria = t('hero.hud.chargeValue', { percent });
    if (this.heroMeter!.getAttribute('aria-valuetext') !== aria) this.heroMeter!.setAttribute('aria-valuetext', aria);
    const status = t(gliding ? 'hero.hud.glide' : percent > 0 ? 'hero.hud.charging' : 'hero.hud.ready', { percent });
    if (this.heroState!.textContent !== status) this.heroState!.textContent = status;
  }

  /** historie oznámení pro telefon */
  readonly notices = new NoticeLog();
  notify(text: string, kind: QueuedNotice['kind'] = 'info', ms = 3500, source?: QueuedNotice['source']): void {
    this.notices.add(text, kind, this.clock.textContent ?? '');
    // Stav okolí má vlastní trvalý panel s akcemi; v telefonu zůstane v historii.
    if (source === 'stream-trouble') return;
    const shown = this.shownNotices.get(text);
    if (shown?.el.isConnected) {
      const now = performance.now();
      shown.ms = this.phone.matches ? readingTime({ text, ms }) : ms;
      shown.until = now + shown.ms;
      shown.checked = now;
      return;
    }
    const entry = this.notices.list[0];
    this.noticeQueue.add({ get text() { return entry.text; }, kind, ms, source });
    this.pumpNotices();
  }

  /** Zruší zastaralou radu i při čekání ve frontě. Historie telefonu zůstane. */
  dismissNotice(text: string): void {
    this.noticeQueue.remove(text);
    this.shownNotices.get(text)?.el.remove();
    this.pumpNotices();
  }

  /** Jako `dismissNotice`, ale pro všechny rady jednoho druhu (např. k vozidlu, ze kterého hráč vystoupil). */
  dismissSource(source: NonNullable<QueuedNotice['source']>): void {
    this.noticeQueue.removeSource(source);
    for (const [text, shown] of this.shownNotices) {
      if (shown.notice.source !== source) continue;
      shown.el.remove();
      this.shownNotices.delete(text);
    }
    this.pumpNotices();
  }

  private streamLoading = false;

  /** Stav okolí má přednost před sezónní pozvánkou. Pozvánka zůstane v historii i ve frontě. */
  setStreamLoading(loading: boolean): void {
    if (loading === this.streamLoading) return;
    this.streamLoading = loading;
    if (loading) for (const [text, shown] of this.shownNotices) {
      if (shown.notice.source !== 'seasonal-invite') continue;
      if (shown.until > performance.now()) this.noticeQueue.add(shown.notice);
      shown.el.remove();
      this.shownNotices.delete(text);
    }
    this.pumpNotices();
  }

  private readonly noticeQueue = new NoticeQueue();
  private readonly noticeReadingUntil = new WeakMap<HTMLElement, number>();
  private readonly shownNotices = new Map<string, {
    el: HTMLElement; since: number; until: number; ms: number; checked: number; waitingForSpace: boolean; notice: QueuedNotice;
  }>();
  private noticeTimer = 0;
  /** výška volného místa a první oznámení, vedle kterého se druhé nevešlo */
  private noNoticeRoom = '';
  /** Telefon: místo je jen na jedno oznámení, další počkají. Stejná mez jako v hud.css. */
  private readonly phone = matchMedia('(max-width: 600px), (max-height: 500px)');
  /** Uklidí doběhlá oznámení a na volné místo pustí další z fronty; časovač běží, jen dokud je co hlídat. */
  private pumpNotices(): void {
    const now = performance.now();
    const compact = this.phone.matches && document.body.classList.contains('touch');
    // malé okno: oznámení stojí ve volném místě mezi panely, i s klávesnicí
    const placed = this.phone.matches;
    const noSpace = placed && this.notifyBox.hasAttribute('data-touch-unplaced');
    for (const [text, shown] of this.shownNotices) {
      if (shown.waitingForSpace || noSpace) {
        const hiddenFor = now - shown.checked;
        shown.since += hiddenFor;
        shown.until += hiddenFor;
      }
      shown.waitingForSpace = noSpace;
      shown.checked = now;
      const end = this.noticeQueue.hasReady(this.streamLoading)
        ? Math.min(shown.until, shown.since + noticeTime({ text: shown.notice.text, ms: shown.ms }, true)) : shown.until;
      const readingUntil = compact ? this.noticeReadingUntil.get(shown.el) ?? 0 : 0;
      if (shown.el.isConnected && now < Math.max(end, readingUntil)) continue;
      shown.el.remove();
      this.shownNotices.delete(text);
    }
    // S klávesnicí jsou dvě jen tam, kde se obě vejdou celé. Počet řídí fronta: schované ani oříznuté oznámení by dál stárlo.
    const box = this.notifyBox;
    const height = placed && !compact ? box.style.getPropertyValue('--notice-height') : '';
    const overflows = () => placed && box.scrollHeight > box.clientHeight + 1;
    const room = () => `${height} ${this.shownNotices.keys().next().value}`;
    // dvě jen tehdy, když jsou obě celá a krátká: delší se ukáže samo
    const tall = () => [...this.shownNotices.values()].some(shown => tallNotice(shown.el));
    const one = compact || placed && (!height || room() === this.noNoticeRoom || this.shownNotices.size > 1 && (overflows() || tall())
      // nízké okno v letadle nebo úzké s hláškou o načítání
      || box.parentElement?.dataset.mode === 'flight' && innerHeight <= 700 || this.streamLoading && innerWidth <= 400);
    if (one && this.shownNotices.size > 1) {
      for (const [text, shown] of [...this.shownNotices].slice(1).reverse()) {
        this.noticeQueue.add(shown.notice, true);
        shown.el.remove();
        this.shownNotices.delete(text);
      }
    }
    const most = one ? 1 : undefined;
    for (let next = this.noticeQueue.next(this.shownNotices.size, most, this.streamLoading); next; next = this.noticeQueue.next(this.shownNotices.size, most, this.streamLoading)) {
      // Čekající zpráva se po překladu může shodovat s už viditelnou.
      const text = next.text;
      const shown = this.shownNotices.get(text);
      const ms = placed ? readingTime(next) : next.ms;
      if (shown) { shown.until = Math.max(shown.until, now + ms); continue; }
      const el = this.noticeElement(next);
      this.notifyBox.append(el);
      if (this.shownNotices.size && !compact && placed && (tallNotice(el) || tall()) || this.shownNotices.size && overflows()) {
        el.remove();
        this.noticeQueue.add(next, true);
        this.noNoticeRoom = room();
        break;
      }
      this.shownNotices.set(text, {
        el, since: now, until: now + ms, ms, checked: now,
        waitingForSpace: placed && next.source !== 'car-controls', notice: next,
      });
    }
    this.touchNotices.update(placed);
    if (this.shownNotices.size && !this.noticeTimer) {
      this.noticeTimer = window.setInterval(() => this.pumpNotices(), 200);
    } else if (!this.shownNotices.size && this.noticeTimer) {
      clearInterval(this.noticeTimer);
      this.noticeTimer = 0;
    }
  }

  private noticeElement({ text, kind, source }: QueuedNotice): HTMLElement {
    const d = document.createElement('div');
    d.className = 'notify ' + kind;
    if (source) d.dataset.source = source;
    const body = document.createElement('span');
    setIconText(body, text);
    const reading = () => {
      if (body.hasAttribute('data-scrollable')) this.noticeReadingUntil.set(d, performance.now() + 4000);
    };
    body.addEventListener('pointerdown', () => {
      if (!body.hasAttribute('data-scrollable')) return;
      reading();
      body.focus({ preventScroll: true });
    });
    body.addEventListener('scroll', () => {
      if (!body.hasAttribute('data-scrollable')) return;
      reading();
      updateNoticeOverflow(body);
    }, { passive: true });
    body.addEventListener('keydown', event => {
      if (!body.hasAttribute('data-scrollable')) return;
      if (event.key === 'Escape') {
        event.stopPropagation();
        body.blur();
      } else if (['Tab', 'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(event.key)) {
        // Herní vstup by zablokoval nativní posun i odchod klávesou Tab.
        event.stopPropagation();
        reading();
      }
    });
    // Vlastní ikona zprávy má přednost před obecnou značkou úspěchu a problému.
    if (kind !== 'info' && !body.querySelector('.ico')) d.innerHTML = iconSvg(kind === 'good' ? 'check' : 'alert');
    d.append(body);
    return d;
  }

  /** modální dialog s volbami; `onClose(true)` = Esc, `onClose(false)` = tlačítko/volba */
  dialog(title: string, html: string, options: { label: string; action: () => void; secondary?: boolean }[], onClose?: (dismissed: boolean) => void): void {
    if (!this.dialogOpen) {
      this.dialogOpener = document.activeElement as HTMLElement | null;
      this.dialogOnClose = onClose ?? null;
    } else if (onClose) this.dialogOnClose = onClose;
    this.dialogEl.innerHTML = `<h2 id="dialog-heading">${title}</h2><div>${html}</div><div class="opts"></div>`;
    iconizeDom(this.dialogEl);
    const opts = this.dialogEl.querySelector('.opts')!;
    const closeOption = { label: t('hud.close'), action: () => {}, secondary: true };
    const all = [...options, closeOption];
    all.forEach((o, i) => {
      const b = document.createElement('button');
      if (i < 9 && i < all.length - 1) {
        const key = document.createElement('span');
        key.className = 'opt-key';
        key.textContent = `${i + 1}. `;
        b.append(key);
      }
      const label = document.createElement('span');
      setIconText(label, o.label);
      b.append(label);
      if (o.secondary) b.className = 'secondary';
      b.onclick = () => {
        this.closeDialog(false);
        if (o !== closeOption) o.action();
      };
      opts.appendChild(b);
    });
    const scroll = document.createElement('div');
    scroll.className = 'dialog-scroll';
    while (this.dialogEl.children[1]) scroll.appendChild(this.dialogEl.children[1]);
    this.dialogEl.appendChild(scroll);
    this.dialogEl.classList.remove('hidden');
    this.dialogEl.scrollTop = 0;
    const firstButton = this.dialogEl.querySelector('button')!;
    const visibleBottom = Math.min(scroll.getBoundingClientRect().bottom, this.dialogEl.getBoundingClientRect().bottom);
    if (firstButton.getBoundingClientRect().bottom > visibleBottom) {
      // Nadpis ohlásí začátek dlouhého dialogu, Tab či ovladač pak doposune k první akci.
      const heading = this.dialogEl.querySelector('h2')!;
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    } else {
      firstButton.focus({ preventScroll: true });
    }
    this.dialogOpen = true;
    this.dialogOptions = all;
    this.onDialogChange?.(true);
  }
  private dialogOptions: { action: () => void }[] = [];

  /** klávesové volby 1–9 a Esc */
  dialogKey(code: string): void {
    if (!this.dialogOpen) return;
    if (code === 'Escape') { this.closeDialog(true); return; }
    const i = dialogChoice(code, this.dialogOptions.length);
    if (i !== null) {
      const o = this.dialogOptions[i];
      this.closeDialog(false);
      if (i < this.dialogOptions.length - 1) o.action();
    }
  }

  closeDialog(dismissed = true): void {
    if (!this.dialogOpen) return;
    this.dialogEl.classList.add('hidden');
    this.dialogOpen = false;
    const onClose = this.dialogOnClose;
    this.dialogOnClose = null;
    this.dialogOpener?.focus();
    this.dialogOpener = null;
    this.onDialogChange?.(false);
    onClose?.(dismissed);
  }
}
