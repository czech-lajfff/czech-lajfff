// Kabina nákladního vozu Ultra nad přední nápravou: plášť z hladkého pole s okny, světla, zrcátka a vnitřek s volantem.
// Používá ji hasičská cisterna (fireShell.ts) a jako samostatný díl pracovní vozy z místa řidiče (workCabs.ts).
import * as THREE from 'three';
import type { CarSpec } from '../carSpecs';
import { skin, trace, type ShellDetail } from './carShell';
import { TRUCK_TILT, truckInterior } from './interior';
import { convex, roundRect, smax, type Field3, type Patch } from './meshCutter';
import { MAT, Parts } from './parts';

export interface TruckCab {
  /** délka kabiny a výška střechy (m) */
  len: number; top: number;
  /** výška středu předního kola, když se liší od poloměru (kabina posazená výš nebo níž než podvozek) */
  axleY?: number;
  /** o kolik je rohový sloupek z každé strany užší než u hasičského vozu (m) */
  slim?: number;
  /** otevření dveří kolem předních závěsů (rad); 0 = zavřené */
  swing?: number;
}

/** přidá kabinu do `P` v souřadnicích vozu; čelo leží v polovině délky `spec`. Vrací pole pláště kolem středu kabiny v `zc`. */
export function truckCab(P: Parts, spec: CarSpec, detail: ShellDetail, cab: TruckCab): { field: Field3; zc: number; hitZ: (x: number, y: number) => number } {
  const { fine, bare } = detail, half = spec.length / 2, hw = spec.width / 2, R = cab.axleY ?? spec.wheelRadius, ax = spec.axleZ, seg = fine ? 3 : bare ? 0 : 1;
  const { sill, belt } = spec.shape, low = sill - 0.06, Ra = spec.wheelRadius + 0.075, CAB_LEN = cab.len, slim = cab.slim ?? 0, CAB_TOP = cab.top;

  // ---------- kabina: pole se středem v počátku, nakonec se posune na své místo ----------
  const h = CAB_LEN / 2, zc = half - h, wz = ax - zc;
  const front = (x: number, y: number) => h - 0.035 * x * x - 0.05 * x ** 6 - (y > belt ? 0.11 * (y - belt) + 0.05 * (y - belt) ** 2 : 0.12 * (belt - y) ** 2 * (y < 0.9 ? 1 : 0.4));
  const field: Field3 = (x0, y, z) => {
    const x = Math.abs(x0), w = hw - 0.012 - (y > belt ? 0.075 * (y - belt) : 0.02 * (belt - y)) + 0.012 * Math.tanh((belt - 0.06 - y) / 0.05);
    return smax(smax(smax(x - w, y - CAB_TOP + 0.03 * x * x, 0.13), smax(z - front(x, y), -h - z, 0.03), 0.11), low - y, 0.05);
  };
  const { surface: S, patch } = skin({ van: true, field, half: h }, detail);
  const hitZ = (x: number, y: number) => trace(field, [x, y, 0], [0, 0, 1], h + 0.4), hitX = (y: number, z: number) => trace(field, [0, y, z], [1, 0, 0], 1.5);
  const near = (p: Patch, f: Field3, size = 0.035) => (fine ? S.refine(p, f, size) : p);
  let skinP = patch;
  const cut = (f: Field3, size = 0.035): Patch => { const [a, rest] = S.cut(near(skinP, f, size), f); skinP = rest; return a; };
  {
    const well = cut((x, y, z) => Math.max(Math.hypot(z - wz, y - R) - Ra, hw - 0.42 - x)), lip = S.inset(well, 0.035, [-1, 0, 0]), deep = S.inset(lip.floor, 0.4, [-1, 0, 0]);
    P.patch(S, lip.walls, MAT.PLASTIC); P.patch(S, deep.walls, MAT.UNDER); P.patch(S, deep.floor, MAT.UNDER);
  }
  P.patch(S, cut((_x, y) => y - low - 0.04), MAT.UNDER);
  // otevřené dveře jsou vlastní síť `D`: vnější plech, hrana a vnitřní plech, na konci se otočí kolem závěsů
  const y0 = belt + 0.04, y1 = CAB_TOP - 0.27, swing = bare ? 0 : cab.swing ?? 0, D = swing ? new Parts() : P, hinge = h - 0.18;
  const doorway: Field3 = (_x, y, z) => smax(convex([[-h + 0.14, low + 0.07], [h - 0.18, low + 0.07], [h - 0.16, belt], [h - 0.25, y1 + 0.06], [-h + 0.14, y1 + 0.06]], 0.05)(z, y), Ra + 0.05 - Math.hypot(z - wz, y - R), 0.03);
  let doorP = swing ? cut((x, y, z) => Math.max(doorway(x, y, z), hw - 0.35 - x)) : [];
  /** díl dveří z pláště kabiny, nebo z otevřených dveří */
  const doorCut = (f: Field3): Patch => { if (!swing) return cut(f); const [a, rest] = S.cut(near(doorP, f), f); doorP = rest; return a; };
  const leaf = swing ? S.inset(doorP, 0.06, [-1, 0, 0]) : null;
  const pane = (p: Patch, window: 'front' | 'side', edge: Field3, P: Parts) => {
    const [glass, frame] = S.cut(p, (x, y, z) => edge(x, y, z) + 0.03), g = fine ? S.inset(glass, 0.006) : { floor: glass, walls: [] as Patch };
    P.patch(S, frame, MAT.FRIT); P.patch(S, g.walls, MAT.GLOSS); P.patch(S, g.floor, bare ? MAT.GLASS_DARK : MAT.GLASS, { window }, true);
  };
  // čelní sklo přes celou šířku, boční okno dveří
  const wind: Field3 = (x, y, z) => Math.max(roundRect(0, (y0 + y1) / 2, hw - 0.13 + slim, (y1 - y0) / 2, 0.07)(x, y), 0.45 - z);
  pane(cut(wind), 'front', wind, P);
  const door = convex([[-h + 0.24, y0 + 0.02], [h - 0.24 + slim, y0 + 0.02], [h - 0.34 + slim, y1], [-h + 0.24, y1]], 0.05), sideWin: Field3 = (x, y, z) => Math.max(door(z, y), hw - 0.4 - x);
  pane(doorCut(sideWin), 'side', sideWin, D);
  if (leaf) {
    P.patch(S, leaf.walls, MAT.PAINT);
    const back = (p: Patch) => S.turned(p), hole: Field3 = (x, y, z) => sideWin(x, y, z) + 0.03;
    D.patch(S, back(leaf.walls), MAT.PAINT); D.patch(S, back(S.cut(near(leaf.floor, hole), hole)[1]), MAT.TRIM_DARK);
  }
  // maska mezi světly, bílý pruh a černý spodek nárazníku
  const mask: Field3 = (x, y, z) => Math.max(roundRect(0, 1.25, hw - 0.32, 0.13, 0.05)(x, y), 0.45 - z), m = cut(mask), inset = fine ? S.inset(m, 0.03, [0, 0, -1]) : { floor: m, walls: [] as Patch };
  P.patch(S, inset.walls, MAT.GLOSS); P.patch(S, inset.floor, MAT.GRILLE, { uv: (x, y) => [x, y] });
  const stripe: Field3 = (x, y, z) => Math.max(Math.abs(y - 1.08) - 0.045, 0.05 - Math.hypot(z - wz, y - R) + Ra, hw - 0.4 - x), bumper: Field3 = (x, y, z) => Math.max(y - low - 0.3, 0.3 - z, x - 9);
  for (const f of [stripe, bumper]) { P.patch(S, cut(f), MAT.LAK_WHITE); if (swing) D.patch(S, doorCut(f), MAT.LAK_WHITE); }
  if (swing) D.patch(S, doorP, MAT.PAINT);
  if (fine && !swing) {
    const [gap, rest] = S.band(skinP, doorway, 0.0045);
    const [side, other] = S.cut(gap, (x) => hw - 0.35 - x);
    P.patch(S, side, MAT.SEAM); skinP = rest.concat(other);
  }
  P.patch(S, skinP, MAT.PAINT);

  // světlomety s denním svícením a blinkrem
  const [, hy] = spec.lights.head[1], hx = Math.abs(spec.lights.head[1][0]);
  for (const s of [-1, 1]) {
    const z = hitZ(hx, hy), on = (dx: number, w: number, t: number, mat: typeof MAT.HEAD | typeof MAT.BLINK | typeof MAT.DRL | typeof MAT.GLOSS, out: number, dy = 0) =>
      P.box([w, t, 0.05], [s * (hx + dx), hy + dy, z - 0.012 - 0.05 * Math.max(0, dx) + out], mat, { r: 0.018, seg: Math.min(seg, 2), lamp: 'head', rot: [0, s * 0.09, 0] });
    on(-0.02, 0.42, 0.19, MAT.GLOSS, 0);
    on(-0.12, 0.13, 0.12, MAT.HEAD, 0.012, 0.012); on(0.03, 0.13, 0.12, MAT.HEAD, 0.012, 0.012); on(0.145, 0.07, 0.12, MAT.BLINK, 0.012, 0.012);
    if (!bare) on(-0.03, 0.34, 0.014, MAT.DRL, 0.016, -0.068);
  }
  if (!bare) {
    // stupačky, kliky, stěrače, zrcátka na ramenech a madla u dveří
    for (const s of [-1, 1]) {
      P.box([0.14, 0.05, 0.5], [s * (hw - 0.1), low + 0.03, -h + 0.4], MAT.STEEL, { r: 0.012, seg: Math.min(seg, 1) });
      const mx = hitX(1.9, h - 0.3);
      for (const [y, t] of [[2.02, 0.44], [1.66, 0.2]] as const) { P.box([0.2, t, 0.09], [s * (mx + 0.12), y, h - 0.02], MAT.PLASTIC, { r: 0.04, seg }); P.box([0.165, t - 0.05, 0.008], [s * (mx + 0.12), y, h - 0.066], MAT.MIRROR, { seg: 0 }); }
      P.tube([[s * (mx - 0.05), 2.3, h - 0.2], [s * (mx + 0.09), 2.32, h - 0.06], [s * (mx + 0.12), 2.2, h - 0.02]], 0.016, MAT.PLASTIC, { sides: 6, steps: 8 });
      if (!fine) continue;
      const dx = hitX(1.36, -h + 0.32);
      D.box([0.03, 0.035, 0.2], [s * (dx + 0.012), 1.36, -h + 0.32], MAT.PLASTIC, { r: 0.012 });
      P.tube([[s * (dx - 0.01), 1.3, -h + 0.07], [s * (dx + 0.045), 1.36, -h + 0.07], [s * (dx + 0.03), 2.0, -h + 0.07], [s * (dx - 0.03), 2.06, -h + 0.07]], 0.014, MAT.STEEL, { sides: 8, steps: 16 });
      for (const y of [1.0, 1.2]) P.box([0.05, 0.03, 0.02], [s * 0.28, y + 0.06, hitZ(0.28, y) + 0.01], MAT.BEACON, { r: 0.008, seg: 1 });
    }
    for (const x of [-0.62, 0.1]) P.tube([[x, y0 - 0.04, hitZ(Math.abs(x), y0 - 0.04) + 0.02], [x + 0.3, y0 + 0.04, hitZ(Math.abs(x + 0.3), y0 + 0.04) + 0.018], [x + 0.6, y0 + 0.1, hitZ(Math.abs(x + 0.6), y0 + 0.1) + 0.014]], 0.01, MAT.PLASTIC, { sides: 5, steps: 8 });
    if (fine) truckInterior(P, spec, { h, zc, hw, ceil: CAB_TOP, door: D, doorLow: swing ? R + Ra + 0.09 : undefined });
    else {
      // vnitřek kabiny z dálky: podlaha, deska, volant, dvě sedadla a zadní stěna
      const c = spec.cockpit, wheelZ = c.wheel[2] - zc, seatZ = c.seatZ - zc;
      P.box([hw * 2 - 0.2, 0.05, CAB_LEN - 0.2], [0, sill + 0.35, 0], MAT.TRIM_DARK, { seg: 0 });
      P.box([hw * 2 - 0.24, 0.32, 0.36], [0, belt - 0.12, h - 0.3], MAT.TRIM_DARK, { r: 0.09, seg });
      P.box([0.34, 0.12, 0.02], [c.driverX, belt + 0.07, h - 0.45], MAT.GAUGE, { seg: 0 });
      P.box([hw * 2 - 0.16, CAB_TOP - sill - 0.6, 0.04], [0, (CAB_TOP + sill) / 2 + 0.12, -h + 0.1], MAT.TRIM_DARK, { seg: 0 });
      for (const s of [-1, 1]) {
        const x = s * c.driverX * 1.35;
        P.box([0.48, 0.14, 0.46], [x, spec.seatY - 0.02, seatZ + 0.04], MAT.SEAT, { r: 0.06, seg }); P.box([0.48, 0.68, 0.13], [x, spec.seatY + 0.36, seatZ - 0.22], MAT.SEAT, { r: 0.06, seg, rot: [-0.12, 0, 0] });
        P.box([0.27, 0.18, 0.1], [x, spec.seatY + 0.8, seatZ - 0.27], MAT.SEAT, { r: 0.045, seg });
      }
      const w = new THREE.TorusGeometry(0.22, 0.017, 4, 10); w.rotateX(TRUCK_TILT); w.translate(c.wheel[0], c.wheel[1], wheelZ); P.add(w, MAT.TRIM_SOFT);
    }
  }
  if (swing) {
    // nástupní schod pod podlahou, jinak by byl otvorem vidět dutý spodek kabiny
    const z0 = wz + Ra + 0.02, floor = sill + 0.35;
    P.box([hw * 2 - 0.62, floor - low, hinge - z0 + 0.1], [0, (floor + low) / 2, (hinge + z0) / 2], MAT.TRIM_DARK, { seg: 0 });
    P.box([0.24, 0.03, hinge - z0], [hw - 0.2, low + 0.12, (hinge + z0) / 2], MAT.STEEL, { r: 0.008, seg: Math.min(seg, 1), both: true });
    P.swing(D, hitX(belt, hinge) - 0.004, hinge, swing);
  }
  for (const sink of [P.solid, P.glass, P.steer.solid]) for (let i = 2; i < sink.pos.length; i += 3) sink.pos[i] += zc;
  return { field, zc, hitZ };
}
