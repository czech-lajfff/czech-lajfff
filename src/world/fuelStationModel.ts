import * as THREE from 'three';
import type { MergeMesh } from '../city/StreetFurniture';
import { FUEL_POST, FUEL_PUMP } from '../data/fuelDims.mjs';
import type { FuelStationRec } from '../data/fuelStations';

const TRIM = new THREE.Color(0xe4e5e4), TOP = new THREE.Color(0x9b9e9e), SOFFIT = new THREE.Color(0xc9cdcf);
const COLUMN = new THREE.Color(0xa6abad), BASE = new THREE.Color(0x5c6061), PANEL = new THREE.Color(0x292d30);
const DIFFUSER = new THREE.Color(0xfafaf8);

export function fuelStationModel(s: FuelStationRec, soffit: number, ground: (x: number, z: number) => number): MergeMesh {
  const pos: number[] = [], nrm: number[] = [], col: number[] = [];
  const c = Math.cos(s.yaw), sn = Math.sin(s.yaw);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), n = new THREE.Vector3();
  const tri = (p: number[], q: number[], r: number[], color: THREE.Color) => {
    n.crossVectors(a.set(q[0] - p[0], q[1] - p[1], q[2] - p[2]), b.set(r[0] - p[0], r[1] - p[1], r[2] - p[2])).normalize();
    pos.push(...p, ...q, ...r);
    for (let i = 0; i < 3; i++) { nrm.push(n.x, n.y, n.z); col.push(color.r, color.g, color.b); }
  };
  const quad = (p: number[], q: number[], r: number[], t: number[], color: THREE.Color) => {
    tri(p, q, r, color); tri(p, r, t, color);
  };
  const shape = (p: number[]) => Array.from({ length: p.length / 2 }, (_, i) => new THREE.Vector2(p[2*i] - s.x, p[2*i+1] - s.z));
  const rings = [s.p, ...(s.holes ?? [])].map(shape);
  const points = rings.flat();
  const point = (p: THREE.Vector2, y: number) => [p.x, y, p.y];
  const roofTop = soffit + 0.53;
  for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(rings[0], rings.slice(1))) {
    const p = points[i], q = points[j], r = points[k];
    tri(point(p, roofTop), point(r, roofTop), point(q, roofTop), TOP);
    tri(point(p, soffit), point(q, soffit), point(r, soffit), SOFFIT);
  }
  rings.forEach((ring, ri) => {
    if (THREE.ShapeUtils.isClockWise(ring) !== (ri > 0)) ring.reverse();
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i], q = ring[(i+1) % ring.length], band = soffit + 0.1;
      quad(point(q, soffit), point(p, soffit), point(p, band), point(q, band), BASE);
      quad(point(q, band), point(p, band), point(p, roofTop), point(q, roofTop), TRIM);
    }
  });

  const box = (x: number, z: number, hx: number, hz: number, floor: number, top: number, color: THREE.Color, bottom = false) => {
    const corners = [[-hx,-hz],[hx,-hz],[hx,hz],[-hx,hz]].map(([u,v]) => new THREE.Vector2(x + u*c + v*sn - s.x, z - u*sn + v*c - s.z));
    const lo = corners.map((p) => point(p, floor)), hi = corners.map((p) => point(p, top));
    for (let i = 0; i < 4; i++) { const j = (i+1) % 4; quad(lo[j], lo[i], hi[i], hi[j], color); }
    quad(hi[0], hi[3], hi[2], hi[1], color);
    if (bottom) quad(lo[0], lo[1], lo[2], lo[3], color);
  };
  for (const { x, z, kind } of s.solids) {
    const y = ground(x, z);
    if (kind === 'post') {
      box(x, z, ...FUEL_POST, y - 0.25, soffit, COLUMN);
      continue;
    }
    box(x, z, ...FUEL_PUMP, y - 0.25, y + 0.16, BASE);
    box(x, z, 0.65, 0.31, y + 0.16, y + 1.53, COLUMN);
    box(x, z, 0.47, 0.322, y + 1.02, y + 1.39, PANEL);
    box(x, z, 0.57, 0.19, soffit - 0.055, soffit, DIFFUSER, true);
  }
  return { pos: Float32Array.from(pos), nrm: Float32Array.from(nrm), col: Float32Array.from(col), verts: pos.length / 3 };
}
