// Bezztrátový obal silničního grafu public/data/roads.bin (PLRG v5). Rozbalení vrací bajtově shodný formát
// v1–v4 z roadCodec.mjs, takže se nemění pořadí hran a cest ani otisk trasy maratonu (počítá se z rozbalených dat).
//
// Hlavička (12 B): magic 'PLRG' (u32 LE), verze = 5 (u16), způsob (u16), délka rozbalených dat (u32), pak proud
// zlib (RFC 1950; level 9 v Node, DecompressionStream('deflate') v prohlížeči).
//  • způsob 0: v proudu je původní soubor beze změny,
//  • způsob 1: v proudu je tabulka délek a za ní sloupce. Hrany jsou seřazené po cestách tak, jak na sebe navazují
//    (konec jedné = začátek další), takže odpadá index cesty a většina počátečních uzlů. Původní pořadí
//    (podle a, b a cesty; souběžné hrany v pořadí ze souboru) se při rozbalení dopočítá.
// packRoads výsledek vždy rozbalí a porovná; graf s jiným pořadím hran uloží způsobem 0.
import { deflateSync, inflateAsync, inflateSync } from './terrainZlib.mjs';

export const ROAD_PACKED_VERSION = 5;
const MAGIC = 0x47524c50; // 'PLRG'
const HEADER = 12;
const PLAIN = 0, CHAINS = 1;
const MAX_RAW_LEN = 128 * 1024 * 1024;
const fail = (why) => { throw new Error(`roads.bin: poškozený obal (${why})`); };

const bytesOf = (buf) => (buf instanceof Uint8Array ? buf : new Uint8Array(buf));

class Out {
  constructor(size = 1 << 12) { this.u = new Uint8Array(size); this.o = 0; }
  ensure(n) {
    if (this.o + n <= this.u.length) return;
    const next = new Uint8Array(Math.max(this.u.length * 2, this.o + n));
    next.set(this.u.subarray(0, this.o));
    this.u = next;
  }
  u8(v) { this.ensure(1); this.u[this.o++] = v; }
  vu(v) {
    this.ensure(8);
    while (v >= 128) { this.u[this.o++] = (v % 128) | 128; v = Math.floor(v / 128); }
    this.u[this.o++] = v;
  }
  vs(v) { this.vu(v < 0 ? -2 * v - 1 : 2 * v); }
  /** zkopíruje jedno číslo ze čtečky po bajtech, bez dekódování */
  copy(r) {
    this.ensure(8);
    const { u } = r, end = r.o + 8;
    let b;
    do {
      if (r.o >= u.length || r.o >= end) fail('číslo');
      b = u[r.o++];
      this.u[this.o++] = b;
    } while (b > 127);
  }
  bytes(b) { this.ensure(b.length); this.u.set(b, this.o); this.o += b.length; }
  view() { return this.u.subarray(0, this.o); }
}

class In {
  constructor(u) { this.u = u; this.o = 0; }
  u8() { if (this.o >= this.u.length) fail('konec dat'); return this.u[this.o++]; }
  vu() {
    if (this.o < this.u.length && this.u[this.o] < 128) return this.u[this.o++];
    let v = 0, m = 1;
    for (let i = 0; i < 8; i++) {
      const b = this.u8();
      v += (b & 127) * m;
      if (b < 128) return v;
      m *= 128;
    }
    return fail('číslo');
  }
  vs() { const v = this.vu(); return v % 2 ? -(v + 1) / 2 : v / 2; }
  /** přeskočí n čísel */
  skip(n) {
    const { u } = this;
    let o = this.o;
    for (; n > 0; o++) if (o >= u.length) fail('konec dat'); else if (u[o] < 128) n--;
    this.o = o;
  }
  /** počet položek, z nichž každá zabírá ve zdroji aspoň bajt */
  count(max) { const n = this.vu(); if (n > max) fail('počet'); return n; }
  take(n) { if (this.o + n > this.u.length) fail('konec dat'); this.o += n; return this.u.subarray(this.o - n, this.o); }
  rest() { return this.take(this.u.length - this.o); }
}

const COLUMNS = [
  'counts', 'nameLen', 'names',
  'wayId', 'wayCls', 'wayLanes', 'waySpeed', 'wayLimit', 'wayW', 'wayFlags', 'waySurf', 'wayName',
  'nodeX', 'nodeZ', 'nodeFlags',
  'wayEdges', 'jump', 'start', 'span', 'edgeFlags', 'points', 'shapeX', 'shapeZ', 'tail',
];

