// Zahrady z RÚIAN (#1404, docs/ZAHRADY.md): public/data/gardens/g_{tx}_{tz}.bin. Kodek sdílený pipeline a hrou.
// Hlavička (12 B): 'PLGD', verze u16, počet zahrad u16, délka rozbaleného obsahu u32; potom zlib se sloupci:
//   druh u8 × zahrady, odstín u8 × zahrady (losovaný z tvaru, stejný ve všech dlaždicích), počet prstenců u8 × zahrady, počty vrcholů varint × prstence, začátky prstenců i16 [x, z] v dm od
//   rohu dlaždice, přírůstky x a potom z (zigzag varint, dm), druh hrany u8 × vrcholy (hrana od vrcholu k dalšímu).
import { deflateSync, inflateAsync } from './terrainZlib.mjs';

const MAGIC = 0x44474c50, VERSION = 1, HEADER = 12, MAX_RAW = 4 * 1024 * 1024;
/** 0 = zahrada (druh pozemku 5), 1 = dvorek nebo předzahrádka na parcele rodinného domu (druh 13), 2 = zeleň bez plotu (ostatní plocha s využitím zeleň nebo plocha zelená podle ortofota), 3 = dlážděný dvůr, 4 a 5 = dvorek jako 1, na ortofotu zelený nebo zpevněný */
export const GARDEN_KINDS = ['garden', 'yard', 'green', 'court', 'yard_lawn', 'yard_paved'];
/** co je za hranou; `neighbour_shared` = tutéž hranici už nese sousední zahrada, plot se staví jen u `neighbour` */
export const GARDEN_EDGES = ['cut', 'house', 'street', 'neighbour', 'neighbour_shared', 'other'];
export const EDGE = Object.fromEntries(GARDEN_EDGES.map((k, i) => [k, i]));
export const gardenFile = (tx, tz) => `g_${tx}_${tz}.bin`;

const zig = (v) => (v < 0 ? -2 * v - 1 : 2 * v);
const zag = (v) => (v & 1 ? -(v + 1) / 2 : v / 2);

/** `gardens`: [{ kind, seed 0–255, rings: [[x, z, …] v celých dm od rohu dlaždice], edges: [[druh hrany, …]] }] */
export function encodeGardens(gardens) {
  if (gardens.length > 0xffff) throw new Error('Příliš mnoho zahrad v dlaždici.');
  const out = [], varint = (v) => { while (v > 127) { out.push((v % 128) | 128); v = Math.floor(v / 128); } out.push(v); };
  const rings = gardens.flatMap((g) => g.rings);
  for (const g of gardens) out.push(g.kind);
  for (const g of gardens) out.push(g.seed);
  for (const g of gardens) out.push(g.rings.length);
  for (const r of rings) varint(r.length / 2);
  for (const r of rings) for (const v of r.slice(0, 2)) out.push(v & 255, (v >> 8) & 255);
  for (const k of [0, 1]) for (const r of rings) for (let i = 2 + k; i < r.length; i += 2) varint(zig(r[i] - r[i - 2]));
  for (const g of gardens) for (const e of g.edges) out.push(...e);
  const raw = Uint8Array.from(out), z = deflateSync(raw, { level: 9 }), file = new Uint8Array(HEADER + z.length), dv = new DataView(file.buffer);
  dv.setUint32(0, MAGIC, true); dv.setUint16(4, VERSION, true); dv.setUint16(6, gardens.length, true); dv.setUint32(8, raw.length, true);
  file.set(z, HEADER);
  return file;
}

/** Vrátí zahrady v herních metrech. Poškozený soubor skončí výjimkou, nikdy ne nesmyslným tvarem. */
export async function decodeGardens(buf, tx, tz, size = 500) {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf), dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (u8.length < HEADER || dv.getUint32(0, true) !== MAGIC || dv.getUint16(4, true) !== VERSION) throw new Error('Neplatný soubor zahrad.');
  const n = dv.getUint16(6, true), length = dv.getUint32(8, true);
  if (length > MAX_RAW) throw new Error('Soubor zahrad je příliš velký.');
  const raw = await inflateAsync(u8.subarray(HEADER));
  if (raw.length !== length) throw new Error('Soubor zahrad má jinou délku, než uvádí.');
  let o = 0;
  const byte = () => { if (o >= raw.length) throw new Error('Soubor zahrad je neúplný.'); return raw[o++]; };
  const varint = () => { let v = 0, m = 1, b; do { b = byte(); v += (b & 127) * m; m *= 128; } while (b & 128 && m < 2 ** 35); return v; };
  const i16 = () => { const v = byte() | (byte() << 8); return v > 32767 ? v - 65536 : v; };
  const kinds = Array.from({ length: n }, byte), seeds = Array.from({ length: n }, byte), counts = Array.from({ length: n }, byte);
  const rings = Array.from({ length: counts.reduce((a, b) => a + b, 0) }, varint);
  if (rings.some((v) => v < 3) || rings.reduce((a, b) => a + b, 0) * 3 > raw.length) throw new Error('Soubor zahrad má neplatné prstence.');
  const at = rings.map((v) => { const p = new Float32Array(v * 2); p[0] = i16(); p[1] = i16(); return p; });
  for (const k of [0, 1]) for (const p of at) for (let i = 2 + k; i < p.length; i += 2) p[i] = p[i - 2] + zag(varint());
  const edges = rings.map((v) => Uint8Array.from({ length: v }, byte));
  if (o !== raw.length || edges.some((e) => e.some((k) => k >= GARDEN_EDGES.length)) || kinds.some((k) => k >= GARDEN_KINDS.length)) throw new Error('Soubor zahrad je poškozený.');
  for (const p of at) for (let i = 0; i < p.length; i += 2) { p[i] = tx * size + p[i] / 10; p[i + 1] = tz * size + p[i + 1] / 10; }
  let r = 0;
  return kinds.map((k, i) => {
    const from = r; r += counts[i];
    return { k: GARDEN_KINDS[k], seed: seeds[i], p: at[from], holes: at.slice(from + 1, r), edges: edges.slice(from, r) };
  });
}

