// Čistý pohyb sání. Souřadnice v metrech, rychlost v m/s, krok 60 Hz.
export const SLED_STEP = 1 / 60;
export const SLED_MAX_SPEED = 8; // ~29 km/h; rekreační jízda, ne závod
export const SLED_MIN_SNOW = 0.24; // pod tímto podílem pokrývka nevytvoří souvislý skluz
export const SLED_RADIUS = 0.33;

export interface SledSurface { snowCover: number; wet: number; temp: number }

/** Počasí nevede vlastnosti činěného sněhu. Led a břečku aproximujeme teplotou a vlhkostí povrchu. */
export function sledGrip({ snowCover, wet, temp }: SledSurface) {
  const ice = temp <= 0 ? wet : 0;
  const thaw = temp > 0 ? Math.min(1, temp / 4) * (0.45 + 0.55 * wet) : 0;
  return {
    glide: 0.061 + 0.035 * (1 - snowCover) + 0.11 * thaw - 0.038 * ice,
    brake: 4.4 * (1 - 0.58 * ice - 0.27 * thaw),
    steer: 1 - 0.58 * ice - 0.2 * thaw,
  };
}

/** Gravitace a tření ve směru jízdy; grade = pokles výšky na metr vodorovné dráhy. */
export function sledAcceleration(grade: number, speed: number, grip: ReturnType<typeof sledGrip>, brake: number): number {
  return 9.81 * (grade - grip.glide) / Math.hypot(1, grade) - grip.brake * brake - 0.012 * speed * speed;
}

export type SledPhase = 'sliding' | 'stopped' | 'fallen';
export type SledStop = 'rest' | 'edge' | 'impact';
export interface SledWorld {
  height(x: number, z: number): number;
  inside(x: number, z: number): boolean;
  obstacle(x: number, y: number, z: number): boolean;
  roomAhead(x: number, z: number, dx: number, dz: number): number;
}

export function sledImpact(speed: number): SledPhase {
  return speed >= 1.6 ? 'fallen' : 'stopped';
}

export class SledMotion {
  y: number;
  yaw: number;
  pitch = 0;
  speed = 0;
  phase: SledPhase = 'sliding';
  reason: SledStop | null = null;
  private turn = 0;

  constructor(public x: number, public z: number, readonly downhill: number, world: SledWorld) {
    this.y = world.height(x, z);
    this.yaw = downhill;
    this.pitch = Math.atan(this.grade(Math.sin(downhill), Math.cos(downhill), world));
  }

  private grade(dx: number, dz: number, w: SledWorld): number {
    return (w.height(this.x - dx, this.z - dz) - w.height(this.x + dx, this.z + dz)) * 0.5;
  }

  private stop(phase: SledPhase, reason: SledStop): void {
    this.phase = phase;
    this.reason = reason;
    this.speed = 0;
  }

  step(steer: number, brake: number, grip: ReturnType<typeof sledGrip>, w: SledWorld): void {
    if (this.phase !== 'sliding') return;
    // Nohama lze měnit směr jen mírně. Po uvolnění se sáně postupně srovnají po svahu.
    const dt = SLED_STEP;
    this.turn += (steer * 0.38 * grip.steer - this.turn) * (1 - Math.exp(-4 * dt));
    this.yaw = this.downhill + this.turn;
    const dx = Math.sin(this.yaw), dz = Math.cos(this.yaw);
    const grade = this.grade(dx, dz, w);
    this.pitch += (Math.atan(grade) - this.pitch) * (1 - Math.exp(-10 * dt));
    // Před cestou na konci vyznačené plochy hráč sám přibrzďuje nohama. Rezerva pro špičku lyžin.
    const room = w.roomAhead(this.x, this.z, dx, dz);
    if (room <= 0.68) { this.stop('stopped', 'edge'); return; }
    const limit = Math.min(SLED_MAX_SPEED, Math.sqrt(2 * 2.8 * (room - 0.62)));
    const next = Math.min(limit, Math.max(0, this.speed + sledAcceleration(grade, this.speed, grip, brake) * dt));
    const d = (this.speed + next) * 0.5 * dt;
    if (d === 0) { this.stop('stopped', 'rest'); return; }
    const nx = this.x + dx * d, nz = this.z + dz * d, ny = w.height(nx, nz);
    // Přední konec lyžin chrání stejně jako trup; při max. rychlosti je krok jen 13 cm.
    const fx = nx + dx * 0.52, fz = nz + dz * 0.52;
    if (!w.inside(nx, nz) || !w.inside(fx, fz)) { this.stop('stopped', 'edge'); return; }
    if (w.obstacle(nx, ny, nz) || w.obstacle(fx, w.height(fx, fz), fz)) {
      this.stop(sledImpact(next), 'impact');
      return;
    }
    this.x = nx;
    this.y = ny;
    this.z = nz;
    this.speed = next;
  }
}
