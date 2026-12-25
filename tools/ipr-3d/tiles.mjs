import { createHash } from 'node:crypto';
import { ByteWriter, TILE_SIZE, tileFile, tileOf } from '../../src/data/worldCodec.mjs';
import { decodeIprTile, IPR_BORDER_MAGIC, IPR_MAX_FRAGMENTS,
  IPR3_MAGIC, IPR3_MAX_OBJECTS, IPR3_QUANTIZATION as QUANTIZATION, IPR3_VERSION as TILE_VERSION } from '../../src/data/ipr3dCodec.mjs';
import { decodedCornerProof } from './border-roofs.mjs';
import { collectCorner, wrapCorners } from './corner-roofs.mjs';
import { standaloneIprRange } from '../../src/data/iprCompactBlock.mjs';
import { compactIprBlock } from './compact-block.mjs';
import { compactIpr } from './compact-ipr.mjs';
import { ostrovyVerifiedCuts } from './ostrovy-verified-cuts.mjs';
import { clipTriangle, cross } from './geometry.mjs';
import { cuts, crossings, eaves, paired, meshes, additions, patches, localRoofs } from '../../src/data/iprPreciseCut.mjs';
import { appendCrossings } from './crossings.mjs';
import { appendCuts } from './precise-cut.mjs';
import { splitPrecise, appendPrecise } from './precise-roof.mjs';
import { APPEND_MAGIC, APPEND_PACKED_VERSION, appendedLayers } from '../../src/data/iprAppend.mjs';
import { packAppendBody } from './append-pack.mjs';
import { appendPins, appendProofs } from './append-layer.mjs';

export { QUANTIZATION, TILE_VERSION };
const MAX_U16 = 65535;

function groupTiles(objects) {
  const tiles = new Map();
  for (const object of [...objects].sort((a, b) => a.slot - b.slot)) {
    for (const { kind, points } of object.faces) {
      const xs = points.map(p => p[0]), zs = points.map(p => p[2]);
      const [tx0, tz0] = tileOf(Math.min(...xs), Math.min(...zs));
      const [tx1, tz1] = tileOf(Math.max(...xs), Math.max(...zs));
      for (let tx = tx0; tx <= tx1; tx++) for (let tz = tz0; tz <= tz1; tz++) {
        const rect = [tx * TILE_SIZE, tz * TILE_SIZE, (tx + 1) * TILE_SIZE, (tz + 1) * TILE_SIZE];
        const fragments = clipTriangle(points, rect);
        if (!fragments.length) continue;
        const key = tileFile(tx, tz);
        if (!tiles.has(key)) tiles.set(key, { tx, tz, objects: new Map() });
        const tile = tiles.get(key);
        if (!tile.objects.has(object.slot)) tile.objects.set(object.slot, []);
        const faces = tile.objects.get(object.slot);
        for (const pts of fragments) faces.push({ kind, pts });
      }
    }
  }
  return tiles;
}

function packFaces(faces, originX, originZ) {
  const vertices = [], indices = [], indexByPoint = new Map(), seen = new Set();
  for (const { kind, pts } of faces) {
    const rounded = pts.map(([x, y, z]) => [x - originX, y, z - originZ].map(v => Math.round(v * QUANTIZATION)));
    if (cross(rounded).every(v => v === 0)) continue;
    const ids = rounded.map(point => {
      const key = point.join(',');
      if (!indexByPoint.has(key)) {
        indexByPoint.set(key, vertices.length);
        vertices.push(point);
      }
      return indexByPoint.get(key);
    });
    const triangleKey = `${kind}:${[...ids].sort((a, b) => a - b).join(',')}`;
    if (seen.has(triangleKey)) continue;
    seen.add(triangleKey);
    indices.push([...ids, kind]);
  }
  if (vertices.length > MAX_U16 || indices.length > MAX_U16 || vertices.some(p => p.some(v => v < -32768 || v > 32767))) {
    throw new Error('Dlaždice IPR přesáhla rozsah kódování i16/u16.');
  }
  return { vertices, indices };
}

function writeMagic(w, magic) {
  w.bytes([magic >>> 24, (magic >>> 16) & 255, (magic >>> 8) & 255, magic & 255]);
}

