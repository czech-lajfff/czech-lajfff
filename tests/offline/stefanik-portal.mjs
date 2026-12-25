// npx vite-node tests/offline/stefanik-portal.mjs /cesta/k/archivům — bez sítě a zápisu.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import polygonClipping from 'polygon-clipping';
import { Ray, Vector3 } from 'three';
import { decodeTerrain } from '../../src/data/worldCodec.mjs';
import { sampleHeight } from '../../src/world/heightfield';
import { stefanikAxis, stefanikPlan as plan, stefanikProfile } from '../../src/world/stefanikProfile';
import { stefanikDeck } from '../../src/world/stefanikDeck';
import { wgsToKrovak } from '../../tools/fetch-dem.mjs';
import { toLatLon } from '../../tools/lib/proj.mjs';
import { multiArea, inRing } from '../../tools/ipr-3d/geometry.mjs';
import { ATTRIBUTION, fileDigest } from '../../tools/ipr-3d/sources.mjs';
import {
  bankSection, contact, cut, distance, exterior, hashes, local, readDmp, readSurvey, slope, throughTriangle,
} from '../../tools/ipr-3d/stefanik-portal.mjs';

const dir = process.argv[2];
assert.ok(dir, 'Zadejte adresář s ověřenými výdeji podle docs/IPR-STEFANIK-PORTAL.md');
const file = 'public/data/terrain.bin';
assert.equal((await fileDigest(file)).sha256, hashes.terrain);
const grid = decodeTerrain(readFileSync(file));
const datum = grid.waterLevelAsl;
const profile = stefanikProfile({ waterLevelAsl: datum, heightAt: (x, z) => sampleHeight(grid, x, z) });
const deck = stefanikDeck(profile);
const edge = new Map();
const vertex = i => new Vector3().fromBufferAttribute(deck.attributes.position, deck.index.getX(i));
const top = [];
for (let i = 0; i < deck.index.count; i += 3) {
  const [a, b, c] = [i, i + 1, i + 2].map(vertex);
  if (b.clone().sub(a).cross(c.clone().sub(a)).y <= 0) continue;
  top.push([a, b, c]);
  for (const v of [a, b, c]) {
    const p = local(v.x, v.y + datum, v.z);
    if (Math.abs(p.r - plan.north) < 0.00006) edge.set(p.u, p);
  }
}
function deckHeight(x, z) {
  const ray = new Ray(new Vector3(x, 20, z), new Vector3(0, -1, 0));
  const hit = new Vector3();
  for (const [a, b, c] of top) {
    if (ray.intersectTriangle(a, b, c, true, hit)) return datum + hit.y;
  }
  throw Error('Bod mimo líc #639');
}
assert.ok(Math.abs(deckHeight(315.241006, -871.239907) - datum - 8.175421) < 0.000001, 'Neshoda s lícem #680');
const seam = [...edge.values()].sort((a, b) => a.u - b.u);
const faceAt = u => cut(seam, 'u', u).h;

const x = 315.230398, z = -871.266368;
const ray = new Ray(new Vector3(x, 20, z), new Vector3(0, -1, 0));
const hit = new Vector3();
const tri = exterior.map(v => new Vector3(...v));
assert.ok(ray.intersectTriangle(...tri, true, hit) && Math.abs(hit.y - 8.175255) < 0.000001);
assert.equal(profile.deckAt(x, z), null);
const [e, n] = wgsToKrovak(...toLatLon(x, z));
const target = { ...local(x, datum + hit.y, z), e, n };
const triangle = tri.map(v => local(v.x, datum + v.y, v.z));
const side = triangle.slice(1);
assert.ok(target.r > plan.north && side.every(p => Math.abs(p.r - plan.north) < 0.00006));
// Extrémy rozdílu dvou lomených čar jsou na koncích a v jejich zlomech.
const offsets = [side[0].u, ...seam.filter(p => p.u > side[0].u && p.u < side[1].u).map(p => p.u), target.u, side[1].u];
const contacts = offsets.sort((a, b) => a - b).map(u => ({ u, ...contact(faceAt(u), cut(side, 'u', u).h) }));
assert.ok(contacts.every(c => c.within), 'Styk mimo 0–20 mm');

