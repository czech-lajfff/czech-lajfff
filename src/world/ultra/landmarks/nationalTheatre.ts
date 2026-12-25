// Národní divadlo podrobně (Josef Zítek 1868–1881, Josef Schulz 1883). Půdorys, výšky a osy sdílí s běžným modelem přes
// world/nationalTheatrePlan.ts, takže prolnutí obou modelů nemění siluetu. Bosované přízemí, korintský řád, vlys s ovály
// a reliéfy, konzolová římsa, atiky s kuželkami, báň s hvězdami a zlacenou korunou, sochy ze sady `divadlo`.
import * as THREE from 'three';
import {
  ATTIC_FIGURES, CROWN, DOME, DRUM, LOGGIA, LOGGIA_ARCHES, LOGGIA_COLUMNS, PAVILION, PLAN, PORCH, PYLONS, SOUTH, UPPER, WALLS, WIN, Y,
  frame, outset, type Wall, type Win, type XZ,
} from '../../nationalTheatrePlan';
import { CLEAR as GLASS, GOLD, SLATE, slab } from './gothic';
import { KIND, LAYER, at, ellipse, jambs, roundArch, shift, type Mason, type P2, type Profile, type Stone } from './mason';
import { ATTIC_BASE, corinthian, leaf, turned, volute } from './ornament';
import { FRAME, V, block, palace, scaled, tr, wallFrame } from './palace';
import { place, type Statues } from './statues';

const STONE: Stone = { color: '#c6ae95', kind: KIND.ashlar, soot: 0.2 }, RUSTIC: Stone = { color: '#b8a48e', soot: 0.24 }, TRIM: Stone = { color: '#d1bba1', soot: 0.22 }, UPPERS: Stone = { color: '#ceb59a', kind: KIND.ashlar, soot: 0.14 };
const FIGURE: Stone = { color: '#8d7c64', soot: 0.5 }, BRONZE: Stone = { color: '#6b9a89', layer: LAYER.copper, rough: 0.55, metal: 0.2 }, COPPER: Stone = { color: '#83ad9b', layer: LAYER.copper, rough: 0.62 }, LEAD: Stone = { color: '#55565a', layer: LAYER.slate, rough: 0.55 };
// zábradlí koruny je za dne nejsvětlejší prvek budovy: méně zrcadlové než drobné zlacení, ať ve stínu nezčerná
const GILT: Stone = { ...GOLD, color: '#edc35c', metal: 0.4, rough: 0.42 };
const WOOD: Stone = { color: '#4b2f22', layer: LAYER.wood }, DARK: Stone = { color: '#2a2320', kind: KIND.paint, ao: 0.6 }, STAR: Stone = { color: '#cfc7a2', kind: KIND.gold, metal: 0.7, rough: 0.4 }, PAINTED: Stone = { color: '#8c5f45', kind: KIND.paint, rough: 0.9 };
const { gable, pilaster, rustication, rail, cornice, scroll, obelisk } = palace({ rustic: RUSTIC, trim: TRIM });
const DEPTH = 0.42;
const shape = (w: Win): P2[] => w.top === 'oval' ? ellipse(0, w.h / 2, w.w / 2, w.h / 2, 20) : w.top === 'round' ? roundArch(w.w, w.h - w.w / 2, 14) : slab(w.w, 0, w.h);
/** okno: ostění, výplň, příčle, šambrána, parapet a nadokenní římsa; vrátí otvor do stěny */
function opening(m: Mason, wall: THREE.Matrix4, s: number, kind: keyof typeof WIN): P2[] {
  const w: Win = WIN[kind], o = shape(w), f = tr(wall, -s, w.y), door = kind === 'door' || kind === 'arch' || kind === 'portal', depth = door ? 0.9 : DEPTH;
  m.reveal(f, o, 0, -depth, TRIM);
  m.panel(f, o, -depth + 0.02, door ? WOOD : GLASS);
  if (kind !== 'ground' && kind !== 'mezzanine') m.trim(f, w.top === 'oval' ? o : jambs(o).slice(0, w.top ? -1 : undefined), FRAME, TRIM, w.top === 'oval');
  m.fine(() => {
    const bar = (x0: number, x1: number, y0: number, y1: number, t = 0.06, st = WOOD) => block(m, f, x0, x1, y0, y1, -depth, -depth + t, st);
    if (door) { // prosklená vrata s nadsvětlíkem
      const t = w.h - w.w / 2; m.panel(f, shift(slab(w.w * 0.84, t * 0.4, t - 0.15), 0, 0), -depth + 0.04, GLASS); m.panel(f, shift(roundArch(w.w * 0.84, 0, 10), 0, t + 0.08), -depth + 0.04, GLASS); bar(-0.05, 0.05, 0, t, 0.09); bar(-w.w / 2, w.w / 2, t - 0.06, t + 0.08, 0.1); return;
    }
    if (!w.top) { bar(-0.05, 0.05, 0, w.h); bar(-w.w / 2, w.w / 2, w.h * 0.66, w.h * 0.66 + 0.09); bar(-w.w / 2, -w.w / 2 + 0.07, 0, w.h); bar(w.w / 2 - 0.07, w.w / 2, 0, w.h); }
    if (kind === 'joint') for (const y of [1.3, 2.7, 4.1]) bar(-w.w / 2, w.w / 2, y, y + 0.09);
    if (kind === 'oval') { // kartuš a festony po stranách
      for (const e of [-1, 1]) for (const [x, r, k] of [[1.15, 0.5, 0.75], [1.55, 1.1, 0.6]]) leaf(m, tr(f, e * x, w.h / 2, 0.02).multiply(new THREE.Matrix4().makeRotationZ(-e * r)), 0.42 * k, 0.8 * k, 0.16, TRIM);
      volute(m, tr(f, -0.24, w.h + 0.24, 0), 0.17, 0.12, TRIM, 1.2, -1); volute(m, tr(f, 0.24, w.h + 0.24, 0), 0.17, 0.12, TRIM, 1.2, 1);
    }
  });
  if (kind === 'piano' || kind === 'upper' || kind === 'small' || kind === 'drum' || kind === 'tall' || kind === 'attic') m.trim(f, [[-w.w / 2 - 0.34, 0], [w.w / 2 + 0.34, 0]], [[-0.2, 0], [-0.16, 0.14], [-0.06, 0.2], [0, 0.2], [0.02, 0]], TRIM);
  if (w.hood === 'flat') {
    block(m, f, -w.w / 2 - 0.25, w.w / 2 + 0.25, w.h + 0.27, w.h + 0.5, 0, 0.1, TRIM);
    m.trim(f, [[-w.w / 2 - 0.4, w.h + 0.5], [w.w / 2 + 0.4, w.h + 0.5]], [[0, 0], [0.03, 0.16], [0.1, 0.2], [0.14, 0.4], [0.22, 0.42], [0.27, 0]], TRIM);
    m.fine(() => { for (const e of [-1, 1]) volute(m, tr(f, e * (w.w / 2 + 0.16), w.h + 0.38, 0.05), 0.13, 0.2, TRIM, 1.1, e); });
  }
  if (w.hood === 'tri') gable(m, tr(f, 0, w.h + 0.34), w.w + 0.8, 0.5, 0.3);
  if (kind === 'small') m.fine(() => { for (const e of [-1, 0, 1]) leaf(m, tr(f, e * 0.28, w.h + 0.24, 0.04).multiply(new THREE.Matrix4().makeRotationZ(-e * 0.7)), 0.3, 0.45, 0.14, TRIM); });
  if (kind === 'hall') { // velké okno foyeru: dvě pole s polosloupy, příčle a malovaná luneta
    const t = w.h - w.w / 2;
    block(m, f, -w.w / 2, w.w / 2, t - 0.5, t, -depth, 0.02, TRIM); block(m, f, -0.3, 0.3, 0, t - 0.5, -depth, -0.02, TRIM);
    m.panel(f, shift(roundArch(w.w * 0.88, 0, 14), 0, t + 0.12), -depth + 0.05, GLASS);
    for (const e of [-1, 1]) { m.rod(V(e * (w.w / 2 - 0.16), 0, -0.12).applyMatrix4(f), V(e * (w.w / 2 - 0.16), t - 0.5, -0.12).applyMatrix4(f), 0.15, TRIM, 10, 0.13); block(m, f, e * 0.72 - 0.03, e * 0.72 + 0.03, 0, t - 0.5, -depth, -depth + 0.07, WOOD); block(m, f, e * 0.9 - 0.6, e * 0.9 + 0.6, 2.3, 2.4, -depth, -depth + 0.07, WOOD); }
    m.fine(() => { leaf(m, tr(f, 0, w.h - 0.1, 0.1), 0.5, 0.75, 0.3, TRIM); for (const e of [-1, 1]) for (const r of [0.55, 1.15]) leaf(m, tr(f, e * 1.75, t + 0.75, 0.02).multiply(new THREE.Matrix4().makeRotationZ(e * (0.9 - r))), 0.35, 0.8, 0.12, TRIM); });
  }
  return shift(o, -s, w.y);
}

