// Odchylka tramvají od kreslených kolejí a protisměrných vozů od sebe. npx vite-node tests/dev/tram-offset.ts
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { curveTracks } from '../../src/roads/trackCurve';
import { offsetPolyline } from '../../src/transit/trackGeom';
import { Polyline } from '../../src/core/util';
import { tramTrack } from '../../src/transit/tramTrack';
import type { TransitData } from '../../src/data/types';

const data = JSON.parse(readFileSync('public/data/transit.json', 'utf8')) as TransitData, dir = 'public/data/world';
const grid = new Map<string, number[][]>(), CELL = 50, dists: Record<string, number[]> = {};
for (const [tx, tz] of JSON.parse(readFileSync(path.join(dir, 'index.json'), 'utf8')).list as [number, number][]) {
  const f = path.join(dir, tileFile(tx, tz));
  if (existsSync(f)) for (const r of curveTracks(decodeTile(readFileSync(f)).rails)) if (r.t === 'tram') for (let i = 0; i + 3 < r.p.length; i += 2) {
    const k = Math.floor((r.p[i] + r.p[i + 2]) / 2 / CELL) + ',' + Math.floor((r.p[i + 1] + r.p[i + 3]) / 2 / CELL), sg = [r.p[i], r.p[i + 1], r.p[i + 2], r.p[i + 3]];
    grid.has(k) ? grid.get(k)!.push(sg) : grid.set(k, [sg]);
  }
}
const near = (x: number, z: number) => { const o: number[][] = [], cx = Math.floor(x / CELL), cz = Math.floor(z / CELL); for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) o.push(...grid.get(`${cx + a},${cz + b}`) ?? []); return o; };
const seen = new Set<string>(), bad: Record<string, Map<string, number>> = {};
const opps: Record<string, Map<string, number>> = {};
const opposite: Record<string, [number, number]> = {};
const variants = data.routes.filter((r) => r.mode === 'tram').flatMap((r) => r.variants.map((v) => ({ ...v, route: r.id }))).filter((v) => v.shape.length >= 4 && !seen.has(v.shape.join()) && seen.add(v.shape.join()));
const METHODS: Record<string, (v: (typeof variants)[number]) => number[]> = { pevny: (v) => offsetPolyline(v.shape, 1.6), koleje: (v) => tramTrack({ id: v.route }, v) };
for (const [name, make] of Object.entries(METHODS)) {
  const all: number[] = dists[name] = [], where = bad[name] = new Map(), pts = new Map<string, number[][]>(), rows: number[][] = [];
  for (const v of variants) {
    const t = new Polyline(make(v));
    for (let s = 0; s < t.length; s += 5) {
      const [x, z, h] = t.sample(s), ux = Math.sin(h), uz = Math.cos(h);
      let best = 15;
      for (const [ax, az, bx, bz] of near(x, z)) { const ex = bx - ax, ez = bz - az, u = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1))); best = Math.min(best, Math.hypot(x - ax - u * ex, z - az - u * ez)); }
      if (best < 15) { all.push(best); if (best > 1) { const k = `${Math.round(x / 100) * 100};${Math.round(z / 100) * 100}`; where.set(k, (where.get(k) ?? 0) + 1); } }
      const p = [x, z, ux, uz], k = `${Math.floor(x / 8)},${Math.floor(z / 8)}`; rows.push(p); pts.has(k) ? pts.get(k)!.push(p) : pts.set(k, [p]);
    }
  }
  let close = 0; const opp = opps[name] = new Map<string, number>();
  for (const [x, z, ux, uz] of rows) {
    const cx = Math.floor(x / 8), cz = Math.floor(z / 8); let hit = false;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const q of pts.get(`${cx + a},${cz + b}`) ?? []) if (q[2] * ux + q[3] * uz < -0.9) { const dx = q[0] - x, dz = q[1] - z; if (Math.abs(dx * uz - dz * ux) < 2.2 && Math.abs(dx * ux + dz * uz) < 2.6) hit = true; }
    if (hit) { close++; const k = `${Math.round(x / 100) * 100};${Math.round(z / 100) * 100}`; opp.set(k, (opp.get(k) ?? 0) + 1); }
  }
  opposite[name] = [close, rows.length];
}
for (const [n, a] of Object.entries(dists)) { a.sort((p, q) => p - q); const q = (f: number) => a[Math.floor(a.length * f)].toFixed(2); console.log(n, `n ${a.length} median ${q(0.5)} p90 ${q(0.9)} p99 ${q(0.99)} nad 1 m ${(a.filter((d) => d > 1).length / a.length * 100).toFixed(1)} % · protisměr blíž než 2,2 m ${(opposite[n][0] / opposite[n][1] * 100).toFixed(1)} %`, [...bad[n]].sort((p, q) => q[1] - p[1]).slice(0, 8).map(([k, c]) => `${k}×${c}`).join(' ')); }
for (const [n, m] of Object.entries(opps)) console.log(n, 'protisměr:', [...m].sort((p, q) => q[1] - p[1]).slice(0, 30).map(([k, c]) => `${k}×${c}`).join(' '));
