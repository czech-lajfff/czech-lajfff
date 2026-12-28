// Státní opera v nízké až vysoké úrovni. Rozměry jsou v stateOperaPlan.ts (sdílí je Ultra).
import * as THREE from 'three';
import type { TowerKit } from './towerModels';
import { fill, plane, put, type Frame } from './newTownHall';
import { quads } from './nationalTheatre';
import { BACK, BLOCK, C, CHARIOTS, COLUMN, COLUMNS, FACES, FLY, FRONT, GABLE, GABLES, GENIUS, HALL_GABLE, LAMPS, MASS, PEDIMENT, PORCH, ROOFS, STAGE_ROOF, STEPS, VENT, Y, on, up, type Face, type P3, type Win, type XZ } from './stateOperaPlan';

const wall = '#cbc1b0', trim = '#d7cdbb', ground = '#b6ac9b', mean = '#c2b8a7', shaft = '#c7bca8', capital = '#cfc5b2', glass = '#3b3a3b', wood = '#4a2c26', metal = '#a9aca2', rust = '#a8705a', bronze = '#3d3b37', relief = '#e2ddd2', reliefHi = '#ece8df', tymp = '#8c8477', nicheBg = '#6d665b', grey = '#a49c8e', step = '#b4ada0';
const frame = (f: Face): Frame => ({ x: f.at[0], z: f.at[1], yaw: f.yaw });
export const poly = (k: TowerKit, list: P3[][], c: string): void => {
  const v = list.map(up).flatMap((q) => (q.length === 3 ? [q] : [[q[0], q[1], q[2]], [q[0], q[2], q[3]]])).flat(2), g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.computeVertexNormals(); k.add(g, c);
};
const shape = (w: Win, grow: number, n: number): XZ[] => {
  const a = w.w / 2 + grow, y0 = w.y - grow, y1 = w.y + w.h + grow;
  if (w.top === 'oval') return Array.from({ length: n * 2 }, (_, i): XZ => { const t = i / n * Math.PI; return [a * Math.cos(t), w.y + w.h / 2 + (w.h / 2 + grow) * Math.sin(t)]; });
  if (!w.top) return [[-a, y0], [a, y0], [a, y1], [-a, y1]];
  return [[-a, y0], [a, y0], ...Array.from({ length: n + 1 }, (_, i): XZ => { const t = i / n * Math.PI; return [a * Math.cos(t), y1 - a + a * Math.sin(t)]; })];
};
/** římsa podél stěny: spodek u líce, líc vyložený o `d`, vršek zpět ke stěně */
export function ledge(k: TowerKit, f: { at: XZ; yaw: number; len: number }, y0: number, y1: number, d: number, c: string, x0 = 0, x1 = f.len): void {
  const p = (x: number, y: number, z: number): number[] => { const q = on(f, x, z); return [q[0], y, q[1]]; }, a = x0 - (x0 ? 0 : d * 0.7), b = x1 + (x1 === f.len ? d * 0.7 : 0);
  quads(k, k.lod ? [[...p(a, y0, 0), ...p(b, y0, 0), ...p(b, y1, d), ...p(a, y1, d)]] : [[...p(a, y0, 0.02), ...p(b, y0, 0.02), ...p(b, y0 + (y1 - y0) * 0.45, d), ...p(a, y0 + (y1 - y0) * 0.45, d)], [...p(a, y0 + (y1 - y0) * 0.45, d), ...p(b, y0 + (y1 - y0) * 0.45, d), ...p(b, y1, d), ...p(a, y1, d)], [...p(a, y1, d), ...p(b, y1, d), ...p(b, y1, 0), ...p(a, y1, 0)]], c);
}

