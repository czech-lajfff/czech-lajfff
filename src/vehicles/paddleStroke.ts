// Záběr pádlem na kajaku a raftu: jediný zdroj polohy pádla, rukou, náklonu lodi i pěny. Čistá logika bez three.js, testy
// tests/unit/paddleStroke.test.ts. Souřadnice lodi: x doleva, y nahoru (0 = hladina), z k přídi.
import { clamp01, smoothstep } from '../core/util';

export type Vec = [number, number, number];
export type PaddleKind = 'kayak' | 'raft';
/** střed žerdi mezi rukama (u raftu spodní ruka) a směr žerdi: u kajaku k levému listu, u raftu k jedinému listu */
export interface PaddlePose { at: Vec; axis: Vec }

/** záběry za minutu: volně a naplno; u kajaku se počítá každý list zvlášť */
export const CADENCE = { kayak: { calm: 60, full: 80 }, raft: { calm: 40, full: 52 } } as const;
/** ruce na žerdi (levá a pravá od `at`) a středy listů (m); raft drží levou nebo pravou dole podle strany */
export const KAYAK_GRIP = 0.29, KAYAK_BLADE = 0.92, RAFT_TOP = 0.42, RAFT_BLADE = 0.88;
/** list od středu ke špičce */
export const BLADE_HALF = 0.2;
/** díl cyklu, kdy list táhne; po tolika záběrech přesedne člověk na raftu na druhý bok a jak dlouho mu to trvá (s) */
const PULL = 0.55, SWITCH = 6, CROSS = 1.8;
const RAFT_LENGTH = RAFT_TOP + RAFT_BLADE;

/** pádlo v klidu: na kajaku napříč nad palubou, na raftu přes kolena */
export const REST: Record<PaddleKind, PaddlePose> = {
  kayak: { at: [0, 0.5, 0.22], axis: [1, 0, 0] },
  raft: { at: [0, 0.86, 0.22], axis: [1, 0, 0] },
};

export class PaddleStroke {
  /** počet záběrů od nasednutí; desetinná část je fáze */
  cycle = 0;
  /** záběry za sekundu */
  rate = 0;
  /** 0 = pádlo v klidu, 1 = plný záběr */
  weight = 0;
  /** na kterém boku raftu člověk sedí: 1 levý, −1 pravý, mezi tím přesedá */
  seat = 1;
  /** zabírá vně oblouku: 1 levý list šířeji, −1 pravý */
  wide = 0;
  /** lineární náběh, ze kterého se `weight` počítá plynule na obou koncích */
  private ramp = 0;
  private bench: 1 | -1 = 1;
  private left = SWITCH;

  constructor(readonly kind: PaddleKind) {}

  /** `thrust` −1 až 1 (vzad, vpřed), `turn` > 0 doleva, `pace` = rychlost lodi ku nejvyšší */
  update(dt: number, thrust: number, turn: number, pace: number): void {
    if (!(dt > 0)) return;
    const active = thrust !== 0 || Math.abs(turn) > 0.08, effort = Math.max(Math.abs(thrust), Math.abs(turn) * 0.5);
    const { calm, full } = CADENCE[this.kind], target = active ? (calm + (full - calm) * (clamp01(effort) + clamp01(pace)) / 2) / 60 : 0;
    const ease = (from: number, to: number, speed: number): number => from + (to - from) * (1 - Math.exp(-speed * dt));
    // naprázdno pádlo zůstane, kde je, a jen se vrátí do klidu; další záběr začne těsně před zasazením listu
    const plant = (): void => { this.cycle = Math.floor(this.cycle) + (thrust < 0 ? PULL + 0.12 : 0.88); };
    if (active && this.weight < 0.02) { plant(); this.rate = target * 0.4; }
    this.rate = ease(this.rate, target, 3);
    this.ramp = clamp01(this.ramp + (active ? 2.6 : -2.6) * dt);
    this.weight = smoothstep(0, 1, this.ramp);
    this.wide = ease(this.wide, Math.abs(turn) > 0.08 ? -Math.sign(turn) : 0, 4);
    if (this.kind === 'raft') {
      const outside = Math.abs(turn) > 0.08 ? (turn > 0 ? -1 : 1) : 0;
      const u = this.cycle - Math.floor(this.cycle), dry = this.weight < 0.3 || (u > PULL + 0.12 && u < 0.86);
      if (this.seat === this.bench) {
        if (active && dry && (outside ? outside !== this.bench : this.left <= 1)) { this.bench = this.bench > 0 ? -1 : 1; this.left = SWITCH; }
      }
      if (this.seat !== this.bench) {
        // při přesedání se nezabírá: záběr stojí, dokud není pádlo celé nad palubou, a na druhém boku začne znovu
        const over = this.over();
        this.seat += Math.sign(this.bench - this.seat) * Math.min(Math.abs(this.bench - this.seat), 2 * dt / CROSS);
        if (over < 1 && this.over() >= 1) plant();
        return;
      }
    }
    const before = Math.floor(this.cycle);
    this.cycle += (thrust < 0 ? -1 : 1) * this.rate * dt;
    this.left -= Math.abs(Math.floor(this.cycle) - before);
  }

