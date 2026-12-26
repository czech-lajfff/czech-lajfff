// Prašná brána podrobně: stupňovité portály s žebrovou klenbou, trůnící králové, andělé se zlatými křídly, oslí hřbety
// s kraby, horní arkáda s visutými svorníky, cimbuří s kružbou a břidlicová střecha. Rozměry sdílí s běžným modelem
// (powderPlan.ts), členění je podle fotografií. Sochy a znaky jsou obecné, bez podoby skutečných osob a erbů.
import * as THREE from 'three';
import { AXIS, BODY, BRIDGE, DORMERS, EAVES, FACES, GATE, ORIEL, RIDGE, STAIR, TOP_ARCHES, TURRETS, TURRET_R, WALK_TOP, Y, gateArch, ogee, roofSideX } from '../../powderPlan';
import { GLASS, GOLD, IRON, SLATE, bracket, dormer, gargoyle, shield, slab } from './gothic';
import { KIND, at, foil, gothicArch, jambs, ngon, rect, roundArch, shift, type Mason, type P2, type Profile, type Stone } from './mason';
import { leaf, star } from './ornament';
import { V, block, bud, scaled, tr } from './palace';
import { place, type Statues } from './statues';

const WALL: Stone = { color: '#66625b', kind: KIND.ashlar, soot: 0.42 }, FIELD: Stone = { color: '#797164', kind: KIND.ashlar, soot: 0.3 }, TRIM: Stone = { color: '#534f49', soot: 0.46 }, DARK: Stone = { color: '#45423d', soot: 0.5 }, FIGURE: Stone = { color: '#4e4a44', soot: 0.4 };
const ROOF: Stone = { ...SLATE, color: '#41464b' }, LEAD: Stone = { color: '#5a6266', kind: KIND.paint, rough: 0.55, metal: 0.3 }, HOLE: Stone = { color: '#131211', kind: KIND.paint }, RUST: Stone = { ...IRON, color: '#54302b' };
/** most z let 1905–1911: světlejší pískovec, dole lomové zdivo */
const SAND: Stone = { color: '#8d8371', kind: KIND.ashlar, soot: 0.34 }, RUBBLE: Stone = { color: '#756d60', kind: KIND.ashlar, soot: 0.45 }, WOOD: Stone = { color: '#4a2f22', kind: KIND.paint, rough: 0.6 };
type Face = (typeof FACES)[number];
const MOULD: Profile = [[-0.04, 0], [-0.04, 0.1], [0.05, 0.17], [0.13, 0.1], [0.18, 0.13], [0.24, 0]];
const HOOD: Profile = [[0, 0], [0, 0.16], [0.07, 0.24], [0.16, 0.2], [0.22, 0.06], [0.24, 0]];
const STRING: Profile = [[0, -0.18], [0.1, -0.12], [0.2, 0.02], [0.2, 0.08], [0, 0.26]];
/** uzavřený otvor z oblouku od pravé paty k levé a prahu ve výšce y0 */
const hole = (path: readonly (readonly [number, number])[], y0: number): P2[] => [[path[path.length - 1][0], y0], [path[0][0], y0], ...path.map(([x, y]) => [x, y] as P2)];

/** socha; zblízka plná, z dálky hrubá. Andělům se zlatí křídla za rameny. */
function saint(m: Mason, st: Statues, id: string, f: THREE.Matrix4, size: number): void {
  if (!st.has(id)) return;
  const g = scaled(f, size), s = id === 'andel' ? (p: THREE.Vector3): Stone => (p.z < -0.1 && p.y > 0.55 && Math.abs(p.x) > 0.13 ? GOLD : FIGURE) : FIGURE;
  m.fine(() => place(m, st, id, g, s)); m.far(() => place(m, st, `${id}~`, g, s));
}
/** osmiboká listová konzola pod sochou */
export function console8(m: Mason, f: THREE.Matrix4, y: number, r: number, h: number, out = 0.34): void {
  const p = V(0, 0, out).applyMatrix4(f);
  m.loft(p.x, p.z, [[0.04, y - h], [r * 0.4, y - h * 0.8], [r * 0.62, y - h * 0.45], [r, y - h * 0.22], [r, y - h * 0.06], [r * 0.92, y]], 8, TRIM);
  m.prism(ngon(p.x, p.z, r * 0.92, 8), y - 0.01, y, TRIM);
  m.fine(() => { for (let i = -2; i <= 2; i++) bud(m, tr(f, 0, y - h * 0.62, out).multiply(at(0, 0, 0, i * 0.7)).multiply(at(0, 0, r * 0.5)), r * 0.55, h * 0.42, r * 0.35, DARK); });
}
/** kraby podél lomené čáry v rovině stěny */
export function crockets(m: Mason, f: THREE.Matrix4, path: readonly (readonly [number, number])[], step: number, size: number, off: number, z: number, s: Stone = TRIM): void {
  let d = step * 0.5;
  m.fine(() => { for (let i = 1; i < path.length; i++) {
    const [ax, ay] = path[i - 1], [bx, by] = path[i], l = Math.hypot(bx - ax, by - ay), ux = (bx - ax) / l, uy = (by - ay) / l;
    for (; d < l; d += step) { const x = ax + ux * d + uy * off, y = ay + uy * d - ux * off; m.crocket(tr(f, x, y, z).multiply(new THREE.Matrix4().makeRotationZ(Math.atan2(-ux, uy))).multiply(at(0, 0, 0, Math.PI / 2)), size, s); }
    d -= l;
  } });
}
const top = (m: Mason, f: THREE.Matrix4, x: number, y: number, z: number, size: number, s: Stone = TRIM): void => { const p = V(x, y, z).applyMatrix4(f); m.fine(() => m.finial(p.x, p.y, p.z, size, s)); };
const spike = (m: Mason, f: Face, g: THREE.Matrix4, x: number, z: number, y: number, w: number, h: number, shaft: number, n: number): void => { const p = V(x, 0, z).applyMatrix4(g); m.pinnacle(p.x, p.z, y, w, h, TRIM, shaft, f.yaw, n); };

