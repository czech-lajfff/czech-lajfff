import { parts, readCatalogs } from '../lib/ipr-catalog.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Ray, Vector3 } from 'three';
import { bindIprBuildingTile, decodeIprTile } from '../../src/data/ipr3dCodec.mjs';
import { decodeLod, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { buildLodGeometry, buildTileGeometry } from '../../src/world/buildingGeometry.ts';
import { sampleHeight } from '../../src/world/heightfield.ts';
import { fitIprRoof } from '../../src/world/iprRoof.ts';
import { isHiddenBuilding } from '../../src/world/landmarkRules.ts';
import { coverage, edgeSpans, measure, normalTrial, rays, roofFaces, samples } from '../../tools/ipr-3d/published-slivers.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const read = (file, hash) => {
  const bytes = readFileSync('public/data/' + file);
  assert.equal(sha(bytes), hash, file);
  return bytes;
};
const terrain = decodeTerrain(read('terrain.bin', '28cd4e79eb3b1e2b94d27489acc3e5be5d102af0cf97a1253a3314e2a1694f02'));
const height = (x, z) => sampleHeight(terrain, x, z);
const lod = decodeLod(read('world/lod.bin', 'd55242708a80500b0c6c4c313c7e17dbe069d5db2599a24699eca559155b6c07'));
const digest = g => Object.fromEntries(['position', 'index', 'normal', 'extra', 'color'].map(k => [k, sha(g[k])]));

function meshes({ tx, tz, buildings }, id, faces) {
  const rec = buildings.find(b => b.id === id);
  const b = lod.tiles.find(t => t.tx === tx && t.tz === tz).buildings.find(b => b.id === id);
  assert.ok(rec && b && !isHiddenBuilding(rec) && !isHiddenBuilding(b));
  const ys = Array.from({ length: rec.p.length / 2 }, (_, i) => height(rec.p[2 * i], rec.p[2 * i + 1]));
  const base = Math.min(...ys), iprRoof = fitIprRoof(rec, faces, base);
  assert.ok(iprRoof);
  const info = { rec, base, top: Math.max(...ys) + rec.h, iprRoof };
  // Větev replacement v LOD1 používá plný obrys a patu z info.
  const near = buildTileGeometry([info], isHiddenBuilding);
  const far = buildLodGeometry([{ b, base, tx, tz }], height, true, new Map([[id, info]]));
  return { near, far, iprRoof };
}

function edges(faces, t) {
  const others = faces.filter(f => f !== t);
  return t.points.map((a, i) => {
    const b = t.points[(i + 1) % 3];
    return { length: a.distanceTo(b), spans: edgeSpans(others, a, b) };
  });
}

const up = new Vector3(0, 1, 0);
const open = [[], [], [], []];
const closed = i => [[i], [], [i], [i]];
const four = hit => Array(4).fill(hit);
const faceAt = (faces, id) => faces.find(t => t.face === id);

// U domu 142216544 zbývá v původním klínu nepatrný trojúhelník
// za novou hranou fasády. Nezávisle určit průsečík AB s novým okrajem CP.
function corner(before, after, a) {
  const [A, B, C] = a.points;
  const wall = faceAt(after, 63);
  const P = wall.points[1];
  assert.ok(wall.points[2].equals(C.clone().setY(Math.fround(C.y))));
  const outward = new Vector3(C.z - P.z, 0, P.x - C.x).normalize();
  const distance = p => p.clone().sub(C).dot(outward);
  const Q = A.clone().lerp(B, distance(A) / (distance(A) - distance(B)));
  const remaining = [A, Q, C], center = samples(remaining)[0];
  const mid = A.clone().lerp(C, 0.5);
  mid.y -= 0.1;
  const axis = new Vector3(C.z - A.z, 0, A.x - C.x).normalize();
  const vertical = [before, after].map(f => rays(f, center, up, 0.1));
  const across = [before, after].map(f => rays(f, mid, axis, 1e-7));
  const mates = [before, after].map(f => edges(f, faceAt(f, 63))[1]);
  return { P, Q, mates, center, distance: distance(center), area: Math.abs(measure(remaining).projected), vertical, across };
}

