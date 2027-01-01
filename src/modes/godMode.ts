import './godMode.css';
import { travelMap } from './godMap';
import { GodCamera } from './godCamera';
import type { Game } from '../core/Game';
import { LANDMARKS } from '../data/landmarks';
import { toLocal } from '../geo/proj';
import { fmtDist, onLanguageChange, t } from '../i18n';
import { godSession, godSwitchHref, modeEntry, modeHref } from '../core/gameMode';
import { densityLimitForQuality, GOD_DEFAULTS, localInstants, validRate, type GodClock } from './godClock';
import { WEATHER_TYPES, type WeatherType } from '../city/weatherModel';
import { physical } from '../settings/bindings';
import { keyLabel } from '../ui/keyLabels';
import { iconSvg } from '../ui/icons';
import type { QualityChoice } from '../settings/Settings';
import { Pedestrians } from '../city/Pedestrians';
import { GodCharacters } from './GodCharacters';
import { GOD_GRAVITY, GOD_ICE_GRIP, isGodGravity, type GodGravity } from './godPhysics';
import { BODY_SPECS, type CarBody } from '../vehicles/carSpecs';
import type { VehicleKind } from '../vehicles/Vehicles';

export { godSession };

const GOD_CAR_BODIES: readonly CarBody[] = [
  'hatchback', 'estate', 'sedan', 'liftback', 'coupe', 'mpv', 'suv', 'van', 'taxi',
  'police', 'ambulance', 'fire', 'responseVan', 'wasteTruck',
];
const GOD_SPECIAL_VEHICLES: readonly VehicleKind[] = ['ebike', 'cargoBike', 'escooter', 'boat', 'paddle', 'plane'];
const GOD_GRAVITY_KEYS: readonly GodGravity[] = ['earth', 'mars', 'moon', 'zero'];
const GOD_BODY_KIND: Partial<Record<CarBody, VehicleKind>> = {
  police: 'police', ambulance: 'ambulance', fire: 'fire', responseVan: 'responseVan',
};

/** Relace je neměnná po celou životnost Game. Návrat vždy vytvoří nový svět. */
export class GodMode {
  rate = 1;
  trafficDensityPct = GOD_DEFAULTS.trafficDensity * 100;
  pedestrianDensityPct = GOD_DEFAULTS.pedestrianDensity * 100;
  greenWave: boolean = GOD_DEFAULTS.greenWave;
  transitEnabled: boolean = GOD_DEFAULTS.transitEnabled;
  readonly characters: GodCharacters;
  gravity: GodGravity = 'earth';
  slippery = false;
  camera: GodCamera | null = null;
  private panel = document.createElement('dialog');
  private badge = document.createElement('button');
  private previous: [number, number] | null = null;
  private travel: { x: number; z: number; deadline: number; returning: boolean } | null = null;
  private active = false;

  constructor(private g: Game) {
    this.characters = new GodCharacters(g);
  }

  openCamera(standalone = false): void {
    this.camera ??= new GodCamera(this.g, () => {
      this.camera?.dispose();
      this.camera = null;
      this.g.restoreSpectatorStreet();
      this.badge.focus();
    }, standalone);
  }

  switchSession(started: boolean, destination: 'title' | 'play' = 'title'): void {
    if (started && !this.g.saveBeforeSwitch()) { this.g.hud.notify(t('ui.saveFailed'), 'bad'); return; }
    if (godSession) this.characters.restore();
    const target = location.href;
    location.assign(destination === 'play'
      ? modeHref(target, modeEntry(godSession ? 'real-life' : 'god'))
      : godSwitchHref(target, !godSession));
  }

