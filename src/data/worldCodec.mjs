// Binární formát herních dat (sdílí ho pipeline v tools/ i runtime v src/, typy v worldCodec.d.mts).
// Popis formátu: src/data/types.ts (sekce „Binární formát“) a README.
//
// Společné prvky:
//  • little-endian, každý soubor začíná 4B magic + u16 verze + u16 rezerva,
//  • souřadnice v decimetrech (celá čísla): polyline/ring = počet bodů (u16, 0xFFFF → následuje u32),
//    první bod i32 x, i32 z, další body jako delta i16 dx, i16 dz (delta mimo rozsah i16 → značka -32768 a i32 x, i32 z),
//  • řetězce v tabulce na začátku souboru (u16 délka + UTF-8), záznamy na ně odkazují indexem u16 (0xFFFF = žádný),
//  • dekodér vrací souřadnice jako Float32Array (pohledy do jednoho bufferu na soubor), metry.
// Kódování je deterministické: stejný vstup = stejné bajty.

import { deflateSync, inflateAsync, inflateSync } from './terrainZlib.mjs';
import { WORLD_PACKED_VERSION, packWorld, unpackWorld, unpackWorldSync } from './worldPack.mjs';

export { WORLD_PACKED_VERSION, packWorld, unpackWorld, unpackWorldSync };

export const TILE_SIZE = 500;
const TAU = Math.PI * 2;
export const FORMAT_VERSION = 1;
export const TERRAIN_PACKED_VERSION = 2;
const TERRAIN_HEADER = 36;
export const MAGIC = { tile: 0x54574c50, base: 0x42574c50, lod: 0x4c574c50, overview: 0x4f574c50, terrain: 0x52544c50 }; // 'PLWT' 'PLWB' 'PLWL' 'PLWO' 'PLTR'
export const AREA_KINDS = ['water', 'park', 'grass', 'forest', 'cemetery', 'pitch', 'playground', 'vineyard', 'square', 'orchard', 'scrub', 'flowerbed', 'plaza',
  'railway', 'industrial', 'construction', 'brownfield', 'allotments', 'parking', 'parking_gravel', 'pitch_turf', 'pitch_clay', 'pitch_rubber', 'pitch_hard', 'pitch_sand'];
/** mobiliář z OSM (TileData.furn), pořadí je součást formátu: nové druhy jen na konec */
export const FURN_KINDS = ['bench', 'waste_basket', 'bollard', 'bicycle_parking', 'drinking_water', 'advertising_column', 'picnic_table', 'recycling', 'shelter', 'cafe_table', 'parasol', 'planter', 'table_tennis'];
const PITCH_SPORTS = ['soccer', 'basketball', 'tennis', 'volleyball', 'beachvolleyball', 'futnet'];
// Bit v dosud rezervované u16 hlavičce dlaždice. Žádný poziční záznam za střechami.
const TILE_PITCHES = 1, PITCH_BYTES = 25;
export const ROAD_FLAGS = { bridge: 1, tunnel: 2, tram: 4, bp: 8, arc: 16, pkL: 32, pkR: 64, pkT: 128 };
const NONE = 0xffff;

export const tileKey = (tx, tz) => `${tx},${tz}`;
export const tileOf = (x, z) => [Math.floor(x / TILE_SIZE), Math.floor(z / TILE_SIZE)];
export const tileFile = (tx, tz) => `t_${tx}_${tz}.bin`;

// ---------------------------------------------------------------- zápis
export class ByteWriter {
  constructor(size = 1 << 16) {
    this.buf = new ArrayBuffer(size);
    this.dv = new DataView(this.buf);
    this.o = 0;
  }
  ensure(n) {
    if (this.o + n <= this.buf.byteLength) return;
    let s = this.buf.byteLength * 2;
    while (s < this.o + n) s *= 2;
    const nb = new ArrayBuffer(s);
    new Uint8Array(nb).set(new Uint8Array(this.buf, 0, this.o));
    this.buf = nb;
    this.dv = new DataView(nb);
  }
  u8(v) { this.ensure(1); this.dv.setUint8(this.o, v); this.o += 1; }
  i8(v) { this.ensure(1); this.dv.setInt8(this.o, v); this.o += 1; }
  u16(v) { this.ensure(2); this.dv.setUint16(this.o, v, true); this.o += 2; }
  i16(v) { this.ensure(2); this.dv.setInt16(this.o, v, true); this.o += 2; }
  u32(v) { this.ensure(4); this.dv.setUint32(this.o, v, true); this.o += 4; }
  i32(v) { this.ensure(4); this.dv.setInt32(this.o, v, true); this.o += 4; }
  f32(v) { this.ensure(4); this.dv.setFloat32(this.o, v, true); this.o += 4; }
  f64(v) { this.ensure(8); this.dv.setFloat64(this.o, v, true); this.o += 8; }
  bytes(u8) { this.ensure(u8.length); new Uint8Array(this.buf, this.o, u8.length).set(u8); this.o += u8.length; }
  align(n) { while (this.o % n) this.u8(0); }
  /** výsledek jako Uint8Array (kopie přesné délky) */
  finish() { return new Uint8Array(this.buf.slice(0, this.o)); }
}

