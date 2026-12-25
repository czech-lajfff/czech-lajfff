// Chrám Matky Boží před Týnem podrobně: obě věže ze světlé opuky s tmavými nárožími, ochozy s kružbou, zvonicová okna
// s žaluziemi, břidlicové helmice s 4 + 4 věžičkami a štít se zlatou Pannou Marií. Výšky drží běžný model
// (towerModels.tynTower), členění je podle fotografií průčelí. Loď zůstává z OSM. Průčelí je v rámci věží −x.
import * as THREE from 'three';
import { TOWERS } from '../../landmarkRules';
import { COPPER, GLASS, GOLD, SLATE, bracket, corbels, faces, gargoyle, quoins, shield, slab, window } from './gothic';
import { KIND, LAYER, at, foil, gothicArch, gothicTop, jambs, ngon, offset, rect, ellipse, roundArch, shift, type Mason, type P2, type Profile, type Stone } from './mason';
import { star } from './ornament';
import { place, type Statues } from './statues';
import { niche } from './townHall';

const OPUKA: Stone = { color: '#bdb092', kind: KIND.rubble, soot: 0.14 }, QUOIN: Stone = { color: '#7c6c58', soot: 0.42 }, DARK: Stone = { color: '#5b554d', soot: 0.5 }, TRIM: Stone = { color: '#807665', soot: 0.36 }, GABLE: Stone = { color: '#625b51', kind: KIND.ashlar, soot: 0.46 };
const LOUVRE: Stone = { color: '#54463c', layer: LAYER.wood, kind: KIND.louvre, rough: 0.8 }, WOOD: Stone = { color: '#57473b', layer: LAYER.wood, rough: 0.8 }, ROOF: Stone = { ...SLATE, color: '#3f4347' }, SPIKE: Stone = { ...COPPER, color: '#7fa595' };
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const tr = (m4: THREE.Matrix4, x: number, y: number, z = 0) => m4.clone().multiply(at(x, y, z));
const STRING: Profile = [[0, -0.14], [0.1, -0.06], [0.16, 0.02], [0, 0.26]], HOOD: Profile = [[-0.03, 0], [-0.03, 0.08], [0.08, 0.14], [0.14, 0.06], [0.22, 0.1], [0.26, 0]];
const GALLERY = 40.1, TOP = 54;

export const tynNorth = (m: Mason, st: Statues): void => { tower(m, 9.84, 8.85, 80, false); front(m, st); };
export const tynSouth = (m: Mason): void => tower(m, 9.77, 9.46, 81, true);

