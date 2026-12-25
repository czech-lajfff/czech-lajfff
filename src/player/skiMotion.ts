/** Fixed-step cross-country skiing, snow limits and public park names. */
export const SKI_STEP = 1 / 60;
export const SKI_MIN_SNOW_CM = 10;
/** Weather.snowCover is a visual climate-model scale, not a measured depth. */
export const SKI_MIN_CLIMATE_COVER = 0.95;
export const SKI_MAX_SPEED = 6.5;
/** ujetá dráha jednoho cyklu (m), společná pro krok, ruce i hole */
export const SKI_CYCLE = { classic: 1.8, double: 2.15 };
/** otáčení přešlapováním na místě (rad/s) navíc k zatáčení za jízdy; mizí při STEP_TURN_SPEED (m/s) */
const STEP_TURN = 0.95, STEP_TURN_SPEED = 0.8;
const GRADE_SPAN = 1.5;
const TRACE_STEP = 0.18;
/** kdo sám nezatáčí, toho za jízdy stopa vede nejvýš takhle rychle (rad/s) */
const LANE_TURN = 0.6, LANE_SPEED = 0.4;
/** U kraje cesty a u překážky stopa lyže stočí zpět; ostřejší náraz do kraje jízdu zastaví. */
const EDGE_TURNS = [0.08, -0.08, 0.2, -0.2, 0.4, -0.4, 0.65, -0.65];

export type SkiTechnique = 'classic' | 'double' | 'downhill' | 'plow';

export interface SkiDriveInput {
  /** Forward kick, 0–1. */
  push: number;
  /** Steering, −1–1; positive turns left like the sled and the skateboard. */
  turn: number;
  /** Snowplow brake. */
  plow: boolean;
  /** Simultaneous double-pole push instead of diagonal classic stride. */
  doublePole: boolean;
}

export interface SkiWorld {
  height(x: number, z: number): number;
  inside(x: number, z: number): boolean;
  blocked(x: number, z: number, y: number): boolean;
  /** o kolik se lyže mají stočit do sněhu vedle vyšlapané cesty (rad, kladné doleva); 0 = nic je nevede */
  lane?(x: number, z: number, yaw: number): number;
}

/** Measured weather requires 10 cm; climate weather uses only its near-complete snow-cover state. */
export function skiSnowReady(depthCm: number | null, cover: number, measured: boolean): boolean {
  if (measured) return depthCm !== null && Number.isFinite(depthCm) && depthCm >= SKI_MIN_SNOW_CM;
  return Number.isFinite(cover) && cover >= SKI_MIN_CLIMATE_COVER;
}

const SKI_PARK_NAMES = [
  'ladronka', 'královská obora', 'letenské sady', 'obora hvězda', 'divoká šárka',
  'krčský les', 'kunraticko-michelský les', 'letňanský lesopark', 'milíčovský háj', 'hostivařský lesopark',
];

/** Use mapped OSM park names, not synthetic coordinates or generic open land. */
export function publicSkiPark(name: string | undefined): boolean {
  if (!name) return false;
  const normalized = name.toLocaleLowerCase('cs-CZ');
  return SKI_PARK_NAMES.some((candidate) => normalized.includes(candidate));
}

export function skiTechnique(input: Pick<SkiDriveInput, 'push' | 'doublePole' | 'plow'>, speed: number): SkiTechnique {
  if (input.plow) return 'plow';
  if (input.push > 0.08) return input.doublePole ? 'double' : 'classic';
  return speed > 0.35 ? 'downhill' : 'classic';
}

/** A transparent force model: leg kick / double pole, slope gravity, drag and snowplow braking. */
export function skiAcceleration(grade: number, speed: number, push: number, plow: boolean, doublePole: boolean): number {
  const gravity = 9.81 * grade / Math.hypot(1, grade);
  const propulsion = Math.max(0, Math.min(1, push)) * (doublePole ? 1.55 : 1.15);
  const drag = 0.10 + 0.038 * speed * speed;
  const brake = plow ? 4.1 + Math.min(speed, 4) * 0.12 : 0;
  return gravity + propulsion - drag - brake;
}

export const skiTurnRate = (speed: number): number => 0.25 + Math.min(speed, 4) * 0.14 + STEP_TURN * Math.max(0, 1 - speed / STEP_TURN_SPEED);

/** Část cyklu 0–1 podle ujeté dráhy; ruka je nejvíc vpředu ve čtvrtině cyklu, pravá při střídavém kroku o půl cyklu později. */
export const skiCycle = (distance: number, technique: SkiTechnique): number =>
  (distance / (technique === 'double' ? SKI_CYCLE.double : SKI_CYCLE.classic)) % 1;

