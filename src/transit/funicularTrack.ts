// Okolí trati lanovky na Petřín: betonová deska s lanem a schodištěm, volný průjezdný profil bez stromů a označníky mimo schody nástupišť.
import * as THREE from 'three';
import { FUNICULAR_RAIL } from './funicularDutyLogic';
import { UJEZD_EXIT } from './funicularCut';
import { HALL_HALF, HALLS } from './funicularHalls';
import { PLATFORM_EDGE, PLATFORM_SIDES, PLATFORM_SITES, PLATFORM_WIDTH, type FunicularPose } from './funicularPlatforms';

/** úsek osy koleje; `null` = přerušení */
export interface TrackPoint { x: number; z: number; nx: number; nz: number; s: number }
type Add = (x: number, z: number, position: number[], color: THREE.Color, normal: readonly [number, number, number]) => void;
/** povrch desky, podložek pod kolejnicemi a lana nad terénem (m) */
const SLAB = 0.06, PAD = 0.1, CABLE = 0.19;
/** polovina šířky desky; schodiště se vejde mezi vůz a její okraj */
export const SLAB_HALF = 2.3;
const GAUGE_HALF = 0.72, PAD_HALF = 0.15, PAD_LEN = 0.09, PAD_GAP = 0.75, CABLE_HALF = 0.02, PULLEY_GAP = 7.5, PULLEY_CURVE = 3;
/** služební schodiště vpravo při jízdě nahoru (−n): krajní líce bočnic, délka stupně podél trati */
export const TRACK_STAIRS = [-2.24, -1.66] as const;
/** schodiště začíná a končí tolik metrů od konců trati, za halami */
export const TRACK_STAIRS_CLEAR = [12, 28] as const;
const STEP = 0.6, STEP_LEN = 0.5, STRINGER = 0.05, STRINGER_TOP = 0.27, TREAD = 0.06;
const CONCRETE = new THREE.Color('#a49f94'), EDGE = new THREE.Color('#9da1a6'), PLATE = new THREE.Color('#4a4a4b'), ROPE = new THREE.Color('#2c2b29');
const GRATE = new THREE.Color('#6a7074'), TREAD_EDGE = new THREE.Color('#b4babd'), STRINGER_STEEL = new THREE.Color('#9aa0a3'), WHEEL = new THREE.Color('#6d6f70');

/**
 * Pevná jízdní dráha jedné koleje podle podoby po obnově 2026 (docs/FUNICULAR.md): souvislá betonová deska bez pražců,
 * kolejnice na ocelových podložkách, uprostřed tažné lano na kladkách a vpravo při jízdě nahoru schodiště z roštu.
 * `points` jdou od Újezdu nahoru, kolejnice leží nad podložkami (`FUNICULAR_RAIL`). `stairs(s)` = na tomto místě schodiště je,
 * `foot` = spodek boku desky.
 */