function windows(k: TowerKit, f: Face): void {
  const F = frame(f), near = !k.lod;
  for (const w of f.wins) {
    if (k.lod > 1 && (w.h < 1.9 || f.kind === 'side' && w.y < 4)) continue;
    const niche = w.hood === 'frame' && w.top === 'oval';
    const c = w.door ? wood : niche ? nicheBg : glass;
    if (!near) { if (w.top === 'arch' && k.lod < 2) fill(k, F, shape(w, 0, 3), w.x, 0.06, c); else plane(k, F, w.x, w.y, w.y + w.h, w.w, 0.06, c); if (k.lod < 2 && (w.hood === 'aedicule' || w.hood === 'tri')) fill(k, F, [[-w.w * 0.95, w.y + w.h + 0.5], [w.w * 0.95, w.y + w.h + 0.5], [0, w.y + w.h + 1.2]], w.x, 0.12, trim); continue; }
    fill(k, F, shape(w, w.hood === 'rays' ? 0.5 : 0.2, 6), w.x, 0.05, w.hood === 'rays' ? wall : trim);
    fill(k, F, shape(w, 0, 6), w.x, 0.09, c);
    if (niche) {
      put(F, k.add(new THREE.BoxGeometry(0.32, 0.14, 0.14), relief), w.x, w.y + 0.19, 0.15);
      put(F, k.add(new THREE.CylinderGeometry(0.28, 0.14, 0.34, 6), reliefHi), w.x, w.y + 0.42, 0.15);
      put(F, k.add(new THREE.SphereGeometry(0.18, 7, 5), reliefHi), w.x, w.y + 0.78, 0.16);
    } else if (w.door) { plane(k, F, w.x, w.y + 0.5, w.y + w.h * 0.45, w.w * 0.66, 0.11, glass); fill(k, F, shape({ ...w, y: w.y + w.h * 0.6, h: w.h * 0.36, w: w.w * 0.8 }, 0, 6), w.x, 0.11, glass); }
    else { plane(k, F, w.x, w.y, w.y + w.h, 0.08, 0.11, wood); if (w.h > 1.8) plane(k, F, w.x, w.y + w.h * 0.62, w.y + w.h * 0.62 + 0.08, w.w, 0.11, wood); }
    const t = w.y + w.h, box = (x: number, y0: number, y1: number, bw: number, d: number) => put(F, k.add(new THREE.BoxGeometry(bw, y1 - y0, d), trim), w.x + x, (y0 + y1) / 2, d / 2);
    if (w.hood === 'aedicule') {
      const y = t + 0.65, h = w.w * 0.95;
      for (const e of [-1, 1]) box(e * (w.w / 2 + 0.42), w.y - 0.05, y, 0.3, 0.3);
      box(0, y, y + 0.22, 2 * h, 0.42); put(F, k.add(new THREE.ExtrudeGeometry(new THREE.Shape([new THREE.Vector2(-h - 0.1, 0), new THREE.Vector2(h + 0.1, 0), new THREE.Vector2(0, 0.8)]), { depth: 0.42, bevelEnabled: false }), trim), w.x, y + 0.22, 0); box(0, w.y - 0.95, w.y - 0.1, w.w + 1.2, 0.12);
    } else if (w.hood === 'tri') { box(0, t + 0.25, t + 0.4, w.w + 0.6, 0.3); fill(k, F, [[-w.w * 0.8, t + 0.4], [w.w * 0.8, t + 0.4], [0, t + 0.95]], w.x, 0.2, trim); }
    else if (w.hood === 'flat') box(0, t + 0.3, t + 0.5, w.w + 0.6, 0.28);
    else if (w.hood === 'frame' && w.top === 'oval') { plane(k, F, w.x, 12.55, 15.2, 2.15, 0.03, trim); box(0, 15.2, 15.4, 2.4, 0.25); box(0, 12.45, 12.75, 1.5, 0.3); fill(k, F, [[-0.9, 15.4], [0.9, 15.4], [0.35, 15.95], [-0.35, 15.95]], w.x, 0.12, trim); }
    else if (w.hood === 'frame') { box(0, t + 0.45, t + 0.65, PIER - 0.8, 0.22); box(0, t, t + 0.45, 0.35, 0.28); }
  }
}
const PIER = 3.85;

