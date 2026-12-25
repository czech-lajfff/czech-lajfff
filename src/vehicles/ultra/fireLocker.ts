// Otevřená skříň cisterny při zásahu: rám, svinutá roleta, police a výbava bez značek. Čistá logika bez DOM.
import * as THREE from 'three';
import { MAT, type Parts } from './parts';

/** otevření dveří kabiny kolem předních závěsů (rad) */
export const DOOR_SWING = 70 * Math.PI / 180;
/** hloubka skříně (m) */
export const LOCKER_DEPTH = 0.56;

/** svinutá hadice: soustředné závity s osou napříč vozem */
function coil(P: Parts, x: number, y: number, z: number, R: number, mat: typeof MAT.LAK_WHITE | typeof MAT.LAK_CREAM, fine: boolean): void {
  const rings = fine ? 5 : 1;
  for (let i = 0; i < rings; i++) {
    const r = fine ? R - 0.012 - i * 0.021 : R * 0.72, g = new THREE.TorusGeometry(r, fine ? 0.0125 : R * 0.27, fine ? 6 : 4, fine ? 28 : 10);
    g.scale(1, 1, fine ? 2.8 : 0.9); g.rotateY(Math.PI / 2); g.translate(x, y, z); P.add(g, mat, {}, true);
  }
  // kovová spojka na vnějším konci
  const c = new THREE.CylinderGeometry(0.03, 0.03, 0.05, fine ? 14 : 6); c.rotateX(Math.PI / 2); c.translate(x + 0.02, y + R - 0.01, z + 0.03); P.add(c, MAT.STEEL, {}, true);
}

