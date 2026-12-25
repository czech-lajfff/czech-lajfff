// Ruské kolo Matějské pouti: příhradové nohy, dvojitý věnec se dvěma řadami paprsků, kulaté otevřené gondoly pod
// slunečníkem a nástupiště. Vlastní obecný model. Osa kola je v (0, HUB_Y, 0) podél z, y = 0 na zemi, vše v metrech.
import * as THREE from 'three';
import { Carver, FINISH, type V3 } from './carver';

export type WheelDetail = 1 | 2;
/** gondola má navíc podobu 0 pro pohled zdálky */
export type GondolaDetail = 0 | WheelDetail;
export const WHEEL = { r: 16, hubY: 19, half: 1.55, inner: 13.2, deckY: 0.85, deckX: 5.4, deckZ: 2.9, gondolas: 16 } as const;
/** gondola pod závěsem: podlaha, okraj vany, sedák (m) */
export const GONDOLA = { floor: -1.98, rim: -1.12, seat: -1.52, r: 0.98 } as const;

const GOLD = '#d9a93f', WHITE = '#eceae4', RED = '#b3242e', CREAM = '#f4ead0', STEEL = '#c9ced3';
export const GONDOLA_COLORS = ['#b3242e', '#1f6f78', '#d08a1f', '#27406f'] as const;

function bulb(c: Carver, at: V3, i: number, detail: WheelDetail, color = '#ffdf9a'): void {
  const r = 0.085, finish = FINISH.bulb + (i % 3) * 0.25;
  if (detail === 2) c.ball(at, [r, r, r], color, finish, 6, 4);
  else c.gem(at, r * 1.15, color, finish);
}

/** příhradový nosník čtvercového průřezu: čtyři pásnice a zalomená výplň */
function truss(c: Carver, a: V3, b: V3, wa: number, wb: number, bays: number, r: number, detail: WheelDetail, paint: string): void {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), t = B.clone().sub(A).normalize();
  const u = new THREE.Vector3(0, 0, 1).addScaledVector(t, -t.z).normalize(), w = new THREE.Vector3().crossVectors(t, u);
  const at = (k: number, i: number): V3 => {
    const s = (wa + (wb - wa) * k) / 2, [p, q] = [[1, 1], [1, -1], [-1, -1], [-1, 1]][i % 4];
    return A.clone().lerp(B, k).addScaledVector(u, p * s).addScaledVector(w, q * s).toArray() as unknown as V3;
  };
  const sides = detail === 2 ? 7 : 3;
  for (let i = 0; i < 4; i++) {
    c.wire([at(0, i), at(1, i)], r, { sides, paint, finish: FINISH.lacquer });
    for (let k = 0; k < bays; k++) c.wire(k % 2 ? [at(k / bays, i), at((k + 1) / bays, i + 1)] : [at(k / bays, i + 1), at((k + 1) / bays, i)], r * 0.55, { sides: detail === 2 ? 5 : 3, paint, finish: FINISH.lacquer, open: true });
  }
}

