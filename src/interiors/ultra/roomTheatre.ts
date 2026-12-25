// Divadelní sál Ultra: portál s oponou a kulisami, dvě patra lóží, malovaný strop s křišťálovým lustrem a čalouněná křesla.
// Řady, jeviště a pokladna stojí na kolizích běžného sálu; lóže a portál jsou nad hlavami.
import * as THREE from 'three';
import { at, type Surface, UltraBuilder } from '../../city/ultra/ultraBuilder';
import type { Lamp, Parts } from './roomFurniture';
import { desk, moulding, rope } from './roomMuseum';
import { BRASS, door, type Palette, V, wallFrame } from './roomShell';

const VELVET: Surface = { color: '#8c1a24', wood: -0.9, rough: 0.96 }, DAMASK: Surface = { color: '#7a2227', wood: -0.8, rough: 0.85 }, IVORY: Surface = { color: '#eadfc6', wood: -0.3, rough: 0.55 };
const GILT: Surface = { color: '#d0a04a', metal: 0.88, rough: 0.3 }, OAK: Surface = { color: '#5f3b22', rough: 0.34 }, PALETTE: Palette = { wall: '#7a2227', ceiling: '#eadfc6', wood: '#5f3b22', trim: '#48301f', floor: '#6a4326' };
/** hloubka jeviště, lóží a výška podlah obou pater */
const STAGE = 6, TIER = 1.75, TIERS = [3.15, 5.75] as const, OPEN = 6.6;

/** řady křesel: střed řady a polohy sedadel, shodné s místy diváků */
export function theatreSeats(W: number, D: number): { z: number; xs: number[] }[] {
  const xs: number[] = [];
  for (let j = -30; j <= 45; j++) { const x = -4.5 + j * 0.6; if (Math.abs(x) + 0.29 < W * 0.35) xs.push(x); }
  return Array.from({ length: 8 }, (_, r) => ({ z: -D / 2 + 10 + r * 1.8, xs }));
}

/** látka se záhyby: svislý pás šířky w od y0 do y1, `gather` stáhne pás k jedné straně (opona přivázaná šňůrou) */
function cloth(b: UltraBuilder, m: THREE.Matrix4, w: number, y0: number, y1: number, folds: number, s: Surface, gather = 0, depth = 0.11): void {
  const nx = folds * 8, ny = 20, g = new THREE.PlaneGeometry(w, y1 - y0, nx, ny).translate(0, (y0 + y1) / 2, 0), p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) / w + 0.5, t = (p.getY(i) - y0) / (y1 - y0), pull = gather ? 1 - 0.62 * Math.exp(-(((t - 0.3) / 0.28) ** 2)) : 1;
    p.setX(i, (gather < 0 ? -0.5 + u * pull : 0.5 - (1 - u) * pull) * w);
    p.setZ(i, depth * pull * (Math.sin(u * folds * Math.PI * 2) + 0.3 * Math.sin(u * folds * Math.PI * 4 + 1 + t)));
  }
  g.computeVertexNormals();
  b.add(g, m, s, (q) => 0.62 + 0.38 * (q.z / (depth * 1.3) * 0.5 + 0.5));
}

export function parquet(b: UltraBuilder, W: number, D: number): void {
  b.box(at(0, -0.03, 0), W, 0.02, D, { color: '#120b07', rough: 1 });
  // rybí kost
  const l = 0.62, w = 0.105, step = w * Math.SQRT2;
  for (let c = 0, x = -W / 2; x < W / 2 + 0.3; x += l / Math.SQRT2, c++) for (let z = -D / 2; z < D / 2; z += step) {
    if (Math.abs(x) > W / 2 - 0.2 || Math.abs(z) > D / 2 - 0.2) continue;
    b.board(at(x, -0.011, z).multiply(at(0, 0, 0, 0, (c % 2 ? 1 : -1) * Math.PI / 4)).multiply(at(0, 0, 0, Math.PI / 2)), l, w - 0.002, 0.02, { color: PALETTE.floor, rough: 0.34 }, 0.22);
  }
  // koberce: obě boční uličky a pás za posledními řadami
  const rug: Surface = { color: '#6b1620', wood: -1, rough: 1 }, edge: Surface = { color: '#b48a45', wood: -1, rough: 1 }, z0 = -D / 2 + 7, z1 = D / 2 - 5.6;
  for (const e of [-1, 1]) { const x = e * W * 0.4; b.box(at(x, 0.004, (z0 + z1) / 2), 1.7, 0.012, z1 - z0, rug); for (const s of [-1, 1]) b.box(at(x + s * 0.76, 0.006, (z0 + z1) / 2), 0.05, 0.012, z1 - z0, edge); }
  b.box(at(0, 0.003, z1 + 0.55), W * 0.8 + 1.7, 0.012, 1.1, rug); for (const s of [-1, 1]) b.box(at(0, 0.005, z1 + 0.55 + s * 0.46), W * 0.8 + 1.5, 0.012, 0.05, edge);
}

