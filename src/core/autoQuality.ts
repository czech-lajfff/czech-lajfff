// Režim „Auto (30 FPS)“: za běhu ubírá a vrací detaily, aby se drželo nejméně 30 FPS. Čistá logika bez three.js,
// testy tests/unit/autoQuality.test.ts. Uložené nastavení člověka se nemění, z něj se jen počítá to, co se kreslí.
import type { GraphicsSettings } from '../settings/Settings';
import { readParts, type UltraPart } from '../settings/graphicsParts';

type Cut = (g: GraphicsSettings) => GraphicsSettings;
const off = (...parts: UltraPart[]): Cut => (g) => (g.ultraEffects ? { ...g, ultraOff: readParts([...g.ultraOff, ...parts]) } : g);
const atMost = (values: Partial<Pick<GraphicsSettings, 'pixelRatio' | 'drawDistance' | 'treeDensity' | 'pedDensity' | 'trafficCars' | 'particles' | 'shadowMapSize' | 'shadowRange'>>): Cut => (g) => {
  const next = { ...g } as unknown as Record<string, unknown>;
  for (const [key, value] of Object.entries(values)) if ((next[key] as number) > value) next[key] = value;
  return next as unknown as GraphicsSettings;
};

/** která strana stupněm ušetří hlavně: grafická karta, nebo procesor */
export type AutoSide = 'gpu' | 'cpu';
/** `pixels` = šetří jen kartu (rozlišení): použije se, jen když snímek na kartu opravdu čeká */
/** `last` = použije se, až nezbyde žádný jiný stupeň ani jedné strany */
/** `sticky` = změnu je vidět v dálce: vrací se až po `STICKY_PATIENCE`× delším klidu, ať se nepřepíná sem a tam */
export interface AutoStep { side: AutoSide; cut: Cut; pixels?: boolean; last?: boolean; sticky?: boolean }

/**
 * Stupně od nejméně viditelného. Jen to, co jde přepnout za běhu bez stahování a překladu shaderů (podrobné modely,
 * fasády a textury se tu nemění). Stromy jsou pozdě: mizejí naráz.
 */
export const AUTO_STEPS: readonly AutoStep[] = [
  { side: 'gpu', cut: off('reflections') },
  { side: 'gpu', cut: off('ao') },
  { side: 'gpu', pixels: true, cut: atMost({ pixelRatio: 1.25 }) },
  { side: 'gpu', pixels: true, cut: atMost({ pixelRatio: 1 }) },
  { side: 'cpu', cut: atMost({ pedDensity: 0.5, trafficCars: 24, particles: 0.5 }) },
  { side: 'cpu', cut: atMost({ drawDistance: 1800 }) },
  // bez stínů (Nízká) by šlo o stupeň, který nic neudělá
  { side: 'gpu', cut: (g) => (g.shadows ? atMost({ shadowMapSize: 2048, shadowRange: 60 })(g) : g) },
  { side: 'cpu', cut: atMost({ drawDistance: 1400 }) },
  { side: 'gpu', cut: off('bloom') },
  { side: 'gpu', cut: off('antialias') },
  { side: 'gpu', pixels: true, cut: atMost({ pixelRatio: 0.8 }) },
  { side: 'gpu', pixels: true, cut: atMost({ pixelRatio: 0.6 }) },
  { side: 'cpu', cut: atMost({ treeDensity: 0.75 }) },
  // Pro slabou kartu (hlavně se základem Nízká). Pořadí se nesmí měnit: paměť Auta ukládá čísla stupňů.
  // Méně lidí, aut, stromů ani kratší dohled procesoru pod Nízkou měřitelně nepomáhají, proto tu nejsou.
  { side: 'gpu', pixels: true, cut: atMost({ pixelRatio: 0.5 }) },
  // úplně nakonec, až nezbyde žádný jiný stupeň: stíny zmizí a jejich průchod se nekreslí (Game.applyGraphics,
  // bez překladu shaderů)
  { side: 'cpu', last: true, cut: (g) => (g.shadows ? { ...g, shadows: false } : g) },
  // domy se v dálce zjednoduší (world/Buildings.ts `economy`); šetří jen kartu, proto jen když na ni snímek čeká
  { side: 'gpu', pixels: true, sticky: true, cut: (g) => (g.houseEconomy ? g : { ...g, houseEconomy: true }) },
];

const same = (a: GraphicsSettings, b: GraphicsSettings): boolean => JSON.stringify(a) === JSON.stringify(b);
const withRatio = (base: GraphicsSettings, deviceRatio: number): GraphicsSettings => ({ ...base, pixelRatio: Math.min(base.pixelRatio, deviceRatio) });

