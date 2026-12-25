// Stavebnice hal metra v Ultra: vlastní obecné řešení čtyř typů, bez kopií skutečných obkladů, grafiky a děl.
// Souřadnice haly: kolej jízdy v x = 0, tunel u z = -15, schody za z = 50; druhý konec jízdy je hala otočená o 180°.
import * as THREE from 'three';
import { at, UltraBuilder, type Surface } from '../../city/ultra/ultraBuilder';
import { HALL, type HallSpec, SURFACE } from './stationMaterial';

const { edge, floor, near, far } = HALL;
/** podhled a strop nad kolejí u bočních nástupišť */
const ceiling = 3.95, crown = 4.7, wall = 7.4;
const LEN = far - near, MID = (far + near) / 2;
const FLOOR: Surface = { color: '#8f8b85', wood: SURFACE.floor, rough: 0.2 };
// barvu obkladu a kamene dodá stanice (`uTile`, `uStone`)
const TILE: Surface = { color: '#ffffff', wood: SURFACE.ceramic, rough: 0.16 };
const LAMELLA: Surface = { color: '#a9a8a4', wood: SURFACE.lamella, rough: 0.42, metal: 0.35 };
const STONE: Surface = { color: '#ffffff', wood: SURFACE.stone, rough: 0.12 };
const CONCRETE: Surface = { color: '#77736c', wood: SURFACE.concrete, rough: 0.9 };
const DARK: Surface = { color: '#1b1b1c', wood: SURFACE.concrete, rough: 0.95 };
const STEEL: Surface = { color: '#b4b5b4', rough: 0.3, metal: 0.9 };
const BLACK: Surface = { color: '#1d1f20', rough: 0.5 };
const PANEL: Surface = { color: '#cfcbc2', wood: SURFACE.vault, rough: 0.75 };
const LAMP: Surface = { color: '#fff3dd', glow: 3.2 };

/** středy sloupů podél koleje */
export const columnRows = (h: HallSpec): number[] => { const out: number[] = []; if (h.rows.x.length) for (let z = h.rows.first; z < far - 1; z += h.rows.pitch) out.push(z); return out; };
/** lavice u stěny mezi sloupy, u ostrovního nástupiště uprostřed */
const BENCHES = [-7, 8, 23, 38] as const;
const STAIRS = { w: 4, top: 3.35 } as const;
/** osy schodišť na čelní stěně */
const stairAxes = (h: HallSpec): number[] => h.type === 'side' ? [-4.7, 4.7] : [(h.tracks[0] + h.tracks[1]) / 2];

