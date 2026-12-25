// Staroměstská radnice podrobně (rozměry a zdroje v world/townHall.ts): věž z opukového zdiva s tmavými nárožími,
// hodiny na čtyřech stranách, krakorcový ochoz s arkádou a věžičkami, břidlicová střecha; kaple s arkýřem.
import * as THREE from 'three';
import { TOWNHALL as T } from '../../townHall';
import { clockFace, DARK_FACE, PALE_INK } from './clock';
import { COPPER, GLASS, GOLD, IRON, SLATE, arcade, bracket, corbels, dormer, faces, gargoyle, helm, hipRoof, lantern, quoins, shield, slab, window } from './gothic';
import { KIND, LAYER, at, ellipse, foil, gothicArch, gothicTop, ngon, rect, shift, type Mason, type P2, type Profile, type Stone } from './mason';
import { leaf } from './ornament';
import { place, type Statues } from './statues';
import { townHallTorso } from './townHallTorso';

const OPUKA: Stone = { color: '#ada089', kind: KIND.rubble, soot: 0.2 }, BRICKISH: Stone = { color: '#8d6353', kind: KIND.rubble, soot: 0.2 }, QUOIN: Stone = { color: '#8c8475', soot: 0.34 };
const TRIM: Stone = { color: '#a08d70', soot: 0.3 }, DARK: Stone = { color: '#7f705b', soot: 0.42 }, BLOCK: Stone = { color: '#a3957a', kind: KIND.ashlar, soot: 0.22 }, PANEL: Stone = { color: '#b3ab87', layer: LAYER.stucco, soot: 0.1 };
const FIGURE: Stone = { color: '#9c8a70', soot: 0.3 };
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const tr = (m4: THREE.Matrix4, x: number, y: number, z = 0) => m4.clone().multiply(at(x, y, z));
const STRING: Profile = [[0, -0.12], [0.06, -0.1], [0.12, -0.02], [0.2, 0.04], [0.22, 0.12], [0, 0.32]];
const HOOD: Profile = [[-0.02, 0], [-0.02, 0.09], [0.1, 0.13], [0.16, 0.08], [0.18, 0]];

export function townHall(m: Mason, statues: Statues): void {
  tower(m);
  gallery(m);
  roof(m);
  chapel(m, statues);
  oriel(m, statues);
  townHallTorso(m);
}

