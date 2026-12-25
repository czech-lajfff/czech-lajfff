// CPU na krok: node mereni.mjs [--json=soubor] [--kol=7] [--jen=auta20,ulice]
import { writeFileSync } from 'node:fs';
import { cpus, totalmem } from 'node:os';
import { bench } from './src/bench.mjs';
const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1];
const res = await bench({ rounds: +(arg('kol') ?? 7), only: arg('jen')?.split(','), log: (id, r) => { console.log('\n' + r.nazev); console.table(r.varianty); } });
if (arg('json')) writeFileSync(arg('json'), JSON.stringify({ stroj: { cpu: cpus()[0].model, vlaken: cpus().length, ram_gb: Math.round(totalmem() / 2 ** 30) }, node: process.version, kdy: new Date().toISOString(), zateze: res }, null, 1));