/**
 * Co se má kreslit: nastavení člověka se zapnutými stupni `taken` (indexy do AUTO_STEPS).
 * `deviceRatio` = window.devicePixelRatio: strop rozlišení nad ním nic nedělá.
 */
export const autoGraphics = (base: GraphicsSettings, taken: readonly number[], deviceRatio = 2): GraphicsSettings =>
  taken.reduce((g, i) => AUTO_STEPS[i].cut(g), withRatio(base, deviceRatio));

/**
 * První ještě nepoužitý stupeň dané strany, který něco změní; když tam žádný není, stupeň druhé strany.
 * `waits` = snímek čeká na kartu, takže má smysl ubrat rozlišení.
 */
export function nextStep(base: GraphicsSettings, taken: readonly number[], side: AutoSide, deviceRatio = 2, waits = side === 'gpu'): number | null {
  const now = autoGraphics(base, taken, deviceRatio);
  const other = side === 'gpu' ? 'cpu' : 'gpu';
  for (const [want, last] of [[side, false], [other, false], [side, true], [other, true]] as const) {
    const i = AUTO_STEPS.findIndex((s, i) => s.side === want && !!s.last === last && (!s.pixels || waits) && !taken.includes(i) && !same(s.cut(now), now));
    if (i >= 0) return i;
  }
  return null;
}

/** 30 FPS s rezervou na kolísání razítek snímků */
export const SLOW_MS = 1000 / 30 + 0.5;
// Při zaokrouhlení 30 Hz na celé ms vyjde p75 34 ms, při pěti periodách 144 Hz 34,72 ms.
const JITTER_MS = 35;
/** takhle pomalé okno ubere hned */
export const VERY_SLOW_MS = 50;
/** pod touto dobou je rezerva na další detail; kolem 30 FPS se tak nekmitá */
export const FAST_MS = 27;
/** pod touto dobou je rezerva velká a detail se vrací dřív */
export const AMPLE_MS = 22;
/** o tolik musí být snímek delší než práce procesoru, aby se při vytíženém procesoru ubíralo i rozlišení */
export const GPU_WAIT_MS = 20;
/** takhle pomalé okno ubere tři stupně naráz (dva už od VERY_SLOW_MS) */
export const CRAWL_MS = 100;
/** nad tímto časem procesoru na snímek se ubírá nejdřív to, co šetří procesor */
export const CPU_BOUND_MS = 28;
const WINDOW_MS = 1000, MIN_FRAMES = 8, GAP_MS = 1000;
const SLEEP_GAP_MS = 5000;
/** snímek nad touto dobou patří do řady těžkých; řada nesmí být přerušená kratším */
const HEAVY_MS = 500;
/** od tolikátého těžkého snímku v řadě už delší než `GAP_MS` není zásek, ale skutečný výkon stroje */
const HEAVY_RUN = 3;
/** kolik pomalých oken za sebou ubere stupeň */
const SLOW_WINDOWS = 2;
/** kolik rychlých oken (při velké rezervě stačí méně) za sebou ho vrátí; po hned neúspěšném pokusu se čekání zdvojnásobí */
const CALM_WINDOWS = 30, AMPLE_WINDOWS = 10, BACKOFF_MAX = 16;
/** tolikrát se vrácený stupeň neudržel, než se další pokus odloží na dlouhou souvislou řadu rychlých oken */
const RAISE_FAIL_LIMIT = 2;
/** po dvou neúspěších se stupeň znovu povolí až po tolika souvislých rychlých venkovních oknech; po dalším neúspěchu ×2 */
const COOLOFF_WINDOWS = 300, COOLOFF_MAX = 1200;
/** po tolika neúspěších (i po čekáních 300, 600 a dvakrát 1200 oken) se stupeň už nezkouší, dokud se snímek znatelně nezkrátí */
const RAISE_FAIL_BLOCK = RAISE_FAIL_LIMIT + 4;
/** znatelně kratší: pod tímto podílem doby snímku, se kterou se stupeň vracel naposledy */
const IMPROVED = 0.75;
/** tolik pomalých oken bez dalšího stupně = Auto už samo nestačí */
const STUCK_WINDOWS = 30;
/** tolik oken s velkou rezervou bez jediného stupně = stroj zvládá víc */
const SPARE_WINDOWS = 60;
/** pomalé okno do tolika oken po přidání znamená, že pokus nevyšel */
const PROBATION = 15;
/** po změně se tolik oken neměří: přestavují se cíle vykreslování a lidé s auty ubývají */
const SETTLE_WINDOWS = 3;
/** po návratu z karty na pozadí se neměří déle: telefon nahrává textury zpět a svět dohání hodiny */
const WAKE_WINDOWS = 8;
/** tolik měřených oken beze změny, než se ubraný stupeň zapamatuje pro příští spuštění */
const STEADY_WINDOWS = 20;

