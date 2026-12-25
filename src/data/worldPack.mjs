// Bezztrátová deterministická komprese binárních souborů světa (PLWT, PLWB, PLWL, PLWO) do verze 2.
// Rozbalení (unpackWorld / unpackWorldSync) vrací bajtově shodný kanonický formát v1, nad kterým se
// počítají otisky IPR (osmSha, world/base.bin) i stávající dekodéry.
//
// Hlavička v2 (12 B): magic (u32 LE), verze = 2 (u16 LE), příznaky v1 (u16 LE), délka v1 (u32 LE),
// následovaná proudem RFC 1950 zlib (level 9 v Node; DecompressionStream('deflate') v prohlížeči).
// Uvnitř proudu je tabulka sloupcových proudů (tabulka řetězců, delta-ZigZag ID, bitové masky
// volitelných polí, oddělené proudy souřadnic x/z a přírůstků dx/dz, zbytek doslova).
import { deflateSync, inflateAsync, inflateSync } from './terrainZlib.mjs';

export const WORLD_PACKED_VERSION = 2;
const V1_VERSION = 1;
const PACK_HEADER = 12;
const MAX_RAW_LEN = 128 * 1024 * 1024;
const NONE = 0xffff;
const TILE_PITCHES = 1;
const PITCH_BYTES = 25;
const MAX_DELTA_SAFE = 0x1ffffffffffff; // 2 * |d| + 1 bezpečně v 53bitovém čísle

const MAGIC_TILE = 0x54574c50;
const MAGIC_BASE = 0x42574c50;
const MAGIC_LOD = 0x4c574c50;
const MAGIC_OVERVIEW = 0x4f574c50;

function isWorldMagic(m) {
  return m === MAGIC_TILE || m === MAGIC_BASE || m === MAGIC_LOD || m === MAGIC_OVERVIEW;
}

class BufWriter {
  constructor(cap = 256) {
    this.u8 = new Uint8Array(cap);
    this.o = 0;
  }
  ensure(n) {
    if (this.o + n <= this.u8.length) return;
    let s = this.u8.length * 2;
    while (s < this.o + n) s *= 2;
    const nb = new Uint8Array(s);
    nb.set(this.u8.subarray(0, this.o));
    this.u8 = nb;
  }
  byte(v) { this.ensure(1); this.u8[this.o++] = v & 0xff; }
  bytes(src) {
    if (!src.length) return;
    this.ensure(src.length);
    this.u8.set(src, this.o);
    this.o += src.length;
  }
  varint(v) {
    // v >= 0, bezpečné celé číslo do 53 bitů
    this.ensure(9);
    let n = v;
    while (n >= 128) {
      this.u8[this.o++] = (n % 128) | 128;
      n = Math.floor(n / 128);
    }
    this.u8[this.o++] = n;
  }
  zz(d) {
    this.varint(d >= 0 ? d * 2 : -d * 2 - 1);
  }
  i16(v) {
    this.ensure(2);
    this.u8[this.o++] = v & 0xff;
    this.u8[this.o++] = (v >> 8) & 0xff;
  }
  i32(v) {
    this.ensure(4);
    this.u8[this.o++] = v & 0xff;
    this.u8[this.o++] = (v >> 8) & 0xff;
    this.u8[this.o++] = (v >> 16) & 0xff;
    this.u8[this.o++] = (v >>> 24) & 0xff;
  }
  view() { return this.u8.subarray(0, this.o); }
}

class BufReader {
  constructor(u8) {
    this.u8 = u8;
    this.o = 0;
  }
  byte() {
    if (this.o >= this.u8.length) throw new Error('svět: neočekávaný konec proudu');
    return this.u8[this.o++];
  }
  bytes(n) {
    if (n < 0 || this.o + n > this.u8.length) throw new Error('svět: neočekávaný konec proudu');
    const out = this.u8.subarray(this.o, this.o + n);
    this.o += n;
    return out;
  }
  varint() {
    let val = 0, mul = 1;
    for (let i = 0; i < 9; i++) {
      const b = this.byte();
      val += (b & 127) * mul;
      if (b < 128) return val;
      mul *= 128;
    }
    throw new Error('svět: neplatný varint');
  }
  zz() {
    const u = this.varint();
    return (u % 2 === 0) ? u / 2 : -(u + 1) / 2;
  }
  i16() {
    const b0 = this.byte(), b1 = this.byte();
    const v = b0 | (b1 << 8);
    return v >= 0x8000 ? v - 0x10000 : v;
  }
  i32() {
    const b0 = this.byte(), b1 = this.byte(), b2 = this.byte(), b3 = this.byte();
    return (b0 | (b1 << 8) | (b2 << 16) | (b3 << 24)) | 0;
  }
}

