// Vůz metra zevnitř pro Ultra (docs/ULTRA.md): obecná souprava s podélnými lavicemi bez značek výrobce a dopravce.
// Osa vozu je z, podlaha y = 0; scéna metra ukazuje jen vnitřek. Rozměry navazují na běžný vůz v transit/Metro.ts.
import * as THREE from 'three';
import { carBodyMaterial, carGlassUltra, carLook } from './carMaterials';
import { MAT, Parts, type MatId } from './parts';

const HALF = 9, SIDE = 1.33, CEIL = 2.3, SEAT_X = 0.98;
/** čtyři dvoukřídlé dveře na každém boku */
export const METRO_DOORS = [-6.9, -2.3, 2.3, 6.9] as const;
const DOOR_W = 1.3, BENCHES = [{ z: -8.2, n: 2 }, { z: -4.6, n: 6 }, { z: 0, n: 6 }, { z: 4.6, n: 6 }, { z: 8.2, n: 2 }] as const;
const PITCH = 0.5, SEAT_H = 0.46;
/** hlava s čepicí (0,16 m), držadlo (0,06 m) a rezerva na pohyb těla */
const GRIP_CLEAR = 0.34;
/** konec lavice u dveří: zástěna a tyč (z) */
const benchEnd = (b: { z: number; n: number }, k: number): number => b.z + k * (b.n * PITCH / 2 + 0.05);
/** svislé tyče od podlahy: uprostřed plošin a na koncích lavic */
export const METRO_POLES: readonly { x: number; z: number }[] = [
  ...METRO_DOORS.filter((z) => Math.abs(z) > 3).map((z) => ({ x: 0, z })),
  ...BENCHES.flatMap((b) => [-1, 1].map((k) => benchEnd(b, k))).filter((z) => Math.abs(z) <= HALF - 0.4).flatMap((z) => [-1, 1].map((s) => ({ x: s * 0.76, z }))),
];

export interface MetroSpot { x: number; z: number; heading: number; seat?: number }

/** místa cestujících v pořadí od těch, na která kamera vidí; prostor kolem kamery zůstává volný */
export function metroSpots(): { seats: MetroSpot[]; stands: MetroSpot[]; poles: typeof METRO_POLES } {
  const seats: MetroSpot[] = [];
  for (const b of BENCHES) for (let i = 0; i < b.n; i++) for (const s of [-1, 1]) {
    const z = b.z + (i - (b.n - 1) / 2) * PITCH;
    if (z < 1.4) seats.push({ x: s * SEAT_X, z, heading: -s * Math.PI / 2, seat: SEAT_H });
  }
  const stands: MetroSpot[] = [];
  for (const [k, z] of METRO_DOORS.entries()) if (z < 0) for (const [i, [x, dz]] of ([[0.94, 0.42], [-0.94, -0.38], [0.95, -0.4], [-0.37, 0.12]] as const).entries())
    stands.push({ x, z: z + dz, heading: x > 0.5 ? -Math.PI / 2 + (i - 1) * 0.4 : (i * 2.1 + k * 1.3) % 6.28 });
  return { seats, stands, poles: METRO_POLES };
}

const RAIL_X = 0.6;
/** závěsná držadla na madlech pod stropem; u stojících lidí chybí, aby jim nevisela v obličeji (nejvyšší s čepicí sahá nad ně) */
export const METRO_GRIPS: readonly { x: number; z: number }[] = [-1, 1].flatMap((s) => Array.from({ length: Math.ceil((HALF * 2 - 1.5) / 0.46) }, (_, i) => ({ x: s * RAIL_X, z: -HALF + 0.9 + i * 0.46 })))
  .filter((g) => metroSpots().stands.every((p) => Math.hypot(p.x - g.x, p.z - g.z) >= GRIP_CLEAR));

/** obdélník se zaoblenými rohy v rovině boku (vodorovně z, svisle y) */
function outline(path: THREE.Path, w: number, h: number, r: number, cy = 0): void {
  const x = w / 2, y = h / 2;
  path.moveTo(-x + r, cy - y); path.lineTo(x - r, cy - y); path.quadraticCurveTo(x, cy - y, x, cy - y + r);
  path.lineTo(x, cy + y - r); path.quadraticCurveTo(x, cy + y, x - r, cy + y); path.lineTo(-x + r, cy + y);
  path.quadraticCurveTo(-x, cy + y, -x, cy + y - r); path.lineTo(-x, cy - y + r); path.quadraticCurveTo(-x, cy - y, -x + r, cy - y);
}