/** příznak pomalého snímku zhasne až po tolika oknech v řadě s prací procesoru pod `CALM_CPU_MS` */
const STRAIN_OFF_WINDOWS = 10;
/** pod touto prací procesoru je rezerva i bez střídání výpočtů (to samo čas procesoru snižuje, mez je proto pod CPU_BOUND_MS) */
const CALM_CPU_MS = 20;

/**
 * Displej omezený na 30 Hz (úsporný režim telefonu) rychlé okno nikdy nedá a ubrané stupně by se nevrátily. Po tolika
 * oknech v řadě kolem 30 FPS s volným procesorem (× `backoff`) se proto jeden stupeň zkusí vrátit. Od brzdící karty to
 * poznat nejde: tam pokus selže a další přijde nejdřív za dvojnásobek.
 */
const CAPPED_WINDOWS = 120;
const STICKY_PATIENCE = 3;
/** okno od této doby snímku může být strop 30 Hz (perioda 33,3 ms); kratší snímek stropem není */
const CAPPED_MS = 32;

const p75 = (values: number[]): number => values.sort((a, b) => a - b)[Math.floor(values.length * 0.75)];

/**
 * Kdy ubrat a kdy vrátit. Okno se hodnotí 75. percentilem a průměrem bez nejdelšího snímku: jednotlivý zásek
 * (streaming, úklid paměti) kvalitu nesnižuje, pravidelné propady ano.
 */
export class AutoQuality {
  /** použité stupně v pořadí, ve kterém přibyly; vrací se od posledního */
  readonly taken: number[] = [];
  private frames: number[] = [];
  private busy: number[] = [];
  private total = 0;
  /** těžké snímky (`HEAVY_MS`) v řadě */
  private heavy = 0;
  private slow = 0;
  /** pomalá okna v řadě; na rozdíl od `slow` je změna stupně nenuluje */
  private slowRun = 0;
  private calm = 0;
  private ample = 0;
  private cooloffRun = 0;
  private backoff = 1;
  private sinceRaise = Infinity;
  private lastRaised: number | null = null;
  private readonly raiseFails = new Map<number, number>();
  /** průměr snímku okna, ve kterém se stupeň naposledy vracel */
  private readonly raisedAt = new Map<number, number>();
  private settle = 0;
  private steady = 0;
  private bottom = 0;
  private free = 0;
  private capped = 0;
  private strain = false;
  private eased = 0;

  /** snímek dlouho brzdí procesor (core/slowFrame.ts); zhasíná se zpožděním, aby nekmital */
  get strained(): boolean { return this.strain; }
  get level(): number { return this.taken.length; }
  /** je na dně a 30 s pod 30 FPS */
  get stuck(): boolean { return this.bottom >= STUCK_WINDOWS; }
  /** minutu nic neubráno a velká rezerva */
  get spare(): boolean { return this.free >= SPARE_WINDOWS; }

  /** stupně se už nějakou dobu nemění: ubrání při zátěži po spuštění tak do paměti nedojde */
  get settled(): boolean { return this.steady >= STEADY_WINDOWS; }

  /** návrat z karty na pozadí: první vteřiny se neměří a pomalá okna zpřed odchodu se nepočítají */
  wake(): void {
    this.interrupt();
    this.settle = WAKE_WINDOWS;
  }

  /** otočení displeje: změna plátna na pár vteřin prodlouží snímky, stupeň se kvůli tomu nesmí ubrat */
  orient(): void { this.wake(); }

  /** rezerva nasbíraná v jiném režimu (s Ultrou × bez) se nepočítá */
  forgetSpare(): void { this.hold(); this.free = 0; }

  /** základ se právě zlevnil: dno se posuzuje znovu a přestavba se neměří */
  rebase(): void { this.hold(); this.bottom = 0; this.settle = SETTLE_WINDOWS; }

  /** stupně z minulého spuštění; neznámé a dvojité se zahodí */
  restore(taken: readonly number[]): void {
    this.reset();
    for (const i of taken) if (AUTO_STEPS[i] && !this.taken.includes(i)) this.taken.push(i);
  }

