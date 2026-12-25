// Portikus Richtrova domu na Malém náměstí čp. 459 (Johann Ludwig Kranner, 1798, dílo je volné): čtyři žlábkované iónské sloupy,
// kladí s festony a reliéfem, balkon s mříží a dva pilířky s postavami. Reliéf a postavy jsou zjednodušené.
// Rozměry jsou odhad podle fotografií a obrysu pilířů v OSM, nejde o zaměření.
import { Color } from 'three';
import { portalParts, type P, type PortalMesh, type PortalPart } from './portalParts';

/** pilíře portiku v OSM: celý model se kreslí za první, druhý se vynechá */
export const RICHTER_PORTICO: readonly number[] = [479303837, 479303855];

/** střed portiku pro výběr podle vzdálenosti */
export const RICHTER_CENTRE = { x: -108.6, z: 118.2, y: 3 };

const A = [-105.9, 117.3], B = [-111.3, 119.2];
const STONE = new Color('#968c7e'), LIGHT = new Color('#a69c8e'), FIELD = new Color('#877d6f'), IRON = new Color('#3d4a42');
/** svislé členění: pata a hlavice sloupů, vlys, římsa, podlaha balkonu, madlo */
const PLINTH = 0.32, NECK = 2.98, HEAD = 3.3, FRIEZE = 3.5, DENTIL = 3.92, CORNICE = 4.02, SLAB = 4.32, RAIL = 5.26;
/** osy sloupů, jejich vzdálenost od líce, hloubka kladí a balkonu */
const COLUMNS = [1.62, 2.4], OUT = 0.82, DEEP = 1.1, BALCONY = 1.42;
/** volný oblouk v kamenném poli mezi sloupy, vede jím skutečný průchod domem */
const R = 1.25, SPRING = 1.9, FACE = 0.38, BACK = 0.02, GRILLE = 0.24;
const SIDE = COLUMNS[1] + 0.3;

/** Leží bod v portiku nebo těsně u něj? Vývěsky, markýzy a uliční tabule sousedních polí tam nepatří. */
export function atRichterPortico(x: number, z: number): boolean {
  const dx = B[0] - A[0], dz = B[1] - A[1], len = Math.hypot(dx, dz), px = x - (A[0] + B[0]) / 2, pz = z - (A[1] + B[1]) / 2;
  const d = (dx * pz - dz * px) / len;
  return Math.abs(dx * px + dz * pz) / len < SIDE + 0.45 && d > -0.5 && d < BALCONY + 0.1;
}