function tower(m: Mason): void {
  const top = T.gallery - 0.9;
  faces(T.x0, T.x1, T.z0, T.z1).forEach(({ m: f, w }, side) => {
    const holes: P2[][] = [], y0 = -m.under;
    // k orloji dvě pravoúhlá kamenná okna s mříží nad sebou, k západu a severu po jednom úzkém
    const win: [number, number, number, number][] = side === 0 ? [[-0.05, 17.9, 1.15, 3.4], [-0.25, 30.8, 1.3, 3.9]] : side === 2 ? [[0.2, 30.2, 0.95, 2.8]] : side === 3 ? [[-0.3, 29.6, 0.8, 2.4]] : [];
    for (const [x, y, ww, h] of win) {
      const hole = shift(slab(ww, 0, h), x, y);
      holes.push(hole);
      m.reveal(f, hole, 0, -0.62, TRIM); m.panel(f, hole, -0.6, GLASS);
      m.trim(f, hole, [[-0.03, -0.02], [-0.03, 0.05], [0.06, 0.08], [0.2, 0.06], [0.22, 0]], TRIM, true);
      m.trim(f, [[x - ww / 2 - 0.34, y - 0.16], [x + ww / 2 + 0.34, y - 0.16]], [[0, 0.02], [0.02, 0.2], [0.1, 0.22], [0.16, 0]], TRIM);
      // odlehčovací pás z cihel nad oknem
      m.trim(f, [[x + ww / 2 + 0.3, y + h + 0.2], [x + ww * 0.3, y + h + 0.62], [x, y + h + 0.75], [x - ww * 0.3, y + h + 0.62], [x - ww / 2 - 0.3, y + h + 0.2]], [[0, 0.004], [0, 0.03], [0.5, 0.03], [0.5, 0.004]], BRICKISH);
      m.fine(() => {
        for (let i = 1; i < 5; i++) m.rod(V(x - ww / 2 + ww * i / 5, y, -0.22).applyMatrix4(f), V(x - ww / 2 + ww * i / 5, y + h, -0.22).applyMatrix4(f), 0.016, IRON, 5);
        for (let i = 1; i < 8; i++) m.rod(V(x - ww / 2, y + h * i / 8, -0.22).applyMatrix4(f), V(x + ww / 2, y + h * i / 8, -0.22).applyMatrix4(f), 0.016, IRON, 5);
      });
    }
    m.wall(f, slab(w, y0, T.gallery - 0.25), holes, OPUKA);
    clock(m, tr(f, side === 1 || side === 3 ? 0 : 0.05, 0), side);
    // kotevní železa
    m.fine(() => { for (const [x, y] of [[-4.6, 26], [4.4, 25], [-4.5, 39], [4.5, 38.6]]) m.rod(V(x, y, 0.06).applyMatrix4(f), V(x + 0.05, y + 1, 0.06).applyMatrix4(f), 0.035, IRON, 5); });
  });
  for (const [x, sx] of [[T.x0, -1], [T.x1, 1]]) for (const [z, sz] of [[T.z0, -1], [T.z1, 1]]) { quoins(m, x, z, sx, sz, 0, T.course - 0.15, QUOIN); quoins(m, x, z, sx, sz, T.course + 0.2, top, QUOIN); }
  m.course(rect((T.x0 + T.x1) / 2, (T.z0 + T.z1) / 2, T.x1 - T.x0, T.z1 - T.z0), STRING, T.course, DARK);
}

/** hodiny v rámovaném štukovém poli, dole ležaté oválné okénko */
function clock(m: Mason, f: THREE.Matrix4, side: number): void {
  const w = 4.7, y0 = T.course + 0.3, y1 = T.gallery - 1.15, r = T.clockR, oval = ellipse(0, y0 + 0.62, 0.72, 0.36, 24);
  m.plate(f, slab(w, y0, y1), [oval], 0, 0.1, PANEL);
  m.panel(f, oval, 0.02, { ...GLASS, color: '#17191c' });
  m.trim(f, oval, [[0, 0.1], [0, 0.16], [0.07, 0.17], [0.12, 0.1]], PANEL, true);
  m.trim(f, slab(w, y0, y1), [[0, 0], [0.02, 0.16], [-0.1, 0.18], [-0.14, 0.11], [-0.2, 0.1]], PANEL, true);
  // štuková pole v rozích
  for (const e of [-1, 1]) for (const [a, b] of [[y1 - 0.25, y1 - 1.0], [y0 + 0.25, y0 + 1.6]]) m.fine(() => m.trim(f, [[e * (w / 2 - 0.28), a], [e * (w / 2 - 0.28), b], [e * (w / 2 - (b > a ? 0.95 : 0.8)), a]], [[0, 0.1], [0, 0.125], [0.05, 0.125], [0.05, 0.1]], PANEL, true));
  clockFace(m, tr(f, 0, T.clock + 0.1, 0.13), r, String(side), DARK_FACE, PALE_INK, { ...PANEL, color: '#a79f7e' });
}

