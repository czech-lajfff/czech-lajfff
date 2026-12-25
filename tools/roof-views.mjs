// Pevné kamery pro kontrolu střech IPR (#1124): v každé sestavené městské části ulice, otevřené místo a pohled z výšky.
// Výběr je deterministický z vydaných dat; spusť po přestavbě střech: node tools/roof-views.mjs
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { decodeTerrain, decodeTile } from '../src/data/worldCodec.mjs';
import { toLatLon } from './lib/proj.mjs';

const DATA = 'public/data/', IPR = DATA + 'ipr-3d/';
const terrain = decodeTerrain(readFileSync(DATA + 'terrain.bin'));
const STREETS = new Set(['residential', 'tertiary', 'secondary', 'primary', 'living_street', 'unclassified']);
const { x0, z0, cell, nx, nz, heights } = terrain;
const ground = (x, z) => {
  const u = Math.max(0, Math.min(nx - 1.001, (x - x0) / cell)), v = Math.max(0, Math.min(nz - 1.001, (z - z0) / cell));
  const i = Math.floor(u), j = Math.floor(v), s = u - i, t = v - j, at = (a, b) => heights[b * nx + a];
  return (at(i, j) * (1 - s) + at(i + 1, j) * s) * (1 - t) + (at(i, j + 1) * (1 - s) + at(i + 1, j + 1) * s) * t;
};
const inside = (p, x, z) => {
  let c = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2)
    if (p[i + 1] > z !== p[j + 1] > z && x < (p[j] - p[i]) * (z - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) c = !c;
  return c;
};
/** vzdálenost bodu od obrysu, uvnitř nula */
const gap = (b, x, z) => {
  if (inside(b.p, x, z)) return 0;
  let best = Infinity;
  for (let i = 0, j = b.p.length - 2; i < b.p.length; j = i, i += 2) {
    const dx = b.p[i] - b.p[j], dz = b.p[i + 1] - b.p[j + 1];
    const t = Math.max(0, Math.min(1, ((x - b.p[j]) * dx + (z - b.p[j + 1]) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(x - b.p[j] - t * dx, z - b.p[j + 1] - t * dz));
  }
  return best;
};
const free = (houses, ax, az, bx, bz, need) => {
  const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 2);
  for (let k = 0; k <= n; k++) {
    const x = ax + (bx - ax) * k / n, z = az + (bz - az) * k / n;
    if (houses.some(b => Math.abs(b.x - x) < 90 && Math.abs(b.z - z) < 90 && gap(b, x, z) < need)) return false;
  }
  return true;
};

const parts = new Map();
for (const f of readdirSync(IPR).filter(f => /^osm-links\..+-\d+\.json$/.test(f)).sort()) {
  const part = f.match(/^osm-links\.(.+)-\d+\.json$/)[1], { sources, buildings } = JSON.parse(readFileSync(IPR + f, 'utf8'));
  const entry = parts.get(part) ?? parts.set(part, { ids: new Set(), tiles: new Set() }).get(part);
  for (const b of buildings) entry.ids.add(b.id);
  for (const s of Object.keys(sources)) entry.tiles.add(s);
}

const views = [];
const latlon = ([x, z]) => toLatLon(x, z).map(v => +v.toFixed(6));
const push = (name, eye, target, eyeY, targetY) => {
  const pitch = Math.atan2(eyeY - targetY, Math.hypot(target[0] - eye[0], target[1] - eye[1]));
  views.push([name, ...latlon(eye), ...latlon(target), +pitch.toFixed(3), 0.6, +eyeY.toFixed(1)]);
};
const order = s => Number(s.match(/^p(\d+)$/)?.[1] ?? 100);
for (const [part, { ids, tiles }] of [...parts].sort(([a], [b]) => order(a) - order(b) || (a < b ? -1 : 1))) {
  const houses = [], roads = [], seen = new Set();
  for (const t of [...tiles].filter(t => /\/t_[^/]+\.bin$/.test(t)).sort()) {
    const tile = decodeTile(readFileSync(DATA + t));
    for (const b of tile.buildings) {
      if (seen.has(b.id)) continue;
      seen.add(b.id);
      let x = 0, z = 0;
      for (let i = 0; i < b.p.length; i += 2) { x += b.p[i]; z += b.p[i + 1]; }
      houses.push({ p: b.p, h: b.h, ipr: ids.has(b.id), x: x * 2 / b.p.length, z: z * 2 / b.p.length });
    }
    roads.push(...tile.roads.filter(r => STREETS.has(r.t) && !r.tunnel && !r.bridge));
  }
  const roofs = houses.filter(b => b.ipr && b.h > 4);
  const around = (x, z, r) => roofs.filter(b => Math.hypot(b.x - x, b.z - z) < r);
  // Střed nejhustší skupiny střech IPR.
  const heart = roofs.map(b => ({ b, n: around(b.x, b.z, 110).length })).sort((a, b) => b.n - a.n || a.b.x - b.b.x)[0].b;
  const base = ground(heart.x, heart.z);
  // Z výšky od jihozápadu, při 13:00 je odtud osvětlená strana střech.
  push(`${part}-shora`, [heart.x - 90, heart.z + 130], [heart.x, heart.z], base + 85, base + 8);
  const streets = [], open = [];
  for (const r of roads) for (let i = 0; i + 3 < r.p.length; i += 2) {
    const [ax, az, bx, bz] = r.p.slice(i, i + 4), l = Math.hypot(bx - ax, bz - az);
    if (l < 35) continue;
    const reach = Math.min(l, 90);
    for (const [ex, ez, dx, dz] of [[ax, az, (bx - ax) / l, (bz - az) / l], [bx, bz, (ax - bx) / l, (az - bz) / l]]) {
      const n = around(ex + dx * 45, ez + dz * 45, 60).length;
      streets.push({ eye: [ex + dx * 2, ez + dz * 2], to: [ex + dx * reach, ez + dz * reach], score: n + reach / 40 });
    }
    // Otevřené místo: aspoň 14 m od nejbližšího domu, dívá se na nejhustší skupinu do 75 m.
    const mx = (ax + bx) / 2, mz = (az + bz) / 2, target = around(mx, mz, 75).filter(b => Math.hypot(b.x - mx, b.z - mz) > 28);
    if (target.length) {
      const b = target.map(b => ({ b, n: around(b.x, b.z, 35).length })).sort((a, c) => c.n - a.n || a.b.x - c.b.x)[0];
      open.push({ eye: [mx, mz], to: [b.b.x, b.b.z], top: b.b.h, score: b.n });
    }
  }
  const pick = (list, ok) => list.sort((a, b) => b.score - a.score || a.eye[0] - b.eye[0] || a.eye[1] - b.eye[1]).find(ok);
  const street = pick(streets, s => free(houses, ...s.eye, ...s.to, 2.5));
  const square = pick(open, s => !houses.some(b => Math.abs(b.x - s.eye[0]) < 90 && Math.abs(b.z - s.eye[1]) < 90 && gap(b, ...s.eye) < 14)
    && Math.hypot(s.eye[0] - (street?.eye[0] ?? 1e9), s.eye[1] - (street?.eye[1] ?? 1e9)) > 60);
  if (street) push(`${part}-ulice`, street.eye, street.to, ground(...street.eye) + 2.2, ground(...street.to) + 9);
  if (square) push(`${part}-prostranstvi`, square.eye, square.to, ground(...square.eye) + 4, ground(...square.to) + square.top * 0.8);
  console.log(part, `${roofs.length} střech`, street ? '' : 'BEZ ULICE', square ? '' : 'BEZ PROSTRANSTVÍ');
}
writeFileSync('tests/dev/lib/roof-views.mjs', `// Vygeneroval tools/roof-views.mjs z vydaných střech IPR, neupravuj ručně.
// [název, odkud lat/lon, kam lat/lon, sklon dolů, vzdálenost kamery, výška oka]
export const ROOF_VIEWS = [
${views.map(v => '  ' + JSON.stringify(v).replaceAll('"', "'").replaceAll(',', ', ')).join(',\n')},
];
`);