class RawReader {
  constructor(u8) {
    this.u8 = u8;
    this.dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    this.o = 0;
  }
  need(n) { if (this.o + n > this.u8.length) throw new Error('svět: poškozený soubor v1'); }
  u8v() { this.need(1); return this.u8[this.o++]; }
  u16() { this.need(2); const v = this.dv.getUint16(this.o, true); this.o += 2; return v; }
  i16() { this.need(2); const v = this.dv.getInt16(this.o, true); this.o += 2; return v; }
  u32() { this.need(4); const v = this.dv.getUint32(this.o, true); this.o += 4; return v; }
  i32() { this.need(4); const v = this.dv.getInt32(this.o, true); this.o += 4; return v; }
  f64() { this.need(8); const v = this.dv.getFloat64(this.o, true); this.o += 8; return v; }
  slice(n) { this.need(n); const s = this.u8.subarray(this.o, this.o + n); this.o += n; return s; }
}

class RawWriter {
  constructor(len) {
    this.u8 = new Uint8Array(len);
    this.dv = new DataView(this.u8.buffer);
    this.o = 0;
  }
  need(n) { if (this.o + n > this.u8.length) throw new Error('svět: přetečení výstupního bufferu'); }
  u8v(v) { this.need(1); this.u8[this.o++] = v; }
  u16(v) { this.need(2); this.dv.setUint16(this.o, v, true); this.o += 2; }
  i16(v) { this.need(2); this.dv.setInt16(this.o, v, true); this.o += 2; }
  u32(v) { this.need(4); this.dv.setUint32(this.o, v, true); this.o += 4; }
  i32(v) { this.need(4); this.dv.setInt32(this.o, v, true); this.o += 4; }
  f64(v) { this.need(8); this.dv.setFloat64(this.o, v, true); this.o += 8; }
  bytes(src) { this.need(src.length); this.u8.set(src, this.o); this.o += src.length; }
}

const STREAM_NAMES = [
  'meta', 'strLen', 'strData', 'id', 'idRaw', 'mask', 'h', 'strIdx',
  'attr', 'lineCnt', 'origX', 'origZ', 'dx', 'dz', 'esc', 'tail',
];

function makeStreams() {
  const s = {};
  for (const k of STREAM_NAMES) s[k] = new BufWriter();
  return s;
}

function packF64Id(r, s, state) {
  const start = r.o;
  const v = r.f64();
  if (Number.isSafeInteger(v) && (v !== 0 || !Object.is(v, -0))) {
    const d = v - state.prevId;
    if (Number.isSafeInteger(d) && Math.abs(d) <= MAX_DELTA_SAFE) {
      s.id.varint((d >= 0 ? d * 2 : -d * 2 - 1) + 1);
      state.prevId = v;
      return;
    }
  }
  s.id.varint(0);
  s.idRaw.bytes(r.u8.subarray(start, start + 8));
}

function unpackF64Id(s, w, state) {
  const code = s.id.varint();
  if (code === 0) {
    w.bytes(s.idRaw.bytes(8));
    return;
  }
  const u = code - 1;
  const d = (u % 2 === 0) ? u / 2 : -(u + 1) / 2;
  const v = state.prevId + d;
  state.prevId = v;
  w.f64(v);
}

function packLine(r, s, state) {
  let n = r.u16();
  if (n === NONE) n = r.u32();
  s.lineCnt.varint(n);
  if (!n) return;
  const x0 = r.i32(), z0 = r.i32();
  s.origX.zz(x0 - state.prevX);
  s.origZ.zz(z0 - state.prevZ);
  state.prevX = x0;
  state.prevZ = z0;
  for (let i = 1; i < n; i++) {
    const dx = r.i16(), dz = r.i16();
    s.dx.zz(dx);
    if (dx === -32768) {
      s.esc.i16(dz);
      s.esc.i32(r.i32());
      s.esc.i32(r.i32());
    } else {
      s.dz.zz(dz);
    }
  }
}

