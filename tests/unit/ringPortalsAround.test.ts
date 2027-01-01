import { Polyline } from '../../src/core/util';
import { deepStrictEqual } from 'node:assert';
// Okolí ústí Strahovského tunelu a Mrázovky: silnice a mosty před zářezem, ulice a pěší cesty nad troubou.
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { decodeBase, decodeTerrain, decodeTile, unpackTerrainSync, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { fitRingTile, isRingTube, MALOVANKA_BUILDING, fitRingTunnels, fitRingUnderpass, isMalovankaDeck, MALOVANKA_UNDERPASS, onMalovankaSlab, rampFloorAt, RING_PORTALS, RING_RAMP_CUTS, RING_UNDERPASS, ringDeckSlab } from '../../src/roads/ringPortals';
import { applyPortalCoverProfiles, Bore, portalFloorAt, portalRoofAt, tunnelFloor } from '../../src/roads/tunnels';
import { laneOffset } from '../../src/roads/trafficLogic';
import { KIND } from '../../src/roads/roadGeometry';
import { RoadIndex } from '../../src/roads/workerRoads';
import { portalClipGlsl } from '../../src/roads/portalClip';
import { portalCuts, tunnelMesh } from '../../src/roads/tunnelMesh';
import { layoutLamps } from '../../src/city/lampLayout';
import { MALOVANKA_PLATES, onMalovankaPlate, plateGrid, plateOutline, plateSurface } from '../../src/roads/malovankaPlates';
import { Bridges } from '../../src/world/Bridges';
import { sampleHeight } from '../../src/world/heightfield';
import { RiverMask } from '../../src/world/river';
import { Terrain } from '../../src/world/Terrain';

const load = () => decodeTerrain(unpackTerrainSync(readFileSync('public/data/terrain.bin')));
const world = decodeBase(readFileSync('public/data/world/base.bin'));
const raw = load(), fitted = load();
fitRingUnderpass(fitted);
const terrain = new Terrain(fitted, world.bbox, new RiverMask(world.water, readRiver(), world.bbox), 1);
const height = (x: number, z: number) => terrain.heightAt(x, z);
const graph = new RoadGraph(readRoads()), d = graph.d;
fitRingTunnels(graph);
const tubes = [...new Set(RING_PORTALS.map((p) => p.tube))];
const insets = applyPortalCoverProfiles(d, tubes.map((id) => new Bore(id, graph)), height, graph);
const bores = tubes.map((id) => { const b = new Bore(id, graph); b.portalInsets = insets.get(id)!; return b; });
const bridges = new Bridges(world, terrain);
const mainTerrain = new Terrain(raw, world.bbox, new RiverMask(world.water, readRiver(), world.bbox), 1), mainBridges = new Bridges(world, mainTerrain);
const floor = portalFloorAt(bores), roof = portalRoofAt(bores);
/** Zem jako v `Collision.groundAt` bez výškové nápovědy, mostovka má přednost. */
const ground = (x: number, z: number) => bridges.deckAt(x, z) ?? floor(x, z) ?? Math.max(height(x, z), roof(x, z) ?? -Infinity);
const osm = (e: number) => d.ways.id[d.edges.way[e]];
const mouths = RING_PORTALS.map((p) => [`${p.tube}/${p.end}`, p] as const);
/** Staničení od ústí dovnitř a vzdálenost stranou. */
const local = (p: (typeof RING_PORTALS)[number], x: number, z: number) => {
  const l = Math.hypot(p.dx, p.dz);
  return { s: ((x - p.x) * p.dx + (z - p.z) * p.dz) / l, u: ((x - p.x) * p.dz - (z - p.z) * p.dx) / l };
};

/** Středy pruhů vpravo od osy hrany ve směru OSM. */
const laneCentres = (e: number) => {
  const w = d.edges.way[e], n = d.ways.lanes[w];
  return Array.from({ length: Math.max(1, n) }, (_, lane) => laneOffset(d.ways.w[w], n, true, lane));
};

it.each(mouths)('všechny pruhy i sjezdy u ústí %s vjedou do zářezu bez schodu', (_, portal) => {
  const bore = bores.find((b) => b.id === portal.tube)!;
  let inside = 0;
  for (const e of graph.edgesNear(portal.x, portal.z, portal.lead + 25, (k) => !d.tunnels!.has(k) && d.edges.len[k] > 0.1 && graph.className(k).startsWith('trunk'))) {
    const len = d.edges.len[e], n = Math.ceil(len / 0.25);
    for (const lane of laneCentres(e)) for (const u of [lane - 0.8, lane, lane + 0.8]) {
      let last = NaN;
      for (let k = 0; k <= n; k++) {
        const s = len * k / n, p = graph.pointAt(e, s), x = p.x - Math.cos(p.h) * u, z = p.z + Math.sin(p.h) * u;
        const { s: in_, u: side } = local(portal, x, z), at = in_ < 0.5 && in_ > -portal.lead - 15 && Math.abs(side) < bore.halfWidth + 6;
        const y = at ? ground(x, z) : NaN, where = `OSM ${osm(e)} ${(-in_).toFixed(1)} m před ústím, ${u.toFixed(1)} m od osy`;
        if (at && Number.isFinite(last)) {
          expect(Math.abs(y - last), `${where}: ${last.toFixed(2)} → ${y.toFixed(2)}`).toBeLessThan(0.1);
          if (floor(x, z) !== undefined) inside++;
        }
        const ai = at && floor(x, z) !== undefined ? tunnelFloor(d, e, true, s, u) : undefined;
        if (ai !== undefined && bridges.deckAt(x, z) === null) expect(Math.abs(ai - y), `${where}: AI`).toBeLessThan(0.05);
        last = y;
      }
    }
  }
  expect(inside).toBeGreaterThan(50);
});

it('hráč najede do zářezu na Malovance v každém pruhu', () => {
  const bore = bores.find((b) => b.id === 4700781)!, [a, b] = bore.axis, l = Math.hypot(b.x - a.x, b.z - a.z), dx = (b.x - a.x) / l, dz = (b.z - a.z) / l;
  for (const side of [-3.6, 0, 3.6]) {
    const at = (s: number) => ({ x: a.x + dx * s + dz * side, z: a.z + dz * s - dx * side });
    const p = at(-0.3), q = at(0.3);
    expect(bore.enters({ ...p, y: ground(p.x, p.z) }, q.x, q.z, 1), `${side} m`).toBe(true);
  }
});

it.each(mouths)('kreslená podlaha zářezu %s leží na kolizi a výřez nad ní nenechá povrch', (_, portal) => {
  const bore = bores.find((b) => b.id === portal.tube)!, mesh = tunnelMesh(bore, height), pos = mesh.geometry.getAttribute('position'), index = mesh.geometry.getIndex()!;
  const color = mesh.geometry.getAttribute('color'), section = mesh.geometry.getAttribute('section'), dark = color.getX(0);
  const total = bore.axis.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - bore.axis[i].x, p.z - bore.axis[i].z), 0);
  const cuts = portalCuts(bore, height);
  expect(portalClipGlsl(cuts, 'p', 'y')).not.toMatch(/NaN|undefined/);
  let checked = 0;
  for (let t = 0; t < index.count; t += 3) {
    const v = [0, 1, 2].map((k) => index.getX(t + k));
    if (v.some((i) => section.getY(i) !== 0 || (section.getZ(i) !== 0 && section.getZ(i) !== 5) || color.getX(i) !== dark)) continue;
    const mid = (get: (i: number) => number) => v.reduce((sum, i) => sum + get(i), 0) / 3;
    const x = mid((i) => pos.getX(i)), z = mid((i) => pos.getZ(i)), y = mid((i) => pos.getY(i)), c = bore.contact(x, z, 0);
    if (!c || c.hit) continue;
    const out = portal.end ? total - c.along : c.along;
    if (out > portal.lead) continue;
    checked++;
    // na začátku navazuje na ulici, která se kreslí 6,4 cm nad kolizí
    const joint = 0.064 * Math.max(0, 1 - out / Math.min(8, portal.lead));
    expect(Math.abs(c.y + joint - y), `${out.toFixed(1)} m od začátku`).toBeLessThan(0.05);
    // co výřez nechá, leží nejvýš u podlahy
    if (out < 1 || bridges.deckAt(x, z) !== null) continue;
    const cut = cuts.find(([ax, az, bx, bz, r, , , , , , , shift = 0]) => {
      const l = Math.hypot(bx - ax, bz - az), s = ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / l, u = ((x - ax) * (bz - az) - (z - az) * (bx - ax)) / l;
      return s >= 0 && s <= l && Math.abs(u - shift) < r;
    });
    if (!cut) continue;
    const [ax, az, bx, bz, , , , ay, by] = cut, l = Math.hypot(bx - ax, bz - az), s = ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / l;
    expect(ay + (by - ay) * s / l, 'rovina výřezu').toBeLessThan(y + 0.06);
  }
  expect(checked).toBeGreaterThan(0);
  mesh.geometry.dispose();
});

