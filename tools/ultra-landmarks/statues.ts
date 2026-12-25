// Sochy památek Ultra: npx vite-node tools/ultra-landmarks/statues.ts <sada> [jen,tyto] → public/models/ultra/sochy-<sada>.bin
// Formát čte src/world/ultra/landmarks/statues.ts: deflate(u32 délka JSON, JSON hlavička, data). Vlastní tvorba nad
// postavami MakeHuman (CC0); sochy podle volných děl (Bendl, Šaloun), u orloje jen obecné postavy.
import { MeshoptSimplifier } from 'meshoptimizer';
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { promisify } from 'node:util';
import { deflateSync, inflateSync } from 'node:zlib';
import { Figure, add, ball, cap, carve, cloak, cut, drape, hang, mix, noise, sheet, smin, strands, union, wing, type Block, type Pose, type Sdf, type Solid, type V3 } from './sculpt';
import { PRAY, base, beard, mane, robe, rough, sash, slab, sleeve, type Statue } from './dress';
import { MOST } from './charles';
import { THEATRE, seated } from './theatre';
import { MUSEUM } from './museum';
import { COURTYARD2 } from './courtyard2';
import { COURTYARD } from './courtyard';


const SETS: Record<string, Record<string, Statue>> = {
  namesti: {
    // Panna Marie na sloupu: sepjaté ruce, plášť šikmo přes boky, váha na jedné noze, pod nohama drak
    marie: { min: [-0.62, -0.02, -0.62], max: [0.62, 1.85, 0.62], tris: 16000, block: () => {
      const f = new Figure('woman', { ...PRAY, HEAD: [-8, 14, 0], CHEST: [0, 6, -3], L_THIGH: [-20, 0, 2], L_SHIN: [34, 0, 0], PELVIS: [0, -4, 0] }, [0, 0.1, 0]), A = f.at;
      const wrap = hang(union(0.05, sheet(add(A.R_UPPER_ARM, [0.02, -0.12, 0.05]), add(A.L_THIGH, [0.1, 0.05, 0.02]), add(A.R_SHIN, [-0.1, 0.05, 0]), 0.1, 0.09, 0.08), sheet(add(A.L_THIGH, [0.12, 0.05, 0]), add(A.R_SHIN, [-0.1, 0.05, 0]), add(A.L_SHIN, [0.05, -0.15, 0.03]), 0.09, 0.08, 0.07)), A.CHEST, [0, 0.2, 0], 13, 0.02, 0.04, 8, 2.5);
      const coat = cloak(add(A.CHEST, [0, 0.21, -0.01]), [0, 0.16, -0.02], [0.24, 0.33], [0.17, 0.27], [0.9, 1.25], 12, 0.05, 4);
      const dragon = rough(union(0.05, cap([-0.34, 0.06, 0.12], [0.1, 0.09, 0.22], 0.07, 0.1), cap([0.1, 0.09, 0.22], [0.36, 0.1, 0.05], 0.1, 0.06), cap([0.36, 0.1, 0.05], [0.42, 0.2, 0.16], 0.055, 0.05), cap([0.42, 0.2, 0.16], [0.4, 0.17, 0.3], 0.05, 0.025), cap([-0.34, 0.06, 0.12], [-0.3, 0.06, -0.3], 0.07, 0.03), ball([0, 0.02, 0], 0.34, 1, 0.22, 0.9)), 0.03, 16);
      return { fig: f, hair: ['hair-long'], sdf: [robe(f, { hem: 0.1, flare: 0.05, folds: 13, depth: 0.05, belt: 0.17, seed: 2 }), sleeve(f, 'L', 0.06), sleeve(f, 'R', 0.06, 0, 6), wrap, coat, dragon], blend: 0.014 };
    } },
    // archanděl s kopím nad ďáblem (vpředu vlevo) a s křížem (vpředu vpravo)
    'andel-kopi': { min: [-0.62, -0.02, -0.55], max: [0.72, 1.85, 0.75], tris: 18000, block: () => angel(1) },
    'andel-kriz': { min: [-0.72, -0.02, -0.55], max: [0.62, 1.85, 0.75], tris: 18000, block: () => angel(-1) },
    'andel-mec': { min: [-0.7, -0.02, -0.6], max: [0.7, 1.95, 0.75], tris: 18000, block: () => angel(1, true) },
    demon: { min: [-0.6, -0.02, -0.5], max: [0.6, 1.1, 0.75], tris: 12000, block: () => {
      const f = new Figure('senior-man', { CHEST: [-18, 22, 8], SPINE: [-14, 8, 6], HEAD: [-24, 30, 0], L_THIGH: [-104, 0, 16], L_SHIN: [112, 0, 0], R_THIGH: [-76, 0, -26], R_SHIN: [120, 0, 0], L_UPPER_ARM: [32, 0, 22], L_FOREARM: [-48, 0, 0], R_UPPER_ARM: [36, 0, -20], R_FOREARM: [-42, 0, 0] }, [0, -0.68, -0.05], [-6, 0, 0]);
      const tail = union(0.02, cap([-0.1, 0.06, -0.3], [-0.42, 0.06, -0.1], 0.06, 0.05), cap([-0.42, 0.06, -0.1], [-0.4, 0.08, 0.3], 0.05, 0.035), cap([-0.4, 0.08, 0.3], [-0.12, 0.05, 0.46], 0.035, 0.015));
      const ground = rough(ball([0, -0.05, 0.03], 0.46, 1, 0.32, 0.95), 0.035, 9);
      return { fig: f, sdf: [mane(f, 0.06), tail, ground, cap(f.near('HEAD', [0.05, 0.23, 0.05]), f.near('HEAD', [0.08, 0.29, 0.03]), 0.02, 0.006), cap(f.near('HEAD', [-0.05, 0.23, 0.05]), f.near('HEAD', [-0.08, 0.29, 0.03]), 0.02, 0.006)], blend: 0.012 };
    } },
    // Mistr Jan Hus: vysoká postava v těžkém plášti, který dole přechází ve skálu
    hus: { min: [-0.72, -0.05, -0.7], max: [0.72, 1.9, 0.7], tris: 22000, block: () => {
      const f = new Figure('man', { HEAD: [-10, 16, 0], CHEST: [-2, 4, 0], L_UPPER_ARM: [2, 0, 6], R_UPPER_ARM: [2, 0, -6], L_FOREARM: [-14, 0, 0], R_FOREARM: [-14, 0, 0], L_THIGH: [0, 0, 2], R_THIGH: [0, 0, -2] }, [0, 0.03, 0]), A = f.at;
      const c = add(A.CHEST, [0, 0.215, -0.01]);
      const coat = cloak(c, [0, -0.02, 0.04], [0.255, 0.5], [0.165, 0.46], [0.14, 0.3], 14, 0.075, 7, 0.12, 0.026);
      const under = robe(f, { hem: 0, flare: 0.16, folds: 12, depth: 0.05, seed: 12, loose: 0.02 });
      const collar = hang(union(0.03, cap(add(A.L_UPPER_ARM, [-0.03, 0.03, 0]), add(A.CHEST, [0, 0.14, 0.1]), 0.05, 0.035), cap(add(A.R_UPPER_ARM, [0.03, 0.03, 0]), add(A.CHEST, [0, 0.14, 0.1]), 0.05, 0.035), cap(add(A.L_UPPER_ARM, [-0.04, 0.04, -0.05]), add(A.R_UPPER_ARM, [0.04, 0.04, -0.05]), 0.06)), c, A.PELVIS, 9, 0.02, 0.03, 3);
      const base = rough(ball([0, -0.05, 0.04], 0.62, 1, 0.22, 0.95), 0.05, 7);
      return { fig: f, sdf: [under, coat, collar, sleeve(f, 'L', 0.09, 0.2), sleeve(f, 'R', 0.09, 0.2, 6), mane(f, 0.1), beard(f, 0.055, 0.066), base], blend: 0.03 };
    } },
    // skupina husitů: stojící s praporem a předák v plášti, sedící stařec, matka s dítětem, klečící a ležící
    'husita-prapor': { min: [-0.8, -0.05, -0.75], max: [0.8, 1.95, 0.7], tris: 16000, block: () => {
      const f = new Figure('man', { HEAD: [-6, -24, 0], CHEST: [2, -14, 0], L_UPPER_ARM: [-52, 0, 14], L_FOREARM: [-74, -20, 0], R_UPPER_ARM: [-30, 0, -12], R_FOREARM: [-92, 30, 0], L_THIGH: [-16, 0, 6], L_SHIN: [16, 0, 0], R_THIGH: [10, 0, -6] }, [0, 0.03, 0]), A = f.at;
      const flag = drape(union(0.06, sheet(mix(A.L_FOREARM, A.L_HAND, 0.6), [0.72, 1.15, -0.35], [0.66, 0.5, -0.5], 0.05, 0.035, 0.05), sheet(mix(A.L_FOREARM, A.L_HAND, 0.6), [0.66, 0.5, -0.5], add(A.L_THIGH, [0.1, -0.1, 0]), 0.05, 0.05, 0.05)), A.L_HAND, [0.7, 0.6, -0.5], 8, 0.05, 4);
      return { fig: f, sdf: [robe(f, { hem: 0.1, flare: 0.12, folds: 10, depth: 0.06, belt: 0.1, seed: 21 }), cloak(add(A.CHEST, [0, 0.215, -0.02]), [0, 0.02, -0.05], [0.25, 0.42], [0.17, 0.36], [0.7, 1.0], 11, 0.07, 9), sleeve(f, 'L', 0.08, 0.08), sleeve(f, 'R', 0.08, 0.08, 6), flag, mane(f, 0.07), beard(f, 0.07, 0.06), rough(ball([0, -0.05, 0], 0.55, 1, 0.22, 0.95), 0.05, 7)], blend: 0.025 };
    } },
    'husita-kniha': { min: [-0.6, -0.05, -0.6], max: [0.6, 1.95, 0.65], tris: 14000, block: () => {
      const f = new Figure('senior-man', { HEAD: [16, 12, 0], CHEST: [8, 6, 0], L_UPPER_ARM: [-28, 0, 8], L_FOREARM: [-88, -30, 0], R_UPPER_ARM: [-24, 0, -8], R_FOREARM: [-96, 34, 0], L_THIGH: [-10, 0, 3], L_SHIN: [12, 0, 0] }, [0, 0.03, 0]), A = f.at, c = mix(A.L_HAND, A.R_HAND, 0.5);
      return { fig: f, sdf: [robe(f, { hem: 0.02, flare: 0.1, folds: 13, depth: 0.05, seed: 31 }), cloak(add(A.CHEST, [0, 0.215, -0.02]), [0, 0.0, -0.02], [0.25, 0.4], [0.17, 0.34], [0.5, 0.75], 12, 0.06, 12), sleeve(f, 'L', 0.1, 0.22), sleeve(f, 'R', 0.1, 0.22, 6), slab(add(c, [0, 0.03, 0.05]), 0.15, 0.03, 0.11, -0.45), mane(f, 0.04), beard(f, 0.16, 0.062), rough(ball([0, -0.05, 0], 0.5, 1, 0.2, 0.95), 0.05, 5)], blend: 0.02, marks: { book: c } };
    } },
    'husita-sedi': { min: [-0.75, -0.05, -0.65], max: [0.75, 1.45, 0.95], tris: 14000, block: () => {
      const f = new Figure('senior-man', { HEAD: [-14, 18, 0], CHEST: [10, 8, 0], SPINE: [8, 0, 0], L_THIGH: [-82, 0, 14], L_SHIN: [78, 0, 0], R_THIGH: [-66, 0, -16], R_SHIN: [44, 0, 0], L_UPPER_ARM: [-34, 0, 14], L_FOREARM: [-42, -18, 0], R_UPPER_ARM: [12, 0, -26], R_FOREARM: [-26, 0, 0] }, [0, -0.42, -0.05]), A = f.at;
      return { fig: f, sdf: [robe(f, { hem: 0.05, flare: 0.09, folds: 9, depth: 0.06, seed: 41 }), sleeve(f, 'L', 0.08, 0.1), sleeve(f, 'R', 0.08, 0.1, 6), cloak(add(A.CHEST, [0, 0.2, -0.03]), [0, 0.05, -0.2], [0.25, 0.5], [0.17, 0.32], [0.9, 1.2], 10, 0.07, 14), rough(union(0.1, ball([0, 0.1, -0.1], 0.42, 1.1, 0.85, 0.8), ball([0.1, -0.05, 0.3], 0.45, 1.1, 0.35, 1)), 0.07, 6), mane(f, 0.06), beard(f, 0.2, 0.065)], blend: 0.03 };
    } },
    matka: { min: [-0.7, -0.05, -0.6], max: [0.7, 1.35, 0.95], tris: 14000, block: () => {
      const f = new Figure('woman', { HEAD: [24, 20, 0], CHEST: [12, 6, 0], SPINE: [8, 0, 0], L_THIGH: [-86, 0, 12], L_SHIN: [86, 0, 0], R_THIGH: [-78, 0, -14], R_SHIN: [96, 0, 0], L_UPPER_ARM: [-24, 0, 14], L_FOREARM: [-86, -44, 0], R_UPPER_ARM: [-30, 0, -14], R_FOREARM: [-72, 40, 0] }, [0, -0.44, -0.05]), A = f.at, c = add(mix(A.L_HAND, A.R_HAND, 0.5), [0, 0.03, 0.02]);
      const child = drape(union(0.04, cap(add(c, [0.14, 0.05, 0]), add(c, [-0.14, -0.02, 0.02]), 0.075, 0.06), ball(add(c, [0.2, 0.12, 0.01]), 0.062)), c, add(c, [-0.2, 0, 0]), 5, 0.012, 3);
      return { fig: f, hair: ['hair-long'], sdf: [robe(f, { hem: 0.03, flare: 0.1, folds: 10, depth: 0.06, seed: 51 }), sleeve(f, 'L', 0.06), sleeve(f, 'R', 0.06, 0, 6), child, cap(f.near('HEAD', [0, 0.2, -0.05]), add(A.CHEST, [0, 0.05, -0.14]), 0.115, 0.13), rough(union(0.1, ball([0, 0.08, -0.12], 0.4, 1.15, 0.85, 0.8), ball([0, -0.05, 0.3], 0.45, 1.1, 0.3, 1)), 0.06, 6)], blend: 0.025 };
    } },
    klecici: { min: [-0.7, -0.05, -0.85], max: [0.7, 1.25, 0.85], tris: 12000, block: () => {
      const f = new Figure('man', { HEAD: [18, -10, 0], CHEST: [26, 0, 0], SPINE: [22, 0, 0], L_THIGH: [-58, 0, 8], L_SHIN: [122, 0, 0], R_THIGH: [-30, 0, -8], R_SHIN: [112, 0, 0], L_UPPER_ARM: [-62, 0, 10], L_FOREARM: [-52, -20, 0], R_UPPER_ARM: [-40, 0, -14], R_FOREARM: [-60, 20, 0] }, [0, -0.5, -0.05]), A = f.at;
      return { fig: f, sdf: [robe(f, { hem: 0.02, flare: 0.12, folds: 9, depth: 0.06, seed: 61 }), sleeve(f, 'L', 0.08, 0.08), sleeve(f, 'R', 0.08, 0.08, 6), cloak(add(A.CHEST, [0, 0.18, -0.04]), [0, 0.02, -0.35], [0.24, 0.42], [0.17, 0.34], [0.9, 1.2], 9, 0.07, 16), rough(ball([0, -0.05, -0.05], 0.6, 1, 0.28, 1.2), 0.06, 6), mane(f, 0.05), beard(f, 0.08, 0.06)], blend: 0.03 };
    } },
    lezici: { min: [-0.7, -0.05, -0.95], max: [0.7, 1.05, 1.15], tris: 12000, block: () => {
      const f = new Figure('woman', { HEAD: [-26, 24, 0], CHEST: [-6, 10, 0], SPINE: [-6, 0, 0], L_THIGH: [-38, 0, 10], L_SHIN: [66, 0, 0], R_THIGH: [-16, 0, -10], R_SHIN: [40, 0, 0], L_UPPER_ARM: [28, 0, 24], L_FOREARM: [-34, 0, 0], R_UPPER_ARM: [-30, 0, -10], R_FOREARM: [-48, 24, 0] }, [0, -0.66, -0.1], [-52, 0, 0]), A = f.at;
      return { fig: f, hair: ['hair-long'], sdf: [robe(f, { hem: 0.02, flare: 0.1, folds: 9, depth: 0.06, seed: 71 }), sleeve(f, 'L', 0.06), sleeve(f, 'R', 0.06, 0, 6), rough(union(0.12, ball([0, -0.02, -0.4], 0.45, 1.1, 0.7, 0.9), ball([0, -0.08, 0.4], 0.6, 0.9, 0.3, 1.1)), 0.07, 6)], blend: 0.03, marks: { head: A.HEAD } };
    } },
  },
  // obecní světci a světice pro konzoly, štíty a portály (kaple radnice, sv. Mikuláš, Týnský chrám, orloj)
  svati: {
    kniha: { min: [-0.5, -0.03, -0.5], max: [0.5, 1.9, 0.55], tris: 9000, h: 0.0076, block: () => {
      const f = new Figure('senior-man', { HEAD: [6, -16, 0], CHEST: [0, -8, 2], L_UPPER_ARM: [-14, 0, 12], L_FOREARM: [-98, -34, 0], R_UPPER_ARM: [-20, 0, -16], R_FOREARM: [-70, 18, 0], L_THIGH: [-22, 0, 3], L_SHIN: [32, 0, 0], PELVIS: [0, 4, 0] }, [0, 0.04, 0]), A = f.at;
      return { fig: f, sdf: [robe(f, { hem: 0.04, flare: 0.06, folds: 12, depth: 0.055, belt: 0.14, seed: 81 }), sash(f, 'L', 5), sleeve(f, 'L', 0.075, 0.1), sleeve(f, 'R', 0.075, 0.1, 6), slab(add(A.L_HAND, [-0.05, 0.04, 0.04]), 0.09, 0.13, 0.025, 0.2), mane(f, 0.05), beard(f, 0.13, 0.06), base()], blend: 0.014 };
    } },
    biskup: { min: [-0.55, -0.03, -0.5], max: [0.55, 2.2, 0.55], tris: 10000, h: 0.0076, block: () => {
      const f = new Figure('senior-man', { HEAD: [4, 10, 0], CHEST: [0, 6, 0], R_UPPER_ARM: [-34, 0, -22], R_FOREARM: [-74, 8, 0], L_UPPER_ARM: [-32, 0, 10], L_FOREARM: [-104, -10, 0], L_THIGH: [-10, 0, 2], L_SHIN: [14, 0, 0] }, [0, 0.04, 0]), A = f.at, H = (x: number, y: number, z: number) => f.near('HEAD', [x, y, z]);
      const mitre = union(0.01, sheet(H(-0.085, 0.22, 0.045), H(0.085, 0.22, 0.045), H(0, 0.45, 0.02), 0.028, 0.028, 0.014), sheet(H(-0.085, 0.22, -0.05), H(0.085, 0.22, -0.05), H(0, 0.44, -0.02), 0.028, 0.028, 0.014), cap(H(-0.07, 0.215, 0), H(0.07, 0.215, 0), 0.062));
      return { fig: f, sdf: [robe(f, { hem: 0.03, flare: 0.07, folds: 14, depth: 0.045, seed: 91 }), cloak(add(A.CHEST, [0, 0.215, -0.01]), [0, 0.16, -0.02], [0.24, 0.36], [0.17, 0.3], [0.45, 0.8], 11, 0.045, 5), sleeve(f, 'L', 0.075, 0.08), sleeve(f, 'R', 0.075, 0.08, 6), mitre, beard(f, 0.14, 0.06), base()], blend: 0.013, marks: { hand: f.near('R_FINGERS', [0, 0, 0.02]) } };
    } },
    svetice: { min: [-0.5, -0.03, -0.5], max: [0.5, 1.85, 0.55], tris: 9000, h: 0.0076, block: () => {
      const f = new Figure('woman', { HEAD: [8, 18, 4], CHEST: [0, 8, -3], L_UPPER_ARM: [-10, 0, 14], L_FOREARM: [-96, -44, 0], R_UPPER_ARM: [-8, 0, -14], R_FOREARM: [-44, 12, 0], R_THIGH: [-22, 0, -3], R_SHIN: [34, 0, 0], PELVIS: [0, -5, 0] }, [0, 0.04, 0]), A = f.at;
      return { fig: f, hair: ['hair-long'], sdf: [robe(f, { hem: 0.04, flare: 0.05, folds: 14, depth: 0.05, belt: 0.17, seed: 101 }), sash(f, 'R', 7), sleeve(f, 'L', 0.06), sleeve(f, 'R', 0.06, 0, 6), cloak(add(A.CHEST, [0, 0.21, -0.01]), [0, 0.12, -0.02], [0.23, 0.34], [0.16, 0.28], [1.0, 1.35], 12, 0.05, 8), base()], blend: 0.014, marks: { hand: f.near('R_FINGERS', [0, 0, 0.02]) } };
    } },
    madona: { min: [-0.55, -0.03, -0.5], max: [0.55, 1.85, 0.55], tris: 10000, h: 0.0076, block: () => {
      const f = new Figure('woman', { HEAD: [10, 22, 6], CHEST: [0, 8, -5], L_UPPER_ARM: [-14, 0, 14], L_FOREARM: [-98, -34, 0], R_UPPER_ARM: [-22, 0, -10], R_FOREARM: [-78, 30, 0], R_THIGH: [-18, 0, -3], R_SHIN: [28, 0, 0], PELVIS: [0, -6, 4] }, [0, 0.04, 0]), A = f.at, c = add(A.L_HAND, [0.0, 0.05, 0.02]);
      const child = union(0.03, cap(add(c, [0.02, 0.02, 0]), add(c, [0.05, 0.2, -0.01]), 0.075, 0.06), ball(add(c, [0.04, 0.33, 0]), 0.07), cap(add(c, [0.02, 0.17, 0.04]), add(c, [-0.14, 0.2, 0.1]), 0.026, 0.02), cap(add(c, [0.02, 0.0, 0.03]), add(c, [-0.07, -0.08, 0.14]), 0.045, 0.028), cap(add(c, [0.07, 0.0, 0.03]), add(c, [0.05, -0.1, 0.14]), 0.045, 0.028));
      return { fig: f, hair: ['hair-long'], sdf: [robe(f, { hem: 0.04, flare: 0.06, folds: 14, depth: 0.055, belt: 0.17, seed: 111 }), sash(f, 'R', 11), sleeve(f, 'L', 0.06), sleeve(f, 'R', 0.06, 0, 6), child, cloak(add(A.CHEST, [0, 0.21, -0.01]), [0, 0.06, -0.02], [0.24, 0.36], [0.17, 0.29], [0.8, 1.15], 12, 0.05, 6), base()], blend: 0.014 };
    } },
    rytir: { min: [-0.55, -0.03, -0.5], max: [0.6, 1.95, 0.55], tris: 9000, h: 0.0076, block: () => {
      const f = new Figure('man', { HEAD: [2, -14, 0], CHEST: [-4, -6, 0], R_UPPER_ARM: [-60, 0, -26], R_FOREARM: [-60, 0, 0], L_UPPER_ARM: [4, 0, 16], L_FOREARM: [-50, -16, 0], L_THIGH: [-12, 0, 8], L_SHIN: [14, 0, 0], R_THIGH: [6, 0, -6] }, [0, 0.04, 0]), A = f.at;
      const helmet = union(0.015, ball(f.near('HEAD', [0, 0.2, 0.01]), 0.118, 0.92, 1.05, 1.05), cap(f.near('HEAD', [0, 0.3, 0.05]), f.near('HEAD', [0, 0.27, -0.09]), 0.03, 0.022)), face = ball(f.near('HEAD', [0, 0.14, 0.13]), 0.08, 0.95, 1.2, 1);
      const mail = union(0.04, cap(A.CHEST, A.PELVIS, 0.19, 0.17), ball(add(A.CHEST, [0, 0.03, 0.03]), 0.2, 1, 0.85, 0.8), hang(union(0.05, sheet(A.L_THIGH, A.R_THIGH, mix(A.L_THIGH, A.L_SHIN, 0.8), 0.12, 0.12, 0.13), sheet(A.R_THIGH, mix(A.R_THIGH, A.R_SHIN, 0.8), mix(A.L_THIGH, A.L_SHIN, 0.8), 0.12, 0.13, 0.13)), A.PELVIS, add(A.PELVIS, [0, -0.45, 0]), 15, 0.004, 0.018, 5));
      const shield = (x: number, y: number, z: number) => { const c = add(A.L_HAND, [0.06, -0.12, 0.1]), u = (x - c[0]) / 0.2, v = (y - c[1]) / 0.32, w = v < 0 ? Math.sqrt(Math.max(0, 1 + v)) : 1; return Math.max((Math.abs(u) - w) * 0.2, (v - 0.75) * 0.3, (-1 - v) * 0.3, Math.abs(z - c[2] + u * u * 0.05) - 0.022); };
      return { fig: f, sdf: [mail, (x, y, z) => Math.max(helmet(x, y, z), -face(x, y, z)), shield, cap(A.L_UPPER_ARM, A.L_FOREARM, 0.07, 0.055), cap(A.R_UPPER_ARM, A.R_FOREARM, 0.07, 0.055), cloak(add(A.CHEST, [0, 0.21, -0.01]), [0, 0.1, -0.05], [0.24, 0.38], [0.16, 0.3], [1.1, 1.4], 11, 0.05, 9), base()], blend: 0.014, marks: { hand: f.near('R_FINGERS', [0, 0, 0.02]) } };
    } },
  },
  // Karlův most: světci, andělé, zvířata, oblaka a skály (charles.ts)
  most: MOST,
  // štít kostela na Vyšehradě: obecné postavy z mostu v malé vlastní sadě
  vysehrad: Object.fromEntries(['andel', 'josef', 'salvator', 'juda', 'andel-stit'].map((id) => [id, MOST[id]])),
  // Národní divadlo: Apollón s Múzami, skupiny na atice a trojspřeží (theatre.ts)
  divadlo: THEATRE,
  // Národní muzeum: Čechie s řekami, géniové a postavy ve výklencích (museum.ts)
  muzeum: MUSEUM,
  // II. nádvoří Hradu: Kohlova kašna, sv. Petr a Pavel (courtyard2.ts)
  nadvori2: COURTYARD2,
  // Pražský hrad: brána I. nádvoří a trofeje na atice (courtyard.ts)
  hrad: COURTYARD,
};
// Prašná brána: obecní světci, anděl a trůnící král, menší počet trojúhelníků (na obou průčelích stojí přes třicet soch)
SETS.brana = {
  ...Object.fromEntries((['kniha', 'biskup', 'svetice'] as const).map((id) => [id, { ...SETS.svati[id], tris: 4600 }])),
  ...Object.fromEntries((['salvator', 'josef', 'andel'] as const).map((id) => [id, { ...MOST[id], tris: 4600 }])),
  kral: seated({ body: 'man', seed: 611, pose: { HEAD: [2, 8, 0], L_UPPER_ARM: [-24, 0, 16], L_FOREARM: [-78, -16, 0], R_UPPER_ARM: [-30, 0, -20], R_FOREARM: [-70, 8, 0] }, more: (f) => {
    const H = (x: number, y: number, z: number) => f.near('HEAD', [x, y, z]), h = f.at.R_HAND, l = f.at.L_HAND;
    const crown = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => { const a = i * Math.PI / 4, c = Math.sin(a) * 0.1, d = Math.cos(a) * 0.115; return cap(H(c, 0.2, d), H(c * 1.2, i % 2 ? 0.27 : 0.31, d * 1.2), 0.026, 0.018); });
    return [union(0.012, ...crown), cap(add(h, [0, -0.28, 0.03]), add(h, [0, 0.42, 0.03]), 0.018), ball(add(h, [0, 0.45, 0.03]), 0.045), ball(add(l, [0, 0.08, 0.05]), 0.07), beard(f, 0.12, 0.06)];
  } }),
};
/** mladý anděl v podkasané tunice, napřahuje na protivníka; stojí o stupeň výš za ním */
function angel(side: 1 | -1, high = false): Block {
  const m = (p: V3): V3 => [p[0] * side, p[1], p[2]], s = side === 1 ? ['R', 'L'] : ['L', 'R'];
  const e = (x: number, y: number, z: number): V3 => [x, y * side, z * side];
  const f = new Figure('woman', { [`${s[0]}_UPPER_ARM`]: high ? e(-150, 0, -28) : e(-116, -18, -22), [`${s[0]}_FOREARM`]: e(high ? -34 : -52, 12, 0), [`${s[1]}_UPPER_ARM`]: e(-46, -26, 18), [`${s[1]}_FOREARM`]: e(-44, -30, 0),
    CHEST: e(16, 12, -6), SPINE: e(12, 6, 0), HEAD: e(20, 6, 6), L_THIGH: side === 1 ? [-62, 0, 10] : [6, 0, 6], L_SHIN: side === 1 ? [74, 0, 0] : [8, 0, 0], R_THIGH: side === 1 ? [6, 0, -6] : [-62, 0, -10], R_SHIN: side === 1 ? [8, 0, 0] : [74, 0, 0] }, [0, 0.12, -0.14]), A = f.at;
  const tunic = robe(f, { hem: 0.24, flare: 0.06, folds: 13, depth: 0.05, belt: 0.13, seed: 4 });
  const sash = drape(union(0.03, cap(add(A[`${s[1]}_UPPER_ARM`], [0, 0.04, 0.02]), add(A[`${s[0]}_THIGH`], [0, 0.12, 0.05]), 0.07, 0.06), cap(add(A[`${s[1]}_UPPER_ARM`], [0, 0.04, -0.05]), add(A[`${s[0]}_THIGH`], [0, 0.1, -0.1]), 0.06, 0.06)), A[`${s[1]}_UPPER_ARM`], A[`${s[0]}_THIGH`], 7, 0.03, 9);
  const rock = rough(union(0.08, ball(m([0.02, 0.0, -0.18]), 0.42, 1, 0.42, 0.7), ball(m([0.16, 0.12, 0.12]), 0.2, 1, 1.05, 0.8)), 0.06, 8);
  return { fig: f, hair: ['hair-bob'], sdf: [tunic, sash, sleeve(f, 'L', 0.05), sleeve(f, 'R', 0.05, 0, 8), mane(f, 0.05, 0.118), rock], blend: 0.014, marks: { hand: f.near(`${s[0]}_FINGERS`, [0, 0, 0.02]) } };
}