  start(clock?: GodClock): void {
    if (!godSession) return;
    this.active = true;
    // Postavy božské relace se neukládají. Před obnovením, novou hrou či návratem na titulní obrazovku
    // vraťme původní pomník ještě ve staré scéně; nová relace jej stejně vytvoří znovu.
    window.addEventListener('pagehide', () => this.characters.restore(), { once: true });
    document.addEventListener('visibilitychange', () => { this.skipElapsed = true; });
    this.g.player.godMode = true;
    if (clock) {
      this.trafficDensityPct = clock.trafficDensity * 100;
      this.pedestrianDensityPct = clock.pedestrianDensity * 100;
      this.greenWave = clock.greenWave;
      this.transitEnabled = clock.transitEnabled;
      if (clock.live) this.g.time.resumeLive(); else this.g.time.setInstant(clock.epoch);
      this.rate = clock.rate;
    }
    this.clampDensities();
    this.syncControls();
    this.gravity = clock?.gravity ?? 'earth';
    this.slippery = clock?.slippery ?? false;
    this.applyPhysics();
    this.badge.id = 'god-panel-button';
    this.relabelBadge();
    this.badge.onclick = () => this.open();
    this.panel.id = 'god-panel';
    this.panel.setAttribute('aria-labelledby', 'god-heading');
    this.panel.onkeydown = e => e.stopPropagation();
    this.panel.oncancel = e => { e.preventDefault(); if (!this.travel) this.close(); };
    this.panel.addEventListener('close', () => this.reopenWhileTravelling());
    document.body.append(this.badge, this.panel);
    onLanguageChange.push(() => {
      this.relabelBadge();
      if (this.panel.open) this.open(true);
    });
  }

  private relabelBadge(): void {
    this.badge.textContent = t('god.panel', { key: keyLabel(physical(this.g.input.bindings, 'KeyT')) });
  }

  private skipElapsed = false;

  /** Volá se po obnovení počasí ze slotu, aby scénář nepřepsalo načítání klimatického modelu. */
  restoreWeather(clock?: GodClock): void {
    if (clock?.weather) this.g.city.weather.setScenario(clock.weather, this.g.city.absHour);
  }

  calendarStep(elapsed: number): number {
    const skip = document.hidden || this.skipElapsed;
    this.skipElapsed = false;
    return skip ? 0 : elapsed * this.rate;
  }

  snapshot(): GodClock | undefined {
    if (!godSession) return;
    const weather = this.g.city.weather.scenarioType;
    return {
      epoch: this.g.time.abs * 1000,
      rate: this.rate,
      ...(this.g.time.live ? { live: true } : {}),
      ...(weather ? { weather } : {}),
      trafficDensity: this.trafficDensityPct / 100,
      pedestrianDensity: this.pedestrianDensityPct / 100,
      greenWave: this.greenWave,
      transitEnabled: this.transitEnabled,
      gravity: this.gravity,
      ...(this.slippery ? { slippery: true } : {}),
    };
  }

  /** Nastavení kvality mění pevný rozpočet, nikoli hustotu běžné relace. */
  onSettingsChanged(): void {
    if (!godSession || !this.active) return;
    this.relabelBadge();
    this.clampDensities();
    this.syncControls();
    if (this.panel.open) this.open(true);
  }

  /** Ukotví obnovenou zelenou vlnu až poté, co byl hráč položen na pozici z božského savu. */
  afterLoad(): void {
    if (!this.active) return;
    this.syncControls();
    this.g.roads.traffic.refreshGreenWaveAnchor();
  }

  private maxDensityPct(): number { return densityLimitForQuality(this.g.settings.quality as QualityChoice); }

  private clampDensities(): void {
    const max = this.maxDensityPct();
    this.trafficDensityPct = Math.max(0, Math.min(max, this.trafficDensityPct));
    this.pedestrianDensityPct = Math.max(0, Math.min(max, this.pedestrianDensityPct));
  }

  private syncControls(): void {
    const g = this.g;
    g.roads.traffic.setGodDensity(this.trafficDensityPct / 100);
    const qualityPedDensity = Math.max(0, Math.min(1, g.graphics.pedDensity));
    g.peds.density = qualityPedDensity * this.pedestrianDensityPct / 100;
    g.peds.densityLimit = Math.round(Pedestrians.MAX * qualityPedDensity);
    g.roads.traffic.setGreenWave(this.greenWave);
    g.transitSys.setEnabled(this.transitEnabled);
  }

  private applyPhysics(): void {
    const gravity = GOD_GRAVITY[this.gravity];
    this.g.player.godGravity = gravity;
    this.g.player.godSurfaceGrip = this.slippery ? GOD_ICE_GRIP : 1;
    this.g.vehicles.setGodPhysics(gravity, this.slippery);
    this.g.physics.setGodPhysics(gravity, this.slippery);
  }

  private setGravity(value: string): void {
    if (!isGodGravity(value)) return;
    this.gravity = value;
    this.applyPhysics();
  }

