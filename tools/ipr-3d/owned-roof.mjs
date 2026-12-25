// Pouze offline, až po společném párování celých, neoříznutých objektů.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeLod, decodeTile, tileFile, TILE_SIZE } from '../../src/data/worldCodec.mjs';
import { matchBuildingWindow } from './building-sheets.mjs';
import { acceptedObjects } from './pilot.mjs';
import { asPolygon, clipTriangle, cross, overlap, projectedFootprint, ringArea, triangulateFace } from './geometry.mjs';
import { iprToLocal } from './projection.mjs';
import { coverage, LIMIT } from './roof-overlap.mjs';
import { encodeTiles, QUANTIZATION } from './tiles.mjs';

const rect = (x, z) => [x * TILE_SIZE, z * TILE_SIZE, (x + 1) * TILE_SIZE, (z + 1) * TILE_SIZE];
const inside = ([l, t, r, b], x, z) => x > l && x < r && z > t && z < b;
const xz = ([x, , z]) => [x, z];
const ring = p => Array.from({ length: p.length / 2 }, (_, i) => [p[i * 2], p[i * 2 + 1]]);

// U téměř přímé hrany může vnitřní úhlopříčka po kvantování ležet vně
// desky. Ještě PŘED dělením na dlaždice hledáme jedinou jinou triangulaci
// stejného PolygonZ. Měníme jen počátek prstence, nikoli souřadnice ani obvod.
export function triangulateRoof(rings, box) {
  const original = triangulateFace(rings);
  const [p] = rings;
  if (rings.length !== 1 || p.length < 4 || p.length > 5 || !p.every(v => inside(box, ...xz(v)))) return original;
  const origin = [box[0], 0, box[1]];
  const grid = p => p.map((v, i) => origin[i] + Math.round((v - origin[i]) * QUANTIZATION) / QUANTIZATION);
  const grids = [v => v, grid];
  const sign = -Math.sign(ringArea(p.map(xz)));
  const inverted = t => grids.some(project => sign * cross(t.map(project))[1] < 0);
  if (!original.some(inverted)) return original;
  assert(original.length === p.length - 2 && original.filter(inverted).length === 1,
    'Nejednoznačná vnitřní hrana PolygonZ.');

  const key = t => t.map(v => p.indexOf(v)).sort().join();
  const old = new Set(original.map(key)), choices = new Map();
  for (let i = 1; i < p.length; i++) {
    const triangles = triangulateFace([[...p.slice(i), ...p.slice(0, i)]]);
    const keys = triangles.map(key);
    // Jediná vyměněná úhlopříčka. Ověřit pokrytí proti prstenci, nikoli
    // proti sjednocení vadných trojúhelníků (to už sahá za hranu).
    if (triangles.length !== p.length - 2 || keys.filter(k => !old.has(k)).length !== 2) continue;
    if (grids.every(project => {
      const surface = triangles.map(t => t.map(project));
      if (surface.some(t => sign * cross(t)[1] < .02)) return false;
      const { gap, outside, overlap } = coverage(surface, asPolygon(p.map(project).map(xz)));
      return gap + outside + overlap < 1e-8;
    })) choices.set(keys.sort().join(';'), triangles);
  }
  assert.equal(choices.size, 1, 'Nejednoznačná triangulace obvodu PolygonZ.');
  return choices.values().next().value;
}

function measuredFaces(records, datum, box, object) {
  const original = [], faces = [];
  for (const row of records) {
    if (row.id !== object.id || !['Strecha', 'Detail'].includes(row.type)) continue;
    const rings = row.rings.map(r => r.map(p => iprToLocal(p, datum)));
    const kind = row.type === 'Strecha' ? 1 : 2;
    const triangles = triangulateFace(rings);
    for (const points of triangles) original.push({ kind, points });
    for (const points of kind === 1 ? triangulateRoof(rings, box) : triangles) faces.push({ kind, points });
  }
  assert.deepEqual(original, object.faces, 'Neúplný zdroj PolygonZ pro přesah.');
  return faces;
}

function compareFit(rec, base, fit, local, other, split) {
  const plates = [...local, ...other].filter(f => f.kind === 1).map(f => f.points);
  assert(coverage(plates).overlap < LIMIT, 'Překryv měřených ploch.');
  const roof = fit(rec, local, base);
  assert(roof, 'Fragment nelze osadit.');
  // Úplný výsledek: obě sítě, obě sady napojení fasád a stupňů,
  // výška okapu, šířka doplnění a detaily. Bez zaokrouhlování a tolerancí.
  assert.deepEqual(fit(rec, [...local, ...other], base), roof);
  assert.deepEqual(fit(rec, [...other, ...local], base), roof);
  const footprint = [[rec.p, ...(rec.holes ?? [])].map(p => asPolygon(ring(p))[0][0])];
  for (const [first, end] of split) {
    const patch = local.slice(first, end);
    assert(patch.some(({ points }) => Math.abs(cross(points)[1]) >= .02 &&
      overlap(footprint, asPolygon(points.map(xz))).iou > 0), 'Řez nesouvisí s osazenou krytinou.');
  }
  for (const surface of [roof.near, roof.far]) {
    const { gap, outside, overlap } = coverage(surface, footprint);
    assert(gap + outside + overlap < LIMIT, 'Neúplná nebo překrytá krytina.');
  }
}

