// Asi 30sekundový filmový průlet v otevřené simulaci: tři záběry ve Vysoké, živé FPS a doporučení. Po skončení se vrátí
// poloha, čas, počasí i nastavení (Game.beginFlight); nové načtení nepotřebuje.
import type { Game } from '../core/Game';
import { freshMemory, writeAutoMemory } from '../core/autoMemory';
import { buildId } from '../core/diagnostics';
import { links } from '../core/links';
import type { WeatherType } from '../city/weatherModel';
import { toLocal } from '../geo/proj';
import { fmtNum, onLanguageChange, t, type TKey } from '../i18n';
import { deviceInfo, safeStorage } from '../settings/device';
import { applyPreset, detectQuality, graphicsOf, type GraphicsSettings, type Settings } from '../settings/Settings';
import { isSoftwareRenderer } from '../settings/browserSupport';
import { NO_FALLS } from '../settings/startGuard';
import { saveFalls } from '../settings/startRuns';
import { choiceSettings, type StartChoice } from '../settings/startChoice';
import { overlay } from '../ui/Menus';
import { showReport } from '../ui/ReportScreen';
import { recommend } from './recommend';
import { issueUrl, reportData, reportText, type Outcome } from './report';
import { refreshRate, summarize, type Summary } from './stats';
import './flight.css';

interface Shot {
  id: 'square' | 'bridge' | 'castle';
  /** odkud kam kamera jede (zeměpisná šířka a délka) a její výška nad zemí v metrech */
  from: readonly [number, number];
  to: readonly [number, number];
  height: number;
  /** pohled na začátku a na konci, radiány; 0 = jih, π/2 = východ */
  yaw: readonly [number, number];
  pitch: number;
  hour: number;
  weather: WeatherType;
}

const SHOTS: readonly Shot[] = [
  // Staroměstské náměstí s davem v podvečer
  { id: 'square', from: [50.08745, 14.42070], to: [50.08740, 14.42125], height: 1.7, yaw: [0.6, 2.4], pitch: 0.02, hour: 11, weather: 'clear' },
  // Karlův most, hladina a Hrad za nízkého Slunce
  { id: 'bridge', from: [50.08624, 14.41319], to: [50.08643, 14.41180], height: 3, yaw: [-2.0, -1.2], pitch: 0.03, hour: 15, weather: 'cloudy' },
  // průlet nad Malou Stranou k Hradu
  { id: 'castle', from: [50.08620, 14.40950], to: [50.08900, 14.40420], height: 110, yaw: [-2.1, -1.7], pitch: 0.16, hour: 14, weather: 'clear' },
];

/** měřený záběr; spolu s přípravou vychází průlet asi na 30 s */
const SHOT_S = 7.5;
/** tento díl záběru kamera popojede už během načítání; měří se vždy stejný zbytek */
const DRIFT = 0.25;
/** splněný cíl v hlášení */
const SMOOTH_GOAL = 55;
/** nejdelší čekání na okolí před záběrem; první se stahuje, další už jsou poblíž */
const SETTLE_S = [6, 2.5, 2.5];

class Stopped extends Error {}

/** jen grafika, bez `quality` a `qualityChosen`: ty hlášení nese zvlášť nebo vůbec */
function graphicsFor(s: Settings): GraphicsSettings {
  const { quality: _quality, qualityChosen: _chosen, ...graphics } = graphicsOf(s);
  return graphics;
}

export function startFlight(game: Game): void { void new Flight(game).run(); }

/** po dvou snímcích je předchozí stav stránky opravdu na obrazovce */
const afterPaint = (run: () => void): void => { requestAnimationFrame(() => requestAnimationFrame(() => run())); };

const mix = (a: number, b: number, k: number): number => a + (b - a) * k;