/** obdélné okno: odstupněné ostění s pruty, sklo v olovu, příčník */
function pane(m: Mason, f: THREE.Matrix4, x: number, y0: number, y1: number, w: number, depth = 0.55, lights = 2): P2[] {
  const g = tr(f, x, 0), o = slab(w + 0.6, y0 - 0.1, y1 + 0.3), i = slab(w, y0, y1);
  m.reveal(g, o, 0, -0.22, TRIM); m.wall(g, o, [i], TRIM, -0.22); m.reveal(g, i, -0.22, -depth, TRIM); m.panel(g, i, -depth + 0.02, GLASS);
  m.fine(() => {
    for (const e of [-1, 1]) for (const [q, z, r] of [[w / 2 + 0.24, -0.03, 0.07], [w / 2 + 0.08, -0.16, 0.055]]) m.rod(V(e * q, y0, z).applyMatrix4(g), V(e * q, y1 + 0.24, z).applyMatrix4(g), r, TRIM, 6);
    for (let k = 1; k < lights; k++) block(m, g, -w / 2 + k * w / lights - 0.05, -w / 2 + k * w / lights + 0.05, y0, y1, -depth, -depth + 0.18, TRIM);
    for (let k = 1; k < 6; k++) m.rod(V(-w / 2, y0 + (y1 - y0) * k / 6, -depth + 0.06).applyMatrix4(g), V(w / 2, y0 + (y1 - y0) * k / 6, -depth + 0.06).applyMatrix4(g), 0.014, IRON, 4);
  });
  m.trim(g, [[w / 2 + 0.45, y0 - 0.1], [-w / 2 - 0.45, y0 - 0.1]].reverse() as P2[], [[-0.16, 0], [0.02, 0.18], [0.08, 0.14], [0.12, 0]], TRIM);
  return shift(o, x, 0);
}

/** nízké pole s trůnícím králem a znaky zemí */
function throne(m: Mason, st: Statues, f: THREE.Matrix4, e: number): P2[] {
  const a = AXIS.lowW / 2, x = e * AXIS.low, g = tr(f, x, 0), rise = Y.lowTop - Y.lowSpring, arc = Array.from({ length: 17 }, (_, i): P2 => [a * Math.cos(Math.PI * i / 16), Y.lowSpring + rise * Math.sin(Math.PI * i / 16)]), o = hole(arc, Y.bandTop + 0.3);
  m.reveal(g, o, 0, -0.32, TRIM); m.panel(g, o, -0.32, FIELD);
  m.trim(g, [[a, Y.bandTop + 0.3], ...arc, [-a, Y.bandTop + 0.3]], HOOD, TRIM);
  crockets(m, g, arc, 0.42, 0.3, 0.24, 0.1);
  m.trim(g, [[-a, Y.bandTop + 0.3], [a, Y.bandTop + 0.3]], [[-0.02, -0.3], [0.05, 0.05], [0.12, 0.05], [0.18, -0.3]], TRIM);
  // sokl s hlavicí, na něm král
  block(m, g, -0.36, 0.36, Y.bandTop + 0.3, 12.55, -0.32, 0.22, TRIM); block(m, g, -0.5, 0.5, 12.55, 12.8, -0.32, 0.36, TRIM); block(m, g, -0.46, 0.46, Y.bandTop + 0.3, 11.4, -0.32, 0.3, TRIM);
  m.fine(() => { m.trim(tr(g, 0, 0, 0.22), slab(0.5, 11.55, 12.4), [[0, 0], [0, 0.05], [0.05, 0.05], [0.07, 0]], DARK, true); for (const q of [-0.3, 0, 0.3]) bud(m, tr(g, q, 12.3, 0.24), 0.26, 0.3, 0.12, DARK); });
  saint(m, st, 'kral', tr(g, 0, 12.8, 0.05), 1.18);
  // baldachýn nad králem
  { const c = V(0, 0, 0.02).applyMatrix4(g); m.loft(c.x, c.z, [[0.5, 14.95], [0.55, 15.05], [0.5, 15.2], [0.2, 15.45], [0.05, 16]], 8, TRIM); }
  for (const s of [-1, 1]) for (const [y, k] of [[13.75, 0], [12.15, 1]]) shield(m, tr(g, s * 1.2, y, -0.31), 0.58, k ? '#6b5d4c' : '#74644f', '#4a4036', (k + (s > 0 ? 2 : 0) + (e > 0 ? 1 : 0)) % 4);
  return shift(o, x, 0);
}

/** výklenek pod oslím hřbetem s andělem */
function angelNiche(m: Mason, st: Statues, f: THREE.Matrix4, u: number): P2[] {
  const g = tr(f, u, 0), w = AXIS.nicheW - 0.34, path = ogee(w, Y.nicheSpring, Y.nicheTop - 0.3, 8), o = hole(path, Y.niche + 0.3);
  m.reveal(g, o, 0, -0.3, TRIM); m.panel(g, o, -0.3, FIELD);
  m.trim(g, [[w / 2, Y.niche + 0.3], ...path, [-w / 2, Y.niche + 0.3]] as P2[], MOULD, TRIM);
  crockets(m, g, path, 0.4, 0.26, 0.22, 0.08); top(m, g, 0, Y.nicheTop + 0.1, 0.12, 0.42);
  console8(m, tr(g, 0, 0, -0.2), 17.95, 0.3, 0.7, 0.3); saint(m, st, 'andel', tr(g, 0, 17.95, 0.08), 0.82);
  return shift(o, u, 0);
}