/** nohy, nástupiště se schody a zábradlím, budka obsluhy */
export function wheelStand(detail: WheelDetail): THREE.BufferGeometry {
  const c = new Carver(), fine = detail === 2, k = WHEEL, gold = FINISH.gold, lacquer = FINISH.lacquer;
  for (const s of [-1, 1]) {
    const top: V3 = [0, k.hubY, s * 2.35];
    for (const x of [-1, 1]) {
      truss(c, [x * 7.4, -0.3, s * 3.1], [x * 0.55, k.hubY - 0.6, s * 2.35], 0.75, 0.42, fine ? 18 : 9, 0.075, detail, WHITE);
      c.box([x * 7.4, 0.1, s * 3.1], [1.3, 0.3, 1.0], '#6d747a');
    }
    truss(c, [-4.95, 6.4, s * 2.86], [4.95, 6.4, s * 2.86], 0.42, 0.42, fine ? 12 : 6, 0.05, detail, WHITE);
    // ložisko a hvězda na čele osy
    c.solid(new THREE.CylinderGeometry(0.75, 0.75, 0.5, fine ? 24 : 10), new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(...top), RED, lacquer);
    const n = 24, star: THREE.Vector3[] = [new THREE.Vector3(0, k.hubY, s * 2.72)], tris: number[] = [];
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2, r = i % 2 ? 0.55 : 1.15; star.push(new THREE.Vector3(Math.sin(a) * r, k.hubY + Math.cos(a) * r, s * 2.62)); }
    for (let i = 1; i <= n; i++) { const j = 1 + (i % n); if (s > 0) tris.push(0, j, i); else tris.push(0, i, j); }
    c.mesh(star, tris, GOLD, gold, true);
  }
  c.solid(new THREE.CylinderGeometry(0.24, 0.24, 5.0, fine ? 16 : 8), new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(0, k.hubY, 0), STEEL, gold);

  // nástupiště: prkna, malovaný sokl, schody na obou koncích
  const planks = fine ? 36 : 12, w = (2 * k.deckX) / planks;
  for (let i = 0; i < planks; i++) c.box([-k.deckX + (i + 0.5) * w, k.deckY - 0.04, 0], [w - (fine ? 0.012 : 0), 0.08, 2 * k.deckZ], ['#8a5a34', '#7c4f2c', '#96673e'][(i * 5) % 3]);
  c.box([0, k.deckY / 2 - 0.25, 0], [2 * k.deckX - 0.08, k.deckY + 0.34, 2 * k.deckZ - 0.08], RED, lacquer);
  for (const s of [-1, 1]) {
    for (let i = 0; i < 9; i++) c.box([-k.deckX + (i + 0.5) * (2 * k.deckX / 9), k.deckY / 2 - 0.02, s * (k.deckZ - 0.03)], [0.86, 0.44, 0.03], i % 2 ? CREAM : '#1f6f78', lacquer);
    c.box([0, k.deckY - 0.04, s * k.deckZ], [2 * k.deckX, 0.1, 0.05], GOLD, gold);
    for (let i = 0; i < 3; i++) c.box([s * (k.deckX + 0.17 + i * 0.32), (k.deckY - 0.21 * (i + 1)) / 2 - 0.15, 0], [0.34, k.deckY - 0.21 * (i + 1) + 0.3, 2.4], i % 2 ? '#7c4f2c' : '#8a5a34');
    // zábradlí podél nástupiště, na koncích otevřené
    const posts = fine ? 12 : 6;
    for (let i = 0; i <= posts; i++) { const x = -k.deckX + 0.05 + (i / posts) * (2 * k.deckX - 0.1); c.wire([[x, k.deckY, s * (k.deckZ - 0.1)], [x, k.deckY + 1.05, s * (k.deckZ - 0.1)]], 0.025, { sides: fine ? 7 : 3, paint: GOLD, finish: gold }); if (fine) c.ball([x, k.deckY + 1.09, s * (k.deckZ - 0.1)], [0.045, 0.045, 0.045], GOLD, gold, 8, 6); }
    for (const y of [0.55, 1.03]) c.wire([[-k.deckX + 0.05, k.deckY + y, s * (k.deckZ - 0.1)], [k.deckX - 0.05, k.deckY + y, s * (k.deckZ - 0.1)]], 0.022, { sides: fine ? 7 : 3, paint: GOLD, finish: gold });
    for (let i = 0; i < 16; i++) bulb(c, [-k.deckX + (i + 0.5) * (k.deckX / 8), k.deckY + 0.02, s * (k.deckZ + 0.06)], i, detail);
  }
  // budka obsluhy s okny a pultem, za schody
  const bx = 8.9, bz = 0;
  c.box([bx, 0.4, bz], [1.7, 1.5, 1.7], RED, lacquer);
  c.box([bx, 1.62, bz], [1.6, 0.95, 1.6], '#3a4a55', FINISH.mirror);
  for (const [x, z] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) c.box([bx + x * 0.8, 1.35, bz + z * 0.8], [0.1, 2.0, 0.1], GOLD, gold);
  c.box([bx, 1.15, bz], [1.82, 0.07, 1.82], GOLD, gold);
  c.solid(new THREE.ConeGeometry(1.5, 0.7, 4, 1), new THREE.Matrix4().makeRotationY(Math.PI / 4).setPosition(bx, 2.7, bz), CREAM);
  c.box([bx, 2.3, bz], [2.05, 0.12, 2.05], RED, lacquer);
  return c.build();
}