class Flight {
  private readonly el = overlay('flight');
  /** nastavení před průletem; dočasné změny se neukládají */
  private readonly original: Settings;
  private shot = SHOTS[0];
  private from: [number, number] = [0, 0];
  private to: [number, number] = [0, 0];
  private at = 0;
  private lastRaf = 0;
  private fps = 0;
  private stopped = false;
  private hidden = false;
  private samples: { raf: number[]; cpu: number[] } | null = null;
  private next: ((ms: number) => void) | null = null;
  private view: (() => void) | null = null;
  private readonly restore: () => void;
  private readonly keys: (e: KeyboardEvent) => void;
  private readonly visibility = (): void => { this.hidden = true; };
  private readonly relabel = (): void => this.view?.();
  /** klepnutí mimo tlačítka nesmí zamknout myš */
  private readonly unlock = (): void => this.game.input.unlock();

  constructor(private readonly game: Game) {
    this.original = { ...game.settings };
    this.restore = game.beginFlight();
    document.body.classList.add('benchmarking');
    // simulace pod obrazovkou nesmí reagovat na klávesy; Tab, mezerník a Enter patří tlačítkům
    this.keys = (e) => {
      if (document.getElementById('report')?.classList.contains('hidden') === false) return;
      if (e.code === 'Escape') { e.preventDefault(); this.finish(); }
      if (!['Tab', 'Enter', 'Space'].includes(e.code) || !this.el.contains(document.activeElement)) e.stopImmediatePropagation();
    };
    window.addEventListener('keydown', this.keys, true);
    document.addEventListener('visibilitychange', this.visibility);
    document.addEventListener('pointerlockchange', this.unlock);
    this.el.addEventListener('keydown', (e) => e.stopPropagation());
    onLanguageChange.push(this.relabel);
  }

  /** zavře průlet a vrátí simulaci; `apply` pak uloží doporučené nastavení */
  private finish(apply?: Settings): void {
    if (this.stopped) return;
    this.stopped = true;
    this.next?.(0);
    this.view = null;
    // změna úrovně chvíli trvá: hláška se musí vykreslit dřív, než se hlavní vlákno zaměstná
    this.show(`<p class="flight-wait" id="flight-title" role="status">${t('flight.back')}</p>`);
    afterPaint(() => {
      // obnova ještě s nastaveným director, aby se dočasné hodnoty neuložily
      this.restore();
      this.game.director = null;
      this.game.askQuality = false;
      if (apply) this.game.setSettings({ ...apply, language: this.game.settings.language });
      afterPaint(() => this.close());
    });
  }

  private close(): void {
    window.removeEventListener('keydown', this.keys, true);
    document.removeEventListener('visibilitychange', this.visibility);
    document.removeEventListener('pointerlockchange', this.unlock);
    onLanguageChange.splice(onLanguageChange.indexOf(this.relabel), 1);
    document.body.classList.remove('benchmarking');
    this.el.remove();
  }

  private show(html: string, live = false): void {
    this.el.classList.toggle('flight-live', live);
    this.el.classList.remove('hidden');
    this.el.innerHTML = `<div class="menu-panel flight-panel" role="dialog" aria-modal="true" aria-labelledby="flight-title">${html}</div>`;
    this.el.querySelector<HTMLElement>('[data-first]')?.focus({ preventScroll: true });
  }
  private on(act: string, run: () => void): void {
    const b = this.el.querySelector<HTMLElement>(`[data-act="${act}"]`);
    if (b) b.onclick = run;
  }

  // ---------- smyčka simulace (Game.director) ----------

  camera(): void {
    const { game, shot, at } = this, x = mix(this.from[0], this.to[0], at), z = mix(this.from[1], this.to[1], at), yaw = mix(shot.yaw[0], shot.yaw[1], at);
    const ground = game.collision.groundAt(x, z), p = game.player;
    p.pos.set(x, ground.y, z);
    p.vel.set(0, 0, 0);
    p.avatar.root.visible = false;
    const eye = Math.max(ground.y, ground.water ? ground.level : ground.y) + shot.height;
    game.camera.position.set(x, eye, z);
    game.camera.lookAt(x + Math.sin(yaw) * 10, eye - Math.tan(shot.pitch) * 10, z + Math.cos(yaw) * 10);
  }