const dm = (v) => Math.round(v * 10);
const u16c = (v) => Math.max(0, Math.min(0xfffe, Math.round(v)));

/** tabulka řetězců: index podle prvního výskytu (deterministické) */
class StringTable {
  constructor() { this.list = []; this.map = new Map(); }
  id(s) {
    if (s === undefined || s === null || s === '') return NONE;
    s = String(s);
    let i = this.map.get(s);
    if (i === undefined) {
      i = this.list.length;
      if (i >= NONE) throw new Error('příliš mnoho řetězců');
      this.list.push(s);
      this.map.set(s, i);
    }
    return i;
  }
  write(w) {
    const enc = new TextEncoder();
    w.u32(this.list.length);
    for (const s of this.list) {
      let b = enc.encode(s);
      if (b.length > 0xffff) b = b.subarray(0, 0xffff);
      w.u16(b.length);
      w.bytes(b);
    }
  }
}

function writeCount(w, n) {
  if (n < NONE) w.u16(n);
  else { w.u16(NONE); w.u32(n); }
}

/** polyline / ring: počet bodů + první bod absolutně + delty */
function writeLine(w, p) {
  const n = p.length >> 1;
  writeCount(w, n);
  if (!n) return;
  let px = dm(p[0]), pz = dm(p[1]);
  w.i32(px); w.i32(pz);
  for (let i = 1; i < n; i++) {
    const x = dm(p[i * 2]), z = dm(p[i * 2 + 1]);
    const dx = x - px, dz = z - pz;
    if (dx > -32768 && dx <= 32767 && dz > -32768 && dz <= 32767) { w.i16(dx); w.i16(dz); }
    else { w.i16(-32768); w.i16(0); w.i32(x); w.i32(z); }
    px = x; pz = z;
  }
}

/** Zápis záznamů do binární podoby; strings se plní během průchodu, proto se tělo skládá zvlášť. */
function container(magic, writeBody) {
  const st = new StringTable();
  const body = new ByteWriter();
  const meta = { coords: 0 };
  writeBody(body, st, meta);
  const w = new ByteWriter(body.o + 1024);
  w.u32(magic); w.u16(FORMAT_VERSION); w.u16(0);
  w.u32(meta.coords);
  st.write(w);
  w.bytes(body.finish());
  return w.finish();
}

const ringsCoords = (rings) => rings.reduce((s, r) => s + r.length, 0);

function writeBuilding(w, st, meta, b) {
  w.f64(b.id);
  w.u16(u16c(b.h * 10));
  w.u16(u16c((b.minH ?? 0) * 10));
  w.u16(st.id(b.c)); w.u16(st.id(b.rc)); w.u16(st.id(b.roof)); w.u16(st.id(b.t)); w.u16(st.id(b.name));
  const rings = [b.p, ...(b.holes ?? [])];
  w.u8(rings.length);
  for (const r of rings) writeLine(w, r);
  meta.coords += ringsCoords(rings);
}
function writeRoad(w, st, meta, r) {
  w.f64(r.id);
  w.u16(u16c(r.w * 10));
  w.u16(st.id(r.t)); w.u16(st.id(r.name));
  w.u8((r.bridge ? ROAD_FLAGS.bridge : 0) | (r.tunnel ? ROAD_FLAGS.tunnel : 0) | (r.tram ? ROAD_FLAGS.tram : 0) | (r.bp ? ROAD_FLAGS.bp : 0) | (r.arc ? ROAD_FLAGS.arc : 0) | (r.pkL ? ROAD_FLAGS.pkL : 0) | (r.pkR ? ROAD_FLAGS.pkR : 0) | (r.pkT ? ROAD_FLAGS.pkT : 0));
  w.i8(Math.max(-128, Math.min(127, r.layer ?? 0)));
  writeLine(w, r.p);
  meta.coords += r.p.length;
}
function writeRail(w, st, meta, r) {
  w.f64(r.id);
  w.u16(st.id(r.t));
  w.u8((r.bridge ? ROAD_FLAGS.bridge : 0) | (r.tunnel ? ROAD_FLAGS.tunnel : 0));
  writeLine(w, r.p);
  meta.coords += r.p.length;
}
function writeArea(w, st, meta, a) {
  w.f64(a.id);
  const k = AREA_KINDS.indexOf(a.k);
  if (k < 0) throw new Error('neznámý druh plochy ' + a.k);
  w.u8(k);
  w.u16(st.id(a.name));
  const rings = [a.p, ...(a.holes ?? [])];
  w.u8(rings.length);
  for (const r of rings) writeLine(w, r);
  meta.coords += ringsCoords(rings);
}
function writeList(w, list, fn) { w.u32(list.length); for (const x of list) fn(x); }