function side(k: TowerKit, f: Face): void {
  const F = frame(f), near = !k.lod, c = f.len / 2, y0 = Math.max(f.y0, -k.under), upper = near ? wall : mean;
  if (f.y0 > 0 || k.lod > 1) plane(k, F, c, y0, f.top, f.len, 0, upper); else { plane(k, F, c, y0, Y.belt, f.len, 0, ground); plane(k, F, c, Y.belt, f.top, f.len, 0, upper); }
  windows(k, f); if (f.y0 > 0) { ledge(k, f, Y.louvre, Y.stage, 0.12, grey); return; }
  if (f.kind === 'stage') {
    ledge(k, f, Y.louvre, Y.stage, 0.14, grey); if (k.lod > 1) return; ledge(k, f, 16.1, 16.55, 0.45, trim); if (!near) return;
    ledge(k, f, 12.95, 13.25, 0.22, trim); ledge(k, f, 5.1, 5.45, 0.2, trim); for (const y of [19.5, 19.8, 20.1]) plane(k, F, c, y, y + 0.1, f.len, 0.16, '#6f6a61');
  } else {
    ledge(k, f, f.top - (f.kind === 'main' || f.kind === 'plain' ? 0.7 : 0.55), f.top, f.kind === 'side' || f.kind === 'wing' ? 0.55 : 0.75, trim); if (k.lod > 1) return;
    ledge(k, f, Y.belt, 6.55, 0.35, trim); if (!near) return;
    plane(k, F, c, 6.55, 7.1, f.len, 0.1, trim); for (let y = 1.3; y < 5.9; y += 0.92) plane(k, F, c, y, y + 0.05, f.len, 0.03, '#a48d66');
    if (f.kind === 'wing') { // pilastry s hlavicemi a vlys se závěsem nad oknem
      const x = f.wins[0].x, d = Math.min(2.25, x - 0.4); plane(k, F, x, 13, 13.95, 2 * d - 0.8, 0.05, trim); fill(k, F, [[-1.2, 13.75], [0, 13.4], [1.2, 13.75], [0.8, 13.2], [0, 13.05], [-0.8, 13.2]], x, 0.09, '#cdb68b');
      for (const e of [-1, 1]) { plane(k, F, x + e * d, 7.1, 14, 0.75, 0.1, trim); plane(k, F, x + e * d, 13.1, 13.95, 0.95, 0.16, '#cdb68b'); }
    }
    if (f.kind === 'side') { for (let i = 0; i <= 8; i++) plane(k, F, Math.min(f.len - 0.35, Math.max(0.35, 0.25 + i * 3.69)), 7.1, 14, 0.55, 0.1, trim); ledge(k, f, 11.35, 11.6, 0.2, trim); }
    if (f.kind === 'plain') for (let y = 8; y < 16; y += 1.05) plane(k, F, c, y, y + 0.05, f.len, 0.03, '#b9a276');
  }
}

