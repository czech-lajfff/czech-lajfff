// Volné místo pro stožár u silnice: mimo vozovky, koleje, přechody, mostovky a domy. Čte dlaždice světa,
// po změně šířek silnic se proto stožáry spočítají znovu (build-trolley-wires.mjs, clear-tram-masts.mjs).
import fs from 'node:fs';
import { decodeTile } from '../../src/data/worldCodec.mjs';

/** volný okraj stožáru od vozovky, od osy koleje, osy přechodu, zdi a mostovky (m) */
const KERB = 0.35, RAIL = 1.9, ZEBRA = 2, WALL = 0.3, BRIDGE = 5;
const DRIVEN = /^(motorway|trunk|primary|secondary|tertiary)(_link)?$|^(unclassified|residential|living_street|service|busway|track)$/;
const FOOT = /^(footway|path|cycleway|bridleway)$/;

export class Grid {
  cells = new Map();
  constructor(size = 24) { this.size = size; }
  add(ax, az, bx, bz, r, v) {
    const s = this.size;
    for (let i = Math.floor((Math.min(ax, bx) - r) / s); i <= Math.floor((Math.max(ax, bx) + r) / s); i++)
      for (let j = Math.floor((Math.min(az, bz) - r) / s); j <= Math.floor((Math.max(az, bz) + r) / s); j++) {
        const k = `${i},${j}`, l = this.cells.get(k), e = { ax, az, bx, bz, r, ...v };
        if (l) l.push(e); else this.cells.set(k, [e]);
      }
  }
  at(x, z) { return this.cells.get(`${Math.floor(x / this.size)},${Math.floor(z / this.size)}`) ?? []; }
}
export const dist = (e, x, z) => {
  const dx = e.bx - e.ax, dz = e.bz - e.az, t = Math.max(0, Math.min(1, ((x - e.ax) * dx + (z - e.az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - e.ax - dx * t, z - e.az - dz * t);
};

const foot = new Grid(), houses = new Grid();
export const driven = new Grid(), rails = new Grid(), walls = new Grid();
for (const f of fs.readdirSync('public/data/world').filter((n) => /^t_.*\.bin$/.test(n)).sort()) {
  const t = decodeTile(fs.readFileSync(`public/data/world/${f}`));
  const each = (p, fn) => { for (let i = 2; i < p.length; i += 2) fn(p[i - 2], p[i - 1], p[i], p[i + 1]); };
  for (const r of t.roads) if (!r.tunnel) {
    // na mostě ani těsně u něj stožár nestojí: pata by visela mimo mostovku
    if (r.bridge) { if (DRIVEN.test(r.t)) each(r.p, (a, b, c, d) => driven.add(a, b, c, d, r.w / 2 + BRIDGE, { deck: true })); }
    else if (DRIVEN.test(r.t)) each(r.p, (a, b, c, d) => driven.add(a, b, c, d, r.w / 2 + KERB, {}));
    else if (FOOT.test(r.t)) each(r.p, (a, b, c, d) => foot.add(a, b, c, d, ZEBRA, {}));
  }
  for (const r of t.rails) if (r.t === 'tram' && !r.tunnel) each(r.p, (a, b, c, d) => rails.add(a, b, c, d, RAIL, {}));
  for (const b of t.buildings) {
    if (b.minH > 5) continue;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < b.p.length; i += 2) {
      const j = (i + b.p.length - 2) % b.p.length;
      walls.add(b.p[j], b.p[j + 1], b.p[i], b.p[i + 1], WALL, {});
      x0 = Math.min(x0, b.p[i]); x1 = Math.max(x1, b.p[i]); z0 = Math.min(z0, b.p[i + 1]); z1 = Math.max(z1, b.p[i + 1]);
    }
    houses.add(x0, z0, x1, z1, 0, { p: b.p });
  }
}
export const hits = (g, x, z) => g.at(x, z).some((e) => dist(e, x, z) < e.r);
export const inside = (x, z) => houses.at(x, z).some(({ p }) => {
  let c = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if (p[i + 1] > z !== p[j + 1] > z && x < (p[j] - p[i]) * (z - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) c = !c;
  return c;
});
/** přechod: pěší cesta, která u bodu křižuje vozovku */
const zebra = (x, z) => foot.at(x, z).some((e) => dist(e, x, z) < e.r && [0, 0.25, 0.5, 0.75, 1].some((t) => hits(driven, e.ax + (e.bx - e.ax) * t, e.az + (e.bz - e.az) * t)));
export const free = (x, z) => !hits(driven, x, z) && !hits(rails, x, z) && !zebra(x, z);