export function trackBed(points: readonly (TrackPoint | null)[], ground: (x: number, z: number) => number, add: Add, stairs: (s: number) => boolean = () => false, foot: (x: number, z: number, y: number) => number = (_x, _z, y) => y - 0.35): void {
  const UP = [0, 1, 0] as const, put = (p: TrackPoint, u: number, lift: number): [number, number, number] => { const x = p.x + p.nx * u, z = p.z + p.nz * u; return [x, ground(x, z) + lift, z]; };
  // plocha mezi řezy a, b od u0 do u1; `lift` nad terénem
  const strip = (a: TrackPoint, b: TrackPoint, u0: number, u1: number, lift: number, color: THREE.Color): void => {
    const A = put(a, u0, lift), B = put(a, u1, lift), C = put(b, u1, lift), D = put(b, u0, lift);
    add((a.x + b.x) / 2, (a.z + b.z) / 2, [...A, ...D, ...C, ...A, ...C, ...B], color, UP);
  };
  let next = 0;
  points.forEach((b, i) => {
    const a = i ? points[i - 1] : null;
    if (!a || !b) return;
    const len = b.s - a.s, mix = (s: number): TrackPoint => { const t = (s - a.s) / len; return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, nx: a.nx, nz: a.nz, s }; };
    // deska se láme pod kolejnicemi: v jednom kuse by na prohnutém svahu kolejnici překryla nebo by jí prorostl terén
    for (const [u0, u1] of [[-SLAB_HALF, -GAUGE_HALF], [-GAUGE_HALF, GAUGE_HALF], [GAUGE_HALF, SLAB_HALF]]) strip(a, b, u0, u1, SLAB, CONCRETE);
    // boky desky; mimo most sahají pod terén, aby na příčném svahu nevznikla mezera
    for (const side of [-1, 1]) {
      const u = side * SLAB_HALF, A = put(a, u, SLAB), D = put(b, u, SLAB), low = (p: readonly number[]): [number, number, number] => [p[0], foot(p[0], p[2], p[1] - SLAB), p[2]], F = low(A), G = low(D);
      add((a.x + b.x) / 2, (a.z + b.z) / 2, facing([F, A, D, G], [a.nx * side, 0, a.nz * side]), EDGE, [a.nx * side, 0, a.nz * side]);
    }
    strip(a, b, -CABLE_HALF, CABLE_HALF, CABLE, ROPE);
    for (let k = Math.ceil(a.s / PAD_GAP); k * PAD_GAP < b.s; k++) {
      const p = mix(k * PAD_GAP - PAD_LEN), q = mix(k * PAD_GAP + PAD_LEN);
      for (const side of [-1, 1]) strip(p, q, side * GAUGE_HALF - PAD_HALF, side * GAUGE_HALF + PAD_HALF, PAD, PLATE);
    }
    // kladky: v přímé řídce, v oblouku hustěji
    const turn = Math.abs(a.nx * b.nz - a.nz * b.nx) / len;
    if (b.s >= next) {
      const s = Math.max(a.s, next), p = mix(s - 0.13), q = mix(s + 0.13);
      strip(p, q, -0.12, 0.12, CABLE - 0.03, WHEEL);
      for (const [f, n] of [[p, -1], [q, 1]] as const) {
        const L = put(f, -0.12, SLAB), R = put(f, 0.12, SLAB), M = put(f, 0.12, CABLE - 0.03), K = put(f, -0.12, CABLE - 0.03), dx = -f.nz * n, dz = f.nx * n;
        add(f.x, f.z, facing([L, R, M, K], [dx, 0, dz]), WHEEL, [dx, 0, dz]);
      }
      next = s + (turn > 0.004 ? PULLEY_CURVE : PULLEY_GAP);
    }
    if (!stairs(a.s) || !stairs(b.s)) return;
    // schodiště stojí na desce, ne na terénu: ten pod ní může být na příčném svahu o decimetr níž a stupně by v ní zmizely
    const [u0, u1] = TRACK_STAIRS, deck = (t: TrackPoint, u: number): number => { const out = put(t, -SLAB_HALF, SLAB)[1]; return out + (put(t, -GAUGE_HALF, SLAB)[1] - out) * (u + SLAB_HALF) / (SLAB_HALF - GAUGE_HALF); };
    const slab = (s: number, u: number): number => { const t = (s - a.s) / len; return deck(a, u) * (1 - t) + deck(b, u) * t; };
    // bočnice po dvou dílech trati; je tak vysoká, aby zakryla konce stupňů i na jejich dolní, od svahu odlehlé hraně
    const c = i % 2 ? null : points[i - 2];
    if (c && stairs(c.s)) for (const [e0, e1] of [[u0, u0 + STRINGER], [u1 - STRINGER, u1]]) {
      const at = (t: TrackPoint, u: number, lift: number): [number, number, number] => [t.x + t.nx * u, deck(t, u) + lift, t.z + t.nz * u];
      const A = at(c, e0, STRINGER_TOP), B = at(c, e1, STRINGER_TOP), C = at(b, e1, STRINGER_TOP), D = at(b, e0, STRINGER_TOP);
      add(a.x, a.z, [...A, ...D, ...C, ...A, ...C, ...B], STRINGER_STEEL, UP);
      for (const [u, n, E, F] of [[e0, -1, A, D], [e1, 1, B, C]] as const) {
        const normal = [a.nx * n, 0, a.nz * n] as const;
        add(a.x, a.z, facing([at(c, u, -0.05), E, F, at(b, u, -0.05)], normal), STRINGER_STEEL, normal);
      }
    }
    for (let k = Math.ceil(a.s / STEP); k * STEP < b.s; k++) {
      // stupeň je vodorovný, svah překonává mezera mezi stupni
      const p = mix(k * STEP), q = mix(k * STEP + STEP_LEN), y = Math.max(...[p, q].flatMap((t) => [slab(t.s, u0), slab(t.s, u1), put(t, u0, SLAB)[1], put(t, u1, SLAB)[1]])) + 0.03;
      const at = (t: TrackPoint, u: number): [number, number, number] => [t.x + t.nx * u, y, t.z + t.nz * u];
      add(p.x, p.z, facing([at(p, u0), at(p, u1), at(q, u1), at(q, u0)], UP), GRATE, UP);
      // světlé čelo roštu: při pohledu zdola je z něj poznat stupeň, ne díra mezi bočnicemi
      const low = (u: number): [number, number, number] => { const [x, h, z] = at(p, u); return [x, h - TREAD, z]; }, face = [p.x - q.x, 0, p.z - q.z] as const, length = Math.hypot(face[0], face[2]), front = [face[0] / length, 0, face[2] / length] as const;
      add(p.x, p.z, facing([low(u0), low(u1), at(p, u1), at(p, u0)], front), TREAD_EDGE, front);
    }
  });
}
export const BED_LEVELS = [SLAB, PAD, FUNICULAR_RAIL] as const;