/** prostřední okno prvního patra: listový rám, znak na soklu a krabový štít s kružbou */
function mainWindow(m: Mason, f: THREE.Matrix4): P2[] {
  const h = pane(m, f, 0, Y.window, Y.windowTop, AXIS.win, 0.65), y1 = Y.windowTop + 0.3, W = 1.62;
  for (const e of [-1, 1]) {
    block(m, f, e * W - 0.17, e * W + 0.17, Y.window - 0.1, y1 + 0.35, 0, 0.16, TRIM);
    m.fine(() => { for (let i = 0; i < 11; i++) leaf(m, tr(f, e * W, Y.window + i * 0.41, 0.16), 0.3, 0.42, 0.1, DARK); });
    spike(m, FACES[0], f, e * (W + 0.32), 0.18, Y.window - 0.2, 0.26, 7.2, 0.68, 5);
  }
  block(m, f, -W - 0.2, W + 0.2, y1, y1 + 0.34, 0, 0.22, TRIM); block(m, f, -W - 0.35, W + 0.35, Y.window - 0.42, Y.window - 0.1, 0, 0.42, TRIM);
  m.fine(() => { for (let i = -4; i <= 4; i++) bud(m, tr(f, i * 0.36, y1 + 0.02, 0.22), 0.3, 0.3, 0.1, DARK); });
  // sokl se znakem
  block(m, f, -1.35, 1.35, Y.bandTop + 0.25, Y.window - 0.42, 0, 0.18, TRIM); shield(m, tr(f, 0, 12, 0.18), 0.85, '#6b5d4c', '#463d34', 2);
  m.fine(() => { for (const e of [-1, 1]) for (let i = 0; i < 3; i++) leaf(m, tr(f, e * (0.7 + i * 0.22), 11.3 + i * 0.3, 0.18), 0.4, 0.75, 0.2, DARK); });
  // štít
  const b = y1 + 0.34, gable: P2[] = [[W - 0.1, b], [0.85, b + 1.2], [0.36, b + 2.5], [0, Y.gable], [-0.36, b + 2.5], [-0.85, b + 1.2], [-W + 0.1, b]];
  m.panel(f, gable, 0.1, FIELD); m.trim(f, gable, [[-0.05, 0], [-0.05, 0.2], [0.06, 0.3], [0.17, 0.22], [0.2, 0]], TRIM);
  crockets(m, f, gable, 0.42, 0.32, 0.18, 0.16); top(m, f, 0, Y.gable + 0.15, 0.16, 0.5);
  m.fine(() => { for (const [x, y, r] of [[0, b + 0.72, 0.52], [-0.72, b + 0.42, 0.3], [0.72, b + 0.42, 0.3], [0, b + 1.75, 0.32]]) m.trim(tr(f, 0, 0, 0.1), foil(x, y, r, 4, 5), [[0, 0], [0, 0.1], [0.06, 0.1], [0.08, 0]], TRIM, true); });
  return h;
}

/** sdružené sloupky mezi poli: hlavice s věncem a vysoká krabová fiála přes římsu */
function pier(m: Mason, f: THREE.Matrix4, u: number): void {
  for (const [d, z, r] of [[0, 0.22, 0.16], [-0.24, 0.1, 0.12], [0.24, 0.1, 0.12]]) m.rod(V(u + d, 16.6, z).applyMatrix4(f), V(u + d, 18.6, z).applyMatrix4(f), r, TRIM, 8);
  const p = V(u, 0, 0.12).applyMatrix4(f);
  m.loft(p.x, p.z, [[0.1, 16.1], [0.36, 16.5], [0.42, 16.62], [0.36, 16.75]], 8, TRIM); m.loft(p.x, p.z, [[0.32, 18.4], [0.4, 18.6], [0.36, 18.9], [0.5, 19.2], [0.5, 19.35], [0.3, 19.5]], 8, TRIM);
  m.fine(() => { for (let i = -2; i <= 2; i++) bud(m, tr(f, u, 18.7, 0.12).multiply(at(0, 0, 0, i * 0.75)).multiply(at(0, 0, 0.34)), 0.3, 0.5, 0.16, DARK); });
  spike(m, FACES[0], f, u, 0.2, 19.4, 0.44, 7.0, 0.52, 7);
}

/** bohaté průčelí k náměstí a do Celetné */
function front(m: Mason, st: Statues, F: Face, f: THREE.Matrix4, seed: number): P2[][] {
  const holes: P2[][] = [mainWindow(m, f)];
  // portál: vnější šambrána, ustoupený stupeň, světlý líc
  const g = tr(f, F.gate, 0), under = (p: P2[]): P2[] => hole(p, -m.under + 0.02), outer = under(gateArch(0.5, 12)), inner = under(gateArch(0, 12));
  m.reveal(g, outer, 0, -0.4, TRIM); m.wall(g, outer, [inner], TRIM, -0.4); m.reveal(g, inner, -0.4, -1.1, TRIM);
  const line = gateArch(0.5, 12); m.trim(g, [[line[0][0], -m.under], ...line, [line[line.length - 1][0], -m.under]], HOOD, TRIM);
  m.fine(() => { for (const [q, z] of [[0.38, -0.12], [0.2, -0.28]]) { const a = gateArch(q, 12), pts = [[a[0][0], 0] as P2, ...a, [a[a.length - 1][0], 0] as P2]; m.trim(tr(g, 0, 0, z), pts, [[-0.07, 0], [-0.05, 0.08], [0.05, 0.08], [0.07, 0]], TRIM); } });
  crockets(m, g, line.slice(2, -2), 0.5, 0.36, 0.24, 0.1); top(m, g, 0, 9.98, 0.2, 0.4);
  for (const e of [-1, 1]) {
    holes.push(throne(m, st, f, e));
    for (const u of AXIS.niche) holes.push(angelNiche(m, st, f, e * u));
    pier(m, f, e * AXIS.pier);
    holes.push(pane(m, f, e * AXIS.upper, Y.upper, Y.upperTop, AXIS.upperW));
    // štíhlý sloupek uprostřed okna s andílkem, vedle okna drobný světec
    const s = e * AXIS.upper; m.rod(V(s, Y.string, 0.2).applyMatrix4(f), V(s, 27.1, 0.2).applyMatrix4(f), 0.09, TRIM, 8);
    console8(m, tr(f, s, 0), 27.5, 0.3, 0.5, 0.28); saint(m, st, 'andel', tr(f, s, 27.5, 0.28), 0.68);
    const q = e * 0.72; m.rod(V(q, Y.string + 0.6, 0.16).applyMatrix4(f), V(q, 24.3, 0.16).applyMatrix4(f), 0.12, TRIM, 8); console8(m, tr(f, q, 0), 24.6, 0.3, 0.4, 0.26); saint(m, st, e > 0 ? 'josef' : 'svetice', tr(f, q, 24.6, 0.28), 0.76);
    // čtvrtkruhový krabový oblouk k nároží
    const arc: P2[] = Array.from({ length: 7 }, (_, i): P2 => { const t = i / 6; return [e * (4.5 + 2.3 * t), 22.3 + 2.3 * t * t]; }), path = e > 0 ? [...arc].reverse() : arc;
    m.trim(f, path, HOOD, TRIM); crockets(m, f, path, 0.42, 0.28, 0.22, 0.12); top(m, f, e * 6.75, 24.8, 0.25, 0.42);
    // nárožní sloupek se světcem
    m.rod(V(e * 6.62, 24.6, 0.22).applyMatrix4(f), V(e * 6.62, 28.2, 0.22).applyMatrix4(f), 0.17, TRIM, 8); console8(m, tr(f, e * 6.62, 0), 28.6, 0.34, 0.45, 0.24);
    saint(m, st, (seed + (e > 0 ? 1 : 0)) % 2 ? 'kniha' : 'svetice', tr(f, e * 6.62, 28.6, 0.28), 0.95);
  }
  // velký oslí hřbet uprostřed přetíná římsu
  const big = ogee(6.6, Y.string - 1.7, Y.peak, 10); m.trim(f, big, HOOD, TRIM); crockets(m, f, big, 0.42, 0.34, 0.24, 0.12); top(m, f, 0, Y.peak + 0.2, 0.2, 0.6);
  // velcí světci mezi okny
  AXIS.saints.forEach((u, i) => { const y = u ? 27.4 : 26.9; console8(m, tr(f, u, 0), y, 0.44, 0.75, 0.4); saint(m, st, i === 1 ? 'salvator' : (seed + i) % 4 < 2 ? 'biskup' : 'kniha', tr(f, u, y, 0.42), 1.12); });
  return holes;
}