/** celá stěna: přízemí s bosáží, patro s řádem, vlys */
function facade(m: Mason, wall: Wall, low = true): void {
  const { f, m: w } = wallFrame(wall.a, wall.b), g = wall.gallery, back = g ? at(wall.a[0] - 2.8 * f.v, 0, wall.a[1] + 2.8 * f.u, f.yaw) : w;
  const ground: P2[][] = [], upper: P2[][] = [], wins: [number, Win][] = [], deep: P2[][] = [];
  for (const [s, kinds] of wall.bays) for (const k of kinds) {
    if (k === 'portal') { deep.push(opening(m, back, s, k)); continue; }
    const o = opening(m, w, s, k);
    if (WIN[k].y < Y.string) { ground.push(o); wins.push([s, WIN[k]]); } else upper.push(o);
  }
  const box = (a: number, b: number, y0: number, y1: number): P2[] => [[-b, y0], [-a, y0], [-a, y1], [-b, y1]];
  if (low) {
    const parts = g ? [[0, g.from], [g.from + g.bay * g.count, f.len]] : [[0, f.len]];
    for (const [a, b] of parts) if (b - a > 0.2) {
      const mine = wins.map(([s], i) => [s, i]).filter(([s]) => s > a && s < b).map(([, i]) => ground[i]);
      m.wall(w, box(a, b, -m.under, Y.string), mine, STONE);
    }
    if (!g) { rustication(m, w, f.len, wins, 2.2, Y.string); block(m, w, -f.len, 0, -m.under, 2.15, 0, 0.18, RUSTIC); }
    else rustication(m, w, g.from - 0.3, wins, 2.2, Y.string);
  }
  m.wall(w, box(0, f.len, Y.string, Y.cornice), upper, STONE);
  for (const s of wall.order ?? []) pilaster(m, w, s, Y.rail, Y.order - 0.5);
  // reliéfy vlysu mezi ovály
  const ov = wall.bays.filter(([, k]) => k.includes('oval')).map(([s]) => s);
  ov.forEach((s, i) => { if (i + 1 < ov.length && ov[i + 1] - s > 4.2) scroll(m, w, s + 1.9, ov[i + 1] - 1.9, 19.8, 0.95); });
  if (g) arcade(m, wall, w, back, deep, f.len);
}

