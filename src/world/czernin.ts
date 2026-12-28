// Černínský palác v nízké až vysoké úrovni. Rozměry jsou v czerninPlan.ts (sdílí je Ultra).
import * as THREE from 'three';
import { centerKit } from './modelCenter';
import type { TowerKit } from './towerModels';
import { fill, plane, put, type Frame } from './newTownHall';
import { quads } from './nationalTheatre';
import { ledge, poly } from './stateOpera';
import { CENTER, BALCONY, CHIMNEYS, COLUMN, COLUMNS, EDGE, EYES, FACES, FRONT, HALF, LOGGIA, MASS, MODERN_BLOCKS, MODERN_FACES, PAVILION, PIER, PORCH, PORTAL, PORTICO, ROOFS, SIDE_PORTALS, TOWER_AXES, TOWER_PILASTERS, Y, axis, on, type Face, type Win, type XZ } from './czerninPlan';

const wall = '#d3cec5', trim = '#dcd7cd', stone = '#c8c1b6', facet = ['#d1cbbe', '#bcb6ab', '#a49e94', '#b7b1a6'], mean = '#c4beb2', plain = '#ccc7bd', glass = '#3a3c3f', shade = '#5d564c', dark = '#2f2b27', tile = '#b7654f', copper = '#6f8f7c', modern = '#c5bfb5';
const frame = (f: Face): Frame => ({ x: f.at[0], z: f.at[1], yaw: f.yaw });

/** pás před stěnou: líc a oba boky, na přání i vršek */
function strip(k: TowerKit, f: Face, x: number, w: number, y0: number, y1: number, d: number, c: string, top = false, z = 0): void {
  const p = (e: number, y: number, q: number): number[] => { const [a, b] = on(f, x + e * w / 2, q); return [a, y, b]; };
  quads(k, [[...p(-1, y0, d), ...p(1, y0, d), ...p(1, y1, d), ...p(-1, y1, d)], [...p(-1, y0, z), ...p(-1, y0, d), ...p(-1, y1, d), ...p(-1, y1, z)], [...p(1, y0, d), ...p(1, y0, z), ...p(1, y1, z), ...p(1, y1, d)], ...(top ? [[...p(-1, y1, d), ...p(1, y1, d), ...p(1, y1, z), ...p(-1, y1, z)]] : [])], c);
}
const gable = (w: number, y: number, hood: 'tri' | 'seg', rise: number): XZ[] => (hood === 'tri' ? [[-w / 2, y], [w / 2, y], [0, y + rise]] : [[-w / 2, y], [w / 2, y], [w * 0.36, y + rise * 0.55], [w * 0.14, y + rise * 0.82], [-w * 0.14, y + rise * 0.82], [-w * 0.36, y + rise * 0.55]]);
const arch = (r: number, spring: number, base: number, n: number): XZ[] => [[-r, base], [r, base], ...Array.from({ length: n + 1 }, (_, i): XZ => { const t = i / n * Math.PI; return [r * Math.cos(t), spring + r * Math.sin(t)]; })];