function tower(m: Mason, w: number, d: number, top: number, south: boolean): void {
  // stěny: 0 k jihu, 1 k lodi (východ), 2 k severu, 3 průčelí
  const inner = south ? 2 : 0;
  faces(-w / 2, w / 2, -d / 2, d / 2).forEach(({ m: f, w: fw }, side) => {
    const holes: P2[][] = [];
    if (side !== inner && side !== 1) {
      holes.push(window(m, f, side === 3 ? 1.1 * (south ? 1 : -1) : 0, 30.6, 0.85, 2.0, TRIM, { depth: 0.7, trim: HOOD, round: true }));
      holes.push(window(m, f, 0, 22, 0.9, 2.2, TRIM, { depth: 0.7, trim: HOOD }));
    }
    if (side !== 1) holes.push(window(m, f, side === 3 ? (south ? -1.6 : 1.1) * -1 : 0, 41.6, 0.8, 1.35, TRIM, { depth: 0.6, trim: HOOD, round: true }));
    holes.push(belfry(m, f, side === 3 ? 0.35 * (south ? 1 : -1) : 0));
    m.wall(f, slab(fw, -m.under, TOP - 0.9), holes, OPUKA);
    // horní krakorcová římsa s vlysem
    corbels(m, tr(f, 0, 0), fw, TOP - 1.65, 15, 0.42, 0.75, DARK);
    m.fine(() => { for (let i = 0; i < 22; i++) m.crocket(tr(f, (i - 10.5) * fw / 22, TOP - 0.62, 0.46), 0.2, DARK); });
    if (south && side === 3) for (let i = -2; i <= 2; i++) m.fine(() => { shield(m, tr(f, 0.35 + i * 1.2, 51.95, 0.03), 0.64, '#4e453a', '#6a5d4c', i + 2); });
    if (!south && side === 3) niche(m, new Map(), tr(f, -2.6, 0), 47.6, '', 0.9, DARK, DARK);
    m.fine(() => { const g = tr(f, 0, TOP - 0.6, 0.45); gargoyle(m, g, 0.9, DARK); });
  });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) quoins(m, sx * w / 2, sz * d / 2, sx, sz, 16, TOP - 1.7, QUOIN, 0.42, 0.035);
  const plan = rect(0, 0, w, d);
  for (const y of [18, 29.5, 45.7]) m.course(plan, STRING, y, DARK);
  // opěráky průčelí a nároží, dolní ochoz je obíhá
  const b = 1.25, by = GALLERY - 0.7, walk: P2[] = [];
  for (const sz of [-1, 1]) {
    const cz = sz * (d / 2 - b / 2), p = rect(-w / 2 - 0.55, cz, 1.3, b);
    m.prism(p, -m.under, by, { ...OPUKA, color: '#a89a7e' }, false);
    for (const y of [18, 29.5, 35.5]) m.course(p, STRING, y, DARK);
    if (sz === (south ? -1 : 1)) m.pinnacle(-w / 2 - 0.85, cz, 33.4, 0.55, 5.4, DARK, 0.42);
  }
  walk.push([w / 2, -d / 2 - 0.55], [w / 2, d / 2 + 0.55], [-w / 2 - 1.75, d / 2 + 0.55], [-w / 2 - 1.75, d / 2 - b - 0.3], [-w / 2 - 0.6, d / 2 - b - 0.3], [-w / 2 - 0.6, -d / 2 + b + 0.3], [-w / 2 - 1.75, -d / 2 + b + 0.3], [-w / 2 - 1.75, -d / 2 - 0.55]);
  gallery(m, walk, GALLERY);
  // horní ochoz
  const up = rect(0, 0, w + 0.75, d + 0.75);
  m.course(plan, [[0, -1.0], [0.42, -0.9], [0.46, -0.72], [0.4, -0.6], [0.5, -0.3], [0.56, -0.12], [0.5, 0], [0.2, 0.02], [-1.6, 0.05]], TOP, DARK);
  m.balustrade(up, TOP, 1.35, DARK, { t: 0.2, cell: 0.92 });
  m.fine(() => { faces(-w / 2 - 0.37, w / 2 + 0.37, -d / 2 - 0.37, d / 2 + 0.37).forEach(({ m: f, w: fw }) => { const n = Math.round((fw - 2) / 0.92); for (let i = 0; i < n; i++) for (const e of [-1, 1]) m.trim(tr(f, (i - (n - 1) / 2) * 0.92 + e * 0.2, TOP + 0.66), ellipse(0, 0, 0.2, 0.2, 10), [[-0.03, -0.05], [-0.03, 0.05], [0.03, 0.05], [0.03, -0.05]], DARK, true); }); });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) corner(m, sx * (w / 2 + 0.1), sz * (d / 2 + 0.1), sx, sz, w, d);
  spire(m, Math.min(w, d) / 2 - 0.35, top);
}

/** zvonicové okno: odstupňované ostění, dole dřevěné žaluzie, v záklenku prkna */
function belfry(m: Mason, f: THREE.Matrix4, x: number): P2[] {
  const w = 1.75, hs = 3.75, y = 46.45, o = roundArch(w, hs, 14, 1.15), out = offset(o, 0.42).map(([a, b]) => [a, Math.max(b, -0.1)] as P2), mid = offset(o, 0.2).map(([a, b]) => [a, Math.max(b, -0.05)] as P2), g = tr(f, x, y);
  m.reveal(g, out, 0, -0.25, TRIM); m.wall(g, out, [mid], TRIM, -0.25); m.reveal(g, mid, -0.25, -0.5, TRIM); m.wall(g, mid, [o], TRIM, -0.5); m.reveal(g, o, -0.5, -0.85, TRIM);
  m.trim(g, jambs(out).slice(0, -1), [[0, 0], [0, 0.07], [0.08, 0.1], [0.14, 0.05], [0.2, 0]], QUOIN);
  m.trim(g, [[-w / 2 - 0.55, -0.1], [w / 2 + 0.55, -0.1]], [[0, -0.3], [0, 0.16], [0.09, 0.2], [0.2, 0.05], [0.2, 0]], QUOIN);
  const cut = hs - 0.55; // žaluzie pod příčníkem
  m.panel(g, slab(w, 0, cut), -0.72, LOUVRE); m.panel(g, o.map(([a, b]) => [a, Math.max(b, cut)] as P2), -0.72, WOOD);
  m.fine(() => {
    for (const q of [slab(0.1, 0, cut), slab(w, cut - 0.07, cut + 0.09), shift(slab(0.09, 0, cut), -w / 2 + 0.05, 0), shift(slab(0.09, 0, cut), w / 2 - 0.05, 0)]) { m.panel(g, q, -0.6, WOOD); m.reveal(g, q, -0.72, -0.6, WOOD); }
    for (let i = 0; i < 24; i++) for (const e of [-1, 1]) { const yy = 0.1 + i * (cut - 0.15) / 24, a = e * w / 4; m.quad(V(a - w / 4 + 0.08, yy, -0.61).applyMatrix4(g), V(a + w / 4 - 0.08, yy, -0.61).applyMatrix4(g), V(a + w / 4 - 0.08, yy + 0.13, -0.7).applyMatrix4(g), V(a - w / 4 + 0.08, yy + 0.13, -0.7).applyMatrix4(g), WOOD); }
  });
  return shift(out, x, y);
}