/** arkáda na piazzettu: sloupy, archivolty, valená chodba a pavlač s kuželkami */
function arcade(m: Mason, wall: Wall, w: THREE.Matrix4, back: THREE.Matrix4, holes: P2[][], len: number): void {
  const g = wall.gallery!, { f } = wallFrame(wall.a, wall.b), s0 = g.from, s1 = s0 + g.bay * g.count, front = tr(w, 0, 0, 1), spring = 7.3, r = g.bay / 2 - 0.3;
  const box = (y0: number, y1: number, a = s0, b = s1): P2[] => [[-b, y0], [-a, y0], [-a, y1], [-b, y1]];
  m.wall(back, box(-m.under, Y.string), holes, STONE);
  const arches = Array.from({ length: g.count }, (_, i) => shift(roundArch(2 * r, 0.02, 14), -(s0 + (i + 0.5) * g.bay), spring));
  m.plate(front, box(spring - 0.01, Y.string, s0 - 0.4, Math.min(len, s1 + 0.4)), arches, -0.75, 0, STONE, true);
  arches.forEach((a) => m.trim(front, jambs(a).slice(0, -1), [[0, 0], [0, 0.06], [0.1, 0.09], [0.24, 0.09], [0.3, 0.14], [0.34, 0]], TRIM));
  // strop, podlaha, sokl se zábradlím
  const P = (s: number, y: number, z: number) => V(-s, y, z).applyMatrix4(w);
  m.quad(P(s0, Y.string - 0.05, 1), P(s1, Y.string - 0.05, 1), P(s1, Y.string - 0.05, -2.8), P(s0, Y.string - 0.05, -2.8), { ...PAINTED, ao: 0.7 });
  m.quad(P(s1, 2.6, 1), P(s0, 2.6, 1), P(s0, 2.6, -2.8), P(s1, 2.6, -2.8), RUSTIC);
  block(m, w, -s1 - 0.4, -s0 + 0.4, -m.under, 2.6, 0, 1.05, RUSTIC);
  for (const s of [s0, s1]) block(m, w, -s - 0.02, -s + 0.02, 2.6, Y.string, -2.8, 0.3, STONE);
  const line = (d: number): XZ[] => [s0 - 0.4, s1 + 0.4].map((s) => [wall.a[0] + s * f.u + d * f.v, wall.a[1] + s * f.v - d * f.u]);
  rail(m, line(0.75), 2.6, 1, false); rail(m, line(1.05), Y.floor, Y.rail - Y.floor, false);
  block(m, w, -s1 - 0.5, -s0 + 0.5, Y.string, Y.floor - 0.35, 0, 1.12, TRIM); block(m, w, -s1 - 0.6, -s0 + 0.6, Y.floor - 0.35, Y.floor, 0, 1.4, TRIM);
  for (let i = 0; i <= g.count; i++) {
    const s = s0 + i * g.bay, x = wall.a[0] + s * f.u + 0.62 * f.v, z = wall.a[1] + s * f.v - 0.62 * f.u;
    m.box(x, z, 0.8, 0.8, 2.6, 3.65, TRIM, f.yaw); turned(m, x, z, 3.65, ATTIC_BASE, TRIM, 14, 0.27);
    m.loft(x, z, [[0.27, 3.9], [0.27, 5], [0.235, 6.75], [0.27, 6.8], [0.25, 6.86], [0.38, 7.02]], 14, { ...TRIM, color: '#b6a288', kind: KIND.granite }, 0, true); m.box(x, z, 0.8, 0.8, 7.02, 7.32, TRIM, f.yaw);
  }
}