function gallery(m: Mason): void {
  const plan = rect(0, 0, T.gx * 2, T.gz * 2), y = T.gallery, bx = (T.x0 + T.x1) / 2, bz = (T.z0 + T.z1) / 2;
  m.course(rect(bx, bz, T.x1 - T.x0, T.z1 - T.z0), [[0, -0.25], [0.05, -0.2], [0.05, -0.05], [0.12, 0]], y - 0.9, DARK);
  faces(-T.gx, T.gx, -T.gz, T.gz).forEach(({ m: f, w }) => {
    const z = -0.42;
    corbels(m, tr(f, 0, 0, z), w - 2.4, y - 0.9, 13, 0.42, 0.62, DARK);
    // obloučky mezi krakorci
    m.fine(() => m.plate(f, slab(w - 2, y - 0.62, y - 0.2), Array.from({ length: 12 }, (_, i) => shift(gothicArch(0.5, 0.05, 0.95, 4), (i - 5.5) * (w - 2.4) / 13, y - 0.622)), -0.2, 0, DARK));
    // plný parapet se slepými čtyřlisty, nad ním arkáda na sloupcích
    m.wall(f, slab(w, y - 0.2, T.rail), [], TRIM);
    m.fine(() => { for (let i = 0; i < 9; i++) m.trim(f, foil((i - 4) * (w - 2.4) / 9, y + 0.5, 0.36, 4, 5), [[0, 0], [0, 0.05], [0.06, 0.05], [0.09, 0]], TRIM, true); });
    arcade(m, tr(f, 0, 0, -0.08), w - 1.8, T.rail + 0.02, T.eave - 0.12, 7, 0.24, TRIM);
    m.fine(() => { for (let i = 0; i <= 7; i++) { const x = -(w - 1.8) / 2 + i * (w - 1.8) / 7, p = V(x, 0, -0.2).applyMatrix4(f); m.loft(p.x, p.z, [[0.2, T.rail], [0.2, T.rail + 0.1], [0.12, T.rail + 0.18], [0.11, T.rail + 0.85], [0.13, T.rail + 0.9], [0.19, T.rail + 1.08], [0.19, T.rail + 1.14]], 8, TRIM); } });
    // stěna jádra za ochozem
    m.wall(tr(f, 0, 0, -1.05), slab(w - 2.1, y - 0.1, T.eave + 0.2), [], { ...OPUKA, soot: 0.5, ao: 0.6 });
  });
  m.course(plan, [[0, -0.42], [0.05, -0.36], [0.14, -0.3], [0.16, -0.18], [0.03, -0.1]], y, DARK);
  m.course(plan, [[0.02, -0.08], [0.1, -0.04], [0.12, 0.05], [-0.02, 0.1], [-0.3, 0.1]], T.rail, TRIM);
  m.prism(rect(0, 0, T.gx * 2 - 0.3, T.gz * 2 - 0.3), y - 0.3, y - 0.05, DARK, true, true);
  m.course(plan, [[-0.3, -0.12], [0, -0.12], [0.06, -0.06], [0.2, 0.02], [0.28, 0.06], [0.28, 0.14], [0.05, 0.2]], T.eave - 0.1, DARK);
  // nárožní věžičky na odstupňovaných krakorcích
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x = sx * T.turretX, z = sz * T.turretZ, r = T.turretR + 0.12;
    bracket(m, x, z, T.gallery - 2.7, T.gallery - 0.45, r, 8, DARK, 6);
    m.prism(ngon(x, z, r, 8), T.gallery - 0.45, T.rail, TRIM);
    lantern(m, x, z, T.rail, T.eave + 0.55, r, TRIM);
    helm(m, x, z, T.eave + 0.5, T.turretTop, r + 0.1, 8, SLATE, { ball: 0.17 });
    gargoyle(m, at(x + sx * r * 0.7, T.gallery - 0.7, z + sz * r * 0.7, Math.atan2(sx, sz)), 0.95, DARK);
  }
}

