// Násypka svozového vozu: deska lisu a odpad, který do ní padá z nádoby. Čistá logika bez kreslení.
// Souřadnice jsou v soustavě vozu: x napříč, y od vozovky, z dopředu od středu vozu.
import { mulberry32 } from '../core/util';
import { binLiftPose, type BinLiftMotion, type WasteKind } from './wasteLogic';

/** Jeden cyklus lisu; Terberg Olympus HCT uvádí 18 s (docs/SVOZ.md). */
export const PACK_SECONDS = 18;
/** Přesah násypky za karoserii (m). */
export const HOPPER_OVERHANG = 0.82;
/** Rozměry násypky, z je vůči zádi karoserie (−délka/2). */
export const HOPPER = {
  halfWidth: 1.07, floor: 1.06, sill: 1.48, back: -0.055, rear: -0.76,
  /** závěs desky a jeho dolní a horní poloha */
  hinge: -0.16, low: 1.82, high: 2.98, plate: 0.74,
} as const;
/** Čep vyklápěče na hraně násypky a zavěšená nádoba vůči němu. */
export const LIFT_Y = 1.52, LIFT_Z = -HOPPER_OVERHANG;
const BIN_Y = -1.42, BIN_Z = -0.48;
const OPEN = 0.87;

/** Poloha dna nádoby na vyklápěči; `rear` = záď karoserie. */
export function hungBin(angle: number, rear: number): { y: number; z: number } {
  const c = Math.cos(angle), s = Math.sin(angle);
  return { y: LIFT_Y + BIN_Y * c - BIN_Z * s, z: rear + LIFT_Z + BIN_Y * s + BIN_Z * c };
}

const ease = (t: number) => { const u = Math.max(0, Math.min(1, t)); return u * u * (3 - 2 * u); };

export interface PackerPose {
  /** výška závěsu desky */
  y: number;
  /** odklon desky od svislice dozadu */
  angle: number;
}
/** Deska se nahoře odklopí, sjede do násypky, přitlačí odpad k vozu a vyveze ho do nástavby. */
export function packerPose(elapsed: number): PackerPose {
  const t = Number.isFinite(elapsed) ? Math.max(0, Math.min(PACK_SECONDS, elapsed)) : 0;
  const { low, high } = HOPPER;
  const down = ease((t - 3) / 4), up = ease((t - 12) / 6);
  return { y: high + (low - high) * (down - up), angle: OPEN * (ease(t / 3) - ease((t - 7) / 5)) };
}

/** Kus odpadu; tvar určuje model, tady jen pohyb. */
export interface WastePiece {
  shape: number;
  color: number;
  size: readonly [number, number, number];
  /** místo v nádobě (souřadnice nádoby) */
  bin: readonly [number, number, number];
  /** místo v násypce, z vůči zádi */
  rest: readonly [number, number, number];
  turn: readonly [number, number, number];
  /** kdy se během cyklu uvolní (s) */
  at: number;
  /** čas od uvolnění; záporný = ještě v nádobě */
  age: number;
  /** místo a čas průchodu hrdlem nádoby */
  mouth: { x: number; y: number; z: number; age: number } | null;
}

const LOOKS: Record<WasteKind, { count: number; pick: (r: () => number) => Pick<WastePiece, 'shape' | 'color' | 'size'> }> = {
  paper: { count: 46, pick: r => ({ shape: 0, color: [0xa9804f, 0xb98f5e, 0x94703f, 0xe4e1d8, 0xd2d3d0, 0xb9c3cc][Math.floor(r() * 6)],
    size: r() < 0.4 ? [0.16 + r() * 0.12, 0.08 + r() * 0.1, 0.12 + r() * 0.1] : [0.2 + r() * 0.14, 0.012 + r() * 0.02, 0.16 + r() * 0.12] }) },
  plastic: { count: 58, pick: r => {
    const box = r() < 0.25, s = box ? 1 : 0.8 + r() * 0.4;
    return box
      ? { shape: 0, color: [0xe8e6df, 0x4f83b8, 0xc94f3d, 0xe0b340][Math.floor(r() * 4)], size: [0.07, 0.2, 0.07] }
      : { shape: 1, color: [0xc5dbe6, 0x8fb9d6, 0x7fae8c, 0xe9edee, 0xd8dde0][Math.floor(r() * 5)], size: [s, s, s * (0.55 + r() * 0.45)] };
  } },
  glass: { count: 58, pick: r => { const s = 0.75 + r() * 0.3; return { shape: 1, color: [0x2f5a35, 0x3d6b3a, 0x5a3a1c, 0xb9cfc9][Math.floor(r() * 4)], size: [s, s, s] }; } },
};