// Řídký dodatek podle pořadí budov. Bez nových tagů vznikne původní soubor.
function writeRoofTags(w, st, buildings, required = false) {
  const tagged = [];
  buildings.forEach((b, i) => { if (b.rm || b.built) tagged.push(i); });
  if (tagged.length || required) writeList(w, tagged, i => {
    w.u32(i); w.u16(st.id(buildings[i].rm)); w.u16(st.id(buildings[i].built));
  });
}
function readRoofTags(r, buildings) {
  const count = r.u32();
  for (let i = 0; i < count; i++) {
    const b = buildings[r.u32()], rm = r.str(), built = r.str();
    if (rm !== undefined) b.rm = rm;
    if (built !== undefined) b.built = built;
  }
}

/** dlaždice světa (TileData) → bajty (s opts.compress = true komprimovaná v2) */
export function encodeTile(t, opts = {}) {
  const base = encodeTileCore(t);
  const pitches = [];
  t.areas.forEach((a, i) => { if (a.pitch) pitches.push(i); });
  let v1 = base;
  if (pitches.length) {
    const w = new ByteWriter(base.length + pitches.length * PITCH_BYTES + 4);
    w.bytes(base);
    w.dv.setUint16(6, TILE_PITCHES, true);
    // Index plochy, ne OSM ID (relace může mít více kurtů).
    for (const i of pitches) {
      const p = t.areas[i].pitch, sport = PITCH_SPORTS.indexOf(p.sport);
      if (sport < 0) throw new Error('Neznámý sport hřiště: ' + p.sport);
      w.u32(i); w.u8(sport);
      for (const v of [p.x, p.z, p.h, p.length, p.width]) w.f32(v);
    }
    w.u32(pitches.length);
    v1 = w.finish();
  }
  return opts.compress === false || !deflateSync ? v1 : packWorld(v1);
}

