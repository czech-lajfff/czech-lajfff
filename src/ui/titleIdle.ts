/** Poslední sekundu před usnutím panoramatu plynule zpomalí oběh. */
export function titleMotion(idleMs: number): number {
  const x = Math.min(1, Math.max(0, (30000 - idleMs) / 1000));
  return x * x * (3 - 2 * x);
}

export class TitleIdle {
  private resting = false;
  private revision = -1;
  private frame = 0;

  reset(): void {
    this.frame = 0;
    this.resting = false;
  }

  step(idleMs: number, revision: number) {
    const speed = titleMotion(idleMs);
    const changed = revision !== this.revision;
    this.revision = revision;
    if (!speed && this.resting && !changed) return null;
    this.resting = !speed;
    const reuse = !!speed && this.frame++ % 3 !== 0;
    return { speed, reuse };
  }
}

/** Při kreslení už hodiny srovnal renderSceneFrame. V klidu běží zvon dál. */
export function titleClock(clock: { update(dt: number): void; readonly abs: number }, rendered: boolean): number {
  if (!rendered) clock.update(0);
  return clock.abs;
}
