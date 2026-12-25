// Sochy II. nádvoří Pražského hradu pro sadu `nadvori2` (statues.ts). Předlohou jsou volná díla: Kohlova kašna (Hieronymus
// Kohl, 1686) a sv. Petr a Pavel na kapli sv. Kříže (Emanuel Max, † 1901). Postoje podle fotografií, řezba vlastní nad těly
// CC0. Císařský znak a iniciála na nádrži se vynechávají, kartuše je prázdná.
import { add, ball, cap, cut, drape, hang, mix, sheet, strands, union, type Figure, type Pose, type Sdf, type V3 } from './sculpt';
import { rough, slab, type Statue } from './dress';
import { person } from './charles';

/** svaly nahého těla: prsa, ramena, paže a lýtka */
const brawn = (f: Figure): Sdf => { const A = f.at; return union(0.05, ball(f.near('CHEST', [0.075, 0.06, 0.085]), 0.092, 1.1, 0.8, 0.7), ball(f.near('CHEST', [-0.075, 0.06, 0.085]), 0.092, 1.1, 0.8, 0.7),
  ...[1, -1].map((k) => cap(f.near('CHEST', [0.1 * k, 0.03, -0.01]), add(f.at.PELVIS, [0.085 * k, 0.1, 0.0]), 0.1, 0.088)), cap(f.near('CHEST', [0, 0, 0.07]), add(f.at.PELVIS, [0, 0.1, 0.055]), 0.062, 0.07), cap(f.near('CHEST', [0.08, 0.14, -0.05]), f.near('CHEST', [-0.08, 0.14, -0.05]), 0.095),
  ...(['L', 'R'] as const).flatMap((s) => [ball(A[`${s}_UPPER_ARM`], 0.084), cap(A[`${s}_UPPER_ARM`], A[`${s}_FOREARM`], 0.064, 0.052), cap(A[`${s}_FOREARM`], mix(A[`${s}_FOREARM`], A[`${s}_HAND`], 0.8), 0.05, 0.034)])); };
/** látka kolem beder: těsně přes boky, cíp visí mezi stehny a uzel na boku */
const wrap = (f: Figure, seed: number, k: number): Sdf => { const A = f.at, P = A.PELVIS, l = add(A.L_THIGH, [0.015, 0.02, 0]), q = add(A.R_THIGH, [-0.015, 0.02, 0]), knot = add(P, [0.17 * k, 0.03, 0.05]); return hang(union(0.05, cap(add(P, [0.06, 0.04, 0]), add(P, [-0.06, 0.04, 0]), 0.125), cap(l, mix(A.L_THIGH, A.L_SHIN, 0.55), 0.115, 0.1), cap(q, mix(A.R_THIGH, A.R_SHIN, 0.5), 0.115, 0.1), sheet(l, q, add(mix(A.L_SHIN, A.R_SHIN, 0.5), [0, 0.1, 0.05]), 0.1, 0.1, 0.05), ball(knot, 0.055), cap(knot, add(knot, [0.03 * k, -0.34, -0.02]), 0.05, 0.035)), add(P, [0, 0.12, 0]), add(P, [0, -0.35, 0]), 12, 0.014, 0.03, seed); };
const calves = (f: Figure): Sdf => { const A = f.at; return union(0.05, ...(['L', 'R'] as const).flatMap((s) => [cap(A[`${s}_THIGH`], A[`${s}_SHIN`], 0.096, 0.065), cap(add(mix(A[`${s}_SHIN`], A[`${s}_FOOT`], 0.25), [0, 0, -0.02]), A[`${s}_FOOT`], 0.06, 0.04)])); };
/** nosič mísy: nahé tělo s rouškou, hlava skloněná pod břemenem */
const atlas = (seed: number, pose: Pose, o: { beard?: number; more?: (f: Figure) => Sdf[]; tris?: number } = {}): Statue => person({
  bare: true, arms: null, ground: false, hair: 'kratke', beard: o.beard, seed, tris: o.tris ?? 8000, h: 0.0085, min: [-0.72, -0.06, -0.55], max: [0.72, 2.2, 0.6], pose,
  more: (f) => [wrap(f, seed, seed % 2 ? 1 : -1), brawn(f), calves(f), rough(union(0.08, ball([0, -0.02, 0], 0.34, 1.05, 0.2, 0.85), ...[f.at.L_FOOT, f.at.R_FOOT].map((q) => cap([q[0], -0.02, q[2] + 0.05], [q[0], q[1] - 0.12, q[2] + 0.05], 0.13, 0.085))), 0.03, 9), ...(o.more?.(f) ?? [])],
});
const RISE: Pose = { L_THIGH: [-24, 0, 6], L_SHIN: [32, 0, 0], PELVIS: [0, 6, 4] };

