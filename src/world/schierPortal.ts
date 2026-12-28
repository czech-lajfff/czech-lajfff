// Portál Schierova domu na Staroměstském náměstí čp. 934 (1896–1897): vypouklé čelo s obloukem a kovanou mříží, dva volné iónské
// sloupy s nástavci, balkon a na nástavcích dvě sedící postavy. Postavy jsou jen zjednodušené hmoty, ne věrné kopie soch.
// Půdorys je z OSM, výšky jsou odhad podle fotografie průčelí upravený k patrům domu, nejde o zaměření.
import { Color } from 'three';
import { portalParts, type P, type PortalMesh, type PortalPart } from './portalParts';

export const SCHIER_PORTAL = 479284826;
/** střed portálu pro výběr podle vzdálenosti */
export const SCHIER_CENTRE = { x: -41.2, z: -58.1, y: 3 };
/** konce portálu na líci domu; čelo míří do náměstí */
const A = [-43.2, -56.5], B = [-39.2, -59.7];
const PLASTER = new Color('#ab9f94'), SAND = new Color('#96805c'), WORN = new Color('#a8956f'), OCHRE = new Color('#b39d62');
const STATUE = new Color('#5b4e40'), IRON = new Color('#414347'), GOLD = new Color('#b7913c'), DARK = new Color('#1b1a19');
const SASH = new Color('#d6d2c8'), GLASS = new Color('#3a444d');
/** balkonové dveře v ose portálu: půlka šířky, vršek a předsazení ostění */
const DOOR = 0.72, DOOR_TOP = 6.85, DOOR_OUT = 0.3;
/** svislé členění: sokl a hlavice sloupů, spodek a vršek římsy, madlo, vršek nástavců */
const PLINTH = 0.68, NECK = 3.5, HEAD = 3.82, CORNICE = 4.08, SLAB = 4.32, RAIL = 5.02, POST = 5.12;
/** oblouk, půlka vypouklého čela, osa a vzdálenost sloupů od líce, hloubka pole za sloupy */
const R = 1.05, SPRING = 2.28, BOW = 1.74, COLUMN = 2.44, OUT = 1.02, FIELD = 0.34, SIDE = 2.84;
/** tma za otvorem (stěna domu z OSM předstupuje před spojnici konců portálu až o 9 cm) a mříž */
const BACK = 0.2, GRILLE = 0.36;
/** vypouklé čelo mezi sloupy */
const bow = (s: number): number => 0.58 + 0.26 * (1 - (s / BOW) ** 2);
const LIP = 0.24;

