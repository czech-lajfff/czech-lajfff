import { existsSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { EDGE, NODE } from '../../src/data/roadCodec.mjs';
import { BIN_SIZE } from '../../src/missions/binModel';
import { bodyGap, clearOfCrossings, clearOfWalls, eligible, kerbGap, pickIncident, roadSpot, streetAxis, type IncidentSite } from '../../src/missions/incidentSites';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { BODY_SPECS } from '../../src/vehicles/carSpecs';
import { parkedLook } from '../../src/vehicles/StreetParking';
import { Bridges } from '../../src/world/Bridges';
import { Collision } from '../../src/world/Collision';
import { RiverMask } from '../../src/world/river';
import { Terrain } from '../../src/world/Terrain';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { readRoads } from '../../tools/lib/road-files.mjs';

const base = decodeBase(readFileSync('public/data/world/base.bin')), graph = new RoadGraph(readRoads()), { d } = graph;
const terrain = new Terrain(decodeTerrain(readFileSync('public/data/terrain.bin')), base.bbox, new RiverMask(base.water, readRiver(), base.bbox), 1);
const collision = new Collision(terrain, new Bridges(base, terrain));
const cars = new Map<string, Float32Array>(), REACH = 45;

function load(site: { x: number; z: number }) {
  const tx = Math.floor(site.x / 500), tz = Math.floor(site.z / 500), near = [];
  for (let i = tx - 1; i <= tx + 1; i++) for (let j = tz - 1; j <= tz + 1; j++) {
    const key = `${i},${j}`, file = `public/data/world/${tileFile(i, j)}`;
    if (!cars.has(key)) {
      const tile = existsSync(file) ? decodeTile(readFileSync(file)) : null;
      cars.set(key, tile?.cars ?? new Float32Array());
      if (tile) collision.addTile(key, tile.buildings.map(rec => { const y = terrain.heightAt(rec.p[0], rec.p[1]); return { rec, base: y, top: y + rec.h }; }), tile.roads);
    }
    const c = cars.get(key)!;
    for (let k = 0; k < c.length; k += 3) if (Math.hypot(c[k] - site.x, c[k + 1] - site.z) < REACH + 12) {
      const { length, width } = BODY_SPECS[parkedLook(c[k], c[k + 1]).body];
      near.push({ x: c[k], z: c[k + 1], heading: c[k + 2], length, width });
    }
  }
  return near;
}

/** Umístí obě tělesa stejně jako FireCall a vrátí, co je na místě špatně. */
function place(site: IncidentSite, crossingsToo = true) {
  const parked = load(site), at = streetAxis(graph, site), problems: string[] = [];
  let gap = 0;
  for (const [name, body] of [['kontejner', BIN_SIZE], ['auto', BODY_SPECS.sedan]] as const) {
    const crossings = clearOfCrossings(graph, site, body, REACH);
    const walls = clearOfWalls(body, { groundAt: (x, z) => collision.streetAt(x, z), resolve: (x, z, r, y, h) => collision.resolve(x, z, r, y, h), inside: (x, z, y) => collision.inside(x, z, y) });
    const fits = (p: { x: number; z: number; heading: number }) => crossings(p) && walls(p);
    const spot = name === 'auto' ? roadSpot(site, body, parked, at, REACH, fits) : kerbGap(site, body, parked, 0.7, at, 3, REACH, fits);
    if (name === 'kontejner') gap = Math.min(...parked.map(p => bodyGap({ ...spot, ...body }, p)), 99);
    // Nezávisle na `fits`: rohy a střed mimo domy, střed dál než 5 m od přechodu.
    const sx = Math.sin(spot.heading), sz = Math.cos(spot.heading);
    for (const [u, v] of [[0, 0], [-1, -1], [-1, 1], [1, -1], [1, 1]]) {
      const x = spot.x + sz * u * body.width / 2 + sx * v * body.length / 2, z = spot.z - sx * u * body.width / 2 + sz * v * body.length / 2;
      if (collision.inside(x, z, terrain.heightAt(x, z) + 0.5)) { problems.push(`${name} v domě: ${site.street} (${spot.x.toFixed()}; ${spot.z.toFixed()})`); break; }
    }
    if (crossingsToo) for (let e = 0; e < d.edges.a.length; e++) if (d.edges.flags[e] & (EDGE.CAR_F | EDGE.CAR_B)) for (const n of [d.edges.a[e], d.edges.b[e]])
      if (d.nodes.flags[n] & NODE.CROSSING && Math.hypot(d.nodes.x[n] - spot.x, d.nodes.z[n] - spot.z) < 5) { problems.push(`${name} na přechodu: ${site.street}`); e = d.edges.a.length; break; }
  }
  return { problems, gap };
}

it('kontejner ani hořící auto nestojí v domě a na přechodu ani v ulicích, kde to dřív vycházelo', () => {
  const streets = new Set(['Anenská', 'Pod Výtopnou', 'Ve vilách', 'Novobohdalecká', 'Vinopalnická', 'Žernosecká', 'V Ostružiní', 'U Nesypky']);
  const problems: string[] = [], seen = new Set<string>();
  for (let e = 0; e < d.edges.a.length; e++) {
    const street = graph.nameOf(e);
    if (!street || !streets.has(street) || d.edges.len[e] < 24 || !(d.edges.flags[e] & (EDGE.CAR_F | EDGE.CAR_B))) continue;
    seen.add(street);
    for (const along of [0.3, 0.5, 0.7]) {
      const { x, z, h } = graph.pointAt(e, d.edges.len[e] * along);
      problems.push(...place({ x, z, heading: h, edge: e, street, width: d.ways.w[d.edges.way[e]], meters: 1000 }).problems);
    }
  }
  expect(seen).toEqual(streets);
  expect(problems).toEqual([]);
}, 30_000);

// Projde všechny ulice, ze kterých se losuje; každá musí mít aspoň jedno místo pro obě tělesa.
it.runIf(process.env.FIRE_SPOTS)('žádná losovaná ulice není celá v průjezdu nebo příliš úzká', () => {
  const bad: string[] = [];
  let total = 0;
  for (let e = 0; e < d.edges.a.length; e++) {
    if (!eligible(graph, e)) continue;
    const { x, z, h } = graph.pointAt(e, d.edges.len[e] / 2);
    if (!existsSync(`public/data/world/${tileFile(Math.floor(x / 500), Math.floor(z / 500))}`)) continue;
    total++;
    const { problems } = place({ x, z, heading: h, edge: e, street: graph.nameOf(e)!, width: d.ways.w[d.edges.way[e]], meters: 1000 }, false);
    if (problems.length) bad.push(`${d.ways.id[d.edges.way[e]]} ${d.edges.len[e].toFixed()} m ${problems.join(', ')}`);
  }
  console.log(`${total} ulic, bez místa ${bad.length}\n${bad.join('\n')}`);
  expect(bad).toEqual([]);
}, 280_000);

// Průzkum mnoha losů na požádání: FIRE_SPOTS=600 npx vitest run tests/unit/fireSpots.test.ts
it.runIf(process.env.FIRE_SPOTS)('losovaná místa po celém městě', () => {
  const problems: string[] = [], gaps: string[] = [];
  let sites = 0, roomy = 0;
  for (let seed = 1; sites < Number(process.env.FIRE_SPOTS); seed++) {
    const from = { x: Math.sin(seed * 2.4) * (seed % 40) * 110, z: Math.cos(seed * 2.4) * (seed % 40) * 100 };
    const site = pickIncident(graph, from, seed, { min: 500, max: 3000 });
    if (!site) { if (seed > 9000) break; continue; }
    sites++;
    const r = place(site);
    problems.push(...r.problems);
    if (r.gap >= 3) roomy++; else gaps.push(`${site.street} ${r.gap.toFixed(1)}`);
  }
  console.log(`${sites} míst, ${roomy} s odstupem 3 m od aut, potíže: ${problems.length}\n${problems.join('\n')}\nmenší odstup: ${gaps.join(', ')}`);
  expect(problems.length).toBe(0);
}, 280_000);
