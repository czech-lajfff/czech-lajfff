import { mobileDefaults, type MobileProfile } from '../core/mobileProfile';
import { bindParts, findHtml, optionDemand, partsHtml } from './graphicsParts';
import { actions, bind, keys, physical, type Action } from '../settings/bindings';
import { keyLabel } from './keyLabels';
import {
  type Settings, type Quality, type Language, SHADOW_SIZES, SHARPNESS, LAMP_DETAILS, FPS_LIMITS, QUALITIES, ROOF_DETAILS, type RoofDetail, LIMITS,
  applyPreset, matchPreset, resetSettings, graphicsOf,
} from '../settings/Settings';
import { requestLanguage, t, fmtDist, fmtPct, fmtNum, type TKey } from '../i18n';

import { COLOR_VISION_MODES, parseColorVision } from '../settings/colorVision';
import { checkSlot } from '../save/saveGuard';
import { saveRecovery } from '../save/saveGuardUi';
import { focusFirst, rememberFocus } from './a11y';
import { showPrivacy } from './Privacy';
import { iconSvg, type IconName } from './icons';
import previewLow from './previews/low.webp';
import previewMedium from './previews/medium.webp';
import previewHigh from './previews/high.webp';
import previewUltra from './previews/ultra.webp';

export function overlay(id: string): HTMLDivElement {
  let el = document.getElementById(id) as HTMLDivElement | null;
  if (!el) {
    el = document.createElement('div');
    el.id = id;
    el.className = 'menu-overlay hidden';
    document.body.appendChild(el);
  }
  return el;
}

const QUALITY_LABEL: Record<Quality, TKey> = { low: 'set.q.low', medium: 'set.q.medium', high: 'set.q.high', ultra: 'set.q.ultra' };
/** Stejný záběr ve všech úrovních (tests/dev/quality-previews.mjs); obrázky se stáhnou až s otevřením nastavení. */
const QUALITY_PREVIEW: Record<Quality, [image: string, note: TKey]> = {
  low: [previewLow, 'set.q.low.note'], medium: [previewMedium, 'set.q.medium.note'],
  high: [previewHigh, 'set.q.high.note'], ultra: [previewUltra, 'set.q.ultra.note'],
};
const ROOF_DETAIL_LABEL: Record<RoofDetail, TKey> = { low: 'set.roofDetail.low', medium: 'set.roofDetail.medium', high: 'set.roofDetail.high' };
const pct = (v: number) => fmtPct(v);
/** desetinné číslo podle jazyka (cs desetinná čárka) */
const dec = (v: number, n: number) => fmtNum(v, n, n);

type NumKey = 'shadowRange' | 'streetRange' | 'particles' | 'trafficCars' | 'pixelRatio' | 'drawDistance' | 'treeDensity' | 'pedDensity' | 'fov' | 'mouseSensitivity';
interface Slider { key: NumKey; label: TKey; min: number; max: number; step: number; fmt: (v: number) => string }

const GRAPHICS_SLIDERS: Slider[] = [
  { key: 'pixelRatio', label: 'set.pixelRatio', min: LIMITS.pixelRatio[0], max: LIMITS.pixelRatio[1], step: 0.25, fmt: (v) => `${dec(v, 2)}×` },
  { key: 'drawDistance', label: 'set.drawDistance', min: LIMITS.drawDistance[0], max: LIMITS.drawDistance[1], step: 100, fmt: (v) => `${dec(v / 1000, 1)} km` },
  { key: 'shadowRange', label: 'set.shadowRange', min: LIMITS.shadowRange[0], max: LIMITS.shadowRange[1], step: 10, fmt: (v) => fmtDist(v) },
  { key: 'treeDensity', label: 'set.treeDensity', min: 0, max: 1, step: 0.05, fmt: pct },
  { key: 'pedDensity', label: 'set.pedDensity', min: 0, max: 1, step: 0.05, fmt: pct },
  { key: 'trafficCars', label: 'set.trafficCars', min: LIMITS.trafficCars[0], max: LIMITS.trafficCars[1], step: 1, fmt: (v) => fmtNum(v) },
  { key: 'streetRange', label: 'set.streetRange', min: LIMITS.streetRange[0], max: LIMITS.streetRange[1], step: 0.1, fmt: pct },
  { key: 'particles', label: 'set.particles', min: 0, max: 1, step: 0.1, fmt: pct },
];
const CONTROL_SLIDERS: Slider[] = [
  { key: 'fov', label: 'set.fov', min: LIMITS.fov[0], max: LIMITS.fov[1], step: 1, fmt: (v) => `${v}°` },
  { key: 'mouseSensitivity', label: 'set.mouse', min: LIMITS.mouseSensitivity[0], max: LIMITS.mouseSensitivity[1], step: 0.05, fmt: (v) => `${dec(v, 2)}×` },
];
const VOLUMES: { key: keyof Settings['volume']; label: TKey }[] = [
  { key: 'master', label: 'set.vol.master' },
  { key: 'effects', label: 'set.vol.effects' },
  { key: 'ambient', label: 'set.vol.ambient' },
  { key: 'voice', label: 'set.vol.voice' },
];

