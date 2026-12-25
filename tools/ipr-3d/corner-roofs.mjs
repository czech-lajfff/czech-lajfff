// Po kontrole celé vazby v borderRoofs a otisku původního vstupu v encodeTiles.
// Datový podklad © IPR Praha (CC BY 4.0), vazby © přispěvatelé OpenStreetMap (ODbL 1.0).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { ByteWriter, tileFile } from '../../src/data/worldCodec.mjs';
import { decodeIprTile, IPR3_QUANTIZATION } from '../../src/data/ipr3dCodec.mjs';
import { CORNER_VERSION, CORNER_XZ } from '../../src/data/iprCornerRoofs.mjs';
import { cross } from './geometry.mjs';
import { coverage, LIMIT } from './roof-overlap.mjs';

// Žádné vypuštění zaniklých trojúhelníků. V takovém případě nelze
// tento formát pro danou střechu použít.
function packPart({ tx, tz, objects }, slot) {
  const table = new Map(), vertices = [], indices = [];
  for (const { kind, pts } of objects.get(slot)) {
    const grid = pts.map(([x, h, z]) => [Math.round(x * CORNER_XZ), Math.round(h * IPR3_QUANTIZATION), Math.round(z * CORNER_XZ)]);
    assert(grid.every(([x, h, z]) => [x, h, z].every(Number.isSafeInteger) &&
      Math.abs(x) < 2 ** 31 && Math.abs(z) < 2 ** 31 && h >= -32768 && h <= 32767));
    const normal = cross(grid);
    assert(normal.some(Boolean) && (kind === 2 || (kind === 1 && normal[1] * cross(pts)[1] > 0)),
      'Zaniklá nebo obrácená plocha rohové střechy.');
    const ids = grid.map(point => {
      const key = point.join();
      if (!table.has(key)) {
        table.set(key, vertices.length);
        vertices.push(point);
      }
      return table.get(key);
    });
    indices.push([...ids, kind]);
  }
  assert(vertices.length <= 65535 && indices.length <= 65535);
  const w = new ByteWriter();
  w.i16(tx);
  w.i16(tz);
  w.u16(vertices.length);
  w.u16(indices.length);
  for (const [x, h, z] of vertices) {
    w.i32(x);
    w.i16(h);
    w.i32(z);
  }
  for (const [a, b, c, kind] of indices) {
    w.u16(a);
    w.u16(b);
    w.u16(c);
    w.u8(kind);
  }
  return { bytes: w.finish(), vertices: vertices.length, triangles: indices.length };
}

const skin = faces => faces.filter(f => f.kind === 1).map(f => f.points);

export function collectCorner(groups, slot, proof, source) {
  const { owner, neighbours, hashes } = proof;
  assert(!proof.neighbour && Array.isArray(neighbours) && [2, 3].includes(neighbours.length));
  assert(source.sheet === proof.sheet && source.sheet && !source.invalid.length);
  assert(coverage(skin(source.faces)).overlap < LIMIT, 'Překryv zdrojové střechy.');
  const home = groups.find(t => tileFile(t.tx, t.tz) === owner);
  const away = groups.filter(t => t !== home).sort((a, b) => a.tx - b.tx || a.tz - b.tz);
  assert(home && away.length === neighbours.length, 'Neúplný rohový přesah.');
  const ordered = [home, ...away];
  assert.deepEqual(ordered.map(t => tileFile(t.tx, t.tz)), [owner, ...neighbours]);
  const parts = ordered.map(t => packPart(t, slot));
  assert.deepEqual(parts.map(p => createHash('sha256').update(p.bytes).digest('hex')), hashes,
    'Jiný díl rohové střechy.');
  (home.corners ??= []).push({ slot, parts });
  for (const tile of ordered) tile.objects.delete(slot);
}

export function wrapCorners(tile, corners) {
  const w = new ByteWriter();
  w.bytes(Buffer.from('IPRB'));
  w.u16(CORNER_VERSION);
  w.i16(tile.tx);
  w.i16(tile.tz);
  w.u16(corners.length);
  w.u32(tile.slots.length ? tile.bytes.length : 0);
  if (tile.slots.length) w.bytes(tile.bytes);
  for (const { slot, parts } of corners) {
    w.u16(slot);
    w.u16(parts.length);
    tile.slots.push(slot);
    for (const part of parts) {
      w.bytes(part.bytes);
      tile.vertices += part.vertices;
      tile.triangles += part.triangles;
    }
  }
  tile.slots.sort((a, b) => a - b);
  const bytes = w.finish();
  const decoded = decodeIprTile(bytes.buffer, tile.tx, tile.tz);
  for (const { slot } of corners) {
    const roof = skin(decoded.get(slot));
    assert(coverage(roof).overlap < LIMIT, 'Překryv rohové střechy po kvantování.');
  }
  tile.cornerXZUnitsPerMeter = CORNER_XZ;
  tile.bytes = Buffer.from(bytes);
}
