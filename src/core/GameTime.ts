// Herní čas = skutečný pražský čas (i pro hráče v jiném pásmu). Ručně nastavený čas (testy, ladění) od něj hodiny
// odpojí a ty pak běží od nastavené hodnoty stejně rychle, podle simulovaného času.
const DAY_MS = 86400000;
/** skok hodin delší než tohle (pauza, skrytá karta) už neodbíjí: hodina neuplynula před hráčem */
const MAX_STRIKE_GAP = 120;
/** delší mezera mezi snímky je pauza nebo skrytá karta, ne práce (s) */
export const MAX_STEP = 2;

const PRAGUE = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Europe/Prague', hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
});

/** posun pražského času proti UTC v ms (zimní 1 h, letní 2 h) */
export function pragueOffset(epochMs: number): number {
  const p: Record<string, number> = {};
  for (const { type, value } of PRAGUE.formatToParts(epochMs)) p[type] = +value;
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(epochMs / 1000) * 1000;
}

/** pražský den (počet dnů od 1. 1. 1970) a sekundy od půlnoci */
export function pragueClock(epochMs: number, offset = pragueOffset(epochMs)): { day: number; seconds: number } {
  const local = epochMs + offset, day = Math.floor(local / DAY_MS);
  return { day, seconds: (local - day * DAY_MS) / 1000 };
}

/**
 * Konec platnosti jízdenky po načtení (s, `GameTime.abs`). Save z doby zrychlených hodin počítal sekundy od začátku
 * hry, jízdence se proto zachová zbývající doba; novější má skutečný čas a platí beze změny (běží i mimo hru).
 */
export function resumeUntil(until: number, saved: { day: number; seconds: number }, now: number): number {
  return until < 1e9 ? now + until - (saved.day * 86400 + saved.seconds) : until;
}

export class GameTime {
  /** kalendářní datum hry (poledne místního času): sezónní eventy, vánoční trhy */
  date!: Date;
  paused = false;
  /** hodiny sledují skutečný pražský čas; false po ručním nastavení */
  live = true;
  onHour: ((hour: number) => void)[] = [];
  /** Změna pražského data, i po pauze nebo ručním skoku. Posluchač čte už nové datum.
   * Při skoku přes více dní se ozve jen cílový den; odbíjení hodin je na tom nezávislé. */
  onDay: (() => void)[] = [];
  /** O kolik sekund hodiny poskočily posledním snímkem. Podle toho se počítá placený čas a odpočty prací: krok simulace
   * je omezený na 0,05 s, takže pod 20 snímků za sekundu běží pomaleji než hodiny. Pauza přidá nejvýš `MAX_STEP`. */
  step = 0;
  private sec = 0;
  private dayNo = NaN;
  private lastHour = -1;
  private offset = 0;
  private offsetMin = NaN;
  private jumpCount = 0;
  /** oprava špatně nastavených hodin počítače (ms), dává ji server společné procházky */
  skew = 0;

  /** počet ručních nastavení hodin (skoků mimo plynulý běh) */
  get jumps(): number { return this.jumpCount; }
  private noteJump(before: number): void {
    if (Math.abs(this.abs - before) > 1) this.jumpCount++;
  }

  /** `start` = ručně nastavené sekundy od půlnoci (testy), bez něj skutečný čas */
  constructor(start?: number, private clock: () => number = Date.now) {
    this.sync();
    if (start !== undefined) this.seconds = start;
    this.lastHour = this.hour;
  }

  /** sekundy od půlnoci; zápis hodiny odpojí od skutečného času */
  get seconds(): number { return this.sec; }
  set seconds(s: number) { const before = this.abs; this.live = false; this.sec = s; this.noteJump(before); }
  /** pořadové číslo dne (pražské dny od 1. 1. 1970); zápis hodiny odpojí od skutečného času */
  get day(): number { return this.dayNo; }
  set day(d: number) { const before = this.abs; this.live = false; this.dayNo = d; this.noteJump(before); }

  /** plynulý čas v sekundách (skutečný = od 1. 1. 1970 UTC): platnost jízdenek, změna letního času ho neposune */
  get abs(): number { return this.dayNo * 86400 + this.sec - this.offset / 1000; }