/** otáčivá část bez gondol; počátek v ose kola */
export function wheelRotor(detail: WheelDetail): THREE.BufferGeometry {
  const c = new Carver(), fine = detail === 2, k = WHEEL, n = k.gondolas, gold = FINISH.gold, lacquer = FINISH.lacquer;
  const at = (r: number, a: number, z: number): V3 => [Math.sin(a) * r, Math.cos(a) * r, z];
  const hoop = (r: number, z: number, thick: number) => {
    const m = fine ? 128 : 48;
    // věnec jako uzavřená trubka hranatého až kulatého průřezu
    const s = fine ? 7 : 3;
    c.patch(m, s, (u, w) => { const a = u * Math.PI * 2, b = -w * Math.PI * 2 + Math.PI / 4; return at(r + Math.cos(b) * thick, a, z + Math.sin(b) * thick); }, WHITE, lacquer);
  };
  for (const s of [-1, 1]) {
    const z = s * k.half;
    hoop(k.r, z, 0.11); hoop(k.inner, z, 0.08);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, step = (Math.PI * 2) / n;
      if (fine) for (const d of [-1, 1]) c.wire([at(0.9, a + d * 0.12, z * 0.9), at(k.r, a + d * 0.006, z)], 0.045, { sides: 6, paint: WHITE, finish: lacquer });
      else c.wire([at(0.9, a, z * 0.9), at(k.r, a, z)], 0.075, { sides: 3, paint: WHITE, finish: lacquer });
      // výplň mezi věnci
      for (const [p, q] of fine ? [[0, 0.25], [0.5, 0.25], [0.5, 0.75], [1, 0.75]] : [[0, 0.5], [1, 0.5]]) c.wire([at(k.inner, a + p * step, z), at(k.r, a + q * step, z)], 0.035, { sides: fine ? 5 : 3, paint: WHITE, finish: lacquer });
      // girlandy po paprscích a na věnci
      const lamps = fine ? 14 : 7;
      for (let j = 0; j < lamps; j++) bulb(c, at(2 + (j / (lamps - 1)) * (k.inner - 2.6), a, z * (0.9 + 0.1 * j / lamps) + s * 0.12), j, detail, ['#ffdf9a', '#ff8f7a', '#9fd6ff', '#b8f0a8'][i % 4]);
      const rim = fine ? 8 : 6;
      for (let j = 0; j < rim; j++) bulb(c, at(k.r, a + ((j + 0.5) / rim) * step, z + s * 0.14), i * rim + j, detail);
    }
    // malované kolo kolem náboje
    const petals = 16, pts: THREE.Vector3[] = [], disc = (r: number, a: number) => new THREE.Vector3(...at(r, a, z * 0.9 + s * 0.06));
    for (let i = 0; i < petals; i++) {
      pts.length = 0;
      const a0 = (i / petals) * Math.PI * 2, a1 = ((i + 1) / petals) * Math.PI * 2;
      pts.push(disc(0.4, a0), disc(2, a0), disc(2.25, (a0 + a1) / 2), disc(2, a1), disc(0.4, a1));
      const front = s < 0 ? [0, 1, 2, 0, 2, 3, 0, 3, 4] : [0, 2, 1, 0, 3, 2, 0, 4, 3], back = front.map((_, j) => front[j - (j % 3) + [0, 2, 1][j % 3]]);
      const paint = i % 2 ? CREAM : RED;
      c.mesh([...pts], front, paint, lacquer); c.mesh([...pts], back, paint, lacquer);
    }
    if (fine) for (let i = 0; i < 24; i++) bulb(c, at(1.7, (i / 24) * Math.PI * 2, z * 0.9 + s * 0.14), i, detail);
  }
  // spojky mezi věnci a hřídele gondol
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, h = a + Math.PI / n;
    c.wire([at(k.r, a, -k.half), at(k.r, a, k.half)], 0.06, { sides: fine ? 8 : 4, paint: STEEL, finish: gold });
    c.wire([at(k.inner, h, -k.half), at(k.inner, h, k.half)], 0.045, { sides: fine ? 6 : 3, paint: WHITE, finish: lacquer });
  }
  c.solid(new THREE.CylinderGeometry(0.95, 0.95, 2 * k.half * 0.9, fine ? 24 : 12), new THREE.Matrix4().makeRotationX(Math.PI / 2), RED, lacquer);
  return c.build();
}