it.each(mouths)('silnice před ústím %s navazuje na zářez bez schodu a bez strmé rampy', (_, portal) => {
  const spans = [...d.tunnels!].filter(([, t]) => t.tube === portal.tube).sort((a, b) => a[1].s0 - b[1].s0);
  const first = spans.at(portal.end ? -1 : 0)![0];
  let node = portal.end ? d.edges.b[first] : d.edges.a[first], from = -1, travelled = 0;
  let previous = tunnelFloor(d, first, !portal.end, 0)!;
  expect(previous).toBeLessThan(portal.y + 0.05);
  const range = portal.lead + 15;
  while (travelled < range) {
    const e = [...graph.adjEdge.subarray(graph.adjStart[node], graph.adjStart[node + 1])]
      .find((k) => k !== from && !d.tunnels!.has(k) && graph.className(k) === 'trunk');
    if (e === undefined) break;
    const atA = d.edges.a[e] === node, len = d.edges.len[e];
    for (let s = 0; s < len && travelled < range; s += 0.5, travelled += 0.5) {
      const p = graph.pointAt(e, atA ? s : len - s);
      const y = tunnelFloor(d, e, atA, s) ?? bridges.deckAt(p.x, p.z) ?? height(p.x, p.z);
      expect(Math.abs(y - previous), `${travelled} m před ústím: ${previous} → ${y}`).toBeLessThan(0.11);
      previous = y;
    }
    from = e; node = atA ? d.edges.b[e] : d.edges.a[e];
  }
  expect(travelled).toBeGreaterThanOrEqual(range);
});

