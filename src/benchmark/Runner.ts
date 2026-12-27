// Průběh benchmarku nad běžící simulací: kamera po trase, přepínání nastavení a měření snímků.
import type { Game } from '../core/Game';
import { toLocal } from '../geo/proj';
import { ultraMode } from '../render/ultraMode';
import { PART_IDS, ULTRA_PARTS, type UltraPart } from '../settings/graphicsParts';
import { QUALITY_PRESETS, type GraphicsSettings, type Quality, type Settings } from '../settings/Settings';
import { budgetMs, finished, highestHolding, ladder, nextAdvice, recommend, targetFps, worthMeasuringParts, type AdviceIn, type Goal, type Measured, type Verified } from './advice';
import type { Outcome } from './report';
import { heapTooBig, type BenchmarkSafety } from './safety';
import { mix, ROUTE, type Scene } from './route';
import { combine, drift, DRIFT_LIMIT, emptySamples, loadMs, refreshRate, summarize, type Load, type Samples, type Summary } from './stats';
import { BENCHMARK_DATE, reseed } from './world';

/** Napojení na smyčku simulace (`Game.director`). */
export interface Director {
  /** nastaví kameru po systémech hráče, před ořezem a vykreslením */
  camera(): void;
  render(draw: () => void): void;
  frame(rafTime: number, cpuMs: number): void;
  /** simulace skončila obrazovkou pádu */
  crash(): void;
}

export class Aborted extends Error {}

/** `ultra`: při přípravě se stahují data Ultra */
export interface Progress { ultra: boolean; step: 'load' | 'levels' | 'parts' | 'verify'; scene: Scene['id']; done: number; fps: number }

interface Plan { scenes: readonly Scene[]; seconds: number; partSeconds: number; settleCap: number; partsUntil: number; tries: number }
const PLANS: Record<Outcome['kind'], Plan> = {
  quick: { scenes: ROUTE.filter((s) => s.quick), seconds: 3, partSeconds: 1.2, settleCap: 8, partsUntil: 80, tries: 2 },
  full: { scenes: ROUTE, seconds: 5, partSeconds: 2.5, settleCap: 20, partsUntil: Infinity, tries: 4 },
};
/** stažení dat Ultra při první návštěvě, nejvýš (s); do času testu se nepočítá */
const LOAD_CAP = 120;
/** na pomalém stroji se měří déle, dokud není dost snímků, nejvýš ale tolikrát */
const MIN_FRAMES = 12, STRETCH = 4;
/** bez časovače karty se zátěž zjišťuje čekáním na dokreslení, to by zkreslilo rozestupy: měří se zvlášť */
const SYNC_SHARE = 0.4;

/** paměť JS v MB; jen Chromium, bez grafického procesu */
const heapMb = (): number | null => {
  const used = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize;
  return used ? Math.round(used / 1048576) : null;
};

export class Runner implements Director {
  private scene: Scene = ROUTE[0];
  private from: readonly [number, number] = [0, 0];
  private to: readonly [number, number] = [0, 0];
  /** poloha na trase scény 0–1 */
  private at = 0;
  private readonly gl: WebGL2RenderingContext;
  private readonly timer: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;
  private readonly queries: WebGLQuery[] = [];
  private samples: Samples | null = null;
  private sync = false;
  private waited = 0;
  private lastRaf = 0;
  private aborted = false;
  private hidden = false;
  /** dlouhé čekání na data Ultra už jednou vypršelo */
  private stuck = false;
  private next: ((ms: number) => void) | null = null;
  private fps = 0;
  private started = 0;

  constructor(private readonly game: Game, private readonly original: Settings, private readonly safety: BenchmarkSafety, private readonly progress: (p: Progress) => void) {
    this.gl = game.renderer.getContext() as WebGL2RenderingContext;
    this.timer = this.gl.getExtension('EXT_disjoint_timer_query_webgl2');
    document.addEventListener('visibilitychange', this.visibility);
  }

  private readonly visibility = (): void => { this.hidden = true; };

  /** přeruší měření při nejbližším snímku, i když je karta skrytá a snímky nechodí */
  abort(): void { this.aborted = true; this.next?.(0); }
  crash(): void { this.safety.lost(); }
  dispose(): void { document.removeEventListener('visibilitychange', this.visibility); }

  // ---------- smyčka simulace ----------

