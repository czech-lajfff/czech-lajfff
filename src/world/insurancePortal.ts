// Portál bývalé pojišťovny na Staroměstském náměstí čp. 932 (Osvald Polívka, 1899–1901, dílo je volné): hnědý kámen, velký oblouk
// s mříží, po stranách užší vstupy s nikami, toskánské sloupy, balkon se zlacenými výplněmi, kartuš a dvě sošky.
// Rozměry jsou odhad podle fotografie průčelí a obrysu v OSM, nejde o zaměření.
import { Color } from 'three';
import { portalParts, type P, type PortalMesh, type PortalPart } from './portalParts';

export const INSURANCE_PORTAL = 479284828;
/** střed portálu pro výběr podle vzdálenosti */
export const INSURANCE_CENTRE = { x: -12.7, z: -80.7, y: 3 };
/** konce portálu na líci domu; čelo míří do náměstí */
const A = [-17.1, -77.1], B = [-8.25, -84.27];
const STONE = new Color('#8d7355'), LIGHT = new Color('#a58a68'), GOLD = new Color('#b7913c'), IRON = new Color('#35443c'), DARK = new Color('#1d1c1a'), BRONZE = new Color('#5d5347');
/** zlacená mříž balkonu z dálky splyne s kamenem za ní */
const GILT = GOLD.clone().lerp(STONE, 0.65), NICHE = DARK.clone().lerp(BRONZE, 0.4);
/** svislé členění: pata a hlavice sloupů, spodek a vršek kladí, madlo balkonu */
const PLINTH = 0.95, SPRING = 2.75, COLUMN = 3.95, SLAB = 4.6, RAIL = 5.5;
/** poloměr oblouku, osa a šířka bočního vstupu, hloubka zdiva a balkonu */
const R = 1.72, SIDE = 4.05, DOOR = 0.62, WALL = 0.75, DEEP = 1.55;
const COLUMNS = [2.2, 2.95, 5.2];

