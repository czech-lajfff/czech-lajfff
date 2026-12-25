// Prohlížečová implementace zlib pro worldCodec.mjs: dekomprese RFC 1950 přes nativní DecompressionStream.
export const deflateSync = null;
export const inflateSync = null;

export async function inflateAsync(data) {
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