const { sources, lines, points, ipr } = await readSurvey(dir, target);
assert.ok(target.u < ipr.u[0]);
const pair = p => [p.s, p.u];
const footprint = [...triangle.map(pair), pair(triangle[0])];
const road = lines.pavement.map(line => line.map(pair));
const outside = multiArea(polygonClipping.difference([footprint], road));
assert.equal(outside, 0, 'Vnější trojúhelník neleží celý v ploše vozovky');
const onRoad = p => inRing(pair(p), road[0]) && !inRing(pair(p), road[1]);
// Výřez PB 5 m musí pokrýt všechny vrcholy, tedy i celý trojúhelník.
assert.ok(triangle.every(p => distance(p, target) < 5));
const nearby = points.map(p => {
  const within = onRoad(p);
  const face = within && p.r < plan.north ? deckHeight(...stefanikAxis.point(p.s, p.u)) : null;
  return { ...p, onRoad: within, inTriangle: inRing(pair(p), footprint), face };
});
assert.ok(onRoad(target) && !nearby.some(p => p.inTriangle));
const axisInTriangle = throughTriangle(lines.upperNorth, triangle);
assert.ok(axisInTriangle.a.diff > 0 && axisInTriangle.b.diff > 0);
// Na východním průsečíku vede řez u = konst. přímo na styčnou stranu.
// Jaký sklon by vyžadovala spojnice pevného krytu a kóty DI?
const end = axisInTriangle.b;
const join = contact(faceAt(end.u), cut(side, 'u', end.u).h);
const run = end.r - plan.north;
assert.ok(run > 0 && join.within);
const transversal = { u: end.u, run, ...join, toAxisPct: 100 * (end.h - join.cover) / run,
  trianglePct: 100 * (end.ground - join.ground) / run };
const dmp = await readDmp(dir, target);
assert.ok(onRoad(dmp) && !inRing(pair(dmp), footprint));
dmp.face = deckHeight(...stefanikAxis.point(dmp.s, dmp.u));
const bank = [-76, target.u, -68].map(u => bankSection(lines, u));
const wall = ['wallFoot', 'wallTop'].map(role => cut(lines[role], 'u', target.u));
const center = {};
for (const role of ['bridgeFoot', 'bridgeEdge', 'mouth', 'crown']) center[role] = cut(lines[role], 'u', 0);
assert.ok(center.bridgeFoot.h < center.bridgeEdge.h && center.mouth.h < center.crown.h);
const crossing = ['upperNorth', 'bankNorth'].map(role => {
  const p = cut(lines[role], 'r', plan.north, -90, -45);
  const c = contact(faceAt(p.u), p.h);
  return { role, ...p, ...c, aboveCover: p.h - c.cover };
});

assert.ok(crossing.every(c => !c.within && c.aboveCover > 0));
const portal = [284, 290, 293, 295, 300, 305].map(r => {
  const suffix = r === 284 ? '' : r < 298 ? 'Ramp' : 'Tunnel';
  const at = role => cut(lines[role], 'r', r);
  const west = at('west' + suffix), east = at('east' + suffix);
  const edges = suffix === 'Ramp' ? [at('westEdge'), at('eastEdge')] : null;
  return { r, west, east, crossPct: slope(west, east), edges };
});
const grades = {};
for (const hand of ['west', 'east']) {
  const ramp = lines[hand + 'Ramp'], tunnel = lines[hand + 'Tunnel'];
  const junction = ramp[0];
  assert.deepEqual(junction, tunnel.at(-1), 'Nenavazující osa tunelu');
  const before = cut(ramp, 'r', 290), after = cut(tunnel, 'r', 305);
  grades[hand] = { junction, beforePct: slope(before, junction), afterPct: slope(junction, after) };
}
const [a, b] = lines.mouth;
const report = { attribution: [ATTRIBUTION, '© ČÚZK'], hashes, sources, ipr, datum, target, contacts, crossing,
  triangleArea: multiArea([[footprint]]), outside, nearby, bank, wall, center, axisInTriangle, transversal, dmp,
  bankGradePct: slope(bank[0].upperNorth, bank[2].upperNorth),
  portal, grades, mouth: { a, b, width: distance(a, b), crossPct: slope(a, b) } };
console.log(JSON.stringify(report, (_, v) => typeof v === 'number' ? +v.toFixed(6) : v, 2));