/**
 * Obrazovka nastavení. Každá změna se hned aplikuje (`onChange`) a uloží.
 * Dostupná z úvodní obrazovky, z pauzy (Esc) i z telefonu.
 */
export class SettingsMenu {
  switchMode?: () => void;
  benchmark?: () => void;
  godMode = false;
  private el = overlay('settings');
  private binding: Action = 'KeyW';
  open = false;
  /** rozbalené podrobnosti grafiky; zůstanou i po překreslení a při dalším otevření */
  private graphicsMore = false;
  private languageSelection: { value: Language } | null = null;
  private readonly calmSystem = matchMedia('(prefers-reduced-motion: reduce)');
  private onClose: (() => void) | null = null;

  constructor(private get: () => Settings, private onChange: (s: Settings) => void, private defaultQuality: Quality,
    private autoMode?: { visible: () => boolean; enabled: () => boolean; setEnabled: (enabled: boolean) => boolean },
    private recommended: Quality = defaultQuality, private mobile: MobileProfile | null = null) {
    this.calmSystem.addEventListener('change', () => this.syncCamera());
  }

  /** S omezeným pohybem je kamera uprostřed vždy a bez krátkých záběrů: volby to ukážou a zamknou, uložené hodnoty se nemění. */
  private syncCamera(): void {
    const select = this.el.querySelector<HTMLSelectElement>('#set-camera-side');
    if (!select) return;
    const s = this.get();
    select.disabled = s.reducedMotion || this.calmSystem.matches;
    select.value = select.disabled ? 'center' : s.cameraSide;
    const shots = this.el.querySelector<HTMLInputElement>('[data-toggle="cameraShots"]')!;
    shots.disabled = select.disabled;
    shots.checked = !select.disabled && s.cameraShots;
  }

  /** `details` rovnou rozbalí podrobnosti grafiky (z panelu FPS) */
  show(onClose?: () => void, details = false): void {
    if (details) this.graphicsMore = true;
    this.open = true;
    this.onClose = onClose ?? null;
    this.render();
    this.el.classList.remove('hidden');
    this.markSection();
    const chosen = this.el.querySelector<HTMLElement>('[data-quality][aria-pressed="true"]');
    if (chosen) chosen.focus(); else focusFirst(this.el);
  }

  close(): void {
    if (!this.open) return;
    this.open = false;
    this.el.classList.add('hidden');
    const cb = this.onClose;
    this.onClose = null;
    cb?.();
  }

  /** po přepnutí jazyka překreslit, je-li otevřené */
  refresh(): void { if (this.open) this.render(); }

  private set(patch: Partial<Settings>, rerender = false): void {
    let s = { ...this.get(), ...patch };
    if (!('quality' in patch) && (!this.mobile || Object.keys(patch).some(k => k in graphicsOf(s)))) {
      const m = matchPreset(s);
      s.quality = m;
    }
    // volba úrovně Auto vypne; úprava jednotlivé položky mění jen základ, ze kterého Auto ubírá
    if (patch.quality && patch.quality !== 'custom') s = { ...applyPreset(s, patch.quality), autoQuality: false };
    if (Object.keys(patch).some((k) => k in graphicsOf(s))) s.qualityChosen = true;
    this.onChange(s);
    if (rerender) this.render();
    else this.refreshLabels();
    this.syncCamera();
  }

