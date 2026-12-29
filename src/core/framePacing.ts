// Omezení FPS a automatické rozlišení. Čistá logika bez three.js, testy tests/unit/framePacing.test.ts.

/** Vynechává snímky nad zvolenou mez. Na monitoru, který mez nedělí, drží průměr, ne přesný rozestup. */
export class FrameLimiter {
  /** nejvýš snímků za sekundu, 0 = bez omezení */
  limit = 0;
  private due = 0;

  /** další snímek nevynechat (po zakryté scéně musí být hned nový obraz) */
  now(): void { this.due = 0; }

  /** má se tenhle snímek vynechat? `now` = razítko requestAnimationFrame */
  skip(now: number): boolean {
    if (!this.limit) return false;
    const step = 1000 / this.limit;
    // razítka kolísají o zlomek ms; bez rezervy by 60 Hz s mezí 60 vynechávalo každý druhý snímek
    if (now < this.due - 1.5) return true;
    this.due = Math.max(this.due + step, now + step / 2);
    return false;
  }
}

export const MIN_SCALE = 0.6;
const WINDOW_MS = 1000, MIN_FRAMES = 8, GAP_MS = 1000;
/** tolik klidných oken za sebou, než se zkusí jemnější obraz; po neúspěchu se čekání zdvojnásobí */
const RAISE_AFTER = 5, RAISE_MAX = 80;
/** snížení, které nezkrátí snímek aspoň o tolik, nepomáhá: brzdí procesor, ne grafika */
const HELPS = 0.05;
/** klid po marném pokusu v oknech; každý další marný pokus ho zčtyřnásobí (displej s 30 nebo 50 Hz by jinak blikal každou minutu) */
const REST_FIRST = 60, REST_MAX = 3840;

/**
 * Podíl rozlišení (0,6–1), se kterým grafika stíhá cílovou dobu snímku. Snižuje po sekundových oknech, zvyšuje po
 * malých krocích. Když nižší rozlišení nepomůže, vrátí plné a minutu nic nezkouší, po dalším neúspěchu
 * čtyři minuty a tak dál až do hodiny.
 */
export class AutoResolution {
  scale = 1;
  private frames = 0;
  private total = 0;
  private calm = 0;
  private wait = RAISE_AFTER;
  private rest = 0;
  private nextRest = REST_FIRST;
  private before = 0;
  private raised = false;

  reset(): void { this.restart(); this.nextRest = REST_FIRST; }
  private restart(): void { this.scale = 1; this.frames = this.total = this.calm = this.rest = this.before = 0; this.wait = RAISE_AFTER; this.raised = false; }
  /** zahodí rozdělané okno (pauza, načítání) */
  hold(): void { this.frames = this.total = 0; }

  /** přidá snímek; true = `scale` se změnil */
  add(ms: number, targetMs: number): boolean {
    if (!(ms > 0) || ms > GAP_MS) { this.hold(); return false; }
    this.frames++;
    this.total += ms;
    if (this.total < WINDOW_MS || this.frames < MIN_FRAMES) return false;
    const avg = this.total / this.frames, old = this.scale;
    this.hold();
    if (this.rest > 0) { this.rest--; return false; }
    if (this.before && avg > this.before * (1 - HELPS)) {
      // zmenšený obraz nic nepřinesl
      this.restart();
      this.rest = this.nextRest;
      this.nextRest = Math.min(REST_MAX, this.nextRest * 4);
      return old !== 1;
    }
    if (this.before) this.nextRest = REST_FIRST;
    this.before = 0;
    if (avg > targetMs * 1.12) {
      if (this.raised) { this.wait = Math.min(RAISE_MAX, this.wait * 2); this.raised = false; }
      this.calm = 0;
      const next = Math.max(MIN_SCALE, Math.min(this.scale - 0.05, this.scale * Math.max(0.8, Math.sqrt(targetMs / avg))));
      if (next < this.scale) { this.before = avg; this.scale = Math.round(next * 20) / 20; }
    } else if (this.scale < 1 && ++this.calm >= this.wait) {
      this.calm = 0;
      this.raised = true;
      this.scale = Math.min(1, Math.round((this.scale + 0.05) * 20) / 20);
    }
    return this.scale !== old;
  }
}