// IPR3: magic, verze, tx/tz, počet objektů; objekty mají vlastní sdílené vrcholy a třídu plochy.
function writeTile(tx, tz, parts) {
  const w = new ByteWriter();
  writeMagic(w, IPR3_MAGIC);
  w.u16(TILE_VERSION);
  w.i16(tx);
  w.i16(tz);
  w.u16(parts.length);
  for (const { slot, vertices, indices } of parts) {
    w.u16(slot);
    w.u16(vertices.length);
    w.u16(indices.length);
    for (const p of vertices) for (const v of p) w.i16(v);
    for (const [a, b, c, kind] of indices) {
      w.u16(a);
      w.u16(b);
      w.u16(c);
      w.u8(kind);
    }
  }
  return Buffer.from(w.finish());
}

// Délka u32 + IPR3 nebo IPRC místní dlaždice, pak pro každý přesah
// slot u16, soused i16/i16, délka u32 + IPR3 jediného slotu.
function wrapTile(tile, fragments, splitCompact) {
  if (fragments.length > IPR_MAX_FRAGMENTS) throw new Error('Příliš mnoho fragmentů IPRB.');
  const w = new ByteWriter();
  writeMagic(w, IPR_BORDER_MAGIC);
  w.u16(1);
  w.i16(tile.tx);
  w.i16(tile.tz);
  w.u16(fragments.length);
  w.u32(tile.bytes.length);
  w.bytes(tile.bytes);
  for (const { tx, tz, part } of fragments) {
    const bytes = writeTile(tx, tz, [part]);
    w.u16(part.slot);
    w.i16(tx);
    w.i16(tz);
    w.u32(bytes.length);
    w.bytes(bytes);
    tile.vertices += part.vertices.length;
    tile.triangles += part.indices.length;
  }
  const bytes = w.finish();
  // U kompaktních přesahů D40 ověří appendPrecise celý soubor včetně povinného IPRP.
  if (!splitCompact) decodeIprTile(bytes.buffer, tile.tx, tile.tz);
  tile.bytes = Buffer.from(bytes);
}

// Úpravu pořadí před dělením lze provést jen na původních plochách z archivů.
// Opakované zabalení dekódovaných dílů musí projít bez ní, včetně ověření otisků.
export function encodeBuildingTiles(objects, { borders, compactAbove = Infinity }) {
  return encode(objects, borders, compactAbove, ostrovyVerifiedCuts(objects, borders));
}

export function encodeTiles(objects, { borders = new Map(), compactAbove = Infinity } = {}) {
  // Při opakovaném ořezu z BIN dostaneme jen slot, vlastníka, ID a otisk
  // dekódovaných ploch. Rozšířit pouze přesně doložený rohový vstup.
  for (const [slot, proof] of borders) {
    if (proof.neighbour !== undefined || proof.neighbours !== undefined) continue;
    const source = objects.find(o => o.slot === slot);
    const corner = decodedCornerProof(slot, proof, source);
    borders = new Map(borders);
    borders.set(slot, corner);
    objects = objects.map(o => o === source ? { ...o, sheet: corner.sheet, invalid: [] } : o);
  }
  return encode(objects, borders, compactAbove, objects);
}

