// Přihláška vánočního trhu do úrovně Ultra (docs/ULTRA.md). Podrobný trh se stáhne, spočítá ve workeru, složí po krocích
// a přeloží až v ní. Do té doby stojí běžný trh, vymění se najednou.
import type { Object3D, Vector3 } from 'three';
import { loadLate } from '../../core/loadLate';
import { uploadBudget } from '../../core/uploadBudget';
import { ultraMode } from '../../render/ultraMode';
import type { MarketSite } from '../../world/Landmarks';
import type { StreetLamps } from '../StreetLamps';
import type { UltraMarket } from './christmasMarket';
import { MarketCrowd, type MarketCrowdContext } from './marketPeople';

/** klíč světel běžného trhu v mapě lamp */
const PLAIN_LIGHTS = 'market-plain';

/** s lidmi u pultů vrhá stín podrobnější postava jen do této vzdálenosti (m) */
const CROWD_SHADOW_DETAIL = 10;

// Podobně jako u památek se staví s předstihem. Stánky se poprvé objeví do 320 m; 380 m navíc pokryje
// běžný příjezd autem. Při rychlém příletu se přičtou čtyři sekundy přibližování, nejvýš 600 m.
const MARKET_BUILD = 700, MARKET_LEAD_S = 4, MAX_MARKET_LEAD = 600, CAMERA_JUMP = 250;

export type Steps = Generator<Promise<unknown> | void, void>;
/** čas na skládání v jednom snímku (ms); další krok začne, jen když se do něj ještě vejde */
const STEP_MS = 3;
/** když jsou poslední tři snímky delší než tolik ms (softwarové vykreslení), dostane skládání desetinu snímku, ať netrvá minuty */
const SLOW_FRAME_MS = 100;

/** Provádí kroky ve volném čase snímků. `pause` je zastaví, `run` naváže tam, kde skončily. */
export class StepRunner {
  private steps: Steps | null = null;
  private then: (() => void) | null = null;
  private stopped: (() => void) | null = null;
  private waiting = false;
  private frame = 0;
  private last = 0;
  /** délky posledních tří snímků; jediné zadrhnutí rozpočet nezvětší */
  private gaps = [0, 0, 0];
  constructor(private readonly schedule: (tick: (at: number) => void) => number = (f) => requestAnimationFrame(f), private readonly cancel: (id: number) => void = (id) => cancelAnimationFrame(id),
    private readonly now: () => number = () => performance.now()) {}

  /** rozběhne `steps` (tytéž znovu = pokračování) a po posledním zavolá `then`; když je zastaví `pause` nebo chyba, zavolá `stopped` */
  run(steps: Steps, then: () => void, stopped?: () => void): void {
    this.pause();
    if (steps !== this.steps) { this.steps = steps; this.waiting = false; }
    this.then = then;
    this.stopped = stopped ?? null;
    this.last = this.now();
    this.gaps = [0, 0, 0];
    this.next();
  }

  pause(): void { const { stopped } = this; this.halt(); stopped?.(); }

  discard(steps: Steps): void {
    if (this.steps === steps) {
      this.pause();
      this.steps = null;
      this.waiting = false;
    }
    steps.return();
  }

  private halt(): void { if (this.frame) this.cancel(this.frame); this.frame = 0; this.then = this.stopped = null; }

  private next(): void { if (this.then && !this.waiting && !this.frame) this.frame = this.schedule((at) => { this.frame = 0; uploadBudget.frame(at); this.tick(); }); }

  private tick(): void {
    const steps = this.steps!, from = this.now();
    this.gaps = [this.gaps[1], this.gaps[2], Math.min(1000, from - this.last)];
    this.last = from;
    const frame = Math.min(...this.gaps), end = from + (frame > SLOW_FRAME_MS ? frame / 10 : STEP_MS);
    do {
      let r: IteratorResult<Promise<unknown> | void, void>;
      try { r = steps.next(); } catch (error) { this.steps = null; this.pause(); console.error('Ultra: nahrávání po částech', error); return; }
      if (r.done) { const then = this.then; this.steps = null; this.halt(); then?.(); return; }
      if (r.value) {
        this.waiting = true;
        const go = () => { if (this.steps === steps) { this.waiting = false; this.last = this.now(); this.next(); } };
        r.value.then(go, go);
        return;
      }
    } while (this.now() < end);
    this.next();
  }
}