function split(raw) {
  const r = new In(raw), c = Object.fromEntries(COLUMNS.map((name) => [name, new Out()]));
  r.take(4);
  const version = r.u8() | (r.u8() << 8), reserved = r.u8() | (r.u8() << 8);
  if (version < 1 || version >= ROAD_PACKED_VERSION) throw new Error('roads.bin: nepodporovaná verze ' + version);
  c.counts.vu(version); c.counts.vu(reserved);
  const names = r.vu(); c.counts.vu(names);
  for (let i = 0; i < names; i++) { const n = r.vu(); c.nameLen.vu(n); c.names.bytes(r.take(n)); }
  const ways = r.vu(); c.counts.vu(ways);
  for (let i = 0; i < ways; i++) {
    c.wayId.vu(r.vu()); c.wayCls.u8(r.u8()); c.wayLanes.u8(r.u8()); c.waySpeed.u8(r.u8());
    if (version >= 3) c.wayLimit.u8(r.u8());
    c.wayW.vu(r.vu()); c.wayFlags.u8(r.u8()); c.waySurf.u8(r.u8()); c.wayName.vu(r.vu());
  }
  const nodes = r.vu(); c.counts.vu(nodes);
  for (let i = 0; i < nodes; i++) { c.nodeX.vu(r.vu()); c.nodeZ.vu(r.vu()); c.nodeFlags.u8(r.u8()); }
  const edges = r.vu(); c.counts.vu(edges);
  const list = [], perWay = Array.from({ length: ways }, () => []);
  let a = 0;
  for (let i = 0; i < edges; i++) {
    a += r.vu();
    const e = { a, b: a + r.vs(), way: r.vu(), flags: r.u8(), shape: [] };
    for (let n = 2 * r.vu(); n > 0; n--) e.shape.push(r.vu());
    if (!perWay[e.way]) fail('cesta hrany');
    list.push(e); perWay[e.way].push(e);
  }
  c.tail.bytes(r.rest());
  let from = 0;
  for (const rest of perWay) {
    c.wayEdges.vu(rest.length);
    const ends = new Set(rest.map((e) => e.b));
    // Z rovnocenných hran se bere vždy první, takže souběžné hrany (stejné a, b, cesta) drží pořadí ze souboru.
    let at = rest.findIndex((e) => !ends.has(e.a)), prev = null;
    while (rest.length) {
      if (prev) at = rest.findIndex((e) => e.a === prev.b);
      if (prev) c.jump.u8(at < 0 ? 1 : 0);
      if (!prev || at < 0) { at = Math.max(at, 0); c.start.vs(rest[at].a - from); from = rest[at].a; }
      const [e] = rest.splice(at, 1);
      c.span.vs(e.b - e.a);
      c.edgeFlags.u8(prev ? e.flags ^ prev.flags : e.flags);
      c.points.vu(e.shape.length / 2);
      e.shape.forEach((v, k) => (k % 2 ? c.shapeZ : c.shapeX).vu(v));
      prev = e;
    }
  }
  const out = new Out(raw.length);
  for (const name of COLUMNS) out.vu(c[name].o);
  for (const name of COLUMNS) out.bytes(c[name].view());
  return out.view();
}