/** ozdobný obloučkový rámec na čele lóže */
export function boxFront(b: UltraBuilder, m: THREE.Matrix4, w: number): void {
  const put = (x: number, y: number, z: number, rz = 0) => m.clone().multiply(at(x, y, z, 0, 0, rz)), W = w - 0.34;
  for (const e of [-1, 1]) { b.box(put(0, 0.44 + e * 0.24, 0.012), W, 0.022, 0.024, GILT); b.box(put(e * W / 2, 0.44, 0.012), 0.022, 0.5, 0.024, GILT); }
  // kartuše s akanty
  b.lathe(put(0, 0.44, 0).multiply(at(0, 0, 0, Math.PI / 2)), [[0.13, 0], [0.13, 0.02], [0.1, 0.035], [0.085, 0.02], [0.06, 0.028], [0, 0.04]], GILT, 24);
  for (const e of [-1, 1]) {
    b.tube([V(e * 0.14, 0.44, 0.02), V(e * 0.32, 0.54, 0.025), V(e * 0.5, 0.42, 0.025), V(e * 0.62, 0.5, 0.02), V(e * 0.56, 0.56, 0.02)].map((v) => v.applyMatrix4(m)), 0.013, GILT, 6, 22);
    for (let k = 0; k < 4; k++) b.add(new THREE.SphereGeometry(1, 8, 5), put(e * (0.22 + k * 0.12), 0.44 + (k % 2 ? -0.045 : 0.08), 0.02, e * (k % 2 ? 0.7 : -0.7)).multiply(new THREE.Matrix4().makeScale(0.055, 0.022, 0.014)), GILT);
  }
  // pilířek mezi lóžemi
  b.box(put(w / 2, 0.44, 0.02), 0.14, 0.86, 0.05, IVORY); b.lathe(put(w / 2, 0.62, 0.045).multiply(at(0, 0, 0, Math.PI / 2)), [[0.045, 0], [0.04, 0.02], [0, 0.03]], GILT, 14);
}

/** patro lóží podél boků a zadní stěny hlediště */
export function tier(b: UltraBuilder, lit: UltraBuilder, W: number, D: number, y: number, top: number): void {
  const len = D - STAGE, shift = STAGE / 2, sides = [1, 2, 3];
  moulding(b, W, len, [[0, y - 0.34], [0.28, y - 0.34], [0.55, y - 0.27], [TIER - 0.32, y - 0.2], [TIER - 0.1, y - 0.18], [TIER - 0.1, y - 0.12]], IVORY, 0, sides, shift);
  moulding(b, W, len, [[TIER - 0.1, y - 0.12], [TIER, y - 0.08], [TIER, y - 0.02], [TIER - 0.05, y]], GILT, 0, sides, shift);
  moulding(b, W, len, [[TIER - 0.05, y], [TIER - 0.02, y + 0.2], [TIER, y + 0.45], [TIER - 0.02, y + 0.7], [TIER - 0.05, y + 0.86]], IVORY, 0, sides, shift);
  moulding(b, W, len, [[TIER - 0.05, y + 0.86], [TIER + 0.07, y + 0.88], [TIER + 0.09, y + 0.93], [TIER + 0.05, y + 0.985], [TIER - 0.05, y + 1], [TIER - 0.2, y + 0.985], [TIER - 0.22, y + 0.92]], VELVET, 0, sides, shift);
  moulding(b, W, len, [[TIER - 0.2, y + 0.92], [TIER - 0.2, y + 0.02], [0.01, y + 0.02]].reverse() as [number, number][], { ...DAMASK, color: '#4a171b' }, 0, sides, shift);
  for (const side of sides) {
    const run = side % 2 ? len : W, wall = new THREE.Matrix4().makeTranslation(0, 0, shift).multiply(wallFrame(side, W, len)), inner = run - 2 * TIER, n = Math.round(inner / 2.1), w = inner / n;
    for (let i = 0; i < n; i++) {
      const x = -inner / 2 + (i + 0.5) * w;
      boxFront(b, wall.clone().multiply(at(x, y, TIER)), w);
      // příčka mezi lóžemi a závěsy
      const wing = wall.clone().multiply(at(x + w / 2, 0, 0));
      b.box(wing.clone().multiply(at(0, y + (top - y) / 2, 0.7)), 0.07, top - y, 1.4, { ...DAMASK, color: '#5c1a20' });
      b.lathe(wing.clone().multiply(at(0, y + 0.98, 1.6)), [[0.06, 0], [0.05, 0.06], [0.034, 0.12], [0.03, top - y - 1.3], [0.05, top - y - 1.24], [0.075, top - y - 1.05]], GILT, 12);
      cloth(b, wall.clone().multiply(at(x, 0, 1.52)), w - 0.1, top - 0.42, top - 0.04, 9, VELVET, 0, 0.028);
      for (const e of [-1, 1]) cloth(b, wall.clone().multiply(at(x + e * (w / 2 - 0.2), 0, 1.5)), 0.32, y + 1.0, top - 0.06, 4, VELVET, 0, 0.035);
      // židle v lóži
      for (const e of [-1, 1]) { b.box(wall.clone().multiply(at(x + e * 0.45, y + 0.72, 0.95)), 0.44, 0.62, 0.05, VELVET); b.box(wall.clone().multiply(at(x + e * 0.45, y + 1.05, 0.95)), 0.48, 0.04, 0.07, GILT); }
      // nástěnné svícny
      if (i % 2 === 0) {
        const c = wall.clone().multiply(at(x + w / 2, y + 0.36, TIER + 0.05));
        for (const e of [-1, 0, 1]) { b.tube([V(0, 0, 0), V(e * 0.06, -0.06, 0.08), V(e * 0.13, 0.02, 0.12)].map((v) => v.applyMatrix4(c)), 0.009, GILT, 6, 10); b.lathe(c.clone().multiply(at(e * 0.13, 0.02, 0.12)), [[0.01, 0], [0.03, 0.012], [0.012, 0.018], [0.011, 0.08], [0, 0.08]], IVORY, 10); lit.lathe(c.clone().multiply(at(e * 0.13, 0.1, 0.12)), [[0, 0], [0.014, 0.018], [0.01, 0.045], [0, 0.07]], { color: '#ffc77a', rough: 1, glow: 4 }, 8); }
      }
    }
  }
}