function unpackLine(s, w, state) {
  const n = s.lineCnt.varint();
  if (n < NONE) w.u16(n);
  else { w.u16(NONE); w.u32(n); }
  if (!n) return;
  const x0 = (state.prevX + s.origX.zz()) | 0;
  const z0 = (state.prevZ + s.origZ.zz()) | 0;
  state.prevX = x0;
  state.prevZ = z0;
  w.i32(x0); w.i32(z0);
  for (let i = 1; i < n; i++) {
    const dx = s.dx.zz();
    w.i16(dx);
    if (dx === -32768) {
      w.i16(s.esc.i16());
      w.i32(s.esc.i32());
      w.i32(s.esc.i32());
    } else {
      w.i16(s.dz.zz());
    }
  }
}

function packBuilding(r, s, state) {
  packF64Id(r, s, state);
  const h = r.u16(), minH = r.u16();
  const c = r.u16(), rc = r.u16(), roof = r.u16(), t = r.u16(), name = r.u16();
  const nr = r.u8v();
  const m = (minH !== 0 ? 1 : 0) | (c !== NONE ? 2 : 0) | (rc !== NONE ? 4 : 0)
    | (roof !== NONE ? 8 : 0) | (t !== NONE ? 16 : 0) | (name !== NONE ? 32 : 0) | (nr !== 1 ? 64 : 0);
  s.mask.byte(m);
  s.h.varint(h);
  if (m & 1) s.h.varint(minH);
  if (m & 2) s.strIdx.varint(c);
  if (m & 4) s.strIdx.varint(rc);
  if (m & 8) s.strIdx.varint(roof);
  if (m & 16) s.strIdx.varint(t);
  if (m & 32) s.strIdx.varint(name);
  if (m & 64) s.attr.byte(nr);
  for (let i = 0; i < nr; i++) packLine(r, s, state);
}

function unpackBuilding(s, w, state) {
  unpackF64Id(s, w, state);
  const m = s.mask.byte();
  w.u16(s.h.varint());
  w.u16(m & 1 ? s.h.varint() : 0);
  w.u16(m & 2 ? s.strIdx.varint() : NONE);
  w.u16(m & 4 ? s.strIdx.varint() : NONE);
  w.u16(m & 8 ? s.strIdx.varint() : NONE);
  w.u16(m & 16 ? s.strIdx.varint() : NONE);
  w.u16(m & 32 ? s.strIdx.varint() : NONE);
  const nr = m & 64 ? s.attr.byte() : 1;
  w.u8v(nr);
  for (let i = 0; i < nr; i++) unpackLine(s, w, state);
}

function packRoad(r, s, state) {
  packF64Id(r, s, state);
  const wv = r.u16(), t = r.u16(), name = r.u16(), fl = r.u8v(), layer = r.u8v();
  const m = (t !== NONE ? 1 : 0) | (name !== NONE ? 2 : 0) | (fl !== 0 ? 4 : 0) | (layer !== 0 ? 8 : 0);
  s.mask.byte(m);
  s.h.varint(wv);
  if (m & 1) s.strIdx.varint(t);
  if (m & 2) s.strIdx.varint(name);
  if (m & 4) s.attr.byte(fl);
  if (m & 8) s.attr.byte(layer);
  packLine(r, s, state);
}

function unpackRoad(s, w, state) {
  unpackF64Id(s, w, state);
  const m = s.mask.byte();
  w.u16(s.h.varint());
  w.u16(m & 1 ? s.strIdx.varint() : NONE);
  w.u16(m & 2 ? s.strIdx.varint() : NONE);
  w.u8v(m & 4 ? s.attr.byte() : 0);
  w.u8v(m & 8 ? s.attr.byte() : 0);
  unpackLine(s, w, state);
}

function packRail(r, s, state) {
  packF64Id(r, s, state);
  const t = r.u16(), fl = r.u8v();
  const m = (t !== NONE ? 1 : 0) | (fl !== 0 ? 2 : 0);
  s.mask.byte(m);
  if (m & 1) s.strIdx.varint(t);
  if (m & 2) s.attr.byte(fl);
  packLine(r, s, state);
}

function unpackRail(s, w, state) {
  unpackF64Id(s, w, state);
  const m = s.mask.byte();
  w.u16(m & 1 ? s.strIdx.varint() : NONE);
  w.u8v(m & 2 ? s.attr.byte() : 0);
  unpackLine(s, w, state);
}

