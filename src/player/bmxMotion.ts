import { BMX_ROLLOUT, BMX_WHEEL_R } from './bmxRig';

export const BMX_STEP = 1 / 60;
export const BMX_MAX_SPEED = 9.2; // 33 km/h on the flat; short pump-track bursts are deliberately capped.
const GRAVITY = 9.81;
/** rychlost, kterou jezdec bez šlapání dotočí kliky do vodorovné polohy (rad/s) */
const LEVEL_RATE = 7;

export type BmxPhase = 'roll' | 'air' | 'fall';
export type BmxTrick = 'wheelie' | 'barspin' | 'tailwhip' | 'tabletop';

export interface BmxWorld {
  ground(x: number, z: number, yHint: number): { y: number; water: boolean };
  blocked(x: number, z: number, y: number): boolean;
  pumpTrack(x: number, z: number): boolean;
}

export interface BmxInput {
  pedal: boolean;
  brake: boolean;
  steer: number;
  jump: boolean;
  wheelie: boolean;
  pump: boolean;
  trick?: Exclude<BmxTrick, 'wheelie'> | null;
}

export const BMX_TRICK_POINTS: Readonly<Record<BmxTrick, number>> = {
  wheelie: 80,
  barspin: 120,
  tailwhip: 180,
  tabletop: 100,
};

/** Pevný krok v metrech a sekundách. `y` je výška spodku plášťů nad lokálním podkladem. */
export class BmxMotion {
  phase: BmxPhase = 'roll';
  speed = 0;
  vy = 0;
  wheelieAngle = 0;
  wheelAngle = 0;
  frontSteer = 0;
  /** úhel klik (rad): při šlapání podle převodu, jinak vodorovně */
  crank = 0;
  /** 0 volná jízda, 1 šlapání */
  effort = 0;
  lastTrick: BmxTrick | null = null;
  lastLanding: 'clean' | 'dirty' | null = null;
  crashed = false;
  trickAnimation: { type: Exclude<BmxTrick, 'wheelie'>; progress: number } | null = null;

  private wheelieTime = 0;
  private wheelieScored = false;
  private trickCooldown = 0;
  private pumpCooldown = 0;
  private slopeVy = 0;

  constructor(public x: number, public y: number, public z: number, public h: number) {}

