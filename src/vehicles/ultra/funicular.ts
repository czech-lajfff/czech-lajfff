// Podrobný vůz lanovky pro Ultra: stupňovité oddíly se skutečnými okny a dveřmi, schody, sedadla, madla, světla a podvozek.
// Podlahy, dveře a obrys jsou stejné jako u běžného modelu (models.ts), cestující i nástup se tedy nemění.
// Obecný tvar bez značky výrobce; není to kopie skutečného vozu.
import * as THREE from 'three';
import { FUNICULAR, FUNICULAR_LOOK, funicularBay, funicularRoof } from '../../transit/models';
import { FineGeo, rect, roundPath as path, type P2 } from './fineGeo';

const { body: BODY, band: BAND, sill: SILL, endLow: END_LOW, endHigh: END_HIGH, endHalf: END_HALF } = FUNICULAR_LOOK, DARK = '#2b3338', FLOOR = '#33383c', STEEL = '#b9bdc1', SEAT = '#31566d', EDGE = '#d8b13a', IRON = '#26292c';
const { width: W, doorHalf: DOOR, ceiling: CEILING, step: STEP } = FUNICULAR, SIDE = W / 2, SLOPE = STEP / 3, BAYS = 4, THICK = 0.06;
/** výška kolejí pod vozem v jeho souřadnicích */
const rail = (z: number) => 1.1 - z * SLOPE;
/** nápravy pod schody mezi oddíly, kde je pod podlahou místo */
const AXLES = [2.88, -3.12], WHEEL_R = 0.3;

class Fine extends FineGeo {
  /** průřez (x, y nad kolejemi) protažený po délce vozu a skloněný jako trať */
  slope(shape: THREE.Shape, z0: number, z1: number, color: string): this {
    const g = new THREE.ExtrudeGeometry(shape, { depth: z1 - z0, bevelEnabled: false, curveSegments: 8 }).translate(0, 0, z0), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + rail(p.getZ(i)));
    g.computeVertexNormals();
    return this.put(g, color);
  }
}

/** otvory jednoho oddílu: po jednom prostém okně vedle dveří */
function openings(z: number, floor: number): { pts: P2[]; r: number }[] {
  const { pane, paneWidth } = FUNICULAR_LOOK;
  return [-pane, pane].map((d) => ({ pts: rect(z + d - paneWidth / 2, z + d + paneWidth / 2, floor + SILL, floor + CEILING), r: 0.03 }));
}
/** čelo: rozsah svislého okna */
const endWindow = (end: 1 | -1) => { const { floor } = funicularBay(end > 0 ? 0 : BAYS - 1); return [floor + END_LOW, floor + END_HIGH] as const; };

function room(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const p = g.attributes.position, n = g.attributes.normal, a = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), i0 = Math.min(BAYS - 1, Math.max(0, Math.floor((6 - z) / 3 + 1e-4))), away = Math.sign(x) * n.getX(i);
    const inside = Math.abs(x) < SIDE - 0.02 && Math.abs(z) < 6.01 && y >= funicularBay(i0).floor - 0.05 && y < funicularRoof(z) + 0.02;
    a[i] = inside && (Math.abs(x) < SIDE - 0.1 || away < 0.4) && n.getY(i) < 1.1 && n.getZ(i) * Math.sign(z) * (Math.abs(z) > 5.98 ? 1 : 0) < 0.5 ? 1 : 0;
  }
  g.setAttribute('aRoom', new THREE.BufferAttribute(a, 1));
  return g;
}

