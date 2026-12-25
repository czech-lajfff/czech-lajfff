// Balení padáku na zemi: skokan u ležící látky klekne, střídavě levou a pravou rukou ji k sobě stáhne, hromádku
// shrne do vaku a vezme na záda. Čistá logika bez three.js; `t` je čas práce, chůzi k látce přidá Skydive.ts.
// Rozvržení: x a z v soustavě ležícího vrchlíku (skokan dosedl v počátku, látka leží na −z), ruce v soustavě postavy.

import type { GripTurn } from '../player/crewPose';

export const smooth = (x: number): number => { const v = Math.min(1, Math.max(0, x)); return v * v * (3 - 2 * v); };
/** zvlnění látky na zemi 0–1, stálé pro místo */
export const crease = (x: number, z: number): number => 0.5 + 0.25 * Math.sin(x * 3.1 + z * 1.7) + 0.25 * Math.sin(z * 4.3 - x * 1.9);
const mix = (a: number, b: number, w: number): number => a + (b - a) * w;

type Vec3 = [number, number, number];
/** stav látky; `pulled` = kolik metrů už k sobě stáhla levá a pravá ruka, `lift` = kde ruka látku právě drží (x, výška, z) */
export interface Packed { pulled: readonly [number, number]; bag: number; close: number; lift: Vec3 | null }
export const UNPACKED: Packed = { pulled: [0, 0], bag: 0, close: 0, lift: null };

/** kde skokan klečí (z) a jak daleko před sebou má hromádku */
export const PACK_AT = -1.9, PILE_AHEAD = 0.5;
const FOCUS = PACK_AT - PILE_AHEAD;
/** záběry a jejich délka (s), jeden stáhne `pull` m látky; vak, zatažení, přilba z hlavy na vak, vztyk, přehození na záda, dotažení popruhů a ruce z nich dolů (s) */
export const PACKING = { start: 1, hauls: 12, haul: 3.8, pull: 0.58, bag: 14, close: 4, helmet: 2.6, rise: 1.7, sling: 1.8, tighten: 0.8, strap: 0.6 } as const;
const T1 = PACKING.start + PACKING.hauls * PACKING.haul, T2 = T1 + PACKING.bag, T3 = T2 + PACKING.close, TH = T3 + PACKING.helmet, T4 = TH + PACKING.rise, T5 = T4 + PACKING.sling, T6 = T5 + PACKING.tighten;
/** kdy se začne plnit vak, kdy je zavřený, kdy je přilba v rukou, kdy se vak zvedá, kdy je na zádech, kdy popruhy sedí a kdy je práce hotová */
export const PACK_TIMES = { bag: T1, closed: T3, helmet: T3 + 0.6, lift: TH, slung: T5, worn: T6, done: T6 + PACKING.strap } as const;

const SACK_HEIGHT = 0.58;
/** poloměr a výška vaku v podílu `v` odspodu: `up` = vytažený kolem hromádky, `close` = stažený šňůrou, od 1 do 2 se při přehození utáhne */
export function sackRing(v: number, up: number, close: number): [number, number] {
  const belly = v < 0.2 ? 0.31 * (v / 0.2) ** 0.4 : 0.31, neck = smooth((v - 0.62) / 0.3);
  return [mix(belly, v > 0.95 ? 0.075 : 0.045, neck * Math.min(1, close)) * (1 - 0.38 * Math.max(0, close - 1)), 0.015 + SACK_HEIGHT * v * up];
}