function portico(k: TowerKit): void {
  const near = !k.lod, p = PORCH, w = 2 * p.half, z0 = FRONT.risalit, d = p.z - z0;
  // terasa, podesta a schody
  k.box(C, z0 + d / 2, w, d, p.y0, p.y1, near ? wall : mean); k.box(C, z0 + d / 2 + 0.1, w, d + 0.2, -k.under, p.floor, step);
  if (k.lod < 2) for (let i = 0; i < (near ? STEPS.n : 2); i++) { const n = near ? 1 : STEPS.n / 2, t = p.floor - (i + 1) * STEPS.rise * n; k.box(C, STEPS.z + (i + 0.5) * STEPS.tread * n, 2 * STEPS.half, STEPS.tread * n, -k.under, t, step); }
  if (k.lod > 1) k.box(C, STEPS.z + STEPS.n * STEPS.tread / 2, 2 * STEPS.half, STEPS.n * STEPS.tread, -k.under, p.floor / 2, step);
  if (near) { k.box(C, z0 + d / 2 + 0.12, w + 0.4, d + 0.25, p.y1 - 0.35, p.y1 - 0.05, trim); k.box(C, p.z - 0.15, w, 0.3, p.rail - 0.17, p.rail, trim); for (const e of [-1, 1]) k.box(C + e * (p.half - 0.15), z0 + d / 2, 0.3, d, p.rail - 0.17, p.rail, trim); }
  else { k.box(C, p.z - 0.15, w, 0.25, p.y1, p.rail, mean); for (const e of [-1, 1]) k.box(C + e * (p.half - 0.15), z0 + d / 2, 0.25, d, p.y1, p.rail, mean); }
  for (const x of p.columns) { k.add(new THREE.CylinderGeometry(p.r * 0.92, p.r, p.y0 - p.floor, near ? 9 : 4, 1, true).translate(x, (p.y0 + p.floor) / 2, p.line), ground); if (near) k.box(x, p.line, 0.9, 0.85, p.y0 - 0.35, p.y0, trim); }
  for (const x of p.piers) { k.box(x, p.line, 0.8, 0.8, p.floor, p.y0, ground); if (near) k.box(x, z0 + 0.35, 0.8, 0.7, p.floor, p.y0, ground); }
  if (near) {
    for (let i = 0; i < 28; i++) { const x = C - p.half + 0.9 + i * (w - 1.8) / 27; if (p.columns.every((q) => Math.abs(q - x) > 0.3)) k.add(new THREE.CylinderGeometry(0.1, 0.1, p.rail - p.y1 - 0.17, 4, 1, true).translate(x, (p.rail + p.y1 - 0.17) / 2, p.z - 0.15), trim); }
    for (const x of [...p.piers, C - 1.95, C + 1.95]) k.box(x, p.z - 0.2, 1, 0.42, p.y1, p.rail + 0.06, trim);
    for (const [x, z] of LAMPS) { k.add(new THREE.CylinderGeometry(0.07, 0.2, 2.6, 6, 1, true).translate(x, p.rail + 1.3, z), bronze); k.add(new THREE.CylinderGeometry(0.28, 0.16, 0.7, 6).translate(x, p.rail + 2.9, z), '#d9d2bb'); k.add(new THREE.ConeGeometry(0.34, 0.4, 6).translate(x, p.rail + 3.45, z), bronze); }
  }
  // sloupy vysokého řádu, kladí a štít
  const q = PEDIMENT, F: Frame = { x: C, z: q.z, yaw: 0 }, n = near ? 12 : k.lod > 1 ? 4 : 6, c = COLUMN;
  for (const x of COLUMNS) {
    k.add(new THREE.CylinderGeometry(c.r * 0.86, c.r, c.top - c.base - 0.95, n, 1, true).translate(x, (c.top - 0.95 + c.base) / 2, FRONT.columns), shaft); if (k.lod > 1) continue;
    k.add(new THREE.CylinderGeometry(c.r * 1.45, c.r * 0.85, 0.95, near ? 8 : 4, 1, true).rotateY(near ? Math.PI / 8 : Math.PI / 4).translate(x, c.top - 0.47, FRONT.columns), capital); if (near) k.box(x, FRONT.columns, 1.15, 1.15, c.base, c.base + 0.3, shaft);
  }
  for (const e of [-1, 1]) k.box(C + e * 6.65, (z0 + FRONT.columns + 0.65) / 2, 3.4, FRONT.columns + 0.65 - z0, -k.under, c.base, near ? wall : mean);
  k.box(C, (z0 + q.z) / 2, 2 * q.body, q.z - z0, Y.frieze, q.y - 0.55, near ? wall : mean); k.box(C, (z0 + q.z) / 2 + 0.3, 2 * q.half, q.z - z0 + 0.6, q.y - 0.55, q.y, trim);
  fill(k, F, [[-q.half, q.y], [q.half, q.y], [0, q.apex]], 0, 0.02, near ? tymp : mean);
  if (near) {
    // Spojitý vysoký reliéf podle skutečné obrysové siluety sousoší ve štítu + vystouplá druhá vrstva středových postav.
    const ridge: XZ[] = [
      [-6.8, 0.06], [6.8, 0.06], [6.4, 0.28], [5.4, 0.46], [4.7, 0.78], [4.1, 0.74], [3.5, 0.52],
      [2.85, 1.05], [2.4, 1.08], [1.95, 1.28], [1.4, 1.48], [0.95, 1.4], [0.55, 1.85], [0.1, 2.08],
      [-0.45, 2.22], [-0.95, 2.15], [-1.35, 1.72], [-1.75, 1.45], [-2.15, 1.62], [-2.55, 1.32],
      [-3.15, 0.92], [-3.7, 1.15], [-4.25, 1.08], [-4.8, 0.76], [-5.4, 0.62], [-6.1, 0.35],
    ];
    const baseShape = new THREE.Shape(ridge.map(([x, y]) => new THREE.Vector2(x, q.y + y)));
    put(F, k.add(new THREE.ExtrudeGeometry(baseShape, { depth: 0.16, bevelEnabled: false }), relief), 0, 0, 0.03);
    const core: XZ[] = [
      [-4.6, 0.16], [4.5, 0.16], [3.8, 0.52], [2.5, 0.95], [1.3, 1.3], [0.25, 1.82],
      [-0.55, 2.02], [-1.15, 1.78], [-1.85, 1.28], [-2.9, 0.88], [-3.9, 0.82],
    ];
    const coreShape = new THREE.Shape(core.map(([x, y]) => new THREE.Vector2(x, q.y + y)));
    put(F, k.add(new THREE.ExtrudeGeometry(coreShape, { depth: 0.12, bevelEnabled: false }), reliefHi), 0, 0, 0.17);
    put(F, k.add(new THREE.BoxGeometry(13.8, 0.16, 0.24), relief), 0, q.y + 0.08, 0.14);
    for (const [x, y, rx, ry] of [
      [-4.6, 0.58, 0.5, 0.26], [-2.75, 0.86, 0.52, 0.32], [-0.85, 1.48, 0.58, 0.44],
      [0.35, 1.32, 0.52, 0.38], [1.95, 0.98, 0.55, 0.32], [4.2, 0.55, 0.55, 0.26],
    ] as const) {
      put(F, k.add(new THREE.SphereGeometry(1, 6, 4).scale(rx, ry, 0.16), reliefHi), x, q.y + y, 0.24);
    }
  } else if (k.lod < 2) fill(k, F, [[-6.2, 18.12], [6.2, 18.12], [0, 20.1]], 0, 0.1, relief);
  const z1 = q.z + 0.62, y = q.y, a = q.apex + 0.1; poly(k, [[[C - q.half, y, z1], [C, a, z1], [C, a, q.back], [C - q.half, y, q.back]], [[C, a, z1], [C + q.half, y, z1], [C + q.half, y, q.back], [C, a, q.back]]], metal);
  quads(k, [[C - q.half, y - 0.05, z1, C, a - 0.42, z1, C, a, z1, C - q.half, y + 0.05, z1], [C, a - 0.42, z1, C + q.half, y - 0.05, z1, C + q.half, y + 0.05, z1, C, a, z1]], trim);
  quads(k, [[C, a - 0.4, q.z, C, a - 0.4, z1, C - q.half, y - 0.03, z1, C - q.half, y - 0.03, q.z], [C + q.half, y - 0.03, q.z, C + q.half, y - 0.03, z1, C, a - 0.4, z1, C, a - 0.4, q.z]], mean);
  if (near) for (const e of [-1, 1]) for (let i = 0; i < 10; i++) { const t = (i + 0.5) / 10; k.box(C + e * q.half * (1 - t), z1 - 0.1, 0.3, 0.16, y + (a - y) * t - 0.02, y + (a - y) * t + 0.36, bronze); }
}

