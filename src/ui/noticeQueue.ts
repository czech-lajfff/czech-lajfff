/** Pořadí oznámení na obrazovce: nejvýš dvě najednou, další čekají a žádné se neztratí. Čistá logika bez DOM. */
export const NOTICE_VISIBLE = 2;

export interface QueuedNotice {
  readonly text: string;
  readonly kind: 'info' | 'good' | 'bad';
  readonly ms: number;
  readonly source?: 'stream-trouble' | 'seasonal-invite' | 'return' | 'car-controls' | 'vehicle-hint' | 'urgent';
}

/** Pátrání, nehoda, chyba a stav za letu nečekají za uvítáním ani informací. */
const isUrgent = (n: QueuedNotice): boolean => n.kind === 'bad' || n.source === 'urgent';

/** V malém okně zůstane dlouhé oznámení tak dlouho, aby se dalo přečíst. */
export function readingTime(notice: Pick<QueuedNotice, 'text' | 'ms'>): number {
  return Math.max(notice.ms, 1200 + 40 * notice.text.length);
}

/** Když další čekají, oznámení uhne dřív, vždy ale zůstane tak dlouho, aby se dalo přečíst. */
export function noticeTime(notice: Pick<QueuedNotice, 'text' | 'ms'>, crowded: boolean): number {
  return crowded ? Math.min(notice.ms, Math.max(2200, 1200 + 40 * notice.text.length)) : notice.ms;
}

export class NoticeQueue {
  private readonly waiting: QueuedNotice[] = [];

  get size(): number { return this.waiting.length; }

  /** Stejný text ve frontě neopakuje; potíže předběhnou ostatní zprávy, mezi sebou drží pořadí. */
  add(notice: QueuedNotice, interrupted = false): void {
    if (this.waiting.some((w) => w.text === notice.text)) return;
    // Přerušená zpráva pokračuje před dosud neukázanými zprávami stejné priority.
    const urgent = isUrgent(notice);
    const at = this.waiting.findIndex(w => urgent && !isUrgent(w)
      || interrupted && isUrgent(w) === urgent);
    if (at < 0) this.waiting.push(notice);
    else this.waiting.splice(at, 0, notice);
  }

  remove(text: string): void {
    const index = this.waiting.findIndex(n => n.text === text);
    if (index >= 0) this.waiting.splice(index, 1);
  }

  removeSource(source: NonNullable<QueuedNotice['source']>): void {
    for (let i = this.waiting.length - 1; i >= 0; i--) if (this.waiting[i]!.source === source) this.waiting.splice(i, 1);
  }

  hasReady(pauseSeasonal: boolean): boolean {
    return pauseSeasonal ? this.waiting.some(notice => notice.source !== 'seasonal-invite') : this.size > 0;
  }

  /** Další oznámení, je-li na obrazovce místo; telefon jich najednou ukáže méně. */
  next(visible: number, most = NOTICE_VISIBLE, pauseSeasonal = false): QueuedNotice | null {
    if (visible >= most) return null;
    const index = pauseSeasonal ? this.waiting.findIndex(notice => notice.source !== 'seasonal-invite') : 0;
    return index < 0 ? null : this.waiting.splice(index, 1)[0] ?? null;
  }
}
