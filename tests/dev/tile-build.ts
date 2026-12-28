/**
 * Doba stavby dlaždic ve skutečném workeru světa bez prohlížeče (součty po fázích) a otisk výstupu.
 * `OUT=/tmp/otisk.json npx vite-node tests/dev/tile-build.ts` — `TILES=x0,x1,z0,z1`, `PASSES=n`;
 * první průchod je studený. Zrychlení stavby nesmí otisky změnit: porovnej `OUT` před a po.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const OUT = process.env.OUT, PASSES = Number(process.env.PASSES ?? 3);
const data = new URL('../../public/data/', import.meta.url);
const read = (f: string) => readFileSync(new URL(f, data));
const { decodeTerrain, unpackTerrainSync } = await import('../../src/data/worldCodec.mjs');
const { readRiver } = await import('../../tools/lib/river-files.mjs');
// @ts-expect-error Testovací pomocník bez deklarací
const { isolatedWorkerSelf } = await import('../offline/import-world-worker.mjs');
const messages: any[] = [];
const { worker, send } = isolatedWorkerSelf(messages);
(globalThis as any).self = worker;
(globalThis as any).fetch = async (url: string) => {
  try { return new Response(Uint8Array.from(read(url.replace(/^\.?\//, '')))); } catch { return new Response(null, { status: 404 }); }
};
await import('../../src/world/worldWorker');
const manifest = JSON.parse(read('world/index.json').toString());
send({ t: 'init', dataUrl: '', terrain: decodeTerrain(read('terrain.bin')), terrainSha: createHash('sha256').update(unpackTerrainSync(read('terrain.bin'))).digest('hex'),
  manifest, base: Uint8Array.from(read('world/base.bin')).buffer, river: readRiver(), roofHeights: null });
const tiles: [number, number][] = [];
const [x0, x1, z0, z1] = (process.env.TILES ?? '-2,1,-2,1').split(",").map(Number);
for (let tz = z0; tz <= z1; tz++) for (let tx = x0; tx <= x1; tx++) if (manifest.list.some((t: number[]) => t[0] === tx && t[1] === tz)) tiles.push([tx, tz]);
function digest(v: any, h: any, key = '') {
  if (key === 'ms' || key === 'stages' || key === 'map') return;
  if (ArrayBuffer.isView(v)) { h.update(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)); return; }
  if (v instanceof ArrayBuffer) { h.update(new Uint8Array(v)); return; }
  if (v instanceof Map || v instanceof Set) { for (const e of v) digest(e, h); return; }
  if (v && typeof v === 'object') { for (const k of Object.keys(v).sort()) { h.update(k); digest(v[k], h, k); } return; }
  h.update(String(v));
}
async function tile(tx: number, tz: number) {
  const t0 = performance.now();
  send({ t: 'tile', tx, tz });
  for (;;) {
    while (messages.length) {
      const m = messages.shift();
      if (m.t === 'iprUpgrade') send({ t: 'iprApplied', key: `${m.tx},${m.tz}`, ok: true });
      if (m.t === 'tileError' || m.t === 'error') throw new Error(m.message);
      if (m.t === 'tile' && m.tx === tx && m.tz === tz) return { m, wall: performance.now() - t0 };
    }
    await new Promise((r) => setImmediate(r));
  }
}
const hashes: Record<string, string> = {};
for (let pass = 0; pass < PASSES; pass++) {
  const sum: Record<string, number> = { decode: 0, buildings: 0, trees: 0, roadsWait: 0, roads: 0, wall: 0 };
  for (const [tx, tz] of tiles) {
    const { m, wall } = await tile(tx, tz);
    for (const [k, v] of Object.entries(m.stages)) sum[k] += v as number;
    sum.wall += wall;
    const h = createHash('sha256'); digest(m, h); const d = h.digest('hex');
    // první průchod = otisk (další průchody sdílejí mezipaměti a musí dát totéž)
    const key = `${tx},${tz}`;
    if (pass === 0) hashes[key] = d; else if (pass === 1) hashes[key + ' znovu'] = d;
    send({ t: 'drop', tx, tz });
  }
  console.log('pruchod', pass, Object.entries(sum).map(([k, v]) => `${k} ${v.toFixed(0)}`).join(' | '));
}
if (OUT) writeFileSync(OUT, JSON.stringify(hashes, null, 1));
process.exit(0);
