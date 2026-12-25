// Binární formát silničního grafu public/data/roads.bin (pipeline tools/build-roads.mjs i runtime, typy v roadCodec.d.mts).
// Samostatný soubor vedle dlaždic světa (zpětně kompatibilní: hra bez roads.bin jen nemá navigaci ani provoz).
//
// Kódování (little-endian, deterministické):
//  • 4B magic 'PLRG' + u16 verze + u16 rezerva,
//  • celá čísla jako LEB128 varint, se znaménkem zigzag; souřadnice v decimetrech,
//  • tabulka řetězců (názvy ulic): počet, pak (délka, UTF-8),
//  • cesty (OSM ways grafu, seřazené podle id): Δid, třída, pruhy, rychlost provozu km/h, právní limit (v3), šířka dm,
//    příznaky, povrch, název+1,
//  • uzly (seřazené prostorově): Δx, Δz (dm, zigzag) a příznaky,
//  • hrany (seřazené podle a, b; orientace a → b = směr OSM cesty): Δa, b − a (zigzag), index cesty, příznaky,
//    počet mezilehlých bodů tvaru a jejich Δx, Δz od předchozího bodu (začíná uzlem a).
// Vydaný soubor je ještě v bezztrátovém obalu v5 (roadPack.mjs); v prohlížeči ho rozbalí fetchRoads.
import { unpackRoadsSync } from './roadPack.mjs';

export const ROAD_MAGIC = 0x47524c50; // 'PLRG'
/** v3 = povrchový graf, v4 = s tunely; výšky tunelů (DMR 5G, jiná licence než OSM) jsou ve vedlejším souboru `*-levels.json` */
export const ROAD_VERSION = 4;

/** třídy cest (index = kód v souboru) */
export const ROAD_CLASSES = [
  'motorway', 'motorway_link', 'trunk', 'trunk_link', 'primary', 'primary_link', 'secondary', 'secondary_link',
  'tertiary', 'tertiary_link', 'unclassified', 'residential', 'living_street', 'service', 'service_minor',
  'pedestrian', 'footway', 'crossing', 'path', 'cycleway', 'steps', 'track', 'bridleway', 'busway', 'square',
];
/** příznaky hrany */
export const EDGE = { CAR_F: 1, CAR_B: 2, BIKE_F: 4, BIKE_B: 8, FOOT: 16, SIG_B: 32, SIG_A: 64, BRIDGE: 128 };
/** příznaky uzlu */
// UNMARKED: místo pro přecházení bez zebry a značek, KERB: obrubník zakreslený v OSM (`kerb=*`)
export const NODE = { SIGNAL: 1, CROSSING: 2, STOP: 4, GIVE_WAY: 8, SIGNAL_CROSSING: 16, UNMARKED: 32, KERB: 64 };
/** příznaky cesty; UNMARKED (přechod bez značení) platí jen u třídy crossing, kde kruhový objezd nedává smysl, a sdílí s ním bit */
export const WAY = { ONEWAY: 1, SIDEWALK_L: 2, SIDEWALK_R: 4, TRAM: 8, BRIDGE: 16, ROUNDABOUT: 32, UNMARKED: 32, LIT: 64, AI: 128 };
/** povrch cesty */
export const SURFACES = ['asphalt', 'sett', 'paving', 'concrete', 'unpaved'];

class W {
  constructor() { this.buf = new Uint8Array(1 << 16); this.o = 0; }
  ensure(n) {
    if (this.o + n <= this.buf.length) return;
    let s = this.buf.length * 2;
    while (s < this.o + n) s *= 2;
    const nb = new Uint8Array(s);
    nb.set(this.buf.subarray(0, this.o));
    this.buf = nb;
  }
  u8(v) { this.ensure(1); this.buf[this.o++] = v & 0xff; }
  u16(v) { this.u8(v); this.u8(v >>> 8); }
  u32(v) { this.u16(v & 0xffff); this.u16(v >>> 16); }
  vu(v) {
    if (!(v >= 0) || !Number.isFinite(v)) throw new Error('varint: neplatná hodnota ' + v);
    // čísla až do 2^53 (OSM id): dělení místo bitových operací
    while (v >= 128) { this.u8((v % 128) | 128); v = Math.floor(v / 128); }
    this.u8(v);
  }
  vs(v) { this.vu(v < 0 ? -2 * v - 1 : 2 * v); }
  bytes(b) { this.ensure(b.length); this.buf.set(b, this.o); this.o += b.length; }
  finish() { return this.buf.slice(0, this.o); }
}