it.each(mouths)('ulice a pěší cesty nad troubou %s zůstávají na terénu', (_, portal) => {
  const bore = bores.find((b) => b.id === portal.tube)!;
  const leads = new Set<number>();
  for (let e = 0; e < d.edges.len.length; e++) if (!d.tunnels!.has(e) && (tunnelFloor(d, e, true, 0) !== undefined || tunnelFloor(d, e, true, d.edges.len[e]) !== undefined)) leads.add(e);
  // Rampy vedou podél zářezu a okraj jejich dopočítané šířky zasahuje do opěrné zdi; v rovině musí zůstat celá auta
  // ve všech pruzích. Ulice a pěší cesty se kontrolují v celé šířce.
  let crossing = 0;
  for (const e of graph.edgesNear(portal.x, portal.z, 60, (k) => !d.tunnels!.has(k) && !leads.has(k))) {
    const len = d.edges.len[e], half = graph.className(e) === 'trunk_link' ? Math.max(...laneCentres(e).map(Math.abs)) + 0.9 : d.ways.w[d.edges.way[e]] / 2, n = Math.max(1, Math.ceil(len / 0.25));
    let over = false;
    const last: number[] = [];
    for (let k = 0; k <= n; k++) {
      const p = graph.pointAt(e, len * k / n), q = graph.pointAt(e, Math.min(len, len * k / n + 0.1)), r = graph.pointAt(e, Math.max(0, len * k / n - 0.1));
      const l = Math.hypot(q.x - r.x, q.z - r.z) || 1, nx = (q.z - r.z) / l, nz = -(q.x - r.x) / l;
      [-half, 0, half].forEach((side, i) => {
        const x = p.x + nx * side, z = p.z + nz * side, { s, u } = local(portal, x, z);
        const at = s > 0.7 && s < 45 && Math.abs(u) < 30;
        const y = at ? ground(x, z) : NaN, where = `OSM ${osm(e)} ${s.toFixed(1)} m za ústím, ${u.toFixed(1)} m stranou`;
        if (at && Math.abs(u) < bore.halfWidth) over = true;
        if (at) expect(Math.abs(y - sampleHeight(raw, x, z)), `${where}: posun proti terrain.bin`).toBeLessThan(0.01);
        if (at && Number.isFinite(last[i])) expect(Math.abs(y - last[i]), `${where}: skok`).toBeLessThan(1);
        last[i] = y;
      });
    }
    if (over) crossing++;
  }
  // nad oběma troubami Mrázovky a na Smíchově opravdu něco vede
  if (portal.tube !== 8111350 && !(portal.tube === 4700781 && !portal.end)) expect(crossing).toBeGreaterThan(0);
});

it('terén se mění jen v uzlech pod mosty k Mrázovce a na Malovance', () => {
  const node = ([x, z]: readonly number[]) => Math.round((z - raw.z0) / raw.cell) * raw.nx + Math.round((x - raw.x0) / raw.cell);
  const mrazovka = RING_UNDERPASS.map(node), malovanka = MALOVANKA_UNDERPASS.map(node);
  expect(new Set([...mrazovka, ...malovanka]).size).toBe(RING_UNDERPASS.length + MALOVANKA_UNDERPASS.length);
  const changed: number[] = [];
  for (let k = 0; k < raw.heights.length; k++) if (raw.heights[k] !== fitted.heights[k]) changed.push(k);
  expect(changed.filter((k) => !mrazovka.includes(k) && !malovanka.includes(k))).toEqual([]);
  for (const k of mrazovka) {
    expect(raw.heights[k] - fitted.heights[k]).toBeGreaterThan(0);
    expect(raw.heights[k] - fitted.heights[k]).toBeLessThan(3);
  }
  const once = fitted.heights.slice();
  fitRingUnderpass(fitted);
  deepStrictEqual(fitted.heights, once);
});

it('mimo zářezy a podjezd zůstává zem přesně podle terrain.bin', () => {
  for (const p of RING_PORTALS) for (let x = p.x - 60; x <= p.x + 60; x += 1.5) for (let z = p.z - 60; z <= p.z + 60; z += 1.5) {
    if (floor(x, z) !== undefined || bridges.deckAt(x, z) !== null) continue;
    expect(Math.abs(ground(x, z) - sampleHeight(fitted, x, z)), `(${x.toFixed(1)}, ${z.toFixed(1)})`).toBeLessThan(0.01);
  }
});

/** Volná výška pod kreslenou deskou v mainu 6657aace4 (deska 1,4 m): [cesta, x, z, m]. */
const UNDER_MAIN = [
  [386293949, -1677, 1800.7, 1.66], [386293949, -1672, 1801.5, 2.02], [386293949, -1667.1, 1802.4, 2.21], [386293949, -1662.2, 1803.2, 3.07],
  [386293949, -1657.3, 1804.1, 3.09], [386293949, -1652.3, 1805, 3.38], [386293950, -1649.3, 1805.5, 3.6], [386293950, -1648.3, 1800.6, 4.34],
  [386293950, -1647.2, 1795.7, 4.21], [386293950, -1646.2, 1790.8, 3.92], [386293950, -1645.1, 1785.9, 3.29],
  [148597347, -1626.8, 1790.9, 2.01], [148597347, -1627.5, 1795.8, 2.43], [148597347, -1628.2, 1800.8, 2.87], [148597347, -1628.9, 1805.7, 3.12],
  [148597347, -1630.3, 1809.7, 3.34], [148597347, -1635.2, 1808.6, 3.08], [148597347, -1640, 1807.6, 2.91], [148597347, -1644.9, 1806.5, 2.29],
] as const;
/** Volná výška pod deskou; chodník podchází most do trouby 863, ulice mosty do trouby 792. */
const under = (way: number, x: number, z: number) => {
  const deck = bridges.deckAt(x, z);
  return deck === null ? null : deck - height(x, z) - ringDeckSlab(way === 148597347 ? 4700780 : 1331094278)!;
};