function roof(m: Mason): void {
  const w = T.gx * 2 + 0.4, d = T.gz * 2 + 0.4, y0 = T.eave + 0.05, H = T.ridge - y0;
  // dole mírně vyhnutá krytina
  hipRoof(m, 0, 0, w, d, 2.9, y0, T.ridge, SLATE, true);
  m.course(rect(0, 0, w, d), [[0.1, -0.02], [0.1, 0.05], [-0.55, 1.35]], y0, SLATE);
  const at0 = (nx: number, nz: number, y: number, u: number): THREE.Matrix4 => { const t = (y - y0) / H, e = nx ? w / 2 * (1 - t) : d / 2 - t * (d / 2 - 1.45); return at(nx * e + nz * u, y, nz * e - nx * u, Math.atan2(nx, nz)); };
  for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    // velký zděný vikýř s měděnou stříškou nahoře, malé ve dvou řadách pod ním
    dormer(m, tr(at0(nx, nz, 57.6, 0), 0, 0, 0.12), 1.6, 1.55, 2.4, { color: '#7d5a4a', kind: KIND.rubble, soot: 0.3 }, { ...COPPER, color: '#64887a' });
    for (const [y, u] of [[53.2, -2.4], [53.2, 2.4], [55.6, 0]]) m.fine(() => dormer(m, tr(at0(nx, nz, y, u), 0, 0, 0.08), 0.62, 0.45, 1.1, { ...COPPER, color: '#5f8374' }, { ...COPPER, color: '#5f8374' }));
  }
  for (const s of [-1, 1]) {
    const z = s * 1.35;
    m.loft(0, z, [[0.55, T.ridge - 0.5], [0.3, T.ridge + 0.25], [0.12, T.ridge + 1.1], [0.05, T.top - 1.9]], 8, COPPER);
    m.ball(0, T.top - 1.75, z, 0.4, GOLD, 18);
    m.rod(V(0, T.top - 1.6, z), V(0, T.top, z), 0.03, GOLD, 6);
    m.fine(() => { m.ball(0, T.top - 1.05, z, 0.09, GOLD, 10); m.panel(at(0.03, T.top - 0.75, z, 0.6), [[0, 0], [0.55, 0.08], [0.42, 0.2], [0.55, 0.36], [0, 0.42]], 0, GOLD); m.panel(at(0.03, T.top - 0.75, z, 0.6 + Math.PI), shift([[-0.55, 0.08], [0, 0], [0, 0.42], [-0.55, 0.36], [-0.42, 0.2]], 0, 0), 0, GOLD); });
  }
}

