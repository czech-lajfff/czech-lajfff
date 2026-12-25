// Kompaktní bezztrátové binární kódování src/transit/tramSupports.json (krok 9 celých čísel na podpěru).
// Po rozbalení vrací přesně shodný objekt Record<string, number[]>.

function pushZigZagVarint(out: number[], n: number): void {
  let v = ((n << 1) ^ (n >> 31)) >>> 0;
  while (v >= 0x80) {
    out.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  out.push(v);
}

class VarReader {
  o = 0;
  constructor(private readonly b: Uint8Array) {}
  read(): number {
    let shift = 0;
    let v = 0;
    for (;;) {
      if (this.o >= this.b.length) throw new Error('tramSupports: neúplný binární soubor');
      const byte = this.b[this.o++];
      v |= (byte & 0x7f) << shift;
      if ((byte & 0x80) === 0) break;
      shift += 7;
    }
    return (v >>> 1) ^ -(v & 1);
  }
}

const MAGIC = 0x53544c50; // 'PLTS'
const VERSION = 1;
const STRIDE = 9;

export function packTramSupports(data: Record<string, number[]>): Uint8Array {
  const entries = Object.entries(data).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const body: number[] = [];
  pushZigZagVarint(body, entries.length);
  for (const [key, arr] of entries) {
    const comma = key.indexOf(',');
    const tx = Number(key.slice(0, comma));
    const tz = Number(key.slice(comma + 1));
    if (!Number.isInteger(tx) || !Number.isInteger(tz)) {
      throw new Error(`tramSupports: neplatný klíč dlaždice ${key}`);
    }
    pushZigZagVarint(body, tx);
    pushZigZagVarint(body, tz);
    pushZigZagVarint(body, arr.length);
    for (let i = 0; i < arr.length; i++) {
      const prev = i >= STRIDE ? arr[i - STRIDE] : 0;
      pushZigZagVarint(body, arr[i] - prev);
    }
  }
  const out = new Uint8Array(8 + body.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, MAGIC, true);
  dv.setUint16(4, VERSION, true);
  dv.setUint16(6, 0, true);
  out.set(body, 8);
  return out;
}

export function unpackTramSupports(bytes: Uint8Array): Record<string, number[]> {
  if (bytes.byteLength < 8) throw new Error('tramSupports: neúplná hlavička');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dv.getUint32(0, true) !== MAGIC) throw new Error('tramSupports: neplatný magic');
  const ver = dv.getUint16(4, true);
  if (ver !== VERSION) throw new Error(`tramSupports: nepodporovaná verze ${ver}`);
  const r = new VarReader(bytes.subarray(8));
  const tileCount = r.read();
  const out: Record<string, number[]> = {};
  for (let t = 0; t < tileCount; t++) {
    const tx = r.read();
    const tz = r.read();
    const len = r.read();
    const arr = new Array<number>(len);
    for (let i = 0; i < len; i++) {
      const delta = r.read();
      arr[i] = i >= STRIDE ? arr[i - STRIDE] + delta : delta;
    }
    out[`${tx},${tz}`] = arr;
  }
  return out;
}
