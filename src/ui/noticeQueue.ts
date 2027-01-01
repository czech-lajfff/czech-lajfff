/** Pořadí oznámení na obrazovce: nejvýš dvě najednou, další čekají a žádné se neztratí. Čistá logika bez DOM. */
export const NOTICE_VISIBLE = 2;

export interface QueuedNotice {
  readonly text: string;
  readonly kind: 'info' | 'good' | 'bad';
  readonly ms: number;
  readonly source?: 'stream-trouble';
}

/** Když další čekají, oznámení uhne dřív, vždy ale zůstane tak dlouho, aby se dalo přečíst. */
export function noticeTime(notice: Pick<QueuedNotice, 'text' | 'ms'>, crowded: boolean): number {
  return crowded ? Math.min(notice.ms, Math.max(2200, 1200 + 40 * notice.text.length)) : notice.ms;
}

export class NoticeQueue {
  private readonly waiting: QueuedNotice[] = [];

  get size(): number { return this.waiting.length; }

  /** Stejný text ve frontě neopakuje; potíže předběhnou ostatní zprávy, mezi sebou drží pořadí. */
  add(notice: QueuedNotice): void {
    if (this.waiting.some((w) => w.text === notice.text)) return;
    const at = notice.kind === 'bad' ? this.waiting.findIndex((w) => w.kind !== 'bad') : -1;
    if (at < 0) this.waiting.push(notice);
    else this.waiting.splice(at, 0, notice);
  }

  remove(text: string): void {
    const index = this.waiting.findIndex(n => n.text === text);
    if (index >= 0) this.waiting.splice(index, 1);
  }

  /** Další oznámení, je-li na obrazovce místo; telefon jich najednou ukáže méně. */
  next(visible: number, most = NOTICE_VISIBLE): QueuedNotice | null {
    return visible < most ? this.waiting.shift() ?? null : null;
  }
}
