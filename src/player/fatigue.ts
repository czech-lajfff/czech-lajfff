// Procenta jsou herní stupnice #257, ne lékařská hranice bezpečného řízení.
const deficit = (level: number) => Math.min(1, Math.max(0, 1 - level / 25));
export const walkSpeed = (level: number) => 2.4 - 0.8 * deficit(level);
export const fovLoss = (level: number) => 2 * deficit(level);
export const staminaCap = (level: number) => 1 - 0.65 * deficit(level);
export const recovery = (level: number) => level < 40 ? 0.7 : 1;

export function yawnPose(level: number, elapsed: number): number {
  if (level >= 40) return 0;
  const phase = elapsed % 37 - 5;
  return phase > 0 && phase < 2.4 ? Math.sin(Math.PI * phase / 2.4) ** 2 : 0;
}

export class DrowsyDriver {
  private remaining = 0;
  private cooldown = 0;
  warning = false;

  // První zpomalení hned, další nejdřív po přestávce. Nad ránem častěji.
  update(level: number, onRoad: boolean, speed: number, hour: number, dt: number): boolean {
    this.warning = false;
    if (!onRoad || level >= 10) { this.remaining = this.cooldown = 0; return false; }
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (!this.cooldown && Math.abs(speed) > 2) {
      this.warning = true;
      this.remaining = 3;
      this.cooldown = hour >= 2 && hour < 4 ? 35 : 60;
    }
    const active = this.remaining > 0;
    this.remaining = Math.max(0, this.remaining - dt);
    return active;
  }
}