/** lodžie k Národní: pět oblouků přízemí, korintské sloupy před arkádou, malovaná zadní stěna, Apollón a Múzy */
function loggia(m: Mason, st: Statues): void {
  const [a, b] = LOGGIA, { f, m: w } = wallFrame(a, b), len = f.len, box = (y0: number, y1: number): P2[] => [[-len, y0], [0, y0], [0, y1], [-len, y1]];
  const low: Win = { w: 3, y: 2.4, h: 6.8, top: 'round' }, arches = LOGGIA_ARCHES.map((s) => shift(shape(low), -s, low.y));
  m.wall(w, box(-m.under, Y.string), arches, STONE); rustication(m, w, len, LOGGIA_ARCHES.map((s) => [s, low]), 2.2, Y.string);
  arches.forEach((o, i) => {
    m.reveal(w, o, 0, -1.1, RUSTIC); m.panel(w, o, -4.2, DARK); m.trim(w, jambs(o).slice(0, -1), [[0, 0], [0, 0.14], [0.5, 0.14], [0.55, 0]], RUSTIC);
    const g = tr(w, -LOGGIA_ARCHES[i], low.y, -3.4); m.panel(g, shift(roundArch(2.4, 4.2, 12), 0, 0), 0, WOOD); m.panel(g, shift(roundArch(2, 0, 12), 0, 4.3), 0.03, GLASS); for (const e of [-0.55, 0.55]) m.panel(tr(g, e, 0), slab(0.85, 1.2, 3.9), 0.03, GLASS);
    m.fine(() => leaf(m, tr(w, -LOGGIA_ARCHES[i], low.y + low.h - 0.05, 0.1), 0.6, 0.62, 0.3, TRIM));
  });
  // boky lodžie po celé výšce, s obloukem v obou podlažích
  for (const [p, q] of [[LOGGIA[1], LOGGIA[2]], [LOGGIA[3], LOGGIA[0]]] as [XZ, XZ][]) {
    const { f: g, m: k } = wallFrame(p, q), door: Win = { w: 2.7, y: 2.4, h: 5.8, top: 'round' }, up: Win = { w: 3, y: Y.rail, h: 5.4, top: 'round' }, c = g.len / 2, holes = [shift(shape(door), -c, door.y), shift(shape(up), -c, up.y)];
    m.wall(k, [[-g.len, -m.under], [0, -m.under], [0, Y.order], [-g.len, Y.order]], holes, STONE); rustication(m, k, g.len, [[c, door]], 2.2, Y.string);
    m.reveal(k, holes[0], 0, -0.9, RUSTIC); m.panel(k, holes[0], -0.88, DARK); m.reveal(k, holes[1], 0, -0.8, TRIM); m.trim(k, jambs(holes[1]).slice(0, -1), FRAME, TRIM);
    for (const s of [0.75, g.len - 0.75]) pilaster(m, k, s, Y.rail, Y.order - 0.5);
  }
  // podlaha, strop, zadní stěna s malovanými lunetami a dveřmi, vnitřní arkáda
  const inner = outset(LOGGIA, -0.4);
  m.prism(LOGGIA, Y.string - 0.3, Y.floor, TRIM); m.prism(inner, Y.order - 0.8, Y.order - 0.5, PAINTED, false, true);
  const back = tr(w, 0, 0, -7);
  m.panel(back, box(Y.floor, Y.order - 0.5), 0, { ...STONE, color: '#b89c82' });
  const span: Win = { w: 2.8, y: Y.floor + 0.02, h: 6.4, top: 'round' }, wall = tr(w, 0, 0, -1.35), holes = LOGGIA_ARCHES.map((s) => shift(shape(span), -s, span.y));
  m.plate(wall, box(Y.floor, Y.order - 0.5), holes, -0.7, 0, STONE, true);
  holes.forEach((o, i) => {
    m.trim(wall, jambs(o).slice(0, -1), [[0, 0], [0, 0.08], [0.12, 0.12], [0.28, 0.12], [0.34, 0.18], [0.4, 0]], TRIM);
    const g = tr(back, -LOGGIA_ARCHES[i], 0); m.panel(g, shift(roundArch(2.7, 0, 14), 0, 15.2), 0.05, PAINTED); m.trim(g, jambs(shift(roundArch(2.7, 0, 14), 0, 15.2)), FRAME, { ...GILT, rough: 0.5 }); m.panel(g, slab(1.5, Y.floor, 13.7), 0.05, WOOD); m.trim(g, jambs(slab(1.5, Y.floor, 13.7)), FRAME, TRIM);
    m.fine(() => { leaf(m, tr(wall, -LOGGIA_ARCHES[i], 16.6, 0.12), 0.5, 0.75, 0.3, TRIM); });
  });
  const column = (x: number, z: number) => {
    m.box(x, z, 1.3, 1.3, Y.floor, 11.45, TRIM, f.yaw); m.box(x, z, 1.42, 1.42, 11.33, 11.45, TRIM, f.yaw); turned(m, x, z, 11.45, ATTIC_BASE, TRIM, 22, 0.46);
    // kanelovaný dřík s mírným zúžením
    const flute = (r: number, y: number, i: number) => { const t = i / 40 * Math.PI * 2, q = r * (i % 2 ? 0.93 : 1); return V(x + Math.sin(t) * q, y, z + Math.cos(t) * q); };
    for (let i = 0; i < 40; i++) m.quad(flute(0.46, 11.87, i), flute(0.46, 11.87, i + 1), flute(0.4, 17.4, i + 1), flute(0.4, 17.4, i), TRIM);
    corinthian(m, x, z, 17.4, 0.4, 0.95, TRIM);
  };
  const pt = (s: number, d: number): XZ => [a[0] + s * f.u + d * f.v, a[1] + s * f.v - d * f.u];
  for (const s of LOGGIA_COLUMNS) column(...pt(s, -0.68));
  for (const s of [0.75, len - 0.75]) { m.prism([pt(s - 0.7, 0), pt(s + 0.7, 0), pt(s + 0.7, -1.4), pt(s - 0.7, -1.4)], Y.floor, Y.order - 0.5, TRIM, false); pilaster(m, tr(w, 0, 0, 0), s, Y.rail, Y.order - 0.5, 1.1, 0.08); }
  for (let i = 0; i + 1 < LOGGIA_COLUMNS.length; i++) rail(m, [pt(LOGGIA_COLUMNS[i] + 0.65, -0.5), pt(LOGGIA_COLUMNS[i + 1] - 0.65, -0.5)], Y.floor, 1.05, false);
  // kladí s reliéfním vlysem mezi sloupy
  m.prism(LOGGIA, Y.order - 0.5, Y.cornice - 0.06, STONE);
  for (let i = 0; i < 5; i++) { const s = LOGGIA_ARCHES[i]; m.trim(w, [...slab(3, 19.45, 21.1).map(([x, y]) => [x - s, y] as P2)], [[0, 0], [0, 0.09], [0.12, 0.09], [0.16, 0]], TRIM, true); scroll(m, w, s - 1.4, s + 1.4, 19.65, 1.2, 0.04); }
  m.course(LOGGIA, [[0, 0], [0.1, 0.02], [0.1, 0.2], [0.16, 0.22], [0.16, 0.42], [0.3, 0.5], [0, 0.6]], Y.order - 0.5, TRIM);
  rail(m, outset(LOGGIA, -0.25).slice(0, 3), Y.cornice, 1.25, false); rail(m, [outset(LOGGIA, -0.25)[3], outset(LOGGIA, -0.25)[0]], Y.cornice, 1.25, false);
  const muses = ['muza-lyra', 'muza-svitek', 'apollon', 'muza-maska', 'muza-zamyslena', 'muza-svitek'], y = Y.cornice + 1.3;
  const stand = (id: string, x: number, z: number, yaw: number) => { m.box(x, z, 0.95, 0.95, Y.cornice, y, TRIM, yaw); m.fine(() => place(m, st, id, scaled(at(x, y, z, yaw), 1.4), FIGURE)); m.far(() => m.loft(x, z, [[0.4, y], [0.45, y + 1.2], [0.3, y + 2.1], [0.12, y + 2.6]], 5, FIGURE)); };
  LOGGIA_COLUMNS.forEach((s, i) => stand(muses[i], ...pt(s, -0.4), f.yaw + (i - 2.5) * 0.05));
  for (const [i, x, turn] of [[0, a[0] + 0.45, -1], [1, b[0] - 0.45, 1]] as const) { stand(i ? 'muza-lyra' : 'muza-maska', x, -52.6, turn * Math.PI / 2); stand(i ? 'muza-zamyslena' : 'muza-svitek', x + (i ? -0.2 : 0.9), -49.2, turn * Math.PI / 2); }
}

