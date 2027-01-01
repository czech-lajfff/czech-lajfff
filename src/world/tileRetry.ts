export const RETRY_MAX_MS = 60_000;
/** prodleva před dalším pokusem po `fails` neúspěších v řadě: 2, 4, 8 … 60 s */
export const retryDelay = (fails: number): number => Math.min(RETRY_MAX_MS, 1000 * 2 ** fails);

export const MAX_ATTEMPTS = 3;

export class TileRetry {
  private list = new Map<string, { fails: number; at: number }>();
  /** kolik dlaždic selhalo aspoň dvakrát po sobě (hráč má vidět hlášku) */
  get failing(): number { let n = 0; for (const e of this.list.values()) if (e.fails >= 2) n++; return n; }
  get size(): number { return this.list.size; }
  /** neúspěchy dlaždice v řadě (po `retryNow` 0); undefined = na další pokus nečeká */
  fails(key: string): number | undefined { return this.list.get(key)?.fails; }
  fail(key: string, now: number): boolean {
    const fails = (this.list.get(key)?.fails ?? 0) + 1;
    // Po třetí chybě může hra pokračovat s prázdnou náhradou, ale další pokus
    // zůstane naplánovaný i tehdy, když se stav navigator.onLine nezmění.
    this.list.set(key, { fails, at: now + retryDelay(fails) });
    return fails >= MAX_ATTEMPTS;
  }
  ok(key: string): void { this.list.delete(key); }
  /** dlaždice ještě čeká na další pokus */
  waiting(key: string, now: number): boolean { const e = this.list.get(key); return !!e && now < e.at; }
  /** zapomene dlaždice, které už nejsou potřeba (hráč odešel jinam) */
  keep(need: (key: string) => boolean): void { for (const k of [...this.list.keys()]) if (!need(k)) this.list.delete(k); }
  /** síť je zpět: zkusit všechny hned */
  retryNow(): void { for (const e of this.list.values()) { e.at = 0; e.fails = 0; } }
}

/** Dva restarty v pěti minutách; i tiše ukončený worker má čas vyčerpat kontrolu odezvy. */
export class RestartLimit {
  private recent: number[] = [];
  allow(now: number): boolean {
    this.recent = this.recent.filter((at) => now - at < 300_000);
    if (this.recent.length >= 2) return false;
    this.recent.push(now);
    return true;
  }
}