  private refreshLabels(): void {
    const s = this.get();
    this.el.querySelectorAll<HTMLElement>('[data-out]').forEach((o) => {
      const sl = [...GRAPHICS_SLIDERS, ...CONTROL_SLIDERS].find((x) => x.key === o.dataset.out);
      if (sl) o.textContent = sl.fmt(s[sl.key]);
      const vol = VOLUMES.find((x) => 'vol-' + x.key === o.dataset.out);
      if (vol) o.textContent = pct(s.volume[vol.key]);
    });
    const custom = this.el.querySelector<HTMLElement>('#set-quality-custom');
    if (custom) custom.hidden = s.quality !== 'custom';
    this.el.querySelectorAll<HTMLElement>('[data-quality]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.quality === s.quality)));
  }

  private markSection = (): void => {};
  /** Rozcestník oddílů: jen posouvá seznam, všechna nastavení zůstávají v jednom sledu pro klávesnici i čtečky. */
  private sections(scroll: number): void {
    const body = this.el.querySelector<HTMLElement>('.set-body')!, nav = this.el.querySelector<HTMLElement>('.set-nav')!;
    const items = [...body.querySelectorAll<HTMLElement>('section')].map((section) => {
      const button = document.createElement('button');
      button.textContent = section.querySelector('h3')!.textContent;
      button.onclick = () => {
        body.scrollTop = section.offsetTop;
        // krátké oddíly na konci už nahoru nedojedou, označený přesto zůstane ten zvolený
        chosen = { button, at: body.scrollTop };
        mark();
      };
      nav.append(button);
      return { section, button };
    });
    let chosen: { button: HTMLElement; at: number } | null = null, current: HTMLElement | null = null;
    // offsetTop je vůči .set-body (position: relative)
    const mark = () => {
      if (!body.clientHeight) return; // zavřená nabídka nemá rozměry, všechny oddíly by ležely na nule
      if (chosen && Math.abs(chosen.at - body.scrollTop) > 2) chosen = null;
      const end = body.scrollTop > 0 && body.scrollTop + body.clientHeight >= body.scrollHeight - 2;
      const passed = items.filter(({ section }) => section.offsetTop <= body.scrollTop + 40);
      const next = chosen?.button ?? (end ? items[items.length - 1] : passed[passed.length - 1] ?? items[0]).button;
      if (next !== current) {
        current = next;
        for (const { button } of items) button.setAttribute('aria-current', String(button === current));
      } else if (!document.body.classList.contains('touch')) return;
      // na telefonu je rozcestník vodorovný a označený oddíl může být za okrajem
      const n = nav.getBoundingClientRect(), b = next.getBoundingClientRect();
      nav.scrollLeft += Math.min(0, b.left - n.left) || Math.max(0, b.right - n.right);
      nav.scrollTop += Math.min(0, b.top - n.top) || Math.max(0, b.bottom - n.bottom);
    };
    body.scrollTop = scroll;
    body.onscroll = mark;
    this.markSection = mark;
    mark();
    // první vykreslení proběhne ještě v zavřené nabídce, oddíl pak určí show(); tady jen změna velikosti okna
    new ResizeObserver(mark).observe(body);
  }

  private render(): void {
    const restore = rememberFocus(this.el);
    const scroll = this.el.querySelector('.set-body')?.scrollTop ?? 0;
    const s = this.get();
    const toggle = (key: 'largeText' | 'muted' | 'cameraShots' | 'reducedMotion' | 'reduceFatigueEffects' | 'soundCaptions' | 'streetFights' | 'streetAlways' | 'hudFull' | 'showFps' | 'autoResolution' | 'autoQuality', label: TKey) => `<label class="set-row"><span>${t(label)}</span><input type="checkbox" data-toggle="${key}" ${s[key] ? 'checked' : ''}></label>`;
    const slider = (sl: Slider) => `<label class="set-row"><span>${t(sl.label)}${optionDemand(sl.key)}</span>
      <input type="range" data-k="${sl.key}" min="${sl.min}" max="${sl.max}" step="${sl.step}" value="${s[sl.key]}">
      <output data-out="${sl.key}">${sl.fmt(s[sl.key])}</output></label>`;
    const vol = (v: (typeof VOLUMES)[number]) => `<label class="set-row"><span>${t(v.label)}</span>
      <input type="range" data-vol="${v.key}" min="0" max="1" step="0.05" value="${s.volume[v.key]}">
      <output data-out="vol-${v.key}">${pct(s.volume[v.key])}</output></label>`;
    this.el.innerHTML = `<div class="menu-panel settings-panel" role="dialog" aria-modal="true" aria-label="${t('set.title')}">
      <h2>${t('set.title')}</h2>
      <div class="set-body">
      <section><h3>${t('set.graphics')}</h3>
        <div class="set-previews" role="group" aria-label="${t('set.quality')}">${QUALITIES.map((q) => `<button data-quality="${q}" aria-pressed="${q === s.quality}">
          <img src="${QUALITY_PREVIEW[q][0]}" alt="" width="480" height="270"><b>${t(QUALITY_LABEL[q])}</b><small>${t(QUALITY_PREVIEW[q][1])}</small>${q === this.recommended ? `<small class="set-recommended">${t('set.recommended')}</small>` : ''}</button>`).join('')}</div>
        ${toggle('autoQuality', 'set.q.auto')}
        <p class="menu-hint">${t('set.auto.note')}</p>
        <p class="menu-hint" id="set-quality-custom" role="status" ${s.quality === 'custom' ? '' : 'hidden'}>${t('set.q.custom.note')}</p>
        ${toggle('showFps', 'set.showFps')}
        ${this.benchmark ? `<button class="secondary" id="set-flight">${t('flight.button')}</button>` : ''}
        <button class="secondary" id="set-graphics-more" aria-controls="set-graphics-details" aria-expanded="${this.graphicsMore}">${t('set.graphicsMore')}</button>
        <div id="set-graphics-details" ${this.graphicsMore ? '' : 'hidden'}>
        ${findHtml()}
        <label class="set-row"><span>${t('set.ultraEffects')}</span><input type="checkbox" id="set-ultra-effects" ${s.ultraEffects ? 'checked' : ''}><output></output></label>
        <p class="menu-hint">${t('set.ultraEffectsNote')}</p>
        ${partsHtml(s)}
        <label class="set-row"><span>${t('set.shadows')}${optionDemand('shadows')}</span><input type="checkbox" id="set-shadows" ${s.shadows ? 'checked' : ''}><output></output></label>
        <label class="set-row"><span>${t('set.shadowSize')}${optionDemand('shadowMapSize')}</span><select id="set-shadowsize" ${s.shadows ? '' : 'disabled'}>
          ${SHADOW_SIZES.map((n) => `<option value="${n}" ${n === s.shadowMapSize ? 'selected' : ''}>${n} × ${n}</option>`).join('')}
        </select><output></output></label>
        <label class="set-row"><span>${t('set.roofDetail')}${optionDemand('roofDetail')}</span><select id="set-roof-detail">
          ${ROOF_DETAILS.map((d) => `<option value="${d}" ${d === s.roofDetail ? 'selected' : ''}>${t(ROOF_DETAIL_LABEL[d])}</option>`).join('')}
        </select><output></output></label>
        <p class="menu-hint">${t('set.roofDetailNote')}</p>
        <label class="set-row"><span>${t('set.sharpness')}${optionDemand('textureSharpness')}</span><select id="set-sharpness">
          ${SHARPNESS.map((n) => `<option value="${n}" ${n === s.textureSharpness ? 'selected' : ''}>${n === 1 ? t('set.sharpness.off') : `${n}×`}</option>`).join('')}
        </select><output></output></label>
        <p class="menu-hint">${t('set.sharpnessNote')}</p>
        <label class="set-row"><span>${t('set.lampDetail')}${optionDemand('lampDetail')}</span><select id="set-lamp-detail">
          ${LAMP_DETAILS.map((d) => `<option value="${d}" ${d === s.lampDetail ? 'selected' : ''}>${t(`set.lampDetail.${d}`)}</option>`).join('')}
        </select><output></output></label>
        <p class="menu-hint">${t('set.lampDetailNote')}</p>
        ${GRAPHICS_SLIDERS.map(slider).join('')}
        ${toggle('autoResolution', 'set.autoResolution')}
        <p class="menu-hint">${t('set.autoResolutionNote')}</p>
        <label class="set-row"><span>${t('set.fpsLimit')}</span><select id="set-fps-limit">
          ${FPS_LIMITS.map((n) => `<option value="${n}" ${n === s.fpsLimit ? 'selected' : ''}>${n ? t('fps.value', { n }) : t('set.fpsLimit.none')}</option>`).join('')}
        </select><output></output></label>
        </div>
      </section>
      <section><h3>${t('set.controls')}</h3>
        ${toggle('streetFights', 'set.streetFights')}
        <p class="menu-hint">${t('set.streetFightsNote')}</p>
        <label class="set-row">${t('set.binding')}<select id="set-action">${actions.map(a => `<option value="${a}" ${a === this.binding ? 'selected' : ''}>${t(`set.bind.${a}`)}</option>`).join('')}</select></label>
        <label class="set-row">${t('set.key')}<select id="set-key">${keys.map(k => `<option value="${k}" ${physical(s.bindings,this.binding) === k ? 'selected' : ''}>${keyLabel(k)}</option>`).join('')}</select></label>
        <p class="menu-hint">${t('set.pad')}</p>
        ${CONTROL_SLIDERS.map(slider).join('')}
        <label class="set-row"><span>${t('set.invertY')}</span><input type="checkbox" id="set-invert" ${s.invertY ? 'checked' : ''}><output></output></label>
      </section>
      <section><h3>${t('set.traffic')}</h3>
        <label class="set-row"><span>${t('set.trafficRules')}</span><select id="set-traffic-rules">
          <option value="free" ${s.trafficRules === 'free' ? 'selected' : ''}>${t('set.trafficRules.free')}</option>
          <option value="fines" ${s.trafficRules === 'fines' ? 'selected' : ''}>${t('set.trafficRules.fines')}</option>
        </select><output></output></label>
        <p class="menu-hint">${t('set.trafficRulesNote')}</p>
      </section>
      ${this.autoMode?.visible() ? `<section><h3>${t('auto.title')}</h3>
        <label class="set-row"><span>${t('auto.enable')}</span><input type="checkbox" id="set-auto-mode" ${this.autoMode.enabled() ? 'checked' : ''}><output></output></label>
        <p class="menu-hint">${t('auto.setting.note')}</p>
      </section>` : ''}
      <section><h3>${t('set.sound')}</h3>${toggle('muted', 'set.muted')}${VOLUMES.map(vol).join('')}
        ${toggle('soundCaptions', 'set.soundCaptions')}
        <label class="set-row"><span>${t('set.ambientChat')}</span><select id="set-ambient-chat">
          <option value="off" ${s.ambientChat === 'off' ? 'selected' : ''}>${t('set.ambientChat.off')}</option>
          <option value="text" ${s.ambientChat === 'text' ? 'selected' : ''}>${t('set.ambientChat.text')}</option>
          <option value="translated" ${s.ambientChat === 'translated' ? 'selected' : ''}>${t('set.ambientChat.translated')}</option>
        </select><output></output></label>
      </section>
      <section><h3>${t('set.weather')}</h3>
        <label class="set-row"><span>${t('set.weatherMode')}</span><select id="set-weather">
          <option value="real" ${s.weather === 'real' ? 'selected' : ''}>${t('set.weather.real')}</option>
          <option value="climate" ${s.weather === 'climate' ? 'selected' : ''}>${t('set.weather.climate')}</option>
        </select><output></output></label>
        <p class="menu-hint">${t('set.weatherNote')}</p>
      </section>
      <section><h3>${t('set.language')}</h3>
        <label class="set-row"><span>${t('set.uiLanguage')}</span><select id="set-lang">
          <option value="cs" lang="cs" ${s.language === 'cs' ? 'selected' : ''}>Čeština</option>
          <option value="en" lang="en" ${s.language === 'en' ? 'selected' : ''}>English</option>
        </select><output></output></label>
        <p class="menu-hint">${t('set.langNote')}</p>
      </section>
      <section><h3>${t('set.a11yColors')}</h3>
        <label class="set-row"><span>${t('set.colorVision')}</span><select id="set-color-vision">
          ${COLOR_VISION_MODES.map(mode => `<option value="${mode}" ${mode === s.colorVision ? 'selected' : ''}>${t(`set.colorVision.${mode}`)}</option>`).join('')}
        </select><output></output></label>
        <label class="set-row"><span>${t('set.highContrast')}</span><input type="checkbox" data-toggle="highContrast" ${s.highContrast ? 'checked' : ''}></label>
        ${toggle('largeText', 'set.largeText')}
        <label class="set-row set-row-long"><span>${t('set.cameraSide')}</span><select id="set-camera-side">
          <option value="shoulder">${t('set.cameraSide.shoulder')}</option>
          <option value="center">${t('set.cameraSide.center')}</option>
        </select><output></output></label>
        ${toggle('cameraShots', 'set.cameraShots')}
        ${toggle('reducedMotion', 'set.reduced')}
        ${toggle('reduceFatigueEffects', 'set.reduceFatigueEffects')}
        ${toggle('hudFull', 'set.hudFull')}
        ${toggle('streetAlways', 'set.streetAlways')}
      </section>
      </div>
      <nav class="set-nav" aria-label="${t('set.sections')}"></nav>
      <div class="menu-buttons">
        <button class="secondary" data-act="more" aria-controls="set-more" aria-expanded="false">${t('set.more')}</button>
        <div id="set-more">
        <button class="secondary" data-act="defaults">${t('set.defaults')}</button>
        <button class="secondary" data-act="mode">${t(this.godMode ? 'god.leave' : 'god.entry')}</button>
        </div>
        <button data-act="close">${t('set.close')}</button>
      </div>
    </div>`;
    this.el.querySelectorAll<HTMLInputElement>('input[data-k]').forEach((i) => {
      i.oninput = () => this.set({ [i.dataset.k as NumKey]: Number(i.value) } as Partial<Settings>);
    });
    this.el.querySelectorAll<HTMLInputElement>('input[data-vol]').forEach((i) => {
      i.oninput = () => this.set({ volume: { ...this.get().volume, [i.dataset.vol!]: Number(i.value) } });
    });
    this.el.querySelectorAll<HTMLInputElement>('[data-toggle]').forEach(i => {
      i.onchange = () => this.set({ [i.dataset.toggle!]: i.checked });
    });
    const action = this.el.querySelector<HTMLSelectElement>('#set-action')!;
    const key = this.el.querySelector<HTMLSelectElement>('#set-key')!;
    action.onchange = () => { this.binding = action.value as Action; key.value = physical(this.get().bindings, this.binding); };
    key.onchange = () => this.set({ bindings: bind(this.get().bindings, this.binding, key.value) });
    this.el.onkeydown = e => {
      if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); this.close(); }
    };
    this.sections(scroll);
    restore();
    this.el.querySelectorAll<HTMLElement>('[data-quality]').forEach((b) => {
      b.onclick = () => this.set({ quality: b.dataset.quality as Quality }, true);
    });
    const flight = this.el.querySelector<HTMLElement>('#set-flight');
    if (flight) flight.onclick = () => this.benchmark?.();
    const more = this.el.querySelector<HTMLElement>('#set-graphics-more')!;
    more.onclick = () => {
      this.graphicsMore = !this.graphicsMore;
      more.setAttribute('aria-expanded', String(this.graphicsMore));
      this.el.querySelector<HTMLElement>('#set-graphics-details')!.hidden = !this.graphicsMore;
    };
    const ultra = this.el.querySelector<HTMLInputElement>('#set-ultra-effects')!;
    ultra.onchange = () => this.set({ ultraEffects: ultra.checked }, true);
    bindParts(this.el, () => this.get(), (patch) => this.set(patch));
    const sh = this.el.querySelector<HTMLInputElement>('#set-shadows')!;
    sh.onchange = () => this.set({ shadows: sh.checked }, true);
    const ss = this.el.querySelector<HTMLSelectElement>('#set-shadowsize')!;
    ss.onchange = () => this.set({ shadowMapSize: Number(ss.value) as Settings['shadowMapSize'] });
    const roof = this.el.querySelector<HTMLSelectElement>('#set-roof-detail')!;
    roof.onchange = () => this.set({ roofDetail: roof.value as RoofDetail }, true);
    const sharp = this.el.querySelector<HTMLSelectElement>('#set-sharpness')!;
    sharp.onchange = () => this.set({ textureSharpness: Number(sharp.value) as Settings['textureSharpness'] });
    const lamps = this.el.querySelector<HTMLSelectElement>('#set-lamp-detail')!;
    lamps.onchange = () => this.set({ lampDetail: lamps.value as Settings['lampDetail'] });
    const limit = this.el.querySelector<HTMLSelectElement>('#set-fps-limit')!;
    limit.onchange = () => this.set({ fpsLimit: Number(limit.value) as Settings['fpsLimit'] });
    const inv = this.el.querySelector<HTMLInputElement>('#set-invert')!;
    inv.onchange = () => this.set({ invertY: inv.checked });
    const vision = this.el.querySelector<HTMLSelectElement>('#set-color-vision')!;
    vision.onchange = () => this.set({ colorVision: parseColorVision(vision.value) });
    const side = this.el.querySelector<HTMLSelectElement>('#set-camera-side')!;
    side.onchange = () => this.set({ cameraSide: side.value as Settings['cameraSide'] });
    this.syncCamera();
    const weather = this.el.querySelector<HTMLSelectElement>('#set-weather')!;
    weather.onchange = () => this.set({ weather: weather.value as Settings['weather'] });
    const trafficRules = this.el.querySelector<HTMLSelectElement>('#set-traffic-rules')!;
    trafficRules.onchange = () => this.set({ trafficRules: trafficRules.value as Settings['trafficRules'] });
    const lang = this.el.querySelector<HTMLSelectElement>('#set-lang')!;
    const ambientChat = this.el.querySelector<HTMLSelectElement>('#set-ambient-chat')!;
    ambientChat.onchange = () => this.set({ ambientChat: ambientChat.value as Settings['ambientChat'] });
    lang.value = this.languageSelection?.value ?? this.get().language;
    lang.onchange = () => {
      const selection = this.languageSelection = { value: lang.value as Language };
      void requestLanguage(selection.value).then(() => {
        if (this.languageSelection !== selection) return;
        this.languageSelection = null;
        const current = this.el.querySelector<HTMLSelectElement>('#set-lang');
        if (current) current.value = this.get().language;
      });
    };
    const auto = this.el.querySelector<HTMLInputElement>('#set-auto-mode');
    if (auto && this.autoMode) auto.onchange = () => {
      this.autoMode?.setEnabled(auto.checked);
      this.render();
    };
    // jen na telefonu: ostatní tlačítka se otevřou nad řádkem se Zavřít
    const extra = this.el.querySelector<HTMLElement>('[data-act="more"]')!;
    extra.onclick = () => extra.setAttribute('aria-expanded', String(extra.getAttribute('aria-expanded') !== 'true'));
    // výchozí hodnoty nemění zvolený jazyk, vzhled postavy ani sady oblečení
    this.el.querySelector<HTMLElement>('[data-act="defaults"]')!.onclick = () => {
      const current = this.get();
      this.onChange(this.mobile ? mobileDefaults(this.mobile, current.language, current) : resetSettings(current, this.defaultQuality));
      this.render();
    };
    this.el.querySelector<HTMLElement>('[data-act="mode"]')!.onclick = () => this.switchMode?.();
    this.el.querySelector<HTMLElement>('[data-act="close"]')!.onclick = () => this.close();
  }
}