/** triton: tělo muže, které od boků přechází v šupinatý ocas stočený dopředu a vzhůru */
const triton = (seed: number, pose: Pose): Statue => person({
  bare: true, arms: null, ground: false, hair: 'kratke', beard: 0.09, seed, tris: 6000, h: 0.009, root: [0, -0.52, 0], min: [-0.75, -0.08, -0.5], max: [0.75, 1.7, 0.85],
  pose: { L_THIGH: [-74, 0, 10], L_SHIN: [100, 0, 0], R_THIGH: [-74, 0, -10], R_SHIN: [100, 0, 0], ...pose },
  more: (f) => {
    const A = f.at, k = seed % 2 ? 1 : -1, hip = add(A.PELVIS, [0, 0.0, 0]), knee = add(mix(A.L_SHIN, A.R_SHIN, 0.5), [0, 0.0, 0.02]), a: V3 = [0.24 * k, 0.12, 0.42], b: V3 = [0.42 * k, 0.16, 0.16], c: V3 = [0.4 * k, 0.4, 0.06];
    const scale = (g: Sdf): Sdf => (x, y, z) => { const d = g(x, y, z); return d > 0.08 ? d : d + 0.009 * (Math.abs(Math.sin((x + z) * 46)) * Math.abs(Math.sin(y * 46 + (z - x) * 22)) - 0.4); };
    return [brawn(f), scale(union(0.09, cap(hip, knee, 0.185, 0.2), cap(knee, a, 0.18, 0.13), cap(a, b, 0.13, 0.095), cap(b, c, 0.09, 0.05), ball([0, 0.1, 0], 0.34, 1.1, 0.55, 1))),
      strands(union(0.03, sheet(c, add(c, [0.17 * k, 0.22, 0.02]), add(c, [0.02 * k, 0.26, 0.05]), 0.03, 0.016, 0.02), sheet(c, add(c, [-0.17 * k, 0.17, 0.06]), add(c, [-0.02 * k, 0.24, 0.05]), 0.03, 0.016, 0.02)), 0.014, 50, 2),
      drape(union(0.05, cap(add(hip, [0.17, 0.05, 0.02]), add(hip, [-0.17, 0.05, 0.02]), 0.1), cap(add(hip, [0, 0.0, 0.16]), add(hip, [0.1, -0.12, 0.2]), 0.08, 0.04)), add(hip, [0.2, 0.05, 0]), add(hip, [-0.2, 0.05, 0]), 9, 0.02, seed)];
  },
});