/** kaple: jen tři venkovní stěny a dva nárožní opěráky */
function chapel(m: Mason, statues: Statues): void {
  const E = 9.78, S = 5.5, N = T.cz0, top = T.chapel, y0 = -m.under;
  const east = at(E, 0, 0, Math.PI / 2), south = at((T.x1 + E) / 2, 0, S, 0), north = at((T.x1 + E) / 2, 0, N, Math.PI), sw = E - T.x1;
  const side = (f: THREE.Matrix4, w: number, wins: number[], doorway: number[]): void => {
    const holes: P2[][] = [];
    // vysoká okna s kružbou, dole malá zamřížovaná okna
    for (const x of wins) holes.push(window(m, f, x, T.sill, 1.35, 4.5, TRIM, { depth: 0.62, splay: 0.24, lights: 2, k: 0.95, trim: HOOD }));
    for (const x of doorway) {
      const o = window(m, f, x, 2.3, 0.95, 1.6, TRIM, { depth: 0.6, splay: 0.14, trim: HOOD, glass: { ...GLASS, color: '#15171a' } });
      holes.push(o);
      m.fine(() => { for (let i = -2; i <= 2; i++) m.rod(V(x + i * 0.17, 2.3, -0.12).applyMatrix4(f), V(x + i * 0.17, 4.5, -0.12).applyMatrix4(f), 0.018, GOLD, 5); for (let i = 0; i < 6; i++) m.rod(V(x - 0.46, 2.6 + i * 0.36, -0.12).applyMatrix4(f), V(x + 0.46, 2.6 + i * 0.36, -0.12).applyMatrix4(f), 0.014, GOLD, 5); });
    }
    m.wall(f, slab(w, T.plinth, top), holes.filter((h) => h[0][1] > T.plinth), OPUKA);
    m.wall(f, slab(w, y0, T.plinth), holes.filter((h) => h[0][1] <= T.plinth), { ...BLOCK, color: '#8a7565' });
    // římsa soklu, břidlicová podokenní římsa, arkatura parapetu a hlavní římsa
    const edge: P2[] = [[w / 2, 0], [-w / 2, 0]], run = (p: Profile, y: number, s: Stone) => m.trim(tr(f, 0, y), [[-w / 2, 0], [w / 2, 0]], p.map(([o, h]) => [-h, o] as P2).reverse(), s);
    void edge;
    run([[0, -0.15], [0.1, -0.08], [0.14, 0.02], [0, 0.22]], T.plinth, DARK);
    run([[0, -0.35], [0.16, -0.3], [0.2, -0.2], [0, 0.42]], T.sill - 0.55, { ...SLATE, soot: 0.2 });
    run([[0, -0.1], [0.08, -0.06], [0.1, 0.04], [0, 0.14]], top - 2.15, DARK);
    run([[0, -0.4], [0.06, -0.3], [0.2, -0.14], [0.24, 0], [0.05, 0.12]], top, DARK);
    m.fine(() => { const n = Math.round(w / 0.62), cw = w / n; m.plate(f, slab(w, top - 1.95, top - 0.42), Array.from({ length: n }, (_, i) => shift(gothicArch(cw * 0.7, 0.85, 0.95, 5), -w / 2 + (i + 0.5) * cw, top - 1.85)), 0, 0.1, TRIM); });
  };
  side(east, 6.8, [-2.35, 2.75], [2.55, -2.6]);
  side(south, sw, [0.1], [0.3]);
  side(north, sw, [0], []);
  // nárožní opěráky s fiálami a sochami pod baldachýny
  for (const [x0, x1, z0, z1] of [[9.6, 10.62, 3.4, 5.62], [9.6, 10.1, N - 0.05, -3.35]]) {
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0, d = z1 - z0, plan = rect(cx, cz, w, d);
    m.prism(plan, y0, T.plinth, { ...BLOCK, color: '#8a7565' }, false);
    m.prism(plan, T.plinth, top, BLOCK, true);
    for (const y of [T.plinth, T.sill - 0.4, top - 2.1]) m.course(plan, [[0, -0.12], [0.07, -0.08], [0.1, 0.02], [0, 0.16]], y, DARK);
    m.course(plan, [[0, -0.3], [0.14, -0.1], [0.18, 0.02], [0, 0.14]], top, DARK);
    niche(m, statues, at(x1, 0, cz, Math.PI / 2), 11.2, cz > 0 ? 'svetice' : 'biskup');
  }
  niche(m, statues, at(8.0 + 1.35, 0, S, 0), 11.0, 'kniha');
  // znaky v pásu nad soklem (jen obecná pole)
  const arms: [string, string][] = [['#8f2f28', '#d8b04a'], ['#d1a83f', '#2a2523'], ['#2e4a78', '#d9d3c3'], ['#b6402f', '#e2dccb'], ['#cfc8b6', '#8f2f28'], ['#3d6a43', '#d8b04a']];
  [-2.9, -2.1, 1.9, 2.7].forEach((z, i) => m.fine(() => shield(m, tr(east, z * -1 * -1, 7.75, 0.02), 0.58, ...arms[i], i)));
  [-1.4, -0.6, 0.3, 1.1].forEach((x, i) => m.fine(() => shield(m, tr(south, x, 7.75, 0.02), 0.56, ...arms[(i + 2) % 6], i + 1)));
  // stanová střecha opřená o věž
  const a = V(T.x1 - 0.05, top + 0.05, N - 0.35), b = V(E + 0.75, top + 0.05, N - 0.35), c = V(E + 0.75, top + 0.05, S + 0.35), d = V(T.x1 - 0.05, top + 0.05, S + 0.35), p = V(T.x1 - 0.05, T.chapelRidge, -1.5), q = V(T.x1 - 0.05, T.chapelRidge, 1.7);
  m.tri(a, p, b, SLATE); m.quad(b, p, q, c, SLATE); m.tri(c, q, d, SLATE);
  for (const [u, v] of [[b, p], [c, q]]) m.rod(u, v, 0.07, { ...COPPER, color: '#5c6d68' }, 6);
  m.fine(() => { for (const [x, z, yaw] of [[8.2, -3.2, Math.PI / 2], [8.2, 3.4, Math.PI / 2]]) dormer(m, at(x, 21.0, z, yaw), 0.6, 0.45, 1.2, { ...COPPER, color: '#5f8374' }, { ...COPPER, color: '#5f8374' }); });
}