/** okřídlená Viktorie na antickém voze a tři koně vedle sebe, čelem k Národní */
function triga(m: Mason, st: Statues, x: number, z: number): void {
  const y = Y.pylon + 0.1, horse = (id: string, dx: number, dz: number) => scaled(at(x + dx, y + 0.12, z + dz, Math.PI / 2), 1.28);
  m.box(x, z - 0.2, 4.6, 6.2, y - 0.1, y + 0.14, BRONZE);
  for (const [id, dx, dz] of [['kun-a', -1.35, -1.1], ['kun-b', 0, -1.45], ['kun-a', 1.35, -1.1]] as const) place(m, st, id, horse(id, dx, dz), BRONZE);
  // korba vozu: půlkruhová přední stěna, kola se šesti loukotěmi, oj
  const n = 12, rim = (i: number, r: number, h: number) => { const t = Math.PI * i / n; return V(x - Math.cos(t) * r, y + h, z + 2.3 - Math.sin(t) * r * 1.1); };
  for (let i = 0; i < n; i++) { const h = (j: number) => 1.55 + 0.45 * Math.sin(Math.PI * j / n); m.quad(rim(i + 1, 0.82, 0.75), rim(i, 0.82, 0.75), rim(i, 0.92, h(i)), rim(i + 1, 0.92, h(i + 1)), BRONZE); m.quad(rim(i, 0.78, 0.75), rim(i + 1, 0.78, 0.75), rim(i + 1, 0.88, h(i + 1)), rim(i, 0.88, h(i)), BRONZE); m.rod(rim(i, 0.9, h(i)), rim(i + 1, 0.9, h(i + 1)), 0.05, BRONZE, 6); }
  m.box(x, z + 2.0, 1.7, 1.5, y + 0.62, y + 0.76, BRONZE);
  for (const e of [-1, 1]) { const c = V(x + e * 1.05, y + 0.72, z + 2.1), k = 20; for (let i = 0; i < k; i++) { const p = (j: number, r: number) => c.clone().add(V(0, Math.sin(j / k * Math.PI * 2) * r, Math.cos(j / k * Math.PI * 2) * r)); m.rod(p(i, 0.6), p(i + 1, 0.6), 0.065, BRONZE, 6); if (i % 3 === 0 && i < 18) m.rod(c, p(i, 0.58), 0.04, BRONZE, 5); } m.rod(c.clone().add(V(-0.16, 0, 0)), c.clone().add(V(0.16, 0, 0)), 0.12, BRONZE, 8); }
  m.rod(V(x, y + 0.8, z + 1.5), V(x, y + 1.7, z - 1.6), 0.06, BRONZE, 6);
  place(m, st, 'viktorie', scaled(at(x, y + 0.76, z + 2.0, Math.PI), 1.75), BRONZE);
  m.fine(() => { for (const dx of [-1.35, 0, 1.35]) for (const e of [-0.22, 0.22]) m.rod(V(x + 0.35, y + 2.9, z + 1.35), V(x + dx + e, y + 3.15, z - 2.0), 0.022, BRONZE, 4); });
}

