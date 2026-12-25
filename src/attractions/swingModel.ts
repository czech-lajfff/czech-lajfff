// Řetízkový kolotoč Matějské pouti: prkenné pódium s ohradou, sloup s malovanými poli a zrcadly, otáčivá koruna
// s volánem a sedačky na čtyřech řetízcích. Vlastní obecný model. Osa v počátku, y = 0 na zemi, vše v metrech.
import * as THREE from 'three';
import { Carver, FINISH, type V3 } from './carver';

export type SwingDetail = 1 | 2;
export const SWING = {
  seats: 20,
  /** závěs řetízků: poloměr a výška; délka od závěsu k sedáku */
  hangR: 6.3, hangY: 6.95, chain: 6.02,
  floorR: 7.3, floorY: 0.32, mastR: 0.95, rimR: 6.85, rimY: 7.1, crownY: 7.85, topY: 9.8,
  /** ohrada kolem letových drah a mezera pro vchod (rad) */
  fenceR: 10.25, gate: 0.13,
} as const;

const TAU = Math.PI * 2, WEDGES = 20;
const GOLD = '#d9a93f', CREAM = '#f4ead0', RED = '#b3242e', BLUE = '#2f5597', NIGHT = '#27406f', STEEL = '#c9ced3';
const WOOD = ['#8a5a34', '#7c4f2c', '#96673e'];
const polar = (r: number, a: number, y: number): V3 => [Math.cos(a) * r, y, -Math.sin(a) * r];
const vec = (p: V3) => new THREE.Vector3(...p);

function bulb(c: Carver, at: V3, i: number, detail: SwingDetail): void {
  const r = 0.05, finish = FINISH.bulb + (i % 3) * 0.25;
  if (detail === 2) c.ball(at, [r, r, r], '#ffdf9a', finish, 7, 5);
  else c.solid(new THREE.OctahedronGeometry(r * 1.15), new THREE.Matrix4().setPosition(...at), '#ffdf9a', finish);
}

/** výchylka sedačky od svislice (rad) při ustálené rychlosti `speed` (rad/s): tan θ = ω²·r/g */
export function swingAngle(speed: number): number {
  let a = 0;
  for (let i = 0; i < 24; i++) a = (a + Math.atan((speed * speed * (SWING.hangR + SWING.chain * Math.sin(a))) / 9.81)) / 2;
  return a;
}