function wedge(g, before, after, a, t, roof, lod) {
  const n = measure(t.points).normal;
  const probe = (faces, tri) => samples(tri.points).map(p => rays(faces, p, n, 1e-6));
  const side = [before, after].map((faces, i) => {
    const tri = i ? t : a;
    return {
      hits: probe(faces, tri), without: probe(faces.filter(f => f !== tri), tri),
      facade: coverage(tri.points, faces.filter(f => !f.skin && f.points.every(p => p.x === tri.points[0].x)), ['y', 'z']),
    };
  });
  const trial = normalTrial(g, a, after);
  const hashes = digest(trial);
  assert.notEqual(hashes.normal, digest(g).normal);
  assert.deepEqual(hashes, { ...digest(g), normal: hashes.normal });
  const fixed = roofFaces(trial, roof, lod).after;
  assert.deepEqual(fixed, after);
  assert.deepEqual(probe(fixed, t), side[1].hits);
  const stored = new Vector3().fromArray(g.normal, 3 * t.indices[0]);
  for (const i of t.indices) assert.deepEqual(Array.from(trial.normal.slice(3 * i, 3 * i + 3)), [-1, 0, 0]);
  for (const [k, value] of g.normal.entries()) {
    if (!t.indices.includes(Math.floor(k / 3))) assert.equal(trial.normal[k], value);
  }
  return { side, stored, angle: stored.angleTo(n) * 180 / Math.PI, trial: hashes };
}

// Stejné x/z v obou stavech, nikoli nová těžiště zhroucených trojúhelníků.
function report(faces, item, original) {
  const footprint = coverage(original, faces.filter(f => f.skin));
  // Skutečná plocha nad starým průmětem. Svislý líc počítáme zvlášť.
  const surface = footprint.parts.reduce((sum, { face, area }) =>
    sum + area / measure(faceAt(faces, face).points).normal.y, 0);
  const points = samples(original);
  const vertical = points.map(p => rays(faces, p, up, 0.1));
  const [id] = vertical[0][0];
  const ray = new Ray(points[0].clone().addScaledVector(up, 0.1), up.clone().negate());
  const hit = ray.intersectTriangle(...faceAt(faces, id).points, true, new Vector3());
  return {
    points: item.points, ...measure(item.points), edges: edges(faces, item),
    coverage: footprint, surface, vertical, hit,
  };
}

function inspect(g, roof, lod) {
  const { before, after } = roofFaces(g, roof, lod);
  const findings = [], hashes = digest(g);
  for (const [k, t] of after.entries()) {
    if (!t.skin) continue;
    const a = before[k], old = measure(a.points), current = measure(t.points);
    assert.ok(old.projected > 0 && current.projected >= 0);
    if (current.normal) assert.ok(current.normal.dot(old.normal) > 0);
    if (current.projected > 0) continue;
    const row = {
      face: t.face, indices: t.indices, before: report(before, a, a.points), after: report(after, t, a.points),
    };
    findings.push(row);
    if (current.normal) {
      row.wedge = wedge(g, before, after, a, t, roof, lod);
    } else if (t.points[0].equals(t.points[2])) {
      row.corner = corner(before, after, a);
    } else {
      // Zlom na fasádě leží na spojnici DC v půdorysu, nikoli nutně ve 3D.
      row.joint = [before, after].map(f => {
        const [B, D, C] = faceAt(f, t.face).points;
        const split = faceAt(f, 53).points[2];
        assert.ok(faceAt(f, 55).points[1].equals(split));
        assert.ok(split.x === D.x && D.x === C.x && D.y === C.y && split.z === B.z);
        return { split, dy: split.y - D.y };
      });
    }
  }
  assert.deepEqual(digest(g), hashes);
  return { lod, triangles: g.index.length / 3, hashes, findings };
}

// Každou část zaniklé hrany musí nést dva nenulové protisměrné líce.
function paired({ length, spans }, expected) {
  assert.deepEqual(spans.map(s => s.face), expected);
  const cuts = [0, ...spans.flatMap(s => [s.from, s.to]), length].sort((a, b) => a - b);
  for (const [i, b] of cuts.entries()) {
    if (!i || b - cuts[i - 1] < 1e-10) continue;
    const m = (cuts[i - 1] + b) / 2;
    assert.deepEqual(spans.filter(s => s.from < m && s.to > m).map(s => s.sign).sort(), [-1, 1]);
  }
}