/** krakorcový ochoz s prolamovaným zábradlím podél lomeného půdorysu (první bod až poslední, od lodi dokola) */
function gallery(m: Mason, walk: P2[], y: number): void {
  m.prism(walk, y - 0.32, y, DARK, true, true);
  const p = [...walk];
  m.course(p, [[-0.42, -0.95], [-0.3, -0.85], [-0.14, -0.6], [-0.06, -0.42], [0.04, -0.34], [0.1, -0.2], [0.1, -0.08], [0, 0]], y, DARK);
  m.balustrade(p, y, 1.15, TRIM, { t: 0.18, cell: 0.95, posts: 0.24 });
}

/** nárožní věžička ochozu: krakorec, dvě prolamovaná patra, břidlicový jehlan s měděným hrotem a hvězdou */
function corner(m: Mason, x: number, z: number, sx: number, sz: number, w: number, d: number): void {
  const r = 1.02;
  bracket(m, x, z, 50.9, 52.95, r, 8, DARK, 5); m.ball(x, 50.85, z, 0.16, DARK, 8);
  m.course(ngon(x, z, r, 8), [[0, -0.15], [0.12, -0.05], [0.16, 0.06], [0.02, 0.16]], 53.05, DARK);
  gargoyle(m, at(x + sx * r * 0.7, 53.2, z + sz * r * 0.7, Math.atan2(sx, sz)), 1.0, DARK);
  const ap = r * Math.cos(Math.PI / 8), side = 2 * r * Math.sin(Math.PI / 8);
  m.prism(ngon(x, z, 0.62, 8), 53, 58.5, { ...DARK, color: '#1c1a18' }, false);
  for (let i = 0; i < 8; i++) {
    const f = at(x, 0, z, i * Math.PI / 4).multiply(at(0, 0, ap)), a = i * Math.PI / 4 + Math.PI / 8;
    m.rod(V(x + Math.sin(a) * r, 53, z + Math.cos(a) * r), V(x + Math.sin(a) * r, 58.4, z + Math.cos(a) * r), 0.075, DARK, 5);
    for (const [y0, y1, n] of [[53.2, 55.2, 0], [55.5, 58.2, 1]]) {
      const hole = n ? shift(gothicArch(side * 0.68, (y1 - y0) * 0.56, 0.95, 5), 0, y0 + 0.25) : shift(foil(0, 0, side * 0.42, 4, 5), 0, (y0 + y1) / 2);
      m.plate(f, slab(side, y0 - 0.15, y1 + 0.15), n ? [hole] : [hole, shift(foil(0, 0, side * 0.2, 3, 4), 0, y1 - 0.25), shift(foil(0, 0, side * 0.2, 3, 4, -Math.PI / 2), 0, y0 + 0.25)], -0.1, 0, DARK);
    }
  }
  for (const y of [55.35, 58.4]) m.course(ngon(x, z, r, 8), [[0, -0.12], [0.1, -0.04], [0.12, 0.05], [0, 0.12]], y, DARK);
  needle(m, x, z, 58.45, 63.7, 66.3, r + 0.16, 0.2);
  // krytý můstek k helmici
  const l = 3.7, a = Math.atan2(-sx, -sz), f = at(x, 0, z, a), p: P2[] = [[-0.34, 57.2], [0.34, 57.2], [0.34, 58.0], [0, 58.6], [-0.34, 58.0]];
  void w; void d;
  for (let i = 2; i < 4; i++) { const [q, s] = [p[i], p[i + 1]]; m.quad(V(q[0], q[1], 0.6).applyMatrix4(f), V(s[0], s[1], 0.6).applyMatrix4(f), V(s[0], s[1], l).applyMatrix4(f), V(q[0], q[1], l).applyMatrix4(f), ROOF); }
  for (const e of [-1, 1]) { const q = [V(e * 0.3, 57.2, 0.6), V(e * 0.3, 57.2, l), V(e * 0.3, 58.05, l), V(e * 0.3, 58.05, 0.6)].map((v) => v.applyMatrix4(f)); if (e < 0) m.quad(q[0], q[1], q[2], q[3], ROOF); else m.quad(q[3], q[2], q[1], q[0], ROOF); }
}

