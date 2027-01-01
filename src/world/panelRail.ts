// Zábradlí a pásy mostovek u okruhu na Malovance: průběžná linie přes zlomy cest, sloupky, madlo a rám se šikmou výplní.
// Podoba podle fotografie z května 2011, viz docs/visuals/podjezdy-malovanka.md.
import * as THREE from 'three';

/** Rovný kus zábradlí: patka na začátku a na konci. */
export interface RailPiece { ax: number; az: number; ha: number; bx: number; bz: number; hb: number }
/** žárově zinkovaná ocel s šedým nátěrem */
export const PANEL_RAIL_COLOR = '#9aa3a8';
const JOIN = 1, JOIN_Y = 0.5, POST = 1.9, BAR = 0.17, SLANT = 0.32;

/** Konce, které k sobě patří (zlom cesty, styk lávky s plochou), dostanou společný bod: průsečík obou linií, jinak střed. */
export function joinRails(pieces: readonly RailPiece[]): RailPiece[] {
  const out = pieces.map((p) => ({ ...p })), ends = out.flatMap((piece, i) => [{ i, piece, start: true }, { i, piece, start: false }]);
  const at = ({ piece: p, start }: (typeof ends)[number]) => start ? [p.ax, p.ha, p.az] : [p.bx, p.hb, p.bz];
  const pairs: { d: number; e: number; f: number }[] = [];
  for (let e = 0; e < ends.length; e++) for (let f = e + 1; f < ends.length; f++) {
    if (ends[e].i === ends[f].i) continue;
    const a = at(ends[e]), b = at(ends[f]), d = Math.hypot(a[0] - b[0], a[2] - b[2]);
    if (d < JOIN && Math.abs(a[1] - b[1]) < JOIN_Y) pairs.push({ d, e, f });
  }
  const used = new Set<number>(), original = pieces;
  for (const { e, f } of pairs.sort((a, b) => a.d - b.d)) {
    if (used.has(e) || used.has(f)) continue;
    used.add(e); used.add(f);
    const a = at(ends[e]), b = at(ends[f]), p = original[ends[e].i], q = original[ends[f].i];
    const ux = p.bx - p.ax, uz = p.bz - p.az, vx = q.bx - q.ax, vz = q.bz - q.az, det = ux * vz - uz * vx;
    let x = (a[0] + b[0]) / 2, z = (a[2] + b[2]) / 2;
    if (Math.abs(det) > 0.1 * Math.hypot(ux, uz) * Math.hypot(vx, vz)) {
      const t = ((q.ax - p.ax) * vz - (q.az - p.az) * vx) / det, cx = p.ax + ux * t, cz = p.az + uz * t;
      if (Math.max(Math.hypot(cx - a[0], cz - a[2]), Math.hypot(cx - b[0], cz - b[2])) < JOIN) { x = cx; z = cz; }
    }
    const y = (a[1] + b[1]) / 2;
    for (const { piece, start } of [ends[e], ends[f]]) if (start) { piece.ax = x; piece.az = z; piece.ha = y; } else { piece.bx = x; piece.bz = z; piece.hb = y; }
  }
  return out;
}

