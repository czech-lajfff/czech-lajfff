// Ukázka v prohlížeči: node web.mjs [--port=5190] [--jen-sestavit]; COOP/COEP kvůli přesnějšímu času při měření.
import { build } from 'esbuild';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
const here = (p) => fileURLToPath(new URL(p, import.meta.url)), arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1];
mkdirSync(here('dist'), { recursive: true });
await build({ entryPoints: [here('web/app.mjs')], bundle: true, splitting: true, format: 'esm', minify: true, target: 'es2022', outdir: here('dist'), entryNames: 'app', external: ['fs', 'path', 'module', 'crypto', 'node:*'], logLevel: 'warning' });
copyFileSync(here('web/index.html'), here('dist/index.html'));
copyFileSync(here('node_modules/@babylonjs/havok/lib/esm/HavokPhysics.wasm'), here('dist/HavokPhysics.wasm'));
if (!process.argv.includes('--jen-sestavit')) {
  const type = { html: 'text/html; charset=utf-8', js: 'text/javascript', wasm: 'application/wasm' }, port = +(arg('port') ?? 5190);
  createServer((q, a) => {
    if (q.method === 'POST' && /^\/vysledek\?[\w-]+$/.test(q.url)) { let b = ''; q.on('data', (d) => { b += d; }).on('end', () => { mkdirSync(here('vysledky'), { recursive: true }); writeFileSync(here(`vysledky/${q.url.split('?')[1]}.json`), b); console.log('uloženo ' + q.url); a.end(); }); return; }
    const f = new URL(q.url, 'http://x').pathname.slice(1) || 'index.html';
    if (!/^[\w.-]+$/.test(f)) return a.writeHead(404).end();
    try { const b = readFileSync(here('dist/' + f)); a.writeHead(200, { 'content-type': type[f.split('.').pop()] ?? 'application/octet-stream', 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp' }).end(b); } catch { a.writeHead(404).end(); }
  }).listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}/`));
}
