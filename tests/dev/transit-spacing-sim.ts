// Provoz tramvají, autobusů, trolejbusů a vlaků bez prohlížeče: kolik vozů se překrývá a jak dlouho na sebe čekají.
// npx vite-node tests/dev/transit-spacing-sim.ts [--od=6] [--do=30] [--krok=0.1] [--bez] (bez = vozy o sobě nevědí jako dřív)
import { readFileSync } from 'node:fs';
import { mergeTransitData } from '../../src/transit/transitData';
import { simulate } from '../lib/transitDay';
import type { TransitData } from '../../src/data/types';

const arg = (k: string, d: number) => Number(process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1] ?? d);
const data = mergeTransitData(JSON.parse(readFileSync('public/data/transit.json', 'utf8')) as TransitData, JSON.parse(readFileSync('public/data/transit-osm.json', 'utf8')));
const t0 = performance.now(), r = simulate(data, { from: arg('od', 6), to: arg('do', 30), dt: arg('krok', 0.1), spacing: !process.argv.includes('--bez') });
console.log(JSON.stringify(r, null, 1), `${((performance.now() - t0) / 1000).toFixed(1)} s`);
