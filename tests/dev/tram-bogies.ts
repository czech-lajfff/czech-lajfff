// Měření usazení tramvají na kolejích bez prohlížeče: vůz projede každou trasu GTFS po 5 m a měří se vzdálenost podvozků
// a náprav od osy koleje z OSM, dřív (střed na koleji, směr z tětivy trasy) a teď (`tramSeat.ts`). Počítá také, jak blízko
// se obrys vozu dostane k hraně nástupiště v zastávce. Použití: npx vite-node tests/dev/tram-bogies.ts [modul s curveTracks]
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { Polyline } from '../../src/core/util';
import type { RailRec } from '../../src/data/types';
import { decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import platforms from '../../src/data/tram-platforms.json';
import { HISTORIC_TRAM, TRAM_TYPES } from '../../src/transit/models';
import { offsetPolyline } from '../../src/transit/trackGeom';
import { mergeTransitData } from '../../src/transit/transitData';
import { railAxis, seatSections, TRAM_SEATS, type RailHit, type SeatPlan, type SectionPose } from '../../src/transit/tramSeat';
import { fitLetnaTile } from '../../src/roads/letnaPortal';

const curve = process.argv[2] ? (await import(path.resolve(process.argv[2]))).curveTracks as (r: readonly RailRec[]) => RailRec[] : null;
const world = 'public/data/world', CELL = 16;
const read = (f: string) => JSON.parse(readFileSync(f, 'utf8'));
const grid = new Map<string, Set<number[]>>();
for (const [tx, tz] of read(`${world}/index.json`).list as [number, number][]) {
  const f = path.join(world, tileFile(tx, tz));
  if (!existsSync(f)) continue;
  const tile = decodeTile(readFileSync(f));
  fitLetnaTile(tile);
  for (const r of curve ? curve(tile.rails) : tile.rails) {
    if (r.t !== 'tram') continue;
    for (let i = 0; i + 3 < r.p.length; i += 2) {
      const g = [r.p[i], r.p[i + 1], r.p[i + 2], r.p[i + 3]];
      for (let x = Math.floor((Math.min(g[0], g[2]) - 3) / CELL); x <= Math.floor((Math.max(g[0], g[2]) + 3) / CELL); x++)
        for (let z = Math.floor((Math.min(g[1], g[3]) - 3) / CELL); z <= Math.floor((Math.max(g[1], g[3]) + 3) / CELL); z++) {
          const k = `${x},${z}`, a = grid.get(k);
          if (a) a.add(g); else grid.set(k, new Set([g]));
        }
    }
  }
}
/** koleje do 3 m souběžné se směrem jako TramOverhead */
const rails = (x: number, z: number, h: number, cos2 = 0.7): RailHit[] => {
  const out: RailHit[] = [], sx = Math.sin(h), sz = Math.cos(h);
  for (const [ax, az, bx, bz] of grid.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`) ?? []) {
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    if (!l2 || (dx * sx + dz * sz) ** 2 < cos2 * l2) continue;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)), px = ax + t * dx, pz = az + t * dz;
    if ((px - x) ** 2 + (pz - z) ** 2 < 9) out.push({ x: px, z: pz, y: 0 });
  }
  return out;
};
const near = (x: number, z: number, h: number) => Math.min(...rails(x, z, h, 0.5).map((r) => Math.hypot(r.x - x, r.z - z)));

const { articulated, kt8, short } = TRAM_TYPES;
interface Kind { name: string; plan: SeatPlan; length: number; width: number; axle: number }
const kinds: Kind[] = [
  { name: 'T3', plan: TRAM_SEATS.short, length: short.carLength, width: 2.5, axle: 0.92 },
  { name: '14T', plan: TRAM_SEATS.articulated, length: articulated.carLength, width: 2.46, axle: 0.92 },
  { name: '52T', plan: TRAM_SEATS['52t'], length: 31.99, width: 2.5, axle: 0.92 },
  { name: '15T', plan: TRAM_SEATS['15t'], length: TRAM_TYPES['15t'].carLength, width: 2.46, axle: 0.92 },
  { name: 'KT8', plan: TRAM_SEATS.kt8, length: kt8.carLength, width: 2.46, axle: 0.92 },
  { name: 'historická', plan: TRAM_SEATS.historicMotor, length: HISTORIC_TRAM.motorLength, width: HISTORIC_TRAM.width, axle: 0 },
];
const only = process.argv[3];
const point = (p: SectionPose, dz: number, dx = 0) => ({ x: p.x + Math.sin(p.h) * dz + Math.cos(p.h) * dx, z: p.z + Math.cos(p.h) * dz - Math.sin(p.h) * dx });
/** dřívější usazení: tuhý vůz, střed na nejbližší koleji, směr z tětivy trasy */
function before(track: Polyline, s: number, k: Kind): SectionPose[] {
  const [x, z, h0] = track.sample(s), [fx, fz] = track.sample(s + k.length / 2), [bx, bz] = track.sample(s - k.length / 2);
  const h = Math.atan2(fx - bx, fz - bz) || h0, hit = rails(x, z, h).sort((a, b) => (a.x - x) ** 2 + (a.z - z) ** 2 - (b.x - x) ** 2 - (b.z - z) ** 2)[0] ?? { x, z };
  return k.plan.sections.map((c) => { const m = (c.z0 + c.z1) / 2; return { ...point({ x: hit.x, z: hit.z, h }, m), h }; });
}
/** dřívější články v Ultra: konce na trase posunuté jako střed vozu */
function beforeUltra(track: Polyline, s: number, k: Kind): SectionPose[] {
  const [x, z] = track.sample(s), mid = before(track, s, k), c = k.plan.sections, i = c.length >> 1, m = point(mid[i], -(c[i].z0 + c[i].z1) / 2);
  return c.map((q) => { const [ax, az] = track.sample(s + q.z1), [bx, bz] = track.sample(s + q.z0); return { x: (ax + bx) / 2 + m.x - x, z: (az + bz) / 2 + m.z - z, h: Math.atan2(ax - bx, az - bz) }; });
}
const now = (track: Polyline, s: number, k: Kind, memory?: Parameters<typeof railAxis>[6]) => seatSections(k.plan, railAxis((t) => track.sample(t), track.length, s, k.plan.half, rails, undefined, memory));

const edges: { p: number[]; x: number; z: number }[] = (platforms as { entries: { p: number[] }[] }).entries.map(({ p }) => {
  let x = 0, z = 0; for (let i = 0; i < p.length; i += 2) { x += p[i]; z += p[i + 1]; }
  return { p, x: x / (p.length / 2), z: z / (p.length / 2) };
});
/** nejmenší mezera mezi bokem vozu a hranou nástupiště (záporná = vůz zasahuje do nástupiště) */
function gap(poses: SectionPose[], k: Kind): number {
  let best = Infinity;
  const c = poses[poses.length >> 1];
  for (const e of edges) {
    if (Math.hypot(e.x - c.x, e.z - c.z) > 80) continue;
    const n = e.p.length;
    poses.forEach((p, i) => {
      const len = (k.plan.sections[i].z1 - k.plan.sections[i].z0) / 2;
      for (const side of [-1, 1]) for (let u = -len; u <= len; u += 0.5) {
        const q = point(p, u, side * k.width / 2);
        let d = Infinity, inside = false;
        for (let a = 0, b = n - 2; a < n; b = a, a += 2) {
          const ax = e.p[a], az = e.p[a + 1], bx = e.p[b], bz = e.p[b + 1], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
          const t = Math.max(0, Math.min(1, ((q.x - ax) * dx + (q.z - az) * dz) / l2));
          d = Math.min(d, Math.hypot(q.x - ax - t * dx, q.z - az - t * dz));
          if ((az > q.z) !== (bz > q.z) && q.x < (bx - ax) * (q.z - az) / (bz - az) + ax) inside = !inside;
        }
        best = Math.min(best, inside ? -d : d);
      }
    });
  }
  return best;
}

const tr = mergeTransitData(read('public/data/transit.json'), read('public/data/transit-osm.json'));
const tracks: { track: Polyline; stops: number[]; name: string }[] = [], seen = new Set<string>();
for (const r of tr.routes) if (r.mode === 'tram') for (const v of r.variants) {
  const key = v.shape.join(',');
  if (seen.has(key)) continue;
  seen.add(key);
  const track = new Polyline(offsetPolyline(v.shape, 1.6));
  tracks.push({ track, name: `${r.short}/${v.dir}`, stops: v.stops.map((s: { x: number; z: number }) => track.project(s.x, s.z).s) });
}
// --plynulost: vůz jede po 0,5 m a hledá se posun do strany, který nepatří k jízdě (přeskok na jinou kolej)
if (process.argv.includes('--plynulost')) {
  for (const k of kinds.filter((k) => !only || k.name === only)) {
    const jumps = { before: 0, now: 0 }, visited = new Set<string>();
    let steps = 0, worst = 0, where = '', bogies = 0, off = 0, lags = 0, lagsBefore = 0, lag = 0, lagAt = '';
    for (const { track, name } of tracks) {
      let last: Record<'before' | 'now', SectionPose[]> | null = null;
      const memory = {};
      for (let s = k.length / 2; s < track.length - k.length / 2; s += 0.5) {
        const [x, z, h] = track.sample(s), cell = `${Math.round(x)},${Math.round(z)},${Math.round(h * 4)}`;
        if (visited.has(cell) || !rails(x, z, h).length) { last = null; continue; }
        if (s % 2 === 0) visited.add(cell);
        const next = { before: before(track, s, k), now: now(track, s, k, memory) };
        next.now.forEach((p, i) => { const c = k.plan.sections[i]; for (const b of c.bogies) { const q = point(p, b - (c.z0 + c.z1) / 2); bogies++; if (near(q.x, q.z, p.h) > 0.1) off++; } });
        if (last) {
          steps++;
          const c = next.now.length >> 1, [along, old] = (['now', 'before'] as const).map((how) => Math.abs(Math.hypot(next[how][c].x - last![how][c].x, next[how][c].z - last![how][c].z) - 0.5));
          if (along > 0.25) lags++;
          if (old > 0.25) lagsBefore++;
          if (along > lag) { lag = along; lagAt = `${name} ${x.toFixed(0)},${z.toFixed(0)}`; }
          for (const how of ['before', 'now'] as const) {
            const side = Math.max(...next[how].map((p, i) => { const q = last![how][i], dx = p.x - q.x, dz = p.z - q.z; return Math.abs(dx * Math.cos((p.h + q.h) / 2) - dz * Math.sin((p.h + q.h) / 2)); }));
            if (side > 0.25) { jumps[how]++; if (how === 'now' && side > worst) { worst = side; where = `${name} ${x.toFixed(0)},${z.toFixed(0)}`; } }
          }
        }
        last = next;
      }
    }
    console.log(`${k.name}: ${steps} kroků po 0,5 m, posun do strany nad 25 cm dřív ${jumps.before}×, teď ${jumps.now}×, největší ${worst.toFixed(2)} m (${where}); krok středu vozu se od 0,5 m liší o víc než 25 cm dřív ${lagsBefore}×, teď ${lags}×, nejvíc o ${lag.toFixed(2)} m (${lagAt}); za jízdy i s přechody mezi kolejemi podvozků nad 10 cm ${(100 * off / bogies).toFixed(2)} %`);
  }
  process.exit(0);
}
const q = (a: number[], f: number) => a.length ? a[Math.min(a.length - 1, Math.floor(f * a.length))] : NaN;
console.log(`tras ${tracks.length}, koleje ${curve ? 'uhlazené' : 'z OSM'}`);
console.log('vůz        usazení  co        poloh    > 10 cm   p95     p99    nejvíc (kde)');
for (const k of kinds) {
  if (only && k.name !== only) continue;
  const acc = new Map<string, { d: number; at: string }[]>(), visited = new Set<string>();
  const edge = { closer: 0, stops: 0, worst: 0, at: '', before: Infinity, after: Infinity };
  for (const { track, stops, name } of tracks) {
    for (let s = k.length / 2; s < track.length - k.length / 2; s += 5) {
      const [x, z, h] = track.sample(s), cell = `${Math.round(x / 2)},${Math.round(z / 2)},${Math.round(h * 4)}`;
      if (visited.has(cell) || !rails(x, z, h).length) continue;
      visited.add(cell);
      for (const [how, poses] of [['před', before(track, s, k)], ['Ultra před', beforeUltra(track, s, k)], ['po', now(track, s, k)]] as const) {
        poses.forEach((p, i) => {
          const c = k.plan.sections[i], m = (c.z0 + c.z1) / 2, put = (what: string, z: number) => {
            const o = point(p, z - m), d = near(o.x, o.z, p.h), key = `${how}|${what}`;
            if (d === Infinity) return;
            const a = acc.get(key) ?? []; a.push({ d, at: `${name} ${o.x.toFixed(0)},${o.z.toFixed(0)}` }); acc.set(key, a);
          };
          for (const b of [...c.bogies, ...(k.plan.jacobs && i < k.plan.sections.length - 1 ? [c.z0] : [])]) {
            put('podvozky', b);
            if (k.axle) { put('nápravy', b + k.axle); put('nápravy', b - k.axle); }
          }
        });
      }
    }
    if (k.name !== 'historická') for (const s of stops) {
      const front = Math.min(track.length, Math.max(k.length, s)), mid = front - k.length / 2, a = Math.min(gap(before(track, mid, k), k), gap(beforeUltra(track, mid, k), k)), b = gap(now(track, mid, k), k);
      if (a === Infinity && b === Infinity) continue;
      edge.stops++;
      edge.before = Math.min(edge.before, a); edge.after = Math.min(edge.after, b);
      if (b < 0.3 && b < a - 0.02) { edge.closer++; if (process.env.DETAIL) console.log('  blíž', k.name, name, track.sample(mid).slice(0, 2).map(Math.round).join(','), a.toFixed(2), '→', b.toFixed(2)); if (a - b > edge.worst) { edge.worst = a - b; edge.at = `${name} ${track.sample(mid).slice(0, 2).map(Math.round)} ${a.toFixed(2)} → ${b.toFixed(2)}`; } }
    }
  }
  for (const [key, a] of acc) {
    a.sort((x, y) => x.d - y.d);
    const [how, what] = key.split('|'), d = a.map((e) => e.d), top = a[a.length - 1];
    console.log(k.name.padEnd(10), how.padEnd(10), what.padEnd(9), String(a.length).padStart(6), `${(d.filter((v) => v > 0.1).length / d.length * 100).toFixed(2)} %`.padStart(9), q(d, 0.95).toFixed(3).padStart(7), q(d, 0.99).toFixed(3).padStart(7), top.d.toFixed(3).padStart(7), `(${top.at})`);
  }
  if (process.env.DETAIL) for (const e of acc.get('po|podvozky')!) if (e.d > 0.1) console.log('  mimo', k.name, e.at, e.d.toFixed(2));
  if (edge.stops) console.log(`${k.name.padEnd(10)} zastávky s nástupištěm ${edge.stops}: mezera k hraně nejméně ${edge.before.toFixed(2)} → ${edge.after.toFixed(2)} m, blíž než dřív (o > 2 cm a pod 30 cm) ${edge.closer}, nejvíc o ${edge.worst.toFixed(2)} m ${edge.at}`);
}