function encodeTileCore(t) {
  return container(MAGIC.tile, (w, st, meta) => {
    w.i16(t.tx); w.i16(t.tz);
    writeList(w, t.buildings, (b) => writeBuilding(w, st, meta, b));
    writeList(w, t.roads, (r) => writeRoad(w, st, meta, r));
    writeList(w, t.rails, (r) => writeRail(w, st, meta, r));
    writeList(w, t.areas, (a) => writeArea(w, st, meta, a));
    writeList(w, t.pois, (p) => { w.f64(p.id); w.i32(dm(p.x)); w.i32(dm(p.z)); w.u16(st.id(p.k)); w.u16(st.id(p.name)); });
    w.u32(t.trees.length >> 1);
    for (let i = 0; i < t.trees.length; i += 2) { w.i32(dm(t.trees[i])); w.i32(dm(t.trees[i + 1])); }
    // od #208 na konci souboru: druh a výška každého stromu, živé ploty
    for (let i = 0; i < t.trees.length >> 1; i++) { w.u8(t.treeInfo?.[i * 2] ?? 255); w.u8(Math.min(255, Math.round((t.treeInfo?.[i * 2 + 1] ?? 0) * 5))); }
    const hedges = t.hedges ?? [];
    w.u32(hedges.length / 6);
    for (let i = 0; i < hedges.length; i += 6) {
      w.i32(dm(hedges[i])); w.i32(dm(hedges[i + 1])); w.i32(dm(hedges[i + 2])); w.i32(dm(hedges[i + 3]));
      w.u8(Math.min(255, dm(hedges[i + 4]))); w.u8(hedges[i + 5]);
    }
    // od #213: mobiliář po [x, z, druh, natočení]
    const furn = t.furn ?? [];
    w.u32(furn.length / 4);
    for (let i = 0; i < furn.length; i += 4) {
      w.i32(dm(furn[i])); w.i32(dm(furn[i + 1])); w.u8(furn[i + 2]);
      w.u8(Math.round((((furn[i + 3] % TAU) + TAU) % TAU) / TAU * 256) & 255);
    }
    // od #213: zaparkovaná auta podél ulic po [x, z, natočení]
    const cars = t.cars ?? [];
    w.u32(cars.length / 3);
    for (let i = 0; i < cars.length; i += 3) {
      w.i32(dm(cars[i])); w.i32(dm(cars[i + 1]));
      w.u8(Math.round((((cars[i + 2] % TAU) + TAU) % TAU) / TAU * 256) & 255);
    }
    writeRoofTags(w, st, t.buildings, !!t.houseNumbers?.length);
    // Řídký dodatek: index budovy, index a zlomek hrany, výška v cm, dva indexy čísel.
    if (t.houseNumbers?.length) writeList(w, t.houseNumbers, a => {
      if (!Number.isInteger(a.edge) || a.edge < 0 || a.edge > 0xffff) throw new Error('Index fasády adresy mimo rozsah.');
      w.u32(a.building); w.u16(a.edge); w.u16(Math.round(a.u * 65535)); w.u8(Math.round(a.y * 100));
      w.u16(st.id(a.red)); w.u16(st.id(a.blue));
    });
  });
}

/** globální vrstva (BaseData) → bajty (výchozí komprimovaná v2, s opts.compress = false v1) */
export function encodeBase(b, opts = {}) {
  const v1 = container(MAGIC.base, (w, st, meta) => {
    for (const v of [b.bbox.minX, b.bbox.minZ, b.bbox.maxX, b.bbox.maxZ]) w.f32(v);
    writeList(w, b.water, (a) => writeArea(w, st, meta, a));
    writeList(w, b.bridges, (r) => writeRoad(w, st, meta, r));
    writeList(w, b.bridgeRails, (r) => writeRail(w, st, meta, r));
    writeList(w, b.passages, (r) => writeRoad(w, st, meta, r));
    writeList(w, b.subwayEntrances, (e) => { w.i32(dm(e.x)); w.i32(dm(e.z)); w.u16(st.id(e.name)); });
  });
  return opts.compress === false || !deflateSync ? v1 : packWorld(v1);
}

/** zjednodušené budovy celého města pro vzdálený LOD (LodData) → bajty */
export function encodeLod(l, opts = {}) {
  const v1 = container(MAGIC.lod, (w, st, meta) => {
    writeList(w, l.tiles, (t) => {
      w.i16(t.tx); w.i16(t.tz);
      writeList(w, t.buildings, (b) => {
        w.u32(b.id >>> 0);
        w.u16(u16c(b.h * 10));
        w.u16(st.id(b.c)); w.u16(st.id(b.rc)); w.u16(st.id(b.roof)); w.u16(st.id(b.t));
        writeLine(w, b.p);
        meta.coords += b.p.length;
      });
    });
    writeRoofTags(w, st, l.tiles.flatMap(t => t.buildings));
  });
  return opts.compress === false || !deflateSync ? v1 : packWorld(v1);
}

/** přehledová vrstva pro malování mapy celého města (OverviewData) → bajty */
export function encodeOverview(o, opts = {}) {
  const v1 = container(MAGIC.overview, (w, st, meta) => {
    for (const v of [o.bbox.minX, o.bbox.minZ, o.bbox.maxX, o.bbox.maxZ]) w.f32(v);
    writeList(w, o.areas, (a) => writeArea(w, st, meta, a));
    writeList(w, o.roads, (r) => writeRoad(w, st, meta, r));
    writeList(w, o.rails, (r) => writeRail(w, st, meta, r));
  });
  return opts.compress === false || !deflateSync ? v1 : packWorld(v1);
}