/** kde se hrot zapíchne před tělem (m) a po jakou část cyklu zůstane na místě */
const POLE_AHEAD = 0.3, POLE_STANCE = { classic: 0.45, double: 0.36 }, POLE_SWING_LIFT = 0.14;

/**
 * Hrot hole vůči tělu: `ahead` metrů před ním a `lift` nad sněhem. Zapíchnutý hrot couvá přesně o ujetou dráhu, na sněhu tedy
 * stojí; pak se nadzvedne a vrátí dopředu. Při sjezdu a v pluhu se hroty vlečou vzadu nad sněhem.
 */
export function skiPole(distance: number, technique: SkiTechnique, side: number): { ahead: number; lift: number } {
  if (technique === 'downhill') return { ahead: -0.55, lift: 0.08 };
  if (technique === 'plow') return { ahead: -0.38, lift: 0.05 };
  const double = technique === 'double', length = double ? SKI_CYCLE.double : SKI_CYCLE.classic, stance = double ? POLE_STANCE.double : POLE_STANCE.classic;
  const u = (skiCycle(distance, technique) + 0.75 + (double ? 0 : side * 0.5)) % 1, back = POLE_AHEAD - stance * length;
  if (u <= stance) return { ahead: POLE_AHEAD - u * length, lift: 0 };
  const k = (u - stance) / (1 - stance);
  return { ahead: back + (POLE_AHEAD - back) * k * k * (3 - 2 * k), lift: POLE_SWING_LIFT * Math.sin(Math.PI * k) };
}

/** Player coordinates in metres, heading radians, speeds m/s. No renderer or wall-clock dependency. */
export class SkiMotion {
  speed = 0;
  distance = 0;
  technique: SkiTechnique = 'classic';

  constructor(public x: number, public y: number, public z: number, public yaw: number) {}

  step(input: SkiDriveInput, world: SkiWorld, dt = SKI_STEP): void {
    if (!Number.isFinite(dt) || dt < 0 || dt > 0.1) throw new RangeError('Invalid ski simulation step');
    this.technique = skiTechnique(input, this.speed);
    const turn = Math.max(-1, Math.min(1, input.turn));
    this.yaw += turn * skiTurnRate(this.speed) * dt;
    if (world.lane && Math.abs(turn) < 0.05 && this.speed > LANE_SPEED) {
      this.yaw += Math.max(-LANE_TURN, Math.min(LANE_TURN, world.lane(this.x, this.z, this.yaw) * 3)) * dt;
    }
    let dx = Math.sin(this.yaw), dz = Math.cos(this.yaw);
    const behind = world.height(this.x - dx * GRADE_SPAN * 0.5, this.z - dz * GRADE_SPAN * 0.5);
    const ahead = world.height(this.x + dx * GRADE_SPAN * 0.5, this.z + dz * GRADE_SPAN * 0.5);
    const grade = (behind - ahead) / GRADE_SPAN;
    const accel = skiAcceleration(grade, this.speed, input.push, input.plow, input.doublePole);
    const nextSpeed = Math.max(0, Math.min(SKI_MAX_SPEED, this.speed + accel * dt));
    const travel = (this.speed + nextSpeed) * 0.5 * dt;
    this.speed = nextSpeed;
    if (travel < 1e-5) return;

    // Pohled o kus napřed, aby se odklon vešel do šířky cesty.
    const look = travel + 0.25;
    const free = (a: number): boolean => {
      const x = this.x + Math.sin(this.yaw + a) * look, z = this.z + Math.cos(this.yaw + a) * look;
      return world.inside(x, z) && !world.blocked(x, z, world.height(x, z));
    };
    if (!free(0)) {
      const bend = EDGE_TURNS.find(free);
      if (bend !== undefined) {
        this.yaw += bend;
        this.speed *= 1 - Math.abs(bend) * 0.12;
        dx = Math.sin(this.yaw); dz = Math.cos(this.yaw);
      }
    }
    const steps = Math.max(1, Math.ceil(travel / TRACE_STEP));
    for (let i = 1; i <= steps; i++) {
      const f = i / steps, x = this.x + dx * travel * f, z = this.z + dz * travel * f;
      const y = world.height(x, z);
      if (!world.inside(x, z) || world.blocked(x, z, y)) { this.speed = 0; return; }
    }
    this.x += dx * travel;
    this.z += dz * travel;
    this.y = world.height(this.x, this.z);
    this.distance += travel;
  }
}