function proscenium(b: UltraBuilder, W: number, D: number, H: number, concert: boolean): void {
  const z = -D / 2 + STAGE - 1.05, edge = W * 0.45, springing = 5.6, rise = 1.75;
  // stěna portálu: nad jevištěm až k bočním zdem, nad boční uličkou je průchod
  const shape = new THREE.Shape(); shape.moveTo(-W / 2, H); shape.lineTo(-W / 2, 2.7); shape.lineTo(-edge, 2.7); shape.lineTo(-edge, 1.2); shape.lineTo(-OPEN, 1.2); shape.lineTo(-OPEN, springing);
  for (let i = 1; i < 32; i++) { const a = Math.PI * (1 - i / 32); shape.lineTo(Math.cos(a) * OPEN, springing + Math.sin(a) * rise); }
  shape.lineTo(OPEN, springing); shape.lineTo(OPEN, 1.2); shape.lineTo(edge, 1.2); shape.lineTo(edge, 2.7); shape.lineTo(W / 2, 2.7); shape.lineTo(W / 2, H);
  b.add(new THREE.ExtrudeGeometry(shape, { depth: 0.4, bevelEnabled: false }), at(0, 0, z), IVORY);
  const frame = (r: number, dz: number, t: number, s: Surface) => b.tube([V(-OPEN - r, 1.25, z + dz), V(-OPEN - r, 3, z + dz), V(-OPEN - r, springing - 0.1, z + dz), ...Array.from({ length: 21 }, (_, i) => { const a = Math.PI * (1 - (i + 0.5) / 21); return V(Math.cos(a) * (OPEN + r), springing + Math.sin(a) * (rise + r), z + dz); }), V(OPEN + r, springing - 0.1, z + dz), V(OPEN + r, 3, z + dz), V(OPEN + r, 1.25, z + dz)], t, s, 10, 140);
  frame(0.05, 0.42, 0.09, GILT); frame(0.34, 0.41, 0.035, GILT); frame(0.62, 0.42, 0.06, GILT);
  // perlovec v rámu
  for (let i = 0; i <= 90; i++) { const a = Math.PI * i / 90; b.ball(Math.cos(a) * (OPEN + 0.2), springing + Math.sin(a) * (rise + 0.2), z + 0.42, 0.035, GILT, 8); }
  for (const e of [-1, 1]) {
    for (let i = 0; i < 24; i++) b.ball(e * (OPEN + 0.2), 1.4 + i * 0.178, z + 0.42, 0.035, GILT, 8);
    // sloup portálu na jevišti
    const x = e * (OPEN + edge) / 2 + e * 0.35, r = 0.3;
    if (edge - OPEN > 1.6) { b.box(at(x, 1.55, z + 0.62), 0.9, 0.7, 0.5, IVORY); b.lathe(at(x, 1.9, z + 0.66), [[r * 1.3, 0], [r * 1.3, 0.1], [r * 1.12, 0.18], [r, 0.24], [r * 0.88, 4.6], [r * 1.05, 4.66], [r * 0.95, 4.72], [r * 1.4, 5.1], [r * 1.5, 5.14], [r * 1.5, 5.24]], { color: '#7b3f36', wood: -0.7, rough: 0.15 }, 28); for (let k = 0; k < 10; k++) { const a = k * Math.PI / 5; b.add(new THREE.SphereGeometry(1, 8, 6), at(x + Math.sin(a) * r * 1.12, 6.8, z + 0.66 + Math.cos(a) * r * 1.12, 0.2, a).multiply(new THREE.Matrix4().makeScale(0.07, 0.17, 0.05)), GILT); } b.box(at(x, 7.22, z + 0.62), 1.0, 0.16, 0.7, IVORY); }
    // závěs v průchodu vedle jeviště
    cloth(b, at(e * (edge + W / 2) / 2, 0, z + 0.2), W / 2 - edge - 0.1, 2.05, 2.72, 7, VELVET, 0, 0.04);
  }
  // vrchol portálu: maska, lyra a festony
  const c = V(0, springing + rise + 0.62, z + 0.44), at0 = (x: number, y: number, dz = 0, rz = 0) => at(c.x + x, c.y + y, c.z + dz, 0, 0, rz);
  b.lathe(at0(0, 0).multiply(at(0, 0, 0, Math.PI / 2)), [[0.52, 0], [0.52, 0.05], [0.46, 0.1], [0.42, 0.06], [0, 0.06]], GILT, 40); b.add(new THREE.CircleGeometry(0.42, 40), at0(0, 0, 0.065), { color: '#7a2227', wood: -0.5, rough: 0.6 });
  for (const e of [-1, 1]) {
    b.tube([V(e * 0.05, -0.2, 0.1), V(e * 0.2, -0.05, 0.1), V(e * 0.1, 0.12, 0.1), V(e * 0.2, 0.27, 0.1)].map((v) => v.add(c)), 0.022, GILT, 8, 24);
    for (let k = 0; k < 9; k++) { const a = e * (0.35 + k * 0.22); b.add(new THREE.SphereGeometry(1, 8, 6), at0(Math.sin(a) * 0.68, -Math.cos(a) * 0.68, 0.05, a + e * 0.5).multiply(new THREE.Matrix4().makeScale(0.12, 0.045, 0.03)), GILT); }
    b.tube(Array.from({ length: 9 }, (_, i) => { const t = i / 8; return V(c.x + e * (0.6 + t * 3.4), c.y + 0.1 - 0.55 * t * t - 0.28 * Math.sin(t * Math.PI), c.z + 0.02); }), 0.05, GILT, 8, 40);
  }
  for (let k = -2; k <= 2; k++) b.add(new THREE.CylinderGeometry(0.005, 0.005, 0.36, 6), at0(k * 0.035, 0.02, 0.1), GILT); b.box(at0(0, 0.2, 0.1), 0.32, 0.025, 0.025, GILT);
  // jeviště: prkna, čelo s výplněmi, rampa
  for (let i = 0; i * 0.2 < W * 0.9 - 0.1; i++) b.board(at(-W * 0.45 + 0.1 + i * 0.2, 1.19, -D / 2 + STAGE / 2, Math.PI / 2, 0, Math.PI / 2), STAGE, 0.197, 0.03, { color: concert ? '#a8794a' : '#6b4a30', rough: 0.4 }, 0.2);
  const f = -D / 2 + STAGE, n = Math.round(W * 0.9 / 1.7), w = W * 0.9 / n;
  b.box(at(0, 0.58, f - 0.1), W * 0.9, 1.16, 0.1, { ...DAMASK, color: '#4a171b' }); b.board(at(0, 0.08, f - 0.03), W * 0.9, 0.16, 0.06, OAK); b.board(at(0, 1.16, f + 0.0), W * 0.9, 0.12, 0.12, { ...OAK, wood: 0.6 });
  for (let i = 0; i < n; i++) { const x = -W * 0.45 + (i + 0.5) * w; b.box(at(x, 0.62, f - 0.045), w - 0.3, 0.68, 0.02, IVORY); for (const e of [-1, 1]) { b.box(at(x, 0.62 + e * 0.3, f - 0.03), w - 0.42, 0.02, 0.02, GILT); b.box(at(x + e * (w / 2 - 0.21), 0.62, f - 0.03), 0.02, 0.62, 0.02, GILT); } b.lathe(at(x, 0.62, f - 0.035, Math.PI / 2), [[0.12, 0], [0.11, 0.02], [0.05, 0.02], [0, 0.03]], GILT, 20); }
  for (const e of [-1, 1]) { b.box(at(e * (W * 0.45 - 0.03), 0.6, -D / 2 + STAGE / 2), 0.05, 1.18, STAGE, { ...OAK, wood: 0 }); }
}