  private summon(value: string): void {
    let kind: VehicleKind | undefined, body: CarBody | undefined;
    if (value.startsWith('body:')) {
      const selected = value.slice(5) as CarBody;
      if (!GOD_CAR_BODIES.includes(selected)) return;
      body = selected;
      kind = GOD_BODY_KIND[selected] ?? BODY_SPECS[selected].kind;
    } else if (GOD_SPECIAL_VEHICLES.includes(value as VehicleKind)) kind = value as VehicleKind;
    if (!kind) return;
    const vehicle = this.g.vehicles.summonGodVehicle(kind, body);
    this.message(vehicle ? t('god.summoned', {
      name: vehicle.label,
      distance: fmtDist(Math.hypot(vehicle.pos.x - this.g.player.pos.x, vehicle.pos.z - this.g.player.pos.z)),
    }) : t('god.spawnFailed'));
  }

  /** Druhý Esc zavře dialog i přes preventDefault; rozběhnutý přesun by pak zůstal viset se zablokovaným vstupem. */
  private reopenWhileTravelling(): void {
    if (this.travel && !this.panel.open) this.panel.showModal();
  }

  private close(): void {
    this.panel.close();
    this.g.input.uiOpen = false;
    this.badge.focus();
  }

  open(refresh = false): void {
    const g = this.g;
    if (!refresh && (!godSession || g.paused || g.input.uiOpen || (!g.canTravel && g.transitSys.riding === null) || g.photo.cameraMode)) return;
    const prior = refresh ? {
      rate: this.panel.querySelector<HTMLInputElement>('#god-rate')?.value,
      date: this.panel.querySelector<HTMLInputElement>('#god-date')?.value,
      time: this.panel.querySelector<HTMLInputElement>('#god-time')?.value,
      second: this.panel.querySelector<HTMLInputElement>('#god-second')?.checked ?? false,
      weather: this.panel.querySelector<HTMLSelectElement>('#god-weather')?.value,
      place: this.panel.querySelector<HTMLSelectElement>('#god-place')?.value,
      message: this.panel.querySelector('output[role=status]')?.textContent ?? '',
      scrollTop: this.panel.scrollTop,
      focus: (document.activeElement as HTMLElement | null)?.id,
    } : undefined;
    if (refresh) this.panel.close();
    else {
      g.input.uiOpen = true;
      g.input.unlock();
      g.audio.stopEngine(); g.audio.stopSiren();
    }
    const touch = g.input.touchMode;
    const local = prior?.date ?? new Date((g.time.day * 86400 + g.time.seconds) * 1000).toISOString().slice(0,16);
    const dateTime = touch
      ? `<input id="god-date" aria-label="${t('god.jumpDate')}" type="date">
        <input id="god-time" aria-label="${t('god.jumpTime')}" type="time">`
      : `<input id="god-date" aria-label="${t('god.jump')}" type="datetime-local">`;
    const quality = t(({ low: 'set.q.low', medium: 'set.q.medium', high: 'set.q.high', ultra: 'set.q.ultra', custom: 'set.q.custom' } as const)[g.settings.quality]);
    const maxDensity = this.maxDensityPct();
    const heading = `<h2 id="god-heading">${t('god.title')}</h2>`;
    const close = touch
      ? `<button id="god-close" type="button" aria-label="${t('set.close')}">${iconSvg('close')}</button>`
      : `<button id="god-close" type="button">${t('set.close')}</button>`;
    this.panel.innerHTML = `${touch ? `<header class="god-panel-header">${heading}${close}</header><div class="god-panel-body">` : heading}
      <p><label>${t('god.rate')} <input id="god-rate" type="number" required list="god-rates" step="any" min="0" max="600"></label>
      <datalist id="god-rates">${[0,1,60,600].map(n => `<option value="${n}"></option>`).join('')}</datalist></p>
      <p class="god-jump-fields">${dateTime}
      <button id="god-jump">${t('god.jump')}</button></p>
      <label><input id="god-second" type="checkbox" ${prior?.second ? 'checked' : ''}>${t('god.second')}</label>
      <fieldset><legend>${t('god.weather')}</legend>
      <label for="god-weather">${t('god.weatherChoice')}</label>
      <select id="god-weather"><option value="">${t('god.weatherNatural')}</option>
      ${WEATHER_TYPES.map(type => `<option value="${type}">${t(`weather.${type}`)}</option>`).join('')}</select>
      <button id="god-weather-apply">${t('god.weatherApply')}</button>
      <small>${t('god.weatherNote')}</small></fieldset>
      <section id="god-manifestations" aria-labelledby="god-manifestations-heading">
        <h3 id="god-manifestations-heading">${t('god.characters')}</h3>
        <p>${t('god.golemHint')}</p>
        <button id="god-golem">${t(this.characters.golemActive ? 'god.golemDismiss' : 'god.golemSummon')}</button>
        <p>${t('god.statueHint')}</p>
        <button id="god-statue" ${this.characters.statueReturning ? 'disabled' : ''}>${t(this.characters.statueActive ? 'god.statueReturn' : 'god.statueSummon')}</button>
        <output id="god-character-status" aria-live="polite"></output>
      </section>
      <p><button id="god-live">${t('god.live')}</button></p>
      <section class="god-world-settings" aria-labelledby="god-world-heading">
        <h3 id="god-world-heading">${t('god.world')}</h3>
        <label class="god-density"><span>${t('god.trafficDensity')} <output id="god-traffic-value">${this.trafficDensityPct} %</output></span>
          <input id="god-traffic-density" type="range" min="0" max="${maxDensity}" step="10" value="${this.trafficDensityPct}" aria-label="${t('god.trafficDensity')}" aria-valuetext="${this.trafficDensityPct} %"></label>
        <label class="god-density"><span>${t('god.pedestrianDensity')} <output id="god-pedestrian-value">${this.pedestrianDensityPct} %</output></span>
          <input id="god-pedestrian-density" type="range" min="0" max="${maxDensity}" step="10" value="${this.pedestrianDensityPct}" aria-label="${t('god.pedestrianDensity')}" aria-valuetext="${this.pedestrianDensityPct} %"></label>
        <p class="god-limit" id="god-density-limit">${t('god.densityLimit', { quality, percent: maxDensity, cars: g.roads.traffic.maxCars, pedestrians: g.peds.densityLimit })}</p>
        <label><input id="god-green-wave" type="checkbox" ${this.greenWave ? 'checked' : ''}>${t('god.greenWave')}</label>
        <p class="god-limit">${t('god.greenWaveInfo', { speed: 50 })}</p>
        <label><input id="god-transit-enabled" type="checkbox" ${this.transitEnabled ? 'checked' : ''}>${t('god.transitEnabled')}</label>
        <p class="god-limit">${t('god.transitInfo')}</p>
      </section>
      <fieldset><legend>${t('god.physics')}</legend>
      <label>${t('god.gravity')} <select id="god-gravity">${GOD_GRAVITY_KEYS.map(value => `<option value="${value}" ${value === this.gravity ? 'selected' : ''}>${t(`god.gravity.${value}`)}</option>`).join('')}</select></label>
      <label><input id="god-slippery" type="checkbox" ${this.slippery ? 'checked' : ''}> ${t('god.slippery')}</label></fieldset>
      <fieldset><legend>${t('god.summonHeading')}</legend>
      <label>${t('god.vehicle')} <select id="god-vehicle">
        <optgroup label="${t('god.carCatalog')}">${GOD_CAR_BODIES.map(body => `<option value="body:${body}">${t(`god.body.${body}`)}</option>`).join('')}</optgroup>
        <optgroup label="${t('god.otherVehicles')}">${GOD_SPECIAL_VEHICLES.map(kind => `<option value="${kind}">${t(`veh.${kind}`)}</option>`).join('')}</optgroup>
      </select></label> <button id="god-summon">${t('god.summon')}</button></fieldset>
      <p>${t('god.map')}</p><canvas width="460" height="340" role="img" aria-label="${t('god.map')}"></canvas>
      <p><select id="god-place" aria-label="${t('god.place')}"></select> <button id="god-go">${t('god.place')}</button>
      <button id="god-back" ${this.previous ? '' : 'disabled'}>${t('god.back')}</button></p>
      <output id="god-status" role="status"></output><p><button id="god-cancel" hidden>${t('god.cancel')}</button>
      <button id="god-camera">${t('god.camera')}</button> ${touch ? '' : close}</p>
      <button id="god-leave">${t('god.leave')}</button>${touch ? '</div>' : ''}`;
    const el = (id: string) => this.panel.querySelector<HTMLInputElement>('#god-' + id)!;
    el('rate').value = prior?.rate ?? String(g.time.live ? 1 : this.rate);
    const time = touch ? this.panel.querySelector<HTMLInputElement>('#god-time') : null;
    el('date').value = prior?.date ?? (touch ? local.slice(0, 10) : local);
    if (time) time.value = prior?.time ?? local.slice(11);
    const trafficDensity = el('traffic-density'), pedestrianDensity = el('pedestrian-density');
    trafficDensity.oninput = () => {
      this.trafficDensityPct = trafficDensity.valueAsNumber;
      this.g.roads.traffic.setGodDensity(this.trafficDensityPct / 100);
      this.panel.querySelector<HTMLOutputElement>('#god-traffic-value')!.value = `${this.trafficDensityPct} %`;
      trafficDensity.setAttribute('aria-valuetext', `${this.trafficDensityPct} %`);
    };
    pedestrianDensity.oninput = () => {
      this.pedestrianDensityPct = pedestrianDensity.valueAsNumber;
      const base = Math.max(0, Math.min(1, g.graphics.pedDensity));
      g.peds.density = base * this.pedestrianDensityPct / 100;
      this.panel.querySelector<HTMLOutputElement>('#god-pedestrian-value')!.value = `${this.pedestrianDensityPct} %`;
      pedestrianDensity.setAttribute('aria-valuetext', `${this.pedestrianDensityPct} %`);
    };
    el('green-wave').onchange = () => { this.greenWave = el('green-wave').checked; g.roads.traffic.setGreenWave(this.greenWave); };
    el('transit-enabled').onchange = () => { this.transitEnabled = el('transit-enabled').checked; g.transitSys.setEnabled(this.transitEnabled); };
    el('rate').onchange = () => {
      const rate = el('rate').valueAsNumber;
      if (!validRate(rate)) { el('rate').reportValidity(); return; }
      this.rate = rate;
      if (g.time.live) g.time.setInstant(g.time.abs * 1000);
    };
    el('jump').onclick = () => {
      const date = el('date').value;
      const choices = localInstants(time ? `${date}T${time.value}` : date);
      if (!choices.length) { this.message(t('god.invalid')); return; }
      g.time.setInstant(choices[el('second').checked ? choices.length - 1 : 0]);
      g.city.weather.jumpCalendar(g.city.absHour, null);
      this.message(g.time.format());
    };
    el('weather').value = prior?.weather ?? g.city.weather.scenarioType ?? '';
    el('weather-apply').onclick = () => {
      const value = el('weather').value as WeatherType | '';
      g.city.weather.setScenario(value || null, g.city.absHour);
      if (!value) g.city.weather.jumpCalendar(g.city.absHour, g.time.live ? g.time.abs : null);
      this.message(t(value ? 'god.weatherChanged' : 'god.weatherRestored'));
    };
    el('live').onclick = () => {
      g.city.weather.setScenario(null, g.city.absHour);
      g.time.resumeLive(); g.city.weather.jumpCalendar(g.city.absHour, g.time.abs);
      this.rate = 1; el('rate').value = '1'; el('weather').value = '';
      this.message(g.time.format());
    };
    this.panel.querySelector<HTMLSelectElement>('#god-gravity')!.onchange = e => this.setGravity((e.currentTarget as HTMLSelectElement).value);
    this.panel.querySelector<HTMLInputElement>('#god-slippery')!.onchange = e => {
      this.slippery = (e.currentTarget as HTMLInputElement).checked;
      this.applyPhysics();
    };
    this.panel.querySelector<HTMLButtonElement>('#god-summon')!.onclick = () =>
      this.summon(this.panel.querySelector<HTMLSelectElement>('#god-vehicle')!.value);
    el('close').onclick = () => this.close();
    el('leave').onclick = () => this.switchSession(true);
    el('camera').onclick = () => {
      if (!g.canOpenGodCamera) { this.message(t('god.flyWait')); return; }
      this.close();
      this.openCamera();
    };
    el('cancel').onclick = () => this.rollback();
    const places = this.panel.querySelector<HTMLSelectElement>('#god-place')!;
    el('golem').onclick = () => {
      this.characters.toggleGolem();
      this.updateCharacterControls();
    };
    el('statue').onclick = () => {
      this.characters.toggleStatue();
      this.updateCharacterControls();
    };
    for (const lm of LANDMARKS) places.add(new Option(lm.name, lm.id));
    el('back').onclick = () => { if (this.previous) this.move(...this.previous); };
    el('go').onclick = () => {
      const lm = LANDMARKS[places.selectedIndex];
      this.move(...toLocal(lm.lat, lm.lon));
    };
    travelMap(this.panel.querySelector('canvas')!, g, (x,z) => this.move(x,z));
    this.updateCharacterControls();
    this.panel.showModal();
    if (prior) {
      places.value = prior.place ?? places.value;
      this.panel.querySelector('output[role=status]')!.textContent = prior.message;
      this.panel.scrollTop = prior.scrollTop;
      if (prior.focus) this.panel.querySelector<HTMLElement>('#' + prior.focus)?.focus();
    }
  }

