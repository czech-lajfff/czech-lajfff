import { describe, expect, it, vi } from 'vitest';
import { Player } from '../../src/player/Player';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { EDGE } from '../../src/data/roadCodec.mjs';
import { unpackRoadsSync } from '../../src/data/roadPack.mjs';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { portalCuts, smoothTunnelAxis, tunnelMesh } from '../../src/roads/tunnelMesh';
import { profileHeight } from '../../src/data/tunnelProfile.mjs';
import { Bore, portalRoofAt, tunnelFloor } from '../../src/roads/tunnels';
import { buildFarPieces } from '../../src/roads/nightTrafficLogic';
import { readRoads } from '../../tools/lib/road-files.mjs';

const osm = JSON.parse(readFileSync('tests/fixtures/tunnels/letna.json', 'utf8'));
function candidate(elements = osm.elements, model = true) {
  const dir = mkdtempSync(path.join(tmpdir(), 'letna-graf-'));
  try {
    const file = path.join(dir, 'osm.json');
    writeFileSync(file, JSON.stringify({ elements }));
    // Synchronní podproces blokuje worker; samotný timeout Vitestu ho nezastaví.
    execFileSync(process.execPath, [
      'tools/build-roads.mjs',
      ...(model ? ['--letna-model'] : []),
      '--osm=' + file,
      '--out=' + dir,
    ], { timeout: 10_000, killSignal: 'SIGKILL' });
    return readRoads(path.join(dir, 'roads.bin'));
  } finally {
    rmSync(dir, { recursive: true });
  }
}

// Testovací výřez zůstává malý; distribuční graf ověřuje samostatný test níže.
let preview: ReturnType<typeof candidate> | undefined;
const modelGraph = () => (preview ??= candidate());

