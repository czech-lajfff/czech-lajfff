// Koleje a nástupiště nádraží: jízdní cesty vlaků po skutečných kolejích z OSM a obrysy nástupišť mezi kolejemi.
//   npx vite-node tools/build-rail-yards.ts [--osm=data-raw/osm.json]   (po každé změně transit.json, transit-osm.json nebo OSM)
// Odečtené z podkladů ČÚZK a ručně vedené jsou src/data/railPlatformEnds.json a railLevels.json; tenhle skript je nepíše.
// Vstup tools/data/rail-yards.json, výstup src/data/railPlatforms.json a src/transit/railPaths.json. Hrana nástupiště leží 1,67 m od osy koleje.
import { readFileSync, writeFileSync } from 'node:fs';
import type { TransitData } from '../src/data/types';
import { Polyline, pointInRing, simplifyLine } from '../src/core/util';
import { mergeTransitData } from '../src/transit/transitData';
import { curveTracks } from '../src/roads/trackCurves';
import { railTrack } from '../src/transit/trackGeom';
import { toLocal } from './lib/proj.mjs';

type P = [number, number];
interface Way { id: number; p: P[]; nodes: number[]; surface: boolean }
interface Shape { tags: Record<string, string>; id: number; p: P[] }
interface PlatformSpec { ref: string; left?: number; right?: number; back?: number; at: number }
interface Yard {
  name: string; station: string; box: [number, number, number, number]; height: number;
  axis: { at: P; dir: P }; platforms: PlatformSpec[]; lines: { short: string[]; arrive?: number[]; depart?: number[]; through?: [number[], number[]] }[];
}
const EDGE = 1.67;
/** hrany se počítají i za konce nástupiště (m podél osy): kde opravdu končí, říká railPlatformEnds.json z ortofota ČÚZK */
const REACH = 275;
const read = (f: string) => JSON.parse(readFileSync(f, 'utf8'));
const osmPath = process.argv.find((a) => a.startsWith('--osm='))?.slice(6) ?? 'data-raw/osm.json';
const { yards } = read('tools/data/rail-yards.json') as { yards: Yard[] };
const raw = read(osmPath), elements = raw.elements ?? raw;
const transit = mergeTransitData(read('public/data/transit.json') as TransitData, read('public/data/transit-osm.json'));
const round = (v: number) => Math.round(v * 100) / 100;

