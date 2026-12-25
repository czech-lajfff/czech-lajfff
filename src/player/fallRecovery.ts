// Po podřepu se postava rozchází. Nejde o zdraví: nic se neukládá ani nesčítá.
export const INJURY_TIME = 2;
export function recoverySpeed(secondsLeft: number): number {
  return 1 - 0.65 * Math.min(1, Math.max(0, secondsLeft / INJURY_TIME));
}

/** Výška se měří od nejvyššího bodu letu ke skutečné opoře, ne k terénu pod mostem. */
export class FallHeightTracker {
  private peak = -Infinity;
  private airborne = false;

  reset(): void { this.peak = -Infinity; this.airborne = false; }

  step(previousY: number, currentY: number, grounded: boolean, swimming: boolean): number | null {
    if (swimming) { this.reset(); return null; }
    if (!grounded) {
      this.peak = Math.max(this.peak, previousY, currentY);
      this.airborne = true;
      return null;
    }
    const height = this.airborne ? Math.max(0, this.peak - currentY) : null;
    this.reset();
    return height;
  }
}

/** Výšková hranice pro přivolání pomoci po dopadu na pevnou oporu. */
export const EMERGENCY_FALL_HEIGHT = 8;
export function needsFallEmergency(height: number, godMode = false): boolean {
  return !godMode && Number.isFinite(height) && height > EMERGENCY_FALL_HEIGHT;
}
