// Měření odchylky vlaku od koleje z OSM (#116) bez prohlížeče: pro každou variantu vlakové linky postaví kolej
// jako hra (pevný posun 2 m z #101 a posun po úsecích `railOff` z transit-osm.json) a každých 5 m změří vzdálenost
// od nejbližší koleje railway=rail z dlaždic světa. Úseky dělí podle kolejí u osy GTFS: jednokolejka (jediná
// rovnoběžná kolej do 1 m od osy), dvoukolejka (koleje vlevo i vpravo do 3 m) a ostatní (nádraží, souběhy).
// Použití: npx vite-node tests/dev/rail-offset.ts [cesta/k/transit.json] [adresář dlaždic]
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { RAIL_OFFSET_DEFAULT, railCandidates } from '../../src/transit/railOffset.mjs';
import { offsetPolyline } from '../../src/transit/trackGeom';
import { trainTrack } from '../../src/transit/railPaths';
import { inRailYard } from '../../src/roads/railYards';
import { Polyline } from '../../src/core/util';
import { mergeTransitData } from '../../src/transit/transitData';

const trPath = process.argv[2] ?? 'public/data/transit.json';
const worldDir = process.argv[3] ?? 'public/data/world';
const osmPath = path.join(path.dirname(trPath), 'transit-osm.json');
const tr = mergeTransitData(JSON.parse(readFileSync(trPath, 'utf8')), JSON.parse(readFileSync(osmPath, 'utf8')));
if (!tr.routes.some(r => r.mode === 'rail' && r.variants.some(v => v.railOff))) throw new Error('Chybí posuny z transit-osm.json');
const manifest = JSON.parse(readFileSync(path.join(worldDir, 'index.json'), 'utf8'));
const CELL = 50;
const grid = new Map<string, number[][]>();
for (const [tx, tz] of manifest.list as [number, number][]) {
  const f = path.join(worldDir, tileFile(tx, tz));
  if (!existsSync(f)) continue;
  for (const r of decodeTile(readFileSync(f)).rails) {
    if (r.t !== 'rail') continue;
    for (let i = 0; i + 3 < r.p.length; i += 2) {
      const sg = [r.p[i], r.p[i + 1], r.p[i + 2], r.p[i + 3]];
      const k = Math.floor((sg[0] + sg[2]) / 2 / CELL) + ',' + Math.floor((sg[1] + sg[3]) / 2 / CELL);
      let a = grid.get(k);
      if (!a) grid.set(k, (a = []));
      a.push(sg);
    }
  }
}
// kolejiště s celou jízdní cestou: vůz musí stát na koleji i ve výhybkách
const inYard: number[] = [];
const near = (x: number, z: number) => {
  const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL), out: number[][] = [];
  for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) for (const s of grid.get(cx + dx + ',' + (cz + dz)) ?? []) out.push(s);
  return out;
};
/** vzdálenost bodu od nejbližší koleje (do 15 m, jinak null) */
const distRail = (x: number, z: number) => {
  let best = 15;
  for (const [ax, az, bx, bz] of near(x, z)) {
    const ex = bx - ax, ez = bz - az, L2 = ex * ex + ez * ez;
    let u = L2 > 0 ? ((x - ax) * ex + (z - az) * ez) / L2 : 0;
    u = u < 0 ? 0 : u > 1 ? 1 : u;
    best = Math.min(best, Math.hypot(x - ax - u * ex, z - az - u * ez));
  }
  return best < 15 ? best : null;
};

type Cat = 'single' | 'double' | 'other' | 'all';
const acc: Record<string, Record<Cat, number[]>> = { fixed: { single: [], double: [], other: [], all: [] }, sections: { single: [], double: [], other: [], all: [] } };
let maxJump = 0;
const seenShape = new Set<string>();
for (const r of tr.routes) {
  if (r.mode !== 'rail') continue;
  for (const v of r.variants) {
    // společné úseky linek se počítají jednou za tvar
    const key = v.shape.join(',');
    if (seenShape.has(key)) continue;
    seenShape.add(key);
    const axis = new Polyline(v.shape);
    const fixed = new Polyline(offsetPolyline(v.shape, RAIL_OFFSET_DEFAULT));
    const sec = new Polyline(trainTrack(r, v).p);
    for (let s = 0; s <= sec.length; s += 5) { const [x, z] = sec.sample(s), d = inRailYard(x, z) ? distRail(x, z) : null; if (d != null) inYard.push(d); }
    let prev: [number, number] | null = null;
    for (let s = 0; s <= axis.length; s += 5) {
      const [x, z, h] = axis.sample(s);
      const tx = Math.sin(h), tz = Math.cos(h);
      const c = railCandidates(x, z, tx, tz, near(x, z));
      const cat: Cat = c.length && c.every((o) => Math.abs(o) < 1) ? 'single' : c.some((o) => o > 1 && o < 3) && c.some((o) => o < -1 && o > -3) && c.length <= 2 ? 'double' : 'other';
      for (const [name, poly] of [['fixed', fixed], ['sections', sec]] as const) {
        const [px, pz] = poly.sample(poly.project(x, z).s);
        const d = distRail(px, pz);
        if (d == null) continue;
        acc[name][cat].push(d);
        acc[name].all.push(d);
      }
      // plynulost: poloha na koleji po 5 m kroku os → skok kolmo na směr nad 1 m by byl vidět
      const p = sec.sample(sec.project(x, z).s);
      if (prev) maxJump = Math.max(maxJump, Math.abs(Math.hypot(p[0] - prev[0], p[1] - prev[1]) - 5));
      prev = [p[0], p[1]];
    }
  }
}
const q = (a: number[], f: number) => { const b = [...a].sort((x, y) => x - y); return b.length ? b[Math.min(b.length - 1, Math.floor(f * b.length))] : NaN; };
console.log('odchylka vozu od nejbližší koleje z OSM (m), vzorky po 5 m, společné tvary jednou');
console.log('úsek        posun    vzorků   medián   p90    > 1 m');
for (const cat of ['single', 'double', 'other', 'all'] as Cat[]) for (const name of ['fixed', 'sections']) {
  const a = acc[name][cat];
  const over = a.filter((d) => d > 1).length / (a.length || 1);
  console.log(`${cat.padEnd(11)} ${name.padEnd(8)} ${String(a.length).padStart(6)}   ${q(a, 0.5).toFixed(2).padStart(5)}  ${q(a, 0.9).toFixed(2).padStart(5)}  ${(over * 100).toFixed(1).padStart(5)} %`);
}
console.log(`největší odchylka kroku polohy na koleji od 5 m: ${maxJump.toFixed(2)} m`);
console.log(`v kolejištích nádraží: ${inYard.length} vzorků, medián ${q(inYard, 0.5).toFixed(2)} m, nejvíc ${Math.max(0, ...inYard).toFixed(2)} m`);
const med = q(acc.sections.all, 0.5);
console.log(med <= 0.5 ? `✔ medián ${med.toFixed(2)} m ≤ 0,5 m` : `✘ medián ${med.toFixed(2)} m > 0,5 m`);
if (!(med <= 0.5)) process.exitCode = 1;
