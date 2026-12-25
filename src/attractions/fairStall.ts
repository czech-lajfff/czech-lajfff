// Stánky Matějské pouti ve čtyřech druzích: perníková srdce, střelnice, cukrovinky a občerstvení. Obecné modely bez
// nápisů a značek. Čelo míří na +z, počátek na zemi pod středem, půdorys 3,2 × 2,2 m jako u trhové boudy.
import * as THREE from 'three';
import { Carver, FINISH, type V3 } from './carver';

export type StallKind = 'hearts' | 'range' | 'sweets' | 'grill';
export const STALL_KINDS: readonly StallKind[] = ['hearts', 'range', 'sweets', 'grill'];
export type StallDetail = 0 | 1 | 2;

const W = 3.2, D = 2.2, COUNTER = 1.02, EAVE = 2.42, FRONT = D / 2;
/** girlanda pod markýzou: počet žárovek zblízka, šířka řady a její poloha (m) */
export const STALL_LAMPS = { count: 13, width: W + 0.2, y: EAVE - 0.24, z: FRONT + 0.75 } as const;
const GOLD = '#d9a93f', CREAM = '#f4ead0', RED = '#b3242e', GINGER = '#8a4b20', ICING = '#fbf4e6';
const LOOK: Record<StallKind, { wall: string; stripe: string; inside: string }> = {
  hearts: { wall: '#b3242e', stripe: '#c42a34', inside: '#7a4a2c' },
  range: { wall: '#27406f', stripe: '#2f5597', inside: '#2b3350' },
  sweets: { wall: '#c56a86', stripe: '#d77f9a', inside: '#e9cfd6' },
  grill: { wall: '#2c7350', stripe: '#33845c', inside: '#6a4a30' },
};

/** plochý tvar s tloušťkou, líc na +z */
function plate(c: Carver, outline: readonly [number, number][], at: V3, depth: number, paint: string, finish: number, back = false): void {
  const v = outline.map(([x, y]) => new THREE.Vector2(x, y)), n = v.length;
  if (THREE.ShapeUtils.isClockWise(v)) v.reverse();
  const tris = THREE.ShapeUtils.triangulateShape(v, []).flat(), face = (z: number) => v.map((p) => new THREE.Vector3(at[0] + p.x, at[1] + p.y, at[2] + z));
  const flip = (t: number[]) => t.map((_, i) => t[i - (i % 3) + [0, 2, 1][i % 3]]);
  c.mesh(face(depth), tris, paint, finish);
  if (back) c.mesh(face(0), flip(tris), paint, finish);
  const edge = [...face(0), ...face(depth)], side: number[] = [];
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; side.push(i, j, i + n, j, j + n, i + n); }
  c.mesh(edge, side, paint, finish, true);
}

function heart(size: number, n: number): [number, number][] {
  return Array.from({ length: n }, (_, i) => { const t = (i / n) * Math.PI * 2; return [size * Math.sin(t) ** 3, size * (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) / 16]; });
}
const star = (r: number, n = 10): [number, number][] => Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2, q = i % 2 ? r * 0.45 : r; return [Math.sin(a) * q, Math.cos(a) * q]; });

/** plyšák: sedící medvídek */
function bear(c: Carver, [x, y, z]: V3, s: number, paint: string, fine: boolean): void {
  const b = (dx: number, dy: number, dz: number, r: number, p = paint, k = 1) => c.ball([x + dx * s, y + dy * s, z + dz * s], [r * s, r * s * k, r * s], p, FINISH.matte, fine ? 10 : 5, fine ? 8 : 4);
  b(0, 0.3, 0, 0.28, paint, 1.1); b(0, 0.76, 0.02, 0.22);
  if (!fine) return;
  b(0, 0.72, 0.19, 0.1, '#ead9bd'); b(0, 0.76, 0.28, 0.03, '#1c1512');
  for (const e of [-1, 1]) { b(e * 0.17, 0.94, 0, 0.08); b(e * 0.08, 0.83, 0.2, 0.025, '#1c1512'); b(e * 0.26, 0.4, 0.12, 0.1); b(e * 0.17, 0.1, 0.24, 0.12); b(e * 0.17, 0.1, 0.35, 0.07, '#ead9bd'); }
}