  private message(s: string): void { this.panel.querySelector<HTMLOutputElement>('#god-status')!.textContent = s; }

  private updateCharacterControls(): void {
    const golem = this.panel.querySelector<HTMLButtonElement>('#god-golem');
    const statue = this.panel.querySelector<HTMLButtonElement>('#god-statue');
    const status = this.panel.querySelector<HTMLOutputElement>('#god-character-status');
    if (!golem || !statue || !status) return;
    golem.textContent = t(this.characters.golemActive ? 'god.golemDismiss' : 'god.golemSummon');
    statue.textContent = t(this.characters.statueReturning ? 'god.statueReturning' : this.characters.statueActive ? 'god.statueReturn' : 'god.statueSummon');
    statue.disabled = this.characters.statueReturning;
    status.textContent = t(this.characters.statueReturning ? 'god.statueReturning' : this.characters.golemActive || this.characters.statueActive ? 'god.charactersActive' : 'god.charactersIdle');
  }

  private move(x: number, z: number): void {
    if (!this.g.canTravel || this.travel || !this.g.world.has(x, z)) return;
    this.travel = { x, z, deadline: performance.now()+30000, returning: false };
    this.message(t('god.loading'));
    for (const el of this.panel.querySelectorAll('button,input,select')) (el as HTMLButtonElement).disabled = true;
    const cancel = this.panel.querySelector<HTMLButtonElement>('#god-cancel')!;
    cancel.hidden = cancel.disabled = false;
  }

