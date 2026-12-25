// Čtení výřezu OSM ve formátu PBF (Geofabrik) bez závislostí a převod na prvky ve tvaru, jaký vrací Overpass
// `out geom`. Popis formátu: https://wiki.openstreetmap.org/wiki/PBF_Format
// Celý výřez se drží v typovaných polích, takže Praha (45 MB) se vejde asi do 1 GB paměti; větší území číst po krajích.
import { readFile } from 'node:fs/promises';
import { inflateSync } from 'node:zlib';

/** Čtečka zpráv protobuf nad Uint8Array. Čísla do 2^53, OSM víc nepotřebuje. */
class Reader {
  constructor(buf, pos = 0, end = buf.length) { this.buf = buf; this.pos = pos; this.end = end; }
  varint() {
    const { buf } = this;
    let lo = 0, shift = 0, b;
    do { b = buf[this.pos++]; lo += (b & 0x7f) * 2 ** shift; shift += 7; } while (b & 0x80);
    if (this.pos > this.end) throw new Error('PBF: neočekávaný konec zprávy');
    return lo;
  }
  /** ZigZag: lichá hodnota je záporná */
  svarint() { const n = this.varint(); return n % 2 ? -(n + 1) / 2 : n / 2; }
  sub() { const n = this.varint(), r = new Reader(this.buf, this.pos, this.pos + n); this.pos += n; return r; }
  bytes() { const n = this.varint(), b = this.buf.subarray(this.pos, this.pos + n); this.pos += n; return b; }
  skip(wire) {
    if (wire === 0) this.varint();
    else if (wire === 1) this.pos += 8;
    else if (wire === 2) { const n = this.varint(); this.pos += n; }
    else if (wire === 5) this.pos += 4;
    else throw new Error(`PBF: neznámý typ pole ${wire}`);
  }
  fields(fn) {
    while (this.pos < this.end) {
      const key = this.varint(), field = Math.floor(key / 8), wire = key % 8, before = this.pos;
      fn(field, wire);
      if (this.pos === before) this.skip(wire);
    }
  }
  packed(signed = false) {
    const r = this.sub(), out = [];
    while (r.pos < r.end) out.push(signed ? r.svarint() : r.varint());
    return out;
  }
}

/** int64 se zápornou hodnotou (posun souřadnic) je v doplňkovém kódu na 10 bajtů; výřezy ho mají nulový */
const nonNegative = (n) => { if (n > Number.MAX_SAFE_INTEGER) throw new Error('PBF: záporný posun souřadnic není podporovaný'); return n; };

/** Rostoucí typované pole. */
class Column {
  constructor(Type, size = 1 << 16) { this.a = new Type(size); this.n = 0; }
  push(v) {
    if (this.n === this.a.length) { const b = new this.a.constructor(this.n * 2); b.set(this.a); this.a = b; }
    this.a[this.n++] = v;
  }
}

function* blobs(file) {
  let pos = 0;
  while (pos < file.length) {
    const size = file.readUInt32BE(pos);
    pos += 4;
    let type = '', dataSize = 0;
    const head = new Reader(file, pos, pos + size);
    head.fields((f) => {
      if (f === 1) type = Buffer.from(head.bytes()).toString('utf8');
      else if (f === 3) dataSize = head.varint();
    });
    pos += size;
    const blob = new Reader(file, pos, pos + dataSize);
    let data = null;
    blob.fields((f) => {
      if (f === 1) data = blob.bytes();
      else if (f === 3) data = inflateSync(blob.bytes());
      else if (f >= 4 && f <= 7) throw new Error('PBF: podporovaná je jen komprese zlib');
    });
    pos += dataSize;
    if (!data) throw new Error('PBF: prázdný blok');
    yield { type, data };
  }
}

const REQUIRED = new Set(['OsmSchema-V0.6', 'DenseNodes']);