/** geometrie vozu: neprůhledné díly a skla; materiály podle čísla ve vrcholu */
export function metroParts(line: string): Parts {
  const P = new Parts(), seat: MatId = line === 'C' ? MAT.SEAT_RED : MAT.SEAT_BLUE;
  /** deska na boku s oknem uprostřed; lícem do vozu */
  const panel = (side: number, x: number, z: number, cy: number, size: readonly [number, number, number], hole: readonly [number, number, number] | null, thick: number, mat: MatId) => {
    const shape = new THREE.Shape();
    outline(shape, size[0], size[1], size[2]);
    if (hole) { const h = new THREE.Path(); outline(h, hole[0], hole[1], 0.09, hole[2]); shape.holes.push(h); }
    const g = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.006, bevelSegments: 1, curveSegments: 5 });
    g.rotateY(-side * Math.PI / 2); g.translate(side * (x + thick), cy, z);
    P.add(g, mat);
  };
  P.box([2.66, 0.06, HALF * 2], [0, -0.03, 0], MAT.FLOOR, { seg: 0 });

  // strop: rovný střed, oblouky k bokům a mezi nimi dva světelné pásy
  const arc: [number, number][] = [[SIDE + 0.02, 1.98], [1.3, 2.08], [1.22, 2.18], [1.1, 2.25], [0.94, 2.29], [0.76, CEIL], [0, CEIL + 0.015]];
  const prof = [...arc, ...arc.slice(0, -1).reverse().map(([x, y]): [number, number] => [-x, y])], pos: number[] = [], nor: number[] = [], idx: number[] = [];
  prof.forEach(([x, y], i) => {
    const a = prof[Math.max(0, i - 1)], b = prof[Math.min(prof.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const nx = -(b[1] - a[1]) / l, ny = (b[0] - a[0]) / l;
    pos.push(x, y, -HALF, x, y, HALF); nor.push(nx, ny, 0, nx, ny, 0);
    if (i) { const k = i * 2; idx.push(k - 2, k - 1, k, k - 1, k + 1, k); }
  });
  const roof = new THREE.BufferGeometry();
  roof.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); roof.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); roof.setIndex(idx);
  P.add(roof, MAT.LINER);
  for (const s of [-1, 1]) for (let k = 0; k < 8; k++) {
    const z = -HALF + 1.125 + k * 2.25;
    P.box([0.2, 0.03, 2.2], [s * 0.62, CEIL - 0.008, z], MAT.STEEL, { r: 0.012, seg: 1 });
    P.box([0.15, 0.03, 2.12], [s * 0.62, CEIL - 0.018, z], MAT.CABIN_LIGHT, { r: 0.014, seg: 2 });
  }
  // mřížky větrání uprostřed stropu
  for (let k = 0; k < 6; k++) {
    const z = -7.5 + k * 3;
    P.box([0.36, 0.02, 0.9], [0, CEIL + 0.004, z], MAT.LAK_GREY, { r: 0.008, seg: 1 });
    for (let i = 0; i < 9; i++) P.box([0.3, 0.012, 0.028], [0, CEIL - 0.008, z - 0.36 + i * 0.09], MAT.GAP, { seg: 0 });
  }

  for (const s of [-1, 1]) {
    // stěny s okny mezi dveřmi
    for (const b of BENCHES) {
      const end = b.n === 2, w = end ? 1.42 : 3.26, z = end ? Math.sign(b.z) * 8.28 : b.z;
      if (end) panel(s, SIDE, z, 1.0, [w, 2.0, 0.01], [0.86, 0.94, 0.42], 0.04, MAT.WALL);
      else for (const d of [-w / 4, w / 4]) panel(s, SIDE, z + d, 1.0, [w / 2 - 0.004, 2.0, 0.01], [1.36, 0.94, 0.42], 0.04, MAT.WALL);
      for (const [dz, ww] of end ? [[0, 0.86]] : [[-w / 4, 1.36], [w / 4, 1.36]]) {
        P.box([0.012, 0.98, ww + 0.04], [s * (SIDE + 0.03), 1.42, z + dz], MAT.GLASS, { seg: 0, glass: true });
        // pryžové těsnění a výklopné větrací okénko
        panel(s, SIDE - 0.012, z + dz, 1.42, [ww + 0.05, 0.99, 0.11], [ww - 0.012, 0.928, 0], 0.012, MAT.RUBBER);
        P.box([0.02, 0.022, ww - 0.02], [s * (SIDE + 0.016), 1.7, z + dz], MAT.STEEL, { r: 0.006, seg: 1 });
        P.box([0.03, 0.035, 0.09], [s * (SIDE + 0.004), 1.72, z + dz], MAT.TRIM_DARK, { r: 0.01, seg: 1 });
      }
      // lavice: samostatné sedáky na společném krytu
      const len = b.n * PITCH;
      P.box([0.42, 0.3, len - 0.04], [s * 1.12, 0.21, b.z], MAT.WALL, { r: 0.03, seg: 2 });
      P.box([0.36, 0.05, len - 0.02], [s * 1.12, 0.03, b.z], MAT.TRIM_DARK, { seg: 0 });
      for (let i = 0; i < b.n; i++) {
        const q = b.z + (i - (b.n - 1) / 2) * PITCH;
        P.box([0.47, 0.09, PITCH - 0.025], [s * 1.03, SEAT_H - 0.045, q], seat, { r: 0.038, seg: 2, rot: [0, 0, s * 0.05] });
        P.box([0.085, 0.42, PITCH - 0.025], [s * 1.255, SEAT_H + 0.24, q], seat, { r: 0.038, seg: 2, rot: [0, 0, -s * 0.16] });
      }
      P.box([0.05, 0.045, len + 0.02], [s * 1.29, SEAT_H + 0.475, b.z], MAT.STEEL, { r: 0.018, seg: 2 });
      // zástěna a oblouk tyče na konci lavice u dveří
      for (const k of [-1, 1]) {
        const e = benchEnd(b, k);
        if (Math.abs(e) > HALF - 0.4) continue;
        // čiré sklo: kouřové okenní by přes obě stěny desky zešedlo obličeje sedících za ním
        P.box([0.5, 0.74, 0.016], [s * 1.04, 0.92, e], MAT.COVER, { r: 0.006, seg: 1, glass: true });
        P.box([0.5, 0.5, 0.03], [s * 1.04, 0.28, e], MAT.WALL, { r: 0.012, seg: 1 });
        P.tube([[s * 0.76, 0, e], [s * 0.76, 0.6, e], [s * 0.76, 1.3, e], [s * 0.74, 1.75, e], [s * 0.66, 2.02, e], [s * 0.6, 2.27, e]], 0.0175, MAT.POLE, { sides: 8, steps: 14 });
        P.tube([[s * 0.76, 1.31, e], [s * 1.02, 1.33, e], [s * 1.32, 1.33, e]], 0.013, MAT.POLE, { sides: 8, steps: 6 });
      }
    }
    // pás v barvě linky nad okny, přerušený dveřmi
    P.box([0.02, 0.05, HALF * 2 - 0.1], [s * (SIDE - 0.004), 1.955, 0], MAT.PAINT, { r: 0.006, seg: 1 });
    for (const z of METRO_DOORS) {
      for (const k of [-1, 1]) {
        const c = z + k * DOOR_W / 4;
        panel(s, SIDE + 0.012, c, 0.955, [DOOR_W / 2 - 0.012, 1.9, 0.02], [DOOR_W / 2 - 0.2, 0.92, 0.42], 0.03, MAT.LAK_SILVER);
        P.box([0.01, 0.95, DOOR_W / 2 - 0.17], [s * (SIDE + 0.03), 1.375, c], MAT.GLASS, { seg: 0, glass: true });
        panel(s, SIDE + 0.004, c, 1.375, [DOOR_W / 2 - 0.16, 0.96, 0.1], [DOOR_W / 2 - 0.212, 0.908, 0], 0.01, MAT.RUBBER);
        P.box([0.05, 1.9, 0.035], [s * (SIDE + 0.02), 0.955, z + k * (DOOR_W / 2 + 0.012)], MAT.STEEL, { r: 0.012, seg: 1 });
      }
      P.box([0.03, 1.88, 0.022], [s * (SIDE + 0.012), 0.95, z], MAT.RUBBER, { r: 0.008, seg: 2 });
      P.box([0.16, 0.012, DOOR_W], [s * 1.25, 0.004, z], MAT.STEEL, { r: 0.004, seg: 1 });
      P.box([0.05, 0.006, DOOR_W], [s * 1.12, 0.003, z], MAT.POLE, { seg: 0 });
      // skříň pohonu se schématem linky: pás a zastávky bez názvů
      P.box([0.1, 0.24, DOOR_W + 0.1], [s * 1.27, 2.05, z], MAT.WALL, { r: 0.035, seg: 3 });
      P.box([0.012, 0.13, DOOR_W - 0.1], [s * 1.217, 2.055, z], MAT.LAK_WHITE, { r: 0.004, seg: 1 });
      P.box([0.012, 0.02, DOOR_W - 0.22], [s * 1.212, 2.05, z], MAT.PAINT, { seg: 0 });
      for (let i = 0; i < 9; i++) {
        const dot = new THREE.CylinderGeometry(0.014, 0.014, 0.01, 10); dot.rotateZ(Math.PI / 2); dot.translate(s * 1.206, 2.05, z - 0.48 + i * 0.12);
        P.add(dot, MAT.LAK_DARK);
      }
    }
    // madlo pod stropem s držadly
    P.tube([[s * 0.6, 1.94, -HALF + 0.3], [s * 0.6, 1.94, HALF - 0.3]], 0.016, MAT.POLE, { sides: 10, steps: 1 });
    for (const { x, z } of METRO_GRIPS) if (x * s > 0) {
      P.box([0.013, 0.17, 0.032], [s * 0.6, 1.85, z], MAT.TRIM_DARK, { r: 0.004, seg: 1 });
      const grip = new THREE.TorusGeometry(0.055, 0.012, 6, 14); grip.scale(1, 0.85, 1); grip.rotateY(Math.PI / 2); grip.translate(s * 0.6, 1.72, z);
      P.add(grip, MAT.TRIM_DARK);
      P.box([0.036, 0.03, 0.045], [s * 0.6, 1.94, z], MAT.TRIM_DARK, { seg: 0 });
    }
  }
  // svislé tyče v ose nástupních prostorů
  for (const { x, z } of METRO_POLES) if (!x) P.tube([[0, 0, z], [0, CEIL, z]], 0.0175, MAT.POLE, { sides: 10, steps: 1 });

  // čela vozu s přechodovými dveřmi, hasicím přístrojem a skříňkou nouzového volání
  for (const d of [-1, 1]) {
    const z = d * (HALF - 0.04);
    P.box([2.7, 2.36, 0.06], [0, 1.16, z], MAT.WALL, { seg: 0 });
    P.box([0.78, 1.92, 0.04], [0, 0.97, z - d * 0.04], MAT.LAK_SILVER, { r: 0.03, seg: 2 });
    P.box([0.46, 0.7, 0.02], [0, 1.45, z - d * 0.062], MAT.GLASS_DARK, { r: 0.009, seg: 2 });
    P.box([0.04, 0.16, 0.05], [0.31, 1.0, z - d * 0.08], MAT.STEEL, { r: 0.012, seg: 1 });
    const bottle = new THREE.CapsuleGeometry(0.075, 0.36, 6, 18); bottle.translate(-0.85, 1.3, z - d * 0.12); P.add(bottle, MAT.LAK_RED);
    P.box([0.05, 0.07, 0.05], [-0.85, 1.6, z - d * 0.12], MAT.TRIM_DARK, { r: 0.012, seg: 1 });
    P.box([0.22, 0.3, 0.07], [0.85, 1.4, z - d * 0.06], MAT.LAK_GREY, { r: 0.02, seg: 2 });
    P.box([0.055, 0.055, 0.02], [0.85, 1.34, z - d * 0.1], MAT.LAK_RED, { r: 0.009, seg: 2 });
  }
  return P;
}

/** hotový vůz; geometrie a materiály uvolní scéna metra po jízdě */
export function metroCar(line: string, color: string): THREE.Group {
  const parts = metroParts(line), look = carLook(new THREE.Color(color), 0), g = new THREE.Group();
  const body = new THREE.Mesh(parts.solid.build(), carBodyMaterial(look, false, 0.3)), glass = new THREE.Mesh(parts.glass.build(), carGlassUltra(look, false, 0.3));
  body.name = 'metro-ultra'; glass.name = 'metro-ultra-glass'; glass.renderOrder = 2;
  g.name = 'metro-carriage';
  g.add(body, glass);
  return g;
}