/** Kontrola hlavičky terénu (verze 1 nebo 2) a počtu uzlů mřížky. */
function terrainHeader(u8) {
  if (u8.byteLength < TERRAIN_HEADER) throw new Error('terén: neúplná hlavička');
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (dv.getUint32(0, true) !== MAGIC.terrain) throw new Error('terén: neplatný soubor (magic)');
  const ver = dv.getUint16(4, true);
  if (ver !== FORMAT_VERSION && ver !== TERRAIN_PACKED_VERSION) throw new Error(`terén: nepodporovaná verze ${ver}`);
  const flags = dv.getUint16(6, true);
  if (flags !== 0) throw new Error(`terén: nepodporované příznaky ${flags}`);
  const nx = dv.getUint32(20, true), nz = dv.getUint32(24, true);
  const n = nx * nz;
  if (!nx || !nz || !Number.isSafeInteger(n) || n > 0x10000000) throw new Error('terén: neplatné rozměry');
  return { dv, ver, nx, nz, n };
}

/** 2D prediktor (a + b - c) + ZigZag + oddělení dolních a horních bajtů pro Int16 mřížku. */
function encodeTerrainPlanes(v1, nx, nz) {
  const n = nx * nz;
  const dv = new DataView(v1.buffer, v1.byteOffset, v1.byteLength);
  const heights = new Int16Array(n);
  for (let i = 0; i < n; i++) heights[i] = dv.getInt16(TERRAIN_HEADER + i * 2, true);
  const planes = new Uint8Array(n * 2);
  for (let z = 0; z < nz; z++) {
    const row = z * nx;
    for (let x = 0; x < nx; x++) {
      const i = row + x;
      const pred = x > 0 && z > 0
        ? heights[i - 1] + heights[i - nx] - heights[i - nx - 1]
        : x > 0 ? heights[i - 1] : z > 0 ? heights[i - nx] : 0;
      const delta = ((heights[i] - pred) << 16) >> 16;
      const zz = ((delta << 1) ^ (delta >> 15)) & 0xffff;
      planes[i] = zz & 0xff;
      planes[n + i] = zz >>> 8;
    }
  }
  return planes;
}

/** Zpětná transformace oddělených bajtových rovin na bajtově shodný kanonický terén v1. */
function decodeTerrainPlanes(headerU8, planes, nx, nz) {
  const n = nx * nz;
  if (planes.byteLength !== n * 2) throw new Error('terén: neplatná délka rozbalených dat');
  const out = new Uint8Array(TERRAIN_HEADER + n * 2);
  out.set(headerU8.subarray(0, TERRAIN_HEADER), 0);
  const dv = new DataView(out.buffer);
  dv.setUint16(4, FORMAT_VERSION, true);
  dv.setUint16(6, 0, true);
  const heights = new Int16Array(n);
  let o = TERRAIN_HEADER;
  for (let z = 0; z < nz; z++) {
    const row = z * nx;
    for (let x = 0; x < nx; x++) {
      const i = row + x;
      const zz = planes[i] | (planes[n + i] << 8);
      const delta = (zz >>> 1) ^ -(zz & 1);
      const pred = x > 0 && z > 0
        ? heights[i - 1] + heights[i - nx] - heights[i - nx - 1]
        : x > 0 ? heights[i - 1] : z > 0 ? heights[i - nx] : 0;
      const h = ((pred + delta) << 16) >> 16;
      heights[i] = h;
      out[o++] = h & 0xff;
      out[o++] = (h >>> 8) & 0xff;
    }
  }
  return out;
}

/** Zabalí v1 terén do komprimovaného formátu v2 (2D prediktor + ZigZag + zlib). */
export function packTerrain(buf) {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const { ver, nx, nz, n } = terrainHeader(u8);
  if (ver === TERRAIN_PACKED_VERSION) return u8.slice();
  if (u8.byteLength !== TERRAIN_HEADER + n * 2) throw new Error('terén: neplatná délka dat');
  if (!deflateSync) throw new Error('terén: synchronní komprese není v tomto prostředí dostupná');
  const compressed = deflateSync(encodeTerrainPlanes(u8, nx, nz));
  const out = new Uint8Array(TERRAIN_HEADER + compressed.byteLength);
  out.set(u8.subarray(0, TERRAIN_HEADER), 0);
  const dv = new DataView(out.buffer);
  dv.setUint16(4, TERRAIN_PACKED_VERSION, true);
  dv.setUint16(6, 0, true);
  out.set(compressed, TERRAIN_HEADER);
  return out;
}

