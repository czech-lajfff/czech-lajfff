// Rozměry a stavba těla pěti typů psů (m; +z = vpřed, +y = vzhůru, tlapky na y = 0). Vlastní modely, bez předlohy
// konkrétního plemene či díla. Kosti jsou v pořadí `DOG_BONES` ze `src/city/dogRig.ts`.
import { DOG_BONES, type DogType } from '../../src/city/dogRig';

export type V3 = [number, number, number];
/** zaoblený kužel z `a` do `b`; `sx` = zploštění do stran, `k` = šířka přechodu do okolí, `fur` = délka srsti (m) */
export interface Cone { a: V3; b: V3; ra: number; rb: number; sx?: number; k?: number; bone: number; fur: number; flow?: V3 }
/** tenký list mezi třemi body (ucho, praporec) */
export interface Sheet { t: [V3, V3, V3]; r: number; k?: number; bone: number; fur: number; flow?: V3 }
export interface Shape {
  cones: Cone[]; sheets: Sheet[]; bones: V3[];
  eye: { at: V3; r: number }; nose: { at: V3; r: V3 }; collar: { at: V3; dir: V3; r: V3 };
  /** hlavní rozměry pro jednoduchého psa: poloměr a pološířka hrudníku, břicho, lebka, tlama, noha, konec ocasu */
  size: { deep: number; wide: number; belly: number; head: number; snout: number; neck: number; leg: number; ear: number; drop: boolean; tailR: number; tail: V3 };
}
interface Spec {
  /** kohoutek, délka trupu, hloubka a šířka hrudníku */
  h: number; len: number; deep: number; wide: number;
  /** poloměr břicha vůči hrudníku, pokles zádě vůči kohoutku */
  tuck: number; slope: number;
  /** krk: délka a sklon od vodorovné, hlava: délka lebky, tlama, její výška, lebka */
  neck: number; neckUp: number; skull: number; muzzle: number; snout: number; headR: number; neckR: number;
  /** tloušťka končetin, úhel zadních nohou, tlapka */
  leg: number; bent: number; paw: number;
  fur: number; ears: 'drop' | 'up' | 'tip'; ear: number;
  tail: V3[]; tailR: number; tailEnd: number; plume?: number; feather?: number; beard?: boolean;
}
const SPECS: Record<DogType, Spec> = {
  terrier: { h: 0.26, len: 0.30, deep: 0.125, wide: 0.105, tuck: 0.88, slope: 0, neck: 0.095, neckUp: 1.0, skull: 0.075, muzzle: 0.062, snout: 0.024, headR: 0.043, neckR: 0.042,
    leg: 1.12, bent: 0.8, paw: 0.020, fur: 0.016, ears: 'up', ear: 0.042, tail: [[0, 0.045, -0.012], [0, 0.05, 0.004]], tailR: 0.015, tailEnd: 0.009, beard: true },
  dachshund: { h: 0.23, len: 0.45, deep: 0.148, wide: 0.115, tuck: 0.84, slope: 0, neck: 0.115, neckUp: 0.82, skull: 0.085, muzzle: 0.088, snout: 0.0215, headR: 0.0415, neckR: 0.045,
    leg: 1.2, bent: 0.7, paw: 0.022, fur: 0.003, ears: 'drop', ear: 0.078, tail: [[0, 0.008, -0.10], [0, 0.03, -0.09]], tailR: 0.013, tailEnd: 0.005 },
  mutt: { h: 0.45, len: 0.47, deep: 0.195, wide: 0.145, tuck: 0.8, slope: 0.01, neck: 0.15, neckUp: 0.86, skull: 0.11, muzzle: 0.092, snout: 0.030, headR: 0.061, neckR: 0.06,
    leg: 1, bent: 1, paw: 0.026, fur: 0.017, ears: 'tip', ear: 0.075, tail: [[0, 0.085, -0.085], [0, 0.11, 0.015]], tailR: 0.022, tailEnd: 0.012, plume: 0.045, feather: 0.022 },
  retriever: { h: 0.58, len: 0.62, deep: 0.265, wide: 0.205, tuck: 0.82, slope: 0.005, neck: 0.185, neckUp: 0.72, skull: 0.14, muzzle: 0.105, snout: 0.044, headR: 0.079, neckR: 0.082,
    leg: 1.05, bent: 1, paw: 0.034, fur: 0.017, ears: 'drop', ear: 0.095, tail: [[0, -0.035, -0.16], [0, 0.01, -0.17]], tailR: 0.030, tailEnd: 0.014, plume: 0.07, feather: 0.034 },
  shepherd: { h: 0.61, len: 0.66, deep: 0.265, wide: 0.18, tuck: 0.72, slope: 0.035, neck: 0.18, neckUp: 0.84, skull: 0.14, muzzle: 0.118, snout: 0.038, headR: 0.074, neckR: 0.072,
    leg: 1, bent: 1.25, paw: 0.032, fur: 0.010, ears: 'up', ear: 0.115, tail: [[0, -0.15, -0.075], [0, -0.13, -0.075]], tailR: 0.029, tailEnd: 0.014, plume: 0.022 },
};

