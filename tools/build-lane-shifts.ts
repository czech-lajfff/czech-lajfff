// Posuny tras autobusů a trolejbusů mimo protisměrné koleje a pruhy → src/transit/laneShifts.json.
// npx vite-node tools/build-lane-shifts.ts (po každé změně public/data/transit.json)
import { readFileSync, writeFileSync } from 'node:fs';
import type { TransitData } from '../src/data/types';
import { buildLaneShifts } from '../src/transit/laneShift';

const { routes } = JSON.parse(readFileSync('public/data/transit.json', 'utf8')) as TransitData;
const out = buildLaneShifts(routes);
writeFileSync('src/transit/laneShifts.json', `{\n${Object.entries(out).map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`).join(',\n')}\n}\n`);
console.log(`${Object.keys(out).length} tras, nejvíc ${Math.max(...Object.values(out).flat().flatMap((s) => s.filter((_, i) => i % 2)))} m`);