/** skříň s vnitřkem */
export function funicularBody(): THREE.BufferGeometry {
  const g = new Fine();
  const lower = (q: number) => rail(q) + 0.2;
  for (let i = 0; i < BAYS; i++) {
    const { z, floor } = funicularBay(i), z0 = z - 1.5, z1 = z + 1.5;
    for (const side of [-1, 1]) {
      // spodní hrana skříně sleduje trať, nad koly má výřez
      const bottom: P2[] = [], arch = WHEEL_R + 0.07;
      for (let k = 0; k <= 60; k++) {
        const q = z0 + k * 0.05, d = Math.min(...AXLES.map((a) => Math.abs(q - a)));
        bottom.push([q, d < arch ? Math.max(lower(q), rail(q) + WHEEL_R + Math.sqrt(arch * arch - d * d)) : lower(q)]);
      }
      const s = new THREE.Shape();
      bottom.forEach(([a, b], k) => { if (k) s.lineTo(a, b); else s.moveTo(a, b); });
      s.lineTo(z1, funicularRoof(z1) - 0.05); s.lineTo(z0, funicularRoof(z0) - 0.05); s.closePath();
      s.holes.push(path(new THREE.Path(), rect(z - DOOR, z + DOOR, floor, floor + CEILING), 0.04));
      for (const o of openings(z, floor)) s.holes.push(path(new THREE.Path(), o.pts, o.r));
      g.wall(s, SIDE, side, THICK, BODY);
      // tmavé pryžové rámy oken, práh s hranou a lišta nad dveřmi
      for (const o of openings(z, floor)) {
        const f = path(new THREE.Shape(), o.pts, o.r), [a, b] = [o.pts[0], o.pts[2]], c: P2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        const inner = o.pts.map(([u, v]): P2 => [u + Math.sign(c[0] - u) * 0.022, v + (v < c[1] ? 1 : -1) * 0.022]);
        f.holes.push(path(new THREE.Path(), inner, o.r * 0.8));
        g.wall(f, SIDE - 0.012, side, THICK - 0.03, DARK);
      }
      // petrolejový pruh pod okny po obou stranách dveří
      for (const [from, to] of [[z0, z - DOOR - 0.05], [z + DOOR + 0.05, z1]]) g.box(0.012, SILL - 0.06, to - from, side * (SIDE + 0.004), floor + (SILL - 0.06) / 2 + 0.02, (from + to) / 2, BAND);
      g.box(0.1, 0.03, DOOR * 2, side * (SIDE - 0.05), floor + 0.006, z, STEEL).box(0.014, 0.004, DOOR * 2 - 0.04, side * (SIDE - 0.125), floor + 0.006, z, EDGE);
      g.box(0.03, 0.05, DOOR * 4 + 0.08, side * (SIDE + 0.012), floor + CEILING + 0.02, z, DARK);
      g.box(0.02, 0.03, 0.09, side * (SIDE - 0.07), floor + 1.15, z + DOOR + 0.035, EDGE); // tlačítko dveří
      // svislé tyče u dveří a vodorovné madlo se závěsy
      for (const dz of [-DOOR - 0.03, DOOR + 0.03]) g.rod([side * (SIDE - 0.13), floor, z + dz], [side * (SIDE - 0.13), floor + CEILING - 0.05, z + dz], 0.017, STEEL, 12);
      const hy = floor + 1.95, hx = side * 0.52;
      g.rod([hx, hy, z0 + 0.75], [hx, hy, z1 - 0.2], 0.016, STEEL, 12);
      for (const q of [z0 + 0.8, z1 - 0.25]) g.rod([hx, hy, q], [hx, funicularRoof(q) - 0.05, q], 0.011, STEEL, 8);
      for (const q of [z - 0.35, z + 0.05, z + 0.45]) {
        g.rod([hx, hy, q], [hx, hy - 0.1, q], 0.007, DARK, 6);
        g.put(new THREE.TorusGeometry(0.045, 0.008, 6, 18).rotateY(Math.PI / 2).translate(hx, hy - 0.145, q), DARK);
      }
      // dvojice sedadel zády k nižšímu oddílu, za nimi zábrana u schodů
      for (const x of [0.56, 1.0]) {
        g.slab(0.4, 0.38, 0.06, 0.06, side * x, floor + 0.45, z1 - 0.34, SEAT, Math.PI / 2 - 0.05).slab(0.4, 0.52, 0.05, 0.08, side * x, floor + 0.74, z1 - 0.125, SEAT, 0.1);
      }
      g.box(0.86, 0.05, 0.06, side * 0.78, floor + 0.39, z1 - 0.2, STEEL).rod([side * 0.5, floor, z1 - 0.2], [side * 0.5, floor + 0.39, z1 - 0.2], 0.02, STEEL, 10);
      g.rod([side * 0.33, floor, z1 - 0.05], [side * 0.33, floor + 1.05, z1 - 0.05], 0.017, STEEL, 12).rod([side * 0.33, floor + 1.05, z1 - 0.05], [side * (SIDE - 0.07), floor + 1.05, z1 - 0.05], 0.017, STEEL, 12);
      // madlo podél schodů do vyššího oddílu
      if (i < BAYS - 1) { const x = side * (SIDE - 0.12); g.rod([x, floor + 0.95, z0 + 0.85], [x, floor + STEP + 0.95, z0 + 0.02], 0.016, STEEL, 12); }
    }
    // podlaha bez části pod schody (tam procházejí kola) a schody s barevnou hranou
    const from = i < BAYS - 1 ? z0 + 0.6 : z0;
    g.span(-SIDE + THICK, SIDE - THICK, floor - 0.05, floor, from, z1, FLOOR).box(W - 0.14, 0.012, 0.035, 0, floor, z1 - 0.018, EDGE);
    for (let k = 1; i < BAYS - 1 && k <= 3; k++) {
      const edge = z0 + (4 - k) * 0.2, y = floor + k * STEP / 4;
      g.span(-SIDE + THICK, SIDE - THICK, y - STEP / 4 - 0.02, y, edge - 0.2, edge, FLOOR).box(W - 0.14, 0.012, 0.03, 0, y, edge - 0.012, EDGE);
    }
    if (i < BAYS - 1) g.span(-SIDE + THICK, SIDE - THICK, floor + STEP * 0.75 - 0.02, floor + STEP - 0.04, z0 - 0.02, z0, FLOOR);
  }
  // střecha s oblými hranami, žlábky a stropním podhledem
  const roofY = funicularRoof(0) - rail(0), roof = new THREE.Shape();
  roof.moveTo(-SIDE + 0.02, roofY - 0.08); roof.lineTo(SIDE - 0.02, roofY - 0.08); roof.quadraticCurveTo(SIDE + 0.03, roofY - 0.05, SIDE - 0.03, roofY + 0.03); roof.quadraticCurveTo(SIDE - 0.2, roofY + 0.11, 0, roofY + 0.13); roof.quadraticCurveTo(-SIDE + 0.2, roofY + 0.11, -SIDE + 0.03, roofY + 0.03); roof.quadraticCurveTo(-SIDE - 0.03, roofY - 0.05, -SIDE + 0.02, roofY - 0.08);
  g.slope(roof, -6.08, 6.08, BODY);
  for (const s of [-1, 1]) g.slope(path(new THREE.Shape(), rect(s * SIDE - 0.02, s * SIDE + 0.02, roofY - 0.115, roofY - 0.085), 0.008), -6.05, 6.05, DARK);
  // čela: plný parapet, jedno prosté okno, nárazník a stěrač
  for (const end of [1, -1] as const) {
    const [a, b] = endWindow(end), base = rail(end * 6) + 0.16, s = path(new THREE.Shape(), rect(-SIDE + 0.012, SIDE - 0.012, base, funicularRoof(end * 6) - 0.04), 0.07);
    s.holes.push(path(new THREE.Path(), rect(-END_HALF, END_HALF, a, b), 0.03));
    g.end(s, end * 6, 0.1, BODY);
    const f = path(new THREE.Shape(), rect(-END_HALF, END_HALF, a, b), 0.03); f.holes.push(path(new THREE.Path(), rect(-END_HALF + 0.035, END_HALF - 0.035, a + 0.035, b - 0.035), 0.02));
    g.end(f, end * 6.015, 0.06, DARK);
    g.box(W - 0.12, a - base - 0.2, 0.012, 0, (base + 0.1 + a - 0.1) / 2, end * 6.052, BAND);
    g.slab(W - 0.16, 0.2, 0.12, 0.05, 0, base + 0.16, end * 6.09, DARK);
    for (const x of [-0.81, 0.81]) g.slab(0.36, 0.2, 0.05, 0.07, x, funicularBay(end > 0 ? 0 : BAYS - 1).floor + 0.57, end * 6.045, DARK);
    g.rod([0.1, a - 0.05, end * 6.07], [0.5, a + 0.36, end * 6.07], 0.008, DARK, 6).rod([0.3, a + 0.08, end * 6.062], [0.66, a + 0.52, end * 6.062], 0.009, DARK, 6);
  }
  // pult průvodčího na dolním konci
  const { floor } = funicularBay(0);
  g.slab(0.5, 0.1, 0.24, 0.04, 0, floor + 0.98, 5.8, DARK, 0.35).box(0.42, 0.9, 0.16, 0, floor + 0.47, 5.84, DARK);
  return room(g.build());
}

