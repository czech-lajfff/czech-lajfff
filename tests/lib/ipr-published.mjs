import { readFileSync } from 'node:fs';
import { unpackIprFile } from '../../src/data/iprPack.mjs';

// D190: vydané dlaždice mohou být v přenosovém obalu IPRZ. Testy, které rozebírají
// strukturu souboru nebo porovnávají jeho bajty, pracují s rozbalenými bajty, jež
// chrání otisk v katalogu. Soubor bez obalu se vrací beze změny.
export function publishedIpr(bytes) {
  const b = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes instanceof ArrayBuffer ? bytes : bytes.buffer,
    bytes instanceof ArrayBuffer ? 0 : bytes.byteOffset, bytes.byteLength);
  return Buffer.from(unpackIprFile(Uint8Array.from(b).buffer));
}

export const readPublishedIpr = path => publishedIpr(readFileSync(path));
