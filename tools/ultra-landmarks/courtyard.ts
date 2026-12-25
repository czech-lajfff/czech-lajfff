// Sochy brány I. nádvoří Pražského hradu pro sadu `hrad` (statues.ts). Předlohou jsou souboje gigantů a sousoší Ignáce
// Františka Platzera (1717–1787) z let 1766–1768, volné dílo. Postoje podle fotografií, řezba vlastní nad těly CC0;
// kopie z počátku 20. století se neskenují ani nepřekreslují. Trofej je obecná, bez znaku a bez kreslených praporů.
import { add, ball, cap, drape, mix, sheet, strands, union, type Sdf, type V3 } from './sculpt';
import { rough, type Statue } from './dress';
import { MOST, loin, person } from './charles';

const rock = (r = 0.5, y = 0.02): Sdf => rough(ball([0, y, 0], r, 1.1, 0.42, 0.95), 0.06, 7);
/** vypracovaný trup nad tělem: prsa, ramena a břicho */
const brawn = (f: Parameters<typeof loin>[0]): Sdf[] => { const A = f.at; return [union(0.05, ball(f.near('CHEST', [0.075, 0.06, 0.085]), 0.092, 1.1, 0.8, 0.7), ball(f.near('CHEST', [-0.075, 0.06, 0.085]), 0.092, 1.1, 0.8, 0.7), ball(A.L_UPPER_ARM, 0.082), ball(A.R_UPPER_ARM, 0.082),
  cap(A.L_UPPER_ARM, A.L_FOREARM, 0.058, 0.05), cap(A.R_UPPER_ARM, A.R_FOREARM, 0.058, 0.05), cap(A.L_THIGH, A.L_SHIN, 0.098, 0.066), cap(A.R_THIGH, A.R_SHIN, 0.098, 0.066), cap(add(mix(A.L_SHIN, A.L_FOOT, 0.25), [0, 0, -0.02]), A.L_FOOT, 0.062, 0.04), cap(add(mix(A.R_SHIN, A.R_FOOT, 0.25), [0, 0, -0.02]), A.R_FOOT, 0.062, 0.04))]; };
/** cíp pláště vlající za zády */
const flying = (f: Parameters<typeof loin>[0], k: number): Sdf => { const a = add(f.at.CHEST, [0.12 * k, 0.12, -0.1]), b = add(f.at.PELVIS, [-0.1 * k, 0.1, -0.16]), c = add(f.at.PELVIS, [0.5 * k, 0.05, -0.42]); return drape(union(0.06, sheet(a, b, c, 0.07, 0.07, 0.03), cap(a, b, 0.08)), a, c, 8, 0.035, 4); };
const victor = (seed: number, k: 1 | -1, weapon: (h: V3) => Sdf): Statue => { const up = k > 0 ? 'R' : 'L', lo = k > 0 ? 'L' : 'R'; return person({
  bare: true, arms: null, ground: false, hair: 'kratke', beard: 0.08, seed, tris: 9000, h: 0.0105, root: [0, 0.2, 0], min: [-1.1, -0.1, -0.9], max: [1.1, 2.75, 1.0], lean: [10, 0, 0],
  pose: { [`${up}_UPPER_ARM`]: [-142, 0, -34 * k], [`${up}_FOREARM`]: [-58, 0, 0], [`${lo}_UPPER_ARM`]: [-52, 0, 18 * k], [`${lo}_FOREARM`]: [-30, 0, 0], CHEST: [10, 14 * k, 0], SPINE: [10, 6 * k, 0], HEAD: [24, -10 * k, 0], [`${lo}_THIGH`]: [-66, 0, 10 * k], [`${lo}_SHIN`]: [64, 0, 0], [`${up}_THIGH`]: [12, 0, -10 * k], [`${up}_SHIN`]: [10, 0, 0] },
  more: (f) => [loin(f, seed, 0.24), ...brawn(f), flying(f, k), weapon(f.near(`${up}_FINGERS`, [0, 0, 0.02])), rock(0.52, 0.04), rough(union(0.12, ...[f.at.L_FOOT, f.at.R_FOOT].map((q) => cap(add(q, [0, -0.19, 0.04]), [q[0] * 0.8, 0, q[2] * 0.7], 0.13, 0.24))), 0.05, 8)],
}); };
/** poražený: klesá dozadu na loket a rukou se kryje */
const fallen = (seed: number, k: 1 | -1): Statue => { const up = k > 0 ? 'L' : 'R', lo = k > 0 ? 'R' : 'L'; return person({
  bare: true, arms: null, ground: false, hair: 'dlouhe', beard: 0.1, seed, tris: 8000, h: 0.0105, root: [0, -0.62, 0], lean: [-46, 0, 0], min: [-1.0, -0.12, -1.2], max: [1.0, 1.55, 1.3],
  pose: { [`${up}_UPPER_ARM`]: [-128, 0, 24 * k], [`${up}_FOREARM`]: [-62, 0, 0], [`${lo}_UPPER_ARM`]: [44, 0, -30 * k], [`${lo}_FOREARM`]: [-48, 0, 0], CHEST: [16, 10 * k, 0], HEAD: [-14, 16 * k, 0], L_THIGH: [-62, 0, 16], L_SHIN: [86, 0, 0], R_THIGH: [-34, 0, -18], R_SHIN: [38, 0, 0] },
  more: (f) => [loin(f, seed, 0.2), ...brawn(f), rough(union(0.1, ball([0, 0.05, -0.1], 0.5, 1.15, 0.5, 1.2), ball(add(f.at.PELVIS, [0, -0.22, 0]), 0.24), ball([0, 0, 0.55], 0.36, 1.1, 0.35, 1)), 0.05, 7)],
}); };

