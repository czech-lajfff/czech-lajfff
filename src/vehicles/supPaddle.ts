// Pádlo na paddleboardu: kde má list a hlavici během záběru, přenosu a výměny stran a kde ho drží ruce.
// Soustava prkna: x doleva, y od hladiny, z dopředu. Čistá logika, model i postava berou stejné hodnoty.
import { strokeMotion, type StrokeState } from './paddleCraftLogic';

type V3 = [number, number, number];
export interface SupGrip {
  /** levá a pravá dlaň vůči chodidlům na palubě (m) */
  hands: readonly [V3, V3];
  /** směr žerdi od listu k hlavici */
  shaft: V3;
  /** nakolik levá a pravá ruka drží hlavici (1), nebo žerď (0) */
  top: readonly [number, number];
}

/** délka od počátku modelu (horní okraj listu) k hlavici a výška paluby nad hladinou */
export const SUP_SHAFT = 1.72;
export const SUP_DECK = 0.17;
/** spodní a horní úchop na žerdi vstoje a vkleče */
const GRIPS = { stand: [1.2, 1.7], kneel: [0.72, 1.2] } as const;
/** sekundy na přenos z jedné strany na druhou */
const SWAP_SECONDS = 0.9;
const mix = (a: number, b: number, w: number) => a + (b - a) * w;
const toward = (from: number, to: number, max: number) => from + Math.max(-max, Math.min(max, to - from));
const smooth = (x: number) => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };

export class SupPaddle {
  /** strana pádla: −1 pravá, 1 levá, mezi tím se přenáší přes příď */
  cross = -1;
  private z = 0.5;
  private lift = 0.12;
  private kneel = 0;
  readonly blade: V3 = [0, 0, 0];
  readonly shaft: V3 = [0, 1, 0];

  constructor() { this.solve(); }

  rest(): void { this.cross = -1; this.z = 0.5; this.lift = 0.12; this.kneel = 0; this.solve(); }

  update(dt: number, stroke: Readonly<StrokeState>, kneeling: boolean): void {
    this.cross = toward(this.cross, stroke.side || this.cross, 2 * dt / SWAP_SECONDS);
    this.kneel = toward(this.kneel, kneeling ? 1 : 0, 2.5 * dt);
    const m = strokeMotion(stroke.phase, stroke.active);
    // záběr končí u chodidel; mimo záběr se list nese nízko nad vodou. Omezená rychlost vyhladí začátek a konec pádlování.
    const z = stroke.active ? -0.12 + 0.92 * (m.bladeZ + 0.75) / 1.65 : 0.45, lift = stroke.active ? m.bladeLift * 0.3 : 0.12;
    this.z = toward(this.z, z, 3.2 * dt); this.lift = toward(this.lift, lift, 2.2 * dt);
    this.solve();
  }

  private solve(): void {
    // uprostřed výměny jde list nad přídí před tělem a obě ruce jsou před hrudníkem
    const c = smooth((this.cross + 1) / 2) * 2 - 1, over = 1 - c * c, low = smooth(this.kneel), lift = this.lift * (1 - 0.6 * low) * (1 - 0.7 * over), out = 0.57 + lift * 0.5;
    const b: V3 = [c * out, mix(-0.08 + lift, 0.56 - 0.14 * low, Math.pow(over, 0.4)), mix(this.z, 1.45 - 0.7 * low, over)];
    const tx = c * 0.3, tz = mix(0.36 - this.z * 0.12, 0.3 - 0.3 * low, over), dx = tx - b[0], dz = tz - b[2];
    // vkleče drží níž, takže se žerď sklopí dopředu a hlavice nepřečnívá nad hlavou
    const dy = Math.sqrt(Math.max(0.2, SUP_SHAFT ** 2 - dx * dx - dz * dz));
    this.blade.splice(0, 3, ...b);
    this.shaft.splice(0, 3, dx / SUP_SHAFT, dy / SUP_SHAFT, dz / SUP_SHAFT);
    const l = Math.hypot(...this.shaft);
    for (let i = 0; i < 3; i++) this.shaft[i] /= l;
  }

  grip(): SupGrip {
    const [low, high] = [0, 1].map((i) => mix(GRIPS.stand[i], GRIPS.kneel[i], smooth(this.kneel)));
    // při výměně horní ruka sklouzne po žerdi níž, aby pádlo nešlo nad hlavu
    const slide = 0.32 * (1 - Math.abs(this.cross) ** 3);
    const hold = ([1, -1] as const).map((s) => {
      // ruka na straně pádla drží žerď, druhá hlavici; při výměně se na žerdi minou
      const top = smooth((1 - this.cross * s) / 2), along = mix(low, high - slide, top), pass = 4 * top * (1 - top) * 0.045 * s;
      return { top, at: [this.blade[0] + this.shaft[0] * along + pass, this.blade[1] + this.shaft[1] * along - SUP_DECK, this.blade[2] + this.shaft[2] * along] as V3 };
    });
    return { hands: [hold[0].at, hold[1].at], shaft: [...this.shaft], top: [hold[0].top, hold[1].top] };
  }

  /** nastaví model pádla; bez jezdce leží na palubě */
  apply(paddle: { position: { set(x: number, y: number, z: number): unknown }; rotation: { set(x: number, y: number, z: number): unknown } }, held: boolean): void {
    if (!held) { paddle.position.set(0.17, 0.24, -0.85); paddle.rotation.set(Math.PI / 2, 0, 0); return; }
    const [x, y, z] = this.shaft;
    paddle.position.set(...this.blade);
    // osa y modelu na směr žerdi, list zůstane napříč jízdě: Rx · Rz
    paddle.rotation.set(Math.atan2(z, y), 0, -Math.asin(Math.max(-1, Math.min(1, x))));
  }
}