export function addInsurancePortal(gb: PortalMesh, base: number, part: PortalPart): void {
  const { half, surface, quad, box, lathe, block, shaft, flat, intrados } = portalParts(gb, base, A, B);
  const ARC = 12, arc = (k: number, r = R): [number, number] => [-r * Math.cos(k / ARC * Math.PI), SPRING + r * Math.sin(k / ARC * Math.PI)];
  const mid = (WALL + DEEP) / 2 + 0.1, posts = [1.95, 2.95, half - 0.22];
  const head = COLUMN, inner = SIDE - DOOR, outer = SIDE + DOOR, doorTop = 2.55;

  if (part === 'far') {
    for (const f of [-1, 1]) {
      const span = (a: number, b: number, y0: number, y1: number, d: number) => flat(Math.min(f * a, f * b), Math.max(f * a, f * b), y0, y1, d);
      gb.setColor(GILT); surface(); span(1.8, half, SLAB + 0.14, RAIL - 0.12, DEEP - 0.09);
      gb.setColor(STONE); surface('plain'); span(1.8, half, SLAB - 0.04, RAIL, DEEP - 0.1);
      quad([f * half, SLAB - 0.04, 0], [f * half, SLAB - 0.04, DEEP - 0.1], [f * half, RAIL, DEEP - 0.1], [f * half, RAIL, 0], [f, 0, 0]);
      quad([f * 1.85, COLUMN, 0], [f * 1.85, COLUMN, DEEP - 0.1], [f * 1.85, RAIL, DEEP - 0.1], [f * 1.85, RAIL, 0], [-f, 0, 0]);
      for (const c of posts) span(c - 0.2, c + 0.2, SLAB, RAIL + 0.06, DEEP - 0.04);
      gb.setColor(BRONZE); surface();
      const x = f * 2.95, z = DEEP - 0.23; // soška
      for (const o of [-1, 1]) quad([x + o * 0.17, RAIL + 0.06, z - 0.05], [x, RAIL + 0.06, z + 0.19], [x, RAIL + 1.34, z + 0.1], [x + o * 0.15, RAIL + 1.02, z - 0.05], [o, 0, 1]);
      gb.setColor(NICHE); surface(); quad([f * SIDE, 2.86, WALL + 0.015], [f * SIDE + 0.42, 3.28, WALL + 0.015], [f * SIDE, 3.7, WALL + 0.015], [f * SIDE - 0.42, 3.28, WALL + 0.015], [0, 0, 1]);
      gb.setColor(LIGHT); surface('plain');
      const t = (q: number): [number, number] => [f * (1.95 - 1.45 * q), SLAB + 0.45 + 0.95 * Math.sin(q * Math.PI / 2)], d = WALL + 0.42;
      for (let k = 0; k < 2; k++) { const [s0, y0] = t(k / 2), [s1, y1] = t((k + 1) / 2); quad([s0, y0 - 0.24, d], [s1, y1 - 0.24, d], [s1, y1, d], [s0, y0, d], [0, 0, 1]); quad([s0, y0, 0], [s1, y1, 0], [s1, y1, d], [s0, y0, d], [f * 0.3, 1, 0]); }
      quad([f * 0.5, SLAB + 0.5, 0], [f * 0.5, SLAB + 0.5, WALL + 0.1], [f * 0.5, SLAB + 1.35, WALL + 0.1], [f * 0.5, SLAB + 1.35, 0], [f, 0, 0]);
    }
    for (let k = 0; k < 6; k++) { // archivolta
      const [a0, b0] = arc(k * 2), [a1, b1] = arc(k * 2 + 2), [c0, e0] = arc(k * 2, R + 0.28), [c1, e1] = arc(k * 2 + 2, R + 0.28), d = WALL + 0.12;
      quad([a0, b0, d], [a1, b1, d], [c1, e1, d], [c0, e0, d], [0, 0, 1]);
    }
    flat(-0.5, 0.5, SLAB + 0.5, SLAB + 1.35, WALL + 0.1);
    gb.setColor(GOLD); surface();
    quad([0, SLAB + 0.14, WALL + 0.3], [0.36, SLAB + 0.62, WALL + 0.3], [0, SLAB + 1.1, WALL + 0.3], [-0.36, SLAB + 0.62, WALL + 0.3], [0, 0, 1]);
    return;
  }
  if (part === 'body') {
    // zdivo: ostění bočních vstupů, nadpraží a cviklky kolem oblouku
    gb.setColor(STONE); surface('ashlar');
    for (const f of [-1, 1]) {
      const face = (s0: number, s1: number, y0: number, y1: number) => quad([f * s0, y0, WALL], [f * s1, y0, WALL], [f * s1, y1, WALL], [f * s0, y1, WALL], [0, 0, 1]);
      face(R, inner, -0.6, head); face(outer, half, -0.6, head); face(inner, outer, doorTop, head);
      quad([f * half, -0.6, 0], [f * half, -0.6, WALL], [f * half, head, WALL], [f * half, head, 0], [f, 0, 0]);
      for (const [s, o] of [[inner, 1], [outer, -1]]) quad([f * s, -0.6, 0.06], [f * s, -0.6, WALL], [f * s, doorTop, WALL], [f * s, doorTop, 0.06], [f * o, 0, 0]);
      quad([f * R, -0.6, 0.06], [f * R, -0.6, WALL], [f * R, SPRING, WALL], [f * R, SPRING, 0.06], [-f, 0, 0]);
    }
    for (let k = 0; k < ARC; k++) {
      const [s0, y0] = arc(k), [s1, y1] = arc(k + 1), top = SLAB + 0.35;
      quad([s0, y0, WALL], [s1, y1, WALL], [s1, top, WALL], [s0, top, WALL], [0, 0, 1]);
    }
    intrados(R, SPRING, 0.06, WALL);
    // průhledy do tmavého průjezdu, okraje otvorů tvoří zdivo před nimi
    gb.setColor(DARK); surface();
    flat(-R, R, -0.6, SPRING + R, 0.06); flat(-outer, -inner, -0.6, doorTop, 0.06); flat(inner, outer, -0.6, doorTop, 0.06);
    // hmota sloupů, kladí, balkonu a sošek uvnitř podrobných tvarů
    gb.setColor(LIGHT); surface('plain');
    for (const f of [-1, 1]) {
      for (const c of COLUMNS) {
        block(f * c - 0.31, f * c + 0.31, -0.6, PLINTH, WALL, mid + 0.33, false);
        shaft(f * c, mid, PLINTH, COLUMN, 0.215, 0.18);
      }
      const s = f * (half - 0.03), i = f * 1.88;
      for (const [y0, y1, d] of [[COLUMN, SLAB - 0.18, DEEP - 0.13], [SLAB - 0.18, SLAB - 0.03, DEEP + 0.03]]) {
        flat(Math.min(s, i), Math.max(s, i), y0, y1, d);
        quad([s, y0, 0], [s, y0, d], [s, y1, d], [s, y1, 0], [f, 0, 0]);
      }
      quad([i, SLAB - 0.03, 0], [s, SLAB - 0.03, 0], [s, SLAB - 0.03, DEEP + 0.03], [i, SLAB - 0.03, DEEP + 0.03], [0, 1, 0]);
    }
    flat(-1.82, 1.82, SLAB + 0.37, SLAB + 0.48, WALL + 0.22);
    gb.setColor(BRONZE); surface();
    for (const f of [-1, 1]) {
      const s = f * 2.95, d = DEEP - 0.23, y = RAIL + 0.06;
      for (const o of [-1, 1]) quad([s + o * 0.12, y, d], [s, y, d + 0.12], [s, RAIL + 1.3, d + 0.04], [s + o * 0.08, RAIL + 1, d], [o, 0, 1]);
    }
    return;
  }

  // podrobnosti: vnitřek oblouku a vstupů
  gb.setColor(STONE); surface('plain');
  for (const f of [-1, 1]) quad([f * inner, doorTop, 0.06], [f * outer, doorTop, 0.06], [f * outer, doorTop, WALL], [f * inner, doorTop, WALL], [0, -1, 0]);
  for (let k = 0; k < ARC; k++) {
    const [s0, y0] = arc(k), [s1, y1] = arc(k + 1);
    quad([s0, y0, 0.06], [s1, y1, 0.06], [s1, y1, WALL], [s0, y0, WALL], [-(s0 + s1), 2 * SPRING - y0 - y1, 0]);
  }
  // mříže
  gb.setColor(IRON); surface();
  const bar = (s: number, y0: number, y1: number, w = 0.02) => box(s - w, s + w, y0, y1, 0.3, 0.34, false);
  for (let i = -7; i <= 7; i++) bar(i * 0.22, 0.05, 1.9 + 0.35 * Math.cos(i / 7 * Math.PI / 2), i === 0 ? 0.045 : 0.018);
  box(-R, R, 0.25, 0.31, 0.3, 0.35); box(-R, R, 1.55, 1.61, 0.3, 0.35);
  for (const f of [-1, 1]) {
    for (let i = -2; i <= 2; i++) bar(f * SIDE + i * 0.22, 0.05, 2.1 + (i ? 0 : 0.2));
    box(f * SIDE - DOOR, f * SIDE + DOOR, 0.25, 0.3, 0.3, 0.35); box(f * SIDE - DOOR, f * SIDE + DOOR, 1.7, 1.75, 0.3, 0.35);
  }

  gb.setColor(LIGHT); surface('plain');
  // archivolta s klenákem
  for (let k = 0; k < ARC; k++) {
    const [a0, b0] = arc(k), [a1, b1] = arc(k + 1), [c0, e0] = arc(k, R + 0.28), [c1, e1] = arc(k + 1, R + 0.28), d = WALL + 0.12;
    quad([a0, b0, d], [a1, b1, d], [c1, e1, d], [c0, e0, d], [0, 0, 1]);
    quad([c0, e0, WALL], [c1, e1, WALL], [c1, e1, d], [c0, e0, d], [c0 + c1, e0 + e1 - 2 * SPRING, 0]);
    quad([a0, b0, WALL], [a1, b1, WALL], [a1, b1, d], [a0, b0, d], [-(a0 + a1), 2 * SPRING - b0 - b1, 0]);
  }
  // sloupy na soklech
  for (const f of [-1, 1]) for (const c of COLUMNS) {
    const s = f * c;
    quad([s - 0.31, PLINTH, WALL], [s + 0.31, PLINTH, WALL], [s + 0.31, PLINTH, mid + 0.33], [s - 0.31, PLINTH, mid + 0.33], [0, 1, 0]);
    lathe(s, mid, [[0.29, PLINTH], [0.29, PLINTH + 0.1], [0.235, PLINTH + 0.2], [0.23, 2.2], [0.195, COLUMN - 0.28], [0.24, COLUMN - 0.2], [0.29, COLUMN - 0.12]]);
    box(s - 0.31, s + 0.31, COLUMN - 0.12, COLUMN, WALL, mid + 0.31);
  }
  // kladí a deska balkonu nad bočními poli
  for (const f of [-1, 1]) {
    const [s0, s1] = f < 0 ? [-half, -1.85] : [1.85, half];
    box(s0, s1, COLUMN, SLAB - 0.18, 0, DEEP - 0.1); box(s0 - (f < 0 ? 0.1 : 0), s1 + (f > 0 ? 0.1 : 0), SLAB - 0.18, SLAB, 0, DEEP + 0.06);
  }
  box(-1.85, 1.85, SLAB + 0.35, SLAB + 0.5, 0, WALL + 0.25);

  // zábradlí: hnědé pilířky a madlo, zlacené výplně
  gb.setColor(STONE); surface('plain');
  for (const f of [-1, 1]) {
    for (const c of posts) box(f * c - 0.2, f * c + 0.2, SLAB, RAIL + 0.06, DEEP - 0.42, DEEP - 0.04, false);
    const [s0, s1] = f < 0 ? [-half, -1.8] : [1.8, half];
    box(s0, s1, SLAB, SLAB + 0.14, DEEP - 0.34, DEEP - 0.1, false); box(s0, s1, RAIL - 0.12, RAIL, DEEP - 0.36, DEEP - 0.08);
    box(f < 0 ? -half : half - 0.12, f < 0 ? -half + 0.12 : half, SLAB, RAIL, 0, DEEP - 0.3, false);
  }
  gb.setColor(GOLD); surface();
  for (const f of [-1, 1]) for (const [a, b] of [[2.15, 2.75], [3.15, half - 0.42]]) {
    const n = Math.max(3, Math.round((b - a) / 0.17));
    for (let i = 0; i < n; i++) {
      const s = f * (a + (i + 0.5) * (b - a) / n), w = 0.045, y0 = SLAB + 0.14, y1 = RAIL - 0.12, ym = (y0 + y1) / 2, d = DEEP - 0.2;
      // kosočtverce prolamované mříže, z obou stran
      for (const o of [1, -1]) quad([s, y0, d], [s + w * 1.6, ym, d], [s, y1, d], [s - w * 1.6, ym, d], [0, 0, o]);
    }
  }

  // křídla rozeklaného frontonu, kartuš
  gb.setColor(LIGHT); surface('plain');
  for (const f of [-1, 1]) for (let k = 0; k < 6; k++) {
    const t = (q: number): [number, number] => [f * (1.95 - 1.45 * q / 6), SLAB + 0.45 + 0.95 * Math.sin(q / 6 * Math.PI / 2)];
    const [s0, y0] = t(k), [s1, y1] = t(k + 1), d = WALL + 0.42;
    quad([s0, y0 - 0.24, d], [s1, y1 - 0.24, d], [s1, y1, d], [s0, y0, d], [0, 0, 1]);
    quad([s0, y0, WALL - 0.1], [s1, y1, WALL - 0.1], [s1, y1, d], [s0, y0, d], [0, 1, 0]);
    quad([s0, y0 - 0.24, WALL - 0.1], [s1, y1 - 0.24, WALL - 0.1], [s1, y1 - 0.24, d], [s0, y0 - 0.24, d], [0, -1, 0]);
  }
  box(-0.5, 0.5, SLAB + 0.5, SLAB + 1.35, 0, WALL + 0.1);
  gb.setColor(GOLD); surface();
  for (let i = 0; i < 12; i++) {
    const p = (k: number): P => [0.4 * Math.cos(k / 12 * Math.PI * 2), SLAB + 0.62 + 0.48 * Math.sin(k / 12 * Math.PI * 2), WALL + 0.24], c: P = [0, SLAB + 0.62, WALL + 0.42];
    quad(c, p(i), p(i + 1), p(i + 1), [0, 0, 1]);
  }

  // busty v nikách nad bočními vstupy a sošky na pilířcích balkonu
  for (const f of [-1, 1]) {
    gb.setColor(DARK); surface();
    for (let i = 0; i < 12; i++) {
      const p = (k: number): P => [f * SIDE + 0.42 * Math.cos(k / 12 * Math.PI * 2), 3.28 + 0.42 * Math.sin(k / 12 * Math.PI * 2), WALL + 0.015];
      quad([f * SIDE, 3.28, WALL + 0.015], p(i), p(i + 1), p(i + 1), [0, 0, 1]);
    }
    gb.setColor(BRONZE); surface();
    lathe(f * SIDE, WALL + 0.14, [[0.13, 2.86], [0.22, 3.02], [0.1, 3.16], [0.13, 3.28], [0.12, 3.4], [0, 3.48]], 8);
    lathe(f * 2.95, DEEP - 0.23, [[0.2, RAIL + 0.06], [0.17, RAIL + 0.35], [0.15, RAIL + 0.62], [0.2, RAIL + 0.86], [0.17, RAIL + 1.0], [0.07, RAIL + 1.07], [0.11, RAIL + 1.18], [0.1, RAIL + 1.29], [0, RAIL + 1.36]], 8);
  }
}
