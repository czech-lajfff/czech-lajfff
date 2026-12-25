// Node implementace zlib pro worldCodec.mjs: deterministická synchronní komprese/dekomprese v pipeline a testech.
// V prohlížeči (Vite dev/build) nahrazuje vite.config.ts tento modul souborem terrainZlibBrowser.mjs.
import { deflateSync as zDeflate, inflateSync as zInflate } from 'node:zlib';

export const deflateSync = (data) => new Uint8Array(zDeflate(data, { level: 9 }));
export const inflateSync = (data) => new Uint8Array(zInflate(data));
export async function inflateAsync(data) { return inflateSync(data); }
