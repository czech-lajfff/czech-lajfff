// Povrch tramvajových tratí po celém městě (#211): délka v asfaltu, v kostkách a ve štěrku a nejdelší úseky
// štěrku a kostek se souřadnicemi (místa pro srovnávací snímky). Bez prohlížeče:
//   npx vite-node tests/dev/track-beds.ts
import { readFileSync, readdirSync } from 'node:fs';
import { decodeTile, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { RoadIndex } from '../../src/roads/workerRoads';
import { TRACK, KIND } from '../../src/roads/roadGeometry';
import { toLatLon } from '../../src/geo/proj';

const dir = new URL('../../public/data/world/', import.meta.url);
const roads = RoadIndex.decode((() => { const r = readFileSync(new URL('../roads.bin', dir)); return r.buffer.slice(r.byteOffset, r.byteOffset + r.byteLength); })());
const tb = readFileSync(new URL('../terrain.bin', dir));
const terrain = decodeTerrain(tb.buffer.slice(tb.byteOffset, tb.byteOffset + tb.byteLength));
const len = [0, 0, 0];
const runs: { st: number; m: number; x: number; z: number }[] = [];
for (const f of readdirSync(dir).filter((n) => /^t_-?\d+_-?\d+\.bin$/.test(n))) {
  const b = readFileSync(new URL(f, dir));
  const t = decodeTile(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
  const geo = roads.build(t, terrain);
  // tramvajové pásy podle stavu: plochy trojúhelníků s KIND.tram
  for (const g of geo) {
    if (!g) continue;
    const idx = g.index, P = g.position, R = g.road;
    for (let i = 0; i < idx.length; i += 3) {
      const a = idx[i], c = idx[i + 1], d = idx[i + 2];
      const code = Math.round(R[a * 4 + 3]);
      if ((code >> 8) !== KIND.tram) continue;
      const st = code & 64 ? TRACK.ballast : code & 128 ? TRACK.sett : TRACK.road;
      const ux = P[c * 3] - P[a * 3], uz = P[c * 3 + 2] - P[a * 3 + 2], vx = P[d * 3] - P[a * 3], vz = P[d * 3 + 2] - P[a * 3 + 2];
      const area = Math.abs(ux * vz - uz * vx) / 2;
      len[st] += area / 3.1; // délka = plocha / šířka pásu
      if (st !== TRACK.road) runs.push({ st, m: area / 3.1, x: P[a * 3], z: P[a * 3 + 2] });
    }
  }
}
const total = len[0] + len[1] + len[2];
console.log(`trať celkem ${(total / 1000).toFixed(1)} km: asfalt ${(len[1] / total * 100).toFixed(0)} %, kostky ${(len[2] / total * 100).toFixed(0)} %, štěrk ${(len[0] / total * 100).toFixed(0)} %`);
// shluky po 100 m
for (const st of [TRACK.ballast, TRACK.sett]) {
  const cells = new Map<string, { m: number; x: number; z: number }>();
  for (const r of runs) if (r.st === st) {
    const k = `${Math.floor(r.x / 100)},${Math.floor(r.z / 100)}`;
    const c = cells.get(k) ?? { m: 0, x: r.x, z: r.z };
    c.m += r.m; cells.set(k, c);
  }
  const top = [...cells.values()].sort((a, b) => b.m - a.m).slice(0, 12);
  console.log(st === TRACK.ballast ? 'štěrk:' : 'kostky:');
  for (const c of top) { const [lat, lon] = toLatLon(c.x, c.z); console.log(`  ${c.m.toFixed(0)} m  ${lat.toFixed(5)}, ${lon.toFixed(5)}`); }
}
// štěrk blízko centra (v ulicích bývá trať ve vozovce: podezřelé úseky)
if (process.argv.includes('--centre')) {
  const cells = new Map<string, { m: number; x: number; z: number }>();
  for (const r of runs) if (r.st === TRACK.ballast && Math.hypot(r.x, r.z) < 2500) {
    const k = `${Math.floor(r.x / 100)},${Math.floor(r.z / 100)}`;
    const c = cells.get(k) ?? { m: 0, x: r.x, z: r.z };
    c.m += r.m; cells.set(k, c);
  }
  for (const c of [...cells.values()].sort((a, b) => b.m - a.m).slice(0, 30)) { const [lat, lon] = toLatLon(c.x, c.z); console.log(`  centrum štěrk ${c.m.toFixed(0)} m  ${lat.toFixed(5)}, ${lon.toFixed(5)}`); }
}
// body štěrku poblíž zadaného místa (pro kameru): --near=lat,lon
const near = process.argv.find((a) => a.startsWith('--near='));
if (near) {
  const [la, lo] = near.slice(7).split(',').map(Number);
  const { toLocal } = await import('../../src/geo/proj');
  const [nx, nz] = toLocal(la, lo);
  const pts = runs.filter((r) => r.st === TRACK.ballast && Math.hypot(r.x - nx, r.z - nz) < 150).sort((a, b) => a.x - b.x);
  for (let i = 0; i < pts.length; i += Math.max(1, Math.floor(pts.length / 15))) { const [lat, lon] = toLatLon(pts[i].x, pts[i].z); console.log(`  bod štěrku ${lat.toFixed(6)}, ${lon.toFixed(6)}`); }
}
