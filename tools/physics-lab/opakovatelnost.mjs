// Otisky stavu ve dvou bězích v procesu a ve dvou procesech: node opakovatelnost.mjs [--json=soubor]
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { repeat } from './src/bench.mjs';
const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1];
const a = await repeat();
if (process.argv.includes('--otisky')) { console.log(JSON.stringify(a)); process.exit(0); }
const b = JSON.parse(execFileSync(process.execPath, [fileURLToPath(import.meta.url), '--otisky'], { encoding: 'utf8' }).trim().split('\n').at(-1));
const out = {};
for (const id in a) for (const s in a[id]) (out[id] ??= {})[s] = { otisk: a[id][s][0], v_procesu: a[id][s][0] === a[id][s][1], mezi_procesy: a[id][s][0] === b[id][s][0] };
for (const id in out) { console.log(id); console.table(out[id]); }
if (arg('json')) writeFileSync(arg('json'), JSON.stringify({ node: process.version, arch: process.arch, otisky: out }, null, 1));