function packArea(r, s, state) {
  packF64Id(r, s, state);
  const k = r.u8v(), name = r.u16(), nr = r.u8v();
  const m = (name !== NONE ? 1 : 0) | (nr !== 1 ? 2 : 0);
  s.mask.byte(m);
  s.attr.byte(k);
  if (m & 1) s.strIdx.varint(name);
  if (m & 2) s.attr.byte(nr);
  for (let i = 0; i < nr; i++) packLine(r, s, state);
}

function unpackArea(s, w, state) {
  unpackF64Id(s, w, state);
  const m = s.mask.byte();
  w.u8v(s.attr.byte());
  w.u16(m & 1 ? s.strIdx.varint() : NONE);
  const nr = m & 2 ? s.attr.byte() : 1;
  w.u8v(nr);
  for (let i = 0; i < nr; i++) unpackLine(s, w, state);
}

function packList(r, s, fn) {
  const n = r.u32();
  s.meta.varint(n);
  for (let i = 0; i < n; i++) fn();
}

function unpackList(s, w, fn) {
  const n = s.meta.varint();
  w.u32(n);
  for (let i = 0; i < n; i++) fn();
}

function encodeStreams(v1) {
  if (v1.byteLength < 16) throw new Error('svět: neúplný soubor v1');
  const dv = new DataView(v1.buffer, v1.byteOffset, v1.byteLength);
  const magic = dv.getUint32(0, true);
  const ver = dv.getUint16(4, true);
  const flags = dv.getUint16(6, true);
  if (!isWorldMagic(magic) || ver !== V1_VERSION) throw new Error('svět: neplatná hlavička v1');

  let core = v1;
  let pitches = null;
  if (magic === MAGIC_TILE && (flags & TILE_PITCHES)) {
    const count = dv.getUint32(v1.byteLength - 4, true);
    const tailLen = 4 + count * PITCH_BYTES;
    if (!count || v1.byteLength - tailLen < 16) throw new Error('svět: neplatná délka hřišť');
    core = v1.subarray(0, v1.byteLength - tailLen);
    pitches = v1.subarray(v1.byteLength - tailLen);
  }

  const r = new RawReader(core);
  r.o = 8;
  const s = makeStreams();
  const state = { prevId: 0, prevX: 0, prevZ: 0 };

  s.meta.varint(r.u32()); // coords
  const nStr = r.u32();
  s.meta.varint(nStr);
  for (let i = 0; i < nStr; i++) {
    const len = r.u16();
    s.strLen.varint(len);
    s.strData.bytes(r.slice(len));
  }

  if (magic === MAGIC_TILE) {
    s.meta.i16(r.i16()); s.meta.i16(r.i16()); // tx, tz
    packList(r, s, () => packBuilding(r, s, state));
    packList(r, s, () => packRoad(r, s, state));
    packList(r, s, () => packRail(r, s, state));
    packList(r, s, () => packArea(r, s, state));
    packList(r, s, () => {
      packF64Id(r, s, state);
      const x = r.i32(), z = r.i32();
      s.origX.zz(x - state.prevX); s.origZ.zz(z - state.prevZ);
      state.prevX = x; state.prevZ = z;
      const k = r.u16(), name = r.u16();
      const m = (k !== NONE ? 1 : 0) | (name !== NONE ? 2 : 0);
      s.mask.byte(m);
      if (m & 1) s.strIdx.varint(k);
      if (m & 2) s.strIdx.varint(name);
    });
    const nt = r.u32();
    s.meta.varint(nt);
    for (let i = 0; i < nt; i++) {
      const x = r.i32(), z = r.i32();
      s.origX.zz(x - state.prevX); s.origZ.zz(z - state.prevZ);
      state.prevX = x; state.prevZ = z;
    }
    let sections = 0;
    const secPos = s.meta.o;
    s.meta.byte(0);
    if (r.o < core.length) {
      sections |= 1;
      for (let i = 0; i < nt; i++) { s.attr.byte(r.u8v()); s.attr.byte(r.u8v()); }
      const nh = r.u32();
      s.meta.varint(nh);
      for (let i = 0; i < nh; i++) {
        const x0 = r.i32(), z0 = r.i32(), x1 = r.i32(), z1 = r.i32();
        s.origX.zz(x0 - state.prevX); s.origZ.zz(z0 - state.prevZ);
        state.prevX = x0; state.prevZ = z0;
        s.origX.zz(x1 - x0); s.origZ.zz(z1 - z0);
        s.attr.byte(r.u8v()); s.attr.byte(r.u8v());
      }
    }
    if (r.o < core.length) {
      sections |= 2;
      const nf = r.u32();
      s.meta.varint(nf);
      for (let i = 0; i < nf; i++) {
        const x = r.i32(), z = r.i32();
        s.origX.zz(x - state.prevX); s.origZ.zz(z - state.prevZ);
        state.prevX = x; state.prevZ = z;
        s.attr.byte(r.u8v()); s.attr.byte(r.u8v());
      }
    }
    if (r.o < core.length) {
      sections |= 4;
      const nc = r.u32();
      s.meta.varint(nc);
      for (let i = 0; i < nc; i++) {
        const x = r.i32(), z = r.i32();
        s.origX.zz(x - state.prevX); s.origZ.zz(z - state.prevZ);
        state.prevX = x; state.prevZ = z;
        s.attr.byte(r.u8v());
      }
    }
    if (r.o < core.length) {
      sections |= 8;
      const rem = core.subarray(r.o);
      s.meta.varint(rem.length);
      s.tail.bytes(rem);
    }
    if (pitches) {
      sections |= 16;
      s.meta.varint(pitches.length);
      s.tail.bytes(pitches);
    }
    s.meta.u8[secPos] = sections;
  } else if (magic === MAGIC_BASE) {
    s.meta.bytes(r.slice(16)); // bbox (4 × f32)
    packList(r, s, () => packArea(r, s, state));
    packList(r, s, () => packRoad(r, s, state));
    packList(r, s, () => packRail(r, s, state));
    packList(r, s, () => packRoad(r, s, state));
    packList(r, s, () => {
      const x = r.i32(), z = r.i32(), name = r.u16();
      s.origX.zz(x - state.prevX); s.origZ.zz(z - state.prevZ);
      state.prevX = x; state.prevZ = z;
      const hasName = name !== NONE ? 1 : 0;
      s.mask.byte(hasName);
      if (hasName) s.strIdx.varint(name);
    });
    if (r.o !== core.length) throw new Error('svět: neočekávaná data na konci base.bin');
  } else if (magic === MAGIC_LOD) {
    let prevLodId = 0;
    packList(r, s, () => {
      s.meta.i16(r.i16()); s.meta.i16(r.i16()); // tx, tz
      packList(r, s, () => {
        const id = r.u32();
        s.id.zz(id - prevLodId);
        prevLodId = id;
        const h = r.u16(), c = r.u16(), rc = r.u16(), roof = r.u16(), t = r.u16();
        const m = (c !== NONE ? 1 : 0) | (rc !== NONE ? 2 : 0) | (roof !== NONE ? 4 : 0) | (t !== NONE ? 8 : 0);
        s.mask.byte(m);
        s.h.varint(h);
        if (m & 1) s.strIdx.varint(c);
        if (m & 2) s.strIdx.varint(rc);
        if (m & 4) s.strIdx.varint(roof);
        if (m & 8) s.strIdx.varint(t);
        packLine(r, s, state);
      });
    });
    const rem = core.subarray(r.o);
    s.meta.varint(rem.length);
    if (rem.length) s.tail.bytes(rem);
  } else if (magic === MAGIC_OVERVIEW) {
    s.meta.bytes(r.slice(16)); // bbox (4 × f32)
    packList(r, s, () => packArea(r, s, state));
    packList(r, s, () => packRoad(r, s, state));
    packList(r, s, () => packRail(r, s, state));
    if (r.o !== core.length) throw new Error('svět: neočekávaná data na konci overview.bin');
  }

  // Sestavení tabulky délek + proudů
  const views = STREAM_NAMES.map(k => s[k].view());
  const hdr = new BufWriter(64);
  hdr.varint(views.length);
  for (const v of views) hdr.varint(v.length);
  const hdrView = hdr.view();
  let total = hdrView.length;
  for (const v of views) total += v.length;
  const payload = new Uint8Array(total);
  payload.set(hdrView, 0);
  let p = hdrView.length;
  for (const v of views) { payload.set(v, p); p += v.length; }
  return payload;
}