// Úzký případ jediného souseda. Všechny odkládané kusy musejí být
// pokračováním téže měřené desky, ne samostatné plochy nebo detaily.
export function ownedFragment(object, tile, rec, base, fit) {
  const box = rect(...tile);
  for (const p of [rec.p, ...(rec.holes ?? [])]) {
    assert(p.length >= 6 && p.length % 2 === 0 && ring(p).every(v => inside(box, ...v)), 'Obrys přesahuje dlaždici.');
  }
  const files = encodeTiles([object]);
  const home = files.find(f => f.file === tileFile(...tile)), away = files.find(f => f !== home);
  assert(files.length === 2 && home && Math.abs(away.tx - home.tx) + Math.abs(away.tz - home.tz) === 1,
    'Není právě jeden sousední fragment.');
  const neighbour = rect(away.tx, away.tz);
  const local = [], other = [], split = [];
  for (const { kind, points } of object.faces) {
    assert(kind === 1 || kind === 2, 'Jiná než střešní plocha.');
    const cut = clipTriangle(points, box);
    assert(cut.length && points.every(v => inside(box, ...xz(v)) || inside(neighbour, ...xz(v))), 'Volný přesah.');
    for (const t of cut) local.push({ kind, points: t });
    if (points.every(v => inside(box, ...xz(v)))) continue;
    const rest = clipTriangle(points, neighbour);
    assert(kind === 1 && rest.length > 0 && rest.length + cut.length === 3, 'Neúplný řez nebo přesah detailu.');
    split.push([local.length - cut.length, local.length]);
    for (const t of rest) other.push({ kind, points: t });
  }
  compareFit(rec, base, fit, local, other, split);
  const decode = f => decodeIprTile(Uint8Array.from(f.bytes).buffer, f.tx, f.tz).get(object.slot);
  const kept = decode(home), omitted = decode(away);
  assert(kept.length === local.length && omitted.length === other.length, 'Ztráta plochy při kvantování.');
  compareFit(rec, base, fit, kept, omitted, split);
  const result = { ...object, faces: local };
  // Opakovaný průchod standardním kodérem nesmí změnit ani bajt.
  assert.deepEqual(encodeTiles([result]), [home]);
  return result;
}

function uniqueOutline(worldDir, file, id) {
  const { list } = JSON.parse(readFileSync(join(worldDir, 'index.json')));
  let rec;
  for (const tile of list) {
    const name = tileFile(...tile);
    for (const b of decodeTile(readFileSync(join(worldDir, name))).buildings) {
      if (b.id !== id) continue;
      assert(!rec && name === file, 'Další obrys OSM se stejným ID.');
      rec = b;
    }
  }
  assert(rec, 'Chybí jediný obrys OSM.');
  const { tiles } = decodeLod(readFileSync(join(worldDir, 'lod.bin')));
  const far = tiles.flatMap(({ tx, tz, buildings }) => buildings.filter(b => b.id === id)
    .map(b => ({ file: tileFile(tx, tz), p: b.p })));
  assert.deepEqual(far, [{ file, p: rec.p }], 'Chybí jediný shodný vnější obrys v LOD1.');
  return rec;
}

export async function ownedRoofs(objects, batch, inputs) {
  const { tile, selection } = batch;
  const box = rect(...tile);
  const crosses = o => o.faces.some(f => f.points.some(([x, , z]) => x < box[0] || z < box[1] || x > box[2] || z > box[3]));
  // D18 ověřila shodu samotného místního dílu pouze pro slot 1808.
  // Celé přesahy IPRB patří do společného párování, ne do místního ořezu.
  const split = objects.filter(o => crosses(o) && !inputs?.borderProofs?.some(p =>
    p.owner === tileFile(...tile) && p.slot === o.slot && p.ipr === o.id));
  if (!split.length) return objects;

  const { records, candidates, terrain, worldDir } = inputs;
  const full = new Map(), outlines = new Map();
  for (const object of split) {
    const links = selection.filter(b => b.slot === object.slot || b.iprId === object.id);
    assert(links.length === 1 && links[0].slot === object.slot && links[0].iprId === object.id && !object.invalid.length,
      'Nejednoznačná vazba nebo neúplný objekt IPR.');
    const [{ id }] = links;
    assert(selection.filter(b => b.id === id).length === 1, 'Druhá vazba OSM.');
    outlines.set(object.id, uniqueOutline(worldDir, tileFile(...tile), id));
    const faces = measuredFaces(records, terrain.waterLevelAsl, box, object);
    const footprint = projectedFootprint(faces.filter(f => f.kind === 1).map(f => f.points));
    full.set(object.id, { faces, footprint });
  }
  // I po případné výměně úhlopříčky musí uspět stejné dvojice v celé konkurenci.
  const window = candidates.map(o => full.has(o.id) ? { ...o, ...full.get(o.id) } : o);
  const { rows } = matchBuildingWindow(worldDir, batch, window, selection);
  const pairs = list => list.map(o => [o.slot, o.id]);
  assert.deepEqual(pairs(acceptedObjects(rows, window)), pairs(objects), 'Změna vazeb po triangulaci.');

  // Převodník je čisté Node ESM; načíst skutečné TS funkce hry bez HTTP a bez sledování souborů.
  const { createServer } = await import('vite');
  const vite = await createServer({
    root: fileURLToPath(new URL('../../', import.meta.url)), configFile: false, envFile: false,
    server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true },
  });
  try {
    const { fitIprRoof } = await vite.ssrLoadModule('/src/world/iprRoof.ts');
    const { sampleHeight } = await vite.ssrLoadModule('/src/world/heightfield.ts');
    return objects.map(object => {
      const rec = outlines.get(object.id);
      if (!rec) return object;
      const base = Math.min(...ring(rec.p).map(([x, z]) => sampleHeight(terrain, x, z)));
      return ownedFragment({ ...object, ...full.get(object.id) }, tile, rec, base, fitIprRoof);
    });
  } finally {
    await vite.close();
  }
}