function scenery(b: UltraBuilder, D: number, concert: boolean): void {
  const back = -D / 2;
  if (concert) {
    // dřevěná ozvučná mušle z lomených panelů
    for (let i = -4; i <= 4; i++) { const a = i * 0.09, x = i * 1.62; for (let k = 0; k < 3; k++) b.board(at(x, 2.05 + k * 1.75, back + 0.12 + 0.05 * i * i, 0, -a * 1.6), 1.66, 1.72, 0.05, { color: '#a5733f', rough: 0.35 }, 0.12); b.box(at(x + 0.81, 3.9, back + 0.2 + 0.05 * (i + 0.5) ** 2), 0.05, 5.4, 0.07, { ...OAK, wood: 0 }); }
    for (let k = 0; k < 3; k++) b.board(at(0, 6.75 + k * 0.16, back + 1 + k * 1.5, Math.PI / 2 - 0.22), 13, 1.5, 0.05, { color: '#a5733f', rough: 0.35 }, 0.12);
    return;
  }
  // prospekt: podvečerní krajina s hradem, ve vrstvách od nejvzdálenější
  const paint = (points: [number, number][], z: number, color: string) => b.add(new THREE.ShapeGeometry(new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)))), at(0, 1.2, back + z), { color, wood: -0.4, rough: 0.95 });
  const low = new THREE.Color('#efc08a'), high = new THREE.Color('#5f7fa0');
  for (let i = 0; i < 18; i++) b.add(new THREE.PlaneGeometry(14.6, 0.36), at(0, 1.35 + i * 0.35, back + 0.06), { color: `#${low.clone().lerp(high, i / 17).getHexString()}`, rough: 0.95 });
  b.add(new THREE.CircleGeometry(0.5, 32), at(2.6, 3.4, back + 0.065), { color: '#fbe3b0', rough: 0.9 });
  const hills = (y: number, amp: number, f: number, z: number, color: string) => paint([[-7.3, 0], [7.3, 0], ...Array.from({ length: 41 }, (_, i) => { const x = 7.3 - i * 0.365; return [x, y + amp * (Math.sin(x * f + z * 30) + 0.4 * Math.sin(x * f * 2.7))] as [number, number]; })], z, color);
  hills(1.7, 0.28, 0.6, 0.075, '#8b93a0'); hills(1.25, 0.24, 0.9, 0.085, '#6d7f78');
  for (const [x, w, h] of [[-3.4, 0.5, 1.9], [-2.9, 0.9, 1.25], [-2.1, 0.45, 1.6], [-1.6, 0.8, 1.0], [-4.1, 0.9, 1.05]] as const) { paint([[x - w / 2, 1], [x + w / 2, 1], [x + w / 2, 1 + h], [x - w / 2, 1 + h]], 0.1, '#5b5a66'); paint([[x - w * 0.6, 1 + h], [x + w * 0.6, 1 + h], [x, 1 + h + w * 0.95]], 0.105, '#44404f'); for (let k = 0; k < 3; k++) paint([[x - 0.05, 1.35 + k * 0.3], [x + 0.05, 1.35 + k * 0.3], [x + 0.05, 1.5 + k * 0.3], [x - 0.05, 1.5 + k * 0.3]], 0.11, '#f3cd7c'); }
  hills(0.85, 0.16, 1.3, 0.13, '#4b5f45');
  // kulisy po stranách ve třech plánech: stromy s řezanou korunou
  for (let p = 0; p < 3; p++) for (const e of [-1, 1]) {
    const x = e * (5.4 + p * 0.45), z = back + 1.6 + p * 1.15, s = new THREE.Shape(), N = 60, top = 4.3 + p * 0.35;
    s.moveTo(-0.16, 0); s.lineTo(-0.11, 1.7);
    for (let i = 0; i <= N; i++) { const a = -Math.PI * 0.5 - Math.PI * 2 * (i / N) * 0.97, r = 1 + 0.12 * Math.sin(i * 1.9 + p) + 0.06 * Math.sin(i * 4.1); s.lineTo(Math.cos(a) * 1.25 * r, top - 1.45 + Math.sin(a) * 1.5 * r); }
    s.lineTo(0.11, 1.7); s.lineTo(0.16, 0);
    b.add(new THREE.ExtrudeGeometry(s, { depth: 0.025, bevelEnabled: false }), at(x, 1.2, z), { color: ['#4a5f3a', '#3f5434', '#33462c'][p], wood: -0.7, rough: 0.95 });
    for (let k = 0; k < 26; k++) { const a = b.rnd() * 7, r = Math.sqrt(b.rnd()) * 1.1; b.add(new THREE.CircleGeometry(0.1 + b.rnd() * 0.12, 7), at(x + Math.cos(a) * r, 1.2 + top - 1.4 + Math.sin(a) * r * 1.15, z + 0.03 + k * 0.0006), { color: ['#6b8048', '#7d8f4f', '#55693d'][k % 3], wood: -0.5, rough: 0.95 }); }
    b.box(at(x, 2.0, z + 0.03), 0.17, 1.6, 0.012, { color: '#5a4431', wood: -0.6, rough: 0.9 });
  }
}

