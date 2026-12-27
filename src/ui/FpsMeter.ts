import type { Game } from '../core/Game';
import { fmtNum, fmtPct, onLanguageChange, t, type TKey } from '../i18n';
import { applyPreset, graphicsOf, isUltra, QUALITIES, type Quality, type Settings } from '../settings/Settings';
import { saveData } from '../core/slowNetwork';
import { ultraMode } from '../render/ultraMode';
import { focusFirst } from './a11y';
import { FpsCounter, SLOW_LONG_MS, type FpsState } from './fpsLogic';
import { iconSvg } from './icons';
import './fpsMeter.css';

type Context = Pick<Game, 'autoEconomy' | 'input' | 'openBenchmark' | 'openSettings' | 'panelChanged' | 'paused' | 'photo' | 'photoMode' | 'settings' | 'setSettings' | 'started' | 'telemetry' | 'touch' | 'view'>;

/** Po přepnutí úrovně ještě dobíhá příprava; do průměru se počítají až snímky po ní. */
const SETTLE_FRAMES = 60;

/**
 * Číslo FPS vedle hodin a panel rychlé volby kvality. Číslo se mění nejvýš dvakrát za sekundu, percentily se počítají jen
 * při otevřeném panelu. Automatický prohlížeč ho neukazuje (snímky a videa), pokud si neřekne přes `?fps=1`;
 * `?fps=0` ho skryje i člověku při natáčení.
 */
export class FpsMeter {
  open = false;
  private readonly button = document.getElementById('hud-fps') as HTMLButtonElement;
  private readonly panel = document.getElementById('fps-panel')!;
  private readonly allowed: boolean;
  private readonly counter = new FpsCounter();
  private state: FpsState | null = null;
  private fps = 0;
  private before: (ReturnType<typeof graphicsOf> & Pick<Settings, 'autoQuality'>) | null = null;
  private settle = 0;
  /** první snímek po návratu na kartu zahrnuje i dobu, kdy byla skrytá */
  private returned = false;