/** Dno násypky: vzadu se zvedá k hraně, `z` je vůči zádi karoserie. */
export const hopperFloor = (z: number): number => HOPPER.floor + Math.max(0, -0.5 - z) * 0.77;

/** Náplň jedné nádoby. Nahoře leží kusy, které vypadnou první. */
export function wasteLoad(kind: WasteKind, seed: number): WastePiece[] {
  const r = mulberry32(seed), { count, pick } = LOOKS[kind];
  return Array.from({ length: count }, (_, i) => {
    const deep = i / count, look = pick(r), across = (r() - 0.5) * 2, z = HOPPER.rear + 0.2 + r() * 0.36;
    // Dlouhé kusy leží na boku, desky naplocho; jinak by trčely dnem.
    const lying = look.shape === 1 || look.size[1] > look.size[0] ? Math.PI / 2 : 0;
    return {
      ...look,
      bin: [(r() - 0.5) * 0.2, 0.78 - 0.44 * deep, (r() - 0.5) * 0.12] as const,
      rest: [across * (0.5 + 0.35 * r()), hopperFloor(z) + 0.16 + 0.19 * deep * (1 - 0.6 * Math.abs(across)), z] as const,
      turn: [(r() - 0.5) * 0.5, r() * 6.28, lying + (r() - 0.5) * 0.5] as const,
      at: 3.4 + 1.7 * deep + 0.15 * r(),
      age: -1, mouth: null,
    };
  });
}

/** největší dosah kusu od středu (m); láhev má velikost jako násobek 0,34 m */
const reach = (p: WastePiece) => p.shape === 1 ? 0.17 * Math.max(...p.size) : Math.hypot(...p.size) / 2;

/** Místo kusu ve voze a poměrné stlačení ve směru jízdy. */
export interface PiecePose { x: number; y: number; z: number; squash: number; spin: number; fit: number }

/** Natěsnaný kus v nádobě; venku se rozloží na plnou velikost. */
const PACKED = 0.8;

const G = 9.81, MOUTH = 1.0;

/** Náplň, která se z nádoby sype, zůstane v násypce a lis ji odveze. */
export class WasteLoad {
  /** čas lisu; null = deska stojí nahoře */
  packing: number | null = null;
  private binAngle = 0;
  private lid = 0;
  /** nádoba visí na vyklápěči */
  private hung = false;
  constructor(public pieces: WastePiece[], private readonly rear: number) {}

  /** Nová plná nádoba na vyklápěči; nedokončený lis předtím dojede. */
  hang(load: () => WastePiece[]): void {
    if (this.packing !== null) this.endPack();
    // Nevysypaná nádoba zavěšená znovu: co už spadlo, v násypce zůstává.
    if (!this.pieces.length) this.pieces = load();
    this.hung = true;
    this.binAngle = this.lid = 0;
  }

  /** Nádobu vzali z vyklápěče. */
  release(): void { this.hung = false; }

  tip(motion: BinLiftMotion): void {
    const pose = binLiftPose(motion);
    this.binAngle = pose.binAngle;
    this.lid = pose.lidAngle;
    if (motion.phase !== 'cycle') return;
    for (const p of this.pieces) if (p.age < 0 && motion.elapsed >= p.at) p.age = 0;
  }