  /** srovná hodiny se skutečným pražským časem */
  private sync(now = this.clock() + this.skew, forceDate = false): void {
    // posun se mění jen se změnou letního času (v celou minutu)
    const min = Math.floor(now / 60000);
    if (min !== this.offsetMin) { this.offset = pragueOffset(now); this.offsetMin = min; }
    const c = pragueClock(now, this.offset);
    this.sec = c.seconds;
    if (!forceDate && c.day === this.dayNo) return;
    this.dayNo = c.day;
    const d = new Date(c.day * DAY_MS);
    this.date = new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 12, 0, 0);
    this.emitDay();
  }

  /** Přímý skok bez zpětného odbíjení, včetně pražského pásma. */
  setInstant(ms: number): void {
    const before = this.abs;
    this.live = false;
    this.sync(ms, true);
    this.lastHour = this.hour;
    this.noteJump(before);
  }

  resumeLive(): void {
    const before = this.abs;
    this.live = true;
    this.sync(this.clock() + this.skew, true);
    this.lastHour = this.hour;
    this.noteJump(before);
  }

  /** Kalendář božské relace postupuje přes UTC, tedy i přes změny pásma. */
  stepCalendar(seconds: number): void {
    if (this.live || this.paused || !seconds) return;
    this.sync(this.abs * 1000 + seconds * 1000);
    this.strike(true);
  }

  get hours(): number { return this.seconds / 3600; }
  get hour(): number { return Math.floor(this.seconds / 3600) % 24; }
  get minute(): number { return Math.floor(this.seconds / 60) % 60; }
  /** 0 = půlnoc, 0.5 = poledne */
  get dayFraction(): number { return this.seconds / 86400; }

  /** Po návratu do města dorovná skutečný čas bez účtování práce a odbíjení hodin. */
  resumeFromPause(): void {
    this.step = 0;
    if (!this.live || this.paused) return;
    this.sync();
    this.lastHour = this.hour;
  }

  /** dt = sekundy simulace (jen pro ručně nastavené hodiny) */
  update(dt: number): void {
    // zastavené hodiny drží jen denní dobu, práce dál běží krokem simulace
    this.step = this.paused ? dt : 0;
    if (this.paused) return;
    if (!this.live) { this.step = dt; this.advance(dt); return; }
    const before = this.abs;
    this.sync();
    this.step = Math.max(0, Math.min(MAX_STEP, this.abs - before));
    this.strike(this.abs - before <= MAX_STRIKE_GAP);
  }

  /** posune ručně nastavené hodiny (testy, ladění); skutečný čas posunout nejde */
  advance(s: number): void {
    if (this.live) return;
    this.sec += s;
    const days = Math.floor(this.sec / 86400);
    if (days > 0) {
      this.sec -= days * 86400;
      this.dayNo += days;
      const d = this.date;
      this.date = new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, 12, 0, 0);
      this.emitDay();
    }
    this.strike(true);
  }

  private emitDay(): void {
    for (const f of this.onDay) f();
  }

  private strike(ring: boolean): void {
    const h = Math.floor(this.sec / 3600);
    if (h === this.lastHour) return;
    this.lastHour = h;
    if (ring) for (const f of this.onHour) f(h);
  }

  format(): string {
    return `${String(this.hour).padStart(2, '0')}:${String(this.minute).padStart(2, '0')}`;
  }

  /** kalendářní den hry (m = 1–12, wd = 0 neděle … 6 sobota); pro kalendáře atrakcí a eventů */
  get today(): { y: number; m: number; d: number; wd: number } {
    const t = this.date;
    return { y: t.getFullYear(), m: t.getMonth() + 1, d: t.getDate(), wd: t.getDay() };
  }

  /** nastaví datum sezón a kalendářů (testy, ladění); nemění čas platnosti jízdenek */
  setDate(y: number, m: number, d: number): void {
    const before = this.abs;
    this.live = false;
    const date = new Date(y, m - 1, d, 12, 0, 0);
    if (date.getTime() === this.date.getTime()) return;
    this.date = date;
    this.emitDay();
    this.noteJump(before);
  }

  /** vánoční trhy v Praze: zhruba konec listopadu až 6. ledna */
  get christmasSeason(): boolean {
    const m = this.date.getMonth(), d = this.date.getDate();
    return (m === 10 && d >= 28) || m === 11 || (m === 0 && d <= 6);
  }
}