function windows(k: TowerKit, f: Face, o = 0): void {
  const F = frame(f), near = !k.lod;
  for (const w of f.wins) {
    if (k.lod > 1 && (w.h < 2.4 || f.kind === 'modern' || f.kind === 'court')) continue;
    const t = w.y + w.h, simple = f.kind === 'court' || f.kind === 'modern';
    if (!near || simple) { plane(k, F, w.x, w.y, t, w.w, o + 0.05, glass); if (near && !simple || k.lod === 1 && w.hood) fill(k, F, gable(w.w + 1, t + 0.8, w.hood!, 0.8), w.x, o + 0.1, trim); continue; }
    plane(k, F, w.x, w.y - 0.2, t + 0.2, w.w + 0.44, o + 0.04, w.arch ? wall : trim); plane(k, F, w.x, w.y, t, w.w, o + 0.07, glass);
    if (w.bars) { for (const e of [-0.25, 0, 0.25]) plane(k, F, w.x + e * w.w, w.y, t, 0.05, o + 0.1, dark); plane(k, F, w.x, w.y + w.h * 0.48, w.y + w.h * 0.52, w.w, o + 0.1, dark); continue; }
    plane(k, F, w.x, w.y, t, 0.08, o + 0.1, stone); if (w.h > 2) plane(k, F, w.x, w.y + w.h * 0.64, w.y + w.h * 0.64 + 0.08, w.w, o + 0.1, stone);
    if (w.hood) {
      strip(k, f, w.x, w.w + 0.95, t + 0.72, t + 0.88, o + 0.34, trim, true); fill(k, F, gable(w.w + 1, t + 0.88, w.hood, 0.85), w.x, o + 0.26, trim); fill(k, F, gable(w.w + 0.45, t + 0.96, w.hood, 0.5), w.x, o + 0.28, stone);
      strip(k, f, w.x, w.w + 0.6, w.y - 0.42, w.y - 0.2, o + 0.22, trim, true);
    }
  }
}
/** diamantová bosáž: řady nízkých jehlanů mezi x0 a x1 */
function diamonds(k: TowerKit, f: Face, x0: number, x1: number, y0: number, y1: number, n: number, z: number, proud = 0.17): void {
  const rows = Math.round((y1 - y0) / 0.85), h = (y1 - y0) / rows, w = (x1 - x0) / n, p = (x: number, y: number, q: number): number[] => { const [a, b] = on(f, x, q); return [a, y, b]; };
  const sides: number[][][] = [[], [], [], []];
  for (let j = 0; j < rows; j++) for (let i = 0; i < n; i++) {
    const a = x0 + i * w + 0.03, b = x0 + (i + 1) * w - 0.03, c = y0 + j * h + 0.03, d = y0 + (j + 1) * h - 0.03, m = p((a + b) / 2, (c + d) / 2, z + proud), q = [p(a, c, z), p(b, c, z), p(b, d, z), p(a, d, z)];
    q.forEach((e, s) => sides[s].push([...e, ...q[(s + 1) % 4], ...m]));
  }
  // jen trojúhelníky, barva podle natočení plošky ke světlu
  sides.forEach((list, s) => { const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(list.flat(), 3)); g.computeVertexNormals(); k.add(g, facet[[2, 1, 0, 3][s]]); });
}

