// Staronová synagoga ve třech úrovních: zubatý západní štít, hladký východní, opěráky a nízké přístavky.
import * as THREE from 'three';
import { quads } from './nationalTheatre';
import { ANNEX, ANNEX_GABLES, ANNEX_ROOFS, BUTTRESSES, BUTTRESS_W, DORMERS, EAST, EYES, LOW, NAVE, SIDE_WINDOWS, TEETH, WEST_WINDOWS, westGable, type P3, type XZ } from './staronovaPlan';
import type { TowerKit } from './towerModels';

const plaster = '#c0aa8a', low = '#c4ad82', tile = '#97513c', newTile = '#ae5a3c', brick = '#55403a', rib = '#66483d', stone = '#b7a68a', dark = '#2c2a28', cap = '#8f5645', wood = '#4a3528';
const section = (pts: XZ[], depth: number): THREE.BufferGeometry =>
  new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y))), { depth, bevelEnabled: false });
const fan = (q: P3[]): number[][] => q.slice(2).map((p, i) => [...q[0], ...q[i + 1], ...p, ...p]);

/** rámec stěny: poloha podél stěny, vyložení ven → natočení a posun geometrie z roviny xy */
const WALLS = { W: [0, NAVE.z1, 0], E: [0, NAVE.z0, Math.PI], S: [NAVE.x, 0, Math.PI / 2], N: [-NAVE.x, 0, -Math.PI / 2] } as const;
type Wall = keyof typeof WALLS;
function place(m: THREE.Mesh, wall: Wall, at: number, y = 0, out = 0): void {
  const [x, z, yaw] = WALLS[wall], along = wall === 'W' || wall === 'E';
  m.rotation.y = yaw;
  m.position.set((along ? at : x) + out * Math.sin(yaw), y, (along ? z : at) + out * Math.cos(yaw));
}