function column(b: UltraBuilder, h: HallSpec, x: number, z: number, top: number): void {
  const { cx, cz } = h.rows, sharp = cz > 1 ? 0.12 : 0.4;
  // zaoblený obdélník
  const n = 32, ring = Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), e = sharp;
    return new THREE.Vector2(Math.sign(c) * Math.abs(c) ** e * cx, Math.sign(s) * Math.abs(s) ** e * cz);
  });
  const shaft = (y0: number, y1: number, grow: number, s: Surface) => {
    const pos: number[] = [], nor: number[] = [], idx: number[] = [];
    ring.forEach((p, i) => {
      const a = ring[(i + n - 1) % n], c = ring[(i + 1) % n], l = Math.hypot(c.x - a.x, c.y - a.y), nx = (c.y - a.y) / l, nz = -(c.x - a.x) / l;
      for (const y of [y0, y1]) { pos.push(p.x + nx * grow, y, p.y + nz * grow); nor.push(nx, 0, nz); }
      const k = i * 2, m = ((i + 1) % n) * 2;
      idx.push(k, k + 1, m, m, k + 1, m + 1);
    });
    if (grow > 0) for (const [y, up] of [[y0, -1], [y1, 1]] as const) {
      const base = pos.length / 3;
      ring.forEach((p) => { pos.push(p.x * (1 + grow / cx), y, p.y * (1 + grow / cz)); nor.push(0, up, 0); });
      for (let i = 1; i < n - 1; i++) if (up > 0) idx.push(base, base + i + 1, base + i); else idx.push(base, base + i, base + i + 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setIndex(idx);
    b.add(g, at(x, 0, z), s);
  };
  shaft(floor, top, 0, STONE);
  shaft(floor, floor + 0.14, 0.012, STEEL);
  shaft(top - 0.3, top - 0.24, 0.03, STEEL);
}

/** `side` = kam míří opěradlo */
function bench(b: UltraBuilder, x: number, side: number, z: number): void {
  const oak: Surface = { color: '#9a6a3c', rough: 0.45 };
  for (const dz of [-0.95, 0.95]) {
    b.box(at(x, floor + 0.2, z + dz), 0.36, 0.05, 0.06, BLACK);
    b.box(at(x, floor + 0.21, z + dz), 0.06, 0.42, 0.06, BLACK);
    b.box(at(x + side * 0.24, floor + 0.62, z + dz, 0, 0, -side * 0.16), 0.04, 0.5, 0.06, BLACK);
  }
  for (let i = 0; i < 5; i++) b.box(at(x + side * (i * 0.092 - 0.2), floor + 0.44 - i * 0.006, z), 0.078, 0.035, 2.3, oak);
  for (let i = 0; i < 3; i++) b.box(at(x + side * (0.225 + i * 0.02), floor + 0.57 + i * 0.12, z, 0, 0, -side * 0.16), 0.028, 0.095, 2.3, oak);
}

function bins(b: UltraBuilder, x: number, side: number, z: number): void {
  // tříděný odpad: tři nádoby v jednom rámu
  ['#5b6063', '#b9942f', '#2f5f86'].forEach((color, i) => {
    const dz = (i - 1) * 0.4;
    b.box(at(x, floor + 0.46, z + dz), 0.34, 0.84, 0.37, { color: '#a5a7a6', rough: 0.36, metal: 0.8 });
    b.box(at(x, floor + 0.93, z + dz), 0.36, 0.1, 0.385, { color, rough: 0.4 });
    b.box(at(x - side * 0.176, floor + 0.78, z + dz), 0.012, 0.1, 0.24, BLACK);
  });
}

/** šikmé rameno schodů v nice za čelní stěnou */
function stairs(b: UltraBuilder, x: number): void {
  const w = STAIRS.w, rise = 0.158, run = 0.3, steps = 18;
  for (let i = 0; i < steps; i++) {
    const h = (i + 1) * rise, z = far + 0.9 + i * run;
    b.box(at(x, floor + h / 2, z + run / 2), w, h, run, { color: '#8b867f', wood: SURFACE.concrete, rough: 0.5 });
    b.box(at(x, floor + h + 0.002, z + 0.025), w, 0.006, 0.05, { color: '#d8cfae', rough: 0.6 });
  }
  const depth = 0.9 + steps * run + 1.6, z = far + depth / 2;
  b.box(at(x, floor - 0.05, far + 0.45), w, 0.1, 0.9, FLOOR);
  for (const s of [-1, 1]) {
    b.box(at(x + s * (w / 2 + 0.1), floor + 2.9, z), 0.2, 5.8, depth, TILE);
    for (const y of [0.92, 0.72]) b.tube([new THREE.Vector3(x + s * (w / 2 - 0.08), floor + y, far + 0.5), new THREE.Vector3(x + s * (w / 2 - 0.08), floor + y + steps * rise, far + 0.9 + steps * run)], 0.021, STEEL, 8, 2);
  }
  // střední madlo
  for (const y of [0.92, 0.72]) b.tube([new THREE.Vector3(x, floor + y, far + 0.9), new THREE.Vector3(x, floor + y + steps * rise, far + 0.9 + steps * run)], 0.021, STEEL, 8, 2);
  for (let i = 0; i <= steps; i += 6) b.box(at(x, floor + i * rise + 0.46, far + 0.92 + i * run), 0.035, 0.92, 0.035, STEEL);
  const pitch = Math.atan2(rise, run), slope = depth / Math.cos(pitch);
  b.box(at(x, floor + STAIRS.top + (depth / 2) * Math.tan(pitch) - 0.35, z, -pitch), w, 0.12, slope, CONCRETE);
  for (let i = 0; i < 3; i++) b.box(at(x, floor + STAIRS.top - 0.46 + (1 + i * 2) * Math.tan(pitch), far + 1 + i * 2, -pitch), 1.6, 0.05, 0.2, LAMP);
  b.box(at(x, floor + 4.4, far + depth), w, 4, 0.1, TILE);
}

/** čelní stěna přes celou halu s otvory kolejí a schodišť */
function endWall(b: UltraBuilder, h: HallSpec, z: number, top: number, holes: readonly { x: number; half: number; y0: number; y1: number }[]): void {
  let from = h.x0 - 0.2;
  const slab = (x0: number, x1: number, y0: number, y1: number, s: Surface) => { if (x1 - x0 > 0.01) b.box(at((x0 + x1) / 2, (y0 + y1) / 2, z), x1 - x0, y1 - y0, 0.24, s); };
  for (const o of [...holes].sort((p, q) => p.x - q.x)) {
    slab(from, o.x - o.half, 0, top, TILE);
    slab(o.x - o.half, o.x + o.half, o.y1, top, o.y0 ? TILE : { color: '#55524d', wood: SURFACE.concrete, rough: 0.8 });
    if (o.y0) slab(o.x - o.half, o.x + o.half, 0, o.y0, CONCRETE);
    from = o.x + o.half;
  }
  slab(from, h.x1 + 0.2, 0, top, TILE);
}

/** válcová plocha podél haly: oblouk elipsy s normálou dolů */
function vault(b: UltraBuilder, cx: number, half: number, spring: number, top: number, z0: number, z1: number, s: Surface, seg = 20): void {
  const pos: number[] = [], nor: number[] = [], idx: number[] = [], rise = top - spring;
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI, c = Math.cos(a), k = Math.sin(a), nx = -c / half, ny = -k / rise, l = Math.hypot(nx, ny);
    for (const z of [z0, z1]) { pos.push(cx + c * half, spring + k * rise, z); nor.push(nx / l, ny / l, 0); }
    if (i) { const q = i * 2; idx.push(q - 2, q - 1, q, q, q - 1, q + 1); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
  b.add(g, new THREE.Matrix4(), s);
}

/** nástupiště s bezpečnostním pásem a hmatovou linií podél každé koleje, které se dotýká */
function platforms(b: UltraBuilder, h: HallSpec): void {
  for (const [x0, x1] of h.platforms) {
    b.box(at((x0 + x1) / 2, floor - 0.09, MID), x1 - x0, 0.18, LEN, FLOOR);
    for (const track of h.tracks) for (const s of [-1, 1]) {
      const x = track + s * edge;
      if (Math.abs(x - (s > 0 ? x0 : x1)) > 0.01) continue;
      b.box(at(x + s * 0.16, floor / 2 - 0.1, MID), 0.2, floor - 0.12, LEN, CONCRETE);
      b.box(at(x + s * 0.05, floor + 0.002, MID), 0.1, 0.008, LEN, { color: '#d8d5cc', rough: 0.7 });
      b.box(at(x + s * 0.5, floor + 0.002, MID), 0.1, 0.008, LEN, { color: '#e6e2d6', rough: 0.6 });
      for (let i = 0; i < 4; i++) b.box(at(x + s * (0.66 + i * 0.055), floor + 0.004, MID), 0.028, 0.012, LEN, { color: '#cfc9b8', rough: 0.7 });
      // zábradlí u portálu se vstupem jen pro personál
      for (const y of [0.35, 0.7, 1.05]) b.box(at(x + s * 1.18, floor + y, near + 0.75), 1.5, 0.035, 0.035, STEEL);
      for (const d of [0.46, 1.9]) b.box(at(x + s * d, floor + 0.53, near + 0.75), 0.045, 1.06, 0.045, STEEL);
    }
  }
}

/** svršek a tma tunelů za halou; kolej jízdy má v tubusu a u portálu vlastní díly z Metro.ts */
function tracks(b: UltraBuilder, h: HallSpec): void {
  h.tracks.forEach((x, i) => {
    const z0 = i ? near - 12 : -near, z1 = far + 12, mid = (z0 + z1) / 2, len = z1 - z0;
    b.box(at(x, -0.04, mid), 2.9, 0.12, len, DARK);
    b.box(at(x, -0.02, MID), edge * 2 + 0.3, 0.05, LEN, DARK);
    for (const d of [-0.7175, 0.7175]) b.box(at(x + d, 0.17, mid), 0.075, 0.14, len, STEEL);
    b.box(at(x + 1.2, 0.28, mid), 0.075, 0.14, len, STEEL);
    for (let z = z0 + 0.4; z < z1; z += 0.65) b.box(at(x, 0.04, z), 2.35, 0.14, 0.22, CONCRETE);
    for (const [z, out] of i ? [[near, -1], [far, 1]] as const : [[far, 1]] as const) {
      for (const s of [-1, 1]) b.box(at(x + s * 2, 2.1, z + out * 6), 0.2, 4.2, 12, DARK);
      b.box(at(x, 4.25, z + out * 6), 4, 0.2, 12, DARK);
      b.box(at(x, 2, z + out * 12), 4, 4.4, 0.1, { color: '#050505', rough: 1 });
    }
    for (const [z, d] of [[near, 0.03], [far, -0.03]] as const) for (const s of [-1, 1]) b.box(at(x + s * 1.93, 2.1, z + d), 0.1, 4.2, 0.12, STEEL);
  });
}

/** boční stěna: obklad, sokl a lišta; `s` = na které straně haly leží */
function sideWall(b: UltraBuilder, x: number, s: number, y0: number, y1: number): void {
  b.box(at(x + s * 0.1, (y0 + y1) / 2, MID), 0.2, y1 - y0, LEN, TILE);
  b.box(at(x - s * 0.015, floor + 0.12, MID), 0.05, 0.24, LEN, STONE);
  b.box(at(x - s * 0.03, floor + 2.32, MID), 0.07, 0.035, LEN, STEEL);
  // za kolejí pokračuje pod úroveň nástupiště hrubý beton
  if (y0 < floor) b.box(at(x - s * 0.02, floor / 2, MID), 0.06, floor, LEN, CONCRETE);
}

/** svítidlo: zářič a dva plechové boky */
function lamp(b: UltraBuilder, x: number, y: number): void {
  b.box(at(x, y - 0.01, MID), HALL.lamp, 0.03, LEN - 0.6, LAMP);
  for (const s of [-1, 1]) b.box(at(x + s * (HALL.lamp / 2 + 0.015), y - 0.025, MID), 0.03, 0.07, LEN - 0.4, STEEL);
}

/** ostrovní nástupiště uprostřed: dvojice lavic zády k sobě a koše */
function islandFittings(b: UltraBuilder, h: HallSpec): void {
  const x = (h.tracks[0] + h.tracks[1]) / 2;
  for (const z of BENCHES) {
    for (const s of [-1, 1]) bench(b, x - s * 0.36, s, z);
    bins(b, x + 0.18, 1, z + 2.1); bins(b, x - 0.18, -1, z + 2.1);
  }
}

export function buildStation(h: HallSpec, seed = 1): UltraBuilder {
  const b = new UltraBuilder(seed), axes = stairAxes(h), flat = h.type === 'side' ? crown : h.ceiling + 1.2;
  const holes = h.tracks.map((x) => ({ x, half: 1.9, y0: 0, y1: 4.2 }));
  platforms(b, h); tracks(b, h);
  endWall(b, h, near - 0.12, flat, holes);
  endWall(b, h, far + 0.12, flat, [...holes, ...axes.map((x) => ({ x, half: STAIRS.w / 2, y0: floor - 0.1, y1: floor + STAIRS.top - 0.5 }))]);
  for (const x of axes) stairs(b, x);
  for (const l of h.lights) lamp(b, l.x, l.y);
  if (h.type === 'side') {
    for (const side of [-1, 1]) {
      const w = wall - edge;
      sideWall(b, side * wall, side, floor, ceiling);
      // podhled nad nástupištěm a svislé čelo ke koleji
      b.box(at(side * (edge + w / 2), ceiling + 0.05, MID), w, 0.1, LEN, LAMELLA);
      b.box(at(side * edge, (ceiling + crown) / 2, MID), 0.08, crown - ceiling, LEN, { color: '#8d8a84', wood: SURFACE.concrete, rough: 0.7 });
      for (const z of columnRows(h)) {
        column(b, h, side * h.rows.x[1], z, ceiling);
        b.box(at(side * (edge + w / 2), ceiling - 0.05, z), w, 0.1, 0.16, { color: '#8f8c86', rough: 0.5, metal: 0.5 });
      }
      for (const z of BENCHES) { bench(b, side * (wall - 0.42), side, z); bins(b, side * (wall - 0.24), side, z + 1.9); }
      // reproduktory a kamery pod stropem
      for (const z of [-2, 13, 28, 43]) {
        b.lathe(at(side * 3.2, ceiling - 0.05, z), [[0, 0], [0.12, 0], [0.13, 0.05]], { color: '#c9c8c4', rough: 0.5 }, 16);
        b.ball(side * 5.2, ceiling - 0.03, z + 1.4, 0.07, BLACK, 12);
      }
    }
    // strop nad kolejí s trámy
    b.box(at(0, crown + 0.06, MID), edge * 2 + 0.1, 0.12, LEN, DARK);
    for (let z = near + 1.5; z < far; z += 2.5) b.box(at(0, crown - 0.07, z), edge * 2, 0.14, 0.2, CONCRETE);
    return b;
  }
  const width = h.x1 - h.x0, mid = (h.x0 + h.x1) / 2, side = Math.sign(h.tracks[1]);
  islandFittings(b, h);
  if (h.type === 'island') {
    for (const [x, s] of [[h.x0, -1], [h.x1, 1]] as const) sideWall(b, x, s, 0, h.ceiling + 0.36);
    // strop bez sloupů: příčné nosníky a mezi nimi světlé panely, svítidla visí pod nosníky
    b.box(at(mid, h.ceiling + 0.4, MID), width, 0.1, LEN, PANEL);
    for (let z = near + 1.25; z < far; z += 2.5) {
      b.box(at(mid, h.ceiling + 0.18, z), width, 0.36, 0.42, { color: '#a5a098', wood: SURFACE.concrete, rough: 0.8 });
      if (Math.round((z - near) / 2.5) % 2) for (const l of h.lights) b.box(at(l.x, (l.y + h.ceiling) / 2, z), 0.02, h.ceiling - l.y, 0.02, STEEL);
    }
    for (const l of h.lights) b.box(at(l.x, l.y + 0.03, MID), HALL.lamp + 0.05, 0.06, LEN - 0.4, { color: '#8e9092', rough: 0.4, metal: 0.7 });
    return b;
  }
  // trojlodní ražená hala: dvě lodě s kolejemi, vyšší střední loď a mezi nimi průvlaky na sloupech nebo pilířích
  const rows = h.rows.x, half = 0.35, inner = 3.35, spring = h.beam;
  for (const [x, s] of [[h.x0, -1], [h.x1, 1]] as const) sideWall(b, x, s, 0, spring);
  const naves = [[-2.3, 4.3 - half, spring, 4.9], [4.3 + half, 10.3 - half, inner, 5.35], [10.3 + half, 16.9, spring, 4.9]] as const;
  for (const [a, c, y0, y1] of naves) {
    const cx = side * (a + c) / 2, w = (c - a) / 2;
    vault(b, cx, w, y0, y1, near, far, PANEL);
    // žebra v rozteči sloupů
    for (const z of columnRows(h)) vault(b, cx, w - 0.035, y0, y1 - 0.035, z - 0.14, z + 0.14, { color: '#a9a49a', wood: SURFACE.concrete, rough: 0.7 }, 16);
  }
  for (const x of rows) {
    b.box(at(x, (spring + inner) / 2 + 0.03, MID), half * 2, inner - spring + 0.06, LEN, { color: '#b7b1a6', wood: SURFACE.concrete, rough: 0.65 });
    for (const s of [-1, 1]) b.box(at(x + s * (half + 0.012), spring + 0.05, MID), 0.03, 0.1, LEN, STEEL);
    for (const z of columnRows(h)) column(b, h, x, z, spring);
  }
  return b;
}

/** výřezy textury s nápisy (v = 0 dole) a jejich poměr stran */
const CELL = { name: [0, 0.5, 1, 1], exit: [0, 0.25, 0.5, 0.5], line: [0.5, 0.25, 1, 0.5], clock: [0, 0, 0.25, 0.25] } as const;
type Cell = keyof typeof CELL;

function panel(b: UltraBuilder, m: THREE.Matrix4, w: number, h: number, cell: Cell): void {
  const [u0, v0, u1, v1] = CELL[cell], g = new THREE.PlaneGeometry(w, h);
  b.add(g, m, { color: '#ffffff' }, undefined, (i) => [i % 2 ? u1 : u0, i < 2 ? v1 : v0]);
}

/** tabule s názvem, závěsné tabule s linkou a výstupem a hodiny u portálu */
export function buildSigns(h: HallSpec): { signs: UltraBuilder; frames: UltraBuilder } {
  const signs = new UltraBuilder(1), frames = new UltraBuilder(2);
  /** název na stěně `x`, `s` = na které straně haly stěna leží */
  const onWall = (x: number, s: number, z: number) => {
    frames.box(at(x - s * 0.03, floor + 2.75, z), 0.08, 0.62, 3.3, BLACK);
    panel(signs, at(x - s * 0.075, floor + 2.75, z, 0, -s * Math.PI / 2), 3.2, 0.53, 'name');
  };
  /** závěsná tabule napříč nástupištěm: zepředu linka, od tunelu výstup */
  const across = (x: number, z: number, y: number, hang: number) => {
    frames.box(at(x, y, z), 1.66, 0.44, 0.12, BLACK);
    for (const s of [-1, 1]) frames.box(at(x + s * 0.7, y + 0.22 + hang / 2, z), 0.03, hang, 0.03, STEEL);
    panel(signs, at(x, y, z + 0.063), 1.6, 0.4, 'line');
    panel(signs, at(x, y, z - 0.063, 0, Math.PI), 1.6, 0.4, 'exit');
  };
  /** název podél koleje, čitelný z obou vlaků */
  const along = (x: number, z: number, y: number, hang: number) => {
    frames.box(at(x, y, z), 0.12, 0.48, 2.5, BLACK);
    if (hang) for (const s of [-1, 1]) frames.box(at(x, y + 0.24 + hang / 2, z + s * 1), 0.03, hang, 0.03, STEEL);
    for (const s of [-1, 1]) panel(signs, at(x + s * 0.063, y, z, 0, s * Math.PI / 2), 2.4, 0.4, 'name');
  };
  const clock = (x: number, y: number) => { frames.box(at(x, y, near + 0.05), 0.66, 0.66, 0.1, BLACK); panel(signs, at(x, y, near + 0.105), 0.6, 0.6, 'clock'); };
  if (h.type === 'side') {
    for (const side of [-1, 1]) {
      for (const z of [-12, 3, 18, 33, 47]) onWall(side * wall, side, z);
      for (const z of [0.5, 20.5, 40.5]) across(side * 3.1, z, ceiling - 0.55, 0.34);
      clock(side * 3.4, ceiling - 0.72);
      panel(signs, at(side * 5.4, floor + 2.75, near + 0.02), 3.2, 0.53, 'name');
    }
    return { signs, frames };
  }
  const mid = (h.tracks[0] + h.tracks[1]) / 2;
  for (const [x, s] of [[h.x0, -1], [h.x1, 1]] as const) for (const z of [-7, 8, 23, 38]) onWall(x, s, z);
  if (h.type === 'island') {
    for (const x of [h.lights[0].x, h.lights[2].x]) for (const z of [-6.5, 11, 28.5, 46]) along(x, z, 3.4, 0.36);
    for (const z of [0.5, 20.5, 40.5]) across(mid, z, 3.4, 0.38);
  } else {
    // názvy v otvorech mezi sloupy hned pod průvlakem
    const cz = columnRows(h), gap = h.rows.pitch / 2;
    if (h.type === 'columns') for (const x of h.rows.x) cz.forEach((z, i) => { if (i % 3 === 1) along(x, z + gap, h.beam - 0.24, 0); });
    else for (const x of h.rows.x) for (const s of [-1, 1]) for (const z of cz) {
      // na pilířích visí název na obkladu
      frames.box(at(x + s * (h.rows.cx + 0.03), floor + 1.85, z), 0.06, 0.48, 2.5, BLACK);
      panel(signs, at(x + s * (h.rows.cx + 0.065), floor + 1.85, z, 0, s * Math.PI / 2), 2.4, 0.4, 'name');
    }
    for (const z of [0.5, 20.5, 40.5]) across(mid, z, 3.35, 1.7);
  }
  clock(mid, 3.3);
  return { signs, frames };
}

/** místa čekajících: `x` od koleje, `z` podél haly; mimo sloupy, lavice a zábradlí */
export function waitingSpots(h: HallSpec, count: number, rnd: () => number): { x: number; z: number; heading: number }[] {
  const out: { x: number; z: number; heading: number }[] = [], rows = columnRows(h), mid = h.tracks.length > 1 ? (h.tracks[0] + h.tracks[1]) / 2 : null;
  for (let tries = 0; out.length < count && tries < count * 40; tries++) {
    // strana koleje, u které čekají: u ostrovního nástupiště polovina na vlak opačným směrem
    const own = rnd() < 0.5, track = own || h.tracks.length < 2 ? h.tracks[0] : h.tracks[1], side = h.tracks.length < 2 ? (own ? -1 : 1) : Math.sign(mid! - track);
    const x = track + side * (2.35 + 3.9 * rnd() ** 1.6), z = near + 2.5 + (LEN - 8) * rnd();
    if (h.rows.x.some((c) => Math.abs(x - c) < h.rows.cx + 0.49) && rows.some((c) => Math.abs(z - c) < h.rows.cz + 0.52)) continue;
    if (mid !== null && Math.abs(x - mid) < 1.1 && BENCHES.some((c) => z > c - 1.6 && z < c + 3.1)) continue;
    if (out.some((p) => Math.hypot(p.x - x, p.z - z) < 0.8)) continue;
    // většina hledí ke koleji, někdo podél nástupiště
    out.push({ x, z, heading: rnd() < 0.7 ? -side * Math.PI / 2 + (rnd() - 0.5) * 0.9 : rnd() * Math.PI * 2 });
  }
  return out;
}