function front(k: TowerKit, f: Face): void {
  const near = !k.lod, F = frame(f), n = near ? 6 : 3, z = COLUMN.z - FRONT, arches = new Set([...SIDE_PORTALS, 13, 14, 15]);
  for (let i = 0; i < COLUMNS.length; i++) {
    const x = COLUMNS[i] + HALF, d = PIER.z - FRONT;
    if (k.lod > 1) { strip(k, f, x, 1.3, Y.base, Y.cornice, z + 0.6, stone); continue; }
    strip(k, f, x, PIER.w, -k.under, Y.boss, d, near ? stone : mean);
    strip(k, f, x, 1.75, Y.boss, Y.base, d - 0.1, trim, true); strip(k, f, x, 1.55, Y.abacus, Y.cornice, z + 0.75, trim);
    // polosloup a hlavice
    const shaft = new THREE.CylinderGeometry(COLUMN.r * 0.87, COLUMN.r, Y.cap - Y.base, n, 1, true, -Math.PI / 2, Math.PI); put(F, k.add(shaft, wall), x, (Y.cap + Y.base) / 2, z);
    const cap = new THREE.CylinderGeometry(COLUMN.r * 1.45, COLUMN.r * 0.87, Y.abacus - Y.cap, near ? 5 : 3, 1, true, -Math.PI / 2, Math.PI); put(F, k.add(cap, stone), x, (Y.cap + Y.abacus) / 2, z);
    if (!near) continue;
    strip(k, f, x, 2, Y.abacus - 0.2, Y.abacus, z + 0.92, trim, true); strip(k, f, x, 1.62, Y.base, Y.base + 0.3, z + 0.8, trim, true); diamonds(k, f, x - PIER.w / 2, x + PIER.w / 2, Y.plinth, Y.boss, 2, d);
  }
  ledge(k, f, Y.boss, Y.belt, k.lod ? 0.6 : 0.35, trim); if (k.lod > 1) return;
  for (const i of SIDE_PORTALS) {
    const x = axis(i) + HALF, d = PORTAL.z - FRONT, F1: Frame = { x: axis(i), z: PORTAL.z, yaw: 0 }, r = PORTAL.w / 2; strip(k, f, x, 2 * PORTAL.half + 0.3, -k.under, BALCONY.y0, d, near ? wall : mean);
    fill(k, F1, arch(r, PORTAL.spring, 0, near ? 8 : 3), 0, 0.05, shade); if (near) { fill(k, F1, arch(r + 0.3, PORTAL.spring, 0, 8), 0, 0.03, trim); fill(k, F1, arch(r * 0.72, PORTAL.spring, 0, 6), 0, 0.08, '#5a3d2a'); }
  }
  if (near) for (let i = 0; i < COLUMNS.length - 1; i++) { if (arches.has(i)) continue; const a = COLUMNS[i] + HALF + PIER.w / 2, b = COLUMNS[i + 1] + HALF - PIER.w / 2; diamonds(k, f, a, b, 3.55, Y.boss, 3, 0); diamonds(k, f, a, b, Y.plinth, 1.7, 3, 0); }
  porch(k);
}
/** střední portál se třemi oblouky a průběžný balkon na krakorcích */
function porch(k: TowerKit): void {
  const near = !k.lod, side = (a: XZ, b: XZ): Face => ({ id: '', at: a, yaw: Math.atan2(-(b[1] - a[1]), b[0] - a[0]), len: Math.hypot(b[0] - a[0], b[1] - a[1]), y0: 0, top: BALCONY.y0, kind: 'front', wins: [] });
  for (let i = 1; i < PORCH.length; i++) {
    const s = side(PORCH[i - 1], PORCH[i]), F = frame(s); plane(k, F, s.len / 2, -k.under, BALCONY.y0, s.len, 0, near ? wall : mean); const r = s.len > 5 ? 1.75 : s.len > 3 ? 1.25 : 0; if (!r) continue;
    if (near) fill(k, F, arch(r + 0.28, s.len > 5 ? 3 : 3.3, 0, 8), s.len / 2, 0.03, trim); fill(k, F, arch(r, s.len > 5 ? 3 : 3.3, 0, near ? 8 : 3), s.len / 2, 0.05, shade); if (near) fill(k, F, arch(r * 0.7, 2.7, 0, 6), s.len / 2, 0.08, '#5a3d2a');
  }
  const b = BALCONY, band = (y0: number, y1: number, c: string): void => { quads(k, EDGE.slice(1).map((q, i) => { const p = EDGE[i]; return [p[0], y0, p[1], q[0], y0, q[1], q[0], y1, q[1], p[0], y1, p[1]]; }), c); };
  const deck = new THREE.ShapeGeometry(new THREE.Shape(EDGE.map(([x, z]) => new THREE.Vector2(x, -z)))); k.add(deck.clone().rotateX(-Math.PI / 2).translate(0, b.y1, 0), stone); if (near) { const under = deck.rotateX(Math.PI / 2).scale(1, 1, -1).translate(0, b.y0, 0); under.computeVertexNormals(); k.add(under, shade); }
  band(b.y0, b.y1, trim); if (!near) { band(b.y1, b.rail, mean); return; }
  band(b.rail - 0.18, b.rail, trim); band(b.y1, b.y1 + 0.15, trim); band(b.y1 + 0.15, b.rail - 0.18, '#a29d92');
  for (let i = 1; i < EDGE.length; i++) { const s = side(EDGE[i - 1], EDGE[i]); if (s.len < 2) continue; const n = Math.round(s.len / 0.5), P = Math.max(1, Math.round(s.len / 4.65)); quads(k, Array.from({ length: n }, (_, j) => { const x = (j + 0.5) / n * s.len, p = on(s, x - 0.11, 0.04), q = on(s, x + 0.11, 0.04); return [p[0], b.y1 + 0.15, p[1], q[0], b.y1 + 0.15, q[1], q[0], b.rail - 0.18, q[1], p[0], b.rail - 0.18, p[1]]; }), trim); for (let j = 0; j <= P; j++) strip(k, s, Math.min(s.len - 0.3, Math.max(0.3, j / P * s.len)), 0.6, b.y1, b.rail + 0.05, 0.1, trim); }
  for (const x of COLUMNS) if (Math.abs(x) < b.x && Math.abs(x) > 7.5) for (const e of [-0.6, 0.6]) k.box(x + e, PIER.z + 0.6, 0.36, 1.2, b.y0 - 0.7, b.y0, stone);
}
function tower(k: TowerKit, f: Face): void {
  const near = !k.lod, F = frame(f), c = f.len / 2; if (k.lod > 1) return;
  ledge(k, f, Y.boss, Y.belt, 0.35, trim); for (const e of TOWER_PILASTERS) { plane(k, F, c + e, Y.base, Y.cap, 1.15, 0.12, near ? trim : stone); plane(k, F, c + e, Y.cap, Y.abacus, 1.5, 0.22, stone); if (near) { strip(k, f, c + e, 1.4, Y.abacus, Y.cornice, 0.25, trim); strip(k, f, c + e, 1.4, Y.belt, Y.base, 0.2, trim); } }
  if (f.y0 < -8) ledge(k, f, Y.low - 0.4, Y.low, 0.3, trim); if (!near) return;
  const x = [0.1, c - 5.05 - 1, c - 5.05 + 1, c - 1.3, c + 1.3, c + 5.05 - 1, c + 5.05 + 1, f.len - 0.1]; for (let i = 0; i < 8; i += 2) diamonds(k, f, x[i], x[i + 1], f.y0 < -8 ? 0 : Y.plinth, Y.boss, i % 6 ? 3 : 2, 0, 0.13); // a pole nad okny
  for (const e of TOWER_AXES) diamonds(k, f, c + e - 1, c + e + 1, 3.95, Y.boss, 2, 0, 0.13);
  if (f.y0 < -8) for (let y = -8; y < Y.low - 0.8; y += 0.75) plane(k, F, c, y, y + 0.06, f.len, 0.03, '#ada79c');
}
/** střed zahradní strany: serliany, nika se vstupem, balustráda a slepé oblouky mezi pilastry */
function loggia(k: TowerKit, f: Face): void {
  const near = !k.lod, F = frame(f), c = f.len / 2, p = PORTICO, L = LOGGIA; ledge(k, f, 6.75, 7.2, 0.4, trim); ledge(k, f, Y.loggia - 0.6, Y.loggia, 0.35, trim); if (k.lod > 1) { for (const e of [-1, 1]) plane(k, F, c + e * p.x, p.floor, p.beam, 2 * p.half, 0.04, shade); return; }
  for (const e of [-1, 1]) {
    const x = c + e * p.x; plane(k, F, x, p.floor, p.beam, 2 * p.half, 0.04, shade); fill(k, F, arch(p.r, p.spring, p.beam - 0.1, near ? 10 : 4), x, 0.05, shade); if (!near) continue;
    fill(k, F, [...arch(p.r + 0.45, p.spring, p.spring, 10).slice(2), ...arch(p.r, p.spring, p.spring, 10).slice(2).reverse()], x, 0.12, trim);
    for (const s of [-1, 1]) { strip(k, f, x + s * 4.05, 2.6, p.beam - 0.05, p.spring, 0.16, trim); for (const q of [p.column, p.half + 0.1]) put(F, k.add(new THREE.CylinderGeometry(0.33, 0.38, p.beam - p.floor, 7, 1, true), trim), x + s * q, (p.beam + p.floor) / 2, 0.2); }
    fill(k, F, arch(0.85, -3.4, p.floor, 6), x, 0.08, stone);
  }
  fill(k, F, arch(p.nicheW / 2, p.niche[1] - p.nicheW / 2, p.niche[0], near ? 8 : 3), c, 0.06, shade); fill(k, F, arch(p.doorW / 2, p.door[1] - p.doorW / 2, p.door[0], near ? 8 : 3), c, 0.06, dark);
  if (near) { k.add(new THREE.CylinderGeometry(0.3, 0.62, 2.9, 6, 1, true).translate(...stand(f, c, 0.3, 2.15)), trim); k.add(new THREE.SphereGeometry(0.28, 6, 5).translate(...stand(f, c, 0.3, 3.8)), trim); }
  for (let i = 0; i <= L.n; i++) { const x = Math.min(f.len - 0.45, Math.max(0.45, c + (i - L.n / 2) * L.pitch)); strip(k, f, x, near ? 0.8 : 0.9, 7.2, L.spring, 0.2, near ? trim : stone); if (near) strip(k, f, x, 1.05, L.spring - 0.75, L.spring, 0.32, stone, true); }
  if (!near) return;
  for (let i = 0; i < L.n; i++) { const x = c + (i - 3) * L.pitch; fill(k, F, [...arch(L.arch + 0.3, L.spring, L.spring, 8).slice(2), ...arch(L.arch, L.spring, L.spring, 8).slice(2).reverse()], x, 0.14, trim); plane(k, F, x, 7.2, L.rail, L.pitch - 0.8, 0.12, '#a29d92'); for (let j = 0; j < 7; j++) plane(k, F, x + (j - 3) * 0.45, 7.2, L.rail - 0.15, 0.2, 0.17, trim); strip(k, f, x, L.pitch - 0.8, L.rail - 0.17, L.rail, 0.24, trim, true); }
}
const stand = (f: Face, x: number, z: number, y: number): [number, number, number] => { const [a, b] = on(f, x, z); return [a, y, b]; };

