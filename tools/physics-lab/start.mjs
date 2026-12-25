// Velikost stahování, doba spuštění a paměť, každá varianta v novém procesu: node start.mjs [--json=soubor]
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { buildSync } from 'esbuild';
import { fileURLToPath } from 'node:url';
const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1];
const child = arg('varianta');
if (child) {
  const { hookWasmMemory } = await import('./src/common.mjs'), mem = hookWasmMemory(), { PERF_ONLY, VARIANTS } = await import('./src/variants.mjs');
  const v = { ...VARIANTS, ...PERF_ONLY }[child], t0 = performance.now(), E = await v.load(), t1 = performance.now(), m0 = mem();
  const sim = E.create(v.opt), t2 = performance.now(), { LOADS } = await import('./src/bench.mjs');
  const s = (v.propsOnly ? LOADS.predmety200 : LOADS.ulice).build(sim); s.tick(); const t3 = performance.now(); sim.step(); const t4 = performance.now();
  for (let i = 0; i < 300; i++) { s.tick(); sim.step(); }
  console.log(JSON.stringify({ nacteni_ms: t1 - t0, svet_ms: t2 - t1, prvni_krok_ms: t4 - t3, wasm_mb: m0 / 2 ** 20, wasm_ulice_mb: mem() / 2 ** 20 }));
  process.exit(0);
}
// velikosti: jen knihovna, minifikovaný JS a WASM zvlášť; zabudovaný base64 v balíku -compat počítáme jako samostatný .wasm
const nm = (p) => fileURLToPath(new URL('./node_modules/' + p, import.meta.url)), Z = (b) => ({ kb: +(b.length / 1000).toFixed(0), gzip_kb: +(gzipSync(b, { level: 9 }).length / 1000).toFixed(0), brotli_kb: +(brotliCompressSync(b, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length / 1000).toFixed(0) });
const js = (f) => buildSync({ entryPoints: [nm(f)], bundle: true, minify: true, write: false, format: 'esm', platform: 'browser', external: ['fs', 'path', 'module', 'node:*', 'crypto'], logLevel: 'error' }).outputFiles[0].contents;
const rap = (dir) => { const code = Buffer.from(js(`${dir}/dist/rapier.mjs`)).toString(), m = code.match(/[A-Za-z0-9+/=]{100000,}/); return { js: Z(Buffer.from(code.replace(m[0], ''))), wasm: Z(Buffer.from(m[0], 'base64')), balik_compat: Z(Buffer.from(code)) }; };
const size = {
  rapier: rap('@dimforge/rapier3d-compat'), 'rapier-simd': rap('@dimforge/rapier3d-simd-compat'),
  jolt: { js: Z(js('jolt-physics/dist/jolt-physics.wasm.js')), wasm: Z(readFileSync(nm('jolt-physics/dist/jolt-physics.wasm.wasm'))) },
  havok: { js: Z(js('@babylonjs/havok/lib/esm/HavokPhysics_es.js')), wasm: Z(readFileSync(nm('@babylonjs/havok/lib/esm/HavokPhysics.wasm'))) },
};
const med = (a) => +a.sort((x, y) => x - y)[a.length >> 1].toFixed(2), start = {}, runs = {}, ids = ['rapier-vlastni', 'rapier-simd', 'jolt', 'havok'];
for (let r = 0; r < 9; r++) for (const id of r % 2 ? [...ids].reverse() : ids) (runs[id] ??= []).push(JSON.parse(execFileSync(process.execPath, [fileURLToPath(import.meta.url), `--varianta=${id}`], { encoding: 'utf8' }).trim().split('\n').at(-1)));
for (const id of ids) start[id] = Object.fromEntries(Object.keys(runs[id][0]).map((k) => [k, med(runs[id].map((x) => x[k]))]));
console.log('Velikost'); console.log(JSON.stringify(size, null, 1)); console.log('Spuštění (medián 9 procesů)'); console.table(start);
if (arg('json')) writeFileSync(arg('json'), JSON.stringify({ node: process.version, velikost: size, start }, null, 1));
