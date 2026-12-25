// Sochy Národního divadla pro sadu `divadlo` (statues.ts). Volná díla Bohuslava Schnircha († 1901): Apollón s Múzami
// a návrh trig; skupiny na nábřežní atice jsou obecné postavy. Postoje podle fotografií, řezba vlastní nad těly CC0.
import { add, ball, cap, cloak, drape, hang, mix, sheet, strands, union, type Pose, type Sdf, type V3 } from './sculpt';
import { rough, slab, type Statue } from './dress';
import { person, wings } from './charles';

const L: Pose = { L_THIGH: [-20, 0, 3], L_SHIN: [30, 0, 0], PELVIS: [0, 4, 0] }, R: Pose = { R_THIGH: [-22, 0, -3], R_SHIN: [32, 0, 0], PELVIS: [0, -4, 0] };
const woman = { body: 'woman', hair: 'zenske' as const, arms: [0.05, 0] as [number, number], belt: 0.17, folds: 14, depth: 0.05, tris: 4600, h: 0.009 };
/** lyra: dvě prohnutá ramena, příčka a ozvučnice */
const lyre = (c: V3): Sdf => { const p = (x: number, y: number): V3 => add(c, [x, y, 0]); return union(0.01, ball(p(0, -0.1), 0.1, 1.15, 0.8, 0.5), ...[1, -1].flatMap((k) => [cap(p(0.09 * k, -0.06), p(0.15 * k, 0.1), 0.02), cap(p(0.15 * k, 0.1), p(0.1 * k, 0.26), 0.02), cap(p(0.1 * k, 0.26), p(0.15 * k, 0.33), 0.018)]), cap(p(-0.13, 0.25), p(0.13, 0.25), 0.016), ...[-0.04, 0, 0.04].map((x) => cap(p(x, -0.05), p(x, 0.25), 0.007))); };

/** kůň trojspřeží vzepjatý na zadních, hlavou k +x; `v` mění postoj hlavy a předních nohou */
function horse(v: number): Statue {
  return { min: [-1.35, -0.04, -0.5], max: [1.75, 2.75, 0.5], tris: 5600, h: 0.014, block: () => {
    // trup se zvedá kolem zadních kopyt
    const a = 0.34, c = Math.cos(a), s = Math.sin(a), P = (x: number, y: number, z = 0): V3 => [-0.6 + (x + 0.6) * c - (y - 0.9) * s, 0.9 + (x + 0.6) * s + (y - 0.9) * c, z];
    const t = v ? 0.12 : -0.1, neck = P(0.98, 2.0, t), nose = P(v ? 1.3 : 1.42, v ? 1.52 : 1.7, t * 1.6);
    const body = union(0.13, cap(P(-0.5, 1.24), P(0.42, 1.22), 0.31, 0.3), ball(P(-0.62, 1.28), 0.33, 1.05, 1, 0.95), ball(P(0.55, 1.22), 0.29, 1, 1.12, 0.95), cap(P(0.55, 1.38), neck, 0.23, 0.135), cap(P(0.3, 1.45), P(-0.5, 1.5), 0.12));
    const head = union(0.05, ball(add(neck, [0.02, 0.02, 0]), 0.14), cap(neck, mix(neck, nose, 0.55), 0.125, 0.095), cap(mix(neck, nose, 0.5), nose, 0.09, 0.075), ...[1, -1].map((k) => cap(add(neck, [-0.05, 0.1, 0.06 * k]), add(neck, [-0.03, 0.25, 0.075 * k]), 0.035, 0.012)));
    const legs: Sdf[] = [];
    for (const k of [1, -1]) {
      const up = k > 0 === !!v, sh = P(0.55, 1.05, 0.17 * k), knee = P(up ? 1.08 : 0.88, up ? 0.98 : 0.72, 0.17 * k), hoof = P(up ? 1.18 : 0.72, up ? 0.5 : 0.32, 0.16 * k);
      legs.push(union(0.05, cap(sh, knee, 0.14, 0.068), cap(knee, hoof, 0.062, 0.042), cap(hoof, add(hoof, [up ? 0.03 : -0.05, -0.09, 0]), 0.055, 0.07)));
      const hip = P(-0.6, 1.12, 0.17 * k), stifle: V3 = [-0.42 - 0.14 * (up ? 1 : 0), 0.82, 0.19 * k], hock: V3 = [-0.86 - 0.12 * (up ? 1 : 0), 0.5, 0.18 * k], foot: V3 = [-0.74 - 0.1 * (up ? 1 : 0), 0.12, 0.18 * k];
      legs.push(union(0.06, cap(hip, stifle, 0.2, 0.13), cap(stifle, hock, 0.12, 0.065), cap(hock, foot, 0.06, 0.045), cap(foot, add(foot, [0.06, -0.07, 0]), 0.055, 0.075)));
    }
    const crest = [0.15, 0.4, 0.65, 0.9].map((q) => { const p = mix(P(0.35, 1.62), add(neck, [-0.1, 0.12, 0]), q); return cap(p, add(p, [-0.16, -0.16 - 0.05 * q, (q > 0.5 ? 0.09 : -0.09)]), 0.075, 0.03); });
    const tail = drape(union(0.06, cap(P(-0.9, 1.42), P(-1.2, 1.3), 0.07, 0.09), cap(P(-1.2, 1.3), [-1.2, 0.55, 0.05], 0.1, 0.05)), P(-1.0, 1.4), [-1.2, 0.5, 0], 6, 0.03, 3);
    // postroj: prsní řemen a obojek
    const strap = (x: number, r: number): Sdf => (X, Y, Z) => { const dx = X + 0.6, dy = Y - 0.9, lx = dx * c + dy * s - 0.6, ly = -dx * s + dy * c + 0.9; return Math.hypot(lx - x - (ly - 1.25) * 0.25, Math.max(0, Math.hypot((ly - 1.24) / 1.08, Z) - r)) - 0.028; };
    return { sdf: [body, head, ...legs, strands(union(0.05, ...crest), 0.02, 30, 4), tail, (x, y, z) => Math.max(strap(0.28, 0.325)(x, y, z), body(x, y, z) - 0.03)], blend: 0.03 };
  } };
}