describe('Letenský tunel – sestavení grafu z OSM', () => {
  it('drží model Letné mimo produkci a zachovává vydané tunelové trouby', () => {
    expect(candidate(undefined, false).tunnels).toBeUndefined();
  });
  it('ve výchozím distribučním grafu je v4 tunel s původním zákonným limitem', () => {
    const bytes = unpackRoadsSync(readFileSync('public/data/roads.bin')),
      d = readRoads(),
      version = bytes[4] | (bytes[5] << 8),
      matches = [...d.ways.id].flatMap((id, i) => id === 28273612 ? [i] : []);
    expect(version).toBe(4);
    expect(new Set([...d.tunnels!.values()].map((span) => span.tube))).toEqual(new Set([
      28273612, 4700781, 8111350, 792303863, 863265332,
    ]));
    expect(matches).toHaveLength(1);
    expect(d.ways.limit[matches[0]]).toBe(50);
    expect(d.ways.speed[matches[0]]).toBe(50);
  });
  it('podzemní hranu zpřístupní autům oběma směry, nikoli pěšky či na kole', () => {
    const d = modelGraph(),
      g = new RoadGraph(d);
    const [[e, t]] = [...d.tunnels!];
    expect(d.edges.flags[e]).toBe(EDGE.CAR_F | EDGE.CAR_B);
    expect(d.ways.speed[d.edges.way[e]]).toBe(50);
    expect(d.ways.lanes[d.edges.way[e]]).toBe(2);
    expect(t.s0).toBe(0);
    expect(t.s1).toBe(426);
    expect(t.g0).toBeCloseTo(-0.08);
    expect(t.g1).toBeCloseTo(-0.08);
    expect(tunnelFloor(d, e, true, 0)).toBeCloseTo(41.8, 1);
    expect(tunnelFloor(d, e, false, 0)).toBeCloseTo(17.2, 1);
    expect(tunnelFloor(d, e, true, 100)).toBeCloseTo(tunnelFloor(d, e, false, d.edges.len[e] - 100)!);
    const mid = g.pointAt(e, 200);
    expect(g.nearest(mid.x, mid.z, 'car', 10)).toBeNull();
    expect(g.nearest(mid.x, mid.z, 'car', 10, undefined, t.tube)?.edge).toBe(e);
    const before = g.nearest(76, -1220, 'car', 50)!,
      after = g.nearest(380, -891, 'car', 50)!;
    expect(g.route(before, after, 'car')?.steps.map((s) => s.edge)).toContain(e);
    expect(buildFarPieces(d).n).toBe(
      buildFarPieces({ ...d, edges: { ...d.edges, flags: d.edges.flags.map((f, i) => (i === e ? 0 : f)) } }).n
    );
  });
  it('na kandidátní ose otevírá jen rovinu ústí a drží stěny ve správném patře', () => {
    const d = modelGraph(),
      g = new RoadGraph(d);
    const [[e, t]] = d.tunnels!,
      bore = new Bore(t.tube, g),
      a = g.pointAt(e, 0);
    const dx = Math.sin(a.h),
      dz = Math.cos(a.h),
      p = { x: a.x - dx, z: a.z - dz, y: t.y0 };
    expect(bore.enters(p, a.x + dx, a.z + dz, 1)).toBe(true);
    expect(bore.enters({ ...p, y: p.y + 9 }, a.x + dx, a.z + dz, 1)).toBe(false);
    expect(bore.contact(p.x, p.z, 1)).toBeNull();
    const m = g.pointAt(e, 185),
      contact = bore.contact(m.x + 12 * Math.cos(m.h), m.z - 12 * Math.sin(m.h), 1)!;
    const roof = portalRoofAt([bore]);
    expect(roof(m.x, m.z)).toBeCloseTo(tunnelFloor(d, e, true, 185)! + 5, 1);
    expect(roof(p.x, p.z)).toBeUndefined();
    expect(roof(m.x + 12 * Math.cos(m.h), m.z - 12 * Math.sin(m.h))).toBeUndefined();
    expect(contact.hit).toBe(true);
    expect(Math.hypot(contact.x - m.x, contact.z - m.z)).toBeCloseTo(bore.halfWidth - 1, 1);
    const mesh = tunnelMesh(bore);
    expect(mesh.geometry.groups).toHaveLength(0);
    expect(mesh.geometry.index!.count / 3).toBeLessThan(8000);
    expect(portalCuts(bore, () => 100)).toHaveLength(2);
    const r = g.routeXZ(m.x, m.z, a.x - dx * 12, a.z - dz * 12, 'car', 60, bore.id)!;
    expect(r.underground?.get(0)?.s0).toBeCloseTo(185, 1);
    expect((profileHeight(t, t.s0 + 0.001) - t.y0) / 0.001).toBeCloseTo(t.g0, 2);
    expect((t.y1 - profileHeight(t, t.s1 - 0.001)) / 0.001).toBeCloseTo(t.g1, 2);
  });

  it('zjemní oblouk střední čáry a zářez ukončí u skutečného nadloží', () => {
    const axis = [
      { x: 0, z: 0, y: 0 }, { x: 10, z: 0, y: 0 },
      { x: 10, z: 10, y: 0 }, { x: 20, z: 10, y: 0 },
    ];
    const smooth = smoothTunnelAxis(axis);
    expect(smooth[0]).toEqual(axis[0]);
    expect(smooth.at(-1)).toEqual(axis.at(-1));
    let sharpest = 0;
    for (let i = 2; i < smooth.length; i++) {
      const a = smooth[i - 1].x - smooth[i - 2].x, b = smooth[i - 1].z - smooth[i - 2].z;
      const c = smooth[i].x - smooth[i - 1].x, d = smooth[i].z - smooth[i - 1].z;
      const angle = Math.acos(Math.max(-1, Math.min(1, (a * c + b * d) / (Math.hypot(a, b) * Math.hypot(c, d))))) * 180 / Math.PI;
      sharpest = Math.max(sharpest, angle);
    }
    expect(sharpest).toBeLessThan(60);

    const bore = { id: 99, halfWidth: 2, axis } as unknown as Bore;
    const cuts = portalCuts(bore, (x) => x < 20 ? 5 : 5.5);
    const cutAt = (x: number) => cuts.some(([ax, az, bx, bz, radius]) => {
      const dx = bx - ax, dz = bz - az, length = Math.hypot(dx, dz);
      const px = x - ax, pz = -az, s = (px * dx + pz * dz) / length;
      return s >= 0 && s <= length && Math.abs((px * dz - pz * dx) / length) < radius;
    });
    expect(cutAt(10)).toBe(true);
    expect(cutAt(22)).toBe(false);
    expect(cutAt(40)).toBe(false);
  });

  it('nesváže křížení se shodným x,z a jiným ID uzlu; zákaz obslužné spojky nepřepíše', () => {
    const w = osm.elements[0],
      xy = w.geometry[5];
    const over = {
      type: 'way',
      id: 88000000,
      tags: { highway: 'secondary' },
      nodes: [8801, 8802],
      geometry: [xy, { lat: xy.lat + 0.001, lon: xy.lon }],
    };
    const service = { ...w, id: 88000001, tags: { ...w.tags, access: 'private', highway: 'service' } };
    const d = candidate([...osm.elements, over, service]);
    expect([...d.ways.id]).not.toContain(service.id);
    expect(d.tunnels!.size).toBe(1);
    const [e] = d.tunnels!.keys(),
      other = d.edges.way.findIndex((i) => d.ways.id[i] === over.id);
    const pos = (edge: number) => ({ edge, s: 1, x: 0, z: 0, dist: 0 });
    expect(new RoadGraph(d).route(pos(e), pos(other), 'car')).toBeNull();
  });
});