function crown(k: TowerKit): void {
  const near = !k.lod, g = GENIUS, r = 10.55;
  // atika rizalitu, bloky s dvojspřežími lvů, génius na vrcholu štítu
  for (const e of [-1, 1]) { k.box(C + e * (r - 0.2), 20.3, 0.4, 9.2, Y.cornice, Y.attic, near ? trim : mean); }
  k.box(C, 24.95, 2 * r, 0.4, Y.cornice, Y.attic, near ? trim : mean);
  k.box(C, 25.4, 2 * r + 1.4, 1.7, Y.cornice - 0.1, Y.cornice - 0.01, near ? trim : mean);
  for (const [x, z] of CHARIOTS) {
    k.box(x, z, BLOCK.w, BLOCK.d, Y.cornice, BLOCK.top, near ? trim : mean); const y = BLOCK.top;
    if (k.lod > 1) { k.box(x, z, 1.4, 3, y, y + 2, bronze); continue; }
    k.box(x, z - 0.6, 1.1, 1.7, y + 0.5, y + 1.1, bronze); k.add(new THREE.CylinderGeometry(0.28, 0.5, 1.7, near ? 7 : 4, 1, true).translate(x, y + 1.95, z - 0.6), bronze); k.add(new THREE.SphereGeometry(0.24, near ? 7 : 4, 4).translate(x, y + 3, z - 0.6), bronze);
    if (near) { k.add(new THREE.TorusGeometry(0.95, 0.12, 4, 10, Math.PI).rotateY(Math.PI / 2).translate(x, y + 2.1, z - 1), bronze); for (const e of [-1, 1]) k.add(new THREE.TorusGeometry(0.62, 0.09, 4, 12).rotateY(Math.PI / 2).translate(x + e * 0.72, y + 0.66, z - 0.75), bronze); }
    for (const e of [-1, 1]) { k.box(x + e * 0.45, z + 1.05, 0.45, 1.35, y + 0.5, y + 1.05, bronze); if (near) { k.add(new THREE.SphereGeometry(0.38, 6, 5).translate(x + e * 0.45, y + 1.2, z + 1.8), bronze); for (const q of [0.55, 1.55]) k.box(x + e * 0.45, z + q, 0.34, 0.18, y, y + 0.55, bronze); } }
  }
  k.box(g.x, g.z, 1.3, 1.3, 20.4, g.y, near ? trim : mean); k.add(new THREE.CylinderGeometry(0.22, 0.62, g.h * 0.72, near ? 7 : 4, 1, true).translate(g.x, g.y + g.h * 0.36, g.z), bronze); k.add(new THREE.SphereGeometry(0.27, near ? 7 : 4, 4).translate(g.x, g.y + g.h * 0.83, g.z), bronze);
  if (near) for (const e of [-1, 1]) for (const back of [false, true]) { const w = ([[0.15, 1.6], [1.35, 2.9], [1.3, 2.2], [0.5, 1.2]] as XZ[]).map(([a, b]): XZ => [e * a, g.y + b]); fill(k, { x: g.x, z: g.z - 0.25, yaw: back ? Math.PI : 0 }, w, 0, 0, bronze); }
}

