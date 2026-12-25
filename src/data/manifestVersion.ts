import { FORMAT_VERSION } from './worldCodec.mjs';
import type { WorldManifest } from './types';

/** Jeden nesoulad může být starý index v HTTP cache; podruhé už žádost neopakujeme. */
export async function loadManifest(read: (cache: RequestCache) => Promise<WorldManifest>, retrying: () => void) {
  let manifest = await read('default');
  if (manifest.version !== FORMAT_VERSION) {
    retrying();
    manifest = await read('reload');
  }
  return manifest;
}