/** `prepare` přeloží shadery předem, aby výměna za hry neškubla; vrácenou funkci volá hra každý snímek (lidé na podrobném i běžném trhu) */
export function registerUltraMarket(site: MarketSite | null, lamps: StreetLamps, prepare: (o: Object3D) => Promise<unknown>, crowd: MarketCrowdContext, eye: () => Vector3): (dt: number) => void {
  if (!site) return () => {};
  interface Job {
    market: UltraMarket;
    /** zbývající skládání, null = hotovo */
    build: Steps | null;
    compile?: Steps;
  }
  let live: UltraMarket | null = null;
  /** lidé běžného trhu, v nízké úrovni nejsou */
  const people = new MarketCrowd(crowd, site.all, undefined, true);
  const runner = new StepRunner();
  let lastEye: Vector3 | null = null;
  let lead = 0;
  let registration: ReturnType<typeof ultraMode.register> | undefined;
  const inReach = (): boolean => {
    if (!site.shown()) return false;
    const camera = eye();
    const approach = lastEye?.equals(camera) ? lead : 0;
    return camera.distanceTo(site.tree) < MARKET_BUILD + approach;
  };
  const register = () => ultraMode.register<Job>({
    name: 'vánoční trh', part: 'street', needed: () => !!live || inReach(),
    load: async () => {
      const m = await import('./christmasMarket'), textures = await m.loadMarketTextures(), market = new m.UltraMarket(site, lamps, textures, crowd);
      return { market, build: market.build(await m.loadMarketShapes(market)) };
    },
    // slib skončí výměnou trhu, vypnutím i chybou: do té doby na trh čeká `ultraMode.loading` (benchmark)
    apply: (job) => new Promise<void>((end) => {
      const { market } = job, show = () => { try { live = market; market.setOpen(crowd.time().open); market.install(); } finally { end(); } };
      // po každém zapnutí se shadery ověří znovu, světla ani odlesky nemusí být stejné
      const compile = () => {
        if (!market.root) { end(); return; }
        job.compile = market.compile(prepare);
        runner.run(job.compile, () => { job.compile = undefined; show(); }, end);
      };
      if (job.build) runner.run(job.build, () => { job.build = null; compile(); }, end); else compile();
    }),
    remove: job => {
      live = null;
      runner.pause();
      if (job.compile) runner.discard(job.compile);
      job.compile = undefined;
      job.market.uninstall();
    },
    unload: job => {
      if (job.build) runner.discard(job.build);
      // Po vypršení mezipaměti projde další načtení znovu kontrolou dosahu.
      const off = registration;
      registration = undefined;
      off?.();
      void loadLate(() => import('./ultraTextures')).then(m => m.releaseUltraTextures()).catch((error: unknown) => {
        console.warn('Ultra: textury trhu se nepodařilo uvolnit.', error);
      });
    },
  });
  // slabé teplé světlo před pulty běžného trhu, stejnou mapou jako pouliční lampy (Ultra má vlastní, silnější)
  let lit = false;
  const light = (on: boolean) => {
    if (on === lit) return;
    lit = on;
    if (!on) { lamps.removeMapLights(PLAIN_LIGHTS); return; }
    lamps.addMapLights(PLAIN_LIGHTS, site.all.map((s) => ({ y: s.y, first: true, light: { x: s.x + Math.sin(s.heading) * 1.7, z: s.z + Math.cos(s.heading) * 1.7, h: 2.1, power: 0.6, color: [1, 0.62, 0.3], fan: null } })));
  };
  return (dt) => {
    if (!live && site.shown() && ultraMode.has('street')) {
      const camera = eye(), distance = camera.distanceTo(site.tree);
      const closing = lastEye && dt > 0 && lastEye.distanceToSquared(camera) < CAMERA_JUMP ** 2
        ? Math.max(0, lastEye.distanceTo(site.tree) - distance) / dt : 0;
      lead = Math.min(MAX_MARKET_LEAD, closing * MARKET_LEAD_S);
      if (lastEye) lastEye.copy(camera);
      else lastEye = camera.clone();
      if (registration) registration.refresh();
      else if (inReach()) registration = register();
    } else {
      lastEye = null;
      registration?.refresh();
    }
    const plain = !live && site.shown() && site.stalls === site.all, { open } = crowd.time();
    // mimo otevírací dobu spuštěné okenice a tma za pulty, řetězy na střechách a strom svítí dál
    site.setOpen(open);
    live?.setOpen(open);
    light(plain && open);
    people.update(dt, plain);
    crowd.reserve?.(people.list.length);
    // plné náměstí by překročilo rozpočet stínů: počet lidí se stínem zůstává, dál od hráče jen s hrubším obrysem
    crowd.people.shadowDetail = people.list.length ? CROWD_SHADOW_DETAIL : Infinity;
    live?.update(dt);
  };
}