/** hladká boční stěna: dvě okna; na severu arkýřová věžička schodiště */
function side(m: Mason, F: Face, f: THREE.Matrix4): P2[][] {
  const u = F.z > 0 ? -AXIS.side : AXIS.side, holes = [pane(m, f, u, 13.8, 17.5, 1.2, 0.6, 1), pane(m, f, u, Y.upper, Y.upperTop, 1.3, 0.6, 2)];
  if (F.z < 0) {
    const { u: x, y0, y1 } = ORIEL;
    block(m, f, x - 0.75, x + 0.75, y0, y1, 0, 0.7, WALL);
    for (const [y, a] of [[y0, 0.75], [y0 - 0.35, 0.6], [y0 - 0.7, 0.4]]) block(m, f, x - a, x + a, y - 0.35, y, 0, a * 0.93, TRIM);
    block(m, f, x - 0.85, x + 0.85, y1 - 0.2, y1, 0, 0.8, TRIM); spike(m, F, f, x, 0.35, y1, 0.9, ORIEL.top - y1, 0.15, 5);
    m.fine(() => { const h = shift(slab(0.35, 0, 1.3), x, 20.4); m.trim(tr(f, 0, 0, 0.7), h, [[0, 0], [0, 0.06], [0.08, 0.06], [0.1, 0]], TRIM, true); m.panel(f, h, 0.71, HOLE); });
  }
  return holes;
}

/** šest oslích hřbetů s visutými svorníky pod ochozem */
function arcadeTop(m: Mason, F: Face, f: THREE.Matrix4): void {
  const step = (F.w - 1.3) / TOP_ARCHES;
  for (let i = 0; i < TOP_ARCHES; i++) {
    const u = (i - (TOP_ARCHES - 1) / 2) * step, path = ogee(step - 0.3, Y.spring, Y.tip - 0.25, 7), g = tr(f, u, 0);
    m.trim(g, path, [[-0.12, 0], [-0.12, 0.2], [-0.02, 0.36], [0.1, 0.36], [0.15, 0.22], [0.15, 0]], TRIM);
    crockets(m, g, path.slice(3, -3), 0.42, 0.25, 0.14, 0.2); top(m, g, 0, Y.tip - 0.05, 0.22, 0.42);
    if (!i) continue;
    // svorník: dřík ke styku oblouků a visutá hlavice
    const x = -step / 2, p = V(x, 0, 0.24).applyMatrix4(g);
    m.prism(rect(p.x, p.z, 0.34, 0.34), Y.pendant + 0.2, Y.spring + 0.7, TRIM); m.loft(p.x, p.z, [[0.06, Y.pendant - 0.4], [0.3, Y.pendant - 0.12], [0.38, Y.pendant + 0.05], [0.38, Y.pendant + 0.22], [0.28, Y.pendant + 0.32]], 8, DARK);
    m.fine(() => { for (let k = -2; k <= 2; k++) bud(m, tr(g, x, Y.pendant - 0.05, 0.24).multiply(at(0, 0, 0, k * 0.75)).multiply(at(0, 0, 0.32)), 0.24, 0.32, 0.12, DARK); });
  }
}

/** římsa s listovcem, parapet: dole čtyřlisty, nahoře střídavě průhledy a pole s kružbou */
function parapet(m: Mason, F: Face): void {
  const out = 0.42, o = at(F.x + Math.sin(F.yaw) * out, 0, F.z + Math.cos(F.yaw) * out, F.yaw), w = F.w + 2 * out - 1.4, n = 11, c = w / n, holes: P2[][] = [], y = Y.cornice + 0.1;
  for (let i = 1; i < n; i += 2) holes.push(shift(slab(c * 0.62, 36.8, 37.75), (i - (n - 1) / 2) * c, 0));
  m.plate(o, slab(w, y, Y.parapet - 0.12), holes, -0.3, 0, TRIM, true);
  m.fine(() => {
    for (let i = 0; i < n; i++) {
      const x = (i - (n - 1) / 2) * c, q: Profile = [[-0.02, 0], [-0.02, 0.07], [0.04, 0.09], [0.08, 0]];
      m.panel(o, foil(x, 36.1, 0.42, 4, 5), 0.01, HOLE); m.trim(o, foil(x, 36.1, 0.42, 4, 5), q, TRIM, true);
      if (i % 2) { m.trim(o, slab(c * 0.62, 36.8, 37.75).map(([a, b]) => [a + x, b] as P2), q, TRIM, true); continue; }
      const h = shift(gothicArch(c * 0.6, 0.45, 0.95, 4), x, 36.75); m.panel(o, h, 0.01, HOLE); m.trim(o, h, q, TRIM, true); m.trim(o, foil(x, 37.18, 0.2, 3, 4), q, TRIM, true);
    }
    for (let i = 0; i < 26; i++) m.crocket(tr(o, (i - 12.5) * w / 26, 35.05, -0.02), 0.27, DARK);
  });
}