/** skříň od `a` do `b` podél vozu a od `y0` do `y1`, na obou bocích; `wall` = vnější plocha boku */
export function fireLocker(P: Parts, a: number, b: number, y0: number, y1: number, wall: number, fine: boolean, bare: boolean): void {
  const z = (a + b) / 2, w = b - a, h = y1 - y0, D = LOCKER_DEPTH, x = wall - D / 2, seg = fine ? 1 : 0, both = true;
  // stěny, zadní deska, podlaha a strop
  P.box([0.02, h, w], [wall - D + 0.012, (y0 + y1) / 2, z], MAT.LAK_SILVER, { seg: 0, both });
  for (const e of [a + 0.008, b - 0.008]) P.box([D, h, 0.02], [x, (y0 + y1) / 2, e], MAT.LAK_SILVER, { seg: 0, both });
  for (const e of [y0 + 0.008, y1 - 0.008]) P.box([D, 0.02, w], [x, e, z], MAT.LAK_SILVER, { seg: 0, both });
  // rám s vodicími lištami
  for (const e of [a + 0.022, b - 0.022]) P.box([0.035, h, 0.045], [wall, (y0 + y1) / 2, e], MAT.LAK_SILVER, { r: 0.01, seg, both });
  P.box([0.035, 0.045, w], [wall, y0 + 0.022, z], MAT.STEEL, { r: 0.01, seg, both });
  // svinutá roleta, pod ní poslední lamely s madlem
  P.box([0.15, 0.15, w - 0.06], [wall - 0.1, y1 - 0.09, z], MAT.LAK_GREY, { r: 0.03, seg, both });
  P.box([0.02, 0.13, w - 0.09], [wall - 0.01, y1 - 0.2, z], MAT.SHUTTER, { seg: 0, both });
  P.box([0.03, 0.035, w - 0.12], [wall + 0.008, y1 - 0.255, z], MAT.STEEL, { r: 0.01, seg, both });
  if (bare) return;

  const s1 = y0 + 0.62, s2 = y0 + 1.18, mid = z + 0.12;
  for (const y of [s1, s2]) {
    P.box([D - 0.06, 0.02, w - 0.03], [x - 0.02, y, z], MAT.STEEL, { seg: 0, both });
    P.box([0.012, 0.05, w - 0.05], [wall - 0.065, y + 0.02, z], MAT.LAK_SILVER, { r: 0.005, seg, both });
  }
  P.box([D - 0.08, s2 - s1, 0.016], [x - 0.02, (s1 + s2) / 2, mid], MAT.STEEL, { seg: 0, both });

  // prostřední police: stočené hadice za sebou
  for (let i = 0; i < 2; i++) coil(P, wall - 0.13, s1 + 0.2, a + 0.24 + i * 0.4, 0.185, i ? MAT.LAK_CREAM : MAT.LAK_WHITE, fine);
  for (let i = 0; i < 2; i++) coil(P, wall - 0.29, s1 + 0.2, a + 0.3 + i * 0.4, 0.185, MAT.LAK_WHITE, fine);
  // proudnice vedle nich: hubice, tělo a kulový uzávěr
  const spout = (y: number, zp: number) => {
    const add = (r0: number, r1: number, len: number, at: number, mat: typeof MAT.RUBBER | typeof MAT.STEEL | typeof MAT.LAK_RED) => { const g = new THREE.CylinderGeometry(r1, r0, len, fine ? 16 : 6); g.translate(wall - 0.17, y + at, zp); P.add(g, mat, {}, true); };
    add(0.036, 0.036, 0.05, 0.03, MAT.STEEL); add(0.024, 0.026, 0.16, 0.13, MAT.RUBBER); add(0.03, 0.046, 0.1, 0.26, MAT.LAK_RED); add(0.046, 0.046, 0.03, 0.325, MAT.RUBBER);
  };
  for (let k = 0; k < (fine ? 3 : 2); k++) spout(s1 + 0.01, mid + 0.12 + k * 0.17);
  // horní police: dvě bedny s víkem a madlem
  for (const [zc, len] of [[a + 0.34, 0.5], [b - 0.36, 0.52]] as const) {
    P.box([0.34, 0.2, len], [wall - 0.27, s2 + 0.115, zc], MAT.LAK_DARK, { r: 0.015, seg, both });
    P.box([0.35, 0.03, len + 0.01], [wall - 0.27, s2 + 0.23, zc], MAT.LAK_GREY, { r: 0.01, seg, both });
    P.box([0.014, 0.025, 0.14], [wall - 0.095, s2 + 0.14, zc], MAT.STEEL, { r: 0.006, seg, both });
  }
  // spodek: hasicí přístroj s hadičkou, rozdělovač a kanystr s pěnidlem
  const ez = b - 0.2, ex = wall - 0.16, body = new THREE.CapsuleGeometry(0.082, 0.33, fine ? 6 : 2, fine ? 22 : 8); body.translate(ex, y0 + 0.27, ez); P.add(body, MAT.LAK_RED, {}, both);
  P.box([0.05, 0.05, 0.05], [ex, y0 + 0.545, ez], MAT.LAK_DARK, { r: 0.01, seg, both });
  P.box([0.02, 0.018, 0.13], [ex, y0 + 0.575, ez - 0.05], MAT.LAK_DARK, { r: 0.006, seg, both });
  P.box([0.004, 0.13, 0.09], [ex + 0.083, y0 + 0.3, ez], MAT.LAK_WHITE, { seg: 0, both });
  if (fine) P.tube([[ex, y0 + 0.54, ez + 0.02], [ex + 0.05, y0 + 0.52, ez + 0.09], [ex + 0.05, y0 + 0.32, ez + 0.105], [ex + 0.05, y0 + 0.18, ez + 0.1]], 0.011, MAT.RUBBER, { both, sides: 7, steps: 20 });
  for (const k of [0, 1]) {
    P.box([0.3, 0.36, 0.2], [wall - 0.24, y0 + 0.205, a + 0.18 + k * 0.23], MAT.LAK_BLUE, { r: 0.03, seg: fine ? 3 : 0, both });
    P.box([0.13, 0.03, 0.03], [wall - 0.24, y0 + 0.41, a + 0.18 + k * 0.23], MAT.LAK_BLUE, { r: 0.012, seg, both });
  }
  const hub = new THREE.CylinderGeometry(0.07, 0.07, 0.16, fine ? 20 : 8); hub.translate(ex, y0 + 0.13, z + 0.12); P.add(hub, MAT.LAK_RED, {}, both);
  for (const d of [-1, 0, 1]) { const o = new THREE.CylinderGeometry(0.036, 0.036, 0.1, fine ? 16 : 6); o.rotateZ(Math.PI / 2); o.rotateY(d * 0.9); o.translate(ex + 0.09 * Math.cos(d * 0.9), y0 + 0.13, z + 0.12 - 0.09 * Math.sin(d * 0.9)); P.add(o, MAT.STEEL, {}, both); }
}