/** čtyři lví předky zády k sobě nesou kouli; čtyřnásobná souměrnost skládáním do jedné výseče */
const lions: Statue = { min: [-0.62, -0.03, -0.62], max: [0.62, 1.42, 0.62], tris: 11000, h: 0.0085, block: () => {
  const chest = union(0.08, cap([0, 0.14, 0.12], [0, 0.5, 0.2], 0.2, 0.19), cap([0, 0.5, 0.18], [0, 0.8, 0.26], 0.17, 0.12));
  const legs = [1, -1].map((k) => union(0.03, cap([0.11 * k, 0.42, 0.24], [0.13 * k, 0.07, 0.36], 0.075, 0.05), ball([0.13 * k, 0.045, 0.41], 0.062, 1, 0.7, 1.3), ...[-1, 0, 1].map((t) => ball([0.13 * k + t * 0.034, 0.035, 0.475], 0.026))));
  const hd: V3 = [0, 0.84, 0.37], mane = strands(union(0.06, ball([0, 0.83, 0.22], 0.235, 1.05, 1.1, 0.62), cap([0, 0.7, 0.25], [0, 0.42, 0.3], 0.15, 0.07)), 0.035, 26, 5);
  const face = union(0.03, ball(hd, 0.13, 1, 1, 1), cap(add(hd, [0, -0.01, 0.06]), add(hd, [0, -0.05, 0.15]), 0.075, 0.058), ball(add(hd, [0.035, -0.07, 0.17]), 0.042), ball(add(hd, [-0.035, -0.07, 0.17]), 0.042), ball(add(hd, [0, -0.02, 0.2]), 0.028, 1.3, 0.8, 1), cap(add(hd, [0, -0.15, 0.1]), add(hd, [0, -0.145, 0.16]), 0.036),
    cap(add(hd, [0.075, 0.07, 0.09]), add(hd, [0.02, 0.045, 0.135]), 0.028), cap(add(hd, [-0.075, 0.07, 0.09]), add(hd, [-0.02, 0.045, 0.135]), 0.028), ball(add(hd, [0.13, 0.11, 0.0]), 0.045, 1, 1, 0.5), ball(add(hd, [-0.13, 0.11, 0.0]), 0.045, 1, 1, 0.5));
  const eye = union(0, ball(add(hd, [0.056, 0.022, 0.125]), 0.02), ball(add(hd, [-0.056, 0.022, 0.125]), 0.02)), mouth = cap(add(hd, [-0.035, -0.118, 0.2]), add(hd, [0.035, -0.118, 0.2]), 0.018);
  const one = union(0.03, chest, ...legs, mane), head = (x: number, y: number, z: number): number => Math.max(face(x, y, z), -mouth(x, y, z), -eye(x, y, z) - 0.006);
  const fold = (g: Sdf): Sdf => (x, y, z) => { const q = Math.abs(x) > Math.abs(z); const [a, b] = q ? (x > 0 ? [-z, x] : [z, -x]) : z > 0 ? [x, z] : [-x, -z]; return g(a, y, b); };
  return { sdf: [fold(union(0.02, one, head)), cap([0, 0.05, 0], [0, 0.95, 0], 0.22, 0.17), ball([0, 1.13, 0], 0.235)], blend: 0.02 };
} };