  /** pádlo nad palubou při přesedání (0–1) */
  private over(): number { const s = smoothstep(-1, 1, this.seat) * 2 - 1; return smoothstep(0, 0.95, 1 - s * s); }

  /** člověk vystoupil: pádlo leží v klidu na boku, kde seděl */
  rest(): void { this.ramp = this.weight = this.rate = this.wide = 0; this.seat = this.bench; }

  pose(): PaddlePose {
    const n = Math.floor(this.cycle), u = this.cycle - n, rest = REST[this.kind];
    if (this.kind === 'kayak') {
      const side = n & 1 ? -1 : 1;
      return mix(rest, kayakShaft(u, side, clamp01(this.wide * side)), this.weight);
    }
    // na raftu se pádlo při přesedání zvedne listem dopředu a ruce si vymění místa
    // list míří vždy ven z člunu: strana se vymění ve chvíli, kdy je pádlo celé nad palubou
    const s = smoothstep(-1, 1, this.seat) * 2 - 1, over = this.over(), side = s < 0 ? -1 : 1;
    const home: PaddlePose = { at: [0.55 * s, rest.at[1], rest.at[2]], axis: [side * rest.axis[0], rest.axis[1], rest.axis[2]] };
    const carry: PaddlePose = { at: [0.5 * s, 1, 0.24], axis: [0.8 * s, 0.5, 0.8] };
    return mix(home, mix(raftShaft(u, side), carry, over), Math.max(this.weight, over));
  }

  /** kde na žerdi drží levá a pravá ruka */
  grips(): [number, number] {
    if (this.kind === 'kayak') return [KAYAK_GRIP, -KAYAK_GRIP];
    const s = smoothstep(-1, 1, this.seat);
    return [-RAFT_TOP * (1 - s), -RAFT_TOP * s];
  }

  /** středy listů v souřadnicích lodi */
  blades(pose = this.pose()): Vec[] {
    return (this.kind === 'kayak' ? [KAYAK_BLADE, -KAYAK_BLADE] : [RAFT_BLADE]).map((d) => along(pose, d));
  }

  /** náklon lodi za záběrem (rad, kladný doprava) */
  lean(): number {
    const u = this.cycle - Math.floor(this.cycle), power = u < PULL ? Math.sin(Math.PI * u / PULL) * this.weight : 0;
    return this.kind === 'kayak' ? (Math.floor(this.cycle) & 1 ? 1 : -1) * 0.05 * power : -Math.sign(this.seat) * 0.02 * power;
  }
}

export const along = ({ at, axis }: PaddlePose, d: number): Vec => [at[0] + axis[0] * d, at[1] + axis[1] * d, at[2] + axis[2] * d];
/** o kolik je spodní konec listu pod hladinou (m) */
export const bladeDepth = (blade: Vec, axis: Vec): number => BLADE_HALF * Math.abs(axis[1]) - blade[1];

const unit = (v: Vec): Vec => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const mix = (a: PaddlePose, b: PaddlePose, k: number): PaddlePose => {
  const m = (p: Vec, q: Vec): Vec => [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k, p[2] + (q[2] - p[2]) * k];
  return { at: m(a.at, b.at), axis: unit(m(a.axis, b.axis)) };
};
/** list se zanoří hned po zasazení a vytáhne se těsně před koncem tahu */
const dip = (k: number): number => smoothstep(-0.06, 0.16, k) * (1 - smoothstep(0.84, 1.06, k));

