// node tools/build-roof-wings.mjs data-raw/ipr-vysky
// Ruční výběr podle ortofota v roofWingsLinks.json. Ve výsledku jsou pouze měření IPR.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { decodeTile } from '../src/data/worldCodec.mjs';
import { wgsToKrovak } from './fetch-dem.mjs';
import { toLatLon } from './lib/proj.mjs';
import { roofSamples } from './lib/roofHeights.mjs';
import { loadRoofRaster, ROOF_ORIGIN, ROOF_TILE } from './lib/roofRaster.mjs';

const file = 'src/data/roofWings.json';
const { links } = JSON.parse(readFileSync('src/data/roofWingsLinks.json'));
const data = JSON.parse(readFileSync(file));
// Tržnice má samostatný ruční odečet vyššího křídla (docs/VYSKY-IPR.md).
const wings = { market: data.wings.market };
const world = 'public/data/world/', wanted = new Set(), houses = new Map();
const project = (x, z) => wgsToKrovak(...toLatLon(x, z));
for (const f of readdirSync(world).filter(f => f.startsWith('t_')).sort()) {
  for (const b of decodeTile(readFileSync(world + f)).buildings) {
    if (!Object.values(links).includes(b.id) || b.id === links.market) continue;
    if (houses.has(b.id) || b.holes?.length) throw new Error(`Nejednoznačný obrys ${b.id}`);
    const ring = [];
    for (let i = 0; i < b.p.length; i += 2) {
      const [e, n] = project(b.p[i], b.p[i + 1]);
      ring.push(e, n);
      wanted.add(`abs_${Math.floor((e - ROOF_ORIGIN[0]) / ROOF_TILE)}_${Math.floor((n - ROOF_ORIGIN[1]) / ROOF_TILE)}.tif`);
    }
    houses.set(b.id, { ring, x: b.p[0], z: b.p[1] });
  }
}
const raster = await loadRoofRaster(process.argv[2] ?? 'data-raw/ipr-vysky', wanted);

// Největší mezera v kótách oddělí nižší plochou střechu. Přímku po 2° volíme
// podle počtu pixelů na nesprávné straně, při shodě podle šířky mezery.
function measure({ ring, x, z }, id) {
  const [e, n] = project(x, z), [ex, nx] = project(x + 1, z), [ez, nz] = project(x, z + 1);
  const a = ex - e, c = nx - n, u = ez - e, v = nz - n, det = a * v - u * c;
  const samples = [];
  const { roof } = roofSamples(raster, ring, (E, N, h) => samples.push({
    x: x + (v * (E - e) - u * (N - n)) / det, z: z + (a * (N - n) - c * (E - e)) / det, h,
  }));
  let gap = 0, m = 0;
  for (let i = Math.ceil(roof.length / 10); i <= roof.length / 2; i++) {
    const delta = roof[i] - roof[i - 1];
    if (delta > gap) { gap = delta; m = i; }
  }
  if (gap < 3 || roof[Math.floor(m * 0.95)] - roof[Math.floor(m * 0.05)] > 1)
    throw new Error(`Dům ${id}: nejasná hranice nebo sklon nižší střechy.`);
  let best = Infinity, width = 0, line;
  for (let k = 0; k < 180; k++) {
    const nx = Math.cos(k * Math.PI / 90), nz = Math.sin(k * Math.PI / 90);
    const sorted = samples.map(p => ({ d: nx * p.x + nz * p.z, low: p.h < roof[m] })).sort((a, b) => a.d - b.d);
    let errors = sorted.length - m;
    for (let i = 0; i < sorted.length - 1; i++) {
      errors += sorted[i].low ? 1 : -1;
      const span = sorted[i + 1].d - sorted[i].d;
      if (span > 0 && (errors < best || (errors === best && span > width))) {
        best = errors; width = span;
        line = { nx: +nx.toFixed(8), nz: +nz.toFixed(8), limit: +(sorted[i].d + span / 2).toFixed(3) };
      }
    }
  }
  if (best > 0.18 * m) throw new Error(`Dům ${id}: přímý řez nestačí.`);
  console.log(id, m, roof.length, best);
  return { ...line, asl: +roof[m >> 1].toFixed(1), rise: 0, lower: true };
}
for (const [key, id] of Object.entries(links)) if (key !== 'market') wings[key] = measure(houses.get(id), id);
data.modified = 'Odečet 25. 12. 2026. Hranice nx·x + nz·z ≤ limit vymezuje vyšší křídlo v místních souřadnicích. Kóta v m n. m. a výška střechy v metrech patří při lower=true nižšímu křídlu, jinak vyššímu.';
writeFileSync(file, JSON.stringify({ ...data, wings }, null, 2) + '\n');