/** Synchronní rozbalení terénu na kanonický formát v1 (Node / testy; v1 vrací beze změny). */
export function unpackTerrainSync(buf) {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const { ver, nx, nz, n } = terrainHeader(u8);
  if (ver === FORMAT_VERSION) {
    if (u8.byteLength !== TERRAIN_HEADER + n * 2) throw new Error('terén: neplatná délka dat');
    return u8;
  }
  if (!inflateSync) throw new Error('terén: v prohlížeči použij asynchronní unpackTerrain()');
  if (u8.byteLength <= TERRAIN_HEADER) throw new Error('terén: chybí komprimovaná data');
  return decodeTerrainPlanes(u8, inflateSync(u8.subarray(TERRAIN_HEADER)), nx, nz);
}

/** Asynchronní rozbalení terénu na kanonický formát v1 (DecompressionStream v prohlížeči i Node). */
export async function unpackTerrain(buf) {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const { ver, nx, nz, n } = terrainHeader(u8);
  if (ver === FORMAT_VERSION) {
    if (u8.byteLength !== TERRAIN_HEADER + n * 2) throw new Error('terén: neplatná délka dat');
    return u8;
  }
  if (u8.byteLength <= TERRAIN_HEADER) throw new Error('terén: chybí komprimovaná data');
  return decodeTerrainPlanes(u8, await inflateAsync(u8.subarray(TERRAIN_HEADER)), nx, nz);
}

/** terén (TerrainData) → bajty; výšky Int16 v decimetrech (v Node komprimovaný v2, jinak v1) */
export function encodeTerrain(t, opts = {}) {
  const w = new ByteWriter(64 + t.heights.length * 2);
  w.u32(MAGIC.terrain); w.u16(FORMAT_VERSION); w.u16(0);
  w.f32(t.x0); w.f32(t.z0); w.f32(t.cell); w.u32(t.nx); w.u32(t.nz); w.f32(t.waterLevelAsl); w.f32(0.1);
  w.align(4);
  for (let i = 0; i < t.heights.length; i++) w.i16(Math.max(-32767, Math.min(32767, Math.round(t.heights[i] * 10))));
  const v1 = w.finish();
  return opts.compress === false || !deflateSync ? v1 : packTerrain(v1);
}

// ---------------------------------------------------------------- čtení
class Reader {
  constructor(buf) {
    const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    this.u8a = u8;
    this.dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    this.o = 0;
    this.coords = null;
    this.co = 0;
    this.strings = [];
  }
  u8() { return this.dv.getUint8(this.o++); }
  i8() { return this.dv.getInt8(this.o++); }
  u16() { const v = this.dv.getUint16(this.o, true); this.o += 2; return v; }
  i16() { const v = this.dv.getInt16(this.o, true); this.o += 2; return v; }
  u32() { const v = this.dv.getUint32(this.o, true); this.o += 4; return v; }
  i32() { const v = this.dv.getInt32(this.o, true); this.o += 4; return v; }
  f32() { const v = this.dv.getFloat32(this.o, true); this.o += 4; return v; }
  f64() { const v = this.dv.getFloat64(this.o, true); this.o += 8; return v; }
  str() { const i = this.u16(); return i === NONE ? undefined : this.strings[i]; }
  count() { const n = this.u16(); return n === NONE ? this.u32() : n; }
  header(magic, name) {
    if (this.u32() !== magic) throw new Error(`${name}: neplatný soubor (magic)`);
    const v = this.u16();
    if (v !== FORMAT_VERSION) throw new Error(`${name}: nepodporovaná verze ${v}`);
    this.u16();
    this.coords = new Float32Array(this.u32());
    const n = this.u32();
    const dec = new TextDecoder();
    for (let i = 0; i < n; i++) {
      const len = this.u16();
      this.strings.push(dec.decode(this.u8a.subarray(this.o, this.o + len)));
      this.o += len;
    }
  }
  line() {
    const n = this.count();
    const start = this.co;
    if (n) {
      let x = this.i32(), z = this.i32();
      const c = this.coords;
      c[this.co++] = x / 10; c[this.co++] = z / 10;
      for (let i = 1; i < n; i++) {
        const dx = this.i16(), dz = this.i16();
        if (dx === -32768) { x = this.i32(); z = this.i32(); } else { x += dx; z += dz; }
        c[this.co++] = x / 10; c[this.co++] = z / 10;
      }
    }
    return this.coords.subarray(start, this.co);
  }
  list(fn) { const n = this.u32(); const out = new Array(n); for (let i = 0; i < n; i++) out[i] = fn(); return out; }
}

