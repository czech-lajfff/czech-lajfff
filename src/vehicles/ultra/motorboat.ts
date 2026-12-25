// Motorový člun Ultra (asi 9 m): trup se zalomením dna, příďová paluba se zábradlím, prosklená kormidelna s pevnou
// střechou, stanoviště kormidelníka, lavice na zádi a přívěsný motor. Hladina je v y = 0, příď míří k +z, levobok je +x.
// Obecný tvar bez značek. Čistá logika bez DOM, počítá ji worker.
import * as THREE from 'three';
import { DECK_Y, HELM, HELM_SEAT, THROTTLE } from './boatHelm';
import { DETAIL } from './carShell';
import { carSeat, panel, steeringWheel, sweep } from './interior';
import { MAT, Parts, type MatId, type PartTags } from './parts';

export type V3 = readonly [number, number, number];
const STERN = -4, BOW = 5, HOUSE_BACK = -1.35, SCREEN_Z = 1.62, ROOF_Y = 2.14, ROOF_FRONT = 0.92;

/** průřez trupu v místě `z`: polovina šířky a výška boku, zalomení dna a kýl */
export function hullAt(z: number): { beam: number; rail: number; chine: number; chineY: number; keel: number } {
  const s = Math.max(0, (z - 0.4) / (BOW - 0.4)), aft = Math.max(0, (-2 - z) / 2);
  const beam = 1.38 * Math.max(0, 1 - s ** 2.5) ** 0.82 - 0.05 * aft ** 2;
  return {
    beam, rail: 0.84 + 0.33 * s ** 1.6, chine: beam * (0.88 - 0.3 * s), chineY: -0.02 + 0.62 * s ** 2.2,
    keel: -0.42 + 1.3 * Math.max(0, (s - 0.3) / 0.7) ** 2.4,
  };
}

