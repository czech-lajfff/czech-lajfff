// Trolejové vedení trolejbusů: kde ho OSM uvádí (`trolley_wire`), a stožáry na chodnících.
// npx vite-node tools/build-trolley-wires.mjs [--osm=data-raw/osm.json] [--out=src/transit/trolleyWires.json]
// Jinde jezdí parciální trolejbusy na baterie. Stožáry čtou šířky silnic z dlaždic, po přestavbě světa je spusť znovu.
// Data © přispěvatelé OpenStreetMap, ODbL.
import fs from 'node:fs';
import { toLocal } from './lib/proj.mjs';
import { roadTrack } from '../src/transit/laneShift';
import { Grid, dist, free, hits, inside, walls } from './lib/roadside.mjs';

const arg = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const osm = JSON.parse(fs.readFileSync(arg('osm', 'data-raw/osm.json'), 'utf8'));
const transit = JSON.parse(fs.readFileSync('public/data/transit.json', 'utf8'));

/** rozteč stožárů, dosah výložníku od troleje (m) */
const SPACING = 35, REACH = 9;

// ---------- kde trolej je ----------
const wired = new Grid();
for (const e of osm.elements) {
  const t = e.tags;
  if (e.type !== 'way' || !t || !e.geometry) continue;
  const both = t.trolley_wire === 'yes', fwd = both || t['trolley_wire:forward'] === 'yes', back = both || t['trolley_wire:backward'] === 'yes';
  if (!fwd && !back) continue;
  const p = e.geometry.map((g) => toLocal(g.lat, g.lon));
  for (let i = 1; i < p.length; i++) {
    const [ax, az] = p[i - 1], [bx, bz] = p[i], l = Math.hypot(bx - ax, bz - az);
    if (l > 0) wired.add(ax, az, bx, bz, 8, { dx: (bx - ax) / l, dz: (bz - az) / l, fwd, back });
  }
}
const hasWire = (x, z, dx, dz) => wired.at(x, z).some((e) => { const c = e.dx * dx + e.dz * dz; return (c > 0.7 && e.fwd || c < -0.7 && e.back) && dist(e, x, z) < 7; });

// ---------- trolej a stožáry ----------
const lines = [], poles = [], missing = [], placed = new Grid(8), drawn = new Grid(8), r1 = (v) => Math.round(v * 10) / 10;
let total = 0, wire = 0;
/** místo stožáru u bodu troleje: nejdřív vpravo za krajnicí, pak vlevo; zeď ho zastaví */
const mast = (q) => {
  for (const sg of [1, -1]) for (let v = 1.8; v <= REACH; v += 0.1) {
    const x = q.x - q.dz * v * sg, z = q.z + q.dx * v * sg;
    if (inside(x, z) || hits(walls, x, z)) break;
    if (free(x, z)) return { x, z };
  }
  return null;
};
/** lomená čára do 12 cm od původní (Douglas–Peucker) */
const simplify = (q) => {
  if (q.length < 3) return q;
  const a = q[0], b = q[q.length - 1];
  let far = 0, at = 0;
  for (let i = 1; i < q.length - 1; i++) { const d = dist({ ax: a.x, az: a.z, bx: b.x, bz: b.z }, q[i].x, q[i].z); if (d > far) { far = d; at = i; } }
  return far < 0.12 ? [a, b] : [...simplify(q.slice(0, at + 1)).slice(0, -1), ...simplify(q.slice(at))];
};
for (const r of transit.routes) if (r.mode === 'trolleybus') for (const v of r.variants) {
  // osa pruhu po metrech, stejná trasa jako ve hře
  const lane = roadTrack(r, v), off = [], n = lane.length / 2;
  for (let i = 0; i < n; i++) off.push([lane[i * 2], lane[i * 2 + 1]]);
  const pts = [];
  let s = 0;
  for (let i = 1; i < n; i++) {
    const [ax, az] = off[i - 1], [bx, bz] = off[i], l = Math.hypot(bx - ax, bz - az);
    if (l < 0.01) continue;
    for (let d = Math.ceil(s) - s; d < l; d++) pts.push({ x: ax + (bx - ax) * d / l, z: az + (bz - az) * d / l, dx: (bx - ax) / l, dz: (bz - az) / l });
    s += l;
  }
  const on = pts.map((q) => hasWire(q.x, q.z, q.dx, q.dz));
  // křižovatka bez značky trolej nepřeruší, krátký kousek sám pro sebe nevznikne
  const runs = (want) => { const out = []; for (let i = 0, k = 0; i <= on.length; i++) if (i === on.length || on[i] !== want) { if (i > k) out.push([k, i]); k = i + 1; } return out; };
  for (const [a, b] of runs(false)) if (a > 0 && b < on.length && b - a < 45) on.fill(true, a, b);
  for (const [a, b] of runs(true)) if (b - a < 40) on.fill(false, a, b);
  total += pts.length; wire += on.filter(Boolean).length;
  for (const [a, b] of runs(true)) {
    // společný úsek s jinou linkou ve stejném směru už je nakreslený
    const fresh = [];
    for (let i = a; i < b; i++) fresh.push(!drawn.at(pts[i].x, pts[i].z).some((e) => Math.hypot(e.ax - pts[i].x, e.az - pts[i].z) < 1.5 && e.dx * pts[i].dx + e.dz * pts[i].dz > 0.8));
    for (let i = a; i < b; i++) if (fresh[i - a]) drawn.add(pts[i].x, pts[i].z, pts[i].x, pts[i].z, 2, { dx: pts[i].dx, dz: pts[i].dz });
    for (let i = a, k = a; i <= b; i++) if (i === b || !fresh[i - a]) {
      if (i - k > 8) {
        const last = i - 1;
        lines.push(simplify(pts.slice(k, i)).flatMap((q) => [r1(q.x), r1(q.z)]));
        for (let at = k + 4; at < last; at += SPACING) {
          let hit = null, q = null;
          for (const d of [0, 3, -3, 6, -6, 9, -9, 12, -12]) {
            q = pts[at + d];
            if (!q || at + d < k || at + d > last) continue;
            if ((hit = mast(q))) break;
          }
          if (!hit) { missing.push([r1(pts[at].x), r1(pts[at].z)]); continue; }
          if (placed.at(hit.x, hit.z).some((e) => Math.hypot(e.ax - hit.x, e.az - hit.z) < 6)) continue;
          placed.add(hit.x, hit.z, hit.x, hit.z, 6, {});
          poles.push(r1(hit.x), r1(hit.z), r1(q.x), r1(q.z));
        }
      }
      k = i + 1;
    }
  }
}
fs.writeFileSync(arg('out', 'src/transit/trolleyWires.json'), JSON.stringify({ wires: lines, poles }) + '\n');
console.log(`trasa ${total} m, pod trolejí ${wire} m; tratí ${lines.length}, stožárů ${poles.length / 4}, bez místa ${missing.length}`, missing.slice(0, 12).join(' | '));