function curtain(b: UltraBuilder, D: number): void {
  const z = -D / 2 + STAGE - 1.35;
  for (const e of [-1, 1]) {
    cloth(b, at(e * (OPEN - 1.15), 0, z), 2.7, 1.24, 7.5, 12, VELVET, e < 0 ? -1 : 1);
    b.tube([V(e * (OPEN + 0.1), 3.1, z + 0.1), V(e * (OPEN - 0.4), 3.02, z + 0.24), V(e * (OPEN - 0.95), 3.14, z + 0.2)], 0.035, GILT, 8, 14); b.lathe(at(e * (OPEN - 0.5), 2.45, z + 0.27), [[0.02, 0], [0.07, 0.03], [0.055, 0.3], [0.03, 0.36], [0.05, 0.42], [0, 0.48]], GILT, 14);
  }
  // draperie s festony, třásněmi a střapci
  const n = 5, w = OPEN * 2 / n;
  for (let i = 0; i < n; i++) {
    const c = -OPEN + (i + 0.5) * w, g = new THREE.PlaneGeometry(w + 0.1, 1, 40, 12), p = g.getAttribute('position'), sag = (u: number) => 0.85 * Math.sqrt(Math.max(0, 1 - (u * 1.9) ** 2));
    for (let k = 0; k < p.count; k++) { const u = p.getX(k) / (w + 0.1), t = 0.5 - p.getY(k), drop = 0.65 + sag(u); p.setY(k, 7.5 - t * drop); p.setZ(k, 0.1 * Math.sin(t * 13) * (0.3 + sag(u)) + 0.12 * t); }
    g.computeVertexNormals(); b.add(g, at(c, 0, z + 0.2), VELVET, (q) => 0.7 + 0.3 * Math.sin(q.y * 11));
    for (let k = 0; k <= 40; k++) { const u = k / 40 - 0.5; b.add(new THREE.CylinderGeometry(0.014, 0.02, 0.13, 6), at(c + u * w, 7.5 - 0.65 - sag(u) - 0.05, z + 0.33), GILT); }
  }
}