class R {
  constructor(buf) {
    this.u = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    this.o = 0;
  }
  u8() { return this.u[this.o++]; }
  u16() { return this.u8() | (this.u8() << 8); }
  u32() { return (this.u16() | (this.u16() << 16)) >>> 0; }
  vu() {
    let v = 0, m = 1, b;
    do { b = this.u[this.o++]; v += (b & 127) * m; m *= 128; } while (b & 128);
    return v;
  }
  vs() { const v = this.vu(); return v % 2 ? -(v + 1) / 2 : v / 2; }
}

const dm = (v) => Math.round(v * 10);

/**
 * Graf → bajty. Vstup: { names: string[], ways: {id, cls, lanes, speed, limit?, w, flags, surf, name}[],
 * nodes: {x, z, flags}[], edges: {a, b, way, flags, shape: number[]}[] } (name = index do names nebo -1).
 */
export function encodeRoads(g) {
  const w = new W();
  const tunnels = g.edges.flatMap((e, i) => e.tunnel ? [[i, e.tunnel]] : []);
  const hasLimits = g.ways.some((way) => way.limit !== undefined);
  const version = tunnels.length ? ROAD_VERSION : hasLimits ? 3 : 1;
  w.u32(ROAD_MAGIC); w.u16(version); w.u16(0);
  const enc = new TextEncoder();
  w.vu(g.names.length);
  for (const s of g.names) { const b = enc.encode(s); w.vu(b.length); w.bytes(b); }
  w.vu(g.ways.length);
  let pid = 0;
  for (const x of g.ways) {
    w.vu(x.id - pid); pid = x.id;
    w.u8(x.cls); w.u8(x.lanes); w.u8(x.speed);
    if (version >= 3) w.u8(x.limit ?? x.speed);
    w.vu(dm(x.w)); w.u8(x.flags); w.u8(x.surf); w.vu(x.name + 1);
  }
  w.vu(g.nodes.length);
  let px = 0, pz = 0;
  for (const n of g.nodes) {
    const x = dm(n.x), z = dm(n.z);
    w.vs(x - px); w.vs(z - pz); px = x; pz = z;
    w.u8(n.flags);
  }
  w.vu(g.edges.length);
  let pa = 0;
  for (const e of g.edges) {
    w.vu(e.a - pa); pa = e.a;
    w.vs(e.b - e.a);
    w.vu(e.way);
    w.u8(e.flags);
    const n = e.shape.length >> 1;
    w.vu(n);
    let sx = dm(g.nodes[e.a].x), sz = dm(g.nodes[e.a].z);
    for (let i = 0; i < n; i++) {
      const x = dm(e.shape[i * 2]), z = dm(e.shape[i * 2 + 1]);
      w.vs(x - sx); w.vs(z - sz); sx = x; sz = z;
    }
  }
  // řídká tabulka tunelů bez výšek (v2 a v3 je měly uvnitř); od v3 i právní rychlostní limit každé cesty
  if (version >= 2) {
    w.vu(tunnels.length);
    for (const [edge, t] of tunnels) {
      w.vu(edge); w.vu(t.tube); w.vu(dm(t.s0)); w.vu(dm(t.s1));
      w.vs(Math.round(t.g0*1000)); w.vs(Math.round(t.g1*1000));
    }
  }
  return w.finish();
}

/** výšky tunelů grafu pro soubor `*-levels.json`; null = graf bez tunelů */
export function roadLevels(g) {
  const spans = Array.isArray(g.edges) ? g.edges.flatMap((e) => e.tunnel ?? []) : [...g.tunnels?.values() ?? []];
  if (!spans.length) return null;
  return {
    note: 'Výšky vozovky tunelů ze silničního grafu vedle tohoto souboru: tube = trouba, s0 = staničení začátku hrany v m, y0 a y1 = výška na začátku a konci hrany v m nad hladinou Vltavy pod Staroměstským jezem. Modelový odhad mezi výškami u ústí z DMR 5G © ČÚZK (CC BY 4.0), upraveno.',
    tunnels: spans.map(({ tube, s0, y0, y1 }) => ({ tube, s0: dm(s0) / 10, y0: dm(y0) / 10, y1: dm(y1) / 10 })),
  };
}

/**
 * Bajty → typovaná pole (RoadGraphData). `levels` = obsah vedlejšího `*-levels.json`; bez něj se graf s tunely
 * odmítne. `null` = volající tunely nepotřebuje (dlaždice silnic, atributy cest), graf je pak vrátí bez profilů.
 */