  private rollback(): void {
    const {x,z} = this.g.player.pos;
    this.travel = {x,z,deadline: performance.now()+30000,returning:true};
  }

  /** Drží hráče mimo fyziku až do instalace kolizí v cíli nebo zpátky u hráče. */
  frame(): boolean {
    if (!godSession || this.camera) return false;
    if (this.g.input.pressed('KeyT') || this.g.input.pressed('F2')) this.open();
    if (!this.panel.open) return false;
    const target = this.travel;
    if (!target) return true;
    const {g} = this, {x,z} = target;
    g.world.update(x,z);
    if (g.world.travelReady(x,z)) {
      g.world.prepareSite?.(x,z);
      if (!target.returning) {
        // Na mostě je cílem mostovka, ve vodě skutečná hladina příslušné zdrže.
        const surface = g.collision.groundAt(x, z);
        const feet = surface.water ? surface.level - 1.15 : surface.y;
        const clear = !g.collision.inside(x, z, feet + 0.5) && !g.collision.resolve(x, z, 0.4, feet).hit;
        const spot = clear ? { x, z } : g.collision.freeSpot(x, z);
        if (!spot || !g.canTravel) { this.rollback(); return true; }
        this.previous = [g.player.pos.x, g.player.pos.z];
        g.player.spawn(spot.x, spot.z, g.player.heading, clear ? Infinity : g.terrain.heightAt(spot.x, spot.z)+1);
        if (clear && surface.water) {
          g.player.pos.y = feet; g.player.swimming = true; g.player.sync();
        }
        g.rig.target.copy(g.player.pos); g.rig.snap();
      } else g.hud.notify(t('god.failed'), 'info');
      this.travel = null;
      this.close();
    } else if (performance.now() > target.deadline) {
      if (!target.returning) this.rollback();
      else { this.message(t('god.failed')); this.panel.querySelector<HTMLButtonElement>('#god-leave')!.disabled = false; }
    }
    return true;
  }
}