/**
 * Levý list kajaku v tahu, k = 0 u chodidel, 1 u boků. Střed žerdi jde za listem na jeho stranu: plochý záběr drží ruce pod očima
 * a žerď přitom zůstane nad palubou (hlídá test proti síti trupu).
 */
function kayakPull(k: number, wide: number): PaddlePose {
  const blade: Vec = [0.71 + 0.11 * k + 0.02 * wide * Math.sin(Math.PI * clamp01(k)), 0.14 - 0.26 * dip(k), 0.74 - 0.88 * k];
  // Na začátku tahu drží horní ruka žerď dál před vestou, spodní musí zůstat nad palubou.
  const reach = 1 - smoothstep(0, 0.5, k);
  const x = 0.1 + 0.02 * k - 0.055 * reach + 0.02 * wide * Math.sin(Math.PI * clamp01(k)), z = 0.18 + 0.18 * k + 0.085 * reach, dx = blade[0] - x, dz = blade[2] - z;
  const at: Vec = [x, blade[1] + Math.sqrt(Math.max(0.09, KAYAK_BLADE ** 2 - dx * dx - dz * dz)), z];
  return { at, axis: unit([dx, blade[1] - at[1], dz]) };
}
/** jediný list na levém boku raftu */
function raftPull(k: number): PaddlePose {
  const blade: Vec = [1.02, 0.12 - 0.34 * dip(k), 0.52 - 0.86 * k], x = 0.74, z = 0.26 - 0.2 * k, dx = blade[0] - x, dz = blade[2] - z;
  const axis = unit([dx, -Math.sqrt(RAFT_LENGTH ** 2 - dx * dx - dz * dz), dz]);
  return { at: [blade[0] - axis[0] * RAFT_BLADE, blade[1] - axis[1] * RAFT_BLADE, blade[2] - axis[2] * RAFT_BLADE], axis };
}
const mirrorKayak = ({ at, axis }: PaddlePose): PaddlePose => ({ at: [-at[0], at[1], at[2]], axis: [axis[0], -axis[1], -axis[2]] });
const mirrorRaft = ({ at, axis }: PaddlePose): PaddlePose => ({ at: [-at[0], at[1], at[2]], axis: [-axis[0], axis[1], axis[2]] });

/** plynulý přechod mezi koncem tahu a dalším zasazením: navazuje polohou i rychlostí, uprostřed se pádlo zvedne o `up` a list vyjde do strany o `out` */
function recover(w: number, end: (k: number) => PaddlePose, next: (k: number) => PaddlePose, up: number, out = 0): PaddlePose {
  const e = 0.01, span = (1 - PULL) / PULL, a = end(1), a0 = end(1 - e), b = next(0), b1 = next(e), w2 = w * w, w3 = w2 * w;
  const h = (p: Vec, p0: Vec, q: Vec, q1: Vec, i: number): number => (2 * w3 - 3 * w2 + 1) * p[i] + (w3 - 2 * w2 + w) * (p[i] - p0[i]) / e * span
    + (3 * w2 - 2 * w3) * q[i] + (w3 - w2) * (q1[i] - q[i]) / e * span;
  const at = [0, 1, 2].map((i) => h(a.at, a0.at, b.at, b1.at, i)) as Vec, axis = [0, 1, 2].map((i) => h(a.axis, a0.axis, b.axis, b1.axis, i)) as Vec;
  const mid = Math.sin(Math.PI * w) ** 2;
  at[1] += up * mid; axis[0] += out * mid; axis[1] += out * 0.55 * mid;
  return { at, axis: unit(axis) };
}

function kayakShaft(u: number, side: 1 | -1, wide: number): PaddlePose {
  const left = u < PULL ? kayakPull(u / PULL, wide) : recover((u - PULL) / (1 - PULL), (k) => kayakPull(k, wide), (k) => mirrorKayak(kayakPull(k, 0)), 0.09);
  return side > 0 ? left : mirrorKayak(left);
}
function raftShaft(u: number, side: 1 | -1): PaddlePose {
  const left = u < PULL ? raftPull(u / PULL) : recover((u - PULL) / (1 - PULL), raftPull, raftPull, -0.3, 0.6);
  return side > 0 ? left : mirrorRaft(left);
}