it('pod mosty k Mrázovce není nikde níž než v mainu', () => {
  for (const [way, x, z, before] of UNDER_MAIN) expect(under(way, x, z), `OSM ${way} (${x}, ${z})`).toBeGreaterThanOrEqual(before);
});

it.each([
  // k povrchu mostu má ulice jen u sjezdu 4,1 m; skutečnost podle IPR a DMR je v docs/visuals/podjezdy-mrazovka.md
  [386293949, 3.5, 4], [148597347, 2.5, 3.5],
])('pod mosty k Mrázovce projde cesta %i', (way, least, surface) => {
  let checked = 0;
  for (const e of graph.edgesNear(-1650, 1805, 45, (k) => osm(k) === way)) for (let s = 0; s <= d.edges.len[e]; s += 0.5) {
    const p = graph.pointAt(e, s), free = p.z < 1795 ? null : under(way, p.x, p.z);
    if (free === null) continue;
    checked++;
    const where = `OSM ${way} (${p.x.toFixed(1)}, ${p.z.toFixed(1)})`;
    expect(free, where).toBeGreaterThan(least);
    expect(bridges.deckAt(p.x, p.z)! - height(p.x, p.z), where).toBeGreaterThan(surface);
  }
  expect(checked).toBeGreaterThan(20);
});

it('výřez terénu u zúženého zářezu počítá s posunem osy', () => {
  // zářez podél osy z, poloměr 4 m, posunutý o 0,4 m k +x (strana dz, −dx)
  const t = new Terrain(load(), world.bbox, new RiverMask(world.water, readRiver(), world.bbox), 1), cut = [0, 0, 0, 20, 4, 0, 0, 0, 0, 99, 20, 0.4];
  (t as unknown as { portalCuts: number[][] }).portalCuts = [cut];
  expect([-4.2, -3.5, 4.2, 4.5].map((x) => t.isPortalCut(x, 10))).toEqual([false, true, true, false]);
  expect(portalClipGlsl([cut], 'p', 'y')).toContain('p.x>-4.40 && p.x<4.40');
});

it('sjezd vedle Mrázovky má v zářezu rovnou podlahu po celé šířce a zeď až k terénu na konci i po vnější straně', () => {
  const [ax, az, bx, bz, r] = RING_RAMP_CUTS[0];
  for (const u of [-1.5, 0, 1.5]) for (let z = 1816; z < bz; z += 0.25) {
    const y = bridges.deckAt(ax + u, z) ?? floor(ax + u, z) ?? rampFloorAt(ax + u, z, height(ax + u, z)) ?? height(ax + u, z);
    expect(Math.abs(y - 17.95), `${ax + u}, ${z}: ${y}`).toBeLessThan(0.35);
  }
  // pod mostem je terén níž než rampa, tam platí terén
  expect(rampFloorAt(ax, az + 1, 14)).toBeUndefined();
  const tube = bores.find((b) => b.id === 792303863)!, pos = tunnelMesh([tube], height).geometry.getAttribute('position');
  const side = (x: number, z: number) => Math.min(...tube.axis.slice(1).map((q, i) => {
    const o = tube.axis[i], dx = q.x - o.x, dz = q.z - o.z, t = Math.max(0, Math.min(1, ((x - o.x) * dx + (z - o.z) * dz) / (dx * dx + dz * dz || 1)));
    return Math.hypot(x - o.x - dx * t, z - o.z - dz * t);
  }));
  // koncová zeď: od vnějšího okraje rampy k boku trouby, ne přes její krajní pruh
  const wall = Array.from({ length: pos.count }, (_, i) => [pos.getX(i), pos.getY(i), pos.getZ(i)]).filter(([x, , z]) => Math.abs(z - bz) < 0.02 && Math.abs(x - bx) <= r + 0.02);
  const outer = Math.min(...wall.map(([x]) => x)), inner = Math.max(...wall.map(([x]) => x));
  expect(outer).toBeCloseTo(bx - r, 1);
  expect(side(inner, bz)).toBeGreaterThan(tube.halfWidth - 0.3);
  // v rozšíření pro sjezd zeď přes vozovku nesahá
  expect(side(inner, bz)).toBeLessThan(tube.halfWidth + tube.flares[0]!.width);
  for (const x of new Set(wall.map(([x]) => x))) expect(Math.max(...wall.filter((w) => w[0] === x).map(([, y]) => y))).toBeGreaterThanOrEqual(height(x, bz));
});

it.each([[352949841, 9], [366668410, 9], [370270398, 9], [58745740, 5]])('pod mosty na Malovance zbývá nad celou vozovkou %i nejméně 4,2 m', (way, metres) => {
  const checked = new Set<number>();
  for (const e of graph.edgesNear(-2878, 0, 75, (k) => osm(k) === way)) for (let s = 0, w = d.ways.w[d.edges.way[e]]; s <= d.edges.len[e]; s += 0.5) {
    const p = graph.pointAt(e, s);
    for (const u of [1 - w / 2, 0, w / 2 - 1]) {
      const x = p.x - Math.cos(p.h) * u, z = p.z + Math.sin(p.h) * u, deck = bridges.deckAt(x, z);
      if (deck === null) continue;
      checked.add(Math.round(s));
      expect(deck - ringDeckSlab(52069165)! - height(x, z), `(${x.toFixed(1)}, ${z.toFixed(1)})`).toBeGreaterThan(4.2);
    }
  }
  expect(checked.size).toBeGreaterThan(metres);
});