/** sedící postava skupiny: řasený plášť přes kolena, blok pod ní */
export const seated = (o: { body: string; seed: number; pose: Pose; more?: Parameters<typeof person>[0]['more']; tris?: number; min?: V3; max?: V3 }): Statue => person({
  hair: o.body === 'woman' ? 'zenske' : 'kratke', arms: o.body === 'woman' ? [0.05, 0] : null, tris: 4600, h: 0.009, root: [0, -0.42, -0.05], ground: false, min: [-0.8, -0.05, -0.65], max: [0.8, 1.75, 0.95], folds: 10, depth: 0.06, flare: 0.09, hem: 0.05, ...o,
  pose: { L_THIGH: [-84, 0, 12], L_SHIN: [80, 0, 0], R_THIGH: [-72, 0, -14], R_SHIN: [52, 0, 0], ...o.pose },
  more: (f) => [rough(union(0.08, ball([0, 0.1, -0.12], 0.4, 1.15, 0.9, 0.8), ball([0, -0.05, 0.3], 0.44, 1.1, 0.3, 1)), 0.05, 6), ...(o.more?.(f) ?? [])],
});

export const THEATRE: Record<string, Statue> = {
  // Apollón s lyrou v přehozeném plášti
  apollon: person({ pose: { ...L, HEAD: [-6, 22, 0], CHEST: [-3, 8, -3], L_UPPER_ARM: [-26, 0, 26], L_FOREARM: [-84, 0, 0], R_UPPER_ARM: [-12, 0, -28], R_FOREARM: [-46, 10, 0] }, seed: 401, bare: true, arms: null, hair: 'kratke', tris: 5200, h: 0.009, max: [0.75, 2.2, 0.75],
    more: (f) => { const A = f.at; return [hang(union(0.05, cap(add(A.L_THIGH, [0.03, 0.05, 0]), add(A.R_THIGH, [-0.03, 0.05, 0]), 0.14), sheet(add(A.L_THIGH, [0.05, 0, 0]), add(A.R_THIGH, [-0.04, 0, 0]), add(A.R_SHIN, [0, -0.1, 0]), 0.14, 0.13, 0.12)), add(A.PELVIS, [0, 0.1, 0]), add(A.PELVIS, [0, -0.5, 0]), 13, 0.014, 0.035, 5), cloak(add(A.CHEST, [0, 0.21, -0.02]), [0, 0.1, -0.12], [0.24, 0.36], [0.16, 0.26], [1.35, 1.7], 10, 0.05, 6), lyre(add(A.L_HAND, [0.02, 0.12, 0.06]))]; } }),
  // Múzy: s lyrou, se svitkem, s maskou, zamyšlená
  'muza-lyra': person({ ...woman, pose: { ...R, HEAD: [4, 20, 4], CHEST: [0, 8, -3], L_UPPER_ARM: [-24, 0, 18], L_FOREARM: [-88, -14, 0], R_UPPER_ARM: [-22, 0, -12], R_FOREARM: [-86, 42, 0] }, seed: 411, sash: 'R', more: (f) => [lyre(add(f.at.L_HAND, [-0.02, 0.1, 0.06]))] }),
  'muza-svitek': person({ ...woman, pose: { ...L, HEAD: [14, -18, 0], CHEST: [2, -6, 3], L_UPPER_ARM: [-14, 0, 14], L_FOREARM: [-92, -30, 0], R_UPPER_ARM: [-6, 0, -18], R_FOREARM: [-40, 0, 0] }, seed: 415, sash: 'L', more: (f) => [slab(add(f.at.L_HAND, [-0.05, 0.05, 0.05]), 0.09, 0.13, 0.018, 0.35), cap(add(f.at.R_HAND, [0, -0.1, 0.05]), add(f.at.R_HAND, [0, 0.14, 0.05]), 0.028)] }),
  'muza-maska': person({ ...woman, max: [0.75, 2.2, 0.75], pose: { ...R, HEAD: [-4, -24, 0], CHEST: [-2, -8, -3], R_UPPER_ARM: [-52, 0, -30], R_FOREARM: [-72, 0, 0], L_UPPER_ARM: [0, 0, 14], L_FOREARM: [-36, -10, 0] }, seed: 421, coat: [0.08, 0.38, 0.31, 1.25], more: (f) => { const c = add(f.at.R_HAND, [0, 0.12, 0.06]); return [ball(c, 0.11, 0.85, 1.15, 0.6)]; } }),
  'muza-zamyslena': person({ ...woman, pose: { ...L, HEAD: [20, 14, 6], CHEST: [6, 4, 0], R_UPPER_ARM: [-34, 0, -6], R_FOREARM: [-128, 30, 0], L_UPPER_ARM: [-12, 0, 8], L_FOREARM: [-84, -52, 0] }, seed: 427, arms: [0.07, 0.06], coat: [0.04, 0.4, 0.33, 0.95] }),
  // skupina na atice: stojící génius se zdviženou paží a dvě sedící postavy
  genius: person({ body: 'woman', hair: 'zenske', arms: null, tris: 5200, h: 0.0095, min: [-1.0, -0.04, -0.75], max: [1.0, 2.3, 0.75], belt: 0.15, folds: 12, hem: 0.12, pose: { ...R, HEAD: [-10, 12, 0], CHEST: [-4, 6, 0], R_UPPER_ARM: [-138, 0, -30], R_FOREARM: [-26, 0, 0], L_UPPER_ARM: [-20, 0, 28], L_FOREARM: [-46, 0, 0] }, seed: 433, more: (f) => wings(f, 0.3) }),
  'sedici-zena': seated({ body: 'woman', seed: 437, pose: { HEAD: [6, -26, 0], CHEST: [4, -10, 0], L_UPPER_ARM: [-26, 0, 20], L_FOREARM: [-70, -20, 0], R_UPPER_ARM: [10, 0, -26], R_FOREARM: [-28, 0, 0] }, more: (f) => [lyre(add(f.at.L_HAND, [0, 0.1, 0.05]))] }),
  'sedici-muz': seated({ body: 'man', seed: 443, pose: { HEAD: [10, 24, 0], CHEST: [10, 8, 0], L_UPPER_ARM: [-34, 0, 14], L_FOREARM: [-58, -18, 0], R_UPPER_ARM: [-22, 0, -20], R_FOREARM: [-84, 20, 0] }, more: (f) => [cap(add(f.at.R_HAND, [0, -0.3, 0.05]), add(f.at.R_HAND, [0, 0.26, 0.05]), 0.03)] }),
  // Viktorie s věncem ve zdvižené pravici, křídla vztyčená za rameny
  viktorie: person({ body: 'woman', hair: 'zenske', arms: null, ground: false, tris: 7600, h: 0.0095, min: [-1.15, -0.04, -0.9], max: [1.15, 2.75, 0.95], belt: 0.16, folds: 13, depth: 0.06, hem: 0.03, trail: [0, 0.1, -0.55], pose: { ...L, HEAD: [-4, -10, 0], CHEST: [6, -4, 0], SPINE: [6, 0, 0], R_UPPER_ARM: [-128, 0, -26], R_FOREARM: [-16, 0, 0], L_UPPER_ARM: [-62, 0, 12], L_FOREARM: [-28, 0, 0] }, seed: 449,
    more: (f) => { const c = add(f.at.R_FINGERS, [0, 0.14, 0.04]); return [...wings(f, 0.85), rough((x, y, z) => Math.hypot(Math.hypot(x - c[0], y - c[1]) - 0.15, z - c[2]) - 0.032, 0.03, 26)]; } }),
  'kun-a': horse(0), 'kun-b': horse(1),
};