/** maskaron na okraji mísy: vousatá tvář v listoví, ústa otevřená pro proud vody; střed v počátku, čelem k +z */
const mask: Statue = { min: [-0.36, -0.42, -0.14], max: [0.36, 0.42, 0.3], tris: 3600, h: 0.006, block: () => {
  const face = union(0.03, ball([0, 0.02, 0.02], 0.15, 0.9, 1.15, 0.85), ball([0.062, -0.02, 0.13], 0.05), ball([-0.062, -0.02, 0.13], 0.05), cap([0, 0.07, 0.15], [0, -0.01, 0.2], 0.024, 0.036), cap([0.09, 0.09, 0.12], [0.02, 0.065, 0.155], 0.026), cap([-0.09, 0.09, 0.12], [-0.02, 0.065, 0.155], 0.026), cap([0.05, -0.045, 0.17], [-0.05, -0.045, 0.17], 0.02), cap([0.035, -0.125, 0.15], [-0.035, -0.125, 0.15], 0.024));
  const curls = strands(union(0.03, cap([0.04, -0.14, 0.12], [0.07, -0.32, 0.08], 0.065, 0.028), cap([-0.04, -0.14, 0.12], [-0.07, -0.32, 0.08], 0.065, 0.028), cap([0, -0.15, 0.12], [0, -0.35, 0.1], 0.05, 0.022), cap([0.1, 0.13, 0.06], [-0.1, 0.13, 0.06], 0.07)), 0.02, 44, 2);
  const leaves = [1, -1].flatMap((k) => [[0.13, 0.13, 0.27, 0.23, 0.5], [0.15, 0.0, 0.31, 0.03, 0.1], [0.12, -0.12, 0.25, -0.17, -0.4], [0.05, 0.19, 0.11, 0.33, 1.1]].map(([a, b, c, d, w]) => { const p = (t: number, o = 0): V3 => [(a + (c - a) * t - Math.sin(w) * o) * k, b + (d - b) * t + Math.cos(w) * o, 0.045 + 0.05 * Math.sin(t * 2.6)];
    return union(0.014, cap(p(0), p(1), 0.026, 0.014), ...[0.15, 0.42, 0.68, 0.92].flatMap((t, i) => [1, -1].map((e) => ball(p(t, e * (0.042 - i * 0.008)), 0.043 - i * 0.006, 1, 1, 0.55))), ball(add(p(1), [0, 0, 0.02]), 0.03)); }));
  const eyes = union(0, ball([0.055, 0.035, 0.155], 0.021), ball([-0.055, 0.035, 0.155], 0.021));
  return { sdf: [cut(union(0.02, face, curls), (x, y, z) => -Math.min(cap([0.018, -0.085, 0.14], [-0.018, -0.085, 0.14], 0.03)(x, y, z), eyes(x, y, z) + 0.006)), ball([0, 0.27, 0.08], 0.075, 1, 1.15, 0.6), ball([0, 0.35, 0.1], 0.04), ...leaves, ball([0, 0, -0.04], 0.2, 1.1, 1.25, 0.4)], blend: 0.016 };
} };
/** závěs plodů a látky mezi dvěma stužkami, šířka 1,4 m; čelem k +z, zavěšený na y = 0 */
const garland: Statue = { min: [-0.86, -0.62, -0.1], max: [0.86, 0.16, 0.2], tris: 2200, h: 0.0085, block: () => {
  const p = (t: number): V3 => [0.7 * t, -0.34 * (1 - t * t), 0.03 + 0.03 * (1 - t * t)], swag = Array.from({ length: 12 }, (_, i) => { const a = -1 + i / 6, b = a + 1 / 6, r = (t: number) => 0.045 + 0.06 * (1 - t * t); return cap(p(a), p(b), r(a), r(b)); });
  const fruit = Array.from({ length: 34 }, (_, i) => { const t = -0.86 + (i / 33) * 1.72, c = p(t), a = i * 2.4, r = 0.05 + 0.055 * (1 - t * t); return ball(add(c, [0.015 * Math.sin(i * 7), Math.sin(a) * r, Math.abs(Math.cos(a)) * r]), 0.034 + 0.014 * Math.abs(Math.sin(i * 3.7))); });
  const ribbon = [1, -1].flatMap((k) => { const a: V3 = [0.7 * k, 0, 0.03]; return [ball(a, 0.07), sheet(a, add(a, [0.08 * k, -0.34, 0]), add(a, [0.0, -0.3, 0.02]), 0.035, 0.018, 0.018), sheet(a, add(a, [0.13 * k, 0.07, 0]), add(a, [0.12 * k, -0.05, 0.01]), 0.03, 0.02, 0.02)]; });
  return { sdf: [rough(union(0.03, ...swag), 0.02, 22), ...fruit, ...ribbon], blend: 0.012 };
} };
/** prázdná kartuše s volutami a hlavičkou nahoře; výška asi 1,1 m, čelem k +z, střed v počátku */
const cartouche: Statue = { min: [-0.46, -0.62, -0.14], max: [0.46, 0.66, 0.3], tris: 3200, h: 0.0085, block: () => {
  const shield: Sdf = (x, y, z) => { const v = y < 0 ? y / 0.42 : y / 0.36, r = Math.hypot(x / 0.27, v); return Math.max((r - 1) * 0.25, Math.abs(z - 0.09 + 0.18 * x * x + 0.1 * y * y) - 0.035); };
  const rim: Sdf = (x, y, z) => { const v = y < 0 ? y / 0.42 : y / 0.36, r = Math.hypot(x / 0.27, v); return Math.hypot((r - 1) * 0.27, z - 0.1 + 0.18 * x * x + 0.1 * y * y) - 0.034; };
  const roll = [1, -1].flatMap((k) => [[0.27, 0.32, 0.1], [0.29, -0.16, 0.075], [0.16, -0.42, 0.08]].map(([x, y, r]): Sdf => (a, b, c) => { const d = Math.hypot(a - x * k, b - y); return Math.max(d - r, Math.abs(c - 0.05) - 0.085 + 0.022 * Math.sin((d / r) * 7 + Math.atan2(b - y, (a - x * k) * k))) * 0.8; }));
  const crown = union(0.03, ball([0, 0.47, 0.1], 0.105, 0.95, 1.1, 1), ball([0.05, 0.45, 0.17], 0.04), ball([-0.05, 0.45, 0.17], 0.04), cap([0, 0.49, 0.18], [0, 0.46, 0.21], 0.018, 0.024), rough(ball([0, 0.53, 0.07], 0.112), 0.02, 34));
  return { sdf: [shield, rim, ...roll, crown, sheet([0, 0.42, 0.04], [0.36, 0.4, 0.03], [0.2, 0.3, 0.04], 0.06, 0.04, 0.05), sheet([0, 0.42, 0.04], [-0.36, 0.4, 0.03], [-0.2, 0.3, 0.04], 0.06, 0.04, 0.05), cap([0, -0.44, 0.06], [0, -0.55, 0.05], 0.07, 0.04), ball([0, 0, 0], 0.3, 1, 1.35, 0.25)], blend: 0.016 };
} };

