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
export interface AutoStep { side: AutoSide; cut: Cut }

/**
 * Stupně od nejméně viditelného. Jen to, co jde přepnout za běhu bez stahování a překladu shaderů (podrobné modely,
 * fasády a textury se tu nemění). Stromy jsou poslední: mizejí naráz.
 */
export const AUTO_STEPS: readonly AutoStep[] = [
  { side: 'gpu', cut: off('reflections') },
  { side: 'gpu', cut: off('ao') },
  { side: 'gpu', cut: atMost({ pixelRatio: 1.25 }) },
  { side: 'gpu', cut: atMost({ pixelRatio: 1 }) },
  { side: 'cpu', cut: atMost({ pedDensity: 0.5, trafficCars: 24, particles: 0.5 }) },
  { side: 'cpu', cut: atMost({ drawDistance: 1800 }) },
  { side: 'gpu', cut: atMost({ shadowMapSize: 2048, shadowRange: 60 }) },
  { side: 'cpu', cut: atMost({ drawDistance: 1400 }) },
  { side: 'gpu', cut: off('bloom') },
  { side: 'gpu', cut: off('antialias') },
  { side: 'gpu', cut: atMost({ pixelRatio: 0.8 }) },
  { side: 'gpu', cut: atMost({ pixelRatio: 0.6 }) },
  { side: 'cpu', cut: atMost({ treeDensity: 0.75 }) },
];

const same = (a: GraphicsSettings, b: GraphicsSettings): boolean => JSON.stringify(a) === JSON.stringify(b);
const withRatio = (base: GraphicsSettings, deviceRatio: number): GraphicsSettings => ({ ...base, pixelRatio: Math.min(base.pixelRatio, deviceRatio) });

/**
 * Co se má kreslit: nastavení člověka se zapnutými stupni `taken` (indexy do AUTO_STEPS).
 * `deviceRatio` = window.devicePixelRatio: strop rozlišení nad ním nic nedělá.
 */
export const autoGraphics = (base: GraphicsSettings, taken: readonly number[], deviceRatio = 2): GraphicsSettings =>
  taken.reduce((g, i) => AUTO_STEPS[i].cut(g), withRatio(base, deviceRatio));

/** první ještě nepoužitý stupeň dané strany, který něco změní; když tam žádný není, stupeň druhé strany */
export function nextStep(base: GraphicsSettings, taken: readonly number[], side: AutoSide, deviceRatio = 2): number | null {
  const now = autoGraphics(base, taken, deviceRatio);
  for (const want of [side, side === 'gpu' ? 'cpu' : 'gpu']) {
    const i = AUTO_STEPS.findIndex((s, i) => s.side === want && !taken.includes(i) && !same(s.cut(now), now));
    if (i >= 0) return i;
  }
  return null;
}

/** 30 FPS s rezervou na kolísání razítek snímků */
export const SLOW_MS = 1000 / 30 + 0.5;
/** takhle pomalé okno ubere hned */
export const VERY_SLOW_MS = 50;
/** pod touto dobou je rezerva na další detail; kolem 30 FPS se tak nekmitá */
export const FAST_MS = 27;
/** pod touto dobou je rezerva velká a detail se vrací dřív */
export const AMPLE_MS = 22;
/** nad tímto časem procesoru na snímek se ubírá nejdřív to, co šetří procesor */
export const CPU_BOUND_MS = 28;
const WINDOW_MS = 1000, MIN_FRAMES = 8, GAP_MS = 1000;
/** kolik pomalých oken za sebou ubere stupeň */
const SLOW_WINDOWS = 2;
/** kolik rychlých oken (při velké rezervě stačí méně) za sebou ho vrátí; po hned neúspěšném pokusu se čekání zdvojnásobí */
const CALM_WINDOWS = 30, AMPLE_WINDOWS = 10, BACKOFF_MAX = 16;
/** tolik pomalých oken bez dalšího stupně = Auto už samo nestačí */
const STUCK_WINDOWS = 30;
/** tolik oken s velkou rezervou bez jediného stupně = stroj zvládá víc */
const SPARE_WINDOWS = 60;
/** pomalé okno do tolika oken po přidání znamená, že pokus nevyšel */
const PROBATION = 15;
/** po změně se tolik oken neměří: přestavují se cíle vykreslování a lidé s auty ubývají */
const SETTLE_WINDOWS = 3;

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
  private slow = 0;
  private calm = 0;
  private ample = 0;
  private backoff = 1;
  private sinceRaise = Infinity;
  private settle = 0;
  private bottom = 0;
  private free = 0;

  get level(): number { return this.taken.length; }
  /** je na dně a 30 s pod 30 FPS */
  get stuck(): boolean { return this.bottom >= STUCK_WINDOWS; }
  /** minutu nic neubráno a velká rezerva */
  get spare(): boolean { return this.free >= SPARE_WINDOWS; }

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
    this.hold();
    this.taken.length = 0;
    this.slow = this.calm = this.ample = this.bottom = this.free = 0;
    // první vteřiny po zapnutí bývají zaseknuté (dostavba scény), neměří se
    this.settle = SETTLE_WINDOWS;
    this.backoff = 1;
    this.sinceRaise = Infinity;
  }
  /** zahodí rozdělané okno (pauza, načítání, přesun) */
  hold(): void { this.frames.length = this.busy.length = this.total = 0; }

  /** přidá snímek (doba od minulého a čas procesoru v něm); true = `taken` se změnil */
  add(ms: number, cpuMs: number, base: GraphicsSettings, deviceRatio = 2): boolean {
    if (!(ms > 0) || ms > GAP_MS) { this.hold(); return false; }
    this.frames.push(ms);
    this.busy.push(cpuMs);
    this.total += ms;
    if (this.total < WINDOW_MS || this.frames.length < MIN_FRAMES) return false;
    const frame = p75(this.frames), cpu = p75(this.busy);
    // p75 seřadil snímky, nejdelší je poslední
    const cost = Math.max(frame, (this.total - this.frames[this.frames.length - 1]) / (this.frames.length - 1));
    this.hold();
    if (this.settle > 0) { this.settle--; return false; }
    this.sinceRaise++;
    if (cost > SLOW_MS) {
      this.calm = this.ample = this.free = 0;
      if (++this.slow < SLOW_WINDOWS && frame <= VERY_SLOW_MS) return false;
      const step = nextStep(base, this.taken, cpu > CPU_BOUND_MS ? 'cpu' : 'gpu', deviceRatio);
      if (step === null) { this.bottom++; return false; }
      this.bottom = 0;
      if (this.sinceRaise <= PROBATION) this.backoff = Math.min(BACKOFF_MAX, this.backoff * 2);
      this.sinceRaise = Infinity;
      this.taken.push(step);
      return this.changed();
    }
    this.slow = this.bottom = 0;
    this.free = !this.taken.length && cost < AMPLE_MS ? this.free + 1 : 0;
    if (cost >= FAST_MS) { this.calm = this.ample = 0; return false; }
    this.calm++;
    this.ample = cost < AMPLE_MS ? this.ample + 1 : 0;
    if (!this.taken.length || (this.calm < CALM_WINDOWS * this.backoff && this.ample < AMPLE_WINDOWS * this.backoff)) return false;
    this.sinceRaise = 0;
    this.taken.pop();
    return this.changed();
  }

  private changed(): true {
    this.slow = this.calm = this.ample = 0;
    this.settle = SETTLE_WINDOWS;
    return true;
  }
}
