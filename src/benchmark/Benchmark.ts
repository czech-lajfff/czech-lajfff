// Obrazovka benchmarku na jednorázové stránce ?benchmark: výběr cíle, průběh, výsledek a hlášení.
import type { Game } from '../core/Game';
import { freshMemory, writeAutoMemory } from '../core/autoMemory';
import { buildId } from '../core/diagnostics';
import { links } from '../core/links';
import { fmtNum, onLanguageChange, t, type TKey } from '../i18n';
import { deviceInfo, safeStorage } from '../settings/device';
import { NO_FALLS } from '../settings/startGuard';
import { saveFalls } from '../settings/startRuns';
import { PART_IDS, partName, saveCosts, type UltraPart } from '../settings/graphicsParts';
import { applyPreset, QUALITIES, saveSettings, type Quality, type Settings } from '../settings/Settings';
import { overlay } from '../ui/Menus';
import { showReport } from '../ui/ReportScreen';
import { GOALS, holds, suggestAuto, targetFps, type Goal } from './advice';
import { issueUrl, reportData, reportText, type Outcome } from './report';
import { sceneName } from './route';
import { BenchmarkSafety, isOutOfMemory, planLevels, type Plan } from './safety';
import { Aborted, Runner, type Progress } from './Runner';
import { backHref } from './world';
import './benchmark.css';

type Kind = Outcome['kind'];

export function startBenchmark(game: Game): void { new Benchmark(game).intro(); }

class Benchmark {
  private readonly el = overlay('benchmark');
  /** nastavení před benchmarkem; dočasné změny se neukládají, takže přerušení nic nevrací */
  private readonly original: Settings;
  /** v čem stránka běží mimo měření: nikdy ne Ultra (safety.ts) */
  private readonly start: Settings;
  private readonly safety = new BenchmarkSafety(safeStorage());
  /** zkusit i úrovně, které by se kvůli paměti vynechaly */
  private all = false;
  private goal: Goal = 60;
  private kind: Kind = 'quick';
  private runner: Runner | null = null;
  /** zaškrtnutí „zapnout i Auto“ u výsledku, kde se nabízí */
  private auto = true;
  private view: () => void = () => this.intro();

  constructor(private readonly game: Game) {
    this.start = { ...game.settings };
    this.original = { ...game.ownSettings };
    window.addEventListener('pagehide', () => this.safety.away(true));
    document.addEventListener('visibilitychange', () => this.safety.away(document.hidden));
    game.renderer.domElement.addEventListener('webglcontextlost', () => { if (!document.hidden) this.safety.lost(); });
    if (game.touch) this.goal = 30;
    document.body.classList.add('benchmarking');
    // simulace pod obrazovkou nesmí reagovat na klávesy; Tab, mezerník a Enter patří tlačítkům
    window.addEventListener('keydown', (e) => {
      if (document.getElementById('report')?.classList.contains('hidden') === false) return;
      if (e.code === 'Escape') { e.preventDefault(); this.runner?.abort(); }
      if (!['Tab', 'Enter', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code) || !this.el.contains(document.activeElement)) e.stopImmediatePropagation();
    }, true);
    this.el.addEventListener('keydown', (e) => e.stopPropagation());
    onLanguageChange.push(() => { if (!this.runner) this.view(); });
  }

  private show(html: string, running = false): void {
    this.el.classList.toggle('bench-live', running);
    this.el.classList.remove('hidden');
    this.el.innerHTML = `<div class="menu-panel bench-panel" role="dialog" aria-modal="true" aria-labelledby="bench-title">${html}</div>`;
    this.el.querySelector<HTMLElement>('[data-first]')?.focus({ preventScroll: true });
  }
  private on(act: string, run: () => void): void {
    const b = this.el.querySelector<HTMLElement>(`[data-act="${act}"]`);
    if (b) b.onclick = run;
  }
  private readonly leave = (): void => { location.assign(backHref(location.search, location.pathname)); };

  private plan(all = this.all): Plan { return planLevels(deviceInfo(this.game.renderer.getContext()).memory, this.safety.failed, all); }