/** pevná část: pódium, sloup a ohrada s vchodem ve směru `gateAt` (rad) */
export function swingBase(detail: SwingDetail, gateAt: number): THREE.BufferGeometry {
  const c = new Carver(), fine = detail === 2, k = SWING, gold = FINISH.gold, lacquer = FINISH.lacquer;
  const planks = fine ? 80 : 40, pa = TAU / planks, gap = fine ? 0.006 : 0;
  for (let i = 0; i < planks; i++) {
    const a = i * pa, rows: [number, number][] = fine ? [[0.9, 4.2], [4.212, k.floorR]] : [[0.9, k.floorR]];
    rows.forEach(([r0, r1], row) => c.mesh([polar(r0, a + gap / r0, k.floorY), polar(r1, a + gap / r1, k.floorY), polar(r1, a + pa - gap / r1, k.floorY), polar(r0, a + pa - gap / r0, k.floorY)].map(vec), [0, 1, 2, 0, 2, 3], WOOD[(i * 7 + row * 2) % 3], FINISH.matte));
  }
  if (fine) c.patch(40, 1, (u, w) => polar(w ? 0.9 : k.floorR, u * TAU, k.floorY - 0.012), '#2a1a10', FINISH.matte);
  const round = fine ? 72 : 40;
  c.patch(round, 1, (u, w) => polar(k.floorR, u * TAU, w ? k.floorY + 0.004 : k.floorY - 0.05), GOLD, gold);
  c.patch(round, 1, (u, w) => polar(k.floorR - 0.015, u * TAU, w ? k.floorY - 0.045 : -0.45), RED, lacquer);
  // sloup: deset polí, dole širší sokl
  const sides = 10, sa = TAU / sides;
  for (let i = 0; i < sides; i++) {
    const a = (i + 0.5) * sa;
    const plate = (r: number, w: number, y0: number, y1: number, paint: string, finish: number) => {
      const at = (y: number, s: number): V3 => { const p = polar(r, a, y); return [p[0] - Math.sin(a) * s * w / 2, y, p[2] - Math.cos(a) * s * w / 2]; };
      c.mesh([at(y0, -1), at(y0, 1), at(y1, 1), at(y1, -1)].map(vec), [0, 1, 2, 0, 2, 3], paint, finish);
    };
    const full = (r: number) => 2 * r * Math.tan(sa / 2);
    plate(1.35, full(1.35), k.floorY, 1.25, i % 2 ? RED : BLUE, lacquer);
    c.mesh([polar(1.35 / Math.cos(sa / 2), i * sa, 1.25), polar(1.35 / Math.cos(sa / 2), (i + 1) * sa, 1.25), polar(k.mastR, (i + 1) * sa, 1.42), polar(k.mastR, i * sa, 1.42)].map(vec), [0, 1, 2, 0, 2, 3], GOLD, gold);
    plate(k.mastR, full(k.mastR), 1.3, 6.4, i % 2 ? CREAM : BLUE, lacquer);
    for (const [y0, y1] of [[1.65, 3.6], [3.95, 5.9]] as const) {
      if (i % 2) plate(k.mastR + 0.015, 0.36, y0, y1, '#c4d2da', FINISH.mirror);
      else plate(k.mastR + 0.015, 0.36, y0, y1, CREAM, lacquer);
      const mid = (y0 + y1) / 2;
      if (i % 2 === 0) {
        // malovaný kosočtverec s terčem
        const at = (r: number, s: number, y: number): V3 => { const p = polar(k.mastR + r, a, y); return [p[0] - Math.sin(a) * s, y, p[2] - Math.cos(a) * s]; };
        c.mesh([at(0.03, 0, mid - 0.75), at(0.03, 0.15, mid), at(0.03, 0, mid + 0.75), at(0.03, -0.15, mid)].map(vec), [0, 1, 2, 0, 2, 3], RED, lacquer);
        c.ball(at(0.035, 0, mid), [0.075, 0.075, 0.075], GOLD, gold, fine ? 12 : 6, fine ? 8 : 4);
      }
      if (fine) { const p = (s: number, y: number): V3 => { const q = polar(k.mastR + 0.03, a, y); return [q[0] - Math.sin(a) * s, y, q[2] - Math.cos(a) * s]; }; c.wire([p(-0.18, y0), p(0.18, y0), p(0.18, y1), p(-0.18, y1), p(-0.18, y0)], 0.014, { sides: 5, paint: GOLD, finish: gold }); }
    }
    const corner = polar(k.mastR / Math.cos(sa / 2) + 0.01, i * sa, 0);
    c.box([corner[0], 3.85, corner[2]], [0.06, 5.1, 0.06], GOLD, gold, i * sa);
    for (let j = 0; j < (fine ? 14 : 7); j++) bulb(c, [corner[0] * 1.05, 1.7 + j * (4.4 / (fine ? 13 : 6)), corner[2] * 1.05], i + j, detail);
  }
  // ohrada: sloupky, madlo a střední trubka, ve vchodu mezera se dvěma vyššími sloupky
  const posts = fine ? 44 : 30, span = TAU - 2 * k.gate, at = (i: number) => gateAt + k.gate + (i / posts) * span;
  for (let i = 0; i <= posts; i++) {
    const end = i === 0 || i === posts, h = end ? 1.35 : 1.05;
    c.wire([polar(k.fenceR, at(i), -0.4), polar(k.fenceR, at(i), h)], end ? 0.045 : 0.026, { sides: fine ? 7 : 3, paint: end ? RED : BLUE, finish: lacquer });
    if (end || fine) c.ball(polar(k.fenceR, at(i), h + 0.03), end ? [0.08, 0.08, 0.08] : [0.04, 0.04, 0.04], GOLD, gold, fine ? 9 : 6, fine ? 7 : 4);
    if (i === posts) break;
    for (const y of [0.55, 1.0]) c.wire([polar(k.fenceR, at(i), y), polar(k.fenceR, at(i + 1), y)], y > 0.9 ? 0.028 : 0.018, { sides: fine ? 7 : 3, paint: y > 0.9 ? GOLD : BLUE, finish: y > 0.9 ? gold : lacquer });
  }
  return c.build();
}

