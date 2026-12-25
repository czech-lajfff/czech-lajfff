// Předkomprimuje statický build (gzip + brotli) pro server s podporou .gz/.br souborů (Caddy precompressed).
// Použití: node tools/precompress.mjs [dist]
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, extname } from 'node:path';
import { gzipSync, brotliCompressSync, constants } from 'node:zlib';

const root = process.argv[2] ?? 'dist';
const EXT = new Set(['.html', '.js', '.css', '.json', '.bin', '.svg', '.md', '.txt', '.wasm', '.map', '.glb']);
let raw = 0, br = 0, n = 0;
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) { walk(p); continue; }
    if (!EXT.has(extname(name)) || st.size < 1024) continue;
    const buf = readFileSync(p);
    const b = brotliCompressSync(buf, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: buf.length } });
    writeFileSync(p + '.br', b);
    writeFileSync(p + '.gz', gzipSync(buf, { level: 9 }));
    raw += buf.length; br += b.length; n++;
  }
};
walk(root);
console.log(`předkomprimováno ${n} souborů: ${(raw / 1e6).toFixed(1)} MB → brotli ${(br / 1e6).toFixed(1)} MB`);