function decodeStreams(magic, flags, rawLen, payload) {
  const top = new BufReader(payload);
  const count = top.varint();
  if (count !== STREAM_NAMES.length) throw new Error('svět: neplatný počet proudů');
  const lens = new Array(count);
  for (let i = 0; i < count; i++) lens[i] = top.varint();
  const s = {};
  for (let i = 0; i < count; i++) s[STREAM_NAMES[i]] = new BufReader(top.bytes(lens[i]));
  if (top.o !== payload.length) throw new Error('svět: přebytečná data za proudy');

  const w = new RawWriter(rawLen);
  const state = { prevId: 0, prevX: 0, prevZ: 0 };

  w.u32(magic);
  w.u16(V1_VERSION);
  w.u16(flags);
  w.u32(s.meta.varint()); // coords
  const nStr = s.meta.varint();
  w.u32(nStr);
  for (let i = 0; i < nStr; i++) {
    const len = s.strLen.varint();
    w.u16(len);
    w.bytes(s.strData.bytes(len));
  }

  if (magic === MAGIC_TILE) {
    w.i16(s.meta.i16()); w.i16(s.meta.i16());
    unpackList(s, w, () => unpackBuilding(s, w, state));
    unpackList(s, w, () => unpackRoad(s, w, state));
    unpackList(s, w, () => unpackRail(s, w, state));
    unpackList(s, w, () => unpackArea(s, w, state));
    unpackList(s, w, () => {
      unpackF64Id(s, w, state);
      const x = (state.prevX + s.origX.zz()) | 0;
      const z = (state.prevZ + s.origZ.zz()) | 0;
      state.prevX = x; state.prevZ = z;
      w.i32(x); w.i32(z);
      const m = s.mask.byte();
      w.u16(m & 1 ? s.strIdx.varint() : NONE);
      w.u16(m & 2 ? s.strIdx.varint() : NONE);
    });
    const nt = s.meta.varint();
    w.u32(nt);
    for (let i = 0; i < nt; i++) {
      const x = (state.prevX + s.origX.zz()) | 0;
      const z = (state.prevZ + s.origZ.zz()) | 0;
      state.prevX = x; state.prevZ = z;
      w.i32(x); w.i32(z);
    }
    const sections = s.meta.byte();
    if (sections & 1) {
      for (let i = 0; i < nt; i++) { w.u8v(s.attr.byte()); w.u8v(s.attr.byte()); }
      const nh = s.meta.varint();
      w.u32(nh);
      for (let i = 0; i < nh; i++) {
        const x0 = (state.prevX + s.origX.zz()) | 0;
        const z0 = (state.prevZ + s.origZ.zz()) | 0;
        state.prevX = x0; state.prevZ = z0;
        const x1 = (x0 + s.origX.zz()) | 0;
        const z1 = (z0 + s.origZ.zz()) | 0;
        w.i32(x0); w.i32(z0); w.i32(x1); w.i32(z1);
        w.u8v(s.attr.byte()); w.u8v(s.attr.byte());
      }
    }
    if (sections & 2) {
      const nf = s.meta.varint();
      w.u32(nf);
      for (let i = 0; i < nf; i++) {
        const x = (state.prevX + s.origX.zz()) | 0;
        const z = (state.prevZ + s.origZ.zz()) | 0;
        state.prevX = x; state.prevZ = z;
        w.i32(x); w.i32(z);
        w.u8v(s.attr.byte()); w.u8v(s.attr.byte());
      }
    }
    if (sections & 4) {
      const nc = s.meta.varint();
      w.u32(nc);
      for (let i = 0; i < nc; i++) {
        const x = (state.prevX + s.origX.zz()) | 0;
        const z = (state.prevZ + s.origZ.zz()) | 0;
        state.prevX = x; state.prevZ = z;
        w.i32(x); w.i32(z);
        w.u8v(s.attr.byte());
      }
    }
    if (sections & 8) {
      const remLen = s.meta.varint();
      w.bytes(s.tail.bytes(remLen));
    }
    if (sections & 16) {
      const pitchLen = s.meta.varint();
      w.bytes(s.tail.bytes(pitchLen));
    }
  } else if (magic === MAGIC_BASE) {
    w.bytes(s.meta.bytes(16));
    unpackList(s, w, () => unpackArea(s, w, state));
    unpackList(s, w, () => unpackRoad(s, w, state));
    unpackList(s, w, () => unpackRail(s, w, state));
    unpackList(s, w, () => unpackRoad(s, w, state));
    unpackList(s, w, () => {
      const x = (state.prevX + s.origX.zz()) | 0;
      const z = (state.prevZ + s.origZ.zz()) | 0;
      state.prevX = x; state.prevZ = z;
      w.i32(x); w.i32(z);
      w.u16(s.mask.byte() ? s.strIdx.varint() : NONE);
    });
  } else if (magic === MAGIC_LOD) {
    let prevLodId = 0;
    unpackList(s, w, () => {
      w.i16(s.meta.i16()); w.i16(s.meta.i16());
      unpackList(s, w, () => {
        const id = (prevLodId + s.id.zz()) >>> 0;
        prevLodId = id;
        w.u32(id);
        const m = s.mask.byte();
        w.u16(s.h.varint());
        w.u16(m & 1 ? s.strIdx.varint() : NONE);
        w.u16(m & 2 ? s.strIdx.varint() : NONE);
        w.u16(m & 4 ? s.strIdx.varint() : NONE);
        w.u16(m & 8 ? s.strIdx.varint() : NONE);
        unpackLine(s, w, state);
      });
    });
    const remLen = s.meta.varint();
    if (remLen) w.bytes(s.tail.bytes(remLen));
  } else if (magic === MAGIC_OVERVIEW) {
    w.bytes(s.meta.bytes(16));
    unpackList(s, w, () => unpackArea(s, w, state));
    unpackList(s, w, () => unpackRoad(s, w, state));
    unpackList(s, w, () => unpackRail(s, w, state));
  }

  if (w.o !== rawLen) throw new Error(`svět: délka rozbaleného souboru nesouhlasí (${w.o} vs ${rawLen})`);
  return w.u8;
}