/** socha na listové konzole pod věžičkovým baldachýnem; počátek na líci stěny */
export function niche(m: Mason, statues: Statues, f: THREE.Matrix4, y: number, id: string, size = 1.05, s: Stone = FIGURE, frame: Stone = TRIM): void {
  const p = V(0, 0, 0.3 * size).applyMatrix4(f), h = 1.9 * size;
  m.loft(p.x, p.z, [[0.03, y - 0.75 * size], [0.1 * size, y - 0.6 * size], [0.2 * size, y - 0.32 * size], [0.36 * size, y - 0.14 * size], [0.38 * size, y]], 8, frame);
  m.prism(ngon(p.x, p.z, 0.38 * size, 8), y - 0.01, y, frame);
  if (statues.has(id)) m.fine(() => place(m, statues, id, tr(f, 0, y, 0.3 * size).multiply(new THREE.Matrix4().makeScale(size, size, size)), s));
  m.fine(() => {
    for (let i = 0; i < 5; i++) leaf(m, tr(f, 0, y - 0.62 * size, 0.3 * size).multiply(new THREE.Matrix4().makeRotationY((i - 2) * 0.62)).multiply(at(0, 0, 0.12 * size)), 0.2 * size, 0.46 * size, 0.2 * size, frame);
    // baldachýn: prstenec obloučků se štítky a jehlan
    const c = y + h + 0.12;
    for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3, g = f.clone().multiply(at(0, 0, 0.3 * size)).multiply(at(0, 0, 0, a)).multiply(at(0, c, 0.33 * size)), w = 0.38 * size; m.plate(g, [[-w / 2, 0], [w / 2, 0], [w / 2, 0.24 * size], [0, 0.6 * size], [-w / 2, 0.24 * size]], [shift(gothicArch(w * 0.74, 0.02, 0.9, 4), 0, 0.001)], -0.05, 0.03, frame, true); }
    m.prism(ngon(p.x, p.z, 0.34 * size, 6), c + 0.22 * size, c + 0.3 * size, frame, true, true);
  });
  m.pinnacle(p.x, p.z, y + h + 0.35 * size, 0.26 * size, 1.5 * size, frame, 0.3, 0, 4);
}