  /** Kusy, které už opustily nádobu. */
  get fallen(): number { return this.pieces.reduce((n, p) => n + Number(p.mouth !== null), 0); }

  pack(): void { if (this.packing === null) this.packing = 0; }
  private endPack(): void { this.packing = null; this.pieces = []; }

  /** Vrací true, dokud se něco hýbe. */
  update(dt: number): boolean {
    const step = Math.max(0, dt);
    let moving = this.packing !== null;
    for (const p of this.pieces) if (p.age >= 0) {
      p.age += step;
      const slide = Math.sqrt(2 * (MOUTH - p.bin[1]) / (G * 0.45));
      if (!p.mouth && p.age >= slide) p.mouth = { ...this.inBin(p, MOUTH), age: slide };
      if (!p.mouth || p.age - p.mouth.age < 1) moving = true;
    }
    if (this.packing !== null) {
      this.packing += step;
      if (this.packing >= PACK_SECONDS) this.endPack();
    }
    return moving;
  }

  private inBin(p: WastePiece, up: number) {
    const at = hungBin(this.binAngle, this.rear), c = Math.cos(this.binAngle), s = Math.sin(this.binAngle);
    return { x: p.bin[0], y: at.y + up * c - p.bin[2] * s, z: at.z + up * s + p.bin[2] * c };
  }

  /** Poloha kusu, nebo null, když není vidět (zavřená či odvezená nádoba). */
  pose(p: WastePiece): PiecePose | null {
    if (!p.mouth) {
      if (!this.hung || this.lid === 0) return null;
      const up = p.age < 0 ? p.bin[1] : Math.min(MOUTH, p.bin[1] + 0.5 * G * 0.45 * p.age * p.age);
      return { ...this.inBin(p, up), squash: 1, spin: this.binAngle, fit: PACKED };
    }
    const [x, y, restZ] = p.rest, z = this.rear + restZ, m = p.mouth;
    const time = Math.sqrt(2 * Math.max(0.05, m.y - y) / G), u = Math.min(1, (p.age - m.age) / time);
    const at: PiecePose = { x: m.x + (x - m.x) * u, y: m.y + (y - m.y) * u * u, z: m.z + (z - m.z) * u, squash: 1, spin: this.binAngle * (1 - u), fit: PACKED + (1 - PACKED) * u };
    return this.packing === null ? at : this.pressed(at, reach(p));
  }

  /** Deska odpad nejdřív stlačí dolů, potom ho přitlačí k vozu a vyveze nahoru. */
  private pressed(at: PiecePose, r: number): PiecePose {
    const { y: hy, angle } = packerPose(this.packing!), hinge = this.rear + HOPPER.hinge, front = this.rear + HOPPER.back;
    const lifted = this.packing! > 12 ? hy - HOPPER.low : 0;
    const tipY = hy - HOPPER.plate * Math.cos(angle), tan = Math.tan(angle);
    if (this.packing! < 7) {
      const plateY = tan > 0.01 ? hy - (hinge - at.z) / tan : hy;
      at.y = Math.max(hopperFloor(at.z - this.rear) + 0.06, Math.min(at.y, Math.max(plateY, tipY) - 0.06));
      return at;
    }
    // Od nejnižší polohy: kus je vždy před deskou, u stěny se zploští.
    const surface = hinge - (hy - lifted - Math.max(at.y, tipY)) * tan + 0.03;
    at.y = Math.max(HOPPER.floor + 0.06, Math.min(at.y, HOPPER.low - 0.1));
    // Celý kus, nejen jeho střed, zůstává před deskou; v těsné mezeře se zploští na její šířku.
    const begin = ease(this.packing! - 7), face = surface + 0.02, room = Math.min(r, Math.max(0, front - face) / 2);
    at.z = Math.min(front - 0.02, Math.max(at.z, face + room * begin));
    at.squash = Math.max(0.12, Math.min(1, (front - at.z) / (0.16 + (Math.max(0.16, r) - 0.16) * begin)));
    at.y += lifted;
    return at;
  }
}