function worldHeader(u8) {
  if (u8.byteLength < 8) return null;
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const magic = dv.getUint32(0, true);
  if (!isWorldMagic(magic)) return null;
  const ver = dv.getUint16(4, true);
  const flags = dv.getUint16(6, true);
  return { dv, magic, ver, flags };
}

/** Zabalí v1 soubor světa (PLWT/PLWB/PLWL/PLWO) do deterministické verze 2 (sloupcový přepis + zlib). */
export function packWorld(buf) {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const h = worldHeader(u8);
  if (!h) throw new Error('svět: neplatný soubor (magic)');
  if (h.ver === WORLD_PACKED_VERSION) return u8.slice();
  if (h.ver !== V1_VERSION) throw new Error(`svět: nepodporovaná verze ${h.ver}`);
  if (!deflateSync) throw new Error('svět: synchronní komprese není v tomto prostředí dostupná');
  const payload = encodeStreams(u8);
  const compressed = deflateSync(payload);
  const out = new Uint8Array(PACK_HEADER + compressed.byteLength);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, h.magic, true);
  dv.setUint16(4, WORLD_PACKED_VERSION, true);
  dv.setUint16(6, h.flags, true);
  dv.setUint32(8, u8.byteLength, true);
  out.set(compressed, PACK_HEADER);
  return out;
}