/** Před kolika minutami se naposledy ukládalo. */
export function savedAge(savedAt: number | null, now = Date.now()): string {
  if (savedAt === null) return t('menu.saved.never');
  const min = Math.floor(Math.max(0, now - savedAt) / 60_000);
  if (min < 1) return t('menu.saved.now');
  if (min < 60) return t('menu.saved.minutes', { n: fmtNum(min) });
  return t('menu.saved.hours', { n: fmtNum(Math.floor(min / 60)) });
}

/** Pauza (Esc): vlevo krátký seznam (vedlejší pod „Více“), vpravo čas, režim a uložení; město zůstává vidět. */
export type PauseSaveResult = TKey | (() => string);

/** Údaje vpravo: čas ve městě, režim a čas posledního uložení (ms), null = zatím neuloženo. */
export interface PauseInfo { time: string; mode: TKey; savedAt: number | null }

export class PauseMenu {
  private el = overlay('pause');
  private saveResult: PauseSaveResult | null = null;
  private saveFrame = 0;
  private moreOpen = false;
  private syncFullscreen = (): void => {
    const label = this.el.querySelector('[data-act="fullscreen"] span');
    if (label) label.textContent = t(document.fullscreenElement ? 'menu.exitFullscreen' : 'menu.fullscreen');
  };
  open = false;