/** svítidla: pásy na stropě v každém oddílu (kreslí je svítivý materiál) */
export function funicularLamps(): THREE.BufferGeometry {
  const g = new Fine();
  for (let i = 0; i < BAYS; i++) for (const s of [-1, 1]) {
    const { z } = funicularBay(i), y = roofUnder(z) - 0.012;
    g.box(0.07, 0.02, 2.5, s * 0.8, y, z, '#ffffff', Math.atan(SLOPE));
  }
  return g.build();
}
const roofUnder = (z: number) => funicularRoof(z) - 0.08;

/** všechna pevná skla */
export function funicularGlass(): THREE.BufferGeometry {
  const g = new Fine();
  for (let i = 0; i < BAYS; i++) {
    const { z, floor } = funicularBay(i);
    for (const o of openings(z, floor)) for (const s of [-1, 1]) g.put(new THREE.ShapeGeometry(path(new THREE.Shape(), o.pts, o.r), 4).rotateY(-Math.PI / 2).translate(s * (SIDE - 0.03), 0, 0), '#ffffff');
  }
  for (const end of [1, -1] as const) { const [a, b] = endWindow(end); g.put(new THREE.ShapeGeometry(path(new THREE.Shape(), rect(-END_HALF, END_HALF, a, b), 0.03), 3).translate(0, 0, end * 6.01), '#ffffff'); }
  // zábrany za sedadly
  for (let i = 1; i < BAYS; i++) { const { z, floor } = funicularBay(i); for (const s of [-1, 1]) g.put(new THREE.PlaneGeometry(0.8, 0.9).translate(s * 0.76, floor + 0.55, z + 1.45), '#ffffff'); }
  return g.build();
}