function oriel(m: Mason, statues: Statues): void {
  const { ox, oz, oR, corbel, oFloor, oEave, oTop } = T, ap = oR * Math.cos(Math.PI / 8), side = 2 * oR * Math.sin(Math.PI / 8);
  // pilíř s listovou hlavicí
  m.prism(rect(ox + 0.05, oz, 1.6, 1.9), -m.under, 0.7, { ...BLOCK, soot: 0.4 });
  m.prism(ngon(ox + 0.1, oz, 0.92, 8), 0.7, corbel - 0.9, BLOCK);
  m.course(ngon(ox + 0.1, oz, 0.92, 8), [[0.18, 0], [0.16, 0.1], [0.04, 0.24], [0, 0.4]], 0.7, TRIM);
  m.loft(ox + 0.1, oz, [[0.92, corbel - 0.9], [0.98, corbel - 0.85], [0.9, corbel - 0.75], [1.12, corbel]], 8, TRIM);
  m.fine(() => { for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2; leaf(m, at(ox + 0.1 + Math.sin(a) * 0.9, corbel - 0.72, oz + Math.cos(a) * 0.9, a), 0.44, 0.78, 0.34, TRIM); } });
  // krakorec s obloučky
  bracket(m, ox, oz, corbel, oFloor, oR, 8, TRIM, 5);
  m.course(ngon(ox, oz, oR, 8), [[0, -0.2], [0.08, -0.14], [0.14, 0], [0, 0.18]], oFloor, DARK);
  for (let i = -2; i <= 2; i++) {
    const a = Math.PI / 2 + i * Math.PI / 4, f = at(ox, 0, oz, a).multiply(at(0, 0, ap));
    const hole = window(m, f, 0, 10.3, side * 0.56, 4.7, TRIM, { depth: 0.42, splay: 0.12, lights: 2, k: 0.95, trim: [[-0.01, 0], [-0.01, 0.06], [0.06, 0.08], [0.1, 0]] });
    m.wall(f, slab(side, oFloor, oEave), [hole], BLOCK);
    // parapet se slepou kružbou
    m.fine(() => { for (const e of [-0.25, 0.25]) m.trim(f, shift(gothicArch(side * 0.4, 0.62, 0.95, 5), e * side * 0.92, 8.75), [[0, 0], [0, 0.05], [0.05, 0.05], [0.08, 0]], TRIM, true); });
    // vimperk nad oknem: štít s kraby a křížovou kytkou před slepou arkaturou
    const y = 10.3 + 4.7 + gothicTop(side * 0.56, 0.95), gw = side * 0.86, gh = 2.2;
    m.fine(() => {
      const g = tr(f, 0, y - 0.55, 0.06);
      m.plate(g, [[-gw / 2, 0.1], [gw / 2, 0.1], [0, gh]], [foil(0, 0.72, 0.2, 3, 4)], 0, 0.1, TRIM);
      m.trim(g, [[gw / 2 + 0.04, 0.05], [0, gh + 0.1], [-gw / 2 - 0.04, 0.05]], [[0, 0.02], [0, 0.17], [0.09, 0.17], [0.09, 0.02]], TRIM);
      for (const e of [-1, 1]) for (let k = 0; k < 5; k++) { const t = (k + 0.6) / 5.4; m.crocket(tr(g, e * (gw / 2 + 0.08) * (1 - t), 0.1 + (gh + 0.05) * t, 0.1).multiply(new THREE.Matrix4().makeRotationZ(e * 0.4)).multiply(at(0, 0, 0, e * Math.PI / 2)), 0.19, TRIM); }
      const q = V(0, gh + 0.2, 0.1).applyMatrix4(g); m.finial(q.x, q.y, q.z, 0.24, TRIM);
      for (let k = 0; k < 3; k++) m.trim(f, shift(gothicArch(side * 0.25, 1.25, 0.95, 5), (k - 1) * side * 0.31, oEave - 2.0), [[0, 0], [0, 0.05], [0.04, 0.05], [0.07, 0]], TRIM, true);
    });
  }
  // sochy na nárožních sloupcích
  const ids = ['kniha', 'madona', 'rytir', 'svetice'];
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 2 + (i - 1.5) * Math.PI / 4, x = ox + Math.sin(a) * oR, z = oz + Math.cos(a) * oR;
    m.loft(x, z, [[0.13, oFloor], [0.11, oFloor + 0.2], [0.11, 11.2]], 8, TRIM);
    niche(m, statues, at(x, 0, z, a).multiply(at(0, 0, -0.16)), 12, ids[i], 0.78);
  }
  m.course(ngon(ox, oz, oR, 8), [[0, -0.42], [0.08, -0.32], [0.22, -0.14], [0.28, 0], [0.28, 0.1], [0.05, 0.16]], oEave, DARK);
  helm(m, ox, oz, oEave + 0.1, oTop - 1.2, oR + 0.22, 8, SLATE, { copper: 0.14, ball: 0.24, flare: 0.1 });
  m.fine(() => { m.rod(V(ox, oTop - 0.1, oz - 0.28), V(ox, oTop - 0.1, oz + 0.28), 0.03, GOLD, 6); m.rod(V(ox, oTop - 0.5, oz), V(ox, oTop + 0.4, oz), 0.03, GOLD, 6); });
}