it('chodník mezi mosty na Malovance vede po lávce, schody z lávky končí na chodníku', () => {
  let last = NaN;
  for (const [x, z] of [[-2844.9, 11.2], [-2845, 14], [-2845.1, 17.5]]) {
    const y = bridges.deckAt(x, z)!;
    expect(y).toBeGreaterThan(94);
    if (Number.isFinite(last)) expect(Math.abs(y - last)).toBeLessThan(0.8); // body jsou 3 m od sebe
    last = y;
  }
  expect(bridges.deckAt(-2861, 3.2)!).toBeGreaterThan(92.5);
  expect(Math.abs(bridges.deckAt(-2865.3, -8.1)! - bridges.deckAt(-2867.5, -9.2)!)).toBeLessThan(0.5);
});

it('mosty k Mrázovce končí na opěře až k zemi a mezi rampami není volná hrana zdi ani vjezd na svahu', () => {
  const pos = tunnelMesh(bores.filter((b) => [792303863, 863265332].includes(b.id)), height).geometry.getAttribute('position');
  const points = Array.from({ length: pos.count }, (_, i) => [pos.getX(i), pos.getY(i), pos.getZ(i)]);
  for (const id of [792303863, 863265332]) {
    const bore = bores.find((b) => b.id === id)!, p = RING_PORTALS.find((q) => q.tube === id && q.cover !== undefined)!, q = bore.axis.at(p.end ? -1 : 0)!;
    // příčná zeď leží kolmo na osu, aby v rohu navázala na boční zdi bez štěrbiny
    const o = bore.axis.at(p.end ? -2 : 1)!, dx = q.x - o.x, dz = q.z - o.z, l = Math.hypot(dx, dz), w = bore.halfWidth - 0.25;
    for (let i = -4; i <= 4; i++) {
      const x = q.x + dz / l * w * i / 4, z = q.z - dx / l * w * i / 4, ys = points.filter((v) => Math.hypot(v[0] - x, v[2] - z) < 0.05).map((v) => v[1]);
      expect(Math.min(...ys), `${id} ${i}`).toBeLessThan(height(x, z));
      expect(Math.max(...ys), `${id} ${i}`).toBeGreaterThan(q.y - 0.2);
    }
  }
  const tile = decodeTile(unpackWorldSync(readFileSync('public/data/world/t_-4_3.bin'))), drive = tile.roads.find((r: { id: number }) => r.id === 386304552)!;
  expect(drive.p.length).toBe(4);
  const length = () => Math.hypot(drive.p[2] - drive.p[0], drive.p[3] - drive.p[1]);
  expect(length()).toBeGreaterThan(12);
  fitRingTile(tile); fitRingTile(tile);
  expect(length()).toBeCloseTo(3, 2);
});

it('metry k ústí ve směru pohledu klesnou u ústí plynule k nule, v zářezu a venku jsou nula', () => {
  const bore = bores.find((b) => b.id === 4700781)!, total = bore.axis.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - bore.axis[i].x, p.z - bore.axis[i].z), 0);
  const at = (s: number) => { let i = 1; for (; i < bore.axis.length - 1; i++) { const l = Math.hypot(bore.axis[i].x - bore.axis[i - 1].x, bore.axis[i].z - bore.axis[i - 1].z); if (s <= l) break; s -= l; }
    const a = bore.axis[i - 1], b = bore.axis[i], l = Math.hypot(b.x - a.x, b.z - a.z), dx = (b.x - a.x) / l, dz = (b.z - a.z) / l; return { x: a.x + dx * s, y: a.y + (b.y - a.y) * s / l + 1.6, z: a.z + dz * s, dx, dz }; };
  const [from, to] = bore.portalInsets;
  const ahead = (s: number, way: number) => { const p = at(s); return bore.ahead(p.x, p.y, p.z, p.dx * way, p.dz * way); };
  expect(ahead(from - 1, 1)).toBe(0);
  expect(ahead(from + 0.5, -1)).toBeCloseTo(0.5, 1);
  expect(ahead(from + 60, -1)).toBeCloseTo(60, 0);
  expect(ahead(from + 60, 1)).toBeCloseTo(total - from - to - 60, 0);
  const p = at(from + 60);
  expect(bore.ahead(p.x, p.y + 12, p.z, p.dx, p.dz)).toBe(0);
});

