// Čistá logika nabídky nižší kvality (#1224): hodnotí doby snímků a jen navrhne nižší předvolbu.
// Kvalitu nikdy nemění; jedna instance je jedna relace, takže nabídka přijde nejvýš jednou.
// Netvoří UI ani texty, jen vrací návrh s cílovou kvalitou a statistikami.
import { MIN_PERIOD_SAMPLES, percentile, TARGET_FPS } from './frameBudget.mjs';
import { LONG_FRAME_MS } from './Telemetry';
import type { QualityChoice } from '../settings/Settings';

/** Nejdřív 15 s aktivního běhu, teprve pak se měří okna. */
export const ADVISOR_WARMUP_MS = 15_000;
/** Délka jednoho vyhodnocovacího okna. */
export const ADVISOR_WINDOW_MS = 5_000;
/** Kolik po sobě jdoucích pomalých oken je potřeba. */
export const ADVISOR_SLOW_WINDOWS = 2;
/** Okno musí mít dostatek vzorků (stejný práh jako odhad periody snímku), aby dva ojedinělé intervaly nestačily. */
export const ADVISOR_MIN_SAMPLES = MIN_PERIOD_SAMPLES;
/** p95 nad 1,5× cílovou periodou 60 FPS = 25 ms. */
export const ADVISOR_P95_LIMIT_MS = 1500 / TARGET_FPS;
/** Dlouhý snímek je nad sdílenou hranicí telemetrie (> 33,4 ms) a musí být víc než čtvrtina okna. */
export const ADVISOR_LONG_FRAME_FRAC = 0.25;

export type LowerQuality = 'high' | 'medium' | 'low';

/** Nižší předvolba nabízená z aktuální kvality; z 'low' už není co nabídnout. */
export function nextLowerQuality(quality: QualityChoice): LowerQuality | null {
  if (quality === 'low') return null;
  if (quality === 'ultra') return 'high';
  return quality === 'high' ? 'medium' : 'low';
}

export interface WindowAssessment {
  frames: number;
  p95Ms: number;
  longFrac: number;
  slow: boolean;
}

/** Vyhodnotí jedno okno dob snímků; neplatné a nekladné vzorky se do metrik nepočítají. */
export function assessFrameWindow(frameMs: readonly number[]): WindowAssessment {
  const valid = frameMs.filter((ms) => Number.isFinite(ms) && ms > 0);
  const frames = valid.length;
  if (!frames) return { frames: 0, p95Ms: 0, longFrac: 0, slow: false };
  const p95Ms = percentile(valid, 95);
  const longFrac = valid.filter((ms) => ms > LONG_FRAME_MS).length / frames;
  return {
    frames,
    p95Ms,
    longFrac,
    slow: frames >= ADVISOR_MIN_SAMPLES && p95Ms > ADVISOR_P95_LIMIT_MS && longFrac > ADVISOR_LONG_FRAME_FRAC,
  };
}

export interface PerfContext {
  /** Aktuální kvalita jen ke čtení; advisor ji nikdy nemění. */
  quality: QualityChoice;
  /** Načítání světa / přechod scény: vzorek se nezapočte a přeruší sérii. */
  loading?: boolean;
  paused?: boolean;
  hidden?: boolean;
}

export interface QualityOffer {
  from: QualityChoice;
  to: LowerQuality;
  p95Ms: number;
  longFrac: number;
  frames: number;
}

/**
 * Stavový automat nabídky nízké kvality. `observe` se volá jednou za snímek s dobou od minulého
 * snímku a příznaky prostředí; po dvou po sobě jdoucích pomalých 5s oknech (po 15s aktivního běhu)
 * vrátí jeden návrh a pak už nikdy nic. Načítání, pauza ani skrytá karta sérii přeruší.
 */
export class PerfAdvisor {
  private activeMs = 0;
  private warmed = false;
  private windowMs = 0;
  private samples: number[] = [];
  private slowWindows = 0;
  private quality: QualityChoice | null = null;
  private offerShown = false;

  /** Byla už v této relaci nabídka vydána? */
  get offered(): boolean { return this.offerShown; }

  observe(frameMs: number, context: PerfContext): QualityOffer | null {
    if (this.offerShown) return null;
    if (context.loading || context.paused || context.hidden) {
      this.interrupt();
      return null;
    }
    if (!Number.isFinite(frameMs) || frameMs <= 0) return null;
    if (this.quality !== context.quality) {
      this.quality = context.quality;
      this.interrupt();
    }
    if (!this.warmed) {
      this.activeMs += frameMs;
      if (this.activeMs < ADVISOR_WARMUP_MS) return null;
      this.warmed = true;
      return null;
    }
    const target = nextLowerQuality(context.quality);
    if (!target) {
      this.interrupt();
      return null;
    }
    this.windowMs += frameMs;
    this.samples.push(frameMs);
    if (this.windowMs < ADVISOR_WINDOW_MS) return null;
    const assessment = assessFrameWindow(this.samples);
    this.resetWindow();
    if (!assessment.slow) {
      this.slowWindows = 0;
      return null;
    }
    this.slowWindows++;
    if (this.slowWindows < ADVISOR_SLOW_WINDOWS) return null;
    this.offerShown = true;
    return {
      from: context.quality,
      to: target,
      p95Ms: assessment.p95Ms,
      longFrac: assessment.longFrac,
      frames: assessment.frames,
    };
  }

  private resetWindow(): void {
    this.windowMs = 0;
    this.samples = [];
  }

  private interrupt(): void {
    this.resetWindow();
    this.slowWindows = 0;
  }
}