/** nárožní věžička: konzola, volné sloupky, tělo s kružbou, břidlicový jehlan a zlacená koule s korouhví */
function turret(m: Mason, x: number, z: number): void {
  const r = TURRET_R, sx = Math.sign(x), sz = Math.sign(z);
  bracket(m, x, z, 30, 31.1, 0.92, 8, DARK, 3); m.prism(ngon(x, z, 0.94, 8), 31.1, 31.25, TRIM);
  for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 + Math.PI / 8, px = x + Math.sin(a) * 0.8, pz = z + Math.cos(a) * 0.8; if (Math.abs(px) > BODY.x || Math.abs(pz) > BODY.z) m.rod(V(px, 31.2, pz), V(px, 34.4, pz), 0.09, TRIM, 7); }
  bracket(m, x, z, 34.1, Y.cornice, r, 8, DARK, 3);
  m.prism(ngon(x, z, r * 0.84, 8), Y.cornice, Y.parapet, HOLE, false);
  const ap = r * Math.cos(Math.PI / 8), w = 2 * r * Math.sin(Math.PI / 8);
  for (let i = 0; i < 8; i++) { const f = at(x, 0, z, i * Math.PI / 4).multiply(at(0, 0, ap)); m.plate(f, slab(w, Y.cornice, Y.parapet), [foil(0, 36.05, w * 0.42, 4, 4), shift(gothicArch(w * 0.62, 0.62, 0.95, 4), 0, 36.75)], -0.12, 0, TRIM); }
  for (const y of [Y.cornice, 36.6, Y.parapet]) m.course(ngon(x, z, r, 8), [[0, -0.12], [0.09, -0.04], [0.12, 0.05], [0, 0.12]], y, DARK);
  gargoyle(m, at(x + sx * 0.7, Y.cornice + 0.1, z + sz * 0.7, Math.atan2(sx, sz)), 0.95, DARK);
  m.loft(x, z, [[r * 0.8, Y.parapet], [r * 1.16, Y.parapet + 0.05], [r * 0.92, Y.parapet + 0.6], [0.1, Y.cone]], 8, ROOF);
  m.loft(x, z, [[0.16, Y.cone - 0.1], [0.2, Y.cone + 0.1], [0.12, Y.cone + 0.5], [0.09, Y.cone + 1.3]], 8, GOLD);
  m.ball(x, Y.cone + 1.45, z, 0.2, GOLD, 14); vane(m, x, z, Y.cone + 1.6, Y.ball, 0.5, sx * sz > 0);
}
/** tyč s křížovou růžicí a korouhvička nebo hvězda */
export function vane(m: Mason, x: number, z: number, y0: number, y1: number, size: number, flag: boolean): void {
  m.rod(V(x, y0, z), V(x, y1, z), 0.035, RUST, 6, 0.015);
  m.fine(() => {
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2, y = y0 + (y1 - y0) * 0.42; m.rod(V(x, y - 0.12, z), V(x + Math.sin(a) * size * 0.5, y + 0.1, z + Math.cos(a) * size * 0.5), 0.02, RUST, 5); m.ball(x + Math.sin(a) * size * 0.5, y + 0.1, z + Math.cos(a) * size * 0.5, 0.045, GOLD, 6); }
    if (flag) for (const e of [0, Math.PI]) m.panel(at(x, y1 - size * 0.55, z, e), e ? [[-size, 0], [0, 0], [0, size * 0.45], [-size, size * 0.45]] : [[0, 0], [size, 0], [size, size * 0.45], [0, size * 0.45]], 0.01, GOLD);
    else for (const a of [0, Math.PI / 2]) star(m, at(x, y1 - 0.12, z, a), size * 0.4, GOLD, 4, 0.3);
  });
}