function encode(objects, borders, compactAbove, ordered) {
  const slots = objects.map(({ slot }) => slot);
  if (new Set(slots).size !== slots.length || slots.some(slot => !Number.isInteger(slot) || slot < 1 || slot > MAX_U16)) {
    throw new Error('Doplněk IPR obsahuje neplatný nebo duplicitní slot.');
  }
  const cutSlots = new Set([...cuts, ...crossings, ...eaves, ...paired, ...meshes, ...additions, ...patches, ...localRoofs].map(c => c.slot)
    .concat(appendedLayers.flatMap(l => l.slots)));
  const { standard, precise } = splitPrecise(ordered.filter(o => !cutSlots.has(o.slot)), borders);
  const files = [], tiles = groupTiles(standard);
  // Výchozí převod (včetně mostů) nadále vydává všechny dlaždice zvlášť.
  // Odebrat jen konkrétní slot ze souseda, nikdy ne jeho ostatní objekty.
  for (const [slot, proof] of [...borders].sort(([a], [b]) => a - b)) {
    if (cutSlots.has(slot) && slots.includes(slot)) continue;
    const { owner, neighbour, ipr, input } = proof;
    const groups = [...tiles.values()].filter(t => t.objects.has(slot));
    const source = objects.find(o => o.slot === slot);
    if (!source || source.id !== ipr || createHash('sha256').update(JSON.stringify(source.faces)).digest('hex') !== input) {
      throw new Error(`Neověřený zdroj IPRB ve slotu ${slot}.`);
    }
    if (proof.neighbours) {
      collectCorner(groups, slot, proof, source);
      continue;
    }
    const home = tiles.get(owner), away = tiles.get(neighbour);
    if (groups.length !== 2 ||
        !home?.objects.has(slot) || !away?.objects.has(slot) ||
        Math.abs(home.tx - away.tx) + Math.abs(home.tz - away.tz) !== 1) {
      throw new Error(`Neplatné rozdělení střechy IPRB ve slotu ${slot}.`);
    }
    const { tx, tz } = away;
    const part = { slot, ...packFaces(away.objects.get(slot), tx * TILE_SIZE, tz * TILE_SIZE) };
    (home.fragments ??= []).push({ tx, tz, part });
    away.objects.delete(slot);
  }
  for (const [file, { tx, tz, objects: groups, fragments, corners }] of [...tiles].sort(([a], [b]) => a < b ? -1 : 1)) {
    const parts = [...groups].map(([slot, faces]) => ({
      slot, ...packFaces(faces, tx * TILE_SIZE, tz * TILE_SIZE),
    })).filter(p => p.indices.length);
    if (!parts.length && !fragments && !corners) continue;
    if (parts.length > IPR3_MAX_OBJECTS) {
      throw new RangeError(`Dlaždice ${file} má ${parts.length} objektů IPR3, mez je ${IPR3_MAX_OBJECTS}.`);
    }
    // Gzip měří celý soubor včetně případných pokračování IPRB.
    const splitCompact = fragments && precise.has(file) && (file === 't_0_-1.bin' || file === 't_-1_-1.bin') &&
      compactAbove === 16 * 1024;
    // Havelská už před přidáním třetího přesahu měnila pořadí vrcholů kvůli
    // gzip. Připnuté pořadí zachová původní záznamy i po rozbalení IPRC.
    const centre = fragments && file === 't_0_0.bin' && compactAbove === 16 * 1024 &&
      parts[0]?.slot === 2432 && parts.at(-1).slot === 2513;
    if (centre) compactIpr(parts, () => writeTile(tx, tz, parts), compactAbove, file, { pinnedOnly: true });
    const compactBlock = centre || splitCompact || (fragments && file === 't_-1_0.bin' && compactAbove === 16 * 1024);
    // Rytířská D76. Připnuté číslování mění jen tabulky místních
    // vrcholů před zhuštěním, žádný díl pěti přesahů ani přesné střechy.
    if (compactBlock && file === 't_-1_0.bin' && parts.at(-1).slot === 4343) {
      compactIpr(parts, () => writeTile(tx, tz, parts), compactAbove, 't_-1_0.iprc', { pinnedOnly: true });
    }
    const serialize = () => {
      const tile = { file, tx, tz, slots: parts.map(p => p.slot), vertices: parts.reduce((n, p) => n + p.vertices.length, 0),
        triangles: parts.reduce((n, p) => n + p.indices.length, 0), bytes: writeTile(tx, tz, parts) };
      if (compactBlock) tile.bytes = compactIprBlock(tile.bytes);
      if (fragments) wrapTile(tile, fragments, splitCompact);
      if (corners) wrapCorners(tile, corners);
      return tile;
    };
    const range = standaloneIprRange(tx, tz);
    if (range && compactAbove === 16 * 1024 && parts[0]?.slot === range.first && parts.at(-1).slot >= range.added) {
      if ((fragments && !splitCompact) || corners) throw new Error('Samostatné IPRC nepřipouští přílohy.');
      // Oba otisky i permutace platí pro původní IPR3. Nové sloty se
      // připojí v pořadí prvního výskytu, bez hledání závislého na zlib.
      const issued = parts.filter(p => p.slot < range.added);
      compactIpr(issued, () => writeTile(tx, tz, issued), compactAbove, file, { pinnedOnly: true });
      const tile = serialize();
      if (!splitCompact) tile.bytes = compactIprBlock(tile.bytes);
      files.push(tile);
      continue;
    }
    if (!compactBlock && Number.isFinite(compactAbove)) compactIpr(parts, () => serialize().bytes, compactAbove, file);
    files.push(serialize());
  }
  return appendLayers(appendCrossings(appendCuts(appendPrecise(files, precise), objects, borders), objects, borders), objects);
}