function buildYard(yard: Yard) {
  const [x0, z0, x1, z1] = yard.box, pad = 120;
  const ways: Way[] = elements.filter((e: any) => e.type === 'way' && e.tags?.railway === 'rail').map((e: any) => ({
    id: e.id, nodes: e.nodes, surface: !e.tags.tunnel, p: e.geometry.map((g: any) => toLocal(g.lat, g.lon) as P),
  })).filter((w: Way) => w.p.some(([x, z]) => x > x0 - pad && x < x1 + pad && z > z0 - pad && z < z1 + pad));

  // stejné oblouky, jaké kreslí silnice; body navíc dostanou vlastní uzly
  let extra = -1;
  curveTracks(ways.map((w) => w.p.flat())).forEach((c, i) => {
    const w = ways[i], id = new Map(w.p.map((q, k) => [q.join(), w.nodes[k]])), p: P[] = [];
    for (let k = 0; k < c.length; k += 2) p.push([c[k], c[k + 1]]);
    w.nodes = p.map((q) => id.get(q.join()) ?? extra--); w.p = p;
  });

  // graf: uzel = bod OSM, stav hledání = projetá hrana ve směru; na výhybce se vlak nestočí o víc než 25°
  const at = new Map<number, P>(), out = new Map<number, number[]>();
  for (const w of ways) w.nodes.forEach((n, i) => {
    at.set(n, w.p[i]);
    const list = out.get(n) ?? [];
    if (i) list.push(w.nodes[i - 1]);
    if (i + 1 < w.nodes.length) list.push(w.nodes[i + 1]);
    out.set(n, list);
  });
  const nearest = (x: number, z: number) => {
    let best = { d: Infinity, a: 0, b: 0, q: [x, z] as P };
    for (const w of ways) for (let i = 1; i < w.p.length; i++) {
      const [ax, az] = w.p[i - 1], ex = w.p[i][0] - ax, ez = w.p[i][1] - az, l2 = ex * ex + ez * ez || 1;
      const u = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / l2)), q: P = [ax + ex * u, az + ez * u], d = Math.hypot(x - q[0], z - q[1]);
      if (d < best.d) best = { d, a: w.nodes[i - 1], b: w.nodes[i], q };
    }
    return best;
  };
  type Spot = ReturnType<typeof nearest>;
  const dist = (a: P, b: P) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  /** nejkratší cesta po kolejích mezi dvěma místy na koleji */
  const route = (from: Spot, to: Spot): { p: P[]; length: number } | null => {
    if (from.a === to.a && from.b === to.b) return { p: [from.q, to.q], length: dist(from.q, to.q) };
    const key = (a: number, b: number) => `${a}>${b}`;
    const cost = new Map<string, number>(), prev = new Map<string, string | null>(), open: [number, number, number][] = [];
    const put = (c: number, a: number, b: number, via: string | null) => { const k = key(a, b); if (c < (cost.get(k) ?? Infinity)) { cost.set(k, c); prev.set(k, via); open.push([c, a, b]); } };
    put(dist(from.q, at.get(from.a)!), from.b, from.a, null);
    put(dist(from.q, at.get(from.b)!), from.a, from.b, null);
    let end: string | null = null, length = Infinity;
    while (open.length) {
      let k = 0;
      for (let i = 1; i < open.length; i++) if (open[i][0] < open[k][0]) k = i;
      const [c, a, b] = open.splice(k, 1)[0], self = key(a, b);
      if (c > cost.get(self)! || c >= length) continue;
      const A = at.get(a)!, B = at.get(b)!, hx = B[0] - A[0], hz = B[1] - A[1], hl = Math.hypot(hx, hz) || 1;
      for (const n of out.get(b)!) {
        const N = at.get(n)!, nx = N[0] - B[0], nz = N[1] - B[1], nl = Math.hypot(nx, nz) || 1;
        if ((hx * nx + hz * nz) / hl / nl < Math.cos(25 * Math.PI / 180)) continue;
        if ((b === to.a && n === to.b) || (b === to.b && n === to.a)) {
          const total = c + dist(B, to.q);
          if (total < length) { length = total; end = self; }
        }
        put(c + nl, b, n, self);
      }
    }
    if (!end) return null;
    const p: P[] = [to.q];
    for (let k: string | null = end; k; k = prev.get(k)!) p.push(at.get(Number(k.split('>')[1]))!);
    p.push(from.q);
    return { p: p.reverse(), length };
  };

  // příčný řez nádražím: kolej podle odstupu od osy
  const { at: [ox, oz], dir: [ux, uz] } = yard.axis, nx = -uz, nz = ux;
  const local = ([x, z]: P): P => [(x - ox) * ux + (z - oz) * uz, (x - ox) * nx + (z - oz) * nz];
  const world = (s: number, o: number): P => [ox + ux * s + nx * o, oz + uz * s + nz * o];
  const cut = (s: number): number[] => ways.flatMap((w) => w.p.slice(1).flatMap((b, i) => {
    const [as, ao] = local(w.p[i]), [bs, bo] = local(b);
    return as !== bs && (as - s) * (bs - s) <= 0 ? [ao + (bo - ao) * (s - as) / (bs - as)] : [];
  })).sort((a, b) => a - b);

  const platforms = yard.platforms.map(({ ref, left, right, back, at: mid }) => {
    const L: P[] = [], R: P[] = [];
    const trace = (dir: 1 | -1) => {
      let l = left, r = right;
      for (let s = mid; Math.abs(s) <= REACH; s += dir * 2) {
        const o = cut(s), l0 = l, r0 = r;
        if (l !== undefined) l = o.reduce((b, v) => (Math.abs(v - l!) < Math.abs(b - l!) ? v : b), Infinity);
        if (r !== undefined) r = o.reduce((b, v) => (Math.abs(v - r!) < Math.abs(b - r!) ? v : b), Infinity);
        // kolej odbočující dovnitř nástupiště hranu posune
        if (l !== undefined && r !== undefined) for (const v of o) { if (v > l + 0.05 && v < l + 3.2) l = v; if (v < r - 0.05 && v > r - 3.2) r = v; }
        // kolej končí nebo se sousední koleje sbíhají: dál nástupiště být nemůže
        if (Math.abs((l ?? 0) - (l0 ?? 0)) > 3.3 && s !== mid || Math.abs((r ?? 0) - (r0 ?? 0)) > 3.3 && s !== mid || (l !== undefined && r !== undefined && r - l < 2 * EDGE + 1)) break;
        const a = l !== undefined ? l + EDGE : r! - EDGE - back!, b = r !== undefined ? r - EDGE : l! + EDGE + back!;
        if (dir > 0 || s !== mid) { (dir > 0 ? L.push : L.unshift).call(L, [s, a]); (dir > 0 ? R.push : R.unshift).call(R, [s, b]); }
      }
    };
    trace(1); trace(-1);
    // řezy [levá hrana, pravá hrana]; vynechá ty, které leží na spojnici sousedních (3 cm)
    const off = (q: P[], i: number, a: number, b: number) => Math.abs(q[a][1] + (q[b][1] - q[a][1]) * (q[i][0] - q[a][0]) / (q[b][0] - q[a][0]) - q[i][1]);
    const rows = [0];
    for (let i = 0; i < L.length - 1;) {
      let j = i + 1;
      const fits = (k: number) => { for (let m = i + 1; m < k; m++) if (off(L, m, i, k) > 0.03 || off(R, m, i, k) > 0.03) return false; return true; };
      while (j + 1 < L.length && fits(j + 1)) j++;
      rows.push(j); i = j;
    }
    const width = L.map((a, i) => R[i][1] - a[1]);
    console.log(`nástupiště ${ref}: hrany ${L[0][0]} až ${L[L.length - 1][0]} m, šířka ${Math.min(...width).toFixed(1)}–${Math.max(...width).toFixed(1)} m, řezů ${rows.length}`);
    return { ref, rows: rows.map((i) => [...world(L[i][0], L[i][1]), ...world(R[i][0], R[i][1])].map(round)), ...(left === undefined ? { wall: 'l' } : {}) };
  });

  // podchody z OSM: kde vedou pod nástupištěm, tam na něj lidé přicházejí; přechody přes povrchové koleje jsou jen služební
  const shapes: Shape[] = elements.filter((e: any) => e.type === 'way' && e.geometry && (e.tags?.highway || e.tags?.building)).map((e: any) => ({ tags: e.tags, id: e.id, p: e.geometry.map((g: any) => toLocal(g.lat, g.lon) as P) }))
    .filter((w: Shape) => w.p.some(([x, z]) => x > x0 && x < x1 && z > z0 && z < z1));
  const hit = (a: P, b: P, c: P, d: P): P | null => {
    const D = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0]), t = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / D, u = ((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / D;
    return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] : null;
  };
  const hits = (p: P[], q: P[]): P[] => p.slice(1).flatMap((b, i) => q.slice(1).flatMap((d, j) => { const at = hit(p[i], b, q[j], d); return at ? [at] : []; }));
  const under = shapes.filter((w) => w.tags.highway === 'footway' && w.tags.tunnel), roofs = shapes.filter((w) => w.tags.building === 'roof');
  const surface = ways.filter((w) => w.surface);
  const service = shapes.filter((w) => w.tags.highway && !w.tags.tunnel && !w.tags.bridge && surface.some((r) => hits(w.p, r.p).length)).map((w) => w.id);
  const equipped = platforms.map((platform) => {
    const mid = platform.rows.map(([a, b, c, d]) => [(a + c) / 2, (b + d) / 2] as P);
    const exits = under.flatMap((w) => hits(mid, w.p)).sort((a, b) => a[1] - b[1]).filter((q, i, all) => !i || dist(q, all[i - 1]) > 5).map((q) => q.map(round));
    // úseky pod zastřešením (m podél osy); vysoká hala zářivky neunese, pod ní stojí stožáry
    const roofed: P[] = [];
    for (let s = Math.ceil(local(mid[0])[0]); s <= local(mid[mid.length - 1])[0]; s++) {
      const i = Math.max(1, mid.findIndex((q) => local(q)[0] >= s)), [as] = local(mid[i - 1]), [bs] = local(mid[i]), t = (s - as) / (bs - as);
      const q: P = [mid[i - 1][0] + (mid[i][0] - mid[i - 1][0]) * t, mid[i - 1][1] + (mid[i][1] - mid[i - 1][1]) * t], last = roofed[roofed.length - 1];
      if (!roofs.some((r) => pointInRing(...q, r.p.flat()))) continue;
      if (last && last[1] === s - 1) last[1] = s; else roofed.push([s, s]);
    }
    console.log(`nástupiště ${platform.ref}: podchodů ${exits.length}, zastřešení ${roofed.map((q) => q.join(' až ')).join(', ')}`);
    return { ...platform, exits, roofed };
  });

  const paths: number[][] = [], lines: Record<string, { path: number; from: number; to: number; add: number }> = {}, seen = new Map<string, number>();
  for (const r of transit.routes) if (r.mode === 'rail') for (const v of r.variants) {
    const stop = v.stops.find((s) => s.id.startsWith(yard.station + 'Z') || s.name === yard.name);
    if (!stop) continue;
    // linka tu končí, začíná, nebo projíždí
    const spec = yard.lines.find((l) => l.short.includes(r.short)), k = v.stops.indexOf(stop);
    const tracks = k === v.stops.length - 1 ? spec?.arrive : k === 0 ? spec?.depart : spec?.through?.[v.dir];
    if (!tracks) throw new Error(`${r.short}/${v.dir}: chybí kolej`);
    const p = railTrack(v.shape, v.railOff ?? [0, 2]), n = p.length / 2;
    const inside = (i: number) => p[i * 2] > x0 && p[i * 2] < x1 && p[i * 2 + 1] > z0 && p[i * 2 + 1] < z1;
    let i0 = 0, i1 = n - 1;
    while (i0 < n && !inside(i0)) i0++;
    while (i1 > i0 && !inside(i1)) i1--;
    // hranice výřezu: průjezdná linka se napojí na bod trasy těsně za ním
    const from = i0 ? nearest(p[i0 * 2 - 2], p[i0 * 2 - 1]) : null, to = i1 < n - 1 ? nearest(p[i1 * 2 + 2], p[i1 * 2 + 3]) : null;
    let best: { p: P[]; length: number; o: number } | null = null;
    for (const o of tracks) {
      const q = world(0, cut(0).reduce((b, c) => (Math.abs(c - o) < Math.abs(b - o) ? c : b))), mid = nearest(...q);
      const a = from ? route(from, mid) : { p: [mid.q], length: 0 }, b = to ? route(mid, to) : { p: [mid.q], length: 0 };
      if (a && b) { best = { p: [...a.p, ...b.p.slice(1)], length: a.length + b.length, o }; break; }
    }
    if (!best) throw new Error(`${r.short}/${v.dir}: na kolej ${tracks} nevede cesta`);
    const flat = simplifyLine(best.p.filter((q, i) => !i || dist(q, best!.p[i - 1]) > 0.05).flat(), 0.012).map(round), text = flat.join();
    let path = seen.get(text);
    if (path === undefined) { seen.set(text, path = paths.length); paths.push(flat); }
    const old = new Polyline(p), a = i0 ? i0 - 1 : 0, b = i1 < n - 1 ? i1 + 1 : n - 1;
    lines[`${r.id}|${v.dir}`] = { path, from: a, to: b, add: round(best.length - (old.cum[b] - old.cum[a])) };
    console.log(`${r.short}/${v.dir} kolej ${best.o}, ${best.length.toFixed(0)} m, o ${lines[`${r.id}|${v.dir}`].add} m jinak, napojení ${from?.d.toFixed(2) ?? '–'} a ${to?.d.toFixed(2) ?? '–'} m`);
  }
  return { name: yard.name, box: yard.box, height: yard.height, axis: [ox, oz, ux, uz], service, platforms: equipped, paths, lines };
}

const out = yards.map(buildYard);
const save = (file: string, rows: unknown[]) => writeFileSync(file, `{"source":${JSON.stringify('© OpenStreetMap contributors, ODbL 1.0')},"yards":[\n${rows.map((r) => JSON.stringify(r)).join(',\n')}\n]}\n`);
save('src/data/railPlatforms.json', out.map(({ name, box, height, axis, service, platforms }) => ({ name, box, height, axis, service, platforms })));
save('src/transit/railPaths.json', out.map(({ name, paths, lines }) => ({ name, paths, lines })));
