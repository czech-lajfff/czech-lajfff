import { paddleGrip, type TennisHands } from '../player/tableTennisPose';

type V3 = [number, number, number];
/** střed listu ve střehu (vlevo +x, dopředu +z) */
export const READY: Readonly<V3> = [-0.17, 1.1, 0.42];
/** rychlost listu při doteku s míčkem (m/s): dopředu a vzhůru */
const DRIVE: Readonly<V3> = [0, 1, 2.6];
const FOLLOW = 0.2;
const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

/** Pohyb pálky jednoho hráče v jeho soustavě: střeh, nápřah k přilétajícímu míčku, dotek přesně v zadaném čase a dotažení. */
export class PaddleArm {
  readonly blade: V3 = [...READY];
  turn = 0;
  /** natočení trupu k úderu (rad, kladné doleva) */
  yaw = 0;
  private from: V3 = [...READY];
  private fromTurn = 0;
  private want = 0;
  private time = 0;
  private hitAt = 0;
  private last: V3 = [...READY];

  get swinging(): boolean { return this.hitAt > 0; }
  /** strana právě vedeného úderu */
  get side(): number { return this.want; }

  /** Začne úder, který se míčku dotkne za `seconds`; `turn` 1 forhend, −1 bekhend. */
  swing(seconds: number, turn: number): void {
    this.from = [...this.blade]; this.fromTurn = this.turn; this.want = turn; this.time = 0; this.hitAt = Math.max(1e-3, seconds);
  }

  reset(): void { this.hitAt = this.turn = this.yaw = 0; this.blade.splice(0, 3, ...READY); }

  /** `contact` = kde bude list při doteku, `coming` = kde se s míčkem nejspíš potká (nápřah); obojí v soustavě hráče */
  update(dt: number, contact: V3 | null, coming: V3 | null): void {
    if (this.hitAt > 0) {
      this.time += dt;
      const t = this.time, T = this.hitAt;
      if (contact) this.last = contact;
      if (t <= T) {
        // Hermitova křivka: z klidu do bodu doteku s rychlostí DRIVE
        const u = t / T, a = u * u * (3 - 2 * u), b = u * u * (u - 1) * T;
        for (let i = 0; i < 3; i++) this.blade[i] = this.from[i] + (this.last[i] - this.from[i]) * a + DRIVE[i] * b;
        this.turn = this.fromTurn + (this.want - this.fromTurn) * Math.min(1, u * 1.4);
      } else {
        const s = 0.09 * (1 - Math.exp(-(t - T) / 0.09));
        for (let i = 0; i < 3; i++) this.blade[i] = this.last[i] + DRIVE[i] * s;
        this.turn = this.want;
        if (t > T + FOLLOW) this.hitAt = 0;
      }
      this.yaw += ((t < T ? 0 : 0.18 * this.want) - this.yaw) * ease(14, dt);
      return;
    }
    const turn = coming ? strokeSide(coming[0]) : 0, k = ease(coming ? 9 : 6, dt);
    const at: Readonly<V3> = coming ? [Math.max(-0.6, Math.min(0.2, coming[0] - 0.05 * turn)), Math.max(0.9, coming[1] - 0.06), Math.max(0.2, coming[2] - 0.3)] : READY;
    for (let i = 0; i < 3; i++) this.blade[i] += (at[i] - this.blade[i]) * k;
    this.turn += (turn * 0.9 - this.turn) * k;
    this.yaw += (-0.28 * turn - this.yaw) * k;
  }

  /** `held` = míček v levé dlani (podávající) */
  hands(held: V3 | null): TennisHands {
    return {
      right: paddleGrip(this.blade, this.turn),
      left: held ? { at: held, fingers: [0, 0.1, 1], palm: [0, 1, -0.1], curl: 0.2 } : { at: [0.27, 1.06, 0.27], fingers: [-0.25, -0.1, 0.95], palm: [-0.9, -0.3, -0.25], curl: 0.35 },
    };
  }
}

/** míček napravo od těla se hraje forhendem, před tělem a vlevo bekhendem */
export const strokeSide = (x: number): 1 | -1 => (x < -0.12 ? 1 : -1);
/** kam si má hráč míček vzhledem k tělu nastavit: vpravo vedle těla, nebo před sebe */
export const strokeSpot = (turn: number): { x: number; z: number } => ({ x: turn > 0 ? -0.4 : 0.02, z: 0.52 });