/** jehlan: břidlice, měděný hrot, zlatá koule a osmicípá hvězda */
function needle(m: Mason, x: number, z: number, y0: number, y1: number, top: number, r: number, ball: number): void {
  const rot = Math.PI / 8, tip = r * 0.17;
  m.loft(x, z, [[r * 1.08, y0], [r * 0.92, y0 + 0.4], [tip, y1]], 8, ROOF, rot);
  m.loft(x, z, [[tip * 1.35, y1 - 0.04], [tip * 1.3, y1 + 0.1], [tip * 0.85, y1 + 0.2], [ball * 0.3, top - ball]], 8, SPIKE, rot);
  m.ball(x, top, z, ball, GOLD, 18);
  m.rod(V(x, top, z), V(x, top + ball * 7, z), ball * 0.09, GOLD, 6);
  m.fine(() => { star(m, at(x, top + ball * 6.6, z, Math.PI / 2), ball * 1.7, GOLD, 8, 0.36); star(m, at(x, top + ball * 6.6, z), ball * 1.7, GOLD, 8, 0.36); });
}

function spire(m: Mason, ap: number, top: number): void {
  const rb = ap / Math.cos(Math.PI / 8), y0 = 54.4, y1 = 57.2, ye = top - 7.3, r1 = rb * 0.8, tip = 0.2;
  m.loft(0, 0, [[rb, y0], [rb * 0.93, y0 + 0.7], [r1, y1], [tip, ye]], 8, ROOF);
  m.loft(0, 0, [[tip * 1.5, ye - 0.05], [tip * 1.45, ye + 0.15], [tip, ye + 0.3], [0.09, top - 2.3]], 8, SPIKE);
  m.ball(0, top - 1.9, 0, 0.46, GOLD, 24); m.rod(V(0, top - 1.6, 0), V(0, top + 0.3, 0), 0.03, GOLD, 6);
  m.fine(() => { star(m, at(0, top + 0.1, 0, Math.PI / 2), 0.55, GOLD, 8, 0.36); star(m, at(0, top + 0.1, 0), 0.55, GOLD, 8, 0.36); });
  const at0 = (y: number) => (r1 + (tip - r1) * (y - y1) / (ye - y1)) * Math.cos(Math.PI / 8);
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2, off = at0(64) + 0.22, x = Math.sin(a) * off, z = Math.cos(a) * off, r = 0.78, q = 2 * r * Math.sin(Math.PI / 8), rp = r * Math.cos(Math.PI / 8);
    // horní věžičky pobité břidlicí, dole kapka
    m.ball(x, 61.75, z, 0.13, ROOF, 8); m.loft(x, z, [[0.06, 61.8], [0.1, 62.3], [0.42, 62.7], [0.45, 63.1], [r * 1.02, 63.7], [r * 1.02, 64.6], [r * 0.9, 64.8]], 8, ROOF);
    for (let k = 0; k < 8; k++) { const f = at(x, 0, z, k * Math.PI / 4).multiply(at(0, 0, rp * 0.92)), h = shift(gothicArch(q * 0.5, 0.95, 0.95, 4), 0, 65.05); m.wall(f, slab(q * 0.94, 64.7, 67.0), [h], ROOF); m.reveal(f, h, 0, -0.14, DARK); m.panel(f, h, -0.13, { color: '#0c0c0d', kind: KIND.paint }); }
    m.course(ngon(x, z, r * 0.94, 8), [[0, -0.1], [0.08, -0.02], [0.08, 0.06], [-0.05, 0.12]], 66.95, ROOF);
    needle(m, x, z, 66.94, 71.0, 73.0, r + 0.1, 0.17);
    // vikýřky na mezilehlých stěnách
    const b = a + Math.PI / 4, o = at0(70.5); m.fine(() => m.box(Math.sin(b) * o, Math.cos(b) * o, 0.4, 0.4, 70.3, 70.75, SPIKE, b));
  }
}