  constructor(private actions: { title: () => void; photo: () => void; canPhoto: () => boolean; resume: () => void; settings: () => void; perf: () => void; look: () => void; save: () => PauseSaveResult; help: () => void; report: () => void;
    onboarding?: { available: boolean; active: boolean; toggle(): void };
    autoVisible?: () => boolean; autoEnabled?: () => boolean; toggleAuto?: () => void; watching?: () => boolean; watch?: () => void;
    map?: () => void; info?: () => PauseInfo }, public transientSession = false) {}

  /** proč se v dočasné relaci neukládá */
  transientNote = (): string => t('hero.trial.noSave');
  /** návrat z dočasné relace k uloženému postupu; null = teď se nenabízí */
  transientLeave: () => { label: string; run: () => void } | null = () => null;

  show(): void {
    this.open = true;
    this.render();
    this.el.classList.remove('hidden');
    document.addEventListener('fullscreenchange', this.syncFullscreen);
    focusFirst(this.el);
  }

  /** po přepnutí jazyka překreslit, je-li otevřená */
  refresh(): void {
    if (!this.open) return;
    const hidden = this.el.classList.contains('hidden');
    this.render();
    this.el.classList.toggle('hidden', hidden);
  }

  /** poslední pokus o uložení v této pauze prošel */
  private saved(): boolean { return this.saveResult !== null && this.saveResult !== 'ui.saveFailed'; }