/** plocha z řad bodů (řada = stejně bodů); `both` ji zrcadlí na druhý bok */
export function grid(P: Parts, rows: readonly (readonly V3[])[], mat: MatId, flip = false, both = true, tags: PartTags = {}): void {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [], n = rows[0].length;
  rows.forEach((r, i) => r.forEach((p, k) => { pos.push(...p); uv.push(i / Math.max(1, rows.length - 1), k / Math.max(1, n - 1)); }));
  for (let i = 1; i < rows.length; i++) for (let k = 1; k < n; k++) {
    const a = (i - 1) * n + k - 1, b = a + 1, c = i * n + k, d = c - 1;
    if (flip) idx.push(a, c, b, a, d, c); else idx.push(a, b, c, a, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  g.computeVertexNormals();
  P.add(g, mat, tags, both);
}

const mix = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** skleněná tabule mezi čtyřmi rohy (po obvodu) s rámem */
export function pane(P: Parts, c: readonly [V3, V3, V3, V3], bare: boolean | undefined, frame: number, sides: number, mat: MatId = MAT.LAK_WHITE): void {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([...c[0], ...c[1], ...c[2], ...c[3]], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2)); g.setIndex([0, 1, 2, 0, 2, 3]);
  g.computeVertexNormals();
  P.add(g, bare ? MAT.GLASS_DARK : MAT.GLASS, {}, false, true);
  if (frame) for (let i = 0; i < 4; i++) P.tube([c[i], mix(c[i], c[(i + 1) % 4], 0.5), c[(i + 1) % 4]], frame, mat, { sides, steps: 2 });
}

/** `lever` = plynová páka, otáčí se kolem `THROTTLE.at` */
export function motorboat(level: keyof typeof DETAIL): { body: THREE.BufferGeometry; glass: THREE.BufferGeometry; steering?: THREE.BufferGeometry; lever?: THREE.BufferGeometry } {
  const { fine, bare } = DETAIL[level], P = new Parts(), seg = fine ? 3 : bare ? 0 : 1, sides = fine ? 10 : bare ? 4 : 6;
  const count = fine ? 44 : bare ? 10 : 20;
  // u přídě hustší řezy, zakřivení je tam největší
  const stations = Array.from({ length: count + 1 }, (_, i) => STERN + (BOW - STERN) * (1 - (1 - i / count) ** 1.35));

  // ---------- trup ----------
  const side = (z: number, k: number): V3 => {
    // bok se od zalomení dna k palubě mírně rozevírá obloukem
    const h = hullAt(z), x = h.chine + (h.beam - h.chine) * Math.sin(k * Math.PI / 2);
    return [x, h.chineY + (h.rail - h.chineY) * k, z];
  };
  const steps = fine ? 8 : bare ? 2 : 4, strip = (a: number, b: number, mat: MatId, n = steps) => grid(P, stations.map((z) => Array.from({ length: n + 1 }, (_, k) => side(z, a + (b - a) * k / n))), mat, true);
  strip(0, 0.18, MAT.LAK_DARK, 2); strip(0.18, 0.66, MAT.PAINT); strip(0.66, 0.72, MAT.LAK_WHITE, 1); strip(0.72, 1, MAT.PAINT, Math.max(1, steps >> 1));
  grid(P, stations.map((z) => { const h = hullAt(z); return [0, 0.5, 1].map((k): V3 => [h.chine * k, h.keel + (h.chineY - h.keel) * k ** 1.15, z]); }), MAT.LAK_DARK, true);
  if (fine) grid(P, stations.map((z) => { const h = hullAt(z); return [[h.chine - 0.02, h.chineY - 0.015, z], [h.chine + 0.025, h.chineY - 0.005, z], [h.chine + 0.012, h.chineY + 0.03, z]] as V3[]; }), MAT.LAK_DARK, true); // odrazová lišta
  // zrcadlo zádě
  { const h = hullAt(STERN), rim: V3[] = [[0, h.keel, STERN], [h.chine, h.chineY, STERN], ...[0.25, 0.5, 0.75, 1].map((k) => side(STERN, k))]; grid(P, [rim.map((p): V3 => [0, p[1], STERN]), rim], MAT.PAINT, true); }

  // ---------- paluby a vnitřní vana ----------
  const lip = 0.15, deckZ = stations.filter((z) => z > SCREEN_Z), fore = [SCREEN_Z, ...deckZ];
  grid(P, fore.map((z) => { const h = hullAt(z); return [0, 0.35, 0.7, 1].map((k): V3 => [h.beam * k, h.rail + 0.07 * (1 - k * k) * Math.min(1, h.beam), z]); }), MAT.LAK_WHITE);
  if (!bare) {
    // protiskluzové pole a poklop na přídi
    const pad = fore.filter((z) => z > 1.95 && z < 4.25);
    grid(P, pad.map((z) => { const h = hullAt(z), b = Math.max(0.05, h.beam - 0.2); return [0, 0.35, 0.7, 1].map((k): V3 => [b * k, h.rail + 0.07 * (1 - (k * b / h.beam) ** 2) * Math.min(1, h.beam) + 0.006, z]); }), MAT.LAK_GREY);
    P.box([0.56, 0.05, 0.56], [0, hullAt(2.75).rail + 0.09, 2.75], MAT.LAK_WHITE, { r: 0.022, seg, rot: [-0.06, 0, 0] });
    P.box([0.46, 0.012, 0.46], [0, hullAt(2.75).rail + 0.118, 2.75], MAT.GLASS_DARK, { r: 0.005, seg: Math.min(seg, 1), rot: [-0.06, 0, 0] });
  }
  const aft = [...stations.filter((z) => z < SCREEN_Z), SCREEN_Z];
  // horní lem boku a vnitřní stěna k podlaze
  grid(P, aft.map((z) => { const h = hullAt(z); return [[h.beam - lip, h.rail + 0.02, z], [h.beam - lip * 0.5, h.rail + 0.035, z], [h.beam, h.rail, z]] as V3[]; }), MAT.LAK_WHITE);
  P.inner = true;
  grid(P, aft.map((z) => { const h = hullAt(z); return [[h.beam - lip - 0.05, DECK_Y - 0.02, z], [h.beam - lip - 0.03, 0.56, z], [h.beam - lip, h.rail + 0.02, z]] as V3[]; }), MAT.LAK_CREAM);
  grid(P, aft.map((z) => { const h = hullAt(z); return [[0, DECK_Y, z], [h.beam - lip - 0.04, DECK_Y, z]] as V3[]; }), MAT.WOOD);
  if (fine) for (let x = 0.055; x < 1.15; x += 0.11) P.box([0.006, 0.003, SCREEN_Z - STERN - 0.3], [x, DECK_Y + 0.001, (SCREEN_Z + STERN) / 2], MAT.RUBBER, { seg: 0, both: true }); // spáry palubovky
  P.inner = false;
  {
    const h = hullAt(STERN), w = h.beam;
    P.box([w * 2 - 0.02, 0.06, 0.2], [0, h.rail + 0.005, STERN + 0.1], MAT.LAK_WHITE, { r: 0.025, seg });
    P.box([w * 2 - 0.3, h.rail - DECK_Y, 0.05], [0, (h.rail + DECK_Y) / 2, STERN + 0.18], MAT.LAK_CREAM, { r: 0.01, seg: Math.min(seg, 1) });
  }
  // oděrná lišta po obvodu
  P.tube(stations.filter((_, i) => i % (fine ? 2 : 1) === 0 || i === count).map((z): V3 => { const h = hullAt(z); return [h.beam + 0.012, h.rail - 0.035, z]; }), 0.028, MAT.RUBBER, { both: true, sides, steps: count });

  // ---------- kormidelna ----------
  const base = (z: number): V3 => { const h = hullAt(z); return [h.beam - lip * 0.55, h.rail + 0.045, z]; }, foot = 1.06;
  const low = hullAt(SCREEN_Z).rail + 0.09, f0: V3 = [0, low, SCREEN_Z + 0.16], f1: V3 = [foot, low - 0.03, SCREEN_Z - 0.02], t0: V3 = [0, ROOF_Y - 0.035, ROOF_FRONT + 0.12], t1: V3 = [0.98, ROOF_Y - 0.035, ROOF_FRONT];
  const tube = fine ? 0.024 : 0.028, neg = ([x, y, z]: V3): V3 => [-x, y, z];
  pane(P, [f1, f0, t0, t1], bare, bare ? 0 : tube, sides); pane(P, [f0, neg(f1), neg(t1), t0], bare, bare ? 0 : tube, sides);
  const bz = [SCREEN_Z - 0.06, 0.35, HOUSE_BACK + 0.25], tz = [ROOF_FRONT - 0.03, 0.2, HOUSE_BACK + 0.35], top = (z: number): V3 => [1.02, ROOF_Y - 0.035, z];
  for (const m of [(p: V3) => p, neg]) for (const i of [0, 1]) pane(P, [m(base(bz[i])), m(base(bz[i + 1])), m(top(tz[i + 1])), m(top(tz[i]))], bare, bare ? 0 : tube, sides);
  // střecha s přesahem a madly
  P.box([2.26, 0.075, ROOF_FRONT - HOUSE_BACK + 0.34], [0, ROOF_Y, (ROOF_FRONT + HOUSE_BACK) / 2 + 0.02], MAT.LAK_WHITE, { r: 0.034, seg });
  P.inner = true;
  P.box([2.02, 0.012, ROOF_FRONT - HOUSE_BACK], [0, ROOF_Y - 0.042, (ROOF_FRONT + HOUSE_BACK) / 2], MAT.LINER, { r: 0.004, seg: Math.min(seg, 1) });
  P.inner = false;
  if (!bare) {
    for (const s of [-1, 1]) P.tube([[s * 0.95, ROOF_Y + 0.03, 0.5], [s * 0.95, ROOF_Y + 0.1, 0.42], [s * 0.95, ROOF_Y + 0.1, -0.7], [s * 0.95, ROOF_Y + 0.03, -0.78]], 0.014, MAT.STEEL, { sides, steps: 16 });
    // stěrače
    for (const s of [-1, 1]) { const at = (t: number, u: number): V3 => { const p = mix(mix(f0, f1, u), mix(t0, t1, u), t); return [s * p[0], p[1], p[2] + 0.03]; }; P.tube([at(0.02, 0.5), at(0.3, 0.42), at(0.62, 0.3)], 0.008, MAT.PLASTIC, { sides: 5, steps: 6 }); }
  }
  // stožár s kotevním světlem a anténa
  P.tube([[0, ROOF_Y + 0.02, -0.9], [0, ROOF_Y + 0.3, -0.95], [0, ROOF_Y + 0.52, -1]], 0.018, MAT.STEEL, { sides });
  P.box([0.07, 0.07, 0.07], [0, ROOF_Y + 0.56, -1], MAT.DRL, { r: 0.03, seg: Math.min(seg, 2) });
  if (!bare) P.tube([[0.6, ROOF_Y + 0.02, -1], [0.6, ROOF_Y + 0.4, -1.05], [0.6, ROOF_Y + 0.78, -1.1]], 0.007, MAT.LAK_WHITE, { sides: 5 });
  // poziční světla: levobok červené, pravobok zelené
  for (const s of [-1, 1]) {
    P.box([0.05, 0.07, 0.16], [s * 1.13, ROOF_Y - 0.01, 0.62], MAT.PLASTIC, { r: 0.012, seg: Math.min(seg, 1) });
    P.box([0.035, 0.045, 0.1], [s * 1.155, ROOF_Y - 0.01, 0.64], MAT.NAV, { r: 0.014, seg: Math.min(seg, 2) });
  }

  // ---------- zábradlí na přídi, vazáky, kotva ----------
  const rail = [1.75, 2.1, 2.6, 3.2, 3.8, 4.3, 4.62].map((z, i): V3 => { const h = hullAt(z); return [Math.max(0.12, h.beam - 0.09), h.rail + (i ? 0.44 : 0.05), z]; });
  P.tube([...rail, [0, hullAt(4.7).rail + 0.44, 4.8]], 0.016, MAT.STEEL, { both: true, sides, steps: fine ? 40 : 14 });
  for (const [x, y, z] of rail.slice(1)) P.tube([[x, y, z], [x, y - 0.22, z], [x + 0.005, hullAt(z).rail, z - 0.03]], 0.012, MAT.STEEL, { both: true, sides: Math.min(sides, 7), steps: 2 });
  if (!bare) {
    for (const z of [3.9, 1.0, -3.5]) { const h = hullAt(z), y = h.rail + 0.05, x = h.beam - 0.1; P.box([0.03, 0.05, 0.06], [x, y, z], MAT.STEEL, { r: 0.01, seg: Math.min(seg, 1), both: true }); P.box([0.026, 0.022, 0.2], [x, y + 0.032, z], MAT.STEEL, { r: 0.01, seg, both: true }); }
    P.box([0.1, 0.05, 0.5], [0, hullAt(4.7).rail + 0.03, 4.72], MAT.STEEL, { r: 0.012, seg: Math.min(seg, 1) });
    P.tube([[0, hullAt(4.7).rail + 0.075, 4.45], [0, hullAt(4.7).rail + 0.07, 4.95], [0, hullAt(4.7).rail - 0.12, 5.06]], 0.018, MAT.STEEL, { sides: 7 });
    for (const s of [-1, 1]) P.box([0.13, 0.02, 0.2], [s * 0.07, hullAt(4.7).rail - 0.16, 5.02], MAT.STEEL, { r: 0.008, seg: Math.min(seg, 1), rot: [1.1, s * 0.5, 0] });
    // záchranný kruh na boku kormidelny a vlajka na zádi
    const ring = new THREE.TorusGeometry(0.25, 0.05, fine ? 12 : 6, fine ? 36 : 16); ring.rotateY(Math.PI / 2); ring.translate(1.22, 1.16, -1.72); P.add(ring, MAT.SIGNAL_RED);
    for (let i = 0; i < 4; i++) { const a = Math.PI / 4 + i * Math.PI / 2, band = new THREE.TorusGeometry(0.25, 0.0525, fine ? 12 : 6, 4, 0.34); band.rotateZ(a - 0.17); band.rotateY(Math.PI / 2); band.translate(1.22, 1.16, -1.72); P.add(band, MAT.LAK_WHITE); }
    P.tube([[-1.15, 0.86, -3.92], [-1.15, 1.3, -4], [-1.15, 1.72, -4.08]], 0.012, MAT.WOOD, { sides: 7 });
    P.box([0.008, 0.13, 0.42], [-1.15, 1.62, -4.29], MAT.LAK_WHITE, { seg: 0 }); P.box([0.008, 0.13, 0.42], [-1.15, 1.49, -4.29], MAT.LAK_RED, { seg: 0 });
    const wedge = new THREE.BufferGeometry(); wedge.setAttribute('position', new THREE.Float32BufferAttribute([-1.144, 1.685, -4.08, -1.144, 1.425, -4.08, -1.144, 1.555, -4.29, -1.156, 1.685, -4.08, -1.156, 1.555, -4.29, -1.156, 1.425, -4.08], 3)); wedge.setIndex([0, 1, 2, 3, 4, 5]); wedge.computeVertexNormals(); P.add(wedge, MAT.LAK_BLUE);
  }

  // ---------- přívěsný motor ----------
  P.box([0.3, 0.42, 0.14], [0, 0.72, STERN - 0.08], MAT.LAK_DARK, { r: 0.03, seg });
  P.box([0.42, 0.5, 0.62], [0, 1.12, STERN - 0.36], MAT.LAK_DARK, { r: 0.13, seg: fine ? 5 : seg, rot: [0.08, 0, 0] });
  if (!bare) { P.box([0.426, 0.045, 0.5], [0, 1.03, STERN - 0.36], MAT.LAK_SILVER, { r: 0.02, seg, rot: [0.08, 0, 0] }); P.box([0.36, 0.1, 0.5], [0, 0.85, STERN - 0.35], MAT.PLASTIC, { r: 0.04, seg }); }
  P.box([0.13, 1.0, 0.26], [0, 0.35, STERN - 0.36], MAT.LAK_DARK, { r: 0.05, seg });
  P.box([0.3, 0.02, 0.42], [0, -0.12, STERN - 0.4], MAT.LAK_DARK, { r: 0.008, seg: Math.min(seg, 1) });

  // ---------- vnitřek ----------
  P.inner = P.steer.inner = true;
  const [hx, hy, hz] = HELM.hub;
  if (!bare) {
    // deska pod čelním sklem přes celou šířku a svislý předek s dvířky do příďové kajuty
    const y = hy - 0.12, z0 = hz + 0.14, z1 = SCREEN_Z + 0.08;
    sweep(P, [[z1, low - 0.05], [z1 - 0.2, low - 0.01], [z0 + 0.3, y + 0.05], [z0 + 0.1, y + 0.045], [z0 + 0.02, y], [z0, y - 0.07]], 1.12, MAT.LAK_WHITE, { steps: fine ? 20 : 8 });
    P.box([2.24, y - DECK_Y, 0.05], [0, (y + DECK_Y) / 2 - 0.05, z0 + 0.06], MAT.LAK_CREAM, { r: 0.01, seg: Math.min(seg, 1) });
    P.box([0.52, 0.68, 0.03], [0.35, DECK_Y + 0.37, z0 + 0.03], MAT.WOOD, { r: 0.012, seg: Math.min(seg, 2) });
    if (fine) {
      P.box([0.02, 0.09, 0.03], [0.14, DECK_Y + 0.42, z0 + 0.005], MAT.CHROME, { r: 0.008 });
      for (let i = -2; i <= 2; i++) P.box([0.34, 0.012, 0.012], [0.35, DECK_Y + 0.52 + i * 0.035, z0 + 0.012], MAT.GAP, { seg: 0 });
      // přístroje v tmavém štítu, mapový displej, spínače, kompas a vysílačka
      P.box([0.62, 0.2, 0.05], [hx + 0.02, y + 0.12, z0 + 0.145], MAT.TRIM_DARK, { r: 0.024, rot: [0.5, 0, 0], seg: 3 });
      panel(P, 0.36, 0.12, [hx, y + 0.128, z0 + 0.117], 0.5, MAT.GAUGE);
      P.box([0.34, 0.215, 0.02], [-0.02, y + 0.14, z0 + 0.13], MAT.GLOSS, { r: 0.009, rot: [0.3, 0, 0], seg: 2 });
      panel(P, 0.31, 0.18, [-0.02, y + 0.138, z0 + 0.118], 0.3, MAT.SCREEN);
      for (let i = 0; i < 6; i++) P.box([0.032, 0.022, 0.012], [hx + 0.125 - i * 0.05, y - 0.028, z0 - 0.002], MAT.BACKLIT, { r: 0.004, seg: 1 });
      const bowl = new THREE.SphereGeometry(0.05, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2); bowl.translate(hx, y + 0.245, z0 + 0.25); P.add(bowl, MAT.GLOSS);
      P.box([0.13, 0.03, 0.13], [hx, y + 0.235, z0 + 0.25], MAT.TRIM_DARK, { r: 0.012, seg: 2 });
      P.box([0.19, 0.07, 0.05], [0.55, y + 0.085, z0 + 0.13], MAT.PLASTIC, { r: 0.012, seg: 2 });
      P.box([0.05, 0.1, 0.035], [0.72, y + 0.09, z0 + 0.12], MAT.PLASTIC, { r: 0.014, seg: 3 });
      P.tube([[0.7, y + 0.05, z0 + 0.1], [0.66, y - 0.05, z0 - 0.02], [0.58, y - 0.04, z0 - 0.02], [0.56, y + 0.05, z0 + 0.1]], 0.004, MAT.PLASTIC, { sides: 5, steps: 18 });
      P.tube([[hx + 0.35, y - 0.02, z0 - 0.01], [hx + 0.5, y + 0.02, z0 - 0.05], [hx + 1.05, y + 0.02, z0 - 0.05], [hx + 1.2, y - 0.02, z0 - 0.01]], 0.012, MAT.STEEL, { sides: 8, steps: 24 }); // madlo
      steeringWheel(P, HELM.hub, HELM.tilt, HELM.scale);
      P.tube([[hx, hy - 0.01, hz + 0.02], [hx, hy - 0.05, hz + 0.09], [hx, hy - 0.09, hz + 0.16]], 0.035, MAT.TRIM_DARK, { sides: 12 });
      // skříňka plynové páky na boku; páka samotná je zvlášť
      const [tx, ty, tz] = THROTTLE.at;
      P.box([0.09, 0.16, 0.22], [tx - 0.02, ty - 0.05, tz], MAT.TRIM_DARK, { r: 0.03, seg: 3 });
      P.box([0.1, ty - 0.1 - DECK_Y, 0.16], [tx - 0.04, (ty - 0.1 + DECK_Y) / 2, tz + 0.05], MAT.LAK_CREAM, { r: 0.02, seg: 2 });
    } else {
      P.box([0.6, 0.18, 0.05], [hx, y + 0.12, z0 + 0.14], MAT.TRIM_DARK, { r: 0.02, seg, rot: [0.5, 0, 0] });
      const w = new THREE.TorusGeometry(0.175, 0.016, 4, 12); w.rotateX(HELM.tilt); w.translate(hx, hy, hz); P.add(w, MAT.TRIM_SOFT);
    }
    // sedadla na sloupcích, lavice do U na zádi, stolek
    for (const s of [-1, 1]) {
      const x = s * HELM_SEAT[0] * -1, z = HELM_SEAT[2] - 0.02, y = HELM_SEAT[1] - 0.02;
      if (fine) carSeat(P, x, y, z, 0.5);
      else { P.box([0.48, 0.13, 0.48], [x, y, z + 0.03], MAT.SEAT, { r: 0.05, seg }); P.box([0.48, 0.6, 0.12], [x, y + 0.34, z - 0.27], MAT.SEAT, { r: 0.05, seg, rot: [-0.2, 0, 0] }); }
      const post = new THREE.CylinderGeometry(0.045, 0.045, y - DECK_Y, sides * 2); post.translate(x, (y + DECK_Y) / 2, z); P.add(post, MAT.CHROME);
      const plate = new THREE.CylinderGeometry(0.15, 0.16, 0.02, sides * 2); plate.translate(x, DECK_Y + 0.012, z); P.add(plate, MAT.CHROME);
    }
    const bench = (size: V3, c: V3, mat: MatId, r = 0.05) => P.box(size, c, mat, { r, seg });
    bench([2.0, 0.34, 0.58], [0, DECK_Y + 0.17, -3.42], MAT.LAK_CREAM, 0.02);
    for (const s of [-1, 1]) {
      bench([0.98, 0.11, 0.56], [s * 0.5, DECK_Y + 0.4, -3.4], MAT.LEATHER); bench([0.98, 0.36, 0.1], [s * 0.5, DECK_Y + 0.62, -3.7], MAT.LEATHER);
      bench([0.44, 0.34, 0.9], [s * 0.88, DECK_Y + 0.17, -2.68], MAT.LAK_CREAM, 0.02); bench([0.42, 0.11, 0.92], [s * 0.88, DECK_Y + 0.4, -2.66], MAT.LEATHER);
    }
    P.box([0.62, 0.03, 0.62], [0, DECK_Y + 0.62, -2.55], MAT.WOOD, { r: 0.012, seg });
    const leg = new THREE.CylinderGeometry(0.035, 0.035, 0.6, sides * 2); leg.translate(0, DECK_Y + 0.31, -2.55); P.add(leg, MAT.CHROME);
  } else P.box([2.0, 0.6, 0.5], [0, 0.7, SCREEN_Z - 0.4], MAT.LAK_CREAM, { seg: 0 });

  let lever: THREE.BufferGeometry | undefined;
  if (fine) {
    const L = new Parts(); L.inner = true;
    L.tube([[0.045, 0, 0], [0.045, 0.09, 0.005], [0.03, 0.17, 0.01]], 0.011, MAT.CHROME, { sides: 9 });
    L.box([0.1, 0.036, 0.04], [0.01, 0.185, 0.012], MAT.LEATHER, { r: 0.017, seg: 4 });
    lever = L.solid.build();
  }
  P.inner = P.steer.inner = false;
  return { body: P.solid.build(), glass: P.glass.build(), ...(fine ? { steering: P.steer.solid.build(), lever } : {}) };
}