/** kamenné křídlo: silná letka vedle letky, bez tenkých per, která by síť rozdrobila */
const plume = (k: number): Sdf => { const A: V3 = [0.14 * k, 1.06, -0.04], B: V3 = [0.6 * k, 1.48, -0.1], C: V3 = [1.14 * k, 1.4, -0.06], list: Sdf[] = [cap(A, B, 0.09, 0.075), cap(B, C, 0.075, 0.04)];
  for (const [row, len, r] of [[0, 0.86, 0.074], [1, 0.46, 0.078]]) for (let i = 0; i < 10; i++) { const t = (i + 0.3) / 10, p = t < 0.45 ? mix(A, B, t / 0.45) : mix(B, C, (t - 0.45) / 0.55); list.push(cap(add(p, [0, 0, 0.035 * row]), add(p, [(0.06 + 0.3 * t * t) * k * len, -len * (0.72 + 0.3 * Math.sin(t * Math.PI)), 0.035 * row]), r, r * 0.7)); }
  return union(0.012, ...list); };

/** orel s rozepjatými křídly na skále */
const eagle: Statue = { min: [-1.35, -0.06, -0.7], max: [1.35, 1.85, 0.8], tris: 8000, h: 0.0105, block: () => {
  const body = strands(union(0.09, cap([0, 0.55, -0.02], [0, 0.98, 0.06], 0.21, 0.19), cap([0, 1.0, 0.06], [0, 1.27, 0.12], 0.15, 0.1)), 0.02, 34, 3), head = union(0.03, ball([0, 1.36, 0.16], 0.105, 0.9, 0.95, 1.15), cap([0, 1.37, 0.26], [0, 1.33, 0.36], 0.045, 0.026), cap([0, 1.33, 0.36], [0, 1.27, 0.365], 0.024, 0.008));
  const tail = [-2, -1, 0, 1, 2].map((i) => sheet([0, 0.5, -0.12], [i * 0.1, 0.1, -0.42], [i * 0.1 + 0.05, 0.1, -0.42], 0.05, 0.022, 0.022));
  return { sdf: [body, head, ...tail, ...[1, -1].flatMap((k) => [plume(k), cap([0.1 * k, 0.5, 0.03], [0.13 * k, 0.24, 0.12], 0.1, 0.045), ...[-1, 0, 1].map((t) => cap([0.13 * k, 0.24, 0.12], [0.13 * k + t * 0.06, 0.17, 0.24], 0.035, 0.018))]), rock(0.45, 0.06)], blend: 0.02 };
} };
/** trofej: kyrys s přilbou, za ním štíty, zbraně a svinutá látka */
const trophy: Statue = { min: [-1.75, -0.06, -0.55], max: [1.75, 1.95, 0.6], tris: 7000, h: 0.0125, block: () => {
  const chest = union(0.05, ball([0, 0.72, 0], 0.33, 1, 1.05, 0.72), cap([0, 0.7, 0], [0, 0.3, 0], 0.25, 0.22), ball([0.33, 0.95, 0], 0.13), ball([-0.33, 0.95, 0], 0.13), cap([0.12, 0.8, 0.17], [0.13, 0.74, 0.17], 0.1), cap([-0.12, 0.8, 0.17], [-0.13, 0.74, 0.17], 0.1));
  const skirt = drape(cap([0, 0.34, 0], [0, 0.06, 0.02], 0.27, 0.36), [0, 0.4, 0], [0, 0, 0], 16, 0.03, 2);
  const helmet = union(0.03, ball([0, 1.33, 0.02], 0.18, 0.92, 1.05, 1.1), cap([0, 1.05, 0], [0, 1.2, 0], 0.12), cap([0, 1.26, 0.18], [0, 1.24, 0.25], 0.05, 0.03), strands(union(0.05, cap([0, 1.5, 0.08], [0, 1.6, -0.1], 0.06, 0.08), cap([0, 1.6, -0.1], [0, 1.42, -0.3], 0.08, 0.05)), 0.02, 30, 6));
  const cloth = [1, -1].flatMap((k) => [0, 1].map((i) => { const a: V3 = [0.2 * k, 0.45 + i * 0.3, -0.1], b: V3 = [(1.45 - i * 0.3) * k, 0.62 + i * 0.5, -0.14], c: V3 = [(1.2 - i * 0.25) * k, 0.16 + i * 0.35, -0.02]; return drape(union(0.05, sheet(a, b, c, 0.07, 0.05, 0.05), cap(a, b, 0.045, 0.03)), a, b, 6, 0.05, 5 + i + k); }));
  const arms = [1, -1].flatMap((k) => [cap([0.1 * k, 0.25, -0.18], [(k > 0 ? 1.15 : 1.05) * k, 1.45, -0.2], 0.028), cap([0.5 * k, 0.16, 0.12], [1.55 * k, 0.24, 0.1], 0.1, 0.075), ball([0.62 * k, 0.32, 0.12], 0.27, 0.9, 1.15, 0.3)]);
  return { sdf: [chest, skirt, helmet, ...cloth, ...arms, (_x, y) => Math.max(y - 0.05, -0.02 - y)].slice(0, -1), blend: 0.025 };
} };

export const COURTYARD: Record<string, Statue> = {
  // vítěz s kyjem a vítěz s dýkou, oba nad klesajícím soupeřem
  'gigant-kyj': victor(811, 1, (h) => rough(cap(add(h, [0, -0.12, 0.06]), add(h, [0.04, 0.42, -0.42]), 0.04, 0.095), 0.03, 12)),
  'gigant-dyka': victor(823, -1, (h) => union(0.008, cap(add(h, [0, 0.05, -0.05]), add(h, [0, -0.3, 0.24]), 0.03, 0.01), cap(add(h, [0.09, -0.05, 0.03]), add(h, [-0.09, -0.05, 0.03]), 0.022))),
  'porazeny-a': fallen(831, 1), 'porazeny-b': fallen(839, -1),
  lev: { ...MOST.lev, tris: 5000 }, orel: eagle, trofej: trophy,
};