export function staronovaSynagogue(k: TowerKit): void {
  const { x, z0, z1, eaves, ridge } = NAVE, near = k.lod === 0, far = k.lod > 1, len = z1 - z0;
  k.box(0, (z0 + z1) / 2, 2 * x, len, -k.under, eaves, plaster);
  quads(k, [[x + 0.2, eaves - 0.2, z1, x + 0.2, eaves - 0.2, z0, 0, ridge, z0, 0, ridge, z1], [-x - 0.2, eaves - 0.2, z0, -x - 0.2, eaves - 0.2, z1, 0, ridge, z1, 0, ridge, z0]], tile);
  // štíty
  k.add(section(westGable(), 0.5).translate(0, 0, z1 - 0.42), brick);
  k.add(section([[-EAST.half, eaves], [EAST.half, eaves], [0, EAST.top]], 0.46).translate(0, 0, z0 - 0.06), brick);
  if (!far) {
    k.box(0, z1 - 0.15, 2 * TEETH.half + 0.14, 0.62, eaves - 0.24, eaves + 0.02, dark); k.box(0, z0 + 0.15, 2 * EAST.half + 0.14, 0.62, eaves - 0.2, eaves + 0.02, dark);
    for (let i = -5; i <= 5; i++) {
      const u = i * TEETH.pitch, y = i ? TEETH.peaks[5 - Math.abs(i)] - 1.4 : 18;
      const m = k.add(new THREE.BoxGeometry(0.24, y - eaves, near ? 0.14 : 0.1), rib); place(m, 'W', u, (y + eaves) / 2, 0.1);
    }
    // slepá pole východního štítu
    for (const [u, w, y0, y1] of [[0, 1.55, 9.3, 16.6], [-1.95, 1.4, 9.3, 13.9], [1.95, 1.4, 9.3, 13.9], [-3.85, 1.4, 9.3, 11.3], [3.85, 1.4, 9.3, 11.3]] as const) k.window(u, z0 - 0.07, 0, -1, y0, w, y1 - y0, rib);
    for (const [u, y0, h, w] of [[3.7, 9.75, 1.2, 0.5], [-3.7, 9.75, 1.2, 0.5], [1.2, 9.25, 1.9, 0.75], [0, 13.1, 1.3, 0.5]] as const) k.window(u, z0 - 0.1, 0, -1, y0, w, h, dark);
  }
  // přístavky
  const outline = ANNEX.flat();
  k.poly(outline, -k.under, LOW + 0.03, low);
  quads(k, ANNEX_GABLES.flatMap(fan), low); quads(k, ANNEX_ROOFS.flatMap(fan), newTile);
  k.wall(outline, 3.6);
  k.wall([-x, z0, x, z0, x, z1, -x, z1], eaves);
  // opěráky
  for (const [wall, at, y1, y0, d] of BUTTRESSES) {
    const w = BUTTRESS_W, foot = wall === 'E' ? -k.under : LOW;
    const m = k.add(section([[0, foot], [d, foot], [d, y0 - 0.1], [0, y1 - 0.1]], w).rotateY(-Math.PI / 2).translate(w / 2, 0, 0), plaster); place(m, wall, at);
    const t = d + 0.12, s = (y1 - y0) / d, q = quads(k, [[-w / 2 - 0.05, y1 - s * t, t, w / 2 + 0.05, y1 - s * t, t, w / 2 + 0.05, y1, 0, -w / 2 - 0.05, y1, 0]], cap); place(q, wall, at);
    if (wall === 'E') k.wall([at - w / 2, z0 - d, at + w / 2, z0 - d, at + w / 2, z0, at - w / 2, z0], y0);
  }
  if (far) return;
  const lancet = (wall: Wall, [t, sill, w, apex]: [number, number, number, number]): void => {
    const [wx, wz, yaw] = WALLS[wall], nx = Math.round(Math.sin(yaw)), nz = Math.round(Math.cos(yaw)), px = nz ? t : wx, pz = nz ? wz : t;
    k.window(px, pz, nx, nz, sill, w + 0.24, apex - sill + 0.14, stone); if (near) k.window(px + nx * 0.015, pz + nz * 0.015, nx, nz, sill, w, apex - sill, '#8f7f67');
    k.window(px + nx * 0.03, pz + nz * 0.03, nx, nz, sill + 0.2, w * 0.42, apex - sill - 0.45, dark);
  };
  WEST_WINDOWS.forEach((w) => lancet('W', w)); SIDE_WINDOWS.forEach((w) => { lancet('S', w); lancet('N', w); });
  for (const [u, y] of EYES) for (const [r, c, o] of [[0.98, stone, 0.02], [0.72, dark, 0.035]] as const) place(k.add(new THREE.CircleGeometry(r, near ? 14 : 8), c), 'E', u, y, o);
  // okna a vchody přístavků do ulic
  const pane = (px: number, pz: number, yaw: number, y0: number, y1: number, w: number, c = dark): void => { const m = k.add(new THREE.PlaneGeometry(w, y1 - y0), c); m.rotation.y = yaw; m.position.set(px, (y0 + y1) / 2, pz); };
  const front = (u: number): [number, number] => [u, 9.46 + (u + 7.99) * 1.74 / 14.71 + 0.05];
  for (const u of [-5.6, -2.7, 0.7]) pane(...front(u), -0.118, 1.05, 2.15, 0.72);
  pane(-8.6, 9.21, -0.47, 0.75, 2.05, 0.85); pane(7.1, 11.34, -0.209, 0.95, 2.55, 0.78);
  // dveře do Červené a ke schodišti: dřevo pod obloukem v kamenném ostění
  const arch = (px: number, pz: number, yaw: number, w: number, h: number): void => {
    for (const [e, c, o] of [[0.17, stone, 0], [0, wood, 0.03]] as const) {
      const r = w / 2 + e, sh = new THREE.Shape().moveTo(-r, -0.1).lineTo(r, -0.1).absarc(0, h - w / 2, r, 0, Math.PI, false), m = k.add(new THREE.ShapeGeometry(sh, near ? 6 : 3), c);
      m.rotation.y = yaw; m.position.set(px + o * Math.sin(yaw), 0, pz + o * Math.cos(yaw));
    }
  };
  arch(10.27, 9.35, Math.PI / 2, 1.02, 2.15); arch(8.1, -9.84, Math.PI - 0.15, 1.05, 2.05);
  for (const z of [-7, -2.2, 1.5, 5]) pane(10.25, z, Math.PI / 2, 1.1, 1.7, 0.4);
  if (near) {
    for (const [s, z, y] of DORMERS) {
      const rx = (h: number): number => s * (x + 0.2) * (ridge - h) / (ridge - eaves + 0.2);
      k.box(rx(y) - s * 0.35, z, 0.7, 0.85, y, y + 0.6, rib); quads(k, [s > 0 ? [rx(y) + 0.12, y + 0.55, z + 0.55, rx(y) + 0.12, y + 0.55, z - 0.55, rx(y + 1.9), y + 1.92, z - 0.55, rx(y + 1.9), y + 1.92, z + 0.55] : [rx(y) - 0.12, y + 0.55, z - 0.55, rx(y) - 0.12, y + 0.55, z + 0.55, rx(y + 1.9), y + 1.92, z + 0.55, rx(y + 1.9), y + 1.92, z - 0.55]], tile);
    }
    k.box(0, (z0 + z1) / 2, 0.22, len, ridge - 0.08, ridge + 0.09, cap);
    // přístavky: žlab pod krytinou, prejzový lem jihozápadního štítu, svody a nárazník na rohu Červené
    const bar = (a: P3, b: P3, w: number, h: number, col: string): void => {
      const m = k.add(new THREE.BoxGeometry(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), h, w), col);
      m.position.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2); m.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize());
    };
    for (const [a, b] of [[[10.45, LOW, -10.25], [10.5, LOW, 12.12]], [[3.4, LOW, 11.02], [-8, LOW, 9.66]], [[-10.4, LOW, -10.95], [-9.35, LOW, 9]], [[-0.05, LOW, -12.25], [-10.4, LOW, -10.95]]] as [P3, P3][]) {
      bar([a[0], LOW - 0.12, a[2]], [b[0], LOW - 0.12, b[2]], 0.13, 0.13, dark);
    }
    bar([10.5, LOW + 0.02, 12.12], [6.1, 4.44, 11.4], 0.3, 0.12, newTile); bar([6.1, 4.44, 11.4], [3.4, LOW + 0.02, 11.02], 0.3, 0.12, newTile);
    for (const [px, pz] of [[3.25, 11.0], [10.36, 11.75], [10.4, -9.95]]) k.box(px, pz, 0.12, 0.12, -0.1, LOW - 0.12, dark);
    k.add(new THREE.CylinderGeometry(0.24, 0.38, 1.1, 5).translate(10.15, 0.25, 11.95), stone);
    // žlaby a svody
    for (const s of [-1, 1]) { k.box(s * (x + 0.24), (z0 + z1) / 2, 0.14, len, eaves - 0.3, eaves - 0.17, dark); for (const z of [z0 + 0.35, z1 - 0.3]) k.box(s * (x + 0.1), z, 0.13, 0.13, 4.2, eaves - 0.2, dark); }
  }
}