export function decodeRoads(buf, levels) {
  const r = new R(unpackRoadsSync(buf));
  if (r.u32() !== ROAD_MAGIC) throw new Error('roads.bin: neplatný soubor (magic)');
  const ver = r.u16();
  if (ver < 1 || ver > ROAD_VERSION) throw new Error('roads.bin: nepodporovaná verze ' + ver);
  r.u16();
  const dec = new TextDecoder();
  const nNames = r.vu();
  const names = new Array(nNames);
  for (let i = 0; i < nNames; i++) { const len = r.vu(); names[i] = dec.decode(r.u.subarray(r.o, r.o + len)); r.o += len; }
  const nw = r.vu();
  const ways = {
    id: new Float64Array(nw), cls: new Uint8Array(nw), lanes: new Uint8Array(nw), speed: new Uint8Array(nw), limit: new Uint8Array(nw),
    w: new Float32Array(nw), flags: new Uint8Array(nw), surf: new Uint8Array(nw), name: new Int32Array(nw),
  };
  let pid = 0;
  for (let i = 0; i < nw; i++) {
    pid += r.vu(); ways.id[i] = pid;
    ways.cls[i] = r.u8(); ways.lanes[i] = r.u8(); ways.speed[i] = r.u8();
    ways.limit[i] = ver >= 3 ? r.u8() : ways.speed[i];
    ways.w[i] = r.vu() / 10;
    ways.flags[i] = r.u8(); ways.surf[i] = r.u8(); ways.name[i] = r.vu() - 1;
  }
  const nn = r.vu();
  const nodes = { x: new Float32Array(nn), z: new Float32Array(nn), flags: new Uint8Array(nn) };
  const nxi = new Int32Array(nn), nzi = new Int32Array(nn);
  let px = 0, pz = 0;
  for (let i = 0; i < nn; i++) {
    px += r.vs(); pz += r.vs();
    nxi[i] = px; nzi[i] = pz;
    nodes.x[i] = px / 10; nodes.z[i] = pz / 10;
    nodes.flags[i] = r.u8();
  }
  const ne = r.vu();
  const edges = { a: new Uint32Array(ne), b: new Uint32Array(ne), way: new Uint32Array(ne), flags: new Uint8Array(ne), shapeStart: new Uint32Array(ne + 1), len: new Float32Array(ne) };
  const shape = [];
  let pa = 0;
  for (let i = 0; i < ne; i++) {
    pa += r.vu();
    const a = pa, b = a + r.vs();
    edges.a[i] = a; edges.b[i] = b;
    edges.way[i] = r.vu();
    edges.flags[i] = r.u8();
    edges.shapeStart[i] = shape.length >> 1;
    const n = r.vu();
    let sx = nxi[a], sz = nzi[a];
    let len = 0, lx = nodes.x[a], lz = nodes.z[a];
    for (let k = 0; k < n; k++) {
      sx += r.vs(); sz += r.vs();
      const x = sx / 10, z = sz / 10;
      shape.push(x, z);
      len += Math.hypot(x - lx, z - lz); lx = x; lz = z;
    }
    len += Math.hypot(nodes.x[b] - lx, nodes.z[b] - lz);
    edges.len[i] = len;
  }
  edges.shapeStart[ne] = shape.length >> 1;
  const tunnels = new Map();
  if (ver >= 2) {
    const n = r.vu(), inside = ver < 4;
    if (n && !inside && levels === undefined) throw Error('roads.bin: chybí výšky tunelů (soubor *-levels.json)');
    const heights = new Map((levels?.tunnels ?? []).map((t) => [t.tube + ':' + t.s0, t]));
    if (levels && !inside && (heights.size !== n || levels.tunnels.length !== n)) throw Error('roads.bin: výšky tunelů neodpovídají grafu');
    for (let i=0; i<n; i++) {
      const edge = r.vu(), tube = r.vu(), s0 = r.vu()/10, s1 = r.vu()/10;
      const h = inside ? { y0: r.vs()/10, y1: r.vs()/10 } : heights.get(tube + ':' + s0);
      const g0=r.vs()/1000, g1=r.vs()/1000;
      if (edge >= ne || tunnels.has(edge) || s1 <= s0 || r.o > r.u.length) throw Error('roads.bin: vadný profil tunelu');
      if (levels === null) continue;
      if (!Number.isFinite(h?.y0) || !Number.isFinite(h.y1)) throw Error('roads.bin: výšky tunelů neodpovídají grafu');
      tunnels.set(edge, {tube,s0,s1,y0:h.y0,y1:h.y1,g0,g1});
    }
  }
  return { ...(tunnels.size ? {tunnels} : {}), names, ways, nodes, edges, shape: new Float32Array(shape) };
}