  step(input: BmxInput, world: BmxWorld): void {
    this.lastTrick = null;
    this.lastLanding = null;
    this.crashed = false;
    if (this.phase === 'fall') return;

    this.pumpCooldown = Math.max(0, this.pumpCooldown - BMX_STEP);
    this.trickCooldown = Math.max(0, this.trickCooldown - BMX_STEP);
    if (this.trickAnimation) {
      const progress = this.trickAnimation.progress + BMX_STEP / 0.48;
      this.trickAnimation = progress >= 1 ? null : { ...this.trickAnimation, progress };
    }

    const steer = Math.max(-1, Math.min(1, input.steer));
    const air = this.phase === 'air';
    this.frontSteer = steer * (air ? 0.14 : Math.min(0.28, this.speed / 16));
    if (!air) {
      const drag = 0.08 + this.speed * this.speed * 0.012;
      this.speed = Math.max(0, this.speed - drag * BMX_STEP);
      if (input.pedal) this.speed += 2.8 * (1 - this.speed / BMX_MAX_SPEED) * BMX_STEP;
      if (input.brake) this.speed = Math.max(0, this.speed - 4.6 * BMX_STEP);
      this.speed = Math.min(BMX_MAX_SPEED, this.speed);
      this.h += steer * BMX_STEP * Math.min(1.55, Math.max(0.2, this.speed / 2.7));

      const wheelieWasRaised = this.wheelieAngle > 0.04;
      if (input.wheelie && this.speed >= 2.2) {
        this.wheelieAngle = Math.min(0.34, this.wheelieAngle + BMX_STEP * 1.3);
        this.wheelieTime += BMX_STEP;
        if (!this.wheelieScored && this.wheelieTime >= 0.72) {
          this.wheelieScored = true;
          this.lastTrick = 'wheelie';
        }
      } else {
        this.wheelieAngle = Math.max(0, this.wheelieAngle - BMX_STEP * 2.6);
        this.wheelieTime = 0;
        if (this.wheelieScored && wheelieWasRaised && this.wheelieAngle <= 0.04) {
          this.wheelieScored = false;
          this.lastLanding = 'clean';
        }
      }
    } else {
      this.h += steer * BMX_STEP * 0.45;
      this.wheelieAngle = Math.max(0, this.wheelieAngle - BMX_STEP * 2.6);
    }
    this.wheelAngle += this.speed * BMX_STEP / BMX_WHEEL_R;
    const pedalling = input.pedal && !air && !input.brake;
    if (pedalling) this.crank += this.speed * BMX_STEP * 2 * Math.PI / BMX_ROLLOUT;
    else this.crank = Math.min(Math.ceil(this.crank / Math.PI - 1e-6) * Math.PI, this.crank + LEVEL_RATE * BMX_STEP);
    this.effort += ((pedalling ? 1 : 0) - this.effort) * Math.min(1, 6 * BMX_STEP);

    if (!air && input.pump && this.pumpCooldown <= 0 && this.speed > 1.5 &&
        world.pumpTrack(this.x, this.z)) {
      const probeX = this.x + Math.sin(this.h) * Math.max(0.1, this.speed) * BMX_STEP;
      const probeZ = this.z + Math.cos(this.h) * Math.max(0.1, this.speed) * BMX_STEP;
      const next = world.ground(probeX, probeZ, this.y);
      if (!next.water && next.y < this.y - 0.002) {
        this.speed = Math.min(BMX_MAX_SPEED, this.speed + 0.42);
        this.pumpCooldown = 0.42;
      }
    }

    const jump = !air && input.jump && this.speed >= 2.0;
    if (jump) {
      this.phase = 'air';
      this.vy = 2.9 + Math.min(1.0, this.speed * 0.09);
      this.wheelieAngle = 0;
      this.wheelieTime = 0;
      this.wheelieScored = false;
    }

    const nx = this.x + Math.sin(this.h) * this.speed * BMX_STEP;
    const nz = this.z + Math.cos(this.h) * this.speed * BMX_STEP;
    const floor = world.ground(nx, nz, this.phase === 'air' ? this.y + 1 : this.y);
    if (floor.water) { this.fall(); return; }

    let ny = this.y;
    if (this.phase === 'roll') {
      const rise = floor.y - this.y;
      // Potenciální energie na nájezdu přemění rychlost; při dost strmém přechodu se BMX odlepí od hrany.
      if (rise > Math.max(0.12, this.speed * BMX_STEP * 2.5)) {
        this.vy = Math.max(0.8, Math.min(4.2, rise / BMX_STEP));
        this.phase = 'air';
        this.wheelieAngle = 0;
      } else if (rise < -0.16) {
        this.vy = Math.max(-1.0, Math.min(2.4, this.slopeVy));
        this.phase = 'air';
      } else {
        this.speed = Math.min(BMX_MAX_SPEED, Math.sqrt(Math.max(0, this.speed ** 2 - 2 * GRAVITY * rise)));
        this.slopeVy = Math.max(-4.2, Math.min(4.2, rise / BMX_STEP));
        ny = floor.y;
      }
    }

    if (this.phase === 'air') {
      if (input.trick && this.trickCooldown <= 0) {
        this.lastTrick = input.trick;
        this.trickAnimation = { type: input.trick, progress: 0 };
        this.trickCooldown = 0.28;
      }
      this.vy -= GRAVITY * BMX_STEP;
      ny = this.y + this.vy * BMX_STEP;
    }

    if (world.blocked(nx, nz, ny)) {
      if (this.speed > 2.4 || this.phase === 'air') { this.fall(); return; }
      // zůstat před překážkou: posun do ní by ji při pomalém šlapání po milimetrech prošel
      this.speed = 0;
      return;
    }

    if (this.phase === 'air' && this.vy <= 0 && ny <= floor.y) {
      const impact = -this.vy;
      if (impact > 7.2) { this.fall(); return; }
      this.phase = 'roll';
      this.lastLanding = impact <= 4.7 && this.speed >= 0.75 ? 'clean' : 'dirty';
      this.speed *= this.lastLanding === 'clean' ? 0.94 : 0.78;
      ny = floor.y;
      this.vy = 0;
      this.slopeVy = 0;
    }

    this.x = nx;
    this.y = ny;
    this.z = nz;
  }

  private fall(): void {
    this.phase = 'fall';
    this.crashed = true;
    this.wheelieAngle = 0;
    this.trickAnimation = null;
  }
}