  intro(note?: TKey): void {
    this.view = () => this.intro(note);
    const { reason, levels } = this.plan(false), { failed, safe } = this.safety, name = (q: Quality): string => t(`set.q.${q}`);
    const limits = !reason ? '' : `<div class="bench-warn"><p>${reason === 'crash' ? t('bench.skip.crash', { level: name(failed!), top: name(levels[0]) }) : t('bench.skip.memory', { top: name(levels[0]) })}
      ${safe ? t('bench.safe', { level: name(safe.quality), fps: fmtNum(safe.fps, 0) }) : ''}</p>
      <label><input type="checkbox" name="all" ${this.all ? 'checked' : ''}> ${t('bench.skip.all')}</label></div>`;
    const radio = <V extends string | number>(name: string, legend: TKey, values: readonly V[], value: V): string => `<fieldset><legend>${t(legend)}</legend>${
      values.map((v) => `<label><input type="radio" name="${name}" value="${v}" ${v === value ? 'checked' : ''}> ${t(`${name}.${v}` as TKey)}</label>`).join('')}</fieldset>`;
    this.show(`<div class="bench-body"><h2 id="bench-title">${t(this.game.touch ? 'bench.title.touch' : 'bench.title')}</h2>
      ${note ? `<p role="status"><b>${t(note)}</b></p>` : ''}
      ${limits}<p>${t('bench.intro')}</p><p class="menu-hint">${t('bench.advice')}</p>
      ${radio('bench.goal', 'bench.goal', GOALS, this.goal)}${radio<Kind>('bench.kind', 'bench.kind', ['quick', 'full'], this.kind)}</div>
      <div class="menu-buttons"><button data-act="start" data-first>${t(note ? 'bench.again' : 'bench.start')}</button>
      ${safe ? `<button class="secondary" data-act="safe">${t('bench.safe.apply', { level: name(safe.quality) })}</button>` : ''}
      <button class="secondary" data-act="back">${t('bench.back')}</button></div>`);
    this.el.querySelectorAll<HTMLInputElement>('input').forEach((i) => {
      i.onchange = () => {
        if (i.name === 'bench.goal') this.goal = GOALS.find((g) => String(g) === i.value)!;
        else if (i.name === 'all') this.all = i.checked;
        else this.kind = i.value as Kind;
      };
    });
    this.on('start', () => { void this.run(); });
    this.on('back', this.leave);
    this.on('safe', () => {
      saveSettings(safeStorage(), { ...applyPreset(this.original, safe!.quality), language: this.game.settings.language, qualityChosen: true, autoQuality: false });
      saveFalls(safeStorage(), NO_FALLS);
      this.leave();
    });
  }

  private async run(): Promise<void> {
    this.show(`<h2 id="bench-title" class="bench-step"></h2><p class="bench-scene" role="status"></p><progress max="1" value="0"></progress>
      <div class="menu-buttons"><span class="bench-fps"></span><button class="secondary" data-act="stop" data-first>${t('bench.stop')}</button></div>`, true);
    const set = (sel: string, text: string): void => { const e = this.el.querySelector(sel)!; if (e.textContent !== text) e.textContent = text; };
    const runner = this.runner = new Runner(this.game, this.original, this.safety, (p: Progress) => {
      set('.bench-step', t(`bench.step.${p.step}`));
      set('.bench-scene', p.step === 'load' ? t(p.ultra ? 'bench.loading' : 'bench.preparing') : t('bench.running', { scene: t(sceneName(p.scene)) }));
      set('.bench-fps', p.fps ? t('fps.value', { n: Math.round(p.fps) }) : '');
      this.el.querySelector('progress')!.value = p.done;
    });
    this.on('stop', () => runner.abort());
    this.game.director = runner;
    const plan = this.plan();
    let wake: WakeLockSentinel | null = null;
    try {
      // telefon by během měření zhasl; bez podpory se měří dál
      wake = await navigator.wakeLock?.request('screen').catch(() => null) ?? null;
      const outcome = await runner.run(this.kind, this.goal, plan.levels);
      this.safety.passed(outcome.heavy ? plan.levels[1] : plan.levels[0]);
      this.runner = null;
      this.auto = true;
      this.result(outcome, outcome.heavy || !!plan.reason);
    } catch (error) {
      this.runner = null;
      if (!(error instanceof Aborted)) console.error('Benchmark:', error);
      if (isOutOfMemory(error)) this.safety.exhausted(); else this.safety.end();
      this.game.setSettings({ ...this.start });
      this.intro(error instanceof Aborted ? 'bench.stopped' : 'bench.failed');
    } finally {
      runner.dispose();
      void wake?.release().catch(() => {});
    }
  }

  private summary(o: Outcome): string {
    const { quality, graphics } = o;
    if (quality !== 'custom') return quality === 'ultra' ? t('bench.result.ultra') : t('bench.result.level', { level: t(`set.q.${quality}`) });
    return graphics.ultraEffects ? t('bench.result.part', { parts: graphics.ultraOff.map((id) => t(partName(id))).join(', ') }) : t('bench.result.light');
  }