/** Načte celý výřez. Vrací { timestamp, nodes, ways, relations, position(id) }. */
export async function readPbf(path) {
  const file = await readFile(path);
  const ids = new Column(Float64Array), lats = new Column(Int32Array), lons = new Column(Int32Array);
  const refs = new Column(Float64Array);
  /** uzly se značkami: [index do ids, tags] */
  const nodes = [], ways = new Map(), relations = [];
  let timestamp = null, sorted = true;

  const addNode = (id, lat, lon, tags) => {
    if (ids.n && ids.a[ids.n - 1] >= id) sorted = false;
    if (tags) nodes.push([ids.n, tags]);
    ids.push(id); lats.push(lat); lons.push(lon);
  };
  for (const { type, data } of blobs(file)) {
    if (type === 'OSMHeader') {
      const r = new Reader(data);
      r.fields((f) => {
        if (f === 4) {
          const feature = Buffer.from(r.bytes()).toString('utf8');
          if (!REQUIRED.has(feature)) throw new Error(`PBF: nepodporovaná vlastnost ${feature}`);
        } else if (f === 32) timestamp = new Date(r.varint() * 1000).toISOString();
      });
      continue;
    }
    if (type !== 'OSMData') continue;
    const strings = [], groups = [];
    let granularity = 100, latOffset = 0, lonOffset = 0;
    const block = new Reader(data);
    block.fields((f) => {
      if (f === 1) { const t = block.sub(); t.fields((k) => { if (k === 1) strings.push(Buffer.from(t.bytes()).toString('utf8')); }); }
      else if (f === 2) groups.push(block.sub());
      else if (f === 17) granularity = block.varint();
      else if (f === 19) latOffset = nonNegative(block.varint());
      else if (f === 20) lonOffset = nonNegative(block.varint());
    });
    // souřadnice v 1e-7°, stejně jako v databázi OSM
    const coord = (offset, v) => Math.round((offset + granularity * v) / 100);
    const tagsOf = (keys, vals) => {
      if (!keys.length) return null;
      const t = {};
      for (let i = 0; i < keys.length; i++) t[strings[keys[i]]] = strings[vals[i]];
      return t;
    };
    for (const g of groups) g.fields((f) => {
      if (f === 1) {
        const r = g.sub();
        let id = 0, lat = 0, lon = 0, keys = [], vals = [];
        r.fields((k) => {
          if (k === 1) id = r.svarint();
          else if (k === 2) keys = r.packed();
          else if (k === 3) vals = r.packed();
          else if (k === 8) lat = r.svarint();
          else if (k === 9) lon = r.svarint();
        });
        addNode(id, coord(latOffset, lat), coord(lonOffset, lon), tagsOf(keys, vals));
      } else if (f === 2) {
        const r = g.sub();
        let di = [], dla = [], dlo = [], kv = [];
        r.fields((k) => {
          if (k === 1) di = r.packed(true);
          else if (k === 8) dla = r.packed(true);
          else if (k === 9) dlo = r.packed(true);
          else if (k === 10) kv = r.packed();
        });
        let id = 0, lat = 0, lon = 0, p = 0;
        for (let i = 0; i < di.length; i++) {
          id += di[i]; lat += dla[i]; lon += dlo[i];
          let tags = null;
          if (kv.length) {
            while (kv[p]) { (tags ??= {})[strings[kv[p]]] = strings[kv[p + 1]]; p += 2; }
            p++;
          }
          addNode(id, coord(latOffset, lat), coord(lonOffset, lon), tags);
        }
      } else if (f === 3) {
        const r = g.sub();
        let id = 0, keys = [], vals = [], dr = [];
        r.fields((k) => {
          if (k === 1) id = r.varint();
          else if (k === 2) keys = r.packed();
          else if (k === 3) vals = r.packed();
          else if (k === 8) dr = r.packed(true);
        });
        const start = refs.n;
        let ref = 0;
        for (const d of dr) refs.push(ref += d);
        ways.set(id, { id, tags: tagsOf(keys, vals), start, n: dr.length });
      } else if (f === 4) {
        const r = g.sub();
        let id = 0, keys = [], vals = [], roles = [], mem = [], types = [];
        r.fields((k) => {
          if (k === 1) id = r.varint();
          else if (k === 2) keys = r.packed();
          else if (k === 3) vals = r.packed();
          else if (k === 8) roles = r.packed();
          else if (k === 9) mem = r.packed(true);
          else if (k === 10) types = r.packed();
        });
        let ref = 0;
        const members = mem.map((d, i) => ({ type: ['node', 'way', 'relation'][types[i]], ref: ref += d, role: strings[roles[i]] }));
        relations.push({ id, tags: tagsOf(keys, vals), members });
      }
    });
  }
  if (!sorted) throw new Error('PBF: uzly nejsou seřazené podle id');

  const idA = ids.a, count = ids.n;
  /** index uzlu, nebo -1, pokud ve výřezu není */
  const indexOf = (id) => {
    let lo = 0, hi = count - 1;
    while (lo <= hi) { const m = (lo + hi) >> 1, v = idA[m]; if (v === id) return m; if (v < id) lo = m + 1; else hi = m - 1; }
    return -1;
  };
  const latLon = (i) => ({ lat: lats.a[i] / 1e7, lon: lons.a[i] / 1e7 });
  const wayRefs = (w) => Array.from(refs.a.subarray(w.start, w.start + w.n));
  /** geometrie cesty jen z uzlů, které výřez obsahuje */
  const wayGeometry = (w) => {
    const out = [];
    for (let k = w.start; k < w.start + w.n; k++) { const i = indexOf(refs.a[k]); if (i >= 0) out.push(latLon(i)); }
    return out;
  };
  return {
    timestamp, ways, relations, wayRefs, wayGeometry,
    counts: { nodes: count, ways: ways.size, relations: relations.length },
    *taggedNodes() { for (const [i, tags] of nodes) yield { type: 'node', id: idA[i], ...latLon(i), tags }; },
  };
}

/** Protíná úsečka obdélník [jih, západ, sever, východ]? */
function segmentHits(a, b, [S, W, N, E]) {
  let t0 = 0, t1 = 1;
  const dx = b.lon - a.lon, dy = b.lat - a.lat;
  for (const [p, q] of [[-dx, a.lon - W], [dx, E - a.lon], [-dy, a.lat - S], [dy, N - a.lat]]) {
    if (p === 0) { if (q < 0) return false; continue; }
    const t = q / p;
    if (p < 0) { if (t > t1) return false; if (t > t0) t0 = t; }
    else { if (t < t0) return false; if (t < t1) t1 = t; }
  }
  return true;
}
/** Stejný výběr jako Overpass: lomená čára má ve výřezu bod nebo jím prochází. */
export function lineHits(line, box) {
  if (line.length === 1) return segmentHits(line[0], line[0], box);
  for (let i = 1; i < line.length; i++) if (segmentHits(line[i - 1], line[i], box)) return true;
  return false;
}