it('příčný sklon pruhů na Malovance není horší než na neupraveném terénu a schody u konců mostů nerostou', () => {
  const under = [352949841, 366668410, 370270398, 58745740];
  /** největší příčný sklon (stupně, střed pruhu ±0,9 m) a nejvyšší schod v ose (m) každé cesty */
  const measure = (land: Terrain, over: Bridges) => {
    const tilt = new Map<number, number>(), step = new Map<number, number>();
    for (const e of graph.edgesNear(-2875, -5, 70, (k) => !d.tunnels!.has(k))) {
      const id = osm(e), road = /trunk|primary|secondary|residential/.test(graph.className(e));
      let last = NaN;
      for (let s = 0; s <= d.edges.len[e]; s += 0.5) {
        const p = graph.pointAt(e, s);
        if (road) for (const c of laneCentres(e)) {
          const at = [-0.9, 0.9].map((o) => [p.x - Math.cos(p.h) * (c + o), p.z + Math.sin(p.h) * (c + o)] as const);
          if (!under.includes(id) && at.some(([x, z]) => over.deckAt(x, z) !== null)) continue;
          tilt.set(id, Math.max(tilt.get(id) ?? 0, Math.atan(Math.abs(land.heightAt(...at[0]) - land.heightAt(...at[1])) / 1.8) * 180 / Math.PI));
        }
        if (under.includes(id)) continue;
        const y = over.deckAt(p.x, p.z) ?? land.heightAt(p.x, p.z);
        if (Number.isFinite(last)) step.set(id, Math.max(step.get(id) ?? 0, Math.abs(y - last)));
        last = y;
      }
    }
    return { tilt, step };
  };
  const before = measure(mainTerrain, mainBridges), after = measure(terrain, bridges);
  expect(after.tilt.size).toBeGreaterThan(10);
  for (const [id, t] of after.tilt) expect(t, `OSM ${id}: příčný sklon`).toBeLessThanOrEqual(Math.max(10.5, before.tilt.get(id)! + 0.05));
  // 902678824 a 566457575 vedou z lávky výtahem ve věžičce na zastávku: první je krátká spojka, druhá celá leží uvnitř domu
  for (const [id, h] of after.step) if (id !== 902678824 && id !== 566457575) expect(h, `OSM ${id}: schod`).toBeLessThanOrEqual(Math.max(0.5, before.step.get(id)! + 0.05));
});

it('cesty na deskách u Malovanky vedou po desce, ne po terénu pod ní', () => {
  let slab = 0, off = 0;
  for (const tz of [-1, 0]) {
    const file = `public/data/world/t_-6_${tz}.bin`, before = decodeTile(unpackWorldSync(readFileSync(file))), tile = decodeTile(unpackWorldSync(readFileSync(file)));
    fitRingTile(tile);
    const count = tile.roads.length;
    fitRingTile(tile);
    expect(tile.roads.length).toBe(count);
    const length = (roads: typeof tile.roads) => roads.reduce((sum, r) => { for (let i = 2; i < r.p.length; i += 2) sum += Math.hypot(r.p[i] - r.p[i - 2], r.p[i + 1] - r.p[i - 1]); return sum; }, 0);
    expect(length(tile.roads)).toBeCloseTo(length(before.roads), 1);
    const old = new Set(before.roads.filter((r) => r.bridge).map((r) => r.id));
    for (const r of tile.roads) for (let i = 2; i < r.p.length; i += 2) {
      const x = (r.p[i] + r.p[i - 2]) / 2, z = (r.p[i + 1] + r.p[i - 1]) / 2;
      if (r.bridge && !old.has(r.id)) {
        slab++;
        expect(bridges.deckAt(x, z), `OSM ${r.id} u ${x.toFixed(1)}, ${z.toFixed(1)}`).not.toBeNull();
      } else if (!r.bridge && !r.tunnel && onMalovankaSlab(x, z)) off++;
    }
  }
  expect(slab).toBeGreaterThan(20);
  // Pod deskami dál vedou jen pruhy a chodníky samotného okruhu.
  expect(off).toBeLessThan(20);
});

it('deska ulice Na Malovance končí v úrovni země a zábradlí nestojí přes ulici', () => {
  // vozovka 6,5 m široká na konci desky u z = 40
  for (const x of [-2848, -2845, -2842]) expect(Math.abs(bridges.deckAt(x, 39.5)! - height(x, 40.5)), `x ${x}`).toBeLessThan(0.3);
  const axis = [[-2832.1, 8.8], [-2840.6, 18.1], [-2843.3, 25.2], [-2844.6, 33.7], [-2845.1, 40]];
  const side = (ax: number, az: number, bx: number, bz: number, x: number, z: number) => (bx - ax) * (z - az) - (bz - az) * (x - ax);
  for (const r of bridges.parapets) for (let i = 1; i < axis.length; i++) {
    const [[ax, az], [bx, bz]] = [axis[i - 1], axis[i]];
    const crosses = side(ax, az, bx, bz, r.ax, r.az) * side(ax, az, bx, bz, r.bx, r.bz) < 0 && side(r.ax, r.az, r.bx, r.bz, ax, az) * side(r.ax, r.az, r.bx, r.bz, bx, bz) < 0;
    expect(crosses, `zábradlí ${r.ax.toFixed(1)}, ${r.az.toFixed(1)}`).toBe(false);
  }
});

