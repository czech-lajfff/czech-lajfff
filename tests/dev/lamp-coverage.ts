// npx vite-node tests/dev/lamp-coverage.ts [--okoli=lat,lon,poloměr] [--seznam=N] [--tramvaj=Ječná,Vodičkova] [--bez-profilu]
// Pokrytí ulic veřejným osvětlením bez prohlížeče: stejné rozmístění jako ve hře (StreetLamps, budovy a voda ze skutečných
// dlaždic, parkování) po celé mapě. Osa ulice se projde po 6 m; tma = nejbližší lampa dál než 26 m.
// --tramvaj vypíše nejdelší souvislý tmavý úsek a největší vzdálenost od lampy v ulicích s tramvají, --bez-profilu lampy
// postaví i do průjezdu tramvají (stav před tramClearance.ts).
import { toLatLon, toLocal } from '../../src/geo/proj';
import { cityLamps } from '../lib/cityLamps';

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1];
const { lamps, tiles } = cityLamps(!process.argv.includes('--bez-profilu'));

const all = [...lamps['lampsById'].values()], CELL = 30, grid = new Map<string, { x: number; z: number }[]>();
for (const l of all) { const k = `${Math.floor(l.x / CELL)},${Math.floor(l.z / CELL)}`; (grid.get(k) ?? grid.set(k, []).get(k)!).push(l); }
const nearest = (x: number, z: number): number => {
  let d = Infinity;
  const ix = Math.floor(x / CELL), iz = Math.floor(z / CELL);
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) for (const l of grid.get(`${ix + dx},${iz + dz}`) ?? []) d = Math.min(d, Math.hypot(l.x - x, l.z - z));
  return d;
};

/** leží některý bod čáry p do r m od čáry q? */
function nearLine(p: ArrayLike<number>, q: ArrayLike<number>, r: number): boolean {
  for (let i = 0; i < p.length; i += 2) for (let j = 2; j < q.length; j += 2) {
    const ax = q[j - 2], az = q[j - 1], dx = q[j] - ax, dz = q[j + 1] - az, t = Math.max(0, Math.min(1, ((p[i] - ax) * dx + (p[i + 1] - az) * dz) / (dx * dx + dz * dz || 1)));
    if (Math.hypot(p[i] - ax - dx * t, p[i + 1] - az - dz * t) < r) return true;
  }
  return false;
}

const DARK = 26, STEP = 6;
interface Row { name: string; t: string; len: number; dark: number; at: [number, number] }
const streets = new Map<string, Row>(), types = new Map<string, { len: number; dark: number }>();
for (const t of tiles.values()) for (const r of t.roads) {
  if (r.tunnel || r.bp || !/^(trunk|primary|secondary|tertiary|unclassified|residential|living_street|pedestrian)$/.test(r.t)) continue;
  const name = r.name || `bez názvu ${r.id}`, row = streets.get(name) ?? { name, t: r.t, len: 0, dark: 0, at: [0, 0] };
  streets.set(name, row);
  const type = types.get(r.t) ?? { len: 0, dark: 0 }; types.set(r.t, type);
  for (let i = 0; i + 3 < r.p.length; i += 2) {
    const dx = r.p[i + 2] - r.p[i], dz = r.p[i + 3] - r.p[i + 1], len = Math.hypot(dx, dz), n = Math.max(1, Math.round(len / STEP));
    for (let k = 0; k < n; k++) {
      const x = r.p[i] + dx * (k + 0.5) / n, z = r.p[i + 1] + dz * (k + 0.5) / n, dark = nearest(x, z) > DARK;
      row.len += len / n; type.len += len / n;
      if (dark) { row.dark += len / n; type.dark += len / n; row.at = [x, z]; }
    }
  }
}
const rows = [...streets.values()].filter((r) => r.len >= 40), km = (m: number) => (m / 1000).toFixed(1);
console.log(`Lamp ${all.length}, ulic od 40 m: ${rows.length}`);
for (const [t, v] of types) console.log(`  ${t}: ${km(v.len)} km, ve tmě ${km(v.dark)} km (${(100 * v.dark / v.len).toFixed(1)} %)`);
console.log(`ulice zcela ve tmě: ${rows.filter((r) => r.dark > r.len * 0.95).length}, z víc než poloviny: ${rows.filter((r) => r.dark > r.len / 2).length}, s aspoň 40 m tmy: ${rows.filter((r) => r.dark >= 40).length}`);
for (const r of rows.sort((a, b) => b.dark - a.dark).slice(0, Number(arg('seznam') ?? 15)))
  console.log(`  ${r.name} (${r.t}): ${Math.round(r.dark)} z ${Math.round(r.len)} m, např. ${toLatLon(...r.at).map((v) => v.toFixed(5)).join(', ')}`);
// ulice s tramvají: souvislá tma podél osy (úseky v dlaždicích na sebe navazují koncovými body)
if (process.argv.some((a) => a.startsWith('--tramvaj'))) {
  const only = arg('tramvaj')?.split(','), runs = new Map<string, { len: number; run: number; far: number; dark: number }>();
  for (const t of tiles.values()) for (const r of t.roads) {
    if (!r.name || !r.tram && !t.rails.some((q) => q.t === 'tram' && nearLine(q.p, r.p, 9))) continue;
    if (r.tunnel || !/^(trunk|primary|secondary|tertiary|unclassified|residential|living_street|pedestrian)$/.test(r.t)) continue;
    const s = runs.get(r.name) ?? { len: 0, run: 0, far: 0, dark: 0 }; runs.set(r.name, s);
    let run = 0;
    for (let i = 0; i + 3 < r.p.length; i += 2) {
      const dx = r.p[i + 2] - r.p[i], dz = r.p[i + 3] - r.p[i + 1], len = Math.hypot(dx, dz), n = Math.max(1, Math.round(len / 2));
      for (let k = 0; k < n; k++) {
        const d = nearest(r.p[i] + dx * (k + 0.5) / n, r.p[i + 1] + dz * (k + 0.5) / n);
        s.len += len / n; s.far = Math.max(s.far, Math.min(d, 99));
        if (d > DARK) { run += len / n; s.dark += len / n; s.run = Math.max(s.run, run); } else run = 0;
      }
    }
  }
  const list = [...runs].filter(([, s]) => s.len >= 40), sum = (f: (s: { dark: number; len: number }) => number) => list.reduce((a, [, s]) => a + f(s), 0);
  console.log(`ulice s tramvají: ${list.length}, ${km(sum((s) => s.len))} km, ve tmě ${km(sum((s) => s.dark))} km, nejdelší tmavý úsek ${Math.max(...list.map(([, s]) => s.run)).toFixed(0)} m`);
  for (const [name, s] of list.filter(([n]) => !only || only.includes(n)).sort((a, b) => b[1].run - a[1].run).slice(0, only ? 99 : 12))
    console.log(`  ${name}: nejdelší tma ${s.run.toFixed(0)} m, nejdál od lampy ${s.far.toFixed(0)} m, délka ${s.len.toFixed(0)} m`);
}
const around = arg('okoli')?.split(',').map(Number);
if (around) {
  const [x, z] = toLocal(around[0], around[1]);
  for (const l of all.filter((o) => Math.hypot(o.x - x, o.z - z) < around[2])) console.log(`  lampa ${toLatLon(l.x, l.z).map((v) => v.toFixed(5)).join(', ')}, ${Math.hypot(l.x - x, l.z - z).toFixed(1)} m, styl ${l.style}`);
}