function checkLevel(id, { findings, lod }, with659) {
  const first = id === 182671154;
  const expected = first ? [[72, 162], [71, 159], [73, 166]] : [[170, 396], [166, 386], [170, 396]];
  const [face, index] = expected[with659 ? 2 : lod];
  assert.deepEqual(findings.map(t => t.face), first ? [face, face + 8] : [face]);
  for (const t of findings) {
    const start = index + (t.face - face) * 3;
    assert.deepEqual(t.indices, [start, start + 1, start + 2]);
    assert.deepEqual(t.before.vertical, four(closed(t.face)));
    const replacement = t.corner ? t.face - 1 : t.face + (t.wedge ? 2 : 1);
    assert.deepEqual(t.after.vertical, four(closed(replacement)));
    assert.ok(Math.abs(t.before.area - t.before.surface) < 1e-18);
    assert.ok(t.after.surface >= t.after.coverage.area - t.after.coverage.missing - 1e-18);
    assert.deepEqual(t.before.coverage.parts.map(p => p.face), [t.face]);
    assert.ok(t.before.coverage.missing < 1e-18 && Math.abs(t.before.coverage.overlap) < 1e-18);
    assert.ok(Math.abs(t.after.coverage.overlap) < 1e-18);
    if (first) assert.ok(t.after.coverage.missing < 1e-18);
    if (!t.wedge) assert.equal(t.after.area, 0);
  }
  if (first) {
    const [side, flat] = findings;
    const mates = report => report.edges.map(e => e.spans.map(s => s.face * s.sign));
    assert.deepEqual(mates(side.before), [[-face - 2], [-flat.face], [-51]]);
    assert.deepEqual(mates(side.after), [[-face - 2], [-53], [-51]]);
    assert.ok(side.wedge.angle > 53.45 && side.wedge.angle < 53.46);
    for (const sample of side.wedge.side) {
      assert.deepEqual(sample.hits, four(closed(face)));
      assert.deepEqual(sample.without, four(open));
    }
    assert.deepEqual(side.wedge.side[1].facade.parts, []);
    assert.deepEqual(mates(flat.before), [[-flat.face - 1], [], [-face]]);
    assert.ok(Math.abs(flat.joint[0].dy - 2.1799245e-8) < 1e-14);
    assert.equal(flat.joint[1].dy, 0);
    paired(flat.after.edges[1], [53, 55, face, flat.face + 1]);
  } else {
    const [flat] = findings, { corner } = flat;
    assert.deepEqual(flat.before.edges[2].spans, []);
    assert.equal(flat.after.edges[2].length, 0);
    paired(flat.after.edges[0], [61, face - 1]);
    for (const edge of corner.mates) {
      assert.equal(edge.spans.length, 1);
      const [span] = edge.spans;
      assert.ok(span.face === face - 15 && span.sign === -1 && span.from === 0 && Math.abs(span.to - edge.length) < 1e-10);
    }
    assert.ok(corner.distance > 7e-9 && corner.distance < 8e-9);
    assert.ok(Math.abs(flat.after.coverage.missing - corner.area) < 1e-18);
    assert.deepEqual(corner.vertical, [closed(face), open]);
    assert.deepEqual(corner.across, [open, closed(63)]);
  }
}

const catalog = JSON.parse(readFileSync('src/data/iprBuildingTiles.json'));
const catalogs = readCatalogs();
const results = [];
for (const [id, iprId] of [[182671154, 74632], [142216544, 74212]]) {
  const matches = Object.entries(catalog).filter(([, list]) => list.some(e => e.id === id));
  assert.equal(matches.length, 1);
  const [[file, entries]] = matches;
  const { manifest, links } = catalogs.find(c => c.part === parts[file]);
  const { slot } = entries.find(e => e.id === id);
  assert.equal(manifest.objects.find(o => o.slot === slot).id, iprId);
  const tile = decodeTile(read('world/' + file, links.sources['world/' + file]));
  assert.equal(tileFile(tile.tx, tile.tz), file);
  const bytes = read('ipr-3d/' + file, manifest.tiles.find(t => t.file === file).sha256);
  const faces = decodeIprTile(Uint8Array.from(bytes).buffer, tile.tx, tile.tz);
  const roofs = bindIprBuildingTile(faces, new Map(entries.map(e => [e.slot, e.id])), links.buildings);
  assert.ok(roofs?.has(id));
  const { near, far, iprRoof } = meshes(tile, id, roofs.get(id));
  results.push({ id, iprId, file, slot, levels: [near, far].map((g, lod) => inspect(g, iprRoof, lod)) });
}

const with659 = results[0].levels[0].findings[0].face === 73;
if (process.argv.includes('--s-659')) assert.ok(with659);
if (process.argv.includes('--bez-659')) assert.ok(!with659);
for (const { id, levels } of results) for (const level of levels) checkLevel(id, level, with659);
console.log(JSON.stringify({ with659, results }, null, 2));
