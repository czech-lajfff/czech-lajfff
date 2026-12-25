// Omezení na adresu (#1226): kolik pokusů smí přijít za minutu a kolik spojení smí být otevřených. Adresy drží jen
// v paměti, dokud limit potřebuje; nikam se nezapisují. Za proxy je nutné předat skutečnou adresu, jinak platí pro všechny jedna.

/** nejvýš `burst` naráz a pak `perMinute` za minutu pro každý klíč */
export class Rate {
  #left = new Map();
  constructor(perMinute, burst) { this.perMinute = perMinute; this.burst = burst; }
  get size() { return this.#left.size; }
  /** `now` v ms; false = přes limit */
  take(key, now) {
    const was = this.#left.get(key), tokens = this.#refill(was, now);
    this.#left.set(key, { at: now, tokens: tokens >= 1 ? tokens - 1 : tokens });
    return tokens >= 1;
  }
  #refill(was, now) { return was ? Math.min(this.burst, was.tokens + ((now - was.at) / 60_000) * this.perMinute) : this.burst; }
  /** zapomene adresy, jejichž zásoba je zase plná */
  sweep(now) { for (const [key, was] of this.#left) if (this.#refill(was, now) >= this.burst) this.#left.delete(key); }
}