it('po návratu do tunelu skáče pod jeho stropem a po přesunu ven opět používá povrch', () => {
  const d = modelGraph(), graph = new RoadGraph(d);
  const [[edge, span]] = d.tunnels!;
  const bore = new Bore(span.tube, graph);
  const { x, z } = graph.pointAt(edge, 185);
  const { y, ceiling } = bore.contact(x, z, .35)!;
  const surface = y + 14;
  const collision = {
    groundAt: (_x: number, _z: number, _hint: number, _out: unknown, layer?: Bore) =>
      ({ y: layer === bore ? y : surface, water: false }),
    resolve: () => ({ x, z, hit: false }),
    climbTarget: vi.fn(() => null),
    gripSegmentsNear: vi.fn(() => []),
    limitAscent: vi.fn(() => surface + .05),
  };
  const input = { axis: () => 0, isDown: (key: string) => key === 'Space', pressed: () => true };
  const player = new Player(input as never, collision as never);
  player.spawn(x, z, 0, y, bore);
  expect(player.pos.y).toBeCloseTo(y + .05);
  player.update(1 / 60, 0);
  expect(player.pos.y).toBeGreaterThan(y + .05);
  expect(collision.climbTarget).not.toHaveBeenCalled();
  expect(collision.limitAscent).not.toHaveBeenCalled();
  player.pos.y = ceiling - 1.81;
  player.update(1 / 60, 0);
  expect(player.pos.y).toBeCloseTo(ceiling - 1.8);
  expect(player.vel.y).toBe(0);
  expect(collision.gripSegmentsNear).not.toHaveBeenCalled();
  player.spawn(x, z);
  expect(player.bore).toBeUndefined();
  expect(player.moveState).toBe('idle');
  player.update(1 / 60, 0);
  expect(collision.limitAscent).toHaveBeenCalledOnce();
  expect(player.pos.y).toBeCloseTo(surface + .05);
});

describe('Hlavní trouby městského okruhu', () => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'okruh-test-')), 'mesto.bin');
  const d = (() => {
    try {
      execFileSync(process.execPath, ['tools/preview-okruh.mjs', file]);
      return readRoads(file);
    } finally {
      rmSync(path.dirname(file), { recursive: true });
    }
  })();
  const graph = new RoadGraph(d);
  it('sloučí oba směry v původním rozpočtu a koruny nesou sníh', () => {
    for (const [a, b, limit] of [
      [4700781, 8111350, 3700],
      [792303863, 863265332, 4900],
    ]) {
      const mesh = tunnelMesh([new Bore(a, graph), new Bore(b, graph)]);
      expect(mesh.geometry.groups).toHaveLength(0);
      expect(mesh.geometry.index!.count / 3).toBeLessThanOrEqual(limit);
      const section = mesh.geometry.getAttribute('section'), normal = mesh.geometry.getAttribute('normal');
      const caps = Array.from({ length: section.count }, (_, i) => i)
        .filter((i) => section.getZ(i) === 3 && normal.getY(i) > 0.99);
      expect(caps).toHaveLength(16); // čtyři vrcholy vodorovné koruny na každém ze čtyř čel
    }
  });
  for (const [tube, length] of [
    [4700781, 1999],
    [8111350, 1992],
    [792303863, 1302],
    [863265332, 1262],
  ]) {
    it('navazuje po směru OSM a drží patro: ' + tube, () => {
      const edges = [...d.tunnels!].filter(([, s]) => s.tube === tube).sort((a, b) => a[1].s0 - b[1].s0);
      expect(edges.at(-1)![1].s1).toBeCloseTo(length, -1);
      const bore = new Bore(tube, graph);
      for (const [i, [e, s]] of edges.entries()) {
        expect(d.edges.flags[e]).toBe(EDGE.CAR_F);
        expect(d.ways.speed[d.edges.way[e]]).toBe(70);
        if (i) {
          expect(d.edges.a[e]).toBe(d.edges.b[edges[i - 1][0]]);
          expect(s.y0).toBe(edges[i - 1][1].y1);
          expect(s.s0).toBe(edges[i - 1][1].s1);
        }
        const mid = graph.pointAt(e, d.edges.len[e] / 2);
        expect(bore.contact(mid.x, mid.z, 1)?.hit).toBe(false);
      }
      const pos = (edge: number, s: number) => ({ edge, s, x: 0, z: 0, dist: 0 });
      const entry = d.edges.a[edges[0][0]],
        exit = d.edges.b[edges.at(-1)![0]];
      const at = (n: number) => [...graph.adjEdge.subarray(graph.adjStart[n], graph.adjStart[n + 1])];
      const entryLink = at(entry).find((e) => !d.tunnels!.has(e) && d.edges.a[e] === entry && graph.allowed(e, false, 'car'))!;
      const exitLink = at(exit).find((e) => !d.tunnels!.has(e) && d.edges.a[e] === exit && graph.allowed(e, true, 'car'))!;
      const entryRoad = d.edges.b[entryLink], exitRoad = d.edges.b[exitLink];
      const before = at(entryRoad).find((e) => e !== entryLink && !d.tunnels!.has(e) && d.edges.b[e] === entryRoad && graph.allowed(e, true, 'car'))!;
      const after = at(exitRoad).find((e) => e !== exitLink && !d.tunnels!.has(e) && d.edges.a[e] === exitRoad && graph.allowed(e, true, 'car'))!;
      const route = graph.route(pos(before, d.edges.len[before] - 0.5), pos(after, 0.5), 'car');
      expect(route?.steps.map((s) => s.edge)).toEqual([before, entryLink, ...edges.map(([e]) => e), exitLink, after]);
      expect(route?.steps[1].forward).toBe(false);
    });
  }
});