/** průčelí lodi mezi věžemi: velké okno s kružbou, ochoz a trojúhelný štít */
function front(m: Mason, st: Statues): void {
  const n = TOWERS.find((t) => t.key === 'tynNorth')!, s = TOWERS.find((t) => t.key === 'tynSouth')!, dx = s.c[0] - n.c[0], dz = s.c[1] - n.c[1];
  const sv = -dx * Math.sin(n.a) + dz * Math.cos(n.a), z0 = n.d / 2, z1 = sv - s.d / 2, zc = (z0 + z1) / 2, span = z1 - z0, X = -n.w / 2 - 0.62;
  // rámec průčelí: x doprava při pohledu z náměstí (k jihu), z ven
  const f = at(X, 0, zc, -Math.PI / 2), w = 4.6, sill = 22.5, hs = 38.7 - sill - gothicTop(w, 0.95), o = gothicArch(w, hs, 0.95, 14);
  const g = tr(f, 0, sill), out = offset(o, 0.75).map(([a, b]) => [a, Math.max(b, -0.2)] as P2), mid = offset(o, 0.35).map(([a, b]) => [a, Math.max(b, -0.1)] as P2);
  // hned za průčelím stojí stěna lodi z OSM (0,6 m za lícem), okno proto není hlubší
  m.wall(f, slab(span + 0.6, -m.under, GALLERY - 0.3), [shift(out, 0, sill)], OPUKA);
  m.reveal(g, out, 0, -0.17, TRIM); m.wall(g, out, [mid], TRIM, -0.17); m.reveal(g, mid, -0.17, -0.32, TRIM); m.wall(g, mid, [o], TRIM, -0.32); m.reveal(g, o, -0.32, -0.54, TRIM); m.panel(g, o, -0.53, GLASS);
  for (const [p, z] of [[out, 0], [mid, -0.17], [o, -0.32]] as [P2[], number][]) m.trim(tr(g, 0, 0, z), jambs(p).slice(0, -1), [[-0.08, 0], [-0.1, 0.06], [-0.02, 0.12], [0.07, 0.07], [0.1, 0]], TRIM);
  rose(m, tr(g, 0, 0, -0.42), o, w, hs);
  for (const y of [29.5, 35.5]) for (const e of [-1, 1]) { const a = w / 2 + 0.85, b = span / 2 + 0.3; m.trim(tr(f, 0, y), e > 0 ? [[a, 0], [b, 0]] : [[-b, 0], [-a, 0]], [[-0.26, 0], [-0.02, 0.16], [0.06, 0.1], [0.14, 0]], DARK); }
  // ochoz přes průčelí
  m.trim(tr(f, 0, GALLERY), [[-span / 2, 0], [span / 2, 0]], [[0, -0.6], [0, 0.62], [0.08, 0.72], [0.2, 0.72], [0.34, 0.6], [0.42, 0.5], [0.6, 0.42], [0.95, 0.06], [0.95, 0]], DARK);
  m.balustrade([[X - 0.6, z0 - 0.3], [X - 0.6, z1 + 0.3]], GALLERY, 1.15, TRIM, { closed: false, t: 0.18, cell: 0.95 });
  gable(m, st, tr(f, 0, 0, 0.05), span);
}

