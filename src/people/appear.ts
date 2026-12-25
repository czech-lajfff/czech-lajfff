// Plynulé objevení a zmizení jednotlivých postav (čistá logika). Kreslení si bere jen plnost 0–1 z `PeopleSlots.show`.

/** výchozí doba objevení a zmizení (s); i zblízka má být postava do půl sekundy plná */
export const APPEAR_S = 0.4;

interface Fade { rate: number; done?: () => void }

export class Fades {
  private readonly list = new Map<number, Fade>();

  /** `show` = plnost podle id; `end` uvolní postavu, která zmizela */
  constructor(private readonly show: () => Float32Array, private readonly end: (id: number) => void) {}

  /** objeví se od nuly; přeruší-li mizení, pokračuje od současné plnosti */
  appear(id: number, seconds: number): void {
    if (!this.list.has(id)) this.show()[id] = 0;
    this.list.set(id, { rate: 1 / Math.max(1e-3, seconds) });
  }

  /** zmizí od současné plnosti a na konci se uvolní; opakované volání nic nemění */
  vanish(id: number, seconds: number, done?: () => void): void {
    const f = this.list.get(id);
    if (f && f.rate < 0) return;
    this.list.set(id, { rate: -1 / Math.max(1e-3, seconds), done });
  }

  /** postava zanikla jinak: přechod končí bez ohlášení */
  drop(id: number): void { this.list.delete(id); }

  step(dt: number): void {
    if (!this.list.size) return;
    const gone: [number, Fade][] = [], show = this.show();
    for (const [id, f] of this.list) {
      const v = show[id] = Math.min(1, Math.max(0, show[id] + f.rate * dt));
      if (f.rate > 0 && v >= 1) this.list.delete(id);
      else if (f.rate < 0 && v <= 0) gone.push([id, f]);
    }
    // až po průchodu: volající smí v `done` hned přidat další postavu, třeba i se stejným id
    for (const [id] of gone) { this.list.delete(id); this.end(id); }
    for (const [, f] of gone) f.done?.();
  }
}