  reset(): void {
    this.interrupt();
    this.taken.length = 0;
    this.calm = this.ample = this.cooloffRun = this.bottom = this.free = this.eased = this.capped = this.steady = 0;
    this.strain = false;
    // první vteřiny po zapnutí bývají zaseknuté (dostavba scény), neměří se
    this.settle = SETTLE_WINDOWS;
    this.backoff = 1;
    this.sinceRaise = Infinity;
    this.lastRaised = null;
    this.raiseFails.clear();
    this.raisedAt.clear();
  }
  /** Změna scény (město / interiér / metro): zahodí rozpracované okno i běžící série, ale drží identitu městského pokusu o vrácení. */
  sceneChanged(): void {
    this.hold();
    this.slow = this.slowRun = this.calm = this.ample = this.cooloffRun = this.capped = this.free = this.bottom = this.eased = this.steady = 0;
  }
  /** Přerušení měření ukončí sérii pomalých oken pro ubrání stupně i souvislou čekací sérii `cooloffRun` (pauza, skrytí, probuzení). */
  interrupt(): void {
    this.hold();
    this.slow = this.slowRun = this.cooloffRun = 0;
  }

  /** Načítání a přechody zahodí jen rozdělané okno (a řadu těžkých snímků). */
  hold(): void { this.clearWindow(); this.heavy = 0; }

  private clearWindow(): void { this.frames.length = this.busy.length = this.total = 0; }

  private effectiveTop(base: GraphicsSettings, deviceRatio: number): number | null {
    if (!this.taken.length) return null;
    const shown = autoGraphics(base, this.taken, deviceRatio);
    for (let k = this.taken.length - 1; k >= 0; k--) {
      if (!same(autoGraphics(base, this.taken.slice(0, k), deviceRatio), shown)) return this.taken[k];
    }
    return null;
  }