const sha = bytes => createHash('sha256').update(bytes).digest('hex');

// IPRA: připojit nové sloty za celý dosavadní soubor dlaždice se zmrazeným
// základem. Platí stejné kvantování a balení jako u IPR3 v1, tělo se od D189
// zapisuje jako IPRA v2 (packAppendBody). Střecha musí ležet celá v dlaždici,
// přesahy zůstávají věcí vrstev IPRP. Slot bez důkazu převod odmítne, ale teprve po
// dekódování všech vrstev: chyba vypíše otisky všech nových slotů najednou (doplnění vrstvy).
function appendLayers(files, objects) {
  const unproven = {};
  for (const { tx, tz, slots } of appendedLayers) {
    const present = slots.filter(slot => objects.some(o => o.slot === slot));
    if (!present.length) continue;
    if (present.length !== slots.length) throw new Error(`Neúplná vrstva IPRA ${tileFile(tx, tz)}.`);
    const file = tileFile(tx, tz), tile = files.find(f => f.file === file);
    if (!tile || sha(tile.bytes) !== appendPins.get(file)) throw new Error(`Změněný základ IPRA ${file}.`);
    const x0 = tx * TILE_SIZE, z0 = tz * TILE_SIZE, rect = [x0, z0, x0 + TILE_SIZE, z0 + TILE_SIZE];
    const parts = slots.map(slot => {
      const { faces } = objects.find(o => o.slot === slot);
      const input = sha(JSON.stringify(faces)), proof = appendProofs.get(slot);
      if (!proof) unproven[slot] = { source: input };
      else if (input !== proof.source && input !== proof.decoded) {
        throw new Error(`Neověřený zdroj IPRA ve slotu ${slot}: ${input}.`);
      }
      const pieces = faces.map(({ kind, points }) => {
        const fragments = clipTriangle(points, rect);
        if (fragments.length !== 1 || points.some(([x, , z]) => x < rect[0] || x > rect[2] || z < rect[1] || z > rect[3])) {
          throw new Error(`Střecha IPRA ve slotu ${slot} přesahuje dlaždici.`);
        }
        return { kind, pts: fragments[0] };
      });
      return { slot, ...packFaces(pieces, x0, z0) };
    });
    const w = new ByteWriter();
    writeMagic(w, APPEND_MAGIC);
    w.u16(APPEND_PACKED_VERSION);
    w.i16(tx);
    w.i16(tz);
    w.u16(parts.length);
    w.u32(tile.bytes.length);
    w.bytes(tile.bytes);
    w.bytes(packAppendBody(writeTile(tx, tz, parts)));
    const bytes = Buffer.from(w.finish());
    const decode = b => decodeIprTile(Uint8Array.from(b).buffer, tx, tz);
    const old = decode(tile.bytes), decoded = decode(bytes);
    if (decoded.size !== old.size + parts.length || [...old].some(([slot, faces]) =>
      JSON.stringify(decoded.get(slot)) !== JSON.stringify(faces))) throw new Error(`Nezachovaný základ IPRA ${file}.`);
    for (const slot of slots) {
      const output = sha(JSON.stringify(decoded.get(slot)));
      if (unproven[slot]) unproven[slot].decoded = output;
      else if (output !== appendProofs.get(slot).decoded) throw new Error(`Jiný výsledek IPRA ve slotu ${slot}: ${output}.`);
    }
    tile.bytes = bytes;
    tile.slots = [...decoded.keys()];
    tile.vertices += parts.reduce((n, p) => n + p.vertices.length, 0);
    tile.triangles += parts.reduce((n, p) => n + p.indices.length, 0);
  }
  if (Object.keys(unproven).length) throw new Error(`Neověřený zdroj IPRA: ${JSON.stringify(unproven)}`);
  return files;
}
