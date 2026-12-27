// Staré purkrabství. Půdorys z OSM, členění zdi a rozměry stupňů odhadnuty z fotografie.
// https://commons.wikimedia.org/wiki/File:Vieux_purkrabstv%C3%AD_Ch%C3%A2teau_Prague_1.jpg
import { Color } from 'three';
import { triangulateBuildingShape } from './buildingTriangulation';
import { portalParts, type PortalMesh } from './portalParts';

export const BURGRAVE_WALL = 1568419071;
const A = [-1192.7, -510.5], B = [-1176, -515.2];
const C = [-1168.2, -510.7], D = [-1165.5, -504];
function frame(a: number[], b: number[]) {
  const len = Math.hypot(b[0]-a[0], b[1]-a[1]), ux = (b[0]-a[0])/len, uz = (b[1]-a[1])/len;
  const local = (s: number, d: number) => [a[0]+(s+len/2)*ux-d*uz, a[1]+(s+len/2)*uz+d*ux];
  const rect = (l: number, r: number, back: number, front: number) =>
    [...local(l, back), ...local(r, back), ...local(r, front), ...local(l, front)];
  return { len, rect };
}
const { len, rect } = frame(A, B), right = frame(C, D);
export const burgraveSolids = [
  { p: right.rect(-2.8, 2.7, 0, 1.5), base: 57, top: 65.4 },
  ...[-2.4, 2.25].map(s => ({ p: right.rect(s-.11, s+.11, 1.13, 1.35), base: 65.4, top: 69.3 })),
];
const stone = new Color('#e3dfd4'), cap = new Color('#948977'), iron = new Color('#413e39');
const tileRed = new Color('#824932'), plaster = new Color('#d1caba'), trim = new Color('#f1ebdc');
// Dvůr před čelem stoupá zprava doleva (60,0 až 61,0 m). Uprostřed v pásu
// širokém 3 m je nástup 60,62–60,76 m. Na levém konci první stupně mizí ve svahu.
// Vpravo terén klesá o dalších 90 cm. Šest nižších stupňů vychází z dlažby
// postupně, takže po celé šířce zůstane první viditelný schod nízký.
export const burgraveSteps = Array.from({ length: 16 }, (_, index) => {
  const i = index - 6;
  const d = 5.3 - i*.4, y = 60.84 + i*.17;
  const a = -len/2+.1, b = len/2+.3;
  return { a, b, d, y, p: rect(a, b, 0, d) };
});

export function burgraveWall(gb: PortalMesh, p: ArrayLike<number>, base: number, top: number, tile?: [number, number]) {
  const ring = Array.from({ length: p.length/2 }, (_, i) => ({ x: p[2*i], y: p[2*i+1] }));
  const mesh: PortalMesh = tile ? {
    setColor: c => gb.setColor(c), tri: (a, b, c) => gb.tri(a, b, c),
    vert: (x, y, z, nx, ny, nz) => gb.vert(x, y, z, nx, ny, nz, ...tile, 1),
  } : gb;
  const sign = ring.reduce((s, a, i) => {
    const b = ring[(i+1)%ring.length];
    return s + a.x*b.y - b.x*a.y;
  }, 0);
  mesh.setColor(stone);
  for (let i=0; i<ring.length; i++) {
    const a = ring[i], b = ring[(i+1)%ring.length];
    const [l, r] = sign > 0 ? [b, a] : [a, b];
    const wall = portalParts(mesh, base, [l.x, l.y], [r.x, r.y]);
    wall.surface('ashlar');
    wall.flat(-wall.half, wall.half, -3, top-base, 0);
  }
  mesh.setColor(cap);
  const corners = ring.map(q => mesh.vert(q.x, top, q.y, 0, 1, 0, -10, -2, 0));
  for (const [a, b, c] of triangulateBuildingShape(ring, [])) mesh.tri(corners[a], corners[c], corners[b]);
  if (tile) return;

  const { box, flat, half } = portalParts(mesh, 0, A, B);
  for (const [i,{a, b, y, d}] of burgraveSteps.entries()) box(a, b, i ? y-.17 : 57, y, 0, d, false);
  // Zazděný otvor a jednoduchý ochoz bez detailů novodobé rekonstrukce dvora.
  mesh.setColor(plaster);
  flat(-1.6, .6, top-7.9, top-5.3, .03);
  mesh.setColor(trim);
  for (const x of [-1.74, .6]) box(x, x+.14, top-7.9, top-5.3, 0, .1, false);
  box(-1.74, .74, top-5.3, top-5.16, 0, .1);
  box(-1.78, .78, top-8.04, top-7.9, 0, .16);
  mesh.setColor(cap);
  box(-half, half, top-1.6, top-1.4, 0, 1.3);
  mesh.setColor(iron);
  box(-half, half, top-.38, top-.32, 1.19, 1.25);
  for (let i=0;i<=24;i++) {
    const s = (i/12-1)*(half-.06);
    box(s-.026, s+.026, top-1.4, top-.38, 1.19, 1.25);
  }
  const side = portalParts(mesh, 0, C, D);
  mesh.setColor(stone);
  side.box(-2.8, 2.7, 57, 65.4, 0, 1.5, false);
  mesh.setColor(iron);
  side.flat(.15, 2.05, 59, 64, 1.51);
  for (const s of [-2.4, 2.25]) side.box(s-.11, s+.11, 65.4, 69.3, 1.13, 1.35);
  mesh.setColor(tileRed);
  side.box(-2.95, 2.85, 69.25, 69.52, 0, 1.7);
}