function roof(m: Mason): void {
  const { x0, x1, z0, z1 } = RIDGE, a = V(x1, Y.ridge, z1), b = V(x0, Y.ridge, z0), E = EAVES.map(([p, q]) => V(p, Y.eaves, q));
  m.prism(EAVES, WALK_TOP.ultra, Y.eaves, ROOF, false);
  m.quad(E[7], E[0], a, b, ROOF); m.quad(E[3], E[4], b, a, ROOF);
  for (const [i, j, t] of [[0, 1, a], [1, 2, a], [2, 3, a], [4, 5, b], [5, 6, b], [6, 7, b]] as const) m.tri(E[i], E[j], t, ROOF);
  E.forEach((e, i) => m.rod(e, i < 4 ? a : b, 0.05, LEAD, 6));
  // olověný hřeben, kovaná mříž, zlacené hroty
  const midX = (x0 + x1) / 2, length = Math.hypot(x1 - x0, z1 - z0), yaw = Math.atan2(x1 - x0, z1 - z0);
  m.box(midX, (z0 + z1) / 2, 0.42, length + 0.3, Y.ridge - 0.12, Y.ridge + 0.1, { color: '#6f9c86', rough: 0.6 }, yaw);
  const g = at(midX, 0, (z0 + z1) / 2, Math.PI / 2 + yaw), L = length / 2 - 0.15, n = 7;
  m.fine(() => {
    for (const y of [Y.ridge + 0.22, Y.ridge + 0.95]) m.rod(V(-L, y, 0).applyMatrix4(g), V(L, y, 0).applyMatrix4(g), 0.025, RUST, 5);
    for (let i = 0; i <= n; i++) {
      const q = -L + 2 * L * i / n; m.rod(V(q, Y.ridge, 0).applyMatrix4(g), V(q, Y.crest, 0).applyMatrix4(g), 0.022, RUST, 5); m.ball(...V(q, Y.crest, 0).applyMatrix4(g).toArray(), 0.05, RUST, 6);
      if (i < n) { const c = q + L / n; for (const r of [0, Math.PI]) star(m, tr(g, c, Y.ridge + 0.58, 0).multiply(at(0, 0, 0, r)), 0.26, RUST, 4, 0.35); }
    }
  });
  m.far(() => { for (const e of [0, Math.PI]) m.panel(g.clone().multiply(at(0, 0, 0, e)), slab(2 * L, Y.ridge + 0.6, Y.ridge + 0.85), 0.01, RUST); });
  for (const [x, z] of [[x0, z0], [x1, z1]]) { m.loft(x, z, [[0.17, Y.ridge - 0.1], [0.12, Y.ridge + 0.5], [0.08, Y.ridge + 2.1]], 8, GOLD); m.ball(x, Y.ridge + 2.3, z, 0.29, GOLD, 18); vane(m, x, z, Y.ridge + 2.5, Y.vane, 0.7, z === z1); }
  // vikýře k náměstí a do Celetné
  for (const e of [-1, 1]) for (const y of DORMERS) {
    const px = roofSideX(e, y) + e * 0.35, f = at(px, y, 0.1, e * Math.PI / 2);
    dormer(m, f, 0.95, 1.35, 1.1, TRIM, ROOF); crockets(m, f, [[0.6, 1.25], [0, 2.0], [-0.6, 1.25]], 0.32, 0.2, 0.04, 0); m.rod(V(px, y + 1.7, 0.1), V(px, y + 2.6, 0.1), 0.04, GOLD, 6, 0.015); m.ball(px, y + 2.2, 0.1, 0.1, GOLD, 10);
  }
  // nízké sedlové stříšky od věžiček
  for (const [tx, tz] of TURRETS) {
    const cx = tx < 0 ? -3.2 : 4.2, cz = tz < 0 ? -3.4 : 3.6, l = Math.hypot(cx - tx, cz - tz), nx = -(cz - tz) / l * 0.85, nz = (cx - tx) / l * 0.85, P = (x0: number, y: number, z0_: number) => V(x0, y, z0_);
    m.quad(P(tx + nx, 36.3, tz + nz), P(cx + nx, 36.3, cz + nz), P(cx, 37.6, cz), P(tx, 37.6, tz), ROOF); m.quad(P(tx, 37.6, tz), P(cx, 37.6, cz), P(cx - nx, 36.3, cz - nz), P(tx - nx, 36.3, tz - nz), ROOF); m.rod(P(tx, 37.6, tz), P(cx, 37.6, cz), 0.045, LEAD, 6);
  }
}

/** průjezd: hladké stěny, lomená klenba a síť žeber se svorníky */
function passage(m: Mason): void {
  const f = at(BODY.x, 0, (GATE.z0 + GATE.z1) / 2, Math.PI / 2), L = 2 * BODY.x, arc = gateArch(0, 12);
  m.reveal(f, hole(arc, -m.under + 0.02), -1.1, -L + 1.1, WALL);
  const n = 3, bay = (L - 2.2) / n, rib: Profile = [[0.02, -0.16], [-0.14, -0.12], [-0.24, 0], [-0.14, 0.12], [0.02, 0.16]];
  for (let i = 0; i <= n; i++) m.trim(tr(f, 0, 0, -1.1 - i * bay), arc, rib, TRIM);
  for (let i = 0; i <= n; i++) for (const e of [-1, 1]) { const p = V(e * (arc[0][0] - 0.1), 0, -1.1 - i * bay).applyMatrix4(f); m.loft(p.x, p.z, [[0.03, 3.6], [0.2, 4.1], [0.32, 4.4], [0.32, 4.6]], 8, TRIM); }
  // úhlopříčná žebra a vrcholová žebra
  m.fine(() => {
    for (let i = 0; i < n; i++) for (const e of [1, -1]) for (let j = 1; j < arc.length; j++) { const q = (k: number) => V(e * arc[k][0] * 0.975, arc[k][1] - 0.08, -1.1 - (i + k / (arc.length - 1)) * bay).applyMatrix4(f); m.rod(q(j - 1), q(j), 0.12, TRIM, 6); }
    for (let i = 0; i < n; i++) { const p = V(0, GATE.apex - 0.2, -1.1 - (i + 0.5) * bay).applyMatrix4(f); m.ball(p.x, p.y, p.z, 0.3, TRIM, 10, 0.6); }
    m.rod(V(0, GATE.apex - 0.08, -1.1).applyMatrix4(f), V(0, GATE.apex - 0.08, -L + 1.1).applyMatrix4(f), 0.12, TRIM, 6);
  });
}

function stairs(m: Mason): void {
  const { x, z, r } = STAIR, p = ngon(x, z, r, 8);
  m.prism(p, -m.under, Y.stairs, WALL, false);
  for (const y of [Y.band + 0.3, Y.stairs - 0.3]) m.course(p, STRING, y, TRIM);
  m.loft(x, z, [[r * 0.9, Y.stairs - 0.08], [r * 1.12, Y.stairs - 0.05], [r * 0.9, Y.stairs + 0.4], [0.05, Y.stairs + 1.9]], 8, ROOF); m.ball(x, Y.stairs + 1.95, z, 0.13, GOLD, 10);
  m.fine(() => { for (let i = 0; i < 4; i++) { const f = at(x, 0, z, Math.PI + (i % 2 ? 1 : -1) * Math.PI / 4).multiply(at(0, 0, r * Math.cos(Math.PI / 8))), h = shift(slab(0.22, 0, 0.8), 0, 2.4 + i * 3); m.panel(f, h, 0.01, HOLE); m.trim(f, h, [[0, 0], [0, 0.05], [0.09, 0.05], [0.11, 0]], TRIM, true); } });
}

/** Krytý most do Obecního domu: lomové zdivo s kvádrovým obloukem, znak nad vrcholem, lodžie se sloupky, konzolová římsa
 *  a dekorativní cimbuří. Hlavy a znaky jsou obecné tvary. */
