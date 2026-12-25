// Kde terén přečnívá před líc nábřežní zdi: npx vite-node tests/dev/quay-cones.ts [--vypis]
// Počítá na trojúhelnících, které kreslí clipmapa (krok 10 m do 320 m, 20 m do 640 m), bez řezu a s řezem podle quayCut.ts.
import { readFileSync } from 'node:fs';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { bareShore, embankmentField, fitQuays } from '../../src/world/embankment';
import { between, promenadeLevels, quayProfile } from '../../src/world/promenades';
import { sampleHeight } from '../../src/world/heightfield';
import { QUAY_UNDER } from '../../src/world/quayCut';
import { Bridges } from '../../src/world/Bridges';
import { RiverMask } from '../../src/world/river';
import { fitSmichovQuayTerrain } from '../../src/world/smichovQuayProfile';
import { deepenLocks, lockSites } from '../../src/world/lockSites';
import { Terrain } from '../../src/world/Terrain';
import { readRiver } from '../../tools/lib/river-files.mjs';

const read = (f: string) => readFileSync('public/data/' + f);
const world = decodeBase(read('world/base.bin')), data = decodeTerrain(read('terrain.bin'));
const mask = new RiverMask(world.water, readRiver(), world.bbox);
fitSmichovQuayTerrain(data);
const before = { ...data, heights: data.heights.slice() };
const { river, tiles, crown } = fitQuays(data, world.water, world.bridges);
deepenLocks(data, mask, lockSites(mask));
const terrain = new Terrain(data, world.bbox, mask, 1);
const t0 = performance.now();
const field = embankmentField(river!, tiles, (x, z) => terrain.waterLevelNear(x, z, 16), new Bridges(world, terrain), crown)!;
console.log(`pole ${field.nx} × ${field.nz}, ${(performance.now() - t0).toFixed(0)} ms, ${(field.nx * field.nz * 4 / 1024).toFixed(0)} kB`);

const height = (ix: number, iz: number) => data.heights[iz * data.nx + ix];
const quay = (x: number, z: number, c: number) => {
  const ix = Math.max(0, Math.min(field.nx - 1, Math.round((x - field.x0) / field.cell))), iz = Math.max(0, Math.min(field.nz - 1, Math.round((z - field.z0) / field.cell)));
  return field.data[(iz * field.nx + ix) * 2 + c];
};
/** trojúhelník clipmapy (a → d → c, a → c → b) v bodě: výška, vzdálenost od líce, hladina */
function drawn(x: number, z: number, step: number): [number, number, number] {
  const k = step / data.cell, i = Math.floor((x - data.x0) / step), j = Math.floor((z - data.z0) / step);
  const u = (x - data.x0) / step - i, v = (z - data.z0) / step - j;
  const at = (f: (i: number, j: number) => number) => {
    const a = f(i, j), c = f(i + 1, j + 1);
    return u > v ? a + (f(i + 1, j) - a) * (u - v) + (c - a) * v : a + (f(i, j + 1) - a) * (v - u) + (c - a) * u;
  };
  const q = (n: number) => at((p, r) => quay(data.x0 + p * step, data.z0 + r * step, n));
  return [at((p, r) => height(p * k, r * k)), q(0), q(1)];
}

const bare = bareShore(river!).filter(({ a, b }) => Math.hypot(b.x - a.x, b.z - a.z) > 0.01);
const toBare = (x: number, z: number, list: typeof bare) => Math.min(...list.map(({ a, b }) => {
  const dx = b.x - a.x, dz = b.z - a.z, t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(x - a.x - dx * t, z - a.z - dz * t);
}));

const every = [...tiles.values()].flat();
/** díra patří nejbližšímu úseku */
const around = new Map(every.map((s) => [s, every.filter(({ a, b }) => Math.hypot(a.x - s.a.x, a.z - s.a.z) < 40 && Math.hypot(b.x - a.x, b.z - a.z) > 0.01)]));
const toWall = (x: number, z: number, s: typeof every[number]) => toBare(x, z, around.get(s)!);