/** dva trojúhelníky čtyřúhelníku otočené podle normály */
function facing([a, b, c, d]: [number, number, number][], n: readonly [number, number, number]): number[] {
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const side = (u[1] * v[2] - u[2] * v[1]) * n[0] + (u[2] * v[0] - u[0] * v[2]) * n[1] + (u[0] * v[1] - u[1] * v[0]) * n[2];
  return side > 0 ? [...a, ...b, ...c, ...a, ...c, ...d] : [...a, ...c, ...b, ...a, ...d, ...c];
}

const SIGN_UP = -8.2;
/** Označník zastávky: u haly venku vedle dveří, jinak za zábradlím nástupiště, nikdy na schodech. */
export function signSpot(name: string, pose: FunicularPose): { x: number; z: number } | null {
  // dveře východu na náměstíčko: vedle nich venku
  if (HALLS[name]?.vestibule) { const E = UJEZD_EXIT, s = Math.sin(pose.heading), c = Math.cos(pose.heading), u = E.near + 0.5, d = E.out + 0.8; return { x: pose.x + c * u + s * d, z: pose.z - s * u + c * d }; }
  const hall = HALLS[name], side = hall?.doors[0]?.side ?? PLATFORM_SIDES[name]?.[0];
  if (!side) return null;
  const door = hall?.doors[0], u = side * (hall ? HALL_HALF + 1.1 : (PLATFORM_SITES[name] ? PLATFORM_SITES[name].stairs[1] + 0.9 : PLATFORM_EDGE + PLATFORM_WIDTH + 0.45));
  // v Nebozízku vedle schodů na cestu; před jejich patou by zavazel a pod nástupištěm by stál pod zdí
  const d = door ? (door.a > 0 ? door.a - 0.8 : door.b + 0.8) : PLATFORM_SITES[name] ? SIGN_UP : 0, s = Math.sin(pose.heading), c = Math.cos(pose.heading);
  return { x: pose.x + c * u + s * d, z: pose.z - s * u + c * d };
}

/**
 * Zasahuje strom výšky `h` větvemi do průjezdného profilu vozu nebo do haly? `off` = vzdálenost kmene od osy koleje,
 * `halls` = polohy stanic s halou.
 */
export function crownInTrack(x: number, z: number, h: number, off: number, halls: readonly { name: string; pose: FunicularPose }[]): boolean {
  // koruna jehličnanu má dole poloměr asi pětinu výšky
  const crown = Math.min(0.24 * h, 4.5);
  if (off < SLAB_HALF + 0.3 + crown) return true;
  return halls.some(({ name, pose }) => {
    const [d0, d1] = HALLS[name].d, s = Math.sin(pose.heading), c = Math.cos(pose.heading), dx = x - pose.x, dz = z - pose.z;
    const u = Math.max(0, Math.abs(c * dx - s * dz) - HALL_HALF - 0.3), d = s * dx + c * dz, along = Math.max(0, d0 - d, d - d1);
    return Math.hypot(u, along) < crown;
  });
}