function bridge(m: Mason): void {
  const B = BRIDGE, a = B.arch, cx = (B.x0 + B.x1) / 2, zc = (B.z0 + B.z1) / 2, L = B.x1 - B.x0, H = (B.z1 - B.z0) / 2, half = (a.z1 - a.z0) / 2, D = 1.2;
  const off = (a.z0 + a.z1) / 2 - zc, arc = Array.from({ length: 17 }, (_, i) => { const t = Math.PI * i / 16; return [half * Math.cos(t), a.hs + (a.crown - a.hs) * Math.sin(t)] as P2; });
  for (const e of [-1, 1]) {
    // u roste u čela do náměstí proti ose z, u čela do Celetné po ní
    const f = at(e > 0 ? B.x1 : B.x0, 0, zc, e * Math.PI / 2), q = -e * off, under = arc.map(([x, y]) => [x + q, y] as P2), holes = [-1, 0, 1].map((i) => shift(roundArch(B.w, B.spring - B.sill, 14), i * B.bay, B.sill));
    m.wall(f, [[-H, -m.under], [under[16][0], -m.under], ...[...under].reverse(), [under[0][0], -m.under], [H, -m.under], [H, B.sill - 0.3], [-H, B.sill - 0.3]], [], RUBBLE);
    m.wall(f, slab(2 * H, B.sill - 0.3, B.cornice), holes, SAND);
    // kvádrový oblouk nad ulicí
    m.trim(f, [[under[0][0], a.hs - 1.6], ...under, [under[16][0], a.hs - 1.6]], [[0, 0], [0, 0.1], [0.42, 0.1], [0.46, 0.16], [0.54, 0.14], [0.56, 0]], SAND);
    // lodžie: špalety, strop a zasklení v hloubce
    const W = 3 * B.bay + 0.3, up = B.spring + 0.9, shade: Stone = { ...FIELD, ao: 0.75 };
    m.panel(f, slab(W, B.sill, up), -D, shade); m.panel(tr(f, 0, up, 0).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2)), slab(W, -D, 0), 0, shade);
    for (const s of [-1, 1]) m.panel(tr(f, s * W / 2, 0, 0).multiply(at(0, 0, 0, -s * Math.PI / 2)), [[s > 0 ? -D : 0, B.sill], [s > 0 ? 0 : D, B.sill], [s > 0 ? 0 : D, up], [s > 0 ? -D : 0, up]], 0, shade);
    m.panel(tr(f, 0, B.sill, 0).multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2)), slab(3 * B.bay + 0.3, 0, D), 0, TRIM);
    holes.forEach((o, i) => {
      m.reveal(f, o, 0, -0.42, SAND); m.trim(f, jambs(o), [[0, 0], [0, 0.06], [0.1, 0.1], [0.12, 0.04], [0.14, 0]], TRIM);
      const g = shift(roundArch(B.w * 0.86, 1.15, 10), (i - 1) * B.bay, B.sill + 0.05); m.panel(f, g, -D + 0.02, GLASS); m.trim(f, g, [[-0.03, -D + 0.02], [-0.03, -D + 0.1], [0.06, -D + 0.1], [0.08, -D + 0.02]], WOOD, true);
      m.fine(() => { const x = (i - 1) * B.bay; block(m, f, x - 0.03, x + 0.03, B.sill, B.spring + 0.4, -D + 0.02, -D + 0.08, WOOD); block(m, f, x - B.w * 0.43, x + B.w * 0.43, B.sill + 0.95, B.sill + 1.02, -D + 0.02, -D + 0.08, WOOD); });
    });
    for (const u of [-0.5, 0.5]) { const p = V(u * B.bay, 0, -0.05).applyMatrix4(f); m.loft(p.x, p.z, [[0.17, B.sill], [0.17, B.sill + 0.12], [0.12, B.sill + 0.2], [0.105, B.spring - 0.28], [0.13, B.spring - 0.24], [0.11, B.spring - 0.18], [0.2, B.spring - 0.03], [0.2, B.spring + 0.02]], 10, TRIM); }
    block(m, f, -H, H, B.sill - 0.42, B.sill - 0.08, 0, 0.12, TRIM); block(m, f, -2.1, 2.1, B.sill - 0.08, B.sill, 0, 0.2, TRIM);
    // krajní pole: lizény, hlavy pod římsou a nízké desky
    for (const s of [-1, 1]) {
      for (const u of [2.2, 3.2]) block(m, f, s * u - 0.1, s * u + 0.1, B.sill, B.cornice, 0, 0.1, SAND);
      const c = tr(f, s * 2.72, B.sill - 0.42, 0); block(m, c, -0.52, 0.52, -0.42, 0, 0, 0.14, SAND); block(m, c, -0.3, 0.3, -1.1, -0.72, 0, 0.12, SAND); bud(m, tr(c, 0, -0.72, 0.08), 0.42, 0.62, 0.3, FIGURE); const head = V(0, -0.1, 0.2).applyMatrix4(c); m.ball(head.x, head.y, head.z, 0.14, FIGURE, 8, 1.15);
      block(m, f, s * 2.72 - 0.26, s * 2.72 + 0.26, B.cornice - 0.95, B.cornice - 0.25, 0, 0.12, SAND);
      m.fine(() => { for (const u of [-0.42, 0.42]) bud(m, tr(f, s * 2.72 + u, B.cornice - 0.8, 0.02), 0.26, 0.6, 0.24, FIGURE); });
    }
    m.fine(() => { for (const u of [-0.5, 0.5]) bud(m, tr(f, u * B.bay, B.cornice - 0.72, 0.01), 0.5, 0.42, 0.2, FIGURE); for (let i = 0; i < 12; i++) block(m, f, (i - 5.5) * 0.56 - 0.1, (i - 5.5) * 0.56 + 0.1, B.cornice - 0.2, B.cornice, 0, 0.2, TRIM); });
    // znak v kartuši nad vrcholem oblouku
    { const c = tr(f, q, a.crown + 0.42, 0.14); m.trim(c, foil(0, 0.02, 0.62, 4, 5), [[-0.08, 0], [-0.04, 0.14], [0.08, 0.16], [0.14, 0]], TRIM, true); m.panel(c, foil(0, 0.02, 0.6, 4, 5), 0.03, TRIM); shield(m, tr(c, 0, 0.02, 0.06), 0.78, '#6b6150', '#3f3932', 1); }
    // cimbuří: plné sloupky, mezi nimi vyduté madlo a nízká okénka
    const o = tr(f, 0, 0, 0.2), y = B.cornice + 0.12, tops: P2[] = [];
    for (let i = 0; i <= 24; i++) { const x = -2.1 + 4.2 * i / 24, t = (i % 8) / 8; tops.push([x, B.parapet - 0.16 * Math.sin(Math.PI * t)]); }
    const gaps = [-1, 0, 1].flatMap((i) => [-1, 1].map((s) => shift(roundArch(0.2, 0.22, 5), i * 1.4 + s * 0.36, y + 0.36)));
    m.plate(o, [[-2.1, y], [2.1, y], ...tops.reverse()], gaps, -0.24, 0, DARK, true);
    for (const s of [-1, 1]) m.plate(o, shift([[-0.62, y], [0.62, y], [0.62, B.parapet + 0.05], [0.3, B.parapet + 0.2], [-0.3, B.parapet + 0.2], [-0.62, B.parapet + 0.05]], s * 2.75, 0), [], -0.24, 0.06, DARK, true);
    m.fine(() => {
      for (const i of [-1, 0, 1]) shield(m, tr(o, i * 1.4, y + 0.52, 0.01), 0.3, '#5d5548', '#3a352f', (i + 3) % 4);
      for (const u of [-3.35, -2.12, -0.7, 0.7, 2.12, 3.35]) { block(m, o, u - 0.12, u + 0.12, y - 0.05, B.parapet + 0.1, -0.24, 0.1, DARK); const p = V(u, 0, -0.08).applyMatrix4(o); m.loft(p.x, p.z, [[0.16, B.parapet + 0.1], [0.1, B.parapet + 0.18], [0.15, B.parapet + 0.3], [0.02, B.parapet + 0.52]], 6, DARK); }
    });
  }
  // klenba průchodu s pasy, plochá střecha a římsa
  const f = at(B.x1, 0, zc + off, Math.PI / 2), legs: P2[] = [[-half, -m.under], [half, -m.under], ...arc];
  m.reveal(f, legs, 0, -L, { ...RUBBLE, ao: 0.5 }); m.fine(() => { for (const d of [0.8, L / 2, L - 0.8]) m.trim(tr(f, 0, 0, -d), arc, [[0, -0.25], [-0.16, -0.25], [-0.16, 0.25], [0, 0.25]], SAND); });
  const plan = rect(cx, zc, L, 2 * H); m.course(plan, [[0, -0.05], [0.16, 0], [0.24, 0.1], [0.24, 0.24], [0.1, 0.3], [0, 0.3]], B.cornice, TRIM); m.prism(plan, B.cornice + 0.2, B.cornice + 0.3, LEAD);
}