function ceiling(b: UltraBuilder, W: number, D: number, H: number): void {
  const zc = STAGE / 2, a = W * 0.36, c = (D - STAGE) * 0.36, ell = (k: number, y: number, n = 72) => Array.from({ length: n }, (_, i) => { const t = i / n * Math.PI * 2; return V(Math.cos(t) * a * k, y, zc + Math.sin(t) * c * k); });
  b.add(new THREE.PlaneGeometry(W, D), at(0, H, 0, Math.PI / 2), IVORY);
  moulding(b, W, D - STAGE, [[0, H - 0.75], [0.12, H - 0.72], [0.14, H - 0.6], [0.3, H - 0.4], [0.62, H - 0.2], [0.66, H - 0.1], [0.8, H - 0.02]], IVORY, 0, [1, 2, 3], zc);
  // malované pole: nebe od růžové k modré, paprsky a zlaté rámy
  const low = new THREE.Color('#e9c79c'), high = new THREE.Color('#6f93b4');
  for (let i = 0; i < 9; i++) { const k0 = i / 9, k1 = (i + 1) / 9, g = new THREE.RingGeometry(k0, k1, 72); b.add(g, at(0, H - 0.012, zc, Math.PI / 2).multiply(new THREE.Matrix4().makeScale(a * 0.94, c * 0.94, 1)), { color: `#${low.clone().lerp(high, Math.min(1, i / 7)).getHexString()}`, wood: -0.5, rough: 0.95 }); }
  for (let i = 0; i < 46; i++) { const t = b.rnd() * Math.PI * 2, k = 0.45 + b.rnd() * 0.42; for (let j = 0; j < 5; j++) b.add(new THREE.CircleGeometry(0.25 + b.rnd() * 0.35, 14), at(Math.cos(t) * a * k + (b.rnd() - 0.5) * 1.1, H - 0.014 - (i * 5 + j) * 0.00006, zc + Math.sin(t) * c * k + (b.rnd() - 0.5) * 0.5, Math.PI / 2), { color: ['#f2e4d0', '#ecd3bb', '#dfe3e2'][j % 3], wood: -0.5, rough: 0.95 }); }
  for (const [k, r, s] of [[0.96, 0.09, GILT], [1.03, 0.04, GILT], [1.08, 0.07, IVORY], [0.24, 0.06, GILT]] as const) b.tube(ell(k, H - 0.03), r, s, 8, 180, true);
  for (let i = 0; i < 24; i++) { const t = i / 24 * Math.PI * 2, m = at(Math.cos(t) * a * 0.24, H - 0.03, zc + Math.sin(t) * c * 0.24, 0, -t); b.add(new THREE.ConeGeometry(0.09, i % 2 ? 1.4 : 0.9, 5), m.multiply(at((i % 2 ? 0.75 : 0.5), 0, 0, 0, 0, -Math.PI / 2)).multiply(new THREE.Matrix4().makeScale(1, 1, 0.3)), GILT); }
}