/** otáčivá koruna se závěsnými rameny */
export function swingCrown(detail: SwingDetail): THREE.BufferGeometry {
  const c = new Carver(), fine = detail === 2, k = SWING, step = TAU / WEDGES, gold = FINISH.gold, lacquer = FINISH.lacquer;
  c.solid(new THREE.CylinderGeometry(1.25, 1.05, 0.8, fine ? 30 : 12), new THREE.Matrix4().setPosition(0, 6.75, 0), RED, lacquer);
  c.patch(fine ? 30 : 12, 1, (u, w) => polar(1.27, u * TAU, w ? 7.05 : 6.95), GOLD, gold);
  for (let i = 0; i < WEDGES; i++) {
    const a0 = i * step, a = a0 + step / 2, half = k.rimR * Math.tan(step / 2), seg = fine ? 4 : 1;
    const dir = (r: number, along: number, y: number): V3 => { const p = polar(r, a, y); return [p[0] - Math.sin(a) * along, y, p[2] - Math.cos(a) * along]; };
    const flat = (pts: V3[], paint: string, finish: number) => { const t: number[] = []; for (let j = 1; j + 1 < pts.length; j++) t.push(0, j, j + 1); c.mesh(pts.map(vec), t, paint, finish); };
    const roof: [number, number][] = [[k.rimR + 0.05, k.crownY], [4.4, 8.45], [2, 9.15], [0.3, k.topY]];
    c.patch(seg, 3, (u, w) => { const [r, y] = roof[Math.round(w * 3)]; return polar(r, a0 + u * step, y - (fine ? 0.04 * Math.sin(Math.PI * u) * Math.min(1, r / 5) : 0)); }, i % 2 ? CREAM : BLUE, FINISH.matte);
    if (fine) c.wire(roof.map(([r, y]) => polar(r, a0, y + 0.012)), 0.018, { sides: 5, paint: GOLD, finish: gold });
    // podhled, obruba s medailony, lišty
    c.patch(1, 1, (u, w) => polar(w ? k.rimR : 1.2, a0 + u * step, w ? k.rimY + 0.06 : 7.15), i % 2 ? '#f1e3c0' : '#d9b98a', FINISH.matte);
    flat([dir(k.rimR, -half, k.rimY), dir(k.rimR, half, k.rimY), dir(k.rimR, half, k.crownY), dir(k.rimR, -half, k.crownY)], i % 2 ? CREAM : RED, lacquer);
    for (const y of [k.rimY, k.crownY]) c.box(dir(k.rimR + 0.02, 0, y), [half * 2 + 0.02, 0.07, 0.09], GOLD, gold, a + Math.PI / 2);
    const n = fine ? 20 : 8, mid = (k.rimY + k.crownY) / 2, oval = Array.from({ length: n }, (_, j) => { const b = (j / n) * TAU; return dir(k.rimR + 0.02, Math.cos(b) * 0.55, mid + Math.sin(b) * 0.23); });
    flat(oval, i % 2 ? [NIGHT, RED][((i - 1) / 2) % 2] : '#c4d2da', i % 2 ? lacquer : FINISH.mirror);
    if (fine) {
      c.wire([...oval, oval[0]], 0.02, { sides: 5, paint: GOLD, finish: gold });
      for (const d of [-1, 1]) c.wire([dir(k.rimR + 0.03, d * 0.64, mid - 0.08), dir(k.rimR + 0.03, d * 0.84, mid + 0.14), dir(k.rimR + 0.03, d * 0.94, mid - 0.04), dir(k.rimR + 0.03, d * 0.84, mid - 0.14)], 0.015, { sub: 4, sides: 5, paint: GOLD, finish: gold });
    }
    // volán
    const cuts = fine ? 12 : 5;
    for (let h = 0; h < 2; h++) {
      const w0 = a0 + (h * step) / 2, drop = (u: number) => k.rimY - 0.12 - 0.14 * Math.sin(Math.PI * u);
      c.patch(cuts, 1, (u, w) => polar(k.rimR + 0.05, w0 + (u * step) / 2, w ? k.rimY - 0.02 : drop(u)), h ? CREAM : BLUE, FINISH.matte, true);
    }
    const rim = fine ? 5 : 3;
    for (let j = 0; j < rim; j++) { bulb(c, polar(k.rimR + 0.12, a0 + ((j + 0.5) / rim) * step, k.rimY), i * rim + j, detail); if (fine) bulb(c, polar(k.rimR + 0.12, a0 + ((j + 0.5) / rim) * step, k.crownY), i * rim + j, detail); }
    // závěsné rameno nad sedačkou se žárovkami
    const arm = (i / k.seats) * TAU, len = k.hangR + 0.25 - 1.1, m = polar(1.1 + len / 2, arm, k.hangY + 0.08);
    c.solid(new THREE.BoxGeometry(len, 0.14, 0.1), new THREE.Matrix4().makeRotationY(arm).setPosition(...m), RED, lacquer);
    for (let j = 0; j < (fine ? 7 : 3); j++) bulb(c, polar(1.8 + j * (3.9 / (fine ? 6 : 2)), arm, k.hangY - 0.04), i + j, detail);
    c.box(polar(k.hangR, arm, k.hangY + 0.02), [0.62, 0.06, 0.5], STEEL, gold, arm);
  }
  c.solid(new THREE.ConeGeometry(0.36, 0.5, fine ? 16 : 8), new THREE.Matrix4().setPosition(0, k.topY + 0.12, 0), GOLD, gold);
  c.ball([0, k.topY + 0.48, 0], [0.18, 0.18, 0.18], GOLD, gold, fine ? 14 : 8, fine ? 10 : 6);
  return c.build();
}