export function powder(m: Mason, st: Statues): void {
  const plan = rect(0, 0, 2 * BODY.x, 2 * BODY.z);
  FACES.forEach((F, i) => {
    const f = at(F.x, 0, F.z, F.yaw), holes = F.rich ? front(m, st, F, f, i) : side(m, F, f), a = F.w / 2;
    // stěna: u průčelí s vyříznutým portálem až k zemi
    const arc = gateArch(0.5, 12).map(([x, y]) => [x + F.gate, y] as P2).reverse();
    m.wall(f, F.rich ? [[-a, -m.under], [arc[0][0], -m.under], ...arc, [arc[arc.length - 1][0], -m.under], [a, -m.under], [a, Y.cornice], [-a, Y.cornice]] : slab(F.w, -m.under, Y.cornice), holes, WALL);
    // pás kružby nad průjezdem
    const n = Math.round(F.w / 0.62), c = F.w / n, y = (Y.band + Y.bandTop) / 2 + 0.1;
    m.fine(() => { for (let k = 0; k < n; k++) { const x = (k - (n - 1) / 2) * c; if (F.rich && Math.abs(x - F.gate) < 0.5) continue; m.trim(f, foil(x, y, 0.29, 4, 4), [[-0.02, 0], [-0.02, 0.08], [0.05, 0.08], [0.07, 0]], TRIM, true); m.panel(f, foil(x, y, 0.27, 4, 4), 0.01, HOLE); } });
    arcadeTop(m, F, f); parapet(m, F);
  });
  for (const y of [Y.band - 0.02, Y.bandTop + 0.1]) m.course(plan, [[0, -0.1], [0.08, -0.04], [0.1, 0.05], [0, 0.12]], y, TRIM);
  m.course(plan, STRING, Y.string, TRIM);
  m.course(plan, [[0, -0.75], [0.12, -0.6], [0.16, -0.45], [0.3, -0.3], [0.42, -0.1], [0.5, 0], [0.5, 0.1], [0.4, 0.16]], Y.cornice, TRIM);
  m.course(rect(0, 0, 2 * BODY.x + 0.84, 2 * BODY.z + 0.84), [[-0.36, 0], [-0.36, 0.1], [0.06, 0.1], [0.08, 0], [0.06, -0.08], [-0.36, -0.08], [-0.36, 0]].reverse() as Profile, Y.parapet - 0.05, TRIM);
  m.prism(plan, Y.walk - 0.1, WALK_TOP.ultra, LEAD);
  // nárožní pruty dolních pater
  for (const [x, z] of TURRETS) { const sx = Math.sign(x), sz = Math.sign(z); for (const [y0, y1] of [[-m.under, Y.band], [Y.bandTop, Y.string - 0.2], [Y.string + 0.2, 30.2]]) for (const [dx, dz] of [[0.04, 0.04], [-0.3, 0.08], [0.08, -0.3]]) m.rod(V(sx * (BODY.x + dx), y0, sz * (BODY.z + dz)), V(sx * (BODY.x + dx), y1, sz * (BODY.z + dz)), dx === 0.04 ? 0.13 : 0.09, TRIM, 7); turret(m, x, z); }
  passage(m); stairs(m); roof(m); bridge(m);
}