/** Bod ležící látky po shrnutí; vrací x, z a výšku nad zemí: táhne se k hromádce před koleny a na kraji se skládá na sebe. */
export function gather(x: number, z: number, fold: number, cloth: number, p: Packed): Vec3 {
  const g = mix(p.pulled[0], p.pulled[1], smooth((x + 0.6) / 1.2));
  let X = x, Z = z, Y = fold;
  if (g > 0) {
    const dx = x, dz = FOCUS - z, s = Math.hypot(dx, dz), on = smooth(g / 0.5);
    // hromádka roste do poloměru; místo v ní si látka drží podle toho, odkud přišla
    const own = 0.06 + 0.46 * Math.min(1, s / 4) ** 0.6, q = s - g, far = mix(s, (q + own + Math.hypot(q - own, 0.25)) / 2, on);
    const pile = on * smooth((0.95 - far) / 0.45), r = Math.min(far * (1 - 0.5 * p.bag), mix(9, 0.26, smooth(p.bag * 4)));
    const a = Math.atan2(dx, dz), angle = a * (1 + 0.95 * pile * (1 - Math.abs(a) / Math.PI)) + 0.35 * pile * Math.sin(x * 4.1 + z * 2.3);
    X = r * Math.sin(angle); Z = FOCUS - r * Math.cos(angle);
    const dome = Math.sqrt(Math.max(0, 1 - (far / 0.62) ** 2)), full = Math.min(1, g / 3) ** 0.7;
    Y = fold * (1 - 0.6 * p.bag * pile) + pile * full * 0.44 * dome * (0.35 + 0.65 * crease(x * 1.6, z)) * (1 - 0.15 * p.bag);
  }
  if (p.lift && cloth > 0.5) Y = Math.max(Y, p.lift[1] - 0.8 * Math.hypot(X - p.lift[0], Z - p.lift[2]));
  return [X, Z, Y];
}

/** `left`, `right` = dlaně v soustavě postavy (m, +x vlevo); `sack` = dno vaku tamtéž; `work` null = postava už stojí volně */
export interface PackPose { work: 'kneel' | 'tool' | null; left: Vec3; right: Vec3; packed: Packed; sack: Vec3 | null; /** látka je celá ve vaku */ inside: boolean; /** přilba mimo hlavu: střed skořepiny v soustavě postavy, sklon temene od svislice a směr, kam se kloní (rad, 0 = dopředu) */ helmet?: { at: Vec3; tilt: number; side: number }; /** 0–1 = vak se stahuje do tvaru na zádech */ snug?: number; /** natočení dlaní, když drží vak */ turn?: readonly [GripTurn, GripTurn] }

const lerp3 = (a: Readonly<Vec3>, b: Readonly<Vec3>, w: number): Vec3 => [mix(a[0], b[0], w), mix(a[1], b[1], w), mix(a[2], b[2], w)];
const flip = (v: Readonly<Vec3>): Vec3 => [-v[0], v[1], v[2]];
/** dlaň vlevo: v klidu na hromádce, natažená k látce, přitažená ke kolenům */
const REST: Vec3 = [0.17, 0.2, 0.44], REACH: Vec3 = [0.34, 0.07, 0.9], NEAR: Vec3 = [0.13, 0.28, 0.42];

/** dlaň z boku na povrchu vaku (polovina šířky a tloušťka dlaně) */
const SIDE = 0.37;
/** pravá dlaň na popruhu a levá volně u boku */
const STRAP: Vec3 = [-0.12, 1.25, 0.18], LOOSE: Vec3 = [0.27, 0.86, 0.14];
/** natočení levé dlaně: na boku vaku, shora na hrdle, na popruhu, u těla; pravá je zrcadlově */
const ON_SACK: GripTurn = { fingers: [0, -0.25, 1], palm: [-1, 0, 0], curl: 0.15 }, ON_NECK: GripTurn = { fingers: [-0.5, -0.15, 0.85], palm: [0, -1, -0.15], curl: 0.85 }, ON_STRAP: GripTurn = { fingers: [-0.55, 0.8, 0.1], palm: [0, -0.1, -1], curl: 0.7 }, AT_SIDE: GripTurn = { fingers: [0, -1, 0.15], palm: [-1, 0, 0], curl: 0.25 };
const mirror = (g: GripTurn): GripTurn => ({ ...g, fingers: flip(g.fingers), palm: flip(g.palm) });

/** střed přilby připnuté na vaku: jak daleko od jeho osy, výška nad dnem a sklon temene ven */
const CLIP = { out: 0.35, up: 0.33, tilt: 1.35 } as const;
/** dlaň na přilbě ze strany a její natočení */
const BY_HELMET = 0.165, ON_HELMET: GripTurn = { fingers: [-0.25, 0.75, 0.6], palm: [-1, -0.1, 0], curl: 0.3 };
/** přilba na vaku; `side` = kam od osy vaku míří, se stažením vaku `close` jde blíž k ose, aby na něm ležela */
const clipped = (sack: Readonly<Vec3>, side: number, close = 1): NonNullable<PackPose['helmet']> => {
  const out = CLIP.out - sackRing(0.5, 1, 1)[0] + sackRing(0.5, 1, close)[0];
  return { at: [sack[0] + out * Math.sin(side), sack[1] + CLIP.up, sack[2] + out * Math.cos(side)], tilt: CLIP.tilt, side };
};

