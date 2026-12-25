// Vesla pramičky: natočení v havlenkách během záběru a místo, kde je veslař drží. Čistá logika, model i postava berou
// stejné hodnoty. Loď: +x vlevo, +z k přídi; veslař sedí zády k přídi, jeho soustava je proti ní otočená o 180°.
import { ROWBOAT_SEAT_Y, strokeMotion, type StrokeState } from './paddleCraftLogic';

type V3 = [number, number, number];
export interface OarGrip { at: V3; /** směr žerdi od rukojeti k listu */ shaft: V3 }

/** havlenka vlevo (střed otáčení) a místo sedící pánve v lodi */
export const OARLOCK: Readonly<V3> = [0.62, 0.5, -0.26];
export const ROWER_Z = 0.14;
/** střed rukojeti a listu vůči havlence: `in` dovnitř lodi, `out` ven, výška */
export const OAR = { in: 0.42, rise: 0.3, out: 1.22, drop: -0.75, grip: 0.16 } as const;
/** vesla v ruce mezi záběry: rukojeti před veslařem, listy nad vodou; u lodi bez veslaře leží podél boků */
const HELD = { sweep: 0.15, lift: 0.4 };
/** nejrychlejší přechod mezi klidem a záběrem (rad/s a m/s zdvihu listu), v záběru se neuplatní */
const SWEEP_RATE = 5, LIFT_RATE = 4;
/** zdvih listu v klidu (výš už ruce nemají kam) a nejmenší výška středu listu nad dnem */
const REST_LIFT = 0.55, BLADE_CLEAR = 0.14;
const toward = (from: number, to: number, max: number) => from + Math.max(-max, Math.min(max, to - from));

export class Oars {
  /** 0 = veslo u −x (veslařova levá ruka), 1 = u +x */
  readonly state: [{ sweep: number; lift: number }, { sweep: number; lift: number }] = [{ sweep: 0, lift: 0 }, { sweep: 0, lift: 0 }];

  constructor() { this.rest(); }
  rest(): void { this.set(null, Infinity); }
  /** `bed(x, z)` = výška dna v soustavě lodi; u břehu list jede mělčeji, aby se nezanořil do dlažby */
  update(dt: number, stroke: Readonly<StrokeState>, bed?: (x: number, z: number) => number): void { this.set(stroke, dt, bed); }

  /** střed spuštěného listu v soustavě lodi */
  blade(i: number): V3 {
    const s = i ? 1 : -1, { sweep } = this.state[i];
    return [s * (OARLOCK[0] + OAR.out * Math.cos(sweep)), OARLOCK[1] + OAR.drop, OARLOCK[2] - OAR.out * Math.sin(sweep)];
  }

  private set(stroke: Readonly<StrokeState> | null, dt: number, bed?: (x: number, z: number) => number): void {
    this.state.forEach((oar, i) => {
      const working = !!stroke?.active && (!stroke.side || stroke.side === (i ? 1 : -1));
      const m = strokeMotion(working ? stroke!.phase : 0, working);
      const held = !!stroke && !working;
      oar.sweep = toward(oar.sweep, held ? HELD.sweep : m.oarSweep, SWEEP_RATE * dt);
      let lift = held ? HELD.lift : m.bladeLift;
      if (bed) { const [x, y, z] = this.blade(i); lift = Math.max(lift, Math.min(REST_LIFT, bed(x, z) + BLADE_CLEAR - y)); }
      oar.lift = toward(oar.lift, lift, LIFT_RATE * dt);
    });
  }

  /** natočení modelu vesla (x, y, z): v záběru jde list od přídě k zádi a ruce k tělu */
  angles(i: number): V3 {
    const s = i ? 1 : -1, { sweep, lift } = this.state[i];
    return [0, s * sweep, s * Math.asin(Math.max(0, Math.min(1, lift / 1.28)))];
  }

  /** rukojeť levé (0) a pravé (1) ruky v soustavě veslaře */
  grips(): [OarGrip, OarGrip] {
    return [0, 1].map((i): OarGrip => {
      const s = i ? 1 : -1, [, ry, rz] = this.angles(i);
      const turn = (x: number, y: number): V3 => {
        const a = x * Math.cos(rz) - y * Math.sin(rz), b = x * Math.sin(rz) + y * Math.cos(rz);
        return [-a * Math.cos(ry), b, a * Math.sin(ry)]; // a rovnou do soustavy veslaře
      };
      const hand = turn(-s * OAR.in, OAR.rise), blade = turn(s * OAR.out, OAR.drop), d: V3 = [blade[0] - hand[0], blade[1] - hand[1], blade[2] - hand[2]], l = Math.hypot(...d);
      return { at: [hand[0] - s * OARLOCK[0], hand[1] + OARLOCK[1] - ROWBOAT_SEAT_Y, hand[2] + ROWER_Z - OARLOCK[2]], shaft: [d[0] / l, d[1] / l, d[2] / l] };
    }) as [OarGrip, OarGrip];
  }
}