  constructor(private readonly game: Context) {
    const param = new URLSearchParams(location.search).get('fps');
    this.allowed = param === '1' || (param !== '0' && !navigator.webdriver);
    this.button.onclick = () => this.toggle();
    document.addEventListener('visibilitychange', () => { this.returned = true; });
    this.panel.addEventListener('keydown', (e) => {
      if (e.code !== 'Escape' && e.code !== 'KeyL') return;
      // jinak by Esc otevřel pauzu a L panel znovu
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) this.toggle(false);
    });
    document.addEventListener('pointerdown', (e) => {
      if (this.open && e.target instanceof Node && !this.panel.contains(e.target) && !this.button.contains(e.target)) this.toggle(false);
    });
    onLanguageChange.push(() => { this.state = null; this.fps = 0; if (this.open) this.render(); });
  }

  /** Jednou za snímek s dobou od minulého snímku. */
  frame(ms: number): void {
    const { game } = this, hide = !this.allowed || !game.settings.showFps || !game.started || game.photo.cameraMode || game.photoMode.active;
    if (this.button.hidden !== hide) this.button.hidden = hide;
    // pauza otevřená přes panel (třeba ztrátou okna) má přednost
    if (this.open && game.paused) this.toggle(false);
    if (hide && !this.open) return;
    if (this.settle && !(isUltra(game.settings) && !game.view.ultra) && --this.settle === 0) game.telemetry.reset();
    if (this.returned) { this.returned = false; this.counter.reset(); return; }
    this.counter.limit = game.settings.autoQuality && game.settings.fpsLimit < 60 ? 0 : game.settings.fpsLimit;
    const sample = this.counter.add(ms);
    // příprava Ultra po startu a po přepnutí se do dlouhého zpomalení nepočítá
    if (this.settle || (isUltra(game.settings) && !game.view.ultra)) this.counter.slowMs = 0;
    if (!sample) return;
    if (sample.fps !== this.fps) this.button.textContent = t('fps.value', { n: this.fps = sample.fps });
    if (sample.state !== this.state) {
      this.state = sample.state;
      this.button.dataset.state = sample.state;
      this.button.setAttribute('aria-label', t(game.touch ? 'fps.meter.touch' : 'fps.meter'));
    }
    if (this.open) this.stats();
  }

  /** `lock`: po zavření vrátit myš pohledu; do nastavení ne, zamčení by dorazilo až po jeho otevření */
  toggle(on = !this.open, lock = true): void {
    if (on === this.open) return;
    this.open = on;
    this.panel.hidden = !on;
    this.button.setAttribute('aria-expanded', String(on));
    if (on) {
      this.before = { ...graphicsOf(this.game.settings), autoQuality: this.game.settings.autoQuality };
      this.render();
    } else (document.activeElement as HTMLElement | null)?.blur();
    this.game.panelChanged();
    if (on) (this.panel.querySelector<HTMLElement>('[aria-pressed="true"]') ?? this.panel).focus();
    else if (lock && !this.game.touch && !this.game.paused && !this.game.input.uiOpen) this.game.input.lock();
  }

  private set(q: Quality): void {
    const { game } = this;
    if (game.settings.quality === q && !game.settings.autoQuality) return;
    game.setSettings({ ...applyPreset(game.settings, q), qualityChosen: true, autoQuality: false });
    this.changed();
  }

  /** Auto jen začne ubírat a vracet detaily; uložená úroveň zůstává, po vypnutí platí přesně ona */
  private setAuto(): void {
    const { game } = this;
    if (game.settings.autoQuality) return;
    game.setSettings({ ...game.settings, autoQuality: true });
    this.changed();
  }

  private undo(): void {
    if (this.before) this.game.setSettings({ ...this.game.settings, ...this.before });
    this.changed();
  }

  private changed(): void {
    this.settle = SETTLE_FRAMES;
    this.sync();
    this.stats();
  }

  private render(): void {
    // Ultra je výchozí a první, ostatní sestupně
    const level = (q: Quality | 'custom') => `<button type="button" data-level="${q}">${t(`set.q.${q}`)}${q === 'ultra' ? ` <small>${t('fps.ultra.all')}</small>` : ''}</button>`;
    const row = (id: string, label: TKey) => `<div><dt>${t(label)}</dt><dd data-out="${id}"></dd></div>`;
    this.panel.innerHTML = `<header><h2 id="fps-title">${t('fps.title')}</h2><button type="button" data-act="close" aria-label="${t('fps.close')}">${iconSvg('close')}</button></header>
      <p class="fps-now"><b data-out="fps"></b> <span class="fps-unit" data-out="unit"></span> <span class="fps-state" data-out="state"></span></p>
      <dl>${row('avg', 'fps.avg')}${row('p95', 'fps.p95')}</dl>
      <h3 id="fps-quality">${t('fps.quality')}</h3>
      <div class="fps-levels" role="group" aria-labelledby="fps-quality"><button type="button" data-level="auto">${t('set.q.auto')}</button>${[...QUALITIES].reverse().map(level).join('')}${level('custom')}</div>
      <p class="fps-note" role="status"></p>
      <button type="button" class="fps-bench" data-act="saver" hidden>${t('fps.saver')}</button>
      <button type="button" class="fps-bench" data-act="benchmark">${t('bench.button')}</button>
      <footer><button type="button" data-act="undo">${t('fps.undo')}</button><button type="button" data-act="details">${t('fps.details')}</button></footer>`;
    const details = () => { this.toggle(false, false); this.game.openSettings(true); };
    this.panel.querySelectorAll<HTMLElement>('[data-level]').forEach((b) => {
      const q = b.dataset.level as Quality | 'custom' | 'auto';
      // vlastní úroveň se skládá v podrobném nastavení
      b.onclick = () => (q === 'custom' ? details() : q === 'auto' ? this.setAuto() : this.set(q));
    });
    const act = (name: string, run: () => void) => { this.panel.querySelector<HTMLElement>(`[data-act="${name}"]`)!.onclick = run; };
    act('close', () => this.toggle(false));
    act('undo', () => { this.undo(); focusFirst(this.panel); });
    act('details', details);
    act('saver', () => { this.set('high'); focusFirst(this.panel); });
    act('benchmark', () => this.game.openBenchmark());
    this.sync();
    this.stats();
  }

  private sync(): void {
    const now = { ...graphicsOf(this.game.settings), autoQuality: this.game.settings.autoQuality };
    const pressed = now.autoQuality ? 'auto' : now.quality;
    this.panel.querySelectorAll<HTMLElement>('[data-level]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.level === pressed)));
    const before = this.before;
    this.panel.querySelector<HTMLButtonElement>('[data-act="undo"]')!.hidden = !before
      || (Object.keys(before) as (keyof typeof before)[]).every((k) => k === 'qualityChosen' || before[k] === now[k]);
  }

  private stats(): void {
    const out = (id: string, text: string) => {
      const el = this.panel.querySelector(`[data-out="${id}"]`)!;
      if (el.textContent !== text) el.textContent = text;
    };
    const { settings, telemetry, view } = this.game, preparing = isUltra(settings) && !view.ultra;
    const s = telemetry.frames.stats(), measuring = this.settle > 0 || s.frames < 10;
    out('fps', String(this.fps || '–'));
    out('unit', t('fps.unit', { count: this.fps }));
    out('state', this.state ? t(`fps.state.${this.state}`) : '');
    this.panel.dataset.state = this.state ?? '';
    const ms = (n: number) => (measuring ? '–' : t('fps.ms', { n: fmtNum(n, 1, 1) }));
    out('avg', ms(s.avgMs));
    out('p95', ms(s.p95Ms));
    const note = this.panel.querySelector('.fps-note')!, slow = this.counter.slowMs >= SLOW_LONG_MS && !preparing;
    this.panel.querySelector<HTMLElement>('[data-act="benchmark"]')!.classList.toggle('fps-wanted', slow);
    const loading = ultraMode.progress;
    this.panel.querySelector<HTMLElement>('[data-act="saver"]')!.hidden = loading === null || !saveData();
    // úsporný start musí být vidět i na pomalém stroji; na benchmark upozorní zvýrazněné tlačítko
    const economy = settings.autoQuality && this.game.autoEconomy;
    const text = loading !== null ? t('fps.loadingUltra', { p: fmtPct(loading) }) : preparing ? t('fps.preparing') : economy ? t('set.auto.economy') : slow ? t('fps.slowLong') : measuring ? t('fps.measuring')
      : settings.autoQuality ? t('set.auto.note')
      : settings.quality === 'custom' ? '' : t(`set.q.${settings.quality}.note`);
    if (note.textContent !== text) note.textContent = text;
  }
}
