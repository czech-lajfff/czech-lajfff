// Společný rozpočet nahrávání na grafickou kartu. Velká data Ultra posílají po částech dvě funkce (render/uploadSteps.ts
// a core/gradualBatch.ts), každá ve svém tempu; dohromady nesmí v jednom snímku poslat víc než jedna sama.

/** nejvýš tolik bajtů bufferů v jednom snímku */
export const FRAME_BYTES = 2 << 20;
/**
 * Když poslední tři snímky trvaly déle než `SLOW_FRAME_MS` (softwarové vykreslení), nahrání velkého kusu na
 * plynulosti nic nezmění. Po 2 MB by ale přes 500 MB dat Ultra šlo čtvrt hodiny.
 */
export const SLOW_FRAME_BYTES = 16 << 20;
const SLOW_FRAME_MS = 100;

/**
 * Jen počítadlo, nikdo si ho nedrží: když jedno nahrávání skončí předčasně (chyba, vypnutí Ultra, ztráta kontextu),
 * druhé v dalším snímku pokračuje. Koho rozpočet odmítne, ten počká na další snímek a zeptá se znovu.
 */
export class UploadBudget {
  private at = -Infinity;
  private used = 0;
  private drawn = -Infinity;
  private gaps = [0, 0, 0];

  /** hlásí každý, kdo nahrává, na začátku svého snímku; všechna volání `requestAnimationFrame` v jednom snímku mají stejné `at` */
  frame(at: number): void {
    if (at > this.drawn) { this.gaps = [this.gaps[1], this.gaps[2], at - this.drawn]; this.drawn = at; }
    this.tick(at);
  }

  /** totéž z časovače, když snímek dlouho nepřišel; do délky snímků se nepočítá, krátká mezera před dalším snímkem by ji zkreslila */
  tick(at: number): void { if (at > this.at) { this.at = at; this.used = 0; } }

  /** nejkratší z posledních tří snímků (ms), když jsou všechny dlouhé, jinak 0; jediné zadrhnutí nerozhoduje */
  get slow(): number { const ms = Math.min(...this.gaps); return ms > SLOW_FRAME_MS ? ms : 0; }

  /** kolik se teď vejde do snímku; tolik smí mít jedno nahrávání i rozdělaných, než počká na kartu */
  get limit(): number { return this.slow ? SLOW_FRAME_BYTES : FRAME_BYTES; }

  /** vejde se do snímku ještě `bytes`? Pokud ano, započítá je. Větší kus než celý rozpočet projde jen sám. */
  take(bytes: number): boolean {
    if (this.used && this.used + bytes > this.limit) return false;
    this.used += bytes;
    return true;
  }

  /** celý snímek pro jednu texturu: rozdělit nejde, ať aspoň nejde s ničím dalším */
  takeAll(): boolean {
    if (this.used) return false;
    this.used = this.limit;
    return true;
  }
}

/** jediná instance hry */
export const uploadBudget = new UploadBudget();