// Koruna zdi po metru: vlnění proti průměru ±20 m, nejprudší sklon a schod mezi lícem a ulicí.
const rim = [...tiles.values()].flat().filter((s) => !s.island).flatMap((s) => {
  const w = s.width ?? 0;
  return Array.from({ length: Math.floor(s.b.s - s.a.s) }, (_, m) => {
    const v = between(s.a, s.b, m / (s.b.s - s.a.s)), { back } = quayProfile(v, w), land = (d: typeof data) => sampleHeight(d, v.x + v.nx * back, v.z + v.nz * back);
    return { s: v.s, x: v.x, z: v.z, old: land(before), y: crown(v.s, w), land: land(data) };
  });
}).sort((a, b) => a.s - b.s);
for (const key of ['old', 'y'] as const) {
  let sum = 0, most = 0, slope = 0;
  rim.forEach((p, i) => {
    const near = rim.slice(Math.max(0, i - 25), i + 26).filter((o) => Math.abs(o.s - p.s) <= 20), d = Math.abs(p[key] - near.reduce((a, o) => a + o[key], 0) / near.length);
    sum += d * d; most = Math.max(most, d);
    const q = rim[i + 5];
    if (q && q.s - p.s < 8) slope = Math.max(slope, Math.abs(q[key] - p[key]) / (q.s - p.s));
  });
  console.log(`koruna ${key === 'old' ? 'podle terénu' : 'srovnaná'}: vlnění ${Math.sqrt(sum / rim.length).toFixed(3)} m, nejvíc ${most.toFixed(2)} m, sklon do ${(slope * 100).toFixed(0)} %`);
}
const step = rim.map((p) => ({ ...p, d: p.y - p.land })), high = step.filter((p) => Math.abs(p.d) > 0.6);
console.log(`koruna proti ulici: přes 0,6 m ${high.length} z ${rim.length} m`, high.filter((p, i) => !i || p.s - high[i - 1].s > 15).map((p) => `${p.x.toFixed(0)},${p.z.toFixed(0)}: ${p.d.toFixed(1)}`).join('; '));
let raised = 0, most = 0;
data.heights.forEach((h, i) => { const d = h - before.heights[i]; if (d > 0.05) raised++; most = Math.max(most, d); });
console.log(`zvednuté uzly terénu: ${raised}, nejvíc o ${most.toFixed(2)} m`);
data.heights.forEach((h, i) => { const d = h - before.heights[i], x = data.x0 + (i % data.nx) * data.cell, z = data.z0 + Math.floor(i / data.nx) * data.cell; if (d > 2.5) console.log('  o', d.toFixed(1), x, z, 'na', h.toFixed(1), mask.isWater(x, z) ? 've vodě' : ''); });
if (process.argv.includes('--koruna')) process.exit();

interface Spot { x: number; z: number; s: number; peak: number; len: number; kind: string }
for (const step of [10, 20]) for (const cut of [false, true]) {
  const hits: Spot[] = [];
  const holes: number[][] = [];
  let wide = 0;
  let metres = 0;
  for (const s of [...tiles.values()].flat()) {
    const w = s.width ?? 0, len = s.b.s - s.a.s;
    metres += len;
    const close = bare.filter(({ a }) => Math.hypot(a.x - s.a.x, a.z - s.a.z) < 60);
    for (let m = 0.5; m < len; m++) {
      const t = m / len, v = { x: 0, z: 0, nx: 0, nz: 0, s: 0 };
      for (const k of ['x', 'z', 'nx', 'nz', 's'] as const) v[k] = s.a[k] + (s.b[k] - s.a[k]) * t;
      const front = s.island ? -1 : quayProfile(v, w).front, L = promenadeLevels(v, w, terrain);
      let peak = 0;
      // opačná chyba: díra v zemi za korunou zdi (obrubou ostrova)
      const back = s.island ? 0.8 : quayProfile(v, w).back;
      for (let d = back; cut && d < back + 12; d += 0.5) {
        const x = v.x + v.nx * d, z = v.z + v.nz * d;
        const [y, q, wl] = drawn(x, z, step);
        if (toWall(x, z, s) > d - 0.05 && q < 0 && y > wl - QUAY_UNDER) { holes.push([v.x, v.z, d]); if (d > back) wide++; }
      }
      for (let d = front - 0.1; d > -20; d -= 0.5) {
        const x = v.x + v.nx * d, z = v.z + v.nz * d;
        if (d < -1.5 && !mask.isWater(x, z)) break; // protější břeh nebo ostrov
        if (toBare(x, z, close) < -d) break; // svah přirozeného břehu
        const [y, q, wl] = drawn(x, z, step);
        if (cut && q < 0 && y > wl - QUAY_UNDER) continue;
        const cover = w && d > -1 ? L.outer + (L.inner - L.outer) * ((d + 1) / (front + 1)) : L.wl;
        peak = Math.max(peak, y - cover);
      }
      if (peak > 0.3) hits.push({ x: v.x, z: v.z, s: v.s, peak, len: 1, kind: s.island ? 'ostrov' : w ? 'náplavka' : 'zeď' });
    }
  }
  const spots: Spot[] = [];
  for (const h of hits) {
    const near = spots.find((p) => p.kind === h.kind && Math.abs(p.s + p.len - h.s) < 3 && Math.hypot(p.x - h.x, p.z - h.z) < p.len + 4);
    if (near) { near.len = h.s - near.s; near.peak = Math.max(near.peak, h.peak); } else spots.push({ ...h });
  }
  const by = ['zeď', 'náplavka', 'ostrov'].map((k) => `${k} ${spots.filter((p) => p.kind === k).length}`).join(', ');
  console.log(`krok ${step} m, ${cut ? 's řezem' : 'bez řezu'}: ${spots.length} míst (${by}), ${hits.length} m z ${metres.toFixed(0)} m, nejvyšší ${Math.max(0, ...hits.map((h) => h.peak)).toFixed(1)} m`);
  if (cut) console.log(`  díry za korunou: ${holes.length} vzorků, dál než 0,5 m ${wide} ${holes.slice(0, 60).map((h) => h.map((n) => n.toFixed(0)).join('/')).join(' ')}`);
  if (process.argv.includes('--vypis')) for (const p of spots) console.log(`  ${p.kind} ${p.x.toFixed(0)}, ${p.z.toFixed(0)}: ${p.len.toFixed(0)} m, výška ${p.peak.toFixed(1)} m`);
}
