// Čistá logika FPS metru: vzorek nejvýš dvakrát za sekundu a klidný slovní stav. Bez DOM, testy ve fpsLogic.test.ts.

export type FpsState = 'smooth' | 'uneven' | 'slow';
export interface FpsSample { fps: number; worstMs: number; state: FpsState }

/** Nejkratší doba mezi dvěma změnami čísla. */
export const FPS_EVERY_MS = 500;
/** Delší mezera není pomalý snímek, ale uspaný počítač. Kratší se počítá, jinak by metr na nejslabším stroji nic neukázal. */
const GAP_MS = 10_000;
/** Zásek, který je vidět i při jinak dobrém průměru. */
const HITCH_MS = 50;

/** Po takové době pomalého běhu bez přestávky panel poradí nižší kvalitu. */
export const SLOW_LONG_MS = 10_000;

/** `limit` = zvolené omezení FPS (0 = žádné): vlastní mez 30 není pomalý běh */
export function fpsState(fps: number, worstMs: number, limit = 0): FpsState {
  const full = Math.min(60, limit || 60);
  if (fps < full / 2) return 'slow';
  return fps < full * 5 / 6 || worstMs > Math.max(HITCH_MS, 2000 / full) ? 'uneven' : 'smooth';
}

export class FpsCounter {
  private frames = 0;
  private total = 0;
  private worst = 0;
  /** zvolené omezení FPS, 0 = žádné */
  limit = 0;
  /** jak dlouho už je obraz bez přestávky pomalý */
  slowMs = 0;
  private state: FpsState | null = null;
  private next: FpsState | null = null;

  /** Přidá dobu snímku; jednou za `FPS_EVERY_MS` vrátí vzorek, jinak null. */
  add(ms: number): FpsSample | null {
    if (!(ms > 0) || ms > GAP_MS) { if (ms > GAP_MS) this.reset(); return null; }
    this.frames++;
    this.total += ms;
    if (ms > this.worst) this.worst = ms;
    if (this.total < FPS_EVERY_MS) return null;
    const fps = 1000 * this.frames / this.total, worstMs = this.worst, now = fpsState(fps, worstMs, this.limit);
    // stav se změní až po dvou stejných vzorcích po sobě, jinak by značka blikala
    if (this.state === null || now === this.next) this.state = now;
    this.next = now;
    this.slowMs = this.state === 'slow' ? this.slowMs + this.total : 0;
    this.reset();
    return { fps: Math.max(1, Math.round(fps)), worstMs, state: this.state };
  }

  /** zahodí rozdělaný vzorek (po návratu na kartu) */
  reset(): void { this.frames = this.total = this.worst = 0; }
}