  frame(rafTime: number, cpuMs: number): void {
    const ms = this.lastRaf ? rafTime - this.lastRaf : 0;
    this.lastRaf = rafTime;
    if (ms > 0) this.fps = this.fps ? mix(this.fps, 1000 / ms, 0.1) : 1000 / ms;
    if (this.samples && ms > 0) { this.samples.raf.push(ms); this.samples.cpu.push(cpuMs); }
    this.next?.(ms);
  }

  private tick(): Promise<number> {
    if (this.stopped) return Promise.reject(new Stopped());
    return new Promise((resolve, reject) => { this.next = (ms) => { this.next = null; if (this.stopped) reject(new Stopped()); else resolve(ms); }; });
  }

  // ---------- průlet ----------

  private enter(shot: Shot): void {
    const { game } = this, w = game.city.weather;
    this.shot = shot;
    this.at = 0;
    this.from = toLocal(...shot.from);
    this.to = toLocal(...shot.to);
    game.player.spawn(this.from[0], this.from[1], shot.yaw[0]);
    game.time.seconds = shot.hour * 3600;
    w.force(shot.weather, 48, true);
    w.wet = 0;
    w.snowCover = 0;
  }

  /** okolí a překlad shaderů se do výsledku nepočítají */
  private async settle(cap: number): Promise<void> {
    const { game } = this, t0 = performance.now(), p = game.player.pos;
    let programs = -1, calm = t0;
    for (;;) {
      await this.tick();
      this.at = Math.min(DRIFT, (performance.now() - t0) / 1000 / SHOT_S);
      const now = performance.now(), count = game.renderer.info.programs?.length ?? 0;
      const ready = !game.world.missingAround(p.x, p.z).missing && !game.world.lodPending && !game.terrain.uploading
        && (game.city.lamps.on.value === 0 || !game.city.lamps.pending);
      if (!ready || count !== programs) { programs = count; calm = now; }
      if ((now - calm > 400 && this.at >= DRIFT) || now - t0 >= cap * 1000) return;
    }
  }

  private async measure(progress: (at: number) => void): Promise<{ raf: number[]; cpu: number[] }> {
    for (;;) {
      this.hidden = false;
      const samples = this.samples = { raf: [] as number[], cpu: [] as number[] }, t0 = performance.now();
      this.lastRaf = 0;
      for (let spent = 0; spent < SHOT_S && !this.hidden;) {
        await this.tick();
        spent = (performance.now() - t0) / 1000;
        // cesta závisí na čase, ne na počtu snímků: rychlý i pomalý stroj vidí totéž
        this.at = Math.min(1, DRIFT + (1 - DRIFT) * spent / SHOT_S);
        progress(Math.min(1, spent / SHOT_S));
      }
      this.samples = null;
      // skrytou kartu prohlížeč brzdí: po návratu se záběr měří znovu
      if (!this.hidden) return samples;
    }
  }

  private progress(done: number, shot: Shot): void {
    const set = (sel: string, text: string): void => { const e = this.el.querySelector(sel); if (e && e.textContent !== text) e.textContent = text; };
    set('.flight-scene', t(`flight.shot.${shot.id}`));
    set('.flight-fps', this.fps ? t('fps.value', { n: Math.round(this.fps) }) : '');
    const bar = this.el.querySelector('progress');
    if (bar) bar.value = done;
  }

  /** první záběr se chystá dlouho: velký panel uprostřed, za letu jen proužek v rohu */
  private waiting(): void {
    this.view = () => this.waiting();
    this.show(`<h2 id="flight-title">${t('flight.title')}</h2><p class="flight-wait" role="status">${t('flight.preparing')}</p><progress></progress>
      <div class="menu-buttons"><button class="secondary" data-act="skip" data-first>${t('flight.skip')}</button></div>`);
    this.on('skip', () => this.finish());
  }