/** Synchronní rozbalení souboru světa na kanonický formát v1 (Node / testy; v1 vrací beze změny). */
export function unpackWorldSync(buf) {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const h = worldHeader(u8);
  if (!h || h.ver !== WORLD_PACKED_VERSION) return u8;
  if (u8.byteLength <= PACK_HEADER) throw new Error('svět: chybí komprimovaná data');
  const rawLen = h.dv.getUint32(8, true);
  if (rawLen < 16 || rawLen > MAX_RAW_LEN) throw new Error('svět: neplatná délka rozbalených dat');
  if (!inflateSync) throw new Error('svět: v prohlížeči použij asynchronní unpackWorld()');
  return decodeStreams(h.magic, h.flags, rawLen, inflateSync(u8.subarray(PACK_HEADER)));
}

/** Asynchronní rozbalení souboru světa na kanonický formát v1 (DecompressionStream v prohlížeči i Node). */
export async function unpackWorld(buf) {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const h = worldHeader(u8);
  if (!h || h.ver !== WORLD_PACKED_VERSION) {
    return u8.byteOffset === 0 && u8.byteLength === u8.buffer.byteLength ? u8 : u8.slice();
  }
  if (u8.byteLength <= PACK_HEADER) throw new Error('svět: chybí komprimovaná data');
  const rawLen = h.dv.getUint32(8, true);
  if (rawLen < 16 || rawLen > MAX_RAW_LEN) throw new Error('svět: neplatná délka rozbalených dat');
  return decodeStreams(h.magic, h.flags, rawLen, await inflateAsync(u8.subarray(PACK_HEADER)));
}