/** gondola zdálky: vana, slunečník a závěs ve stejných rozměrech a barvách, bez výbavy */
function farGondola(color: string): THREE.BufferGeometry {
  const c = new Carver(), g = GONDOLA, sides = 6, wedges = 10;
  const polar = (r: number, a: number, y: number): V3 => [Math.cos(a) * r, y, -Math.sin(a) * r];
  const wall = [[0.02, g.floor - 0.05], [0.72, g.floor - 0.03], [g.r, g.rim]] as const, inside = [[g.r - 0.04, g.rim], [0.7, g.seat], [0.02, g.seat]] as const;
  c.patch(sides, 2, (u, w) => { const [r, y] = wall[Math.round(w * 2)]; return polar(r, u * Math.PI * 2, y); }, color, FINISH.lacquer);
  c.patch(sides, 2, (u, w) => { const [r, y] = inside[Math.round(w * 2)]; return polar(r, u * Math.PI * 2, y); }, CREAM, FINISH.matte);
  for (let i = 0; i < wedges; i++) {
    const p = i % 2 ? CREAM : color, step = (Math.PI * 2) / wedges;
    c.patch(1, 1, (u, w) => polar(w ? 0.03 : 1.18, (i + u) * step, w ? 0.34 : -0.2), p, FINISH.matte);
    c.patch(1, 1, (u, w) => polar(w ? 1.18 : 0.03, (i + u) * step, w ? -0.21 : 0.31), p, FINISH.matte);
    c.patch(1, 1, (u, w) => polar(1.18, (i + u) * step, w ? -0.2 : -0.32), p, FINISH.matte, true);
  }
  c.wire([[0, g.floor, 0], [0, 0.05, 0]], 0.04, { sides: 3, paint: GOLD, finish: FINISH.gold });
  for (const s of [-1, 1]) c.wire([[0, 0, s * 0.06], [0, 0, s * 1.5]], 0.075, { sides: 3, paint: STEEL, finish: FINISH.gold });
  return c.build();
}