function join(body, rawLen) {
  const head = new In(body), sizes = COLUMNS.map(() => head.vu()), c = {};
  COLUMNS.forEach((name, i) => { c[name] = new In(head.take(sizes[i])); });
  if (head.o !== body.length) fail('délka sloupců');
  const w = new Out(rawLen + 16), n = c.counts, version = n.vu(), reserved = n.vu();
  for (let i = 0; i < 4; i++) w.u8((MAGIC >>> (8 * i)) & 255);
  w.u8(version & 255); w.u8(version >> 8); w.u8(reserved & 255); w.u8(reserved >> 8);
  const names = n.count(c.nameLen.u.length); w.vu(names);
  for (let i = 0; i < names; i++) { const len = c.nameLen.vu(); w.vu(len); w.bytes(c.names.take(len)); }
  const ways = n.count(c.wayCls.u.length); w.vu(ways);
  for (let i = 0; i < ways; i++) {
    w.copy(c.wayId); w.u8(c.wayCls.u8()); w.u8(c.wayLanes.u8()); w.u8(c.waySpeed.u8());
    if (version >= 3) w.u8(c.wayLimit.u8());
    w.copy(c.wayW); w.u8(c.wayFlags.u8()); w.u8(c.waySurf.u8()); w.copy(c.wayName);
  }
  const nodes = n.count(c.nodeFlags.u.length); w.vu(nodes);
  for (let i = 0; i < nodes; i++) { w.copy(c.nodeX); w.copy(c.nodeZ); w.u8(c.nodeFlags.u8()); }

  const edges = n.count(c.edgeFlags.u.length); w.vu(edges);
  const g = {
    a: new Uint32Array(edges), b: new Uint32Array(edges), way: new Uint32Array(edges), flags: new Uint8Array(edges),
    points: new Uint32Array(edges), x: new Uint32Array(edges), z: new Uint32Array(edges),
  };
  const first = new Uint32Array(nodes + 1);
  let i = 0, from = 0;
  for (let way = 0; way < ways; way++) {
    let a = 0, flags = 0;
    for (let k = 0, count = c.wayEdges.vu(); k < count; k++, i++) {
      if (i >= edges) fail('počet hran');
      if (!k || c.jump.u8()) { from += c.start.vs(); a = from; }
      const b = a + c.span.vs();
      if (a < 0 || a >= nodes || b < 0 || b >= nodes) fail('uzel hrany');
      flags ^= c.edgeFlags.u8();
      g.a[i] = a; g.b[i] = b; g.way[i] = way; g.flags[i] = flags;
      const points = g.points[i] = c.points.vu();
      g.x[i] = c.shapeX.o; g.z[i] = c.shapeZ.o;
      c.shapeX.skip(points); c.shapeZ.skip(points);
      first[a + 1]++;
      a = b;
    }
  }
  if (i !== edges) fail('počet hran');
  // Přihrádky podle a; uvnitř je jen pár hran, takže stačí stabilní řazení vkládáním.
  for (let a = 0; a < nodes; a++) first[a + 1] += first[a];
  const next = first.slice(), order = new Uint32Array(edges);
  for (let e = 0; e < edges; e++) {
    const a = g.a[e];
    let at = next[a]++;
    for (; at > first[a]; at--) {
      const o = order[at - 1];
      if ((g.b[o] - g.b[e] || g.way[o] - g.way[e]) <= 0) break;
      order[at] = o;
    }
    order[at] = e;
  }
  let pa = 0;
  for (let k = 0; k < edges; k++) {
    const e = order[k], a = g.a[e];
    w.vu(a - pa); pa = a;
    w.vs(g.b[e] - a); w.vu(g.way[e]); w.u8(g.flags[e]); w.vu(g.points[e]);
    c.shapeX.o = g.x[e]; c.shapeZ.o = g.z[e];
    for (let q = g.points[e]; q > 0; q--) { w.copy(c.shapeX); w.copy(c.shapeZ); }
  }
  w.bytes(c.tail.rest());
  if (w.o !== rawLen) fail('délka');
  return w.view();
}

/** Hlavička obalu, nebo null u nezabaleného souboru (v1–v4 i cizí data, ta odmítne decodeRoads). */
function header(u) {
  if (u.length < 8) return null;
  const v = new DataView(u.buffer, u.byteOffset, u.byteLength);
  if (v.getUint32(0, true) !== MAGIC || v.getUint16(4, true) !== ROAD_PACKED_VERSION) return null;
  if (u.length < HEADER) fail('hlavička');
  const mode = v.getUint16(6, true), rawLen = v.getUint32(8, true);
  if (mode !== PLAIN && mode !== CHAINS) fail('způsob');
  if (rawLen > MAX_RAW_LEN) fail('délka');
  return { mode, rawLen };
}

function restore(body, { mode, rawLen }) {
  if (mode === CHAINS) return join(body, rawLen);
  if (body.length !== rawLen) fail('délka');
  return body;
}

const equal = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

/** Soubor v1–v4 → v5 (jen Node: pipeline a testy). Už zabalený soubor vrátí beze změny. */
export function packRoads(buf) {
  const raw = bytesOf(buf);
  if (header(raw)) return raw;
  let mode = CHAINS, body = split(raw);
  try { if (!equal(join(body, raw.length), raw)) mode = PLAIN; } catch { mode = PLAIN; }
  if (mode === PLAIN) body = raw;
  const z = deflateSync(body), out = new Uint8Array(HEADER + z.length), v = new DataView(out.buffer);
  v.setUint32(0, MAGIC, true); v.setUint16(4, ROAD_PACKED_VERSION, true); v.setUint16(6, mode, true); v.setUint32(8, raw.length, true);
  out.set(z, HEADER);
  return out;
}

/** v5 → původní bajty; nezabalený soubor vrátí beze změny. Jen Node (prohlížeč nemá synchronní zlib). */
export function unpackRoadsSync(buf) {
  const u = bytesOf(buf), h = header(u);
  if (!h) return u;
  if (!inflateSync) throw new Error('roads.bin: v prohlížeči použij unpackRoads');
  return restore(inflateSync(u.subarray(HEADER)), h);
}

/** v5 → původní bajty v prohlížeči i v Node; nezabalený soubor vrátí beze změny. */
export async function unpackRoads(buf) {
  const u = bytesOf(buf), h = header(u);
  return h ? restore(await inflateAsync(u.subarray(HEADER)), h) : u;
}