  private saveText(): string {
    const result = this.saveResult;
    return typeof result === 'function' ? result() : result === null ? '' : t(result);
  }

  private announceSave(): void {
    const status = this.el.querySelector('.pause-save-status')!;
    status.toggleAttribute('data-failed', this.saveResult === 'ui.saveFailed');
    cancelAnimationFrame(this.saveFrame);
    status.textContent = '';
    // Mezi dvěma stejnými hláškami se vykreslí prázdný stav i pro živou oblast.
    this.saveFrame = requestAnimationFrame(() => {
      this.saveFrame = requestAnimationFrame(() => {
        this.saveFrame = 0;
        status.textContent = this.saveText();
      });
    });
  }

  private render(): void {
    cancelAnimationFrame(this.saveFrame);
    this.saveFrame = 0;
    const item = (act: string, icon: IconName, text: string, extra = '') => `<button class="${act === 'resume' ? 'primary' : 'secondary'}" data-act="${act}"${extra}>${iconSvg(icon)}<span>${text}</span></button>`;
    const auto = this.actions.autoEnabled?.() === true, leave = this.transientSession ? this.transientLeave() : null;
    const onboarding = this.actions.onboarding?.available
      ? item('onboarding', 'info', t(this.actions.onboarding.active ? 'onboarding.skip' : 'onboarding.reopen')) : '';
    const info = this.actions.info?.();
    // vedlejší položky: vzhled, fotorežim, snímky za sekundu, Auto-mode, soukromí a hlášení chyby
    const more = [
      this.transientSession ? '' : item('look', 'walker', t('ui.look')),
      this.actions.canPhoto() ? item('photo', 'camera', t('studio.title')) : '',
      item('perf', 'signal', t('fps.title')),
      this.actions.autoVisible?.() ? item('auto', 'compass', t(auto ? 'auto.pause.enabled' : 'auto.pause.disabled'), ` aria-pressed="${auto}"`) + item('watch', 'eye', t(this.actions.watching?.() ? 'auto.watch.take' : 'auto.watch.start')) : '',
      this.actions.onboarding?.active ? '' : onboarding,
      item('privacy', 'info', t('privacy.title')),
      item('report', 'alert', t('report.button')),
    ].join('');
    this.el.innerHTML = `<div class="menu-panel pause-panel" role="dialog" aria-modal="true" aria-label="${t('menu.pause')}">
      <h2>${t('menu.pause')}</h2>
      <div class="pause-list">
        ${item('resume', 'runner', t('menu.resume'))}
        ${this.actions.map ? item('map', 'compass', t('menu.map')) : ''}
        ${item('settings', 'settings', t('ui.settings'))}
        ${document.body.classList.contains('touch') && document.fullscreenEnabled
          && typeof document.documentElement.requestFullscreen === 'function' && typeof document.exitFullscreen === 'function'
          ? item('fullscreen', 'fullscreen', t(document.fullscreenElement ? 'menu.exitFullscreen' : 'menu.fullscreen')) : ''}
        ${item('help', 'help', t('menu.help'))}
        ${this.actions.onboarding?.active ? onboarding : ''}
        ${item('more', 'more', t('menu.more'), ` aria-expanded="${this.moreOpen}" aria-controls="pause-more"`)}
        <div class="pause-more" id="pause-more"${this.moreOpen ? '' : ' hidden'}>${more}</div>
        ${item('title', 'home', t('title.menu'))}
      </div>
      <div class="pause-info">
        ${info ? `<p class="pause-time">${info.time}</p><p class="pause-mode">${t(info.mode)} · ${t('menu.city')}</p>` : ''}
        ${this.transientSession ? `<p class="menu-hint">${this.transientNote()}</p>${leave ? item('leave', 'save', leave.label) : ''}`
          : `<div class="pause-save">${info ? `<p class="pause-saved-age"${this.saved() ? ' hidden' : ''}>${savedAge(info.savedAt)}</p>` : ''}${item('save', 'save', t('menu.save'))}<p class="pause-save-status" role="status" aria-atomic="true"${this.saveResult === 'ui.saveFailed' ? ' data-failed' : ''}></p></div>`}
      </div>
      <p class="menu-hint pause-hint">${t('menu.pauseHint')}</p>
    </div>`;
    this.el.querySelectorAll<HTMLElement>('[data-act]').forEach((b) => {
      b.onclick = () => {
        if (b.dataset.act === 'privacy') { showPrivacy(); return; }
        if (b.dataset.act === 'more') {
          this.moreOpen = !this.moreOpen;
          b.setAttribute('aria-expanded', String(this.moreOpen));
          this.el.querySelector<HTMLElement>('.pause-more')!.hidden = !this.moreOpen;
          return;
        }
        const act = b.dataset.act as 'title' | 'photo' | 'canPhoto' | 'resume' | 'settings' | 'perf' | 'look' | 'save' | 'help' | 'report' | 'auto' | 'watch' | 'onboarding' | 'map';
        if (!this.transientSession && (act === 'save' || act === 'title') && checkSlot().problem) { this.show(); return; }
        if (b.dataset.act === 'leave') { leave?.run(); return; }
        if (b.dataset.act === 'fullscreen') {
          const change = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
          void change.catch(() => {
            const hint = this.el.querySelector('.pause-panel > .menu-hint:last-child');
            if (hint) { hint.textContent = t('menu.fullscreenFailed'); hint.setAttribute('data-show', ''); }
          });
          return;
        }
        if (act === 'onboarding') { this.actions.onboarding?.toggle(); this.actions.resume(); return; }
        if (act === 'watch') { this.actions.watch?.(); this.actions.resume(); return; }
        if (act === 'auto') { this.actions.toggleAuto?.(); this.show(); return; }
        if (act === 'save') {
          this.saveResult = this.actions.save();
          const age = this.el.querySelector('.pause-saved-age'), info = this.actions.info?.();
          if (age && info) {
            age.textContent = savedAge(info.savedAt);
            age.toggleAttribute('hidden', this.saved()); // po uložení jen jedna hláška
          }
          this.announceSave();
          return;
        }
        if (act === 'map') { this.actions.map?.(); return; }
        this.actions[act]();
      };
    });
    const status = this.el.querySelector('.pause-save-status');
    if (status) status.textContent = this.saveText();
    const slot = this.transientSession ? null : checkSlot();
    if (slot?.problem) {
      const note = document.createElement('p');
      note.className = 'menu-hint';
      note.textContent = t(`ui.saveProblem.${slot.problem}`);
      this.el.querySelector('.pause-save')!.replaceWith(note, saveRecovery(slot, false));
      this.el.querySelector('[data-act="title"]')!.remove();
    }
  }

  hide(): void {
    document.removeEventListener('fullscreenchange', this.syncFullscreen);
    cancelAnimationFrame(this.saveFrame);
    this.saveFrame = 0;
    this.saveResult = null;
    this.moreOpen = false;
    this.open = false;
    this.el.classList.add('hidden');
  }

  /** dočasně skrýt (při otevřeném nastavení) */
  setVisible(v: boolean): void { this.el.classList.toggle('hidden', !v || !this.open); }
}