/** Ruce, látka a vak v čase práce `t`; `head` = střed přilby na hlavě klečícího skokana. */
export function packPose(t: number, head: Readonly<Vec3> = [0, 1.02, 0.14]): PackPose {
  const ground: Vec3 = [0, 0, PILE_AHEAD], done: [number, number] = [PACKING.pull * PACKING.hauls / 2, PACKING.pull * PACKING.hauls / 2];
  if (t < T1) {
    const n = Math.max(0, t - PACKING.start) / PACKING.haul, i = Math.floor(n), u = n - i, side = i % 2, pulled: [number, number] = [Math.ceil(i / 2) * PACKING.pull, Math.floor(i / 2) * PACKING.pull];
    // natáhnout se, sevřít, přitáhnout k sobě, přitlačit na hromádku
    const out = smooth(u / 0.34), back = smooth((u - 0.44) / 0.38), rest = smooth((u - 0.84) / 0.16);
    const spread = 1 - 0.5 * (i % 4 > 1 ? 1 : 0), reach: Vec3 = [REACH[0] * spread, REACH[1], REACH[2]];
    let hand = lerp3(lerp3(REST, reach, out), NEAR, back);
    hand[1] += 0.13 * Math.sin(Math.PI * Math.min(1, u / 0.34)) + 0.1 * Math.sin(Math.PI * back);
    hand = lerp3(hand, REST, rest);
    pulled[side] += PACKING.pull * back;
    // druhá ruka hromádku přidržuje
    const press: Vec3 = [REST[0], REST[1] - 0.03 * Math.sin(Math.PI * back), REST[2]], active = t > PACKING.start;
    const lift: Vec3 | null = active && u > 0.4 && u < 0.84 ? [side ? hand[0] : -hand[0], hand[1] - 0.02, PACK_AT - hand[2]] : null;
    return { work: 'kneel', left: side ? press : active ? hand : [...REST], right: flip(side ? hand : press), packed: { pulled, bag: 0, close: 0, lift }, sack: null, inside: false };
  }
  if (t < T2) {
    // pětkrát: povytáhnout okraj vaku kolem hromádky a látku stlačit dovnitř
    const n = (t - T1) / PACKING.bag * 5, i = Math.floor(n), u = n - i, bag = (i + smooth((u - 0.2) / 0.35)) / 5;
    const rim: Vec3 = [0.29, 0.03 + SACK_HEIGHT * bag, PILE_AHEAD - 0.03], push: Vec3 = [0.1, 0.3 + 0.2 * bag - 0.09 * smooth((u - 0.75) / 0.12), PILE_AHEAD - 0.04];
    const from = i ? lerp3(push, rim, smooth(u / 0.2)) : lerp3(REST, rim, smooth(u / 0.2)), hand = lerp3(from, push, smooth((u - 0.58) / 0.17));
    return { work: 'kneel', left: hand, right: flip(hand), packed: { pulled: done, bag, close: 0, lift: null }, sack: ground, inside: false };
  }
  if (t < T3) {
    const u = (t - T2) / PACKING.close, close = smooth(u / 0.7), top = 0.03 + SACK_HEIGHT;
    const hand = lerp3([0.1, 0.41, PILE_AHEAD - 0.04], [mix(0.28, 0.06, close), top + 0.03 * Math.sin(Math.PI * Math.min(1, Math.max(0, u * 3 - 2))), PILE_AHEAD - 0.03], smooth(u / 0.15));
    return { work: 'kneel', left: hand, right: flip(hand), packed: { pulled: done, bag: 1, close, lift: null }, sack: ground, inside: close > 0.98 };
  }
  const packed: Packed = { pulled: done, bag: 1, close: 1, lift: null }, held: Vec3 = [0, 0.72, 0.44];
  if (t < TH) {
    // oběma rukama sundá přilbu, přenese ji přes vak a připne na jeho vnější stranu
    const u = t - T3, on = clipped(ground, 0), up = smooth((u - 0.6) / 0.4), over = smooth((u - 0.9) / 1.1), off = u >= 0.6;
    const at = lerp3([head[0], head[1] + 0.17 * up, head[2] + 0.06 * up], on.at, over);
    at[1] += 0.1 * Math.sin(Math.PI * over); at[2] += 0.1 * Math.sin(Math.PI * over);
    const shift = smooth(u / 0.55), hand = lerp3([0.06, 0.03 + SACK_HEIGHT, PILE_AHEAD - 0.03], [BY_HELMET, at[1], at[2]], shift);
    hand[0] += 0.12 * Math.sin(Math.PI * shift);
    return { work: 'kneel', left: hand, right: flip(hand), packed, sack: ground, inside: true, helmet: off ? { at, tilt: on.tilt * over, side: 0 } : undefined, turn: [ON_HELMET, mirror(ON_HELMET)] };
  }
  if (t < T4) {
    // dlaně z přilby sjedou po bocích vaku, sevřou ho a zvednou před tělo
    const u = t - TH, out = smooth(u / 0.4), down = smooth((u - 0.15) / 0.4), w = smooth((u - 0.45) / (PACKING.rise - 0.45)), sack = lerp3(ground, held, w);
    const hand: Vec3 = [mix(BY_HELMET, SIDE, out) + 0.12 * Math.sin(Math.PI * out), sack[1] + mix(CLIP.up, 0.24, down), sack[2] + mix(CLIP.out, -0.03, down)];
    return { work: w > 0.08 ? 'tool' : 'kneel', left: hand, right: flip(hand), packed, sack, inside: true, helmet: clipped(sack, 0), turn: [ON_SACK, mirror(ON_SACK)] };
  }
  if (t < T5) {
    // pravá ruka chytí vak nahoře za stažené hrdlo, vytáhne ho přes rameno na záda a skončí na popruhu; levá ho zespodu vyprovodí
    const u = t - T4, w = smooth((u - 0.4) / (PACKING.sling - 0.4)), a = Math.PI * w, sack: Vec3 = [-0.5 * Math.sin(a), mix(held[1], 0.93, w) + 0.12 * Math.sin(a), mix(held[2], -0.3, (1 - Math.cos(a)) / 2)];
    const rise = smooth(u / 0.32), across = smooth((u - 0.16) / 0.34), over = smooth((w - 0.4) / 0.48), away = smooth((w - 0.04) / 0.3);
    // z hrdla jde dlaň obloukem před ramenem, ne skrz něj
    const neck: Vec3 = [sack[0] - SIDE * (1 - across), sack[1] + mix(0.24, 0.64, rise), sack[2] - 0.03 * (1 - across)];
    return { work: 'tool', left: lerp3([SIDE, held[1] + 0.24, held[2] - 0.03], LOOSE, away), right: lerp3([neck[0], neck[1] + 0.2 * over, neck[2] + 1.3 * over * (1 - over)], STRAP, over), packed: { ...packed, close: 1 + w }, sack, inside: true, helmet: clipped(sack, -a, 1 + w), turn: [away > 0.5 ? AT_SIDE : ON_SACK, mirror(over > 0.4 ? ON_STRAP : across > 0.4 ? ON_NECK : ON_SACK)] };
  }
  const pulled: Vec3 = [STRAP[0], STRAP[1] - 0.1, STRAP[2] + 0.02];
  if (t < T6) {
    // levá ruka chytí druhý popruh a obě zatáhnou dolů: vak se přitáhne k zádům
    const u = (t - T5) / PACKING.tighten, take = smooth(u / 0.45), pull = smooth((u - 0.4) / 0.6), sack: Vec3 = [0, 0.93, -0.3];
    const left = lerp3(lerp3(LOOSE, flip(STRAP), take), flip(pulled), pull);
    left[2] += 0.06 * Math.sin(Math.PI * take);
    return { work: 'tool', left, right: lerp3(STRAP, pulled, pull), packed: { ...packed, close: 2 }, sack, inside: true, snug: smooth((u - 0.1) / 0.9), helmet: clipped(sack, -Math.PI, 2), turn: [take > 0.4 ? ON_STRAP : AT_SIDE, mirror(ON_STRAP)] };
  }
  // vak sedí na zádech, dlaně sjedou z popruhů a ruce se svěsí
  const w = smooth((t - T6) / PACKING.strap), down = lerp3(flip(pulled), [0.2, 1, 0.2], w);
  return { work: w < 0.7 ? 'tool' : null, left: down, right: flip(down), packed: { ...packed, close: 2 }, sack: null, inside: true, turn: [ON_STRAP, mirror(ON_STRAP)] };
}