export function stallGeometry(kind: StallKind, detail: StallDetail): THREE.BufferGeometry {
  const c = new Carver(), fine = detail === 2, look = LOOK[kind], lacquer = FINISH.lacquer, gold = FINISH.gold, matte = FINISH.matte;
  // korpus: sokl, zadní a boční stěny zevnitř i zvenku, podlaha, strop
  c.box([0, COUNTER / 2 - 0.1, FRONT - 0.04], [W, COUNTER + 0.2, 0.08], look.wall, lacquer);
  for (const s of [-1, 1]) c.box([s * (W / 2 - 0.04), EAVE / 2 - 0.1, 0], [0.08, EAVE + 0.2, D], look.wall, lacquer);
  c.box([0, EAVE / 2 - 0.1, -FRONT + 0.04], [W, EAVE + 0.2, 0.08], look.wall, lacquer);
  c.box([0, 0.06, 0], [W - 0.1, 0.12, D - 0.1], '#6b4a30');
  c.box([0, 1.72, -FRONT + 0.1], [W - 0.17, 1.4, 0.03], look.inside);
  for (const s of [-1, 1]) c.box([s * (W / 2 - 0.1), 1.72, 0], [0.03, 1.4, D - 0.2], look.inside);
  c.box([0, COUNTER + 0.02, FRONT + 0.08], [W + 0.06, 0.06, 0.5], '#9a6a3e', lacquer);
  // střecha: sedlová plachta v pruzích a markýza s vroubkovaným okrajem
  const stripes = detail ? 10 : 6, sw = (W + 0.3) / stripes, ridge = 3.15;
  for (let i = 0; i < stripes; i++) {
    const x0 = -(W + 0.3) / 2 + i * sw, p = i % 2 ? CREAM : look.stripe, q = detail ? (fine ? 6 : 3) : 1;
    c.patch(1, 1, (u, w) => [x0 + u * sw, w ? ridge : EAVE, w ? 0 : FRONT + 0.05], p, matte);
    c.patch(1, 1, (u, w) => [x0 + u * sw, w ? EAVE : ridge, w ? -FRONT - 0.12 : 0], p, matte);
    c.patch(1, 1, (u, w) => [x0 + u * sw, w ? EAVE + 0.03 : EAVE - 0.24, w ? FRONT : FRONT + 0.72], p, matte, true);
    c.patch(q, 1, (u, w) => [x0 + u * sw, w ? EAVE - 0.24 : EAVE - 0.34 - 0.09 * Math.sin(Math.PI * u), FRONT + 0.72], p, matte, true);
  }
  for (const s of [-1, 1]) {
    const x = s * W / 2, g = [new THREE.Vector3(x, EAVE, FRONT), new THREE.Vector3(x, EAVE, -FRONT), new THREE.Vector3(x, ridge - 0.02, 0)];
    c.mesh(g, s > 0 ? [0, 1, 2] : [0, 2, 1], look.wall, lacquer);
    if (detail) c.wire([[s * (W / 2 + 0.02), COUNTER, FRONT - 0.02], [s * (W / 2 + 0.02), EAVE, FRONT - 0.02]], 0.045, { sides: fine ? 8 : 4, paint: GOLD, finish: gold });
  }
  // žárovky pod markýzou
  const lamps = detail ? STALL_LAMPS.count : 6, row = STALL_LAMPS;
  for (let i = 0; i < lamps; i++) {
    const at: V3 = [(i / (lamps - 1) - 0.5) * row.width, row.y, row.z], r = 0.035, f = FINISH.bulb + (i % 3) * 0.25;
    if (fine) c.ball(at, [r, r, r], '#ffdf9a', f, 7, 5); else c.gem(at, r * 1.2, '#ffdf9a', f);
  }
  // štít nad markýzou s obrázkem místo nápisu
  const board: [number, number][] = [[-1.1, 0], [1.1, 0], [1.1, 0.42], [0.55, 0.52], [0, 0.72], [-0.55, 0.52], [-1.1, 0.42]];
  plate(c, board, [0, EAVE + 0.1, FRONT + 0.05], 0.05, look.wall, lacquer, true);
  if (!detail) return c.build();
  if (fine) c.wire([...board, board[0]].map(([x, y]): V3 => [x, EAVE + 0.1 + y, FRONT + 0.1]), 0.022, { sides: 6, paint: GOLD, finish: gold });
  const hn = fine ? 28 : 12, sign = [0, EAVE + 0.42, FRONT + 0.1] as const;
  if (kind === 'hearts') { plate(c, heart(0.22, hn), sign, 0.03, GINGER, lacquer); plate(c, heart(0.15, hn), [sign[0], sign[1], sign[2] + 0.03], 0.01, RED, lacquer); }
  if (kind === 'range') { [0.23, 0.16, 0.08].forEach((r, i) => c.solid(new THREE.CylinderGeometry(r, r, 0.03, fine ? 28 : 10), new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(sign[0], sign[1], sign[2] + 0.015 * (i + 1)), i % 2 ? CREAM : RED, lacquer)); }
  if (kind === 'sweets') { c.ball([0, sign[1] + 0.06, sign[2] + 0.04], [0.2, 0.17, 0.05], '#f2b6cb', matte, fine ? 16 : 7, fine ? 10 : 5); c.box([0, sign[1] - 0.17, sign[2] + 0.03], [0.035, 0.22, 0.03], CREAM); }
  if (kind === 'grill') { c.wire([[-0.28, sign[1] - 0.05, sign[2] + 0.05], [-0.1, sign[1] - 0.1, sign[2] + 0.06], [0.12, sign[1] - 0.09, sign[2] + 0.06], [0.28, sign[1] - 0.02, sign[2] + 0.05]], 0.055, { sides: fine ? 9 : 5, sub: fine ? 4 : 1, paint: '#a4451f', finish: lacquer }); }
  for (const s of [-1, 1]) plate(c, star(0.12), [s * 0.75, EAVE + 0.32, FRONT + 0.1], 0.02, GOLD, gold);
  // výplně soklu
  for (let i = -1; i <= 1; i++) { c.box([i * 1.02, 0.52, FRONT + 0.012], [0.86, 0.62, 0.03], CREAM, lacquer); c.box([i * 1.02, 0.52, FRONT + 0.028], [0.7, 0.46, 0.02], look.wall, lacquer); if (fine) plate(c, star(0.15), [i * 1.02, 0.52, FRONT + 0.038], 0.012, GOLD, gold); }

  const shelf = (y: number, z = -FRONT + 0.27, d = 0.28) => c.box([0, y, z], [W - 0.24, 0.04, d], '#9a6a3e');
  const rnd = (i: number) => { const s = Math.sin(i * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); };
  const pick = <T,>(list: readonly T[], i: number): T => list[Math.floor(rnd(i) * list.length) % list.length];
  if (kind === 'hearts') {
    // srdce na stuhách ve dvou řadách pod markýzou a na zadní stěně
    const rows: [number, number, number, number][] = fine ? [[8, EAVE - 0.33, FRONT + 0.32, 0.15], [9, EAVE - 0.3, FRONT - 0.18, 0.13], [9, 2.05, -FRONT + 0.14, 0.14], [9, 1.62, -FRONT + 0.14, 0.14]] : [[6, EAVE - 0.33, FRONT + 0.32, 0.16], [6, 1.85, -FRONT + 0.14, 0.17]];
    rows.forEach(([n, y, z, size], row) => {
      for (let i = 0; i < n; i++) {
        const x = -(W - 0.55) / 2 + (i / (n - 1)) * (W - 0.55), s = size * (0.85 + 0.3 * rnd(i + row * 17)), drop = 0.1 + 0.05 * rnd(i * 3 + row), at: V3 = [x, y - drop - s, z];
        plate(c, heart(s, fine ? 22 : 12), at, 0.018, GINGER, matte, row < 2);
        plate(c, heart(s * 0.68, fine ? 18 : 12), [at[0], at[1] + s * 0.02, at[2] + 0.018], 0.006, pick(['#c8202f', '#e58aa6', '#3f7fb5', '#5a9a4a'], i + row * 31), lacquer);
        if (fine) {
          const edge = heart(s * 0.86, 22);
          for (let j = 0; j < 22; j++) c.solid(new THREE.OctahedronGeometry(0.011), new THREE.Matrix4().setPosition(at[0] + edge[j][0], at[1] + edge[j][1], at[2] + 0.021), ICING, matte);
          c.ball([at[0], at[1] + s * 0.08, at[2] + 0.03], [s * 0.16, s * 0.16, 0.012], ICING, matte, 8, 5);
          c.wire([[x - s * 0.45, at[1] + s * 0.72, z + 0.01], [x, y, z], [x + s * 0.45, at[1] + s * 0.72, z + 0.01]], 0.005, { sides: 4, paint: RED });
        }
      }
    });
    for (let i = 0; i < (fine ? 7 : 4); i++) { const x = -1.3 + i * (2.6 / (fine ? 6 : 3)); c.solid(new THREE.CylinderGeometry(0.15, 0.11, 0.09, fine ? 14 : 6), new THREE.Matrix4().setPosition(x, COUNTER + 0.095, FRONT + 0.08), '#c79a5a'); if (fine) for (let j = 0; j < 9; j++) c.ball([x + (rnd(j + i * 9) - 0.5) * 0.18, COUNTER + 0.15 + rnd(j * 5) * 0.03, FRONT + 0.08 + (rnd(j * 7 + i) - 0.5) * 0.18], [0.035, 0.018, 0.035], j % 3 ? GINGER : ICING, matte, 7, 5); }
  } else if (kind === 'range') {
    // tři police terčů a papírových růží, nahoře plyšáci, na pultu vzduchovky na řetízku
    for (const y of [1.18, 1.5, 1.82]) shelf(y, -FRONT + 0.24, 0.22);
    const n = fine ? 15 : 7;
    for (let row = 0; row < 3; row++) for (let i = 0; i < n; i++) {
      const x = -1.38 + (i / (n - 1)) * 2.76, y = [1.2, 1.52, 1.84][row], z = -FRONT + 0.27;
      if (row === 1) { c.solid(new THREE.CylinderGeometry(0.032, 0.036, 0.13, fine ? 10 : 5), new THREE.Matrix4().setPosition(x, y + 0.065, z), i % 2 ? '#c4ccd2' : '#b8333a', lacquer); continue; }
      c.wire([[x, y, z], [x, y + 0.13, z]], 0.006, { sides: 3, paint: '#3f7a3a' });
      const p = pick(['#e0465a', '#f3d15a', '#f4f0ea', '#d86fa8', '#5f8fd0'], i + row * 13);
      c.ball([x, y + 0.16, z], [0.045, 0.04, 0.045], p, matte, fine ? 8 : 5, fine ? 6 : 3);
      if (fine) for (let j = 0; j < 5; j++) { const a = (j / 5) * Math.PI * 2; c.ball([x + Math.cos(a) * 0.035, y + 0.15 + Math.sin(a) * 0.035, z + 0.02], [0.03, 0.03, 0.02], p, matte, 6, 4); }
    }
    const bears = fine ? 6 : 4;
    for (let i = 0; i < bears; i++) bear(c, [-1.2 + (i / (bears - 1)) * 2.4, 2.03, -FRONT + 0.3], 0.34, pick(['#a4733f', '#e6c9a0', '#d77f9a', '#7f9fc4'], i + 3), fine);
    for (let i = 0; i < 3; i++) {
      const x = -0.95 + i * 0.95, y = COUNTER + 0.1;
      c.box([x, y, FRONT + 0.16], [0.045, 0.07, 0.36], '#6b4023', lacquer, 0, -0.06);
      c.wire([[x, y + 0.035, FRONT + 0.02], [x, y + 0.075, FRONT - 0.62]], 0.014, { sides: fine ? 8 : 4, paint: '#2b3035', finish: gold });
      if (fine) { c.wire([[x, y + 0.055, FRONT + 0.06], [x, y + 0.085, FRONT - 0.1]], 0.011, { sides: 7, paint: '#15181b', finish: lacquer }); c.box([x, COUNTER + 0.075, FRONT - 0.14], [0.03, 0.09, 0.03], GOLD, gold); }
    }
  } else if (kind === 'sweets') {
    // cukrová vata, lízátka ve stojanu, zavařovačky s bonbony
    for (const y of [1.35, 1.78]) shelf(y);
    const jars = fine ? 10 : 6;
    for (const [row, y] of [1.37, 1.8].entries()) for (let i = 0; i < jars; i++) {
      const x = -1.32 + (i / (jars - 1)) * 2.64, z = -FRONT + 0.28, p = pick(['#d8313c', '#f0a92e', '#58a04b', '#4a86c5', '#a45ab0', '#f3e6c9'], i + row * 19);
      c.solid(new THREE.CylinderGeometry(0.095, 0.095, 0.2, fine ? 14 : 6), new THREE.Matrix4().setPosition(x, y + 0.1, z), p, lacquer);
      c.solid(new THREE.CylinderGeometry(0.075, 0.09, 0.06, fine ? 14 : 6), new THREE.Matrix4().setPosition(x, y + 0.23, z), RED, lacquer);
      if (fine) for (let j = 0; j < 10; j++) { const a = rnd(j + i * 11) * Math.PI - Math.PI / 2; c.ball([x + Math.sin(a) * 0.09, y + 0.03 + rnd(j * 3 + i) * 0.14, z + Math.cos(a) * 0.09], [0.02, 0.02, 0.012], new THREE.Color(p).offsetHSL(0, 0, 0.14).getStyle(), lacquer, 5, 4); }
    }
    const floss = fine ? 7 : 4;
    for (let i = 0; i < floss; i++) {
      const x = -1.35 + (i / (floss - 1)) * 2.7, y = EAVE - 0.62, z = FRONT + 0.36, p = ['#f4bcd0', '#bcdcf0', '#f7efe2'][i % 3];
      c.wire([[x, y - 0.42, z], [x, y - 0.1, z]], 0.007, { sides: 3, paint: CREAM });
      if (!fine) { c.ball([x, y, z], [0.15, 0.18, 0.15], p, matte, 6, 5); continue; }
      for (let j = 0; j < 8; j++) { const a = j * 2.4, h = -0.1 + j * 0.03; c.ball([x + Math.cos(a) * 0.06, y + h, z + Math.sin(a) * 0.06], [0.1, 0.09, 0.1], p, matte, 8, 6); }
    }
    for (let i = 0; i < (fine ? 14 : 5); i++) {
      const x = 0.55 + (i % 7) * 0.12, z = FRONT + 0.02 + Math.floor(i / 7) * 0.14, y = COUNTER + 0.27 + rnd(i) * 0.05;
      c.wire([[x, COUNTER + 0.05, z], [x, y, z]], 0.005, { sides: 3, paint: CREAM });
      c.solid(new THREE.CylinderGeometry(0.05, 0.05, 0.016, fine ? 16 : 6), new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(x, y + 0.04, z), pick(['#e0465a', '#f0a92e', '#58a04b', '#4a86c5'], i + 40), lacquer);
      if (fine) c.solid(new THREE.TorusGeometry(0.028, 0.006, 5, 14), new THREE.Matrix4().setPosition(x, y + 0.04, z + 0.009), ICING, lacquer);
    }
    c.box([0.95, COUNTER + 0.09, FRONT + 0.09], [0.95, 0.08, 0.32], '#e9e2d2', lacquer);
    c.solid(new THREE.CylinderGeometry(0.34, 0.28, 0.16, fine ? 28 : 10, 1, false), new THREE.Matrix4().setPosition(-0.8, COUNTER + 0.13, FRONT - 0.02), '#d5dadd', gold);
    c.ball([-0.8, COUNTER + 0.21, FRONT - 0.02], [0.24, 0.07, 0.24], '#f4bcd0', matte, fine ? 16 : 7, fine ? 8 : 4);
  } else {
    // plotna s klobásami a langoši, lahve a kelímky
    for (const y of [1.4, 1.84]) shelf(y);
    c.box([-0.72, COUNTER + 0.1, FRONT - 0.02], [1.4, 0.12, 0.55], '#3b4045', gold);
    c.box([-0.72, COUNTER + 0.165, FRONT - 0.02], [1.32, 0.012, 0.47], '#1d1f21', matte);
    for (let i = 0; i < (fine ? 11 : 6); i++) {
      const x = -1.3 + i * (1.16 / (fine ? 10 : 5)), y = COUNTER + 0.2, z = FRONT;
      c.wire([[x, y, z - 0.15], [x + 0.012, y + 0.008, z - 0.05], [x + 0.012, y + 0.008, z + 0.06], [x, y, z + 0.16]], fine ? 0.03 : 0.034, { sides: fine ? 8 : 4, sub: fine ? 3 : 1, paint: pick(['#a4451f', '#8f3a1a', '#b25426'], i), finish: lacquer });
    }
    for (let i = 0; i < 3; i++) { const x = 0.35 + i * 0.4; c.solid(new THREE.CylinderGeometry(0.17, 0.17, 0.015, fine ? 20 : 8), new THREE.Matrix4().setPosition(x, COUNTER + 0.06, FRONT + 0.08), ICING, lacquer); c.ball([x, COUNTER + 0.085, FRONT + 0.08], [0.15, 0.028, 0.14], '#d79a45', matte, fine ? 14 : 6, fine ? 6 : 4); if (fine) for (let j = 0; j < 14; j++) c.box([x + (rnd(j + i * 23) - 0.5) * 0.19, COUNTER + 0.112, FRONT + 0.08 + (rnd(j * 3 + i) - 0.5) * 0.18], [0.045, 0.006, 0.008], '#f2dd8c', matte, rnd(j * 9) * 3); }
    const n = fine ? 16 : 7;
    for (const [row, y] of [1.42, 1.86].entries()) for (let i = 0; i < n; i++) {
      const x = -1.38 + (i / (n - 1)) * 2.76, z = -FRONT + 0.27, p = pick(row ? ['#2f6a3a', '#7a4a1c', '#2f6a3a'] : ['#c8202f', '#e8952a', '#3f7fb5'], i + row * 7);
      if (row) { c.solid(new THREE.CylinderGeometry(0.032, 0.036, 0.16, fine ? 10 : 5), new THREE.Matrix4().setPosition(x, y + 0.08, z), p, lacquer); if (fine) { c.solid(new THREE.CylinderGeometry(0.012, 0.028, 0.08, 10), new THREE.Matrix4().setPosition(x, y + 0.2, z), p, lacquer); c.solid(new THREE.CylinderGeometry(0.0365, 0.0365, 0.06, 10), new THREE.Matrix4().setPosition(x, y + 0.08, z), CREAM, matte); } } else c.solid(new THREE.CylinderGeometry(0.034, 0.034, 0.13, fine ? 12 : 5), new THREE.Matrix4().setPosition(x, y + 0.065, z), p, lacquer);
    }
  }
  return c.build();
}