export function czernin(k: TowerKit): void {
  const near = !k.lod; k.wall(MASS.flat(), Y.cornice);
  for (let i = 1; i < 9; i++) if (i !== 1 && i !== 8 && i !== 5) { const a = PORCH[i - 1], b = PORCH[i]; k.wall([a[0], a[1], b[0], b[1], b[0], b[1] - 0.6, a[0], a[1] - 0.6], BALCONY.y0); }
  // Pilíře a boční portály vystupují před líc stěny, bez vlastní kolize by do nich chodec zašel.
  const bastion = (x: number, half: number, z: number, top: number): void => { k.wall([x - half, FRONT, x + half, FRONT, x + half, z, x - half, z], top); };
  for (const x of COLUMNS) bastion(x, PIER.w / 2, PIER.z, Y.boss);
  for (const i of SIDE_PORTALS) bastion(axis(i), PORTAL.half + 0.15, PORTAL.z, BALCONY.y0);
  for (const f of FACES) {
    const deep = f.y0 < 0 ? f.y0 === Y.garden && f.kind !== 'front' ? -Math.max(9, k.under) : -k.under : f.y0, F = frame(f);
    plane(k, F, f.len / 2, deep, f.top, f.len, 0, near ? f.kind === 'court' ? plain : wall : mean); windows(k, f);
    if (f.kind === 'front') front(k, f); else if (f.kind === 'tower') tower(k, f); else if (f.kind === 'loggia') loggia(k, f);
    if (f.kind !== 'modern') ledge(k, f, f.top, f.kind === 'loggia' ? Y.north : f.top > 20 ? Y.eave : f.top + (f.top > 19 ? 0.35 : 0.2), f.top > 20 ? f.kind === 'front' ? 1.75 : 0.65 : 0.5, trim, f.kind === 'front' ? -0.6 : f.id === 'northEast' ? -1.7 : 0, f.kind === 'front' ? f.len + 0.6 : f.id === 'south' ? f.len + 1.7 : f.len);
  }
  for (const f of MODERN_FACES) { plane(k, frame(f), f.len / 2, -k.under, f.top, f.len, 0, modern); windows(k, f); }
  for (const [x0, x1, z0, z1, h] of MODERN_BLOCKS) k.add(new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, h, (z0 + z1) / 2), '#9b958b');
  // schodišťová hala, štít jižního traktu, střechy, komíny
  quads(k, PAVILION.map((b, i) => { const a = PAVILION.at(i - 1)!; return [b[0], 0, b[1], a[0], 0, a[1], a[0], 19.1, a[1], b[0], 19.1, b[1]]; }), plain);
  fill(k, { x: -42, z: -35.75, yaw: Math.PI }, [[-8, 18.5], [8, 18.5], [8, 19.6], [0, 25.2], [-8, 19.6]], 0, 0, plain); fill(k, { x: 60.6, z: -38.4, yaw: Math.PI }, [[-8.5, 18.9], [8.5, 18.9], [8.5, 20.1], [0, 23.1], [-8.5, 20.1]], 0, 0, plain);
  poly(k, ROOFS, tile); for (const [x0, x1, z0, z1, y0, y1] of CHIMNEYS) k.box((x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0, y0, y1, plain);
  if (k.lod > 1) { k.box(0, 11.3, 8.4, 6, -k.under, BALCONY.rail, mean); centerKit(k, CENTER); return; }
  for (const e of EYES) { // volské oko: segment okna pod měděnou stříškou
    const F: Frame = { x: e.x, z: e.z, yaw: e.yaw }, lid = new THREE.CylinderGeometry(1.35, 1.35, 1.9, near ? 8 : 4, 1, true, 0, Math.PI).rotateZ(Math.PI / 2).rotateX(-Math.PI / 2).rotateY(Math.PI / 2).scale(1, 0.72, 1);
    put(F, k.add(lid, copper), 0, e.y - 0.1, -0.75); fill(k, F, arch(1.32, 0, 0, near ? 8 : 4).slice(2).map(([x, y]): XZ => [x, e.y - 0.1 + y * 0.72]), 0, 0.21, trim); if (near) fill(k, F, arch(0.95, 0, 0, 6).slice(2).map(([x, y]): XZ => [x, e.y - 0.05 + y * 0.72]), 0, 0.23, dark);
  }
  centerKit(k, CENTER);
}
