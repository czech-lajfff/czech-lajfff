// Hasičská cisterna Ultra: kabina nad přední nápravou z hladkého pole, za ní skříň s roletami, žebřík a výzbroj na střeše.
// Obecný tvar bez značek a nápisů, rozměry, kola a kotvy světel z CarSpec. Čistá logika bez DOM.
import * as THREE from 'three';
import type { CarSpec } from '../carSpecs';
import { lightBar, trace, type CarShellModel, type ShellDetail } from './carShell';
import { MAT, Parts, wheelParts } from './parts';
import { DOOR_SWING, fireLocker, LOCKER_DEPTH } from './fireLocker';
import { truckCab } from './truckCab';

const CAB_LEN = 1.8, CAB_TOP = 2.62;
type V3 = readonly [number, number, number];

/** `open` = u zásahu: dveře kabiny dokořán a přední rolety na bocích vytažené */
export function fireShell(spec: CarSpec, detail: ShellDetail, open = false): CarShellModel {
  const P = new Parts(), { fine, bare } = detail, half = spec.length / 2, hw = spec.width / 2, R = spec.wheelRadius, ax = spec.axleZ, seg = fine ? 3 : bare ? 0 : 1;
  const { sill, roof } = spec.shape, low = sill - 0.06, Ra = R + 0.075;

  const { field, zc, hitZ } = truckCab(P, spec, detail, { len: CAB_LEN, top: CAB_TOP, swing: open ? DOOR_SWING : 0 });

  // ---------- skříň ----------
  const b0 = -half + 0.02, b1 = half - CAB_LEN - 0.05, deck = 1.05, wide = hw * 2 - 0.02, bodyLen = b1 - b0, mid = (b0 + b1) / 2;
  const split = (-ax + Ra + b1) / 2, topY = roof - 0.2, cells: readonly (readonly [number, number, number])[] = [[b0 + 0.12, -ax - Ra + 0.02, sill + 0.2], [-ax - Ra + 0.1, -ax + Ra - 0.02, deck + 0.12], [-ax + Ra + 0.06, split - 0.04, sill + 0.2], [split + 0.04, b1 - 0.1, sill + 0.2]];
  const [la, lb, ly0] = cells[3];
  // díl skříně od `z0` do `z1`; v místě otevřené skříně zůstane jen jádro mezi oběma boky
  const hull = (y0: number, y1: number, z0: number, z1: number, r: number, s: number) => {
    const part = (w: number, c: number, d: number, yb: number, yt: number) => P.box([w, yt - yb, d - c], [0, (yt + yb) / 2, (c + d) / 2], MAT.PAINT, { r, seg: s });
    if (!open || z1 <= la || z0 >= lb) { part(wide, z0, z1, y0, y1); return; }
    const top = Math.min(y1, topY), low0 = Math.max(y0, ly0);
    if (y1 > topY) part(wide, z0, z1, topY, y1);
    if (y0 < ly0) part(wide, z0, z1, y0, ly0);
    r = Math.min(r, 0.004);
    if (la > z0) part(wide, z0, la, low0, top);
    if (z1 > lb) part(wide, lb, z1, low0, top);
    part(wide - 2 * LOCKER_DEPTH, la, lb, low0, top);
  };
  hull(deck, roof, b0, b1, 0.045, seg);
  const skirts = [[b0, -ax - Ra], [-ax + Ra, Math.min(b1, ax - Ra - 0.02)]] as const;
  for (const [a, b] of skirts) hull((deck + low) / 2 - (deck - low + 0.03) / 2, (deck + low) / 2 + (deck - low + 0.03) / 2, a, b, 0.03, Math.min(seg, 2));
  P.box([1.1, 0.34, spec.length - 0.5], [0, 0.66, -0.05], MAT.UNDER, { seg: 0 });
  P.box([wide - 0.5, 0.05, Ra * 2], [0, deck - 0.03, -ax], MAT.UNDER, { seg: 0 });
  if (!bare) for (const s of [-1, 1]) {
    const arc = new THREE.TorusGeometry(Ra + 0.01, 0.028, fine ? 8 : 4, fine ? 28 : 12, Math.PI); arc.rotateY(Math.PI / 2); arc.translate(s * (hw - 0.03), R, -ax); P.add(arc, MAT.PLASTIC);
  }
  // rolety: rám, lamely a madlo; mezi nápravami sahají níž než nad kolem
  if (open) fireLocker(P, la, lb, ly0, topY, wide / 2, fine, !!bare);
  for (const s of [-1, 1]) for (const [a, b, y] of open ? cells.slice(0, 3) : cells) {
    const z = (a + b) / 2, w = b - a, t = topY - y, x = s * (wide / 2);
    P.box([0.03, t, w], [x, y + t / 2, z], MAT.LAK_SILVER, { r: 0.012, seg: Math.min(seg, 1) });
    P.box([0.03, t - 0.1, w - 0.09], [x + s * 0.004, y + t / 2, z], MAT.SHUTTER, { seg: 0 });
    if (bare) continue;
    P.box([0.03, 0.035, w - 0.12], [x + s * 0.018, y + 0.085, z], MAT.STEEL, { r: 0.01, seg: 1 });
    if (fine) P.box([0.025, 0.05, 0.12], [x + s * 0.03, y + 0.085, z], MAT.PLASTIC, { r: 0.01, seg: 1 });
  }
  // obrysové reflexní pásy: bílý přes skříň, žlutozelený pod střechou
  for (const s of [-1, 1]) {
    P.box([0.008, 0.075, bodyLen - 0.1], [s * (wide / 2 + 0.002), topY + 0.075, mid], MAT.SIGNAL_LIME, { seg: 0 });
    for (const [a, b] of skirts) P.box([0.008, 0.07, b - a - 0.04], [s * (wide / 2 + 0.002), low + 0.14, (a + b) / 2], MAT.LAK_WHITE, { seg: 0 });
  }
  // záď: roleta čerpadla, šikmé výstražné pruhy, svítilny, nárazník
  const zr = b0, back = (size: readonly [number, number], x: number, y: number, mat: (typeof MAT)[keyof typeof MAT], out = 0.012, rot = 0) => P.box([size[0], size[1], 0.02], [x, y, zr - out], mat, { seg: 0, rot: [0, 0, rot] });
  back([1.36, topY - 1.2], 0, (topY + 1.2) / 2, MAT.LAK_SILVER, 0.004); back([1.28, topY - 1.3], 0, (topY + 1.2) / 2, MAT.SHUTTER, 0.01);
  if (!bare) {
    P.box([1.2, 0.035, 0.03], [0, 1.28, zr - 0.02], MAT.STEEL, { r: 0.01, seg: 1 });
    for (const s of [-1, 1]) for (let i = 0; i < 6; i++) back([0.3, 0.09], s * (hw - 0.21), 1.38 + i * 0.22, i % 2 ? MAT.SIGNAL_RED : MAT.SIGNAL_LIME, 0.006, -s * 0.5);
  }
  const [, ty] = spec.lights.tail[1], tx = Math.abs(spec.lights.tail[1][0]);
  for (const s of [-1, 1]) {
    P.box([0.34, 0.2, 0.05], [s * tx, ty, zr - 0.01], MAT.GLOSS, { r: 0.02, seg: Math.min(seg, 2), lamp: 'tail' });
    for (const [dx, mat] of [[0.1, MAT.BLINK], [0, MAT.BRAKE], [-0.1, MAT.TAIL]] as const) P.box([0.09, 0.14, 0.05], [s * (tx + dx * 1.02), ty + 0.012, zr - 0.02], mat, { r: 0.02, seg: Math.min(seg, 2), lamp: 'tail' });
    if (!bare) P.box([0.12, 0.06, 0.05], [s * tx, roof - 0.12, zr - 0.012], MAT.BEACON, { r: 0.015, seg: 1 });
  }
  P.box([wide - 0.06, 0.16, 0.12], [0, sill + 0.06, zr + 0.04], MAT.PLASTIC, { r: 0.03, seg: Math.min(seg, 2) });
  // tabulky
  for (const [y, z, d] of [[low + 0.17, zc + hitZ(0.2, low + 0.17), 1], [sill + 0.27, zr - 0.01, -1]] as const) {
    P.box([0.54, 0.125, 0.02], [0, y, z], MAT.PLASTIC, { seg: 0 });
    const g = new THREE.PlaneGeometry(0.52, 0.11); if (d < 0) g.rotateY(Math.PI); g.translate(0, y, z + d * 0.0125); P.add(g, MAT.PLATE);
  }

  // ---------- střecha: zábradlí, žebřík, skříňky a savice ----------
  const rung = (a: V3, b: V3, r: number, mat: typeof MAT.STEEL | typeof MAT.LAK_DARK = MAT.STEEL) => P.tube([a, b], r, mat, { sides: fine ? 8 : 4, steps: 1 });
  const lz0 = b0 + 0.25, lz1 = Math.min(b1 - 0.05, b0 + 4.7), ly = roof + 0.17;
  for (const x of [-0.05, 0.4]) rung([x, ly, lz0], [x, ly, lz1], 0.03);
  if (bare) P.box([0.45, 0.02, lz1 - lz0], [0.175, ly, (lz0 + lz1) / 2], MAT.STEEL, { seg: 0 });
  else {
    for (let z = lz0 + 0.15; z < lz1; z += 0.29) rung([-0.05, ly, z], [0.4, ly, z], 0.014);
    for (const z of [lz0 + 0.5, lz1 - 0.6]) P.box([0.62, 0.08, 0.06], [0.175, roof + 0.07, z], MAT.LAK_DARK, { r: 0.012, seg: 1 });
    P.box([0.5, 0.24, 2.0], [-0.62, roof + 0.11, mid - 0.4], MAT.LAK_SILVER, { r: 0.03, seg: Math.min(seg, 2) });
    for (const x of [0.62, 0.77]) rung([x, roof + 0.09, lz0 + 0.2], [x, roof + 0.09, lz0 + 2.8], 0.06, MAT.LAK_DARK);
    for (const s of [-1, 1]) {
      rung([s * (hw - 0.06), roof + 0.12, b0 + 0.1], [s * (hw - 0.06), roof + 0.12, b1 - 0.1], 0.016);
      for (let i = 0; i <= 4; i++) { const z = b0 + 0.1 + (bodyLen - 0.2) * i / 4; rung([s * (hw - 0.06), roof - 0.02, z], [s * (hw - 0.06), roof + 0.12, z], 0.012); }
    }
  }
  const [bx, , bz] = [spec.beacon!.x, 0, spec.beacon!.z];
  lightBar(P, [bx, trace(field, [0.3, 1, bz - zc], [0, 1, 0], 2) + 1 + 0.07, bz], seg);

  const wheel = new Parts();
  wheelParts(wheel, R, spec.wheelWidth, { spokes: 0, width: 0, twin: 0, cover: true }, detail.wheel);
  return { body: P.solid.build(), glass: P.glass.build(), wheel: wheel.solid.build(), steering: fine ? P.steer.solid.build() : undefined };
}