export function theatreShell(b: UltraBuilder, W: number, D: number, H: number, concert: boolean): void {
  parquet(b, W, D);
  for (let side = 0; side < 4; side++) {
    const len = side % 2 ? D : W, m = wallFrame(side, W, D);
    b.add(new THREE.PlaneGeometry(len, H, 14, 8), m.clone().multiply(at(0, H / 2, 0)), side ? DAMASK : { color: '#241c1c', rough: 0.95 }, (q) => 0.75 + 0.25 * Math.min(1, (len / 2 - Math.abs(q.x)) / 1.2));
    if (!side) continue;
    // damašek: zlaté kosočtverce mezi lištami
    const n = Math.round(len / 1.5);
    for (let i = 0; i < n; i++) { const x = -len / 2 + (i + 0.5) * len / n; if (side === 2 && Math.abs(x) < 1.6) continue; for (let k = 0; k < 3; k++) b.add(new THREE.RingGeometry(0.1, 0.115, 4), m.clone().multiply(at(x, 1.35 + k * 0.5, 0.004)).multiply(new THREE.Matrix4().makeScale(0.8, 1.4, 1)), { ...GILT, rough: 0.5 }); }
  }
  moulding(b, W, D, [[0.04, 0], [0.04, 0.2], [0.02, 0.24], [0.02, 0.86], [0.07, 0.89], [0.07, 0.95], [0, 1]], IVORY, 0.98, [1, 2, 3]);
  moulding(b, W, D, [[0.022, 0.32], [0.032, 0.33], [0.032, 0.35], [0.022, 0.36]], GILT, 0.98, [1, 2, 3]); moulding(b, W, D, [[0.022, 0.74], [0.032, 0.75], [0.032, 0.77], [0.022, 0.78]], GILT, 0.98, [1, 2, 3]);
  door(b, D, PALETTE);
  ceiling(b, W, D, H); proscenium(b, W, D, H, concert); scenery(b, D, concert); if (!concert) curtain(b, D);
}

/** sklopné čalouněné křeslo, sedící hledí k jevišti (−z) */
export function chairs(b: UltraBuilder, rows: readonly { z: number; xs: readonly number[] }[], pitch = 0.6): void {
  const pad = (w: number, h: number, d: number, r: number) => { const s = new THREE.Shape(); s.moveTo(-w / 2 + r, -h / 2); s.lineTo(w / 2 - r, -h / 2); s.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r); s.lineTo(w / 2, h / 2 - r); s.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2); s.lineTo(-w / 2 + r, h / 2); s.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r); s.lineTo(-w / 2, -h / 2 + r); s.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2); return new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.014, bevelSegments: 2, curveSegments: 3 }).translate(0, 0, -d / 2); };
  const back = pad(0.47, 0.5, 0.045, 0.07), frame = pad(0.53, 0.56, 0.02, 0.09), seat = pad(0.47, 0.4, 0.05, 0.05), button = new THREE.SphereGeometry(0.011, 6, 4);
  for (const { z, xs } of rows) {
    for (const x of xs) {
      const t = 0.94 + b.rnd() * 0.1, m = at(x, 0.74, z + 0.215, 0.12);
      b.add(frame, m.clone().multiply(at(0, 0.02, 0.03)), { ...OAK, wood: 0 }); b.add(back, m, VELVET, () => t);
      for (const dx of [-0.12, 0, 0.12]) for (const dy of [-0.08, 0.1]) b.add(button, m.clone().multiply(at(dx, dy, -0.037)), { ...VELVET, color: '#5d1018' });
      b.add(seat, at(x, 0.41, z - 0.02, Math.PI / 2 - 0.05), VELVET, () => t);
      b.box(at(x, 1.045, z + 0.268, 0.12), 0.07, 0.035, 0.014, BRASS);
    }
    for (let i = 0; i <= xs.length; i++) {
      const x = (i < xs.length ? xs[i] : xs[xs.length - 1] + pitch) - pitch / 2;
      b.box(at(x, 0.3, z + 0.03), 0.035, 0.6, 0.36, { ...OAK, wood: 0 }); b.board(at(x, 0.615, z + 0.0, Math.PI / 2, 0, Math.PI / 2), 0.42, 0.07, 0.035, OAK); b.box(at(x, 0.02, z + 0.03), 0.07, 0.03, 0.4, { color: '#2a2320', metal: 0.5, rough: 0.5 });
      if (i === 0 || i === xs.length) { const e = i ? 1 : -1; b.box(at(x + e * 0.022, 0.42, z + 0.03), 0.012, 0.3, 0.26, VELVET); b.lathe(at(x + e * 0.02, 0.3, z + 0.03, 0, 0, -e * Math.PI / 2), [[0.05, 0], [0.045, 0.015], [0, 0.02]], GILT, 16); }
    }
  }
}