function readBuilding(r) {
  const b = { id: r.f64(), p: null, h: r.u16() / 10 };
  const minH = r.u16() / 10;
  const c = r.str(), rc = r.str(), roof = r.str(), t = r.str(), name = r.str();
  const nr = r.u8();
  b.p = r.line();
  if (nr > 1) { b.holes = []; for (let i = 1; i < nr; i++) b.holes.push(r.line()); }
  if (minH > 0) b.minH = minH;
  if (c !== undefined) b.c = c;
  if (rc !== undefined) b.rc = rc;
  if (roof !== undefined) b.roof = roof;
  if (name !== undefined) b.name = name;
  if (t !== undefined) b.t = t;
  return b;
}
function readRoad(r) {
  const id = r.f64(), w = r.u16() / 10, t = r.str(), name = r.str(), fl = r.u8(), layer = r.i8();
  const rec = { id, p: r.line(), w, t };
  if (fl & ROAD_FLAGS.bridge) rec.bridge = 1;
  if (fl & ROAD_FLAGS.tunnel) rec.tunnel = 1;
  if (layer) rec.layer = layer;
  if (name !== undefined) rec.name = name;
  if (fl & ROAD_FLAGS.tram) rec.tram = 1;
  if (fl & ROAD_FLAGS.bp) rec.bp = 1;
  if (fl & ROAD_FLAGS.arc) rec.arc = 1;
  if (fl & ROAD_FLAGS.pkL) rec.pkL = 1;
  if (fl & ROAD_FLAGS.pkR) rec.pkR = 1;
  if (fl & ROAD_FLAGS.pkT) rec.pkT = 1;
  return rec;
}
function readRail(r) {
  const id = r.f64(), t = r.str(), fl = r.u8();
  const rec = { id, p: r.line(), t };
  if (fl & ROAD_FLAGS.bridge) rec.bridge = 1;
  if (fl & ROAD_FLAGS.tunnel) rec.tunnel = 1;
  return rec;
}
function readArea(r) {
  const id = r.f64(), k = AREA_KINDS[r.u8()], name = r.str(), nr = r.u8();
  const rec = { id, k, p: r.line() };
  if (nr > 1) { rec.holes = []; for (let i = 1; i < nr; i++) rec.holes.push(r.line()); }
  if (name !== undefined) rec.name = name;
  return rec;
}

export function decodeTile(buf) {
  const bytes = unpackWorldSync(buf);
  if (bytes.length < 8) return decodeTileCore(bytes);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (!(dv.getUint16(6, true) & TILE_PITCHES)) return decodeTileCore(bytes);
  // Oddělíme příponu před čtením původních pozičních záznamů, vč. adres z #516.
  const count = dv.getUint32(bytes.length - 4, true);
  const start = bytes.length - 4 - count * PITCH_BYTES;
  if (!count || start < 8) throw new Error('Neplatná délka záznamů hřišť');
  const tile = decodeTileCore(bytes.subarray(0, start));
  const r = new Reader(bytes.subarray(start, bytes.length - 4));
  for (let i = 0; i < count; i++) {
    const area = tile.areas[r.u32()], sport = PITCH_SPORTS[r.u8()];
    const pitch = { sport, x: r.f32(), z: r.f32(), h: r.f32(), length: r.f32(), width: r.f32() };
    if (!area || !sport || ![pitch.x, pitch.z, pitch.h, pitch.length, pitch.width].every(Number.isFinite) ||
        pitch.length <= 0 || pitch.width <= 0) throw new Error('Neplatný záznam hřiště');
    area.pitch = pitch;
  }
  return tile;
}