  /** `limited`: vyšší úrovně se kvůli paměti neměřily */
  private result(o: Outcome, limited = false): void {
    this.view = () => this.result(o, limited);
    saveCosts(safeStorage(), o.parts);
    const num = (n: number): string => fmtNum(n, 1), goal = targetFps(o.goal, o.refresh);
    const row = (name: string, s: Outcome['route']): string => `<tr><th scope="row">${name}</th><td>${num(s.fps)}</td><td>${num(s.low1)}</td><td>${t('fps.ms', { n: num(s.p95) })}</td></tr>`;
    const costs = Object.entries(o.parts).filter(([, ms]) => ms! >= 0.3).sort((a, b) => b[1]! - a[1]!).slice(0, 5);
    const ultra = o.levels.ultra, costsHint = costs.length > 0 && (o.unsteady || (!!ultra && !holds(ultra, goal)));
    const heldKey = o.held ? (o.routeFull === false ? 'bench.result.heldScene' : 'bench.result.held') : (o.routeFull === false ? 'bench.result.missedScene' : 'bench.result.missed');
    const info = deviceInfo(this.game.renderer.getContext()), offerAuto = suggestAuto(o);
    this.show(`<div class="bench-body" tabindex="0"><h2 id="bench-title">${t('bench.result')}</h2>
      <p class="bench-pick">${this.summary(o)}</p>
      <p>${t(heldKey, { fps: num(o.route.fps), goal })}</p>
      ${offerAuto ? `<label class="bench-auto"><input type="checkbox" name="auto" ${this.auto ? 'checked' : ''}> <span><b>${t('bench.auto')}</b> ${t('bench.auto.note')}</span></label>` : ''}
      ${limited ? `<p class="bench-warn">${t('bench.result.limited')}</p>` : ''}
      ${o.unsteady ? `<p class="bench-warn">${t('bench.result.unsteady')}</p>` : ''}
      ${/swiftshader|llvmpipe|softpipe|software|basic render/i.test(info.gpu ?? '') ? `<p class="bench-warn">${t('bench.result.software')}</p>` : ''}
      <table><thead><tr><th scope="col">${t('bench.col.level')}</th><th scope="col">${t('bench.col.fps')}</th><th scope="col">${t('bench.col.low')}</th><th scope="col">${t('bench.col.p95')}</th></tr></thead>
        <tbody>${row(t('bench.col.route'), o.route)}${[...QUALITIES].reverse().filter((q) => o.levels[q]?.frames).map((q: Quality) => row(t(`set.q.${q}`), o.levels[q]!)).join('')}</tbody></table>
      ${costs.length ? `<h3>${t('bench.costs')}</h3>${costsHint ? `<p class="bench-warn">${t('bench.costs.hint')}</p>` : ''}<ul>${costs.map(([id, ms]) => `<li>${t('bench.cost', { part: t(partName(id as UltraPart)), ms: num(ms!) })}</li>`).join('')}</ul>` : ''}</div>
      <div class="menu-buttons bench-choice"><button data-act="apply" data-first>${t('bench.apply')}</button><button class="secondary" data-act="keep">${t('bench.keep')}</button>
      <button class="secondary" data-act="report">${t('bench.report')}</button></div>`);
    const box = this.el.querySelector<HTMLInputElement>('input[name="auto"]');
    if (box) box.onchange = () => { this.auto = box.checked; };
    this.on('apply', () => {
      const autoQuality = offerAuto && this.auto;
      // stupně z dřívějška patří k jinému základu, Auto se s doporučením učí znovu
      if (autoQuality) writeAutoMemory(safeStorage(), freshMemory(''));
      const off = PART_IDS.filter((id) => o.graphics.ultraOff.includes(id));
      saveSettings(safeStorage(), { ...this.original, language: this.game.settings.language, ...o.graphics, ultraOff: off, quality: o.quality, qualityChosen: true, autoQuality, fpsLimit: o.goal === 30 ? 30 : 0 });
      saveFalls(safeStorage(), NO_FALLS);
      this.leave();
    });
    this.on('keep', this.leave);
    this.on('report', () => {
      const data = reportData(o, { ...info, userAgent: navigator.userAgent, screen: [screen.width, screen.height], view: [innerWidth, innerHeight], pixelRatio: devicePixelRatio }, buildId());
      const text = reportText(data, offerAuto);
      this.el.classList.add('hidden');
      showReport(text, () => { this.el.classList.remove('hidden'); this.el.querySelector<HTMLElement>('[data-act="report"]')?.focus(); }, links.report ? issueUrl(links.report, data, text) : undefined, 'bench.report.title');
    });
  }
}