/** báň: hladce prohnutá břidlice s hvězdami, zlacená nároží, vikýře, římsa a hřebenová mříž */
function dome(m: Mason, st: Statues): void {
  void st;
  // mezi prstence IPR se vloží dva další body Catmullovou–Romovou křivkou
  const corner = [0, 1, 2, 3].map((i) => new THREE.CatmullRomCurve3(DOME.map((r) => V(r.p[i][0], r.y, r.p[i][1])), false, 'centripetal').getPoints(12)), rows = corner[0].length;
  for (let j = 0; j + 1 < rows; j++) for (let i = 0; i < 4; i++) { const k = (i + 1) % 4; m.quad(corner[i][j], corner[i][j + 1], corner[k][j + 1], corner[k][j], SLATE); }
  for (let i = 0; i < 4; i++) for (let j = 0; j + 1 < rows; j++) m.rod(corner[i][j], corner[i][j + 1], 0.3, GILT, 8);
  // hvězdy: stříbřitě zlaté křížky v šachovnici
  m.fine(() => { for (let i = 0; i < 4; i++) for (let j = 1; j + 1 < rows; j++) {
    const a = corner[i][j], b = corner[(i + 1) % 4][j], up = corner[i][j + 1].clone().add(corner[(i + 1) % 4][j + 1]).sub(corner[i][j - 1]).sub(corner[(i + 1) % 4][j - 1]).normalize(), u = b.clone().sub(a), len = u.length(); u.divideScalar(len);
    const n = up.clone().cross(u).normalize(), k = Math.round(len / 1.15), v = n.clone().cross(u).normalize(); if (v.y < 0) v.negate();
    for (let e = 0; e < k; e++) { const c = a.clone().addScaledVector(u, (e + (j % 2 ? 0.25 : 0.75)) / k * len).addScaledVector(n, 0.04), r = 0.24, t = 0.055, p = (x: number, y: number) => c.clone().addScaledVector(u, -x).addScaledVector(v, y);
      m.tri(p(-r, 0), p(0, -t), p(r, 0), STAR); m.tri(p(r, 0), p(0, t), p(-r, 0), STAR); m.tri(p(0, -r), p(t, 0), p(0, r), STAR); m.tri(p(0, r), p(-t, 0), p(0, -r), STAR); }
  } });
  // vikýře se zlaceným kruhem
  for (const [i, n] of [[1, 4], [3, 4], [0, 2], [2, 2]] as const) {
    const a = DOME[2].p[i], b = DOME[2].p[(i + 1) % 4], { f, m: w } = wallFrame(a, b);
    for (let j = 0; j < n; j++) {
      const s = f.len * (n === 4 ? 0.13 + j * 0.247 : 0.29 + j * 0.42), g = tr(w, -s, 37.45, 0.85), o = ellipse(0, 0.95, 0.5, 0.58, 20), body: P2[] = [[-0.85, 0], [0.85, 0], [0.85, 1.1], ...Array.from({ length: 9 }, (_, q) => [0.85 * Math.cos(q / 8 * Math.PI), 1.1 + 0.72 * Math.sin(q / 8 * Math.PI)] as P2), [-0.85, 1.1]];
      m.plate(g, body, [o], -0.3, 0, COPPER); m.panel(g, o, -0.28, GLASS); m.reveal(g, body.slice().reverse(), 0, -2.6, COPPER); m.trim(g, o, [[0, 0], [0, 0.09], [0.12, 0.12], [0.18, 0]], GILT, true);
      m.trim(g, body.slice(2), [[-0.04, 0], [-0.04, 0.12], [0.1, 0.14], [0.12, -0.1]], GILT);
      m.fine(() => { for (const e of [-1, 1]) volute(m, tr(g, e * 1.02, 0.28, -0.05), 0.26, 0.14, GILT, 1.3, e); leaf(m, tr(g, 0, 1.78, 0), 0.5, 0.55, 0.12, GILT); });
    }
  }
  // zlacená římsa a hřeben
  const top = DOME[DOME.length - 1];
  for (let i = 0; i < 4; i++) { const k = (i + 1) % 4, P = (q: XZ, y: number) => V(q[0], y, q[1]); m.quad(P(top.p[i], top.y), P(CROWN[i], Y.ledge), P(CROWN[k], Y.ledge), P(top.p[k], top.y), GILT); }
  m.course(CROWN, [[0.1, -0.5], [0.32, -0.45], [0.34, -0.3], [0.22, -0.22], [0.25, -0.05], [0.42, 0.02], [0.42, 0.16], [0, 0.2]], Y.ledge, GILT); m.prism(CROWN, Y.ledge, Y.ledge + 0.2, LEAD);
  for (let i = 0; i < 4; i++) {
    const a = CROWN[i], b = CROWN[(i + 1) % 4], { f, m: w } = wallFrame(a, b), n = Math.round(f.len / 1.1), y = Y.ledge + 0.2, P = (s: number, h: number) => V(-s, h, 0).applyMatrix4(w);
    for (const h of [0.12, 1.0]) m.rod(P(0, y + h), P(f.len, y + h), 0.05, GILT, 5);
    m.far(() => m.panel(w, slab(f.len, y, y + 1.05).map(([x, q]) => [x - f.len / 2, q]), 0, GILT));
    m.fine(() => { for (let j = 0; j < n; j++) {
      const s0 = j / n * f.len, s1 = (j + 1) / n * f.len, c = (s0 + s1) / 2;
      m.rod(P(s0, y), P(s0, y + 1.3), 0.035, GILT, 5); m.rod(P(s0, y + 0.12), P(s1, y + 1), 0.025, GILT, 4); m.rod(P(s1, y + 0.12), P(s0, y + 1), 0.025, GILT, 4);
      const c4 = tr(w, -c, y + 0.98); leaf(m, c4, 0.42, 0.62, 0.06, GILT); leaf(m, c4.clone().multiply(at(0, 0, 0, Math.PI)), 0.42, 0.62, 0.06, GILT); m.ball(...P(c, y + 0.56).toArray(), 0.13, GILT, 8);
    } });
    turned(m, a[0], a[1], y, [[0.42, 0], [0.42, 0.25], [0.26, 0.35], [0.24, 1.2], [0.4, 1.3], [0.4, 1.45], [0.16, 1.55], [0.12, 1.9], [0.38, 2.15], [0.42, 2.4], [0.3, 2.7], [0.1, 2.85], [0.07, 3.6], [0.14, 3.72], [0.06, 3.9], [0.01, Y.finial - y]], GILT, 14);
  }
  // zlacené vázy v rozích nad balustrádou nástavby
  for (const [x, z] of outset(DRUM, 0.3)) { m.box(x, z, 0.75, 0.75, Y.drum, Y.drumRail + 0.15, TRIM); turned(m, x, z, Y.drumRail + 0.15, [[0.3, 0], [0.3, 0.1], [0.12, 0.2], [0.12, 0.7], [0.3, 0.9], [0.42, 1.25], [0.3, 1.4], [0.36, 1.5], [0.2, 1.65], [0.02, 1.95]], GILT, 14); }
}