export function addRichterPortico(gb: PortalMesh, base: number, part: PortalPart): void {
  const { surface, quad, box, lathe, block, shaft, flat, intrados } = portalParts(gb, base, A, B);
  const side = SIDE;
  const ARC = 14, arc = (k: number, r = R): [number, number] => [-r * Math.cos(k / ARC * Math.PI), SPRING + r * Math.sin(k / ARC * Math.PI)];

  const wide = side + 0.34, post = side - 0.12, lip = BALCONY - 0.08;
  if (part === 'far') {
    gb.setColor(STONE); surface('plain');
    // podhled začíná přesně na hraně zubořezu, jinak je nad zuby vidět štěrbina
    quad([-side - 0.06, CORNICE, DEEP + 0.03], [side + 0.06, CORNICE, DEEP + 0.03], [wide, SLAB - 0.1, BALCONY], [-wide, SLAB - 0.1, BALCONY], [0, -1, 1]);
    for (const f of [-1, 1]) quad([f * (side + 0.06), CORNICE, 0], [f * (side + 0.06), CORNICE, DEEP + 0.03], [f * wide, SLAB - 0.1, BALCONY], [f * wide, SLAB - 0.1, 0], [f, -1, 0]);
    gb.setColor(LIGHT); surface('plain');
    for (const f of [-1, 1]) {
      for (const c of COLUMNS) flat(f * c - 0.32, f * c + 0.32, HEAD - 0.2, HEAD, OUT + 0.29);
      flat(f * post - 0.09, f * post + 0.09, SLAB + 0.08, SLAB + 0.8, lip + 0.08);
    }
    flat(-0.74, 0.74, FRIEZE - 0.1, DENTIL + 0.04, DEEP + 0.07);
    for (const [a, b] of [[6, 8], [2, 3], [4, 5], [9, 10], [11, 12]]) {
      const d = FACE + 0.04, [s0, y0] = arc(a), [s1, y1] = arc(b), [t0, z0] = arc(a, R + 0.42), [t1, z1] = arc(b, R + 0.42);
      quad([s0, y0, d], [s1, y1, d], [t1, z1, d], [t0, z0, d], [0, 0, 1]);
    }
    // z husté mříže zbude několik širších prutů se stejným krytím
    gb.setColor(IRON); surface();
    const d = lip - 0.21, end = post - 0.23;
    flat(-end, end, RAIL - 0.05, RAIL, d); flat(-end, end, SLAB + 0.08, SLAB + 0.11, d);
    for (let i = 0; i < 9; i++) { const s = (i - 4) * end / 4.5; flat(s - 0.027, s + 0.027, SLAB, RAIL - 0.05, d); }
    flat(-R, R, SPRING - 0.04, SPRING + 0.04, GRILLE);
    for (let k = 1; k < 7; k++) {
      const t = k / 7 * Math.PI, w = 0.028, p = (r: number, o: number): P => [-r * Math.cos(t) + o * Math.sin(t) * w, SPRING + r * Math.sin(t) + o * Math.cos(t) * w, GRILLE];
      quad(p(0.22, -1), p(0.22, 1), p(R, 1), p(R, -1), [0, 0, 1]);
    }
    return;
  }
  if (part === 'body') {
    gb.setColor(FIELD); surface('ashlar');
    for (const f of [-1, 1]) {
      flat(Math.min(f * R, f * side), Math.max(f * R, f * side), -0.6, HEAD, FACE);
      quad([f * R, -0.6, BACK], [f * R, -0.6, FACE], [f * R, SPRING, FACE], [f * R, SPRING, BACK], [-f, 0, 0]);
      quad([f * side, -0.6, 0], [f * side, -0.6, FACE], [f * side, HEAD, FACE], [f * side, HEAD, 0], [f, 0, 0]);
    }
    for (let k = 0; k < ARC; k++) { const [s0, y0] = arc(k), [s1, y1] = arc(k + 1); quad([s0, y0, FACE], [s1, y1, FACE], [s1, HEAD, FACE], [s0, HEAD, FACE], [0, 0, 1]); }
    intrados(R, SPRING, BACK, FACE);
    // hmota sloupů, kladí a balkonu uvnitř podrobných tvarů
    gb.setColor(STONE); surface('plain');
    for (const f of [-1, 1]) {
      for (const c of COLUMNS) { block(f * c - 0.32, f * c + 0.32, -0.6, PLINTH - 0.15, OUT - 0.32, OUT + 0.32, false); shaft(f * c, OUT, PLINTH - 0.15, HEAD, 0.235, 0.2); }
      block(f * post - 0.22, f * post + 0.22, SLAB, RAIL + 0.07, lip - 0.41, lip - 0.01);
    }
    block(-side + 0.05, side - 0.05, HEAD + 0.01, CORNICE, 0, DEEP - 0.05, false);
    block(-wide, wide, SLAB - 0.09, SLAB - 0.01, 0, BALCONY);
    return;
  }

  // rub kamenného pole viditelný z průchodu, vnitřek oblouku a mříž v záklenku
  gb.setColor(FIELD); surface('ashlar');
  for (const f of [-1, 1]) {
    quad([f * R, -0.6, BACK], [f * side, -0.6, BACK], [f * side, HEAD, BACK], [f * R, HEAD, BACK], [0, 0, -1]);
  }
  for (let k = 0; k < ARC; k++) {
    const [s0, y0] = arc(k), [s1, y1] = arc(k + 1);
    gb.setColor(FIELD); surface('plain');
    quad([s0, y0, BACK], [s1, y1, BACK], [s1, y1, FACE], [s0, y0, FACE], [-(s0 + s1), 2 * SPRING - y0 - y1, 0]);
    quad([s0, y0, BACK], [s1, y1, BACK], [s1, HEAD, BACK], [s0, HEAD, BACK], [0, 0, -1]);
  }
  gb.setColor(LIGHT); surface('plain');
  for (const [a, b] of [[6, 8], [2, 3], [4, 5], [9, 10], [11, 12]]) { // klenáky
    const d = FACE + 0.04, [s0, y0] = arc(a), [s1, y1] = arc(b), [t0, z0] = arc(a, R + 0.42), [t1, z1] = arc(b, R + 0.42);
    quad([s0, y0, d], [s1, y1, d], [t1, z1, d], [t0, z0, d], [0, 0, 1]);
  }
  gb.setColor(IRON); surface();
  box(-R, R, SPRING - 0.04, SPRING + 0.04, GRILLE - 0.03, GRILLE + 0.02);
  quad([-R, SPRING - 0.04, GRILLE - 0.03], [R, SPRING - 0.04, GRILLE - 0.03], [R, SPRING + 0.04, GRILLE - 0.03], [-R, SPRING + 0.04, GRILLE - 0.03], [0, 0, -1]);
  for (let k = 1; k < ARC; k++) {
    const t = k / ARC * Math.PI, w = 0.014, c = Math.cos(t), y = Math.sin(t);
    const p = (r: number, o: number): P => [-r * c + o * y * w, SPRING + r * y + o * c * w, GRILLE];
    for (const o of [-1, 1]) quad(p(0.22, -1), p(0.22, 1), p(R, 1), p(R, -1), [0, 0, o]);
  }
  for (const r of [0.24, 0.7]) for (let k = 0; k < ARC; k++) {
    const [s0, y0] = arc(k, r), [s1, y1] = arc(k + 1, r), [t0, z0] = arc(k, r + 0.035), [t1, z1] = arc(k + 1, r + 0.035), d = GRILLE;
    for (const o of [-1, 1]) quad([s0, y0, d + o * 0.005], [s1, y1, d + o * 0.005], [t1, z1, d + o * 0.005], [t0, z0, d + o * 0.005], [0, 0, o]);
  }

  // sloupy: hranolová pata, žlábkovaný dřík a iónská hlavice s volutami
  const flutes = 20;
  for (const f of [-1, 1]) for (const c of COLUMNS) {
    const s = f * c;
    gb.setColor(STONE); surface('plain');
    box(s - 0.33, s + 0.33, -0.6, PLINTH - 0.14, OUT - 0.33, OUT + 0.33, false);
    lathe(s, OUT, [[0.32, PLINTH - 0.14], [0.32, PLINTH - 0.04], [0.27, PLINTH], [0.265, PLINTH + 0.06]], 10);
    for (let i = 0; i < flutes; i++) {
      const p = (k: number, y: number, r: number): P => { const t = k / flutes * Math.PI * 2, q = k % 2 ? r * 0.92 : r; return [s + q * Math.cos(t), y, OUT + q * Math.sin(t)]; };
      const m = (i + 0.5) / flutes * Math.PI * 2;
      quad(p(i, PLINTH + 0.04, 0.26), p(i + 1, PLINTH + 0.04, 0.26), p(i + 1, NECK, 0.222), p(i, NECK, 0.222), [Math.cos(m), 0, Math.sin(m)]);
    }
    gb.setColor(LIGHT); surface('plain');
    lathe(s, OUT, [[0.225, NECK - 0.02], [0.25, NECK + 0.03], [0.25, NECK + 0.08], [0.29, NECK + 0.16]], 10);
    box(s - 0.32, s + 0.32, HEAD - 0.07, HEAD, OUT - 0.29, OUT + 0.29);
    box(s - 0.24, s + 0.24, HEAD - 0.16, HEAD - 0.07, OUT - 0.25, OUT + 0.25, false);
    for (const v of [-1, 1]) for (let i = 0; i < 8; i++) { // váleček voluty
      const p = (k: number, d: number, r = 0.115): P => [s + v * 0.255 + r * Math.cos(k / 4 * Math.PI), HEAD - 0.19 + r * Math.sin(k / 4 * Math.PI), d], m = (i + 0.5) / 4 * Math.PI;
      quad(p(i, OUT - 0.27), p(i + 1, OUT - 0.27), p(i + 1, OUT + 0.27), p(i, OUT + 0.27), [Math.cos(m), Math.sin(m), 0]);
      quad(p(0, OUT + 0.27, 0), p(i, OUT + 0.27), p(i + 1, OUT + 0.27), p(i + 1, OUT + 0.27), [0, 0, 1]);
      quad(p(0, OUT + 0.3, 0), p(i, OUT + 0.28, 0.045), p(i + 1, OUT + 0.28, 0.045), p(i + 1, OUT + 0.28, 0.045), [0, 0, 1]);
    }
  }

  // kladí: architráv, vlys, zubořez a vyložená římsa s podlahou balkonu
  gb.setColor(STONE); surface('plain');
  box(-side, side, HEAD, FRIEZE - 0.05, 0, DEEP); box(-side - 0.04, side + 0.04, FRIEZE - 0.05, FRIEZE, 0, DEEP + 0.04);
  box(-side + 0.02, side - 0.02, FRIEZE, DENTIL, 0, DEEP - 0.02, false);
  box(-side - 0.06, side + 0.06, DENTIL, CORNICE, 0, DEEP + 0.03);
  // podhled začíná přesně na hraně zubořezu, jinak je nad zuby vidět štěrbina
  quad([-side - 0.06, CORNICE, DEEP + 0.03], [side + 0.06, CORNICE, DEEP + 0.03], [wide, SLAB - 0.1, BALCONY], [-wide, SLAB - 0.1, BALCONY], [0, -1, 1]);
  for (const f of [-1, 1]) quad([f * (side + 0.06), CORNICE, 0], [f * (side + 0.06), CORNICE, DEEP + 0.03], [f * wide, SLAB - 0.1, BALCONY], [f * wide, SLAB - 0.1, 0], [f, -1, 0]);
  box(-wide - 0.03, wide + 0.03, SLAB - 0.1, SLAB, 0, BALCONY + 0.03);
  gb.setColor(LIGHT); surface('plain');
  for (let i = 0; i < 32; i++) { const s = -side + 0.03 + (i + 0.5) * (2 * side - 0.06) / 32; box(s - 0.045, s + 0.045, DENTIL + 0.01, DENTIL + 0.08, DEEP + 0.03, DEEP + 0.075, false); }
  // festony mezi vázami po stranách reliéfu
  const front = DEEP - 0.02;
  for (const f of [-1, 1]) {
    const vases = [0.95, 1.7, 2.45];
    for (const c of vases) lathe(f * c, front, [[0.02, FRIEZE + 0.04], [0.05, FRIEZE + 0.1], [0.085, FRIEZE + 0.24], [0.06, FRIEZE + 0.3], [0.08, FRIEZE + 0.35], [0, FRIEZE + 0.36]], 6);
    for (let v = 0; v < 2; v++) for (let k = 0; k < 6; k++) {
      const p = (q: number, o: number): P => { const t = q / 6; return [f * (vases[v] + 0.08 + 0.59 * t), FRIEZE + 0.3 - 0.17 * Math.sin(t * Math.PI) + o * 0.045, front + 0.012 + (o ? 0 : 0.05)]; };
      quad(p(k, 0), p(k + 1, 0), p(k + 1, 1), p(k, 1), [0, 0.5, 1]); quad(p(k, -1), p(k + 1, -1), p(k + 1, 0), p(k, 0), [0, -0.5, 1]);
    }
  }
  // reliéf v rámu: ležící postavy jen naznačené oblými tvary
  box(-0.74, 0.74, FRIEZE - 0.1, DENTIL + 0.04, DEEP - 0.05, DEEP + 0.07);
  gb.setColor(FIELD); surface('plain');
  quad([-0.67, FRIEZE - 0.04, DEEP + 0.075], [0.67, FRIEZE - 0.04, DEEP + 0.075], [0.67, DENTIL - 0.02, DEEP + 0.075], [-0.67, DENTIL - 0.02, DEEP + 0.075], [0, 0, 1]);
  gb.setColor(LIGHT); surface('plain');
  const blob = (s: number, y: number, a: number, h: number, tilt: number) => { // plochý hrbol natočený v ploše reliéfu
    const p = (k: number, q: number, d: number): P => { const x = a * q * Math.cos(k / 4 * Math.PI), z = h * q * Math.sin(k / 4 * Math.PI); return [s + x * Math.cos(tilt) - z * Math.sin(tilt), y + x * Math.sin(tilt) + z * Math.cos(tilt), DEEP + 0.076 + d]; };
    for (let k = 0; k < 8; k++) { const m = (k + 0.5) / 4 * Math.PI; quad(p(k, 1, 0), p(k + 1, 1, 0), p(k + 1, 0.5, 0.045), p(k, 0.5, 0.045), [Math.cos(m + tilt), Math.sin(m + tilt), 1]); quad(p(0, 0, 0.055), p(k, 0.5, 0.045), p(k + 1, 0.5, 0.045), p(k + 1, 0.5, 0.045), [0, 0, 1]); }
  };
  for (const f of [-1, 1]) {
    blob(f * 0.14, FRIEZE + 0.3, 0.05, 0.06, 0); blob(f * 0.17, FRIEZE + 0.17, 0.08, 0.13, f * 0.35); blob(f * 0.34, FRIEZE + 0.06, 0.2, 0.06, f * -0.2);
    blob(f * 0.46, FRIEZE + 0.27, 0.045, 0.055, 0); blob(f * 0.49, FRIEZE + 0.15, 0.07, 0.12, f * -0.4);
  }

  // balkon: pilířky s postavami ve výklenku a kovaná mříž
  for (const f of [-1, 1]) {
    const s = f * post;
    gb.setColor(STONE); surface('plain');
    box(s - 0.23, s + 0.23, SLAB, RAIL, lip - 0.42, lip, false); box(s - 0.27, s + 0.27, RAIL, RAIL + 0.08, lip - 0.46, lip + 0.04);
    gb.setColor(FIELD); surface('plain');
    quad([s - 0.15, SLAB + 0.08, lip + 0.006], [s + 0.15, SLAB + 0.08, lip + 0.006], [s + 0.15, RAIL - 0.12, lip + 0.006], [s - 0.15, RAIL - 0.12, lip + 0.006], [0, 0, 1]);
    gb.setColor(LIGHT); surface('plain');
    lathe(s, lip, [[0.11, SLAB + 0.08], [0.09, SLAB + 0.3], [0.1, SLAB + 0.44], [0.07, SLAB + 0.52], [0.11, SLAB + 0.64], [0.035, SLAB + 0.69], [0.055, SLAB + 0.75], [0.05, SLAB + 0.8], [0, SLAB + 0.83]], 8);
    gb.setColor(IRON); surface();
    box(s - 0.015, s + 0.015, RAIL - 0.05, RAIL, 0, lip - 0.42); box(s - 0.015, s + 0.015, SLAB + 0.08, SLAB + 0.11, 0, lip - 0.42);
    for (let i = 1; i < 6; i++) { const d = i * (lip - 0.42) / 6; box(s - 0.009, s + 0.009, SLAB, RAIL - 0.05, d - 0.009, d + 0.009, false); }
  }
  const d0 = lip - 0.24, d1 = d0 + 0.03, end = post - 0.23;
  gb.setColor(IRON); surface();
  box(-end, end, RAIL - 0.05, RAIL, d0 - 0.01, d1 + 0.01); box(-end, end, SLAB + 0.08, SLAB + 0.11, d0, d1); box(-end, end, RAIL - 0.19, RAIL - 0.17, d0, d1);
  const bars = 28;
  for (let i = 0; i < bars; i++) { const s = -end + (i + 0.5) * 2 * end / bars; if (Math.abs(s) > 0.27) box(s - 0.009, s + 0.009, SLAB, RAIL - 0.05, d0 + 0.006, d1 - 0.006, false); }
  for (let k = 0; k < 16; k++) { // kruh uprostřed mříže
    const p = (q: number, r: number, d: number): P => [r * Math.cos(q / 8 * Math.PI), (SLAB + RAIL) / 2 - 0.03 + r * Math.sin(q / 8 * Math.PI), d];
    for (const [d, o] of [[d1, 1], [d0, -1]]) quad(p(k, 0.25, d), p(k + 1, 0.25, d), p(k + 1, 0.29, d), p(k, 0.29, d), [0, 0, o]);
  }
}