  camera(): void {
    const { game, scene, at } = this, x = mix(this.from[0], this.to[0], at), z = mix(this.from[1], this.to[1], at), yaw = mix(scene.yaw[0], scene.yaw[1], at);
    const ground = game.collision.groundAt(x, z), p = game.player;
    p.pos.set(x, ground.y, z);
    p.vel.set(0, 0, 0);
    p.avatar.root.visible = false;
    const eye = Math.max(ground.y, ground.water ? ground.level : ground.y) + scene.height;
    game.camera.position.set(x, eye, z);
    game.camera.lookAt(x + Math.sin(yaw) * 10, eye - Math.tan(scene.pitch) * 10, z + Math.cos(yaw) * 10);
  }

  render(draw: () => void): void {
    const { gl, timer } = this;
    this.waited = 0;
    if (!this.samples) { draw(); return; }
    if (timer) {
      if (this.queries.length > 8) { draw(); return; }
      const q = gl.createQuery()!;
      gl.beginQuery(timer.TIME_ELAPSED_EXT, q);
      try { draw(); } finally { gl.endQuery(timer.TIME_ELAPSED_EXT); this.queries.push(q); }
      return;
    }
    draw();
    if (!this.sync) return;
    const t0 = performance.now();
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, this.pixel);
    this.waited = performance.now() - t0;
    this.samples.gpu.push(this.waited);
  }
  private readonly pixel = new Uint8Array(4);

  frame(rafTime: number, cpuMs: number): void {
    const ms = this.lastRaf ? rafTime - this.lastRaf : 0;
    this.lastRaf = rafTime;
    if (ms > 0) this.fps = this.fps ? mix(this.fps, 1000 / ms, 0.1) : 1000 / ms;
    this.poll();
    if (this.samples) {
      if (!this.sync && ms > 0) this.samples.raf.push(ms);
      this.samples.cpu.push(cpuMs - this.waited);
    }
    this.next?.(ms);
  }

  private poll(): void {
    const { gl, timer, queries } = this;
    while (timer && queries.length && gl.getQueryParameter(queries[0], gl.QUERY_RESULT_AVAILABLE)) {
      const q = queries.shift()!;
      if (!gl.getParameter(timer.GPU_DISJOINT_EXT)) this.samples?.gpu.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6);
      gl.deleteQuery(q);
    }
  }

  /** další snímek; vrací jeho dobu */
  private tick(): Promise<number> {
    if (this.aborted) return Promise.reject(new Aborted());
    return new Promise((resolve, reject) => { this.next = (ms) => { this.next = null; if (this.aborted) reject(new Aborted()); else resolve(ms); }; });
  }

  // ---------- kroky ----------

  /** přesune kameru do scény; vlastní měření čeká v `settle` */
  private enter(scene: Scene): void {
    const { game } = this, w = game.city.weather;
    this.scene = scene;
    this.at = 0;
    this.from = toLocal(...scene.from);
    this.to = toLocal(...scene.to);
    reseed();
    game.player.spawn(this.from[0], this.from[1], scene.yaw[0]);
    game.time.setDate(...BENCHMARK_DATE);
    game.time.seconds = scene.hour * 3600;
    w.force(scene.weather, 48, true);
    w.wet = scene.wet ?? 0;
    w.snowCover = scene.snow ?? 0;
  }

  /**
   * Zahřátí, které se do výsledku nepočítá: město kolem kamery, data Ultra, lampy a překlad shaderů. Dokud se data Ultra
   * nahrávají, čeká i déle než `cap`: pomalý stroj by jinak měřil běžná auta místo podrobných. Dlouhé čekání vyprší jen jednou,
   * potom platí `cap` a výsledek se označí jako neúplný.
   */
  private async settle(min: number, cap: number, ultra: boolean): Promise<void> {
    const { game } = this, t0 = performance.now(), p = game.player.pos;
    let programs = -1, calm = 0;
    this.lastRaf = 0;
    for (;;) {
      await this.tick();
      const now = performance.now(), count = game.renderer.info.programs?.length ?? 0;
      const ready = !game.world.missingAround(p.x, p.z).missing && !game.world.lodPending && !game.terrain.uploading
        && (!ultra || (game.view.ultra && !ultraMode.loading)) && (game.city.lamps.on.value === 0 || !game.city.lamps.pending);
      if (!ready || count !== programs) { programs = count; calm = now; }
      const spent = (now - t0) / 1000;
      if (spent >= min && now - calm > 500) return;
      const loading = ultra && ultraMode.loading;
      if (spent >= (loading && !this.stuck ? LOAD_CAP : cap)) { this.stuck ||= loading; return; }
    }
  }

  private async measure(seconds: number): Promise<Samples> {
    for (;;) {
      this.hidden = false;
      const samples = this.samples = emptySamples(), t0 = performance.now();
      this.sync = false;
      this.lastRaf = 0;
      try {
        for (;;) {
          await this.tick();
          const spent = (performance.now() - t0) / 1000;
          // cesta závisí na čase, ne na počtu snímků: rychlý i pomalý stroj vidí totéž
          this.at = Math.min(1, spent / seconds);
          this.sync = !this.timer && spent >= seconds * (1 - SYNC_SHARE) && samples.raf.length >= 3;
          if (spent >= seconds && (samples.cpu.length >= MIN_FRAMES || spent >= seconds * STRETCH)) break;
        }
        // výsledky z karty chodí o pár snímků později
        for (let i = 0; i < 8 && this.queries.length; i++) await this.tick();
      } finally { this.samples = null; this.sync = false; }
      if (!this.hidden) return samples;
      // skrytou kartu prohlížeč brzdí: počkat na návrat a měřit znovu
      this.lastRaf = 0;
    }
  }

  private apply(g: GraphicsSettings): void {
    // skutečná úroveň: podle ní se řídí i dohled silnic a lampy, jako vlastní by Nízká a Střední vyšly těžší
    this.game.setSettings({ ...this.original, ...g, autoResolution: false, autoQuality: false, fpsLimit: 0, quality: finished(g).quality, weather: 'climate' });
  }

  /** `levels` od nejvyšší; Ultra se měří až po ostatních, aby po pádu bylo z čeho doporučit */
  async run(kind: Outcome['kind'], goal: Goal, levels: readonly Quality[]): Promise<Outcome> {
    const plan = PLANS[kind], { scenes } = plan, elapsed = (): number => (performance.now() - this.started) / 1000;
    this.started = performance.now();
    const total = kind === 'quick' ? 135 : 510;
    const report = (step: Progress['step']): void => this.progress({ step, ultra: ultraMode.active, scene: this.scene.id, done: Math.min(0.99, elapsed() / total), fps: this.fps });
    const samples: Record<Quality, Map<Scene, Samples>> = { ultra: new Map(), high: new Map(), medium: new Map(), low: new Map() };
    const heaviest = (q: Quality): Scene => [...samples[q]].map(([s, x]) => [s, loadMs(summarize(x))] as const).reduce((a, b) => (b[1] > a[1] ? b : a))[0];
    const level = async (q: Quality, scene: Scene): Promise<void> => {
      this.apply(QUALITY_PRESETS[q]);
      this.at = 0;
      report('levels');
      await this.settle(1.2, plan.settleCap, q === 'ultra');
      report('levels');
      samples[q].set(scene, await this.measure(plan.seconds));
    };

    // 1. úrovně bez Ultra
    const basic = levels.filter((q) => q !== 'ultra'), first = basic[0];
    this.safety.begin(first);
    this.enter(scenes[0]);
    this.apply(QUALITY_PRESETS[first]);
    report('load');
    await this.settle(0, LOAD_CAP, false);
    this.started = performance.now();
    for (const scene of scenes) {
      this.enter(scene);
      for (const q of kind === 'full' ? basic : [first]) await level(q, scene);
    }
    const basicWorst = heaviest(first);
    let worst = basicWorst;
    if (kind === 'quick' && basic.length > 1) {
      if (this.scene !== worst) this.enter(worst);
      for (const q of basic.slice(1)) await level(q, worst);
    }
    const refresh = refreshRate(samples.low.get(worst)!.raf.concat(...[...samples.medium.values()].map((s) => s.raf)));
    const target = targetFps(goal, refresh), budget = budgetMs(goal, refresh), period = 1000 / refresh;
    // o kolik je skutečný rozestup delší než naměřená zátěž; na hranici obnovy displeje to poznat nejde
    let overhead = 1;
    const real = (l: Load): Load => ({ cpu: l.cpu * overhead, gpu: l.gpu * overhead });
    const collect = (top: Quality): Measured => {
      const at = (q: Quality): Summary => summarize(samples[q].get(worst) ?? samples[q].get(basicWorst)!), reference = at(top);
      overhead = reference.p50 > period * 1.25 && loadMs(reference) > 0 ? Math.min(1.6, Math.max(1, reference.p50 / loadMs(reference))) : 1;
      return { levels: Object.fromEntries(levels.filter((q) => samples[q].size).map((q) => [q, real(at(q))])), parts: {} };
    };
    let measured = collect(first);

    // 2. Ultra. Její data se při první návštěvě teprve stahují; bez nich by úroveň vyšla lehčí, než je
    let heavy = false, heap: number | null = null;
    if (levels.includes('ultra')) {
      const summaries = Object.fromEntries(basic.filter((q) => samples[q].size).map((q) => [q, combine([...samples[q].values()])]));
      const holding = highestHolding(summaries, target);
      const options = ladder(measured, budget), { quality } = finished(options[recommend(options, budget)].graphics);
      const safe = holding && holding !== 'ultra' ? holding : quality === 'custom' || quality === 'ultra' ? 'low' : quality;
      this.safety.remember({ quality: safe, fps: combine([...samples[safe].values()]).fps });
      this.safety.begin('ultra');
      const t0 = performance.now();
      this.enter(scenes[0]);
      this.apply(QUALITY_PRESETS.ultra);
      report('load');
      this.stuck = false;
      await this.settle(0, LOAD_CAP, true);
      this.started += performance.now() - t0;
      heap = heapMb();
      heavy = heapTooBig(heap, (navigator as Navigator & { deviceMemory?: number }).deviceMemory);
      if (!heavy) {
        for (const scene of scenes) {
          this.enter(scene);
          await level('ultra', scene);
        }
        worst = heaviest('ultra');
        measured = collect('ultra');
      }
    }

    // 3. cena prvků Ultra po jednom v nejnáročnější scéně; v rychlém testu jen když je co ubírat
    let unsteady = false;
    if (worthMeasuringParts(measured.levels.ultra, budget, kind === 'full')) {
      if (this.scene !== worst) this.enter(worst);
      const probe = async (off: readonly UltraPart[]): Promise<Load> => {
        this.apply({ ...QUALITY_PRESETS.ultra, ultraOff: off });
        report('parts');
        const slow = off.some((id) => 'slow' in ULTRA_PARTS[id]);
        await this.settle(slow || !off.length ? 0.8 : 0.3, plan.settleCap, true);
        report('parts');
        return real(summarize(await this.measure(plan.partSeconds)));
      };
      const guess = (id: UltraPart): number => ULTRA_PARTS[id].cost.gpu + ULTRA_PARTS[id].cost.cpu;
      const order = [...PART_IDS].sort((a, b) => guess(b) - guess(a));
      let base = await probe([]);
      for (const [i, id] of order.entries()) {
        if (elapsed() > plan.partsUntil) break;
        if (i && i % 6 === 0) {
          const again = await probe([]);
          unsteady ||= drift(base, again) > DRIFT_LIMIT;
          base = again;
        }
        const without = await probe([id]);
        measured.parts[id] = { cpu: Math.max(0, base.cpu - without.cpu), gpu: Math.max(0, base.gpu - without.gpu) };
      }
      const last = await probe([]);
      unsteady ||= drift(base, last) > DRIFT_LIMIT;
    }

    // 4. složit nastavení a ověřit ho celou trasou; doporučení nesmí být horší než změřená úroveň, která cíl drží
    const levelSummary = Object.fromEntries(levels.filter((q) => samples[q].size).map((q) => [q, combine([...samples[q].values()])])) as AdviceIn['levels'];
    const full = Object.fromEntries(levels.filter((q) => samples[q].size).map((q) => [q, samples[q].size >= scenes.length])) as AdviceIn['full'];
    const input: AdviceIn = { measured, levels: levelSummary, full, budget, target, tries: plan.tries };
    const verified: Verified[] = [];
    let pick = nextAdvice(input, verified);
    while (pick.verify) {
      const graphics = pick.verify;
      this.apply(graphics);
      const all: Samples[] = [];
      for (const scene of scenes) {
        this.enter(scene);
        report('verify');
        await this.settle(1, plan.settleCap, graphics.ultraEffects);
        report('verify');
        all.push(await this.measure(plan.seconds));
      }
      verified.push({ graphics, route: combine(all) });
      pick = nextAdvice(input, verified);
    }
    const chosen = pick.pick!, best = finished(chosen.graphics), { quality, ...graphics } = best;
    return {
      kind, goal, refresh, held: chosen.held, unsteady: unsteady || this.stuck, gpuTimer: !!this.timer, loadSeconds: this.game.loadStats.bootMs / 1000,
      memoryMb: heap ?? heapMb(), heavy, quality, graphics, route: chosen.route, routeFull: chosen.routeFull,
      levels: levelSummary,
      parts: Object.fromEntries(Object.entries(measured.parts).map(([id, c]) => [id, loadMs(c)])),
    };
  }
}