const ELDER = { body: 'senior-man', hair: 'kratke' as const, tris: 14000, h: 0.0072, arms: [0.085, 0.1] as [number, number], ground: false, min: [-0.72, -0.04, -0.55] as V3, max: [0.72, 2.0, 0.7] as V3 };
export const COURTYARD2: Record<string, Statue> = {
  // sv. Petr podává klíč v natažené pravici, levicí tiskne ke hrudi knihu
  petr: person({ ...ELDER, seed: 911, beard: 0.085, belt: 0.13, folds: 13, depth: 0.06, sash: 'L', coat: [0.06, 0.275, 0.25, 1.5],
    pose: { ...RISE, HEAD: [8, -20, 0], CHEST: [0, -8, 2], R_UPPER_ARM: [-10, 0, -26], R_FOREARM: [-58, -14, 0], L_UPPER_ARM: [-16, 0, 14], L_FOREARM: [-112, -42, 0] },
    more: (f) => [slab(add(f.at.L_HAND, [0.03, 0.03, 0.05]), 0.095, 0.13, 0.024, 0.15), hang(sheet(add(f.at.L_UPPER_ARM, [0.03, 0.0, -0.02]), add(f.at.L_FOREARM, [0.05, 0, 0]), add(f.at.L_THIGH, [0.13, 0.0, 0.0]), 0.08, 0.07, 0.08), f.at.L_UPPER_ARM, f.at.L_THIGH, 9, 0.02, 0.05, 13)] }),
  // sv. Pavel s dlouhým plnovousem, pravice na jílci meče opřeného o zem, v levici kniha
  pavel: person({ ...ELDER, seed: 923, beard: 0.21, belt: 0.13, folds: 12, depth: 0.06, sash: 'R', coat: [0.06, 0.28, 0.25, 1.45],
    pose: { R_THIGH: [-20, 0, -4], R_SHIN: [30, 0, 0], PELVIS: [0, -5, 0], HEAD: [6, 18, 0], CHEST: [0, 8, 0], R_UPPER_ARM: [-14, 0, -24], R_FOREARM: [-54, 6, 0], L_UPPER_ARM: [-14, 0, 18], L_FOREARM: [-98, -26, 0] },
    more: (f) => { const h = add(f.at.R_HAND, [-0.01, -0.03, 0.06]), tip: V3 = [h[0] - 0.05, 0.03, h[2] + 0.06], u = mix(h, tip, -0.12), g = mix(h, tip, 0.05);
      return [slab(add(f.at.L_HAND, [0, 0.05, 0.05]), 0.1, 0.14, 0.026, 0.3), union(0.006, cap(g, tip, 0.024, 0.014), cap(u, g, 0.017), ball(u, 0.03), cap(add(g, [-0.1, 0, 0.02]), add(g, [0.1, 0, -0.02]), 0.016))]; } }),
  // nosiči velké mísy: oběma rukama, jednou rukou, Herkules s kyjem a lví kůží
  'nosic-a': atlas(931, { ...RISE, HEAD: [26, 10, 0], CHEST: [8, 4, 0], L_UPPER_ARM: [-20, 0, 118], L_FOREARM: [-24, 0, 124], R_UPPER_ARM: [-20, 0, -118], R_FOREARM: [-24, 0, -124] }),
  'nosic-b': atlas(937, { ...RISE, HEAD: [22, -22, 8], CHEST: [6, -8, -5], R_UPPER_ARM: [-20, 0, -124], R_FOREARM: [-24, 0, -122], L_UPPER_ARM: [6, 0, 16], L_FOREARM: [-58, -30, 0] }),
  herkules: atlas(941, { R_THIGH: [-22, 0, -8], R_SHIN: [28, 0, 0], PELVIS: [0, -6, -4], HEAD: [18, 20, -4], CHEST: [4, 8, 4], L_UPPER_ARM: [-20, 0, 122], L_FOREARM: [-24, 0, 122], R_UPPER_ARM: [4, 0, -20], R_FOREARM: [-30, 0, 0] }, { beard: 0.12, tris: 9000,
    more: (f) => { const h = add(f.at.R_HAND, [-0.02, -0.02, 0.04]); return [rough(cap(add(h, [0.01, 0.1, 0]), [h[0] - 0.06, 0.05, h[2] + 0.06], 0.034, 0.085), 0.03, 13), drape(union(0.05, sheet(add(f.at.L_UPPER_ARM, [0.02, 0.04, -0.09]), add(f.at.R_UPPER_ARM, [0.0, 0.02, -0.1]), add(f.at.PELVIS, [0.0, -0.45, -0.18]), 0.06, 0.06, 0.05)), f.at.CHEST, add(f.at.PELVIS, [0, -0.4, -0.15]), 8, 0.035, 4)]; } }),
  // tritoni pod horní mísou, jeden s džbánem
  'triton-a': triton(951, { HEAD: [18, 12, 0], CHEST: [4, 6, 0], L_UPPER_ARM: [-20, 0, 122], L_FOREARM: [-22, 0, 108], R_UPPER_ARM: [-20, 0, -122], R_FOREARM: [-22, 0, -108] }),
  'triton-b': triton(956, { HEAD: [12, -20, 4], CHEST: [4, -8, -4], R_UPPER_ARM: [-20, 0, -124], R_FOREARM: [-22, 0, -108], L_UPPER_ARM: [-20, 0, 18], L_FOREARM: [-64, -20, 0] }),
  lvi: lions, maskaron: mask, feston: garland, kartuse: cartouche,
};
