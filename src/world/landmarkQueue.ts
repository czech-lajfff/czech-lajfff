/**
 * Další krok stavby: `finish` ho provede a buď vrátí následující krok, nebo (bez návratové hodnoty) výsledek zveřejní
 * (scéna, dávky, kolize). `drop` uvolní všechno dosud rozpracované; volá se i po výjimce z `finish`.
 */
export interface LandmarkStep { finish(): LandmarkStep | void; drop(): void }

/** dlaždice do této vzdálenosti potřebuje stavba, která si nenese vlastní poloměr */
export const SITE_RADIUS = 220;

/** poloměr modelové památky: půdorys (polovina úhlopříčky) a 40 m na domy, ze kterých se bere výška paty */
export function siteRadius(w: number, d: number): number {
  return Math.min(SITE_RADIUS, Math.hypot(w, d) / 2 + 40);
}

/** místo čekající na dlaždice: bod a okruh, který potřebuje */
export interface LandmarkArea { x: number; z: number; radius: number }

/**
 * Památka, která čeká, až budou dlaždice do `radius` (bez něj 220 m) od bodu načtené. `run` ji postaví naráz, nebo přes `later` předá
 * další krok (ten může vracet další); dokud poslední neproběhne, nesmí být nic ve scéně, v dávkách ani v kolizích.
 */
export interface PendingLandmark<W> { x: number; z: number; radius?: number; run: (world: W, later: (step: LandmarkStep) => void) => void }

/** rozpočet stavby památek ve snímku (ms); první připravený krok proběhne vždy, dalšího téže památky se dočká příští snímek */
export const PLACE_BUDGET_MS = 4;

/** do této vzdálenosti od cíle přesunu musí památky i s kolizemi stát hned */
export const PLACE_TRAVEL_R = 300;

type QueueWorld = {
  isAreaLoaded(x: number, z: number, radius: number): boolean;
  tilesNear?(x: number, z: number, radius: number): readonly object[];
};

/**
 * Fronta stavby: `collect` přesune památky s načteným okolím do fronty, `run` je staví v pořadí zařazení. Když se
 * okolí mezitím uvolní, památka se vrátí mezi čekající. Rozpracovaná (mezi kroky) je nejvýš jedna.
 */
export class LandmarkQueue<W extends QueueWorld> {
  private readonly queue: PendingLandmark<W>[] = [];
  private half: { landmark: PendingLandmark<W>; step: LandmarkStep; tiles?: readonly object[] } | null = null;
  private world: W | null = null;

  constructor(private readonly pending: PendingLandmark<W>[]) {}

  get size(): number { return this.queue.length + (this.half ? 1 : 0); }

  /** nezařazené památky do `range` od bodu a v polohách `also`: na jejich dlaždice se dá u cíle přesunu počkat */
  waiting(x: number, z: number, range: number, also: readonly (readonly number[])[] = []): LandmarkArea[] {
    return this.pending.filter((p) => (p.x - x) ** 2 + (p.z - z) ** 2 <= range * range || also.some(([ax, az]) => Math.hypot(p.x - ax, p.z - az) < 1))
      .map((p) => ({ x: p.x, z: p.z, radius: p.radius ?? SITE_RADIUS }));
  }

  collect(world: W): void {
    this.world = world;
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const p = this.pending[i];
      if (!world.isAreaLoaded(p.x, p.z, p.radius ?? SITE_RADIUS)) continue;
      this.pending.splice(i, 1);
      this.queue.push(p);
    }
  }

  /** postaví hned a celé všechny zařazené do `radius` od bodu; ostatní nechá ve frontě */
  runNear(x: number, z: number, radius: number): void {
    const world = this.world;
    if (!world) return;
    const near = (p: PendingLandmark<W>) => (p.x - x) ** 2 + (p.z - z) ** 2 <= radius * radius;
    if (this.half && near(this.half.landmark)) this.finish(world, true);
    for (let i = 0; i < this.queue.length;) {
      const p = this.queue[i];
      if (!near(p)) { i++; continue; }
      this.queue.splice(i, 1);
      this.build(p, world, true);
    }
  }

  /** zahodí rozpracovanou stavbu (odložení do nabídky, ztráta kontextu, pád); postaví se znovu od začátku */
  drop(): void {
    const half = this.half;
    if (!half) return;
    this.half = null;
    this.queue.unshift(half.landmark);
    half.step.drop();
  }

  run(budgetMs: number, now: () => number = () => performance.now()): void {
    const world = this.world;
    if (!world || !this.size) return;
    const start = now(), all = budgetMs === Infinity;
    do {
      if (this.half) this.finish(world, false);
      else this.build(this.queue.shift()!, world, false);
      // další krok vždy až v dalším volání, i když v rozpočtu zbylo: sám ho může celý překročit
    } while (this.size && (all || !this.half) && now() - start < budgetMs);
  }

  private build(p: PendingLandmark<W>, world: W, whole: boolean): void {
    const radius = p.radius ?? SITE_RADIUS;
    if (!world.isAreaLoaded(p.x, p.z, radius)) { this.pending.push(p); return; }
    let step: LandmarkStep | undefined;
    p.run(world, (next) => { step = next; });
    if (!step) return;
    if (whole) this.complete(step);
    else this.half = { landmark: p, step, tiles: world.tilesNear?.(p.x, p.z, radius) };
  }

  /** další krok (`whole` = všechny zbývající); po výměně nebo uvolnění dlaždic se rozpracované zahodí a stavba začne znovu */
  private finish(world: W, whole: boolean): void {
    const { landmark: p, step, tiles } = this.half!;
    this.half = null;
    const radius = p.radius ?? SITE_RADIUS;
    const loaded = world.isAreaLoaded(p.x, p.z, radius);
    const now = world.tilesNear?.(p.x, p.z, radius);
    if (loaded && tiles?.length === now?.length && (!tiles || tiles.every(tile => now!.includes(tile)))) {
      if (whole) this.complete(step);
      else {
        const next = this.advance(step);
        if (next) this.half = { landmark: p, step: next, tiles };
      }
      return;
    }
    step.drop();
    if (loaded) this.queue.unshift(p);
    else this.pending.push(p);
  }

  private complete(step: LandmarkStep): void {
    for (let next: LandmarkStep | void = step; next;) next = this.advance(next);
  }

  private advance(step: LandmarkStep): LandmarkStep | void {
    try { return step.finish(); }
    catch (error) { step.drop(); throw error; }
  }
}