/** křídlo dveří na obou bocích ve všech oddílech: rám s otvorem, těsnění a madlo; sklo zvlášť */
export function funicularLeaf(leaf: -1 | 1): { frame: THREE.BufferGeometry; glass: THREE.BufferGeometry } {
  const g = new Fine(), t = new Fine();
  for (let i = 0; i < BAYS; i++) {
    const { z, floor } = funicularBay(i), a = leaf < 0 ? z - DOOR : z + 0.004, b = leaf < 0 ? z - 0.004 : z + DOOR, hole = rect(a + 0.065, b - 0.065, floor + SILL, floor + CEILING - 0.12);
    for (const side of [-1, 1]) {
      const s = path(new THREE.Shape(), rect(a + 0.007, b - 0.007, floor + 0.012, floor + CEILING - 0.012), 0.02);
      s.holes.push(path(new THREE.Path(), hole, 0.07));
      g.wall(s, SIDE + 0.045, side, 0.036, BODY);
      const f = path(new THREE.Shape(), hole, 0.07); f.holes.push(path(new THREE.Path(), rect(a + 0.083, b - 0.083, floor + SILL + 0.018, floor + CEILING - 0.138), 0.055));
      g.wall(f, SIDE + 0.041, side, 0.028, DARK);
      g.box(0.008, SILL - 0.08, b - a - 0.05, side * (SIDE + 0.068), floor + SILL / 2, (a + b) / 2, BAND);
      g.box(0.03, CEILING - 0.03, 0.014, side * (SIDE + 0.027), floor + CEILING / 2, z + leaf * 0.006, DARK);
      g.rod([side * (SIDE - 0.02), floor + 0.95, z + leaf * 0.05], [side * (SIDE - 0.02), floor + 1.35, z + leaf * 0.05], 0.011, STEEL, 7);
      t.put(new THREE.ShapeGeometry(path(new THREE.Shape(), hole, 0.07), 4).rotateY(-Math.PI / 2).translate(side * (SIDE + 0.026), 0, 0), '#ffffff');
    }
  }
  return { frame: room(g.build()), glass: t.build() };
}