  /** přidá snímek (doba od minulého a čas procesoru v něm); `outdoors` = venku ve městě, jinde se neměří; true = `taken` se změnil */
  add(ms: number, cpuMs: number, base: GraphicsSettings, deviceRatio = 2, outdoors = true): boolean {
    if (ms > SLEEP_GAP_MS) { this.wake(); return false; }
    // interiér a metro jsou jiná scéna: jejich okna o venkovní kvalitě nic neříkají
    if (!outdoors || !(ms > 0)) { this.hold(); return false; }
    this.heavy = ms > HEAVY_MS ? this.heavy + 1 : 0;
    // ojedinělý zásek delší než vteřina se do okna nevejde, ale rezervu vyvrací: rychlá okna kolem něj se nesčítají.
    // Pomalá okna zůstávají, aby je občasný zásek při stavbě okolí nemazal.
    const long = ms > GAP_MS;
    if (long) {
      this.calm = this.ample = this.cooloffRun = this.capped = this.free = 0;
      if (this.heavy < HEAVY_RUN) { this.clearWindow(); return false; }
    }
    this.frames.push(ms);
    this.busy.push(cpuMs);
    this.total += ms;
    // Takhle pomalý stroj by okno z `MIN_FRAMES` snímků nenaplnil (a zásek by ho mazal): řada uzavírá okno hned.
    if (!long && (this.total < WINDOW_MS || this.frames.length < MIN_FRAMES)) return false;
    const frame = p75(this.frames), cpu = p75(this.busy);
    const rawMean = this.total / this.frames.length;
    // p75 seřadil snímky, nejdelší je poslední
    const mean = this.frames.length > 1 ? (this.total - this.frames[this.frames.length - 1]) / (this.frames.length - 1) : rawMean;
    // Kolísání kolem 30 FPS tolerujeme, pokud celé okno včetně záseků stíhá.
    const tolerable = frame <= JITTER_MS && rawMean <= SLOW_MS;
    const cost = Math.max(mean, tolerable ? Math.min(frame, SLOW_MS) : frame);
    this.clearWindow();
    if (this.settle > 0) { this.settle--; return false; }
    this.sinceRaise++;
    this.steady++;
    this.eased = cpu < CALM_CPU_MS ? this.eased + 1 : 0;
    if (this.eased >= STRAIN_OFF_WINDOWS) this.strain = false;
    if (cost > SLOW_MS) {
      this.calm = this.ample = this.cooloffRun = this.free = this.capped = 0;
      // jediné pomalé okno může být zásek; rozhodují dvě v řadě
      if (++this.slowRun >= SLOW_WINDOWS && cpu > CPU_BOUND_MS) this.strain = true;
      if (++this.slow < SLOW_WINDOWS && frame <= VERY_SLOW_MS) return false;
      const side = cpu > CPU_BOUND_MS ? 'cpu' : 'gpu', before = this.taken.length;
      // vytížený procesor sám rozlišení neubere: snímek musí být zřetelně delší než jeho práce
      const waits = side === 'gpu' || frame - cpu > GPU_WAIT_MS;
      const added: number[] = [];
      let held = false;
      for (let n = frame > CRAWL_MS ? 3 : frame > VERY_SLOW_MS ? 2 : 1; n > 0; n--) {
        const step = nextStep(base, this.taken, side, deviceRatio, waits);
        if (step === null) break;
        // jediné pomalé okno (zásek při stavbě okolí) rozlišení nebere: rozmazaný obraz by při rovných 30 FPS neměl
        // jak přijít zpátky. Počká se na druhé, aby pořadí stupňů zůstalo
        if (AUTO_STEPS[step].pixels && this.slowRun < SLOW_WINDOWS) { held = true; break; }
        this.taken.push(step);
        added.push(step);
      }
      if (this.taken.length === before) { if (!held) this.bottom++; return false; }
      this.bottom = 0;
      if (this.sinceRaise <= PROBATION) this.backoff = Math.min(BACKOFF_MAX, this.backoff * 2);
      if (this.lastRaised !== null && added.includes(this.lastRaised)) {
        this.raiseFails.set(this.lastRaised, (this.raiseFails.get(this.lastRaised) ?? 0) + 1);
        this.lastRaised = null;
      }
      this.sinceRaise = Infinity;
      return this.changed();
    }
    this.slow = this.slowRun = this.bottom = 0;
    this.free = !this.taken.length && cost < AMPLE_MS && rawMean < AMPLE_MS ? this.free + 1 : 0;
    const top = this.effectiveTop(base, deviceRatio);
    const fails = top !== null ? (this.raiseFails.get(top) ?? 0) : 0;
    let raise: boolean;
    if (fails >= RAISE_FAIL_BLOCK) {
      // jinak by se hustota u stroje na hraně měnila pořád dokola
      this.calm = this.ample = this.capped = 0;
      this.cooloffRun = rawMean < this.raisedAt.get(top!)! * IMPROVED ? this.cooloffRun + 1 : 0;
      raise = this.cooloffRun >= COOLOFF_WINDOWS;
      if (raise) this.raiseFails.delete(top!);
    } else if (fails >= RAISE_FAIL_LIMIT) {
      this.calm = this.ample = this.capped = 0;
      if (cost < FAST_MS && rawMean < FAST_MS) this.cooloffRun++;
      else this.cooloffRun = 0;
      const need = Math.min(COOLOFF_MAX, COOLOFF_WINDOWS * 2 ** (fails - RAISE_FAIL_LIMIT));
      raise = this.cooloffRun >= need;
    } else if (cost >= FAST_MS) {
      this.calm = this.ample = this.cooloffRun = 0;
      this.capped = cost >= CAPPED_MS && rawMean <= SLOW_MS && cpu < CALM_CPU_MS ? this.capped + 1 : 0;
      raise = this.capped >= CAPPED_WINDOWS * this.backoff;
    } else {
      this.capped = this.cooloffRun = 0;
      this.calm = rawMean < FAST_MS ? this.calm + 1 : 0;
      this.ample = cost < AMPLE_MS && rawMean < AMPLE_MS ? this.ample + 1 : 0;
      const patience = this.backoff * (AUTO_STEPS[this.taken[this.taken.length - 1]]?.sticky ? STICKY_PATIENCE : 1);
      raise = this.calm >= CALM_WINDOWS * patience || this.ample >= AMPLE_WINDOWS * patience;
    }
    if (!raise || !this.taken.length) return false;
    this.sinceRaise = 0;
    // stupně, které s nynějším základem nic nedělají (po změně předvolby), se vrací naráz s prvním účinným
    const shown = autoGraphics(base, this.taken, deviceRatio);
    let raisedStep: number | null = null;
    do raisedStep = this.taken.pop()!; while (this.taken.length && same(autoGraphics(base, this.taken, deviceRatio), shown));
    while (this.taken.length && same(autoGraphics(base, this.taken, deviceRatio), autoGraphics(base, this.taken.slice(0, -1), deviceRatio))) this.taken.pop();
    this.lastRaised = raisedStep;
    this.raisedAt.set(raisedStep, rawMean);
    return this.changed();
  }

  private changed(): true {
    this.slow = this.calm = this.ample = this.cooloffRun = this.capped = this.steady = 0;
    this.settle = SETTLE_WINDOWS;
    return true;
  }
}
