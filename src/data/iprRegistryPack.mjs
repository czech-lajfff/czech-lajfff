// Kompaktní binární balení registru src/data/iprBuildingTiles.json pro produkční build worldWorkeru.
// Formát (deterministický):
//   • varint počet dlaždic (seřazené podle názvu souboru)
//   • pro každou dlaždici: u8 délka ASCII jména, bajty jména, varint počet záznamů,
//     pak pro každý záznam: ZigZag varint Δslot, ZigZag varint Δid (53bitové OSM ID)
//   • řídká tabulka výjimek (secondIprId / secondOsmId + iprId): varint počet, pak
//     varint index dlaždice, varint index záznamu, u8 příznaky (1 = secondIprId, 2 = secondOsmId),
//     varint iprId, volitelně varint secondIprId / secondOsmId.

class Writer {
  constructor() { this.buf = new Uint8Array(1 << 14); this.o = 0; }
  ensure(n) {
    if (this.o + n <= this.buf.length) return;
    let s = this.buf.length * 2;
    while (s < this.o + n) s *= 2;
    const nb = new Uint8Array(s);
    nb.set(this.buf.subarray(0, this.o));
    this.buf = nb;
  }
  u8(v) { this.ensure(1); this.buf[this.o++] = v & 0xff; }
  vu(v) {
    if (!(v >= 0) || !Number.isFinite(v)) throw new Error('iprRegistryPack: neplatný varint ' + v);
    while (v >= 128) { this.u8((v % 128) | 128); v = Math.floor(v / 128); }
    this.u8(v);
  }
  vs(v) { this.vu(v < 0 ? -2 * v - 1 : 2 * v); }
  ascii(s) {
    this.u8(s.length);
    this.ensure(s.length);
    for (let i = 0; i < s.length; i++) this.buf[this.o++] = s.charCodeAt(i);
  }
  finish() { return this.buf.subarray(0, this.o); }
}

function toBase64(bytes) {
  if (typeof Buffer !== 'undefined') return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromBase64(b64) {
  if (typeof Buffer !== 'undefined' && typeof atob !== 'function') {
    const b = Buffer.from(b64, 'base64');
    return new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
  }
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Zabalí objekt iprBuildingTiles.json do kompaktního base64 řetězce (pro Vite build). */
export function packIprRegistry(registry) {
  const w = new Writer();
  const files = Object.keys(registry).sort();
  const extras = [];
  w.vu(files.length);
  for (let ti = 0; ti < files.length; ti++) {
    const file = files[ti];
    const rows = registry[file];
    w.ascii(file);
    w.vu(rows.length);
    let prevSlot = 0, prevId = 0;
    for (let ri = 0; ri < rows.length; ri++) {
      const row = rows[ri];
      w.vs(row.slot - prevSlot); prevSlot = row.slot;
      w.vs(row.id - prevId); prevId = row.id;
      if (row.secondIprId !== undefined || row.secondOsmId !== undefined) {
        extras.push([ti, ri, row.iprId ?? 0, row.secondIprId, row.secondOsmId]);
      }
    }
  }
  w.vu(extras.length);
  for (const [ti, ri, iprId, secondIprId, secondOsmId] of extras) {
    const flags = (secondIprId !== undefined ? 1 : 0) | (secondOsmId !== undefined ? 2 : 0);
    w.vu(ti); w.vu(ri); w.u8(flags); w.vu(iprId);
    if (flags & 1) w.vu(secondIprId);
    if (flags & 2) w.vu(secondOsmId);
  }
  return toBase64(w.finish());
}

/** Rozbalí kompaktní base64 řetězec zpět na mapu dlaždic pro runtime IPR. */
export function unpackIprRegistry(b64) {
  const u = fromBase64(b64);
  let o = 0;
  const vu = () => {
    let v = 0, m = 1, b;
    do { b = u[o++]; v += (b & 127) * m; m *= 128; } while (b & 128);
    return v;
  };
  const vs = () => { const v = vu(); return v % 2 ? -(v + 1) / 2 : v / 2; };
  const nFiles = vu();
  const out = {};
  const lists = new Array(nFiles);
  for (let ti = 0; ti < nFiles; ti++) {
    const len = u[o++];
    let file = '';
    for (let i = 0; i < len; i++) file += String.fromCharCode(u[o++]);
    const nRows = vu();
    const rows = new Array(nRows);
    let slot = 0, id = 0;
    for (let ri = 0; ri < nRows; ri++) {
      slot += vs();
      id += vs();
      rows[ri] = { slot, id };
    }
    out[file] = rows;
    lists[ti] = rows;
  }
  const nExtras = vu();
  for (let i = 0; i < nExtras; i++) {
    const ti = vu(), ri = vu(), flags = u[o++], iprId = vu();
    const row = lists[ti][ri];
    row.iprId = iprId;
    if (flags & 1) row.secondIprId = vu();
    if (flags & 2) row.secondOsmId = vu();
  }
  return out;
}