it('ulice Na Malovance s chodníky a plošina u výtahu jsou souvislé plochy bez schodů', () => {
  for (const plate of MALOVANKA_PLATES) {
    const grid = plateGrid(plate, height), rows = plate.rows;
    // okraj na terénu navazuje na zem, vnitřek nikde neleží pod terénem
    for (const row of grid) for (const [x, y, z] of row) expect(y - height(x, z)).toBeGreaterThan(0.02);
    for (let z = rows[0][0] + 0.2; z < rows[rows.length - 1][0] - 0.2; z += 0.4) {
      let last: number | null = null;
      for (let x = -2870; x < -2826; x += 0.25) {
        const i = rows.findIndex((r) => r[0] > z), [a, b] = [rows[i - 1], rows[i]], v = (z - a[0]) / (b[0] - a[0]);
        if (x < a[1] + (b[1] - a[1]) * v + 0.1 || x > a[3] + (b[3] - a[3]) * v - 0.1) { last = null; continue; }
        // jako chodec na ploše: u výtahu vede nad ní ještě lávka
        const y = bridges.deckAt(x, z, plateSurface(height)(x, z) + 1.2)!;
        if (last !== null) expect(Math.abs(y - last), `${x}, ${z.toFixed(1)}`).toBeLessThan(0.12);
        last = y;
      }
    }
    expect(plateOutline(grid)[0]).toEqual(plateOutline(grid).at(-1));
  }
  // napojení: most Parléřovy, lávky a schody
  for (const [ax, az, bx, bz] of [[-2846.2, 7.8, -2845.2, 7.8], [-2846.2, 12, -2845.2, 12], [-2850.7, 22.1, -2849.2, 22.1], [-2852.2, 28.3, -2851.2, 28.3], [-2866.7, -5, -2866.7, -5.8], [-2868.3, -9, -2867.3, -9]])
    expect(Math.abs(bridges.deckAt(ax, az)! - bridges.deckAt(bx, bz)!), `${ax}, ${az}`).toBeLessThan(0.25);
});

it('lampy na ploše u Malovanky stojí na chodníku, ne ve vozovce', () => {
  const tile = decodeTile(unpackWorldSync(readFileSync('public/data/world/t_-6_0.bin')));
  fitRingTile(tile);
  const lamps = layoutLamps(tile.roads, tile.areas).filter((l) => onMalovankaPlate(l.x, l.z));
  expect(lamps.length).toBeGreaterThan(0);
  for (const l of lamps) for (const { axes } of MALOVANKA_PLATES) for (const p of axes) for (let i = 2; i < p.length; i += 2) {
    const dx = p[i] - p[i - 2], dz = p[i + 1] - p[i - 1], t = Math.max(0, Math.min(1, ((l.x - p[i - 2]) * dx + (l.z - p[i - 1]) * dz) / (dx * dx + dz * dz)));
    expect(Math.hypot(l.x - p[i - 2] - dx * t, l.z - p[i - 1] - dz * t), `${l.x}, ${l.z}`).toBeGreaterThan(3.45);
  }
});

describe('silniční síť na Malovance', () => {
  let index: RoadIndex;
  const geometry: ReturnType<RoadIndex['build']> = [];
  beforeAll(() => { index = new RoadIndex(readRoads()); }, 5000);
  for (const tz of [-1, 0]) beforeAll(() => {
    const tile = decodeTile(unpackWorldSync(readFileSync(`public/data/world/t_-6_${tz}.bin`)));
    fitRingTile(tile);
    geometry.push(...index.build(tile, fitted));
  }, 5000);

  it('ulice na ploše u Malovanky má povrch a obrubníky ze silniční sítě ve výšce plochy, přechody bez značení zebru nemají', () => {
    const area = new Map<number, number>(), step = new Map<number, number[]>(), surface = plateSurface(height);
    for (const g of geometry) for (let t = 0; g && t < g.index.length; t += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => { const i = g.index[t + k]; return [g.position[i * 3], g.position[i * 3 + 1], g.position[i * 3 + 2]]; });
      const x = (a[0] + b[0] + c[0]) / 3, y = (a[1] + b[1] + c[1]) / 3, z = (a[2] + b[2] + c[2]) / 3;
      const deck = onMalovankaPlate(x, z) ? surface(x, z) : null;
      if (deck === null || y < deck - 2) continue; // okruh a rampy pod plochou
      const kind = (g.road[g.index[t] * 4 + 3] + 0.5) >> 8, flat = ((b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2])) / 2;
      if (kind !== KIND.curb) expect(flat, `${x}, ${z}: líc nahoru`).toBeGreaterThan(-1e-3);
      area.set(kind, (area.get(kind) ?? 0) + Math.abs(flat));
      if (!step.has(kind)) step.set(kind, []);
      step.get(kind)!.push(y - deck);
    }
    const range = (k: number) => [Math.min(...step.get(k)!), Math.max(...step.get(k)!)];
    expect(area.get(KIND.footway)).toBeGreaterThan(400);
    expect(area.get(KIND.carriage)).toBeGreaterThan(250);
    // oba přechody na desce jsou podle OSM bez značení (na cestě nebo na uzlu crossing=unmarked) a na ortofotu ČÚZK zebra není
    expect(area.has(KIND.zebra)).toBe(false);
    expect(step.has(KIND.curb)).toBe(true);
    // vozovka nikde neklesne pod dlažbu a nevznáší se nad ní
    expect(range(KIND.carriage)[0]).toBeGreaterThan(0.02);
    expect(range(KIND.carriage)[1]).toBeLessThan(0.1);
  });
});

it('zábradlí na ploše u Malovanky tvoří průběžné linie, konce se potkávají v jednom bodě', () => {
  const near = bridges.parapets.filter((r) => onMalovankaPlate(r.ax, r.az) || onMalovankaPlate(r.bx, r.bz));
  expect(near.length).toBeGreaterThan(10);
  const ends = bridges.parapets.flatMap((r, i) => [[r.ax, r.az, i], [r.bx, r.bz, i]]);
  const loose = near.flatMap((r) => { const i = bridges.parapets.indexOf(r); return [[r.ax, r.az], [r.bx, r.bz]].filter(([x, z]) => {
    const d = Math.min(...ends.filter((e) => e[2] !== i).map((e) => Math.hypot(e[0] - x, e[1] - z)));
    return d > 0.02 && d < 0.5;
  }); });
  expect(loose.length).toBe(0);
});