/** křišťálový lustr */
function chandelier(p: Parts, lit: UltraBuilder, H: number): Lamp & { range: number } {
  const b = p.solid, y = 6.5, z = STAGE / 2, drop = new THREE.OctahedronGeometry(1);
  rope(b, V(0, y + 0.9, z), H);
  b.lathe(at(0, y - 0.5, z), [[0, 0], [0.07, 0.04], [0.04, 0.12], [0.2, 0.28], [0.24, 0.42], [0.12, 0.6], [0.06, 0.8], [0.14, 0.95], [0.08, 1.15], [0.05, 1.5], [0, 1.55]], GILT, 28);
  for (const [n, r, h] of [[24, 1.7, 0], [16, 1.15, 0.45], [8, 0.6, 0.85]] as const) {
    b.add(new THREE.TorusGeometry(r * 0.97, 0.016, 8, 72).rotateX(Math.PI / 2), at(0, y + h - 0.06, z), GILT);
    for (let i = 0; i < n; i++) {
      const a = i * Math.PI * 2 / n, c = Math.cos(a), s = Math.sin(a), P = (q: number, v: number) => V(c * q, y + v, z + s * q);
      if (i % 2 === 0) b.tube([P(0.08, h - 0.1), P(r * 0.45, h - 0.28), P(r * 0.85, h - 0.2), P(r, h)], 0.014, GILT, 6, 16);
      b.lathe(at(c * r, y + h, z + s * r), [[0.012, 0], [0.055, 0.02], [0.02, 0.03], [0.016, 0.13], [0, 0.13]], IVORY, 12); lit.lathe(at(c * r, y + h + 0.13, z + s * r), [[0, 0], [0.018, 0.022], [0.012, 0.055], [0, 0.085]], { color: '#ffc77a', rough: 1, glow: 5 }, 8);
      for (let k = 0; k < 4; k++) p.glass.add(drop, at(c * r * 0.98, y + h - 0.12 - k * 0.075, z + s * r * 0.98, 0, a).multiply(new THREE.Matrix4().makeScale(0.022, 0.036, 0.022)), { color: '#fff6e4' });
      // šňůry křišťálu mezi patry
      for (let k = 1; k < 8; k++) { const t = k / 8, r2 = n === 24 ? 1.15 : n === 16 ? 0.6 : 0.14; p.glass.add(drop, at(c * (r + (r2 - r) * t), y + h + 0.45 * t - 0.12 * Math.sin(t * Math.PI), z + s * (r + (r2 - r) * t)).multiply(new THREE.Matrix4().makeScale(0.018, 0.024, 0.018)), { color: '#fff6e4' }); }
    }
  }
  return { x: 0, y: y - 0.7, z, power: 85, range: 24, color: '#ffcf98' };
}

export function theatreFurniture(p: Parts, lit: UltraBuilder, W: number, D: number, H: number): (Lamp & { range: number })[] {
  const b = p.solid;
  chairs(b, theatreSeats(W, D)); desk(p, W, D / 2 - 4);
  tier(b, lit, W, D, TIERS[0], TIERS[1] - 0.34); tier(b, lit, W, D, TIERS[1], H - 0.3);
  // rampa jeviště a lampičky pod lóžemi
  const f = -D / 2 + STAGE;
  for (let x = -OPEN + 0.4; x < OPEN; x += 0.6) { b.add(new THREE.SphereGeometry(0.09, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), at(x, 1.21, f - 0.16, 0).multiply(new THREE.Matrix4().makeScale(1, 1, 0.6)), GILT); lit.ball(x, 1.25, f - 0.21, 0.035, { color: '#ffd9a0', rough: 1, glow: 2.5 }, 8); }
  for (const e of [-1, 1]) for (let z = f + 2; z < D / 2 - 1; z += 4) { const x = e * (W / 2 - 0.85); b.lathe(at(x, TIERS[0] - 0.27, z, Math.PI), [[0.13, 0], [0.13, 0.02], [0.06, 0.04], [0, 0.04]], GILT, 20); lit.add(new THREE.SphereGeometry(0.09, 16, 10), at(x, TIERS[0] - 0.36, z), { color: '#ffe2b4', rough: 1, glow: 1.5 }); }
  const zs = [f + 5, D / 2 - 7];
  return [chandelier(p, lit, H),
    { x: -3, y: 6.7, z: f - 2.2, power: 34, range: 13, color: '#ffdcae' }, { x: 3, y: 6.7, z: f - 2.2, power: 34, range: 13, color: '#ffdcae' },
    { x: 0, y: 2.7, z: D / 2 - 2.2, power: 9, range: 9, color: '#ffd09a' },
    ...zs.flatMap((z) => [-1, 1].map((e) => ({ x: e * (W / 2 - 1), y: 2.6, z, power: 5, range: 8, color: '#ffc88c' })))];
}