// každá socha má svůj proces (vlákna se nedělí o paměť mřížky) a mezivýsledek v node_modules/.cache/sochy
/** sady s hrubou podobou soch do dálky */
const LODS = new Set(['most', 'muzeum', 'vysehrad', 'brana', 'divadlo', 'nadvori2', 'hrad']);
const [set, only, one] = process.argv.slice(2), CACHE = 'node_modules/.cache/sochy';
mkdirSync(CACHE, { recursive: true });
if (one) {
  const s = SETS[set][only], t0 = performance.now(), block = s.block(), m: Solid = await carve(block, s.min, s.max, s.h ?? 0.0068, s.tris ?? 14000), n = m.ao.length;
  const lo = [0, 1, 2].map((e) => { let v = Infinity; for (let i = 0; i < n; i++) v = Math.min(v, m.pos[i * 3 + e]); return v; }), hi = [0, 1, 2].map((e) => { let v = -Infinity; for (let i = 0; i < n; i++) v = Math.max(v, m.pos[i * 3 + e]); return v; });
  const q = new Uint16Array(n * 3).map((_, i) => Math.round((m.pos[i] - lo[i % 3]) / (hi[i % 3] - lo[i % 3]) * 65535));
  const na = new Int8Array(n * 4).map((_, i) => (i % 4 < 3 ? Math.round(m.nor[Math.floor(i / 4) * 3 + i % 4] * 127) : Math.round(m.ao[Math.floor(i / 4)] * 127)));
  const b64 = (a: ArrayBufferView) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64');
  writeFileSync(`${CACHE}/${set}-${only}.json`, JSON.stringify({ head: { marks: block.marks, n, t: m.idx.length / 3, lo, hi }, pos: b64(q), nor: b64(na), idx: b64(n < 65536 ? Uint16Array.from(m.idx) : m.idx) }));
  console.log(only, m.idx.length / 3, 'trojúhelníků', n, 'vrcholů', Math.round(performance.now() - t0), 'ms', lo.map((v) => v.toFixed(2)).join(' '), hi.map((v) => v.toFixed(2)).join(' '));
} else {
  const todo = Object.keys(SETS[set]).filter((id) => !only || only.split(',').includes(id)), run = promisify(execFile);
  await Promise.all(Array.from({ length: Math.max(1, Number(process.env.JADRA) || availableParallelism() - 1) }, async () => {
    for (let id = todo.shift(); id; id = todo.shift()) console.log((await run('npx', ['vite-node', 'tools/ultra-landmarks/statues.ts', set, id, 'jedna'])).stdout.trim());
  }));
  await MeshoptSimplifier.ready;
  const out: Buffer[] = [], head: Record<string, unknown> = {};
  let at = 0;
  const put = (s: string) => { const b = Buffer.from(s, 'base64'), pad = (4 - b.length % 4) % 4, o = at; out.push(b, Buffer.alloc(pad)); at += b.length + pad; return o; };
  // co se nevytesalo znovu, převezme se z hotové sady (`statues.ts <sada> zadna` jen dopočítá hrubé podoby)
  const old = existsSync(`public/models/ultra/sochy-${set}.bin`) ? inflateSync(readFileSync(`public/models/ultra/sochy-${set}.bin`)) : null, size = old?.readUInt32LE(0) ?? 0, was = old ? JSON.parse(old.subarray(4, 4 + size).toString()) : {};
  const ready = (id: string) => { const h = was[id], b = (o: number, n: number) => old!.subarray(4 + size + o, 4 + size + o + n).toString('base64'); return h && { head: { marks: h.marks, n: h.n, t: h.t, lo: h.lo, hi: h.hi }, pos: b(h.pos, h.n * 6), nor: b(h.nor, h.n * 4), idx: b(h.idx, h.t * 3 * (h.n < 65536 ? 2 : 4)) }; };
  for (const id of Object.keys(SETS[set])) {
    const c = existsSync(`${CACHE}/${set}-${id}.json`) ? JSON.parse(readFileSync(`${CACHE}/${set}-${id}.json`, 'utf8')) : ready(id);
    if (!c) { console.warn(`chybí ${id}`); continue; }
    head[id] = { ...c.head, pos: put(c.pos), nor: put(c.nor), idx: put(c.idx) };
    if (!LODS.has(set)) continue;
    // hrubá podoba do dálky: jen druhý seznam trojúhelníků nad týmiž vrcholy
    const bytes = (b: string) => Uint8Array.from(Buffer.from(b, 'base64')).buffer, full = Uint32Array.from(c.head.n < 65536 ? new Uint16Array(bytes(c.idx)) : new Uint32Array(bytes(c.idx)));
    const far = MeshoptSimplifier.simplify(full, Float32Array.from(new Uint16Array(bytes(c.pos)), (v, i) => c.head.lo[i % 3] + v / 65535 * (c.head.hi[i % 3] - c.head.lo[i % 3])), 3, 1500 * 3, 0.06, [])[0];
    Object.assign(head[id] as object, { far: put(Buffer.from((c.head.n < 65536 ? Uint16Array.from(far) : Uint32Array.from(far)).buffer).toString('base64')), ft: far.length / 3 });
  }
  const json = Buffer.from(JSON.stringify(head)), pad = Buffer.alloc((4 - json.length % 4) % 4, 32), len = Buffer.alloc(4);
  len.writeUInt32LE(json.length + pad.length);
  mkdirSync('public/models/ultra', { recursive: true });
  const file = deflateSync(Buffer.concat([len, json, pad, ...out]), { level: 9 });
  writeFileSync(`public/models/ultra/sochy-${set}.bin`, file);
  console.log(`sochy-${set}.bin`, (file.length / 1024).toFixed(0), 'kB');
}