/** podvozek v souřadnicích koleje (y = 0 temeno kolejnice): rám, dvě nápravy, vypružení, brzdy a úchyt lana */
export function funicularUnder(): THREE.BufferGeometry {
  const g = new Fine();
  for (const x of [-0.42, 0.42]) g.box(0.1, 0.13, 11.2, x, 0.17, 0, IRON);
  for (const z of [-5.5, -4, -1.8, 0, 1.8, 4, 5.5]) g.box(0.9, 0.1, 0.09, 0, 0.17, z, IRON);
  // nápravy jsou zadané v souřadnicích skříně, podvozek se kolem počátku naklání o sklon trati
  const tilt = Math.atan(SLOPE);
  for (const z of AXLES.map((a) => (a - WHEEL_R * Math.sin(tilt)) / Math.cos(tilt))) {
    g.rod([-0.72, WHEEL_R, z], [0.72, WHEEL_R, z], 0.055, '#3a3e41', 14);
    for (const s of [-1, 1]) {
      const x = s * 0.7525; // rozchod 1435 mm, střed běžné plochy
      const at = (o: THREE.BufferGeometry, dx: number, c: string) => g.put(o.rotateZ(Math.PI / 2).translate(x + s * dx, WHEEL_R, z), c);
      at(new THREE.CylinderGeometry(WHEEL_R, WHEEL_R, 0.1, 48), 0.02, '#7d8286'); at(new THREE.CylinderGeometry(WHEEL_R + 0.026, WHEEL_R + 0.026, 0.026, 48), -0.045, '#6b7073');
      at(new THREE.CylinderGeometry(WHEEL_R - 0.05, WHEEL_R - 0.05, 0.014, 40), 0.072, '#3a3e41'); at(new THREE.CylinderGeometry(0.09, 0.1, 0.06, 24), 0.1, '#2e3235');
      g.box(0.12, 0.17, 0.2, s * 0.9, WHEEL_R, z, IRON).box(0.08, 0.09, 1.1, s * 0.9, 0.24, z, IRON);
      for (const d of [-0.42, 0.42]) { for (let k = 0; k < 4; k++) g.put(new THREE.TorusGeometry(0.045, 0.011, 6, 16).rotateX(Math.PI / 2).translate(s * 0.9, 0.31 + k * 0.03, z + d), '#5a6064'); g.box(0.07, 0.12, 0.06, s * x * s, 0.2, z + d * 0.95, '#4a3f38'); }
    }
  }
  g.box(0.36, 0.14, 0.9, 0, 0.19, -4.8, '#4b5054').rod([0, 0.15, -5.2], [0, 0.12, -6.1], 0.022, '#6e7276', 10); // úchyt lana na horním konci
  for (const z of [-1.2, 1.2]) for (const s of [-1, 1]) g.box(0.1, 0.12, 0.42, s * 0.7525, 0.1, z, '#5b4a3f'); // kleštinové brzdy
  return g.build();
}