  private live(): void {
    this.view = () => this.live();
    this.show(`<p class="flight-scene" id="flight-title" role="status">${t('flight.preparing')}</p><span class="flight-fps"></span>
      <button class="secondary flight-skip" data-act="skip" data-first>${t('flight.skip')}</button><progress max="1"></progress>`, true);
    this.on('skip', () => this.finish());
  }

  async run(): Promise<void> {
    this.waiting();
    const game = this.game;
    game.director = this;
    // stejná úroveň na každém zařízení, bez stahování dat Ultra
    game.setSettings({ ...applyPreset(this.original, 'high'), autoResolution: false, autoQuality: false, fpsLimit: 0, weather: 'climate' });
    let wake: WakeLockSentinel | null = null;
    const all = { raf: [] as number[], cpu: [] as number[] };
    try {
      wake = await navigator.wakeLock?.request('screen').catch(() => null) ?? null;
      for (const [i, shot] of SHOTS.entries()) {
        this.enter(shot);
        if (i) {
          this.el.querySelector('.flight-scene')!.textContent = t('flight.next');
          this.el.querySelector('.flight-fps')!.textContent = '';
        }
        await this.settle(SETTLE_S[i]);
        if (!i) this.live();
        const samples = await this.measure((at) => this.progress((i + at) / SHOTS.length, shot));
        all.raf.push(...samples.raf);
        all.cpu.push(...samples.cpu);
      }
      this.result(summarize({ ...all, gpu: [] }), refreshRate(all.raf));
    } catch (error) {
      if (!(error instanceof Stopped)) { console.error('Průlet:', error); this.finish(); }
    } finally {
      void wake?.release().catch(() => {});
    }
  }

  private result(s: Summary, refresh: number): void {
    const game = this.game, info = deviceInfo(game.renderer.getContext());
    const pick = recommend(s, detectQuality(info) === 'ultra', isSoftwareRenderer(info.gpu));
    const label = (c: StartChoice): string => t(`choice.${c}`);
    this.view = () => this.result(s, refresh);
    this.show(`<h2 id="flight-title">${t('flight.result', { level: label(pick) })}</h2>
      <p>${t(`flight.why.${pick}` as TKey)}</p>
      <p class="menu-hint">${t('flight.fps', { fps: fmtNum(s.fps, 0), low: fmtNum(s.low1, 0) })}</p>
      <div class="menu-buttons"><button data-act="apply" data-first>${t('flight.apply')}</button>
      <button class="secondary" data-act="keep">${t('flight.keep')}</button><button class="secondary" data-act="report">${t('flight.report')}</button></div>`);
    const chosen = choiceSettings(this.original, pick, game.performanceBase, true);
    this.on('apply', () => {
      // stupně z dřívějška patří k jinému základu, Auto se s doporučením učí znovu
      if (chosen.autoQuality) writeAutoMemory(safeStorage(), freshMemory(''));
      saveFalls(safeStorage(), NO_FALLS);
      this.finish(chosen);
    });
    this.on('keep', () => this.finish());
    this.on('report', () => {
      const { ultraOff } = chosen;
      const outcome: Outcome = {
        kind: 'quick', goal: 60, refresh, gpuTimer: false, unsteady: false, held: s.fps >= SMOOTH_GOAL, loadSeconds: game.loadStats.bootMs / 1000, memoryMb: null,
        quality: chosen.quality, graphics: { ...graphicsFor(chosen), ultraOff }, route: s, routeFull: true, levels: { high: s }, parts: {},
      };
      const data = reportData(outcome, { ...info, userAgent: navigator.userAgent, screen: [screen.width, screen.height], view: [innerWidth, innerHeight], pixelRatio: devicePixelRatio }, buildId());
      const text = reportText(data, pick === 'performance');
      this.el.classList.add('hidden');
      showReport(text, () => { this.el.classList.remove('hidden'); this.el.querySelector<HTMLElement>('[data-act="report"]')?.focus(); }, links.report ? issueUrl(links.report, data, text) : undefined, 'bench.report.title');
    });
  }
}
