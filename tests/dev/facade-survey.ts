// Ověření hodnot z dlaždic (nikoli syntetických tagů): npx vite-node tests/dev/facade-survey.ts
import { readdirSync, readFileSync } from 'node:fs';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import { ringArea } from '../../src/core/util';
import { buildingStyle } from '../../src/world/buildingGeometry';
import { cladStyle, HALL_STYLE, OFFICE_STYLE, PANEL_STYLE } from '../../src/world/facade';

const reference = new Map<number, readonly [string, number]>([
  [142323443, ['Pankrác II', PANEL_STYLE]], [49341153, ['Invalidovna', PANEL_STYLE]],
  [33088321, ['Karlín', OFFICE_STYLE]], [28116873, ['Žižkov', HALL_STYLE]],
  [49338042, ['Holešovice', HALL_STYLE]],
] as const);
const dir = new URL('../../public/data/world/', import.meta.url);
const counts = new Map<number, number>();
const found = new Set<number>();
for (const file of readdirSync(dir).filter(f => /^t_.*\.bin$/.test(f))) {
  const b = readFileSync(new URL(file, dir));
  for (const rec of decodeTile(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)).buildings) {
    const area = Math.abs(ringArea(rec.p));
    const { kind, roofShape } = buildingStyle(rec, area);
    const style = cladStyle(rec, kind, roofShape, area);
    counts.set(style, (counts.get(style) ?? 0) + 1);
    const ref = reference.get(rec.id);
    if (!ref) continue;
    if (style !== ref[1]) throw new Error(`${ref[0]} (${rec.id}): styl ${style} místo ${ref[1]}`);
    found.add(rec.id);
    console.log(`${ref[0]}: OSM ${rec.id}, ${rec.t}, ${rec.h} m, ${Math.round(area)} m² → styl ${style}`);
  }
}
if (found.size !== reference.size) throw new Error('Některá referenční budova v mapě chybí');
console.log('Počty obrysů podle stylu:', Object.fromEntries(counts));