function decodeTileCore(buf) {
  const r = new Reader(buf);
  r.header(MAGIC.tile, 'dlaždice');
  const tx = r.i16(), tz = r.i16();
  const buildings = r.list(() => readBuilding(r));
  const roads = r.list(() => readRoad(r));
  const rails = r.list(() => readRail(r));
  const areas = r.list(() => readArea(r));
  const pois = r.list(() => {
    const p = { id: r.f64(), x: r.i32() / 10, z: r.i32() / 10, k: r.str() ?? 'shop' };
    const name = r.str();
    if (name !== undefined) p.name = name;
    return p;
  });
  const nt = r.u32();
  const trees = new Float32Array(nt * 2);
  for (let i = 0; i < nt * 2; i++) trees[i] = r.i32() / 10;
  // starší dlaždice (bez druhů a plotů) končí tady
  const more = r.o < r.u8a.length;
  const treeInfo = new Float32Array(nt * 2);
  for (let i = 0; i < nt; i++) { treeInfo[i * 2] = more ? r.u8() : 255; treeInfo[i * 2 + 1] = more ? r.u8() / 5 : 0; }
  const hedges = new Float32Array(more ? r.u32() * 6 : 0);
  for (let i = 0; i < hedges.length; i += 6) {
    for (let k = 0; k < 4; k++) hedges[i + k] = r.i32() / 10;
    hedges[i + 4] = r.u8() / 10; hedges[i + 5] = r.u8();
  }
  const furn = new Float32Array(r.o < r.u8a.length ? r.u32() * 4 : 0);
  for (let i = 0; i < furn.length; i += 4) {
    furn[i] = r.i32() / 10; furn[i + 1] = r.i32() / 10; furn[i + 2] = r.u8(); furn[i + 3] = (r.u8() / 256) * TAU;
  }
  const cars = new Float32Array(r.o < r.u8a.length ? r.u32() * 3 : 0);
  for (let i = 0; i < cars.length; i += 3) { cars[i] = r.i32() / 10; cars[i + 1] = r.i32() / 10; cars[i + 2] = (r.u8() / 256) * TAU; }
  if (r.o < r.u8a.length) readRoofTags(r, buildings);
  const houseNumbers = r.o < r.u8a.length ? r.list(() => ({
    building: r.u32(), edge: r.u16(), u: r.u16() / 65535, y: r.u8() / 100,
    red: r.str() ?? '', blue: r.str() ?? '',
  })) : undefined;
  return { tx, tz, buildings, roads, rails, areas, pois, trees, treeInfo, hedges, furn, cars, ...(houseNumbers ? { houseNumbers } : {}) };
}

export function decodeBase(buf) {
  const r = new Reader(unpackWorldSync(buf));
  r.header(MAGIC.base, 'base');
  const bbox = { minX: r.f32(), minZ: r.f32(), maxX: r.f32(), maxZ: r.f32() };
  const water = r.list(() => readArea(r));
  const bridges = r.list(() => readRoad(r));
  const bridgeRails = r.list(() => readRail(r));
  const passages = r.list(() => readRoad(r));
  const subwayEntrances = r.list(() => {
    const e = { x: r.i32() / 10, z: r.i32() / 10 };
    const name = r.str();
    if (name !== undefined) e.name = name;
    return e;
  });
  return { bbox, water, bridges, bridgeRails, passages, subwayEntrances };
}

export function decodeLod(buf) {
  const r = new Reader(unpackWorldSync(buf));
  r.header(MAGIC.lod, 'lod');
  const tiles = r.list(() => {
    const tx = r.i16(), tz = r.i16();
    const buildings = r.list(() => {
      const b = { id: r.u32(), h: r.u16() / 10, p: null };
      const c = r.str(), rc = r.str(), roof = r.str(), t = r.str();
      b.p = r.line();
      if (c !== undefined) b.c = c;
      if (rc !== undefined) b.rc = rc;
      if (roof !== undefined) b.roof = roof;
      if (t !== undefined) b.t = t;
      return b;
    });
    return { tx, tz, buildings };
  });
  if (r.o < r.u8a.length) readRoofTags(r, tiles.flatMap(t => t.buildings));
  return { tiles };
}

export function decodeOverview(buf) {
  const r = new Reader(unpackWorldSync(buf));
  r.header(MAGIC.overview, 'overview');
  const bbox = { minX: r.f32(), minZ: r.f32(), maxX: r.f32(), maxZ: r.f32() };
  const areas = r.list(() => readArea(r));
  const roads = r.list(() => readRoad(r));
  const rails = r.list(() => readRail(r));
  return { bbox, areas, roads, rails };
}

export function decodeTerrain(buf) {
  const u8 = unpackTerrainSync(buf);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const x0 = dv.getFloat32(8, true), z0 = dv.getFloat32(12, true), cell = dv.getFloat32(16, true);
  const nx = dv.getUint32(20, true), nz = dv.getUint32(24, true);
  const waterLevelAsl = dv.getFloat32(28, true), scale = dv.getFloat32(32, true);
  const n = nx * nz;
  const heights = new Float32Array(n);
  for (let i = 0; i < n; i++) heights[i] = dv.getInt16(TERRAIN_HEADER + i * 2, true) * scale;
  return { x0: Math.round(x0 * 10) / 10, z0: Math.round(z0 * 10) / 10, cell, nx, nz, waterLevelAsl: Math.round(waterLevelAsl * 10) / 10, heights };
}