export function stateOpera(k: TowerKit): void {
  const near = !k.lod; k.wall(MASS.flat(), Y.wing);
  for (const x of PORCH.columns) k.wall([[x - 0.4, PORCH.line - 0.4], [x + 0.4, PORCH.line - 0.4], [x + 0.4, PORCH.line + 0.4], [x - 0.4, PORCH.line + 0.4]].flat(), PORCH.y1);
  for (const x of PORCH.piers) k.wall([[x - 0.4, PORCH.line - 0.4], [x + 0.4, PORCH.line - 0.4], [x + 0.4, PORCH.line + 0.4], [x - 0.4, PORCH.line + 0.4]].flat(), PORCH.y1);
  for (const f of FACES) side(k, f);
  poly(k, ROOFS, metal); poly(k, STAGE_ROOF, rust);
  // čela rizalitu nad hledištěm, hlediště nad střechou křídel, boční štíty
  const zb: Frame = { x: C, z: 15.7, yaw: Math.PI }; fill(k, zb, [[-10.55, 14.5], [10.55, 14.5], [10.55, Y.attic], [0, 21.6], [-10.55, Y.attic]], 0, 0, mean); fill(k, { x: 0, z: 15.72, yaw: 0 }, HALL_GABLE, 0, 0, mean); fill(k, { x: C, z: 25.15, yaw: 0 }, [[-10.55, Y.attic - 0.1], [10.55, Y.attic - 0.1], [0, 21.6]], 0, 0, near ? trim : mean);
  for (const g of GABLES) { const F: Frame = { x: g.x, z: GABLE.z, yaw: g.e * Math.PI / 2 }, a = GABLE; fill(k, F, [[-a.half, Y.wing], [a.half, Y.wing], [0, a.apex]], 0, 0.5, near ? trim : mean); if (near) fill(k, F, [[-2.6, 15.15], [2.6, 15.15], [0, 16.5]], 0, 0.54, relief); }
  // provaziště s plechovým zakončením
  const f = FLY, cx = (f.x0 + f.x1) / 2, cz = (f.z0 + f.z1) / 2; k.box(cx, cz, f.x1 - f.x0, f.z1 - f.z0, 14, Y.tower, near ? '#e0cd9f' : mean);
  const v = VENT; if (k.lod < 2) { k.box(v.x, v.z, v.w, v.d, v.y0 - 2, v.y1, mean); k.add(new THREE.ConeGeometry(v.w * 0.75, v.top - v.y1, 4).rotateY(Math.PI / 4).translate(v.x, (v.y1 + v.top) / 2, v.z), metal); }
  if (near) {
    k.box(cx, cz, f.x1 - f.x0 + 0.24, f.z1 - f.z0 + 0.24, f.parapet, Y.tower + 0.04, '#cfc6ae'); k.box(9, f.z0 - 0.3, 0.7, 0.5, Y.stage, Y.tower, '#8f8a7e');
    const b = FACES.find((q) => q.id === 'back')!, F = frame(b), c = b.len / 2; // zadní rizalit s obloukem a nízkým štítem
    const o = BACK.arch; fill(k, F, shape({ x: 0, y: o.y, w: o.w, h: o.h, top: 'arch' }, 0.3, 8), c, 0.07, trim); fill(k, F, shape({ x: 0, y: o.y, w: o.w, h: o.h, top: 'arch' }, 0, 8), c, 0.1, glass);
    for (const e of [-1, 1]) plane(k, F, c + e * 2.3, 5.5, 12.95, 0.7, 0.12, trim); fill(k, F, [[-BACK.half - 0.4, 13.1], [BACK.half + 0.4, 13.1], [0, BACK.apex]], c, 0.4, trim);
  }
  portico(k); crown(k);
}