/** kulatá gondola pod slunečníkem; počátek v závěsu, dvířka na +x */
export function gondolaGeometry(color: string, detail: GondolaDetail): THREE.BufferGeometry {
  if (detail === 0) return farGondola(color);
  const c = new Carver(), fine = detail === 2, g = GONDOLA, n = fine ? 32 : 10, gold = FINISH.gold, lacquer = FINISH.lacquer;
  const polar = (r: number, a: number, y: number): V3 => [Math.cos(a) * r, y, -Math.sin(a) * r];
  // vana: vydutý plášť, uvnitř světlý, okraj z trubky
  const wall: [number, number][] = fine ? [[0.55, g.floor - 0.06], [0.78, g.floor - 0.02], [0.93, g.floor + 0.2], [g.r, g.floor + 0.5], [g.r - 0.02, g.rim]] : [[0.6, g.floor - 0.05], [0.93, g.floor + 0.2], [g.r - 0.02, g.rim]];
  const paint = new THREE.Color(color), cream = new THREE.Color(CREAM);
  c.patch(n, wall.length - 1, (u, w) => { const [r, y] = wall[Math.round(w * (wall.length - 1))]; return polar(r, u * Math.PI * 2, y); }, () => paint.clone(), lacquer);
  c.patch(n, wall.length - 1, (u, w) => { const [r, y] = wall[wall.length - 1 - Math.round(w * (wall.length - 1))]; return polar(r - 0.035, u * Math.PI * 2, Math.max(y, g.floor)); }, () => cream.clone(), lacquer);
  c.solid(new THREE.CylinderGeometry(0.84, 0.6, 0.05, n), new THREE.Matrix4().setPosition(0, g.floor, 0), '#7c4f2c');
  const hoop = (r: number, y: number, t: number, p: string, f: number) => c.patch(n, fine ? 7 : 3, (u, w) => { const b = -w * Math.PI * 2, q = r + Math.cos(b) * t; return polar(q, u * Math.PI * 2, y - Math.sin(b) * t); }, p, f);
  hoop(g.r - 0.02, g.rim, 0.04, GOLD, gold);
  if (fine) {
    hoop(g.r + 0.005, g.floor + 0.42, 0.015, GOLD, gold); hoop(g.r - 0.05, g.floor + 0.16, 0.015, GOLD, gold);
    // medailony po obvodu a dvířka s klikou
    for (let i = 0; i < 8; i++) { const a = ((i + 0.5) / 8) * Math.PI * 2, p = polar(g.r + 0.01, a, g.floor + 0.64); c.solid(new THREE.SphereGeometry(1, 12, 8), new THREE.Matrix4().makeRotationY(a).scale(new THREE.Vector3(0.02, 0.12, 0.17)).setPosition(...p), CREAM, lacquer); c.solid(new THREE.SphereGeometry(1, 8, 6), new THREE.Matrix4().makeRotationY(a).scale(new THREE.Vector3(0.035, 0.05, 0.07)).setPosition(...p), GOLD, gold); }
    for (const d of [-0.32, 0.32]) c.wire([polar(g.r - 0.01, d, g.rim), polar(g.r + 0.012, d, g.floor + 0.5), polar(0.945, d, g.floor + 0.2)], 0.011, { sides: 5, paint: GOLD, finish: gold });
    c.ball(polar(g.r + 0.03, 0.24, g.rim - 0.16), [0.03, 0.03, 0.05], STEEL, gold, 8, 6);
  }
  // lavice do kruhu s polstrem, u dvířek přerušená, a otáčecí kruh uprostřed
  const seat: [number, number][] = [[0.52, g.floor + 0.02], [0.52, g.seat - 0.05], [0.56, g.seat], ...(fine ? [[0.86, g.seat], [0.9, g.seat + 0.3], [0.94, g.seat + 0.32]] : [[0.82, g.seat], [0.85, g.seat + 0.3]]) as [number, number][]];
  c.patch(fine ? 28 : 8, seat.length - 1, (u, w) => { const [r, y] = seat[seat.length - 1 - Math.round(w * (seat.length - 1))]; return polar(r, 0.5 + u * (Math.PI * 2 - 1), y); }, '#6d2434', FINISH.matte, true);
  c.wire([[0, g.floor, 0], [0, 0.05, 0]], 0.035, { sides: fine ? 10 : 5, paint: GOLD, finish: gold });
  hoop(0.27, g.rim - 0.12, 0.018, GOLD, gold);
  if (fine) for (let i = 0; i < 4; i++) c.wire([[0, g.rim - 0.12, 0], polar(0.27, (i / 4) * Math.PI * 2, g.rim - 0.12)], 0.012, { sides: 5, paint: GOLD, finish: gold });
  // slunečník z klínů s vroubkovaným lemem
  const wedges = 10, step = (Math.PI * 2) / wedges, cut = fine ? 6 : 2;
  for (let i = 0; i < wedges; i++) {
    const p = i % 2 ? CREAM : color, y0 = -0.2;
    c.patch(cut, 2, (u, w) => polar([1.18, 0.7, 0.03][Math.round(w * 2)], (i + u) * step, [y0, 0.14, 0.34][Math.round(w * 2)]), p, FINISH.matte);
    c.patch(cut, 2, (u, w) => polar([0.03, 0.7, 1.18][Math.round(w * 2)], (i + u) * step, [0.31, 0.11, y0 - 0.01][Math.round(w * 2)]), p, FINISH.matte);
    c.patch(cut, 1, (u, w) => polar(1.18, (i + u) * step, w ? y0 : y0 - 0.07 - 0.08 * Math.sin(Math.PI * u)), p, FINISH.matte, true);
  }
  c.ball([0, 0.4, 0], [0.07, 0.08, 0.07], GOLD, gold, fine ? 10 : 5, fine ? 8 : 4);
  // třmen závěsu
  for (const s of [-1, 1]) c.wire([[0, 0, s * 0.06], [0, 0, s * 1.5]], 0.075, { sides: fine ? 8 : 4, paint: STEEL, finish: gold });
  return c.build();
}