it('vozovky před Malovankou jsou příčně téměř rovné', () => {
  // [x osy, nejvyšší rozdíl na 14 m]; podle DMR 5G jsou rovné
  for (const [x, max] of [[-2889, 0.8], [-2877.5, 0.5]]) for (let z = 40; z <= 80; z += 2) {
    const h = [-7, -3.5, 0, 3.5, 7].map((d) => sampleHeight(fitted, x + d, z));
    expect(Math.max(...h) - Math.min(...h), `${x}, ${z}`).toBeLessThan(max);
  }
});

it('lampy na mostech Malovanky stojí na chodníku mostovky, ne ve vozovce', () => {
  let count = 0;
  for (const tz of [-1, 0]) {
    const tile = decodeTile(unpackWorldSync(readFileSync(`public/data/world/t_-6_${tz}.bin`)));
    fitRingTile(tile);
    const roads = tile.roads.filter((r) => r.bridge && r.w >= 6 && isMalovankaDeck(r.id));
    for (const l of layoutLamps(tile.roads, tile.areas)) for (const { p, w } of l.bridge ? roads : []) for (let i = 2; i < p.length; i += 2) {
      const dx = p[i] - p[i - 2], dz = p[i + 1] - p[i - 1], t = ((l.x - p[i - 2]) * dx + (l.z - p[i - 1]) * dz) / (dx * dx + dz * dz);
      if (t < 0 || t > 1) continue;
      const off = Math.hypot(l.x - p[i - 2] - dx * t, l.z - p[i - 1] - dz * t);
      if (off > w / 2 + 2) continue;
      expect(off - w / 2, `${l.x}, ${l.z}`).toBeGreaterThan(0.3);
      count++;
    }
  }
  expect(count).toBeGreaterThan(2);
});

it('středisko Malovanka stojí ve svahu nad troubou, nevisí nad zářezem', () => {
  const tile = decodeTile(unpackWorldSync(readFileSync('public/data/world/t_-6_0.bin')));
  fitRingTile(tile);
  const b = tile.buildings.find(({ id }) => id === MALOVANKA_BUILDING)!, ys: number[] = [];
  for (let i = 0; i < b.p.length; i += 2) {
    const j = (i + 2) % b.p.length, n = Math.ceil(Math.hypot(b.p[j] - b.p[i], b.p[j + 1] - b.p[i + 1]));
    for (let k = 0; k < n; k++) {
      const x = b.p[i] + (b.p[j] - b.p[i]) * k / n, z = b.p[i + 1] + (b.p[j + 1] - b.p[i + 1]) * k / n;
      ys.push(height(x, z));
      expect(floor(x, z) !== undefined && roof(x, z) === undefined, `obrys nad otevřeným zářezem ${x},${z}`).toBe(false);
    }
  }
  const corners = Array.from({ length: b.p.length / 2 }, (_, i) => height(b.p[i * 2], b.p[i * 2 + 1]));
  expect(b.minH ?? 0).toBe(0);
  // stěna domu bez minH začíná 3 m pod nejnižším rohem
  expect(Math.min(...ys)).toBeGreaterThan(Math.min(...corners) - 3);
  expect(Math.max(...corners) + b.h - Math.max(...ys)).toBeLessThan(5);
  // trouby jsou v datech vedené jako průchody domem, stěny domu ale vyřezávat nesmějí
  const crossing = world.passages.filter((r) => [4700781, 366668408].includes(r.id));
  expect(crossing).toHaveLength(2);
  expect(crossing.every((r) => isRingTube(r.id))).toBe(true);
});

it('na Malovance uvolní lampa lávku, pokud má bezpečné místo vedle vozovky', () => {
  const tile = decodeTile(unpackWorldSync(readFileSync('public/data/world/t_-6_0.bin')));
  fitRingTile(tile);
  const lamps = layoutLamps(tile.roads, tile.areas);
  const path = new Polyline(Array.from(tile.roads.find(r => r.id === 1416949441)!.p));
  const nearby = lamps.filter(l => Math.hypot(l.x + 2833.5, l.z - 16) < 4.2);
  expect(nearby).toHaveLength(1);
  expect(path.project(nearby[0].x, nearby[0].z).d).toBeGreaterThan(2);
  expect(lamps).toContainEqual(expect.objectContaining({ x: -2838.6, z: 4.5 }));
});

it('z plochy u výtahu se nedá spadnout: krytý chodník pod lávkou má podlahu až po zábradlí', () => {
  for (const x of [-2864.35, -2863.5, -2862.5, -2861.5, -2860.9]) for (let z = -5.5; z <= 1.2; z += 0.3)
    expect(bridges.deckAt(x, z, 91.3), `${x}, ${z.toFixed(1)}`).toBeCloseTo(90.08, 1);
  expect(bridges.parapets.some((r) => Math.abs(r.az - 1.3) < 0.2 && Math.abs(r.bz - 1.3) < 0.2 && r.ax > -2865 && r.ax < -2859)).toBe(true);
});