/** Sloupky po necelých dvou metrech, madlo, spodní příčle a šikmé tyče výplně (dvojitá plocha místo hranolu). */
export function panelRail({ ax, az, ha, bx, bz, hb }: RailPiece): THREE.BufferGeometry {
  const len = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / len, uz = (bz - az) / len, pos: number[] = [], idx: number[] = [];
  const at = (s: number, y: number, side = 0): number => {
    pos.push(ax + ux * s + uz * side, ha + (hb - ha) * s / len + y, az + uz * s - ux * side);
    return pos.length / 3 - 1;
  };
  const quad = (a: number, b: number, c: number, d: number) => idx.push(a, b, c, a, c, d);
  // hranol podél zábradlí nebo sloupek; vrcholy pro každou stěnu zvlášť kvůli normálám
  const box = (s0: number, s1: number, y0: number, y1: number, w: number) => {
    for (const side of [w, -w]) { const v = [at(s0, y0, side), at(s1, y0, side), at(s1, y1, side), at(s0, y1, side)]; if (side > 0) v.reverse(); quad(v[0], v[1], v[2], v[3]); }
    quad(at(s0, y1, -w), at(s1, y1, -w), at(s1, y1, w), at(s0, y1, w));
    for (const s of [s0, s1]) { const v = [at(s, y0, -w), at(s, y1, -w), at(s, y1, w), at(s, y0, w)]; if (s === s0) v.reverse(); quad(v[0], v[1], v[2], v[3]); }
  };
  box(0, len, 1.02, 1.08, 0.035);
  box(0, len, 0.13, 0.17, 0.02);
  const fields = Math.max(1, Math.round(len / POST));
  for (let i = 0; i <= fields; i++) { const s = Math.min(len - 0.03, Math.max(0.03, len * i / fields)); box(s - 0.03, s + 0.03, 0, 1.03, 0.03); }
  for (let s = -SLANT; s < len; s += BAR) {
    // tyč se u kraje pole zkrátí
    const t0 = Math.max(0, -s / SLANT), t1 = Math.min(1, (len - s) / SLANT);
    if (t1 - t0 < 0.05) continue;
    const y = (t: number) => 0.17 + 0.85 * t, x = (t: number) => s + SLANT * t;
    for (const flip of [false, true]) {
      const v = [at(x(t0) - 0.009, y(t0)), at(x(t0) + 0.009, y(t0)), at(x(t1) + 0.009, y(t1)), at(x(t1) - 0.009, y(t1))];
      if (flip) v.reverse();
      quad(v[0], v[1], v[2], v[3]);
    }
  }
  return finish(pos, idx);
}

/** Mostovka přes všechny zlomy osy: v každém vrcholu jeden společný řez, bez klínů mezi úseky. */
export function deckRibbon(p: ArrayLike<number>, heights: ArrayLike<number>, hw: number, thick: number | ArrayLike<number>): THREE.BufferGeometry {
  const n = heights.length, pos: number[] = [], idx: number[] = [];
  const rows = Array.from({ length: n }, (_, i) => {
    const dir = (a: number, b: number) => { const dx = p[b * 2] - p[a * 2], dz = p[b * 2 + 1] - p[a * 2 + 1], l = Math.hypot(dx, dz) || 1; return [dx / l, dz / l]; };
    const u = i ? dir(i - 1, i) : dir(0, 1), v = i < n - 1 ? dir(i, i + 1) : u;
    // společná normála, prodloužená podle zalomení (nejvýš o polovinu)
    const k = 1 / Math.max(0.67, (1 + u[0] * v[0] + u[1] * v[1]) / 2), nx = (u[1] + v[1]) / 2 * k * hw, nz = -(u[0] + v[0]) / 2 * k * hw;
    const x = p[i * 2], z = p[i * 2 + 1], y = heights[i];
    const d = typeof thick === 'number' ? thick : thick[i];
    return [[x + nx, y, z + nz], [x - nx, y, z - nz], [x - nx, y - d, z - nz], [x + nx, y - d, z + nz]];
  });
  const face = (a: number[], b: number[], c: number[], d: number[]) => { const i = pos.length / 3; pos.push(...a, ...b, ...c, ...d); idx.push(i, i + 2, i + 1, i, i + 3, i + 2); };
  for (let i = 1; i < n; i++) for (let k = 0; k < 4; k++) face(rows[i - 1][k], rows[i][k], rows[i][(k + 1) % 4], rows[i - 1][(k + 1) % 4]);
  face(rows[0][0], rows[0][1], rows[0][2], rows[0][3]);
  face(rows[n - 1][3], rows[n - 1][2], rows[n - 1][1], rows[n - 1][0]);
  return finish(pos, idx);
}

function finish(pos: number[], idx: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