/** kružba velkého okna: čtyři lancety, dva kruhy s plaménky a růžice */
function rose(m: Mason, g: THREE.Matrix4, o: P2[], w: number, hs: number): void {
  const n = 6, t = 0.11, cw = (w - t * (n + 1)) / n, holes: P2[][] = [], y = hs - 1.7;
  for (let i = 0; i < n; i++) holes.push(shift(gothicArch(cw, y, 0.95, 5), -w / 2 + t + cw / 2 + i * (cw + t), 0));
  for (const e of [-1, 1]) { for (let i = 0; i < 4; i++) { const a = (i + 0.5) * Math.PI / 2; holes.push(foil(e * 1.12 + Math.cos(a) * 0.5, y + 1.72 + Math.sin(a) * 0.5, 0.35, 3, 4, a)); }  }
  for (let i = 0; i < 6; i++) holes.push(foil(Math.cos(i * Math.PI / 3 + 0.52) * 0.7, y + 3.55 + Math.sin(i * Math.PI / 3 + 0.52) * 0.7, 0.33, 3, 4, i * Math.PI / 3 + 0.52));
  holes.push(foil(0, y + 3.55, 0.31, 6, 4)); holes.push(foil(0, y + 2.32, 0.2, 3, 3)); holes.push(foil(0, y + 4.85, 0.2, 3, 3));
  m.fine(() => {
    m.plate(g, o, holes, -0.08, 0.08, TRIM);
    for (let k = 1; k < 9; k++) m.rod(V(-w / 2, y * k / 9, -0.1).applyMatrix4(g), V(w / 2, y * k / 9, -0.1).applyMatrix4(g), 0.025, DARK, 5);
    for (const [x, yy, r] of [[-1.12, y + 1.72, 0.92], [1.12, y + 1.72, 0.92], [0, y + 3.55, 1.08]]) m.trim(g, ellipse(x, yy, r, r, 28), [[-0.05, 0.08], [0, 0.17], [0.05, 0.08]], TRIM, true);
  });
}