const add = (a: V3, b: V3, s = 1): V3 => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
const mix = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const B = (name: (typeof DOG_BONES)[number]) => DOG_BONES.indexOf(name);

export function dogShape(type: DogType): Shape {
  const s = SPECS[type], cones: Cone[] = [], sheets: Sheet[] = [], bones: V3[] = DOG_BONES.map(() => [0, 0, 0]);
  const R = s.deep / 2, sx = s.wide / s.deep, back: V3 = [0, -0.25, -1], down: V3 = [0, -1, -0.2], short = Math.min(s.fur, 0.004);
  const zf = s.len * 0.27, zh = -s.len * 0.33, cy = s.h - R - s.fur * 0.5, belly = R * s.tuck, hy = s.h - s.slope - belly * 0.92;
  // hrudník, bedra, záď
  const chest: V3 = [0, cy, zf], waist: V3 = [0, cy + R * (1 - s.tuck) * 0.7, -s.len * 0.06], hip: V3 = [0, hy, zh];
  cones.push(
    { a: add(chest, [0, -R * 0.03, R * 0.12]), b: [0, cy - R * 0.02, s.len * 0.05], ra: R * 0.98, rb: R, sx, k: R * 0.5, bone: B('chest'), fur: s.fur, flow: back },
    { a: waist, b: add(waist, [0, 0, -s.len * 0.12]), ra: belly * 0.96, rb: belly * 0.92, sx: sx * 1.04, k: R * 0.9, bone: B('chest'), fur: s.fur, flow: back },
    { a: hip, b: add(hip, [0, -belly * 0.12, -s.len * 0.085]), ra: belly * 0.92, rb: belly * 0.7, sx: sx * 1.12, k: R * 0.9, bone: B('pelvis'), fur: s.fur, flow: back },
  );
  // krk a hlava
  const nb = add(chest, [0, R * 0.42, R * 0.42]), nd: V3 = [0, Math.sin(s.neckUp), Math.cos(s.neckUp)], nt = add(nb, nd, s.neck);
  cones.push({ a: nb, b: nt, ra: s.neckR * 1.32, rb: s.neckR, sx: 0.84, k: R * 0.6, bone: B('neck'), fur: s.fur * 1.15, flow: [0, -1, -0.6] });
  const hr = s.headR, skull = add(nt, [0, hr * 0.45, hr * 0.62]), brow = add(skull, [0, -hr * 0.1, s.skull * 0.42]);
  const m0 = add(brow, [0, -hr * 0.42, hr * 0.42]), m1 = add(m0, [0, -s.snout * 0.35, s.muzzle]), sn = s.snout;
  const H = B('head');
  cones.push(
    { a: skull, b: brow, ra: hr, rb: hr * 0.8, sx: 0.98, k: hr * 0.45, bone: H, fur: s.beard ? s.fur * 0.8 : short * 1.5, flow: back },
    // tváře
    ...[-1, 1].map((q): Cone => ({ a: add(skull, [q * hr * 0.42, -hr * 0.42, hr * 0.35]), b: add(m0, [q * hr * 0.28, -hr * 0.12, 0]), ra: hr * 0.55, rb: sn * 0.85, k: hr * 0.4, bone: H, fur: short * 1.5, flow: back })),
    { a: m0, b: m1, ra: sn * 1.18, rb: sn * 0.86, sx: 0.92, k: hr * 0.3, bone: H, fur: s.beard ? 0.012 : short * 0.5, flow: back },
    // dolní čelist těsně pod horní: spára mezi nimi dělá tlamu
    { a: add(m0, [0, -sn * 0.8, -hr * 0.1]), b: add(m1, [0, -sn * 0.84, -sn * 0.5]), ra: sn * 0.72, rb: sn * 0.42, sx: 0.95, k: sn * 0.16, bone: H, fur: s.beard ? 0.014 : short * 0.5, flow: back },
    // nadočnicové oblouky
    ...[-1, 1].map((q): Cone => ({ a: add(brow, [q * hr * 0.40, hr * 0.44, hr * 0.42]), b: add(brow, [q * hr * 0.55, hr * 0.3, hr * 0.25]), ra: hr * 0.24, rb: hr * 0.2, k: hr * 0.22, bone: H, fur: s.beard ? 0.012 : short, flow: s.beard ? [0, -0.6, 1] : back })),
  );
  if (s.beard) {
    cones.push({ a: add(m1, [0, -sn * 0.9, -sn * 0.4]), b: add(m1, [0, -sn * 1.45, -sn * 0.75]), ra: sn * 0.7, rb: sn * 0.42, k: sn * 0.5, bone: H, fur: 0.016, flow: down });
    for (const q of [-1, 1]) cones.push({ a: add(m1, [q * sn * 0.6, -sn * 0.2, -sn * 0.5]), b: add(m0, [q * sn * 0.95, -sn * 1.05, sn * 0.2]), ra: sn * 0.55, rb: sn * 0.5, k: sn * 0.4, bone: H, fur: 0.016, flow: [q * 0.5, -1, -0.3] });
  }
  // uši
  for (const q of [-1, 1]) {
    const e = s.ear, base = add(skull, [q * hr * 0.66, hr * 0.55, hr * 0.02]);
    const thick = Math.max(0.0035, e * 0.055), kk = hr * 0.16, fur = short;
    if (s.ears === 'drop') {
      const top = add(skull, [q * hr * 0.88, hr * 0.42, hr * 0.12]), bk = add(top, [q * 0.004, -e * 0.12, -e * 0.42]);
      const tip = add(top, [q * e * 0.2, -e * 0.95, -e * 0.02]), low = add(bk, [q * e * 0.2, -e * 0.62, -e * 0.02]);
      sheets.push({ t: [top, bk, tip], r: thick * 1.3, k: kk, bone: H, fur: short * 1.4, flow: down }, { t: [bk, low, tip], r: thick * 1.3, k: kk, bone: H, fur: short * 1.4, flow: down });
    } else {
      const inn = add(base, [-q * hr * 0.42, hr * 0.1, hr * 0.22]), out = add(base, [q * hr * 0.36, -hr * 0.42, hr * 0.12]), rear = add(base, [q * hr * 0.02, -hr * 0.1, -hr * 0.34]);
      const tip = add(base, [q * e * 0.1, e * (s.ears === 'tip' ? 0.62 : 0.9), e * 0.04]);
      // boltec je korýtko otevřené dopředu: dvě plochy spojené vzadu
      sheets.push({ t: [inn, rear, tip], r: thick, k: kk, bone: H, fur, flow: [0, 1, 0] }, { t: [out, rear, tip], r: thick, k: kk, bone: H, fur, flow: [0, 1, 0] });
      if (s.ears === 'tip') sheets.push({ t: [add(tip, [-q * e * 0.16, -e * 0.03, 0]), add(tip, [q * e * 0.16, -e * 0.05, -e * 0.02]), add(tip, [q * e * 0.1, -e * 0.4, e * 0.24])], r: thick * 1.15, k: kk * 0.7, bone: H, fur: short * 1.5, flow: down });
    }
  }
  // končetiny: délky podle výšky, tloušťka podle hrudníku
  const leg = (0.45 * R + 0.02 * s.h) * 0.42 * s.leg, w = s.wide / 2, py = s.paw * 0.62, pw = s.paw;
  for (const q of [-1, 1]) for (const front of [true, false]) {
    const at = (x: number, y: number, z: number): V3 => [q * x, y, z], n = `${front ? 'f' : 'h'}${q < 0 ? 'l' : 'r'}` as const;
    const up = B(`${n}Upper`), lo = B(`${n}Lower`), me = B(`${n}Meta`), paw = B(`${n}Paw`), x = w * (front ? 0.66 : 0.7);
    let j: V3[];
    if (front) {
      const elbow = Math.min(cy - R * 0.62, s.h * 0.52);
      j = [at(w * 0.62, cy - R * 0.12, zf + R * 0.62), at(x, elbow, zf + R * 0.12), at(x * 0.98, s.h * 0.17, zf + R * 0.2), at(x * 0.98, py * 1.25, zf + R * 0.27)];
      cones.push({ a: at(w * 0.42, cy + R * 0.66, zf + R * 0.05), b: j[0], ra: R * 0.26, rb: R * 0.36, sx: 0.7, k: R * 0.35, bone: up, fur: s.fur, flow: down });
      cones.push({ a: j[0], b: j[1], ra: R * 0.36, rb: leg * 1.25, sx: 0.8, k: R * 0.3, bone: up, fur: s.fur * 0.8, flow: down });
      cones.push({ a: j[1], b: j[2], ra: leg * 1.12, rb: leg * 0.72, k: leg * 0.9, bone: lo, fur: s.beard ? s.fur * 0.7 : short, flow: down });
      cones.push({ a: j[2], b: j[3], ra: leg * 0.76, rb: leg * 0.72, k: leg * 0.4, bone: me, fur: s.beard ? s.fur * 0.6 : short, flow: down });
      if (s.feather) sheets.push({ t: [add(j[1], [0, 0.01, -leg * 0.7]), add(j[1], [0, -(j[1][1] - j[2][1]) * 0.35, -leg * 0.6 - s.feather]), add(j[2], [0, 0.02, -leg * 0.55])], r: 0.005, k: leg * 0.5, bone: lo, fur: s.fur * 0.8, flow: [0, -1, -0.5] });
    } else {
      const span = hy * s.bent;
      j = [at(w * 0.55, hy + belly * 0.1, zh + belly * 0.05), at(x * 1.08, s.h * 0.49, zh + span * 0.13), at(x, s.h * 0.27, zh - span * 0.235), at(x, py * 1.3, zh - span * 0.2)];
      cones.push({ a: j[0], b: j[1], ra: belly * 0.78, rb: leg * 1.35, sx: 0.62, k: R * 0.35, bone: up, fur: s.fur, flow: down });
      cones.push({ a: add(j[0], [0, -belly * 0.2, -belly * 0.4]), b: mix(j[1], j[2], 0.38), ra: belly * 0.58, rb: leg * 0.95, sx: 0.62, k: R * 0.4, bone: up, fur: s.fur * 1.2, flow: down });
      cones.push({ a: j[1], b: j[2], ra: leg * 1.3, rb: leg * 0.62, k: leg * 0.9, bone: lo, fur: s.beard ? s.fur * 0.7 : short * 1.4, flow: down });
      cones.push({ a: j[2], b: j[3], ra: leg * 0.7, rb: leg * 0.68, k: leg * 0.35, bone: me, fur: s.beard ? s.fur * 0.6 : short, flow: down });
      if (s.feather) sheets.push({ t: [add(hip, [q * w * 0.45, -belly * 0.3, -belly * 0.85]), mix(j[1], j[2], 0.3), add(j[2], [0, leg * 1.2, -leg * 0.35])], r: 0.011, k: leg * 1.1, bone: lo, fur: s.fur * 1.1, flow: [0, -1, -0.4] });
    }
    // tlapka: hřbet a čtyři prsty, dva střední vepředu
    const f = j[3], toe = (i: number): V3 => [f[0] + (i - 1.5) * pw * 0.42, py * 0.72, f[2] + pw * (i === 1 || i === 2 ? 1.12 : 0.82)];
    cones.push({ a: [f[0], py * 1.05, f[2] - pw * 0.1], b: [f[0], py * 0.95, f[2] + pw * 0.62], ra: pw * 0.62, rb: pw * 0.6, k: pw * 0.3, bone: paw, fur: short * 0.5, flow: [0, -0.5, 1] });
    for (let i = 0; i < 4; i++) cones.push({ a: add(toe(i), [0, py * 0.2, -pw * 0.4]), b: toe(i), ra: pw * 0.3, rb: pw * 0.27, k: pw * 0.1, bone: paw, fur: 0, flow: [0, -0.5, 1] });
    [up, lo, me, paw].forEach((b, i) => { bones[b] = j[i]; });
  }
  // ocas
  const t0 = add(hip, [0, belly * 0.55, -s.len * 0.085 - belly * 0.55]), t1 = add(t0, s.tail[0]), t2 = add(t1, s.tail[1]);
  // plynulý oblouk: kvadratická křivka, první polovina patří první kosti
  const mid = add(t1, mix(t0, t2, 0.5), -1), ctl = add(t1, mid, 1), curve = (t: number): V3 => mix(mix(t0, ctl, t), mix(ctl, t2, t), t), tr = (t: number) => s.tailR * 1.1 + (s.tailEnd - s.tailR * 1.1) * t;
  cones.push({ a: add(t0, [0, -s.tailR * 0.5, belly * 0.4]), b: t0, ra: s.tailR * 1.3, rb: tr(0), k: s.tailR * 1.4, bone: B('tailA'), fur: s.fur, flow: s.tail[0] });
  for (let i = 0; i < 6; i++) {
    const a = curve(i / 6), b = curve((i + 1) / 6);
    cones.push({ a, b, ra: tr(i / 6), rb: tr((i + 1) / 6), k: s.tailR * 0.5, bone: B(i < 3 ? 'tailA' : 'tailB'), fur: s.fur * (s.plume ? 1.3 : 0.7), flow: add(b, a, -1) });
    if (s.plume) {
      const d = add(b, a, -1), l = Math.hypot(d[1], d[2]), g: V3 = [0, d[2] / l, -d[1] / l], out = (t: number) => Math.sin(Math.PI * Math.min(1, t * 0.8 + 0.12)) * s.plume!;
      const lo = add(a, g, out(i / 6)), hi = add(b, g, out((i + 1) / 6));
      sheets.push({ t: [a, b, lo], r: 0.007, k: s.tailR * 0.7, bone: B(i < 3 ? 'tailA' : 'tailB'), fur: s.fur * 1.3, flow: add(d, g, l) }, { t: [b, hi, lo], r: 0.007, k: s.tailR * 0.7, bone: B(i < 3 ? 'tailA' : 'tailB'), fur: s.fur * 1.3, flow: add(d, g, l) });
    }
  }
  bones[B('chest')] = chest; bones[B('pelvis')] = hip; bones[B('neck')] = nb; bones[H] = nt; bones[B('tailA')] = t0; bones[B('tailB')] = t1;
  return {
    cones, sheets, bones,
    eye: { at: add(brow, [hr * 0.46, hr * 0.14, hr * 0.56]), r: hr * 0.165 },
    nose: { at: add(m1, [0, sn * 0.36, sn * 0.62]), r: [sn * 0.5, sn * 0.38, sn * 0.34] },
    collar: { at: add(nb, nd, s.neck * 0.66), dir: nd, r: [s.neckR * 1.13 * 0.84 + s.fur * 0.35, s.neckR * 1.13 + s.fur * 0.35, 0] },
    size: { deep: R + s.fur * 0.5, wide: w + s.fur * 0.5, belly: belly + s.fur * 0.5, head: hr, snout: sn, neck: s.neckR + s.fur * 0.5, leg, ear: s.ear, drop: s.ears === 'drop', tailR: s.tailR + s.fur * 0.6, tail: t2 },
  };
}