/** sedlová část nad obrysem: měděná valba s nízkým hřebenem */
function hip(m: Mason, p: XZ[], y0: number, y1: number, k: number): void {
  const cx = p.reduce((s, q) => s + q[0], 0) / p.length, cz = p.reduce((s, q) => s + q[1], 0) / p.length, top = p.map(([x, z]): XZ => [cx + (x - cx) * k, cz + (z - cz) * k]), P = (q: XZ, y: number) => V(q[0], y, q[1]);
  for (let i = 0; i < p.length; i++) { const j = (i + 1) % p.length; m.quad(P(p[i], y0), P(top[i], y1), P(top[j], y1), P(p[j], y0), COPPER); m.fine(() => { const { len } = frame(p[i], p[j]), n = Math.floor(len / 0.85); for (let e = 1; e < n; e++) m.rod(P(p[i], y0).lerp(P(p[j], y0), e / n), P(top[i], y1).lerp(P(top[j], y1), e / n), 0.025, COPPER, 4); }); }
  m.prism(top, y1 - 0.01, y1, COPPER);
}
export function nationalTheatre(m: Mason, st: Statues): void {
  for (const wall of Object.values(WALLS)) facade(m, wall);
  // pěvci ve výklencích vedle lodžie
  for (const wall of [WALLS.northWest, WALLS.northEast]) { const { m: w } = wallFrame(wall.a, wall.b), o = shape(WIN.niche), f = tr(w, -wall.bays[0][0], WIN.niche.y); m.panel(f, o, -0.36, RUSTIC); m.box(...[V(0, 0, 0.05).applyMatrix4(f)].map((q) => [q.x, q.z] as P2)[0], 1.1, 0.7, WIN.niche.y - 0.2, WIN.niche.y + 0.15, TRIM); m.fine(() => place(m, st, 'apollon', scaled(tr(f, 0, 0.15, -0.02), 1.2), { ...FIGURE, color: '#a59377' })); }
  facade(m, { a: PLAN[2], b: PLAN[3], bays: [] });
  // spodní část severní stěny kryje lodžie, uzavře se jednou plochou
  { const { m: w, f } = wallFrame(LOGGIA[3], LOGGIA[2]); m.panel(w, [[-f.len, -m.under], [0, -m.under], [0, Y.cornice], [-f.len, Y.cornice]], 0, STONE); }
  // průběžné římsy: kordon s pavlačí, architráv, hlavní římsa
  m.course(PLAN, [[0, 0], [0.12, 0.03], [0.12, 0.25], [0.22, 0.3], [0.26, 0.55], [0.4, 0.6], [0.42, 0.85], [0, 0.95]], Y.string, TRIM);
  m.course(PLAN, [[0, 0], [0.1, 0.02], [0.1, 0.2], [0.16, 0.22], [0.16, 0.42], [0.3, 0.5], [0, 0.6]], Y.order - 0.5, TRIM);
  m.course(PLAN, [[0, 0], [0.1, 0.05], [0.1, 0.35], [0, 0.4]], Y.floor + 0.7, TRIM);
  cornice(m, PLAN, Y.frieze - 0.1, Y.cornice, 1.1); cornice(m, LOGGIA, Y.frieze - 0.1, Y.cornice, 1.1);
  m.prism(PLAN, Y.cornice - 0.3, Y.cornice, LEAD);

  // pultová střecha kolem nástavby a atika
  const eave: XZ[] = [PLAN[0], PLAN[1], PLAN[2], PLAN[8]], P = (q: XZ, y: number) => V(q[0], y, q[1]);
  for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; m.quad(P(eave[i], Y.cornice), P(DRUM[i], 26.2), P(DRUM[j], 26.2), P(eave[j], Y.cornice), LEAD); }
  const along = (a: XZ, b: XZ, s: number, d = 0): XZ => { const f = frame(a, b); return [a[0] + s * f.u + d * f.v, a[1] + s * f.v - d * f.u]; }, L = (a: XZ, b: XZ) => frame(a, b).len;
  rail(m, [along(PLAN[1], PLAN[2], 7.5, 0.2), along(PLAN[1], PLAN[2], L(PLAN[1], PLAN[2]) - 0.3, 0.2)], Y.cornice, 1.65, false);
  rail(m, [along(PLAN[8], PLAN[0], 0.3, 0.2), along(PLAN[8], PLAN[0], L(PLAN[8], PLAN[0]) - 7.5, 0.2)], Y.cornice, 1.65, false);
  // sochy na nábřežní atice: skupiny kolem génia a jednotlivé postavy
  { const { f } = wallFrame(WALLS.west.a, WALLS.west.b), yaw = f.yaw, y = Y.attic + 0.45;
    for (const [i, [s, n]] of ATTIC_FIGURES.entries()) for (let j = 0; j < n; j++) {
      const [x, z] = along(WALLS.west.a, WALLS.west.b, s + (j - (n - 1) / 2) * 1.45, 0.05), id = n === 1 ? ['muza-svitek', 'muza-maska', 'muza-zamyslena', 'muza-lyra'][i % 4] : ['sedici-zena', 'genius', 'sedici-muz'][j], h = n > 1 && j === 1 ? 0.7 : 0;
      m.box(x, z, n > 1 ? 1.45 : 0.95, 1.1, Y.cornice, y + h, TRIM, yaw);
      m.fine(() => place(m, st, id, scaled(at(x, y + h, z, yaw), n > 1 ? 1.35 : 1.3), FIGURE)); m.far(() => m.loft(x, z, [[0.45, y + h], [0.45, y + h + 1.1], [0.12, y + h + 2.2]], 5, FIGURE));
    } }

  // nástavba s devíti okny mezi pilastry
  const high = (wall: Wall, y0: number, y1: number) => { const { f, m: w } = wallFrame(wall.a, wall.b), holes = wall.bays.flatMap(([s, k]) => k.map((e) => opening(m, w, s, e))); m.wall(w, [[-f.len, y0], [0, y0], [0, y1], [-f.len, y1]], holes, UPPERS); for (const s of wall.order ?? []) pilaster(m, w, s, Y.drumSill, Y.drumCornice, 0.72, 0.13, false); };
  high(UPPER.drumWest, Y.cornice, Y.drum); high(UPPER.drumEast, Y.cornice, Y.drum); high(UPPER.drumNorth, Y.cornice, Y.drum); high({ a: DRUM[2], b: DRUM[3], bays: [], order: [2, 7, 12, 17, 21] }, Y.cornice, Y.drum);
  m.course(DRUM, [[0, 0], [0.14, 0.05], [0.14, 0.28], [0, 0.35]], Y.drumSill - 0.35, TRIM);
  cornice(m, DRUM, Y.drumCornice - 0.3, Y.drum, 0.78, 0.75); m.prism(outset(DRUM, 0.5), Y.drum - 0.1, Y.drum, LEAD); rail(m, outset(DRUM, 0.4), Y.drum, Y.drumRail - Y.drum, true);
  dome(m, st);

  // zadní pavilon a jižní křídlo
  for (let i = 0; i < PAVILION.length; i++) { const a = PAVILION[i], b = PAVILION[(i + 1) % PAVILION.length], known = i === PAVILION.length - 1 ? UPPER.pavilionWest : i === 2 ? UPPER.pavilionEast : null; high(known ?? { a, b, bays: [] }, Y.cornice, Y.pavilion); }
  cornice(m, PAVILION, Y.pavilionCornice - 0.2, Y.pavilion, 0.65, 0.75); m.prism(PAVILION, Y.pavilion - 0.1, Y.pavilion, LEAD); rail(m, outset(PAVILION, 0.15), Y.pavilion, Y.pavilionRail - Y.pavilion, true);
  hip(m, outset(PAVILION, -1.2), Y.pavilion, Y.pavilionRoof, 0.3);
  rail(m, [SOUTH[1], SOUTH[2], SOUTH[3], SOUTH[0]].map((q, i) => (i === 0 || i === 3 ? along(q, i ? SOUTH[3] : SOUTH[2], 0.3, 0) : q)), Y.cornice, 1.4, false);
  hip(m, outset(SOUTH, -2), Y.cornice, Y.southRoof, 0.35);
  for (const [a, b, list, y] of [[PLAN[6], PLAN[7], [4.1, 13.5], Y.pavilion], [PLAN[4], PLAN[5], [4.9, 14.7], Y.cornice]] as const) for (const s of list) obelisk(m, ...along(a, b, s), y);

  // pylony trig s reliéfními pásy
  for (const p of PYLONS) {
    m.prism(p, Y.cornice, Y.pylon, STONE);
    m.course(p, [[0.12, 0], [0.12, 0.5], [0, 0.6]], Y.cornice, TRIM); m.course(p, [[0, 0], [0.1, 0.03], [0.14, 0.2], [0.34, 0.28], [0.38, 0.55], [0, 0.6]], Y.pylon - 0.6, TRIM); m.course(p, [[0, 0], [0.1, 0.04], [0.1, 0.16], [0, 0.2]], Y.pylon - 2.2, TRIM);
    for (let i = 0; i < 4; i++) { const { f, m: w } = wallFrame(p[i], p[(i + 1) % 4]); scroll(m, w, 0.4, f.len - 0.4, Y.pylon - 1.9, 1.15); }
    triga(m, st, p.reduce((s, q) => s + q[0], 0) / 4, p.reduce((s, q) => s + q[1], 0) / 4);
  }

  // krytý nájezd z nábřeží
  const n = L(PORCH[1], PORCH[2]);
  for (const [a, b, list] of [[PORCH[1], PORCH[2], [0.2 * n, 0.5 * n, 0.8 * n]], [PORCH[0], PORCH[1], [L(PORCH[0], PORCH[1]) / 2]], [PORCH[2], PORCH[3], [L(PORCH[2], PORCH[3]) / 2]]] as [XZ, XZ, number[]][]) {
    const { f, m: w } = wallFrame(a, b), holes = list.map((s) => opening(m, w, s, 'door'));
    m.wall(w, [[-f.len, -m.under], [0, -m.under], [0, Y.string], [-f.len, Y.string]], holes, STONE); rustication(m, w, f.len, list.map((s) => [s, WIN.door]), 2.2, Y.string); block(m, w, -f.len, 0, -m.under, 2.15, 0, 0.18, RUSTIC);
  }
  m.course(PORCH, [[0, 0], [0.12, 0.03], [0.14, 0.3], [0.34, 0.5], [0.36, 0.85], [0, 0.95]], Y.string, TRIM); m.prism(PORCH, Y.floor - 0.1, Y.floor, LEAD); rail(m, outset(PORCH, -0.05).concat().slice(0, 4), Y.floor, Y.rail - Y.floor, false);
  loggia(m, st);
}