function gable(m: Mason, st: Statues, f: THREE.Matrix4, span: number): void {
  const b = 41.4, top = 54.2, W = Math.min(span / 2 - 0.1, 4.75), half = (y: number) => W * (1 - (y - b) / (top - b));
  const tri: P2[] = [[-W, b], [W, b], [0, top]];
  m.wall(f, tri, [], GABLE); m.wall(tr(f, 0, 0, -1.3).multiply(at(0, 0, 0, Math.PI)), [[-W, b], [W, b], [0, top]], [], GABLE);
  m.wall(f, slab(span, GALLERY - 0.1, b), [], GABLE);
  m.trim(f, [[W + 0.1, b - 0.1], [0, top + 0.15], [-W - 0.1, b - 0.1]], [[0, -1.35], [0.02, 0.26], [0.16, 0.3], [0.22, 0.16], [0.24, -1.35]], DARK);
  m.trim(tr(f, 0, b), [[-W, 0], [W, 0]], [[-0.2, 0], [-0.04, 0.16], [0.06, 0.16], [0.14, 0]], DARK);
  // slepé vimperky ve třech řadách, v dolní znaky
  const bay = (x: number, y: number, w: number, h: number, arms: number | null): void => m.fine(() => {
    const g = tr(f, x, y), a = gothicArch(w, h, 0.95, 5), t = h + gothicTop(w, 0.95);
    m.trim(g, a, [[-0.03, 0], [-0.03, 0.13], [0.05, 0.16], [0.09, 0]], TRIM, true); m.panel(g, a, 0.015, DARK);
    m.trim(g, foil(0, h + 0.05, w * 0.3, 3, 4), [[0, 0], [0, 0.09], [0.05, 0.09], [0.07, 0]], TRIM, true);
    m.trim(g, [[w * 0.62, h - 0.1], [w * 0.2, t + w * 0.35], [0, t + w * 0.95], [-w * 0.2, t + w * 0.35], [-w * 0.62, h - 0.1]], [[0, 0], [0, 0.2], [0.07, 0.2], [0.09, 0]], TRIM);
    for (const e of [-1, 1]) for (let k = 0; k < 3; k++) m.crocket(tr(g, e * w * (0.55 - k * 0.15), h + 0.15 + (t - h + w * 0.3) * k / 3, 0.16).multiply(at(0, 0, 0, e * 1.2)), w * 0.24, TRIM);
    const q = V(0, t + w * 0.95, 0.12).applyMatrix4(g); m.finial(q.x, q.y, q.z, w * 0.24, TRIM);
    if (arms !== null) shield(m, tr(g, 0, h * 0.42, 0.03), w * 0.56, '#51473b', '#75674f', arms);
  });
  for (const [x, i] of [[-3.15, 0], [-1.9, 1], [1.9, 2], [3.15, 3]]) bay(x, b + 0.25, 1.0, 1.15, i);
  for (const x of [-2.35, -1.45, 1.45, 2.35]) bay(x, b + 3.1, 0.62, 0.7, null);
  // prostřední výklenek a nad ním zlatá Panna Marie v paprscích
  const nic = shift(gothicArch(1.1, 2.1, 0.95, 6), 0, b + 0.7); m.panel(f, nic, 0.02, { ...DARK, color: '#2b2621' }); m.trim(f, nic, HOOD, TRIM, true);
  m.trim(tr(f, 0, b + 0.72), [[-0.85, 0], [0.85, 0]], [[-0.1, 0], [-0.06, 0.4], [0.06, 0.42], [0.25, 0.1], [0.3, 0]], TRIM);
  if (st.has('biskup')) m.fine(() => place(m, st, 'biskup', tr(f, 0, b + 0.82, 0.2).multiply(new THREE.Matrix4().makeScale(0.95, 0.95, 0.7)), TRIM));
  const c = tr(f, 0, 49.3, 0.22), rays = 36;
  m.fine(() => {
    for (let i = 0; i < rays; i++) { const a = i / rays * Math.PI * 2, da = Math.PI / rays * 0.8, P = (q: number, r: number, z: number) => V(Math.sin(q) * r * 0.86, Math.cos(q) * r * 1.12, z).applyMatrix4(c), r = i % 2 ? 1.28 : 1.12; m.tri(P(a, r, 0.03), P(a - da, 0.6, 0.06), P(a + da, 0.6, 0.06), GOLD); }
    m.panel(c, ellipse(0, 0, 0.72, 0.98, 32), 0.05, { ...GOLD, rough: 0.4 });
    if (st.has('madona')) place(m, st, 'madona', tr(c, 0, -0.98, 0.12).multiply(new THREE.Matrix4().makeScale(1.02, 1.02, 0.6)), GOLD);
    for (let i = 0; i < 9; i++) star(m, tr(c, Math.sin((i - 4) * 0.33) * 0.42, 0.72 + Math.cos((i - 4) * 0.33) * 0.36, 0.14), 0.06, GOLD, 5);
  });
  m.fine(() => m.trim(tr(f, 0, 51.4), foil(0, 0, 0.55, 4, 6), [[0, 0], [0, 0.14], [0.07, 0.14], [0.11, 0]], TRIM, true));
  // stupňované fiály po obou stranách a dvě samostatné u věží
  for (const e of [-1, 1]) {
    for (const [x, y, h] of [[4.2, 42.6, 5.4], [3.35, 45.1, 5.0], [2.5, 47.6, 4.7], [1.65, 50.0, 4.4], [0.82, 52.2, 3.9]]) { const p = V(e * x, 0, -0.35).applyMatrix4(f); m.pinnacle(p.x, p.z, Math.min(y, b + (top - b) * (1 - x / W)) - 0.5, 0.42, h, DARK, 0.42, 0, 7); }
    for (let k = 0; k < 12; k++) { const t = (k + 0.5) / 12, y = b + (top - b) * t; m.fine(() => m.crocket(tr(f, e * (half(y) + 0.2), y, 0.1).multiply(new THREE.Matrix4().makeRotationZ(-e * -0.35)).multiply(at(0, 0, 0, e * Math.PI / 2)), 0.34, DARK)); }
    const q = V(e * (span / 2 - 0.35), 0, 0.35).applyMatrix4(f); m.pinnacle(q.x, q.z, GALLERY, 0.6, 9.6, DARK, 0.36, 0, 9);
  }
  // kříž s kraby
  const y0 = top - 0.2, y1 = 57.9, arm = 56.7, z = -0.35, P = (x: number, y: number) => V(x, y, z).applyMatrix4(f);
  m.box(P(0, 0).x, P(0, 0).z, 0.26, 0.26, y0, y1, DARK); { const p = P(0, 0); m.box(p.x, p.z, 0.22, 2.5, arm - 0.13, arm + 0.13, DARK); }
  m.fine(() => { for (const [x, y, rz] of [[0, y1, 0], [1.25, arm, -Math.PI / 2], [-1.25, arm, Math.PI / 2]]) for (const q of [-0.9, 0, 0.9]) m.crocket(tr(f, x, y, z).multiply(new THREE.Matrix4().makeRotationZ(rz + q)), 0.36, DARK); for (const e of [-1, 1]) for (const x of [0.4, 0.8]) for (const s of [0, Math.PI]) m.crocket(tr(f, e * x, arm, z).multiply(new THREE.Matrix4().makeRotationZ(s)), 0.2, DARK); });
}