// Přehled zahrad celé mapy pro texturu z výšky: public/data/gardens/overview.bin. Hlavička jako výše s 'PLGO', počet u32
// a délka rozbaleného obsahu u32; potom zlib se sloupci: barva u8 × zahrady, počty vrcholů varint, začátky obrysů jako
// přírůstky proti předchozí zahradě (zigzag varint, m) a přírůstky x a z uvnitř obrysů. Bez děr, druhu a hran.
const OVERVIEW_MAGIC = 0x4f474c50, OVERVIEW_HEADER = 14;
export const GARDEN_OVERVIEW = 'overview.bin';
export const GARDEN_LAWNS = 6;
/** barva veřejné zeleně: všude stejná, aby sousední parcely netvořily záplaty */
export const GARDEN_GREEN = 7;
/** dlažba dvora podle ortofota */
export const GARDEN_PAVED = 8;

/** náhodné číslo 0–1 z odstínu zahrady, pro každou vlastnost jiné */
export const gardenChance = (seed, salt) => ((seed * 73 + salt * 151) % 256) / 256;
/** Základní barva zahrady: 0–5 odstín trávníku, 6 štěrk, 7 zeleň, 8 dlažba. Stejná v detailu i v přehledu. */
export function gardenTint(kind, seed) {
  if (kind === 'green') return GARDEN_GREEN;
  if (kind === 'court' || kind === 'yard_paved') return GARDEN_PAVED;
  // Dvorek, u kterého ortofoto nerozhodlo, bývá napůl zpevněný, zahrada skoro vždy zelená.
  return kind !== 'yard_lawn' && gardenChance(seed, 1) < (kind === 'yard' ? 0.45 : 0.06) ? GARDEN_LAWNS : Math.floor(gardenChance(seed, 2) * GARDEN_LAWNS);
}

/** `list`: [{ tint 0–8, p: [x, z, …] v celých herních metrech }] */
export function encodeGardenOverview(list) {
  const out = [], varint = (v) => { while (v > 127) { out.push((v % 128) | 128); v = Math.floor(v / 128); } out.push(v); };
  for (const g of list) out.push(g.tint);
  for (const g of list) varint(g.p.length / 2);
  for (const k of [0, 1]) list.forEach((g, i) => varint(zig(g.p[k] - (list[i - 1]?.p[k] ?? 0))));
  for (const k of [0, 1]) for (const { p } of list) for (let i = 2 + k; i < p.length; i += 2) varint(zig(p[i] - p[i - 2]));
  const raw = Uint8Array.from(out), z = deflateSync(raw, { level: 9 }), file = new Uint8Array(OVERVIEW_HEADER + z.length), dv = new DataView(file.buffer);
  dv.setUint32(0, OVERVIEW_MAGIC, true); dv.setUint16(4, VERSION, true); dv.setUint32(6, list.length, true); dv.setUint32(10, raw.length, true);
  file.set(z, OVERVIEW_HEADER);
  return file;
}

export async function decodeGardenOverview(buf) {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf), dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (u8.length < OVERVIEW_HEADER || dv.getUint32(0, true) !== OVERVIEW_MAGIC || dv.getUint16(4, true) !== VERSION) throw new Error('Neplatný přehled zahrad.');
  const n = dv.getUint32(6, true), length = dv.getUint32(10, true);
  if (length > MAX_RAW * 4 || n > length) throw new Error('Přehled zahrad je příliš velký.');
  const raw = await inflateAsync(u8.subarray(OVERVIEW_HEADER));
  if (raw.length !== length) throw new Error('Přehled zahrad má jinou délku, než uvádí.');
  let o = 0;
  const byte = () => { if (o >= raw.length) throw new Error('Přehled zahrad je neúplný.'); return raw[o++]; };
  const varint = () => { let v = 0, m = 1, b; do { b = byte(); v += (b & 127) * m; m *= 128; } while (b & 128 && m < 2 ** 35); return v; };
  const tints = Array.from({ length: n }, byte), counts = Array.from({ length: n }, varint);
  if (tints.some((v) => v > GARDEN_PAVED) || counts.some((v) => v < 3) || counts.reduce((a, b) => a + b, 0) * 2 > raw.length) throw new Error('Přehled zahrad je poškozený.');
  const list = tints.map((tint, i) => ({ tint, p: new Float32Array(counts[i] * 2) }));
  for (const k of [0, 1]) { let v = 0; for (const { p } of list) p[k] = v += zag(varint()); }
  for (const k of [0, 1]) for (const { p } of list) for (let i = 2 + k; i < p.length; i += 2) p[i] = p[i - 2] + zag(varint());
  if (o !== raw.length) throw new Error('Přehled zahrad je poškozený.');
  return list;
}