export function addSchierPortal(gb: PortalMesh, base: number, part: PortalPart): void {
  const { surface, quad, box, lathe, block, shaft, flat, pane: modelPane } = portalParts(gb, base, A, B);
  const arc = (t: number, r = R): [number, number] => [-r * Math.cos(t * Math.PI), SPRING + r * Math.sin(t * Math.PI)];
  /** svislý pás čela mezi dvěma polohami, o `over` před zdivem */
  const strip = (s0: number, s1: number, y0: number, y1: number, over = 0) =>
    quad([s0, y0, bow(s0) + over], [s1, y0, bow(s1) + over], [s1, y1, bow(s1) + over], [s0, y1, bow(s0) + over], [0, 0, 1]);
  /** vodorovný pás od líce domu po obloukový okraj */
  const shelf = (s0: number, s1: number, y: number, over: number, from: number, up: number) =>
    quad([s0, y, from], [s1, y, from], [s1, y, bow(s1) + over], [s0, y, bow(s0) + over], [0, up, 0]);
  const along = (n: number, half: number, use: (s0: number, s1: number) => void) => { for (let i = 0; i < n; i++) use(-half + 2 * half * i / n, -half + 2 * half * (i + 1) / n); };
  /** část prstence na vypouklém čele */
  const ring = (n: number, r0: number, r1: number, over: number, from = 0, to = 1) => {
    for (let k = 0; k < n; k++) {
      const p = (t: number, r: number): P => { const [s, y] = arc(from + (to - from) * t / n, r); return [s, y, bow(s) + over]; };
      quad(p(k, r0), p(k + 1, r0), p(k + 1, r1), p(k, r1), [0, 0, 1]);
    }
  };

  if (part === 'far') {
    gb.setColor(OCHRE); surface(); ring(6, R + 0.04, R + 0.4, 0.05);
    gb.setColor(WORN); surface('plain');
    along(4, BOW, (a, b) => strip(a, b, CORNICE, SLAB, LIP));
    for (const f of [-1, 1]) {
      flat(f * COLUMN - 0.34, f * COLUMN + 0.34, NECK + 0.06, HEAD, OUT + 0.3);
      block(f * COLUMN - 0.44, f * COLUMN + 0.44, POST - 0.02, POST + 0.12, 0, OUT + 0.46);
      block(f * COLUMN - 0.4, f * COLUMN + 0.4, CORNICE, SLAB, FIELD, OUT + 0.38);
    }
    gb.setColor(IRON); surface();
    along(4, BOW, (a, b) => strip(a, b, RAIL - 0.07, RAIL, LIP - 0.06));
    for (let i = 0; i < 8; i++) { const s = (i - 3.5) * 0.44; flat(s - 0.03, s + 0.03, SLAB, RAIL - 0.07, bow(s) + LIP - 0.06); }
    gb.setColor(SASH); flat(-DOOR, DOOR, SLAB, DOOR_TOP, DOOR_OUT);
    gb.setColor(GLASS); flat(-DOOR + 0.2, DOOR - 0.2, SLAB + 0.35, DOOR_TOP - 0.25, DOOR_OUT + 0.02);
    gb.setColor(IRON);
    for (let i = -2; i <= 2; i++) flat(i * 0.4 - 0.035, i * 0.4 + 0.035, -0.02, SPRING + 0.75 - Math.abs(i) * 0.2, GRILLE);
    flat(-R, R, SPRING - 0.06, SPRING + 0.03, GRILLE);
    gb.setColor(GOLD);
    for (const f of [-1, 1]) flat(f * 0.42 - 0.1, f * 0.42 + 0.1, 1.05, 1.42, GRILLE + 0.03);
    gb.setColor(STATUE); surface();
    for (const f of [-1, 1]) {
      const y = POST + 0.12, d = OUT + 0.1, at = (o: number, h: number, q: number): P => [f * (COLUMN + o), y + h, d + q];
      quad(at(-0.47, 0, 0.27), at(0.62, 0, 0.27), at(0.45, 0.66, 0.24), at(-0.47, 0.78, 0.26), [0, 0, 1]); // sedátko a nohy
      quad(at(0.62, 0, 0.27), at(0.62, 0, -0.25), at(0.45, 0.66, -0.22), at(0.45, 0.66, 0.24), [f, 0.2, 0]);
      quad(at(-0.47, 0, 0.27), at(-0.47, 0, -0.25), at(-0.47, 0.78, -0.25), at(-0.47, 0.78, 0.26), [-f, 0, 0]);
      quad(at(-0.47, 0.78, 0.26), at(0.45, 0.66, 0.24), at(0.45, 0.66, -0.22), at(-0.47, 0.78, -0.25), [0, 1, 0]);
      quad(at(-0.36, 0.6, 0.18), at(0.1, 0.6, 0.18), at(0.12, 1.2, 0.18), at(-0.22, 1.2, 0.18), [0, 0, 1]);
      const h = f < 0 ? 1.12 : 1.22, o = f < 0 ? 0.08 : -0.1;
      quad(at(o - 0.11, h, 0.17), at(o + 0.11, h, 0.17), at(o + 0.09, h + 0.29, 0.13), at(o - 0.09, h + 0.29, 0.13), [0, 0, 1]);
      if (f > 0) quad(at(-0.15, 1.02, 0.17), at(-0.15, 1.16, 0.17), at(-0.86, 1.19, 0.17), at(-0.86, 1.13, 0.17), [0, 0, 1]);
      else quad(at(0.1, 1.12, 0.2), at(0.2, 1.1, 0.2), at(0.46, 0.5, 0.24), at(0.38, 0.5, 0.24), [0, 0, 1]);
    }
    return;
  }

  if (part === 'body') {
    gb.setColor(PLASTER); surface('plain');
    // čelo nad obloukem a vedle něj, ostění, pole za sloupy
    const N = 8;
    for (let k = 0; k < N; k++) {
      const [s0, y0] = arc(k / N), [s1, y1] = arc((k + 1) / N);
      quad([s0, y0, bow(s0)], [s1, y1, bow(s1)], [s1, CORNICE, bow(s1)], [s0, CORNICE, bow(s0)], [0, 0, 1]);
      if (k % 2) continue;
      const q = 1 / Math.cos(Math.PI / N) + 0.01, [a, b] = arc(k / N, R * q), [c, e] = arc((k + 2) / N, R * q); // ostění do dálky těsně za zdivem
      quad([a, b, BACK], [c, e, BACK], [c, e, bow(c)], [a, b, bow(a)], [-(a + c), 2 * SPRING - b - e, 0]);
    }
    gb.setColor(SAND);
    for (const f of [-1, 1]) {
      strip(Math.min(f * R, f * BOW), Math.max(f * R, f * BOW), -0.6, SPRING);
      quad([f * R, -0.6, BACK], [f * R, -0.6, bow(R)], [f * R, SPRING, bow(R)], [f * R, SPRING, BACK], [-f, 0, 0]);
    }
    gb.setColor(PLASTER);
    for (const f of [-1, 1]) {
      strip(Math.min(f * R, f * BOW), Math.max(f * R, f * BOW), SPRING, CORNICE);
      quad([f * BOW, -0.6, FIELD], [f * BOW, -0.6, bow(BOW)], [f * BOW, CORNICE, bow(BOW)], [f * BOW, CORNICE, FIELD], [f, 0, 0]);
    }
    gb.setColor(SAND);
    for (const f of [-1, 1]) {
      flat(Math.min(f * BOW, f * SIDE), Math.max(f * BOW, f * SIDE), -0.6, CORNICE, FIELD);
      quad([f * SIDE, -0.6, 0], [f * SIDE, -0.6, FIELD], [f * SIDE, CORNICE, FIELD], [f * SIDE, CORNICE, 0], [f, 0, 0]);
      block(f * COLUMN - 0.36, f * COLUMN + 0.36, -0.6, PLINTH - 0.08, FIELD, OUT + 0.36);
      shaft(f * COLUMN, OUT, PLINTH - 0.08, HEAD, 0.225, 0.19);
      block(f * COLUMN - 0.32, f * COLUMN + 0.32, HEAD, POST, 0, OUT + 0.3);
    }
    along(4, BOW, (a, b) => { shelf(a, b, SLAB - 0.01, LIP - 0.02, 0, 1); shelf(a, b, CORNICE + 0.02, LIP - 0.02, FIELD, -1); });
    gb.setColor(DARK); surface();
    flat(-R - 0.12, R + 0.12, -0.6, SPRING + R + 0.12, BACK); // větší než otvor, okraje kryje zdivo
    return;
  }

  if (part === 'fine' || part === 'plain') { rings(part === 'fine' ? 2 : 1); return; }

  // Zblízka: vnitřek oblouku, okrový pás s obrubou, klenák s konzolou
  gb.setColor(PLASTER); surface('plain');
  const ARC = 16;
  for (let k = 0; k < ARC; k++) {
    const [s0, y0] = arc(k / ARC), [s1, y1] = arc((k + 1) / ARC);
    quad([s0, y0, BACK], [s1, y1, BACK], [s1, y1, bow(s1) + 0.02], [s0, y0, bow(s0) + 0.02], [-(s0 + s1), 2 * SPRING - y0 - y1, 0]);
    // čelo doplní přesný oblouk mezi hrubšími dílky těla
    quad([s0, y0, bow(s0) + 0.02], [s1, y1, bow(s1) + 0.02], ...((): [P, P] => { const [a, b] = arc((k + 1) / ARC, R + 0.05), [c, e] = arc(k / ARC, R + 0.05); return [[a, b, bow(a) + 0.02], [c, e, bow(c) + 0.02]]; })(), [0, 0, 1]);
  }
  gb.setColor(OCHRE); surface(); ring(16, R + 0.05, R + 0.38, 0.03);
  gb.setColor(WORN); surface('plain'); ring(16, R + 0.38, R + 0.44, 0.06);
  gb.setColor(PLASTER);
  for (const f of [-1, 1]) { // rozvilina nad vrcholem oblouku
    limb([f * 0.08, SPRING + R + 0.06, bow(0) + 0.06], [f * 0.42, SPRING + R + 0.3, bow(0.4) + 0.07], 0.05, 0.07, 5);
    ball([f * 0.36, SPRING + R + 0.36, bow(0.36) + 0.07], 0.11, 0.11, 0.06, 7);
  }
  ball([0, SPRING + R + 0.24, bow(0) + 0.06], 0.13, 0.15, 0.06, 8);
  box(-0.13, 0.13, CORNICE - 0.3, CORNICE, bow(0), bow(0) + 0.2);
  box(-0.1, 0.1, CORNICE - 0.42, CORNICE - 0.3, bow(0), bow(0) + 0.12);

  // římsa a deska balkonu ve dvou stupních, pod madlem kamenný střední sloupek
  gb.setColor(WORN);
  along(10, BOW, (a, b) => {
    strip(a, b, HEAD - 0.04, CORNICE, 0.05); shelf(a, b, HEAD - 0.04, 0.05, FIELD, -1);
    strip(a, b, CORNICE, CORNICE + 0.09, 0.14); shelf(a, b, CORNICE, 0.14, FIELD, -1);
    strip(a, b, CORNICE + 0.09, SLAB, LIP); shelf(a, b, CORNICE + 0.09, LIP, FIELD, -1); shelf(a, b, SLAB, LIP, 0, 1);
    strip(a, b, RAIL - 0.06, RAIL + 0.02, LIP); shelf(a, b, RAIL + 0.02, LIP, bow(a) + LIP - 0.13, 1);
    quad([a, RAIL - 0.06, bow(a) + LIP - 0.13], [b, RAIL - 0.06, bow(b) + LIP - 0.13], [b, RAIL + 0.02, bow(b) + LIP - 0.13], [a, RAIL + 0.02, bow(a) + LIP - 0.13], [0, 0, -1]);
  });
  box(-0.12, 0.12, SLAB, RAIL - 0.06, bow(0) + LIP - 0.18, bow(0) + LIP - 0.01, false);

  // sloupy: dvoustupňový sokl, patka, dřík, iónská hlavice s volutami; za nimi pilastr
  for (const f of [-1, 1]) {
    const c = f * COLUMN;
    gb.setColor(SAND); surface('plain');
    box(c - 0.4, c + 0.4, -0.6, 0.12, FIELD, OUT + 0.4, false); box(c - 0.36, c + 0.36, PLINTH - 0.16, PLINTH, FIELD, OUT + 0.36);
    box(c - 0.24, c + 0.24, PLINTH, HEAD, FIELD, FIELD + 0.12, false);
    lathe(c, OUT, [[0.31, PLINTH], [0.31, PLINTH + 0.07], [0.27, PLINTH + 0.12], [0.29, PLINTH + 0.18], [0.24, PLINTH + 0.24], [0.2, NECK], [0.24, NECK + 0.05], [0.2, NECK + 0.08], [0.25, NECK + 0.18]], 18, true);
    gb.setColor(WORN); surface('plain');
    for (const o of [-1, 1]) {
      limb([c + o * 0.26, NECK + 0.13, OUT - 0.22], [c + o * 0.26, NECK + 0.13, OUT + 0.26], 0.095, 0.095, 8);
      ball([c + o * 0.26, NECK + 0.13, OUT + 0.26], 0.045, 0.045, 0.03, 6);
    }
    ball([c, NECK + 0.16, OUT + 0.24], 0.08, 0.09, 0.05, 6);
    box(c - 0.31, c + 0.31, NECK + 0.22, HEAD, FIELD, OUT + 0.29);
    // kladí a nástavec
    gb.setColor(SAND); surface('plain');
    box(c - 0.33, c + 0.33, HEAD, CORNICE, 0, OUT + 0.31); box(c - 0.4, c + 0.4, CORNICE, CORNICE + 0.1, 0, OUT + 0.38);
    box(c - 0.36, c + 0.36, CORNICE + 0.1, SLAB, 0, OUT + 0.34);
    box(c - 0.24, c + 0.24, SLAB + 0.12, POST - 0.18, OUT + 0.3, OUT + 0.325);
    gb.setColor(WORN); surface('plain');
    box(c - 0.38, c + 0.38, POST - 0.1, POST, 0, OUT + 0.38); box(c - 0.46, c + 0.46, POST, POST + 0.12, 0, OUT + 0.47);
  }

  // kovaná mříž dveří a balkonu
  gb.setColor(IRON); surface();
  const bar = (s: number, y0: number, y1: number, w = 0.014) => box(s - w, s + w, y0, y1, GRILLE - 0.02, GRILLE + 0.02, false);
  for (let i = -8; i <= 8; i++) if (i) bar(i * 0.12, -0.05, SPRING - 0.02 - (Math.abs(i) > 6 ? 0.08 : 0), Math.abs(i) === 7 ? 0.03 : 0.013);
  bar(0, -0.05, SPRING + 0.12, 0.035);
  for (const y of [0.02, 0.62, 1.86, SPRING - 0.03]) box(-R, R, y, y + 0.045, GRILLE - 0.025, GRILLE + 0.03);
  for (let k = 1; k < 10; k++) { // vějíř v záklenku
    const t = k / 10 * Math.PI, c = Math.cos(t), y = Math.sin(t), p = (r: number, o: number): P => [-r * c + o * y * 0.013, SPRING + r * y + o * c * 0.013, GRILLE];
    quad(p(0.3, -1), p(0.3, 1), p(R, 1), p(R, -1), [0, 0, 1]);
  }
  for (const f of [-1, 1]) for (let i = 0; i < 4; i++) {
    const s = f * (0.31 + i * 0.38), d = bow(s) + LIP - 0.07;
    if (i < 3) box(s + f * 0.19 - 0.012, s + f * 0.19 + 0.012, SLAB, RAIL - 0.06, d - 0.03, d - 0.005, false);
  }
  gb.setColor(GOLD);
  ball([0, SPRING + 0.26, GRILLE + 0.03], 0.075, 0.1, 0.04, 7);
  for (const f of [-1, 1]) {
    // akantový list: dole velký rozevřený, nad zúžením malá korunka
    const c = f * 0.42, y = 1.3;
    ball([c, y, GRILLE + 0.05], 0.035, 0.03, 0.025, 7);
    for (const [t, l, w] of [[-90, 0.27, 0.06], [-62, 0.21, 0.05], [-118, 0.21, 0.05], [-32, 0.14, 0.04], [-148, 0.14, 0.04], [90, 0.13, 0.03], [58, 0.12, 0.028], [122, 0.12, 0.028], [24, 0.1, 0.025], [156, 0.1, 0.025]]) leaf(c, y, t, l, w);
  }

  // dveře na balkon v ose portálu: světlé ostění, dvě křídla s příčkou a nadsvětlík
  gb.setColor(PLASTER); surface('plain');
  for (const f of [-1, 1]) box(Math.min(f * DOOR, f * (DOOR - 0.2)), Math.max(f * DOOR, f * (DOOR - 0.2)), SLAB, DOOR_TOP - 0.22, 0, DOOR_OUT, false);
  box(-DOOR, DOOR, DOOR_TOP - 0.22, DOOR_TOP, 0, DOOR_OUT); box(-DOOR - 0.06, DOOR + 0.06, DOOR_TOP, DOOR_TOP + 0.08, 0, DOOR_OUT + 0.08);
  gb.setColor(GLASS); surface();
  modelPane(1, 4, 2*DOOR, () => flat(-DOOR + 0.2, DOOR - 0.2, SLAB, DOOR_TOP - 0.22, DOOR_OUT - 0.07));
  gb.setColor(SASH);
  const pane = (s0: number, s1: number, y0: number, y1: number) => box(s0, s1, y0, y1, DOOR_OUT - 0.07, DOOR_OUT - 0.03, false);
  pane(-0.035, 0.035, SLAB, DOOR_TOP - 0.22); pane(-0.52, 0.52, SLAB, SLAB + 0.35); pane(-0.52, 0.52, DOOR_TOP - 0.9, DOOR_TOP - 0.82);
  for (const f of [-1, 1]) pane(Math.min(f * 0.52, f * 0.46), Math.max(f * 0.52, f * 0.46), SLAB + 0.35, DOOR_TOP - 0.22);
  pane(-0.46, 0.46, DOOR_TOP - 0.28, DOOR_TOP - 0.22);

  for (const f of [-1, 1]) figure(f);

  /** kroužky z plochého pásku na mříži dveří a zábradlí; mříž dveří je zezadu zakrytá, balkon ne */
  function rings(fine: number): void {
    gb.setColor(IRON); surface();
    const loop = (s: number, y: number, r: number, d: number, w = 0.016, corners = 8, back = false) => {
      const sides = corners * fine, p = (k: number, q: number): P => [s + q * Math.cos(k / sides * Math.PI * 2), y + q * Math.sin(k / sides * Math.PI * 2), d];
      for (let i = 0; i < sides; i++) for (const o of back ? [-1, 1] : [1]) quad(p(i, r - w), p(i + 1, r - w), p(i + 1, r + w), p(i, r + w), [0, 0, o]);
    };
    for (const f of [-1, 1]) for (const [s, y, r] of [[0.42, 1.24, 0.24], [0.27, 0.33, 0.2], [0.66, 0.33, 0.2], [0.3, 2.07, 0.13], [0.62, 2.07, 0.13]]) loop(f * s, y, r, GRILLE + 0.03);
    for (let k = 0; k < 7; k++) { const [s, y] = arc((k + 0.5) / 7, 0.72); loop(s, y, 0.13, GRILLE + 0.01, 0.013, 7); }
    for (const f of [-1, 1]) for (let i = 0; i < 4; i++) {
      const s = f * (0.31 + i * 0.38), d = bow(s) + LIP - 0.07;
      loop(s, SLAB + 0.2, 0.13, d, 0.016, 7, true); loop(s, SLAB + 0.47, 0.12, d, 0.016, 7, true);
    }
  }
  /** lístek z bodu (s, y) pod úhlem `deg`: dvě plošky lomené v žebru uprostřed */
  function leaf(s: number, y: number, deg: number, l: number, w: number): void {
    const t = deg / 180 * Math.PI, at = (a: number, b: number, d: number): P => [s + a * Math.cos(t) - b * Math.sin(t), y + a * Math.sin(t) + b * Math.cos(t), GRILLE + d];
    const root = at(0.01, 0, 0.06), tip = at(l, 0, 0.055);
    for (const o of [-1, 1]) quad(root, at(l * 0.6, o * w, 0.035), tip, tip, [-o * Math.sin(t), o * Math.cos(t), 1]);
  }
  /** komolý jehlan mezi dvěma body, konce otevřené (zakrývají je sousední díly) */
  function limb(a: P, b: P, r0: number, r1: number, sides = 6): void {
    const w = b.map((q, i) => q - a[i]), l = Math.hypot(w[0], w[1], w[2]), e = w.map((q) => q / l);
    const k = Math.abs(e[1]) < 0.8 ? [0, 1, 0] : [0, 0, 1];
    let u = [e[1] * k[2] - e[2] * k[1], e[2] * k[0] - e[0] * k[2], e[0] * k[1] - e[1] * k[0]];
    const m = Math.hypot(u[0], u[1], u[2]); u = u.map((q) => q / m);
    const v = [e[1] * u[2] - e[2] * u[1], e[2] * u[0] - e[0] * u[2], e[0] * u[1] - e[1] * u[0]];
    const dir = (t: number): P => [0, 1, 2].map((i) => Math.cos(t) * u[i] + Math.sin(t) * v[i]) as P;
    const on = (c: P, r: number, t: number): P => { const q = dir(t); return [c[0] + r * q[0], c[1] + r * q[1], c[2] + r * q[2]]; };
    for (let i = 0; i < sides; i++) { const t = i / sides * Math.PI * 2, n = (i + 1) / sides * Math.PI * 2; quad(on(a, r0, t), on(a, r0, n), on(b, r1, n), on(b, r1, t), dir((t + n) / 2)); }
  }
  function ball([s, y, d]: P, rs: number, ry: number, rd: number, sides = 8): void {
    const rows = 4, p = (i: number, k: number): P => { const a = i / rows * Math.PI, t = k / sides * Math.PI * 2; return [s + rs * Math.sin(a) * Math.cos(t), y - ry * Math.cos(a), d + rd * Math.sin(a) * Math.sin(t)]; };
    for (let i = 0; i < rows; i++) for (let k = 0; k < sides; k++) {
      const a = (i + 0.5) / rows * Math.PI, t = (k + 0.5) / sides * Math.PI * 2, out: P = [Math.sin(a) * Math.cos(t) / rs, -Math.cos(a) / ry, Math.sin(a) * Math.sin(t) / rd];
      if (i === 0) quad(p(0, 0), p(1, k), p(1, k + 1), p(1, k + 1), out);
      else if (i === rows - 1) quad(p(i, k), p(i, k + 1), p(rows, 0), p(rows, 0), out);
      else quad(p(i, k), p(i, k + 1), p(i + 1, k + 1), p(i + 1, k), out);
    }
  }
  /** sedící postava na volutovém sedátku: nohy míří od osy portálu ven, levá se sklání, pravá ukazuje ke dveřím */
  function figure(f: number): void {
    const at = (o: number, h: number, q: number): P => [f * (COLUMN + o), POST + 0.12 + h, OUT + 0.1 + q];
    gb.setColor(STATUE); surface();
    // sedátko: klín se zavinutou volutou u osy portálu
    const wedge = [[-0.44, 0], [0.58, 0], [0.58, 0.07], [0.12, 0.2], [-0.12, 0.42], [-0.26, 0.62], [-0.44, 0.62]];
    for (let i = 0; i < wedge.length; i++) {
      const [a, b] = wedge[i], [c, e] = wedge[(i + 1) % wedge.length];
      if (i) quad(at(a, b, -0.24), at(c, e, -0.24), at(c, e, 0.24), at(a, b, 0.24), [f * (e - b), a - c, 0]);
      if (i > 0 && i < wedge.length - 1) for (const o of [-1, 1]) quad(at(-0.44, 0, 0.24 * o), at(a, b, 0.24 * o), at(c, e, 0.24 * o), at(c, e, 0.24 * o), [0, 0, o]);
    }
    limb(at(-0.36, 0.64, -0.26), at(-0.36, 0.64, 0.26), 0.12, 0.12, 9);
    for (const o of [-1, 1]) ball(at(-0.36, 0.64, 0.25 * o), 0.12, 0.12, 0.02, 8);
    // boky, nohy v drapérii a chodidla
    ball(at(-0.12, 0.68, 0), 0.22, 0.18, 0.22);
    for (const o of [-1, 1]) {
      const near = o > 0, knee = at(near ? 0.24 : 0.3, near ? 0.7 : 0.62, 0.12 * o), foot = at(near ? 0.36 : 0.44, 0.13, 0.13 * o);
      limb(at(-0.12, 0.68, 0.1 * o), knee, 0.13, 0.105); ball(knee, 0.105, 0.1, 0.105, 7);
      limb(knee, foot, 0.1, 0.075); limb(foot, at(near ? 0.54 : 0.62, 0.08, 0.14 * o), 0.055, 0.035, 5);
    }
    limb(at(0.0, 0.62, 0), at(0.28, 0.16, 0.02), 0.2, 0.17, 8);
    const lean = f < 0, neck = lean ? at(0.02, 1.12, 0.05) : at(-0.1, 1.17, 0.02), chest = lean ? at(-0.05, 1.02, 0.03) : at(-0.12, 1.05, 0.01);
    limb(at(-0.14, 0.7, 0), chest, 0.17, 0.165, 9); ball(chest, 0.17, 0.14, 0.22, 9);
    const head = lean ? at(0.09, 1.28, 0.1) : at(-0.12, 1.37, 0.04);
    limb(neck, head, 0.06, 0.055, 6); ball(head, 0.105, 0.13, 0.11, 9); ball(at(lean ? 0.03 : -0.05, lean ? 1.32 : 1.42, lean ? 0.06 : 0), 0.09, 0.09, 0.1, 7);
    const arm = (a: P, b: P, c: P) => { limb(a, b, 0.065, 0.055, 6); ball(b, 0.056, 0.056, 0.056, 6); limb(b, c, 0.052, 0.035, 6); ball(c, 0.045, 0.05, 0.04, 6); };
    if (lean) {
      arm(at(0.02, 1.1, 0.2), at(0.26, 0.86, 0.26), at(0.42, 0.5, 0.24)); arm(at(-0.02, 1.1, -0.17), at(0.2, 0.94, 0), at(0.08, 0.98, 0.2));
    } else {
      arm(at(-0.16, 1.12, 0.17), at(-0.48, 1.15, 0.2), at(-0.82, 1.16, 0.18)); arm(at(-0.1, 1.12, -0.18), at(0.12, 0.92, -0.1), at(0, 0.98, 0.17));
      limb(at(-0.2, 1.14, 0.1), at(-0.3, 0.72, 0.12), 0.09, 0.13, 6); // plášť přes rameno
    }
  }
}
