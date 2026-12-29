/**
 * Síť terénu pro další 160m krok kamery se chystá po částech dřív, než je
 * potřeba (přestavba v jednom snímku trvala na pomalém procesoru desítky ms).
 * Při přechodu se jen dodělá zbytek; výsledek je stejný jako při stavbě naráz.
 */
export const AHEAD_MARGIN = 40; // m před hranou kroku, odkud se chystá další síť

/** Střed, na který se kamera chystá přejít, nebo null. `vx`, `vz` = posun od minulého snímku. */
export function nextCentre(x: number, z: number, vx: number, vz: number, cx: number, cz: number, snap: number) {
  const step = (pos: number, v: number, c: number) =>
    v > 0 && pos - c > snap / 2 - AHEAD_MARGIN ? c + snap : v < 0 && c - pos > snap / 2 - AHEAD_MARGIN ? c - snap : c;
  const nx = step(x, vx, cx), nz = step(z, vz, cz);
  return nx === cx && nz === cz ? null : { x: nx, z: nz };
}

export class Ahead<T> {
  private job?: { key: string; steps: Generator<void, T>; done?: { value: T } };

  /** `release` uvolní hotový výsledek, který už nikdo nepřevezme (jiný klíč, `clear`). */
  constructor(private readonly release?: (value: T) => void) {}

  /** Zahodí rozdělanou i hotovou práci; hotový výsledek předá `release`. */
  private drop(): void {
    const done = this.job?.done;
    this.job = undefined;
    if (done) this.release?.(done.value);
  }

  /** Jeden kousek práce pro `key`; jiný klíč rozdělanou práci zahodí. */
  step(key: string, start: () => Generator<void, T>): void {
    if (this.job?.key !== key) this.drop();
    if (!this.job) this.job = { key, steps: start() };
    const job = this.job;
    if (job.done) return;
    const r = job.steps.next();
    if (r.done) job.done = { value: r.value };
  }

  /** Hotový výsledek pro `key` (zbytek dodělá hned); když se nechystal, undefined. */
  take(key: string): T | undefined {
    const job = this.job;
    if (job?.key !== key) return;
    this.job = undefined;
    if (job.done) return job.done.value;
    let r = job.steps.next();
    while (!r.done) r = job.steps.next();
    return r.value;
  }

  clear(): void { this.drop(); }
}
