// Posuny pruhů na mostech s užší nakreslenou vozovkou → src/roads/roadwayShifts.json.
// npx vite-node tools/build-roadway-shifts.ts (po změně public/data/roads.bin, mostů v world/base.bin nebo Bridges.ts)
import { writeFileSync } from 'node:fs';
import { computeRoadwayShifts, formatRoadwayShifts } from './lib/roadway-shifts';

const { rows, report } = computeRoadwayShifts();
writeFileSync('src/roads/roadwayShifts.json', formatRoadwayShifts(rows));
const cm = (m: number) => Math.round(m * 100);
for (const r of report) {
  console.log(`${r.way} ${r.name || '(bez názvu)'}: ${r.metres.toFixed(0)} m; dodávka za obrubou před ${cm(r.vanBefore)} cm, po ${cm(r.vanCurb)} cm, za čárou ${cm(r.vanLine)} cm; popelář za obrubou ${cm(r.wasteCurb)} cm, za čárou ${cm(r.wasteLine)} cm; rozestup min. ${r.minSpacing === 99 ? '–' : r.minSpacing.toFixed(2)} m, pod 2,5 m na ${r.tight.toFixed(0)} m`);
}
console.log(`${report.length} silnic, ${rows.length} směrovaných hran`);