/** sedačka se čtyřmi řetízky, opěradlem, područkami a bezpečnostní tyčí; počátek v závěsu, +z po směru jízdy */
export function swingSeat(detail: SwingDetail): THREE.BufferGeometry {
  const c = new Carver(), fine = detail === 2, y = -SWING.chain, gold = FINISH.gold, lacquer = FINISH.lacquer;
  for (const s of [-1, 1]) for (const f of [-1, 1]) {
    const top: V3 = [s * 0.24, 0, f * 0.2], arm: V3 = [s * 0.3, y + 0.3, f * 0.2], pan: V3 = [s * 0.27, y - 0.02, f * 0.19];
    c.wire([top, arm, pan], fine ? 0.006 : 0.011, { sides: 3, paint: STEEL, finish: gold, open: true });
    if (!fine) continue;
    // články střídavě napříč
    const n = 74, a = vec(top), b = vec(arm);
    for (let i = 0; i < n; i++) c.solid(new THREE.OctahedronGeometry(1), new THREE.Matrix4().makeScale(i % 2 ? 0.019 : 0.008, 0.044, i % 2 ? 0.008 : 0.019).setPosition(a.clone().lerp(b, (i + 0.5) / n)), STEEL, gold);
  }
  // prohnutý sedák a opěradlo
  const n = fine ? 10 : 2;
  const shell: [number, number][] = fine ? [[0.23, -0.035], [0.2, -0.005], [0, -0.012], [-0.17, 0], [-0.215, 0.06], [-0.235, 0.24], [-0.25, 0.42], [-0.265, 0.47]] : [[0.23, -0.02], [-0.18, 0], [-0.26, 0.47]];
  const at = (u: number, w: number, d: number): V3 => { const [z, h] = shell[Math.round(w * (shell.length - 1))], x = (u - 0.5) * 0.54; return [x, y + h + d + (fine ? 0.02 * (2 * u - 1) ** 2 : 0), z - (d ? 0.018 : 0)]; };
  c.patch(n, shell.length - 1, (u, w) => at(u, w, 0), RED, lacquer);
  c.patch(n, shell.length - 1, (u, w) => at(1 - u, w, -0.022), '#7d1820', lacquer);
  for (const s of [-1, 1]) c.wire([[s * 0.3, y + 0.24, -0.23], [s * 0.3, y + 0.24, 0.28]], 0.017, { sides: fine ? 7 : 3, paint: GOLD, finish: gold });
  // tyč přes klín, kterou jezdec drží, a pásek k sedáku
  c.wire([[-0.3, y + 0.3, 0.28], [-0.24, y + 0.36, 0.3], [0.24, y + 0.36, 0.3], [0.3, y + 0.3, 0.28]], 0.016, { sides: fine ? 8 : 3, sub: fine ? 3 : 1, paint: STEEL, finish: gold });
  c.wire([[0, y + 0.35, 0.3], [0, y + 0.12, 0.27], [0, y - 0.01, 0.2]], 0.01, { sides: fine ? 5 : 3, paint: '#3a2a1c', finish: lacquer });
  return c.build();
}
